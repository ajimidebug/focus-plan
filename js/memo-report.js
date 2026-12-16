/* Copy-only task summaries. No report is inserted in handwritten notes. */
(function(){'use strict';const A=window.App,S=()=>A.store,M=()=>A.memoCore;
function legacyReport(day,legacyGoals=false,finance=true){const d=S().data(),lines=['===== 用户日 '+day+' · 任务汇总 =====','以下为当前保存记录，不是完整操作日志；复制不代表已发送或归档。'];let any=false;
for(const [list,name] of [['required','必做'],['ideal','理想'],['extra','长期拓展']]){const rows=[];
(d.days[day]?.tasks[list]||[]).filter(t=>!t.fromQueue&&!t.fromDaily&&!t.memoProjectId).forEach(t=>rows.push({t,done:!!t.done,status:t.memoMovedTo?'已重新安排':t.memoDismissed?'不再安排':t.done?'已完成':'未完成'}));
A.memoFlow.queues().forEach(t=>{if(t.assignment?.day===day&&t.assignment.list===list&&!t.memoDismissed)rows.push({t,done:!!t.doneAt,status:t.doneAt?'已完成':'未完成'});(t.assignmentHistory||[]).filter(h=>h.day===day&&h.list===list).forEach(()=>rows.push({t,done:false,status:'已重新安排'}));});
(d.memoProjects||[]).filter(p=>(p.memoCategoryDays?.[day]||'extra')===list&&(p.createdDay?p.createdDay<=day:!!p.days?.[day]||day===M().userDay())&&(!p.archived||p.days?.[day])).forEach(t=>rows.push({t,done:!!t.days?.[day],status:t.days?.[day]?'本日推进已完成':'本日推进未完成'}));
if(finance&&A.memoFinance)A.memoFinance.plans(day).filter(x=>x.r.list===list && x.r.target>0).forEach(x=>rows.push({t:{id:'habit:'+x.it.id,text:x.it.text+'（打卡 '+x.n+'/'+x.r.target+'次）'},done:x.n>=x.r.target,status:x.n>=x.r.target?'打卡达标':'打卡未达标'}));
const active=rows.filter(x=>!['已重新安排','不再安排'].includes(x.status));lines.push('【'+name+'】'+(rows.length?'完成 '+active.filter(x=>x.done).length+'/'+active.length:'无任务记录'));if(rows.length)any=true;
const seen=new Set();rows.forEach(({t,done,status})=>{const key=t.id+status;if(seen.has(key))return;seen.add(key);const rr=A.memoReview?.round(t.memoReviewRoundId);lines.push((done?'✓ ':'○ ')+t.text+(rr?'（第'+rr.n+'轮，原定 '+M().naturalDay(rr.due)+' '+M().clock(rr.due)+'）':'')+'〔'+status+(t.backfillDay?'；补记实际完成日 '+t.backfillDay:'')+(t.originalDay?'；原安排 '+t.originalDay:'')+'〕');});}
if(finance&&A.memoFinance){const f=A.memoFinance.summary(day);lines.push(f.text);if(f.any)any=true;const p=A.memoFinance.plans(day);if(p.length)lines.push('【打卡安排】',...p.map(x=>x.it.text+'：'+x.n+'/'+x.r.target+'次 · '+({required:'必做',ideal:'理想',extra:'长期'}[x.r.list])));}
const habits=(d.checkins||[]).filter(t=>t.days?.[day]);if(habits.length){any=true;lines.push('【习惯打卡】');habits.forEach(t=>lines.push(t.text+'：'+t.days[day]+'次'));}
const goals=A.memoGoals?.at(day)||[];if(goals.length){any=true;lines.push('【截止目标】');goals.forEach(g=>lines.push(legacyGoals?g.name+'：'+g.current+'/'+g.total+g.unit+'；截止 '+g.due:g.name+'；截止 '+g.due));}return {text:lines.join('\n'),any};}
function days(){const d=S().data(),keys=new Set([...Object.keys(d.days),...Object.keys(d.memoNotes||{}),...d.ledger.map(e=>e.date),...(d.memoHabitPlans||[]).map(p=>p.from)]);A.memoFlow.queues().forEach(t=>{if(t.assignment?.day)keys.add(t.assignment.day);(t.assignmentHistory||[]).forEach(h=>{if(h.day)keys.add(h.day);});});(d.memoGoals||[]).forEach(g=>(g.history||[]).forEach(h=>keys.add(h.day)));return [...keys].filter(M().validDate).sort();}
// Facts and ledger checkpoints deliberately exclude derived closing balances and presentation.
const clone=x=>JSON.parse(JSON.stringify(x));
const stable=x=>JSON.stringify(x);
function column(day,list){
 if(A.memoFinance?.column)return A.memoFinance.column(day,list);
 const items=A.memoSchedule.columnItems(day,list).map(x=>({id:A.memoSchedule.key(x.ref),title:x.task.text,note:x.task.note||'',done:x.done,target:true,kind:x.ref.kind,backfillDay:x.task.backfillDay||'',originalDay:x.task.originalDay||''}));
 return {items,done:items.filter(x=>x.done).length,total:items.length,label:items.length?items.filter(x=>x.done).length+'/'+items.length:'暂无任务'};
}
function reviewFacts(day){return (S().data().memoReview?.rounds||[]).filter(r=>M().userDay(r.due)===day||r.at&&M().userDay(r.at)===day).map(r=>({id:r.id,n:r.n,title:r.title||A.memoReview?.series(r.seriesId)?.text||'',due:r.due,status:r.status,result:r.result,at:r.at||null,...(r.backfillDay?{reportedDay:r.backfillDay}:{})})).sort((a,b)=>a.id.localeCompare(b.id));}
function facts(day){const fact={three:A.memoThree?.projection(day).rows.map(x=>({id:x.id,title:x.text,done:x.done,delayed:x.delayed,note:x.task?.note||''}))||[],columns:['required','ideal','extra'].map(k=>({list:k,items:column(day,k).items.slice().sort((a,b)=>a.id.localeCompare(b.id))})),habits:(S().data().checkins||[]).filter(t=>t.days?.[day]).map(t=>({id:t.id,title:t.text,count:t.days[day]})).sort((a,b)=>a.id.localeCompare(b.id)),goals:(A.memoGoals?.at(day)||[]).map(g=>({id:g.id,name:g.name,due:g.due})).sort((a,b)=>String(a.id).localeCompare(String(b.id)))};const notes=(S().data().memoEvents||[]).filter(e=>e.active&&e.sourceDay===day&&e.remark?.trim()).map(e=>({id:e.id,remark:e.remark}));if(notes.length)fact.completionRemarks=notes;const periods=(S().data().memoRecurrence?.occurrences||[]).filter(o=>o.day===day).map(o=>({id:o.id,status:o.status,reason:o.reason||''}));if(periods.length)fact.periods=periods;const reviews=reviewFacts(day);if(reviews.length)fact.reviews=reviews;return fact;}
function planFacts(day){
 const rounds=(A.memoThree?.rounds?.()||[]).filter(r=>r.end>=day).map(r=>A.memoThree.projection(r.start)).filter(p=>p?.round).map(p=>({start:p.round.start,end:p.round.end,historical:p.historical,future:!!p.future,rows:p.rows.map(x=>({id:x.id,title:x.text,done:x.done,delayed:x.delayed,note:p.historical?x.note||'':x.task?.note||'',due:x.due||'',manual:!!x.manual,kind:x.kind,overallDone:!!x.overallDone}))}));
 const gantt=(A.memoGantt?.model().rows||[]).map(x=>({id:x.key,title:x.title,start:x.start===null?'':new Date(x.start*86400000).toISOString().slice(0,10),end:x.end===null?'':new Date(x.end*86400000).toISOString().slice(0,10),inferred:x.inferred,done:x.achieved,note:x.task.note||'',completedAt:x.task.memoGanttCompletedAt||x.task.doneAt||x.task.summary?.at||x.task.doneDay||''}));
 return {pending:(A.memoThree?.pending?.()||[]).map(x=>({title:x.text,note:x.note||'',due:x.due||''})),rounds,gantt,deadlines:A.memoGantt?.deadlines()||[]};
}
function planLines(day){
 const p=planFacts(day),lines=[];
 for(const r of p.rounds){lines.push('【轮次计划 '+r.start+' — '+r.end+(r.future?' · 预排':r.historical?' · 已关闭结果':'')+'】');if(!r.rows.length)lines.push('暂无任务');for(const x of r.rows){lines.push((x.done?'✓ ':'○ ')+x.title+'〔'+(r.future?'预排':x.kind==='project'?(x.overallDone?'项目已达成':x.done?'本轮已推进':'本轮未推进'):x.done?'已完成':'未完成')+(x.delayed?'；延期':'')+(x.due?'；截止 '+x.due:'')+(x.manual?'；手动安排':'')+'〕');if(x.note?.trim())lines.push('  任务备注：'+x.note);}}
 if(p.pending.length)lines.push('【轮次待安排 · 未完成】',...p.pending.map(x=>x.title+(x.due?'；截止 '+x.due:'')+(x.note?'\n  任务备注：'+x.note:'')));
 if(p.gantt.length){lines.push('【甘特计划 · 复制时状态】');for(const x of p.gantt){lines.push((x.done?'✓ ':'○ ')+x.title+'〔'+(x.done?'已完成':'未完成')+'；'+(x.start?x.start+' — ':'')+(x.end?x.end+(x.inferred?' · 任务安排日':' · 截止'):'未排期')+'〕');if(x.note?.trim())lines.push('  任务备注：'+x.note);}}
 if(p.deadlines.length)lines.push('【计划截止事项 · 复制时状态】',...p.deadlines.map(x=>x.due+' · '+x.title+(x.done?' · 已完成':'')));
 return lines;
}
function report(day,legacyGoals=false,finance=true,includePlan=true){
 if(legacyGoals)return legacyReport(day,true,finance);
 const lines=['===== 用户日 '+day+' · 任务汇总 =====','以下为当前保存记录；执行时段按片段编号及起止区间去重，复制不代表已发送或归档。'];let any=false;
 for(const [list,name] of [['required','必做'],['ideal','理想'],['extra','长期拓展']]){
  const c=column(day,list);lines.push('【'+name+'】'+(c.total?'完成 '+c.label:c.label));
  if(c.items.length)any=true;
  c.items.forEach(x=>{lines.push((x.done?'✓ ':'○ ')+x.title+'〔'+(x.deferredTo?(x.deferredClosed?'已补记至':'未完成；已延期至')+x.deferredTo:x.kind==='checkin'?(x.mode==='punch'?'监督记录 '+x.count+'次':x.count+'/'+x.goal+'次 · '+(x.target?(x.done?'打卡达标':'打卡未达标'):'选做，无完成目标')):x.done?'已完成':'未完成')+(x.backfillDay?'；补记实际完成日 '+x.backfillDay:'')+(x.originalDay?'；原安排 '+x.originalDay:'')+'〕');if(x.note?.trim())lines.push('  任务备注：'+x.note);});
 }
 if(includePlan)for(const line of planLines(day))lines.push(line);
 const review=reviewFacts(day);if(review.length){any=true;lines.push('【间隔复习 · 轮次说明，不另计时长】',...review.map(r=>r.title+' · 第'+r.n+'轮 · 原定 '+M().naturalDay(r.due)+' '+M().clock(r.due)+' · '+({pending:'待复习',done:'已完成',cancelled:'已取消'}[r.status])+(r.at?' · '+(r.reportedDay?'补记日 '+r.reportedDay+'，录入 ':'实际 ')+M().naturalDay(r.at)+' '+M().clock(r.at):'')+(r.result?' · '+({no:'未掌握',partial:'部分掌握',yes:'已掌握'}[r.result]):'')));}
 const periods=(S().data().memoRecurrence?.occurrences||[]).filter(o=>o.day===day);if(periods.length){any=true;lines.push('【固定周期 · 期次说明，不另计时长】',...periods.map(o=>o.id+' · '+({pending:'未完成',done:'已完成',skipped:'已跳过，未完成',retired:'安排已调整'}[o.status])+(o.reason?'；'+o.reason:'')));}
 if(finance&&A.memoFinance){const f=A.memoFinance.postingSummary(day);lines.push(f.text);if(f.any)any=true;}
 const remarks=(S().data().memoEvents||[]).filter(e=>e.active&&e.sourceDay===day&&e.remark?.trim());if(remarks.length){any=true;lines.push('【本次完成备注】',...remarks.map(e=>e.title+'：'+e.remark));}
 const habits=(S().data().checkins||[]).filter(t=>t.days?.[day]);
 if(habits.length){any=true;lines.push('【习惯打卡】');for(const t of habits)lines.push(t.text+'：'+t.days[day]+'次');}
 const goals=A.memoGoals?.at(day)||[];
 if(goals.length){any=true;lines.push('【截止目标】');for(const g of goals)lines.push(g.name+'；截止 '+g.due);}
 return {text:lines.join('\n'),any};
}
function stripFinance(text){return String(text).replace(/【积分汇总】[\s\S]*?(?=【打卡安排】|【习惯打卡】|【截止目标】|$)/,'');}
function ledgerSnapshot(e){return {id:e.id,at:e.at||null,date:e.date||null,type:e.type||'',points:Number(e.points)||0,note:e.note||'',effectiveAt:e.effectiveAt||null,refundOf:e.refundOf||null,itemSnapshot:e.itemSnapshot||null};}
function ledgerDay(e){return A.memoFinance?.postingDay(e)||e.date;}
const emptyExecution=()=>({segments:[],actualMs:0});
function executionText(day,x,now,revision=false){
 const clock=at=>M().naturalDay(at)+' '+new Date(at+8*3600000).toISOString().slice(11,19);
 const span=ms=>Math.floor(ms/60000)+'分'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'秒';
 const lines=['===== 用户日 '+day+' · '+(revision?'执行明细修订（替换此前该日执行明细）':'执行明细')+' =====',
  '北京时间04:00分日；快照截至 '+clock(now)+'。同编号及重合区间不重复累计；运行中片段以后续快照替换。'];
 const groups=new Map();
 x.segments.forEach(c=>{if(!groups.has(c.taskKey))groups.set(c.taskKey,[]);groups.get(c.taskKey).push(c);});
 groups.forEach(cs=>{
  lines.push(cs[0].title+'〔'+(cs.some(c=>c.ongoing)?'进行中':cs[0].status)+'〕');
  cs.forEach((c,i)=>lines.push((i+1)+'. '+clock(c.start)+' — '+clock(c.end)+'｜'+span(c.end-c.start)+'〔片段 '+c.id+'〕'+
   (c.ongoing?'〔进行中；结束点为复制时刻〕':'')+(c.clipped?'〔按用户日截取；原始起点 '+clock(c.rawStart)+(c.rawEnd!==null?'，终点 '+clock(c.rawEnd):'')+'〕':'')+(c.overlap?'〔与其他片段重合，合计已去重〕':'')));
  lines.push('该任务当日有效合计：'+span(A.memoSchedule.unionMs(cs)));
 });
 if(!x.segments.length)lines.push('本用户日无可列出的有效计时片段；旧快照另列，不推测缺失起止点。');
 for(const chunk of x.unverified || [])lines.push(chunk.title+'｜'+clock(chunk.start)+'开始〔片段 '+chunk.id+'〕结束时间待核对，暂未计入。');
 lines.push('本用户日有效合计（跨任务重合已去重）：'+span(x.actualMs));
 return lines.join('\n');
}
function attach(q){
 const now=Date.parse(q.at),executions=A.memoSchedule.executionIndex(now,q.day);
 const f=A.memoFlow.state(),same=f.factCarry?.day===M().userDay()&&f.factCarry.selected===q.day;
 const base=clone(same?f.factCarry.base:f.reportFacts||{version:1,days:{},ledger:{}}),current={version:1,days:{...base.days},ledger:{...base.ledger}};
 // First use seeds unknown historical copy state, without dumping all old timers.
 const tracked=base.execution!==undefined;
 if(!tracked)base.execution=clone(executions);
 current.execution={...base.execution};
 const prior=f.reportCarry?.day===M().userDay()&&f.reportCarry.selected===q.day?f.reportCarry.base:(f.reportCopies||{});
 const selected=report(q.day,false,false);
 const finance=A.memoFinance?.postingSummary(q.day).text;
 const reportSnapshots={[q.day]:selected.text+(finance?'\n'+finance:'')};
 const reportBase=clone(prior),lines=[selected.text,executionText(q.day,executions[q.day]||emptyExecution(),now)];
 if(finance)lines.push(finance);
 for(const day of [...new Set([...Object.keys(base.execution),...Object.keys(executions),q.day])].filter(k=>M().validDate(k)&&k<=q.day).sort()){
  const next=executions[day]||emptyExecution(),old=base.execution[day]||emptyExecution();
  current.execution[day]=next;
  if(tracked&&day!==q.day&&stable(old)!==stable(next))lines.push(executionText(day,next,now,true));
 }
 const dates=new Set([...days(),...['daily','memoProjects','checkins'].flatMap(k=>(S().data()[k]||[]).flatMap(t=>Object.keys(t.days||{}))),q.day,...Object.keys(f.reportFacts?.days||{}),...Object.keys(f.reportCopies||{})]);
 for(const day of [...dates].filter(k=>M().validDate(k)&&k<=q.day).sort()){
  const fact=facts(day);current.days[day]=fact;
  if(day===q.day)continue;
  let changed;
  if(base.days[day]!==undefined)changed=stable(base.days[day])!==stable(fact);
  else if(f.reportFacts||same)changed=report(day,false,false,false).any;
  else {
   const old=prior[day];
   changed=old!==undefined?![legacyReport(day).text,legacyReport(day,true).text,legacyReport(day,false,false).text,legacyReport(day,true,false).text,report(day).text].some(t=>stripFinance(t)===stripFinance(old)):!!f.reportCopies&&report(day,false,false,false).any;
   // Preserve the actual old baseline through repeated copies on this user day.
   if(old===undefined)reportBase[day]=changed?'':report(day,false,false,false).text;
  }
  if(changed){
   const revision=report(day,false,false,false).text;
   reportSnapshots[day]=revision;
   lines.push(revision.replace('· 任务汇总','· 任务汇总修订（替换此前汇总）'));
  }
  if(!f.reportFacts&&!same)base.days[day]=changed?{legacyPending:day}:clone(fact);
 }
 const ledger=Object.fromEntries(Object.values(base.ledger).filter(e=>ledgerDay(e)>q.day).map(e=>[e.id,e]));
 S().data().ledger.filter(e=>typeof e.id==='string'&&e.id&&(ledgerDay(e)<=q.day||base.ledger[e.id]&&ledgerDay(base.ledger[e.id])<=q.day)).forEach(e=>ledger[e.id]=ledgerSnapshot(e));
 if(!f.reportFacts&&!same)base.ledger=clone(ledger);
 current.ledger=ledger;
 const financial=[];
 if(f.reportFacts||same){
  for(const id of new Set([...Object.keys(base.ledger),...Object.keys(ledger)])){
   const old=base.ledger[id],next=ledger[id];if(stable(old)===stable(next))continue;
   if(next&&ledgerDay(next)===q.day&&!old)continue; // Already listed in the selected day's flow.
   const describe=e=>A.memoFinance?A.memoFinance.ledgerText(e):stable(e);
   financial.push(!old?'新增：'+describe(next):!next?'撤回已移除流水：'+describe(old):'修订前：'+describe(old)+'\n修订后：'+describe(next));
  }
 }
 if(financial.length)lines.push('【积分流水补记／修订 · 仅以下受影响记录】\n'+financial.join('\n'));
 const supplements=(S().data().memoEvents||[]).filter(e=>e.active&&e.kind!=='cancellation'&&(e.sourceDay===q.day||e.noteDay===q.day||q.snapshots[e.noteDay])&&e.timing?.executionText&&!q.text.includes(e.timing.executionText));
 if(supplements.length)lines.push('【已保存执行快照 · 历史引用；与上述执行明细同编号或区间不重复累计】\n'+supplements.map(e=>e.title+'〔完成记录 '+e.id+'〕\n'+e.timing.executionText).join('\n'));
 return Object.assign(q,{text:lines.join('\n\n')+'\n\n'+q.text,reportSnapshots,reportBase,factSnapshot:current,factBase:base});
}
function mark(q){
 if(!q.reportSnapshots)return;const f=A.memoFlow.state();
 f.reportCopies=Object.assign({},f.reportCopies,q.reportSnapshots);f.reportCarry={day:M().userDay(),selected:q.day,base:q.reportBase};
 if(q.factSnapshot){f.reportFacts=clone(q.factSnapshot);f.factCarry={day:M().userDay(),selected:q.day,base:clone(q.factBase)};}
}
// Compact exports use successful-copy snapshots with a fixed user-day baseline.
// The original full-copy path and its red-line semantics stay intact.
const names={required:'必做',ideal:'理想',extra:'长期'};
const sym=x=>x?'✓':'○';
const idText=x=>{try{const p=JSON.parse(x);if(Array.isArray(p))return p.slice(0,2).join(':');}catch{}return String(x);};
const clockFull=at=>M().naturalDay(at)+' '+new Date(at+8*3600000).toISOString().slice(11,19);
const minutes=ms=>Math.floor(ms/60000)+'分'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'秒';
const notePart=x=>x?.trim()?'｜备注：'+x:'';
const keyOf=(...parts)=>JSON.stringify(parts.map(String));
function put(map,parts,text){map[keyOf(...parts)]=text;}
function taskLine(x,list){
 return sym(x.done)+' '+names[list]+' '+x.title+(x.kind==='checkin'?'｜'+(x.mode==='punch'?'监督 '+x.count+'次':x.count+'/'+x.goal+'次'+(!x.target?'（选做）':'')):'')+
 (x.deferredTo?'｜'+(x.deferredClosed?'原安排结束':'延期至')+x.deferredTo:'')+(x.originalDay?'｜原安排 '+x.originalDay:'')+(x.backfillDay?'｜补记 '+x.backfillDay:'')+notePart(x.note);
}
function compactPlan(day){
 const map=Object.create(null),p=planFacts(day);
 for(const r of p.rounds){
  const scope=r.start+'~'+r.end;
  put(map,['轮次',r.start],scope+'｜'+(r.future?'预排':r.historical?'已关闭':'开放')+'｜'+r.rows.filter(x=>x.done).length+'/'+r.rows.length);
  for(const x of r.rows)put(map,['轮次任务',r.start,x.id],sym(x.done)+' '+scope+' '+x.title+(x.delayed?'｜延期':'')+(x.due?'｜截止 '+x.due:'')+(x.manual?'｜手动':'')+(x.kind==='project'?'｜'+(x.overallDone?'项目已达成':x.done?'本轮已推进':'本轮未推进'):'')+notePart(x.note));
 }
 for(const x of A.memoThree?.pending?.()||[])put(map,['轮次待安排',x.id],x.text+(x.due?'｜截止 '+x.due:'')+notePart(x.note||x.task?.note));
 for(const x of p.gantt)put(map,['甘特',x.id],sym(x.done)+' '+x.title+'｜'+(x.start?x.start+'~':'')+(x.end?x.end+(x.inferred?'（安排日）':'（截止）'):'未排期')+notePart(x.note));
 for(const x of p.deadlines){
  const match=p.gantt.find(g=>g.id===x.key&&g.end===x.due&&!g.inferred&&g.done===!!x.done);
  if(!match)put(map,['截止',x.key||x.id||x.title],x.due+' '+sym(x.done)+' '+x.title);
 }
 return {rows:map,gantt:p.gantt};
}
function compactDay(day,execution,dayLedger,events,fact){
 const rows=Object.create(null);
 for(const c of fact.columns)for(const x of c.items)put(rows,['任务',x.id],taskLine(x,c.list));
 for(const x of fact.three||[])put(rows,['本轮任务',x.id],sym(x.done)+' '+x.title+(x.delayed?'｜延期':'')+notePart(x.note));
 const habitIds=new Set(fact.columns.flatMap(c=>c.items.filter(x=>x.kind==='checkin').map(x=>x.id)));
 for(const x of fact.habits)if(!habitIds.has('habit:'+x.id))put(rows,['打卡',x.id],x.title+' '+x.count+'次');
 for(const x of fact.goals)put(rows,['目标',x.id],x.name+'｜截止 '+x.due);
 for(const x of fact.reviews||[])put(rows,['复习',x.id],x.title+' 第'+x.n+'轮｜原定 '+x.due+'｜'+({pending:'待复习',done:'完成',cancelled:'取消'}[x.status]||x.status)+(x.at?'｜实际 '+x.at:'')+(x.reportedDay?'｜补记日 '+x.reportedDay:'')+(x.result?'｜'+({no:'未掌握',partial:'部分掌握',yes:'已掌握'}[x.result]||x.result):''));
 for(const x of fact.periods||[])put(rows,['周期',x.id],({pending:'未完成',done:'已完成',skipped:'已跳过（未完成）',retired:'安排调整'}[x.status]||x.status)+(x.reason?'｜'+x.reason:''));
 const n=M().read(day),rendered=n?M().exportBlocks(M().segments(n)):'';
 for(const e of events){
  if(e.kind==='cancellation')continue;
  const when=e.at?String(e.at):'时间未知';
  const timing=e.timing?.executionText;
  // Historical completion snapshots may carry facts absent from live segments.
  const supplement=timing&&!rendered.includes(timing)&&(!Array.isArray(e.timing?.segments)||e.timing.segments.some(c=>!execution.segments.some(x=>x.id===c.id&&x.start<=c.start&&x.end>=c.end)));
  put(rows,['完成记录',e.id],(e.active?'✓ ':'↶ ')+e.title+'｜'+when+'｜来源 '+e.kind+':'+e.sourceId+(e.sourceDay!==day?'｜任务日 '+e.sourceDay:'')+(e.undoneAt?'｜撤销 '+e.undoneAt:'')+notePart(e.remark)+(supplement?'\n历史执行快照（与片段去重）：'+timing:''));
 }
 for(const c of execution.segments)put(rows,['计时',c.id],c.title+'｜'+clockFull(c.start)+'~'+clockFull(c.end)+'｜'+minutes(c.end-c.start)+'｜'+c.status+(c.ongoing?'（截至复制时）':'')+(c.clipped?'｜原界 '+clockFull(c.rawStart)+'~'+(c.rawEnd===null?'未结束':clockFull(c.rawEnd)):'')+(c.overlap?'｜重叠去重':''));
 for(const c of execution.unverified||[])put(rows,['待核计时',c.id],c.title+'｜'+clockFull(c.start)+'开始；结束待核，不计时');
 for(const [i,e] of dayLedger.entries())put(rows,['积分',e.id||'旧流水:'+i],(A.memoFinance?.ledgerText(e)||stable(e))+(A.memoFinance?.postingDay(e)?'':'｜入账日不明，按行为日列示')+(e.refundOf?'｜撤销关联 '+e.refundOf:''));
 const stats=fact.columns.map(c=>{const t=c.items.filter(x=>x.target);return names[c.list]+' '+t.filter(x=>x.done).length+'/'+t.length;}).join('｜');
 const amounts=dayLedger.filter(e=>A.memoFinance?.postingDay(e)===day).map(e=>Number(e.points)||0),financial={income:amounts.filter(n=>n>0).reduce((a,b)=>a+b,0),expense:-amounts.filter(n=>n<0).reduce((a,b)=>a+b,0),net:amounts.reduce((a,b)=>a+b,0),unknown:dayLedger.filter(e=>!A.memoFinance?.postingDay(e)).length};
 return {rows,note:{text:n?.text||'',rendered,revision:n?.revision||0},summary:stats+'｜有效计时 '+minutes(execution.actualMs)+(financial?'｜积分 +'+financial.income+' / −'+financial.expense+' / 净 '+financial.net+(financial.unknown?'；未知入账 '+financial.unknown:''):'')};
}
function compactCheckpoint(p){
 const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
 const map=x=>object(x)&&Object.values(x).every(v=>typeof v==='string')&&Object.keys(x).every(k=>{try{return Array.isArray(JSON.parse(k));}catch{return false;}});
 return p&&p.version===1&&typeof p.id==='string'&&M().validDate(p.day)&&Number.isFinite(Date.parse(p.at))&&object(p.snapshot?.days)&&map(p.snapshot.plan)&&Object.entries(p.snapshot.days).every(([day,v])=>M().validDate(day)&&object(v)&&map(v.rows)&&object(v.note)&&typeof v.note.rendered==='string'&&typeof v.note.text==='string'&&typeof v.summary==='string');
}
function compactDiff(old={},next={},full=false,plan=false){
 const lines=[];
 for(const key of Object.keys(next).sort()){
  const previous=old[key],value=next[key];
  if(!full&&previous===value)continue;
  const id=JSON.parse(key).map(idText).join('/');
  const action=full?'':previous===undefined?'＋ ':previous.startsWith('○ ')&&value.startsWith('✓ ')?'完成：':previous.startsWith('✓ ')&&value.startsWith('○ ')?'撤销／恢复待做：':'更新：';
  lines.push(action+value+'〔'+id+'〕');
 }
 if(!full)for(const key of Object.keys(old).sort())if(!Object.hasOwn(next,key))lines.push((plan?'移出当前计划范围／移除：':'移除该日记录（可能改期或删除）：')+old[key]+'〔'+JSON.parse(key).map(idText).join('/')+'〕');
 return lines;
}
const emptyNote=()=>({text:'',rendered:'',revision:0});
const prevDay=day=>new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
const dayStart=day=>Date.parse(day+'T04:00:00+08:00');
const stamp=value=>typeof value==='number'?value:Date.parse(M().validDate(value)?value+'T04:00:00+08:00':value);
const keyParts=key=>JSON.parse(key);
function repeatKind(key){
 const [kind,id]=keyParts(key);
 if(kind==='打卡')return 'habit';
 if(kind==='任务'&&id.startsWith('habit:'))return 'habit';
 if(kind==='任务'){try{const p=JSON.parse(id);if(['project','daily','checkin'].includes(p[0]))return p[0];}catch{}}
 return '';
}
// Historical rows are compared by business facts, not live labels or global
// configuration projected retroactively onto earlier days.
function historicalValue(key,value){
 const [kind]=keyParts(key),repeat=repeatKind(key);
 if(repeat==='habit')return value.match(/｜(?:监督 )?(\d+)(?:\/\d+)?次/)?.[1]??value.match(/ (\d+)次$/)?.[1]??value;
 if(repeat)return value.startsWith('✓ ')?'done':'pending';
 if(kind==='完成记录')return value.split('\n历史执行快照（与片段去重）：')[0];
 if(kind==='计时'){const interval=value.match(/｜(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d~\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)｜(\d+分\d{2}秒)(?=｜)/);return interval?interval[1]+'｜'+interval[2]:value;}
 if(kind==='待核计时')return value.match(/｜(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)开始/)?.[1]??value;
 return value;
}
function historicalDiff(before={},after={}){
 const left=Object.create(null),right=Object.create(null);
 for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
  const a=before[key],b=after[key],kind=keyParts(key)[0],repeat=repeatKind(key);
  // Round projections belong to the round plan, not every past day.
  if(kind==='本轮任务')continue;
  if(a===undefined&&repeat&&['0','pending'].includes(historicalValue(key,b)))continue;
  if(b===undefined&&repeat&&['0','pending'].includes(historicalValue(key,a)))continue;
  if(a!==undefined&&b!==undefined&&historicalValue(key,a)===historicalValue(key,b))continue;
  if(a!==undefined)left[key]=a;if(b!==undefined)right[key]=b;
 }
 return compactDiff(left,right);
}
// On upgrade, compare only types with an actual legacy baseline. Seed
// unknown old records from their present value, rather than call them new.
function migrationDay(day,next,f,execution,events,selected,cutoff){
 const oldFact=f.reportFacts?.days?.[day],oldExecution=f.reportFacts?.execution?.[day],oldLedger=f.reportFacts?.ledger;
 const hasFacts=Array.isArray(oldFact?.columns)&&Array.isArray(oldFact?.habits)&&Array.isArray(oldFact?.goals);
 const recent=day>=prevDay(selected),priorCopy=f.copyCarry?.day===selected&&f.copyCarry?.selectedDay===selected?f.copyCarry.baseline?.[day]:f.copies?.[day];
 const pending=f.compactPending?.historyPending?.[day],note=M().read(day);
 const old=compactDay(day,oldExecution||emptyExecution(),oldLedger?Object.values(oldLedger).filter(e=>ledgerDay(e)===day):[],[],hasFacts?oldFact:{columns:[],habits:[],goals:[]}).rows;
 const rows=Object.assign(Object.create(null),next.rows),eventMap=new Map(events.map(e=>[e.id,e]));
 for(const key of new Set([...Object.keys(rows),...Object.keys(old)])){
  const [kind,id]=keyParts(key),e=eventMap.get(id),known=kind==='完成记录'?false:['计时','待核计时'].includes(kind)?!!oldExecution:kind==='积分'?!!oldLedger:hasFacts;
  if(known){if(Object.hasOwn(old,key))rows[key]=old[key];else delete rows[key];continue;}
  // A dated event can be proven new even if it refers to a very old task.
  if(kind==='完成记录'&&e&&(stamp(e.at)>cutoff||stamp(e.undoneAt)>cutoff)){delete rows[key];continue;}
  if(recent&&!priorCopy)delete rows[key];
 }
 let before=next.note;
 const oldPrefix=pending?.note&&typeof pending.noteBase==='string'?{rendered:pending.noteBase,text:'',revision:0}:priorCopy;
 if(oldPrefix&&typeof oldPrefix.rendered==='string'){
  // Legacy copies may already have advanced today's marker. Without its
  // original prefix, only recent/actually edited notes can be recovered.
  if(pending?.note&&stamp(oldPrefix.at)>=dayStart(selected)&&!f.copyCarry?.baseline?.[day]&&typeof pending.noteBase!=='string'){
   if(recent||stamp(note?.updatedAt)>=cutoff)before=emptyNote();
  }else before={text:oldPrefix.text||'',rendered:oldPrefix.rendered,revision:oldPrefix.revision||0};
 }else if(recent||stamp(note?.updatedAt)>=cutoff)before=emptyNote();
 return {rows,note:before,summary:next.summary};
}
function initialPlanBase(plan,day,cutoff){
 const rows=Object.create(null),gantt=new Map(plan.gantt.map(x=>[x.id,x]));
 for(const [key,value] of Object.entries(plan.rows)){
  const [kind,id]=keyParts(key),x=gantt.get(id);
  // Current/future plans and newly finished items form the initial context.
  // Do not export years of completed routine tasks or stale inferred dates.
  if(x&&(kind==='甘特'||kind==='截止')){
   const at=stamp(x.completedAt);
   if(x.done&&!(Number.isFinite(at)?at>=cutoff:x.end&&x.end>=prevDay(day)))rows[key]=value;
   else if(!x.done&&x.inferred&&x.end&&x.end<prevDay(day)&&!x.id.startsWith('project:'))rows[key]=value;
  }
 }
 return rows;
}
function planChanges(before,plan,day,full,cutoff){
 const next=plan.rows,initial=initialPlanBase(plan,day,cutoff);
 if(full)return compactDiff({},Object.fromEntries(Object.entries(next).filter(([k])=>!Object.hasOwn(initial,k))),true,true);
 const left={...before};
 // Finished rounds falling outside the date scope are not deleted tasks.
 for(const key of Object.keys(left)){
  const [kind,start]=keyParts(key);
  if((kind==='轮次'||kind==='轮次任务')&&!Object.hasOwn(next,key)){
   const header=before[keyOf('轮次',start)],end=header?.match(/^\d{4}-\d\d-\d\d~(\d{4}-\d\d-\d\d)/)?.[1];
   if(end&&end<day)delete left[key];
  }
 }
 return compactDiff(left,next,false,true);
}
function noteDelta(before,after){
 if(before===after)return '';
 if(before&&after.startsWith(before))return '随手记新增：\n'+after.slice(before.length);
 if(!before)return '随手记新增／此前无可比基准：\n'+(after||'（空）');
 const a=before.split('\n'),b=after.split('\n');let first=0,last=0;
 while(first<Math.min(a.length,b.length)&&a[first]===b[first])first++;
 while(last<Math.min(a.length,b.length)-first&&a[a.length-1-last]===b[b.length-1-last])last++;
 const removed=a.slice(first,a.length-last),added=b.slice(first,b.length-last);
 return '随手记修订（原第 '+(first+1)+' 行起，替换 '+removed.length+' 行为 '+added.length+' 行）：\n'+(removed.length?'原：\n'+removed.join('\n')+'\n':'')+'新：\n'+(added.join('\n')||'（删除）');
}
function compactQuote(day,mode='delta'){
 const f=A.memoFlow.state(),today=M().userDay(),now=Date.now(),at=new Date(now).toISOString(),sendable=day===today;
 const saved=f.compactDaily;
 if(saved&&(!compactCheckpoint(saved.latest)||!compactCheckpoint(saved.base)||saved.day!==saved.latest.day))throw Error('复制基准异常，请保留备份并使用原始全文');
 // The latest successful recommended copy from an earlier user day is the
 // baseline. Same-day copies keep the immutable baseline chosen at first copy.
 const legacy=[f.compactPending,f.compactConfirmed].filter(p=>compactCheckpoint(p)&&p.day<day).sort((a,b)=>stamp(b.at)-stamp(a.at))[0];
 const fixed=sendable&&saved?.day===day;
 const previous=sendable?(fixed?saved.base:saved?.latest?.day<day?saved.latest:legacy):null;
 const baseline=previous?.snapshot,baseAt=previous?.at||new Date(dayStart(prevDay(day))).toISOString();
 const cutoff=Math.min(stamp(baseAt),dayStart(day)),migration=!baseline;
 const execution=A.memoSchedule.executionIndex(now,day),d=S().data(),ledger=Object.create(null),events=Object.create(null);
 for(const e of d.ledger||[]){const k=ledgerDay(e);if(M().validDate(k)&&k<=day)(ledger[k]||=[]).push(e);}
 for(const e of d.memoEvents||[]){const k=e.noteDay||e.sourceDay;if(M().validDate(k)&&k<=day)(events[k]||=[]).push(e);}
 const dates=new Set([...days(),...Object.keys(execution),...Object.keys(ledger),...Object.keys(events),...Object.keys(baseline?.days||{}),...Object.keys(f.reportFacts?.days||{}),...Object.keys(f.copies||{}),...['daily','memoProjects','checkins'].flatMap(k=>(d[k]||[]).flatMap(t=>Object.keys(t.days||{}))),...(d.memoRecurrence?.occurrences||[]).map(o=>o.day),day]);
 const plan=compactPlan(day),snapshot={days:Object.create(null),plan:plan.rows},baseSnapshot=baseline?clone(baseline):{days:Object.create(null),plan:initialPlanBase(plan,day,cutoff)},snapshots={},lines=[
  '===== '+day+' · '+(mode==='compact'?'精简全文':'当天全文＋增量更新')+' · '+at+' =====',
  '北京时间04:00分日；✓完成 ○待做 ↶撤销；当天为完整状态，历史与计划按标识更新；移除不等于完成。'+(migration?'首次建立复制基准，未知旧历史不整日补发。':'跨日基准：'+baseAt+'；同日重复制基准不变。')
 ];
 for(const k of [...dates].filter(x=>M().validDate(x)&&x<=day).sort()){
  const fact=facts(k),ex=execution[k]||emptyExecution(),next=compactDay(k,ex,ledger[k]||[],events[k]||[],fact),current=k===day;
  snapshot.days[k]=next;
  let prior=baseSnapshot.days[k];
  if(migration&&!current){prior=sendable?migrationDay(k,next,f,ex,events[k]||[],day,cutoff):next;baseSnapshot.days[k]=prior;}
  if(migration&&current){prior={rows:next.rows,note:emptyNote(),summary:''};baseSnapshot.days[k]=prior;}
  const rows=current?compactDiff({},next.rows,true):historicalDiff(prior?.rows,next.rows);
  // Within a day the full snapshot itself is authoritative; explicit removals
  // since the preceding copy are helpful but never interpreted as completion.
  const lastCurrent=fixed?saved.latest.snapshot.days[k]:prior;
  const knownCurrent={...prior?.rows,...lastCurrent?.rows};
  if(current)for(const key of Object.keys(knownCurrent).sort())if(!Object.hasOwn(next.rows,key))rows.push('移除该日记录（可能改期或删除）：'+knownCurrent[key]+'〔'+keyParts(key).map(idText).join('/')+'〕');
  const beforeNote=prior?.note?.rendered||'',note=current?'随手记全文（替换该日）：\n'+(next.note.rendered||'（空）'):noteDelta(beforeNote,next.note.rendered);
  if(rows.length||note||current){
   if(!current&&rows.length)rows.unshift('历史记录变化（仅更新下列记录）');
   lines.push('【'+k+'】'+next.summary,...rows);
   if(note){lines.push(note);snapshots[k]=next.note;}
  }
 }
 const changes=planChanges(baseSnapshot.plan,plan,day,mode==='compact'||!sendable,cutoff);
 if(changes.length)lines.push('【轮次／甘特／截止变化】',...changes);
 lines.push('复制不代表已发送或归档；未列历史记录沿用原状态。');
 const id=S().uid(),checkpoint={version:1,id,day,at,snapshot};
 if(sendable){const oldCurrent=baseSnapshot.days[day];baseSnapshot.days[day]={...snapshot.days[day],rows:{...oldCurrent?.rows,...snapshot.days[day].rows}};}
 const baseCheckpoint={version:1,id:previous?.id||'baseline:'+day,day:previous?.day||day,at:baseAt,snapshot:baseSnapshot};
 return {id,day,at,text:lines.join('\n'),snapshots,compactDaily:sendable?{day,base:baseCheckpoint,latest:checkpoint}:null};
}
function stageCompact(quote){
 if(!quote.compactDaily)return;
 const f=A.memoFlow.state();f.compactDaily=clone(quote.compactDaily);
 // These are superseded derived copy checkpoints, never original user data.
 delete f.compactPending;delete f.compactConfirmed;
}
A.memoReport={report,legacyReport,facts,executionText,attach,mark,compactQuote,stageCompact,compactDiff};})();

