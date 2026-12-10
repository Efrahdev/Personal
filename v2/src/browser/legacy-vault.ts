/** Read-only V1 Vault compatibility. No network, storage, or backend access. */
export const VAULT_COLUMNS={
 cards:['CC','Name','CC number','Exp','CVV','Stmt Date','PW','Cust ID','Note'],
 banks:['Account','Name','Acc','Cust ID','PW','IFSC','Card no','Exp','CVV','Notes'],
 personal:['Portal / item','ID / number','Password / note']
} as const;
export type VaultKind=keyof typeof VAULT_COLUMNS;
export interface SealedRow{readonly id:string;readonly data:string;readonly savedAt:string}
export type VaultMeta={v:2;mode:'open'}|{v:1;kdf:'PBKDF2-SHA256';rounds:number;salt:string;check:string};
export interface VaultExport{readonly meta:VaultMeta;readonly rows:readonly SealedRow[]}
export interface VaultRecord{readonly id:string;readonly type:string;readonly cells:readonly unknown[];readonly labels:readonly string[];readonly savedAt:string;readonly reminder?:unknown}
const te=new TextEncoder(),td=new TextDecoder('utf-8',{fatal:true});
function ensure(condition:unknown,code:string):asserts condition{if(!condition)throw new Error(code);}
function obj(input:unknown):Record<string,unknown>{ensure(input!==null&&typeof input==='object'&&!Array.isArray(input),'invalid-vault-object');return input as Record<string,unknown>;}
function b64(value:string){ensure(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value),'invalid-base64');return Uint8Array.from(atob(value),x=>x.charCodeAt(0));}
/** CSV parser for Google Sheets exports; supports CRLF, escaped quotes and quoted newlines. */
export function parseCsv(input:string):string[][]{
 const source=input.replace(/^\uFEFF/,''),rows:string[][]=[];
 let row:string[]=[],field='',state:'start'|'plain'|'quoted'|'closed'='start';
 const endField=()=>{row.push(field);field='';state='start';};
 const endRow=()=>{endField();rows.push(row);row=[];};
 for(let i=0;i<source.length;i++){
  const c=source[i]!;
  if(state==='quoted'){
   if(c==='"'){if(source[i+1]==='"'){field+='"';i++;}else state='closed';}
   else field+=c;
   continue;
  }
  if(c===','){endField();continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'&&source[i+1]==='\n')i++;endRow();continue;}
  ensure(state!=='closed','invalid-csv-after-quote');
  if(c==='"'){ensure(state==='start','invalid-csv-quote');state='quoted';}
  else{field+=c;state='plain';}
 }
 ensure(state!=='quoted','unterminated-csv-quote');
 if(row.length||field||state!=='start')endRow();
 return rows;
}
export function parseVaultExport(csv:string):VaultExport{
 const raw=parseCsv(csv),header=raw.shift();
 ensure(header?.length===3&&header[0]==='ID'&&header[1]==='Encrypted data'&&header[2]==='Saved at','incorrect-vault-header');
 const seen=new Set<string>(),rows:SealedRow[]=[];let meta:VaultMeta|undefined;
 for(const row of raw){
  if(row.every(x=>x===''))continue;
  ensure(row.length===3,'invalid-vault-row');
  const [id,data,savedAt]=row as [string,string,string];
  ensure(/^[A-Za-z0-9_.:-]{1,128}$/.test(id)&&!seen.has(id),'duplicate-or-invalid-vault-id');seen.add(id);
  if(id==='_meta'){
   ensure(data.startsWith('meta.'),'invalid-vault-metadata');
   const m=obj(JSON.parse(td.decode(b64(data.slice(5)))));
   if(m.v===2&&m.mode==='open'){meta={v:2,mode:'open'};}
   else{
    ensure(m.v===1&&m.kdf==='PBKDF2-SHA256'&&Number.isSafeInteger(m.rounds)&&Number(m.rounds)>=1&&Number(m.rounds)<=2000000&&typeof m.salt==='string'&&typeof m.check==='string','unsupported-vault-metadata');
    meta={v:1,kdf:'PBKDF2-SHA256',rounds:Number(m.rounds),salt:m.salt,check:m.check};
   }
  }else{ensure(data.startsWith('v1.'),'unsupported-vault-record');rows.push({id,data,savedAt});}
 }
 ensure(meta,'missing-vault-metadata');return {meta,rows};
}
async function decrypt(key:CryptoKey,id:string,sealed:string):Promise<Record<string,unknown>>{
 const parts=sealed.split('.');
 ensure(parts.length===3&&parts[0]==='v1','invalid-vault-ciphertext');
 const iv=b64(parts[1]!),ct=b64(parts[2]!);
 ensure(iv.length===12&&ct.length>=16,'invalid-vault-ciphertext');
 return obj(JSON.parse(td.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:te.encode(id)},key,ct))));
}
/** Legacy open mode used a public constant: compatibility, NOT confidentiality. */
async function keyFor(meta:VaultMeta,passphrase:string):Promise<CryptoKey>{
 if(meta.v===2){
  const raw=await crypto.subtle.digest('SHA-256',te.encode('budget-tracker/open-vault/v1'));
  return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
 }
 ensure(passphrase.length>0,'existing-passphrase-required');
 const salt=b64(meta.salt);ensure(salt.length>=8,'invalid-vault-salt');
 const base=await crypto.subtle.importKey('raw',te.encode(passphrase.normalize('NFKC')),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:meta.rounds},base,{name:'AES-GCM',length:256},false,['decrypt']);
 const check=await decrypt(key,'_check',meta.check);
 ensure(check.ok==='budget-vault','incorrect-vault-passphrase');return key;
}
function displayColumns(type:string,c:readonly unknown[],schema:Record<string,unknown>):string[]{
 if(type!=='cards'&&type!=='banks'&&type!=='personal')return c.map((_,i)=>'Field '+(i+1));
 const defs=VAULT_COLUMNS[type],layout=type==='personal'?type:type+'@2';
 let names=schema[layout];if(!names&&type==='cards')names=schema.cards;
 const custom=Array.isArray(names)&&names.length===defs.length?names:null;
 return Array.from({length:Math.max(c.length,defs.length)},(_,i)=>{
  const name=typeof custom?.[i]==='string'&&custom[i]?String(custom[i]):defs[i]??'Field '+(i+1);
  return type==='cards'&&i===5&&/^\s*stmt\.?\s*$/i.test(name)?'Stmt Date':name;
 });
}
/** Retain V1's older-layout display mapping; encrypted source remains unchanged. */
function migrateLayout(type:string,layout:unknown,original:readonly unknown[]):readonly unknown[]{
 if(layout===2||(type!=='cards'&&type!=='banks'))return original;
 const o=original,tag=(name:string,value:unknown)=>value?name+': '+String(value):'';
 const tail=type==='cards'?[o[9],tag('Bank',o[1]),tag('Card PIN',o[6]),tag('Login',o[7])]:[o[9],tag('Bank',o[1]),tag('Net-banking ID',o[6]),tag('MPIN/UPI PIN',o[8])];
 const extra=o.slice(10); // Do not silently discard unexpected legacy extensions.
 const note=tail.filter(Boolean).join(' | ');
 return type==='cards'?[o[0]??'',o[3]??'',o[2]??'',o[4]??'',o[5]??'','',o[8]??'','',note,...extra]:[o[0]??'',o[2]??'',o[3]??'',o[5]??'',o[7]??'',o[4]??'','','','',note,...extra];
}
/** All-or-nothing decryption: corrupt or swapped records must never silently disappear. */
export async function openVaultExport(source:VaultExport,passphrase=''):Promise<VaultRecord[]>{
 const key=await keyFor(source.meta,passphrase);
 let schema:Record<string,unknown>={};
 const schemaRow=source.rows.find(r=>r.id==='_schema');
 if(schemaRow){const s=await decrypt(key,schemaRow.id,schemaRow.data);schema=obj(s.cols??{});}
 const records:VaultRecord[]=[];
 for(const r of source.rows){
  if(r.id==='_schema')continue;
  const v=await decrypt(key,r.id,r.data);
  ensure(typeof v.t==='string'&&Array.isArray(v.c),'invalid-decrypted-record');
  const c=migrateLayout(v.t,v.L,v.c);
  records.push({id:r.id,type:v.t,cells:c,labels:displayColumns(v.t,c,schema),savedAt:r.savedAt,...(v.rem===undefined?{}:{reminder:v.rem})});
 }
 return records;
}
