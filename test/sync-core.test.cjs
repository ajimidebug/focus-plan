'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const core=()=>import('../src/services/sync-core.mjs');
const d=()=>({version:1,createdAt:'2026-12-29T00:00:00Z',days:{},ledger:[{id:'entry',points:5}],settings:{aiKey:'never upload',theme:'dark',baseRewardPoints:10},_storageRevision:1,_storageCommit:'a',memcards:[{frontImgs:['a']}]});
const p={a:'data:image/png;base64,aGVsbG8=',orphan:'data:image/png;base64,eHl6'};
test('cloud fingerprint excludes local commits, device settings, credentials and unused pictures',async()=>{
 const c=await core(), first=c.makeSnapshot(d(),p), other=d();
 other._storageCommit='b';other._storageRevision=99;other.settings.aiKey='different';other.settings.theme='ocean';
 assert.equal(await c.hash(c.stable(first)),await c.hash(c.stable(c.makeSnapshot(other,p))));
 assert.equal(first.data.settings.aiKey,undefined);assert.equal(first.data.settings.theme,undefined);
 assert.deepEqual(Object.keys(first.photos),['a']);assert.equal(first.data.ledger[0].points,5);
 other.ledger[0].points=7;assert.notEqual(await c.hash(c.stable(first)),await c.hash(c.stable(c.makeSnapshot(other,p))));
 const restored=c.mergeLocalSettings(first,other);
 assert.equal(restored.settings.aiKey,'different');assert.equal(restored.settings.theme,'ocean');assert.equal(restored.settings.baseRewardPoints,10);
});
test('unsupported data and unsafe photos fail closed, no running task snapshot',async()=>{
 const c=await core();
 assert.throws(()=>c.makeSnapshot({...d(),unreviewed:'secret'},p),/尚未审计/);
 assert.throws(()=>c.makeSnapshot(d(),{}),/图片/);
 assert.throws(()=>c.makeSnapshot({...d(),memoSchedule:{sessions:[{status:'paused'}]}},p),/计时/);
 const doc=c.makeSnapshot(d(),p);doc.data.settings.aiKey='secret';assert.throws(()=>c.validateSnapshot(doc));
 assert.throws(()=>c.stable(JSON.parse('{"__proto__":{"a":1}}')));
});

test('paused intervals are preserved, actual active and malformed states are individually identified',async()=>{
 const c=await core(),data=d(),session={id:'s',title:'旧暂停任务',ref:{kind:'queue',id:'q'},status:'paused',chunks:[{start:100,end:200}]};
 data.memoSchedule={version:1,items:[],sessions:[session],floatPausedSessionId:'s'};
 const doc=c.makeSnapshot(data,p);assert.deepEqual(doc.data.memoSchedule.sessions,[session]);assert.equal(doc.data.memoSchedule.floatPausedSessionId,undefined);assert(!c.hasActive(data));assert(c.hasPaused(data));
 session.status='running';session.chunks[0].end=null;assert.match(c.syncBlockers(data)[0].label,/旧暂停任务/);assert.throws(()=>c.makeSnapshot(data,p),/计时/);
 session.status='paused';assert.throws(()=>c.makeSnapshot(data,p),/计时/);session.chunks[0].end=200;
 data.days['2026-12-29']={activeRest:{id:'rest'}};assert.match(c.syncBlockers(data)[0].label,/2026-12-29.*休息/);
});
test('remembered credential is device and endpoint scoped and removable',async()=>{
 const c=await import('../src/services/sync-credential.mjs'),m=new Map(),storage={getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
 const token='test_only_abcdefghijklmnopqrstuvwxyz123456',origin='https://example.test';assert.equal(c.rememberedToken(storage,origin),'');assert(c.rememberToken(storage,origin,token));assert.equal(c.rememberedToken(storage,origin),token);assert.equal(c.rememberedToken(storage,'https://other.test'),'');assert(!c.rememberToken(storage,origin,'bad'));assert.equal(c.rememberedToken(storage,origin),token);assert(c.forgetToken(storage,origin));assert.equal(c.rememberedToken(storage,origin),'');
});

test('retired memoRest history synchronizes without altering open historical intervals or starting a timer',async()=>{
 const c=await core(),data=d(),archive={version:1,intervals:[{id:'old-open',startedAt:100,pausedSessionId:'old-task'},{id:'old-ended',startedAt:200,endedAt:300,pausedSessionId:null,resumedTitle:'旧任务'}]};
 data.memoRest=archive;
 const doc=c.makeSnapshot(data,p);
 assert(!c.hasActive(data));assert.deepEqual(doc.data.memoRest,archive);
 assert.deepEqual(c.mergeLocalSettings(doc,d()).memoRest,archive);
 assert.equal('endedAt' in doc.data.memoRest.intervals[0],false);
 for(const malformed of [null,{version:2,intervals:[]},{version:1,intervals:[{id:'bad',startedAt:true}]},{version:1,intervals:[{id:'bad',startedAt:20,endedAt:10}]}]){
  assert.throws(()=>c.makeSnapshot({...data,memoRest:malformed},p),/旧版休息历史结构异常/);
 }
});
