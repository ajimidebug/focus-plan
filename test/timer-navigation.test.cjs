'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const H=require('./helpers/harness.cjs');
function workspace(b){vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/memo-workspace.js'),'utf8'),b.ctx);return b.ctx.App.memoWorkspace;}
async function setup(){const b=H.browser();await b.S.load();const h=H.flowHarness(b),W=workspace(b),day=h.M.userDay();const refs=['a','b','c'].map(id=>({kind:'task',id,day,list:'ideal'}));b.S.getDay(day).tasks.ideal=refs.map(r=>({id:r.id,text:r.id,points:3}));b.S.data().memoExecutionQueue=refs.map(ref=>({ref}));W.selectQueueCore(refs[0]);return {b,...h,W,refs,day};}
test('completion selects next queue item without creating time, including paused and unstarted items',async()=>{
 for(const status of ['running','paused','unstarted']){
  const {b,A,P,W,refs}=await setup();const now=Date.now();if(status!=='unstarted'){const session=P.startRef(refs[0],now-10000);if(status==='paused')P.pauseCore(session,now-5000);}
  A.completeCore({...refs[0],title:'a'},'',new Date(now).toISOString());W.pruneExec();
  assert.equal(W.waitingQueue().ref.id,'b');assert.equal(P.state().sessions.some(s=>s.ref.id==='b'),false);assert.equal(P.state().sessions.some(s=>s.status==='running'),false);
  await b.S.save();const c=H.browser({shared:b});await c.S.load();H.flowHarness(c);const next=workspace(c);assert.equal(next.waitingQueue().ref.id,'b');
  const before=c.S.data().memoSchedule?.sessions?.length||0;c.ctx.App.memoSchedule.startRef(refs[1],now+1000);assert.equal(next.waitingQueue(),null);assert.equal(c.S.data().memoSchedule.sessions.length,before+1);
 }
});
test('clearing references ends running queue time and preserves tasks, rewards and history',async()=>{
 const {b,P,W,refs,day}=await setup(),now=Date.now();const run=P.startRef(refs[0],now-10000),tasks=JSON.stringify(b.S.getDay(day).tasks),ledger=JSON.stringify(b.S.data().ledger);
 W.clearExecCore(now);assert.equal(run.status,'ended');assert.equal(run.chunks[0].end,now);assert.equal(b.S.data().memoExecutionQueue.length,0);assert.equal(W.currentQueueItem(),null);assert.equal(JSON.stringify(b.S.getDay(day).tasks),tasks);assert.equal(JSON.stringify(b.S.data().ledger),ledger);assert.equal(P.elapsed(run,now+60000),10000);
 W.clearExecCore(now+1000);assert.equal(P.state().sessions.length,1);
});
test('failed clear save retries persistence without replaying the stop operation',async()=>{
 const {b,A,P,W,refs}=await setup(),now=Date.now();P.startRef(refs[0],now-10000);await b.S.save();b.options.idbFails=true;
 await assert.rejects(A.commit(()=>W.clearExecCore(now)),/尚未保存/);b.options.idbFails=false;
 await A.commit(()=>{throw Error('must not replay');});assert.equal(b.S.data().memoExecutionQueue.length,0);assert.equal(P.state().sessions[0].chunks.length,1);assert.equal(P.state().sessions[0].chunks[0].end,now);
});
for(const paused of [false,true])test('manual update preserves '+(paused?'paused':'running')+' execution and same cross-day chunks',async()=>{
 const {b,P,refs}=await setup(),start=Date.parse('2026-11-16T03:59:00+08:00');const run=P.startRef(refs[0],start);if(paused)P.pauseCore(run,start+120000);await b.S.save();
 const u=H.updatesHarness(b);await new Promise(r=>setImmediate(r));u.waiting();assert.equal(await u.U.apply(false),false);assert.equal(u.posted.length,0);
 const before=JSON.stringify(b.S.data().memoSchedule.sessions);assert.equal(await u.U.apply(true),true);assert.equal(JSON.stringify(b.S.data().memoSchedule.sessions),before);assert.equal(u.posted.length,1);
 const c=H.browser({shared:b});await c.S.load();const h=H.scheduleHarness(c),restored=h.P.state().sessions.find(s=>s.id===run.id);assert.equal(restored.status,paused?'paused':'running');assert.equal(restored.chunks.length,1);assert.equal(h.P.elapsed(restored,start+180000),paused?120000:180000);
});
test('update save failure and concurrent timer changes block activation without ending time',async()=>{
 const {b,P,refs}=await setup(),now=Date.now();const run=P.startRef(refs[0],now-1000);await b.S.save();const u=H.updatesHarness(b);await new Promise(r=>setImmediate(r));u.waiting();b.options.idbFails=true;assert.equal(await u.U.apply(true),false);assert.equal(u.posted.length,0);assert.equal(run.status,'running');
 b.options.idbFails=false;await b.S.save();b.ctx.App.backup.snap=async()=>{P.pauseCore(run,now);return {id:'snap'};};assert.equal(await u.U.apply(true),false);assert.equal(u.posted.length,0);assert.equal(run.status,'paused');
});

test('explicit end advances queue but pause preserves the active task and time',async()=>{
 const {b,P,W,refs,day}=await setup(),now=Date.now();
 const run=P.startRef(refs[0],now-10000);P.pauseCore(run,now-5000);
 assert.equal(W.currentQueueItem().ref.id,'a');assert.equal(P.state().floatPausedSessionId,run.id);
 assert.equal(W.waitingQueue(),null);
 P.endExecutionCore(refs[0],now);
 assert.equal(run.status,'ended');assert.equal(P.elapsed(run,now+60000),5000);
 assert.equal(W.waitingQueue().ref.id,'b');assert.deepEqual(Array.from(b.S.data().memoExecutionQueue,x=>x.ref.id),['b','c']);
 assert.equal(!!b.S.getDay(day).tasks.ideal[0].done,false);
 assert.equal(P.state().sessions.some(x=>x.ref.id==='b'),false);
});
test('ending a task outside the queue selects the first queued item without creating time',async()=>{
 const {b,P,W,refs,day}=await setup(),now=Date.now(),outside={kind:'task',id:'other',day,list:'ideal'};
 b.S.getDay(day).tasks.ideal.push({id:'other',text:'other'});
 const run=P.startRef(outside,now-10000);P.pauseCore(run,now-5000);
 assert.equal(P.state().floatPausedSessionId,run.id);
 assert.equal(W.currentQueueItem().ref.id,'a');P.endExecutionCore(outside,now);
 assert.equal(W.waitingQueue().ref.id,'a');assert.equal(P.state().sessions.length,1);
 assert.equal(P.state().floatDismissed,false);
});

test('smart estimate tracks remaining time, pause, switch, resume, explicit edits and overrun without writing manual plans',async()=>{
 const {b,P,refs,day}=await setup(),at=Date.parse(day+'T14:00:00+08:00'),min=60000,task=P.find(refs[0]);
 task.estimatedMinutes=120;P.find(refs[1]).estimatedMinutes=45;
 P.savePlan({ref:refs[0],day,type:'span',start:at+180*min,end:at+200*min,title:'manual'});
 const original=JSON.stringify(P.state().items),a=P.startRef(refs[0],at);
 const ranges=(now)=>Array.from(P.smartPlans(day,now),p=>[p.title,(p.start-at)/min,(p.end-at)/min,p.live]);
 assert.deepEqual(ranges(at),[['a',0,120,true]]);
 P.pauseCore(a,at+30*min);
 assert.deepEqual(ranges(at+45*min),[['a',0,120,false]]);
 assert.equal(P.smartPlans(day,at+45*min)[0].frozen,true);assert.equal(P.elapsed(a,at+45*min),30*min);
 await b.S.save();const restored=H.browser({shared:b});await restored.S.load();const rp=H.scheduleHarness(restored).P;assert.equal(rp.smartPlans(day,at+45*min)[0].end,at+120*min);assert.equal(rp.smartPlans(day,at+45*min)[0].frozen,true);
 const other=P.startRef(refs[1],at+45*min);
 assert.deepEqual(ranges(at+45*min),[['a',0,30,false],['b',45,90,true]]);
 P.startRef(refs[0],at+60*min);
 assert.equal(other.status,'paused');
 assert.deepEqual(ranges(at+60*min),[['a',0,30,false],['b',45,60,false],['a',60,150,true]]);
 task.estimatedMinutes=90;P.refreshSmartEstimate(refs[0],at+70*min);
 assert.deepEqual(ranges(at+70*min).at(-1),['a',60,120,true]);
 assert.deepEqual(ranges(at+130*min).at(-1),['a',60,120,true]);
 P.stopRef(refs[0],at+135*min);assert.deepEqual(ranges(at+135*min).at(-1),['a',60,120,false]);
 assert.equal(P.elapsed(a,at+135*min),105*min);assert.equal(JSON.stringify(P.state().items),original);
 assert.equal(P.state().sessions.length,2);
 await b.S.save();const c=H.browser({shared:b});await c.S.load();const h=H.scheduleHarness(c);
 assert.deepEqual(Array.from(h.P.smartPlans(day,at+135*min),p=>[p.title,(p.start-at)/min,(p.end-at)/min,p.live]),ranges(at+135*min));
});
test('smart prediction crosses 04:00 without duplicating actual minutes or fabricating old forecasts',async()=>{
 const {b,P,refs,day}=await setup(),next=b.ctx.App.memoCore.shiftDay(day,1),start=Date.parse(next+'T03:50:00+08:00'),min=60000;
 P.find(refs[0]).estimatedMinutes=30;const a=P.startRef(refs[0],start);
 assert.equal(P.smartPlans(day,start).length,1);assert.equal(P.smartPlans(next,start).length,1);
 assert.equal(P.dayExecutionMs(next,start),0);P.pauseCore(a,start+15*min);
 assert.equal(P.smartPlans(next,start+15*min)[0].end,start+30*min);assert.equal(P.smartPlans(next,start+15*min)[0].frozen,true);
 P.stopRef(refs[0],start+20*min);assert.equal(P.smartPlans(next,start+20*min)[0].end,start+15*min);
 assert.equal(P.dayExecutionMs(day,start+15*min),10*min);assert.equal(P.dayExecutionMs(next,start+15*min),5*min);
 P.state().sessions.push({id:'old-no-forecast',ref:refs[1],title:'old',status:'ended',chunks:[{start:start-60*min,end:start-50*min}]});
 assert.equal(P.smartPlans(day,start+15*min).length,1);
});

test('resuming a frozen forecast clips only the old projection and schedules the remaining budget',async()=>{
 const {P,refs,day}=await setup(),at=Date.parse(day+'T14:00:00+08:00'),min=60000;
 P.find(refs[0]).estimatedMinutes=120;const a=P.startRef(refs[0],at);
 P.pauseCore(a,at+30*min);assert.equal(P.smartPlans(day,at+45*min)[0].end,at+120*min);
 P.startRef(refs[0],at+60*min);const plans=P.smartPlans(day,at+60*min);
 assert.deepEqual(Array.from(plans,p=>[(p.start-at)/min,(p.end-at)/min,p.live,p.frozen]),[[0,30,false,false],[60,150,true,false]]);
 assert.equal(P.elapsed(a,at+60*min),30*min);
 P.pauseCore(a,at+70*min);P.endExecutionCore(refs[0],at+90*min);
 assert.equal(P.smartPlans(day,at+90*min).at(-1).end,at+70*min);assert.equal(P.elapsed(a,at+90*min),40*min);
});

test('timeline labels avoid overlap and group dense labels without changing physical intervals',async()=>{
 const {P}=await setup();const events=Array.from({length:20},(_,i)=>({id:String(i),start:100+i/10,end:100.05+i/10,realEnd:100.05+i/10}));
 const before=JSON.stringify(events);for(const slots of [1,2]){const placements=P.timelineLabels(events,0,200,1.2,slots),visible=Array.from(placements.values()).filter(Boolean);assert.equal(placements.size,events.length);assert.equal(visible.flatMap(x=>Array.from(x.entries)).length,events.length);assert(visible.some(x=>x.entries.length>1));for(const a of visible){assert(a.y>=0&&a.y+26<=240);for(const b of visible)if(a!==b&&a.col===b.col)assert(a.y+29<=b.y||b.y+29<=a.y);}}
 assert.equal(JSON.stringify(events),before);
 const separated=P.timelineLabels([{id:'start',start:0,end:1},{id:'end',start:199,end:200}],0,200,1.2,1);assert.equal(separated.get('start').y,0);assert.equal(separated.get('end').y,214);
});

test('switch to a task without an estimate clears the saved forecast without losing paused actual time',async()=>{
 const {b,P,refs,day}=await setup(),at=Date.parse(day+'T14:00:00+08:00'),min=60000;
 P.find(refs[0]).estimatedMinutes=120;
 const a=P.startRef(refs[0],at);P.pauseCore(a,at+10*min);
 assert.equal(P.smartPlans(day,at+20*min)[0].frozen,true);
 const next=P.startRef(refs[1],at+20*min);
 assert.equal(next.status,'running');assert.equal(next.chunks[0].smartEnd,undefined);
 assert.equal(P.state().floatPausedSessionId,undefined);
 assert.equal(a.chunks[0].smartEnd,at+10*min);
 assert.equal(P.elapsed(a,at+25*min),10*min);
 assert.deepEqual(Array.from(P.smartPlans(day,at+25*min),p=>[p.title,p.end,p.frozen]),[['a',at+10*min,false]]);
 P.pauseCore(next,at+25*min);P.startRef(refs[0],at+30*min);
 assert.equal(P.smartPlans(day,at+30*min).at(-1).end,at+140*min);
 assert.equal(P.smartPlans(day,at+30*min)[0].end,at+10*min);
 await b.S.save();const c=H.browser({shared:b});await c.S.load();const h=H.scheduleHarness(c);
 assert.equal(h.P.smartPlans(day,at+30*min)[0].end,at+10*min);
});
