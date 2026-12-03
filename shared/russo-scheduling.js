(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.DoseRussoScheduling=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const formatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  function clock(now=new Date()){
    const date=new Date(now);
    if(!Number.isFinite(date.getTime()))throw new TypeError('Invalid clock');
    const p=Object.fromEntries(formatter.formatToParts(date).map(p=>[p.type,p.value]));
    return {day:`${p.year}-${p.month}-${p.day}`,seconds:Number(p.hour)*3600+Number(p.minute)*60+Number(p.second)};
  }
  function validDay(day){
    if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
    const date=new Date(day+'T12:00:00Z');
    return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;
  }
  function workingDay(day,closedDates=[]){
    if(!validDay(day))return false;
    const weekday=new Date(day+'T12:00:00Z').getUTCDay();
    return weekday!==0&&weekday!==6&&!closedDates.includes(day);
  }
  function validateDeliveryDate(day,now=new Date(),closedDates=[]){
    const current=clock(now);
    if(!validDay(day))return {valid:false,reason:'invalid_date'};
    if(day<current.day)return {valid:false,reason:'past_date'};
    if(!workingDay(day,closedDates))return {valid:false,reason:'not_served'};
    if(day===current.day&&current.seconds>=37800)return {valid:false,reason:'cutoff'};
    return {valid:true,isScheduled:day>current.day,scheduledDate:day};
  }
  function isOperational(order,selectedDay,now=new Date()){
    if(order?.supplierId!=='russo'||!validDay(selectedDay))return false;
    if([order.status,order.orderStatus].some(s=>/^(cancelled|canceled|annullato|void)$/i.test(s||'')))return false;
    if(order.isScheduled!==true)return false; // Standard orders keep their existing date selection.
    if(!workingDay(order.scheduledDate)||order.scheduledDate!==selectedDay)return false;
    const current=clock(now);
    return selectedDay<current.day||(selectedDay===current.day&&current.seconds>=32400);
  }
  function canPayScheduled(order,batch,now=new Date()){
    if(order?.supplierId!=='russo'||order.isScheduled!==true||!validDay(order.scheduledDate))return false;
    const current=clock(now);
    if(current.day<order.scheduledDate||(current.day===order.scheduledDate&&current.seconds<37800))return false;
    if(!batch && order.scheduledBatchProcessed === true) batch={supplierId:'russo',day:order.scheduledDate,status:'PROCESSED',decision:order.confirmationStatus};
    if([order.status,order.orderStatus,order.paymentStatus].some(s=>/^(cancelled|canceled|annullato|refunded|paid)$/i.test(s||'')))return false;
    // Both records must be server-owned confirmations for the same delivery batch.
    return batch?.supplierId==='russo'&&batch.day===order.scheduledDate&&batch.status==='PROCESSED'
      &&batch.decision==='CONFIRMED'&&order.confirmationStatus==='CONFIRMED'
      &&order.confirmationBatchId===`${order.scheduledDate}_russo`;
  }
  function scheduledFields(day,now=new Date(),closedDates=[]){
    const validation=validateDeliveryDate(day,now,closedDates);
    if(!validation.valid||!validation.isScheduled)throw new RangeError(validation.reason||'future_date_required');
    return {supplierId:'russo',isScheduled:true,scheduledDate:day,status:'scheduled',orderStatus:'scheduled',paymentStatus:'deferred'};
  }
  return {clock,validDay,workingDay,validateDeliveryDate,isOperational,canPayScheduled,scheduledFields};
});
