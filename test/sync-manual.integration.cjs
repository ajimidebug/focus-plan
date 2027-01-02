'use strict';
// Test a loopback/preview build or the exact release candidate with all sync requests intercepted. Never use real data.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(process.env.FOCUS_TEST_ROOT||'dist/spa'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'focus-sync-test-'));
const token='local_browser_test_token_abcdefghijklmnopqrstuvwxyz',photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK0sAAAAASUVORK5CYII=';
const preview=process.env.FOCUS_TEST_PREVIEW==='1',production=process.env.FOCUS_TEST_PRODUCTION_ORIGIN;
if(production){
  assert(!preview && new URL(production).origin===production && new URL(production).protocol==='https:');
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert(html.includes('<meta name="focus-sync-origin" content="'+production+'">'),'Expected exact candidate sync endpoint');
  assert(!html.includes('<meta name="focus-sync-preview" content="1">'));
}
function serve(req,res){
  let name=new URL(req.url,'http://localhost').pathname;
  if(preview&&name.startsWith('/v1/')){
    const upstream=http.request({host:'127.0.0.1',port:8787,path:req.url,method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)});
    upstream.on('error',()=>res.writeHead(502).end());req.pipe(upstream);return;
  }
  if(preview){
    if(name.startsWith('/wrong/'))name=name.slice('/wrong'.length); // Verify wrong-location startup guard.
    else if(name.startsWith('/client-test/'))name=name.slice('/client-test'.length);
    else{res.writeHead(404).end();return;}
  }
  const file=path.resolve(root,'.'+(name==='/'?'/index.html':name));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(e,b)=>{if(e){res.writeHead(404).end();return;}res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'})[path.extname(file)]||'text/html');res.end(b);});
}
let server;
if(preview){
  const key=path.join(dir,'key.pem'),cert=path.join(dir,'cert.pem');
  require('node:child_process').execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
  server=require('node:https').createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},serve);
}else server=http.createServer(serve);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const webOrigin=(preview?'https':'http')+'://127.0.0.1:'+server.address().port,base=webOrigin+(preview?'/client-test':'');
 const service=spawn('python3',['sync-server/server.py'],{env:{...process.env,FOCUS_SYNC_TOKEN:token,FOCUS_SYNC_ORIGINS:webOrigin,FOCUS_SYNC_DB:path.join(dir,'test.sqlite3'),FOCUS_SYNC_BIND:'127.0.0.1',FOCUS_SYNC_PORT:'8787'},stdio:['ignore','ignore','inherit']});
 const api='http://127.0.0.1:8787',auth={Authorization:'Bearer '+token};
 let browser;
 try{
  for(let i=0;i<50;i++){try{if((await fetch(api+'/healthz')).ok)break;}catch{}await pause(100)}
  browser=await chromium.launch({headless:true,...(process.env.FOCUS_CHROMIUM?{executablePath:process.env.FOCUS_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}:{})});
  const contexts=await Promise.all([1280,390].map(width=>browser.newContext({viewport:{width,height:844},serviceWorkers:'block',timezoneId:'Asia/Shanghai',acceptDownloads:true,ignoreHTTPSErrors:preview})));
  // Install routing before any page loads: synthetic credentials and fixtures
  // never reach the production host. Retain real API responses from local SQLite.
  let intercepted=0;
  if(production)for(const c of contexts)await c.route(production+'/**',async route=>{
    const req=route.request(),url=new URL(req.url()),headers={'Origin':webOrigin};
    assert(url.pathname.startsWith('/v1/'),'Unexpected sync endpoint');
    for(const [k,v] of Object.entries(await req.allHeaders()))if(['authorization','content-type','if-match','if-none-match','access-control-request-method','access-control-request-headers'].includes(k))headers[k]=v;
    const response=await fetch(api+url.pathname+url.search,{method:req.method(),headers,...(req.postDataBuffer()?{body:req.postDataBuffer()}:{}),redirect:'error'});
    intercepted++;
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  const pages=await Promise.all(contexts.map(async c=>{const p=await c.newPage();p.on('dialog',d=>d.accept());p.on('pageerror',e=>console.error('PAGE ERROR',e.message));await p.clock.setFixedTime(new Date('2026-12-29T12:00:00+08:00'));await p.goto(base+'/#/settings');await p.waitForFunction(()=>window.App?.app?.ready);await p.locator('#sync-token').waitFor({state:'visible'});return p}));
  const [a,b]=pages;
  if(production)assert.equal(intercepted,0,'No remote requests before user action');
  if(preview){
    assert(await a.getByText('同步测试环境 · 仅使用测试记录，请勿导入真实备份').isVisible());
    const wrong=await contexts[0].newPage();
    await wrong.goto(webOrigin+'/wrong/');
    await wrong.getByText('测试版本仅允许在独立 HTTPS IP 测试页面打开，已阻止读取本机记录。').waitFor({state:'visible'});
    assert.equal(await wrong.evaluate(()=>Boolean(window.App?.app?.ready)),false);
    await wrong.close();
  }
  await a.evaluate(async photo=>{
    const s=App.store,d=s.data();d.settings.aiKey='local-only-A';d.settings.theme='dark';
    d.queue.push({id:'sync-task-a',text:'同步测试任务',points:5,createdAt:'2026-12-29T00:00:00Z'});
    d.memoSchedule.sessions.push({id:'sync-paused-a',itemId:null,ref:{kind:'queue',id:'sync-task-a'},title:'暂停同步任务',status:'paused',chunks:[{start:Date.now()-120000,end:Date.now()-60000}]});
    d.memoRest={version:1,intervals:[{id:'old-open',startedAt:100,pausedSessionId:'old-task'},{id:'old-closed',startedAt:200,endedAt:300,pausedSessionId:null,resumedTitle:'旧任务'}]};
    d.ledger.push({id:'sync-ledger-a',date:'2026-12-29',type:'earn-ideal',points:5,leisure:0,at:'2026-12-29T00:00:00Z'});
    d.memcards=[{id:'collection',name:'同步卡片',cards:[{id:'card',front:'test',back:'test',frontImgs:['sync-photo'],backImgs:[]}]}];
    await App.memcards.readyPhotos();await App.memcards.addSyncPhotos({'sync-photo':photo});
    if(!await s.save())throw Error('fixture save failed');
  },photo);
  await b.evaluate(async()=>{const d=App.store.data();d.settings.aiKey='local-only-B';d.settings.theme='ocean';d.ledger.push({id:'local-b-original',date:'2026-12-29',type:'earn-ideal',points:2,leisure:0,at:'2026-12-29T00:00:00Z'});await App.store.save()});
  async function cmd(p,id){await p.locator('[data-sync-command="'+id+'"]').click()}
  async function status(p,re){await p.waitForFunction(pattern=>new RegExp(pattern).test(document.getElementById('sync-status').textContent),re.source,{timeout:15000});return p.locator('#sync-status').innerText()}
  await a.locator('#sync-token').fill('incorrect_token_abcdefghijklmnopqrstuvwxyz');await cmd(a,'test');await status(a,/不正确/);
  await a.locator('#sync-token').fill(token);await cmd(a,'test');await status(a,/连接与身份验证成功/);
  await a.reload();await a.waitForFunction(()=>window.App?.app?.ready);await a.locator('#sync-token').waitFor({state:'visible'});assert.equal(await a.locator('#sync-token').inputValue(),token);
  await a.evaluate(async()=>{const s=App.store.data().memoSchedule.sessions.find(x=>x.id==='sync-paused-a');s.status='running';s.chunks[0].end=null;await App.store.save()});
  await cmd(a,'check');await status(a,/需要核对/);assert(await a.locator('#sync-issue-list').getByText('暂停同步任务',{exact:false}).isVisible());
  await a.evaluate(async()=>{const s=App.store.data().memoSchedule.sessions.find(x=>x.id==='sync-paused-a');s.status='paused';s.chunks[0].end=s.chunks[0].start+60000;await App.store.save()});

  await cmd(a,'check');await status(a,/云端尚无记录/);
  await cmd(a,'upload');await status(a,/已确认云端保存/);
  const st=await (await fetch(api+'/v1/state',{headers:auth})).json(),raw=await (await fetch(api+'/v1/snapshot',{headers:{...auth,'If-Match':'"'+st.current.rev+'"'}})).text(),cloud=JSON.parse(raw);
  assert(!raw.includes('local-only-A'));assert(!raw.includes(token));assert.equal(cloud.data.memoSchedule.sessions.find(x=>x.id==='sync-paused-a').status,'paused');assert.equal(cloud.data.ledger[0].id,'sync-ledger-a');assert.deepEqual(cloud.data.memoRest,{version:1,intervals:[{id:'old-open',startedAt:100,pausedSessionId:'old-task'},{id:'old-closed',startedAt:200,endedAt:300,pausedSessionId:null,resumedTitle:'旧任务'}]});assert.equal(cloud.photos['sync-photo'],photo);
  await b.locator('#sync-token').fill(token);await cmd(b,'check');await status(b,/首次连接/);
  await cmd(b,'download');await b.waitForFunction(()=>window.App?.app?.ready&&window.App.store.data().ledger.some(x=>x.id==='sync-ledger-a'),null,{timeout:30000});
  await b.locator('#sync-token').waitFor({state:'visible'});await status(b,/云端记录已应用/);
  const restored=await b.evaluate(async()=>({ledger:App.store.data().ledger.map(x=>x.id),queue:App.store.data().queue.map(x=>x.id),key:App.store.settings().aiKey,theme:App.store.settings().theme,photo:App.memcards.allPhotos()['sync-photo'],backup:JSON.parse(await App.store.syncRead('recovery')).data.ledger.map(x=>x.id)}));
  assert(restored.ledger.includes('sync-ledger-a'));assert(restored.queue.includes('sync-task-a'));assert.equal(restored.key,'local-only-B');assert.equal(restored.theme,'ocean');assert.equal(restored.photo,photo);assert(restored.backup.includes('local-b-original'));
  assert.equal(await b.locator('#sync-token').inputValue(),token);
  assert.equal(await b.evaluate(()=>App.store.data().memoSchedule.sessions.find(x=>x.id==='sync-paused-a').status),'paused');
  assert.deepEqual(await b.evaluate(()=>App.store.data().memoRest),cloud.data.memoRest);
  await cmd(b,'forget');await status(b,/已忘记/);assert.equal(await b.locator('#sync-token').inputValue(),'');
  await b.reload();await b.waitForFunction(()=>window.App?.app?.ready);await b.locator('#sync-token').waitFor({state:'visible'});assert.equal(await b.locator('#sync-token').inputValue(),'');

  await b.goto(base+'/recovery.html');
  const recoveryPromise=b.waitForEvent('download');
  await b.locator('#export-sync-recovery').click();
  const recoveryFile=await recoveryPromise;
  const recovery=JSON.parse(fs.readFileSync(await recoveryFile.path(),'utf8'));
  assert(recovery.data.ledger.some(x=>x.id==='local-b-original'));assert(!JSON.stringify(recovery).includes(token));
  await b.goto(base+'/#/settings');await b.waitForFunction(()=>window.App?.app?.ready);
  await b.locator('#sync-token').waitFor({state:'visible'});
  await b.locator('#sync-token').fill(token);await cmd(b,'check');await status(b,/本机与云端记录一致/);
  assert.equal(await b.locator('[data-sync-command=upload]').isEnabled(),false);
  await a.evaluate(async()=>{App.store.data().queue.push({id:'edit-a',text:'A modification',points:1});await App.store.save()});
  await b.evaluate(async()=>{App.store.data().queue.push({id:'edit-b',text:'B modification',points:1});await App.store.save()});
  await cmd(a,'check');await status(a,/本机有新改动/);await cmd(a,'upload');await status(a,/已确认云端保存/);
  await b.locator('#sync-token').fill(token);await cmd(b,'check');await status(b,/双方记录已变化/);
  assert(await b.evaluate(()=>App.store.data().queue.some(x=>x.id==='edit-b')));
  await cmd(b,'history');await status(b,/已读取云端历史版本/);assert.equal(await b.locator('.sync-history-row').count(),2);
  for(const p of pages)assert(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  // Local edits after the preview abort before any stale replacement.
  await cmd(b,'check');await status(b,/双方记录已变化/);
  await b.evaluate(async()=>{App.store.data().queue.push({id:'new-after-preview',text:'later',points:1});await App.store.save()});
  await cmd(b,'upload');await status(b,/检查后本机记录发生变化/);
  assert(await b.evaluate(()=>App.store.data().queue.some(x=>x.id==='new-after-preview')));
  if(production)assert(intercepted>0,'Candidate API requests were intercepted');
  console.log('Two isolated browser devices: auth, upload, download, picture, local-only settings, recovery backup, conflict, history and stale preview passed.');
 }finally{await browser?.close();service.kill();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
