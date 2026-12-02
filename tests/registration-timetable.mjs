import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

assert.equal(process.env.SM_RUN_TIMETABLE_QA, 'true', 'Run only on the dedicated SQL Server QA backend.');
const base = 'http://127.0.0.1:8082';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); }
catch { playwright = require('../.local-test/node_modules/playwright'); }

async function call(path, {token, method='GET', body, status=200} = {}) {
  const response = await fetch(base+path, {
    method,
    headers: {
      ...(token && {Authorization:'Bearer '+token}),
      ...(body !== undefined && {'Content-Type':'application/json'})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json();
  assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(result).slice(0,350));
  return result;
}

const login = async (username,password) => (await call('/api/auth/login',{
  method:'POST',body:{username,password}
})).token;
const admin = await login('admin',process.env.SM_TEST_PASSWORD||'Admin@123');
const username = 'grid'+Date.now(), password = 'Grid-test@123';
const employee = await call('/api/workspace/employees',{
  token:admin,method:'POST',status:201,body:{username,password,employeeCode:username,fullName:'QA Timetable',status:'active'}
});
const worker = await login(username,password);
const monday = new Date();
monday.setUTCHours(0,0,0,0);
monday.setUTCDate(monday.getUTCDate()+7-((monday.getUTCDay()+6)%7));
const date = offset => new Date(monday.getTime()+offset*86400000).toISOString().slice(0,10);
const startingDefaults = await call('/api/periods/registration-defaults',{token:admin});
await call('/api/periods/registration-defaults',{token:worker,status:403});
const period = await call('/api/periods',{
  token:admin,method:'POST',status:201,body:{name:username,cycle:'weekly',startDate:date(0),endDate:date(6),
    autoLock:false,allowReopenByAdmin:true,requiredDaysOfWeek:[1,2,3,4,5,6],applicableUserIds:[employee.id]}
});
const mine = '/api/availability/my?periodId='+period.id;
await call(mine,{token:worker,status:404});

const browser = await playwright.chromium.launch();
try {
  const adminPage = await browser.newPage();
  await adminPage.addInitScript(token=>sessionStorage.setItem('attendance_jwt',token),admin);
  await adminPage.goto(base);
  await adminPage.getByRole('button',{name:'Thiết lập ca mặc định',exact:true}).click();
  await adminPage.getByRole('checkbox',{name:'Chủ nhật',exact:true}).uncheck();
  for(const day of ['Thứ hai','Thứ ba','Thứ tư','Thứ năm','Thứ sáu','Thứ bảy']) {
    await adminPage.getByRole('checkbox',{name:day,exact:true}).check();
  }
  const next=adminPage.getByRole('button',{name:'Tiếp theo',exact:true});
  await next.click();
  const countField=adminPage.getByLabel('Chọn số ca');
  await countField.selectOption('other');
  const customCount=adminPage.getByLabel('Số ca (1–48)');
  await customCount.fill('aa');
  assert.equal(await customCount.evaluate(input=>input.validity.patternMismatch),true);
  await customCount.fill('49');
  await next.click();
  assert.equal(await adminPage.getByRole('heading',{name:'2/3 · Số ca mỗi ngày'}).count(),1);
  await customCount.fill('48');
  await next.click();
  assert.equal(await adminPage.locator('.registration-time-row').count(),48);
  await adminPage.setViewportSize({width:390,height:844});
  const saveBounds=await adminPage.getByRole('button',{name:'Lưu mặc định',exact:true}).boundingBox();
  assert.ok(saveBounds.y>=0&&saveBounds.y+saveBounds.height<=844,'Save stays visible for 48 shifts');
  let prompted=false;
  adminPage.once('dialog',async dialog=>{prompted=true;await dialog.dismiss();});
  await adminPage.getByRole('button',{name:'Tải lại',exact:true}).click();
  assert.equal(prompted,true);
  assert.equal(await adminPage.locator('.registration-time-row').count(),48);
  await adminPage.getByRole('button',{name:'Quay lại',exact:true}).click();
  await countField.selectOption('3');
  await next.click();
  for(const [index,row] of [['08:00','12:00',2],['11:00','17:00',3],['18:00','22:00',1]].entries()) {
    const fields=adminPage.getByRole('group',{name:'Ca '+(index+1),exact:true});
    await fields.getByLabel('Giờ bắt đầu').fill(row[0]);
    await fields.getByLabel('Giờ kết thúc').fill(row[1]);
    await fields.getByLabel('Số người cần').fill(String(row[2]));
  }
  await adminPage.getByRole('button',{name:'Lưu mặc định',exact:true}).click();
  const ca2=adminPage.getByRole('group',{name:'Ca 2',exact:true});
  await ca2.locator('[role=alert]').filter({hasText:'Ca 2 phải bắt đầu'}).waitFor();
  const ca2Start=ca2.getByLabel('Giờ bắt đầu');
  assert.equal(await ca2Start.getAttribute('aria-invalid'),'true');
  assert.equal(await ca2Start.evaluate(input=>input===document.activeElement),true);
  await ca2Start.fill('13:00');
  assert.equal(await adminPage.locator('.registration-setup [role=alert]').textContent(),'');
  if(process.env.SM_TIMETABLE_VISUAL==='true') {
    for(const width of [390,1280]) {
      await adminPage.setViewportSize({width,height:900});
      assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await adminPage.locator('.registration-setup').screenshot({path:'.local-test/shift-setup-'+width+'.png'});
    }
  }
  await adminPage.getByRole('button',{name:'Lưu mặc định',exact:true}).click();
  await adminPage.locator('#notice').filter({hasText:'Đã lưu ca làm mặc định'}).waitFor();
  const saved=await call('/api/periods/registration-defaults',{token:admin});
  assert.equal(saved.version,startingDefaults.version+1);
  assert.deepEqual(saved.days,[1,2,3,4,5,6]);
  assert.deepEqual(saved.rows.map(row=>row.name),['Ca 1','Ca 2','Ca 3']);
  const invalidDefaults=structuredClone(saved);
  invalidDefaults.rows[1].startTime='11:30';
  await call('/api/periods/registration-defaults',{token:admin,method:'PUT',body:invalidDefaults,status:400});
  const draftUser=await call('/api/workspace/employees',{
    token:admin,method:'POST',status:201,
    body:{username:username+'draft',password,employeeCode:username+'d',fullName:'QA Draft Only',status:'active'}
  });
  const draftToken=await login(username+'draft',password);
  const mondayOnly=await call('/api/periods',{
    token:admin,method:'POST',status:201,body:{name:'Chỉ thứ hai '+Date.now(),cycle:'monthly',
      startDate:date(0),endDate:date(7),autoLock:false,requiredDaysOfWeek:[1],applicableUserIds:[employee.id,draftUser.id]}
  });
  const mondayEndpoint='/api/periods/'+mondayOnly.id+'/registration-timetable';
  const mondayDraft=await call(mondayEndpoint+'/preview',{token:admin});
  const mondays=[...Array(3).fill(date(0)),...Array(3).fill(date(7))];
  assert.deepEqual(mondayDraft.timetable.cells.map(cell=>cell.date),mondays);
  const mondayOpened=await call(mondayEndpoint+'/open',{token:admin,method:'POST',body:mondayDraft});
  assert.deepEqual(mondayOpened.requiredDaysOfWeek,[1]);
  const mondayAvailability='/api/availability/my?periodId='+mondayOnly.id;
  const mondayVisible=await call(mondayAvailability,{token:worker});
  assert.deepEqual(mondayVisible.timetable.cells.map(cell=>cell.date),mondays);
  const mondayChoices=[mondayVisible.timetable.cells[0].shiftId,mondayVisible.timetable.cells[3].shiftId];
  await call('/api/availability/my/submit?periodId='+mondayOnly.id,{token:worker,method:'POST',body:{shiftIds:mondayChoices}});
  await call(mondayAvailability,{token:draftToken,method:'PUT',body:{shiftIds:[mondayChoices[0]]}});
  console.log('PASS Period-specific weekdays persist through preview, opening and employee view');
  const periodRow=adminPage.getByRole('row').filter({hasText:username});
  await adminPage.setViewportSize({width:390,height:844});
  assert.equal(await adminPage.locator('.period-table').evaluate(grid=>grid.clientWidth===grid.scrollWidth),true);
  await periodRow.getByRole('button',{name:'Mở đăng ký ca làm',exact:true}).click();
  const grid=adminPage.getByRole('table',{name:'Thời khóa biểu đăng ký ca'});
  await grid.waitFor();
  assert.equal(await grid.locator('thead th').count(),8);
  assert.equal(await grid.getByRole('row').count(),4);
  assert.match(await grid.innerText(),/08:00–12:00/);
  await grid.getByRole('button',{name:'Bỏ ca Ca 3 '+date(4),exact:true}).click();
  await grid.getByRole('button',{name:new RegExp('^Ca 1 '+date(5))}).click();
  await adminPage.getByRole('dialog',{name:'Ca 1 · '+date(5)}).waitFor();
  await adminPage.locator('#editor [name=startTime]').fill('09:00');
  await adminPage.locator('#editor [name=endTime]').fill('13:00');
  await adminPage.locator('#editor [name=required]').fill('4');
  await adminPage.locator('#editor-save').click();
  adminPage.once('dialog',dialog=>dialog.dismiss());
  await adminPage.getByRole('button',{name:'Quay lại',exact:true}).click();
  await grid.getByRole('button',{name:new RegExp('^Ca 1 '+date(5)+'.+09:00')}).waitFor();
  await call(mine,{token:worker,status:404});
  await adminPage.getByRole('button',{name:'Bắt đầu đăng ký',exact:true}).click();
  await adminPage.locator('#notice').filter({hasText:'Đã mở đăng ký ca làm'}).waitFor();
  const data=await call(mine,{token:worker});
  assert.equal(data.timetable.cells.length,17);
  const candidatePath='/api/schedule/shifts/registration-candidates';
  const candidates=await call(candidatePath,{token:admin});
  assert.equal(candidates.filter(shift=>shift.periodId===period.id).length,17);
  await call(candidatePath,{token:worker,status:403});
  const scheduledPath='/api/schedule/shifts?periodId='+period.id+'&from='+date(0)+'&to='+date(6);
  assert.deepEqual(await call(scheduledPath,{token:admin}),[]);
  const saturday=data.timetable.cells.find(cell=>cell.date===date(5)&&cell.rowIndex===0);
  assert.equal(saturday.startTime.slice(0,5),'09:00');
  assert.equal(saturday.required,4);
  assert.equal((await call('/api/periods/registration-defaults',{token:admin})).rows[0].required,2);
  await periodRow.getByRole('button',{name:'Tình trạng đăng ký',exact:true}).click();
  const progressRow=adminPage.getByRole('row').filter({hasText:'QA Timetable'});
  await progressRow.getByRole('cell',{name:'Chưa đăng ký',exact:true}).waitFor();
  console.log('PASS Admin defaults, preview, single-cell override, removal and atomic opening');

  const employeePage=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  await employeePage.addInitScript(token=>sessionStorage.setItem('attendance_jwt',token),worker);
  await employeePage.goto(base);
  await employeePage.getByRole('button',{name:'Phân hệ',exact:true}).click();
  await employeePage.locator('[data-route=availability]').press('Enter');
  assert.equal(await employeePage.locator('#page-title').evaluate(el=>el===document.activeElement),true);
  assert.equal(await employeePage.locator('#navigation-toggle').getAttribute('aria-expanded'),'false');
  await employeePage.locator('#content select[name=period]').selectOption(period.id);
  const employeeGrid=employeePage.getByRole('table',{name:'Thời khóa biểu đăng ký ca'});
  await employeeGrid.waitFor();
  const headers=await employeeGrid.locator('thead th').allTextContents();
  assert.equal(headers.length,8);
  assert.equal(headers[0],'Buổi');
  assert.equal(headers[1],'Mon '+date(0).slice(8));
  assert.equal(headers[7],'Sun '+date(6).slice(8));
  await employeePage.getByText('Cuộn ngang để xem các ngày còn lại.',{exact:true}).waitFor();
  assert.equal(await employeeGrid.locator('th[scope=row]').first().evaluate(el=>getComputedStyle(el).position),'sticky');
  const evening=employeeGrid.getByRole('row').filter({has:employeePage.getByRole('rowheader',{name:'Ca 3',exact:true})});
  assert.equal(await evening.locator('td').nth(4).textContent(),'');
  assert.equal(await evening.locator('td').nth(4).getByRole('button').count(),0);
  const morning=employeeGrid.getByRole('button',{name:new RegExp('^Ca 1 '+date(3))});
  assert.equal(await morning.textContent(),'08:00–12:00');
  await morning.tap();
  assert.equal(await morning.getAttribute('aria-pressed'),'true');
  await morning.click();
  assert.equal(await morning.getAttribute('aria-pressed'),'false');
  await morning.click();
  await employeePage.getByText('1 ca đã chọn',{exact:true}).waitFor();
  let discardPrompt=false;
  employeePage.once('dialog',async dialog=>{discardPrompt=true;await dialog.dismiss();});
  await employeePage.getByRole('button',{name:'Tải lại',exact:true}).click();
  assert.equal(discardPrompt,true);
  assert.equal(await morning.getAttribute('aria-pressed'),'true');
  await employeePage.getByRole('button',{name:'Gửi đăng ký',exact:true}).click();
  await employeePage.locator('#notice').filter({hasText:'Đã gửi đăng ký ca'}).waitFor();
  const submitted=await call(mine,{token:worker});
  const chosen=data.timetable.cells.find(cell=>cell.date===date(3)&&cell.rowIndex===0);
  assert.deepEqual(submitted.selectedShiftIds,[chosen.shiftId]);
  assert.equal(await morning.getAttribute('aria-pressed'),'true');
  assert.ok(await employeePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await employeePage.getByRole('button',{name:'Gửi lại đăng ký',exact:true}).waitFor();
  assert.equal(await employeePage.getByRole('button',{name:'Lưu nháp',exact:true}).count(),0);
  await morning.click();
  await employeePage.getByRole('button',{name:'Gửi lại đăng ký',exact:true}).click();
  await employeePage.locator('#notice.error').filter({hasText:'Chưa có ngày nào được đăng ký'}).waitFor();
  await morning.click();
  const empty=await call(mine,{token:worker,method:'PUT',status:400,body:{shiftIds:[]}});
  assert.equal(empty.code,'EMPTY_REGISTRATION');
  const retained=await call(mine,{token:worker});
  assert.equal(retained.registration.status,'submitted');
  assert.deepEqual(retained.selectedShiftIds,[chosen.shiftId]);
  console.log('PASS Empty resubmission or direct save cannot erase submitted shifts');
  const createPath=id=>candidatePath+'/'+id+'/create';
  const createWeekPath=candidatePath+'/create-week';
  const mondaySchedule='/api/schedule/shifts/registration-weeks?periodId='+mondayOnly.id;
  const firstMondayWeek={periodId:mondayOnly.id,weekStart:date(0)};
  await call(createPath(chosen.shiftId),{token:worker,method:'POST',status:403});
  await call(createWeekPath,{token:worker,method:'POST',status:403,body:firstMondayWeek});
  await call(mondaySchedule,{token:worker,status:403});
  assert.deepEqual((await call(mondaySchedule,{token:admin})).weeks,[]);
  await call(createWeekPath,{token:admin,method:'POST',status:400,body:{...firstMondayWeek,weekStart:date(1)}});
  await call('/api/schedule/shifts/'+chosen.shiftId,{token:admin,status:404});
  await adminPage.getByRole('button',{name:'Phân hệ',exact:true}).click();
  await adminPage.locator('[data-route=shifts]').click();
  const quickCreate=adminPage.getByRole('button',{name:'Tạo ca',exact:true});
  const weekPicker=adminPage.locator('[name=registrationWeek]');
  const selectedGroup=()=>weekPicker.locator('option:checked').evaluate(option=>option.parentElement.label);
  await quickCreate.waitFor();
  assert.equal(await quickCreate.isDisabled(),true);
  const selectedWeek=mondayOnly.id+':'+date(0);
  const remainingWeek=mondayOnly.id+':'+date(7);
  await weekPicker.selectOption(selectedWeek);
  assert.equal(await selectedGroup(),mondayOnly.name+' · Đang nhận đăng ký');
  assert.match(await adminPage.locator('.shift-registration-picker + [role=status]').textContent(),/3 ca chờ tạo/);
  await quickCreate.click();
  await adminPage.locator('#notice').filter({hasText:'Đã tạo 3 ca trong tuần đã chọn.'}).waitFor();
  const weekSchedule=adminPage.getByRole('table',{name:'Lịch xếp ca theo tuần'});
  const morningCell=weekSchedule.locator(`[data-cell="${date(0)}:0"]`);
  await morningCell.getByText('QA Timetable',{exact:true}).waitFor();
  assert.match(await morningCell.textContent(),/08:00–12:00.*Thiếu 1 người/s);
  assert.equal(await weekSchedule.getByText('QA Draft Only',{exact:true}).count(),0);
  assert.equal(await adminPage.locator('#registration-week-preview-title').evaluate(title=>title===document.activeElement),true);
  assert.equal(await adminPage.locator('#editor').isVisible(),false);
  assert.equal(await weekPicker.locator(`option[value="${selectedWeek}"]`).count(),0);
  assert.equal(await weekPicker.locator(`option[value="${remainingWeek}"]`).count(),1);
  assert.equal(await adminPage.locator('#content [name=period]').inputValue(),mondayOnly.id);
  const firstWeekIds=mondayVisible.timetable.cells.slice(0,3).map(cell=>cell.shiftId).sort();
  const mondayShifts=await call('/api/schedule/shifts?periodId='+mondayOnly.id+'&from='+date(0)+'&to='+date(7),{token:admin});
  assert.deepEqual(mondayShifts.map(shift=>shift.id).sort(),firstWeekIds);
  assert.deepEqual((await call(mondayAvailability,{token:worker})).selectedShiftIds,[...mondayChoices].sort());
  assert.equal(mondayShifts.find(shift=>shift.id===mondayChoices[0]).shift.totalRequired,2);
  const previewSchedule=await call(mondaySchedule,{token:admin});
  assert.deepEqual(previewSchedule.weeks,[date(0)]);
  assert.deepEqual(previewSchedule.cells.find(cell=>cell.shiftId===mondayChoices[0]).employees,['QA Timetable']);
  assert.equal(previewSchedule.missingRules,false);
  assert.ok(!(await call('/api/my/schedule?from='+date(0)+'&to='+date(7),{token:worker})).shifts.some(shift=>firstWeekIds.includes(shift.shiftId)));
  await adminPage.locator('#refresh').click();
  await morningCell.getByText('QA Timetable',{exact:true}).waitFor();
  console.log('PASS The admin preview immediately shows scheduled employees from submitted registrations and remains available on refresh');
  console.log('PASS One click creates all shifts in the chosen week, preserving choices and leaving other weeks untouched');
  const publishPath='/api/schedule/shifts/registration-weeks/publish';
  const publishBody={periodId:mondayOnly.id,weekStart:date(0),cells:previewSchedule.cells,confirmUnderstaffed:true};
  await call(publishPath,{token:worker,method:'POST',body:publishBody,status:403});
  await call(publishPath,{token:admin,method:'POST',body:publishBody,status:409});
  const openMonday=await call('/api/periods/'+mondayOnly.id,{token:admin});
  await call('/api/periods/'+mondayOnly.id+'/lock',{token:admin,method:'POST',body:{version:openMonday.version}});
  await call(publishPath,{token:admin,method:'POST',body:{...publishBody,cells:[]},status:409});
  await adminPage.locator('#refresh').click();
  const publishButton=adminPage.getByRole('button',{name:'Công bố lịch tuần',exact:true});
  await publishButton.waitFor();
  adminPage.once('dialog',dialog=>dialog.accept());
  await publishButton.click();
  await adminPage.locator('#notice').filter({hasText:'Đã công bố lịch tuần.'}).waitFor();
  assert.equal(await publishButton.count(),0);
  const publishedMine=await call('/api/my/schedule?from='+date(0)+'&to='+date(7),{token:worker});
  assert.ok(publishedMine.shifts.some(shift=>shift.shiftId===mondayChoices[0]));
  assert.ok(publishedMine.versions.length>0);
  await call(publishPath,{token:admin,method:'POST',body:publishBody,status:409});
  console.log('PASS Admin publishes the preview and assigned employees see official shifts and schedule confirmation');

  await call('/api/schedule/shifts/'+chosen.shiftId,{token:admin,status:404});
  await call(createPath(chosen.shiftId),{token:admin,method:'POST',status:201});
  const created=await call('/api/schedule/shifts/'+chosen.shiftId,{token:admin});
  assert.equal(created.shift.name,'Ca 1');
  assert.equal(created.shift.periodId,period.id);
  assert.equal(created.shift.startTime.slice(0,5),'08:00');
  assert.equal(created.shift.endTime.slice(0,5),'12:00');
  assert.equal(created.shift.totalRequired,2);
  assert.deepEqual((await call(mine,{token:worker})).selectedShiftIds,[chosen.shiftId]);
  assert.equal((await call(candidatePath,{token:admin})).some(shift=>shift.id===chosen.shiftId),false);
  await call(mine,{token:worker,method:'PUT',status:400,body:{shiftIds:['unrelated']}});
  await call(mine,{token:worker,method:'PUT',status:400,body:{entries:[]}});
  console.log('PASS Employee 4×8 grid, empty cells, visible times, toggle, persisted selection and input checks');

  const rules = {
    target_hours:'60', max_hours_mode:'percent', max_hours_percent:'125',
    max_hours_per_day:'12', max_hours_per_week:'80', min_rest_hours:'8',
    max_consecutive_days:'7', warning_threshold_percent:'90',
    weight_balance_hours:'100', weight_balance_shifts:'50'
  };
  const effectiveFrom = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
  const preview = await call('/api/rules/changes',{token:admin,method:'POST',status:201,body:{
    reason:'Timetable QA',items:Object.entries(rules).map(([paramKey,value])=>({paramKey,value,scopeType:'company',effectiveFrom}))
  }});
  await call('/api/rules/changes/'+preview.changeId+'/apply',{token:admin,method:'POST',body:{confirm:true}});
  const otherShift = data.timetable.cells.find(cell=>cell.date===date(3)&&cell.rowIndex===1);
  await call(createPath(otherShift.shiftId),{token:admin,method:'POST',status:201});
  const check = shiftId=>call('/api/schedule/checks/assign',{
    token:admin,method:'POST',body:{shiftId,userId:employee.id}
  });
  assert.equal((await check(chosen.shiftId)).valid,true);
  assert.ok((await check(otherShift.shiftId)).violations.some(item=>item.code==='NOT_AVAILABLE_TIME'));
  await call('/api/availability/my/submit?periodId='+period.id,{
    token:worker,method:'POST',body:{shiftIds:[chosen.shiftId,otherShift.shiftId]}
  });
  const summary=await call('/api/availability/summary?periodId='+period.id,{token:admin});
  assert.equal(summary.days.find(day=>day.date===date(3)).availableHours,8);
  const opened=await call('/api/periods/'+period.id,{token:admin});
  await call('/api/periods/'+period.id+'/lock',{token:admin,method:'POST',body:{version:opened.version}});
  await call(mine,{token:worker,method:'PUT',status:409,body:{shiftIds:[chosen.shiftId]}});
  const pendingClosed=(await call(candidatePath,{token:admin})).filter(shift=>shift.periodId===period.id);
  assert.ok(pendingClosed.some(shift=>shift.id===saturday.shiftId));
  await adminPage.locator('#refresh').click();
  const closedWeek=period.id+':'+date(0);
  await weekPicker.selectOption(closedWeek);
  assert.equal(await selectedGroup(),username+' · Đã đóng đăng ký');
  const competing=await Promise.all([1,2].map(()=>fetch(base+createWeekPath,{
    method:'POST',headers:{Authorization:'Bearer '+admin,'Content-Type':'application/json'},
    body:JSON.stringify({periodId:period.id,weekStart:date(0)})
  })));
  assert.deepEqual(competing.map(response=>response.status).sort(),[201,409]);
  assert.equal((await competing.find(response=>response.status===201).json()).createdCount,pendingClosed.length);
  assert.equal((await call(scheduledPath,{token:admin})).filter(shift=>shift.id===saturday.shiftId).length,1);
  await quickCreate.click();
  await adminPage.locator('#notice.error').filter({hasText:'Tuần này không còn ca nào chờ tạo.'}).waitFor();
  assert.equal(await weekPicker.locator(`option[value="${closedWeek}"]`).count(),0);
  assert.equal(await quickCreate.isDisabled(),true);
  assert.equal(await weekPicker.evaluate(input=>document.activeElement===input),true);
  console.log('PASS A closed registration still offers its weeks and retrying a week does not duplicate shifts');
  console.log('PASS Scheduling respects shift choices and enforces registration closure');

  const past=await call('/api/periods',{token:admin,method:'POST',status:201,body:{
    name:username+' past',cycle:'weekly',startDate:date(-7),endDate:date(-7),
    autoLock:false,requiredDaysOfWeek:[1],applicableUserIds:[employee.id]
  }});
  const pastTimetable='/api/periods/'+past.id+'/registration-timetable';
  const pastPreview=await call(pastTimetable+'/preview',{token:admin});
  await call(pastTimetable+'/open',{token:admin,method:'POST',body:pastPreview});
  const pastCell=(await call('/api/availability/my?periodId='+past.id,{token:worker})).timetable.cells[0];
  assert.equal((await call(candidatePath,{token:admin})).some(shift=>shift.id===pastCell.shiftId),false);
  await call(createPath(pastCell.shiftId),{token:admin,method:'POST',status:409});
  await call(createWeekPath,{token:admin,method:'POST',status:409,body:{periodId:past.id,weekStart:date(-7)}});
  console.log('PASS Elapsed shifts are excluded and direct creation is rejected');

  const clockAt=index=>String(Math.floor(index/2)%24).padStart(2,'0')+(index%2?':30':':00');
  const maxRows=Array.from({length:48},(_,index)=>({
    name:'Ca '+(index+1),startTime:clockAt(index),endTime:clockAt(index+1),required:1
  }));
  await call('/api/periods/registration-defaults',{token:admin,method:'PUT',status:400,
    body:{version:saved.version,days:[1],rows:[...maxRows,{...maxRows[0],name:'Ca 49'}]}});
  await call('/api/periods/registration-defaults',{token:admin,method:'PUT',
    body:{version:saved.version,days:[1],rows:maxRows}});
  const maxPeriod=await call('/api/periods',{token:admin,method:'POST',status:201,body:{
    name:username+' max',cycle:'weekly',startDate:date(7),endDate:date(7),
    autoLock:false,requiredDaysOfWeek:[1],applicableUserIds:[employee.id]
  }});
  const gridPath='/api/periods/'+maxPeriod.id+'/registration-timetable';
  const draftGrid=await call(gridPath+'/preview',{token:admin});
  const invalidGrid=structuredClone(draftGrid);
  invalidGrid.timetable.cells[1].startTime='00:29';
  await call(gridPath+'/open',{token:admin,method:'POST',body:invalidGrid,status:400});
  await call(gridPath+'/open',{token:admin,method:'POST',body:draftGrid});
  const openedGrid=await call('/api/availability/my?periodId='+maxPeriod.id,{token:worker});
  assert.equal(openedGrid.timetable.cells.length,48);
  const allIds=openedGrid.timetable.cells.map(cell=>cell.shiftId);
  const full=await call('/api/availability/my/submit?periodId='+maxPeriod.id,{
    token:worker,method:'POST',body:{shiftIds:allIds}
  });
  assert.equal(full.selectedShiftIds.length,48);
  console.log('PASS 48 shifts stored and selectable; 49 and overlapping preview rejected');
} finally {
  await browser.close();
}
