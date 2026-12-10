import {parseVaultExport,openVaultExport,type VaultExport} from '../src/browser/legacy-vault.js';
import {setVaultRecords,clearVaultRecords,wireVaultAppearance} from '../src/browser/vault-dashboard.js';
declare const google:{script:{run:{withSuccessHandler(fn:(csv:string)=>void):{withFailureHandler(fn:()=>void):{getVaultCsv():void}}}}};
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const workspace=el('vault-workspace'),panel=el('vault-import'),status=el('vault-status'),pass=el<HTMLInputElement>('vault-password'),passPanel=el('vault-passphrase'),reload=el<HTMLButtonElement>('vault-reopen');
let generation=0, pending:VaultExport|null=null, opened=false, locked=false,lastActivity=0;
wireVaultAppearance();
function clear(message:string){generation++;pending=null;opened=false;clearVaultRecords();pass.value='';passPanel.hidden=true;workspace.hidden=true;panel.hidden=false;reload.hidden=false;reload.disabled=false;status.textContent=message;el('vault-sync-label').textContent='Not connected';el('vault-sync-label').parentElement?.classList.remove('is-synced');}
async function unlock(source:VaultExport,password:string,g:number){
 try{const rows=await openVaultExport(source,password);if(g!==generation||document.hidden)return;pending=null;opened=true;lastActivity=Date.now();pass.value='';passPanel.hidden=true;panel.hidden=true;workspace.hidden=false;el('vault-mode').textContent='Stored in your private Google Sheet';el('vault-sync-label').textContent='Synced to Google Sheets';el('vault-sync-label').parentElement?.classList.add('is-synced');setVaultRecords(rows);}
 catch{if(g!==generation)return;pending=null;clear('Could not open the records. Reload the sheet and check the existing passphrase if applicable.');}
}
function load(){
 clear('Reading private Google Sheet…');const g=generation;reload.disabled=true;
 google.script.run.withSuccessHandler(csv=>{
  if(g!==generation||document.hidden)return;
  reload.disabled=false;
  try{const source=parseVaultExport(csv);if(source.meta.v===2)void unlock(source,'',g);else{pending=source;passPanel.hidden=false;status.textContent='Enter the existing Vault passphrase.';pass.focus();}}
  catch{clear('Invalid Vault sheet format. No records were opened.');}
 }).withFailureHandler(()=>{if(g===generation)clear('Could not read the private sheet. Check access and configuration.');}).getVaultCsv();
}
el('vault-unlock').onclick=()=>{const source=pending,password=pass.value;pass.value='';if(source){pending=null;void unlock(source,password,generation);}};
reload.onclick=()=>{locked=false;load();};
el('vault-lock').onclick=()=>{locked=true;clear('Vault locked. Open again to read from Google Sheets.');};

document.addEventListener('visibilitychange',()=>{if(document.hidden)clear('Vault closed.');else if(!locked)load();});
window.addEventListener('pagehide',()=>clear('Vault closed.'));
document.addEventListener('pointerdown',()=>{lastActivity=Date.now();});
document.addEventListener('keydown',()=>{lastActivity=Date.now();});
window.setInterval(()=>{if(opened&&Date.now()-lastActivity>=300000){locked=true;clear('Vault locked after five minutes.');}},1000);
load();
