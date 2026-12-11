const {test}=require('node:test');const assert=require('node:assert/strict');
const {createScheduledOrder,prepare}=require('../russo-scheduled-orders');
const {runBatch}=require('../russo-batch');
const request=()=>({auth:{uid:'user-1',token:{email:'user@dos.design',email_verified:true,firebase:{sign_in_provider:'google.com'}}},data:{requestId:'request-1234567890',scheduledDate:'2026-12-03',items:[{name:'Panino',price:3.5}],total:3.5}});
function database(initial={}){
 const store=new Map(Object.entries(initial));
 const doc=path=>({path});
 const collection=name=>{const filters=[];let cap=Infinity;const q={where(...f){filters.push(f);return q;},orderBy(){return q;},limit(n){cap=n;return q;},get:async()=>read(q),name,filters,get cap(){return cap;}};return q;};
 function read(ref){
  if(ref.path)return {exists:store.has(ref.path),data:()=>store.get(ref.path)};
  const docs=[...store].filter(([key,value])=>key.startsWith(ref.name+'/')&&ref.filters.every(([field,op,want])=>op==='=='?value[field]===want:op==='>='?value[field]>=want:value[field]<want)).slice(0,ref.cap).map(([key,value])=>({id:key.split('/')[1],data:()=>value}));return {docs,size:docs.length};
 }
 return {store,doc,collection,runTransaction:async fn=>{const writes=[];const result=await fn({get:async ref=>read(ref),set:(ref,data)=>writes.push(()=>store.set(ref.path,data)),update:(ref,data)=>writes.push(()=>store.set(ref.path,{...store.get(ref.path),...data}))});writes.forEach(fn=>fn());return result;}};
}
test('scheduled callable: owned deferred order, idempotent retries and no client confirmation fields',async()=>{
 const db=database(),r=request(),now=new Date('2026-12-02T15:00:00Z');r.data.confirmationStatus='CONFIRMED';
 const one=await createScheduledOrder({db,request:r,now,serverTimestamp:()=>now});
 const two=await createScheduledOrder({db,request:r,now,serverTimestamp:()=>now});
 assert.equal(one.id,two.id);assert.equal(db.store.size,1);
 const saved=db.store.get('orders/'+one.id);assert.equal(saved.uid,'user-1');assert.equal(saved.paymentStatus,'deferred');assert.equal(saved.confirmationStatus,undefined);
 r.data.items[0].name='Changed';await assert.rejects(createScheduledOrder({db,request:r,now}),{code:'already-exists'});
});
test('scheduled callable rejects unverified users, weekends, past dates, closures and totals mismatch',async()=>{
 const now=new Date('2026-12-02T15:00:00Z');
 for(const day of ['2026-12-02','2026-12-01','2026-12-05','2026-02-30']){const r=request();r.data.scheduledDate=day;assert.throws(()=>prepare(r,now));}
 const r=request();r.auth.token.email_verified=false;assert.throws(()=>prepare(r,now));
 const bad=request();bad.data.total=0.01;assert.throws(()=>prepare(bad,now));
 const db=database({'app_config/russo_service_calendar':{closedDates:['2026-12-03']}});
 await assert.rejects(createScheduledOrder({db,request:request(),now}),{code:'failed-precondition'});
});
for(const regularTotal of [10,20])test(`batch includes prior-day reservation and records decision atomically: ${regularTotal}`,async()=>{
 const scheduled={...prepare(request(),new Date('2026-12-02T15:00:00Z')),createdAt:new Date('2026-12-02T15:00:00Z')};
 const db=database({'orders/reservation':scheduled,'orders/standard':{supplierId:'russo',email:'other@dos.design',total:regularTotal,createdAt:new Date('2026-12-03T08:30:00Z')},'orders/tomorrow':{...scheduled,scheduledDate:'2026-12-04'}});
 const now=new Date('2026-12-03T09:30:00Z'),mails=[];
 const options={db,scheduledAt:now,clock:()=>now,serverTimestamp:()=>now,transporter:{sendMail:async m=>{mails.push(m);return {accepted:m.to};}}};
 const result=await runBatch(options);assert.equal(result.orderCount,2);assert.equal(result.totalCents,regularTotal*100+350);
 const decision=regularTotal>=20?'CONFIRMED':'NOT_CONFIRMED';const order=db.store.get('orders/reservation');
 assert.equal(order.confirmationStatus,decision);assert.equal(order.scheduledBatchProcessed,true);assert.equal(order.confirmationBatchId,'2026-12-03_russo');
 assert.equal(order.paymentStatus,regularTotal>=20?'pending':'cancelled');
 assert.equal(db.store.get('orders/tomorrow').status,'scheduled');
 assert.equal((await runBatch(options)).status,'ALREADY_PROCESSED');assert.equal(mails.length,3);
});
test('uncertain SMTP outcome leaves reservation deferred and payment locked',async()=>{
 const now=new Date('2026-12-03T09:30:00Z');const db=database({'orders/reservation':{...prepare(request(),new Date('2026-12-02T15:00:00Z')),total:25,createdAt:new Date('2026-12-02T15:00:00Z')}});
 await assert.rejects(runBatch({db,scheduledAt:now,clock:()=>now,transporter:{sendMail:async()=>{throw Error('timeout');}}}));
 assert.equal(db.store.get('orders/reservation').paymentStatus,'deferred');assert.equal(db.store.get('orders/reservation').scheduledBatchProcessed,undefined);
});

test('threshold summary reveals only totals and includes reservations from 09:00 Rome',async()=>{
 const {readThreshold}=require('../russo-scheduled-orders');
 const db=database({'orders/reservation':{...prepare(request(),new Date('2026-12-02T15:00:00Z')),createdAt:new Date('2026-12-02T15:00:00Z')}});
 // The read-only SDK API has the same document snapshot as the transactional test adapter.
 const originalDoc=db.doc;db.doc=path=>({...originalDoc(path),get:async()=>({data:()=>db.store.get(path)})});
 const before=await readThreshold({db,auth:request().auth,now:new Date('2026-12-03T07:55:00Z')});
 const after=await readThreshold({db,auth:request().auth,now:new Date('2026-12-03T08:05:00Z')});
 assert.equal(before.totalCents,0);assert.equal(after.totalCents,350);assert.equal(after.missingCents,1650);
 assert.equal(after.status,'STATO_IN_ATTESA');assert.equal(JSON.stringify(after).includes('user@'),false);
});

test('recovery batches require explicit decision and never imply cancellation',async()=>{
 const {readThreshold}=require('../russo-scheduled-orders');
 for(const [decision,status] of [[undefined,'STATO_IN_ATTESA'],['CONFIRMED','STATO_CONFERMATO'],['NOT_CONFIRMED','STATO_NON_CONFERMATO']]){
  const db=database({'daily_batches/2026-12-03_russo':{status:'PROCESSED',totalCents:1700,decision}});
  const original=db.doc;db.doc=path=>({...original(path),get:async()=>({data:()=>db.store.get(path)})});
  const result=await readThreshold({db,auth:request().auth,now:new Date('2026-12-03T10:00:00Z')});
  assert.equal(result.status,status);assert.equal(result.totalCents,1700);
 }
});

test('processed manual recovery never resends email or modifies orders',async()=>{
 const now=new Date('2026-12-10T10:00:00Z');
 const batch={status:'PROCESSED',mode:'MANUAL_RECOVERY_V1',decision:'CONFIRMED',totalCents:1700,deliveryStatus:'ACCEPTED',acceptedRecipients:['already@dos.design']};
 const db=database({'daily_batches/2026-12-10_russo':batch});
 let sent=0;
 const result=await runBatch({db,scheduledAt:now,clock:()=>now,transporter:{sendMail:async()=>{sent++;throw Error('must not send');}}});
 assert.equal(result.status,'ALREADY_PROCESSED');assert.equal(sent,0);
 assert.deepEqual(db.store.get('daily_batches/2026-12-10_russo'),batch);
});
