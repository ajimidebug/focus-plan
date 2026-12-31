'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {IDBFactory}=require('fake-indexeddb');
const source=fs.readFileSync(require('path').join(__dirname,'../js/store.js'),'utf8');
function device(db,mem){
 const ctx={indexedDB:db,localStorage:{getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k)},console,setTimeout,clearTimeout};
 ctx.window=ctx;vm.runInNewContext(source,ctx);return ctx.App.store;
}
const clone=x=>JSON.parse(JSON.stringify(x));
test('staged download is boot-only and atomic with original backup and confirmed baseline',async()=>{
 const db=new IDBFactory(),mem=new Map(),s=device(db,mem);assert(await s.load());
 s.data().ledger.push({id:'local',points:2});assert(await s.save());
 const before=await s.syncCommitted(),next=clone(before.data);next.ledger=[{id:'cloud',points:5}];
 const envelope={id:'stage1',doc:{},base:{local:'sha',remote:'rev'}};
 await s.syncStage(before.stamp,envelope);
 assert.equal(s.data().ledger[0].id,'local');
 const s2=device(db,mem);assert(await s2.load());
 const stage=await s2.syncRead('pending');assert.equal(stage.expected,before.stamp);
 await s2.syncApplyBoot(stage,next,'original-complete-pack');
 assert.equal(s2.data().ledger[0].id,'cloud');assert.equal(await s2.syncRead('recovery'),'original-complete-pack');
 assert.equal((await s2.syncRead('base')).remote,'rev');assert.equal(await s2.syncRead('pending'),null);
 assert.equal(JSON.parse(mem.get('focusPlanData.v1')).ledger[0].id,'cloud');
 s.data().ledger.push({id:'late',points:3});assert.equal(await s.save(),false);
});
test('local edits after staging prevent application and preserve both records',async()=>{
 const db=new IDBFactory(),mem=new Map(),s=device(db,mem);await s.load();
 const before=await s.syncCommitted();await s.syncStage(before.stamp,{id:'stage',base:{remote:'r'}});
 s.data().ledger.push({id:'after',points:2});await s.save();
 const s2=device(db,mem);await s2.load();const stage=await s2.syncRead('pending');
 await assert.rejects(()=>s2.syncApplyBoot(stage,before.data,'old'),/改变/);
 assert.equal(s2.data().ledger[0].id,'after');assert.equal(await s2.syncRead('recovery'),null);
 await s2.syncCancel('not-stage');assert.equal((await s2.syncRead('pending')).id,'stage');
 await s2.syncCancel('stage');assert.equal(await s2.syncRead('pending'),null);
});
