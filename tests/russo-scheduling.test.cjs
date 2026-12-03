const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../shared/russo-scheduling.cjs');
test('Russo countdown does not disable future reservations after cutoff in production mode',()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const code=fs.readFileSync(require('node:path').join(__dirname,'../shared/checkout-utils.js'),'utf8');
 for(const [day,disabled] of [['2026-12-03',false],['2026-12-02',true]]){
  const button={disabled:false},banner={setAttribute(){}};
  const document={readyState:'complete',createElement:()=>banner,querySelector:()=>({prepend(){}}),getElementById:()=>({value:day}),querySelectorAll:()=>[button]};
  class Clock extends Date {static now(){return Date.parse('2026-12-02T15:00:00Z');}}
  const sandbox={document,Date:Clock,Intl,URL,location:{pathname:'/russo/',href:'http://localhost/russo/'},DoseRussoScheduling:S,setInterval(){},clearInterval(){}};
  vm.runInNewContext(code,sandbox);
  assert.equal(button.disabled,disabled);
  assert.equal(banner.hidden,!disabled);
 }
 const app=fs.readFileSync(require('node:path').join(__dirname,'../app.v20260325.js'),'utf8');
 const refresh=app.slice(app.indexOf('function refreshDeliverySelection()'),app.indexOf('const isTodayOrderWindowOpen'));
 const button={disabled:true},input={value:'2026-12-02',setCustomValidity(){}};
 const sandbox={window:{DoseRussoScheduling:S},state:{orderSubmitting:false},isLocalE2E:false,
  scheduleNow:()=>new Date('2026-12-02T15:00:00Z'),deliverySelection:()=>S.validateDeliveryDate(input.value,'2026-12-02T15:00:00Z'),
  document:{getElementById:id=>id==='russo-delivery-date'?input:null,querySelectorAll:selector=>selector.includes('send-order')?[button]:[]}};
 vm.createContext(sandbox);vm.runInContext(refresh,sandbox);sandbox.refreshDeliverySelection();assert.equal(button.disabled,true);
 input.value='2026-12-03';sandbox.refreshDeliverySelection();assert.equal(button.disabled,false);
 input.value='2026-12-02';sandbox.refreshDeliverySelection();assert.equal(button.disabled,true);
});
test('Russo scheduling: future weekday allowed at 16:00 without immediate payment',()=>{
 const o=S.scheduledFields('2026-12-03','2026-12-02T15:00:00Z');
 assert.equal(o.status,'scheduled');assert.equal(o.paymentStatus,'deferred');
 assert.equal(S.canPayScheduled(o,null,'2026-12-02T15:00:00Z'),false);
});
test('Russo scheduling: past, weekend, impossible dates and same-day cutoff rejected',()=>{
 for(const day of ['2026-12-01','2026-12-05','2026-12-06','2026-02-30','bad'])assert.equal(S.validateDeliveryDate(day,'2026-12-02T08:00:00Z').valid,false);
 assert.equal(S.validateDeliveryDate('2026-12-02','2026-12-02T09:29:59Z').valid,true);
 assert.equal(S.validateDeliveryDate('2026-12-02','2026-12-02T09:30:00Z').reason,'cutoff');
 assert.equal(S.validateDeliveryDate('2026-12-08','2026-12-02T08:00:00Z',['2026-12-08']).reason,'not_served');
});
test('Russo scheduling: visible from 09:00 Rome only on delivery date, summer and winter',()=>{
 for(const [day,before,after] of [['2026-12-03','2026-12-03T07:55:00Z','2026-12-03T08:05:00Z'],['2027-07-01','2027-07-01T06:55:00Z','2027-07-01T07:05:00Z']]){
  const o={supplierId:'russo',isScheduled:true,scheduledDate:day};
  assert.equal(S.isOperational(o,day,before),false);assert.equal(S.isOperational(o,day,after),true);
  assert.equal(S.isOperational({...o,supplierId:'pagnottella'},day,after),false);
 }
});
test('Russo scheduling: payment requires matching processed batch and server confirmation',()=>{
 const order={supplierId:'russo',isScheduled:true,scheduledDate:'2026-12-03',confirmationStatus:'CONFIRMED',confirmationBatchId:'2026-12-03_russo',paymentStatus:'deferred'};
 const batch={supplierId:'russo',day:'2026-12-03',status:'PROCESSED',decision:'CONFIRMED'};
 assert.equal(S.canPayScheduled(order,batch,'2026-12-03T09:29:59Z'),false);
 assert.equal(S.canPayScheduled(order,batch,'2026-12-03T09:30:00Z'),true);
 for(const patch of [{status:'PROCESSING'},{decision:'NOT_CONFIRMED'},{day:'2026-12-04'}])assert.equal(S.canPayScheduled(order,{...batch,...patch},'2026-12-03T10:00:00Z'),false);
 for(const patch of [{confirmationStatus:null},{confirmationBatchId:'other'},{paymentStatus:'paid'},{status:'cancelled'}])assert.equal(S.canPayScheduled({...order,...patch},batch,'2026-12-03T10:00:00Z'),false);
});

function scheduledCheckout({save,storageFails=false,valid=true}={}) {
 const fs=require('node:fs'),vm=require('node:vm');
 const source=fs.readFileSync(require('node:path').join(__dirname,'../app.v20260325.js'),'utf8');
 const code=source.slice(source.indexOf('async function confirmScheduledOrder()'),source.indexOf('function showOrderConfirm(summary)'));
 const events=[],state={pendingOrder:{isScheduled:true,scheduledDate:'2026-12-03',total:7,items:[{name:'Panino',price:7}]},cart:[{name:'Panino',price:7}]};
 const elements={'order-send-check':{checked:true},'order-send-submit':{},'cart-count':{},'russo-payment-status':{}};
 const c={state,console:{warn(){}},document:{getElementById:id=>elements[id]},
  scheduleNow:()=>new Date('2026-12-02T15:00:00Z'),russoOrderSending:false,russoOrderSaved:false,
  window:{DoseRussoScheduling:{validateDeliveryDate:()=>({valid,isScheduled:true})},toast:msg=>events.push(msg),DoseCartSync:{confirm(){if(storageFails)throw Error('offline');}}},
  createRussoOrder:async()=>{events.push('save');return save?save():{id:'reservation'};},
  dailyRussoCart:{clear(){if(storageFails)throw Error('quota');}},sessionStorage:{removeItem(){if(storageFails)throw Error('storage');}},RUSSO_PENDING_CHECKOUT_KEY:'pending',
  closeSendConfirm(){},renderCart(){},showOrderConfirm:()=>events.push('receipt'),buildOrderConfirmSummary:()=>({}),syncMyOrders(){},orderSaveErrorMessage:()=> 'not_saved'};
 vm.createContext(c);vm.runInContext(code,c);
 return {state,events,elements,c,run:()=>c.confirmScheduledOrder()};
}
test('isolated scheduled checkout saves once and shows deferred receipt, without payment or immediate notification',async()=>{
 let release;const h=scheduledCheckout({save:()=>new Promise(resolve=>{release=resolve;})});
 const pending=h.run();await h.run();assert.deepEqual(h.events,['save']);
 release({id:'reservation'});await pending;await h.run();
 assert.equal(h.events.filter(e=>e==='save').length,1);assert.equal(h.state.cart.length,0);
 assert.equal(h.state.pendingOrder,null);assert.match(h.elements['russo-payment-status'].textContent,/non pagare ora/);
 assert.equal(h.c.russoOrderSaved,true);assert.equal(h.state.orderSubmitting,false);
});
test('isolated scheduled checkout retains payload and cart after server failure',async()=>{
 const h=scheduledCheckout({save:()=>Promise.reject(Error('offline'))});await h.run();
 assert.equal(h.state.cart.length,1);assert.ok(h.state.pendingOrder);assert.equal(h.elements['order-send-submit'].disabled,false);
 assert.equal(h.events.includes('receipt'),false);assert.equal(h.c.russoOrderSaved,false);
});
test('isolated scheduled checkout cannot resubmit a saved reservation after local storage errors',async()=>{
 const h=scheduledCheckout({storageFails:true});await h.run();await h.run();
 assert.equal(h.events.filter(e=>e==='save').length,1);assert.equal(h.state.pendingOrder,null);assert.equal(h.state.cart.length,0);
 assert.match(h.elements['russo-payment-status'].textContent,/non pagare ora/);
});
test('isolated scheduled checkout rejects an expired date before server write',async()=>{
 const h=scheduledCheckout({valid:false});await h.run();
 assert.equal(h.events.includes('save'),false);assert.equal(h.state.cart.length,1);assert.ok(h.state.pendingOrder);
});
