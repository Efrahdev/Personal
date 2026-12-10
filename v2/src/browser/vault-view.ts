import {setVaultRecords,closeVaultDetails,previewRecords,wireVaultAppearance} from './vault-dashboard.js';
const get=(id:string)=>document.getElementById(id)!;
const preview=new URLSearchParams(location.search).get('preview')==='1',embedded=window.parent!==window;
wireVaultAppearance();
for(const link of Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-budget-view]'))){
 if(preview)link.href='./index.html?preview=1&view='+link.dataset.budgetView;
 link.addEventListener('click',event=>{if(!embedded)return;event.preventDefault();closeVaultDetails();window.parent.postMessage({type:'budget-vault:navigate',view:link.dataset.budgetView},'*');});
}
window.addEventListener('message',event=>{if(embedded&&event.source===window.parent&&event.origin===location.origin&&(event.data==='budget-vault:hide'||event.data==='budget-vault:show'))closeVaultDetails();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)closeVaultDetails();});
get('vault-lock').addEventListener('click',closeVaultDetails);
if(preview){
 get('vault-import').hidden=true;get('vault-workspace').hidden=false;
 get('vault-mode').textContent='Synthetic preview · no private data';
 get('vault-sync-label').textContent='Synthetic preview';
 setVaultRecords(previewRecords());
}else{
 get('vault-import').textContent='Open Vault from Budget to read the private Google Sheet. The public preview does not accept private records.';
}
