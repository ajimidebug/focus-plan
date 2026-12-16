'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function fixture(){
 let today='2026-12-14',id=0;
 const notes={},tasks={},timers={},flow={startedDay:'2026-12-01',copies:{}},d={days:{},ledger:[],memoNotes:notes,memoEvents:[],memoProjects:[],daily:[],checkins:[]};
 const A={store:{data:()=>d,uid:()=>String(++id)},memoCore:{userDay:()=>today,validDate:x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x),read:k=>notes[k],segments:n=>[n],exportBlocks:b=>b.map(n=>n.text).join(''),naturalDay:t=>new Date(t+8*3600000).toISOString().slice(0,10)},memoFlow:{state:()=>flow,queues:()=>[]},memoFinance:{column:(day,list)=>{const items=tasks[day]?.[list]||[];return {items,done:items.filter(x=>x.done).length,total:items.length};},postingDay:e=>e.date,ledgerText:e=>e.note},memoSchedule:{executionIndex:()=>timers},memoThree:{rounds:()=>[],pending:()=>[],projection:()=>({rows:[]})},memoGantt:{model:()=>({rows:[]}),deadlines:()=>[]}};
 vm.runInNewContext(fs.readFileSync('js/memo-report.js','utf8'),{window:{App:A}});
 const add=(day,title,done=false)=>{d.days[day]={};const x={id:JSON.stringify(['task',title,day]),title,kind:'task',done,target:true,note:''};((tasks[day]||={}).ideal||=[]).push(x);return x;};
 const note=(day,text)=>notes[day]={text,revision:(notes[day]?.revision||0)+1};
 const q=(mode='delta',day=today)=>A.memoReport.compactQuote(day,mode);
 const copy=q=>{A.memoReport.stageCompact(q);Object.assign(flow.copies,q.snapshots);flow.lastCopy={id:q.id};};
 const send=copy;
 return {A,d,flow,add,note,q,copy,send,today:day=>{today=day;},tasks,timers};
}
test('same-day copy preserves full current state and cumulative historical changes; next day advances automatically',()=>{
 const x=fixture(),past='2026-12-13',day='2026-12-14';
 x.add(past,'昨日任务');x.note(past,'昨天正文');x.add(day,'今日任务');x.note(day,'今日正文');
 x.today(past);x.copy(x.q());
 x.today(day);x.note(past,'昨天正文\n跨日新增');const first=x.q();assert.match(first.text,/跨日新增/);assert(!first.text.includes('昨天正文'));assert.match(first.text,/今日任务/);
 x.copy(first);const again=x.q();assert.match(again.text,/跨日新增/);assert.match(again.text,/今日正文/);x.copy(again);
 x.today('2026-12-15');assert(!x.q().text.includes('跨日新增'));
});
test('same-day full snapshot retains tasks, notes and removed identities',()=>{
 const x=fixture(),day='2026-12-14',a=x.add(day,'任务甲'),b=x.add(day,'任务乙');x.note(day,'原文');
 x.copy(x.q());assert.match(x.q().text,/任务甲/);assert.match(x.q().text,/原文/);
 a.done=true;b.note='新备注';x.note(day,'替换后的正文');x.add(day,'任务丙');
 const q=x.q();assert.match(q.text,/✓ 理想 任务甲/);assert.match(q.text,/新备注/);assert.match(q.text,/随手记全文/);x.copy(q);
 a.done=false;x.tasks[day].ideal.splice(1,1);const next=x.q();assert.match(next.text,/○ 理想 任务甲/);assert.match(next.text,/移除该日记录/);x.copy(next);assert.match(x.q().text,/移除该日记录/);
});
test('historical preview cannot replace current cross-day checkpoint',()=>{
 const x=fixture(),day='2026-12-14';x.add(day,'今天任务');x.copy(x.q());
 const old=x.flow.compactDaily.latest.id;const p=x.q('compact','2026-12-13');x.copy(p);
 assert.equal(x.flow.compactDaily.latest.id,old);assert.match(x.q().text,/今天任务/);
});
test('old completion records and old Gantt tasks never reappear merely because an old row changed',()=>{
 const x=fixture(),past='2026-11-02',day='2026-12-14';
 const old=x.add(past,'张八旧任务',true),edit=x.add(past,'历史备注修订');
 x.d.memoEvents.push({id:'old-event',kind:'task',sourceId:'old',sourceDay:past,noteDay:past,title:'张八旧完成事件',at:'2026-11-02T08:00:00Z',active:true});
 const gantt={key:'once:old',title:'张八旧甘特',start:20759,end:20759,inferred:true,achieved:true,task:{doneAt:'2026-11-02T08:00:00Z'}};
 x.A.memoGantt.model=()=>({rows:[gantt]});
 x.flow.reportFacts={days:{[past]:JSON.parse(JSON.stringify(x.A.memoReport.facts(past)))},ledger:{},execution:{}};
 edit.note='新历史备注';x.add(day,'今日保留');
 for(let i=0;i<200;i++)x.d.memoEvents.push({id:'old-'+i,kind:'task',sourceId:'old-'+i,sourceDay:past,noteDay:past,title:'古早完成-'+i,at:'2026-11-02T08:00:00Z',active:true});
 const q=x.q();assert.match(q.text,/新历史备注/);assert(!q.text.includes('张八'));assert(!q.text.includes('古早完成'));
 x.copy(q);assert(!x.q().text.includes('张八'));assert.match(x.q().text,/新历史备注/);
 x.today('2026-12-15');assert(!x.q().text.includes('新历史备注'));
});
test('old pending checkpoint from previous user day migrates without confirmation and history status projections do not reappear',()=>{
 const x=fixture(),past='2026-11-02',yesterday='2026-12-13',day='2026-12-14',task=x.add(past,'历史推进',true);
 task.id=JSON.stringify(['project','repeat-id',past]);task.kind='project';
 const stamp=Date.parse(past+'T08:00:00+08:00');
 x.timers[past]={actualMs:60000,segments:[{id:'old-timer:0',title:'旧任务｜名称',start:stamp,end:stamp+60000,status:'未完成',rawStart:stamp,rawEnd:stamp+60000,ongoing:false,clipped:false,overlap:false}]};
 x.today(yesterday);const prev=x.q();x.flow.compactPending=prev.compactDaily.latest;x.today(day);
 task.title='全局项目改名';task.note='全局备注';x.timers[past].segments[0].title='改名｜后的任务';x.timers[past].segments[0].status='已完成';
 const next=x.q();assert(!next.text.includes('全局项目改名'));assert(!next.text.includes('改名｜后的任务'));
 x.copy(next);assert(!x.flow.compactPending);
 x.timers[past].segments[0].end+=1000;x.timers[past].actualMs+=1000;
 assert.match(x.q().text,/改名｜后的任务/);
});
test('current plan changes stay in every same-day copy and expire on the next day',()=>{
 const x=fixture(),past='2026-12-13',day='2026-12-14';
 const row={key:'once:plan-test',title:'既有甘特',start:20800,end:20801,inferred:false,achieved:false,task:{}};
 x.A.memoGantt.model=()=>({rows:[row]});x.today(past);x.copy(x.q());x.today(day);
 assert(!x.q().text.includes('既有甘特'));row.title='新增计划变化';x.copy(x.q());assert.match(x.q().text,/新增计划变化/);
 x.today('2026-12-15');assert(!x.q().text.includes('新增计划变化'));
});
test('unknown ancient note is not replayed and changed historical lines avoid unchanged old prose',()=>{
 const x=fixture(),past='2026-11-02',yesterday='2026-12-13';
 x.note(past,'久远原文\n中间一行\n保持原文');assert(!x.q().text.includes('久远原文'));
 x.today(yesterday);x.copy(x.q());x.today('2026-12-14');x.note(past,'久远原文\n修改中间一行\n保持原文');
 const q=x.q();assert.match(q.text,/修改中间一行/);assert(!q.text.includes('久远原文'));assert(!q.text.includes('保持原文'));
});
test('yesterday without a prior copy remains available across same-day repeats',()=>{
 const x=fixture();x.note('2026-12-13','昨天尚未复制');const first=x.q();assert.match(first.text,/昨天尚未复制/);x.copy(first);assert.match(x.q().text,/昨天尚未复制/);
 x.today('2026-12-15');assert(!x.q().text.includes('昨天尚未复制'));
});
