(()=>{
 if(window.self!==window.top){document.documentElement.replaceChildren();throw Error("Open PRH Schedule directly")}
 const host='https://sptnpbtwlowhurtqhnqv.supabase.co/functions/v1/prh-scheduler';
 const key='prh.session.v1',saved='prh.device.v1';
 function readDevice(){
  try{
   const item=JSON.parse(localStorage.getItem(saved));
   if(item?.until>Date.now())return item.token;
   if(item)localStorage.removeItem(saved);
  }catch{}
  return null;
 }
 let token=sessionStorage.getItem(key)||readDevice();
 function clear(old){
  if(token===old)token=null;
  if(sessionStorage.getItem(key)===old)sessionStorage.removeItem(key);
  if(old&&readDevice()===old)localStorage.removeItem(saved);
 }
 addEventListener('storage',e=>{
  if((!e.key||e.key===saved)&&!sessionStorage.getItem(key)&&token!==readDevice()){
   token=null;
   location.reload();
  }
 });
 window.prhFetch=async(path,options={})=>{
  const current=token;
  const headers=new Headers(options.headers);
  if(current)headers.set('x-prh-session',current);
  if(path==='/logout')clear(current);
  const res=await fetch(host+path,{...options,headers,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  if(res.ok&&path==='/verify'){
   const session=res.headers.get('x-prh-session');
   if(!session)throw Error('Missing session');
   clear(current);
   const {remember,expires}=await res.clone().json();
   if(remember&&Date.parse(expires)>Date.now()){
    try{localStorage.setItem(saved,JSON.stringify({token:session,until:Date.parse(expires)}))}
    catch{sessionStorage.setItem(key,session);alert('Your browser could only sign you in for this tab.')}
   }else sessionStorage.setItem(key,session);
   token=session;
  }else if(res.status===401&&current&&path!=='/verify')clear(current);
  return res;
 };
})();
