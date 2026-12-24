'use strict';
window.PRHNotify={
 async open(archiveId,{awaitPublication=false}={}){
  if(document.querySelector('#prh-notify-dialog'))return;
  const dialog=document.createElement('dialog');dialog.id='prh-notify-dialog';dialog.className='inline-cell-editor';dialog.setAttribute('aria-labelledby','notify-title');
  dialog.style.cssText='width:min(720px,92vw);max-height:88vh;overflow:auto;padding:22px;border:1px solid var(--line);border-radius:14px;color:var(--text);background:var(--card,white)';
  dialog.innerHTML='<h2 id="notify-title" style="margin:0 0 12px">Notify recipients</h2><p id="notify-status" role="status" aria-live="polite">Checking saved publication…</p><div id="notify-preview"></div><div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px"><button type="button" class="btn" id="notify-close">Close</button><button type="button" class="btn" id="notify-reload">Refresh preview</button><button type="button" class="btn success" id="notify-send" disabled>Send emails</button><button type="button" class="btn" id="notify-external" disabled>Send email-only recipients</button></div>';
  document.body.append(dialog);dialog.showModal();
  const $=s=>dialog.querySelector(s),status=$('#notify-status'),body=$('#notify-preview'),send=$('#notify-send'),reload=$('#notify-reload'),close=$('#notify-close'),external=$('#notify-external');
  let busy=false,preview=null,generation=0;
  dialog.addEventListener('close',()=>{generation++;dialog.remove()});
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
  close.onclick=()=>dialog.close();
  const call=async data=>prhFetch('/publication-notify',{method:'POST',headers:{'Content-Type':'application/json','X-PRH-Request':'submit'},body:JSON.stringify({archiveId,...data}),signal:AbortSignal.timeout(30000)});
  const add=(tag,text,container=body)=>{const el=document.createElement(tag);el.textContent=text;container.append(el);return el};
  const names={pending:'Ready',accepted:'Accepted by email service',rejected:'Rejected — retry available',sending:'Sending / check before retry',uncertain:'Uncertain — check email service',changed:'Archive or address changed — review'};
  const download=a=>{
   const b=Uint8Array.from(atob(a.content),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([b],{type:a.filename.endsWith('.pdf')?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
   const link=document.createElement('a');link.href=url;link.download=a.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  function show(p){
   body.replaceChildren();add('h3',p.subject);const pre=add('p',p.text);pre.style.whiteSpace='pre-wrap';
   const f=add('div','');f.style.cssText='display:flex;flex-wrap:wrap;gap:8px';
   for(const attachment of p.attachments){const b=add('button','Preview '+(attachment.filename.endsWith('.pdf')?'PDF':'Excel'),f);b.className='btn';b.type='button';b.onclick=()=>download(attachment)}
   add('h3','Recipients ('+p.recipients.length+')');
   const list=add('ul','');list.style.cssText='padding-left:20px;overflow-wrap:anywhere';
   for(const r of p.recipients){
    const item=add('li',(r.label||r.pid)+' · '+r.email+' · '+(r.scope==='individual'?'Individual schedule':r.kind==='email-only'?'Master (no login)':'Physician')+' — '+(names[r.status]||'Review required'),list);
    if(r.kind==='email-only'){
     const btn=add('button','Preview files & email',item);btn.className='btn';btn.type='button';btn.onclick=async()=>{btn.disabled=true;try{const result=await call({action:'preview-recipient',physicianId:r.pid,revision:p.revision});if(!result.ok)throw Error();const sample=await result.json();const box=add('div','',item);add('p',sample.text,box).style.whiteSpace='pre-wrap';for(const a of sample.attachments){const b=add('button','Download '+(a.filename.endsWith('.pdf')?'PDF':'Excel'),box);b.type='button';b.onclick=()=>download(a)}btn.remove()}catch{status.textContent='Preview failed. Refresh and review.';btn.disabled=false}};
    }
   }
   if(p.skipped?.length)add('p','Not included: '+p.skipped.map(x=>x.label+' ('+x.reason+')').join('; ')).className='notice warn';
   if(p.missing.length)add('p','Missing registered email: '+p.missing.join(', ')+'. Resolve missing physician addresses before sending the full distribution. You may still send email-only recipients separately.').className='notice warn';
   if(!p.enabled)add('p','Email sending is disabled until the delivery service is configured. You can preview the attachments.').className='notice warn';
   if(p.recipients.some(r=>['uncertain','sending','changed'].includes(r.status)))add('p','Uncertain or changed messages will not be resent automatically. Check the email service before taking further action.').className='notice warn';
   add('p','Each recipient receives a separate email. Accepted means handed to the email service, not confirmed inbox delivery.').className='small';
   const remaining=p.recipients.filter(r=>['pending','rejected'].includes(r.status));
   send.textContent='Send '+remaining.length+' email'+(remaining.length===1?'':'s');
   send.disabled=!p.enabled||p.missing.length>0||remaining.length===0;
   external.disabled=!p.enabled||!remaining.some(r=>r.kind==='email-only');
  }
  async function load(wait=false,keepStatus=false){
   const n=++generation;preview=null;send.disabled=external.disabled=true;reload.disabled=true;
   if(!keepStatus)status.textContent=wait?'Waiting for the published schedule to save…':'Loading email preview…';
   for(let i=0;i<(wait?25:1);i++){
    try{
     const r=await call({action:'preview'});
     if(n!==generation||!dialog.open)return;
     if(r.status===409&&wait&&i<24){await new Promise(resolve=>setTimeout(resolve,400));continue}
     if(!r.ok)throw Error(r.status===409?'Publication has not been confirmed by the server. Refresh the schedule before sending.':r.status===401||r.status===403?'Your admin session expired. Sign in again.':'Cannot load the notification preview. No email was sent.');
     preview=await r.json();if(n!==generation||!dialog.open)return;show(preview);
     if(!keepStatus)status.textContent='Published schedule verified. Review the recipients and files before sending.';
     reload.disabled=false;return;
    }catch(e){if(n!==generation||!dialog.open)return;status.textContent=e.message||'Unable to load preview.';reload.disabled=false;return}
   }
  }
  reload.onclick=()=>load(false);
  async function sendBatch(onlyExternal){
   if(busy||!preview||(onlyExternal?external.disabled:send.disabled))return;
   const p=preview,recipients=p.recipients.filter(r=>['pending','rejected'].includes(r.status)&&(!onlyExternal||r.kind==='email-only'));
   if(!confirm('Send the finalized '+p.start+' to '+p.end+' schedule to '+recipients.length+' recipient'+(recipients.length===1?'':'s')+'?'))return;
   busy=true;send.disabled=external.disabled=reload.disabled=close.disabled=true;
   let accepted=0,rejected=0,uncertain=0,stopped=false;
   try{
    for(let i=0;i<recipients.length;i++){
     if(i>0)await new Promise(resolve=>setTimeout(resolve,650));
     const r=recipients[i];status.textContent='Processing '+(i+1)+' of '+recipients.length+' — '+(r.label||r.pid);
     try{
      const res=await call({action:'send',physicianId:r.pid,revision:p.revision});
      if(!res.ok){stopped=true;break}
      const result=await res.json();if(result.status==='accepted')accepted++;else if(result.status==='rejected')rejected++;else uncertain++;
     }catch{stopped=true;break}
    }
   }finally{
    busy=false;close.disabled=false;status.textContent=accepted+' accepted · '+rejected+' rejected · '+uncertain+' uncertain'+(stopped?' · interrupted; refresh and review before retrying.':'.');
    await load(false,true);
   }
  };
  send.onclick=()=>sendBatch(false);external.onclick=()=>sendBatch(true);
  await load(awaitPublication);
 }
};
