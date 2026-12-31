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
export function hasActive(data){
  return !!(data.memoSchedule?.sessions?.some(s=>s.status!=='ended')||
    Object.values(data.days||{}).some(d=>d.activeRest||d.activeHourPlan||d.activeLecture))
}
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
  if(hasActive(data))throw Error('请先结束全部计时、休息和小时计划，再同步')
  const d=Object.fromEntries(Object.entries(clone(data)).filter(([k])=>cloudKeys.has(k)))
  d.settings=Object.fromEntries(Object.entries(d.settings||{}).filter(([k])=>settingKeys.has(k)))
  if(d.memoSchedule){delete d.memoSchedule.floatDismissed;delete d.memoSchedule.floatPausedSessionId}
  const images=Object.fromEntries([...refs(d)].map(id=>[id,photos[id]]))
  const result={format:1,data:d,photos:images}
  validateSnapshot(result)
  return result
}
export function validateSnapshot(doc){
  if(!object(doc)||Object.keys(doc).sort().join(',')!=='data,format,photos'||doc.format!==1||!object(doc.data)||!object(doc.photos))throw Error('同步数据结构不受支持')
  const d=doc.data
  if(d.version!==1||!object(d.days)||!object(d.settings)||!Array.isArray(d.ledger)||Object.keys(d).some(k=>!cloudKeys.has(k))||Object.keys(d.settings).some(k=>!settingKeys.has(k)))throw Error('同步数据版本或字段不受支持')
  if(hasActive(d))throw Error('云端包含尚未结束的计时，暂不能恢复')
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
