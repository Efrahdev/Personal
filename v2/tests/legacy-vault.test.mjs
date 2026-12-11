import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCsv,parseVaultExport,openVaultExport} from '../dist-browser/browser/legacy-vault.js';
const te=new TextEncoder(),b64=v=>Buffer.from(v).toString('base64');
const metadata=v=>'meta.'+b64(te.encode(JSON.stringify(v)));
const csv=(rows)=>[['ID','Encrypted data','Saved at'],...rows].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
const openMeta=metadata({v:2,mode:'open'});
async function demoKey(){
 const hash=await crypto.subtle.digest('SHA-256',te.encode('budget-tracker/open-vault/v1'));
 return crypto.subtle.importKey('raw',hash,'AES-GCM',false,['encrypt','decrypt']);
}
async function seal(key,id,obj){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:te.encode(id)},key,te.encode(JSON.stringify(obj)));
 return 'v1.'+b64(iv)+'.'+b64(cipher);
}
test('CSV honours CRLF, doubled quotes, embedded line breaks and BOM',()=>{
 assert.deepEqual(parseCsv('\uFEFF"a","b"\r\n"one, two","a""b\nnext"\r\n'),[['a','b'],['one, two','a"b\nnext']]);
 assert.throws(()=>parseCsv('"unterminated'),/unterminated/);
 assert.throws(()=>parseCsv('"x"y'),/after-quote/);
 assert.throws(()=>parseVaultExport('ID,Encrypted data,Saved at\nrow,wrong,data'),/unsupported-vault-record/);
});
test('open-mode fixture decrypts all three categories, custom schema, notes and saved-at',async()=>{
 const key=await demoKey();
 const data=[
 ['_meta',openMeta,'meta time'],
 ['_schema',await seal(key,'_schema',{cols:{'personal':['Portal custom','Reference custom','Note custom']}}),'schema time'],
 ['r1',await seal(key,'r1',{t:'cards',L:2,c:['Sample card','Demo holder','0000','demo','demo','15th','demo','demo','line 1\nline 2'],rem:{date:'2026-12-31',what:'Demo reminder'}}),'saved 1'],
 ['r2',await seal(key,'r2',{t:'banks',L:2,c:['Sample savings','Demo holder','demo']}),'saved 2'],
 ['r3',await seal(key,'r3',{t:'personal',c:['Sample portal','demo','<script>not executable</script>']}),'saved 3']
 ];
 const parsed=parseVaultExport(csv(data)),result=await openVaultExport(parsed);
 assert.equal(result.length,3);assert.deepEqual(result.map(r=>r.type),['cards','banks','personal']);
 assert.equal(result[0].cells[8],'line 1\nline 2');assert.equal(result[0].savedAt,'saved 1');assert.equal(result[0].reminder.what,'Demo reminder');
 assert.equal(result[2].labels[0],'Portal custom');assert.equal(result[2].cells[2],'<script>not executable</script>');
 assert.throws(()=>parseVaultExport(csv([...data,data[2]])),/duplicate/);
});
test('legacy passphrase is checked without imposing a new length rule',async()=>{
 const pass='x',salt=crypto.getRandomValues(new Uint8Array(16)),base=await crypto.subtle.importKey('raw',te.encode(pass),'PBKDF2',false,['deriveKey']);
 const rounds=600000,key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:rounds},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const check=await seal(key,'_check',{ok:'budget-vault'});
 const source=parseVaultExport(csv([['_meta',metadata({v:1,kdf:'PBKDF2-SHA256',rounds,salt:b64(salt),check}),''],['r1',await seal(key,'r1',{t:'personal',c:['Sample','demo','demo']}),'']]));
 assert.equal((await openVaultExport(source,pass)).length,1);
 await assert.rejects(()=>openVaultExport(source,'wrong'));
 await assert.rejects(()=>openVaultExport(source,''));
});
test('record substitution, tampering and missing metadata fail closed',async()=>{
 const key=await demoKey(),r=await seal(key,'r1',{t:'personal',c:['Sample']});
 const source=parseVaultExport(csv([['_meta',openMeta,''],['r2',r,'']]));
 await assert.rejects(()=>openVaultExport(source));
 assert.throws(()=>parseVaultExport(csv([['r1',r,'']])),/missing-vault-metadata/);
});
test('legacy layout moves old fields to notes without dropping additional columns',async()=>{
 const key=await demoKey(),c=['Label','Old bank','Old account','Holder','IFSC','Customer','Login','Password','PIN','Note','Extension'];
 const result=await openVaultExport(parseVaultExport(csv([['_meta',openMeta,''],['r1',await seal(key,'r1',{t:'banks',c}),'']])));
 assert.equal(result[0].cells[0],'Label');assert.match(result[0].cells[9],/Net-banking ID: Login/);assert.equal(result[0].cells[10],'Extension');
});
