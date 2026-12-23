(()=>{
 if(window.self!==window.top){document.documentElement.replaceChildren();throw Error("Open PRH Schedule directly")}
 const host='https://sptnpbtwlowhurtqhnqv.supabase.co/functions/v1/prh-scheduler';
 const key='prh.session.v1';
 window.prhFetch=async(path,options={})=>{
  const token=sessionStorage.getItem(key);
  const headers=new Headers(options.headers);
  if(token)headers.set('x-prh-session',token);
  const res=await fetch(host+path,{...options,headers,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  if(res.ok&&path==='/verify'){
   const session=res.headers.get('x-prh-session');
   if(!session)throw Error('Missing session');
   sessionStorage.setItem(key,session);
  }else if((res.status===401||path==='/logout')&&token===sessionStorage.getItem(key))sessionStorage.removeItem(key);
  return res;
 };
})();
