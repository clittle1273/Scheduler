import {archiveLabel,assignmentRows} from './locum-labels.mjs';
// Server-side, deterministic exports from an immutable published archive.
// No remote imports, browser print dialogs, or draft data.
const enc=new TextEncoder(), bytes=s=>enc.encode(s);
const services=['ICU','GIM','CAR1','CAR2','Resp','Nephro','OP1','OP2','OP3','Echo'];
const add=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const date=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&add(d,0)===d;
const id=v=>{if(v==null||v==='')return 'Unfilled';if(typeof v!=='string'||!(/^[-a-zA-Z0-9 ._']{1,32}$/.test(v)||/^[A-Z]{2,5} \(L\)$/.test(v)))throw Error('Invalid assignment');return v};
export function scheduleTables(archive){
 if(!archive||!date(archive.start)||!date(archive.end)||archive.start>archive.end||!Array.isArray(archive.weeks)||!archive.weeks.length||archive.weeks.length>260||!Array.isArray(archive.nightAssignments))throw Error('Invalid archive');
 const weeks=[...archive.weeks].sort((a,b)=>a.weekStart.localeCompare(b.weekStart));
 const starts=new Set(),calls=new Map();
 for(const n of archive.nightAssignments){
  if(!date(n.date)||calls.has(n.date))throw Error('Invalid night assignment');
  calls.set(n.date,id(archiveLabel(archive,n.owner)));
 }
 const master=[['Week starting',...services,'Weekend']];
 const nights=[['Week starting','Mon','Tue','Wed','Thu','Fri','Sat','Sun']];
 for(const w of weeks){
  if(!date(w.weekStart)||new Date(w.weekStart+'T12:00:00Z').getUTCDay()!==1||starts.has(w.weekStart)||!w.services||w.weekStart>archive.end||add(w.weekStart,6)<archive.start)throw Error('Invalid week');
  starts.add(w.weekStart);
  const weekend=id(archiveLabel(archive,w.weekendOwner));
  master.push([w.weekStart,...services.map(s=>id(archiveLabel(archive,w.services[s]))),weekend]);
  nights.push([w.weekStart,...Array.from({length:7},(_,i)=>i>=5?weekend:(calls.get(add(w.weekStart,i))||'Unfilled'))]);
 }
 return [{name:'Master schedule',rows:master},{name:'Night call',rows:nights}];
}
const xml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');
const col=i=>String.fromCharCode(65+i);
const sheet=t=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="'+t.rows[0].length+'" width="15" customWidth="1"/></cols><sheetData>'+t.rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((c,j)=>'<c r="'+col(j)+(i+1)+'" t="inlineStr"'+(i===0?' s="1"':'')+'><is><t>'+xml(c)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData><autoFilter ref="A1:'+col(t.rows[0].length-1)+t.rows.length+'"/></worksheet>';
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0});
const crc=a=>{let n=0xffffffff;for(const b of a)n=crcTable[(n^b)&255]^(n>>>8);return (n^0xffffffff)>>>0};
function zip(files){
 const chunks=[],central=[];let offset=0,cdsize=0;
 for(const [filename,content] of Object.entries(files)){
  const name=bytes(filename),data=bytes(content),checksum=crc(data),h=new Uint8Array(30),v=new DataView(h.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(12,33,true);v.setUint32(14,checksum,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);
  const c=new Uint8Array(46),w=new DataView(c.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(14,33,true);w.setUint32(16,checksum,true);w.setUint32(20,data.length,true);w.setUint32(24,data.length,true);w.setUint16(28,name.length,true);w.setUint32(42,offset,true);
  chunks.push(h,name,data);central.push(c,name);offset+=h.length+name.length+data.length;cdsize+=c.length+name.length;
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,Object.keys(files).length,true);e.setUint16(10,Object.keys(files).length,true);e.setUint32(12,cdsize,true);e.setUint32(16,offset,true);
 const all=new Uint8Array(offset+cdsize+22);let i=0;for(const p of [...chunks,...central,end]){all.set(p,i);i+=p.length}return all;
}
export function workbook(tables){
 const pkg='http://schemas.openxmlformats.org/package/2006/relationships', doc='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const files={
 '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+tables.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>',
 '_rels/.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+doc+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
 'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="'+doc+'"><sheets>'+tables.map((t,i)=>'<sheet name="'+xml(t.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>',
 'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pkg+'">'+tables.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+doc+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(tables.length+1)+'" Type="'+doc+'/styles" Target="styles.xml"/></Relationships>',
 'xl/styles.xml':'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17696A"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
 };tables.forEach((t,i)=>files['xl/worksheets/sheet'+(i+1)+'.xml']=sheet(t));return zip(files);
}
const literal=s=>String(s).replaceAll('\\','\\\\').replaceAll('(','\\(').replaceAll(')','\\)');
export function pdf(tables,archive){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'],pages=[];
 const txt=(x,y,s,size=9,bold=false)=>'BT /F'+(bold?2:1)+' '+size+' Tf '+x+' '+y+' Td ('+literal(s)+') Tj ET\n';
 function addPage(content){
  content+='0.25 0.30 0.32 rg\n'+txt(24,18,'Unfilled = no assignment. Refer to the latest finalized schedule.',9);
  const stream=objects.push('<< /Length '+bytes(content).length+' >>\nstream\n'+content+'endstream');
  const p=objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+stream+' 0 R >>');pages.push(p);
 }
 function heading(name,label){
  return '0.08 0.23 0.25 rg\n'+txt(24,563,'PRH Internal Medicine | '+name,17,true)+txt(24,542,archive.start+' to '+archive.end+' | Published schedule',11)+txt(660,542,label,10);
 }
 function table(rows,y0){
  const n=rows[0].length,width=794,first=99,cw=(width-first)/(n-1);let content='';
  for(let i=0;i<rows.length;i++){
   const y=y0-i*20;
   content+=(i===0?'0.09 0.41 0.42':i%2?'0.95 0.97 0.97':'1 1 1')+' rg 24 '+(y-5)+' '+width+' 20 re f\n'+(i===0?'1 1 1':'0.08 0.16 0.18')+' rg\n';
   rows[i].forEach((s,j)=>{const x=j===0?28:28+first+(j-1)*cw,w=j===0?first:cw,size=Math.min(i===0?9:10,(w-9)/(Math.max(1,s.length)*0.62));content+=txt(x,y+2,s,Math.max(3.5,Math.round(size*10)/10),i===0)});
  }
  return content;
 }
 // Short schedules fit on one page; longer schedules repeat the column headings.
 if(tables.length===2&&tables.every(t=>t.rows.length<=10)){
  const y=506-tables[0].rows.length*20-31;
  addPage(heading('Published schedule','Page 1 of 1')+'0.08 0.23 0.25 rg\n'+txt(24,522,tables[0].name,11,true)+table(tables[0].rows,504)+'0.08 0.23 0.25 rg\n'+txt(24,y+17,tables[1].name,11,true)+table(tables[1].rows,y));
 }else for(const t of tables){
  const total=Math.ceil((t.rows.length-1)/23);
  for(let page=0;page<total;page++){
   const rows=[t.rows[0],...t.rows.slice(1+page*23,1+(page+1)*23)];
   addPage(heading(t.name,'Page '+(page+1)+' of '+total)+table(rows,510));
  }
 }
 objects[1]='<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map(p=>p+' 0 R').join(' ')+'] >>';
 let out='%PDF-1.4\n',offsets=[0];objects.forEach((o,i)=>{offsets.push(bytes(out).length);out+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const at=bytes(out).length;out+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+at+'\n%%EOF\n';return bytes(out);
}
const b64=a=>{let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)};
export function attachments(a,tables=scheduleTables(a)){
 const stem='PRH-schedule-'+a.start+'-to-'+a.end;
 return [{filename:stem+'.pdf',content:b64(pdf(tables,a))},{filename:stem+'.xlsx',content:b64(workbook(tables))}];
}

export function individualAttachments(a,locumId,initials){
 const rows=assignmentRows(a,locumId);
 if(!rows.length)throw Error('No assignments');
 const tables=[{name:'Assignments - '+initials,rows:[['Start','End','Assignment'],...rows]}];
 const stem='PRH-'+initials+'-schedule-'+a.start+'-to-'+a.end;
 return [{filename:stem+'.pdf',content:b64(pdf(tables,a))},{filename:stem+'.xlsx',content:b64(workbook(tables))}];
}
