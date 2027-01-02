// Read-only, unauthenticated release gate. No personal data or credential.
import assert from 'node:assert/strict';
const target='https://8.135.51.142',origin='https://ajimidebug.github.io';
const request=async(path,options={})=>fetch(target+path,{cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(20000),...options});
const health=await request('/healthz',{headers:{Origin:origin}});
assert.equal(health.status,200);assert.equal(health.headers.get('access-control-allow-origin'),origin);const capabilities=await health.json();assert.equal(capabilities.ok,true);assert.equal(capabilities.pausedSessions,true,'Server must support paused session snapshots');assert.equal(capabilities.legacyRestArchive,true,'Server must support legacy rest archives');
const preview=await request('/client-test/');
assert.equal(preview.status,404,'Disable isolated client preview before formal release');
const preflight=await request('/v1/snapshot',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'authorization,content-type,if-match'}});
assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
assert.match(preflight.headers.get('access-control-allow-methods')||'',/\bPUT\b/);
for(const h of ['authorization','content-type','if-match','if-none-match'])assert((preflight.headers.get('access-control-allow-headers')||'').toLowerCase().split(/,\s*/).includes(h));
const noToken=await request('/v1/state',{headers:{Origin:origin}});assert.equal(noToken.status,401);assert.equal(noToken.headers.get('access-control-allow-origin'),origin);
const foreign=await request('/v1/state',{headers:{Origin:'https://invalid.example'}});assert.equal(foreign.status,403);
console.log('Trusted HTTPS, production CORS, disabled preview and mandatory authentication verified; no business data accessed.');
