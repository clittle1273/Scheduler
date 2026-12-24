// Only the admin route may call this. Never writes to members/auth or carries an app-access flag.
export function createEmailRecipients({rest,reply,json,validEmail,digest,loadLocums}){
 return async (req,pid)=>{
  const d=await req.json().catch(()=>null);
  if(!d||!['list','add','remove'].includes(d.action))return reply('',400);
  const table='prh_schedule_email_recipients';
  if(d.action==='add'){
   if(Object.keys(d).sort().join(',')!=='action,email,identityKey,initials,label,locumId,scope')return reply('',400);
   const email=typeof d.email==='string'?d.email.trim().toLowerCase():'',label=typeof d.label==='string'?d.label.trim():'';
   if(!validEmail(email)||!label||label.length>80||/[\x00-\x1f<>]/.test(label)||!['master','individual'].includes(d.scope))return reply('',400);
   if(d.scope==='individual'?(!/^LOC[1-4]$/.test(d.locumId)||!/^[A-Z]{2,5}$/.test(d.initials)):(d.locumId!==''||d.initials!==''))return reply('',400);
   if(d.scope==='individual'){const loc=(await loadLocums()).find(l=>l.id===d.locumId&&l.initials===d.initials&&l.identityKey===d.identityKey);if(!loc||!d.identityKey||!/^[-a-f0-9]{36}$/.test(d.identityKey))return reply('Locum identity changed; refresh availability',409)}else if(d.identityKey!=='')return reply('',400);
   if((await rest('prh_members?select=pid&email=eq.'+encodeURIComponent(email))).length)return reply('Already a registered physician',409);
   const id='extra_'+await digest(email);
   const existing=await rest(table+'?id=eq.'+id);
   if(existing.length&&existing[0].active)return reply('Email already listed',409);
   const row={id,email,label,scope:d.scope,locum_id:d.locumId,initials:d.initials,identity_key:d.identityKey,active:true,updated_by:pid,updated_at:new Date().toISOString()};
   const saved=existing.length?await rest(table+'?id=eq.'+id+'&active=eq.false','PATCH',row):await rest(table,'POST',row);
   if(saved.length!==1)return reply('Recipient changed; refresh',409);
  }else if(d.action==='remove'){
   if(Object.keys(d).sort().join(',')!=='action,id,version'||typeof d.version!=='string'||!/^extra_[a-f0-9]{64}$/.test(d.id))return reply('',400);
   const changed=await rest(table+'?id=eq.'+d.id+'&active=eq.true&updated_at=eq.'+encodeURIComponent(d.version),'PATCH',{active:false,updated_at:new Date().toISOString(),updated_by:pid});
   if(changed.length!==1)return reply('Recipient changed; refresh',409);
  }else if(Object.keys(d).length!==1)return reply('',400);
  return json({recipients:await rest(table+'?active=eq.true&order=label')});
 };
}
