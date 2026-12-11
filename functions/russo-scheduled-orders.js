'use strict';
const {createHash} = require('node:crypto');
const error = code => Object.assign(new Error(code), {code});
function validateDate(day, now) {
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Rome'}).format(now);
  const date = new Date(`${day}T12:00:00Z`);
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.getTime())
    || date.toISOString().slice(0,10) !== day || day <= today || [0,6].includes(date.getUTCDay())) throw error('invalid-argument');
}
function prepare(request, now) {
  const {auth, data} = request;
  if (!auth || auth.token?.email_verified !== true || auth.token?.firebase?.sign_in_provider !== 'google.com'
    || !/^[^\s@]+@dos\.design$/i.test(auth.token.email || '')) throw error('permission-denied');
  validateDate(data?.scheduledDate, now);
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(data.requestId || '') || !Array.isArray(data.items) || !data.items.length || data.items.length > 100) throw error('invalid-argument');
  const items = data.items.map(item => {
    if (typeof item?.name !== 'string' || !item.name.trim() || item.name.length > 200
      || typeof item.price !== 'number' || !Number.isSafeInteger(Math.round(item.price * 100)) || item.price <= 0
      || item.price > 500 || (item.quantity != null && item.quantity !== 1) || (item.qty != null && item.qty !== 1)) throw error('invalid-argument');
    return {name:item.name.trim(),price:Math.round(item.price * 100)/100,details:String(item.details || '').slice(0,1000)};
  });
  const cents = items.reduce((sum,item) => sum + Math.round(item.price*100),0);
  if (!Number.isSafeInteger(cents) || typeof data.total !== 'number' || Math.round(data.total*100) !== cents) throw error('invalid-argument');
  return {uid:auth.uid,email:auth.token.email.trim().toLowerCase(),user:String(auth.token.name || auth.token.email).slice(0,200),
    supplierId:'russo',isScheduled:true,scheduledDate:data.scheduledDate,status:'scheduled',orderStatus:'scheduled',
    paymentStatus:'deferred',reconciled:false,orderType:'order',items,total:cents/100,
    allergies:String(data.allergies || '').slice(0,2000),posate:data.posate === 'Si' ? 'Si' : 'No'};
}
async function createScheduledOrder({db,request,now=new Date(),serverTimestamp=()=>new Date()}) {
  const order=prepare(request,now);
  const fingerprint=createHash('sha256').update(JSON.stringify(order)).digest('hex');
  const id='scheduled_'+createHash('sha256').update(`${request.auth.uid}:${request.data.requestId}`).digest('hex');
  const ref=db.doc(`orders/${id}`);
  return db.runTransaction(async tx=>{
    const existing=await tx.get(ref);
    if(existing.exists){if(existing.data().requestFingerprint!==fingerprint)throw error('already-exists');return {id,scheduledDate:order.scheduledDate};}
    const calendar=await tx.get(db.doc('app_config/russo_service_calendar'));
    if((calendar.data()?.closedDates || []).includes(order.scheduledDate))throw error('failed-precondition');
    tx.set(ref,{...order,requestFingerprint:fingerprint,createdAt:serverTimestamp()});
    return {id,scheduledDate:order.scheduledDate};
  });
}
module.exports={prepare,validateDate,createScheduledOrder};

async function readThreshold({db,auth,now=new Date()}) {
  if (!auth || auth.token?.email_verified !== true || auth.token?.firebase?.sign_in_provider !== 'google.com'
    || !/^[^\s@]+@dos\.design$/i.test(auth.token.email || '')) throw error('permission-denied');
  const {windowFor,summarize}=require('./russo-batch');
  const window=windowFor(now);
  const regular=await db.collection('orders').where('supplierId','==','russo').where('createdAt','>=',window.start).where('createdAt','<',window.cutoff).limit(1001).get();
  if(regular.size>1000)throw error('resource-exhausted');
  let docs=regular.docs.filter(d=>d.data().isScheduled!==true);
  if(now.getTime()>=window.cutoff.getTime()-90*60000){
    const scheduled=await db.collection('orders').where('supplierId','==','russo').where('scheduledDate','==',window.day).limit(401).get();
    if(scheduled.size>400)throw error('resource-exhausted');
    docs=docs.concat(scheduled.docs.filter(d=>d.data().isScheduled===true));
  }
  const summary=summarize(docs,window);
  const batch=await db.doc(`daily_batches/${window.day}_russo`).get();
  const decision=batch.data();
  const status=now>=window.cutoff&&decision?.status==='PROCESSED'
    ? decision.decision==='CONFIRMED'?'STATO_CONFERMATO':decision.decision==='NOT_CONFIRMED'?'STATO_NON_CONFERMATO':'STATO_IN_ATTESA' : 'STATO_IN_ATTESA';
  const totalCents=decision?.status==='PROCESSED'&&Number.isSafeInteger(decision.totalCents)&&decision.totalCents>=0?decision.totalCents:summary.totalCents;
  return {supplierId:'russo',day:window.day,totalCents,
    thresholdCents:2000,missingCents:Math.max(0,2000-totalCents),status,asOf:now.toISOString()};
}
module.exports.readThreshold=readThreshold;
