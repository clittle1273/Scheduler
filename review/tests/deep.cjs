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
const c=load('admin.html'),e=c.SchedulerEngine;
let seed=Number(process.argv[3] || 712391);
const startSeed=seed;let calls=0;
const pick=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n};
const count={}, failures={};
function flag(k){count[k]=(count[k]||0)+1}
function fail(k){failures[k]=(failures[k]||0)+1}
const runs=Number(process.argv[2]||3000);
for(let i=0;i<runs;i++){
 const s=c.AppState.defaultState();
 const monday=e.addDays(e.parseDate('2026-12-21'),7*pick(210));
 const day=n=>e.iso(e.addDays(monday,n)), len=7*(2+pick(6));
 const pool=s.physicians.filter(p=>p.nightEligible);
 const who=()=>pool[pick(pool.length)].id;
 for(let j=0;j<9;j++){
   const d=pick(len),type=['vacation','no_call','weekends_off','no_icu_week','no_gim_week'][pick(5)];
   s.requests.push({personId:who(),type,startDate:day(d),endDate:day(d+pick(4)),status:'approved'});
 }
 if(i%3===0)s.locums[0].callDates=[day(0),day(1)];
 if(i%4===0)s.locums[1].weekendDates=[day(5)];
 // Out-of-order scheduling. Reserve an existing future Monday and Tuesday.
 const after=[0,1].map((x)=>({date:day(len+x),owner:pool[(i+x)%pool.length].id,weekend:false,weekStart:day(len)}));
 if(i%2===0)s.publishedArchives=[{start:day(len),end:day(len+6),nightAssignments:after,weeks:[]}];
 if(i%5===0){
   const w=e.getWeeks(day(7),day(13))[0];w.weekendOwner=who();w.pinnedServices={Weekend:true};
   if(s.requests.some(a=>a.personId===w.weekendOwner))s.requests=s.requests.filter(a=>a.personId!==w.weekendOwner);
   s.draftWeeks=[w];s.locums[1].weekendDates=[day(5)];
 }
 const r=e.generateSchedule(s,day(0),day(len-1));
 for(const issue of r.validation)flag(issue.code);
 calls+=r.nightAssignments.length;
 const ns=r.nightAssignments.slice().sort((a,b)=>a.date.localeCompare(b.date));
 if(ns.length!==len||new Set(ns.map(n=>n.date)).size!==len)fail('calendar');
 for(const n of ns){
   if(!n.owner){flag('openCall');continue}
   if(s.requests.some(a=>a.personId===n.owner&&a.startDate<=n.date&&a.endDate>=n.date&&(['vacation','no_call'].includes(a.type)||(n.weekend&&a.type==='weekends_off'))))fail('blockedDate');
   if(n.weekend&&r.weeks.find(w=>w.weekStart===n.weekStart)?.weekendOwner!==n.owner)fail('split');
 }
 const combined=ns.concat(s.publishedArchives.flatMap(a=>a.nightAssignments)),last={},months={};
 for(const n of combined){
   if(!pool.some(p=>p.id===n.owner))continue;
   const prior=last[n.owner];
   if(prior && Date.parse(n.date)-Date.parse(prior.date)<=172800000 && !(n.weekend&&prior.weekend&&prior.weekStart===n.weekStart)){
     const fixed=r.weeks.at(-1);
     if(fixed.pinnedServices?.Weekend && fixed.weekendOwner===n.owner && n.date>day(len-1) && prior.weekend){
       assert(r.validation.some(x=>x.code==='call-spacing' && x.level==='error' && x.weekStart===fixed.weekStart));
       const candidate={...s,draftWeeks:r.weeks,draftNightManual:r.nightAssignments};
       Object.assign(candidate.settings,{scheduleStart:day(0),scheduleEnd:day(len-1)});
       assert.equal(c.checkBeforePublish(candidate),false);
       flag('publicationPrevented');
     }else fail('spacing');
   }
   last[n.owner]=n;
   if(n.weekend&&new Date(n.date).getUTCDay()===0)continue;
   const key=n.owner+n.date.slice(0,7)+n.weekend;
   months[key]=(months[key]||0)+1;
   if(months[key]>(n.weekend?1:4))fail('monthlyCap');
 }
 if(s.draftWeeks.length&&r.weeks[1].weekendOwner!==s.draftWeeks[0].weekendOwner)fail('pin');
}
console.log({runs,startSeed,calls,count,failures});
assert.deepEqual(failures,{});
assert.equal(count['call-spacing']||0,count.publicationPrevented||0);
if([712391,478239,594253,758512,241118].includes(startSeed))
 assert.deepEqual(Object.keys(count).filter(k=>!['call-spacing','publicationPrevented'].includes(k)),[]);
