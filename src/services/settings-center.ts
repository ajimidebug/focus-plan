// Presentation only. Existing App.* handlers own all data writes and restores.
import { installSyncSettings } from './sync-browser.mjs'
export type SettingsSection = 'data'|'tasks'|'points'|'appearance'|'version'|'advanced'
const sections: Record<SettingsSection,string> = {
  data:'数据与同步',tasks:'任务与计划',points:'积分与习惯',appearance:'主题外观',version:'版本与更新',advanced:'数据体检',
}
const root = () => document.getElementById('view-settings')
export function selectSettingsSection(section: SettingsSection) {
  const el=root()
  if(!el || !Object.hasOwn(sections,section))return
  el.dataset.settingsSection=section
  for(const btn of el.querySelectorAll<HTMLButtonElement>('[data-settings-select]')){
    btn.setAttribute('aria-pressed',String(btn.dataset.settingsSelect===section))
  }
  const heading=el.querySelector('#settings-rule-heading')
  if(heading)heading.textContent=sections[section]
}
interface Actions {onUpdateReady:(value:boolean)=>void;onTransfer:()=>void;onTrash:()=>void;onOpenPane:(pane:string)=>void}
export function installSettingsCenter(actions:Actions) {
  const el=root()
  if(!el)return ()=>{}
  // Move the real updater controls, rather than create another updater.
  const update=document.querySelector('.release-panel')
  const slot=el.querySelector('#settings-update-slot')
  if(update&&slot)slot.append(update)
  const apply=document.getElementById('apply-update')
  const updateState=()=>actions.onUpdateReady(!!apply&&!apply.hidden)
  const observer=new MutationObserver(updateState)
  if(apply)observer.observe(apply,{attributes:true,attributeFilter:['hidden']})
  updateState()
  function floatMode(){
    const mode=window.App.memoFloat?.getMode?.()
    el!.querySelectorAll<HTMLButtonElement>('[data-settings-float]').forEach(button=>{
      button.disabled=!mode
      button.setAttribute('aria-pressed',String(button.dataset.settingsFloat===mode))
    })
  }
  function click(event:MouseEvent){
    const target=event.target
    if(!(target instanceof Element))return
    const button=target.closest<HTMLButtonElement>('button')
    if(!button)return
    const section=button.dataset.settingsSelect as SettingsSection|undefined
    if(section){selectSettingsSection(section);floatMode();return}
    const mode=button.dataset.settingsFloat
    if(mode&&['mini','full','edge'].includes(mode)){window.App.memoFloat?.setMode?.(mode);floatMode();return}
    const pane=button.dataset.settingsPane
    if(pane&&['reviews','queue','ddl'].includes(pane)){actions.onOpenPane(pane);return}
    if(button.id==='settings-module-transfer')actions.onTransfer()
    if(button.id==='settings-trash')actions.onTrash()
  }
  el.addEventListener('click',click)
  window.addEventListener('focus-float-mode',floatMode)
  const disposeSync=installSyncSettings()
  selectSettingsSection('data')
  floatMode()
  return ()=>{disposeSync();observer.disconnect();el.removeEventListener('click',click);window.removeEventListener('focus-float-mode',floatMode)}
}
