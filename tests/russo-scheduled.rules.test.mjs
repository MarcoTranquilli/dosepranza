import {test,after} from 'node:test';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,updateDoc,Timestamp} from 'firebase/firestore';
const env=await initializeTestEnvironment({projectId:'demo-russo-scheduled',firestore:{host:'127.0.0.1',port:8194,rules:readFileSync('FIRESTORE_RULES_ENTERPRISE.txt','utf8')}});
after(()=>env.cleanup());
await env.clearFirestore();
const claims={email:'staff@dos.design',email_verified:true,firebase:{sign_in_provider:'google.com'}};
const db=env.authenticatedContext('owner',claims).firestore();
const order={uid:'owner',supplierId:'russo',email:claims.email,total:5,items:[{name:'Panino',price:5}],createdAt:Timestamp.fromDate(new Date('2020-01-01'))};
test('client cannot create scheduled orders or forge processed confirmation',async()=>{
 for(const extra of [{isScheduled:true},{scheduledDate:'2026-12-03'},{scheduledBatchProcessed:true},{confirmationStatus:'CONFIRMED'},{confirmationBatchId:'2026-12-03_russo'}])await assertFails(setDoc(doc(db,'orders','forged'),{...order,...extra}));
 await assertSucceeds(setDoc(doc(db,'orders','standard'),order));
});
test('owner reads server reservation but cannot confirm it; other colleague cannot read it',async()=>{
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'orders','server'),{...order,isScheduled:true,scheduledDate:'2026-12-03',paymentStatus:'deferred'}));
 await assertSucceeds(getDoc(doc(db,'orders','server')));
 await assertFails(updateDoc(doc(db,'orders','server'),{scheduledBatchProcessed:true,paymentStatus:'pending'}));
 const other=env.authenticatedContext('other',claims).firestore();await assertFails(getDoc(doc(other,'orders','server')));
});
