import { createApp, h, markRaw, ref } from 'vue'
import { Quasar, QDialog, QBtn, QDate, Notify } from 'quasar'
import zhCN from 'quasar/lang/zh-CN'
import baseIcons from 'quasar/icon-set/material-icons'
import { Chart, registerables } from 'chart.js'
import Papa from 'papaparse'
import { z } from 'zod'
import FullCalendar from '@fullcalendar/vue3'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import zh from '@fullcalendar/core/locales/zh-cn'
import TaskOverview from '../components/TaskOverview.vue'
import './html-safety'
import { installSyncBridge } from './sync-browser.mjs'

const leftIcon='M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z'
const rightIcon='M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z'
const downIcon='M7 10l5 5 5-5z'
// Local SVG paths avoid downloading a Material Icons webfont for QDate.
const dateIcons={...baseIcons,chevron:{...baseIcons.chevron,left:leftIcon,right:rightIcon},datetime:{...baseIcons.datetime,arrowLeft:leftIcon,arrowRight:rightIcon},arrow:{...baseIcons.arrow,dropdown:downIcon}}
Chart.register(...registerables)
const instances=new Map<Element,()=>void>()
let screen:any, router:any, modalApp:any=null, modalRoot:HTMLElement|null=null, priorFocus:HTMLElement|null=null
const A=()=>window.App
const mount=(node:Element, component:any, props:any={})=>{
  instances.get(node)?.()
  const app=createApp({render:()=>h(component,props)}).use(Quasar,{lang:zhCN,iconSet:dateIcons})
  app.mount(node)
  const dispose=()=>{app.unmount();instances.delete(node)}
  instances.set(node,dispose)
  return {app,dispose}
}
export function installFramework(state:any, appRouter:any) {
  screen=state;router=appRouter
  window.App=window.App||{}
  const framework={
    openModal, closeModal, toast, barChart, lineChart, calendar, overview, ganttRange,
    csv:(rows:any[][])=>Papa.unparse(rows,{quotes:true,newline:'\r\n'}),
    validateTask:(text:string,minutes:unknown)=>z.object({text:z.string().trim().min(1,'请填写任务名称'),minutes:z.number().finite().min(0).max(1440)}).safeParse({text,minutes:Number(minutes)||0}),
    busy:()=>screen.modalCount>0||screen.more||screen.dirtyDialogs>0,
    changed:()=>{screen.revision++},
    get mounted(){return instances.size},
  }
  window.App.framework=markRaw(framework)
  const observer=new MutationObserver(()=>{for(const [node,dispose]of instances)if(!node.isConnected)dispose()})
  observer.observe(document.body,{childList:true,subtree:true})
  window.addEventListener('focus-storage',(event:any)=>{screen.storage=event.detail?.message||A().store?.status()?.message||'';screen.phase=event.detail?.phase||'';screen.revision++})
}
export async function startLegacy(state:any) {
  await new Promise<void>((resolve,reject)=>{
    const script=document.createElement('script');script.src='./legacy-core.js';script.onload=()=>resolve();script.onerror=()=>reject(Error('程序资源加载失败，请联网重试或打开恢复入口'));document.head.append(script)
  })
  const original=A().app.switchView
  A().app.switchView=(view:string)=>{
    const target=view==='queue'?'tasks':view==='memo-timeaxis'?'timeline':view
    original(view)
    if(view==='memo-review')A().memoWorkspace.renderReview(A().store.getDay(A().memoCore.userDay()))
    state.view=target
    void router.replace('/'+target)
  }
  installSyncBridge()
  await A().app.init()
  if(!A().app.ready)throw Error(A().store.status().message)
}
function disposeDialog() {
  const root=modalRoot
  if(root){root._disposeModal?.();root._disposeModal=null;root.replaceChildren();document.querySelector('.q-page-container > .legacy-host')?.append(root)}
  const app=modalApp;modalApp=null;modalRoot=null
  app?.unmount();screen.modalCount=0;screen.dirtyDialogs=0
}
export function closeModal() {
  disposeDialog()
  if(priorFocus?.isConnected)priorFocus.focus({preventScroll:true})
  A().tasks?.pipNeedSpace?.(false)
}
function openModal(title:string,bodyHTML:string,actionsHTML:string,opts:any={}) {
  disposeDialog()
  const root=document.getElementById('modal-root')||document.body.appendChild(document.createElement('div'))
  root.id='modal-root';modalRoot=root;priorFocus=document.activeElement as HTMLElement
  const mask=document.createElement('div');mask.className='modal-mask'
  mask.innerHTML='<div class="modal" tabindex="-1"><h3 class="modal-heading" id="focus-plan-modal-title"></h3><div class="modal-body">'+(bodyHTML||'')+'</div><div class="modal-actions">'+(actionsHTML||'')+'</div>'+(opts.rechoose?'<button class="rechoose-btn" data-act="rechoose">重新选择</button>':'')+'</div>'
  root.append(mask)
  const modal=mask.querySelector('.modal') as HTMLElement
  modal.querySelector('.modal-heading')!.textContent=String(title||'')
  modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','focus-plan-modal-title')
  if(opts.wide)modal.classList.add('framework-wide-modal')
  const cancel=()=>{
    if(A().memoActions?.busy())return
    if(opts.cancelOnBackdrop){const b=modal.querySelector<HTMLButtonElement>('[data-act="cancel"]');if(b&&!b.disabled)b.click()}
    else if(!opts.lock)closeModal()
  }
  if(opts.closeIcon){const button=document.createElement('button');button.className='modal-x';button.textContent='×';button.setAttribute('aria-label','关闭');button.onclick=()=>{if(!A().memoActions?.busy())closeModal()};modal.append(button)}
  let lastFocused:HTMLElement|null=null
  modal.addEventListener('focusin',event=>{if(event.target!==modal)lastFocused=event.target as HTMLElement})
  const focusInitial=()=>{
    if(!modal.isConnected||modal.contains(document.activeElement)&&document.activeElement!==modal)return
    const target=lastFocused?.isConnected?lastFocused:opts.focusSelector?(modal.querySelector<HTMLElement>(opts.focusSelector)||modal):opts.focusDialog?modal:modal.querySelector<HTMLElement>('[autofocus],input:not([type=hidden]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]')||modal
    target.focus({preventScroll:true})
  }
  modal.addEventListener('input',()=>{screen.dirtyDialogs=1})
  screen.modalCount=1
  // The returned DOM is synchronous for existing domain form handlers. Quasar
  // takes ownership of placement, focus trapping and scroll locking on mount.
  modalApp=createApp({render:()=>h(QDialog,{modelValue:true,persistent:true,noShake:true,noFocus:true,noRefocus:true,transitionShow:'fade',transitionHide:'fade',transitionDuration:0,onShow:focusInitial,role:'presentation','aria-modal':undefined},()=>h('div',{class:'framework-dialog-layer legacy-host',ref:(el:any)=>{if(el&&root.parentNode!==el){const focused=root.contains(document.activeElement)?document.activeElement as HTMLElement:null;el.append(root);focused?.focus({preventScroll:true})}}}))}).use(Quasar,{lang:zhCN,iconSet:dateIcons})
  const mountPoint=document.createElement('div');mountPoint.className='framework-dialog-mount';document.body.append(mountPoint)
  const app=modalApp,unmount=app.unmount.bind(app);let mounted=false
  app.unmount=()=>{if(mounted)unmount();mountPoint.remove()}
  queueMicrotask(()=>{if(modalApp===app){mounted=true;app.mount(mountPoint)}})
  let pointer:any=null
  const isBackdrop=(target:any)=>target?.classList?.contains('q-dialog__backdrop')&&target.closest('.q-dialog')?.contains(root)
  const down=(event:PointerEvent)=>{pointer=isBackdrop(event.target)&&event.button===0?{x:event.clientX,y:event.clientY,id:event.pointerId}:null}
  const up=(event:PointerEvent)=>{if(pointer)pointer.released=isBackdrop(event.target)&&pointer.id===event.pointerId&&Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)<=8}
  const click=(event:MouseEvent)=>{const p=pointer;pointer=null;if(isBackdrop(event.target)&&p?.released&&Math.hypot(event.clientX-p.x,event.clientY-p.y)<=8)cancel()}
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancel()}}
  document.addEventListener('pointerdown',down,true);document.addEventListener('pointerup',up,true);document.addEventListener('click',click,true);document.addEventListener('keydown',key,true)
  root._disposeModal=()=>{document.removeEventListener('pointerdown',down,true);document.removeEventListener('pointerup',up,true);document.removeEventListener('click',click,true);document.removeEventListener('keydown',key,true)}
  opts.onOpen?.(modal)
  requestAnimationFrame(focusInitial)
  return modal
}
function toast(message:string,timeout=2800) { Notify.create({message:String(message),timeout,position:'top',classes:'framework-notification',textColor:'white',color:'grey-9',multiLine:true}) }
function chart(container:HTMLElement,type:'bar'|'line',data:any) {
  if(!container)return
  instances.get(container)?.()
  container.replaceChildren();container.classList.add('framework-chart')
  const canvas=document.createElement('canvas');container.append(canvas)
  const label=type==='bar'?'按日分类时长，单位分钟':'按日学习时长，单位分钟'
  canvas.setAttribute('role','img');canvas.setAttribute('aria-label',label)
  const theme=getComputedStyle(container),ink=theme.getPropertyValue('--ink').trim(),muted=theme.getPropertyValue('--muted').trim(),line=theme.getPropertyValue('--line').trim()
  const instance=new Chart(canvas,{type,data,options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{display:type==='bar',position:'bottom',labels:{color:ink}}},scales:{y:{beginAtZero:true,stacked:type==='bar',ticks:{color:muted},grid:{color:line},title:{display:true,text:'分钟',color:muted}},x:{stacked:type==='bar',ticks:{maxTicksLimit:8,color:muted},grid:{color:line}}}}})
  instances.set(container,()=>{instance.destroy();instances.delete(container)})
  const details=document.createElement('details');details.className='framework-chart-data';const summary=document.createElement('summary');summary.textContent='查看图表数据';details.append(summary)
  const table=document.createElement('table'),head=document.createElement('tr')
  for(const text of ['日期',...data.datasets.map((d:any)=>d.label)]){const th=document.createElement('th');th.textContent=text;head.append(th)}
  table.append(head);data.labels.forEach((date:string,i:number)=>{const row=document.createElement('tr');for(const value of [date,...data.datasets.map((d:any)=>d.data[i])]){const cell=document.createElement('td');cell.textContent=String(value);row.append(cell)}table.append(row)});details.append(table);container.after(details)
}
function barChart(node:HTMLElement,rows:any[]) { node?.nextElementSibling?.classList.contains('framework-chart-data')&&node.nextElementSibling.remove();chart(node,'bar',{labels:rows.map(x=>x.label),datasets:[['study','学习','#2563eb'],['extend','拓展','#15803d'],['fun','辅助','#0891b2']].map(([key,label,color])=>({label,backgroundColor:color,data:rows.map(x=>Math.max(0,Number(x[key])||0)),borderRadius:3}))}) }
function lineChart(node:HTMLElement,values:number[],labels:string[]) { node?.nextElementSibling?.classList.contains('framework-chart-data')&&node.nextElementSibling.remove();chart(node,'line',{labels,datasets:[{label:'学习',data:values,borderColor:'#2563eb',backgroundColor:'#2563eb20',fill:true,tension:.15,pointRadius:2}]}) }
function calendar(node:HTMLElement,month:string,selected:string,onSelect:(day:string)=>void,showTaskCounts=true) {
  const rounds=A().memoThree.calendarRounds()
  const days=A().store.data().days
  const events=showTaskCounts?Object.keys(days).filter(k=>k.startsWith(month.slice(0,7))).flatMap(k=>{const d=days[k];const count=['required','ideal','extra'].reduce((n,c)=>n+(d.tasks?.[c]||[]).filter((t:any)=>!t.memoMovedTo&&!t.memoDismissed).length,0);return count?[{id:k,title:count+'项任务',start:k,allDay:true}]:[]}):[]
  mount(node,FullCalendar,{options:{plugins:[dayGridPlugin,interactionPlugin],locale:zh,firstDay:1,initialView:'dayGridMonth',initialDate:month,headerToolbar:false,height:'auto',fixedWeekCount:false,events,dayMaxEvents:1,editable:false,selectable:false,dateClick:(info:any)=>onSelect(info.dateStr),dayCellDidMount:(info:any)=>{const n=info.el.querySelector('.fc-daygrid-day-number');if(!n)return;const d=info.date,key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');n.setAttribute('role','button');n.setAttribute('tabindex','0');n.setAttribute('aria-label','查看'+key+'任务');n.addEventListener('keydown',(e:KeyboardEvent)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(key)}})},dayCellClassNames:(info:any)=>{const d=info.date;const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');const round=rounds.find((r:any)=>r.start<=key&&key<=r.end)
    const classes=key===selected?['framework-selected-day']:[]
    if(round){
      classes.push('calendar-round-day')
      if(key===round.start)classes.push('calendar-round-start')
      if(key===round.end)classes.push('calendar-round-end')
    }
    return classes}}})
}
function overview(node:HTMLElement,day:string) { mount(node,TaskOverview,{day,revision:screen.revision}) }

function ganttRange(node:HTMLElement,initialStart:string,initialEnd:string,onChange:(start:string,end:string)=>void){
  // Keep single dates as ranges so an existing endpoint starts a fresh selection.
  const rangeValue=(start:string,end:string)=>start||end?{from:start||end,to:end||start}:null
  const value=ref<any>(rangeValue(initialStart,initialEnd)),calendar=ref<any>(null)
  const component={setup(){return ()=>h(QDate,{ref:calendar,modelValue:value.value,range:true,noUnset:true,minimal:true,flat:true,mask:'YYYY-MM-DD',
    firstDayOfWeek:1,landscape:false,
    'onUpdate:modelValue':(next:any)=>{
      value.value=typeof next==='string'?rangeValue(next,next):next
      if(next&&typeof next==='object')onChange(next.from||'',next.to||'')
      else if(typeof next==='string')onChange(next,next)
      else onChange('','')
    },
    onRangeStart:(date:any)=>{
      const day=typeof date==='string'?date:date?.year?String(date.year)+'-'+String(date.month).padStart(2,'0')+'-'+String(date.day).padStart(2,'0'):date?.date
      if(day)onChange(day,'')
    }
  })}}
  mount(node,component)
  ;(node as any)._ganttSet=(start:string,end:string)=>{calendar.value?.setEditingRange(null);value.value=rangeValue(start,end)}
}
