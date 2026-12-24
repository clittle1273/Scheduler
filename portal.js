const desktopLayout=window.matchMedia('(min-width: 960px)')
const installedApp=window.matchMedia('(display-mode: standalone)')
const showWebTools=()=>desktopLayout.matches&&!installedApp.matches&&navigator.standalone!==true
'use strict';
let callLabels={},callCredits={};
const $=q=>document.querySelector(q), view=$('#view'), modal=$('#modal'),doctor=$('#doctor');
const paths={Locum:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M16 11h6',Home:'M3 10L12 3L21 10V21H15V14H9V21H3Z',Schedule:'M3 5H21V21H3ZM3 10H21M8 3V7M16 3V7M8 15H10M14 15H16',Call:'M21 14A9 9 0 0 1 10 3A9 9 0 1 0 21 14Z',Requests:'M7 5H4V22H20V5H17M8 3H16V7H8ZM8 13H16M8 17H13',Fairness:'M4 20V12M12 20V4M20 20V8',sun:'M12 7a5 5 0 1 0 .01 0M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5',next:'M9 5L16 12L9 19',prev:'M15 5L8 12L15 19',export:'M12 2V15M7 10L12 15L17 10M4 15V21H20V15',service:'M10 3H14V10H21V14H14V21H10V14H3V10H10Z',plus:'M12 4V20M4 12H20'};
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
const tabs=['Home','Schedule','Call','Requests','Fairness','Locum'];let pid='';
let canManage=false,email='',locked=false,signing=false,locumPanel=null
const postLogin=(path,body)=>prhFetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-PRH-Request':'submit'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)})
function login(step=false,msg='',remember=false){
 locked=true;canManage=false;resetFairnessCredit();rq.lastPid='';mobileRq.lastPid='';rev++;pid='';ready=false;notice='';historyRows=[];weeks=[];months=[];dates=[];people=[];calls={};callLabels={};callCredits={};tab='Home';checked='';filter='schedule';desktopRequest=null;view.classList.remove('desktop-wide');doctor.textContent=''
 modal.close();modal.innerHTML='';$('footer').hidden=true
 view.innerHTML='<section class="signin"><div class="hero"><div class="eyebrow">PRH Internal Medicine</div><h2>'+(step?'Check your email':'Physician sign-in')+'</h2><p>'+(step?'Enter the numeric code from your latest PRH email.':'Use the email registered for your PRH schedule.')+'</p></div><form id="access" class="panel">'+(step?'<p id="dest"></p><label>Email code<input name="code" type="text" inputmode="numeric" required pattern="[0-9]{6,10}" maxlength="10" autocomplete="one-time-code"></label>':'<label>Email address<input required name="email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false"></label>')+'<label style="display:flex;align-items:center;gap:10px;margin:16px 0 4px;font-weight:600"><input name="remember" type="checkbox" style="width:20px;height:20px;margin:0;flex:none;accent-color:#007366">Remember me for 30 days</label><p class="hint" style="margin:4px 0">Personal devices only. This includes admin access if you have it.</p><p id="problem" role="status" class="warn"></p><button class="primary wide" type="submit">'+(step?'Verify and sign in':'Email me a code')+'</button></form>'+(step?'<button class="link wide" id="back">Change email or request a new code</button>':'')+'</section>'
 const form=$('#access'),problem=$('#problem'),button=form.querySelector('button')
 form.elements.remember.checked=remember
 if(step){$('#dest').textContent=email;$('#back').onclick=()=>{if(!signing)login()}}
 else form.elements.email.value=email
 problem.textContent=msg
 form.onsubmit=async e=>{
  e.preventDefault();if(signing)return;signing=true;button.disabled=true;problem.textContent=step?'Verifying…':'Requesting a code…'
  try{
   if(!step)email=form.elements.email.value.trim().toLowerCase()
   const r=await postLogin(step?'/verify':'/code',step?{email,remember:form.elements.remember.checked,code:form.elements.code.value.trim()}:{email})
   if(!r.ok){problem.textContent=r.status===429?((await r.text())==='email_limit'?'No code was sent. The hourly email limit was reached. Try again in an hour.':'Too many attempts. Wait a few minutes before trying again.'):r.status===401?'Invalid or expired code. Check the latest email.':'Email sign-in unavailable. Please try again later.';return}
   if(!step)return login(true,'',form.elements.remember.checked)
   locked=false;failed=false;render();await sync()
  }catch{problem.textContent='Connection failed. Please try again.'}
  finally{signing=false;button.disabled=false}
 }
}
async function logout(){
 if(saving||locked)return
 const finishing=activeRefresh
 signing=true
 login(false,'Signing out…')
 const signInButton=$('#access button')
 signInButton.disabled=true
 // Finish any cookie refresh before clearing the session.
 if(finishing)await finishing
 try{const r=await postLogin('/logout',{});if(!r.ok)throw Error();email='';login(false,'Signed out.')}
 catch{login(false,'Sign-out could not be confirmed. Reload and try again before sharing this device.')}
 finally{signing=false}
}

let historyRows=[],notice='',saving=false,rev=0; const types=['Vacation','No call','No ICU week','No GIM week','Weekends off','Nephro week request','Resp week request'];
let weeks=[],calls={},people=[],dates=[],months=[],ready=false,failed=false,checked='',wi=0,mi=0,tab='Home',filter='schedule';
let periods=[];
let fairnessCredit=null,fairnessCreditError=false,fairnessCreditPending=null,fairnessCreditEpoch=0;
function resetFairnessCredit(){fairnessCredit=null;fairnessCreditError=false;fairnessCreditPending=null;fairnessCreditEpoch++}
function loadFairnessCredit(){
 if(fairnessCreditPending||fairnessCreditError||locked||tab!=='Fairness')return;
 const epoch=fairnessCreditEpoch,profile=pid;
 fairnessCreditPending=(async()=>{
  try{
   const r=await prhFetch('/locum-state',{cache:'no-store',signal:AbortSignal.timeout(18000)});
   if(epoch!==fairnessCreditEpoch||locked||pid!==profile)return;
   if(r.status===401){login();return}if(!r.ok)throw Error();
   const [row]=await r.json(),state=row?.state;
   if(epoch!==fairnessCreditEpoch||locked||pid!==profile)return;
   if(!Array.isArray(state?.physicians)||!Array.isArray(state?.locums))throw Error();
   const physicians=state.physicians.map(p=>p.id).filter(id=>typeof id==='string'&&id);
   const valid=new Set(physicians);
   const locums=new Map(state.locums.map(l=>[l.id,!l.generalLocum&&valid.has(l.coveringPhysician)?l.coveringPhysician:null]));
   fairnessCredit={physicians:[...valid].sort(),locums};
  }catch{if(epoch===fairnessCreditEpoch)fairnessCreditError=true}
  finally{if(epoch===fairnessCreditEpoch){fairnessCreditPending=null;if(!locked&&tab==='Fairness')render()}}
 })();
}
let activeRefresh=null
function sync(){
 if(locked||saving)return
 if(activeRefresh)return activeRefresh
 activeRefresh=loadPublished().finally(()=>{activeRefresh=null})
 return activeRefresh
}
async function loadPublished(){
 const before=rev;
 try{
 const r=await prhFetch('/published',{cache:'no-store',signal:AbortSignal.timeout(18000)});
 if(before!==rev||locked)return;
 if(r.status===401)return login();if(!r.ok)throw Error();
 const data=await r.json(),wk=weeks[wi]?.start,mo=months[mi];
 if(!Array.isArray(data.weeks)||!data.calls)throw Error();
 if(before!==rev)return;if(pid&&pid!==data.pid){location.reload();return}pid=data.pid;canManage=data.admin===true;doctor.textContent=pid;$('footer').hidden=false;historyRows=data.requests;({weeks,calls,people}=data);callLabels=data.callLabels||{};callCredits=data.callCredits||{};dates=Object.keys(calls).sort();months=[...new Set(dates.map(d=>d.slice(0,7)))];
 wi=weeks.some(w=>w.start===wk)?weeks.findIndex(w=>w.start===wk):currentWeek();
 mi=months.includes(mo)?months.indexOf(mo):currentMonth();
 periods=data.periods||[];
 if(tab==='Fairness')resetFairnessCredit();
 if(location.hash==='#admin'||location.hash==='#locum'){
   const target=location.hash.slice(1);
   history.replaceState(null,'',location.pathname);
   if(target==='locum'&&showWebTools())tab='Locum';else if(target==='admin'&&canManage&&showWebTools()){location.replace('./admin.html?v=2');return}
 }
 if(location.hash==='#access')history.replaceState(null,'',location.pathname+location.search);
 if(['Fairness','Locum'].includes(tab)&&!showWebTools())tab='Home';
 checked=new Date().toLocaleString('en-CA',{timeZone:'America/Vancouver',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
 ready=true;failed=false;
 }catch{if(before===rev)failed=true}finally{if(before===rev&&!locked)render()}
}
const date=d=>new Date(d+'T12:00:00Z'),add=(d,n)=>new Date(+date(d)+86400000*n).toISOString().slice(0,10),fmt=(d,options)=>date(d).toLocaleDateString('en-US',{...options,timeZone:'UTC'}),short=d=>fmt(d,{month:'short',day:'numeric'}),day=d=>date(d).getUTCDay(),month=d=>fmt(d,{month:'long',year:'numeric'}),span=(a,b)=>a===b?short(a):short(a)+' – '+short(b);
const localDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Vancouver'}).format(new Date());
let today=localDay();
const currentWeek=()=>Math.max(0,weeks.findLastIndex(w=>w.start<=today));
const currentMonth=()=>Math.max(0,months.findLastIndex(m=>m<=today.slice(0,7)));
function navigation(){ $('nav').innerHTML=(showWebTools()?tabs:tabs.filter(t=>!['Locum','Fairness'].includes(t))).map(t=>'<button data-tab="'+t+'">'+icon(t)+(t==='Requests'?'Call Requests':t==='Home'?'My schedule':t==='Schedule'?'Team':t)+'</button>').join('');}
$('nav').onclick=e=>{const b=e.target.closest('button');if(b){if(saving)return;if(tab==='Locum'&&b.dataset.tab!=='Locum'&&locumPanel&&!locumPanel.canLeave())return;if(b.dataset.tab==='Fairness'&&tab!=='Fairness')resetFairnessCredit();tab=b.dataset.tab;render();if(tab==='Home'&&$('#personal'))positionCalendar($('#personal'));window.scrollTo(0,0)}};
const names={OP1:'Outpatients 1',OP2:'Outpatients 2',OP3:'Outpatients 3',CAR1:'Cardiology 1',CAR2:'Cardiology 2',Resp:'Respirology',Nephro:'Nephrology'};
function events(p){
 const out=[];
 for(const w of weeks){
 for(const [k,v] of Object.entries(w.service))if(v===p)out.push({a:w.start,b:add(w.start,4),title:names[k]||k,type:'service'});
 if(w.weekend===p)out.push({a:add(w.start,5),b:add(w.start,6),title:'Weekend call',type:'sun'});
 }
 for(const d of dates)if(calls[d]===p&&day(d)>0&&day(d)<6)out.push({a:d,b:d,title:'Night call',type:'moon'});
 return out.sort((x,y)=>x.a.localeCompare(y.a));
}
function dutyIcon(label){
 const code=({'Outpatients 1':'OP1','Outpatients 2':'OP2','Outpatients 3':'OP3','Cardiology 1':'CAR1','Cardiology 2':'CAR2',Nephrology:'Nephro',Respirology:'Resp',Weekend:'Call','Night call':'Call','Weekend call':'Call',call:'Call',weekend:'Call'})[label]||label;
 const shapes={
 ICU:'M2 4v16m20 0v-9M2 16h20M2 13h20M11 13V8h7a4 4 0 0 1 4 4M8.5 9a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0',
 GIM:'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
 OP:'M6 3H3v5a5 5 0 0 0 10 0V3h-3M6 2v2m4-2v2M8 13v2.5a5.5 5.5 0 0 0 11 0V12m2.5-2.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
 Nephro:'M9.5 9C12 5 8 2 5 4 1 6 1 16 5 17c3 1 5-2 4-5-1-1-1-2 .5-3Zm5 0C12 5 16 2 19 4c4 2 4 12 0 13-3 1-5-2-4-5 1-1 1-2-.5-3ZM8 10q3 0 3 4v7m5-11q-3 0-3 4v7',
 Resp:'M12 2v7m0 0-5 5m5-5 5 5M9 7C6 4 1 15 2 20q1 2 6-1 2-1 2-4V8Zm6 0c3-3 8 8 7 13q-1 2-6-1-2-1-2-4V8Z',
 Call:'M21 14A9 9 0 0 1 10 3A9 9 0 1 0 21 14Z',
 Echo:'M2 12h5l3-8 4 16 3-8h5'
 };
 const heart=code==='CAR1'||code==='CAR2';
 const path=heart?'M12 21 3.6 12C-1 6 6 0 12 6 18 0 25 6 20.4 12Z':shapes[/^OP[123]$/.test(code)?'OP':code];
 if(!path)return '';
 const digit=code==='CAR1'?'M10.5 10 12 9v6':'M10 10a2 2 0 1 1 3.5 1.4L10 15h4';
 return '<svg class="duty-icon" aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" style="vertical-align:middle;flex:none" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/>'+(heart?'<path stroke-width="1.6" d="'+digit+'"/>':'')+'</svg>';
}
const symbol=label=>'<span class="icon '+(/call$/i.test(label)?'moon':/^(CAR|Cardiology)/.test(label)?'cardiac':'')+'">'+dutyIcon(label)+'</span>';
const title=(name,extra='')=>'<div class="between head"><h1>'+name+'</h1>'+extra+'</div>';
function row(e){
 const multi=e.a!==e.b, same=e.a.slice(0,7)===e.b.slice(0,7), weekday=d=>fmt(d,{weekday:'short'});
 return '<div class="item"><div class="date"><small>'+fmt(e.a,{month:'short'})+'</small><b>'+Number(e.a.slice(-2))+'</b></div>'+symbol(e.title)+'<div><h3>'+e.title+'</h3><small>'+(multi?weekday(e.a)+' – '+weekday(e.b)+' · '+span(e.a,e.b):fmt(e.a,{weekday:'long'}))+'</small></div></div>'
}
function coverage(d){
 const week=weeks.find(w=>w.start<=d&&add(w.start,6)>=d);
 if(!week)return '<p class="hint">No published coverage for today.</p>';
 const weekend=day(d)===0||day(d)===6;
 const roles=weekend?[['Weekend call',week.weekend||calls[d]]]:
 [['ICU',week.service.ICU],['GIM',week.service.GIM],['Cardiology 1',week.service.CAR1],['Cardiology 2',week.service.CAR2],['Nephrology',week.service.Nephro],['Respirology',week.service.Resp],...['OP1','OP2','OP3','Echo'].filter(k=>k in week.service).map(k=>[names[k]||k,week.service[k]]),['Night call',calls[d]]];
 return '<section class="roster panel"><h2>Who’s on today?</h2><dl>'+roles.map(([role,id])=>'<div><dt>'+dutyIcon(role)+role+'</dt><dd class="'+(id===pid?'mine':'')+'">'+safe((role==='Night call'?callLabels[d]:role==='Weekend call'?week.weekendLabel:week.labels?.[Object.keys(names).find(k=>names[k]===role)||role])||id||'Unfilled')+'</dd></div>').join('')+'</dl></section>';
}
const monthStart=m=>m+'-01'
const column=d=>(day(d)+6)%7
function personalMonth(m,items){
 const start=monthStart(m),end=add(start,new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).getUTCDate()-1)
 const label=month(start)
 let rows=''
 for(let monday=add(start,-column(start));monday<=end;monday=add(monday,7)){
  const sunday=add(monday,6),left=monday<start?start:monday,right=sunday>end?end:sunday
  const relevant=items.filter(e=>e.a<=right&&e.b>=left)
  let cells='',bands='',lane=2
  for(let i=0;i<7;i++){
   const d=add(monday,i)
   if(d<start||d>end)continue
   const published=Object.hasOwn(calls,d)
   cells+='<div class="pc-date'+(!published?' pc-unpublished':'')+(i>4?' pc-end':'')+'" style="grid-column:'+(i+1)+';grid-row:1/-1"><time datetime="'+d+'" '+(d===today?'aria-current="date"':'')+' aria-label="'+fmt(d,{weekday:'long',month:'long',day:'numeric'})+(published?'':', outside published schedule')+'">'+Number(d.slice(-2))+'</time></div>'
  }
  for(const e of relevant.filter(e=>e.type==='service'))bands+=band(e,lane++)
  for(const e of relevant.filter(e=>e.type!=='service'))bands+=band(e,e.type==='moon'?lane:2)
  function band(e,r){
   const a=e.a<left?left:e.a,b=e.b>right?right:e.b,n=column(b)-column(a)+1
   const kind=e.type==='service'?'service':e.type==='moon'?'night':'weekend'
   const code=Object.keys(names).find(k=>names[k]===e.title)||e.title
   let text=e.title
   if(kind==='night')text='Call'
   else if(kind==='weekend')text=n===1?'Call':'Weekend'
   else if(n<=2)text=code==='Nephro'&&n===1?'Neph':code
   const desc=e.title+', '+span(e.a,e.b)
   return '<button type="button" class="pc-band pc-'+kind+' pc-n'+n+'" data-event="'+e.idx+'" aria-label="'+desc+'" title="'+desc+'" style="grid-column:'+(column(a)+1)+' / span '+n+';grid-row:'+r+'">'+dutyIcon(e.title)+'<span>'+text+'</span></button>'
  }
  const last=Math.max(lane-1,relevant.some(e=>e.type==='moon')?lane:1,relevant.some(e=>e.type==='sun')?2:1)
  rows+='<div class="pc-week" style="grid-template-rows:32px '+('30px '.repeat(last-1))+'minmax(4px,1fr)">'+cells+bands+'</div>'
 }
 const noDuty=!items.length?'<p class="pc-empty">No assignments on published dates</p>':''
 return '<section class="pc-month" data-month="'+m+'" aria-label="'+label+'"><div class="pc-heading"><h2>'+label+'</h2><div class="pc-days">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<span>'+d+'</span>').join('')+'</div></div>'+rows+noDuty+'</section>'
}
function home(){
 const mine=events(pid).map((e,idx)=>({...e,idx}))
 const byMonth=new Map(months.map(m=>[m,[]]))
 for(const e of mine){
  const a=e.a.slice(0,7),b=e.b.slice(0,7)
  byMonth.get(a)?.push(e)
  if(a!==b)byMonth.get(b)?.push(e)
 }
 return '<div class="pc-top"><h1>My schedule</h1><button id="pc-now">Today</button><button class="link" id="export">'+icon('export')+'Calendar</button></div>'+
 '<div class="pc-key"><span>Service</span><span>Night call</span><span>Weekend call</span></div>'+
 '<div class="pc-scroll" id="personal" role="region" aria-label="My published assignments by month" tabindex="0">'+months.map(m=>personalMonth(m,byMonth.get(m))).join('')+'</div>'
}
function positionCalendar(scroll,anchor){
 const m=anchor||months[currentMonth()]
 const page=scroll.querySelector('[data-month="'+m+'"]')
 if(page)scroll.scrollTop=page.offsetTop
 if(!anchor){
  const now=scroll.querySelector('[aria-current=date]')
  if(now&&now.getBoundingClientRect().bottom>scroll.getBoundingClientRect().bottom-55)
   scroll.scrollTop+=now.getBoundingClientRect().top-scroll.getBoundingClientRect().top-scroll.clientHeight/2
 }
}
function eventInfo(index){
 const e=events(pid)[index]
 if(!e)return
 const full=d=>fmt(d,{weekday:'short',month:'short',day:'numeric',year:'numeric'})
 modal.innerHTML='<h2>'+dutyIcon(e.title)+' '+e.title+'</h2><p style="margin:14px 0">'+full(e.a)+(e.a===e.b?'':' – '+full(e.b))+'</p><button class="primary wide" id="dismissDuty">Done</button>'
 $('#dismissDuty').onclick=()=>modal.close()
 modal.showModal()
}
function pager(i,len,label){return '<div class="pager"><button aria-label="Previous" id="prev" '+(i===0?'disabled':'')+'>'+icon('prev')+'</button><h2>'+label+'</h2><button aria-label="Next" id="next" '+(i===len-1?'disabled':'')+'>'+icon('next')+'</button></div>'}
function schedule(){
 const w=weeks[wi];
 return coverage(today)+title('Department','<button class="link" id="now">This week</button>')+pager(wi,weeks.length,span(w.start,add(w.start,6)))+
 '<div class="panel">'+Object.entries({...w.service,'Weekend call':w.weekend}).map(([k,v])=>'<div class="item">'+symbol(k)+'<strong>'+(names[k]||k)+'</strong><span class="end tag '+(v===pid?'mine':'')+'">'+(v===pid?'You · ':'')+safe((k==='Weekend call'?w.weekendLabel:w.labels?.[k])||v||'Unfilled')+'</span></div>').join('')+'</div>'
}
function calendar(){
 const start=months[mi]+'-01',last=new Date(Date.UTC(+start.slice(0,4),+start.slice(5,7),0)).getUTCDate();
 return title('Night call','<button class="link" id="now">This month</button>')+pager(mi,months.length,month(start))+'<div class="grid">'+
 'Mon Tue Wed Thu Fri Sat Sun'.split(' ').map(d=>'<strong>'+d+'</strong>').join('')+'<i></i>'.repeat((day(start)+6)%7)+
 Array.from({length:last},(_,i)=>{const d=add(start,i);return '<div class="'+(calls[d]===pid?'mine':day(d)%6===0?'wk':'')+(d===today?' today':'')+'">'+(i+1)+'<b>'+safe(callLabels[d]??calls[d]??'–')+'</b></div>'}).join('')+'</div><p class="hint">Teal marks your calls. A dash is outside published dates.</p><div class="panel">'+events(pid).filter(e=>e.type!=='service'&&e.b>=start&&e.a<=add(start,last-1)).map(row).join('')+'</div>'
}
function fairness(){
 if(!fairnessCredit){
  if(!fairnessCreditError)loadFairnessCredit();
  return title('Fairness')+(fairnessCreditError?'<p class="warn" role="alert">Could not load locum credits. Refresh schedule to retry.</p>':'<p role="status">Loading fairness totals…</p>');
 }
 const credit=owner=>fairnessCredit.locums.has(owner)?fairnessCredit.locums.get(owner):owner;
 const yr=localDay().slice(0,4),anchor=weeks[wi]?.start||localDay();
 const active=periods.find(a=>a.start<=anchor&&a.end>=anchor)||periods.find(a=>a.start>=anchor)||periods.at(-1)||{start:dates[0],end:dates.at(-1)};
 const range=filter==='year'?{start:yr+'-01-01',end:yr+'-12-31'}:active;
 const within=d=>d>=range.start&&d<=range.end;
 const services=['ICU','GIM','CAR1','CAR2','OP1','OP2','OP3','Resp','Nephro'];
 const serviceRows=weeks.filter(w=>within(w.start));
 const weekdayDates=dates.filter(d=>within(d)&&day(d)>0&&day(d)<6);
 const weekendWeeks=weeks.filter(w=>within(add(w.start,5)));
 return title('Fairness')+'<div class="fair-choice" role="group" aria-label="Fairness period"><button data-period="schedule" aria-pressed="'+(filter==='schedule')+'">This schedule</button><button data-period="year" aria-pressed="'+(filter==='year')+'">This year</button></div><p id="periodDates">'+range.start+' – '+range.end+'</p><div class="panel fair-table-wrap"><table class="fair-table"><thead><tr><th scope="col">Physician</th>'+services.map(k=>'<th scope="col" class="svc-'+k+'">'+k+'</th>').join('')+'<th scope="col">Weekday call</th><th scope="col" title="Included in weekday call">Fridays</th><th scope="col">Weekend call</th></tr></thead><tbody>'+fairnessCredit.physicians.map(p=>{
 const nights=weekdayDates.filter(d=>(Object.hasOwn(callCredits,d)?callCredits[d]:credit(calls[d]))===p);
 return '<tr class="'+(p===pid?'mine':'')+'"><th scope="row">'+safe(p)+'</th>'+services.map(k=>'<td>'+serviceRows.filter(w=>(Object.hasOwn(w.credits||{},k)?w.credits[k]:credit(w.service[k]))===p).length+'</td>').join('')+'<td>'+nights.length+'</td><td>'+nights.filter(d=>day(d)===5).length+'</td><td>'+weekendWeeks.filter(w=>(Object.hasOwn(w,'weekendCredit')?w.weekendCredit:credit(w.weekend))===p).length+'</td></tr>'
 }).join('')+'</tbody></table></div><p class="hint">Published assignments only. Weekday calls include Fridays. Weekends count once, on Saturday. Each service week counts on its start date. Includes locum assignments credited to the physician being covered. General locum assignments and drafts are excluded.</p>'
}
function download(){
 const compact=d=>d.replaceAll('-',''),stamp=new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//PRH//Pilot//EN'];
 for(const e of events(pid))lines.push('BEGIN:VEVENT','UID:pilot-'+pid+'-'+compact(e.a)+'-'+e.title.replaceAll(' ','')+'@prh.invalid','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+compact(e.a),'DTEND;VALUE=DATE:'+compact(add(e.b,1)),'SUMMARY:PRH '+e.title,'TRANSP:TRANSPARENT','END:VEVENT');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([[...lines,'END:VCALENDAR',''].join('\r\n')],{type:'text/calendar;charset=utf-8'}));a.download='PRH-'+pid+'.ics';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);modal.close()
}


function records(){return historyRows}
const el=$,els=q=>Array.from(document.querySelectorAll(q)),safe=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const allRequestTypes=()=>['vacation','no_call','no_icu_week','no_gim_week','weekends_off','nephro_week_request','resp_week_request']
function S(){
 return {requests:historyRows.map(r=>({id:r.id,startDate:r.a,endDate:r.b,type:allRequestTypes()[r.type],personId:pid,status:r.status.toLowerCase()})),publishedWeeks:weeks.map(w=>({weekStart:w.start,services:w.service,weekendOwner:w.weekend})),publishedNightManual:dates.map(d=>({date:d,owner:calls[d]}))}
}
  const rq = {scope:'Upcoming', person:'', type:'', flag:'', calendar:false, month:'', day:''};
  const mobileRq={lastPid:'',month:'',day:''};
  const rqTypes = {
    vacation:['Vacation','#a52947','#ffedf1','Away'],
    no_call:['No call','#6736a5','#f1eaff','No call'],
    no_night_call:['No night call','#6736a5','#f1eaff','No night'],
    weekends_off:['Weekends off','#415776','#e6eef9','Wknd off'],
    no_icu_week:['No ICU','#995000','#fff1d8','No ICU'],
    no_gim_week:['No GIM','#8f451e','#fce9de','No GIM'],
    nephro_week_request:['Nephrology','#006453','#dbf7ec','Neph'],
    resp_week_request:['Respirology','#115795','#e2f2ff','Resp']
  };
  function rqShift(d,n){
    return new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
  }
  function rqDate(d,month=false){
    return new Date(d+'T12:00Z').toLocaleDateString('en-US',month?{month:'long',year:'numeric',timeZone:'UTC'}:{month:'short',day:'numeric',timeZone:'UTC'});
  }
  function rqConflicts(state,rows){
    const published = state.publishedArchives?.length ? state.publishedArchives :
      [{weeks:state.publishedWeeks,nightAssignments:state.publishedNightManual}];
    const vacations=rows.filter(r=>r.type==='vacation'&&r.status!=='denied');
    for(const r of rows){
      r.away=[]; r.clashes=[];
      if(r.status==='denied')continue;
      const hits=(a,b=a)=>a<=r.b&&b>=r.a;
      if(r.type==='vacation')for(const v of vacations){
        if(v.personId!==r.personId&&hits(v.a,v.b)){
          const from=v.a>r.a?v.a:r.a,to=v.b<r.b?v.b:r.b;
          r.away.push(v.personId+' · '+rqDate(from)+(from===to?'':' – '+rqDate(to)));
        }
      }
      const call=['no_call','no_night_call','vacation'].includes(r.type);
      for(const archive of published){
        for(const w of archive.weeks||[]){
          if(!w.weekStart)continue;
          const sat=w.weekendStart||rqShift(w.weekStart,5);
          if((call||r.type==='weekends_off')&&w.weekendOwner===r.personId&&hits(sat,w.weekendEnd||rqShift(sat,1)))
            r.clashes.push('Weekend · '+rqDate(sat)+' – '+rqDate(w.weekendEnd||rqShift(sat,1)));
          if(!hits(w.weekStart,w.weekEnd||rqShift(w.weekStart,4)))continue;
          for(const [k,id] of Object.entries(w.services||{})){
            if(id===r.personId&&(r.type==='vacation'||r.type==='no_'+k.toLowerCase()+'_week'))
              r.clashes.push(k+' · '+rqDate(w.weekStart));
          }
          const want={nephro_week_request:'Nephro',resp_week_request:'Resp'}[r.type];
          if(want&&w.services?.[want]!==r.personId)r.clashes.push(want+' requested · '+rqDate(w.weekStart)+' · '+(w.services?.[want]||'unfilled'));
        }
        for(const n of archive.nightAssignments||[]){
          if(n.owner!==r.personId||!hits(n.date))continue;
          const dow=new Date(n.date).getUTCDay(),weekend=dow===0||dow===6;
          if(weekend&&archive.weeks?.some(w=>w.weekendOwner===n.owner&&n.date>=(w.weekendStart||rqShift(w.weekStart,5))&&n.date<=(w.weekendEnd||rqShift(w.weekStart,6))))continue;
          if(call||weekend&&r.type==='weekends_off')r.clashes.push((weekend?'Weekend':'Night call')+' · '+rqDate(n.date));
        }
      }
    }
  }
  function removeRequestButton(r){
    return r.id&&r.a>localDay()?'<button type="button" class="rq-remove" data-remove-request="'+safe(r.id)+'">Remove request</button>':'';
  }
  async function removeOwnRequest(id){
    if(saving)return;
    const r=records().find(x=>x.id===id);
    if(!r||r.a<=localDay())return;
    if(!confirm('Remove this '+types[r.type]+' request for '+span(r.a,r.b)+'? Published schedules will not change.'))return;
    saving=true;rev++;notice='';
    const buttons=els('#rq button').filter(x=>!x.disabled);buttons.forEach(x=>x.disabled=true);
    try{
      const response=await prhFetch('/cancel-request',{method:'POST',headers:{'Content-Type':'application/json','X-PRH-Request':'submit','X-PRH-Profile':pid},body:JSON.stringify({id:r.id,a:r.a,b:r.b,type:r.type}),signal:AbortSignal.timeout(30000)});
      if(response.status===401)return login(false,'Sign in again to remove your request.');
      if(response.status===409)notice='Request changed or was already removed. Refresh and check before trying again.';
      else if(response.status===400)notice='Only future requests can be removed. Contact an administrator for changes to ongoing or past requests.';
      else if(!response.ok)throw Error();
      else{historyRows=await response.json();notice='Request removed. Published schedules are unchanged.'}
    }catch{notice='Removal not confirmed. Refresh your requests before trying again.'}
    finally{saving=false;buttons.forEach(x=>x.disabled=false);if(!locked){render();if(!showWebTools()&&tab==='Requests')el('#view > [role=status]')?.scrollIntoView({block:'center',behavior:'instant'})}}
  }
  function renderMobileRequests(state,pid){
    const today=localDay();
    if(mobileRq.lastPid!==pid)Object.assign(mobileRq,{lastPid:pid,month:today.slice(0,7),day:''});
    const rows=(state.requests||[]).filter(r=>r.startDate&&r.personId===pid).map(r=>({...r,a:r.startDate,b:r.endDate||r.startDate}));
    rqConflicts(state,rows);
    const first=mobileRq.month+'-01',next=rqShift(first,32).slice(0,7),prev=rqShift(first,-1).slice(0,7);
    const offset=(day(first)+6)%7,count=+rqShift(next+'-01',-1).slice(-2);
    const meta=t=>Object.hasOwn(rqTypes,t)?rqTypes[t]:[t,'#344459','#eef2f5',t];
    const status=r=>r.status==='denied'?'Rejected':r.status==='pending'?'Pending':'Approved';
    const onDay=d=>rows.filter(r=>r.a<=d&&r.b>=d);
    const nav=(m,label,aria)=>'<button type="button" data-mobile-month="'+m+'" aria-label="'+aria+'">'+label+'</button>';
    let html='<section id="rq" class="card mobile-request-calendar"><div class="rq-bar"><h2>My requests</h2></div><div class="rq-bar mobile-rq-month">'+nav(prev,'‹','Previous month')+'<strong>'+rqDate(first,true)+'</strong>'+nav(next,'›','Next month')+'</div><div class="rq-grid">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<b>'+d+'</b>').join('')+'<div></div>'.repeat(offset);
    for(let i=0;i<count;i++){
      const d=rqShift(first,i),items=onDay(d);
      const labels=items.map(r=>meta(r.type)[0]+' '+status(r)).join(', ');
      html+='<button type="button" data-mobile-day="'+d+'" aria-label="'+safe(fmt(d,{weekday:'long',month:'long',day:'numeric',year:'numeric'})+(labels?', '+labels:''))+'" aria-pressed="'+(mobileRq.day===d)+'" '+(d===today?'aria-current="date"':'')+'><strong>'+(i+1)+'</strong>'+items.map(r=>{
        const [label,ink,bg,short]=meta(r.type),denied=r.status==='denied';
        return '<span class="rq-tag '+(denied?'mobile-rq-denied':'')+'" style="color:'+ink+';background:'+bg+'">'+safe(short)+(denied?' ×':r.status==='pending'?' …':'')+'</span>'
      }).join('')+'</button>';
    }
    html+='</div>';
    if(mobileRq.day){
      const items=onDay(mobileRq.day);
      html+='<div class="mobile-rq-detail" aria-live="polite" tabindex="-1"><h3>'+safe(fmt(mobileRq.day,{weekday:'long',month:'long',day:'numeric'}))+'</h3>'+ (items.length?items.map(r=>{
        const [label,ink,bg]=meta(r.type);
        return '<div class="mobile-rq-item"><div class="between"><span class="rq-tag" style="color:'+ink+';background:'+bg+'">'+safe(label)+'</span><strong class="'+(r.status==='denied'?'warn':'')+'">'+status(r)+'</strong></div><small>'+safe(rqDate(r.a)+(r.a===r.b?'':' – '+rqDate(r.b)))+'</small>'+(r.clashes.length?'<small class="rq-alert">Published conflict · '+safe(r.clashes.join(' • '))+'</small>':'')+removeRequestButton(r)+'</div>'
      }).join(''):'<p class="hint">No requests on this date.</p>')+'</div>';
    }else html+='<p class="hint">Tap a marked date to view or remove its request.</p>';
    return html+'</section>';
  }
  function renderPersonalRequests(state,pid){
    if(!showWebTools())return renderMobileRequests(state,pid);
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Vancouver'}).format(new Date());
    const archive=periods.find(a=>a.start<=(weeks[wi]?.start||today)&&a.end>=(weeks[wi]?.start||today))||periods.at(-1);
    const start=archive?.start,end=archive?.end;
    if(rq.lastPid!==pid)Object.assign(rq,{lastPid:pid,type:'',flag:'',month:'',day:'',scope:'Upcoming'});
    const all=(state.requests||[]).filter(r=>r.startDate&&r.personId===pid).map(r=>({...r,a:r.startDate,b:r.endDate||r.startDate}));
    rqConflicts(state,all);
    const period=rq.scope==='Schedule period', past=rq.scope==='Past';
    const inScope=all.filter(r=>period?start&&end&&r.a<=end&&r.b>=start:past?r.b<today:r.b>=today);
    const base=inScope.filter(r=>(!rq.person||r.personId===rq.person)&&(!rq.type||r.type===rq.type));
    const rows=base.filter(r=>!rq.flag||r[rq.flag].length).sort((a,b)=>(past?-1:1)*a.a.localeCompare(b.a)||a.personId.localeCompare(b.personId));
    const meta=t=>Object.hasOwn(rqTypes,t)?rqTypes[t]:[t,'#344459','#eef2f5',t];
    const pill=(r,mini=false)=>{
      const [label,ink,bg,short]=meta(r.type);
      return `<span class="rq-tag" style="color:${ink};background:${bg}">${mini?safe(r.personId)+' · '+safe(short):safe(label)}</span>`;
    };
    const button=(k,v,title,active=false)=>`<button type="button" data-rq="${k}" data-value="${safe(v)}" aria-pressed="${active}">${safe(title)}</button>`;
    const select=(k,label,values)=>`<select data-filter="${k}" aria-label="${label}"><option value="">${label}</option>${values.map(v=>`<option value="${safe(v)}" ${v===rq[k]?'selected':''}>${safe(k==='type'?meta(v)[0]:v)}</option>`).join('')}</select>`;
    const types=[...new Set([...allRequestTypes(),...all.map(r=>r.type)])];
    let html=`<section id="rq" class="card"><div class="rq-bar"><h2>Requests · ${safe(pid)}</h2><div class="rq-group">${button('view','list','List',!rq.calendar)}${button('view','calendar','Calendar',rq.calendar)}</div></div>
    <div class="rq-bar"><div class="rq-group">${['Upcoming','Schedule period','Past'].map(v=>button('scope',v,v,rq.scope===v)).join('')}</div>
    <div class="rq-filters">${select('type','All request types',types)}</div></div>
    ${period?'<p>'+ (start&&end?safe(start)+' – '+safe(end):'No published schedule available.')+'</p>':''}
    <div class="rq-stats">${button('flag','',base.length+' '+(period?'in period':rq.scope.toLowerCase()),!rq.flag)}${button('flag','clashes',base.filter(r=>r.clashes.length).length+' published conflicts',rq.flag==='clashes')}</div>`;
    let shown=rows;
    if(rq.calendar){
      if(!rq.month)rq.month=(rows.length?(past?rows[0].b:period&&rows[0].a<start?start:rows[0].a<today&&!period?today:rows[0].a):period&&start?start:today).slice(0,7);
      const first=rq.month+'-01',offset=(new Date(first).getUTCDay()+6)%7;
      const next=rqShift(first,32).slice(0,7),prev=rqShift(first,-1).slice(0,7);
      const count=new Date(rqShift(next+'-01',-1)).getUTCDate();
      html+=`<div class="rq-bar">${button('month',prev,'‹ Previous')}<strong>${rqDate(first,true)}</strong>${button('month',next,'Next ›')}</div><div class="rq-grid">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<b>'+d+'</b>').join('')}`;
      for(let i=0;i<offset;i++)html+='<div></div>';
      for(let i=0;i<count;i++){
        const d=rqShift(first,i),items=rows.filter(r=>r.a<=d&&r.b>=d&&r.status!=='denied');
        html+=`<button data-rq="day" data-value="${d}" aria-pressed="${rq.day===d}"><strong>${i+1}</strong>${items.map(r=>pill(r,true)).join('')}</button>`;
      }
      html+='</div><div class="rq-bar"><small>Calendar shows active requests. Select a day for details.</small>'+ (rq.day?button('day','','Show month'):'')+'</div>';
      shown=rows.filter(r=>rq.day?r.a<=rq.day&&r.b>=rq.day:r.a<next+'-01'&&r.b>=first);
    }
    let group='';
    for(const r of shown){
      const month=r.a.slice(0,7), denied=r.status==='denied';
      if(group!==month){
        group=month;
        html+=`<h3>${rqDate(r.a,true)}</h3><div class="rq-row rq-head"><span>Dates</span><span>Physician</span><span>Request</span><span>Status</span></div>`;
      }
      const dates=rqDate(r.a)+(r.a===r.b?'':' – '+rqDate(r.b)+(r.a.slice(0,4)!==r.b.slice(0,4)?', '+r.b.slice(0,4):''));
      html+=`<div class="rq-row"><span>${dates}</span><strong>${safe(r.personId)}</strong>${pill(r)}<span class="rq-status" style="color:${denied?'#924036':'#126453'}">${denied?'Rejected':r.status==='pending'?'Pending':'Approved'}</span>
      ${r.away.length?'<small>Vacation overlap with '+safe(r.away.join(' • '))+'</small>':''}
      ${r.clashes.length?'<small class="rq-alert">Published conflict · '+safe(r.clashes.join(' • '))+'</small>':''}${removeRequestButton(r)}</div>`;
    }
    return html+(shown.length?'':'<p>No requests match this view.</p>')+'</section>';
  }
  function revealMobileRequest(){
    if(tab!=='Requests'||showWebTools()||!mobileRq.day)return;
    const detail=el('#rq .mobile-rq-detail');
    if(!detail||!detail.querySelector('.mobile-rq-item'))return;
    detail.focus({preventScroll:true});
    detail.scrollIntoView({block:'start',behavior:'instant'});
  }
  function bindPersonalRequests(pid){
    el('#rq').onclick=e=>e.stopPropagation();
    const refresh=()=>{
      el('#rq').outerHTML=renderPersonalRequests(S(),pid);
      bindPersonalRequests(pid);
    };
    els('#rq [data-remove-request]').forEach(x=>x.onclick=()=>removeOwnRequest(x.dataset.removeRequest));
    els('#rq [data-mobile-month]').forEach(x=>x.onclick=()=>{mobileRq.month=x.dataset.mobileMonth;mobileRq.day='';refresh()});
    els('#rq [data-mobile-day]').forEach(x=>x.onclick=()=>{mobileRq.day=mobileRq.day===x.dataset.mobileDay?'':x.dataset.mobileDay;refresh();revealMobileRequest()});
    els('#rq [data-filter]').forEach(x=>x.onchange=()=>{rq[x.dataset.filter]=x.value;rq.day=rq.month='';refresh()});
    els('#rq [data-rq]').forEach(x=>x.onclick=()=>{
      const k=x.dataset.rq,v=x.dataset.value;
      if(k==='view')rq.calendar=v==='calendar';
      else if(k==='day')rq.day=rq.day===v?'':v;
      else {rq[k]=v;rq.day='';if(k!=='month')rq.month='';if(k==='scope')rq.flag=''}
      refresh();
    });
  }

// Web requests retain the original inline month and date-range workflow.
let desktopRequest=null;
const requestHelp=['Time away from all assignments.','Night call only. ICU and GIM service eligibility stays unchanged.','Blocks ICU service for the affected week.','Blocks GIM service for the affected week.','Select a date range containing a weekend.','Request a Nephrology service week. Only the admin can assign it.','Request a Respirology service week. Only the admin can assign it.'];
function requests(){
 const future=add(localDay(),1);
 desktopRequest??={type:0,a:'',b:'',month:future.slice(0,7)};
 return (showWebTools()?'<form class="panel web-request" id="webRequestForm"><h2>Submit Request</h2><div class="web-request-fields"><label>Request Type<select id="webKind">'+types.map((t,i)=>'<option value="'+i+'" '+(desktopRequest.type===i?'selected':'')+'>'+t+'</option>').join('')+'</select></label><label>Selected Start<input type="date" readonly id="webStart"></label><label>Selected End<input type="date" readonly id="webEnd"></label></div><p class="hint" id="webHelp"></p><div class="between"><h2>Choose Dates</h2><div class="web-month-nav"><button type="button" id="webPrev" aria-label="Previous month">‹</button><strong id="webMonth"></strong><button type="button" id="webNext" aria-label="Next month">›</button><button type="button" id="webClear">Clear range</button></div></div><div id="webCalendar" class="web-request-calendar"></div><p class="warn" role="alert"></p><div class="web-save"><button class="primary" type="submit">Save request</button></div></form>':'<div class="panel"><button class="primary wide" id="request">'+icon('plus')+'New call request</button><p class="hint">Tap a marked date to remove a future request. For ongoing or past requests, contact an administrator.</p></div>')+'<p role="status" class="status">'+notice+'</p>'+renderPersonalRequests(S(),pid)
}
function bindDesktopRequest(){
 const form=$('#webRequestForm'), r=desktopRequest, future=add(localDay(),1), kind=$('#webKind');
 form.onclick=e=>e.stopPropagation();
 const weekly=()=>r.type>=5;
 function paint(){
  const first=r.month+'-01',next=add(first,32).slice(0,7)+'-01',last=add(next,-1),offset=(day(first)+6)%7;
  $('#webStart').value=r.a;$('#webEnd').value=r.b||r.a;
  $('#webMonth').textContent=month(first);$('#webPrev').disabled=r.month<=future.slice(0,7)||saving;$('#webNext').disabled=saving;
  $('#webHelp').textContent=requestHelp[r.type]+' '+(weekly()?'Choose a date to select its Monday to Friday week.':'Select a start date, then an end date. Single days are also allowed.')+' Future dates only.';
  $('#webCalendar').innerHTML=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>'<strong>'+x+'</strong>').join('')+'<i></i>'.repeat(offset)+Array.from({length:+last.slice(-2)},(_,i)=>{
   const d=add(first,i),monday=add(d,-((day(d)+6)%7)),selected=r.a&&d>=r.a&&d<=(r.b||r.a);
   return '<button type="button" data-web-date="'+d+'" aria-label="'+fmt(d,{weekday:'long',month:'long',day:'numeric',year:'numeric'})+'" aria-pressed="'+!!selected+'" '+((d<future||weekly()&&monday<future||saving)?'disabled':'')+' class="'+(day(d)%6===0?'web-weekend':'')+'">'+(i+1)+'</button>'
  }).join('');
  form.querySelector('.primary').disabled=!r.a||saving;
 }
 kind.onchange=()=>{r.type=+kind.value;r.a=r.b='';paint()};
 $('#webPrev').onclick=()=>{r.month=add(r.month+'-01',-1).slice(0,7);paint()};
 $('#webNext').onclick=()=>{r.month=add(r.month+'-01',32).slice(0,7);paint()};
 $('#webClear').onclick=()=>{r.a=r.b='';paint()};
 $('#webCalendar').onclick=e=>{
  const d=e.target.closest('[data-web-date]')?.dataset.webDate;if(!d||saving)return;
  if(weekly()){r.a=add(d,-((day(d)+6)%7));r.b=add(r.a,4)}
  else if(!r.a||r.b){r.a=d;r.b=''}else{[r.a,r.b]=[r.a,d].sort()}
  form.querySelector('[role=alert]').textContent='';paint()
 };
 form.onsubmit=async e=>{
  e.preventDefault();
  const fail=m=>form.querySelector('[role=alert]').textContent=m,btn=form.querySelector('.primary');
  await saveRequest(r.a,r.b||r.a,r.type,fail,btn,()=>{desktopRequest=null;render()},form);
  if(form.isConnected)paint();
 };
 paint()
}
async function saveRequest(a,b,type,fail,btn,success,container){
 if(!a||a<=localDay()||b<a)return fail('Choose future dates in order.');
 if(type>=5&&(day(a)!==1||b!==add(a,4)))return fail('Select a full future service week.');
 if(type===4&&day(a)!==0&&add(a,6-day(a))>b)return fail('Include a Saturday or Sunday.');
 if(records().some(r=>r.status!=='Denied'&&r.type===type&&r.a<=b&&r.b>=a))return fail('This overlaps an existing request of the same type.');
 if(saving)return;notice='';saving=true;rev++;
 const controls=[...container.querySelectorAll('button,input,select')].filter(x=>!x.disabled);
 controls.forEach(x=>x.disabled=true);const label=btn.textContent;btn.textContent='Submitting…';
 modal.oncancel=e=>e.preventDefault();
 try{
  const response=await prhFetch('/requests',{method:'POST',headers:{'Content-Type':'application/json','X-PRH-Request':'submit','X-PRH-Profile':pid},body:JSON.stringify({a,b,type}),signal:AbortSignal.timeout(30000)});
  if(response.status===401)return login(false,'Sign in again to submit your request.');
  if(response.status===409)return fail(await response.text()==='duplicate'?'An overlapping request already exists. Refresh requests.':'Someone else saved changes. Refresh and try again.');
  if(response.status===400)return fail('Check the request dates and type.');
  if(!response.ok)throw Error();
  historyRows=await response.json();notice='Saved and approved for '+pid+'.';saving=false;success()
 }catch{fail('Save not confirmed. Refresh your requests before trying again.')}
 finally{saving=false;controls.forEach(x=>x.disabled=false);btn.textContent=label;modal.oncancel=null}
}
function requestForm(){
 const tomorrow=add(localDay(),1);
 modal.innerHTML='<form><h2>New call request · '+pid+'</h2><label>Request type<select id="kind">'+types.map((t,i)=>'<option value="'+i+'">'+t+'</option>').join('')+'</select></label><p class="hint" id="help"></p><small>Future dates only</small><label>First day<input type="date" required min="'+tomorrow+'" id="first" value="'+tomorrow+'"></label><label>Last day<input type="date" required id="last" min="'+tomorrow+'" value="'+tomorrow+'"></label><p class="warn" role="alert"></p><button class="primary wide">Submit request</button><button class="wide" type="button" id="dismiss">Close</button></form>';
 const kind=$('#kind'),a=$('#first'),b=$('#last');
 const weekly=()=>Number(kind.value)>=5;
 function alignWeek(){
   if(!weekly()||!a.value)return;
   const monday=add(a.value,-((day(a.value)+6)%7));
   a.value=monday<tomorrow?add(monday,7):monday;
   b.min=a.value;b.value=add(a.value,4);
 }
 kind.onchange=()=>{$('#help').textContent=['Time away from all assignments.','Night call only. ICU and GIM service eligibility stays unchanged.','Blocks ICU service for the affected week.','Blocks GIM service for the affected week.','Select a date range containing a weekend.','Request a Nephrology service week. Only the admin can assign it.','Request a Respirology service week. Only the admin can assign it.'][kind.value];
   b.readOnly=weekly();
   if(weekly()){
     $('#help').textContent+=' Choose a date to select its Monday to Friday week.';
     a.min=add(tomorrow,(8-day(tomorrow))%7);
     alignWeek();
   }else{a.min=tomorrow;b.min=a.value}
 };kind.onchange();
 a.onchange=()=>{if(weekly())alignWeek();else{b.min=a.value;if(b.value<a.value)b.value=a.value}};
 $('#dismiss').onclick=()=>modal.close();
 modal.querySelector('form').onsubmit=async e=>{
  e.preventDefault();
  await saveRequest(a.value,b.value,+kind.value,m=>modal.querySelector('[role=alert]').textContent=m,modal.querySelector('.primary'),()=>{mobileRq.lastPid=pid;mobileRq.month=a.value.slice(0,7);mobileRq.day=a.value;modal.close();render();revealMobileRequest()},modal);
 };modal.showModal()
}
async function calendarDialog(){
 modal.innerHTML='<h2>Calendar · '+pid+'</h2><p class="hint">Subscribe once for published service weeks, nights and weekends. Anyone with your private link can see these shifts.</p><div id="feed" role="region" aria-label="Calendar subscription">Loading subscription…</div><button class="wide" id="download">Download a one-time copy (.ics)</button><button class="link wide" id="close">Close</button>';
 $('#download').onclick=download;$('#close').onclick=()=>modal.close();modal.showModal();
 const feed=$('#feed');
 try{
 const r=await prhFetch('/calendar',{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();const url=await r.json();
 if(!modal.open||feed!==$('#feed'))return;
 if(typeof url!=='string'||!url.startsWith('https://')||!url.endsWith('.ics'))throw Error();
 feed.innerHTML='<a class="primary wide subscribe" id="apple" target="_top" referrerpolicy="no-referrer">Copy link &amp; open Apple Calendar</a><div id="status" class="status" role="status"></div><details id="guide"><summary>Calendar didn’t open?</summary><ol><li>Open the Calendar app on your iPhone.</li><li>Tap <b>Calendars → Add Calendar → Add Subscription Calendar</b>.</li><li>Paste your link and follow the prompts. If already subscribed, skip this step.</li></ol></details><button id="copy" class="wide">Copy subscription link</button><div id="manual"></div><p class="hint">For Google Calendar or Outlook, add the copied link as an internet calendar.</p>';
 const guide=$('#guide'),status=$('#status'),manual=$('#manual');
 const copyLink=async()=>{
  guide.open=true;
  manual.textContent='';
  status.textContent='Copying link…';
  try{
   await navigator.clipboard.writeText(url);
   status.textContent='Link copied. If Calendar didn’t open, follow these steps.';
  }catch{
   status.textContent='Touch and hold the link below to copy it.';
   manual.innerHTML='<label>Private calendar link<input readonly autocapitalize="off" spellcheck="false" aria-label="Private calendar link"></label>';
   const field=manual.querySelector('input');field.value=url;
   field.onclick=()=>{field.select();field.setSelectionRange(0,url.length)};
   field.focus();field.onclick();
  }
 };
 const apple=$('#apple');
 apple.href=url.replace('https:','webcal:');
 apple.onclick=()=>{void copyLink()};
 $('#copy').onclick=copyLink;
 }catch{feed.textContent='Could not load your subscription link. Close and try again.'}
}
function render(){if(locked)return;
 if(['Fairness','Locum'].includes(tab)&&!showWebTools())tab='Home';
 view.classList.toggle('desktop-wide',showWebTools()&&['Requests','Fairness','Locum'].includes(tab));
 const previous=$('#personal')?.scrollTop;
 navigation();
 document.querySelectorAll('nav button').forEach(b=>b.dataset.tab===tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
 if(ready&&showWebTools()&&tab==='Locum'){
   if(!$('#locumPanel')){
     view.innerHTML='<section id="locumPanel"></section><button class="link wide" id="logout">Sign out</button>';
     locumPanel=window.PRHLocum.mount($('#locumPanel'),{onUnauthorized:()=>login(),onBusy:v=>{saving=v;if(!v&&!showWebTools())render()}});
   }
   return;
 }
 locumPanel=null;
 const empty='<div class="hero"><div class="eyebrow">Published schedule</div><h2>No schedule published yet</h2><p>Weeks and calls will appear here once the administrator publishes them.</p></div>';
 view.innerHTML=(failed?'<p class="warn" role="alert">Could not refresh.'+(ready?' Showing previously loaded data.':' Please try again.')+'</p>':'')+
 (!ready?(failed?'':'<p role="status">Checking published schedule…</p>'):tab==='Requests'?requests():!dates.length?empty+(tab==='Home'?'<button class="wide" id="export">Calendar</button>':''):tab==='Schedule'&&!weeks.length?'<p>No published weeks.</p>':({Home:home,Schedule:schedule,Call:calendar,Fairness:fairness})[tab]())+
 (checked?'<p class="hint">Checked '+checked+' PT</p>':'')+'<button class="link" id="refresh">Refresh schedule</button>'+(canManage&&showWebTools()?'<a class="wide" href="./admin.html?v=2">Admin dashboard</a>':'')+'<button class="link wide" id="logout">Sign out</button>';
 if($('#rq'))bindPersonalRequests(pid);
 if($('#webRequestForm'))bindDesktopRequest();
 const scroller=$('#personal')
 if(scroller){
  if(previous!=null)scroller.scrollTop=previous
  else positionCalendar(scroller)
 }
 
}
view.onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='logout'){if(tab==='Locum'&&locumPanel&&!locumPanel.canLeave())return;return logout();}if(b.id==='refresh'){b.textContent='Refreshing…';return sync()}
 if(b.dataset.period){filter=b.dataset.period;return render()}
 if(b.id==='pc-now'){positionCalendar($('#personal'));return}
 if(b.dataset.event!==undefined)return eventInfo(Number(b.dataset.event))
 if(b.id==='export')return calendarDialog();if(b.id==='request')return requestForm();
 const step=b.id==='next'?1:-1;
 if(tab==='Schedule')wi=b.id==='now'?currentWeek():wi+step;
 if(tab==='Call')mi=b.id==='now'?currentMonth():mi+step;
 render()
};
function layoutChanged(){

 if(!locked&&!saving)render()
}
if(installedApp.addEventListener)installedApp.addEventListener('change',layoutChanged);
if(desktopLayout.addEventListener)desktopLayout.addEventListener('change',layoutChanged)
else desktopLayout.addListener(layoutChanged)
render();sync();

function updateDay(){
 const next=localDay();
 if(locked||saving||today===next)return;
 today=next;wi=currentWeek();mi=currentMonth();render();
}
document.addEventListener('visibilitychange',()=>{updateDay();if(!document.hidden&&!modal.open)sync()});
setInterval(updateDay,60000);

setInterval(()=>{if(!document.hidden)sync()},120000);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})