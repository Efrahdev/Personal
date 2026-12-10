import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const code=readFileSync(new URL('../private-vault/Code.gs',import.meta.url),'utf8');
function host({active='owner@example.invalid',effective='owner@example.invalid',owner='owner@example.invalid',id='synthetic-only',rows=[['ID','Encrypted data','Saved at'],['demo','v1.synthetic','a,"b"']]}={}){
 let reads=0;const context=vm.createContext({
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>({VAULT_OWNER_EMAIL:owner,VAULT_V2_WORKBOOK_ID:id})[k]||null})},
  Session:{getActiveUser:()=>({getEmail:()=>active}),getEffectiveUser:()=>({getEmail:()=>effective})},
  SpreadsheetApp:{openById:actual=>{assert.equal(actual,id);reads++;return {getSheetByName:name=>{assert.equal(name,'Vault');return {getLastColumn:()=>3,getLastRow:()=>rows.length,getRange:()=>({getDisplayValues:()=>rows})};}};}},
  HtmlService:{createHtmlOutputFromFile:name=>({setTitle:()=>name})}
 });vm.runInContext(code,context);return {context,reads:()=>reads};
}
test('private Vault denies anonymous and wrong Google identities before reading',()=>{
 for(const options of [{active:''},{active:'other@example.invalid'},{effective:'other@example.invalid'},{owner:''}]){
  const h=host(options);assert.throws(()=>h.context.getVaultCsv(),/access denied/);assert.throws(()=>h.context.doGet(),/access denied/);assert.equal(h.reads(),0);
 }
});
test('private Vault reads exactly the configured sheet and preserves CSV escaping',()=>{
 const h=host();assert.equal(h.context.doGet(),'Vault');assert.equal(h.context.getVaultCsv(),'"ID","Encrypted data","Saved at"\r\n"demo","v1.synthetic","a,""b"""');assert.equal(h.reads(),1);
 const bad=host({rows:[['wrong','Encrypted data','Saved at'],['demo','v1.synthetic','x']]});assert.throws(()=>bad.context.getVaultCsv(),/headers/);
 const missing=host({id:''});assert.throws(()=>missing.context.getVaultCsv(),/not configured/);assert.equal(missing.reads(),0);
});
test('private Vault build packages Google Sheets viewer with no CSV input or persistent browser storage',()=>{
 execFileSync(process.execPath,['private-vault/build.mjs'],{stdio:'pipe'});
 const html=readFileSync('dist-private-vault/Vault.html','utf8');
 assert.match(html,/getVaultCsv/);assert.doesNotMatch(html,/vault-file|Select your private Vault CSV|\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/);
});
