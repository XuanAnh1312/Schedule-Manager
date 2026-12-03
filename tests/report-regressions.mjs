/* Regression checks for BaoCao_KiemThu_Schedule_Manager.docx. Isolated SQL/API server only. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=require('../.local-test/node_modules/playwright'));}
const fixture=JSON.parse(await readFile('.local-test/browser-fixture.json','utf8'));
const base=fixture.base;
assert.match(base,/^http:\/\/(localhost|127\.0\.0\.1):8082$/);
const proof=[],errors=[],prefix='fix_'+Date.now();
const ok=message=>{proof.push(message);console.log('PASS '+message);};
async function call(path,token='',method='GET',body,status=200){
 const r=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const value=await r.json().catch(()=>null);assert.equal(r.status,status,`${method} ${path}: ${JSON.stringify(value)}`);return value;
}
const login=async(username,password)=>(await call('/api/auth/login','','POST',{username,password})).token;
const admin=await login(fixture.adminUsername,fixture.adminPassword);
const password='Report-test@123',changed='Report-changed@123',people=[];
for(const suffix of ['a','b','c']){
 const username=prefix+suffix;
 const row=await call('/api/workspace/employees',admin,'POST',{username,employeeCode:username,fullName:'Report '+suffix,password,status:'active',levelId:'lvl1'},201);
 people.push({...row,username,token:await login(username,password)});
}
const [a,b,outside]=people;
// Logout is per session; changing a password revokes every session, even ones not used to change it.
const other=await login(outside.username,password);
await call('/api/auth/logout',outside.token,'POST');
assert.equal((await call('/api/me',outside.token,'GET',undefined,401)).code,'SESSION_INVALID');
await call('/api/me',other);
await call('/api/auth/change-password',other,'POST',{currentPassword:password,newPassword:changed});
await call('/api/me',other,'GET',undefined,401);
await call('/api/auth/login','','POST',{username:outside.username,password},401);
const fresh=await login(outside.username,changed);await call('/api/me',fresh);
await call('/api/auth/change-password',fresh,'POST',{currentPassword:changed,newPassword:password});
outside.token=await login(outside.username,password);
ok('BUG-11: logout revokes one token; password change revokes all previous sessions; fresh login works');
const date=offset=>{const d=new Date();d.setUTCDate(d.getUTCDate()+offset);return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);};
const p=await call('/api/periods',admin,'POST',{name:prefix,cycle:'weekly',startDate:date(10),endDate:date(12),autoLock:false,requiredDaysOfWeek:[0,1,2,3,4,5,6],applicableUserIds:[a.id,b.id]},201);
for(const endpoint of ['progress','summary','submitted'])await call(`/api/availability/${endpoint}?periodId=${p.id}`,admin);
ok('BUG-03: all three admin availability endpoints accept an existing draft period');
const audit=await call('/api/attendance/audit',admin);assert.ok(audit.some(row=>row.userId===fixture.people[1].id));
assert.ok(audit.every(row=>!Object.hasOwn(row,'user_id')));
await call('/api/attendance/audit?userId='+fixture.people[1].id,a.token,'GET',undefined,403);
const anonymous=await call('/api/me','','GET',undefined,401);assert.ok(anonymous.code&&anonymous.error&&Array.isArray(anonymous.details));
const bad=await call('/api/attendance/check-in',a.token,'POST',{},400);assert.ok(bad.code&&bad.error&&Array.isArray(bad.details));
ok('BUG-13/14: shared error envelope, camelCase attendance, admin global audit and employee ownership enforced');
const response=await fetch(base+'/workspace.html');assert.ok(response.headers.get('content-security-policy')?.includes("frame-ancestors 'self'"));
for(const method of ['PUT','DELETE']){
 const r=await fetch(base+'/api/workspace/employees',{method:'OPTIONS',headers:{Origin:'http://localhost:5500','Access-Control-Request-Method':method,'Access-Control-Request-Headers':'authorization,content-type'}});assert.equal(r.status,200);
}
const denied=await fetch(base+'/api/periods',{method:'OPTIONS',headers:{Origin:'https://untrusted.example','Access-Control-Request-Method':'PUT'}});assert.equal(denied.status,403);
ok('OBS-01: CSP present; known-origin PUT/DELETE allowed and foreign origins blocked');
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 async function uiLogin(username,pass){await page.goto(base);await page.locator('#login-form [name=username]').fill(username);await page.locator('#login-form [name=password]').fill(pass);await page.locator('#login-form button[type=submit]').click();await page.locator('#workspace').waitFor({state:'visible'});await page.locator('#content[aria-busy=false]').waitFor();}
 async function route(name){await page.locator(`[data-route=${name}]`).click();await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await page.locator('#notice.error').count(),0,await page.locator('#notice').textContent());}
 await page.goto(base);await page.locator('#login-form [name=username]').fill('admin');await page.locator('#login-form [name=password]').fill('wrong-password');await page.locator('#login-form button[type=submit]').click();await page.locator('#login-error').filter({hasText:'Tên đăng nhập hoặc mật khẩu không đúng'}).waitFor();
 ok('BUG-01: wrong credentials show the login error instead of an expired-session message');
 await uiLogin(fixture.adminUsername,fixture.adminPassword);await route('availability');assert.ok((await page.locator('#content').textContent()).includes('Áp dụng'));
 await route('periods');await page.getByRole('button',{name:'Tạo kỳ',exact:true}).click();assert.equal(await page.locator('[name=requiredDaysOfWeek]').getAttribute('aria-required'),'true');assert.equal(await page.locator('[name=requiredDaysOfWeek] input[type=checkbox]').count(),7);await page.keyboard.press('Escape');
 await route('directory');await page.getByRole('button',{name:'Thêm nhân viên',exact:true}).click();assert.equal(await page.locator('#editor [name=password]').getAttribute('minlength'),'8');await page.keyboard.press('Escape');
 const removedRoutes='[data-route=plans], [data-route=openShifts]';
 assert.equal(await page.locator(removedRoutes).count(),0);
 ok('BUG-08/09: required-day and password client validation present');
 let opened=await call(`/api/periods/${p.id}/open`,admin,'POST',{version:p.version});
 for(const person of [a,b])await call(`/api/availability/my/submit?periodId=${p.id}`,person.token,'POST',{entries:[10,11,12].map(n=>({date:date(n),slots:[{start:'00:00',end:'23:59',type:'available'}]}))});
 const shifts=[];
 for(const [i,person]of [a,b].entries())shifts.push(await call('/api/schedule/shifts',admin,'POST',{periodId:p.id,name:prefix+' ca '+i,date:date(10+i),startTime:'08:00',endTime:'12:00',mode:'combined',totalRequired:1,mandatoryUserIds:[person.id]},201));
 await call(`/api/periods/${p.id}/lock`,admin,'POST',{version:opened.version});
 let plan=await call('/api/schedule/plans',admin,'POST',{periodId:p.id,name:prefix+' plan',shiftIds:shifts.map(s=>s.id),replaceExisting:false},201);
 plan=(await call(`/api/schedule/plans/${plan.id}/submit`,admin,'POST',{expectedVersion:plan.version})).plan;
 plan=(await call(`/api/schedule/plans/${plan.id}/approve`,admin,'POST',{expectedVersion:plan.version})).plan;
 const ready=await call(`/api/schedule/plans/${plan.id}/readiness`,admin);assert.equal(ready.understaffed.length,0);
 await call(`/api/schedule/plans/${plan.id}/publish`,admin,'POST',{expectedVersion:plan.version,confirmUnderstaffed:false});
 const mine=await call(`/api/my/schedule?from=${p.startDate}&to=${p.endDate}`,a.token);const assignment=mine.shifts.find(s=>s.shiftId===shifts[0].id).assignmentId;
 const candidates=await call('/api/requests/cover-candidates?assignmentId='+assignment,a.token);assert.ok(candidates.some(c=>c.userId===b.id));assert.ok(!candidates.some(c=>c.userId===a.id));
 await call('/api/requests',b.token,'POST',{type:'cover',sourceAssignmentId:assignment,targetUserId:a.id,reason:'Không sở hữu ca'},403);
 ok('Transfer candidates exclude the requester; using another employee assignment returns 403');
 await page.locator('#logout').click();await page.locator('#login').waitFor({state:'visible'});await uiLogin(a.username,password);await route('requests');await page.getByRole('button',{name:'Tạo yêu cầu chuyển ca',exact:true}).click();await page.locator('#editor[open]').waitFor();assert.ok(await page.locator('#editor select').inputValue());await page.locator('#editor-save').click();const target=page.locator('#editor [name=targetUserId]');await target.waitFor();assert.equal(await target.getAttribute('required'),'');await target.selectOption(b.id);assert.equal(await target.inputValue(),b.id);await page.keyboard.press('Escape');
 assert.equal(await page.locator(removedRoutes+', [data-route=rules]').count(),0);
 ok('Transfer dialog allows choosing a colleague');
 const validationPeriod=await call('/api/periods',admin,'POST',{name:prefix+' validation',cycle:'weekly',startDate:date(14),endDate:date(16),autoLock:false,requiredDaysOfWeek:[0,1,2,3,4,5,6],applicableUserIds:[a.id]},201);
 await call(`/api/periods/${validationPeriod.id}/open`,admin,'POST',{version:validationPeriod.version});
 await route('availability');await page.locator('#content [name=period]').selectOption(validationPeriod.id);await page.locator('#content[aria-busy=false]').waitFor();
 await page.locator('#content [name=start]').first().fill('');await page.getByRole('button',{name:'Lưu nháp',exact:true}).click();await page.locator('#notice.error').filter({hasText:'Vui lòng điền đầy đủ'}).waitFor();
 ok('BUG-09: an empty availability time slot displays an explicit validation notice');
 page.once('dialog',dialog=>dialog.accept());
 await route('attendance');const frame=page.frameLocator('#content iframe');await frame.locator('#app-view').waitFor({state:'visible'});const iframeToken=await page.evaluate(()=>sessionStorage.getItem('attendance_jwt'));await frame.locator('#logout-btn').click();await page.locator('#login').waitFor({state:'visible'});assert.equal(await page.evaluate(()=>sessionStorage.getItem('attendance_jwt')),null);await call('/api/me',iframeToken,'GET',undefined,401);
 ok('BUG-04/11: iframe logout clears parent workspace and the server rejects the old token');
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
await writeFile('.local-test/report-regression-evidence.json',JSON.stringify({at:new Date().toISOString(),proof,runtimeErrors:errors},null,2));
