'use strict';
window.PRHEmailRecipients={async render(root,locums){
 const $=q=>root.querySelector(q);
 const add=(node,tag,text)=>{const e=document.createElement(tag);e.textContent=text;node.append(e);return e};
 root.innerHTML='<div class="card"><div class="section-title"><h2>Email Recipients</h2></div><p class="small">Send published schedules to people who do not need an app account. Registered physicians are included separately.</p><form id="emailRecipientForm" class="top-inputs" style="display:flex;flex-wrap:wrap;align-items:end;gap:12px"><label>Name or role<input id="emailRecipientName" required maxlength="80" placeholder="Department secretary"></label><label>Email<input id="emailRecipientAddress" type="email" required maxlength="254"></label><label>Schedule<select id="emailRecipientScope"><option value="master">Master schedule</option><option value="individual">Individual locum schedule</option></select></label><label id="emailRecipientLocumWrap" hidden>Locum<select id="emailRecipientLocum"></select></label><button type="submit" class="btn success">Add recipient</button></form><p id="recipientStatus" role="status"></p><div id="recipientList"></div></div>';
 const named=locums.filter(l=>/^[A-Z]{2,5}$/.test(l.initials||'')&&l.identityKey);
 for(const l of named){const opt=add($('#emailRecipientLocum'),'option',l.initials+' (Locum)');opt.value=l.id}
 $('#emailRecipientScope').onchange=()=>{$('#emailRecipientLocumWrap').hidden=$('#emailRecipientScope').value!=='individual'};
 let busy=false;
 async function call(data){
  if(busy)return;busy=true;
  const status=$('#recipientStatus');status.textContent='Saving / loading…';
  const controls=[...root.querySelectorAll('button,input,select')].filter(e=>!e.disabled);controls.forEach(e=>e.disabled=true);
  try{
   const r=await prhFetch('/email-recipients',{method:'POST',headers:{'Content-Type':'application/json','X-PRH-Request':'submit'},body:JSON.stringify(data),signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error(r.status===403||r.status===401?'Admin session required.':r.status===409?'Recipient already exists or changed; refresh the tab.':'Unable to save or load recipients.');
   const result=await r.json();if(!root.isConnected)return;
   const list=$('#recipientList');list.replaceChildren();
   if(!result.recipients.length)add(list,'p','No email-only recipients yet.');
   for(const item of result.recipients){
    const row=add(list,'div','');row.className='list-item';row.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap';
    const label=add(row,'div','');add(label,'strong',item.label);add(label,'p',item.email+' · '+(item.scope==='master'?'Master schedule':item.initials+' individual schedule'));
    const remove=add(row,'button','Remove');remove.className='btn warn';remove.onclick=()=>{if(confirm('Remove '+item.label+' from future email distributions? Already sent mail cannot be recalled.'))call({action:'remove',id:item.id,version:item.updated_at})};
   }
   if(data.action==='add'){$('#emailRecipientForm').reset();$('#emailRecipientScope').onchange()}
   status.textContent=data.action==='list'?'':data.action==='add'?'Recipient added. No email or access granted.':'Recipient removed.';
  }catch(e){status.textContent=e.message||'Unable to confirm change. Refresh before retrying.'}finally{busy=false;controls.forEach(e=>e.disabled=false)}
 }
 $('#emailRecipientForm').onsubmit=e=>{
  e.preventDefault();const scope=$('#emailRecipientScope').value,l=named.find(l=>l.id===$('#emailRecipientLocum').value);
  if(scope==='individual'&&!l){$('#recipientStatus').textContent='Enter the locum’s initials on the Locum tab first.';return}
  call({action:'add',label:$('#emailRecipientName').value,email:$('#emailRecipientAddress').value,scope,locumId:scope==='individual'?l.id:'',initials:scope==='individual'?l.initials:'',identityKey:scope==='individual'?l.identityKey:''});
 };
 await call({action:'list'});
}};
