"""Single-user snapshot API. Run behind a trusted HTTPS reverse proxy, not directly on the internet."""
import hashlib
import hmac
import json
import math
import threading
from contextlib import closing
import os
import re
import sqlite3
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

SCHEMA = json.loads(Path(__file__).with_name("schema.json").read_text())
FORBIDDEN = {"__proto__", "constructor", "prototype"}
PHOTO = re.compile(r"^data:image/(jpeg|png|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$", re.I)

def validate_snapshot(raw):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result or key in FORBIDDEN:
                raise ValueError("invalid object key")
            result[key] = value
        return result
    doc = json.loads(raw.decode("utf-8"), object_pairs_hook=pairs,
                     parse_constant=lambda _: (_ for _ in ()).throw(ValueError("invalid number")))
    if not isinstance(doc, dict) or set(doc) != {"format", "data", "photos"} or type(doc["format"]) is not int or doc["format"] != 1:
        raise ValueError("unsupported snapshot")
    data, photos = doc["data"], doc["photos"]
    if (not isinstance(data, dict) or not isinstance(photos, dict) or
        set(data) - set(SCHEMA["dataKeys"]) or type(data.get("version")) is not int or data["version"] != 1 or
        not isinstance(data.get("days"), dict) or not isinstance(data.get("ledger"), list) or
        not isinstance(data.get("settings"), dict) or set(data["settings"]) - set(SCHEMA["settingsKeys"])):
        raise ValueError("unsupported data")
    # 170.6 archival rest intervals are not live timers in the current app.
    # Preserve optional missing/null end timestamps rather than inventing them.
    if "memoRest" in data:
        archive = data["memoRest"]
        if (not isinstance(archive, dict) or type(archive.get("version")) is not int or
            archive["version"] != 1 or not isinstance(archive.get("intervals"), list)):
            raise ValueError("invalid legacy rest archive")
        def finite(x):
            return type(x) in (int, float) and math.isfinite(x)
        for entry in archive["intervals"]:
            if (not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or not entry["id"] or
                not finite(entry.get("startedAt")) or
                (entry.get("endedAt") is not None and
                 (not finite(entry["endedAt"]) or entry["endedAt"] < entry["startedAt"])) or
                any(entry.get(k) is not None and not isinstance(entry[k], str)
                    for k in ("pausedSessionId", "resumedTitle"))):
                raise ValueError("invalid legacy rest interval")
    for ident, photo in photos.items():
        if not isinstance(photo, str) or not PHOTO.fullmatch(photo):
            raise ValueError("invalid photo")
    # Reject incomplete picture sets; preserve referenced pictures before committing.
    refs=set()
    def visit(node, depth=0):
        if depth > 100:
            raise ValueError("snapshot too deeply nested")
        if isinstance(node, dict):
            for key, value in node.items():
                if key in ("frontImgs", "backImgs"):
                    if not isinstance(value, list) or any(not isinstance(i, str) or i not in photos for i in value):
                        raise ValueError("missing photo")
                    refs.update(value)
                else:
                    visit(value, depth + 1)
        elif isinstance(node, list):
            for value in node:
                visit(value, depth + 1)
        elif isinstance(node,float) and not math.isfinite(node):
            raise ValueError("invalid number")
    visit(data)
    if refs != set(photos): raise ValueError("unreferenced photo")
    for session in (data.get("memoSchedule") or {}).get("sessions", []):
        if session.get("status") == "ended":
            continue
        if session.get("status") != "paused" or not isinstance(session.get("chunks"), list):
            raise ValueError("active or invalid timer")
        for chunk in session["chunks"]:
            start, end = chunk.get("start"), chunk.get("end")
            if (type(start) not in (int,float) or type(end) not in (int,float) or
                not math.isfinite(start) or not math.isfinite(end) or end < start):
                raise ValueError("paused timer has unclosed or invalid interval")
    for day in data["days"].values():
        if not isinstance(day, dict) or any(day.get(k) for k in ("activeRest","activeHourPlan","activeLecture")):
            raise ValueError("active or invalid day")
    return doc

def connect(db_path):
    db = sqlite3.connect(db_path, timeout=15, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA busy_timeout=15000")
    db.execute("PRAGMA synchronous=FULL")
    return db

def initialize(db_path):
    with closing(connect(db_path)) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript("""
          CREATE TABLE IF NOT EXISTS workspace (id TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS snapshots (seq INTEGER PRIMARY KEY, rev TEXT UNIQUE NOT NULL,
              sha TEXT NOT NULL, created INTEGER NOT NULL, size INTEGER NOT NULL, body BLOB NOT NULL);
        """)
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT id FROM workspace").fetchone():
            db.execute("INSERT INTO workspace VALUES (?)", (uuid.uuid4().hex,))
        db.execute("COMMIT")

def info(row):
    return None if row is None else {k: row[k] for k in ("rev","sha","created","size")}

def latest(db):
    return db.execute("SELECT rev,sha,created,size FROM snapshots ORDER BY seq DESC LIMIT 1").fetchone()

class Server(ThreadingHTTPServer):
    daemon_threads = True
    def __init__(self, address, db_path, token, origins):
        self.db_path, self.token, self.origins = db_path, token, origins
        self.slots=threading.BoundedSemaphore(4)
        super().__init__(address, Handler)
    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request);return
        try: super().process_request(request,address)
        except BaseException:
            self.slots.release();raise
    def process_request_thread(self, request, address):
        try: super().process_request_thread(request,address)
        finally: self.slots.release()

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server_version = "FocusSync/1"
    sys_version = ""
    def setup(self):
        super().setup()
        self.connection.settimeout(120)
    def log_message(self, *_):
        # Credentials and paths supplied by clients must not be included in logs.
        pass
    def reply(self, status, value=None, headers=None, raw=None):
        body = raw if raw is not None else (b"" if value is None else json.dumps(value, separators=(",",":")).encode())
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Vary", "Origin")
        origin = self.headers.get("Origin")
        if origin in self.server.origins:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Expose-Headers", "ETag")
        for key, val in (headers or {}).items():
            self.send_header(key, val)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)
    def allowed(self, auth=True):
        origin = self.headers.get("Origin")
        if origin is not None and origin not in self.server.origins:
            self.reply(403, {"error":"origin_not_allowed"})
            return False
        if auth and not hmac.compare_digest(self.headers.get("Authorization", "").encode(), ("Bearer " + self.server.token).encode()):
            self.reply(401, {"error":"unauthorized"})
            return False
        return True
    def do_OPTIONS(self):
        if not self.allowed(False):
            return
        if self.path not in ("/v1/state","/v1/snapshot","/v1/history") and not re.fullmatch(r"/v1/history/[0-9a-f]{32}", self.path):
            self.reply(404, {"error":"not_found"}); return
        self.reply(204, headers={"Access-Control-Allow-Methods":"GET, PUT, OPTIONS",
             "Access-Control-Allow-Headers":"Authorization, Content-Type, If-Match, If-None-Match",
             "Access-Control-Max-Age":"600"})
    def do_GET(self):
        if self.path == "/healthz":
            if self.allowed(False): self.reply(200, {"ok":True,"pausedSessions":True,"legacyRestArchive":True})
            return
        if not self.allowed():
            return
        with closing(connect(self.server.db_path)) as db:
            if self.path == "/v1/state":
                self.reply(200, {"protocol":1,"workspace":db.execute("SELECT id FROM workspace").fetchone()[0],
                               "current":info(latest(db)),"maxBytes":SCHEMA["maxBytes"],"pausedSessions":True,"legacyRestArchive":True})
            elif self.path == "/v1/history":
                rows = db.execute("SELECT rev,sha,created,size FROM snapshots ORDER BY seq DESC").fetchall()
                self.reply(200, {"history":[info(row) for row in rows]})
            elif self.path == "/v1/snapshot" or re.fullmatch(r"/v1/history/[0-9a-f]{32}", self.path):
                if self.path == "/v1/snapshot":
                    row = db.execute("SELECT * FROM snapshots ORDER BY seq DESC LIMIT 1").fetchone()
                    if not row or self.headers.get("If-Match") != '"'+row["rev"]+'"':
                        self.reply(412, {"error":"stale_or_missing"}); return
                else:
                    row = db.execute("SELECT * FROM snapshots WHERE rev=?", (self.path.rsplit("/",1)[1],)).fetchone()
                    if not row:
                        self.reply(404, {"error":"not_found"}); return
                self.reply(200, headers={"ETag":'"'+row["rev"]+'"'}, raw=row["body"])
            else:
                self.reply(404, {"error":"not_found"})
    def do_PUT(self):
        if not self.allowed(): return
        if self.path != "/v1/snapshot":
            self.reply(404, {"error":"not_found"}); return
        if self.headers.get("Content-Type","").split(";")[0].strip().lower() != "application/json" or self.headers.get("Transfer-Encoding") or self.headers.get("Content-Encoding"):
            self.reply(415, {"error":"unsupported_encoding"}); return
        match, none = self.headers.get("If-Match"), self.headers.get("If-None-Match")
        if not ((match and re.fullmatch(r'"[0-9a-f]{32}"',match) and none is None) or (match is None and none=="*")):
            self.reply(428, {"error":"conditional_write_required"}); return
        try:
            size = int(self.headers.get("Content-Length","-1"))
        except ValueError: size = -1
        if size <= 0 or size > SCHEMA["maxBytes"]:
            self.reply(413, {"error":"invalid_size"}); return
        try:
            body = self.rfile.read(size)
            if len(body) != size: raise ValueError("incomplete body")
            validate_snapshot(body)
        except (ValueError, TypeError, AttributeError, OverflowError, RecursionError, UnicodeError, OSError):
            self.reply(400, {"error":"invalid_snapshot"}); return
        sha = hashlib.sha256(body).hexdigest()
        try:
            with closing(connect(self.server.db_path)) as db:
                db.execute("BEGIN IMMEDIATE")
                old = latest(db)
                # Read-identical retry is safe even if the preceding response was lost.
                if old and old["sha"] == sha:
                    db.execute("COMMIT")
                    self.reply(200, {"current":info(old)}); return
                if (old is None and none != "*") or (old is not None and match != '"'+old["rev"]+'"'):
                    db.execute("ROLLBACK")
                    self.reply(412, {"error":"stale_revision","current":info(old)}); return
                rev, at = uuid.uuid4().hex, int(time.time()*1000)
                db.execute("INSERT INTO snapshots(rev,sha,created,size,body) VALUES (?,?,?,?,?)", (rev,sha,at,size,body))
                db.execute("DELETE FROM snapshots WHERE seq NOT IN (SELECT seq FROM snapshots ORDER BY seq DESC LIMIT ?)", (SCHEMA["historyLimit"],))
                db.execute("COMMIT")
            self.reply(201, {"current":{"rev":rev,"sha":sha,"created":at,"size":size}})
        except sqlite3.Error:
            self.reply(503, {"error":"storage_unavailable"})

def main():
    token = os.environ.get("FOCUS_SYNC_TOKEN","")
    origins = set(os.environ.get("FOCUS_SYNC_ORIGINS","").split(","))
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", token):
        raise SystemExit("FOCUS_SYNC_TOKEN must be at least 32 random URL-safe characters")
    for origin in origins:
        p=urlsplit(origin)
        if not p.hostname or p.username or p.password or p.path or p.query or p.fragment or not (p.scheme=="https" or (p.scheme=="http" and p.hostname in ("127.0.0.1","localhost"))):
            raise SystemExit("FOCUS_SYNC_ORIGINS must contain exact HTTPS origins (loopback HTTP for tests)")
    db_path = os.environ.get("FOCUS_SYNC_DB","/data/sync.sqlite3")
    Path(db_path).parent.mkdir(parents=True,exist_ok=True)
    os.umask(0o077)
    initialize(db_path)
    with Server((os.environ.get("FOCUS_SYNC_BIND","0.0.0.0"), int(os.environ.get("FOCUS_SYNC_PORT","8787"))), db_path, token, origins) as server:
        server.serve_forever()

if __name__ == "__main__":
    main()
