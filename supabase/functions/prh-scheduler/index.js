import {archiveLocum,archiveLabel,validInitials} from './locum-labels.mjs';
import {createEmailRecipients} from './recipients.mjs';
import {createNotifier} from './notify.mjs';
const base=Deno.env.get('SUPABASE_URL')
const service=()=>({apikey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),Authorization:'Bearer '+Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')})
const headers=service()
const iso=d=>new Date(d+'T12:00Z').toISOString().slice(0,10)
function project(row,pid){
 const ws=new Map(),calls={},callLabels={},callCredits={},ids=new Set([pid])
 const owner=id=>{
  if(!id)return ''
  if(typeof id!=='string'||!/^[\w .'-]{1,80}$/.test(id))throw Error()
  ids.add(id);return id
 }
 const archives=row.archives?.length?row.archives:[row]
 for(const a of archives){
  for(const w of a.weeks||[]){
   const start=iso(w.weekStart),service={},labels={},credits={}
   for(const k of ['ICU','GIM','CAR1','CAR2','Nephro','Resp','OP1','OP2','OP3','Echo'])
    if(Object.hasOwn(w.services,k)){const id=service[k]=owner(w.services[k]); labels[k]=archiveLabel(a,id);const l=archiveLocum(a,id);if(l)credits[k]=l.credit||null}
   const weekend=owner(w.weekendOwner),l=archiveLocum(a,weekend);ws.set(start,{start,service,weekend,labels,credits,weekendLabel:archiveLabel(a,weekend),...(l?{weekendCredit:l.credit||null}:{})})
  }
  for(const n of a.nightAssignments||[]){const d=iso(n.date),id=calls[d]=owner(n.owner);callLabels[d]=archiveLabel(a,id);const l=archiveLocum(a,id);if(l)callCredits[d]=l.credit||null;else delete callCredits[d]}
 }
 const weeks=[...ws.values()].sort((a,b)=>a.start.localeCompare(b.start))
 for(const w of weeks)for(let i=0;i<7;i++){
  const d=new Date(Date.parse(w.start)+86400000*i).toISOString().slice(0,10)
  if(i>=5){calls[d]=w.weekend;callLabels[d]=w.weekendLabel;if(Object.hasOwn(w,'weekendCredit'))callCredits[d]=w.weekendCredit;else delete callCredits[d]}
  else calls[d]??=''
 }
 const periods=archives.map(a=>{
  const list=(a.weeks||[]).map(w=>w.weekStart).sort()
  if(!list.length)return null
  const start=a.start||list[0],end=a.end||new Date(Date.parse(list.at(-1))+6*86400000).toISOString().slice(0,10)
  return valid(start)&&valid(end)&&start<=end?{start,end}:null
 }).filter(Boolean).sort((a,b)=>a.start.localeCompare(b.start))
 return {weeks,calls,callLabels,callCredits,periods,people:[...ids].sort()}
}
const types=['vacation','no_call','no_icu_week','no_gim_week','weekends_off','nephro_week_request','resp_week_request']
const endpoint=base + '/rest/v1/scheduler_state?id=eq.global_v2_20260630'
const valid=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&iso(v)===v
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Vancouver'}).format(new Date())
const requestId=r=>typeof r.id==='string'&&r.id.length>0&&r.id.length<=200?r.id:null
const own=(list,pid)=>list.filter(r=>r.personId===pid&&types.includes(r.type)&&valid(r.startDate)&&valid(r.endDate)).map(r=>({id:requestId(r),a:r.startDate,b:r.endDate,type:types.indexOf(r.type),status:r.status==='denied'?'Denied':r.status==='approved'?'Approved':'Pending'})).sort((a,b)=>a.a.localeCompare(b.a))
const reply=(body,status=200,type='text/plain')=>new Response(body,{status,headers:{'content-type':type,'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" }})
const json=x=>reply(JSON.stringify(x),200,'application/json')
async function submit(req,headers,pid){
 if(req.headers.get('Origin')!=='https://clittle1273.github.io'||req.headers.get('Content-Type')!=='application/json'||req.headers.get('X-PRH-Request')!=='submit')return reply('',403)
 const data=await req.json().catch(()=>null)
 if(!data||Object.keys(data).sort().join()!=='a,b,type')return reply('',400)
 const {a,b,type}=data
 if(!Number.isInteger(type)||!types[type]||!valid(a)||!valid(b)||a<=today()||b<a)return reply('',400)
 const day=new Date(a).getUTCDay(),days=(Date.parse(b)-Date.parse(a))/86400000
 if(type>=5&&(day!==1||days!==4)||type===4&&day>0&&days<6-day)return reply('',400)
 const current=await fetch(endpoint+'&select=updated_at,state',{headers,redirect:'error',method:'GET'})
 if(!current.ok)throw Error()
 const [{state,updated_at:version}]=await current.json()
 if(!state?.physicians?.some(p=>p.id===pid)||!Array.isArray(state.requests)||!Number.isFinite(Date.parse(version)))throw Error()
 if(state.requests.some(r=>r.personId===pid&&r.type===types[type]&&r.status!=='denied'&&r.startDate<=b&&(r.endDate||r.startDate)>=a))return reply('duplicate',409)
 const item={id:'req-'+crypto.randomUUID(),personId:pid,type:types[type],startDate:a,endDate:b,status:'approved',createdAt:new Date().toISOString()}
 state.requests.push(item)
 const updated_at=new Date(Math.max(Date.now(),Date.parse(version)+1)).toISOString()
 const r=await fetch(endpoint+'&select=updated_at&updated_at=eq.'+encodeURIComponent(version),{method:'PATCH',redirect:'error',headers:{...headers,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({state,updated_at})})
 if(!r.ok)throw Error()
 const result=await r.json()
 if(!result.length)return reply('changed',409)
 if(result.length!==1||!result[0].updated_at)throw Error()
 return json(own(state.requests,pid))
}
// Only the authenticated owner can remove a future request. Match the
// displayed request exactly and preserve the existing optimistic write guard.
async function cancelRequest(req,headers,pid){
 const data=await req.json().catch(()=>null)
 if(!data||Object.keys(data).sort().join()!=='a,b,id,type')return reply('',400)
 const {id,a,b,type}=data
 if(typeof id!=='string'||!id.length||id.length>200||!valid(a)||!valid(b)||a<=today()||b<a||!Number.isInteger(type)||!types[type])return reply('',400)
 const current=await fetch(endpoint+'&select=updated_at,state',{headers,redirect:'error',method:'GET'})
 if(!current.ok)throw Error()
 const [{state,updated_at:version}]=await current.json()
 if(!state?.physicians?.some(p=>p.id===pid)||!Array.isArray(state.requests)||!Number.isFinite(Date.parse(version)))throw Error()
 const matches=state.requests.map((r,i)=>({r,i})).filter(({r})=>r.personId===pid&&requestId(r)===id)
 if(matches.length!==1)return reply('changed',409)
 const {r,i}=matches[0]
 if(r.startDate!==a||r.endDate!==b||r.type!==types[type]||r.startDate<=today())return reply('changed',409)
 state.requests.splice(i,1)
 const updated_at=new Date(Math.max(Date.now(),Date.parse(version)+1)).toISOString()
 const resp=await fetch(endpoint+'&select=updated_at&updated_at=eq.'+encodeURIComponent(version),{method:'PATCH',redirect:'error',headers:{...headers,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({state,updated_at})})
 if(!resp.ok)throw Error()
 const result=await resp.json()
 if(!result.length)return reply('changed',409)
 if(result.length!==1||!result[0].updated_at)throw Error()
 return json(own(state.requests,pid))
}
const auth=base + '/auth/v1/'
const origin='https://clittle1273.github.io'
const normalize=email=>typeof email==='string'?email.trim().toLowerCase():''
const ids=['BB','BF','CD','CL','DC','DK','JK','JL','SM','TR']
const secret=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')
const isAdmin=pid=>pid==='CL'||pid==='JL'
 async function feed(req,member){
 if(!member||!ids.includes(member.pid))return reply('',404)
 const pid=member.pid
 const r=await fetch(endpoint+'&select=archives:state-%3EpublishedArchives,weeks:state-%3EpublishedWeeks,nightAssignments:state-%3EpublishedNightManual',{method:'GET',redirect:'error',headers:{...headers,'Cache-Control':'no-cache'}})
 if(!r.ok)return reply('',503)
 const [row]=await r.json()
 if(!Array.isArray(row?.archives)&&!Array.isArray(row?.weeks))return reply('',503)
 const {weeks,calls}=project(row,pid)
 const compact=d=>d.replaceAll('-','')
 const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z'
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//PRH//Physician schedule//EN','CALSCALE:GREGORIAN','X-WR-CALNAME:PRH Schedule - '+pid]
 for(const e of events(pid,weeks,calls,Object.keys(calls)))lines.push('BEGIN:VEVENT','UID:prh-'+pid+'-'+compact(e.a)+'-'+e.title.replaceAll(' ','')+'@prh.invalid','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+compact(e.a),'DTEND;VALUE=DATE:'+compact(add(e.b,1)),'SUMMARY:PRH '+e.title,'TRANSP:TRANSPARENT','END:VEVENT')
 return reply(req.method==='HEAD'?null:[...lines,'END:VCALENDAR',''].join('\r\n'),200,'text/calendar; charset=utf-8')
}
const date=d=>new Date(d+'T12:00:00Z'),add=(d,n)=>new Date(+date(d)+86400000*n).toISOString().slice(0,10),fmt=(d,options)=>date(d).toLocaleDateString('en-US',{...options,timeZone:'UTC'}),short=d=>fmt(d,{month:'short',day:'numeric'}),day=d=>date(d).getUTCDay(),month=d=>fmt(d,{month:'long',year:'numeric'}),span=(a,b)=>a===b?short(a):short(a)+' – '+short(b);
const names={OP1:'Outpatients 1',OP2:'Outpatients 2',OP3:'Outpatients 3',CAR1:'Cardiology 1',CAR2:'Cardiology 2',Resp:'Respirology',Nephro:'Nephrology'};
function events(p,weeks,calls,dates){
 const out=[];
 for(const w of weeks){
 for(const [k,v] of Object.entries(w.service))if(v===p)out.push({a:w.start,b:add(w.start,4),title:names[k]||k,type:'service'});
 if(w.weekend===p)out.push({a:add(w.start,5),b:add(w.start,6),title:'Weekend call',type:'sun'});
 }
 for(const d of dates)if(calls[d]===p&&day(d)>0&&day(d)<6)out.push({a:d,b:d,title:'Night call',type:'moon'});
 return out.sort((x,y)=>x.a.localeCompare(y.a));
}
async function call(env,path,data,bearer){
 const headers={apikey:Deno.env.get('SUPABASE_ANON_KEY'),'Content-Type':'application/json'}
 if(bearer)headers.Authorization='Bearer '+bearer
 return fetch(auth+path,{headers,method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,redirect:'error',signal:AbortSignal.timeout(12000)})
}
async function dashboard(req){
 const headers=service()
 const update=req.method==='POST'
 let url=endpoint+'&select=id,state,updated_at'
 const options={method:'GET',redirect:'error',headers}
 if(update){
  const {state,version}=await req.json()
  if(!state||typeof state!=='object'||Array.isArray(state)||!Array.isArray(state.physicians)||!state.physicians.length||typeof version!=='string'||!/^\d{4}-\d\d-\d\dT[\d:.+Z-]{8,28}$/.test(version)||!Number.isFinite(Date.parse(version)))return reply('',400)
  url=endpoint+'&select=updated_at&updated_at=eq.'+encodeURIComponent(version)
  headers['Content-Type']='application/json'
  headers.Prefer='return=representation'
  options.method='PATCH'
  options.body=JSON.stringify({state,updated_at:new Date(Math.max(Date.now(),Date.parse(version)+1)).toISOString()})
 }
 const result=await fetch(url,options)
 if(!result.ok)return reply('',503)
 const rows=await result.json()
 return rows.length===1?json(rows):reply('',update?409:503)
}
const enc=encodeURIComponent
async function rest(path,method='GET',value){
 const res=await fetch(base+'/rest/v1/'+path,{method,headers:{...headers,'Content-Type':'application/json',Prefer:'return=representation'},body:value?JSON.stringify(value):undefined,redirect:'error'})
 if(!res.ok){if(res.status===409)return [];throw Error('Database unavailable')}
 return res.json()
}
async function fingerprint(token){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
}
const validEmail=e=>e.length<=254&&/^[-a-z0-9._+]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e)
async function login(req,path){
 const data=await req.json(),email=normalize(data.email)
 const [m]=validEmail(email)?await rest('prh_members?select=pid,email,added&email=eq.'+enc(email)):[]
 if(!m||m.email!==email)return path==='/code'?json({sent:true}):reply('',401)
 const hits=await rest('rpc/prh_attempt','POST',{k:path+m.pid})
 if(hits>(path==='/code'?3:10))return reply('wait',429)
 if(path==='/code'){
  const r=await call(null,'otp',{email,create_user:true})
  if(r.status===429)return reply((await r.json()).code==='over_email_send_rate_limit'?'email_limit':'wait',429)
  return r.ok?json({sent:true}):reply('',503)
 }
 if(typeof data.code!=='string'||!/^\d{6,10}$/.test(data.code))return reply('',401)
 const r=await call(null,'verify',{email,token:data.code,type:'email'})
 if(!r.ok)return reply('',r.status===429?429:401)
 const session=await r.json()
 if(!session.access_token||!session.user?.email_confirmed_at||normalize(session.user.email)!==email)return reply('',401)
 await call(null,'logout?scope=local',{},session.access_token).catch(()=>{})
 const token=secret()
 await rest('prh_sessions?expires=lt.'+enc(new Date().toISOString()),'DELETE')
 const remember=data.remember===true
 const expires=new Date(Date.now()+(remember?720:12)*3600000).toISOString()
 const created=await rest('prh_sessions','POST',{pid:m.pid,fingerprint:await fingerprint(token),expires})
 const [current]=await rest('prh_members?select=added&pid=eq.'+m.pid)
 if(!created.length||current?.added!==m.added)return reply('',401)
 const res=json({pid:m.pid,remember,expires})
 res.headers.set('X-PRH-Session',token)
 return res
}
async function roster(data){
 const id=data.id,email=normalize(data.email)
 if(data.action!=='list'){
  if(!ids.includes(id)||id==='CL'||(id==='JL'&&data.action!=='rotate')||!validEmail(email))return reply('',400)
  let changed
  if(data.action==='enable')changed=await rest('prh_members','POST',{pid:id,email})
  else if(['rotate','revoke'].includes(data.action)&&typeof data.added==='string'){
   const q='prh_members?pid=eq.'+id+'&email=eq.'+enc(email)+'&added=eq.'+enc(data.added)
   changed=data.action==='rotate'?await rest(q,'PATCH',{feed:secret()}):await rest(q,'DELETE')
  }else return reply('',400)
  if(changed.length!==1)return reply('Check the address and reload the list.',409)
 }
 return json({results:await rest('prh_members?select=pid,email,added&pid=neq.CL&order=pid'),ids:ids.filter(id=>!isAdmin(id))})
}
const locumServices=['ICU','GIM','CAR1','CAR2','Resp','Nephro','OP1','OP2','OP3']
const locumFields=['id','generalLocum','coveringPhysician','weeklyCoverage','callDates','weekendDates']
const availability=l=>({...Object.fromEntries(locumFields.map(k=>[k,l[k]])),initials:validInitials(l.initials)?l.initials:''})
const dow=d=>new Date(d+'T12:00Z').getUTCDay()
function validAvailability(l,physicians){
 if(!l||Object.keys(l).filter(k=>k!=='initials').sort().join(',')!==[...locumFields].sort().join(',')||Object.hasOwn(l,'initials')&&!validInitials(l.initials))return false
 if(typeof l.generalLocum!=='boolean'||typeof l.coveringPhysician!=='string'||(l.generalLocum?l.coveringPhysician!=='':!physicians.some(p=>p.id===l.coveringPhysician)))return false
 const dates=(a,f)=>Array.isArray(a)&&a.length<=2000&&a.every(d=>valid(d)&&f(dow(d)))&&new Set(a).size===a.length
 return dates(l.callDates,d=>d>=1&&d<=5)&&dates(l.weekendDates,d=>d===6)&&Array.isArray(l.weeklyCoverage)&&l.weeklyCoverage.length<=1000&&new Set(l.weeklyCoverage.map(w=>w?.weekStart)).size===l.weeklyCoverage.length&&l.weeklyCoverage.every(w=>w&&Object.keys(w).sort().join(',')==='services,weekStart'&&valid(w.weekStart)&&dow(w.weekStart)===1&&Array.isArray(w.services)&&w.services.length>0&&new Set(w.services).size===w.services.length&&w.services.every(s=>locumServices.includes(s)))
}
async function locumState(req,pid){
 const current=await fetch(endpoint+'&select=state,updated_at',{headers,redirect:'error'})
 if(!current.ok)throw Error()
 const [{state,updated_at:version}]=await current.json()
 if(!Array.isArray(state?.locums)||!Array.isArray(state?.physicians)||!Number.isFinite(Date.parse(version)))throw Error()
 if(req.method==='GET'){
  return json([{updated_at:version,admin:isAdmin(pid),state:{
   locums:state.locums.map(l=>({...availability(l),identityKey:l.identityKey||'',name:String(l.name||l.id)})),
   physicians:state.physicians.map(p=>({id:p.id,name:String(p.name||p.id)})),
   settings:{scheduleStart:state.settings?.scheduleStart,scheduleEnd:state.settings?.scheduleEnd}
  }}])
 }
 const data=await req.json().catch(()=>null)
 if(!data||Object.keys(data).sort().join(',')!=='locums,version'||!Array.isArray(data.locums)||data.locums.length===0||data.locums.length>state.locums.length)return reply('',400)
 if(data.version!==version)return reply('changed',409)
 const seen=new Set()
 for(const l of data.locums){
  const previous=state.locums.find(p=>p.id===l?.id)
  if(!previous||seen.has(l.id)||!validAvailability(l,state.physicians))return reply('',400)
  seen.add(l.id)
  const patch=availability(l);if(!Object.hasOwn(l,'initials'))delete patch.initials;else if(patch.initials!==previous.initials||patch.initials&&!previous.identityKey)patch.identityKey=patch.initials?crypto.randomUUID():'';Object.assign(previous,patch)
 }
 const initials=state.locums.map(l=>l.initials).filter(Boolean);if(new Set(initials).size!==initials.length)return reply('Duplicate locum initials',400);
 const updated_at=new Date(Math.max(Date.now(),Date.parse(version)+1)).toISOString()
 const r=await fetch(endpoint+'&select=updated_at&updated_at=eq.'+encodeURIComponent(version),{method:'PATCH',redirect:'error',headers:{...headers,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({state,updated_at})})
 if(!r.ok)throw Error()
 const rows=await r.json()
 return rows.length===1?json(rows):reply('changed',409)
}

const emailRecipients=createEmailRecipients({rest,reply,json,validEmail,digest:fingerprint,loadLocums:async()=>{const r=await fetch(endpoint+'&select=state',{headers,redirect:'error'});if(!r.ok)throw Error();const [row]=await r.json();return row.state.locums||[]}});
const notifyPublication=createNotifier({rest,reply,json,digest:fingerprint,validEmail,env:k=>Deno.env.get(k),send:(...args)=>fetch(...args),loadState:async()=>{
 const r=await fetch(endpoint+'&select=state',{headers,redirect:'error'});if(!r.ok)throw Error('Database unavailable');const rows=await r.json();if(rows.length!==1||!rows[0].state)throw Error('State unavailable');return rows[0].state;
}});
async function route(req){
 const path=new URL(req.url).pathname.replace(/^\/(?:functions\/v1\/)?prh-scheduler(?=\/)/,'')
 const key=path.match(/^\/feed\/([a-f0-9]{64})\.ics$/)?.[1]
 if(key&&['GET','HEAD'].includes(req.method)){
  const [member]=await rest('prh_members?select=pid&feed=eq.'+key)
  return feed(req,member)
 }
 if(req.headers.get('Origin')!==origin)return reply('',403)
 if(req.method==='OPTIONS')return new Response(null,{status:204})
 const post=req.method==='POST'
 if(post?(req.headers.get('Content-Type')!=='application/json'||req.headers.get('X-PRH-Request')!=='submit'):req.method!=='GET')return reply('',403)
 if(post&&['/verify','/code'].includes(path))return login(req,path)
 const token=req.headers.get('x-prh-session')||''
 if(!/^[a-f0-9]{64}$/.test(token))return reply('',401)
 const q='prh_sessions?fingerprint=eq.'+await fingerprint(token)
 if(post&&path==='/logout'){await rest(q,'DELETE');return json({signedOut:true})}
 const [session]=await rest(q+'&select=pid&expires=gt.'+enc(new Date().toISOString()))
 const pid=session?.pid
 if(!ids.includes(pid))return reply('',401)
 if(post&&path==='/email-recipients')return isAdmin(pid)?emailRecipients(req,pid):reply('',403)
 if(post&&path==='/publication-notify')return isAdmin(pid)?notifyPublication(req,pid):reply('',403)
 if(path==='/locum-state')return locumState(req,pid)
 if(path==='/admin-state')return isAdmin(pid)?dashboard(req):reply('',403)
 if(post&&path==='/members')return isAdmin(pid)?roster(await req.json()):reply('',403)
 if(!post&&path==='/calendar'){
  const [m]=await rest('prh_members?select=feed&pid=eq.'+pid)
  return m?json(base+'/functions/v1/prh-scheduler/feed/'+m.feed+'.ics'):reply('',401)
 }
 if(post&&path==='/cancel-request')return req.headers.get('X-PRH-Profile')===pid?cancelRequest(req,headers,pid):reply('',409)
 if(post&&path==='/requests')return req.headers.get('X-PRH-Profile')===pid?submit(req,headers,pid):reply('',409)
 if(post||path!=='/published')return reply('',404)
 const r=await fetch(endpoint+'&select=archives:state-%3EpublishedArchives,weeks:state-%3EpublishedWeeks,nightAssignments:state-%3EpublishedNightManual,requests:state-%3Erequests',{headers,redirect:'error'})
 if(!r.ok)throw Error()
 const [row]=await r.json()
 if(!Array.isArray(row.archives)&&!Array.isArray(row.weeks))throw Error()
 return json({...project(row,pid),pid,admin:isAdmin(pid),requests:own(row.requests||[],pid)})
}
Deno.serve(async req=>{
 let res
 try{res=await route(req)}catch{res=reply('Unavailable',503)}
 for(const [k,v] of Object.entries({'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'content-type,x-prh-request,x-prh-profile,x-prh-session','Access-Control-Expose-Headers':'x-prh-session','Cache-Control':'no-store','Vary':'Origin'}))res.headers.set(k,v)
 return res
})
