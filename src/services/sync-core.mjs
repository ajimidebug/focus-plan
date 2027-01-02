import schema from '../../sync-server/schema.json' with {type:'json'}
const cloudKeys=new Set(schema.dataKeys), settingKeys=new Set(schema.settingsKeys)
const internalKeys=new Set(['_storageRevision','_storageCommit'])
const badKeys=new Set(['__proto__','prototype','constructor'])
const photoPattern=/^data:image\/(jpeg|png|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/i
export const maxBytes=schema.maxBytes
export const historyLimit=schema.historyLimit
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const clone=x=>JSON.parse(JSON.stringify(x))
function sorted(x,depth=0){
  if(depth>100)throw Error('数据层级过深')
  if(Array.isArray(x))return x.map(v=>sorted(v,depth+1))
  if(object(x))return Object.fromEntries(Object.keys(x).sort().map(k=>{
    if(badKeys.has(k))throw Error('数据含不受支持的字段')
    return [k,sorted(x[k],depth+1)]
  }))
  if(typeof x==='number'&&!Number.isFinite(x))throw Error('数据含无效数字')
  return x
}
export const stable=x=>JSON.stringify(sorted(x))
export async function hash(text){
  const bytes=new TextEncoder().encode(text)
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
}
// A paused session is a resume point, not active time. Preserve it byte-for-byte
// when every recorded interval is closed. Do not guess missing timestamps.
export function syncBlockers(data){
  const issues=[]
  for(const s of data.memoSchedule?.sessions||[]){
    if(s?.status==='ended')continue // Legacy ended records may have inferred end times.
    const title=String(s?.title||'未命名计时'),start=s?.chunks?.at?.(-1)?.start
    // Beijing user-day boundary is 04:00, i.e. UTC+4 for the day key.
    const when=Number.isFinite(start)?new Date(start+4*3600000):null
    const day=when&&Number.isFinite(when.getTime())?when.toISOString().slice(0,10):typeof s?.ref?.day==='string'?s.ref.day:''
    const label=(day?day+' · ':'')+title
    if(s?.status==='paused'&&Array.isArray(s.chunks)&&s.chunks.every(c=>c&&Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.end>=c.start))continue
    issues.push({label,reason:s?.status==='running'?'计时仍在运行，请暂停后同步':s?.status==='paused'?'暂停计时有未闭合或无效时段，请核对时间记录':'计时状态异常，请核对时间记录',day})
  }
  for(const [day,d] of Object.entries(data.days||{})){
    for(const [key,name] of [['activeRest','休息'],['activeHourPlan','小时计划'],['activeLecture','听课计时']]){
      if(d?.[key])issues.push({label:day+' · '+name,reason:'旧版活动记录仍未结束，请核对原记录',day})
    }
  }
  return issues
}
export const hasActive=data=>syncBlockers(data).length>0
export const hasPaused=data=>!!data.memoSchedule?.sessions?.some(s=>s.status==='paused')
function refs(data){
  const ids=new Set()
  function visit(x,depth=0){
    if(depth>100)throw Error('数据层级过深')
    if(!x||typeof x!=='object')return
    for(const [k,v] of Object.entries(x)){
      if(badKeys.has(k))throw Error('数据含不受支持的字段')
      if(k==='frontImgs'||k==='backImgs'){
        if(!Array.isArray(v)||v.some(id=>typeof id!=='string'||!id))throw Error('图片引用异常')
        v.forEach(id=>ids.add(id))
      }else visit(v,depth+1)
    }
  }
  visit(data);return ids
}
export function makeSnapshot(data,photos){
  const unknown=Object.keys(data).filter(k=>!cloudKeys.has(k)&&!internalKeys.has(k))
  if(unknown.length)throw Error('存在尚未审计的记录字段，已停止同步：'+unknown.join('、'))
  if(hasActive(data))throw Error('有计时或旧版活动需要核对，暂停后再同步')
  const d=Object.fromEntries(Object.entries(clone(data)).filter(([k])=>cloudKeys.has(k)))
  d.settings=Object.fromEntries(Object.entries(d.settings||{}).filter(([k])=>settingKeys.has(k)))
  if(d.memoSchedule){delete d.memoSchedule.floatDismissed;delete d.memoSchedule.floatPausedSessionId}
  const images=Object.fromEntries([...refs(d)].map(id=>[id,photos[id]]))
  const result={format:1,data:d,photos:images}
  validateSnapshot(result)
  return result
}
// 170.6 stored rest intervals; 170.7 retired the rest timer and kept this
// archive untouched. An absent end is historical, not a currently active rest.
function validRestArchive(x){
  return object(x)&&x.version===1&&Array.isArray(x.intervals)&&x.intervals.every(i=>
    object(i)&&typeof i.id==='string'&&!!i.id&&Number.isFinite(i.startedAt)&&
    (i.endedAt==null||Number.isFinite(i.endedAt)&&i.endedAt>=i.startedAt)&&
    (i.pausedSessionId==null||typeof i.pausedSessionId==='string')&&
    (i.resumedTitle==null||typeof i.resumedTitle==='string'))
}
export function validateSnapshot(doc){
  if(!object(doc)||Object.keys(doc).sort().join(',')!=='data,format,photos'||doc.format!==1||!object(doc.data)||!object(doc.photos))throw Error('同步数据结构不受支持')
  const d=doc.data
  if(d.version!==1||!object(d.days)||!object(d.settings)||!Array.isArray(d.ledger)||Object.keys(d).some(k=>!cloudKeys.has(k))||Object.keys(d.settings).some(k=>!settingKeys.has(k)))throw Error('同步数据版本或字段不受支持')
  if(d.memoRest!==undefined&&!validRestArchive(d.memoRest))throw Error('旧版休息历史结构异常，请先备份并核对')
  if(hasActive(d))throw Error('云端包含运行中的计时或异常未闭合时段，暂不能恢复')
  const required=refs(d)
  for(const id of required)if(typeof doc.photos[id]!=='string'||!photoPattern.test(doc.photos[id]))throw Error('同步数据缺少有效图片')
  for(const [id,p] of Object.entries(doc.photos))if(!required.has(id)||typeof p!=='string'||!photoPattern.test(p))throw Error('同步图片格式或引用异常')
  sorted(doc)
  return doc
}
export function mergeLocalSettings(remote,local){
  validateSnapshot(remote)
  const result=clone(remote.data)
  result.settings={...Object.fromEntries(Object.entries(local.settings||{}).filter(([k])=>!settingKeys.has(k)&&!badKeys.has(k))),...result.settings}
  return result
}
export function describe(doc){
  return {days:Object.keys(doc.data.days).length,ledger:doc.data.ledger.length,photos:Object.keys(doc.photos).length}
}
export function bytes(text){return new TextEncoder().encode(text).length}
export function validMeta(x){return object(x)&&/^[0-9a-f]{32}$/.test(x.rev)&&/^[0-9a-f]{64}$/.test(x.sha)&&Number.isSafeInteger(x.size)&&x.size>0&&x.size<=maxBytes&&Number.isSafeInteger(x.created)}
