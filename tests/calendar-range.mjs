import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); }
catch { playwright = require('../.local-test/node_modules/playwright'); }

const origin = 'http://hrm-calendar.test';
const dates = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
const periods = [
  {id:'long',name:'Kỳ dài',startDate:'2026-12-01',endDate:'2027-04-30',status:'open'},
  {id:'week31',name:'Test week 3.1',startDate:dates[1],endDate:dates[2],status:'locked'}
];
const assets = ['/workspace.html', '/css/workspace.css', '/js/workspace.js'];
const browser = await playwright.chromium.launch();
try {
  for (const role of ['employee', 'admin']) {
    const page = await browser.newPage({locale:'vi-VN', timezoneId:'UTC'});
    const endpoint = role === 'admin' ? '/api/schedule/calendar' : '/api/my/schedule';
    const calls = [];
    let releaseLongPeriod;
    const longPeriodGate=new Promise(resolve=>{releaseLongPeriod=resolve;});
    await page.clock.setFixedTime(new Date('2026-11-29T18:00:00Z')); // Monday morning in Vietnam
    await page.addInitScript(() => sessionStorage.setItem('attendance_jwt', 'calendar-test'));
    await page.route(origin + '/**', async route => {
      const {pathname, searchParams} = new URL(route.request().url());
      if (assets.includes(pathname)) {
        return route.fulfill({path:fileURLToPath(new URL('..' + pathname, import.meta.url))});
      }
      if (pathname === endpoint) {
        const query = Object.fromEntries(searchParams);
        calls.push(query);
        if(query.periodId==='long')await longPeriodGate;
        const shifts = dates.filter(date => date >= query.from && date <= query.to).map(date => ({
          date, name:'Ca ' + date, startTime:'08:00', endTime:'12:00', hours:4, required:1, filled:1,
          coverage:'full', periodId:'period'
        }));
        return route.fulfill({json:{shifts,versions:[]}});
      }
      const fixtures = {
        '/api/periods':periods,
        '/api/attendance/me':{id:role, role, fullName:'Kiểm thử lịch'},
        '/api/notifications/unread-count':{unread:0},
        '/api/periods/registration-defaults':{version:1,days:[1],rows:[]},
        '/api/schedule/shifts/registration-weeks':{weeks:[]},
        '/api/schedule/catalog/locations':[{id:'hn',name:'Hà Nội'}]
      };
      return route.fulfill({json:fixtures[pathname] || []});
    });
    await page.goto(origin + '/workspace.html');
    if (role === 'admin') await page.locator('#navigation [data-route=calendar]').click();

    const from = page.locator('input[name=from]'), to = page.locator('input[name=to]');
    const submit = page.getByRole('button',{name:'Xem lịch',exact:true});
    await from.waitFor();
    await page.locator('#content[aria-busy=false]').waitFor();
    assert.equal(await from.inputValue(),'2026-11-30');
    assert.equal(await to.inputValue(),'2026-12-06');
    assert.deepEqual([calls.at(-1).from, calls.at(-1).to], ['2026-11-30','2026-12-06']);
    const preset = page.getByLabel('Chọn nhanh');
    for (const [value, start, end] of [['day','2026-11-30','2026-11-30'], ['month','2026-11-01','2026-11-30']]) {
      await preset.selectOption(value);
      assert.deepEqual([await from.inputValue(), await to.inputValue()], [start, end]);
    }
    if (role === 'admin') await page.locator('[name=locationId]').selectOption('hn');

    async function checkRange(start, end, expectedDates) {
      await from.fill(start);
      await to.fill(end);
      const response = page.waitForResponse(r => new URL(r.url()).pathname === endpoint);
      await submit.click();
      await response;
      const headings = page.locator('.schedule-list article h3');
      await page.waitForFunction(count => document.querySelectorAll('.schedule-list article h3').length === count, expectedDates.length);
      assert.deepEqual(await headings.allTextContents(), expectedDates.map(date => 'Ca ' + date));
      const query = calls.at(-1);
      assert.equal(query.from, start);
      assert.equal(query.to, end);
      if (role === 'admin') assert.equal(query.locationId, 'hn');
    }
    await checkRange(dates[1], dates[2], dates.slice(1,3));
    await checkRange(dates[2], dates[2], [dates[2]]);
    await checkRange(dates[2], '2027-04-03', dates.slice(2)); // 93 days inclusive
    assert.equal(await preset.inputValue(), 'custom');

    if(role==='admin'){
      const picker=page.locator('select[name=periodId]');
      await Promise.all([
        page.waitForRequest(r=>new URL(r.url()).searchParams.get('periodId')==='long'),
        picker.selectOption('long')
      ]);
      assert.equal(await from.inputValue(),'2026-12-01');
      assert.equal(await to.inputValue(),'2027-03-03'); // first 93 days
      const selectedResponse=page.waitForResponse(r=>new URL(r.url()).searchParams.get('periodId')==='week31');
      await picker.selectOption({label:'Test week 3.1'});
      await selectedResponse;
      const shiftHeadings=page.locator('.schedule-list h3');
      await shiftHeadings.first().waitFor();
      assert.deepEqual(await shiftHeadings.allTextContents(),dates.slice(1,3).map(date=>'Ca '+date));
      assert.deepEqual([await from.inputValue(),await to.inputValue()],[dates[1],dates[2]]);
      assert.deepEqual([calls.at(-1).periodId,calls.at(-1).locationId],['week31','hn']);
      await Promise.all([
        page.waitForResponse(r=>new URL(r.url()).searchParams.get('periodId')==='long'),
        releaseLongPeriod()
      ]);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      assert.deepEqual(await shiftHeadings.allTextContents(),dates.slice(1,3).map(date=>'Ca '+date));
      await checkRange(dates[2],dates[2],[dates[2]]);
      assert.equal(calls.at(-1).periodId,'week31');
      console.log('PASS Admin opens selected period immediately and can refine its date range');
    }

    const validCalls = calls.length;
    for (const [start, end] of [[dates[2], dates[1]], ['', dates[1]], [dates[1], ''], [dates[2],'2027-04-04']]) {
      await from.fill(start);
      await to.fill(end);
      await submit.click();
      assert.ok(await page.locator('input[type=date]:invalid').count() > 0);
      assert.equal(calls.length, validCalls);
    }
    if(role==='admin'){
      await page.locator('#navigation [data-route=shifts]').click();
      await page.locator('#content[aria-busy=false]').waitFor();
      await page.locator('select[name=period]').selectOption('week31');
      await page.locator('#content[aria-busy=false]').waitFor();
      await page.locator('#navigation [data-route=calendar]').click();
      await page.locator('#content[aria-busy=false]').waitFor();
      assert.equal(await page.locator('select[name=periodId]').inputValue(),'week31');
      assert.deepEqual([await from.inputValue(),await to.inputValue()],[dates[1],dates[2]]);
      assert.deepEqual([calls.at(-1).from,calls.at(-1).to,calls.at(-1).periodId],[dates[1],dates[2],'week31']);
      console.log('PASS Calendar opens the period explicitly selected in shift management');
    }
    await page.close();
    console.log('PASS ' + role + ' calendar defaults, inclusive dates, same-day search and invalid ranges');
  }
} finally {
  await browser.close();
}
