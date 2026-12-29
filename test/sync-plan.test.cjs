'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const plan=()=>import('../src/services/sync-plan.mjs');
test('snapshot decisions are conservative before enrollment and on divergence',async()=>{
  const {planSnapshotSync}=await plan(),base={local:'local-a',remote:'server-1'};
  const cases=[
    [{local:'local-a',remote:null,base:null},'initial-choice'],
    [{local:'local-a',remote:'server-1',base:null},'initial-choice'],
    [{local:'local-a',remote:'server-1',base},'none'],
    [{local:'local-b',remote:'server-1',base},'upload'],
    [{local:'local-a',remote:'server-2',base},'download'],
    [{local:'local-b',remote:'server-2',base},'conflict'],
    [{local:'local-a',remote:null,base},'conflict']
  ];
  for(const [input,action] of cases){
    const before=JSON.stringify(input),decision=planSnapshotSync(input);
    assert.deepEqual(decision,{action,expectedLocal:input.local,expectedRemote:input.remote});
    assert.equal(JSON.stringify(input),before);
  }
});
test('missing or invalid identity cannot authorize a sync decision',async()=>{
  const {planSnapshotSync}=await plan();
  for(const input of [
    {local:'',remote:null,base:null},{local:'local-a',remote:'',base:null},
    {local:'local-a',remote:'server-1',base:{local:'local-a',remote:null}},
    {local:'local-a',remote:undefined,base:null},
    {local:'local-a',remote:'server-1',base:undefined}
  ])assert.throws(()=>planSnapshotSync(input),TypeError);
});
