/* API-backed workspace. No business records are persisted in browser storage. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = {token:sessionStorage.getItem('attendance_jwt') || '', me:null, periods:[], employees:[], route:'periods', periodId:'', filters:{}};
  let renderSequence = 0;
  let screenDirty=false, screenSaving=false;
  const labels = {active:'Đang hoạt động',inactive:'Đã khóa',draft:'Nháp',open:'Đang mở',locked:'Đã khóa',archived:'Đã lưu trữ',pending_approval:'Chờ duyệt',approved:'Đã duyệt',published:'Đã công bố',superseded:'Đã thay thế',cancelled:'Đã hủy',pending:'Chờ xử lý',pending_peer:'Chờ đồng nghiệp',rejected:'Từ chối',peer_declined:'Đồng nghiệp từ chối',full:'Đủ người',understaffed:'Thiếu người',below_target:'Chưa đạt nhu cầu',submitted:'Đã gửi',completed:'Đã kết thúc'};
  const text = value => value == null ? '—' : labels[value] || String(value);
  const el = (tag, value, cls) => {const n=document.createElement(tag);if(value!=null)n.textContent=text(value);if(cls)n.className=cls;return n;};
  const admin = () => state.me?.role === 'admin';
  const day = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  /** Thời điểm UTC từ API → giờ Asia/Ho_Chi_Minh để hiển thị. */
  function utcLabel(value){
    if(value==null||value==='')return 'Chưa có thông tin';
    let instant;
    if(typeof value==='number'||(typeof value==='string'&&/^\d{12,}$/.test(value)))instant=new Date(Number(value));
    else if(typeof value==='string'){
      const normalized=value.trim().replace(' ','T');
      instant=new Date(normalized+(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(normalized)?'':'Z'));
    }
    if(!instant||Number.isNaN(instant.getTime()))return 'Không xác định được thời gian';
    return new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(instant);
  }
  const url = (path,params={}) => path+'?'+new URLSearchParams(Object.entries(params).filter(([,v])=>v!==''&&v!=null));
  const notice = (message,error=false) => {$('notice').textContent=message;$('notice').className=error?'error':'';};
  const warnBeforeUnload=event=>{event.preventDefault();event.returnValue='';};
  function setScreenDirty(dirty) {
    screenDirty=dirty;
    if(dirty)window.addEventListener('beforeunload',warnBeforeUnload);
    else window.removeEventListener('beforeunload',warnBeforeUnload);
  }
  function canLeaveScreen() {
    if(screenSaving)return false;
    return !screenDirty||confirm('Bạn có thay đổi chưa lưu. Rời màn hình và bỏ các thay đổi này?');
  }
  async function saveScreen(request,message,controls) {
    if(screenSaving)return;
    screenSaving=true;
    controls.inert=true;
    notice('Đang lưu…');
    try {
      const result=await request();
      await render({focusTitle:true});
      notice(typeof message==='function'?message(result):message);
    } finally {
      controls.inert=false;
      screenSaving=false;
    }
  }
  async function api(path,method='GET',body,raw=false) {
    let response;
    try { response=await fetch(path,{method,cache:'no-store',headers:{Accept:'application/json',...(state.token?{Authorization:'Bearer '+state.token}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})}); }
    catch {throw new Error('Không thể kết nối hệ thống. Kiểm tra kết nối rồi thử lại.');}
    if(!response.ok){let error={};try{error=await response.json();}catch{}
      if(response.status===401&&state.token&&path!=='/api/auth/login'&&error.code!=='WRONG_PASSWORD'){logout();throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');}
      const details=error.details||error.fieldErrors||[];
      throw Object.assign(new Error((error.message||error.error||'Không thể thực hiện thao tác')+(Array.isArray(details)&&details.length?'\n'+details.map(d=>typeof d==='string'?d:JSON.stringify(d)).join('\n'):'')),{code:error.code,status:response.status});
    }
    return raw?response:response.status===204?null:response.json();
  }
  function button(label,fn,secondary=true) {
    const b=el('button',label,secondary?'secondary':'');
    b.type='button';
    b.onclick=async()=>{
      const restore=document.activeElement===b;
      try {
        const pending=fn();
        if(pending?.then){b.disabled=true;await pending;}
      } catch(e) {
        notice(e.message,true);
      } finally {
        b.disabled=false;
        if(restore&&b.isConnected&&document.activeElement===document.body)b.focus({preventScroll:true});
      }
    };
    return b;
  }
  function panel(title){const n=el('section',null,'panel');if(title)n.append(el('h2',title));$('content').append(n);return n;}
  function table(parent,rows,columns,actions,style='') {
    if(!rows.length){parent.append(el('p','Chưa có dữ liệu phù hợp.','empty'));return;}
    const wrap=el('div',null,'table-wrap'),t=el('table'),head=el('tr');
    if(style){wrap.classList.add(style);if(actions)wrap.classList.add('has-actions');}
    columns.forEach(([label])=>head.append(el('th',label)));if(actions)head.append(el('th','Thao tác'));
    const thead=el('thead');thead.append(head);t.append(thead);const body=el('tbody');
    for(const row of rows){const tr=el('tr');for(const [,value]of columns){const data=typeof value==='function'?value(row):row[value];const cell=el('td');if(data!=null)cell.append(data instanceof Node?data:text(data));tr.append(cell);}if(actions){const td=el('td'),bar=el('div',null,'actions');actions(row).filter(Boolean).forEach(b=>bar.append(b));td.append(bar);tr.append(td);}body.append(tr);}
    t.append(body);wrap.append(t);parent.append(wrap);
  }
  function metrics(parent,entries){const grid=el('div',null,'cards');for(const [name,value]of entries){const n=el('article',null,'metric');n.append(el('span',name),el('strong',value));grid.append(n);}parent.append(grid);}
  function field(def,values={}) {
    if(def.checkboxes){
      const group=el('fieldset',null,'choice-group'),options=el('div',null,'choice-options');group.name=def.key;group.disabled=!!def.disabled;
      group.append(el('legend',def.label),options);if(def.required)group.setAttribute('aria-required','true');
      const selected=(values[def.key]??def.value??[]).map(String),inputs=[];
      for(const option of def.options){const [id,name]=Array.isArray(option)?option:[option,option],label=el('label'),input=el('input');input.type='checkbox';input.name=def.key+'Option';input.value=String(id);input.checked=selected.includes(input.value);label.append(input,el('span',name));options.append(label);inputs.push(input);}
      const validate=()=>{if(inputs.length)inputs[0].setCustomValidity(def.required&&!inputs.some(input=>input.checked)?'Chọn ít nhất một ngày cần đăng ký.':'');};
      inputs.forEach(input=>input.addEventListener('change',validate));validate();
      Object.defineProperty(group,'selectedOptions',{get:()=>inputs.filter(input=>input.checked)});
      if(def.help)group.append(el('small',def.help));return {label:group,input:group};
    }
    const label=el('label',def.label),input=el(def.type==='textarea'?'textarea':def.options?'select':'input');input.name=def.key;
    if(def.options){if(!def.required&&!def.multiple)input.append(new Option('Không chọn',''));for(const option of def.options){const [id,name]=Array.isArray(option)?option:[option,option];input.append(new Option(text(name),id));}if(def.multiple)input.multiple=true;}
    else if(def.type!=='textarea')input.type=def.type||'text';
    const max=def.max??({date:'9999-12-31','datetime-local':'9999-12-31T23:59'})[input.type];
    if(def.min!=null)input.min=def.min;if(max!=null)input.max=max;if(def.step)input.step=def.step;if(def.minLength!=null)input.minLength=def.minLength;
    if(def.maxLength!=null)input.maxLength=def.maxLength;
    input.required=!!def.required;input.disabled=!!def.disabled;
    const value=values[def.key]??def.value??'';
    if(def.type==='checkbox')input.checked=!!value;else if(def.multiple){for(const option of input.options)option.selected=(value||[]).includes(option.value);}else if(!def.options||value!==''||!def.required)input.value=value;
    if(def.revealPassword){
      const group=el('div',null,'password-field'),control=el('div',null,'password-control');
      const toggle=$('password-toggle').cloneNode(true);
      input.id='editor-'+def.key;
      input.autocomplete='new-password';
      input.autocapitalize='none';
      input.spellcheck=false;
      label.htmlFor=input.id;
      toggle.removeAttribute('id');
      toggle.setAttribute('aria-controls',input.id);
      setPasswordVisibility(input,toggle,false);
      toggle.onclick=()=>setPasswordVisibility(input,toggle,input.type==='password');
      control.append(input,toggle);
      group.append(label,control);
      if(def.help){
        const help=el('small',def.help);
        help.id=input.id+'-help';
        input.setAttribute('aria-describedby',help.id);
        group.append(help);
      }
      return {label:group,input};
    }
    label.append(input);if(def.help)label.append(el('small',def.help));return {label,input};
  }
  function edit(title,definitions,values,save,saveLabel='Lưu',afterSave=async()=>{await render();notice('Đã lưu thay đổi.');}) {
    const dialog=$('editor'),form=$('editor-form');$('editor-title').textContent=title;$('editor-fields').replaceChildren();$('editor-error').textContent='';$('editor-save').textContent=saveLabel;
    const inputs=definitions.map(def=>{const f=field(def,values);$('editor-fields').append(f.label);return [def,f.input];});
    form.onsubmit=async event=>{event.preventDefault();$('editor-save').disabled=true;$('editor-error').textContent='';
      try {const payload={};for(const [def,input]of inputs){payload[def.key]=def.type==='checkbox'?input.checked:def.multiple?[...input.selectedOptions].map(o=>o.value):def.type==='number'?(input.value===''?null:Number(input.value)):input.value||null;}
        await save(payload);dialog.close();await afterSave();
      }catch(e){$('editor-error').textContent=e.message;}finally{$('editor-save').disabled=false;}
    };
    dialog.showModal();
  }
  $('editor-cancel').onclick=()=>$('editor').close();
  function periodPicker(parent,onChange,periods=state.periods){
    const bar=el('div',null,'toolbar');
    const picker=field({key:'period',label:'Kỳ làm việc',options:periods.map(p=>[p.id,p.name+' · '+text(p.status)]),required:true},{period:state.periodId});
    picker.input.onchange=()=>{
      if(!canLeaveScreen()){
        picker.input.value=state.periodId;
        return;
      }
      state.periodId=picker.input.value;
      onChange?.(state.periodId);
      render({restorePeriodPicker:true});
    };
    bar.append(picker.label);
    parent.append(bar);
    return bar;
  }
  const currentPeriod = () => state.periods.find(p=>p.id===state.periodId);
  const employees = () => state.employees.filter(e=>e.status!=='inactive').map(e=>[e.id,e.fullName+' · '+e.employeeCode]);
  const periodFields = [
    {key:'name',label:'Tên kỳ',required:true},{key:'cycle',label:'Chu kỳ',options:[['weekly','Tuần'],['monthly','Tháng'],['yearly','Năm']],required:true},
    {key:'startDate',label:'Ngày bắt đầu',type:'date',required:true},
    {key:'openAt',label:'Mở đăng ký lúc',type:'datetime-local'},{key:'deadline',label:'Hạn đăng ký',type:'datetime-local'},
    {key:'autoLock',label:'Tự động khóa khi hết hạn',type:'checkbox',value:true},{key:'allowReopenByAdmin',label:'Cho phép mở lại có kiểm soát',type:'checkbox',value:true},
    {key:'requiredDaysOfWeek',label:'Ngày cần đăng ký',required:true,multiple:true,checkboxes:true,help:'Tích chọn một hoặc nhiều ngày trong tuần.',options:[[1,'Thứ hai'],[2,'Thứ ba'],[3,'Thứ tư'],[4,'Thứ năm'],[5,'Thứ sáu'],[6,'Thứ bảy'],[0,'Chủ nhật']]},
    {key:'exemptDates',label:'Ngày miễn đăng ký',help:'Các ngày YYYY-MM-DD, cách nhau bằng dấu phẩy'},{key:'closedDates',label:'Ngày đóng',help:'Các ngày YYYY-MM-DD, cách nhau bằng dấu phẩy'},
    {key:'applicableUserIds',label:'Nhân viên áp dụng',multiple:true,options:[]}];
  const split = value => (value||'').split(',').map(v=>v.trim()).filter(Boolean);
  const periodCycleDays={weekly:7,monthly:30,yearly:365};
  function editPeriod(p={},defaults=null){const defs=periodFields.map(f=>f.key==='applicableUserIds'?{...f,options:employees(),help:'Không chọn: áp dụng mọi nhân viên đang hoạt động.'}:f);
    const days=p.id?p.requiredDaysOfWeek:defaults?.days;
    edit(p.id?'Sửa kỳ làm việc':'Tạo kỳ làm việc',defs,{...p,exemptDates:(p.exemptDates||[]).join(','),closedDates:(p.closedDates||[]).join(','),requiredDaysOfWeek:(days||[]).map(String)},async v=>{
      v.endDate=datePlus(v.startDate,periodCycleDays[v.cycle]);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(v.endDate))throw new Error('Ngày kết thúc tính được phải nằm trong năm 9999 trở về trước.');
      v.requiredDaysOfWeek=v.requiredDaysOfWeek.map(Number);v.exemptDates=split(v.exemptDates);v.closedDates=split(v.closedDates);if(p.id)v.version=p.version;
      await api('/api/periods'+(p.id?'/'+p.id:''),p.id?'PUT':'POST',v);
    });
    const {cycle,startDate}=$('editor-form').elements;
    const endDateHint=el('small');
    endDateHint.setAttribute('aria-live','polite');
    startDate.closest('label').append(endDateHint);
    const updateEndDateHint=()=>{
      const days=periodCycleDays[cycle.value];
      endDateHint.textContent=days&&startDate.value&&startDate.validity.valid
        ?'Ngày kết thúc tự tính: '+weekDateFormat.format(new Date(datePlus(startDate.value,days)))
        :'Ngày kết thúc được tính theo chu kỳ.';
    };
    cycle.addEventListener('change',updateEndDateHint);
    startDate.addEventListener('input',updateEndDateHint);
    updateEndDateHint();
  }
  const shiftTimeFields=[
    {key:'startTime',label:'Giờ bắt đầu',type:'time',required:true},
    {key:'endTime',label:'Giờ kết thúc',type:'time',required:true},
    {key:'required',label:'Số người cần',type:'number',min:1,required:true}
  ];
  const rowNameField={key:'name',label:'Tên ca',required:true};
  const timeLabel=cell=>cell.startTime.slice(0,5)+'–'+cell.endTime.slice(0,5)
    +(cell.endTime<cell.startTime?' (+1 ngày)':'');
  const maxDailyShifts=48;
  const toMinutes=time=>{
    const [hours,minutes]=time.split(':').map(Number);
    return hours*60+minutes;
  };

  function defaultHoursError(rows,days) {
    let previousEnd=0;
    for(const [index,row] of rows.entries()) {
      const start=toMinutes(row.startTime),end=toMinutes(row.endTime);
      if(start===end)return {index,field:1,message:'Giờ bắt đầu và giờ kết thúc của Ca '+(index+1)+' phải khác nhau.'};
      if(start<previousEnd)return {index,field:0,message:'Ca '+(index+1)+' phải bắt đầu từ giờ kết thúc của Ca '+index+' trở đi.'};
      previousEnd=end+(end<start?1440:0);
    }
    if(days.some(day=>days.includes((day+1)%7))&&previousEnd>1440+toMinutes(rows[0].startTime)) {
      return {index:rows.length-1,field:1,message:'Ca cuối phải kết thúc trước hoặc đúng giờ bắt đầu của ca đầu ngày làm việc tiếp theo.'};
    }
    return null;
  }

  const staffingLevels=[['lvl1','Level 1'],['lvl2','Level 2'],['lvl3','Level 3'],['lvl4','Manager']];
  function staffingFields(row={}) {
    return staffingLevels.map(([id,label])=>({
      key:id,label,type:'number',min:0,step:1,required:true,disabled:id==='lvl4',
      value:id==='lvl4'?1:(row.levelRequirements?.[id]??(id==='lvl1'&&!row.levelRequirements?Math.max(0,(row.required??1)-1):0))
    }));
  }
  function checkStaffing(required,levels) {
    if(levels.lvl4!==1||Object.values(levels).some(n=>!Number.isInteger(n)||n<0)||
       Object.values(levels).reduce((sum,n)=>sum+n,0)!==required)
      throw new Error('Tổng số lượng trong Details phải bằng Số người cần, gồm đúng 1 Manager.');
  }
  async function showRegistrationDefaults() {
    const sequence=++renderSequence;
    const defaults=await api('/api/periods/registration-defaults');
    if(sequence!==renderSequence)return;
    const rows=[...defaults.rows];
    let days=[...defaults.days];
    let choiceValue=rows.length>3?'other':String(rows.length||'');
    let customCount=rows.length>3?String(rows.length):'';
    const countValue=()=>choiceValue==='other'?customCount:choiceValue;
    const snapshot=()=>JSON.stringify([
      [...days].sort(),countValue(),
      rows.slice(0,Number(countValue())).map(row=>[row.startTime.slice(0,5),row.endTime.slice(0,5),row.required,row.levelRequirements])
    ]);
    const saved=snapshot();
    $('content').replaceChildren();
    const root=panel('Thiết lập ca làm mặc định');
    const stage=el('div',null,'registration-setup');
    root.append(stage);
    function showStep(step) {
      const heading=el('h3',[
        '1/3 · Chọn ngày làm việc','2/3 · Số ca mỗi ngày','3/3 · Giờ từng ca'
      ][step]);
      heading.tabIndex=-1;
      const form=el('form');
      const actions=el('div',null,'toolbar');
      if(step===2)actions.classList.add('registration-save-bar');
      const error=el('p',null,'error');
      error.id='registration-setup-error';
      error.setAttribute('role','alert');
      const next=el('button',step===2?'Lưu mặc định':'Tiếp theo');
      next.type='submit';
      let commit, readStep, invalidField;
      const sync=()=>{
        readStep();
        setScreenDirty(saved!==snapshot());
      };
      const clearError=()=>{
        if(invalidField) {
          invalidField.removeAttribute('aria-invalid');
          invalidField.removeAttribute('aria-describedby');
          actions.prepend(error);
          invalidField=null;
        }
        error.textContent='';
      };
      if(step===0) {
        const weekdays=field({...periodFields.find(field=>field.key==='requiredDaysOfWeek'),
          label:'Ngày làm việc trong tuần',help:null},{requiredDaysOfWeek:days.map(String)});
        form.append(weekdays.label);
        readStep=()=>{
          days=[...weekdays.input.selectedOptions].map(option=>Number(option.value));
        };
        commit=()=>showStep(1);
      } else if(step===1) {
        const choice=field({key:'shiftCount',label:'Chọn số ca',
          options:[[1,'1 ca'],[2,'2 ca'],[3,'3 ca'],['other','Khác']]},
          {shiftCount:choiceValue});
        choice.input.required=true;
        const extra=field({key:'customShiftCount',label:'Số ca (1–48)',value:customCount});
        extra.input.inputMode='numeric';
        extra.input.pattern='([1-9]|[1-3][0-9]|4[0-8])';
        extra.input.maxLength=2;
        const toggleCustom=()=>{
          const custom=choice.input.value==='other';
          extra.label.hidden=!custom;
          extra.input.disabled=!custom;
          extra.input.required=custom;
        };
        choice.input.addEventListener('change',toggleCustom);
        toggleCustom();
        form.append(choice.label,extra.label);
        readStep=()=>{
          choiceValue=choice.input.value;
          customCount=extra.input.value;
        };
        commit=()=>{
          const value=countValue();
          if(!/^[0-9]+$/.test(value)||Number(value)<1||Number(value)>maxDailyShifts) {
            throw new Error('Nhập số nguyên từ 1 đến 48.');
          }
          showStep(2);
        };
      } else {
        const count=Number(countValue());
        const fields=[];
        for(let index=0;index<count;index++) {
          const row=el('fieldset',null,'registration-time-row');
          row.append(el('legend','Ca '+(index+1)));
          const inputs=shiftTimeFields.map(def=>{
            const control=field({...def,value:def.key==='required'?1:undefined},rows[index]||{});
            row.append(control.label);
            return control.input;
          });
          const details=el('details',null,'registration-level-details');
          const levelGroup=el('div');
          details.append(el('summary','Details'),levelGroup);
          const levels=staffingFields(rows[index]).map(def=>{
            const control=field(def);
            levelGroup.append(control.label);
            return [def.key,control.input];
          });
          row.append(details);
          fields.push([...inputs,levels]);
          form.append(row);
        }
        readStep=()=>rows.splice(0,count,...fields.map(([start,end,staff,levels],index)=>({
          name:'Ca '+(index+1),startTime:start.value,endTime:end.value,required:Number(staff.value),
          levelRequirements:Object.fromEntries(levels.map(([id,input])=>[id,input.value===''?null:Number(input.value)]))
        })));
        commit=async()=>{
          const settings=rows.slice(0,count);
          const issue=defaultHoursError(settings,days);
          if(issue) {
            invalidField=fields[issue.index][issue.field];
            invalidField.setAttribute('aria-invalid','true');
            invalidField.setAttribute('aria-describedby',error.id);
            invalidField.closest('fieldset').append(error);
            error.textContent=issue.message;
            invalidField.focus();
            return;
          }
          for(const [index,row] of settings.entries()){
            try{checkStaffing(row.required,row.levelRequirements);}
            catch(error){throw new Error('Ca '+(index+1)+': '+error.message);}
          }
          await saveScreen(
            ()=>api('/api/periods/registration-defaults','PUT',{version:defaults.version,days,rows:settings}),
            'Đã lưu ca làm mặc định cho hệ thống.',form
          );
        };
      }
      actions.append(button(step===0?'Hủy':'Quay lại',()=>{
        sync();
        if(step>0)showStep(step-1);
        else if(canLeaveScreen())return render({focusTitle:true});
      }));
      actions.append(next);
      actions.prepend(error);
      form.append(actions);
      form.addEventListener('input',()=>{clearError();sync();});
      form.onsubmit=async event=>{
        event.preventDefault();
        next.disabled=true;
        clearError();
        sync();
        try {await commit();}
        catch(problem){error.textContent=problem.message;}
        finally{next.disabled=false;}
      };
      stage.replaceChildren(heading,form);
      heading.focus();
    }
    showStep(0);
  }

  const dayNames=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  function datePlus(date,days) {
    const value=new Date(date+'T00:00:00Z');
    value.setUTCDate(value.getUTCDate()+days);
    return value.toISOString().split('T')[0];
  }
  function weekStart(date) {
    const weekday=new Date(date+'T00:00:00Z').getUTCDay();
    return datePlus(date,-((weekday+6)%7));
  }
  function datePresets(today){
    const monday=weekStart(today),firstOfMonth=today.slice(0,8)+'01';
    const monthEnd=new Date(firstOfMonth+'T00:00:00Z');
    monthEnd.setUTCMonth(monthEnd.getUTCMonth()+1,0);
    return {
      day:[today,today],
      week:[monday,datePlus(monday,6)],
      month:[firstOfMonth,monthEnd.toISOString().slice(0,10)]
    };
  }
  function validateDateRange(from,to){
    const span=to.valueAsNumber-from.valueAsNumber;
    to.setCustomValidity(span<0?'Ngày kết thúc phải từ ngày bắt đầu trở đi.':
      span>=93*86400000?'Chọn tối đa 93 ngày, tính cả ngày bắt đầu và ngày kết thúc.':'');
  }
  const weekDateFormat=new Intl.DateTimeFormat('vi-VN',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric'});
  const weekTitle=start=>weekDateFormat.format(new Date(start))+' – '+weekDateFormat.format(new Date(datePlus(start,6)));
  function calendarPeriodRange(period,monday){
    const from=monday&&monday>period.startDate?monday:period.startDate;
    const lastDay=datePlus(monday||from,monday?6:92);
    const to=Date.parse(lastDay)<Date.parse(period.endDate)?lastDay:period.endDate;
    return {from,to};
  }
  function showTimetable(root, period, layout, drawCell, tableLabel='Thời khóa biểu đăng ký ca') {
    const first=weekStart(period.startDate),last=weekStart(period.endDate);
    let firstShiftDate;
    for(const {date} of layout.cells){
      if(date>=period.startDate&&date<=period.endDate&&(!firstShiftDate||date<firstShiftDate))firstShiftDate=date;
    }
    let week=firstShiftDate?weekStart(firstShiftDate):first;
    const surface=el('div',null,'registration-timetable');
    const navigation=el('div',null,'registration-week');
    const weekLabel=el('span',null,'registration-week-label');
    weekLabel.tabIndex=-1;
    const changeWeek=offset=>{
      week=datePlus(week,offset);
      repaint();
      weekLabel.focus({preventScroll:true});
    };
    const weekButton=(label,offset)=>{
      const control=el('button',label,'secondary');
      control.type='button';
      control.onclick=()=>changeWeek(offset);
      return control;
    };
    const back=weekButton('Tuần trước',-7),next=weekButton('Tuần sau',7);
    navigation.append(back,weekLabel,next);
    navigation.hidden=first===last;
    const weekFormat=new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeZone:'UTC'});
    const hint=el('p','Cuộn ngang để xem các ngày còn lại.','registration-scroll-hint muted');
    hint.id='registration-scroll-hint';
    const grid=el('div',null,'table-wrap registration-grid');
    grid.tabIndex=0;
    grid.setAttribute('role','region');
    grid.setAttribute('aria-label',tableLabel);
    grid.setAttribute('aria-describedby',hint.id);
    surface.append(navigation,hint,grid);
    root.append(surface);
    function repaint(focusCell) {
      back.disabled=week===first;
      next.disabled=week===last;
      weekLabel.textContent=weekFormat.formatRange(new Date(week),new Date(datePlus(week,6)));
      const dates=dayNames.map((_,i)=>datePlus(week,i));
      const existing=new Map(layout.cells.map(cell=>[cell.date+':'+cell.rowIndex,cell]));
      const tableNode=el('table');
      tableNode.setAttribute('aria-label',tableLabel);
      const head=el('thead'), headerRow=el('tr'), label=el('th','Buổi');
      label.scope='col';
      headerRow.append(label);
      dates.forEach((date,i)=>{
        const th=el('th');
        th.append(el('span',dayNames[i]),el('strong',date.slice(-2)));
        th.setAttribute('aria-label',dayNames[i]+' '+date.slice(-2));
        if(date===day())th.setAttribute('aria-current','date');
        th.scope='col';
        th.title=date;
        headerRow.append(th);
      });
      head.append(headerRow);
      const body=el('tbody');
      layout.rows.forEach((name,rowIndex)=>{
        const row=el('tr'), title=el('th',name);
        title.scope='row';
        row.append(title);
        dates.forEach(date=>{
          const td=el('td');
          const key=date+':'+rowIndex;
          td.dataset.cell=key;
          const control=drawCell(existing.get(key),name,date,rowIndex,()=>repaint(key));
          if(control)td.append(control);
          row.append(td);
        });
        body.append(row);
      });
      tableNode.append(head,body);
      grid.replaceChildren(tableNode);
      if(focusCell)grid.querySelector('[data-cell="'+CSS.escape(focusCell)+'"] button')?.focus({preventScroll:true});
    }
    repaint();
    return repaint;
  }

  async function previewRegistration(period) {
    const sequence=++renderSequence;
    const path='/api/periods/'+period.id+'/registration-timetable';
    const opening=await api(path+'/preview');
    if(sequence!==renderSequence)return;
    const layout=opening.timetable;
    const snapshot=()=>JSON.stringify([layout.rows,layout.cells.map(c=>[
      c.date,c.rowIndex,c.startTime.slice(0,5),c.endTime.slice(0,5),c.required,c.levelRequirements
    ]).sort()]);
    const saved=snapshot();
    const sync=()=>setScreenDirty(saved!==snapshot());
    $('content').replaceChildren();
    const root=panel('Chuẩn bị mở đăng ký · '+period.name);
    root.firstElementChild.tabIndex=-1;
    root.firstElementChild.focus();
    root.append(el('p','Chỉnh giờ và số người của từng ô trước khi mở kỳ.'));
    const grid=el('div');
    root.append(grid);
    const unavailableDates=new Set([...period.closedDates,...period.exemptDates]);
    const repaint=showTimetable(grid,period,layout,(cell,name,date,rowIndex,refresh)=>{
      if(date<period.startDate||date>period.endDate||unavailableDates.has(date))return null;
      const box=el('div',null,'registration-cell-actions');
      const description=cell?timeLabel(cell)+' · '+cell.required+' người':'Thêm ca';
      const configure=button(description,()=>edit(name+' · '+date,[...shiftTimeFields,...staffingFields(cell)],cell||{},values=>{
        const {lvl1,lvl2,lvl3,lvl4,...times}=values;
        const levelRequirements={lvl1,lvl2,lvl3,lvl4};
        checkStaffing(times.required,levelRequirements);
        const updated={...times,date,rowIndex,levelRequirements};
        if(cell)layout.cells[layout.cells.indexOf(cell)]=updated;
        else layout.cells.push(updated);
        sync();
      },'Áp dụng',refresh));
      configure.setAttribute('aria-label',name+' '+date+' · '+description);
      box.append(configure);
      if(cell) {
        const remove=button('Bỏ ca',()=>{
          layout.cells.splice(layout.cells.indexOf(cell),1);
          sync();
          refresh();
        });
        remove.setAttribute('aria-label','Bỏ ca '+name+' '+date);
        box.append(remove);
      }
      return box;
    });
    const actions=el('div',null,'toolbar');
    actions.append(button('Thêm hàng ca',()=>edit('Thêm hàng ca',[rowNameField],{},values=>{
      if(layout.rows.length>=maxDailyShifts)throw new Error('Mỗi ngày có tối đa 48 ca.');
      layout.rows.push(values.name);
      sync();
    },'Áp dụng',repaint)),
    button('Bắt đầu đăng ký',()=>saveScreen(
      ()=>api(path+'/open','POST',opening),'Đã mở đăng ký ca làm.',root
    ),false),button('Quay lại',()=>{if(canLeaveScreen())return render({focusTitle:true});}));
    root.append(actions);
  }

  const availabilityStatus = status => status==='none'?'Chưa đăng ký':text(status);
  function appendAvailabilityActions(bar,data,save) {
    const submitted=data.registration?.status==='submitted';
    if(!submitted)bar.append(button('Lưu nháp',()=>save(false)));
    bar.append(button(submitted?'Gửi lại đăng ký':'Gửi đăng ký',()=>save(true),false));
  }

  function employeeTimetable(root,data) {
    const saved=new Set(data.selectedShiftIds);
    const selected=new Set(saved);
    const count=el('p',null,'registration-selection');
    count.setAttribute('role','status');
    const showCount=()=>{count.textContent=selected.size+' ca đã chọn';};
    showCount();
    showTimetable(root,data.period,data.timetable,(cell,name,date)=>{
      if(!cell)return null;
      const choice=el('button',timeLabel(cell),'secondary registration-choice');
      choice.type='button';
      choice.disabled=!data.editable;
      choice.setAttribute('aria-label',name+' '+date+' '+timeLabel(cell));
      choice.setAttribute('aria-pressed',String(selected.has(cell.shiftId)));
      choice.onclick=()=>{
        if(selected.has(cell.shiftId))selected.delete(cell.shiftId);
        else selected.add(cell.shiftId);
        choice.setAttribute('aria-pressed',String(selected.has(cell.shiftId)));
        setScreenDirty(selected.size!==saved.size||[...selected].some(id=>!saved.has(id)));
        showCount();
      };
      return choice;
    });
    if(data.editable) {
      const actions=el('div',null,'toolbar registration-save-bar');
      const save=submit=>{
        const path='/api/availability/my'+(submit?'/submit':'');
        return saveScreen(
          ()=>api(url(path,{periodId:data.period.id}),submit?'POST':'PUT',{shiftIds:[...selected]}),
          submit?'Đã gửi đăng ký ca.':'Đã lưu đăng ký ca.',root
        );
      };
      actions.append(count);
      appendAvailabilityActions(actions,data,save);
      root.append(actions);
    } else root.append(count);
  }
  /** Hạn đăng ký theo giờ máy chủ và múi giờ nghiệp vụ của kỳ (không dùng giờ máy người dùng). */
  const deadlineLabel = p => p?.deadline ? p.deadline.replace('T',' ').slice(0,16)+' ('+p.timezone+')' : 'Chưa đặt hạn';
  function periodTitle(period) {
    const title=el('div',null,'period-title');
    const details=el('div',null,'period-mobile-details');
    details.append(
      el('span',period.statusLabel||text(period.status)),
      el('span',period.startDate+' → '+period.endDate),
      el('span',period.deadline?'Hạn '+deadlineLabel(period):deadlineLabel(period)),
      el('span',period.autoLock?'Tự khóa khi hết hạn':'Khóa thủ công')
    );
    title.append(el('strong',period.name),details);
    return title;
  }
  async function periodsScreen(){
    const root=panel();
    let defaults=null;
    if(admin()) {
      try {defaults=await api('/api/periods/registration-defaults');}
      catch(error) {if(error.status!==404)throw error;}
      const actions=el('div',null,'toolbar period-commands');
      if(defaults)actions.append(button('Thiết lập ca mặc định',showRegistrationDefaults));
      actions.append(button('Tạo kỳ',()=>editPeriod({},defaults),false));
      root.append(actions);
    }
    table(root,state.periods,[['Tên kỳ',periodTitle],['Thời gian',p=>p.startDate+' → '+p.endDate],['Hạn đăng ký',deadlineLabel],['Cách khóa',p=>p.autoLock?'Tự khóa khi hết hạn':'Chỉ khóa thủ công (autoLock tắt)'],['Đăng ký','statusLabel'],['Phiên bản','version']],admin()?p=>[
      admin()&&p.status==='draft'&&(defaults
        ?button('Mở đăng ký ca làm',()=>previewRegistration(p),false)
        :button('Mở đăng ký',async()=>{await api('/api/periods/'+p.id+'/open','POST',{version:p.version});await render();},false)),
      admin()&&p.status==='draft'&&button('Sửa',()=>editPeriod(p)),
      admin()&&p.status==='open'&&button('Khóa đăng ký',async()=>{await api('/api/periods/'+p.id+'/lock','POST',{version:p.version});await render();}),
      admin()&&p.status==='locked'&&button('Mở lại',()=>edit('Mở lại kỳ',[{key:'reason',label:'Lý do',required:true},{key:'newDeadline',label:'Hạn mới',type:'datetime-local',required:p.autoLock},{key:'confirm',label:'Xác nhận mở lại kỳ',type:'checkbox',required:true}],{},v=>api('/api/periods/'+p.id+'/reopen','POST',{...v,version:p.version}),'Xác nhận')),
      admin()&&p.status==='locked'&&button('Lưu trữ',async()=>{if(confirm('Lưu trữ kỳ này? Các phương án chưa hoàn tất sẽ chặn thao tác.')){await api('/api/periods/'+p.id+'/archive','POST',{version:p.version});await render();}}),
      button('Tình trạng đăng ký',async()=>{state.periodId=p.id;state.route='availability';await render({focusTitle:true});})
    ]:null,'period-table');
  }
  async function availabilityScreen(){
    const root=panel();
    if(!state.periodId){
      root.append(el('p','Chưa có kỳ đăng ký ca.','empty'));
      return;
    }
    periodPicker(root);
    if(admin()){const [progress,summary]=await Promise.all([api(url('/api/availability/progress',{periodId:state.periodId})),api(url('/api/availability/summary',{periodId:state.periodId}))]);
      metrics(root,[['Áp dụng',progress.applicable],['Đã gửi',progress.submitted],['Lưu nháp',progress.draft],['Chưa đăng ký',progress.notStarted]]);
      table(root,progress.employees,[['Nhân viên','fullName'],['Trạng thái',employee=>availabilityStatus(employee.status)]]);table(root,summary.days,[['Ngày','date'],['Người rảnh','availableEmployees'],['Người không thể làm','unavailableEmployees'],['Tổng giờ rảnh','availableHours']]);return;}
    const data=await api(url('/api/availability/my',{periodId:state.periodId}));root.append(el('p',data.statusLabel));
    if(data.period)root.append(el('p','Hạn đăng ký: '+deadlineLabel(data.period)+' · '+(data.period.autoLock?'tự khóa khi hết hạn':'chỉ khóa thủ công')+'. Máy chủ kiểm tra hạn khi lưu và gửi.','muted'));
    if(!data.editable)root.append(el('p','Đăng ký hiện không sửa được; thay đổi gửi sau hạn sẽ bị máy chủ từ chối.','muted'));
    if(data.timetable){employeeTimetable(root,data);return;}
    const entries=el('div'),rows=[];root.append(entries);
    const snapshot=()=>JSON.stringify(rows.map(row=>row.fields.map(field=>field.input.value)));
    let saved;
    const sync=()=>setScreenDirty(saved!==snapshot());
    function row(date='',start='08:00',end='17:00',type='available'){
      const node=el('div',null,'availability-row'),fields=[field({key:'date',label:'Ngày',type:'date',required:true},{date}),field({key:'start',label:'Từ',type:'time',required:true},{start}),field({key:'end',label:'Đến',type:'time',required:true},{end}),field({key:'type',label:'Loại',options:[['available','Rảnh'],['unavailable','Không thể làm']]},{type})];fields.forEach(f=>{f.input.disabled=!data.editable;node.append(f.label);});
      const item={node,fields};rows.push(item);if(data.editable)node.append(button('Xóa',()=>{node.remove();rows.splice(rows.indexOf(item),1);sync();}));entries.append(node);
    }
    for(const entry of data.registration?.entries||[])for(const slot of entry.slots||[])row(entry.date,slot.start,slot.end,slot.type);
    if(!rows.length&&data.editable)row(currentPeriod().startDate);
    saved=snapshot();
    if(data.editable){const bar=el('div',null,'toolbar');entries.addEventListener('input',sync);bar.append(button('Thêm khoảng giờ',()=>{row(currentPeriod().startDate);sync();}));
      const save=async submit=>{const grouped=new Map();for(const r of rows){if(!r.fields.every(f=>f.input.reportValidity())){notice('Vui lòng điền đầy đủ ngày và khung giờ đăng ký.',true);return;}const [date,start,end,type]=r.fields.map(f=>f.input.value);if(!grouped.has(date))grouped.set(date,[]);grouped.get(date).push({start,end,type});}
        const path=url('/api/availability/my'+(submit?'/submit':''),{periodId:state.periodId});
        await saveScreen(()=>api(path,submit?'POST':'PUT',{entries:[...grouped].map(([date,slots])=>({date,slots}))}),submit?'Đã gửi đăng ký.':'Đã lưu đăng ký.',root);};
      appendAvailabilityActions(bar,data,save);root.append(bar);}
  }
  const registrationSchedulePath='/api/schedule/shifts/registration-weeks';
  function selectShiftPeriod(periodId,weekStart){
    state.periodId=periodId;
    state.registrationPreview=weekStart?{periodId,weekStart}:null;
    const period=currentPeriod();
    if(period)state.filters.calendar={periodId,view:'custom',...calendarPeriodRange(period,weekStart)};
  }
  function showRegistrationWeekSchedule(panel,period,initial){
    if(!initial.weeks.length){
      panel.append(el('p','Kỳ này chưa có tuần đã tạo ca.','empty'));
      return;
    }
    const heading=panel.querySelector('h2');
    heading.id='registration-week-preview-title';
    heading.tabIndex=-1;
    const toolbar=el('div',null,'toolbar');
    const picker=field({key:'previewWeek',label:'Tuần đã tạo',options:[],required:true});
    const display=el('div');
    toolbar.append(picker.label);
    panel.append(toolbar,display);
    let request=0;
    function paint(result){
      picker.input.replaceChildren(...result.weeks.map(start=>new Option(weekTitle(start),start)));
      picker.input.value=result.weekStart||'';
      display.replaceChildren();
      if(!result.weeks.length)return;
      if(result.cells.some(cell=>cell.status==='preview'))display.append(el('p','Lịch xem trước từ các lượt đăng ký đã gửi.','muted'));
      if(result.missingRules)display.append(el('p','Một số nhân viên thiếu thông số xếp ca. Hệ thống giữ trống các vị trí chưa xếp được.','muted'));
      showTimetable(display,{startDate:result.weekStart,endDate:result.weekEnd},result,cell=>{
        if(!cell)return null;
        const entry=el('div',null,'weekly-roster-entry');
        entry.append(el('strong',timeLabel(cell)));
        if(cell.employees.length){
          const names=el('ul');
          for(const name of cell.employees){
            const person=el('li'),avatar=el('span',initials(name),'staff-avatar');
            avatar.setAttribute('aria-hidden','true');
            person.append(avatar,el('span',name));
            names.append(person);
          }
          entry.append(names);
        }
        if(cell.status==='published')entry.append(el('small','Đã công bố'));
        const missing=cell.required-cell.employees.length;
        if(missing>0)entry.append(el('small','Thiếu '+missing+' người','weekly-roster-shortage'));
        return entry;
      },'Lịch xếp ca theo tuần');
      if(result.cells.some(cell=>cell.status==='preview')){
        if(period.status!=='locked')display.append(el('p','Khóa đăng ký của kỳ để công bố lịch tuần.','muted'));
        const publish=button('Công bố lịch tuần',async()=>{
          const shortage=result.cells.some(cell=>cell.status==='preview'&&cell.employees.length<cell.required);
          if(!confirm(shortage?'Tuần này còn ca thiếu người. Công bố lịch cho nhân viên?':'Công bố lịch tuần này cho nhân viên?'))return;
          await saveScreen(()=>api(registrationSchedulePath+'/publish','POST',{
            periodId:period.id,weekStart:result.weekStart,cells:result.cells,confirmUnderstaffed:shortage
          }),'Đã công bố lịch tuần. Nhân viên có thể xem ca được giao.',panel);
        },false);
        publish.disabled=period.status!=='locked';
        display.prepend(publish);
      }
    }
    paint(initial);
    picker.input.onchange=async()=>{
      const weekStart=picker.input.value;
      const current=++request;
      selectShiftPeriod(period.id,weekStart);
      display.replaceChildren(el('p','Đang xếp ca…','muted'));
      try{
        const result=await api(url(registrationSchedulePath,{periodId:period.id,weekStart}));
        if(current===request&&panel.isConnected)paint(result);
      }catch(error){
        if(current===request&&panel.isConnected){
          const failure=el('p','Không tải được lịch tuần. '+error.message);
          failure.setAttribute('role','alert');
          display.replaceChildren(failure);
        }
      }
    };
  }

  async function shiftsScreen(){
    const preview=panel('Lịch xếp ca theo tuần');
    preview.classList.add('roster-panel');
    const intake=panel('Tạo ca từ đăng ký');
    const root=panel('Ca đã tạo');
    const activePeriods=state.periods.filter(period=>period.status!=='archived');
    if(!activePeriods.some(period=>period.id===state.periodId)){
      const next=activePeriods.find(period=>['open','locked'].includes(period.status))||activePeriods[0];
      selectShiftPeriod(next?.id||'');
    }
    const p=currentPeriod();
    if(p)periodPicker(preview,selectShiftPeriod,activePeriods);
    else preview.hidden=true;
    const candidatePath='/api/schedule/shifts/registration-candidates';
    const selectedWeek=state.registrationPreview?.periodId===p?.id?state.registrationPreview?.weekStart:null;
    const [candidateResult,lookupResult,scheduleResult]=await Promise.allSettled([
      api(candidatePath),
      p?Promise.all([
        api(url('/api/schedule/shifts',{periodId:p.id,from:p.startDate,to:p.endDate,includeCancelled:true})),
        api('/api/levels'),
        ...['locations','skills','certificates','positions'].map(type=>api('/api/schedule/catalog/'+type))
      ]):[],
      p?api(url(registrationSchedulePath,{periodId:p.id,weekStart:selectedWeek})):null
    ]);
    if(scheduleResult.status==='rejected'){
      preview.hidden=false;
      const error=el('p','Không tải được lịch tuần. '+scheduleResult.reason.message);
      error.setAttribute('role','alert');
      preview.append(error);
    }else if(scheduleResult.value){
      showRegistrationWeekSchedule(preview,p,scheduleResult.value);
    }
    const candidates=candidateResult.value||[];
    if(candidateResult.status==='rejected'){
      const error=el('p','Không tải được danh sách ca. '+candidateResult.reason.message);
      error.setAttribute('role','alert');
      intake.append(error);
    } else if(candidates.length){
      const weeks=new Map();
      for(const shift of candidates){
        const start=weekStart(shift.date);
        const key=shift.periodId+':'+start;
        const week=weeks.get(key);
        if(week)week.count++;
        else weeks.set(key,{periodId:shift.periodId,periodName:shift.periodName,start,count:1});
      }
      const periodsById=new Map(state.periods.map(period=>[period.id,period]));
      const picker=field({key:'registrationWeek',label:'Tuần cần tạo ca',options:[]});
      const groups=new Map();
      for(const [key,week] of weeks){
        let group=groups.get(week.periodId);
        if(!group){
          const period=periodsById.get(week.periodId);
          const closed=period?.registrationState==='closed'||period?.status==='locked';
          group=el('optgroup');
          group.label=week.periodName+' · '+(closed?'Đã đóng đăng ký':'Đang nhận đăng ký');
          groups.set(week.periodId,group);
          picker.input.append(group);
        }
        group.append(new Option(weekTitle(week.start),key));
      }
      const details=el('p',null,'muted');
      details.setAttribute('role','status');
      const create=button('Tạo ca',async()=>{
        const chosen=weeks.get(picker.input.value);
        if(!chosen)return;
        try{
          await saveScreen(async()=>{
            const result=await api(candidatePath+'/create-week','POST',{periodId:chosen.periodId,weekStart:chosen.start});
            selectShiftPeriod(chosen.periodId,chosen.start);
            return result;
          },result=>'Đã tạo '+result.createdCount+' ca trong tuần đã chọn.',intake);
          const previewTitle=$('registration-week-preview-title');
          previewTitle?.focus({preventScroll:true});
          previewTitle?.scrollIntoView({block:'start'});
        } catch(error){
          if(error.code!=='REGISTRATION_WEEK_UNAVAILABLE')throw error;
          selectShiftPeriod(chosen.periodId,chosen.start);
          const refreshing=render({focusTitle:true});
          const sequence=renderSequence;
          await refreshing;
          if(sequence!==renderSequence)return;
          $('content').querySelector('[name=registrationWeek]')?.focus();
          notice(error.message,true);
        }
      },false);
      create.disabled=true;
      picker.input.addEventListener('change',()=>{
        const chosen=weeks.get(picker.input.value);
        details.textContent=chosen?chosen.periodName+' · '+chosen.count+' ca chờ tạo':'';
        create.disabled=!chosen;
      });
      const actions=el('div',null,'toolbar shift-registration-picker');
      actions.append(picker.label,create);
      intake.append(actions,details);
    } else {
      intake.append(el('p','Chưa có ca nào đã mở đăng ký, chưa bắt đầu và đang chờ tạo.','empty'));
    }
    if(!p){
      root.append(el('p','Chưa có kỳ làm việc.','empty'));
      return;
    }
    if(lookupResult.status==='rejected')throw lookupResult.reason;
    const [rows,levels,locations,skills,certificates,positions]=lookupResult.value;
    function configure(row){const s=row?.shift||{};const defs=[{key:'name',label:'Tên ca',required:true},{key:'date',label:'Ngày',type:'date',required:true,value:p.startDate},{key:'startTime',label:'Bắt đầu',type:'time',required:true},{key:'endTime',label:'Kết thúc',type:'time',required:true,help:'Kết thúc trước giờ bắt đầu: ca qua đêm.'},{key:'breakMinutes',label:'Nghỉ trong ca (phút)',type:'number',min:0,value:0},{key:'mode',label:'Cách phân ca',options:[['combined','Kết hợp'],['level','Theo Level'],['user','Theo nhân viên']],value:'combined'},
      {key:'totalRequired',label:'Số người cần',type:'number',min:1,required:true},{key:'minRequired',label:'Tối thiểu',type:'number',min:1},{key:'maxAllowed',label:'Tối đa',type:'number',min:1},{key:'locationId',label:'Địa điểm',options:locations.map(l=>[l.id,l.name])},
      ...[['mandatoryUserIds','Nhân viên bắt buộc',employees()],['preferredUserIds','Nhân viên ưu tiên',employees()],['skillIds','Kỹ năng',skills.map(x=>[x.id,x.name])],['certificateIds','Chứng chỉ',certificates.map(x=>[x.id,x.name])],['positionIds','Chức vụ',positions.map(x=>[x.id,x.name])]].map(([key,label,options])=>({key,label,options,multiple:true})),
      ...levels.map(l=>({key:'level_'+l.id,label:'Số người '+(l.name||l.id),type:'number',min:0})),{key:'note',label:'Ghi chú',type:'textarea'},...(!row?[{key:'additionalDates',label:'Tạo thêm cùng cấu hình vào các ngày',help:'YYYY-MM-DD, cách nhau bằng dấu phẩy. Để trống nếu chỉ tạo một ca.'},{key:'emergencyReason',label:'Lý do ca khẩn cấp',help:'Chỉ nhập khi đây là ca khẩn cấp.'}]:[])];
      const values={...s};for(const [id,count]of Object.entries(s.levelRequirements||{}))values['level_'+id]=count;
      edit(row?'Sửa ca':'Tạo ca',defs,values,async v=>{v.levelRequirements={};for(const l of levels){if(v['level_'+l.id]>0)v.levelRequirements[l.id]=v['level_'+l.id];delete v['level_'+l.id];}v.periodId=p.id;const additional=split(v.additionalDates),reason=v.emergencyReason;delete v.additionalDates;delete v.emergencyReason;if(!row&&reason)await api('/api/schedule/shifts/emergency','POST',{reason,shift:v});else if(!row&&additional.length)await api('/api/schedule/shifts/bulk','POST',{shifts:[v,...additional.map(date=>({...v,date}))]});else await api('/api/schedule/shifts'+(row?'/'+row.id:''),row?'PUT':'POST',row?{expectedVersion:row.version,shift:v}:v);});
    }
    root.append(button('Tạo thủ công',()=>configure()));
    table(root,rows,[['Ngày',r=>r.shift.date],['Ca',r=>r.shift.name],['Giờ',r=>r.shift.startTime+' → '+r.shift.endTime],['Nghỉ (phút)',r=>r.shift.breakMinutes],['Nhu cầu',r=>r.shift.totalRequired],['Trạng thái','status']],r=>[
      !r.cancelledAt&&button('Sửa',()=>configure(r)),button('Sao chép',()=>edit('Sao chép ca',[{key:'dates',label:'Các ngày',required:true,help:'YYYY-MM-DD, cách nhau bằng dấu phẩy'}],{},v=>api('/api/schedule/shifts/'+r.id+'/clone','POST',{dates:split(v.dates)}))),
      !r.cancelledAt&&button('Lặp ca',()=>edit('Lặp ca',[{key:'until',label:'Đến ngày',type:'date',required:true},{key:'weekdays',label:'Thứ trong tuần',options:[[1,'Hai'],[2,'Ba'],[3,'Tư'],[4,'Năm'],[5,'Sáu'],[6,'Bảy'],[7,'Chủ nhật']],multiple:true,required:true},{key:'everyNWeeks',label:'Mỗi bao nhiêu tuần',type:'number',min:1,value:1}],{},v=>api('/api/schedule/shifts/'+r.id+'/repeat','POST',{...v,weekdays:v.weekdays.map(Number)}))),
      !r.cancelledAt&&button('Hủy ca',()=>edit('Hủy ca',[{key:'reason',label:'Lý do hủy',required:true}],{},v=>api('/api/schedule/shifts/'+r.id+'/cancel','POST',{...v,expectedVersion:r.version}))) ]);
  }
  async function calendarScreen(){
    const root=panel(),controls=el('form',null,'toolbar'),list=el('div',null,'schedule-list');
    const presets=datePresets(day());
    const saved=state.filters.calendar||{};
    const preset=field({key:'view',label:'Chọn nhanh',required:true,options:[['day','Hôm nay'],['week','Tuần này'],['month','Tháng này'],['custom','Tùy chọn']]},{view:saved.view||'week'});
    const [initialFrom,initialTo]=presets[preset.input.value]||[saved.from,saved.to];
    const from=field({key:'from',label:'Từ ngày',type:'date',required:true,value:initialFrom});
    const to=field({key:'to',label:'Đến ngày',type:'date',required:true,value:initialTo});
    const validateRange=()=>validateDateRange(from.input,to.input);
    for(const input of [from.input,to.input])input.addEventListener('input',()=>{
      preset.input.value='custom';
      validateRange();
    });
    preset.input.onchange=()=>{
      const range=presets[preset.input.value];
      if(range)[from.input.value,to.input.value]=range;
      validateRange();
    };
    controls.append(from.label,to.label,preset.label);
    root.append(controls,list);
    const filters={};if(admin()){const [locations,groups,levels]=await Promise.all([api('/api/schedule/catalog/locations'),api('/api/schedule/catalog/work_groups'),api('/api/levels')]);
      for(const def of [{key:'periodId',label:'Kỳ',options:state.periods.map(p=>[p.id,p.name])},{key:'locationId',label:'Chi nhánh / địa điểm',options:locations.map(x=>[x.id,x.name])},{key:'groupId',label:'Nhóm',options:groups.map(x=>[x.id,x.name])},{key:'userId',label:'Nhân viên',options:employees()},{key:'levelId',label:'Level',options:levels.map(l=>[l.id,l.name])},{key:'status',label:'Trạng thái',options:[['published','Đã công bố'],['draft','Nháp'],['not_scheduled','Chưa xếp']]}]){const f=field(def,saved);filters[def.key]=f.input;controls.append(f.label);}}
    const submit=el('button','Xem lịch');
    submit.type='submit';
    controls.append(submit);
    controls.onsubmit=async event=>{
      event.preventDefault();
      try {await load();} catch(e){notice(e.message,true);}
    };
    if(filters.periodId)filters.periodId.onchange=()=>{
      const period=state.periods.find(item=>item.id===filters.periodId.value);
      if(period){
        const range=calendarPeriodRange(period);
        from.input.value=range.from;
        to.input.value=range.to;
        preset.input.value='custom';
        validateRange();
      }
      controls.requestSubmit();
    };
    let latestRequest=0;
    async function load(){
      validateRange();
      if(!controls.reportValidity())return;
      const request=++latestRequest;
      notice('');
      const params={from:from.input.value,to:to.input.value,...Object.fromEntries(Object.entries(filters).map(([key,input])=>[key,input.value]))};
      const view=preset.input.value;
      list.replaceChildren(el('p','Đang tải lịch…','muted'));
      let result;
      try {result=await api(url(admin()?'/api/schedule/calendar':'/api/my/schedule',params));}
      catch(error){
        if(request!==latestRequest||!root.isConnected)return;
        list.replaceChildren();
        throw error;
      }
      if(request!==latestRequest||!root.isConnected)return;
      state.filters.calendar={...params,view};
      list.replaceChildren();
      const strip=el('div',null,'calendar-days');
      if(!admin()&&result.shifts.length){
        strip.setAttribute('aria-label','Chọn ngày trong khoảng đang xem');
        const dates=[];
        for(let date=params.from;date<=params.to;date=datePlus(date,1)){
          dates.push(date);
          if(date===params.to)break;
        }
        const cardsForDay=date=>{
          for(const card of list.querySelectorAll('article[data-date]'))card.hidden=!!date&&card.dataset.date!==date;
          for(const option of strip.children)option.setAttribute('aria-pressed',String(option.dataset.date===date));
          emptyDay.hidden=!date||result.shifts.some(shift=>shift.date===date);
        };
        const emptyDay=el('p','Bạn chưa có ca được giao trong ngày này.','empty');
        emptyDay.hidden=true;
        for(const date of ['',...dates]){
          const option=button(date?date.slice(-2):'Tất cả',()=>cardsForDay(date));
          option.dataset.date=date;
          if(date){
            const weekday=new Date(date).getUTCDay();
            option.prepend(el('small',weekday?'T'+(weekday+1):'CN'));
            option.setAttribute('aria-label',weekDateFormat.format(new Date(date)));
          }
          option.setAttribute('aria-pressed',String(!date));
          strip.append(option);
        }
        list.append(strip,emptyDay);
      }
      for(const s of result.shifts){
        const card=el('article');
        card.dataset.date=s.date;
        card.append(el('span',weekDateFormat.format(new Date(s.date)),'muted'),el('h3',s.name),el('p',timeLabel(s),'shift-hours'));
        if(admin()){
          card.append(el('p',text(s.coverage)+' · '+s.filled+'/'+s.required));
          if(!s.periodId)card.append(el('p','Chưa phân loại kỳ: chọn kỳ cho ca trước khi sửa lịch.','error'));
          officialControls(card,s);
        }else{
          card.append(el('p',s.hours+' giờ','muted'));
          if(s.date===day())card.append(button('Mở chấm công',()=>$('navigation').querySelector('[data-route=attendance]').click(),false));
        }
        list.append(card);
      }
      if(!result.shifts.length)list.append(el('p',admin()?'Không có ca làm phù hợp trong khoảng ngày đã chọn.':'Chưa có lịch đã công bố trong khoảng này.','empty'));
      if(!admin())for(const version of result.versions||[]){const box=el('article');box.append(el('h3',version.planName||'Phiên bản lịch'),button('Đã xem',async()=>{await api('/api/my/schedule/viewed','POST',{planId:version.planId});notice('Đã ghi nhận xem lịch.');}),button('Xác nhận lịch',async()=>{await api('/api/my/schedule/confirm','POST',{planId:version.planId});await load();notice('Đã xác nhận lịch.');},false));list.append(box);}}
    await load();
  }
  /** Sửa lịch chính thức (TW-05/06): thêm, thay, hủy phân công; vi phạm thuộc nhóm ngoại lệ đi qua xem trước + xác nhận. */
  function officialControls(card,s){const editable=s.source==='official'&&!!s.periodId,label=p=>p.fullName||p.userId;
    for(const person of s.assignees||[]){const row=el('div',null,'actions');row.append(el('span',label(person),'chip'));
      if(editable&&person.assignmentId)row.append(
        button('Thay người',()=>edit('Thay '+label(person),[{key:'newUserId',label:'Người thay',options:employees().filter(([id])=>id!==person.userId),required:true},{key:'reason',label:'Lý do',type:'textarea',required:true}],{},
          v=>officialChange('/api/schedule/official/assignments/'+person.assignmentId+'/reassign',{expectedUserId:person.userId,newUserId:v.newUserId,reason:v.reason},{shiftId:s.shiftId,userId:v.newUserId,replacingAssignmentId:person.assignmentId}))),
        button('Hủy phân công',()=>edit('Hủy phân công của '+label(person),[{key:'reason',label:'Lý do',type:'textarea',required:true}],{},
          v=>api('/api/schedule/official/assignments/'+person.assignmentId+'/cancel','POST',{expectedUserId:person.userId,reason:v.reason}))));
      card.append(row);}
    if(editable)card.append(button('Thêm người',()=>edit('Thêm người vào '+s.name,[{key:'userId',label:'Nhân viên',options:employees(),required:true},{key:'reason',label:'Lý do',type:'textarea',required:true}],{},
      v=>api('/api/schedule/official/assignments','POST',{shiftId:s.shiftId,userId:v.userId,reason:v.reason}))));
  }
  async function officialChange(path,body,previewBody){
    try{return await api(path,'POST',body);}
    catch(e){if(e.code!=='EXCEPTION_REQUIRED')throw e;
      const preview=await api('/api/schedule/official/preview','POST',previewBody);
      if(!preview.allowed)throw new Error(preview.message+(preview.blocking?.length?'\n'+preview.blocking.map(x=>x.message).join('\n'):''));
      if(!confirm('Thay đổi cần ngoại lệ:\n'+preview.exceptionable.map(x=>x.message).join('\n')+'\nXác nhận ngoại lệ với lý do đã nhập?'))throw new Error('Chưa xác nhận ngoại lệ nên lịch không thay đổi.');
      return api(path,'POST',{...body,override:{reason:body.reason,previewToken:preview.previewToken,confirm:true}});}
  }
  async function requestsScreen(){const root=panel();const rows=await api('/api/requests?scope='+(admin()?'all':'mine'));
    if(!admin())root.append(button('Tạo yêu cầu chuyển ca',async()=>{const mine=await api(url('/api/my/schedule',{from:day(),to:new Date(Date.now()+90*86400000).toISOString().slice(0,10)}));
      edit('Chọn ca cần chuyển',[{key:'assignmentId',label:'Ca của tôi',options:mine.shifts.map(s=>[s.assignmentId,s.name+' · '+s.date]),required:true}],{},async selected=>{const candidates=await api(url('/api/requests/cover-candidates',{assignmentId:selected.assignmentId}));
        if(!candidates.length)throw new Error('Không có đồng nghiệp đang hoạt động để gửi yêu cầu.');
        setTimeout(()=>edit('Gửi yêu cầu chuyển ca',[{key:'targetUserId',label:'Người nhận ca',options:[['','Chọn đồng nghiệp'],...candidates.map(c=>[c.userId,c.fullName||c.userName||c.userId])],required:true,help:'Hệ thống kiểm tra Level và điều kiện nhận ca khi đồng nghiệp đồng ý.'},{key:'reason',label:'Lý do',required:true}],{},v=>api('/api/requests','POST',{...v,type:'cover',sourceAssignmentId:selected.assignmentId})),0);
      },'Tiếp tục');},false));
    const decide=(r,action,needNote=false)=>edit(({approve:'Duyệt',reject:'Từ chối',accept:'Đồng ý',decline:'Từ chối',cancel:'Hủy'})[action]+' yêu cầu',[{key:'note',label:'Ghi chú / lý do',required:needNote}],{},v=>api('/api/requests/'+r.id+'/'+action,'POST',{...v,expectedVersion:r.version}));
    table(root,rows,[['Người gửi','requesterName'],['Người nhận','targetUserName'],['Ca',r=>r.sourceShift?.name||r.sourceShift?.shiftName],['Trạng thái','status'],['Lý do','reason']],r=>[
      admin()&&r.status==='pending_approval'&&button('Từ chối yêu cầu cũ',()=>decide(r,'reject',true)),
      r.targetUserId===state.me.id&&r.status==='pending_peer'&&button('Đồng ý',()=>decide(r,'accept')),r.targetUserId===state.me.id&&r.status==='pending_peer'&&button('Từ chối',()=>decide(r,'decline')),
      r.requesterId===state.me.id&&['pending_peer','pending_approval'].includes(r.status)&&button('Hủy',()=>decide(r,'cancel'))]);
  }
  async function leaveScreen(){const root=panel(),rows=await api('/api/leave?scope='+(admin()?'all':'mine'));
    if(!admin())root.append(button('Gửi đơn nghỉ',async()=>{const types=await api('/api/leave/types');edit('Đơn nghỉ phép',[{key:'leaveTypeId',label:'Loại nghỉ',options:types.map(t=>[t.id,t.name]),required:true},{key:'startDate',label:'Từ ngày',type:'date',required:true},{key:'endDate',label:'Đến ngày',type:'date',required:true},{key:'reason',label:'Lý do',type:'textarea',required:true},{key:'documentUrl',label:'Tài liệu đính kèm',type:'url'}],{},v=>api('/api/leave','POST',v));},false));
    const decision=(r,action)=>edit('Xử lý đơn nghỉ',[{key:'note',label:'Lý do / ghi chú',required:action==='reject'}],{},v=>api('/api/leave/'+r.id+'/'+action,'POST',{...v,expectedVersion:r.version}));
    table(root,rows,[['Nhân viên','userName'],['Loại nghỉ','leaveTypeName'],['Từ ngày','startDate'],['Đến ngày','endDate'],['Trạng thái','status'],['Lý do','reason']],r=>[
      button('Ảnh hưởng lịch',async()=>{const impact=await api('/api/leave/'+r.id+'/impact');table(panel('Ca bị ảnh hưởng'),impact.shifts,[['Ca','shiftName'],['Ngày','date'],['Còn lại','confirmedAfter'],['Nhu cầu','required']]);}),
      admin()&&r.status==='pending'&&button('Duyệt',()=>decision(r,'approve')),admin()&&r.status==='pending'&&button('Từ chối',()=>decision(r,'reject')),r.userId===state.me.id&&r.status==='pending'&&button('Hủy',()=>decision(r,'cancel'))]);
    if(admin())root.append(button('Ghi nhận vắng đột xuất',async()=>{const p=currentPeriod();if(!p)throw new Error('Cần chọn kỳ trước.');const assignments=await api(url('/api/schedule/reports/assignments',{periodId:p.id}));edit('Vắng đột xuất',[{key:'assignmentId',label:'Nhân viên / ca',options:assignments.lines.filter(a=>a.assignmentId&&a.date<=day()).map(a=>[a.assignmentId,a.fullName+' · '+a.shiftName+' · '+a.date]),required:true},{key:'reason',label:'Lý do',required:true}],{},v=>api('/api/leave/absences','POST',v));}));
  }
  async function notificationsScreen(){const root=panel();state.notificationPage=state.notificationPage||0;const page=await api(url('/api/notifications',{page:state.notificationPage,size:20}));
    root.append(button('Đánh dấu tất cả đã đọc',async()=>{await api('/api/notifications/read-all','POST');await render();}));
    metrics(root,[['Chưa đọc',page.unread],['Tổng số',page.total]]);
    table(root,page.items||[],[['Thông báo','title'],['Nội dung','body'],['Thời điểm',n=>utcLabel(n.createdAt)],['Đã đọc',n=>n.read?'Đã đọc':'Chưa đọc']],n=>[!n.read&&button('Đã đọc',async()=>{await api('/api/notifications/'+n.id+'/read','POST');await render();}),n.linkRoute!=='open-shifts'&&button('Mở',async()=>{await api('/api/notifications/'+n.id+'/read','POST');state.route=({'my-schedule':'calendar','my-requests':'requests',approvals:'requests',leave:'leave',register:'availability'})[n.linkRoute]||'calendar';await render();})]);
    const bar=el('div',null,'toolbar'),pages=Math.max(1,Math.ceil(page.total/page.size));bar.append(el('span','Trang '+(page.page+1)+'/'+pages,'muted'));if(page.page>0)bar.append(button('Trang trước',async()=>{state.notificationPage--;await render();}));if(page.page+1<pages)bar.append(button('Trang sau',async()=>{state.notificationPage++;await render();}));root.append(bar);
    if(admin()){const settings=await api('/api/notifications/settings');root.append(button('Nhắc hạn đăng ký',()=>edit('Cấu hình nhắc hạn',[{key:'hours',label:'Nhắc trước hạn (giờ)',help:'Cách nhau bằng dấu phẩy. Để trống để tắt.'}],{hours:settings.deadlineReminderHours.join(',')},v=>api('/api/notifications/settings','PUT',{deadlineReminderHours:split(v.hours).map(Number)}))));}
  }
  const workStatus={
    upcoming:'Sắp tới',awaiting_checkin:'Chưa vào ca',working:'Đang làm',
    missing_checkin:'Thiếu giờ vào',missing_checkout:'Thiếu giờ ra',
    pending_approval:'Chờ duyệt',approved:'Đã duyệt'
  };
  const minutesLabel=minutes=>{
    const hours=Math.floor(minutes/60), remainder=minutes%60;
    return remainder?((hours?hours+' giờ ':'')+remainder+' phút'):hours+' giờ';
  };

  async function workStatisticsScreen(){
    const root=panel(),form=el('form',null,'toolbar'),results=el('div');
    const dateChoices=datePresets(day());
    const saved=state.filters.statistics||{from:dateChoices.month[0],to:dateChoices.month[1],preset:'month'};
    const from=field({key:'from',label:'Từ ngày',type:'date',required:true},saved);
    const to=field({key:'to',label:'Đến ngày',type:'date',required:true},saved);
    const preset=field({key:'preset',label:'Chọn nhanh',options:[['week','Tuần này'],['month','Tháng này'],['custom','Tùy chọn']],required:true},saved);
    for(const input of [from.input,to.input])input.addEventListener('input',()=>{
      preset.input.value='custom';
      validateDateRange(from.input,to.input);
    });
    preset.input.onchange=()=>{
      const range=dateChoices[preset.input.value];
      if(range)[from.input.value,to.input.value]=range;
      validateDateRange(from.input,to.input);
    };
    form.append(from.label,to.label,preset.label);
    let person,group;
    if(admin()){
      const groups=await api('/api/schedule/catalog/work_groups');
      if(!root.isConnected)return;
      person=field({key:'userId',label:'Nhân viên',options:state.employees.map(e=>[e.id,e.fullName+' · '+e.employeeCode])},saved);
      group=field({key:'groupId',label:'Nhóm',options:groups.map(g=>[g.id,g.name])},saved);
      person.input.options[0].textContent='Tất cả nhân viên';
      group.input.options[0].textContent='Tất cả nhóm';
      form.append(person.label,group.label);
    }
    const submit=el('button','Xem thống kê');
    submit.type='submit';
    form.append(submit);
    root.append(form,results);
    let request=0;
    form.onsubmit=event=>{
      event.preventDefault();
      return load();
    };

    async function load(){
      validateDateRange(from.input,to.input);
      if(!form.reportValidity())return;
      const selected={from:from.input.value,to:to.input.value,userId:person?.input.value,groupId:group?.input.value};
      const selectedPreset=preset.input.value;
      const selection=++request;
      results.replaceChildren(el('p','Đang tải thống kê…','muted'));
      results.setAttribute('aria-busy','true');
      try{
        const data=await api(url('/api/reports/work-statistics',selected));
        if(selection!==request||!root.isConnected)return;
        state.filters.statistics={...selected,preset:selectedPreset};
        results.replaceChildren();
        const showPerson=id=>{person.input.value=id;return load();};
        if(person&&selected.userId)results.append(button('Quay lại tổng quan',()=>showPerson('')));
        if(!data.employees.length){
          results.append(el('p','Không có nhân viên phù hợp với bộ lọc.','empty'));
          return;
        }
        const totals=data.totals;
        metrics(results,[
          ['Ca được giao',totals.assignedShifts],['Ca đã chấm công',totals.workedShifts],
          ['Ca sắp tới',totals.upcomingShifts],['Ca thiếu chấm công',totals.missingPunches],
          ['Giờ theo lịch',minutesLabel(totals.scheduledMinutes)],['Giờ thực tế',minutesLabel(totals.actualMinutes)],
          ['Giờ đã duyệt',minutesLabel(totals.approvedMinutes)],['Giờ chờ duyệt',minutesLabel(totals.pendingMinutes)]
        ]);
        const breakdown=el('section',null,'work-breakdown');
        results.append(breakdown);
        if(person&&!selected.userId){
          breakdown.append(el('h2','Theo nhân viên'));
          table(breakdown,data.employees,[
            ['Mã','employeeCode'],['Nhân viên','fullName'],['Ca được giao',r=>r.totals.assignedShifts],
            ['Ca đã chấm công',r=>r.totals.workedShifts],['Ca sắp tới',r=>r.totals.upcomingShifts],
            ['Ca thiếu công',r=>r.totals.missingPunches],['Theo lịch',r=>minutesLabel(r.totals.scheduledMinutes)],
            ['Thực tế',r=>minutesLabel(r.totals.actualMinutes)],['Đã duyệt',r=>minutesLabel(r.totals.approvedMinutes)],
            ['Chờ duyệt',r=>minutesLabel(r.totals.pendingMinutes)]
          ],r=>{
            const details=button('Xem chi tiết',()=>showPerson(r.userId));
            details.setAttribute('aria-label','Xem chi tiết '+r.fullName);
            return [details];
          });
        }else{
          breakdown.append(el('h2',person?'Chấm công theo ngày · '+data.employees[0].fullName:'Chấm công theo ngày'));
          table(breakdown,data.shifts,[
            ['Ngày',row=>weekDateFormat.format(new Date(row.date))],['Ca','shiftName'],
            ['Giờ theo ca',timeLabel],['Giờ vào',row=>utcLabel(row.clockIn)],['Giờ ra',row=>utcLabel(row.clockOut)],
            ['Thực tế',row=>row.clockOut?minutesLabel(row.actualMinutes):'—'],['Trạng thái',row=>workStatus[row.status]]
          ]);
        }
      }catch(error){
        if(selection===request&&root.isConnected){
          const message=el('p',error.message,'error');
          message.setAttribute('role','alert');
          results.replaceChildren(message);
        }
      }finally{
        if(selection===request)results.setAttribute('aria-busy','false');
      }
    }
    await load();
  }

  async function profileScreen(){
    const root=panel(),path='/api/my/profile';
    const profile=await api(path);
    if(!root.isConnected)return;
    const details=el('dl',null,'profile-details');
    const fields=[
      ['Họ và tên',profile.fullName],['Ngày sinh',profile.birthDate?weekDateFormat.format(new Date(profile.birthDate)):''],
      ['Số điện thoại',profile.phone],['Email liên hệ',profile.email],['Địa chỉ',profile.address],
      ['Tài khoản đăng nhập',profile.username],['Mã nhân viên',profile.employeeCode],
      ['Ngày vào làm',profile.joinDate?weekDateFormat.format(new Date(profile.joinDate)):''],
      ['Chi nhánh',profile.branchName],['Bộ phận',profile.departmentName],['Nhóm',profile.groupName],
      ['Quản lý trực tiếp',profile.managerName],['Level',profile.levelName]
    ];
    for(const [label,value] of fields){
      const item=el('div');
      item.append(el('dt',label),el('dd',value||'—'));
      details.append(item);
    }
    const actions=el('div',null,'toolbar');
    actions.append(button('Sửa thông tin cá nhân',()=>edit('Sửa thông tin cá nhân',[
      {key:'fullName',label:'Họ và tên',required:true,maxLength:100},
      {key:'birthDate',label:'Ngày sinh',type:'date',max:day()},
      {key:'phone',label:'Số điện thoại',type:'tel',maxLength:30},
      {key:'email',label:'Email liên hệ',type:'email',maxLength:254,help:'Tài khoản đăng nhập vẫn là '+profile.username+'.'},
      {key:'address',label:'Địa chỉ',type:'textarea',maxLength:500}
    ],profile,async values=>{
      const updated=await api(path,'PUT',{...values,version:profile.version});
      showIdentity(updated.fullName);
    }),false),button('Đổi mật khẩu',changePassword));
    root.append(details,actions);
  }

  async function reportsScreen(){const root=panel();periodPicker(root);if(!state.periodId)return;
    const summary=await api(url('/api/reports/dashboard',{periodId:state.periodId}));metrics(root,[['Giờ đã xếp',summary.scheduledHours],['Giờ mục tiêu',summary.targetHours],['Chênh lệch',summary.differenceHours],['Tỷ lệ',summary.percentage==null?'Chưa đủ dữ liệu':summary.percentage+'%'],['Giờ thực tế',summary.actualHours],['Giờ đã duyệt',summary.approvedHours],['Chờ xử lý',summary.pendingRequests],['Ca thiếu',summary.understaffedShifts]]);
    root.append(el('p','Lịch đã công bố · Cập nhật '+new Date(summary.generatedAt).toLocaleString('vi-VN'),'muted'));
    root.append(el('p','Kỳ: '+summary.periodName+' · '+text(summary.periodStatus)+' · Hạn đăng ký: '+(summary.deadline?utcLabel(summary.deadline):'Chưa đặt')));
    if(admin())metrics(root,[['Nhân viên active',summary.activeEmployeeCount],['Ca hôm nay',summary.todayShifts],['Ca đã công bố',summary.publishedShifts],['Đang làm',summary.currentlyWorking],['Chưa check-in hôm nay',summary.notCheckedInToday],['Người chưa xác nhận lịch',summary.unconfirmedSchedules],['Chờ duyệt công',summary.pendingAttendanceRequests],['Chờ đổi / thay ca',summary.pendingShiftRequests],['Chờ duyệt nghỉ',summary.pendingLeaveRequests]]);
    if(admin()){
      const bar=el('div',null,'toolbar'),person=field({key:'userId',label:'Nhân viên',options:employees()});bar.append(person.label,button('Đối chiếu',loadContext));root.append(bar);
      async function loadContext(){const result=await api(url('/api/schedule/reports/hours',{periodId:state.periodId,source:'published',userId:person.input.value}));const box=panel('Giờ lịch đã công bố');table(box,result.employees,[['Nhân viên','fullName'],['Đã xếp','hours'],['Mục tiêu','targetHours'],['Trần kỳ','maxHoursPerPeriod'],['Trạng thái','limitStatus']]);}
    }
    const rows=await api(url('/api/reports/users',{periodId:state.periodId}));table(root,rows,[['Nhân viên','name'],['Đã xếp','scheduledHours'],['Mục tiêu','targetHours'],['Thực tế','actualHours'],['Đã duyệt','approvedHours'],['Tỷ lệ (%)','percent'],['Trạng thái','progressLabel']]);
    for(const format of ['csv','xlsx'])root.append(button('Xuất '+format.toUpperCase(),async()=>{const response=await api(url('/api/reports/export',{periodId:state.periodId,format}),'GET',undefined,true),blob=await response.blob(),link=el('a');link.href=URL.createObjectURL(blob);link.download='bao-cao.'+format;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);}));
  }
  async function attendanceScreen(){const root=panel();root.append(el('p','Chấm công và duyệt công dùng cùng phiên đăng nhập.'));const frame=el('iframe',null,'frame');frame.title='Chấm công và duyệt công';frame.src='/attendance.html';root.append(frame);}
  async function showEmployeeHr(person) {
    const path='/api/workspace/employees/'+encodeURIComponent(person.id)+'/hr';
    const {emergencyContact,contracts}=await api(path);
    const root=panel('Hồ sơ HR · '+person.fullName);
    const contactHeading=el('h3','Liên hệ khẩn cấp');
    root.append(contactHeading);
    if(emergencyContact) {
      table(root,[emergencyContact],[['Họ tên','name'],['Quan hệ','relationship'],['Điện thoại','phone']]);
    } else {
      root.append(el('p','Chưa có liên hệ khẩn cấp.','muted'));
    }
    if(!person.archivedAt) {
      root.append(button('Cập nhật liên hệ',()=>edit('Liên hệ khẩn cấp',[
        {key:'name',label:'Họ tên',required:true},
        {key:'relationship',label:'Quan hệ',required:true},
        {key:'phone',label:'Điện thoại',type:'tel',required:true}
      ],emergencyContact||{},values=>api(path+'/emergency-contact','PUT',{
        ...values,version:emergencyContact?.version??0
      }))));
    }
    root.append(el('h3','Lịch sử hợp đồng'));
    if(!person.archivedAt) {
      root.append(button('Ghi nhận hợp đồng',()=>edit('Ghi nhận hợp đồng',[
        {key:'number',label:'Số hợp đồng',required:true},
        {key:'type',label:'Loại hợp đồng',required:true},
        {key:'startsOn',label:'Ngày hiệu lực',type:'date',required:true},
        {key:'endsOn',label:'Ngày hết hạn',type:'date',help:'Để trống với hợp đồng không xác định thời hạn.'}
      ],{},values=>api(path+'/contracts','POST',values))));
    }
    table(root,contracts,[['Số hợp đồng','number'],['Loại','type'],['Hiệu lực','startsOn'],
      ['Hết hạn',contract=>contract.endsOn||'Không xác định'],['Chấm dứt','terminatedOn']],contract=>[
      !person.archivedAt&&!contract.terminatedOn&&button('Ghi nhận chấm dứt',()=>edit('Chấm dứt hợp đồng',[
        {key:'date',label:'Ngày chấm dứt',type:'date',required:true,min:contract.startsOn,max:contract.endsOn},
        {key:'reason',label:'Lý do',type:'textarea',required:true}
      ],{},values=>api(path+'/contracts/'+encodeURIComponent(contract.id)+'/terminate','POST',{
        ...values,version:contract.version
      })))
    ]);
    root.scrollIntoView({block:'start'});
  }
  async function directoryScreen(){const root=panel();const types=[['locations','Chi nhánh / địa điểm'],['departments','Bộ phận'],['work_groups','Nhóm'],['employee_types','Loại nhân viên'],['positions','Chức vụ'],['skills','Kỹ năng'],['certificates','Chứng chỉ']];
    const data=Object.fromEntries(await Promise.all(types.map(async([type])=>[type,await api('/api/schedule/catalog/'+type)])));const levels=await api('/api/levels');
    function employeeForm(person){edit(person?'Sửa nhân viên':'Thêm nhân viên',[
      {key:'employeeCode',label:'Mã nhân viên',required:true},{key:'username',label:'Tài khoản đăng nhập do Admin cấp',required:true,help:'Có thể dùng email làm tên đăng nhập. Không trùng tài khoản đã cấp.'},...(!person?[{key:'password',label:'Mật khẩu ban đầu do Admin cấp',type:'password',revealPassword:true,minLength:8,required:true,help:'Ít nhất 8 ký tự. Nhân viên có thể tự đổi sau khi đăng nhập.'}]:[]),{key:'fullName',label:'Họ tên',required:true},
      {key:'levelId',label:'Level',options:levels.map(l=>[l.id,l.name])},{key:'status',label:'Trạng thái',options:[['active','Đang làm việc'],['inactive','Ngừng hoạt động']],value:'active'},
      {key:'phone',label:'Điện thoại',type:'tel'},{key:'email',label:'Email',type:'email'},{key:'joinDate',label:'Ngày vào làm',type:'date'},{key:'note',label:'Ghi chú',type:'textarea'},
      {key:'managerId',label:'Quản lý trực tiếp',options:[[state.me.id,(state.me.full_name||state.me.fullName||'Quản trị viên')+' · Admin'],...employees()].filter(([id])=>id!==person?.id)},
      ...[['branchId','Chi nhánh','locations'],['employeeTypeId','Loại nhân viên','employee_types'],['departmentId','Bộ phận','departments']].map(([key,label,type])=>({key,label,options:data[type].map(x=>[x.id,x.name])}))
    ],person||{},v=>api('/api/workspace/employees'+(person?'/'+person.id:''),person?'PUT':'POST',{...v,...(person?{version:person.version,groupId:person.groupId}:{})}));
      const {employeeTypeId,departmentId}=$('editor-form').elements;
      const operations=data.departments.find(item=>item.name==='Vận hành');
      let fullTimeDepartment=person?.departmentId||'';
      const updateDepartment=()=>{
        if(!departmentId.disabled)fullTimeDepartment=departmentId.value;
        const type=data.employee_types.find(item=>item.id===employeeTypeId.value)?.name;
        departmentId.disabled=type!=='Toàn thời gian';
        departmentId.value=type==='Bán thời gian'?(operations?.id||''):fullTimeDepartment;
      };
      employeeTypeId.addEventListener('change',updateDepartment);
      updateDepartment();
    }
    const filters=el('div',null,'toolbar'),search=field({key:'q',label:'Tìm tên / mã nhân viên'},{q:state.employeeQuery||''}),status=field({key:'status',label:'Trạng thái',options:[['active','Đang hoạt động'],['inactive','Đã khóa / lưu trữ']]},{status:state.employeeStatus||''});filters.append(search.label,status.label,button('Tìm kiếm',async()=>{state.employeeQuery=search.input.value;state.employeeStatus=status.input.value;state.employeePage=0;await render();}));root.append(filters);
    const results=await api(url('/api/workspace/employees/page',{q:state.employeeQuery,status:state.employeeStatus,page:state.employeePage||0,size:20}));
    root.append(button('Thêm nhân viên',()=>employeeForm(),false));table(root,results.items,[['Mã','employeeCode'],['Họ tên','fullName'],['Tài khoản','username'],['Trạng thái',p=>p.archivedAt?'Đã lưu trữ':text(p.status)]],p=>[
      results.employeeHrAvailable&&button('Hồ sơ HR',()=>showEmployeeHr(p)),
      button('Sửa',()=>employeeForm(p)),!p.archivedAt&&button('Lưu trữ',()=>edit('Lưu trữ '+p.fullName,[{key:'reason',label:'Lý do',required:true}],{},v=>api('/api/workspace/employees/'+p.id+'/archive','POST',{...v,version:p.version}))),button('Năng lực / địa điểm',async()=>{const links=await api('/api/schedule/catalog/users/'+p.id);const values={...links,certificateIds:links.certificates.map(c=>c.certificateId)};for(const c of links.certificates)values['valid_'+c.certificateId]=c.validUntil;
        const defs=[...[['locationIds','Địa điểm','locations'],['positionIds','Chức vụ','positions'],['skillIds','Kỹ năng','skills'],['certificateIds','Chứng chỉ','certificates']].map(([key,label,type])=>({key,label,options:data[type].map(x=>[x.id,x.name]),multiple:true})),...data.certificates.map(c=>({key:'valid_'+c.id,label:'Hết hạn: '+c.name,type:'date',help:'Để trống nếu không hết hạn.'}))];
        edit('Năng lực: '+p.fullName,defs,values,v=>api('/api/schedule/catalog/users/'+p.id,'PUT',{locationIds:v.locationIds,positionIds:v.positionIds,skillIds:v.skillIds,certificates:v.certificateIds.map(id=>({certificateId:id,validUntil:v['valid_'+id]}))}));})]);
    const pagination=el('div',null,'toolbar');pagination.append(el('span','Trang '+(results.page+1)+' · '+results.total+' nhân viên'));if(results.page>0)pagination.append(button('Trang trước',async()=>{state.employeePage--;await render();}));if((results.page+1)*results.size<results.total)pagination.append(button('Trang sau',async()=>{state.employeePage=(state.employeePage||0)+1;await render();}));root.append(pagination);
    const levelBox=panel('Level');function levelForm(level={}){edit(level.id?'Sửa Level':'Thêm Level',[{key:'name',label:'Tên',required:true},{key:'description',label:'Mô tả'},{key:'color',label:'Màu',type:'color',value:'#2563eb',required:true},{key:'order',label:'Thứ tự duy nhất',type:'number',min:0,required:true}],level,v=>api('/api/workspace/levels'+(level.id?'/'+level.id:''),level.id?'PUT':'POST',v));}levelBox.append(button('Thêm Level',()=>levelForm()));table(levelBox,levels,[['Tên','name'],['Thứ tự','order']],r=>[button('Sửa',()=>levelForm(r)),button('Xóa',async()=>{if(confirm('Xóa Level chưa được sử dụng?')){await api('/api/workspace/levels/'+r.id,'DELETE');await render();}})]);
    const catalogs=panel('Danh mục');const chooser=field({key:'type',label:'Danh mục',options:types},{type:state.catalogType||'locations'});catalogs.append(chooser.label);chooser.input.onchange=async()=>{state.catalogType=chooser.input.value;await render();};const type=chooser.input.value;
    catalogs.append(button('Thêm vào danh mục',()=>edit('Thêm '+types.find(x=>x[0]===type)[1],[{key:'name',label:'Tên',required:true}],{},v=>api('/api/schedule/catalog/'+type,'POST',v))));table(catalogs,data[type],[['Tên','name']],r=>[button('Xóa',async()=>{if(confirm('Xóa mục chưa được sử dụng này?')){await api('/api/schedule/catalog/'+type+'/'+r.id,'DELETE');await render();}})]);
  }
  const auditFields={fullName:'Họ tên',name:'Tên',employeeCode:'Mã nhân viên',username:'Tài khoản',status:'Trạng thái',statusLabel:'Trạng thái hiển thị',phone:'Số điện thoại',email:'Email',address:'Địa chỉ',birthDate:'Ngày sinh',joinDate:'Ngày vào làm',startDate:'Ngày bắt đầu',endDate:'Ngày kết thúc',date:'Ngày',startTime:'Giờ bắt đầu',endTime:'Giờ kết thúc',openAt:'Mở đăng ký',deadline:'Hạn đăng ký',timezone:'Múi giờ',autoLock:'Tự khóa khi hết hạn',allowReopenByAdmin:'Cho phép mở lại',requiredDaysOfWeek:'Ngày làm việc',days:'Ngày làm việc',closedDates:'Ngày đóng',exemptDates:'Ngày miễn',applicableUserIds:'Nhân viên áp dụng',totalRequired:'Số người cần',required:'Số người cần',breakMinutes:'Thời gian nghỉ (phút)',shiftIds:'Các ca làm',assignments:'Phân công',shift:'Thông tin ca',rows:'Các buổi',userId:'Nhân viên',shiftId:'Ca làm',periodId:'Kỳ làm việc',planId:'Mã lịch',seriesId:'Mã chuỗi ca',weekStart:'Đầu tuần',groupId:'Nhóm',departmentId:'Bộ phận',branchId:'Chi nhánh',levelId:'Cấp độ',managerId:'Người quản lý',employeeTypeId:'Loại nhân viên',reason:'Lý do',cancelReason:'Lý do hủy',cancelledAt:'Thời điểm hủy',cancelledBy:'Người hủy',note:'Ghi chú',cycle:'Chu kỳ',type:'Loại',credential:'Mật khẩu',registrationState:'Trạng thái đăng ký',registrationOpen:'Đang mở đăng ký',manualClose:'Đóng thủ công',emergency:'Ca khẩn cấp',targetRate:'Tỷ lệ mục tiêu (%)',contractMaxHoursPerWeek:'Giờ tối đa mỗi tuần theo hợp đồng'};
  const auditValues={...labels,weekly:'Hằng tuần',monthly:'Hằng tháng',yearly:'Hằng năm',previous:'Trước khi thay đổi',changed:'Đã thay đổi',none:'Chưa có',user:'Nhân viên',admin:'Quản trị viên'};
  auditFields.planId='Lịch làm việc';
  auditFields.seriesId='Chuỗi ca';
  const auditIgnored=new Set(['version','createdAt','updatedAt','archivedAt','id','password','passwordHash','password_hash','token','tokenVersion']);
  function auditReference(value,references){
    return String(value).replace(/\b(?:usr|shift|plan|period|grp|dept|loc|lvl|pos|cert|skill|etype|series|assignment|reg)_[A-Za-z0-9_-]+\b/g,
      id=>references[id]||'Thông tin không còn khả dụng');
  }
  function auditValue(value,key,references={}){
    if(value==null||value==='')return 'Chưa có thông tin';
    if((key==='requiredDaysOfWeek'||key==='days')&&Array.isArray(value)){
      const days=['Chủ nhật','Thứ hai','Thứ ba','Thứ tư','Thứ năm','Thứ sáu','Thứ bảy'];
      return value.map(n=>days[n]??String(n)).join(', ')||'Chưa chọn ngày';
    }
    if(typeof value==='boolean')return value?'Có':'Không';
    if(typeof value==='string'){
      if(key==='userId'||key==='managerId')return references[value]||state.employees.find(person=>person.id===value)?.fullName||'Không tìm thấy nhân viên';
      if(key==='periodId')return references[value]||state.periods.find(period=>period.id===value)?.name||'Không tìm thấy kỳ làm việc';
      if(key&&/Id$/.test(key))return references[value]||'Thông tin không còn khả dụng';
      if(/^\d{4}-\d{2}-\d{2}$/.test(value)){
        const date=new Date(value+'T00:00:00Z');
        return Number.isNaN(date.getTime())?value:weekDateFormat.format(date);
      }
      return auditValues[value]||auditReference(value,references);
    }
    return String(value);
  }
  function auditSnapshot(raw){
    if(raw==null||raw==='')return null;
    if(typeof raw!=='string')return raw;
    try{return JSON.parse(raw);}catch{return undefined;}
  }
  function auditLines(container,value,references={},key=''){
    if(value===undefined){container.append(el('p','Thông tin chi tiết của bản ghi này không đọc được.','muted'));return;}
    if(value==null){container.append(el('p','Không có thông tin được lưu.','muted'));return;}
    if(Array.isArray(value)){
      if(!value.length){container.append(el('p','Không có mục nào.','muted'));return;}
      const list=el('ul',null,'audit-items');
      for(const entry of value){const item=el('li');if(entry&&typeof entry==='object')auditLines(item,entry,references);else item.textContent=auditValue(entry,key==='shiftIds'?'shiftId':key,references);list.append(item);}
      container.append(list);return;
    }
    if(typeof value!=='object'){container.append(el('p',auditValue(value,key,references)));return;}
    const entries=Object.entries(value).filter(([key])=>!auditIgnored.has(key));
    if(!entries.length){container.append(el('p','Không có thông tin chi tiết được lưu.','muted'));return;}
    const list=el('dl',null,'audit-details');
    for(const [key,item] of entries){
      const row=el('div'),term=el('dt',auditFields[key]||key.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/_/g,' ')),description=el('dd');
      row.append(term,description);
      if(Array.isArray(item)&&key==='applicableUserIds'){
        description.textContent=item.length?item.map(id=>auditValue(id,'userId',references)).join(', '):'Không có nhân viên';
      }else if(item&&typeof item==='object'&&!(['requiredDaysOfWeek','days'].includes(key)&&Array.isArray(item)))auditLines(description,item,references,key);
      else description.textContent=auditValue(item,key,references);
      list.append(row);
    }
    container.append(list);
  }
  async function auditScreen(){
    const root=panel('Lịch sử thao tác'),page=await api(url('/api/audit',{page:state.auditPage||0,size:20})),list=el('div',null,'audit-list');
    if(admin()&&page.total>0){
      const toolbar=el('div',null,'toolbar');
      const refreshAfterDelete=async result=>{
        state.auditPage=0;
        await render();
        notice(result.deleted?'Đã xóa '+result.deleted+' bản ghi nhật ký.':'Không có bản ghi trong khoảng thời gian đã chọn.');
      };
      let rangeResult;
      const byTime=button('Xóa theo thời gian',()=>edit('Xóa nhật ký theo thời gian',[
        {key:'from',label:'Từ thời điểm',type:'datetime-local',required:true,max:'9998-12-31T23:59'},
        {key:'to',label:'Đến thời điểm',type:'datetime-local',required:true,max:'9998-12-31T23:59',
          help:'Theo giờ Việt Nam, tính cả phút kết thúc.'}
      ],{},async ({from,to})=>{
        if(to<from)throw new Error('Thời điểm kết thúc phải bằng hoặc sau thời điểm bắt đầu.');
        if(!confirm('Xóa vĩnh viễn các bản ghi trong khoảng thời gian đã chọn?'))throw new Error('Đã hủy, chưa xóa bản ghi nào.');
        rangeResult=await api(url('/api/audit/range',{from,to}),'DELETE');
      },'Xóa bản ghi',()=>refreshAfterDelete(rangeResult)));
      const all=button('Xóa tất cả',async()=>{
        if(!confirm('Xóa vĩnh viễn toàn bộ nhật ký hệ thống?'))return;
        await refreshAfterDelete(await api('/api/audit/all','DELETE'));
      });
      all.classList.add('danger');
      toolbar.append(byTime,all);
      root.append(toolbar);
    }
    root.append(list);
    if(!page.items.length)list.append(el('p','Chưa có hoạt động nào được ghi nhận.','empty'));
    for(const record of page.items){
      const card=el('article',null,'audit-entry'),header=el('div',null,'audit-entry-header');
      header.append(el('h3',record.title||'Hoạt động hệ thống'),el('time',utcLabel(record.occurredAt),'muted'));
      card.append(header,el('p','Thực hiện bởi '+(record.actorName||'Hệ thống'),'audit-actor'));
      if(record.detail)card.append(el('p',auditReference(record.detail,page.references||{}),'audit-subject'));
      if(record.reason)card.append(el('p','Lý do: '+auditReference(record.reason,page.references||{})));
      const before=auditSnapshot(record.beforeJson),after=auditSnapshot(record.afterJson);
      if(before!==null||after!==null){
        const details=el('details',null,'audit-expand'),columns=el('div',null,'audit-snapshots');
        for(const [title,value] of [['Trước khi thay đổi',before],['Sau khi thay đổi',after]]){
          if(value===null)continue;
          const section=el('section');section.append(el('h4',title));auditLines(section,value,page.references||{});columns.append(section);
        }
        details.append(el('summary','Xem chi tiết'),columns);card.append(details);
      }
      list.append(card);
    }
    const bar=el('div',null,'toolbar audit-pagination');
    bar.append(el('span','Trang '+(page.page+1)+' / '+Math.max(1,Math.ceil(page.total/page.size))+' · '+page.total+' hoạt động','muted'));
    if(page.page>0)bar.append(button('Trang trước',async()=>{state.auditPage--;await render();}));
    if((page.page+1)*page.size<page.total)bar.append(button('Trang sau',async()=>{state.auditPage=(state.auditPage||0)+1;await render();}));
    root.append(bar);
  }
  const ruleScopes={company:'Toàn công ty',branch:'Chi nhánh',employee_type:'Loại nhân viên',group:'Nhóm',user:'Từng nhân viên'};
  const ruleChoices={fixed:'Số giờ cố định',percent:'Tỷ lệ theo giờ mục tiêu',warn:'Cho công bố và cảnh báo',block:'Chặn công bố'};
  const primaryRuleKeys=['target_hours','max_hours_mode','max_hours_fixed','max_hours_percent',
    'max_hours_per_day','max_hours_per_week','min_rest_hours','max_consecutive_days'];

  async function rulesScreen(){
    const root=panel('Thiết lập quy tắc xếp lịch');
    const sequence=renderSequence;
    const [catalog,settings,levels,locations,types,groups]=await Promise.all([
      api('/api/rules/catalog'),api('/api/rules/settings'),api('/api/levels'),
      ...['locations','employee_types','work_groups'].map(type=>api('/api/schedule/catalog/'+type))
    ]);
    if(sequence!==renderSequence)return;
    const scopeOptions={branch:locations.map(x=>[x.id,x.name]),employee_type:types.map(x=>[x.id,x.name]),
      group:groups.map(x=>[x.id,x.name]),user:employees()};
    const nameForScope=(type,id)=>scopeOptions[type]?.find(([key])=>key===id)?.[1]||ruleScopes[type];
    const parameters=new Map(catalog.parameters.map(p=>[p.key,p]));
    const ruleName=key=>parameters.get(key)?.label||'Quy tắc';
    const levelName=id=>levels.find(level=>level.id===id)?.name||'Level đã xóa';
    const dateLabel=value=>value?weekDateFormat.format(new Date(value+'T00:00:00Z')):'—';
    const valueLabel=(key,value)=>{
      if(value==null)return 'Chưa cấu hình';
      if(key==='level_substitutions'){
        const pairs=readPairs(value);
        return pairs.length?pairs.map(pair=>levelName(pair.higherLevelId)+' → '+levelName(pair.lowerLevelId)).join(', '):'Không có cặp bổ sung';
      }
      return ruleChoices[value]||[value,parameters.get(key)?.unit].filter(Boolean).join(' ');
    };
    const savedScope=state.filters.rules||{scopeType:'company',scopeId:''};
    const scope=field({key:'scopeType',label:'Áp dụng cho',required:true,
      options:catalog.scopes.filter(s=>s.available).map(s=>[s.scopeType,ruleScopes[s.scopeType]])},savedScope);
    const target=field({key:'scopeId',label:'Chọn đối tượng',options:[]});
    const toolbar=el('div',null,'toolbar'),body=el('div'),review=el('section',null,'rule-preview');
    review.hidden=true;
    toolbar.append(scope.label,target.label);
    root.append(el('p','Chọn phạm vi, nhập giá trị rồi xem trước tác động trước khi áp dụng.','muted'),toolbar,body,review);
    let selection={...savedScope},previewing=false;

    function readPairs(value){
      try{const p=JSON.parse(value||'[]');return Array.isArray(p)?p:[];}catch{return [];}
    }
    function updateTargets(selected=''){
      const options=scopeOptions[scope.input.value]||[];
      target.label.hidden=scope.input.value==='company';
      target.input.replaceChildren(new Option('Chọn đối tượng',''),...options.map(([id,name])=>new Option(name,id)));
      target.input.value=options.some(([id])=>id===selected)?selected:'';
    }
    function showPreview(result){
      toolbar.hidden=true;
      body.hidden=true;
      review.hidden=false;
      review.replaceChildren();
      const title=el('h3','Kiểm tra trước khi áp dụng');
      title.tabIndex=-1;
      review.append(title,el('p',result.affectedUsers+' nhân viên bị ảnh hưởng. '+result.notReadyAfter+
        ' nhân viên vẫn còn thiếu cấu hình xếp lịch.'));
      table(review,result.items,[['Quy tắc',item=>ruleName(item.paramKey)],['Áp dụng cho',item=>nameForScope(item.scopeType,item.scopeId)],
        ['Thay đổi',item=>item.op==='remove'?'Bỏ cấu hình ở phạm vi này':valueLabel(item.paramKey,item.value)],
        ['Từ ngày',item=>dateLabel(item.effectiveFrom)]]);
      if(result.periods?.length){
        const impacts=el('details');impacts.append(el('summary','Kỳ làm việc bị ảnh hưởng'));
        table(impacts,result.periods,[['Kỳ','name'],['Trạng thái',p=>text(p.status)],['Tác động','note']]);
        review.append(impacts);
      }
      for(const warning of result.warnings||[])review.append(el('p',readableError(warning),'muted'));
      const actions=el('div',null,'toolbar');
      actions.append(button('Quay lại chỉnh',async()=>{
        await api('/api/rules/changes/'+result.changeId+'/cancel','POST');
        review.hidden=true;toolbar.hidden=false;body.hidden=false;
        body.querySelector('h3')?.focus();
      }),button('Áp dụng quy tắc',()=>saveScreen(
        ()=>api('/api/rules/changes/'+result.changeId+'/apply','POST',{confirm:true}),
        'Đã áp dụng cấu hình quy tắc.',root
      ),false));
      review.append(actions);
      setScreenDirty(true);
      title.focus();
    }
    async function preview(items,reason){
      if(previewing)return;
      previewing=true;
      scope.input.disabled=true;target.input.disabled=true;
      try{
        const result=await api('/api/rules/changes','POST',{items,reason});
        if(sequence===renderSequence)showPreview(result);
      }catch(error){throw new Error(readableError(error.message));}
      finally{previewing=false;scope.input.disabled=false;target.input.disabled=false;}
    }
    function readableError(message){
      const words={scopeType:'Phạm vi',scopeId:'Đối tượng',effectiveFrom:'Ngày hiệu lực',reason:'Lý do',
        company:'Toàn công ty',fixed:'Số giờ cố định',percent:'Tỷ lệ theo giờ mục tiêu'};
      return String(message??'').replace(/items\[\d+\]\./g,'')
        .replace(/\b[a-z][a-z_]+\b/gi,key=>parameters.get(key)?.label||words[key]||key);
    }
    function paint(){
      body.replaceChildren();
      if(selection.scopeType!=='company'&&!selection.scopeId){
        body.append(el('p','Chọn đối tượng áp dụng để xem và chỉnh quy tắc.','empty'));
        return;
      }
      const scoped=settings.filter(s=>s.scopeType===selection.scopeType&&(s.scopeId||'')===selection.scopeId);
      const current=new Map();
      for(const row of [...scoped].sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom))){
        if(row.effectiveFrom<=day())current.set(row.paramKey,row.value);
      }
      const heading=el('h3',nameForScope(selection.scopeType,selection.scopeId));heading.tabIndex=-1;
      body.append(heading);
      const form=el('form',null,'rule-config-form');
      const primary=el('div',null,'rule-fields'),advanced=el('details'),advancedFields=el('div',null,'rule-fields');
      advanced.append(el('summary','Quy tắc nâng cao'),advancedFields);
      const inputs=new Map();
      const editable=catalog.parameters.filter(p=>selection.scopeType==='company'||!p.companyOnly);
      const ordered=[...primaryRuleKeys.map(key=>parameters.get(key)).filter(p=>p&&editable.includes(p)),
        ...editable.filter(p=>!primaryRuleKeys.includes(p.key))];
      for(const p of ordered){
        if(p.valueType==='level_pairs')continue;
        const input=field({key:p.key,label:p.label+(p.unit?' ('+p.unit+')':''),
          type:'number',min:p.min,max:p.max,step:p.valueType==='integer'?1:0.01,help:readableError(p.description),
          ...(p.valueType==='enum'?{options:p.allowedValues.map(value=>[value,ruleChoices[value]||value])}:{})},
          {[p.key]:current.get(p.key)});
        inputs.set(p.key,{...input,parameter:p});
        (primaryRuleKeys.includes(p.key)?primary:advancedFields).append(input.label);
      }
      function updateHoursMode(){
        const mode=inputs.get('max_hours_mode')?.input.value;
        for(const [key,requiredMode] of [['max_hours_fixed','fixed'],['max_hours_percent','percent']]){
          const control=inputs.get(key);
          if(!control)continue;
          const hidden=!!mode&&mode!==requiredMode;
          control.label.hidden=hidden;control.input.disabled=hidden;
        }
      }
      inputs.get('max_hours_mode')?.input.addEventListener('change',updateHoursMode);
      updateHoursMode();
      const substitution=editable.find(p=>p.valueType==='level_pairs');
      const existingPairs=readPairs(current.get(substitution?.key));
      const pairInputs=[];
      if(substitution){
        const pairs=el('fieldset',null,'choice-group');
        pairs.append(el('legend','Level được phép thay thế'));
        pairs.append(el('p','Các cấp Manager, Level 3, Level 2 và Level 1 luôn được thay theo thứ tự từ cao xuống thấp.','muted'));
        const standard=new Set(['lvl1','lvl2','lvl3','lvl4']);
        const options=el('div',null,'rule-level-pairs');
        for(const higher of levels)for(const lower of levels){
          if(higher.order<=lower.order||standard.has(lower.id))continue;
          const checked=existingPairs.some(p=>p.higherLevelId===higher.id&&p.lowerLevelId===lower.id);
          const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=checked;
          const label=el('label');label.append(checkbox,el('span',higher.name+' → '+lower.name));options.append(label);
          pairInputs.push({checkbox,checked,higherLevelId:higher.id,lowerLevelId:lower.id});
        }
        if(pairInputs.length)pairs.append(options);
        advanced.append(pairs);
      }
      const date=field({key:'effectiveFrom',label:'Áp dụng từ ngày',type:'date',min:day(),required:true,value:day()});
      const reason=field({key:'reason',label:'Lý do thay đổi',required:true,maxLength:500});
      const metadata=el('div',null,'rule-fields');metadata.append(date.label,reason.label);
      const actions=el('div',null,'toolbar'),error=el('p',null,'error');
      error.setAttribute('role','alert');error.hidden=true;
      const submit=el('button','Xem trước thay đổi');submit.type='submit';
      actions.append(submit);
      if(selection.scopeType==='company')actions.append(button('Điền gợi ý còn thiếu',async()=>{
        const template=await api('/api/rules/templates');
        if(sequence!==renderSequence||!form.isConnected)return;
        let count=0;
        for(const item of template.items){
          const control=inputs.get(item.paramKey);
          if(control&&!control.input.value&&item.value!=null){control.input.value=item.value;count++;}
        }
        updateHoursMode();if(count)setScreenDirty(true);
        notice(count?'Đã điền giá trị mẫu. Bạn có thể sửa trước khi áp dụng.':'Không còn ô trống có giá trị gợi ý.');
      }));
      form.append(el('p',selection.scopeType==='company'?'Thiết lập giờ mục tiêu và các giới hạn dùng khi tự xếp ca.':
        'Chỉ nhập các giá trị muốn đặt riêng. Ô trống sẽ dùng cấu hình chung nếu chưa có thiết lập riêng.','muted'),
      primary,advanced,metadata,error,actions);
      form.addEventListener('input',()=>{setScreenDirty(true);error.hidden=true;});
      form.addEventListener('invalid',event=>{
        const section=event.target.closest('details');
        if(section)section.open=true;
      },true);
      form.onsubmit=async event=>{
        event.preventDefault();
        error.hidden=true;
        const scopeId=selection.scopeId||null;
        const items=[];
        for(const [key,control] of inputs){
          const value=control.input.value;
          if(control.input.disabled||value===''||value===current.get(key))continue;
          items.push({paramKey:key,scopeType:selection.scopeType,scopeId,value,effectiveFrom:date.input.value});
        }
        if(pairInputs.some(pair=>pair.checked!==pair.checkbox.checked)){
          const pairs=pairInputs.filter(pair=>pair.checkbox.checked).map(({higherLevelId,lowerLevelId})=>({higherLevelId,lowerLevelId}));
          items.push({paramKey:'level_substitutions',scopeType:'company',value:JSON.stringify(pairs),effectiveFrom:day()});
        }
        form.inert=true;
        submit.disabled=true;
        try{
          if(!items.length)throw new Error('Hãy nhập hoặc đổi ít nhất một giá trị. Để gỡ cấu hình, dùng danh sách quy tắc đã lưu.');
          if(!reason.input.value.trim())throw new Error('Hãy nhập lý do thay đổi.');
          await preview(items,reason.input.value);
        }catch(problem){error.textContent=problem.message;error.hidden=false;}
        finally{submit.disabled=false;form.inert=false;}
      };
      body.append(form);
      if(scoped.length){
        const stored=el('details',null,'rule-saved');
        stored.append(el('summary','Quy tắc đã lưu ('+scoped.length+')'));
        table(stored,scoped,[['Quy tắc',row=>ruleName(row.paramKey)],['Giá trị',row=>valueLabel(row.paramKey,row.value)],
          ['Hiệu lực từ',row=>dateLabel(row.effectiveFrom)]],row=>[
          button('Bỏ cấu hình',()=>{
            if(!canLeaveScreen())return;
            edit('Bỏ cấu hình '+ruleName(row.paramKey),[{key:'reason',label:'Lý do',required:true,maxLength:500}],{},
              values=>preview([{op:'remove',paramKey:row.paramKey,scopeType:row.scopeType,scopeId:row.scopeId}],values.reason),
              'Xem trước',()=>{});
          })
        ]);
        body.append(stored);
      }
    }
    function changeScope(isNewScope){
      if(!canLeaveScreen()){
        scope.input.value=selection.scopeType;updateTargets(selection.scopeId);return;
      }
      if(isNewScope)updateTargets();
      selection={scopeType:scope.input.value,scopeId:target.input.value};
      state.filters.rules=selection;
      setScreenDirty(false);
      paint();
    }
    updateTargets(savedScope.scopeId);
    selection={scopeType:scope.input.value,scopeId:target.input.value};
    scope.input.onchange=()=>changeScope(true);
    target.input.onchange=()=>changeScope(false);
    paint();
  }
  const routes={periods:['Kỳ làm việc',periodsScreen],availability:['Đăng ký thời gian',availabilityScreen],shifts:['Ca làm',shiftsScreen],rules:['Quy tắc',rulesScreen],calendar:['Lịch làm việc',calendarScreen],requests:['Yêu cầu chuyển ca',requestsScreen],leave:['Nghỉ phép',leaveScreen],notifications:['Thông báo',notificationsScreen],attendance:['Chấm công',attendanceScreen],statistics:['Thống kê',workStatisticsScreen],reports:['Báo cáo',reportsScreen],profile:['Hồ sơ của tôi',profileScreen],directory:['Nhân viên & danh mục',directoryScreen],audit:['Nhật ký hệ thống',auditScreen]};
  function initials(name){
    const words=(name||'').trim().split(/\s+/);
    return [words[0][0],words.length>1?words.at(-1)[0]:''].join('').toLocaleUpperCase('vi');
  }
  function showIdentity(name){
    $('identity').textContent=name;
    $('account-avatar').textContent=initials(name);
    $('account-role').textContent=admin()?'Quản trị viên':'Nhân viên';
  }
  const navPaths={
    periods:'M3 5h18v15H3z M3 10h18 M8 3v4 M16 3v4',
    availability:'M3 5h18v15H3z M3 10h18 M8 15l2 2 5-5',
    shifts:'M3 4h18v16H3z M3 9h18 M9 9v11 M15 9v11',
    rules:'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',
    calendar:'M3 5h18v15H3z M3 10h18 M7 14h3 M13 14h4',
    requests:'M3 7h16l-3-3 M21 17H5l3 3 M19 7l-3 3 M5 17l3-3',
    leave:'M5 3h10l4 4v14H5z M8 12h8 M8 16h5',
    notifications:'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20h4',
    attendance:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
    statistics:'M4 20h17 M6 16v-5 M12 16V4 M18 16V8',
    reports:'M5 3h13v18H5z M8 16v-3 M12 16V9 M15 16v-5',
    profile:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 7 0 0 1 16 0v2',
    directory:'M14 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M3 20v-2a7 6 0 0 1 14 0v2 M17 5a3 3 0 0 1 0 6 M19 14q3 1 3 5',
    audit:'M3 12a9 9 0 1 0 3-7 M3 4v5h5 M12 7v5l4 2'
  };
  function navIcon(id){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',navPaths[id]);
    svg.append(path);
    return svg;
  }
  function navigation(){
    const nav=$('navigation');
    if(!nav.childElementCount) {
      $('mobile-shortcuts').replaceChildren();
      for(const [id,[title]]of Object.entries(routes)) {
        if(!admin()&&['shifts','rules','directory','audit'].includes(id))continue;
        const item=button(title,()=>{
          if(!canLeaveScreen())return;
          $('navigation-toggle').setAttribute('aria-expanded','false');
          state.route=id;
          return render({focusTitle:true});
        });
        item.dataset.route=id;
        item.replaceChildren(navIcon(id),el('span',title));
        nav.append(item);
        if(!admin()&&['calendar','attendance','profile'].includes(id)){
          const shortcut=button(({calendar:'Lịch làm',attendance:'Chấm công',profile:'Tài khoản'})[id],()=>item.click());
          shortcut.prepend(navIcon(id));
          shortcut.dataset.shortcut=id;
          $('mobile-shortcuts').append(shortcut);
        }
      }
    }
    for(const item of nav.children) {
      const id=item.dataset.route;
      if(id==='notifications')item.lastElementChild.textContent=routes[id][0]+(state.unread?' ('+state.unread+')':'');
      if(id===state.route)item.setAttribute('aria-current','page');
      else item.removeAttribute('aria-current');
    }
    for(const shortcut of $('mobile-shortcuts').children){
      if(shortcut.dataset.shortcut===state.route)shortcut.setAttribute('aria-current','page');
      else shortcut.removeAttribute('aria-current');
    }
  }
  async function render({focusTitle=false,restorePeriodPicker=false}={}){
    if(!state.me)return;
    const seq=++renderSequence;
    setScreenDirty(false);
    navigation();
    const title=$('page-title'),content=$('content');
    title.textContent=routes[state.route][0];
    if(focusTitle)title.focus();
    content.replaceChildren(el('p','Đang tải…','muted'));
    content.setAttribute('aria-busy','true');
    notice('');
    try {
      const [periods,unread,staff]=await Promise.all([
        api('/api/periods'),
        api('/api/notifications/unread-count'),
        admin()?api('/api/workspace/employees'):[]
      ]);
      if(seq!==renderSequence)return;
      state.unread=unread.unread;
      state.employees=staff;
      state.periods=periods;
      if(!periods.some(p=>p.id===state.periodId))state.periodId=periods[0]?.id||'';
      navigation();
      content.replaceChildren();
      await routes[state.route][1]();
      if(seq===renderSequence&&restorePeriodPicker&&document.activeElement===document.body) {
        content.querySelector('select[name=period]')?.focus();
      }
    } catch(e) {
      if(seq===renderSequence)notice(e.message,true);
    } finally {
      if(seq===renderSequence)content.setAttribute('aria-busy','false');
    }
  }
  async function boot(){state.me=await api('/api/attendance/me');showIdentity(state.me.full_name||state.me.fullName||'');$('login').hidden=true;$('workspace').hidden=false;state.route=admin()?'periods':'calendar';await render({focusTitle:true});}
  function logout(){setScreenDirty(false);state.token='';state.me=null;state.employees=[];state.periods=[];state.periodId='';state.filters={};state.registrationPreview=null;state.unread=0;state.notificationPage=0;renderSequence++;sessionStorage.removeItem('attendance_jwt');$('content').replaceChildren();$('navigation').replaceChildren();$('navigation-toggle').setAttribute('aria-expanded','false');$('workspace').hidden=true;$('login').hidden=false;if($('editor').open)$('editor').close();$('login-form').elements.username.focus();}
  window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===$('content').querySelector('iframe')?.contentWindow&&event.data?.type==='hrm:logout')logout();});
  $('navigation-toggle').onclick=event=>{
    const toggle=event.currentTarget;
    toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true'));
  };
  $('logout').onclick=async()=>{if(!canLeaveScreen())return;try{await api('/api/auth/logout','POST');}finally{logout();}};
  $('refresh').onclick=()=>{if(canLeaveScreen())return render({focusTitle:true});};
  function changePassword(){if(!canLeaveScreen())return;edit('Đổi mật khẩu',[{key:'currentPassword',label:'Mật khẩu hiện tại',type:'password',required:true},{key:'newPassword',label:'Mật khẩu mới',type:'password',minLength:8,required:true,help:'Từ 8 ký tự, tối đa 72 byte UTF-8.'},{key:'confirmPassword',label:'Nhập lại mật khẩu mới',type:'password',required:true}],{},async v=>{if(v.newPassword!==v.confirmPassword)throw new Error('Mật khẩu nhập lại chưa khớp.');await api('/api/auth/change-password','POST',{currentPassword:v.currentPassword,newPassword:v.newPassword});logout();$('login-error').textContent='Đã đổi mật khẩu. Vui lòng đăng nhập lại.';},'Lưu mật khẩu',()=>{});}
  $('change-password').onclick=changePassword;
  const loginForm=$('login-form');
  const loginPassword=$('login-password');
  const passwordToggle=$('password-toggle');
  function setPasswordVisibility(input,toggle,visible) {
    input.type=visible?'text':'password';
    toggle.setAttribute('aria-label',visible?'Ẩn mật khẩu':'Hiện mật khẩu');
    toggle.toggleAttribute('data-revealed',visible);
  }
  function showLoginPassword(visible) {
    setPasswordVisibility(loginPassword,passwordToggle,visible);
  }
  passwordToggle.onclick=()=>showLoginPassword(loginPassword.type==='password');
  loginForm.addEventListener('reset',()=>showLoginPassword(false));
  loginForm.onsubmit=async event=>{
    event.preventDefault();
    const submit=loginForm.querySelector('button[type=submit]');
    if(submit.disabled)return;
    submit.disabled=true;
    showLoginPassword(false);
    $('login-error').textContent='';
    try {
      const {username,password}=Object.fromEntries(new FormData(loginForm));
      const result=await api('/api/auth/login','POST',{username,password});
      state.token=result.token;
      sessionStorage.setItem('attendance_jwt',state.token);
      loginForm.reset();
      await boot();
    } catch(error) {
      $('login-error').textContent=error.message;
    } finally {
      submit.disabled=false;
    }
  };
  if(state.token)boot().catch(error=>{logout();$('login-error').textContent=error.message;});
})();
