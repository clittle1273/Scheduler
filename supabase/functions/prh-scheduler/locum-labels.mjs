// Stable scheduling IDs are not renamed. Published snapshots preserve both label and fairness credit.
export const validInitials=v=>typeof v==='string'&&(/^[A-Z]{2,5}$/.test(v)||v==='');
export function archiveLocum(a,id){
 const entry=Array.isArray(a?.locumIdentities)?a.locumIdentities.find(l=>l.id===id):null;
 return entry&&/^LOC[0-9]+$/.test(id)&&validInitials(entry.initials)?entry:null;
}
export function archiveLabel(a,id){const l=archiveLocum(a,id);return l?.initials?l.initials+' (L)':id}
export function assignmentRows(a,id){
 const rows=[];
 const add=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
 const clip=(start,end,service)=>{start=start<a.start?a.start:start;end=end>a.end?a.end:end;if(start<=end)rows.push([start,end,service]);};
 for(const w of a.weeks||[]){
  for(const [service,owner] of Object.entries(w.services||{}))if(owner===id)clip(w.weekStart,w.weekEnd||add(w.weekStart,4),service);
  if(w.weekendOwner===id)clip(w.weekendStart||add(w.weekStart,5),w.weekendEnd||add(w.weekStart,6),'Weekend call');
 }
 for(const n of a.nightAssignments||[])if(n.owner===id&&[1,2,3,4,5].includes(new Date(n.date+'T12:00Z').getUTCDay()))clip(n.date,n.date,'Night call');
 return rows.sort((a,b)=>a[0].localeCompare(b[0])||a[2].localeCompare(b[2]));
}
