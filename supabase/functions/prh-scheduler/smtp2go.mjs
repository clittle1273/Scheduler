// SMTP2GO's API accepts exactly one recipient per call. A lost response is never retried.
export async function deliver({env,send=fetch,to,subject,text,attachments}){
 const key=env('PRH_SMTP2GO_API_KEY'),sender=env('PRH_NOTIFY_FROM');
 if(!key||!sender)return {status:'rejected'};
 let resp;
 try {
  resp=await send('https://api.smtp2go.com/v3/email/send',{method:'POST',headers:{'X-Smtp2go-Api-Key':key,'Content-Type':'application/json'},body:JSON.stringify({sender,to:[to],subject,text_body:text,attachments:attachments.map(a=>({filename:a.filename,fileblob:a.content,mimetype:a.filename.endsWith('.pdf')?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))}),redirect:'error',signal:AbortSignal.timeout(12000)});
 }catch{return {status:'uncertain'}}
 const result=await resp.json().catch(()=>null),data=result?.data;
 if(!resp.ok)return {status:[400,401,403,404,422,429].includes(resp.status)?'rejected':'uncertain'};
 if(data?.succeeded===1&&data.failed===0&&typeof data.email_id==='string'&&data.email_id)return {status:'accepted',providerId:data.email_id.slice(0,200)};
 if(data?.succeeded===0&&data.failed===1)return {status:'rejected'};
 return {status:'uncertain'};
}
