import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {scheduleTables,individualAttachments} from '../supabase/functions/prh-scheduler/attachments.mjs';
import {assignmentRows} from '../supabase/functions/prh-scheduler/locum-labels.mjs';
import {createHash} from 'node:crypto';
const origin='https://clittle1273.github.io',base='https://synthetic.invalid',api=base+'/functions/v1/prh-scheduler';
let serve;global.Deno={env:{get:k=>k==='SUPABASE_URL'?base:k==='PRH_NOTIFY_ENABLED'?'true':k==='PRH_NOTIFY_FROM'?'sender@example.org':'dummy'},serve:f=>serve=f};
const state=JSON.parse(fs.readFileSync(new URL('./synthetic-fixture.json',import.meta.url)));
const XKEY='12345678-1234-1234-1234-123456789abc',YKEY='87654321-1234-1234-1234-123456789abc';
const a={id:'pub_991',publishedAt:'2026-12-24T00:00:00Z',start:'2027-02-01',end:'2027-02-07',locumIdentities:[{id:'LOC1',initials:'XZ',identityKey:XKEY,credit:'CL'},{id:'LOC2',initials:'YZ',identityKey:YKEY,credit:null}],weeks:[{weekStart:'2027-02-01',weekEnd:'2027-02-05',weekendStart:'2027-02-06',weekendEnd:'2027-02-07',services:{ICU:'LOC1',GIM:'JK',CAR1:'LOC2'},weekendOwner:'LOC1'}],nightAssignments:[{date:'2027-02-02',owner:'JK'},{date:'2027-02-05',owner:'LOC1'},{date:'2027-02-06',owner:'LOC1',weekend:true},{date:'2027-02-07',owner:'LOC1',weekend:true}]};
state.publishedArchives=[a];state.locums[0].initials='XZ';state.locums[0].identityKey=XKEY;state.locums[0].generalLocum=false;state.locums[0].coveringPhysician='CL';state.locums[1].initials='YZ';state.locums[1].identityKey=YKEY;
let version='2026-12-24T00:00:00.000Z',directory=[],ledger=[],sent=[];
const members=state.physicians.map(p=>({pid:p.id,email:p.id.toLowerCase()+'@example.org'}));
const token='a'.repeat(64),nonadmin='b'.repeat(64),hash=x=>createHash('sha256').update(x).digest('hex');
const match=(row,q)=>[...q].every(([k,v])=>!v.startsWith('eq.')||String(row[k])===v.slice(3));
global.fetch=async(url,o={})=>{
 const u=new URL(url),q=u.searchParams,v=o.body?JSON.parse(o.body):{},rows=x=>Response.json(x);
 if(u.origin==='https://api.smtp2go.com'){assert.equal(v.to.length,1);assert(v.to[0].endsWith('@example.org'));sent.push(v);return rows({data:{succeeded:1,failed:0,email_id:'fake-'+sent.length}})}
 assert.equal(u.origin,base,'no real network permitted');
 if(u.pathname.endsWith('/prh_sessions')){const f=q.get('fingerprint');return rows(f==='eq.'+hash(token)?[{pid:'CL'}]:f==='eq.'+hash(nonadmin)?[{pid:'JK'}]:[])}
 if(u.pathname.endsWith('/prh_members'))return rows(members.filter(r=>match(r,q)));
 for(const [suffix,store] of [['prh_schedule_email_recipients',directory],['prh_schedule_notifications',ledger]])if(u.pathname.endsWith('/'+suffix)){
  if(o.method==='POST'){
   if(store.some(x=>suffix.endsWith('notifications')?x.archive_id===v.archive_id&&(x.physician_id===v.physician_id||x.recipient_email===v.recipient_email):x.id===v.id))return rows([]);
   store.push({...v});return rows([v]);
  }
  const selected=store.filter(r=>match(r,q));
  if(o.method==='PATCH')selected.forEach(x=>Object.assign(x,v));
  return rows(selected);
 }
 if(u.pathname.endsWith('/scheduler_state')){
  if(o.method==='PATCH'){if(q.get('updated_at')!=='eq.'+version)return rows([]);Object.assign(state,v.state);version=v.updated_at;return rows([{updated_at:version}])}
  return rows([{state,updated_at:version,archives:state.publishedArchives,weeks:state.publishedWeeks,nightAssignments:state.publishedNightManual,requests:[]}]);
 }
 throw Error('Unexpected URL '+u.pathname)
};
await import('../supabase/functions/prh-scheduler/index.js');
const call=(route,data,t=token)=>serve(new Request(api+route,{method:data?'POST':'GET',headers:{origin,'x-prh-session':t,'Content-Type':'application/json','X-PRH-Request':'submit'},body:data?JSON.stringify(data):undefined}));
const add=(email,label,scope='master',locumId='',initials='',identityKey=scope==='individual'?XKEY:'')=>({action:'add',email,label,scope,locumId,initials,identityKey});
assert.equal((await call('/email-recipients',{action:'list'},nonadmin)).status,403);
assert.equal((await call('/email-recipients',{action:'list'},'')).status,401);
assert.equal((await call('/email-recipients',add('cl@example.org','Duplicate'))).status,409);
assert.equal((await call('/email-recipients',add('office@example.org','Office'))).status,200);
assert.equal((await call('/email-recipients',add('locum@example.org','Locum XZ','individual','LOC1','XZ'))).status,200);
assert.equal((await call('/email-recipients',add('wrong@example.org','Other locum','individual','LOC1','ABC'))).status,409);
assert.equal((await call('/email-recipients',add('office@example.org','Duplicate'))).status,409);
assert.equal((await call('/email-recipients',add('invalid@example.org','Invalid','individual','CL','XZ'))).status,400);
assert(!members.some(m=>m.email==='office@example.org'));
console.log('PASS email-only directory authorization, validation, duplicate, no login membership');
const proj=await (await call('/published')).json();
assert.equal(proj.weeks[0].service.ICU,'LOC1');assert.equal(proj.weeks[0].labels.ICU,'XZ (L)');assert.equal(proj.weeks[0].credits.ICU,'CL');assert.equal(proj.callLabels['2027-02-05'],'XZ (L)');assert.equal(proj.callCredits['2027-02-07'],'CL');
const [{state:ls,updated_at:ver}]=await (await call('/locum-state',undefined,nonadmin)).json();
const {name,identityKey,...l}=ls.locums[0];
assert.equal((await call('/locum-state',{locums:[{...l,initials:'<x>'}],version:ver},nonadmin)).status,400);
assert.equal((await call('/locum-state',{locums:[{...l,initials:'YZ'}],version:ver},nonadmin)).status,400);
assert.equal((await call('/locum-state',{locums:[{...l,initials:'NEW',coveringPhysician:'JK'}],version:ver},nonadmin)).status,200);
assert.equal((await call('/locum-state',{locums:[{...l,initials:'OLD'}],version:ver},nonadmin)).status,409);
assert.notEqual(state.locums[0].identityKey,XKEY);assert.equal((await call('/email-recipients',add('new@example.org','New locum','individual','LOC1','NEW',state.locums[0].identityKey))).status,200);
const history=await (await call('/published')).json();
assert.equal(history.weeks[0].labels.ICU,'XZ (L)');assert.equal(history.weeks[0].credits.ICU,'CL');assert.equal(history.callCredits['2027-02-05'],'CL');
assert(!JSON.stringify(history).includes('office@example.org'));
console.log('PASS locum initials save, duplicate/invalid/stale rejection, historical label and fairness credit preserved');
assert(scheduleTables(a)[0].rows[1].includes('XZ (L)'));assert.equal(assignmentRows(a,'LOC1').length,3);
const ind=individualAttachments(a,'LOC1','XZ');
for(const f of ind){const buf=Buffer.from(f.content,'base64');assert(!buf.includes('JK'));assert(!buf.includes('YZ'));fs.writeFileSync('/tmp/'+f.filename,buf)}
assert.equal((await call('/publication-notify',{action:'preview',archiveId:a.id},nonadmin)).status,403);
let preview=await(await call('/publication-notify',{action:'preview',archiveId:a.id})).json();
assert.equal(preview.recipients.length,members.length+2);assert.equal(preview.skipped.length,1);assert.equal(sent.length,0);
const master=preview.recipients.find(x=>x.email==='office@example.org'),individual=preview.recipients.find(x=>x.email==='locum@example.org');
const request=(r,action='send')=>({archiveId:a.id,action,physicianId:r.pid,revision:preview.revision});
let sample=await(await call('/publication-notify',request(individual,'preview-recipient'))).json();
assert.equal(sample.attachments[0].filename,ind[0].filename);assert(sample.text.includes('No app login'));assert.equal(sent.length,0);
assert.equal((await call('/publication-notify',request(master))).status,200);assert.equal((await call('/publication-notify',request(individual))).status,200);
assert.equal(sent.length,2);assert(sent.every(x=>x.text_body.includes('No app login')));assert(sent[1].attachments[0].filename.includes('XZ'));
assert.equal((await(await call('/publication-notify',request(individual))).json()).already,true);assert.equal(sent.length,2);
const dir=directory.find(x=>x.email===master.email);
assert.equal((await call('/email-recipients',{action:'remove',id:dir.id,version:dir.updated_at})).status,200);
assert.equal((await call('/publication-notify',request(master))).status,400);
console.log('PASS actual notifier: external master and individual PDF/XLSX, no app login, historical locum mismatch skipped, no duplicates, removed recipient blocked');
// Actual engine / snapshot and render function from HTML, with isolated storage.
const html=fs.readFileSync(new URL('../admin.html',import.meta.url),'utf8'),c=vm.createContext({console,localStorage:{getItem(){return null},setItem(){}},alert(){},confirm(){return true}});c.window=c;
let boot;c.SchedulerCloud={getBootState:()=>boot,setBootState:v=>boot=v,queuePush(){}};
for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)){new vm.Script(script);if(script.includes('function defaultState(')||script.includes('function generateSchedule('))vm.runInContext(script,c)}
let s=c.AppState.defaultState();s.settings.scheduleStart=a.start;s.settings.scheduleEnd=a.end;s.locums[0].initials='XZ';s.locums[0].identityKey=XKEY;s.locums[0].generalLocum=false;s.locums[0].coveringPhysician='CL';s.draftWeeks=a.weeks;s.draftNightManual=a.nightAssignments;c.AppState.saveState(s);
const published=c.AppState.publishDraft();assert.equal(published.publishedArchives[0].locumIdentities[0].initials,'XZ');assert.equal(published.publishedArchives[0].locumIdentities[0].credit,'CL');
c.AppState.saveLocum('LOC1',{initials:'NEW',coveringPhysician:'JK'});
assert.equal(c.AppState.loadState().publishedArchives[0].locumIdentities[0].initials,'XZ');
const e=c.SchedulerEngine,credit=e.summarizeFairness(s,a.weeks,a.nightAssignments).find(r=>r.id==='CL');assert.equal(credit.nightCalls,1);assert.equal(credit.weekends,1);
assert.equal(e.fridayCounts(c.AppState.loadState(),[],a.start,a.end).CL,1);
console.log('PASS actual admin publish snapshot and locum fairness credits; historical Friday stays with original physician');
// Old archive with no saved identity is deliberately not retroactively relabelled.
const legacy=structuredClone(a);delete legacy.locumIdentities;assert(scheduleTables(legacy)[0].rows[1].includes('LOC1'));
// A different doctor with the same initials cannot inherit old email recipient's matching.
const [{state:fresh,updated_at:v2}]=await(await call('/locum-state',undefined,nonadmin)).json();
const {name:unused,identityKey:unusedKey,...freshFields}=fresh.locums[0];
assert.equal((await call('/locum-state',{locums:[{...freshFields,initials:'XZ'}],version:v2},nonadmin)).status,200);
assert.notEqual(state.locums[0].identityKey,XKEY);
const nextArchive=structuredClone(a);nextArchive.id='pub_992';nextArchive.locumIdentities[0].identityKey=state.locums[0].identityKey;state.publishedArchives.push(nextArchive);
const nextPreview=await(await call('/publication-notify',{action:'preview',archiveId:nextArchive.id})).json();
assert(!nextPreview.recipients.some(r=>r.email==='locum@example.org'));
assert(nextPreview.skipped.some(x=>x.label==='Locum XZ'));
console.log('PASS same initials on reused slot cannot inherit former locum email; legacy archives not relabelled');
// Actual portal rendering functions, evaluated without DOM or network.
const portalSource=fs.readFileSync(new URL('../portal.js',import.meta.url),'utf8');
const pc=vm.createContext({weeks:history.weeks,calls:history.calls,callLabels:history.callLabels,callCredits:history.callCredits,dates:Object.keys(history.calls),periods:history.periods,people:history.people,pid:'CL',today:'2027-02-01',wi:0,mi:0,months:['2027-02'],filter:'schedule',fairnessCredit:{physicians:['CL','JK'],locums:new Map([['LOC1','JK'],['LOC2',null]])},names:{CAR1:'Cardiology 1',CAR2:'Cardiology 2',Nephro:'Nephrology',Resp:'Respirology'},safe:String,dutyIcon:()=>'',symbol:()=>'',title:()=>'',pager:()=>'',span:()=>'',month:()=>'',events:()=>[],row:()=>'',add:(d,n)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10),day:d=>new Date(d).getUTCDay(),localDay:()=> '2027-02-01'});
vm.runInContext(portalSource.slice(portalSource.indexOf('function coverage('),portalSource.indexOf('const monthStart')),pc);
vm.runInContext(portalSource.slice(portalSource.indexOf('function schedule('),portalSource.indexOf('function download(')),pc);
assert(pc.coverage('2027-02-01').includes('XZ (L)'));
assert(pc.schedule().includes('XZ (L)'));
assert(pc.calendar().includes('XZ (L)'));
const table=pc.fairness();assert(table.includes('<th scope="row">CL</th><td>1</td>'));assert(table.includes('<td>1</td><td>1</td><td>1</td></tr>'));
console.log('PASS actual portal schedule/today/calendar rendering and historical fairness markup');
const startFair=html.indexOf('  function emptyFairnessAggregateRow('),endFair=html.indexOf('  function fairnessNoteForRow(',startFair);
vm.runInContext(html.slice(startFair,endFair),c);
const totals=c.aggregateFairnessRowsForRange(c.AppState.loadState(),a.start,a.end);
assert.equal(totals.find(r=>r.id==='CL').nightCalls,1);assert.equal(totals.find(r=>r.id==='CL').weekends,1);
assert.equal(totals.find(r=>r.id==='JK').nightCalls,1);
console.log('PASS actual admin aggregate historical fairness after locum slot reuse');
