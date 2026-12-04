const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app.v20260325.js','utf8');

for(const alreadyInitialized of [false,true]) test(`Russo awaits Google restoration and reuses Firestore (existing=${alreadyInitialized})`,async()=>{
  const start=source.indexOf('const app_fb =');
  const end=source.indexOf('const ordersCol =',start);
  let release;
  const ready=new Promise(resolve=>{release=resolve;});
  const app={name:'[DEFAULT]'},db={},events=[];
  const auth={currentUser:null,authStateReady:()=>ready};
  let firestore=alreadyInitialized?db:null;
  const window={dispatchEvent:e=>events.push(e.type)};
  const run=vm.runInNewContext(`(async()=>{${source.slice(start,end)}})()`,{
    window,Event,console,firebaseConfig:{},getApps:()=>[app],initializeApp:()=>assert.fail('duplicate app'),
    getAuth:()=>auth,browserLocalPersistence:{},setPersistence:async()=>{},
    getFirestore:a=>{assert.equal(a,app);assert.equal(auth.currentUser.uid,'google-user');return firestore??=db;}
  });
  await Promise.resolve();
  assert.equal(window.DoseRussoStockDatabase,undefined);
  auth.currentUser={uid:'google-user',isAnonymous:false};release();await run;
  assert.equal(window.DoseRussoStockDatabase,db);
  assert.deepEqual(events,['dose-russo-db-ready']);
});

test('Russo does not independently replace the restored session or purge active caches',()=>{
  const init=source.slice(source.indexOf('const init = () =>'));
  assert.doesNotMatch(init,/signInAnonymously/);
  assert.doesNotMatch(source,/initializeFirestore|deleteDatabase/);
});

test('favorites refresh when real catalogue and cart render, including late adapters',()=>{
  for(const name of ['renderMenu','renderCart']){
    const body=source.slice(source.indexOf(`function ${name}() {`),source.indexOf(`function ${name}() {`)+180);
    let refreshed=0;
    const call=body.match(/window\.DoseUX\?\.refresh\(\);/);
    assert.ok(call);
    vm.runInNewContext(call[0],{window:{DoseUX:{refresh(){refreshed++;}}}});
    assert.equal(refreshed,1);
    vm.runInNewContext(call[0],{window:{}});
  }
});
