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
 const gantt=(A.memoGantt?.model().rows||[]).map(x=>({id:x.key,title:x.title,start:x.start===null?'':new Date(x.start*86400000).toISOString().slice(0,10),end:x.end===null?'':new Date(x.end*86400000).toISOString().slice(0,10),inferred:x.inferred,done:x.achieved,note:x.task.note||''}));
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
// Compact exports use a separate, explicit sent checkpoint. The older full-copy
// path and its migration/red-line semantics stay intact. These are projections only.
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
 return map;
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
function compactQuote(day,mode='delta'){
 const f=A.memoFlow.state(),today=M().userDay(),now=Date.now(),at=new Date(now).toISOString(),sendable=day===today;
 const confirmed=sendable?f.compactConfirmed:null;
 if(confirmed&&!compactCheckpoint(confirmed))throw Error('增量发送基准异常，请使用原始全文并保留备份');
 const old=confirmed?.snapshot,full=mode==='compact'||!old||!sendable;
 const execution=A.memoSchedule.executionIndex(now,day),d=S().data(),ledger=Object.create(null),events=Object.create(null);
 for(const e of d.ledger||[]){const k=ledgerDay(e);if(M().validDate(k)&&k<=day)(ledger[k]||=[]).push(e);}
 for(const e of d.memoEvents||[]){const k=e.noteDay||e.sourceDay;if(M().validDate(k)&&k<=day)(events[k]||=[]).push(e);}
 const dates=new Set([...days(),...Object.keys(execution),...Object.keys(ledger),...Object.keys(events),...Object.keys(old?.days||{}),...Object.keys(f.reportFacts?.days||{}),...Object.keys(f.copies||{}),...['daily','memoProjects','checkins'].flatMap(k=>(d[k]||[]).flatMap(t=>Object.keys(t.days||{}))),...(d.memoRecurrence?.occurrences||[]).map(o=>o.day),day]);
 const pendingHistory=!old&&sendable?f.compactPending?.historyPending||{}:{},historyPending={},snapshot={days:Object.create(null),plan:compactPlan(day)},snapshots={},lines=[
  '===== '+day+' · '+(full?'精简全文':'当天全文＋增量更新')+' · 批次 '+at+' =====',
  '北京时间04:00分日；✓完成 ○待做 ↶撤销；按标识替换更新，移除不等于完成。计时按片段及区间去重。'+(old?'基准：'+confirmed.at+(full?'；当前日与计划为完整状态，历史仅列变化。':'；当前日为完整状态，替换此前该日汇总与笔记；计划和历史仅列变化，未列者沿用此前状态。'):'首次建立当前日基准；旧历史并非已确认发送，仅补带旧复制基准可识别的变化及流程启用后的未复制笔记。')
 ];
 for(const k of [...dates].filter(x=>M().validDate(x)&&x<=day).sort()){
  const fact=facts(k),ex=execution[k]||emptyExecution(),next=compactDay(k,ex,ledger[k]||[],events[k]||[],fact);
  snapshot.days[k]=next;
  const prior=old?.days[k],current=k===day,legacyFact=f.reportFacts?.days?.[k],legacyExecution=f.reportFacts?.execution?.[k],legacyCopy=f.copies?.[k];
  const initialHistorical=!old&&!current;
  const legacyLedger=f.reportFacts?.ledger;
  const oldLedger=legacyLedger?Object.values(legacyLedger).filter(e=>ledgerDay(e)===k):[];
  const oldFinanceChanged=!!legacyLedger&&stable(oldLedger.map(ledgerSnapshot).sort((a,b)=>String(a.id||'').localeCompare(String(b.id||''))))!==stable((ledger[k]||[]).map(ledgerSnapshot).sort((a,b)=>String(a.id||'').localeCompare(String(b.id||''))));
  const historyChanged=!!legacyFact&&stable(legacyFact)!==stable(fact)||!!legacyExecution&&stable(legacyExecution)!==stable(ex)||oldFinanceChanged;
  const carryRows=!!pendingHistory[k]?.rows,carryNote=!!pendingHistory[k]?.note;
  const rows=initialHistorical?(historyChanged||carryRows?compactDiff({},next.rows,true):[]):compactDiff(prior?.rows,next.rows,current||!prior);
  // The selected user day is always self-contained. Explicitly distinguish
  // a removed item from a completed one without duplicating unchanged rows.
  if(current&&prior)for(const key of Object.keys(prior.rows).sort())if(!Object.hasOwn(next.rows,key))rows.push('移除该日记录（可能改期或删除）：'+prior.rows[key]+'〔'+JSON.parse(key).map(idText).join('/')+'〕');
  const beforeNote=prior?.note?.rendered??(initialHistorical?legacyCopy?.rendered||'':'');
  const noteChanged=next.note.rendered!==beforeNote;
  const emitNote=current||carryNote||(noteChanged&&(!initialHistorical||legacyCopy||k>=f.startedDay));
  if(initialHistorical&&(historyChanged||carryRows||emitNote))historyPending[k]={rows:historyChanged||carryRows,note:emitNote};
  if(rows.length||emitNote||current||initialHistorical&&(historyChanged||carryRows)){
   if(initialHistorical&&(historyChanged||carryRows))rows.unshift('历史汇总修订（本日任务／流水／计时状态以此为准）');
   lines.push('【'+k+'】'+next.summary,...rows);
   if(emitNote){
    const append=!current&&!carryNote&&beforeNote&&next.note.rendered.startsWith(beforeNote);
    lines.push((current?'随手记全文（替换该日）：':append?'随手记新增：':beforeNote?'随手记修订（替换该日）：':'随手记全文：')+'\n'+(append?next.note.rendered.slice(beforeNote.length):next.note.rendered||'（空）'));
    snapshots[k]=next.note;
   }
  }
 }
 const plan=compactDiff(old?.plan,snapshot.plan,full,true);
 if(plan.length)lines.push('【轮次／甘特／截止变化】',...plan);
 if(!full&&!plan.length)lines.push('计划无变化。');
 lines.push('以上为所选用户日完整保存状态及计划／历史差异，非完整操作日志；复制不代表已发送或归档。');
 const id=S().uid();
 return {id,day,at,text:lines.join('\n'),snapshots,compactSnapshot:sendable?snapshot:null,historyPending};
}
function stageCompact(quote){
 if(quote.compactSnapshot)A.memoFlow.state().compactPending={version:1,id:quote.id,at:quote.at,day:quote.day,snapshot:clone(quote.compactSnapshot),historyPending:clone(quote.historyPending||{})};
}
function confirmCompactCore(id){
 const f=A.memoFlow.state(),p=f.compactPending;
 if(f.compactConfirmed?.id===id)return;
 if(!compactCheckpoint(p)||p.id!==id||f.lastCopy?.id!==id)throw Error('只能确认最近一次增量／精简复制；请重新复制');
 f.compactConfirmed={version:p.version,id:p.id,at:p.at,day:p.day,snapshot:p.snapshot};delete f.compactPending;
}
A.memoReport={report,legacyReport,facts,executionText,attach,mark,compactQuote,stageCompact,confirmCompactCore,compactDiff};})();

