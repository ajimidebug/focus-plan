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
