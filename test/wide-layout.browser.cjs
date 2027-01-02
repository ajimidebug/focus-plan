'use strict';
// Responsive geometry and interaction tests on the verified packaged SPA.
// All fixtures live in an isolated browser context; no real sync calls.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(process.env.FOCUS_TEST_ROOT||'dist/spa');
fs.mkdirSync('test-results',{recursive:true});
const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname,file=path.resolve(root,'.'+(name==='/'?'/index.html':name));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(e,b)=>{if(e){res.writeHead(404).end();return;}res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'})[path.extname(file)]||'text/html');res.end(b);});
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1366,height:768},timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-29T12:00:00+08:00'));
  await page.goto('http://127.0.0.1:'+server.address().port+'/#/tasks');
  await page.waitForFunction(()=>window.App?.app?.ready&&document.querySelector('.framework-overview'));
  const initial=await page.evaluate(async()=>{
   const day=App.memoCore.userDay(),d=App.store.getDay(day),data=App.store.data();
   const rows=Array.from({length:6},(_,i)=>({id:'wide-'+i,text:'横屏布局验收：需要正常换行的较长任务名称 '+i,priorityWeight:2,points:1}));
   d.tasks.required.push(...rows);
   const refs=rows.map(x=>({kind:'task',id:x.id,day,list:'required'}));
   data.memoExecutionQueue=refs.map(ref=>({ref,pinned:false}));
   data.memoSchedule.sessions.push({id:'wide-session',itemId:null,ref:refs[0],title:rows[0].text,status:'paused',chunks:[{start:Date.now()-3600000,end:Date.now()-1800000}]});
   if(!await App.store.save())throw Error('fixture save failed');
   App.memoWorkspace.render();return {ledger:JSON.stringify(data.ledger),session:JSON.stringify(data.memoSchedule.sessions.find(s=>s.id==='wide-session'))};
  });
  const geom=async(a,b)=>page.evaluate(([a,b])=>{
   const r=s=>{const el=document.querySelector(s),v=el.getBoundingClientRect();return {x:v.x,y:v.y,right:v.right,bottom:v.bottom,w:v.width,h:v.height,display:getComputedStyle(el).display}};
   return [r(a),r(b)];
  },[a,b]);
  const bounds=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no page-wide horizontal overflow');
  const resize=async(width,height)=>{await page.setViewportSize({width,height});await page.waitForTimeout(150);};
  async function tasks(wide){
   await page.evaluate(()=>App.app.switchView('tasks'));await page.locator('.framework-overview').waitFor();await page.waitForTimeout(100);
   const [queue,overview]=await geom('.mw-exec-board','[data-framework-overview]');
   if(wide){assert(queue.right<=overview.x+1&&Math.abs(queue.y-overview.y)<=2,'queue and overview sit side by side');assert(overview.w>queue.w*1.7,'task overview receives most width');}
   else assert(queue.bottom<=overview.y+1,'stacked tasks on narrow/short screens');
   assert.equal(await page.locator('.mw-exec-grid .mw-exec-item').count(),6);
   assert.equal(await page.locator('.framework-columns .cal-col').count(),3);
   const [dashboard,gantt]=await geom('#mw-today','.memo-gantt');assert(gantt.w>=dashboard.w-3,'Gantt retains full available width');
   assert(await page.locator('.mw-exec-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length===2),'queue keeps two columns');
   await bounds();
  }
  async function timeline(wide){
   await page.evaluate(()=>App.app.switchView('timeline'));await page.locator('.schedule-chart').waitFor();await page.waitForTimeout(120);
   const [chart,records]=await geom('.schedule-chart','.schedule-cards');
   if(wide){assert(chart.right<=records.x+1&&chart.w>records.w*1.5,'chart and record panel sit side by side');assert.equal(await page.locator('.schedule-cards').evaluate(e=>getComputedStyle(e).position),'sticky');}
   else assert(chart.bottom<=records.y+1,'timeline cards below chart on narrow/short screens');
   assert(await page.locator('#schedule-card-s-wide-session').isVisible(),'paused record stays accessible');
   await bounds();
  }
  await tasks(true);
  await page.screenshot({path:'test-results/wide-tasks-1366.png'});
  await page.getByRole('button',{name:/^打开任务：横屏布局验收/}).first().click();
  assert(await page.locator('.task-action-modal').isVisible());await page.keyboard.press('Escape');await page.locator('.modal').waitFor({state:'detached'});
  await timeline(true);
  await page.screenshot({path:'test-results/wide-timeline-1366.png'});
  // Short-range view and width changes should recompute label packing too.
  await page.locator('#schedule-range').selectOption('4');
  await resize(1920,1080);
  assert.equal(await page.locator('#schedule-range').inputValue(),'4');
  await bounds();
  await tasks(true);
  await page.screenshot({path:'test-results/wide-tasks-1920.png'});
  await page.evaluate(()=>App.app.switchView('settings'));await page.locator('.settings-sync-card').waitFor();
  const [sync,backup]=await geom('.settings-sync-card','#btn-export-json');assert(backup.x>=sync.right-1,'sync and backup placed side by side');
  assert(await page.locator('#sync-token').isVisible());await bounds();
  await page.screenshot({path:'test-results/wide-settings-1920.png'});
  await page.evaluate(()=>App.app.switchView('memo'));const height=await page.locator('#memo-editor').evaluate(e=>e.clientHeight);assert(height>=450,'desktop editor provides vertical room');
  // Desktop display scaling, split windows and short laptop windows.
  assert(await page.evaluate(()=>matchMedia('(any-hover:hover) and (any-pointer:fine)').matches),'desktop input capabilities');
  await resize(1024,768);await tasks(true);await timeline(true);
  await page.screenshot({path:'test-results/wide-timeline-1024.png'});
  await resize(900,540);await tasks(true);await timeline(true);
  await resize(1366,500);await tasks(true);await timeline(true);
  await resize(800,600);await tasks(false);await timeline(false);
  await resize(1366,420);await tasks(false);await timeline(false);
  await resize(390,844);await tasks(false);await timeline(false);
  await page.screenshot({path:'test-results/narrow-timeline-390.png'});
  const after=await page.evaluate(()=>({ledger:JSON.stringify(App.store.data().ledger),session:JSON.stringify(App.store.data().memoSchedule.sessions.find(s=>s.id==='wide-session'))}));
  assert.deepEqual(after,initial,'layout and navigation do not change ledger or session');assert.deepEqual(errors,[]);
  await context.close();
  // The same 1024×768 viewport should remain compact on a touch-only tablet.
  const touch=await browser.newContext({viewport:{width:1024,height:768},isMobile:true,hasTouch:true,timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
  const tablet=await touch.newPage();const tabletErrors=[];tablet.on('pageerror',e=>tabletErrors.push(e.message));
  await tablet.goto('http://127.0.0.1:'+server.address().port+'/#/tasks');
  await tablet.waitForFunction(()=>window.App?.app?.ready&&document.querySelector('.framework-overview'));
  assert.equal(await tablet.evaluate(()=>matchMedia('(any-hover:hover) and (any-pointer:fine)').matches),false,'touch-only tablet');
  assert(await tablet.evaluate(()=>{const a=document.querySelector('.mw-exec-board').getBoundingClientRect(),b=document.querySelector('[data-framework-overview]').getBoundingClientRect();return a.bottom<=b.y+1&&document.documentElement.scrollWidth<=innerWidth+1;}),'touch tablet keeps stacked task layout');
  await tablet.evaluate(()=>App.app.switchView('timeline'));await tablet.locator('.schedule-chart').waitFor();
  assert(await tablet.evaluate(()=>{const a=document.querySelector('.schedule-chart').getBoundingClientRect(),b=document.querySelector('.schedule-cards').getBoundingClientRect();return a.bottom<=b.y+1&&document.documentElement.scrollWidth<=innerWidth+1;}),'touch tablet keeps stacked timeline layout');
  await tablet.setViewportSize({width:932,height:430});await tablet.evaluate(()=>App.app.switchView('tasks'));await tablet.locator('.framework-overview').waitFor();
  assert(await tablet.evaluate(()=>{const a=document.querySelector('.mw-exec-board').getBoundingClientRect(),b=document.querySelector('[data-framework-overview]').getBoundingClientRect();return a.bottom<=b.y+1&&document.documentElement.scrollWidth<=innerWidth+1;}),'short touch landscape remains compact');
  assert.deepEqual(tabletErrors,[]);await touch.close();
  console.log('Wide layouts, desktop zoom/small windows, touch tablet and phone fallback, data preservation passed.');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
