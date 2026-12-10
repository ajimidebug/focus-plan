/* Compact projections of existing sessions. No parallel timer or reward state. */
(function () {
'use strict';
const A = window.App;
let selected=null,lastPlacement='',viewMode='mini';
try{const saved=localStorage.getItem('focusPlanFloatMode');if(['mini','full','edge'].includes(saved))viewMode=saved;}catch{}
function setMode(mode){
 viewMode=mode;try{localStorage.setItem('focusPlanFloatMode',mode);}catch{}
 update(selected);place();
}
function manage(){
 if(!selected||A.memoActions.busy())return;
 const found=A.memoSchedule.resolve(selected.ref);if(!found)return A.ui.toast('任务已不存在，请查看历史计时');
 const ref=found.ref,timing=A.memoSchedule.timing(ref),session=timing.session;
 const attrs=' data-schedule-ref="'+A.store.esc(JSON.stringify(ref))+'"';
 const end=session&&session.status!=='ended'?'<button type="button" class="btn" data-schedule-command="end"'+attrs+'>结束计时</button>':'';
 const m=A.ui.openModal('计时管理 · '+found.task.text,'<p>'+A.store.esc(found.task.text)+'</p><p>'+(selected.status==='waiting'?(session?.status==='ended'?'上次已结束 · 待开始':'待开始'):session?.status==='running'?'正在计时':'已暂停')+' · 累计 '+clock(timing.totalMs)+'</p><button type="button" class="btn btn-primary" data-schedule-command="'+(session?.status==='running'?'pause':'start')+'" data-queue-start="'+(selected.status==='waiting'||!!A.memoWorkspace?.execHas(ref))+'"'+attrs+'>'+(session?.status==='running'?'暂停计时':session?.status==='paused'?'继续计时':'开始计时')+'</button>'+end+'<div class="float-task-actions"><button class="btn" data-float-task>任务与备注</button><button class="btn btn-primary" data-float-complete>完成任务</button></div>','<button class="btn" data-act="close">关闭</button>');
 m.classList.add('float-management-modal');
 A.ui.bindActions({close:()=>A.ui.closeModal()});
 m.querySelector('[data-float-task]').onclick=()=>{A.ui.closeModal();if(ref.kind==='checkin')A.memoActions.checkin(ref.id,ref.day);else A.memoWorkspace.editor(ref);};
 m.querySelector('[data-float-complete]').onclick=()=>{A.ui.closeModal();A.memoWorkspace.complete(ref);};
}
const clock = ms => { const s = Math.floor(Math.max(0, ms) / 1000); return Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
// Anchor to the visible viewport, including when a mobile keyboard reduces it.
function place() {
 const root = document.getElementById('mw-live'); if (!root) return;
 const viewport = window.visualViewport, height = viewport?.height || window.innerHeight, offset = viewport?.offsetTop || 0;
 const bottom = height < 500 ? 64 : 88;
 const taskDetails = document.body.dataset.view === 'tasks' && ['mw-details','mw-queue','mw-reviews','mw-history','mw-legacy'].some(id => { const el=document.getElementById(id); return el && !el.hidden; });
 const baseTop = height < 500 ? Math.min(64, height * .18) : Math.max(144, Math.min(260, height * .24));
 // More-page forms need their heading controls unobstructed while the timer remains reachable.
 // Clamp against the visual viewport, including virtual keyboard and offsetTop.
 const target = taskDetails ? Math.max(baseTop, height * (height < 500 ? .5 : .46)) : baseTop;
 let top = Math.max(12, Math.min(target, height - bottom - 112));
 // Keep queue controls unobstructed whenever there is room below the visible queue.
 // Recompute against the viewport when the queue changes or the page is scrolled.
 if(viewMode==='mini'&&document.body.dataset.view==='tasks'){
   const board=document.querySelector('#mw-today .mw-exec-board'),box=board?.getBoundingClientRect();
   const room=Math.max(136,root.offsetHeight||0),limit=height-bottom-room;
   if(box&&box.width>0&&box.bottom>offset&&box.top<offset+height){
     const below=box.bottom-offset+8;
     if(below<=limit)top=Math.max(top,below);
     else if(box.top-offset-room-8>=12)top=Math.min(top,box.top-offset-room-8);
     else top=Math.max(12,limit);
   }
 }
 const placement = (offset + top).toFixed(1) + ':' + Math.max(44, height - top - bottom).toFixed(1);
 if (placement === lastPlacement) return;
 lastPlacement = placement;
 root.style.setProperty('--float-top', (offset + top) + 'px');
 root.style.setProperty('--float-room', Math.max(44, height - top - bottom) + 'px');
}
window.visualViewport?.addEventListener('resize', place);
window.visualViewport?.addEventListener('scroll', place);
window.addEventListener('resize', place);
window.addEventListener('scroll', place,{passive:true,capture:true});
function ensure(root) {
 if (root.querySelector('[data-float-toggle]')) return;
 const toggle = document.createElement('button');
 toggle.type = 'button'; toggle.className = 'btn float-toggle'; toggle.dataset.floatToggle = '';
 toggle.innerHTML = '<span class="float-name"></span><span class="float-arrow" aria-hidden="true"></span>';
 root.prepend(toggle);
 const summary = document.createElement('div'); summary.className = 'float-summary';summary.tabIndex=0;summary.setAttribute('role','button');summary.setAttribute('aria-label','打开计时管理');
 summary.innerHTML = '<span class="float-current"></span><span class="float-clock"></span><span class="float-total"></span>';
 root.append(summary);
 const hourNote=document.createElement('div');hourNote.className='float-hour-note';hourNote.hidden=true;root.append(hourNote);
 const meter = document.createElement('div'); meter.id = 'float-meter'; meter.className = 'float-meter';
 meter.innerHTML = '<span class="float-meter-text"></span><div class="float-meter-scale"><span>0</span><span class="float-range-end"></span></div><div class="float-meter-track"><span class="float-meter-previous"></span><span class="float-meter-fill"></span><i class="float-expected-mark" aria-hidden="true"></i></div>';
 root.append(meter);
 const view = document.createElement('button'); view.type = 'button'; view.className = 'btn float-complete'; view.dataset.floatOpen = '';
 root.append(view);
 const modes=document.createElement('div');modes.className='float-modes';
 modes.innerHTML='<button type="button" class="btn" data-float-mode="full" aria-label="全屏计时" title="全屏计时">⛶</button><button type="button" class="btn" data-float-mode="edge" aria-label="收起到侧边" title="收起到侧边">›</button>';
 root.append(modes);
 const edge=document.createElement('button');edge.type='button';edge.className='btn float-edge-toggle';edge.dataset.floatMode='mini';edge.setAttribute('aria-label','恢复迷你计时窗');edge.textContent='‹';root.append(edge);
 const pending=document.createElement('span');pending.className='float-pending-note';pending.textContent='待开始 · 点击开始计时';root.append(pending);
}
function update(session, paused = []) {
 selected = session;
 const root = document.getElementById('mw-live'); if (!root) return;
 ensure(root);
 place();
 const memoFocused = document.activeElement?.id === 'memo-editor', folded = viewMode!=='full';
 root.classList.toggle('float-empty', !session);
 root.classList.toggle('float-fullscreen',viewMode==='full');root.classList.toggle('float-edge',viewMode==='edge');root.classList.toggle('float-waiting',session?.status==='waiting');
 root.classList.toggle('float-collapsed', folded);
 root.classList.toggle('float-editor-focus', memoFocused);
 root.dataset.status = session?.status || '';
 const toggle = root.querySelector('[data-float-toggle]');
 toggle.removeAttribute('aria-expanded');
 toggle.querySelector('.float-arrow').textContent='';toggle.title='打开计时与任务管理';
 const full=root.querySelector('[data-float-mode="full"]');full.textContent=viewMode==='full'?'↙':'⛶';full.setAttribute('aria-label',viewMode==='full'?'返回迷你计时窗':'全屏计时');
 if (!session) return;
 const found = A.memoSchedule.resolve(session.ref), task = found?.task, ref = found?.ref || session.ref;
 const title = task?.text || session.title, totals = A.memoSchedule.timing(session.ref);
 const nowDay = A.memoCore.userDay(), daily = ['checkin', 'daily', 'project'].includes(ref.kind);
 const control = root.querySelector('#mw-live-controls [data-schedule-command]');
 if (control) control.setAttribute('aria-label', (session.status==='waiting'?'开始：':session.status==='running'?'暂停：':'继续：') + title);
 toggle.querySelector('.float-name').textContent = (session.status==='waiting'?'待开始 · ':'') + title;toggle.title=title+' · 打开计时与任务管理';
 const projection = A.memoSchedule.meterTiming(ref, session.status==='waiting'?null:session);
 root.querySelector('.float-current').textContent = (daily ? '今日累计 ' : '累计 ') + clock(projection.totalMs);
 root.querySelector('.float-clock').textContent = '本次 ' + clock(projection.currentMs);
 root.querySelector('.float-total').textContent = daily ? '历日累计 ' + clock(totals.allMs) : '今日 ' + clock(totals.todayMs);
 const end = root.querySelector('[data-schedule-command="end"]'); if (end && !end.disabled) end.textContent = '结束计时';
 const expected = Number(task?.memoEstimatedDays?.[daily ? nowDay : ref.day] ?? task?.estimatedMinutes);
 const valid = Number.isFinite(expected) && expected > 0, currentMs = projection.currentMs;
 const ms = projection.totalMs;
 const hourNote=root.querySelector('.float-hour-note');hourNote.hidden=ms<3600000;
 if(!hourNote.hidden)hourNote.textContent='累计进入第 '+(Math.floor(ms/3600000)+1)+' 小时 · 有效时长 '+clock(ms)+'（暂停不计时）';
 const meter = root.querySelector('#float-meter'), track = meter.querySelector('.float-meter-track');
 const window=A.memoSchedule.planWindow(ref);
 const planned=window&&A.memoSchedule.windowMeter(window,Date.now(),ms);
 const meterInfo=planned||A.memoSchedule.meterState(ms,expected,daily,projection.previousMs);
 const {over,bounded,fill,previous,current,rangeMs,expectedPosition,detail,tick,state}=meterInfo;
 root.classList.toggle('float-overtime',over);root.classList.toggle('float-unbounded',!valid&&!planned);root.dataset.meterState=state;
 track.setAttribute('role',bounded?'progressbar':'img');
 track.setAttribute('aria-label',planned?'计划窗口已经过时间比例，终点为计划截止时刻':'累计有效用时刻度，浅色为此前，亮色为本次，范围0至'+rangeMs/60000+'分钟');
 ['aria-valuemin','aria-valuemax','aria-valuenow'].forEach(name=>track.removeAttribute(name));
 if(bounded){track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');track.setAttribute('aria-valuenow',String(Math.round(fill)));}
 track.style.setProperty('--meter-tick',tick);
 if(folded)root.querySelector('.float-clock').textContent=planned?(over?'已过截止 '+clock(Date.now()-window.end):'截止 '+meterInfo.timeEnd):valid?(over?'超时 '+clock(ms-expected*60000):'剩余 '+clock(expected*60000-ms)):'本次 '+clock(currentMs);
 const description = detail + (planned?'':'；此前 '+clock(projection.previousMs)+' · 本次 '+clock(currentMs));
 track.setAttribute('aria-valuetext', description);
 track.dataset.totalMs = String(ms);track.dataset.previousMs = String(projection.previousMs);track.dataset.currentMs = String(currentMs);
 meter.querySelector('.float-meter-previous').style.width = previous + '%';
 const fillEl = meter.querySelector('.float-meter-fill');fillEl.style.left = previous + '%';fillEl.style.width = Math.max(0,current) + '%';
 const mark = meter.querySelector('.float-expected-mark');mark.hidden = !valid;mark.style.left = (expectedPosition ?? 0) + '%';
 track.style.setProperty('--expected-position',(expectedPosition ?? 100)+'%');
 meter.querySelector('.float-meter-scale>span').textContent = planned?meterInfo.timeStart:'0';
 meter.querySelector('.float-range-end').textContent = planned?meterInfo.timeEnd:rangeMs/60000+'分钟';
 meter.querySelector('.float-meter-text').textContent = description + (paused.length > 1 ? ' · ' + paused.length + '项暂停' : '');
 toggle.setAttribute('aria-label', (session.status==='waiting'?'待开始，':session.status==='running'?'计时中，':'已暂停，') + title + '；本次 ' + clock(currentMs) + '；今日 ' + clock(totals.todayMs) + '；' + detail + '；' + '打开计时与任务管理');
 const complete = root.querySelector('[data-float-open]');
 const targetDay = ref.day || task?.assignment?.day;
 complete.textContent = folded?'✓':'完成任务' + (targetDay && targetDay !== nowDay ? ' · ' + targetDay.slice(5) : '');complete.title='打开任务完成';complete.setAttribute('aria-label','完成任务：'+title);
 complete.disabled = A.memoActions.busy();
}
document.addEventListener('focusin', e => { if (e.target?.id === 'memo-editor') update(selected); }, true);
document.addEventListener('focusout', e => { if (e.target?.id === 'memo-editor') queueMicrotask(() => update(selected)); }, true);
document.addEventListener('click', e => {
 const mode=e.target.closest('[data-float-mode]');
 if(mode){e.preventDefault();e.stopImmediatePropagation();setMode(mode.dataset.floatMode==='full'&&viewMode==='full'?'mini':mode.dataset.floatMode);return;}
 const b=e.target.closest('[data-float-toggle],[data-float-open],#mw-live .float-summary');
 if(!b)return;e.preventDefault();e.stopImmediatePropagation();
  if(b.hasAttribute('data-float-open')){if(selected&&!A.memoActions.busy())A.memoWorkspace.complete(selected.ref);return;}
  manage();
},true);
document.addEventListener('keydown',e=>{if(e.target.matches?.('#mw-live .float-summary')&&['Enter',' '].includes(e.key)){e.preventDefault();manage();return;}if(e.key==='Escape'&&viewMode==='full'&&!document.querySelector('.modal'))setMode('mini');});
A.memoFloat={update,place,setMode,manage};
})();

