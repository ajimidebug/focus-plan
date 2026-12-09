<script setup lang="ts">
import { computed } from 'vue'
import TaskColumn from './TaskColumn.vue'
import OverviewTask from './OverviewTask.vue'
import OverdueTasks from './OverdueTasks.vue'
const props=defineProps<{day:string;revision:number}>()
const A=()=>window.App
const plan=computed(()=>{void props.revision;return A().memoThree.projection(props.day)})
const selected=computed(()=>plan.value.round)
function add(){A().memoThree.editor(undefined,props.day)}
const roundDay=computed(()=>{
 const r=selected.value
 if(!r)return null
 const start=Date.parse(r.start), dayMs=86400000
 return {number:(Date.parse(props.day)-start)/dayMs+1,total:(Date.parse(r.end)-start)/dayMs+1}
})
const globals=computed(()=>{void props.revision;const r=selected.value;return r?(A().memoGantt.deadlines()||[]).filter((x:any)=>x.key.startsWith('deadline:')&&x.due>=r.start&&x.due<=r.end):[]})
const pending=computed(()=>{void props.revision;return A().memoThree.pending().filter((row:any)=>!plan.value.rows.some((visible:any)=>visible.key===row.key))})
const active=computed(()=>selected.value&&!plan.value.historical&&!plan.value.future&&A().memoThree.current()?.index===selected.value.index)
const delayed=computed(()=>plan.value.rows.filter((row:any)=>!row.done&&row.delayed))
const unfinished=computed(()=>plan.value.rows.filter((row:any)=>!row.done&&!row.delayed))
const finished=computed(()=>plan.value.rows.filter((row:any)=>row.done))
const sections=computed(()=>[
 { key:'delayed', label:'', rows:delayed.value },
 { key:'unfinished', label:'', rows:unfinished.value },
 { key:'finished', label:'已完成', rows:finished.value },
])
function edit(row:any){
 A().memoWorkspace.editor(row.ref,row.ref.list,false,null,!active.value)
}
function managePending(row:any){
  const app=A(),ref=row.ref,t=row.task,core=app.memoThree,day=app.memoCore.userDay()
  const modal=app.ui.openModal('待分配轮次 · '+t.text,
    '<p class="hint">尚未分配开放轮次。选择轮次或管理原任务。</p><div class="mw-exec-menu-list"><button class="btn" data-act="today">安排到本轮</button><label>其他轮次日期<input type="date" id="pending-round-day" min="'+day+'" value="'+day+'"></label><button class="btn" data-act="round">安排到所选轮次</button><button class="btn" data-act="edit">编辑任务</button>'+(['task','queue','three'].includes(ref.kind)?'<button class="btn" data-act="assign">调整安排或分类</button>':'')+'<button class="btn" data-act="complete">'+(row.kind==='three'?'安排到本轮并完成':row.kind==='project'?'每日推进':'完成原任务')+'</button><button class="btn" data-act="delete">'+(row.kind==='project'?'项目管理 / 停用':'删除原任务')+'</button></div><p role="alert"></p>',
    '<button class="btn" data-act="close">关闭</button>',{lock:true})
  const go=async(b:HTMLButtonElement,target:string,finish=false)=>{
    if(app.memoActions.busy()&&!b.dataset.retry)return
    b.disabled=true
    try{
      if(await app.memoActions.commit(()=>{
        let r=core.plannedRound(target)
        if(!r||r.closedAt||r.end<app.memoCore.userDay())throw Error('请选择开放轮次')
        if(r.index==null)r=core.saveRoundCore(r.start,r.end,null,false)
        if(row.kind==='three')core.assignDayCore(ref,target,r)
        else core.assignCore(ref,r.index)
      })){app.ui.closeModal();app.memoWorkspace.render();app.memoSchedule.render();if(finish)app.memoWorkspace.complete(ref)}
    }catch(e:any){modal.querySelector('[role="alert"]').textContent=e.message;if(app.memoActions.busy()){b.dataset.retry='1';b.textContent='重试保存'}}
    finally{b.disabled=false}
  }
  app.ui.bindActions({close:()=>{if(!app.memoActions.busy())app.ui.closeModal()},today:(b:HTMLButtonElement)=>go(b,day),round:(b:HTMLButtonElement)=>go(b,modal.querySelector('#pending-round-day').value),
    edit:()=>{if(app.memoActions.busy())return;app.ui.closeModal();app.memoWorkspace.editor(ref,ref.list,false,null,true,true)},
    assign:()=>{if(app.memoActions.busy())return;app.ui.closeModal();app.memoWorkspace.assignmentEditor(ref)},
    complete:(b:HTMLButtonElement)=>{if(row.kind==='three')return go(b,day,true);if(app.memoActions.busy())return;app.ui.closeModal();app.memoWorkspace.complete(row.kind==='project'?{...ref,day}:ref)},
    delete:()=>{if(app.memoActions.busy())return;app.ui.closeModal();if(row.kind==='project')app.memoWorkspace.editor(ref,ref.list,false,null,true,true);else app.memoActions.deleteTask(ref)}})
}
function open(row:any){
 if(row.kind==='checkin'){
   if(row.ref.day>A().memoCore.userDay())return A().ui.toast('请在安排日打卡')
   return A().memoWorkspace.complete(row.ref)
 }
 if(row.kind==='project'){
   return A().memoWorkspace.editor({...row.ref,day:A().memoCore.userDay()},'extra',false,props.day,true,true)
 }
 if(!active.value){
   if(row.kind==='three')return edit(row)
   return A().memoWorkspace.editor(row.ref,row.ref.list,false,props.day,true,true)
 }
 A().memoWorkspace.complete(row.ref)
}
</script>
<template>
  <TaskColumn area category="three" class="three-day-column" label="添加轮次任务" :add="selected&&!plan.historical?add:undefined">
    <div class="three-round-header">
      <div class="cal-col-head"><span>三日</span><span v-if="selected" class="mw-column-count">{{plan.done}}/{{plan.total}}</span></div>
      <div v-if="roundDay && selected" class="three-round-controls">
        <span class="three-round-position" data-no-column-add role="img" :aria-label="'第 '+roundDay.number+' 天，共 '+roundDay.total+' 天'">第{{roundDay.number}}/{{roundDay.total}}天</span>
        <q-btn v-if="!plan.historical" flat dense no-caps aria-label="调整日期" @click.stop="A().memoThree.rangeEditor(selected.index,day)">调整</q-btn>
      </div>
      <div v-else class="three-round-controls">尚未安排</div>
    </div>
    <div class="mw-column-meter" role="img" :aria-label="'本轮完成'+plan.done+'/'+plan.total"><span class="mw-column-done" :style="{width:(plan.total?plan.done/plan.total*100:0)+'%'}" /></div>
    <template v-if="selected">
      <div v-if="globals.length" class="three-deadlines"><small>本轮截止事项</small><button v-for="item in globals" :key="item.key" type="button" class="btn btn-small" @click="A().ms.openList(item.due)">{{item.due.slice(5)}} · {{item.title}}</button></div>
      <template v-for="section in sections" :key="section.key">
        <component v-if="section.rows.length" :is="section.key==='delayed'?OverdueTasks:section.label?'details':'div'"
          :key="(selected.index??selected.start)+':'+section.key"
          :scope="section.key==='delayed'?'three:'+(selected.index??selected.start):undefined"
          :count="section.key==='delayed'?section.rows.length:undefined"
          :class="section.key==='finished'?'mw-completed':undefined">
          <summary v-if="section.label">{{section.label}}（{{section.rows.length}}）</summary>
          <div v-for="row in section.rows" :key="row.key" :class="{'round-entry':plan.historical}" :data-round-key="row.key">
            <template v-if="plan.historical">
              <div class="three-future-row"><span>{{row.text}}</span><small>{{row.kind==='project'?(row.overallDone?'项目已达成':row.done?'本轮已推进':'尚未推进'):row.done?'已完成':'未完成'}}</small></div>
              <small v-if="row.due">截止 {{row.due}}</small>
              <details v-if="row.note"><summary>备注</summary><p class="round-snapshot-note">{{row.note}}</p></details>
            </template>
            <OverviewTask v-else :x="row" category="three" :done="row.done" :open="()=>open(row)">
              <small v-if="row.due">截止 {{row.due}}{{row.manual?' · 手动安排':''}}{{row.conflict?' · 截止日位于轮次外':''}}</small>
              <small v-if="row.kind==='project'">{{row.overallDone?'项目已达成':row.done?'本轮已推进':'尚未推进'}}</small>
              <small v-if="row.note">有备注</small>
            </OverviewTask>
          </div>
        </component>
      </template>
    </template>
    <details v-if="pending.length" class="round-pending">
      <summary>待分配轮次（{{pending.length}}）</summary>
      <OverviewTask v-for="row in pending" :key="row.key" :x="row" category="three" :open="()=>managePending(row)"><small v-if="row.delayed">上轮未完成</small><small v-if="row.due">截止 {{row.due}}</small></OverviewTask>
    </details>
  </TaskColumn>
</template>
