'use strict';
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(process.env.FOCUS_TEST_ROOT||'dist/spa');
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname,file=path.resolve(root,'.'+(name==='/'?'/index.html':name));
 if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return}
 fs.readFile(file,(e,b)=>{if(e){res.writeHead(404).end();return}res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.json':'application/json'})[path.extname(file)]||'text/html');res.end(b)});
});
(async()=>{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'Asia/Shanghai',serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.install({time:new Date('2026-11-13T12:00:00+08:00')});
  await page.goto('http://127.0.0.1:'+server.address().port+'/#/tasks');
  await page.waitForFunction(()=>window.App?.app?.ready&&window.App?.memoGantt?.nodes&&window.App?.memoOrganize?.openGroups);

  const day='2026-11-13';
  await page.evaluate(async()=>{
    const A=App,d=A.store.data(),day='2026-11-13';
    A.store.getDay(day).tasks.ideal=[{id:'nav-a',text:'第一项',points:1},{id:'nav-b',text:'下一项等待开始',points:1},{id:'nav-c',text:'第三项',points:1}];
    d.memoExecutionQueue=['nav-a','nav-b','nav-c'].map(id=>({ref:{kind:'task',id,day,list:'ideal'}}));
    A.memoWorkspace.selectQueueCore(d.memoExecutionQueue[0].ref);await A.store.save();A.memoWorkspace.render();
  });
  await page.locator('.mw-exec-item').first().locator('[data-mw=exec-menu]').click();await page.locator('.mw-queue-action-modal [data-schedule-command=start]').click();
  await page.waitForFunction(()=>App.memoSchedule.state().sessions.some(s=>s.status==='running'));
  assert(await page.locator('#mw-live [data-float-open]').isVisible(),'mini direct completion visible');
  await page.locator('#mw-live [data-float-toggle]').click();
  await page.locator('.float-management-modal [data-schedule-command=end]').click();
  await page.getByRole('button',{name:'确认结束',exact:true}).click();
  await page.waitForFunction(()=>App.memoSchedule.state().sessions.every(s=>s.status==='ended'));
  const endedTime=await page.evaluate(()=>App.memoSchedule.timing({kind:'task',id:'nav-a',day:'2026-11-13',list:'ideal'}).allMs);
  await page.clock.runFor(10000);
  assert.equal(await page.evaluate(()=>App.memoSchedule.timing({kind:'task',id:'nav-a',day:'2026-11-13',list:'ideal'}).allMs),endedTime);
  assert.equal(await page.evaluate(()=>App.store.data().days['2026-11-13'].tasks.ideal[0].done||false),false);
  await page.waitForFunction(()=>!App.memoActions.busy()&&App.memoWorkspace.waitingQueue()?.ref.id==='nav-b'&&document.querySelector('#mw-live')?.dataset.status==='waiting');
  assert.equal(await page.evaluate(()=>App.store.data().memoExecutionQueue.some(x=>x.ref.id==='nav-a')),false);
  assert.equal(await page.evaluate(()=>App.memoSchedule.state().sessions.some(x=>x.ref.id==='nav-b')),false);
  await page.reload();await page.waitForFunction(()=>App?.app?.ready&&document.querySelector('#mw-live')?.dataset.status==='waiting');
  await page.locator('.mw-exec-item').first().locator('[data-mw=exec-menu]').click();await page.locator('.mw-queue-action-modal [data-schedule-command=start]').click();
  await page.waitForFunction(()=>App.memoSchedule.state().sessions.some(s=>s.status==='running'));
  const original=await page.evaluate(()=>App.memoSchedule.state().sessions.find(s=>s.status==='running').id);
  await page.clock.runFor(1000);
  const floatTitle=page.locator('#mw-live .float-name');
  const runningColor=await page.locator('#mw-live-controls [data-schedule-command=pause]').evaluate(el=>getComputedStyle(el).backgroundColor);
  await page.locator('#mw-live [data-float-toggle]').click();
  await page.locator('.float-management-modal').waitFor({state:'visible'});
  await page.locator('.float-management-modal [data-schedule-command=pause]').click();
  await page.waitForFunction(()=>!document.querySelector('.modal')&&document.querySelector('#mw-live')?.dataset.status==='paused');
  const continueButton=page.locator('#mw-live-controls [data-schedule-command=start]');
  assert.equal(await floatTitle.textContent(),'下一项等待开始');
  assert.match(await continueButton.getAttribute('aria-label'),/^继续/);
  assert.notEqual(await continueButton.evaluate(el=>getComputedStyle(el).backgroundColor),runningColor);
  await continueButton.click();
  await page.waitForFunction(()=>document.querySelector('#mw-live')?.dataset.status==='running');
  await page.locator('#mw-live [data-float-mode=full]').click();
  assert.equal(await page.locator('#mw-live.float-fullscreen').count(),1);
  assert(await page.locator('#mw-live .float-meter-track').isVisible());
  const full=await page.locator('#mw-live').boundingBox();assert(full.y>=0&&full.height<=844);
  await page.locator('#mw-live [data-float-mode=edge]').click();
  assert(await page.locator('.float-edge-toggle').isVisible());assert(await page.locator('#mw-live .float-summary').isHidden());
  await page.locator('.float-edge-toggle').click();
  assert.equal(await page.locator('#mw-live.float-collapsed').count(),1);
  assert.equal(await page.evaluate(()=>App.memoSchedule.state().sessions.find(s=>s.status==='running').id),original);
  await page.locator('.mw-exec-item').first().locator('[data-mw=exec-menu]').click();await page.locator('.mw-queue-action-modal [data-exec-action=complete]').click();
  await page.locator('.task-action-modal [data-act=commit]').click();
  await page.waitForFunction(()=>!document.querySelector('.modal')&&document.querySelector('#mw-live')?.dataset.status==='waiting');
  const waiting=await page.locator('#mw-live .float-current').innerText();
  await page.clock.runFor(20000);assert.equal(await page.locator('#mw-live .float-current').innerText(),waiting);
  assert.equal(await page.evaluate(()=>App.memoSchedule.state().sessions.filter(s=>s.ref.id==='nav-c').length),0);
  await page.reload();await page.waitForFunction(()=>App?.app?.ready&&document.querySelector('#mw-live')?.dataset.status==='waiting');
  assert.match(await page.locator('#mw-live').innerText(),/待开始/);
  await page.locator('#mw-live-controls [data-schedule-command=start]').click();
  await page.waitForFunction(()=>document.querySelector('#mw-live')?.dataset.status==='running');
  await page.evaluate(()=>{App.app.switchView('tasks');App.memoWorkspace.setDay('2026-11-13');});
  await page.locator('[data-mw=exec-tools]').click();await page.locator('.modal [data-act=clear]').click();await page.locator('.modal [data-act=ok]').click();
  await page.waitForFunction(()=>!App.memoActions.busy()&&App.store.data().memoExecutionQueue.length===0);
  assert.equal(await page.evaluate(()=>App.memoSchedule.state().sessions.find(s=>s.ref.id==='nav-c').status),'ended');
  assert.equal(await page.evaluate(()=>App.store.data().days['2026-11-13'].tasks.ideal.find(t=>t.id==='nav-c').done||false),false);
  await page.reload();await page.waitForFunction(()=>App?.app?.ready);assert.equal(await page.evaluate(()=>App.store.data().memoExecutionQueue.length),0);
  await page.evaluate(async()=>{const A=App,day=A.memoCore.userDay();A.app.switchView('tasks');A.memoWorkspace.setDay(day);await A.memoActions.commit(()=>{const tasks=A.store.getDay(day).tasks.ideal;const refs=[];for(let i=0;i<12;i++){const id='dense-'+i;tasks.push({id,text:'队列 '+i});refs.push({kind:'task',id,day,list:'ideal'});}A.store.data().memoExecutionQueue=refs.map(ref=>({ref}));});A.memoWorkspace.render();});
  const originalQueue=await page.evaluate(()=>App.store.data().memoExecutionQueue.slice());
  for(const count of [1,4,5,6,7,9,10,12]){
    await page.evaluate(({queue,count})=>{App.store.data().memoExecutionQueue=queue.slice(0,count);App.memoWorkspace.render();},{queue:originalQueue,count});
    assert.deepEqual(await page.locator('.mw-exec-column').evaluateAll(cols=>cols.map(c=>c.querySelectorAll('.mw-exec-item').length)),[Math.min(5,count),Math.max(0,Math.min(count,10)-5)],'left column fills first for '+count);
    assert.deepEqual(await page.locator('.mw-exec-item .mw-exec-info strong').evaluateAll(els=>els.map(e=>Number(e.textContent.split('.')[0]))),Array.from({length:Math.min(count,10)},(_,i)=>i+1));
  }
  assert.equal(await page.locator('.mw-exec-item').count(),10);
  const cardRects=await page.locator('.mw-exec-item').evaluateAll(els=>els.map(e=>({x:e.getBoundingClientRect().x,y:e.getBoundingClientRect().y})));
  assert(cardRects[0].x===cardRects[1].x&&cardRects[1].y>cardRects[0].y&&cardRects[5].x>cardRects[0].x&&cardRects[5].y===cardRects[0].y,'two columns follow column-major order');
  assert.deepEqual(await page.locator('.mw-exec-column').evaluateAll(cols=>cols.map(c=>c.querySelectorAll('.mw-exec-item').length)),[5,5]);
  await page.locator('[data-mw=exec-expand]').click();assert.equal(await page.locator('.mw-exec-item').count(),12);
  assert.deepEqual(await page.locator('.mw-exec-column').evaluateAll(cols=>cols.map(c=>c.querySelectorAll('.mw-exec-item').length)),[5,5,2,0],'expanded queue keeps five-item columns');
  assert.deepEqual(await page.locator('.mw-exec-item .mw-exec-info strong').evaluateAll(els=>els.map(e=>Number(e.textContent.split('.')[0]))),Array.from({length:12},(_,i)=>i+1));
  // Date navigation follows the task section, not the queue above it.
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  const normal=await page.locator('.task-sticky-date').evaluate(e=>({y:e.getBoundingClientRect().top,header:document.querySelector('.app-topbar').getBoundingClientRect().bottom,queue:document.querySelector('.mw-exec-grid').getBoundingClientRect().bottom}));
  assert(normal.y>=normal.queue-1&&normal.y>normal.header+10,'date controls begin below queue');
  await page.evaluate(()=>{const el=document.querySelector('.task-sticky-date'),header=document.querySelector('.app-topbar');window.scrollTo({top:window.scrollY+el.getBoundingClientRect().top-header.getBoundingClientRect().bottom+150,behavior:'instant'});});
  await page.waitForFunction(()=>Math.abs(document.querySelector('.task-sticky-date').getBoundingClientRect().top-document.querySelector('.app-topbar').getBoundingClientRect().bottom)<=2);
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.waitForFunction(()=>document.querySelector('.task-sticky-date').getBoundingClientRect().top>=document.querySelector('.mw-exec-grid').getBoundingClientRect().bottom-1&&document.querySelector('.task-sticky-date').getBoundingClientRect().top>document.querySelector('.app-topbar').getBoundingClientRect().bottom+10);
  assert.deepEqual(await page.locator('.mw-date-header button').allTextContents(),['今天','明天','日历']);
  await page.locator('[data-mw=exec-tools]').click();await page.locator('.modal [data-act=clear]').click();await page.locator('.modal [data-act=ok]').click();
  await page.waitForFunction(()=>!App.memoActions.busy()&&App.store.data().memoExecutionQueue.length===0);
  await page.evaluate(async()=>{const A=App,day=A.memoCore.shiftDay(A.memoCore.userDay(),1);await A.memoActions.commit(()=>A.store.getDay(day).tasks.ideal.push({id:'future-warning',text:'未来任务',points:1}));A.memoActions.task('ideal','future-warning',day);});
  await page.locator('.task-action-modal [data-act=commit]').click();
  assert(await page.locator('[role=alertdialog]').isVisible());assert(await page.locator('[data-future-cancel]').evaluate(e=>e===document.activeElement));
  assert.equal(await page.evaluate(()=>App.store.data().memoEvents.some(e=>e.sourceId==='future-warning')),false);
  await page.locator('[data-future-cancel]').click();await page.locator('.task-action-modal [data-act=commit]').click();await page.locator('[data-future-confirm]').click();
  await page.waitForFunction(()=>!App.memoActions.busy()&&App.store.data().memoEvents.some(e=>e.sourceId==='future-warning'&&e.active));
  // Tomorrow's ordinary save must not add a queue entry or a timer.
  await page.evaluate(()=>{App.memoWorkspace.setDay(App.memoCore.shiftDay(App.memoCore.userDay(),1));App.memoWorkspace.editor(null,'ideal');});
  assert(await page.locator('[data-act=save-queue]').isHidden());assert(await page.locator('[data-act=save-start]').isHidden());
  const positions=await page.locator('.mw-editor-footer').evaluate(e=>{const a=e.querySelector('[data-act=cancel]').getBoundingClientRect(),b=e.querySelector('[data-act=save]').getBoundingClientRect();return {cancel:a.toJSON(),save:b.toJSON(),color:getComputedStyle(e.querySelector('[data-act=save]')).backgroundColor};});
  assert(positions.save.x>positions.cancel.x&&Math.abs(positions.save.y-positions.cancel.y)<1,'ordinary save is bottom right');
  assert.equal(positions.color,'rgb(40, 93, 138)');
  await page.locator('#mw-title').fill('明日只做计划');await page.locator('[data-act=save]').click();await page.locator('.modal').waitFor({state:'detached'});
  const planningRef=await page.evaluate(()=>{const day=App.memoCore.shiftDay(App.memoCore.userDay(),1),task=App.store.getDay(day).tasks.ideal.find(t=>t.text==='明日只做计划');return {kind:'task',id:task.id,day,list:'ideal'};});
  assert.equal(await page.evaluate(ref=>App.memoWorkspace.execHas(ref),planningRef),false);
  assert.equal(await page.evaluate(ref=>App.memoSchedule.state().sessions.some(s=>s.ref.id===ref.id),planningRef),false);
  await page.evaluate(ref=>App.memoWorkspace.complete(ref),planningRef);
  await page.locator('.task-action-modal [data-task-delete]').click();
  await page.getByRole('button',{name:'保留任务',exact:true}).click();
  assert(await page.evaluate(ref=>!!App.memoSchedule.find(ref),planningRef),'cancel leaves task intact');
  await page.evaluate(ref=>App.memoWorkspace.complete(ref),planningRef);await page.locator('[data-task-delete]').click();
  await page.getByRole('button',{name:'确认删除',exact:true}).click();
  await page.waitForFunction(ref=>!App.memoActions.busy()&&!App.memoSchedule.find(ref)&&App.store.data().memoDeleted.some(x=>x.payload.id===ref.id),planningRef);
  // The already-completed future task can be deleted directly, without undo first.
  await page.evaluate(()=>App.memoWorkspace.complete({kind:'task',id:'future-warning',day:App.memoCore.shiftDay(App.memoCore.userDay(),1),list:'ideal'}));
  await page.locator('[data-task-delete]').click();await page.getByRole('button',{name:'确认删除',exact:true}).click();
  await page.waitForFunction(()=>!App.memoActions.busy()&&App.store.data().memoDeleted.some(x=>x.payload.id==='future-warning')&&!App.store.data().memoEvents.some(e=>e.sourceId==='future-warning'&&e.active));
  // Quick estimate, actual start, projected span and pause all use the same saved reference.
  const smartRef=await page.evaluate(async()=>{const A=App,day=A.memoCore.userDay(),ref={kind:'task',id:'smart-ui',day,list:'ideal'};await A.memoActions.commit(()=>A.store.getDay(day).tasks.ideal.push({id:ref.id,text:'智能预计验收',points:1}));A.memoWorkspace.setDay(day);A.memoWorkspace.complete(ref);return ref;});
  await page.locator('.task-action-modal [data-minutes="90"]').click();
  assert.equal(await page.locator('#ma-estimate').inputValue(),'90');
  assert.equal(await page.locator('[data-ma-expected]').textContent(),'90 分');
  await page.locator('#ma-timer').click();
  await page.waitForFunction(()=>!App.memoActions.busy()&&App.memoSchedule.state().sessions.some(s=>s.ref.id==='smart-ui'&&s.status==='running'));
  await page.locator('.task-action-modal [data-act=cancel]').click();
  await page.evaluate(()=>{App.app.switchView('timeline');App.memoSchedule.open({day:App.memoCore.userDay(),workspace:true});});
  await page.locator('.schedule-smart-plan').filter({hasText:'智能预计验收'}).waitFor({state:'visible'});
  assert.equal(await page.evaluate(ref=>App.memoSchedule.smartPlans(ref.day).find(p=>p.ref.id===ref.id).end-App.memoSchedule.smartPlans(ref.day).find(p=>p.ref.id===ref.id).start,smartRef),90*60000);
  await page.clock.runFor(60000);
  await page.evaluate(ref=>{const P=App.memoSchedule;P.pauseCore(P.timing(ref).session,Date.now());P.render();},smartRef);
  assert(await page.evaluate(ref=>{const p=App.memoSchedule.smartPlans(ref.day).find(p=>p.ref.id===ref.id);return !p.live&&p.end-p.start>=60000&&p.end-p.start<65000;},smartRef));
  await page.evaluate(()=>App.app.switchView('memo'));
  await page.locator('#memo-backfill').click();await page.waitForFunction(()=>!App.memoActions.busy()&&App.memoEditor.text().includes('【补记】'));
  assert.equal(await page.locator('#memo-backfill').textContent(),'补记');
  for(const [width,height] of [[320,640],[390,844],[550,350]]){
    await page.setViewportSize({width,height});
    const before=await page.locator('.memo-toolbar').boundingBox();
    await page.locator('#memo-copy-menu>summary').click();await page.locator('.memo-popup-layer').waitFor({state:'visible'});
    const after=await page.locator('.memo-toolbar').boundingBox();assert(Math.abs(before.height-after.height)<1);
    const popup=await page.locator('.memo-popup-layer .memo-copy-options').boundingBox();
    assert(popup.x>=0&&popup.y>=0&&popup.x+popup.width<=width+1&&popup.y+popup.height<=height+1);
    await page.keyboard.press('Escape');await page.locator('.memo-popup-layer').waitFor({state:'hidden'});
  }
  assert.equal(errors.length,0,errors.join('\n'));
 }finally{await browser.close();await new Promise(r=>server.close(r));}
 console.log('Queue waiting, clear, mini/full/edge timer and clamped popup passed');
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});

