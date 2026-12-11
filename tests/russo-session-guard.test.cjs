const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const code=fs.readFileSync(require('node:path').join(__dirname,'../russo/russo-auth-guard.js'),'utf8');
for(const scenario of ['anonymous','failure','denied','allowed'])test(`Russo guard preserves navigation and cart: ${scenario}`,async()=>{
 let message='',redirects=0;
 const status={setAttribute(){},set textContent(v){message=v;}};
 const window={location:{replace(){redirects++;}},DoseSupplierAccess:{isFilePreview:()=>false,isE2E:()=>false,resolveSession:async()=>{if(scenario==='failure')throw Error('offline');return scenario==='anonymous'?null:{uid:'user'};},canAccessSupplier:async()=>scenario==='allowed'}};
 const document={readyState:'complete',getElementById:()=>null,createElement:()=>status,querySelector:()=>({prepend(){}})};
 vm.runInNewContext(code,{window,document,URLSearchParams,location:{search:''}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(redirects,0);
 assert.equal(Boolean(message),scenario!=='allowed');
});
