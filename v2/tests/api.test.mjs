import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateAppsScriptEndpoint,BudgetApi} from '../dist-browser/browser/api.js';
test('Apps Script endpoint is restricted to HTTPS Google web-app URLs',()=>{
 assert.equal(validateAppsScriptEndpoint('https://script.google.com/macros/s/AbCdEf123/exec'),'https://script.google.com/macros/s/AbCdEf123/exec');
 assert.equal(validateAppsScriptEndpoint('https://script.google.com/macros/s/AbCdEf123/dev'),'https://script.google.com/macros/s/AbCdEf123/dev');
 for(const url of ['http://script.google.com/macros/s/id/exec','https://example.com/macros/s/id/exec','https://script.google.com/macros/u/0/s/id/exec','javascript:alert(1)','not a URL'])assert.throws(()=>validateAppsScriptEndpoint(url));
});
test('staging health is sent without a login or session credential',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{
  assert.equal(url,'https://script.google.com/macros/s/id/exec');
  assert.deepEqual(JSON.parse(options.body),{action:'health'});
  assert.equal(options.credentials,'omit');
  return new Response(JSON.stringify({ok:true,accessMode:'anonymous-synthetic'}));
 };
 try{assert.deepEqual(await new BudgetApi('https://script.google.com/macros/s/id/exec').health(),{ok:true,accessMode:'anonymous-synthetic'});}
 finally{globalThis.fetch=original;}
});
