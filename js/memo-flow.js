/* Explicit assignments, prospective overdue rules and copy checkpoints. */
(function () {
  'use strict';
  const A = window.App, S = () => A.store, M = () => A.memoCore;
  const clone = x => JSON.parse(JSON.stringify(x));
  function state() {
    const f = S().data().memoFlow;
    if (!f || f.version !== 1 || !M().validDate(f.startedDay) || !Array.isArray(f.settlements) || !f.copies || typeof f.copies !== 'object' || Array.isArray(f.copies) || !Number.isFinite(f.rate) || f.rate<=0 || !Number.isFinite(f.penalty) || f.penalty<0 || !Number.isFinite(f.dailyCap) || f.dailyCap<0) throw new Error('新流程记录异常，请先下载备份');
    return f;
  }
  function enableCore(now = Date.now()) {
    if (S().data().memoFlow !== undefined) return state();
    return S().data().memoFlow = { version: 1, startedDay: M().userDay(now), enabledAt: new Date(now).toISOString(), penalty: 2, dailyCap: 10, rate: 2, settlements: [], copies: {} };
  }
  function queues() { const d = S().data(); return (d.queue || []).concat(d.queueDone || []); }
  function assignment(id) { return queues().find(t => t.id === id)?.assignment; }
  function assigned(day, list) { return queues().filter(t => !t.memoDismissed && t.assignment?.day === day && (!list || t.assignment.list === list)); }
  // Historical copies never resolve to an active task for rendering or counting.
  function deferred(day,list){
    const out=[],d=S().data();
    (d.days[day]?.tasks[list]||[]).filter(t=>!t.fromQueue&&!t.fromDaily&&!t.memoProjectId&&!A.memoReview?.hidden(t,list)&&t.memoMovedTo?.kind==='task'&&t.memoMovedTo.day!==day).forEach(t=>{
      const ref={kind:'task',id:t.id,day,list},found=A.memoSchedule.resolve(ref);
      const automatic=t.memoDeferred?.reason==='automatic'||(!t.memoDeferred?.reason&&(t.memoAutoCarry?.origin===day||!!(t.overdueEventId&&t.originalDay===day)));
      out.push({task:t,ref,done:false,deferred:true,automatic,toDay:t.memoMovedTo.day,currentRef:found?.ref||t.memoMovedTo,closed:t.memoMovedTo.day<day,legacy:!t.memoDeferred});
    });
    queues().forEach(t=>{
      if(A.memoReview?.hidden(t,list))return;
      if(t.assignment?.day===day)return;
      const steps=(t.assignmentHistory||[]).concat(t.assignment?[t.assignment]:[]),matches=[];
      steps.forEach((h,i)=>{if(h.day!==day||h.list!==list)return;const next=steps.slice(i+1).find(x=>x.day&&x.list);if(!next||next.day===day)return;
        const snapshot=h.snapshot||{id:t.id,text:t.text,points:t.points,note:t.note};
        const automatic=h.moveReason==='automatic'||(!h.moveReason&&(snapshot.memoAutoCarry?.origin===day||!!(snapshot.overdueEventId&&snapshot.originalDay===day)));
        matches.push({task:snapshot,ref:{kind:'queue',id:t.id,day,list},done:false,deferred:true,automatic,toDay:h.toDay||next.day,currentRef:{kind:'queue',id:t.id},closed:(h.toDay||next.day)<day,legacy:!h.snapshot});
      });
      if(matches.length)out.push(matches[matches.length-1]);
    });
    return out;
  }
  function updateCarryOnMove(task, reason) {
    if (reason === 'manual' && isCarried(task)) task.memoCarryReset = true;
    if (reason === 'automatic') delete task.memoCarryReset;
  }
  function moveRoundTask(found, day, list, target) {
    const {task, ref} = found, data = S().data(), schedule = A.memoSchedule, rounds = A.memoThree;
    const sourceDay = ref.day || task.assignment?.day;
    if (task.done || task.doneAt || task.archived || task.memoDismissed) throw Error('请先恢复未完成状态');
    if (!['task','queue','three'].includes(ref.kind)) throw Error('请选择一次性任务或单次复习期次');
    const entering = list === 'three' && target === 'task';
    const round = entering ? rounds.ensureRound(day) : null;
    const session = schedule.timing(ref).session;
    if (session && session.status !== 'ended' && (round ? round.start : day) > M().userDay()) {
      schedule.stopRef(ref);
    }
    if (entering && ref.kind === 'three') {
      rounds.assignDayCore(ref, day, round);
      return ref;
    }

    const toQueue = !entering && (target === 'queue' || task.roundSourceKind === 'queue');
    const destination = entering
      ? {kind:'three', id:task.id, list:'three'}
      : toQueue ? {kind:'queue', id:task.id} : {kind:'task', id:task.id, day, list};
    const destinationList = entering ? rounds.state().tasks : toQueue ? data.queue : S().getDay(day).tasks[list];
    const collides = entering || toQueue ? destinationList.some(item => item.id === task.id)
      : Object.values(S().getDay(day).tasks).some(items => items.some(item => item.id === task.id && !item.memoMovedTo));
    if (collides) throw Error('目标已经有同一项任务，请刷新');

    const redirects = rounds.state().redirects ||= {};
    const oldKey = schedule.locationKey(ref), newKey = schedule.locationKey(destination);
    delete redirects[newKey];
    redirects[oldKey] = destination;
    const sourceList = ref.kind === 'three' ? rounds.state().tasks : ref.kind === 'queue' ? data.queue : S().getDay(ref.day).tasks[ref.list];
    sourceList.splice(sourceList.indexOf(task), 1);

    if (entering) {
      const settings = S().settings();
      const oldList = ref.list || task.assignment?.list;
      const points = ref.kind === 'queue' ? settings.queuePoints ?? 5
        : oldList === 'required' ? 0 : oldList === 'ideal' ? settings.idealPoints ?? 1 : settings.extPoints ?? 5;
      task.points = Math.max(0, Number(task.points ?? points) || 0);
      task.estimatedMinutes = Number(task.estimatedMinutes) || 0;
      task.createdDay = task.createdDay || sourceDay || M().userDay();
      task.roundSourceKind = ref.kind;
      task.roundSelectedDay = day;
      task.originRound = round.index;
      task.roundIndex = round.index;
      task.done = false;
      if (task.assignment) {
        (task.assignmentHistory ||= []).push({...task.assignment, toDay:day});
        delete task.assignment;
      }
    } else {
      delete task.roundSourceKind;
      delete task.roundIndex;
      delete task.roundSelectedDay;
      delete task.carriedFrom;
      if (toQueue && target !== 'queue') task.assignment = {day,list,at:new Date().toISOString()};
      if (!toQueue) {
        for (const items of Object.values(S().getDay(day).tasks)) {
          const former = items.findIndex(item => item.id === task.id && item.memoMovedTo);
          if (former >= 0) items.splice(former, 1);
        }
      }
    }
    delete task.memoPlannedDueDay;
    updateCarryOnMove(task, 'manual');
    destinationList.push(task);
    schedule.invalidate();
    if (sourceDay) A.memoActions?.reconcileRewards?.(sourceDay);
    if (!entering && target !== 'queue') A.memoActions?.reconcileRewards?.(day);
    return destination;
  }
  function moveCore(ref, day, list, target = 'task', reason = 'manual') {
    if (!M().validDate(day) || !['required', 'ideal', 'extra', 'three'].includes(list)) throw new Error('请选择有效日期和任务栏目');
    const found = A.memoSchedule.resolve(ref); if (!found) throw new Error('任务已移动或删除');
    const t = found.task, r = found.ref;
    if (list === 'three' || r.kind === 'three') return moveRoundTask(found, day, list, target);
    if(reason==='manual'&&((r.day||t.assignment?.day)!==day||target==='queue'))delete t.memoPlannedDueDay;
    A.memoSchedule.invalidate?.();
    if (t.done || t.doneAt || t.archived || t.memoDismissed) throw new Error('请先恢复未完成状态');
    if (r.kind === 'queue') {
      if (target === 'queue') { const oldDay=t.assignment?.day;if(t.assignment){const old=clone(t.assignment);old.moveReason=reason;(t.assignmentHistory||(t.assignmentHistory=[])).push(old);}delete t.assignment;if(oldDay)A.memoActions?.reconcileRewards?.(oldDay);return; }
      if (t.assignment?.day === day && t.assignment.list === list) {
        updateCarryOnMove(t, reason);
        return;
      }
      const old=clone(t.assignment||{at:new Date().toISOString(),state:'待安排'});
      if(t.assignment&&t.assignment.day!==day){old.toDay=day;old.moveReason=reason;old.snapshot=clone(Object.assign({},t,{assignmentHistory:undefined,assignment:undefined}));}
      (t.assignmentHistory || (t.assignmentHistory = [])).push(old);
      const oldDay=t.assignment?.day;
      t.assignment = { day, list, at: new Date().toISOString() };
      updateCarryOnMove(t, reason);
      if(oldDay)A.memoActions?.reconcileRewards?.(oldDay);
      A.memoActions?.reconcileRewards?.(day);return;
    }
    if (r.kind !== 'task') throw new Error('每日推进项目不作为一次性任务移动');
    if (target === 'queue') {
      if (queues().some(q => q.id === t.id)) throw new Error('队列中已存在此任务');
      const q = clone(t); delete q.done; delete q.memoMovedTo;delete q.memoDeferred;
      (S().data().queue || (S().data().queue = [])).push(q);
      t.memoMovedTo = { kind: 'queue', id: q.id };A.memoActions?.reconcileRewards?.(r.day);return;
    }
    if (r.day === day && r.list === list) {
      updateCarryOnMove(t, reason);
      return;
    }
    const destination = S().getDay(day).tasks[list];
    if (r.day!==day && Object.values(S().getDay(day).tasks).flat().some(x => x.id === t.id && !x.memoMovedTo)) throw new Error('此任务已在目标日，请刷新');
    const next = clone(t);next.originalDay=t.originalDay||r.day;delete next.memoMovedTo;delete next.memoDeferred;
    updateCarryOnMove(next, reason);
    if (r.day === day) S().getDay(r.day).tasks[r.list] = S().getDay(r.day).tasks[r.list].filter(x => x.id !== t.id);
    else {t.memoMovedTo = { kind: 'task', id: t.id, day, list };t.memoDeferred={version:1,at:new Date().toISOString(),toDay:day,reason};}
    Object.values(S().getDay(day).tasks).forEach(items => { for(let i=items.length-1;i>=0;i--)if(items[i].id===t.id && items[i].memoMovedTo)items.splice(i,1); });
    destination.push(next);
    A.memoActions?.reconcileRewards?.(r.day);
    if(day!==r.day)A.memoActions?.reconcileRewards?.(day);
  }
  function scheduledDueDay(ref, day) {
    const found=A.memoSchedule.resolve(ref);if(!found)return day;
    const task=found.task;
    if(task.overdueEventId||task.memoPlannedDueDay)return task.memoPlannedDueDay||day;
    const key=A.memoSchedule.key(found.ref);
    return (S().data().memoSchedule?.items||[]).filter(p=>p.day===day&&p.type==='span'&&!p.deleted&&!p.suspendedByArchive&&!p.suspendedByBackfill&&!p.suspendedByReview&&Number.isFinite(p.end)&&p.end>p.start&&A.memoSchedule.key(p.ref)===key)
      .reduce((due,p)=>{const end=M().userDay(p.end);return end>due?end:due;},day);
  }
  function pendingBefore(today, fromDay = '') {
    const data = S().data(), out = [], lists = ['required', 'ideal'];
    const isPast = day => !!day && day >= fromDay && day < today;
    const canCarry = (task, list) => !task.done && !task.doneAt && !task.archived &&
      !task.memoDismissed && !task.memoNoAutoCarry && !task.memoReviewHidden &&
      !(list === 'ideal' && task.memoReviewRoundId) && !A.memoReview?.skipCarry(task);
    Object.entries(data.days).filter(([day]) => isPast(day)).sort(([a], [b]) => a.localeCompare(b)).forEach(([day, entry]) => {
      lists.forEach(list => {
        (entry.tasks[list] || []).filter(task => canCarry(task, list) && !task.fromDaily &&
          !task.fromQueue && !task.memoProjectId && !task.memoMovedTo).forEach(task => {
          out.push({ task, ref: { kind: 'task', id: task.id, day, list }, day, list });
        });
      });
    });
    (data.queue || []).forEach(task => {
      const { day, list } = task.assignment || {};
      if (lists.includes(list) && isPast(day) && canCarry(task, list)) {
        out.push({ task, ref: { kind: 'queue', id: task.id }, day, list });
      }
    });
    return out;
  }
  function plannedPending(now = Date.now()) {
    return pendingBefore(M().userDay(now)).flatMap(item => {
      const due = scheduledDueDay(item.ref, item.day);
      return due > item.day ? [{ ...item, due }] : [];
    });
  }
  function overdue(now = Date.now()) {
    return pendingBefore(M().userDay(now), state().startedDay);
  }
  function longOverdue(now = Date.now()) {
    const today=M().userDay(now),out=[];
    Object.entries(S().data().days).filter(([day])=>day<today).sort(([a],[b])=>a.localeCompare(b)).forEach(([day,d])=>{
      (d.tasks.extra||[]).filter(t=>!t.done&&!t.doneAt&&!t.archived&&!t.memoNoAutoCarry&&!t.fromDaily&&!t.fromQueue&&!t.memoProjectId&&!t.memoMovedTo&&!t.memoDismissed&&!t.memoReviewHidden&&!A.memoReview?.skipCarry(t)).forEach(task=>out.push({task,ref:{kind:'task',id:task.id,day,list:'extra'},day}));
    });
    (S().data().queue||[]).filter(t=>!t.doneAt&&!t.done&&!t.archived&&!t.memoDismissed&&!t.memoNoAutoCarry&&t.assignment?.list==='extra'&&t.assignment.day<today&&!A.memoReview?.skipCarry(t)).forEach(task=>out.push({task,ref:{kind:'queue',id:task.id},day:task.assignment.day}));
    return out;
  }
  function settleCore(now = Date.now()) {
    const f = state(), today = M().userDay(now), at = new Date(now).toISOString();
    A.memoRecurrence?.ensureCore(M().userDay(now),now);
    plannedPending(now).forEach(({ ref, due, list }) => {
      moveCore(ref, due, list, 'task', 'planned-next-day');
      const current=A.memoSchedule.resolve(ref)?.task;if(current){current.memoPlannedDueDay=due;current.originalDay=due;}
    });
    longOverdue(now).forEach(({task:t,ref,day})=>{t.originalDay=t.originalDay||day;t.memoAutoCarry={kind:'extra',at,origin:t.memoAutoCarry?.origin||day};moveCore(ref,today,'extra','task','automatic');});
    overdue(now).forEach(({ task: t, ref, day: dueDay, list }) => {
      const origin = t.originalDay || dueDay;
      if (list === 'ideal') {
        t.originalDay = origin;
        t.memoAutoCarry = { kind: list, at, origin };
        moveCore(ref, today, list, 'task', 'automatic');
        return;
      }
      let event = f.settlements.find(e => e.taskId === t.id && e.origin === origin);
      if (!event) {
        const paid = f.settlements.filter(e => e.dueDay === dueDay).reduce((s, e) => s + e.points, 0);
        const points = Math.min(Math.max(0, Number(f.penalty) || 0), Math.max(0, (Number(f.dailyCap) || 0) - paid));
        event = { id: S().uid(), taskId: t.id, title: t.text, origin, dueDay, at, points }; f.settlements.push(event);
        if (points) S().data().ledger.push({ id: event.id, operationId: 'overdue:' + t.id + ':' + origin, date: dueDay, type: 'penalty-required', taskId: t.id, points: -points, leisure: 0, at, note: '必做逾期：' + t.text });
      }
      t.originalDay = origin; t.overdueEventId = event.id;
      moveCore(ref, today, 'required', 'task', 'automatic');
      if(t.memoReviewRoundId) A.memoReview?.carryCore(t.memoReviewRoundId,today,now);
    });
  }
  function forgiveCore(ref, reason) {
    if (!String(reason || '').trim()) throw new Error('请说明补记或纠错原因');
    const t = A.memoSchedule.find(ref), f = state(), e = f.settlements.find(x => x.id === t?.overdueEventId);
    if (!e || e.forgivenAt) return;
    e.forgivenAt = new Date().toISOString(); e.reason = String(reason).trim();
    const original = S().data().ledger.find(x => x.id === e.id);
    if (original) { const refundId=S().uid();e.refundLedgerId=refundId;S().data().ledger.push({ id: refundId, operationId: 'forgive:' + e.id + ':' + refundId, date: M().userDay(), type: 'refund-penalty', points: -original.points, leisure: 0, at: e.forgivenAt, refundOf:original.id, note: '撤销错误扣分：' + e.title + '；' + e.reason });return refundId; }
  }
  function isCarried(t) {
    if (t.memoCarryReset) return false;
    if (t.backfillDay && t.originalDay && t.backfillDay <= t.originalDay) return false;
    return !!t.memoAutoCarry || !!(t.overdueEventId && S().data().memoFlow?.settlements.some(e => e.id === t.overdueEventId && e.taskId === t.id)) || !!t.carried || !!t.rolled;
  }
  function lateLabel(t) {
    if (t.backfillDay) return (t.backfillDay <= t.originalDay ? '已补记按时完成 · ' : '已补记延期完成 · ') + t.backfillDay;
    if (!t.originalDay || !isCarried(t)) return '';
    const e = S().data().memoFlow?.settlements.find(x => x.id === t.overdueEventId);
    const days = Math.max(0, Math.round((Date.parse(M().userDay() + 'T00:00Z') - Date.parse(t.originalDay + 'T00:00Z')) / 86400000));
    return (t.done || t.doneAt ? '延期完成' : '顺延') + '自' + t.originalDay + ' · ' + days + '天' + (e ? e.forgivenAt ? ' · 扣分已撤销' : ' · 已扣' + e.points + '分' : '');
  }
  function noteCopyQuote(day) {
    const f = state(), snapshots = {}, lines = [];
    const carryDay = M().userDay();
    const baseline = f.copyCarry?.day === carryDay && f.copyCarry.selectedDay === day ? f.copyCarry.baseline : clone(f.copies);
    const prior = f.copies; f.copies = baseline;
    try {
    Object.keys(S().data().memoNotes || {}).filter(k => M().validDate(k) && k <= day && (k === day || k >= f.startedDay || f.copies[k])).sort().forEach(k => {
      const note = M().read(k), old = f.copies[k], rendered = M().exportBlocks(M().segments(note));
      if (k !== day && old?.rendered === rendered) return;
      if (k !== day && !old && !note.text.trim()) return;
      snapshots[k] = { text: note.text, rendered, revision: note.revision };
      if (k === day) lines.push(M().exportText([k]));
      else if (old && rendered.startsWith(old.rendered) && old.rendered) lines.push('===== 用户日 ' + k + ' · 上次复制后的补记 =====\n' + rendered.slice(old.rendered.length));
      else lines.push('===== 用户日 ' + k + (old ? ' · 修订后的全文（替换此前版本）' : ' · 此前未复制') + ' =====\n' + M().exportText([k]));
    });
    if (!snapshots[day]) {
      snapshots[day] = { text: '', rendered: '', revision: 0 };
      lines.push(M().exportText([day]));
    }
    return { id: S().uid(), day, text: lines.join('\n\n'), snapshots, carryDay, baseline, at: new Date().toISOString() };
    } finally { f.copies = prior; }
  }
  function copyQuote(day){const quote=noteCopyQuote(day);return A.memoReport?A.memoReport.attach(quote):quote;}
  function markCopyCore(quote) {
    A.memoReport?.mark(quote);
    A.memoReport?.stageCompact?.(quote);
    const f = state(); if(quote.baseline)f.copyCarry={day:quote.carryDay,selectedDay:quote.day,baseline:quote.baseline}; Object.entries(quote.snapshots).forEach(([day, snapshot]) => { f.copies[day] = Object.assign({}, snapshot, { at: quote.at }); });
    // Checkpoints already live in their dedicated fields; replay only needs the exact copied text.
    f.lastCopy = {id:quote.id,day:quote.day,text:quote.text,at:quote.at};
  }
  function backfill(ref, preferredDay) {
    ref=A.memoSchedule.canonical(ref); const t=A.memoSchedule.find(ref); if(!t)return;
    const due=t.originalDay || t.assignment?.day || ref.day, today=M().userDay();
    const m=A.ui.openModal('补记完成', '<label>实际完成用户日<input id="bf-day" type="date" value="'+(preferredDay||due)+'" max="'+today+'"></label><label>完成说明<textarea id="bf-note"></textarea></label><p>按时完成会退回本任务实际逾期扣分；延期完成保留扣分。不追补历史整组奖励。记录写入今天笔记。</p><p id="bf-preview"></p><p role="alert"></p>', '<button class="btn" data-act="cancel">取消</button><button class="btn btn-primary" data-act="save">确认补记</button>', {lock:true});
    const q=x=>m.querySelector(x), e=state().settlements.find(x=>x.id===t.overdueEventId);
    const preview=()=>q('#bf-preview').textContent='完成日期：'+q('#bf-day').value+'；退回 '+(q('#bf-day').value<=due && !e?.forgivenAt ? e?.points||0:0)+' 分'; preview();q('#bf-day').oninput=preview;
    A.ui.bindActions({cancel:()=>{if(!A.memoActions.busy())A.ui.closeModal();},save:async b=>{b.disabled=true;try{if(await A.memoActions.commit(()=>{
      const day=q('#bf-day').value; if(!M().validDate(day)||day>today)throw new Error('请选择有效的过去或今日用户日');
      if(day < (t.createdDay || '0000-00-00'))throw new Error('完成日不能早于任务创建日');
      const current=A.memoSchedule.find(ref); if(!current || current.done || current.doneAt)throw new Error('任务状态已改变');
      const refund=day<=due && e && !e.forgivenAt;
      const beforeRef=clone(A.memoSchedule.canonical(ref)),beforeAssignment=clone(current.assignment||null);
      const refundId=refund?forgiveCore(ref,'补记实际完成日：'+day):null;
      if(ref.kind==='task')moveCore(ref,day,ref.list); else if(current.assignment)moveCore(ref,day,current.assignment.list);
      const target=ref.kind==='task'?{kind:'task',id:ref.id,day,list:ref.list}:ref;
      const task=A.memoSchedule.find(target);task.originalDay=task.originalDay||due;task.backfillDay=day;
      const event=A.memoActions.completeCore({kind:target.kind,id:target.id,day,list:target.list,title:task.text,remark:q('#bf-note').value,backfillDay:day}, M().clock()+'【补记完成】'+task.text+'\n实际完成用户日：'+day+'\n'+q('#bf-note').value);
      event.backfillDay=day;event.penaltyCorrection=refund?e.id:null;event.penaltyRefundId=refundId;
      event.backfillOrigin={ref:beforeRef,assignment:beforeAssignment};
      event.backfillPlans=[];A.memoSchedule.state().items.filter(p=>p.ref.id===task.id&&p.day>day&&!p.deleted).forEach(p=>{p.suspendedByBackfill=event.id;event.backfillPlans.push({id:p.id,snapshot:clone(p)});});
    })){A.ui.closeModal();A.memoWorkspace.render();A.memoSchedule.render();A.app.refreshStats();}}catch(err){q('[role="alert"]').textContent=err.message;}finally{b.disabled=false;}}});
  }
  function restoreBackfillCore(event){
    if(!event.backfillOrigin)return;
    const P=A.memoSchedule,f=P.resolve({kind:event.kind,id:event.sourceId,day:event.sourceDay,list:event.sourceList});
    if(!f)return;const old=event.backfillOrigin;
    // Only restore the arrangement owned by this completion; subsequent edits win.
    if(f.ref.kind==='task'&&f.ref.day===event.sourceDay&&f.ref.list===event.sourceList){moveCore(f.ref,old.ref.day,old.ref.list);}
    else if(f.ref.kind==='queue'&&f.task.assignment?.day===event.sourceDay){
      if(old.assignment)moveCore(f.ref,old.assignment.day,old.assignment.list);else delete f.task.assignment;
    }
    (event.backfillPlans||[]).forEach(saved=>{const p=P.state().items.find(x=>x.id===saved.id);if(p&&JSON.stringify(p)===JSON.stringify(saved.snapshot))delete p.suspendedByBackfill;});
    P.invalidate?.();
  }
  let settling = false;
  async function settle() {
    if (settling || A.memoEditor?.busy() || A.memoActions.busy() || S().status().readOnly) return;
    if (S().data().memoFlow && A.memoEconomy?.state() && !plannedPending().length && !overdue().length && !longOverdue().length && !A.memoPenalty?.hasPending() && !A.memoEconomy?.hasPending() && !A.memoRecurrence?.needsEnsure()) return;
    settling = true;
    try { if (await A.memoActions.commit(() => { enableCore(); settleCore(); A.memoPenalty?.settleCore(); A.memoEconomy?.enableCore(); A.memoEconomy?.settleCore(); })) { A.memoWorkspace?.render(); A.app?.refreshStats(); } }
    catch (e) { A.ui.toast(e.message); const el = document.getElementById('flow-save-error'); if (el) { el.hidden = false; el.textContent = '跨日处理尚未保存 · 点此重试'; el.onclick = async () => { try { if (await A.memoActions.commit(() => {})) { el.hidden = true; await settle(); A.memoWorkspace.render(); } } catch (err) { A.ui.toast(err.message); } }; } }
    finally { settling = false; }
  }
  async function init() { await settle(); setInterval(settle, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden) settle(); }); }
  A.memoFlow = { scheduledDueDay, plannedPending, restoreBackfillCore, backfill, state, enableCore, queues, assignment, assigned, deferred, moveCore, longOverdue, overdue, settleCore, settle, forgiveCore, isCarried, lateLabel, copyQuote, markCopyCore, init };
})();
