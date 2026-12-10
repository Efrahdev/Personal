/**
 * Durable reference to an owner-selected local file. No file bytes, decrypted records,
 * legacy ciphertext or password are stored. Browser permission is authoritative.
 */
const DB='budget-v2-private-vault-file-reference';
const STORE='references',KEY='owner-selected-vault';
type ReadPermission='granted'|'denied'|'prompt';
export type VaultFileHandle=FileSystemFileHandle & {
 queryPermission(options:{mode:'read'}):Promise<ReadPermission>;
 requestPermission(options:{mode:'read'}):Promise<ReadPermission>;
};
type PickerWindow=Window & {showOpenFilePicker?:(options:{multiple:false;types:{description:string;accept:Record<string,string[]>}[]})=>Promise<VaultFileHandle[]>};
export function canLinkVaultFile():boolean{return typeof (window as PickerWindow).showOpenFilePicker==='function'&&typeof indexedDB!=='undefined';}
function open():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB,1);
  request.onupgradeneeded=()=>request.result.createObjectStore(STORE);
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(new Error('vault-reference-unavailable'));
  request.onblocked=()=>reject(new Error('vault-reference-blocked'));
 });
}
async function transact<T>(mode:IDBTransactionMode,action:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 const db=await open();
 try{return await new Promise<T>((resolve,reject)=>{
  const tx=db.transaction(STORE,mode),req=action(tx.objectStore(STORE));
  tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(new Error('vault-reference-aborted'));tx.onerror=()=>reject(new Error('vault-reference-failed'));
 });}finally{db.close();}
}
export async function savedVaultFile():Promise<VaultFileHandle|null>{
 const handle=await transact('readonly',s=>s.get(KEY)) as VaultFileHandle|undefined;
 return handle?.kind==='file'&&typeof handle.getFile==='function'?handle:null;
}
export async function rememberVaultFile(handle:VaultFileHandle):Promise<void>{await transact('readwrite',s=>s.put(handle,KEY));}
export async function forgetVaultFile():Promise<void>{await transact('readwrite',s=>s.delete(KEY));}
export async function chooseVaultFile():Promise<VaultFileHandle>{
 const picker=(window as PickerWindow).showOpenFilePicker;
 if(!picker)throw new Error('vault-file-link-unsupported');
 const [handle]=await picker.call(window,{multiple:false,types:[{description:'Vault CSV',accept:{'text/csv':['.csv']}}]});
 if(!handle||handle.kind!=='file')throw new Error('vault-file-not-selected');
 return handle;
}
export async function readVaultFile(handle:VaultFileHandle,requestAccess=false):Promise<File|null>{
 const mode={mode:'read'} as const;
 let permission=await handle.queryPermission(mode);
 if(permission!=='granted'&&requestAccess)permission=await handle.requestPermission(mode);
 if(permission!=='granted')return null;
 const file=await handle.getFile();
 if(file.size>20*1024*1024)throw new Error('vault-file-too-large');
 return file;
}
