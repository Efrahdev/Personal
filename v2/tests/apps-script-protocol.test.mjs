import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseApiRequest} from '../dist/apps-script/protocol.js';
import {doPost,doGet} from '../dist/apps-script/main.js';
const password='x';
const actions=[{action:'health'},{action:'vaultRead'},{action:'snapshot',journalCursor:0,configCursor:0,limit:1},{action:'commit',command:{kind:'save'}},{action:'configCommit',command:{kind:'save'}},{action:'pull',cursor:0,limit:1},{action:'configPull',cursor:0,limit:1}];
test('all financial routes require the password envelope',()=>{
 for(const req of actions){
  assert.throws(()=>parseApiRequest(req),/password-required/);
  assert.throws(()=>parseApiRequest({...req,password:''}),/password-required/);
  assert.deepEqual(parseApiRequest({...req,password}),{...req,password});
 }
});
test('no caller-chosen actor or workbook; removed login and invalid commands rejected',()=>{
 for(const req of [{action:'health',actor:'owner'},{action:'health',workbookId:'prod'},{action:'health',environment:'production'},{action:'health',sheetIds:{Transactions:1}},{action:'requestLogin',email:'a@example.com'},{action:'consumeLogin',token:'a'.repeat(64)},{action:'logout'},{action:'health',session:'a'.repeat(64)},{action:'pull',cursor:-1,limit:10},{action:'pull',cursor:0,limit:201},{action:'snapshot',journalCursor:0,configCursor:0,limit:0},{action:'deleteEverything'},{action:'commit',command:'expense'},{action:'commit',command:{kind:'save'},debug:true}])assert.throws(()=>parseApiRequest({...req,password}));
});
test('all routes reject absent/wrong password even with legacy anonymous flag',()=>{
 const saved={PropertiesService:globalThis.PropertiesService,ContentService:globalThis.ContentService,Utilities:globalThis.Utilities};
 const properties=new Map();
 globalThis.PropertiesService={getScriptProperties:()=>({getProperty:key=>properties.get(key)??null})};
 globalThis.ContentService={MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>JSON.parse(text)})};
 globalThis.Utilities={DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,text)=>Array.from(createHash('sha256').update(text).digest())};
 const call=req=>doPost({postData:{contents:JSON.stringify(req)}});
 try{
  for(const req of actions){
   assert.deepEqual(call(req),{ok:false,error:'password-required'});
   assert.deepEqual(call({...req,password}),{ok:false,error:'password-not-configured'});
  }
  properties.set('BUDGET_V2_STAGING_PASSWORD',password);
  for(const req of actions)assert.deepEqual(call({...req,password:'wrong-password-123456'}),{ok:false,error:'incorrect-password'});
  // A correct password reaches the staging boundary, which still refuses an unconfigured workbook.
  assert.deepEqual(call({action:'health',password}),{ok:false,error:'staging-not-configured'});
  properties.set('BUDGET_V2_PUBLIC_SYNTHETIC','enabled');
  for(const req of actions){
   assert.deepEqual(call(req),{ok:false,error:'password-required'});
   assert.deepEqual(call({...req,password:'wrong'}),{ok:false,error:'incorrect-password'});
   assert.deepEqual(call({...req,password}),{ok:false,error:'staging-not-configured'});
  }
  assert.deepEqual(doGet(),{ok:true,service:'budget-v2-staging',status:'available'});
 }finally{Object.assign(globalThis,saved);}
});
