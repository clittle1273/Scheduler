const vm=require('node:vm'), fs=require('node:fs'), assert=require('node:assert/strict');
function load(file){
 const c=vm.createContext({console:{warn(){}},localStorage:{getItem(){return null},setItem(){}}});
 c.window=c;
 const html=fs.readFileSync(file,'utf8').replace('<script src="./scheduler.js"></script>',()=>'<script>'+fs.readFileSync('scheduler.js','utf8')+'</script>');
 for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)){
   new vm.Script(script,{filename:file});
   if(script.includes('function defaultState(')||script.includes('function generateSchedule(')) vm.runInContext(script,c);
   if(script.includes('function checkBeforePublish(')) vm.runInContext(script.slice(script.indexOf('function checkBeforePublish('),script.indexOf('function renderAdmin(')),c);
 }
 if(file==='admin.html') c.alert=()=>{},c.confirm=()=>true;
 c.AppState.saveState=()=>{};
 return c;
}
for(const file of ['admin.html','index.html','physician.html','locum.html','mobile_snapshot.html','scheduler.js']){
 const c=load(file==='scheduler.js'?'admin.html':file);
 if(file==='scheduler.js') vm.runInContext(fs.readFileSync(file,'utf8'),c);
 const e=c.SchedulerEngine,s=c.AppState.defaultState();
 const w=e.getWeeks('2027-01-25','2027-01-31')[0];
 s.draftWeeks=[w];
 s.draftNightManual=[w.weekendStart,w.weekendEnd].map(date=>({date,weekend:true,weekStart:w.weekStart,owner:'P04'}));
 w.weekendOwner='P07';
 const codes=()=>e.validateSchedule(s,s.draftWeeks,s.draftNightManual).map(i=>i.code);
 assert(codes().includes('weekend-split'));
 if(file==='admin.html') assert.equal(c.checkBeforePublish(s),false);
 function check(id){
   assert.equal(w.weekendOwner,id);
   for(const date of [w.weekendStart,w.weekendEnd]) assert.equal(s.draftNightManual.find(n=>n.date===date).owner,id);
   assert(!codes().includes('weekend-split'));
 }
 e.applyWeekOverride(s,w.weekStart,'Weekend','P07');check('P07');
 e.applyNightOverride(s,w.weekendStart,'P06');check('P06');
 e.applyNightOverride(s,w.weekendEnd,'P04');check('P04');
 w.locked=true;e.applyNightOverride(s,w.weekendEnd,'P06');e.applyWeekOverride(s,w.weekStart,'Weekend','P07');check('P04');
 w.locked=false;s.draftNightManual.pop();e.applyNightOverride(s,w.weekendStart,'');check('');
 s.locums[0].weekendDates=[w.weekendStart];
 assert(e.getEligibleOwnersForNight(s,s.draftNightManual[1]).some(p=>p.id===s.locums[0].id));
 e.applyNightOverride(s,w.weekendEnd,'P04');check('P04');
 e.applyNightOverride(s,'2027-01-28','P04');assert(codes().includes('call-spacing'));
 e.applyNightOverride(s,'2027-01-28','P07');assert(!codes().includes('call-spacing'));
 console.log(file,'passed');
}
const c=load('admin.html'), e=c.SchedulerEngine;
let counts={},gaps=0;
for(let i=0;i<1000;i++){
 const s=c.AppState.defaultState(), start=e.addDays(e.parseDate('2027-01-04'),7*(i%104)),day=n=>e.iso(e.addDays(start,n));
 const id=s.physicians[i%s.physicians.length].id;
 s.requests=[{personId:id,type:['no_gim_week','vacation','weekends_off','no_call','no_icu_week'][Math.floor(i/10)%5],startDate:day(i%5),endDate:day(6),status:'approved'}];
 if(i%3===0)s.locums[0].weekendDates=[day(5)];
 if(i%4===0)s.locums[1].callDates=[day(2),day(3)];
 if(i%5===0){
   s.draftWeeks=[{weekStart:day(0),services:{ICU:'P04'},pinnedServices:{ICU:true}}];
   s.requests.push({personId:'P04',type:'no_icu_week',startDate:day(0),endDate:day(4)});
 }
 const r=e.generateSchedule(s,day(0),day(27));
 assert.equal(r.nightAssignments.length,28);
 assert.equal(new Set(r.nightAssignments.map(n=>n.date)).size,28);
 if(i%5===0)assert.notEqual(r.weeks[0].services.ICU,'P04');
 for(const issue of r.validation) counts[issue.code]=(counts[issue.code]||0)+1;
 for(const n of r.nightAssignments){
   if(!n.owner) {gaps++;continue;}
   if(n.weekend) assert.equal(n.owner,r.weeks.find(w=>w.weekStart===n.weekStart).weekendOwner);
   else if(s.physicians.some(p=>p.id===n.owner)) for(const m of r.nightAssignments)
     if(n!==m && m.owner===n.owner)assert(Math.abs(Date.parse(m.date)-Date.parse(n.date))>172800000);
 }
}
console.log({counts,gaps});
assert.equal(gaps,0);assert.deepEqual(counts,{});
const state=c.AppState.defaultState();
const year=e.generateSchedule(state,'2027-01-04','2028-01-02');
const bf=year.nightAssignments.filter(n=>n.owner==='P02'&&!n.weekend);
for(const n of bf)assert.equal(year.weeks.find(w=>w.weekStart===n.weekStart).services.Nephro,'P02');
const totals=state.physicians.filter(p=>p.weekendEligible).map(p=>[p.id,year.weeks.filter(w=>w.weekendOwner===p.id).length,year.nightAssignments.filter(n=>n.owner===p.id&&!n.weekend).length]);
console.log(totals);
for(const [id,w,n] of totals.filter(([id])=>!['P01','P05'].includes(id))){
 assert(Math.abs(w-7)<=1);assert(Math.abs(n-35)<=1);
}
assert.equal(year.validation.length,0);
state.draftWeeks=year.weeks;state.draftNightManual=year.nightAssignments;
state.draftWeeks[0].locked=true;
const prior=JSON.stringify(state.draftWeeks[0]);
const regen=e.generateSchedule(state,'2027-01-04','2027-01-31');
assert.equal(JSON.stringify(regen.weeks[0]),prior);
assert.equal(regen.nightAssignments.length,28);
assert.equal(regen.validation.length,0);
const rolling=c.AppState.defaultState();
for(let i=0;i<13;i++){
 const day=n=>e.iso(e.addDays(e.parseDate('2027-01-04'),28*i+n));
 const r=e.generateSchedule(rolling,day(0),day(27));
 assert.equal(r.validation.length,0,JSON.stringify(r.validation));
 rolling.publishedArchives.push({weeks:r.weeks,nightAssignments:r.nightAssignments});
}
console.log('P02 rolling weekends',rolling.publishedArchives.flatMap(a=>a.weeks).filter(w=>w.weekendOwner==='P02').length);
const all=rolling.publishedArchives.flatMap(a=>a.nightAssignments);
assert.equal(all.length,364);assert(all.every(n=>n.owner));
const seen=new Map();
for(const n of all){
 if(!n.weekend){
   const last=seen.get(n.owner);
   if(last) assert(Date.parse(n.date)-Date.parse(last)>172800000);
 }
 seen.set(n.owner,n.date);
}
for(const [id,w,n] of totals){
 const nights=all.filter(a=>a.owner===id&&!a.weekend).length;
 const weekends=all.filter(a=>a.owner===id&&a.weekend).length/2;
 assert(Math.abs(n-nights)<=1 && Math.abs(w-weekends)<=1);
 console.log(id,nights,weekends);
}
