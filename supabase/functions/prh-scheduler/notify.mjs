import {scheduleTables,attachments,individualAttachments} from './attachments.mjs';
import {archiveLocum,assignmentRows} from './locum-labels.mjs';
import {deliver} from './smtp2go.mjs';
const portal='https://clittle1273.github.io/Scheduler/';
const textFor=a=>'Hello,\n\nThe finalized PRH Internal Medicine schedule for '+a.start+' to '+a.end+' has been published. The master schedule and night call schedule are attached in PDF and Excel formats. Please use these files in place of any earlier version for this period.\n\nPlease sign in to the physician portal with your registered email and numerical code to check your individual calendar and confirm your assignments.\n'+portal+'\n\nIf you subscribe to your personal calendar, it will update the next time your calendar provider refreshes it. Otherwise, use the Calendar button in the portal to subscribe.\n\nThank you,\nPRH Internal Medicine Scheduling';
const externalText=(a,r)=>'Hello,\n\nThe finalized PRH Internal Medicine schedule for '+a.start+' to '+a.end+' is attached in PDF and Excel format. '+(r.scope==='individual'?'These files contain only your assignments.':'These files contain the master schedule and night calls.')+' Please replace any earlier version for this period. No app login is required.\n\nThank you,\nPRH Internal Medicine Scheduling';
const subjectFor=a=>'PRH Internal Medicine schedule published: '+a.start+' to '+a.end;
const key=(a,p)=>'prh_schedule_notifications?archive_id=eq.'+encodeURIComponent(a)+'&physician_id=eq.'+encodeURIComponent(p);
const statuses=['sending','accepted','rejected','uncertain'];
export function createNotifier({rest,loadState,reply,json,digest,validEmail,env,send=fetch}){
 async function context(archiveId){
  const s=await loadState(),a=s.publishedArchives?.find(x=>x.id===archiveId);
  if(!a)return null;
  const tables=scheduleTables(a),members=await rest('prh_members?select=pid,email'),people=s.physicians;
  if(!Array.isArray(people)||people.length===0||people.length>100)throw Error('Invalid roster');
  const seen=new Set(),addresses=new Set(),recipients=[],missing=[];
  for(const p of [...people].sort((a,b)=>a.id.localeCompare(b.id))){
   if(!/^[-A-Za-z0-9_]{1,32}$/.test(p.id)||seen.has(p.id))throw Error('Invalid roster');
   seen.add(p.id);
   const matches=members.filter(m=>m.pid===p.id);
   const address=matches.length===1?String(matches[0].email||'').trim().toLowerCase():'';
   if(!validEmail(address)||addresses.has(address)){missing.push(p.id);continue}
   addresses.add(address);recipients.push({pid:p.id,email:address,kind:'physician',scope:'master',label:p.id});
  }
  const skipped=[];
  const extras=await rest('prh_schedule_email_recipients?active=eq.true&order=id');
  for(const x of extras){
   if(!/^extra_[a-f0-9]{64}$/.test(x.id)||!validEmail(x.email)||!['master','individual'].includes(x.scope))throw Error('Invalid email-only recipient');
   if(addresses.has(x.email)){skipped.push({label:x.label,reason:'Address is already on the physician list'});continue}
   if(x.scope==='individual'){
    const l=archiveLocum(a,x.locum_id);
    if(!l||!l.initials||l.initials!==x.initials||!l.identityKey||l.identityKey!==x.identity_key||!assignmentRows(a,x.locum_id).length){skipped.push({label:x.label,reason:'No matching named locum assignments in this publication'});continue}
   }
   addresses.add(x.email);recipients.push({pid:x.id,email:x.email,kind:'email-only',scope:x.scope,label:x.label,locumId:x.locum_id,initials:x.initials,identityKey:x.identity_key});
  }
  const snapshot=await digest(JSON.stringify([a.id,a.start,a.end,a.publishedAt,tables]));
  const revision=await digest(JSON.stringify([snapshot,recipients,missing,skipped]));
  const ledger=await rest('prh_schedule_notifications?archive_id=eq.'+encodeURIComponent(a.id)+'&select=physician_id,status,snapshot,recipient_email');
  const publicRecipients=await Promise.all(recipients.map(async r=>{
   const recipientSnapshot=r.kind==='physician'?snapshot:await digest(JSON.stringify([snapshot,r.scope,r.locumId,r.initials,r.identityKey]));
   const x=ledger.find(l=>l.physician_id===r.pid||l.recipient_email===r.email);
   return {...r,recipientSnapshot,status:x?(x.snapshot!==recipientSnapshot||x.recipient_email!==r.email||x.physician_id!==r.pid?'changed':statuses.includes(x.status)?x.status:'uncertain'):'pending'};
  }));
  const enabled=env('PRH_NOTIFY_ENABLED')==='true'&&!!env('PRH_SMTP2GO_API_KEY')&&!!env('PRH_NOTIFY_FROM');
  return {a,tables,snapshot,revision,recipients:publicRecipients,missing,skipped,enabled};
 }
 return async function notification(req,pid){
  const input=await req.json().catch(()=>null);
  if(!input||typeof input.archiveId!=='string'||!/^pub_[0-9]{1,20}$/.test(input.archiveId)||!['preview','send','preview-recipient'].includes(input.action))return reply('',400);
  if(input.action==='preview'&&Object.keys(input).sort().join(',')!=='action,archiveId'||input.action!=='preview'&&Object.keys(input).sort().join(',')!=='action,archiveId,physicianId,revision')return reply('',400);
  const c=await context(input.archiveId);
  if(!c)return reply('Schedule is not saved and published.',409);
  if(input.action==='preview')return json({archiveId:c.a.id,start:c.a.start,end:c.a.end,revision:c.revision,recipients:c.recipients,missing:c.missing,skipped:c.skipped,enabled:c.enabled,subject:subjectFor(c.a),text:textFor(c.a),attachments:attachments(c.a,c.tables)});
  const r=c.recipients.find(r=>r.pid===input.physicianId);
  if(!r)return reply('',400);
  const files=()=>r.scope==='individual'?individualAttachments(c.a,r.locumId,r.initials):attachments(c.a,c.tables);
  const message=()=>r.kind==='physician'?textFor(c.a):externalText(c.a,r);
  if(input.action==='preview-recipient')return input.revision===c.revision?json({attachments:files(),text:message()}):reply('Refresh preview',409);
  // Recheck published snapshot and recipient roster for every individual message.
  if(!c.enabled)return reply('Email delivery is not configured.',503);
  if(c.revision!==input.revision||c.missing.length&&r.kind==='physician')return reply('Publication or physician roster changed; refresh the preview.',409);
  if(r.status==='accepted')return json({status:'accepted',already:true});
  if(!['pending','rejected'].includes(r.status))return reply('Delivery uncertain or recipient changed. Review before retrying.',409);
  const attempt=crypto.randomUUID(),where=key(c.a.id,r.pid);
  const row={archive_id:c.a.id,physician_id:r.pid,snapshot:r.recipientSnapshot,recipient_email:r.email,status:'sending',attempt_id:attempt,requested_by:pid,updated_at:new Date().toISOString()};
  let claim;
  if(r.status==='pending')claim=await rest('prh_schedule_notifications','POST',row);
  else claim=await rest(where+'&status=eq.rejected&snapshot=eq.'+r.recipientSnapshot+'&recipient_email=eq.'+encodeURIComponent(r.email),'PATCH',{status:'sending',attempt_id:attempt,requested_by:pid,updated_at:row.updated_at});
  if(claim.length!==1)return reply('Another administrator is processing this email. Refresh.',409);
  async function finish(status,providerId=null){
   const updated=await rest(where+'&attempt_id=eq.'+attempt+'&status=eq.sending','PATCH',{status,provider_id:providerId,updated_at:new Date().toISOString()});
   if(updated.length!==1)throw Error('Could not record delivery');
   return json({status});
  }
  // Stable ledger claim prevents repeat sending even beyond provider idempotency window.
  // A lost response remains uncertain; never automatically retry.
  try{
   const checked=await context(c.a.id);
   if(!checked||checked.revision!==c.revision||!checked.enabled)return await finish('rejected');
   const result=await deliver({env,send,to:r.email,subject:subjectFor(c.a),text:message(),attachments:files()});
   return finish(result.status,result.providerId??null);
  }catch{return finish('uncertain')}
 };
}
