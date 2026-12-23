'use strict';
window.PRHAccess={render:async function manage(container,onUnauthorized){
 container.innerHTML='<div class="panel card"><div class="between section-title"><h2>Physician Access</h2><button class="btn" type="button" id="refreshMembers">Refresh access</button></div><p class="hint small">Administrators · CL and JL. Changes apply to this app only. No invitation emails are sent.</p><div id="list"></div><form id="enable"><label>Physician<select name="id" required></select></label><label>Registered email<input name="email" type="email" required autocomplete="off" autocapitalize="none"></label><button class="primary wide">Enable access</button></form><p role="status" id="message"></p></div>'
 const form=container.querySelector('#enable'),list=container.querySelector('#list'),message=container.querySelector('#message')
 container.onclick=e=>e.stopPropagation()
 let updating=false
 async function apply(action,item={}){
  if(updating)return
  updating=true;message.textContent='Checking access…';form.hidden=true
  try{
   const r=await prhFetch('/members',{method:'POST',headers:{'Content-Type':'application/json','X-PRH-Request':'submit'},body:JSON.stringify({action,...item}),signal:AbortSignal.timeout(20000)})
   if(r.status===401||r.status===403)return onUnauthorized()
   if(!r.ok){message.textContent=r.status===409?'Duplicate email or list changed. Refresh this tab.':'Unable to update. Check the address and refresh.';return}
   const {results,ids}=await r.json()
   list.replaceChildren()
   for(const row of results){
    const box=document.createElement('section')
    box.className='member'
    const label=document.createElement('strong')
    label.textContent=row.pid+' · '+row.email;box.append(label)
    for(const op of (row.pid==='JL'?['rotate']:['rotate','revoke'])){
     const b=document.createElement('button')
     b.type='button';b.className='btn';b.textContent=op==='rotate'?'Reset calendar link':'Revoke access'
     if(op==='revoke')b.classList.add('warn')
     b.onclick=()=>{if(confirm((op==='rotate'?'Replace the subscription link for ':'Revoke app and calendar access for ')+row.pid+'? The old link will stop working.'))apply(op,{id:row.pid,email:row.email,added:row.added})}
     box.append(b)
    }
    list.append(box)
   }
   const choices=ids.filter(id=>!results.some(r=>r.pid===id))
   form.elements.id.replaceChildren(new Option('Choose initials',''),...choices.map(id=>new Option(id,id)))
   form.elements.email.value='';form.hidden=!choices.length
   message.textContent=action==='list'?(results.length?'':'No additional physicians enabled.'):'Access list updated.'
  }catch{message.textContent='Could not confirm the change. Refresh to check.'}
  finally{updating=false}
 }
 form.onsubmit=e=>{e.preventDefault();const id=form.elements.id.value,email=form.elements.email.value.trim();if(confirm('Grant '+email+' access as '+id+'?'))apply('enable',{id,email})}
 container.querySelector('#refreshMembers').onclick=()=>apply('list');
 await apply('list')
}};
