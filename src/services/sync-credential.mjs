export const credentialKey='focusPlan.syncCredential.v1'
export const validToken=t=>typeof t==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(t)
export function rememberedToken(storage,origin){
  if(!origin)return ''
  try{const v=JSON.parse(storage.getItem(credentialKey)||'null');return v?.origin===origin&&validToken(v.token)?v.token:''}catch{return ''}
}
export function rememberToken(storage,origin,token){
  if(!origin||!validToken(token))return false
  try{storage.setItem(credentialKey,JSON.stringify({origin,token}));return rememberedToken(storage,origin)===token}catch{return false}
}
export function forgetToken(storage,origin){
  try{let value;try{value=JSON.parse(storage.getItem(credentialKey)||'null')}catch{storage.removeItem(credentialKey);return true}if(value?.origin===origin)storage.removeItem(credentialKey);return !rememberedToken(storage,origin)}catch{return false}
}
