<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useScreen } from './stores/screen'
import { installFramework, startLegacy } from './services/framework'
import legacyHTML from './legacy-template.html?raw'
import { isSyncPreview, validSyncPreviewLocation } from './services/sync-browser.mjs'
import { views } from './router'
import { installSettingsCenter, selectSettingsSection, type SettingsSection } from './services/settings-center'

const screen=useScreen(), route=useRoute(), router=useRouter()
const host=ref<HTMLElement>(), stats=ref<HTMLElement>()
const primary=[{view:'memo',name:'笔记',symbol:'✎'},{view:'tasks',name:'任务',symbol:'☷'},{view:'timeline',name:'时间轴',symbol:'◷'},{view:'checkin',name:'积分',symbol:'✓'}]
type MenuItem={name:string,view?:string,action?:string,section?:SettingsSection}
const groups: {name:string,items:MenuItem[]}[] = [
  {name:'任务与计划',items:[
    {name:'长期拓展',action:'extra'},{name:'待安排任务',action:'queue'},{name:'复习与周期管理',action:'reviews'},
    {name:'截止日期',action:'ddl'},{name:'详细任务管理',action:'details'},{name:'基础任务与归档',action:'legacy'}]},
  {name:'历史与统计',items:[
    {name:'任务历史',action:'history'},{name:'笔记历史',view:'memo-history'},{name:'日历',view:'calendar'},
    {name:'历史统计',view:'stats'},{name:'今日复盘',view:'memo-review'}]},
  {name:'学习与生活',items:[{name:'闪卡',view:'cards'},{name:'错题',view:'mistakes'},{name:'运动',view:'sport'}]},
  {name:'数据与系统',items:[
    {name:'数据与同步',section:'data'},{name:'批量导入导出',action:'transfer'},{name:'删除记录',action:'trash'},{name:'设置与备份',view:'settings'}]},
]
const names=Object.fromEntries([...primary,...groups.flatMap(g=>g.items)].filter((i:MenuItem)=>i.view).map((x:MenuItem)=>[x.view!,x.name]))
const updateReady=ref(false)
const syncPreview=isSyncPreview()
const syncConfigured=syncPreview?validSyncPreviewLocation():!!document.querySelector('meta[name="focus-sync-origin"]')
let disposeSettings: (()=>void)|undefined
function openSettings(section?:SettingsSection) {
  if(!screen.ready)return
  if(section)selectSettingsSection(section)
  navigate('settings')
}
function openMenu(item:MenuItem) {
  if(item.section)openSettings(item.section)
  else if(item.view)navigate(item.view)
  else if(item.action)extra(item.action)
}
function navigate(view:string) {
  if(!screen.ready)return
  screen.more=false
  if(screen.view==='tasks'&&view==='tasks'){window.App.memoWorkspace.returnToday();return}
  if(view==='memo')void window.App.memo.returnToday()
  if(route.params.page!==view)void router.push('/'+view)
  else window.App.app.switchView(view)
}
function returnNow() { document.querySelector<HTMLButtonElement>('#memo-schedule-panel [data-sc=now]')?.click() }
function extra(kind:string) {
  screen.more=false
  if(['history','queue','reviews','legacy','details','extra'].includes(kind)){window.App.app.switchView('tasks');window.App.memoWorkspace.showPane(kind)}
  if(kind==='transfer')window.App.memoTransfer?.open()
  if(kind==='trash')window.App.memoActions.trash()
  if(kind==='ddl')window.App.ms.open()
}
watch(()=>route.params.page,(v)=>{if(screen.ready){const page=typeof v==='string'&&views.has(v)?v:'memo';if(screen.view!==page)window.App.app.switchView(page)}})
onMounted(async()=>{
  if(!host.value)return
  if(syncPreview&&!validSyncPreviewLocation()){
    screen.failed='测试版本仅允许在独立 HTTPS IP 测试页面打开，已阻止读取本机记录。'
    screen.phase='error'
    return
  }
  await router.isReady()
  const requestedPage=String(route.params.page||'memo')
  host.value.innerHTML=legacyHTML
  try {
    installFramework(screen,router)
    await startLegacy(screen)
    const stat=document.querySelector('#stat-bar')
    if(stat&&stats.value)stats.value.append(stat)
    disposeSettings=installSettingsCenter({onUpdateReady:value=>{updateReady.value=value},onTransfer:()=>extra('transfer'),onTrash:()=>extra('trash'),onOpenPane:kind=>extra(kind)})
    screen.ready=true
    const v=requestedPage
    window.App.app.switchView(views.has(v)?v:'memo')
  } catch(error:any) { screen.failed=error?.message||'启动未完成';screen.phase='error' }
})
onBeforeUnmount(()=>disposeSettings?.())
</script>
<template>
  <q-layout view="hHh lpR fFf" class="framework-shell">
    <q-header bordered class="app-topbar">
      <q-toolbar class="shell-toolbar">
        <q-toolbar-title><span class="shell-brand">随手记</span><span class="shell-location">{{names[screen.view]||'时间轴'}}</span></q-toolbar-title>
        <q-btn v-if="screen.ready && screen.view==='timeline'" id="timeline-return-now" flat dense no-caps label="回到现在" @click="returnNow" />
        <q-btn flat dense no-caps label="设置" aria-label="设置与完整备份" :disable="!screen.ready" @click="openSettings()" />
      </q-toolbar>
      <div v-if="syncPreview" class="q-px-md q-py-xs bg-amber-2 text-brown-10 text-weight-medium" role="status">同步测试环境 · 仅使用测试记录，请勿导入真实备份</div>
      <div ref="stats" class="shell-stats legacy-host" />
      <div class="shell-save-status" :data-state="screen.phase">
        <span class="shell-save-message" role="status">{{screen.storage}}</span>
        <q-btn v-if="screen.ready" flat dense no-caps class="shell-status-link" :label="syncConfigured?'同步':'仅本机'" :aria-label="syncConfigured?'打开跨设备同步与备份':'跨设备同步与备份（目前仅本机保存）'" @click="openSettings('data')" />
        <q-btn v-if="screen.ready && updateReady" flat dense no-caps class="shell-status-link shell-update-link" label="新版可用" @click="openSettings('version')" />
      </div>
    </q-header>
    <q-page-container>
      <div v-if="!screen.ready&&!screen.failed" class="app-loading" role="status"><q-spinner color="primary" size="32px" /><p>正在读取本机记录…</p></div>
      <q-banner v-if="screen.failed" class="boot-error"><p>启动未完成，原有记录未清除。</p><p>{{screen.failed}}</p><a v-if="!syncPreview||validSyncPreviewLocation()" href="./recovery.html">导出记录或打开恢复入口</a></q-banner>
      <div ref="host" class="legacy-host" :class="{'framework-not-ready':!screen.ready}" />
    </q-page-container>
    <q-footer bordered class="app-bottom-nav">
      <nav aria-label="主导航" class="bottom-grid">
        <q-btn v-for="item in primary" :key="item.view" flat no-caps class="bottom-nav-item" :class="{'nav-active':screen.view===item.view||(item.view==='timeline'&&screen.view==='memo-timeaxis')}" :aria-current="screen.view===item.view?'page':undefined" @click="navigate(item.view)"><span class="nav-symbol" aria-hidden="true">{{item.symbol}}</span><span>{{item.name}}</span></q-btn>
        <q-btn flat no-caps class="bottom-nav-item" :class="{'nav-active':screen.more}" :aria-expanded="screen.more" aria-controls="more-pages" @click="screen.more=!screen.more"><span class="nav-symbol" aria-hidden="true">⋯</span><span>更多</span></q-btn>
      </nav>
    </q-footer>
    <q-dialog v-model="screen.more" position="bottom" aria-label="更多页面">
      <q-card id="more-pages" class="more-sheet"><q-card-section class="more-title"><h2>更多</h2><q-btn flat dense label="收起" v-close-popup /></q-card-section><q-separator />
        <q-card-section class="more-groups">
          <section v-for="group in groups" :key="group.name" class="more-group" :aria-label="group.name">
            <h3>{{group.name}}</h3>
            <div class="more-grid"><q-btn v-for="item in group.items" :key="item.name" flat no-caps :label="item.name" @click="openMenu(item)" /></div>
          </section>
        </q-card-section>
        <q-card-section class="more-foot">版本 {{windowRelease}} · 本机记录优先</q-card-section>
      </q-card>
    </q-dialog>
  </q-layout>
</template>
<script lang="ts">const windowRelease=window.__RELEASE</script>
