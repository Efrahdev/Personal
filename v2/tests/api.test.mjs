import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateAppsScriptEndpoint,BudgetApi} from '../dist-browser/browser/api.js';
test('Apps Script endpoint is restricted to HTTPS Google web-app URLs',()=>{
 assert.equal(validateAppsScriptEndpoint('https://script.google.com/macros/s/AbCdEf123/exec'),'https://script.google.com/macros/s/AbCdEf123/exec');
 assert.equal(validateAppsScriptEndpoint('https://script.google.com/macros/s/AbCdEf123/dev'),'https://script.google.com/macros/s/AbCdEf123/dev');
 for(const url of ['http://script.google.com/macros/s/id/exec','https://example.com/macros/s/id/exec','https://script.google.com/macros/u/0/s/id/exec','javascript:alert(1)','not a URL'])assert.throws(()=>validateAppsScriptEndpoint(url));
});
test('staging password is sent only in POST body, not URL or persistent storage',async()=>{
 const original=globalThis.fetch,password='test-only-password-123';
 globalThis.fetch=async(url,options)=>{
  assert.equal(url,'https://script.google.com/macros/s/id/exec');
  assert.deepEqual(JSON.parse(options.body),{action:'health',password});
  assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
  return new Response(JSON.stringify({ok:true,accessMode:'password-staging'}));
 };
 try{
  assert.throws(()=>new BudgetApi('https://script.google.com/macros/s/id/exec','short'));
  assert.deepEqual(await new BudgetApi('https://script.google.com/macros/s/id/exec',password).health(),{ok:true,accessMode:'password-staging'});
 }finally{globalThis.fetch=original;}
});
