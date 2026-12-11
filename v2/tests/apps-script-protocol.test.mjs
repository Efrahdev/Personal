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

test('Vault read uses configured V2 copied workbook and preserves rows without writes',()=>{
 const saved={PropertiesService:globalThis.PropertiesService,ContentService:globalThis.ContentService,Utilities:globalThis.Utilities,Sheets:globalThis.Sheets};
 const sheetNames=['Accounts','Transactions','Ledger','ChangeLog','Operations','Config','FinancialConfig'];
 const stagingId='synthetic-staging-workbook-0001',vaultId='synthetic-vault-workbook-000002';
 const properties=new Map(Object.entries({
  BUDGET_V2_STAGING_PASSWORD:password,BUDGET_V2_STAGING_ID:stagingId,BUDGET_V2_ENVIRONMENT:'staging-test',
  BUDGET_V2_SHEET_IDS:JSON.stringify(Object.fromEntries(sheetNames.map((n,i)=>[n,i+1]))),BUDGET_V2_METADATA_SHEET_ID:'7',
  BUDGET_V2_SCHEMA:'v2-finance-2',BUDGET_V2_VAULT_WORKBOOK_ID:vaultId
 }));
 globalThis.PropertiesService={getScriptProperties:()=>({getProperty:k=>properties.get(k)??null})};
 globalThis.ContentService={MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>JSON.parse(text)})};
 globalThis.Utilities={DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,text)=>Array.from(createHash('sha256').update(text).digest())};
 const rows=[['ID','Encrypted data','Saved at'],['sample','v1.synthetic','quote" and comma,'],['','','']];
 let reads=0;
 globalThis.Sheets={Spreadsheets:{get:(id,options)=>{
  reads++;assert.equal(id,vaultId);assert.deepEqual(options.ranges,["'Vault'!A:C"]);
  assert.equal(options.fields,'spreadsheetId,sheets(properties(title),data(startRow,startColumn,rowData(values(formattedValue))))');
  return {spreadsheetId:id,sheets:[{properties:{title:'Vault'},data:[{rowData:rows.map(row=>({values:row.map(formattedValue=>({formattedValue}))}))}]}]};
 },batchUpdate:()=>{throw Error('Vault must not write');}}};
 const call=req=>doPost({postData:{contents:JSON.stringify(req)}});
 try{
  assert.deepEqual(call({action:'vaultRead',password}),{ok:true,result:'"ID","Encrypted data","Saved at"\r\n"sample","v1.synthetic","quote"" and comma,"'});
  assert.equal(reads,1);
  rows[0][1]='Wrong header';
  assert.deepEqual(call({action:'vaultRead',password}),{ok:false,error:'invalid-vault-headers'});
  assert.equal(reads,2);
 }finally{Object.assign(globalThis,saved);}
});
