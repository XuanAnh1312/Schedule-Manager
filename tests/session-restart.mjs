// Run --prepare, restart the isolated QA backend, then run --verify.
import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
const fixture=JSON.parse(await readFile('.local-test/browser-fixture.json','utf8'));
assert.match(fixture.base,/^http:\/\/(localhost|127\.0\.0\.1):8082$/);
const path='.local-test/session-restart-private.json';
const me=token=>fetch(fixture.base+'/api/me',{headers:{Authorization:'Bearer '+token}});
if(process.argv.includes('--prepare')){
 const login=async()=>{
  const r=await fetch(fixture.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:fixture.adminUsername,password:fixture.adminPassword})});
  assert.equal(r.status,200);return (await r.json()).token;
 };
 const revoked=await login(),active=await login();
 const logout=await fetch(fixture.base+'/api/auth/logout',{method:'POST',headers:{Authorization:'Bearer '+revoked}});assert.equal(logout.status,200);
 assert.equal((await me(revoked)).status,401);assert.equal((await me(active)).status,200);
 await writeFile(path,JSON.stringify({revoked,active}),{mode:0o600});console.log('PASS prepared revoked and active sessions for restart');
}else if(process.argv.includes('--verify')){
 const {revoked,active}=JSON.parse(await readFile(path,'utf8'));
 assert.equal((await me(revoked)).status,401);assert.equal((await me(active)).status,200);
 await unlink(path);await writeFile('.local-test/session-restart-evidence.json',JSON.stringify({at:new Date().toISOString(),revokedTokenAfterRestart:401,activeTokenAfterRestart:200}));
 console.log('PASS revoked sessions stay revoked after JVM restart; other active sessions remain valid');
}else throw Error('Specify --prepare or --verify');
