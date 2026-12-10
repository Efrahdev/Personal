import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseApiRequest} from '../dist/apps-script/protocol.js';
import {doPost} from '../dist/apps-script/main.js';
test('anonymous staging API accepts health, snapshot and commands without session tokens',()=>{
 assert.deepEqual(parseApiRequest({action:'health'}),{action:'health'});
 assert.deepEqual(parseApiRequest({action:'snapshot',journalCursor:0,configCursor:0,limit:200}),{action:'snapshot',journalCursor:0,configCursor:0,limit:200});
 assert.deepEqual(parseApiRequest({action:'commit',command:{kind:'save'}}),{action:'commit',command:{kind:'save'}});
});
test('client cannot choose actor, workbook, sheet or environment',()=>{for(const v of [{action:'health',actor:'owner'},{action:'health',workbookId:'prod'},{action:'health',environment:'production'},{action:'health',sheetIds:{Transactions:1}}])assert.throws(()=>parseApiRequest(v));});
test('removed auth routes, session fields, malformed cursors and actions fail closed',()=>{for(const v of [{action:'requestLogin',email:'a@example.com'},{action:'consumeLogin',token:'a'.repeat(64)},{action:'logout',session:'a'.repeat(64)},{action:'health',session:'a'.repeat(64)},{action:'pull',cursor:-1,limit:10},{action:'pull',cursor:0,limit:201},{action:'snapshot',journalCursor:0,configCursor:0,limit:0},{action:'deleteEverything'}])assert.throws(()=>parseApiRequest(v));});
test('commit bodies must be objects and unknown fields are rejected',()=>{assert.throws(()=>parseApiRequest({action:'commit',command:'expense'}));assert.throws(()=>parseApiRequest({action:'commit',command:{kind:'save'},debug:true}));});
test('public synthetic access is disabled by default before any workbook access',()=>{
 const savedProperties=globalThis.PropertiesService,savedContent=globalThis.ContentService;
 globalThis.PropertiesService={getScriptProperties:()=>({getProperty:key=>{assert.equal(key,'BUDGET_V2_PUBLIC_SYNTHETIC');return null;}})};
 globalThis.ContentService={MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>JSON.parse(text)})};
 try{for(const req of [{action:'health'},{action:'snapshot',journalCursor:0,configCursor:0,limit:1},{action:'commit',command:{kind:'save'}},{action:'configCommit',command:{kind:'save'}}])assert.deepEqual(doPost({postData:{contents:JSON.stringify(req)}}),{ok:false,error:'synthetic-access-disabled'});}
 finally{globalThis.PropertiesService=savedProperties;globalThis.ContentService=savedContent;}
});
