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
for(const page of ['admin.html','physician.html','mobile_snapshot.html']){
 const c=load(page),e=c.SchedulerEngine,s=c.AppState.defaultState();
 const body=fs.readFileSync(page,'utf8');
 function expose(start,end){
   const a=body.indexOf('  function '+start+'('),b=body.indexOf('  function '+end+'(',a);
   assert(a>0&&b>a);
   vm.runInContext(body.slice(a,b),c);
 }
 const start='2027-12-20',end='2028-01-16',r=e.generateSchedule(s,start,end);
 s.draftWeeks=r.weeks;s.draftNightManual=r.nightAssignments;
 s.settings.scheduleStart=start;s.settings.scheduleEnd=end;
 s.generatedSummary={fairnessSummary:r.fairnessSummary,validation:r.validation};
 const a={id:'a',start,end,weeks:r.weeks,nightAssignments:r.nightAssignments};
 s.publishedArchives=[a];s.publishHistory=[{id:'a',start,end,fairnessSummary:r.fairnessSummary}];
 if(page!=='mobile_snapshot.html'){
   expose('emptyFairnessAggregateRow','fairnessNoteForRow');
   const sum=(rows,key)=>rows.reduce((n,x)=>n+x[key],0);
   const rows=c.aggregateFairnessRowsForRange(s,start,end);
   assert.equal(sum(rows,'nightCalls'),20);
   assert.equal(sum(rows,'weekends'),4);
   assert.equal(rows.reduce((n,x)=>n+x.serviceCounts.Echo,0),4);
   const single=c.aggregateFairnessRowsForRange(s,'2028-01-03','2028-01-09');
   assert.equal(sum(single,'nightCalls'),5);
   assert.equal(sum(single,'weekends'),1);
   assert.equal(sum(c.aggregateFairnessRowsForRange(s,'2028-02-01','2028-03-01'),'nightCalls'),0);
 }
 if(page!=='admin.html'){
   expose('availablePortalYears','selectedArchiveForYear');
   for(const year of ['2027','2028']){
     assert(c.availablePortalYears(s).includes(year));
     assert.equal(c.publishedArchivesForYear(s,year).length,1);
   }
   assert.equal(c.publishedArchivesForYear(s,'2029').length,0);
   continue;
 }
 assert(c.checkBeforePublish(s));
 const b={...a,id:'b',weeks:[],nightAssignments:[]};
 s.currentPublishedArchiveId='b';s.publishedArchives.push(b);
 c.AppState.removePublishedScheduleById(s,'b');
 assert.equal(s.currentPublishedArchiveId,'a');assert.equal(s.publishedNightManual.length,28);
 s.publishedArchives=[{start:'2027-12-20',end:'2027-12-31',weeks:r.weeks.slice(0,2)}];
 assert(c.AppState.publishRangeExists(s,'2028-01-01','2028-01-30'));
 assert(!c.AppState.publishRangeExists(s,'2028-01-03','2028-01-30'));
 s.publishedArchives=[];
 for(const edit of [arr=>arr.pop(),arr=>arr.push(arr[0]),arr=>arr[0].weekend=true,arr=>arr[0].date='2028-01-31']){
   const selected=structuredClone(s);edit(selected.draftNightManual);assert(!c.checkBeforePublish(selected));
 }
 s.settings.scheduleEnd='2028-02-20';assert(!c.checkBeforePublish(s));
 const blocked=c.AppState.defaultState();
 for(const p of blocked.physicians) blocked.requests.push({personId:p.id,type:'no_call',startDate:start,endDate:start,status:'approved'});
 const trial=e.generateSchedule(blocked,start,'2027-12-26');
 assert.equal(trial.nightAssignments.filter(n=>!n.owner).length,1);
 assert(trial.validation.some(i=>i.code==='night-unfilled'&&i.date===start));
 const allAway=c.AppState.defaultState();
 for(const p of allAway.physicians) allAway.requests.push({personId:p.id,type:'vacation',startDate:start,endDate:end,status:'approved'});
 const empty=e.generateSchedule(allAway,start,end);
 assert(empty.nightAssignments.every(n=>!n.owner));
 assert.equal(empty.validation.filter(x=>x.code==='service-unfilled-debug').length,24);
}
console.log('Range, archive, publication, fairness and shortage checks passed');
