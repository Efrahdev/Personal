import {setVaultRecords,clearVaultRecords,closeVaultDetails,previewRecords,wireVaultAppearance} from './vault-dashboard.js';
import {parseVaultExport,openVaultExport,type VaultExport} from './legacy-vault.js';
const get=(id:string)=>document.getElementById(id)!;
const preview=new URLSearchParams(location.search).get('preview')==='1',embedded=window.parent!==window;
const panel=get('vault-import'),workspace=get('vault-workspace'),status=get('vault-status'),pass=get('vault-password') as HTMLInputElement,passPanel=get('vault-passphrase'),reload=get('vault-reopen') as HTMLButtonElement;
let generation=0,pending:VaultExport|null=null;
wireVaultAppearance();
for(const link of Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-budget-view]'))){
 if(preview)link.href='./index.html?preview=1&view='+link.dataset.budgetView;
 link.addEventListener('click',event=>{if(!embedded)return;event.preventDefault();window.parent.postMessage({type:'budget-vault:navigate',view:link.dataset.budgetView},'*');});
}
function showRows(rows:Awaited<ReturnType<typeof openVaultExport>>){
 panel.hidden=true;workspace.hidden=false;get('vault-mode').textContent='Stored in Google Sheets';get('vault-sync-label').textContent='Synced to Google Sheets';get('vault-sync-label').parentElement?.classList.add('is-synced');setVaultRecords(rows);
}
function load(){
 generation++;pending=null;clearVaultRecords();workspace.hidden=true;panel.hidden=false;passPanel.hidden=true;reload.hidden=false;reload.disabled=true;status.textContent='Loading Vault from Google Sheets…';get('vault-sync-label').textContent='Loading';get('vault-sync-label').parentElement?.classList.remove('is-synced');window.parent.postMessage('budget-vault:load','*');
}
function fail(message:string){pending=null;reload.disabled=false;status.textContent=message;get('vault-sync-label').textContent='Not connected';}
async function unlock(source:VaultExport,password:string){
 const g=generation;
 try{const rows=await openVaultExport(source,password);if(g!==generation)return;pending=null;pass.value='';passPanel.hidden=true;showRows(rows);}
 catch{if(g===generation)fail('Could not read the stored Vault records. Check the existing record format.');}
}
window.addEventListener('message',event=>{
 if(!embedded||event.source!==window.parent||event.origin!==location.origin)return;
 if(preview){if(event.data==='budget-vault:hide'||event.data==='budget-vault:show')closeVaultDetails();return;}
 if(event.data?.type==='budget-vault:error'){
  const code=event.data.code;
  fail(code==='invalid-action'?'The existing Budget backend needs the Vault update.':code==='wrong-vault-workbook'||code==='missing-vault-tab'?'The Vault sheet is not configured in the Budget backend.':'Could not load Vault ('+String(code)+').');return;
 }
 if(event.data?.type==='budget-vault:data'&&typeof event.data.csv==='string'){
  try{const source=parseVaultExport(event.data.csv);if(source.meta.v===2)void unlock(source,'');else{pending=source;passPanel.hidden=false;reload.disabled=false;status.textContent='These existing records are encrypted with their original passphrase.';}}
  catch{fail('The Vault sheet format could not be read.');}
 }
});
reload.onclick=load;
get('vault-unlock').onclick=()=>{if(pending)void unlock(pending,pass.value);};
get('vault-lock').textContent='Refresh Vault';
get('vault-lock').onclick=()=>{if(preview){closeVaultDetails();return;}load();};
if(preview){
 panel.hidden=true;workspace.hidden=false;
 get('vault-mode').textContent='Synthetic preview · sample data';
 get('vault-sync-label').textContent='Synthetic preview';
 setVaultRecords(previewRecords());
}else if(embedded){
 load();
}else{
 location.replace('./index.html?view=vault');
}
