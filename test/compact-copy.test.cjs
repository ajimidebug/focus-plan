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
test('confirmed delta, same-name identities, completion, removal and note revisions',()=>{
 const x=fixture(),day='2026-12-14',a=x.add(day,'任务甲'),b=x.add(day,'任务乙');x.note(day,'原文');
 x.send(x.q());assert(!x.q().text.includes('任务甲'));
 a.done=true;b.note='新备注';x.note(day,'替换后的正文');x.add(day,'任务丙');
 const q=x.q();assert.match(q.text,/完成：✓ 理想 任务甲/);assert.match(q.text,/新备注/);assert.match(q.text,/随手记修订/);assert.match(q.text,/任务丙/);x.copy(q);
 assert.match(x.q().text,/任务丙/);x.send(x.q());a.done=false;x.tasks[day].ideal.splice(1,1);
 const next=x.q();assert.match(next.text,/撤销／恢复待做/);assert.match(next.text,/移除该日记录/);
});
test('cross-day confirmation and historical preview cannot replace sent baseline',()=>{
 const x=fixture(),day='2026-12-14';x.add(day,'旧任务');x.note(day,'旧正文');x.send(x.q());
 const old=x.flow.compactConfirmed.id;x.today('2026-12-15');x.note(day,'旧正文\n跨日追加');x.add('2026-12-15','新任务');
 const p=x.q('compact',day);x.copy(p);assert.throws(()=>x.A.memoReport.confirmCompactCore(p.id));assert.equal(x.flow.compactConfirmed.id,old);
 const next=x.q();assert.match(next.text,/跨日追加/);assert.match(next.text,/新任务/);x.send(next);assert(!x.q().text.includes('跨日追加'));
});
