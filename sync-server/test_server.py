import concurrent.futures
import hashlib
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from server import Server, initialize

TOKEN="test_token_abcdefghijklmnopqrstuvwxyz1234567890"
ORIGIN="http://127.0.0.1:8080"

def payload(label="test", photo=False):
    data={"version":1,"settings":{},"days":{},"ledger":[{"id":label,"points":1}]}
    photos={}
    if photo:
        data["memcards"]=[{"frontImgs":["p1"]}]
        photos={"p1":"data:image/png;base64,aGVsbG8="}
    return json.dumps({"format":1,"data":data,"photos":photos},sort_keys=True,separators=(",",":")).encode()

class SyncTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.db=str(Path(self.temp.name)/"test.sqlite3")
        initialize(self.db)
        self.server=Server(("127.0.0.1",0),self.db,TOKEN,{ORIGIN})
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()
    def tearDown(self):
        self.server.shutdown();self.server.server_close();self.thread.join()
        self.temp.cleanup()
    def call(self,method,path,body=None,headers=None,auth=True,origin=ORIGIN):
        h={}
        if origin is not None:h["Origin"]=origin
        if auth:h["Authorization"]="Bearer "+TOKEN
        h.update(headers or {})
        if body is not None:h["Content-Type"]="application/json"
        conn=http.client.HTTPConnection("127.0.0.1",self.server.server_port,timeout=5)
        try:
            conn.request(method,path,body,h)
            res=conn.getresponse()
            return res.status,res.getheaders(),res.read()
        finally:conn.close()
    def state(self):
        status,_,body=self.call("GET","/v1/state")
        self.assertEqual(status,200)
        return json.loads(body)
    def put(self,body,rev=None):
        h={"If-None-Match":"*"} if rev is None else {"If-Match":'"'+rev+'"'}
        return self.call("PUT","/v1/snapshot",body,h)
    def test_auth_and_cross_origin(self):
        self.assertEqual(self.call("GET","/v1/state",auth=False)[0],401)
        self.assertEqual(self.call("GET","/v1/state",origin="https://untrusted.example")[0],403)
        status,headers,_=self.call("OPTIONS","/v1/snapshot",auth=False)
        self.assertEqual(status,204);self.assertIn(("Access-Control-Allow-Origin",ORIGIN),headers)
        self.assertIsNone(self.state()["current"])
    def test_conditional_and_idempotent(self):
        first=payload(photo=True)
        self.assertEqual(self.call("PUT","/v1/snapshot",first)[0],428)
        code,_,out=self.put(first);self.assertEqual(code,201)
        rev=json.loads(out)["current"]["rev"]
        self.assertEqual(self.put(first)[0],200)
        self.assertEqual(self.put(payload("changed"))[0],412)
        self.assertEqual(self.call("GET","/v1/snapshot")[0],412)
        code,h,out=self.call("GET","/v1/snapshot",headers={"If-Match":'"'+rev+'"'})
        self.assertEqual(code,200);self.assertIn(("ETag",'"'+rev+'"'),h);self.assertEqual(out,first)
        self.assertEqual(self.state()["current"]["sha"],hashlib.sha256(first).hexdigest())
        self.assertEqual(self.put(payload("changed"),rev)[0],201)
        self.assertEqual(self.call("GET","/v1/history/"+rev)[2],first)
        self.assertEqual(len(json.loads(self.call("GET","/v1/history")[2])["history"]),2)
        self.assertEqual(self.call("GET","/v1/snapshot",headers={"If-Match":'"'+rev+'"'} )[0],412)
    def test_concurrent_writers(self):
        self.put(payload())
        rev=self.state()["current"]["rev"]
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            results=list(pool.map(lambda n:self.put(payload(str(n)),rev)[0],range(2)))
        self.assertEqual(sorted(results),[201,412])
        self.assertEqual(len(json.loads(self.call("GET","/v1/history")[2])["history"]),2)
    def test_invalid_payload_and_credentials(self):
        cases=[b'not json',b'{"format":1,"format":1}',b'{"__proto__":{}}']
        for kind in ["secret","missing","active","unknown"]:
            x=json.loads(payload(photo=True))
            if kind=="secret":x["data"]["settings"]["aiKey"]="secret"
            if kind=="missing":x["photos"]={}
            if kind=="active":x["data"]["memoSchedule"]={"sessions":[{"status":"running"}]}
            if kind=="unknown":x["data"]["unreviewed"]="data"
            cases.append(json.dumps(x).encode())
        for bad in cases:
            self.assertEqual(self.put(bad)[0],400)
        self.assertIsNone(self.state()["current"])
    def test_paused_sessions_preserve_closed_chunks(self):
        self.assertTrue(json.loads(self.call("GET","/healthz",auth=False)[2])["pausedSessions"])
        self.assertTrue(self.state()["pausedSessions"])
        x=json.loads(payload())
        session={"id":"paused","status":"paused","ref":{"kind":"queue","id":"q"},"chunks":[{"start":100,"end":200}]}
        x["data"]["memoSchedule"]={"version":1,"items":[],"sessions":[session]}
        raw=json.dumps(x,separators=(",",":")).encode()
        status,_,out=self.put(raw);self.assertEqual(status,201)
        rev=json.loads(out)["current"]["rev"]
        self.assertEqual(self.call("GET","/v1/snapshot",headers={"If-Match":'"'+rev+'"'})[2],raw)
        for kind,end in [("running",200),("paused",None),("paused",99),("paused",True)]:
            session["status"]=kind;session["chunks"][0]["end"]=end
            self.assertEqual(self.put(json.dumps(x).encode(),rev)[0],400)
        self.assertEqual(self.state()["current"]["rev"],rev)

    def test_retired_rest_archive_is_preserved_without_active_timer(self):
        self.assertTrue(json.loads(self.call("GET","/healthz",auth=False)[2])["legacyRestArchive"])
        self.assertTrue(self.state()["legacyRestArchive"])
        x=json.loads(payload())
        archive={"version":1,"intervals":[{"id":"open-old","startedAt":100,"pausedSessionId":"old-task"},
                    {"id":"closed-old","startedAt":200,"endedAt":300,"pausedSessionId":None,"resumedTitle":"old task"}]}
        x["data"]["memoRest"]=archive
        raw=json.dumps(x,separators=(",",":")).encode()
        status,_,out=self.put(raw);self.assertEqual(status,201)
        rev=json.loads(out)["current"]["rev"]
        self.assertEqual(self.call("GET","/v1/snapshot",headers={"If-Match":'"'+rev+'"'})[2],raw)
        for invalid in (None, {"version":2,"intervals":[]}, {"version":1,"intervals":[{"id":"bad","startedAt":True}]},
                        {"version":1,"intervals":[{"id":"bad","startedAt":20,"endedAt":10}]}):
            x["data"]["memoRest"]=invalid
            self.assertEqual(self.put(json.dumps(x).encode(),rev)[0],400)
            self.assertEqual(self.state()["current"]["rev"],rev)

    def test_persistence_and_retention(self):
        self.put(payload())
        workspace=self.state()["workspace"]
        earliest=self.state()["current"]["rev"]
        for i in range(22):
            rev=self.state()["current"]["rev"]
            self.assertEqual(self.put(payload(str(i)),rev)[0],201)
        initialize(self.db)
        self.assertEqual(self.state()["workspace"],workspace)
        self.assertEqual(len(json.loads(self.call("GET","/v1/history")[2])["history"]),20)
        self.assertEqual(self.call("GET","/v1/history/"+earliest)[0],404)

if __name__=="__main__":unittest.main()
