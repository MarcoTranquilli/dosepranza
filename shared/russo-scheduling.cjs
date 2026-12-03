'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const sandbox={module:{exports:{}}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'russo-scheduling.js'),'utf8'),sandbox,{filename:'russo-scheduling.js'});
module.exports=sandbox.module.exports;
