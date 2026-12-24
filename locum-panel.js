'use strict';
window.PRHLocum={mount(container,{onUnauthorized,onBusy}){
  const el=q=>container.querySelector(q),els=q=>Array.from(container.querySelectorAll(q));
  const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const serviceRows=['ICU','GIM','CAR1','CAR2','Resp','Nephro','OP1','OP2','OP3'];
  const iso=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const parseDate=s=>new Date(s+'T12:00:00');
  const addDays=(d,n)=>{const next=new Date(d);next.setDate(next.getDate()+n);return next};
  const dateEngine={iso,parseDate,addDays,getWeeks(start,end){
    const first=parseDate(start),last=parseDate(end),weeks=[];
    for(let d=addDays(first,-((first.getDay()+6)%7));d<=last;d=addDays(d,7)){
      weeks.push({weekStart:iso(d),weekEnd:iso(addDays(d,4))});
    }
    return weeks;
  }};
  let state=null,version=null,selected='',active='coverage',busy=false,dirty=false,availabilityDirty=false;
  try{selected=localStorage.getItem('schedLocumSelected')||''}catch{}
  const S=()=>state;
  const tabs=[['coverage','Coverage Weeks'],['calls','Call Dates'],['weekends','Weekend Dates'],['summary','Summary']];
  const keys=['id','initials','generalLocum','coveringPhysician','weeklyCoverage','callDates','weekendDates'];
  const canLeave=()=>!busy&&(!dirty||confirm('Discard unsaved locum availability changes?'));
  container.onclick=e=>e.stopPropagation();
  // Only genuine edits mark a draft dirty; month/view navigation stays harmless.
  container.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(b&&!b.disabled&&b.matches('[data-loc-coverage-date],[data-loc-call],[data-loc-weekend],[data-loc-remove],[data-loc-remove-week],#clearCallDates,#clearWeekendDates'))dirty=availabilityDirty=true;
  },true);
  container.addEventListener('change',e=>{
    if(e.target.matches('#locumGeneralType,#coveringPhysician,[data-week-service]'))dirty=availabilityDirty=true;
  },true);
  function message(text,error=false){
    const box=el('#locumMessage');if(box){box.textContent=text;box.classList.toggle('warn',error)}
  }
  function paint(){
    if(!container.isConnected)return;
    if(!state.locums.length){container.innerHTML='<section class="panel locum-shell"><h2>Locum availability</h2><p>No locums are configured.</p></section>';return}
    if(!state.locums.some(l=>l.id===selected))selected=state.locums[0].id;
    container.innerHTML='<section class="panel locum-shell"><div class="locum-toolbar"><h2>Locum availability</h2><label for="locumSelect">Locum<select id="locumSelect">'+state.locums.map(l=>'<option value="'+safe(l.id)+'" '+(l.id===selected?'selected':'')+'>'+safe(l.initials?l.initials+' (Locum)':l.name)+'</option>').join('')+'</select></label></div><div class="locum-tabs" role="group" aria-label="Availability type">'+tabs.map(([key,label])=>'<button type="button" data-tab="'+key+'" aria-pressed="'+(key===active)+'">'+label+'</button>').join('')+'</div><p id="locumMessage" role="status"></p><div id="locumContent"></div></section>';
    el('#locumSelect').onchange=e=>{if(!canLeave()){e.target.value=selected;return}selected=e.target.value;try{localStorage.setItem('schedLocumSelected',selected)}catch{}dirty=availabilityDirty=false;paint()};
    els('.locum-tabs button').forEach(b=>b.onclick=()=>{if(b.dataset.tab===active||!canLeave())return;active=b.dataset.tab;dirty=availabilityDirty=false;paint()});
    const loc=state.locums.find(l=>l.id===selected);
    const initials=document.createElement('div');initials.className='locum-toolbar';initials.innerHTML='<label>Locum initials <input id="locumInitials" maxlength="5" autocomplete="off" placeholder="e.g. AB" value="'+safe(loc.initials||'')+'"></label><button type="button" id="saveLocumInitials">Save initials</button>';el('.locum-toolbar').after(initials);
    el('#locumInitials').oninput=e=>{e.target.value=e.target.value.toUpperCase();dirty=true};
    el('#saveLocumInitials').onclick=()=>{if(!availabilityDirty||confirm('Save initials only? Other unsaved availability selections will be discarded.'))saveLocum(loc.id,{})};
    const content=el('#locumContent');
    if(active==='coverage'){content.innerHTML=renderLocumCoverageEditor(state,loc);bindLocumCoverageEditor(loc.id)}
    else if(active==='calls'){content.innerHTML=renderLocumCallEditor(state,loc);bindLocumCallEditor(loc.id)}
    else if(active==='weekends'){content.innerHTML=renderLocumWeekendEditor(state,loc);bindLocumWeekendEditor(loc.id)}
    else content.innerHTML=renderLocumSummaryPage(state,loc);
  }
  async function load(){
    container.innerHTML='<section class="panel locum-shell"><h2>Locum availability</h2><p role="status">Loading availability…</p></section>';
    try{
      const res=await prhFetch('/locum-state',{cache:'no-store',signal:AbortSignal.timeout(20000)});
      if(!container.isConnected)return;
      if(res.status===401||res.status===403){onUnauthorized();return}
      if(!res.ok)throw Error();
      const [row]=await res.json();
      if(!row?.updated_at||!Array.isArray(row.state?.locums)||!Array.isArray(row.state?.physicians))throw Error();
      state=row.state;version=row.updated_at;dirty=availabilityDirty=false;paint();
    }catch{
      if(!container.isConnected)return;
      container.innerHTML='<section class="panel locum-shell"><h2>Locum availability</h2><p class="warn" role="alert">Could not load availability.</p><button type="button" id="retryLocum">Try again</button></section>';
      el('#retryLocum').onclick=load;
    }
  }
  async function saveLocum(id,patch){
    if(busy||!state)return;
    const index=state.locums.findIndex(l=>l.id===id);if(index<0)return;
    const newInitials=(el('#locumInitials')?.value||'').trim().toUpperCase();
    if(!/^[A-Z]{2,5}$/.test(newInitials)&&newInitials!==''){message('Enter 2–5 letters for initials.',true);return}
    if(newInitials&&state.locums.some(l=>l.id!==id&&l.initials===newInitials)){message('Those initials are already in use.',true);return}
    const old=state.locums[index];
    if(old.initials&&newInitials!==old.initials&&!confirm('Existing future availability and draft assignments for this slot retain their dates. Published schedules keep the original initials. Continue?'))return;
    const next={...old,...patch,initials:newInitials};
    const payload=Object.fromEntries(keys.map(k=>[k,next[k]]));
    busy=true;onBusy(true);message('Saving availability…');
    const controls=els('button,select,input').filter(c=>!c.disabled);controls.forEach(c=>c.disabled=true);
    try{
      const res=await prhFetch('/locum-state',{method:'POST',headers:{'Content-Type':'application/json','X-PRH-Request':'submit'},body:JSON.stringify({locums:[payload],version}),signal:AbortSignal.timeout(30000)});
      if(!container.isConnected)return;
      if(res.status===401||res.status===403){message('Session expired. Copy your selections before signing in again.',true);return}
      if(res.status===400){message('Invalid or duplicate initials or availability. Check your selection.',true);return}
      if(res.status===409){message('Availability changed elsewhere. Your edits are still here. Leave and reopen Locum to reload before saving again.',true);return}
      if(!res.ok)throw Error();
      const rows=await res.json();if(rows.length!==1||!rows[0].updated_at)throw Error();
      version=rows[0].updated_at;state.locums[index]=next;dirty=availabilityDirty=false;paint();message('Locum availability saved.');
    }catch{message('Save not confirmed. Your edits are still here. Reopen Locum to check before retrying.',true)}
    finally{busy=false;onBusy(false);controls.forEach(c=>c.disabled=false)}
  }
  function getUpcomingWeeks(state){ return dateEngine.getWeeks(state.settings.scheduleStart || dateEngine.iso(new Date()), state.settings.scheduleEnd || dateEngine.iso(dateEngine.addDays(new Date(), 56))); }
  function monthLabel(monthKey){
    const [y,m] = monthKey.split('-').map(Number);
    return new Date(y, m-1, 1).toLocaleDateString(undefined,{month:'long',year:'numeric'});
  }
  function monthKeysBetween(startStr, endStr){
    const start = dateEngine.parseDate(startStr);
    const end = dateEngine.parseDate(endStr);
    const out = [];
    let y = start.getFullYear(), m = start.getMonth();
    while (y < end.getFullYear() || (y === end.getFullYear() && m <= end.getMonth())){
      out.push(`${y}-${String(m+1).padStart(2,'0')}`);
      m += 1;
      if(m > 11){ m = 0; y += 1; }
    }
    return out;
  }
  // Use the same card, controls, calendar grid and tags as Call Requests.
  const locumView={coverage:{mode:'calendar',month:''},calls:{mode:'calendar',month:''},weekends:{mode:'calendar',month:''}};
  const locumPalette={ICU:['#a52947','#ffedf1'],GIM:['#235a89','#e5eefb'],CAR1:['#a52947','#ffedf1'],CAR2:['#a52947','#ffedf1'],OP1:['#415776','#e6eef9'],OP2:['#415776','#e6eef9'],OP3:['#415776','#e6eef9'],Resp:['#115795','#e2f2ff'],Nephro:['#006453','#dbf7ec'],call:['#6736a5','#f1eaff'],weekend:['#995000','#fff1d8'],coverage:['#006453','#dbf7ec']};
  function locumTag(key,label=key){
    const [ink,bg]=locumPalette[key]||['#344459','#eef2f5'];
    return '<span class="rq-tag" style="color:'+ink+';background:'+bg+'">'+safe(label)+'</span>';
  }
  function locumHeader(title,mode,loc){
    return '<section id="rq" class="card locum-rq"><div class="rq-bar"><h2>'+safe(title)+'</h2><div class="rq-group" role="group" aria-label="Availability view"><button type="button" data-loc-view="list" aria-pressed="'+(locumView[mode].mode==='list')+'">List</button><button type="button" data-loc-view="calendar" aria-pressed="'+(locumView[mode].mode==='calendar')+'">Calendar</button></div></div><div class="rq-stats"><span class="locum-count" id="locumSelectionCount"></span>'+(mode==='coverage'?'':'<span class="locum-count">'+safe(loc.generalLocum?'General Locum':'Covering '+(loc.coveringPhysician||'Physician'))+'</span>')+'</div>';
  }
  function locumMonth(monthKey,buildCell){
    const [y,m]=monthKey.split('-').map(Number),first=new Date(y,m-1,1),offset=(first.getDay()+6)%7,count=new Date(y,m,0).getDate();
    return '<div data-loc-month="'+monthKey+'" class="locum-month"><div class="rq-grid">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<b>'+d+'</b>').join('')+'<div></div>'.repeat(offset)+Array.from({length:count},(_,i)=>buildCell(monthKey+'-'+String(i+1).padStart(2,'0'),i+1)).join('')+'</div></div>';
  }
  function locumCalendarNav(){
    return '<div class="rq-bar locum-month-nav"><button type="button" id="locumPrevMonth">‹ Previous</button><strong id="locumMonthLabel"></strong><button type="button" id="locumNextMonth">Next ›</button></div>';
  }
  function bindLocumView(mode,calendarId){
    const view=locumView[mode],strip=el('#'+calendarId),months=[...strip.querySelectorAll('[data-loc-month]')],keys=months.map(m=>m.dataset.locMonth),nav=el('.locum-month-nav');
    if(!keys.includes(view.month))view.month=keys[0];
    function paint(){
      const index=keys.indexOf(view.month);
      months.forEach(m=>m.hidden=m.dataset.locMonth!==view.month);
      el('#locumMonthLabel').textContent=view.month?monthLabel(view.month):'No dates in schedule';
      el('#locumPrevMonth').disabled=index<=0;el('#locumNextMonth').disabled=index<0||index===keys.length-1;
      strip.hidden=nav.hidden=view.mode==='list';
      els('[data-loc-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.locView===view.mode)));
    }
    els('[data-loc-view]').forEach(b=>b.onclick=()=>{view.mode=b.dataset.locView;paint()});
    el('#locumPrevMonth').onclick=()=>{const n=keys.indexOf(view.month);if(n>0){view.month=keys[n-1];paint()}};
    el('#locumNextMonth').onclick=()=>{const n=keys.indexOf(view.month);if(n<keys.length-1){view.month=keys[n+1];paint()}};
    paint();
  }
  function paintLocumCell(button,on,tags){
    button.classList.toggle('locum-selected',on);
    button.setAttribute('aria-pressed',String(on));
    button.querySelector('.locum-tags').innerHTML=on?tags:'';
  }
  function locumDateRows(loc,dates,mode,remove){
    const list=el('#locumDateSelections'),kind=mode==='calls'?'call':'weekend',label=mode==='calls'?'Weekday call':'Weekend call';
    el('#locumSelectionCount').textContent=dates.size+' selected';
    list.innerHTML=dates.size?'<h3>Selected availability</h3><div class="rq-row rq-head"><span>Date</span><span>Locum</span><span>Availability</span><span>Action</span></div>'+[...dates].sort().map(d=>'<div class="rq-row locum-date-row"><span>'+safe(d)+'</span><strong>'+safe(loc.name)+'</strong>'+locumTag(kind,label)+'<button type="button" data-loc-remove="'+safe(d)+'">Remove</button></div>').join(''):'<p class="small">No dates selected.</p>';
    list.querySelectorAll('[data-loc-remove]').forEach(b=>b.onclick=()=>remove(b.dataset.locRemove));
  }
  function renderLocumCoverageEditor(state, loc){
    const weeks = getUpcomingWeeks(state);
    const start = state.settings.scheduleStart || weeks[0]?.weekStart || dateEngine.iso(new Date());
    const end = state.settings.scheduleEnd || weeks[weeks.length-1]?.weekEnd || dateEngine.iso(dateEngine.addDays(new Date(),56));
    const monthKeys = monthKeysBetween(start, end);
    const selectedMap = Object.fromEntries((loc.weeklyCoverage||[]).map(x => [x.weekStart, x.services || []]));
    const weekByDate = {};
    weeks.forEach(w => {
      let cur = dateEngine.parseDate(w.weekStart);
      for(let i=0;i<5;i++){
        weekByDate[dateEngine.iso(cur)] = w.weekStart;
        cur = dateEngine.addDays(cur,1);
      }
    });
    return `${locumHeader('Weekly Service Coverage','coverage',loc)}
      <div class="selector-grid">
        <div><label class="small">Coverage Type</label><select id="locumGeneralType" class="field" style="width:100%"><option value="general" ${loc.generalLocum?'selected':''}>General Locum</option><option value="covering" ${!loc.generalLocum?'selected':''}>Covering for Specific Physician</option></select></div>
        <div ${loc.generalLocum?'class="hidden"':''} id="coveringWrap"><label class="small">Covering Physician</label><select id="coveringPhysician" class="field" style="width:100%">${state.physicians.map(p => `<option value="${p.id}" ${loc.coveringPhysician===p.id?'selected':''}>${safe(p.name)}</option>`).join('')}</select></div>
      </div>
      <div class="detail-box" style="margin-top:12px">Click any weekday in the calendar to select that Monday to Friday service week. Selected weeks appear below so you can choose which services you are covering.</div>
      ${locumCalendarNav()}<div id="locumCoverageCalendar" class="calendar-months">${monthKeys.map(monthKey => locumMonth(monthKey, (dateStr, day) => {
        const weekStart = weekByDate[dateStr];
        const selected = weekStart && selectedMap[weekStart];
        const weekend = [0,6].includes(new Date(dateStr+'T12:00:00').getDay());
        const cls = ['day-cell', weekend ? 'weekend-muted' : '', weekStart ? 'clickable' : 'disabled', selected ? 'range-selected' : ''].join(' ').trim();
        const serviceText = selected ? (selected.length?selected.map(x=>locumTag(x)).join(''):locumTag('coverage','Selected')) : '';
        return `<button type="button" class="${cls}" data-loc-coverage-date="${dateStr}" ${weekStart ? '' : 'disabled'}><strong class="day-num">${day}</strong><span class="locum-tags">${serviceText}</span></button>`;
      })).join('')}</div>
      <div id="locumCoverageSelections" style="margin-top:14px"></div>
      <div class="inline-actions" style="margin-top:14px"><button class="btn primary" id="saveLocumCoverage">Save Coverage</button></div>
    </section>`;
  }
  function bindLocumCoverageEditor(locumId){
    const state = S();
    const weeks = getUpcomingWeeks(state);
    const loc = state.locums.find(l => l.id === locumId);
    const selectedMap = Object.fromEntries((loc.weeklyCoverage||[]).map(x => [x.weekStart, new Set(x.services||[])]));
    const weekByDate = {};
    weeks.forEach(w => {
      let cur = dateEngine.parseDate(w.weekStart);
      for(let i=0;i<5;i++){
        weekByDate[dateEngine.iso(cur)] = w.weekStart;
        cur = dateEngine.addDays(cur,1);
      }
    });
    const typeSel = el('#locumGeneralType'); if(typeSel) typeSel.onchange = () => { el("#coveringWrap").classList.toggle("hidden",typeSel.value==="general"); };
    function paintCells(){
      els('[data-loc-coverage-date]').forEach(b=>{
        const ws=weekByDate[b.dataset.locCoverageDate],set=ws&&selectedMap[ws],on=!!set;
        b.classList.toggle('range-selected',on);
        paintLocumCell(b,on,on&&set.size?[...set].sort().map(k=>locumTag(k)).join(''):locumTag('coverage','Selected'));
      });
      el('#locumSelectionCount').textContent=Object.keys(selectedMap).length+' coverage week'+(Object.keys(selectedMap).length===1?'':'s');
    }
    function redrawSelections(){
      const wrap=el('#locumCoverageSelections');
      const selectedWeeks=Object.keys(selectedMap).sort();
      wrap.innerHTML=selectedWeeks.length?'<h3>Selected coverage weeks</h3><div class="rq-row rq-head"><span>Dates</span><span>Locum</span><span>Services</span><span>Action</span></div>'+selectedWeeks.map(ws=>{
        const end=dateEngine.iso(dateEngine.addDays(dateEngine.parseDate(ws),4));
        return '<div class="rq-row locum-coverage-row"><span>'+safe(ws)+' – '+safe(end)+'</span><strong>'+safe(loc.name)+'</strong><div class="checkbox-grid">'+serviceRows.filter(k=>!['Echo','Weekend'].includes(k)).map(k=>'<label class="check-card"><input type="checkbox" data-week-service="'+safe(ws)+'|'+safe(k)+'" '+(selectedMap[ws].has(k)?'checked':'')+'>'+locumTag(k)+'</label>').join('')+'</div><button type="button" data-loc-remove-week="'+safe(ws)+'">Remove</button></div>';
      }).join(''):'<p class="small">No weeks selected yet.</p>';
      els('[data-week-service]').forEach(cb=>cb.onchange=()=>{
        const [week,service]=cb.dataset.weekService.split('|');
        if(!selectedMap[week])return;
        if(cb.checked)selectedMap[week].add(service);else selectedMap[week].delete(service);
        paintCells();
      });
      els('[data-loc-remove-week]').forEach(b=>b.onclick=()=>{delete selectedMap[b.dataset.locRemoveWeek];redrawSelections();paintCells()});
    }
    els('[data-loc-coverage-date]').forEach(btn=>btn.onclick=()=>{
      const ws=weekByDate[btn.dataset.locCoverageDate];if(!ws)return;
      if(selectedMap[ws])delete selectedMap[ws];else selectedMap[ws]=new Set();
      redrawSelections();paintCells();
    });
    redrawSelections();paintCells();bindLocumView('coverage','locumCoverageCalendar');
    el('#saveLocumCoverage').onclick = () => {
      const current = S();
      const loc2 = {...current.locums.find(l => l.id === locumId)};
      loc2.generalLocum = el('#locumGeneralType').value === 'general';
      loc2.coveringPhysician = loc2.generalLocum ? '' : (el('#coveringPhysician')?.value || '');
      loc2.weeklyCoverage = Object.entries(selectedMap)
        .map(([weekStart, services]) => ({ weekStart, services:[...services].sort() }))
        .filter(x => x.services.length);
      saveLocum(locumId,loc2);
    };
  }
  function renderLocumCallEditor(state, loc){
    const start = state.settings.scheduleStart || dateEngine.iso(new Date());
    const end = state.settings.scheduleEnd || dateEngine.iso(dateEngine.addDays(dateEngine.parseDate(start), 56));
    const monthKeys = monthKeysBetween(start, end);
    const selected = new Set(loc.callDates || []);
    return `${locumHeader('Weekday Call Dates','calls',loc)}<div class="rq-bar"><button class="btn" id="clearCallDates">Clear All</button></div>
      <div class="detail-box">Click weekday dates you are willing to cover. Weekend dates are managed separately.</div>
      ${locumCalendarNav()}<div id="locumCallStrip" class="calendar-months">${monthKeys.map(monthKey => locumMonth(monthKey, (dateStr, day) => {
        const dow = new Date(dateStr+'T12:00:00').getDay();
        const weekday = ![0,6].includes(dow);
        const active = selected.has(dateStr);
        const cls = ['day-cell', weekday ? 'clickable' : 'disabled', active ? 'single-selected' : '', !weekday ? 'weekend-muted' : ''].join(' ').trim();
        return `<button type="button" class="${cls}" data-loc-call="${dateStr}" ${weekday ? '' : 'disabled'}><strong class="day-num">${day}</strong><span class="locum-tags"></span></button>`;
      })).join('')}</div>
      <div id="locumDateSelections"></div><div class="inline-actions" style="margin-top:14px"><button class="btn primary" id="saveLocumCalls">Save Call Dates</button></div>
    </section>`;
  }
  function bindLocumCallEditor(locumId){
    const loc=S().locums.find(l=>l.id===locumId),selection=new Set(loc?.callDates||[]);
    function redraw(){
      els('[data-loc-call]').forEach(btn=>{const d=btn.dataset.locCall,on=!!d&&selection.has(d);btn.classList.toggle('single-selected',on);paintLocumCell(btn,on,locumTag('call','Call'))});
      locumDateRows(loc,selection,'calls',d=>{selection.delete(d);redraw()});
    }
    els('[data-loc-call]').forEach(btn=>btn.onclick=()=>{const d=btn.dataset.locCall;if(!d||btn.disabled)return;if(selection.has(d))selection.delete(d);else selection.add(d);redraw()});
    redraw();bindLocumView('calls','locumCallStrip');
    el('#clearCallDates').onclick=()=>{selection.clear();redraw()};
    el('#saveLocumCalls').onclick=()=>{saveLocum(locumId,{callDates:[...selection].sort()})};
  }
  function renderLocumWeekendEditor(state, loc){
    const start = state.settings.scheduleStart || dateEngine.iso(new Date());
    const end = state.settings.scheduleEnd || dateEngine.iso(dateEngine.addDays(dateEngine.parseDate(start), 56));
    const monthKeys = monthKeysBetween(start, end);
    const selected = new Set(loc.weekendDates || []);
    return `${locumHeader('Weekend Call Dates','weekends',loc)}<div class="rq-bar"><button class="btn" id="clearWeekendDates">Clear All</button></div>
      <div class="detail-box">Click a Saturday or Sunday to select the entire weekend. The stored weekend date is the Saturday start date.</div>
      ${locumCalendarNav()}<div id="locumWeekendStrip" class="calendar-months">${monthKeys.map(monthKey => locumMonth(monthKey, (dateStr, day) => {
        const dt = new Date(dateStr+'T12:00:00');
        const dow = dt.getDay();
        let sat = '';
        if(dow === 6) sat = dateStr;
        else if(dow === 0){
          const prev = dateEngine.addDays(dt,-1);
          sat = dateEngine.iso(prev);
        }
        const weekend = dow === 6 || dow === 0;
        const active = sat && selected.has(sat);
        const cls = ['day-cell', weekend ? 'clickable weekend' : 'disabled', active ? 'range-selected' : '', weekend ? '' : ''].join(' ').trim();
        return `<button type="button" class="${cls}" data-loc-weekend="${sat}" ${weekend ? '' : 'disabled'}><strong class="day-num">${day}</strong><span class="locum-tags"></span></button>`;
      })).join('')}</div>
      <div id="locumDateSelections"></div><div class="inline-actions" style="margin-top:14px"><button class="btn primary" id="saveLocumWeekends">Save Weekend Dates</button></div>
    </section>`;
  }
  function bindLocumWeekendEditor(locumId){
    const loc=S().locums.find(l=>l.id===locumId),selection=new Set(loc?.weekendDates||[]);
    function redraw(){
      els('[data-loc-weekend]').forEach(btn=>{const d=btn.dataset.locWeekend,on=!!d&&selection.has(d);btn.classList.toggle('range-selected',on);paintLocumCell(btn,on,locumTag('weekend','Weekend'))});
      locumDateRows(loc,selection,'weekends',d=>{selection.delete(d);redraw()});
    }
    els('[data-loc-weekend]').forEach(btn=>btn.onclick=()=>{const d=btn.dataset.locWeekend;if(!d||btn.disabled)return;if(selection.has(d))selection.delete(d);else selection.add(d);redraw()});
    redraw();bindLocumView('weekends','locumWeekendStrip');
    el('#clearWeekendDates').onclick=()=>{selection.clear();redraw()};
    el('#saveLocumWeekends').onclick=()=>{saveLocum(locumId,{weekendDates:[...selection].sort()})};
  }
  function renderLocumSummaryPage(state,loc){
    const rows=[...(loc.weeklyCoverage||[]).map(w=>({date:w.weekStart,type:'coverage',label:'Service coverage',services:w.services||[]})),...(loc.callDates||[]).map(date=>({date,type:'call',label:'Weekday call',services:[]})),...(loc.weekendDates||[]).map(date=>({date,type:'weekend',label:'Weekend call',services:[]}))].sort((a,b)=>a.date.localeCompare(b.date)||a.type.localeCompare(b.type));
    let html='<section id="rq" class="card locum-rq"><div class="rq-bar"><h2>Availability Summary</h2></div><div class="rq-stats"><span class="locum-count">'+safe(loc.generalLocum?'General Locum':'Covering '+(loc.coveringPhysician||'Physician'))+'</span><span class="locum-count">'+(loc.weeklyCoverage||[]).length+' coverage week'+((loc.weeklyCoverage||[]).length===1?'':'s')+'</span><span class="locum-count">'+(loc.callDates||[]).length+' weekday call'+((loc.callDates||[]).length===1?'':'s')+'</span><span class="locum-count">'+(loc.weekendDates||[]).length+' weekend'+((loc.weekendDates||[]).length===1?'':'s')+'</span></div>';
    let last='';
    for(const r of rows){
      const month=r.date.slice(0,7);
      if(last!==month){last=month;html+='<h3>'+safe(monthLabel(month))+'</h3><div class="rq-row rq-head"><span>Date</span><span>Locum</span><span>Availability</span><span>Services</span></div>'}
      html+='<div class="rq-row locum-summary-row"><span>'+safe(r.date)+'</span><strong>'+safe(loc.name)+'</strong>'+locumTag(r.type,r.label)+'<div class="locum-tags">'+r.services.map(k=>locumTag(k)).join('')+'</div></div>'
    }
    return html+(rows.length?'':'<p>No availability selected.</p>')+'</section>';
  }


  void load();
  return {canLeave};
}};
