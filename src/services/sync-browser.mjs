import {makeSnapshot,validateSnapshot,mergeLocalSettings,stable,hash,bytes,describe,syncBlockers,hasPaused,validMeta,maxBytes,historyLimit} from './sync-core.mjs'
import {planSnapshotSync} from './sync-plan.mjs'
import {rememberedToken,rememberToken,forgetToken,validToken} from './sync-credential.mjs'
const A=()=>window.App
export const isSyncPreview=()=>document.querySelector('meta[name="focus-sync-preview"]')?.content==='1'
export const validSyncPreviewLocation=()=>location.protocol==='https:'&&/^\d{1,3}(?:\.\d{1,3}){3}$/.test(location.hostname)&&location.pathname.startsWith('/client-test/')
const origin=()=>isSyncPreview()?(validSyncPreviewLocation()?location.origin:''):(document.querySelector('meta[name="focus-sync-origin"]')?.getAttribute('content')||'')
const byteLabel=n=>n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB'
const summary=d=>'日记录 '+d.days+' · 积分流水 '+d.ledger+' · 图片 '+d.photos
const stampLabel=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
const errText=e=>e instanceof Error?e.message:'同步操作失败'
function legacyIssues(){
  try{
    const s=JSON.parse(localStorage.getItem('focusPlan.timer.v1')||'null'),live=A().tasks?.getTimer?.()
    return [live||s?.t,s?.cd].filter(Boolean).map(t=>({label:String(t.taskText||t.planContent||t.text||'旧版计时'),reason:'旧版计时快照仍存在，请在旧计时入口确认；不会自动清除'}))
  }catch{return [{label:'旧版计时快照',reason:'无法读取旧版计时状态，请先备份并核对'}]}
}
function idleIssues(data){return [...syncBlockers(data),...legacyIssues()]}
function assertIdle(data){
  const issues=idleIssues(data)
  if(issues.length){const e=Error('有 '+issues.length+' 条运行中或异常的记录需要核对。正常暂停的计时可以同步。');e.syncIssues=issues;throw e}
}
function assertCanCapture(){
  const a=A()
  if(a.store.status().readOnly||a.memoActions?.busy()||a.memoEditor?.busy()||a.framework?.busy()||a.updates?.applying?.())throw Error('请先保存记录并关闭其他操作窗口')
  assertIdle(a.store.data())
}
async function capture(){
  const a=A();assertCanCapture()
  if(!await a.memo.flush())throw Error('笔记未安全保存')
  await a.memcards.readyPhotos()
  if(!await a.memcards.flushPhotos())throw Error('图片尚未安全保存')
  assertCanCapture()
  // Existing app initializes some derived fields lazily; take a fresh durable
  // snapshot before comparing content, not the in-memory recovery export.
  if(!await a.store.save())throw Error('本机记录尚未保存')
  const local=await a.store.syncCommitted()
  assertCanCapture()
  const doc=makeSnapshot(local.data,a.memcards.allPhotos())
  if(!a.store.validate(doc.data))throw Error('本机记录结构异常，未上传')
  const text=stable(doc),size=bytes(text)
  if(size>maxBytes)throw Error('完整同步快照超过 32 MB，请先手动完整备份')
  return {...local, doc,text,size,sha:await hash(text),summary:describe(doc)}
}
const joinBase=(local,remote,workspace)=>({origin:origin(),workspace,local,remote,at:Date.now()})
let bootMessage='', bootSuccess=false
export function installSyncBridge(){
  A().syncBridge={applyPending:async()=>{
    const a=A()
    let stage
    try{
      stage=await a.store.syncRead('pending')
      if(!stage)return
      if(!origin()||stage.base?.origin!==origin())throw Error('同步服务器配置已改变')
      const before=await a.store.syncBootRead()
      if(before.stamp!==stage.expected)throw Error('本机记录在下载准备后已改变')
      assertIdle(before.data)
      const doc=validateSnapshot(stage.doc)
      if(await hash(stable(doc))!==stage.base.local)throw Error('下载内容校验失败')
      const candidate=mergeLocalSettings(doc,before.data)
      if(!a.store.validate(candidate))throw Error('云端记录未通过本机结构校验')
      await a.memcards.readyPhotos()
      if(!await a.memcards.flushPhotos())throw Error('本机图片未安全保存')
      const oldPhotos=a.memcards.allPhotos()
      const backupText=await a.backup.packText(before.data,oldPhotos)
      // Add only immutable, missing assets before main data can reference them.
      await a.memcards.addSyncPhotos(doc.photos)
      await a.store.syncApplyBoot(stage,candidate,backupText)
      bootMessage='云端记录已应用，本机原记录已备份。';bootSuccess=true
    }catch(e){
      bootMessage='未应用待下载记录：'+errText(e)
      if(stage?.id)try{await a.store.syncCancel(stage.id)}catch{bootMessage+='；待应用记录未能清理，请重试。'}
    }
  }}
}
async function request(token,path,opts={}){
  if(!origin())throw Error('尚未配置可信的 HTTPS 同步服务地址')
  if(!validToken(token))throw Error('请输入服务器生成的访问令牌')
  const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),180000)
  try{
    const response=await fetch(origin()+path,{...opts,headers:{Authorization:'Bearer '+token,...opts.headers},credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal})
    if(!response.ok){
      if(response.status===401)throw Error('访问令牌不正确')
      if(response.status===412)throw Error('云端版本已改变，未覆盖任何记录，请重新检查')
      if(response.status===413)throw Error('同步快照超过服务端限制')
      if(response.status===403)throw Error('服务器未授权此网页来源')
      throw Error('同步服务拒绝请求（'+response.status+'）')
    }
    return {text:await response.text(),etag:response.headers.get('ETag')}
  }catch(e){if(e instanceof TypeError||e?.name==='AbortError')throw Error('连接失败或超时，请检查网络、HTTPS 与服务器配置');throw e}
  finally{clearTimeout(timeout)}
}
async function state(token){
  const result=JSON.parse((await request(token,'/v1/state')).text)
  if(result.protocol!==1||!/^[0-9a-f]{32}$/.test(result.workspace)||!(result.current===null||validMeta(result.current)))throw Error('服务器响应版本不兼容')
  return result
}
function assertServerCapabilities(data,remote){
  if(hasPaused(data)&&remote.pausedSessions!==true)throw Error('服务器尚未支持暂停计时同步，请先升级同步服务')
  if(data.memoRest!==undefined&&remote.legacyRestArchive!==true)throw Error('服务器尚未支持旧版休息历史同步，请先升级同步服务')
}
async function readSnapshot(token,meta,history=false){
  const r=await request(token,history?'/v1/history/'+meta.rev:'/v1/snapshot',{headers:{'If-Match':'"'+meta.rev+'"'}})
  if(r.etag!=='"'+meta.rev+'"'||bytes(r.text)!==meta.size||await hash(r.text)!==meta.sha)throw Error('云端快照完整性校验失败')
  const doc=validateSnapshot(JSON.parse(r.text))
  if(stable(doc)!==r.text||!A().store.validate(doc.data))throw Error('云端数据结构或编码不受支持')
  return doc
}
function download(text,name){
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),a=document.createElement('a')
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export function installSyncSettings(){
  const card=document.querySelector('.settings-sync-card')
  if(!card)return ()=>{}
  const el=id=>card.querySelector('#'+id)
  const input=el('sync-token'),status=el('sync-status'),details=el('sync-summary'),cloud=el('sync-cloud'),local=el('sync-local'),last=el('sync-last')
  const controls=Array.from(card.querySelectorAll('[data-sync-command]'))
  const history=el('sync-history'),issuesPanel=el('sync-issues'),issueList=el('sync-issue-list'),credentialStatus=el('sync-credential-status')
  let preview=null,busy=false,disposed=false
  const setMessage=(text,error=false)=>{status.textContent=text;status.dataset.error=String(error)}
  const token=()=>input.value.trim()
  const savedToken=()=>{try{return rememberedToken(localStorage,origin())}catch{return ''}}
  function credentialHint(){credentialStatus.textContent=savedToken()?'已在此设备记住令牌；可随时忘记。':'首次验证成功后记住令牌，仅保存在此设备。'}
  function saveCredential(){
    try{rememberToken(localStorage,origin(),token())}catch{}
    credentialHint()
  }
  function showIssues(rows=[]){
    issueList.replaceChildren()
    for(const row of rows){
      const li=document.createElement('li'),name=document.createElement('strong'),desc=document.createElement('span')
      name.textContent=row.label;desc.textContent=' — '+row.reason;li.append(name,desc)
      if(row.day&&/^\d{4}-\d{2}-\d{2}$/.test(row.day)){
        const b=document.createElement('button');b.type='button';b.className='btn btn-small';b.textContent='查看当天时间轴';b.onclick=()=>A().memoSchedule.open({day:row.day});li.append(' ',b)
      }
      issueList.append(li)
    }
    issuesPanel.hidden=!rows.length
  }
  async function authenticatedState(){const remote=await state(token());saveCredential();return remote}
  function refreshButtons(){
    for(const b of controls){
      const cmd=b.dataset.syncCommand
      let enabled=!!origin()&&validToken(token())&&!busy
      if(cmd==='recovery')enabled=!busy
      if(cmd==='forget')enabled=!busy&&!!(token()||savedToken())
      if(cmd==='upload')enabled=enabled&&!!preview&&['initial-choice','upload','conflict'].includes(preview.action)
      if(cmd==='download')enabled=enabled&&!!preview?.remote.current&&['initial-choice','download','conflict'].includes(preview.action)
      if(cmd==='export')enabled=enabled&&!!preview?.remote.current
      b.disabled=!enabled
    }
    input.disabled=busy
  }
  async function recent(){
    try{
      const base=await A().store.syncRead('base')
      last.textContent=base?.origin===origin()?stampLabel(base.at):'尚未同步'
      el('sync-recovery').hidden=!await A().store.syncRead('recovery')
    }catch{last.textContent='状态不可读取'}
  }
  function clearPreview(){preview=null;details.hidden=true;history.replaceChildren();refreshButtons()}
  async function check(){
    const remote=await authenticatedState(), localSnapshot=await capture()
    assertServerCapabilities(localSnapshot.doc.data,remote)
    const saved=await A().store.syncRead('base'),base=saved?.origin===origin()&&saved.workspace===remote.workspace?saved:null
    let action=planSnapshotSync({local:localSnapshot.sha,remote:remote.current?.rev||null,base:base?{local:base.local,remote:base.remote}:null}).action
    if(remote.current?.sha===localSnapshot.sha){
      action='none'
      await A().store.syncWrite('base',joinBase(localSnapshot.sha,remote.current.rev,remote.workspace))
    }
    preview={remote,local:localSnapshot,action}
    local.textContent=summary(localSnapshot.summary)+' · '+byteLabel(localSnapshot.size)
    cloud.textContent=remote.current?stampLabel(remote.current.created)+' · '+byteLabel(remote.current.size):'空白'
    details.hidden=false
    const labels={none:'本机与云端记录一致。',upload:'本机有新改动，可以上传。',download:'云端有新版本，可以下载。','initial-choice':remote.current?'首次连接：先确认哪一份记录正确，再选择上传或下载。':'云端尚无记录，可上传本机首次快照。',conflict:'双方记录已变化或云端已重置。不会自动覆盖；请先导出双方备份，再明确选择。'}
    setMessage(labels[action],action==='conflict');await recent()
  }
  async function verifyPreview(){
    if(!preview)throw Error('请先检查同步状态')
    const now=await capture()
    if(now.sha!==preview.local.sha)throw Error('检查后本机记录发生变化，请重新检查')
    const remote=await authenticatedState()
    assertServerCapabilities(now.doc.data,remote)
    if(remote.workspace!==preview.remote.workspace||remote.current?.rev!==preview.remote.current?.rev)throw Error('检查后云端已改变，请重新检查')
    return {now,remote}
  }
  async function upload(){
    if(!preview||!['initial-choice','upload','conflict'].includes(preview.action))throw Error('当前不允许上传，请重新检查')
    if(!window.confirm(preview.remote.current?'以本机快照为准上传？云端旧版本将按保留策略保存，其他设备需要重新检查。':'将本机记录（含引用图片）上传到空白云端？'))return
    const {now,remote}=await verifyPreview()
    const headers={'Content-Type':'application/json',...(remote.current?{'If-Match':'"'+remote.current.rev+'"'}:{'If-None-Match':'*'})}
    const r=JSON.parse((await request(token(),'/v1/snapshot',{method:'PUT',headers,body:now.text})).text)
    if(!validMeta(r.current)||r.current.sha!==now.sha)throw Error('上传结果未能确认')
    await A().store.syncWrite('base',joinBase(now.sha,r.current.rev,remote.workspace))
    clearPreview();setMessage('已确认云端保存。若上传期间本机有新改动，请重新检查。');await recent()
  }
  async function applyDownload(){
    if(!preview||!preview.remote.current||!['initial-choice','download','conflict'].includes(preview.action))throw Error('当前不允许下载，请重新检查')
    const meta=preview.remote.current
    const doc=await readSnapshot(token(),meta)
    const info=describe(doc)
    if(!window.confirm('云端：'+summary(info)+'。以云端为准应用后会重新打开应用，本机原记录将保留完整恢复备份。是否继续？'))return
    const {now,remote}=await verifyPreview()
    if(remote.current.rev!==meta.rev)throw Error('云端已改变，请重新检查')
    const candidate=mergeLocalSettings(doc,now.data)
    if(!A().store.validate(candidate))throw Error('云端记录未通过本机结构校验')
    // Stage only; application happens in the next startup before settlements.
    const envelope={id:crypto.randomUUID(),doc,base:joinBase(meta.sha,meta.rev,remote.workspace)}
    await A().store.syncStage(now.stamp,envelope)
    setMessage('准备完成，正在重新打开应用。')
    location.reload()
  }
  async function exportCloud(meta,fromHistory=false){
    const doc=await readSnapshot(token(),meta,fromHistory)
    download(await A().backup.packText(doc.data,doc.photos),'focus-plan-cloud-'+meta.rev.slice(0,8)+'.json')
    setMessage('已发起云端快照文件下载；不改变本机记录。')
  }
  async function listHistory(){
    const r=JSON.parse((await request(token(),'/v1/history')).text)
    if(!Array.isArray(r.history)||r.history.some(x=>!validMeta(x)))throw Error('云端历史格式异常')
    saveCredential()
    history.replaceChildren()
    for(const meta of r.history){
      const line=document.createElement('div'),b=document.createElement('button')
      line.className='sync-history-row';line.textContent=stampLabel(meta.created)+' · '+byteLabel(meta.size)
      b.className='btn';b.type='button';b.textContent='下载备份';b.onclick=()=>run(()=>exportCloud(meta,true))
      line.append(b);history.append(line)
    }
    if(!r.history.length)history.textContent='云端尚无历史版本'
    setMessage('已读取云端历史版本（最多 '+historyLimit+' 份）。')
  }
  async function run(fn){
    if(busy||disposed)return
    busy=true;refreshButtons()
    showIssues()
    try{await fn()}catch(e){clearPreview();showIssues(e?.syncIssues||[]);setMessage(errText(e),true)}
    finally{busy=false;refreshButtons()}
  }
  function onClick(e){
    const cmd=e.target.closest?.('[data-sync-command]')?.dataset.syncCommand
    if(cmd==='test')void run(async()=>{await authenticatedState();clearPreview();setMessage('连接与身份验证成功；未传输记录。')})
    if(cmd==='forget'&&!busy){
      let ok=false;try{ok=forgetToken(localStorage,origin())}catch{}
      input.value='';clearPreview();credentialHint()
      setMessage(ok?'已忘记本机令牌；服务器令牌未更换。':'无法清除本机已保存的令牌，请核对浏览器存储。',!ok)
    }
    if(cmd==='check')void run(check)
    if(cmd==='upload')void run(upload)
    if(cmd==='download')void run(applyDownload)
    if(cmd==='export')void run(()=>exportCloud(preview.remote.current))
    if(cmd==='history')void run(listHistory)
    if(cmd==='recovery')void run(async()=>{const v=await A().store.syncRead('recovery');if(typeof v!=='string')throw Error('尚无同步前备份');download(v,'focus-plan-before-sync.json');setMessage('已发起本机恢复备份下载。')})
  }
  function onInput(){clearPreview();showIssues();setMessage(origin()?'验证成功后会在本机记住此令牌。':'尚未配置可信的 HTTPS 同步服务。')}
  el('sync-endpoint').textContent=origin()||'待配置 HTTPS'
  el('sync-configured').hidden=!origin()
  el('sync-unconfigured').hidden=!!origin()
  el('sync-manual-state').textContent=origin()?'手动同步 · 本地优先':'仅本机保存'
  input.value=savedToken();credentialHint()
  card.addEventListener('click',onClick);input.addEventListener('input',onInput)
  setMessage(bootMessage||(origin()?(savedToken()?'已记住本机令牌，可直接检查同步。':'首次输入令牌并验证；之后无需重复输入。'):'尚未配置可信的 HTTPS 同步服务。'),!!bootMessage&&!bootSuccess)
  void recent();refreshButtons()
  return ()=>{disposed=true;card.removeEventListener('click',onClick);input.removeEventListener('input',onInput);input.value=''}
}
