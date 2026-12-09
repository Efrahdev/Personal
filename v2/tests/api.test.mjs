import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateAppsScriptEndpoint,BudgetApi} from '../dist-browser/browser/api.js';
test('Apps Script endpoint is restricted to HTTPS Google web-app URLs',()=>{
 assert.equal(validateAppsScriptEndpoint('https://script.google.com/macros/s/AbCdEf123/exec'),'https://script.google.com/macros/s/AbCdEf123/exec');
 assert.equal(validateAppsScriptEndpoint('https://script.google.com/macros/s/AbCdEf123/dev'),'https://script.google.com/macros/s/AbCdEf123/dev');
 for(const url of ['http://script.google.com/macros/s/id/exec','https://example.com/macros/s/id/exec','https://script.google.com/macros/u/0/s/id/exec','javascript:alert(1)','not a URL'])assert.throws(()=>validateAppsScriptEndpoint(url));
});
test('session tokens are validated before any request can be sent',()=>{
 assert.throws(()=>new BudgetApi('https://script.google.com/macros/s/id/exec','not-a-session'));
 assert.doesNotThrow(()=>new BudgetApi('https://script.google.com/macros/s/id/exec','a'.repeat(64)));
});
