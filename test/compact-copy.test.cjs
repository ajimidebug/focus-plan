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
 const send=q=>{copy(q);A.memoReport.confirmCompactCore(q.id);};
 return {A,d,flow,add,note,q,copy,send,today:day=>{today=day;},tasks,timers};
}
test('unsent initial historical note is never lost on another copy',()=>{
 const x=fixture();x.note('2026-12-13','旧日补记');x.add('2026-12-14','今日任务');
 const first=x.q();assert.match(first.text,/旧日补记/);x.copy(first);
 const again=x.q();assert.match(again.text,/旧日补记/);x.send(again);
 assert(!x.q().text.includes('旧日补记'));
});
test('same-day full snapshot retains unchanged tasks and notes, and distinguishes removal',()=>{
 const x=fixture(),day='2026-12-14',a=x.add(day,'任务甲'),b=x.add(day,'任务乙');x.note(day,'原文');
 x.send(x.q());assert.match(x.q().text,/任务甲/);assert.match(x.q().text,/原文/);
 a.done=true;b.note='新备注';x.note(day,'替换后的正文');x.add(day,'任务丙');
 const q=x.q();assert.match(q.text,/✓ 理想 任务甲/);assert.match(q.text,/新备注/);assert.match(q.text,/随手记全文/);assert.match(q.text,/任务丙/);x.copy(q);
 assert.match(x.q().text,/任务丙/);x.send(x.q());a.done=false;x.tasks[day].ideal.splice(1,1);
 const next=x.q();assert.match(next.text,/○ 理想 任务甲/);assert.match(next.text,/移除该日记录/);
});
test('cross-day confirmation and historical preview cannot replace sent baseline',()=>{
 const x=fixture(),day='2026-12-14';x.add(day,'旧任务');x.note(day,'旧正文');x.send(x.q());
 const old=x.flow.compactConfirmed.id;x.today('2026-12-15');x.note(day,'旧正文\n跨日追加');x.add('2026-12-15','新任务');
 const p=x.q('compact',day);x.copy(p);assert.throws(()=>x.A.memoReport.confirmCompactCore(p.id));assert.equal(x.flow.compactConfirmed.id,old);
 const next=x.q();assert.match(next.text,/跨日追加/);assert.match(next.text,/新任务/);x.send(next);assert(!x.q().text.includes('跨日追加'));
});

test('repeat same day sends full selected-day timers and notes, but only changed plans and history',()=>{
 const x=fixture(),day='2026-12-14',prior='2026-12-13';
 x.add(day,'当天任务保留');x.note(day,'当天笔记完整');x.add(prior,'旧任务不重复');
 const stamp=Date.parse(day+'T08:00:00+08:00');
 x.timers[day]={actualMs:60000,segments:[{id:'stable-timer:0',title:'当天计时保留',start:stamp,end:stamp+60000,status:'未完成',rawStart:stamp,rawEnd:stamp+60000,ongoing:false,clipped:false,overlap:false}]};
 const row={key:'once:plan-test',title:'未变化甘特',start:20800,end:20801,inferred:false,achieved:false,task:{note:''}};
 x.A.memoGantt.model=()=>({rows:[row]});
 const first=x.q();assert.match(first.text,/未变化甘特/);x.send(first);
 const again=x.q();assert.match(again.text,/当天任务保留/);assert.match(again.text,/当天计时保留/);assert.match(again.text,/当天笔记完整/);assert(!again.text.includes('未变化甘特'));assert(!again.text.includes('旧任务不重复'));
 row.title='已修改甘特';x.note(prior,'旧日补记新内容');
 const changed=x.q();assert.match(changed.text,/已修改甘特/);assert.match(changed.text,/旧日补记新内容/);x.copy(changed);
 assert.match(x.q().text,/已修改甘特/);x.send(x.q());assert(!x.q().text.includes('已修改甘特'));assert(!x.q().text.includes('旧日补记新内容'));
});
