import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url);
let playwright;
try{playwright=require('playwright');}catch{playwright=require('../.local-test/node_modules/playwright');}
const origin='http://audit.test';
const browser=await playwright.chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'UTC'});
  await page.addInitScript(()=>sessionStorage.setItem('attendance_jwt','audit-fixture'));
  const entries=[
    {title:'Cập nhật nhân viên',actorName:'Quản trị viên',occurredAt:1795924800000,detail:'Nhân viên A',
      beforeJson:JSON.stringify({fullName:'Tên cũ',status:'active',phone:'0901234567'}),
      afterJson:JSON.stringify({fullName:'Tên mới',status:'inactive',phone:null,planId:'plan_123',shiftIds:['shift_123','shift_missing'],assignments:[{userId:'u1',shiftId:'shift_123'}]})},
    {title:'Công bố lịch',actorName:'Admin',occurredAt:'2026-11-28T15:41:12.236+00:00',beforeJson:null,afterJson:'{invalid'},
    {title:'Tự động đóng kỳ',actorName:null,occurredAt:'bad-date',beforeJson:null,afterJson:null}
  ];
  await page.route(origin+'/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(['/workspace.html','/css/workspace.css','/js/workspace.js'].includes(path))
      return route.fulfill({path:fileURLToPath(new URL('..'+path,import.meta.url))});
    const fixtures={
      '/api/attendance/me':{id:'admin',role:'admin',fullName:'Admin'},
      '/api/workspace/employees':[{id:'u1',fullName:'Nguyễn An',status:'active'}],
      '/api/notifications/unread-count':{unread:0},'/api/periods':[],
      '/api/periods/registration-defaults':{version:1,days:[1],rows:[]},
      '/api/audit':{items:entries,total:21,page:0,size:20,references:{plan_123:'Lịch tuần 1',shift_123:'Ca sáng · 30/11/2026'}}
    };
    return route.fulfill({json:fixtures[path]||[]});
  });
  await page.goto(origin+'/workspace.html');
  await page.locator('#navigation-toggle').click();
  await page.locator('[data-route=audit]').click();
  await page.locator('#content[aria-busy=false]').waitFor();
  const cards=page.locator('.audit-entry');
  assert.equal(await cards.count(),3);
  assert.match(await cards.nth(1).locator('time').innerText(),/22:41.*28\/11\/2026/);
  assert.match(await cards.nth(0).locator('time').innerText(),/\d{2}\/\d{2}\/2026/);
  assert.equal(await cards.nth(2).locator('time').innerText(),'Không xác định được thời gian');
  assert.match(await cards.nth(2).innerText(),/Thực hiện bởi Hệ thống/);
  await cards.nth(0).locator('summary').click();
  assert.match(await cards.nth(0).innerText(),/Họ tên[\s\S]*Tên cũ[\s\S]*Tên mới/);
  assert.match(await cards.nth(0).innerText(),/Nguyễn An/);
  assert.match(await cards.nth(0).innerText(),/Lịch tuần 1/);
  assert.match(await cards.nth(0).innerText(),/Ca sáng · 30\/11\/2026/);
  assert.match(await cards.nth(0).innerText(),/Thông tin không còn khả dụng/);
  assert.doesNotMatch(await cards.nth(0).innerText(),/plan_123|shift_123|shift_missing/);
  assert.doesNotMatch(await cards.nth(0).innerText(),/\{"|Invalid Date/);
  await cards.nth(1).locator('summary').click();
  assert.match(await cards.nth(1).innerText(),/không đọc được/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.ok(await page.getByRole('button',{name:'Trang sau'}).isVisible());
  console.log('PASS Nhật ký hiển thị giờ Việt Nam, nội dung dễ đọc và dữ liệu lỗi an toàn trên mobile');
}finally{await browser.close();}
