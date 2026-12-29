/**
 * Pure decision layer for future snapshot providers. Version tokens are opaque:
 * local is a committed browser snapshot identity; remote is the provider's
 * conditional-write token. A base exists only after a confirmed transfer.
 * No network, credential persistence, merge, store write or automatic restore.
 * @typedef {{local:string,remote:string}} Base
 * @typedef {{local:string,remote:string|null,base:Base|null}} SnapshotState
 * @typedef {{action:'initial-choice'|'none'|'upload'|'download'|'conflict',expectedLocal:string,expectedRemote:string|null}} Decision
 */
const token = x => typeof x === 'string' && x.trim().length > 0
/** @param {SnapshotState} state @returns {Decision} */
export function planSnapshotSync({local,remote,base}) {
  if(!token(local)||(remote!==null&&!token(remote))||
     (base!==null&&(!base||!token(base.local)||!token(base.remote)))) {
    throw new TypeError('A committed local identity and verified provider tokens are required')
  }
  const result = action => ({action,expectedLocal:local,expectedRemote:remote})
  // Never infer which device is authoritative during enrollment.
  if(!base)return result('initial-choice')
  // A disappeared remote snapshot may represent provider failure or deletion.
  if(remote===null)return result('conflict')
  const localChanged=local!==base.local,remoteChanged=remote!==base.remote
  if(localChanged&&remoteChanged)return result('conflict')
  if(localChanged)return result('upload')
  if(remoteChanged)return result('download')
  return result('none')
}
