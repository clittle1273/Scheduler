const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
 try{
 const context=await browser.newContext({timezoneId:'America/Vancouver',serviceWorkers:'block'});
 let row={id:'sample',state:{requests:[{id:'x',personId:'P07',type:'vacation',startDate:'2028-02-01',endDate:'2028-02-03'}],publishedArchives:[{id:'old',start:'2025-01-01',end:'2025-01-05',weeks:[]}]},updated_at:'2026-01-01T00:00:00Z'};
 let errors=[],writes=0;
 await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.hostname==='test.invalid' && /^\/(admin|index|mobile_snapshot|physician|locum)\.html$|^\/(?:supabase|scheduler)\.js$/.test(url.pathname))
     return route.fulfill({path:'.'+url.pathname});
   if(!url.pathname.includes('/rest/v1/')) return route.abort();
   const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,PATCH,OPTIONS','Access-Control-Allow-Headers':'*'};
   if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
   if(req.method()==='PATCH'){
     if(url.searchParams.get('updated_at')!=='eq.'+row.updated_at)return route.fulfill({headers,json:[]});
     writes++;row={...row,...req.postDataJSON()};
   }else assert.equal(req.method(),'GET');
   return route.fulfill({json:[row],headers});
 });
 const page=await context.newPage();page.setDefaultTimeout(3500);
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 async function open(name){
   await page.goto('https://test.invalid/'+name+'.html');
   await page.waitForFunction(()=>window.SchedulerCloud?.getBootState());
   await page.waitForTimeout(120);
   const body=await page.locator('body').innerText();
   assert(body.length>10 && !/failed to render|ReferenceError|TypeError/.test(body),body.slice(0,240));
 }
 await open('admin');
 assert.equal(await page.evaluate(()=>AppState.loadState().publishedArchives.length),1);
 await page.fill('#adminStart','2027-01-04');await page.fill('#adminEnd','2027-01-31');
 await page.click('#generateBtn');await page.waitForTimeout(800);
 assert.equal(row.state.draftWeeks?.length,4);
 await page.evaluate(()=>AppState.removeRequest('x'));await page.waitForTimeout(750);
 assert.equal(row.state.requests.length,0);
 await open('admin');
 assert.equal(await page.evaluate(()=>AppState.loadState().draftNightManual.length),28);
 await page.click('#publishBtn');
 await page.waitForTimeout(750);
 assert.equal(row.state.publishedArchives.length,2);
 assert.equal(row.state.publishedArchives[1].nightAssignments.length,28);
 const sat=row.state.draftWeeks[0].weekendStart;
 await page.click('.side-nav button[data-tab=night]');
 await page.click('[data-night-date="'+sat+'"]');
 await page.selectOption('.inline-cell-select','P02');
 await page.click('.inline-save');
 await page.waitForTimeout(750);
 assert.equal(row.state.draftWeeks[0].weekendOwner,'P02');
 assert.deepEqual(row.state.draftNightManual.filter(n=>n.weekend&&n.weekStart==='2027-01-04').map(n=>n.owner),['P02','P02']);
 row.updated_at='2029-01-01T00:00:00Z';row.state.requests=[{id:'remote',personId:'P04',type:'vacation',startDate:'2029-02-01',endDate:'2029-02-04'}];
 assert(await page.evaluate(()=>SchedulerCloud.pullLatest('test')));
 assert.equal(await page.evaluate(()=>AppState.loadState().requests[0].id),'remote');
 for(const file of ['index','physician','locum','mobile_snapshot']){
   await page.setViewportSize({width:file==='mobile_snapshot'?390:1280,height:850});await open(file);
 }
 await open('admin');
 row.updated_at='2030-01-01T00:00:00Z';
 await page.evaluate(()=>AppState.removeRequest('remote'));
 await page.getByText('Cloud save failed',{exact:false}).waitFor();
 assert.equal(row.state.requests.length,1);assert.deepEqual(errors,[]);
 console.log('Mock browser tests passed',writes);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
