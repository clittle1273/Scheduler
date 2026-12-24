'use strict';
/* Admin entry validation; no network or scheduling-engine changes. */
(function(){
 const types=['vacation','no_call','weekends_off','no_gim_week','no_icu_week','resp_week_request','nephro_week_request'];
 const services=['ICU','GIM','CAR1','CAR2','Resp','Nephro','OP1','OP2','OP3'];
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Vancouver'}).format(new Date());
 const date=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T12:00Z').toISOString().slice(0,10)===d;
 const dow=d=>new Date(d+'T12:00Z').getUTCDay();
 const fail=m=>{throw Error(m)};
 function request(state,input,previous=null,now=today()){
   const {personId,type,startDate,endDate}=input;
   if(!state.physicians.some(p=>p.id===personId)||!types.includes(type)&&type!==previous?.type)fail('Select a physician and request type.');
   if(!date(startDate)||!date(endDate)||endDate<startDate||startDate<=now)fail('Choose a valid future date range.');
   const days=(Date.parse(endDate)-Date.parse(startDate))/86400000;
   if(['resp_week_request','nephro_week_request'].includes(type)&&(dow(startDate)!==1||days!==4))fail('Choose one Monday to Friday service week.');
   if(type==='weekends_off'&&dow(startDate)>0&&days<6-dow(startDate))fail('Include at least the Saturday of the requested weekend.');
   if(state.requests.some(r=>r.id!==previous?.id&&r.personId===personId&&r.type===type&&r.status!=='denied'&&r.startDate<=endDate&&(r.endDate||r.startDate)>=startDate))fail('This overlaps an existing request of the same type.');
   return {...previous,id:previous?.id||'req-'+crypto.randomUUID(),personId,type,startDate,endDate,status:previous?.status||'approved',createdAt:previous?.createdAt||new Date().toISOString()};
 }
 function removeEntry(loc,entry){
   const result=structuredClone(loc);
   if(entry.type==='coverage')result.weeklyCoverage=(result.weeklyCoverage||[]).filter(w=>w.weekStart!==entry.date);
   if(entry.type==='call')result.callDates=(result.callDates||[]).filter(d=>d!==entry.date);
   if(entry.type==='weekend')result.weekendDates=(result.weekendDates||[]).filter(d=>d!==entry.date);
   return result;
 }
 function locum(state,input,previous=null){
   const {id,type,day,coveringPhysician}=input,initials=input.initials.trim().toUpperCase();
   const old=state.locums.find(l=>l.id===id);
   if(!old||previous&&previous.id!==id)fail('Select an existing locum slot.');
   if(!/^[A-Z]{2,5}$/.test(initials)||state.locums.some(l=>l.id!==id&&l.initials===initials))fail('Enter unique locum initials (2–5 letters).');
   if(coveringPhysician&&!state.physicians.some(p=>p.id===coveringPhysician))fail('Select a valid covering physician.');
   if(!date(day)||day<=today())fail('Choose a valid future date.');
   const dayOfWeek=dow(day);
   if(type==='coverage'&&dayOfWeek!==1)fail('Service weeks must start on Monday.');
   if(type==='call'&&(dayOfWeek<1||dayOfWeek>5))fail('Weekday calls must be Monday to Friday.');
   if(type==='weekend'&&dayOfWeek!==6)fail('Weekend call must start on Saturday.');
   if(!['coverage','call','weekend'].includes(type))fail('Select an availability type.');
   const chosen=[...new Set(input.services||[])];
   if(type==='coverage'&&(!chosen.length||chosen.some(s=>!services.includes(s))))fail('Select at least one valid service.');
   const next=previous?removeEntry(old,previous):structuredClone(old);
   next.weeklyCoverage??=[];next.callDates??=[];next.weekendDates??=[];
   if(type==='coverage'){
     if(next.weeklyCoverage.some(w=>w.weekStart===day))fail('That coverage week already exists. Edit its entry instead.');
     next.weeklyCoverage.push({weekStart:day,services:chosen});next.weeklyCoverage.sort((a,b)=>a.weekStart.localeCompare(b.weekStart));
   }else{
     const key=type==='call'?'callDates':'weekendDates';
     if(next[key].includes(day))fail('This availability already exists.');
     next[key].push(day);next[key].sort();
   }
   if(old.initials!==initials||!old.identityKey)next.identityKey=crypto.randomUUID();
   next.initials=initials;next.generalLocum=!coveringPhysician;next.coveringPhysician=coveringPhysician;
   return next;
 }
 window.PRHAdminControls={types,services,today,request,locum,removeEntry};
})();
