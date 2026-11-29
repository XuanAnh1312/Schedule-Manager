import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); }
catch { playwright = require('../.local-test/node_modules/playwright'); }

const origin = 'http://hrm-timetable.test';
const period = {
  id:'weekly', name:'Test week 3.1', startDate:'2026-11-29', endDate:'2026-12-05',
  status:'draft', version:1, closedDates:[], exemptDates:[]
};
const morning = {date:'2026-11-30', rowIndex:0, startTime:'08:00', endTime:'12:00', required:2};
const browser = await playwright.chromium.launch();
try {
  const page = await browser.newPage({locale:'vi-VN'});
  await page.addInitScript(() => sessionStorage.setItem('attendance_jwt','timetable-test'));
  let cells = [morning];
  await page.route(origin + '/**', async route => {
    const {pathname} = new URL(route.request().url());
    if (['/workspace.html','/css/workspace.css','/js/workspace.js'].includes(pathname)) {
      return route.fulfill({path:fileURLToPath(new URL('..' + pathname, import.meta.url))});
    }
    const fixtures = {
      '/api/attendance/me':{id:'admin',role:'admin',fullName:'Admin'},
      '/api/workspace/employees':[],
      '/api/notifications/unread-count':{unread:0},
      '/api/periods':[period],
      '/api/periods/registration-defaults':{version:1,days:[1],rows:[]},
      '/api/periods/weekly/registration-timetable/preview':{version:1,timetable:{rows:['Sáng'],cells}}
    };
    if (Object.hasOwn(fixtures,pathname)) return route.fulfill({json:fixtures[pathname]});
    return route.fulfill({status:404});
  });

  await page.goto(origin + '/workspace.html');
  const preview = page.getByRole('button',{name:'Mở đăng ký ca làm'});
  await preview.click();
  const table = page.getByRole('table',{name:'Thời khóa biểu đăng ký ca'});
  const monday = table.getByRole('columnheader',{name:'Mon 30'});
  const sunday = table.getByRole('columnheader',{name:'Sun 29'});
  const back = page.getByRole('button',{name:'Tuần trước'});
  const next = page.getByRole('button',{name:'Tuần sau'});
  const addSunday = table.getByRole('button',{name:'Sáng 2026-11-29 · Thêm ca',exact:true});
  await table.waitFor();
  assert.ok(await monday.isVisible());
  assert.ok(await table.getByRole('button',{name:'Sáng 2026-11-30 · 08:00–12:00 · 2 người',exact:true}).isVisible());
  assert.ok(await next.isDisabled());
  await back.click();
  assert.ok(await sunday.isVisible());
  assert.ok(await addSunday.isEnabled());
  await next.click();
  assert.ok(await monday.isVisible());
  console.log('PASS Preview opens on the first shift week and can navigate back to the opening Sunday');

  await page.getByRole('button',{name:'Quay lại',exact:true}).click();
  cells = [];
  await preview.click();
  await table.waitFor();
  assert.ok(await sunday.isVisible());
  assert.ok(await back.isDisabled());
  await addSunday.click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Giờ bắt đầu').fill('09:00');
  await editor.getByLabel('Giờ kết thúc').fill('13:00');
  await editor.getByLabel('Số người cần').fill('1');
  await editor.getByRole('button',{name:'Áp dụng'}).click();
  await table.getByRole('button',{name:'Sáng 2026-11-29 · 09:00–13:00 · 1 người',exact:true}).waitFor();
  console.log('PASS Empty preview opens at the period start and admins can add the first shift');
} finally {
  await browser.close();
}
