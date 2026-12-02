import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const base = 'http://127.0.0.1:8082';
async function call(path, {method = 'GET', token, body, status = 200} = {}) {
  const response = await fetch(base+path, {
    method,
    headers: {
      ...(token && {Authorization: 'Bearer '+token}),
      ...(body !== undefined && {'Content-Type': 'application/json'})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json();
  assert.equal(response.status, status, method+' '+path+' '+(result.code||''));
  return result;
}

// This check requires the dedicated QA database prepared by prepare-moc-a-db.ps1.
assert.equal(process.env.SM_RUN_HR_QA, 'true', 'Enable only against the dedicated QA server on port 8082.');
const login = async (username, password) => (await call('/api/auth/login', {
  method: 'POST', body: {username,password}
})).token;
const admin = await login('admin', process.env.SM_TEST_PASSWORD || 'Admin@123');
const username = 'hrqa'+Date.now();
const password = 'TemporaryHR-2026!';
const employee = await call('/api/workspace/employees', {
  method: 'POST', token: admin, status: 201,
  body: {username,password,employeeCode:username,fullName:'Nhân viên QA HR',status:'active'}
});
const listing = await call('/api/workspace/employees/page?q='+username,{token:admin});
assert.equal(listing.employeeHrAvailable,true);
assert.equal(listing.items[0].id,employee.id);
const worker = await login(username, password);
const path = '/api/workspace/employees/'+employee.id+'/hr';
await call(path, {token: worker,status:403});
await call(path+'/emergency-contact', {method:'PUT',token:worker,body:{},status:403});
assert.deepEqual(await call(path, {token: admin}), {emergencyContact:null,contracts:[]});

const contact = {name:'Liên hệ kiểm thử',relationship:'Người thân',phone:'0900000000',version:0};
const saveContact = (body, status) => call(path+'/emergency-contact', {
  method:'PUT',token:admin,body,status
});
assert.equal((await saveContact(contact, 200)).version,1);
assert.equal((await saveContact(contact, 409)).code,'STALE_VERSION');
assert.equal((await call(path,{token:admin})).emergencyContact.name,contact.name);

const initial = {number:'QA-01',type:'Xác định thời hạn',startsOn:'2026-01-01',endsOn:'2026-12-31'};
const create = (body, status) => call(path+'/contracts',{method:'POST',token:admin,body,status});
const first = await create(initial, 201);
await create({...initial,number:'QA-02',startsOn:'2026-06-01'},409);
await create({...initial,number:'QA-03',startsOn:'2027-01-01'},400);
const termination = {date:'2026-10-31',reason:'Kết thúc theo thỏa thuận',version:first.version};
const terminate = (body,status) => call(path+'/contracts/'+first.id+'/terminate',{
  method:'POST',token:admin,body,status
});
assert.equal((await terminate(termination,200)).terminatedOn,termination.date);
assert.equal((await terminate(termination,409)).code,'STALE_VERSION');
await create({number:'QA-04',type:'Không xác định thời hạn',startsOn:'2026-11-01'},201);
const history = (await call(path,{token:admin})).contracts;
assert.deepEqual(history.map(contract=>contract.number),['QA-04','QA-01']);
assert.equal(history[1].endsOn,initial.endsOn);
const events = await call('/api/audit?eventType=hr.contract.terminated',{token:admin});
assert.ok(events.items.some(event=>event.detail===employee.id && event.reason===termination.reason));
console.log('PASS HR SQL API: permission, contact versioning, overlap, termination and retained contract history');

if (process.argv.includes('--browser')) {
  const require = createRequire(import.meta.url);
  let playwright;
  try {
    playwright = require('playwright');
  } catch {
    playwright = require('../.local-test/node_modules/playwright');
  }
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    await page.addInitScript(token=>sessionStorage.setItem('attendance_jwt',token),admin);
    await page.goto(base);
    await page.locator('#navigation-toggle').click();
    await page.locator('[data-route=directory]').click();
    await page.locator('#content [name=q]').fill(username);
    await page.getByRole('button',{name:'Tìm kiếm',exact:true}).click();
    const row = page.getByRole('row').filter({hasText:username});
    await row.getByRole('button',{name:'Hồ sơ HR',exact:true}).click();
    const panel = page.locator('section').filter({has:page.getByRole('heading',{name:/Hồ sơ HR/})});
    assert.match(await panel.innerText(), /QA-04/);
    await panel.getByRole('button',{name:'Cập nhật liên hệ'}).click();
    assert.equal(await page.locator('#editor [name=phone]').inputValue(),contact.phone);
    console.log('PASS Admin directory, HR panel and contact form on mobile viewport');
  } finally {
    await browser.close();
  }
}
