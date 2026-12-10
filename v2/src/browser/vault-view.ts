import {openVaultExport,parseVaultExport,VAULT_COLUMNS,type VaultExport,type VaultRecord} from './legacy-vault.js';

function get<T extends HTMLElement>(id:string):T{const e=document.getElementById(id);if(!e)throw new Error('vault-page-missing');return e as T;}
const input=get<HTMLInputElement>('vault-file'),pass=get<HTMLInputElement>('vault-password'),passPanel=get('vault-passphrase'),status=get('vault-status'),workspace=get('vault-workspace'),importPanel=get('vault-import'),groups=get('vault-groups'),search=get<HTMLInputElement>('vault-search'),mode=get('vault-mode'),count=get('vault-count');
const preview=new URLSearchParams(location.search).get('preview')==='1';
const embedded=window.parent!==window,reopen=get<HTMLButtonElement>('vault-reopen');
let pending:VaultExport|null=null,records:VaultRecord[]=[],epoch=0,opened=false,lastActivity=0,screenVisible=true,manuallyLocked=false,linkedRequest:number|null=null;
const expanded=new Set<string>();
const titles=new Map<string,string>([['cards','Credit cards'],['banks','Savings accounts'],['personal','Personal information']]);
const text=(v:unknown):string=>v===null||v===undefined?'':typeof v==='object'?JSON.stringify(v):String(v);
function make(tag:string,value?:string,className?:string):HTMLElement{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(className)e.className=className;return e;}
function report(message:string){status.textContent=message;}
function hideDetails(){expanded.clear();renderRecords();}
function clearVault(message='Vault locked.',forget=false){
 epoch++;if(forget)pending=null;records=[];expanded.clear();opened=false;input.value='';pass.value='';search.value='';passPanel.hidden=pending?.meta.v!==1;reopen.hidden=pending?.meta.v!==2;groups.replaceChildren();workspace.hidden=true;importPanel.hidden=false;report(message);
}
function hideVault(){
 screenVisible=false;
 if(preview){hideDetails();return;}
 clearVault('Vault retained for this session.');
}
function showVault(){
 screenVisible=true;
 if(preview){hideDetails();return;}
 if(pending?.meta.v===2&&!opened&&!manuallyLocked)void unlock();
}
get('vault-back').addEventListener('click',event=>{
 if(!embedded)return;
 event.preventDefault();hideVault();window.parent.postMessage('budget-vault:back','*');
});
window.addEventListener('message',event=>{
 if(!embedded||event.source!==window.parent||event.origin!==location.origin)return;
 if(event.data==='budget-vault:hide')hideVault();
 if(event.data==='budget-vault:show')showVault();
 if(event.data==='budget-vault:forget'){linkedRequest=null;clearVault('Vault file link removed.',true);}
 if(!preview&&event.data?.type==='budget-vault:file'&&event.data.file instanceof Blob&&Number.isSafeInteger(event.data.id))void importFile(event.data.file,event.data.id);
});
function renderRecords(){
 groups.replaceChildren();
 if(!opened)return;
 const q=search.value.trim().toLocaleLowerCase('en-GB');
 const visible=records.filter(r=>text(r.cells[0]).toLocaleLowerCase('en-GB').includes(q));
 count.textContent=records.length+' records';
 const types=[...titles.keys(),...new Set(visible.map(r=>r.type).filter(t=>!titles.has(t)))];
 for(const type of types){
  const rows=visible.filter(r=>r.type===type);if(!rows.length&&q)continue;
  const section=make('section',undefined,'vault-group'),head=make('h3',(titles.get(type)??'Other records')+' · '+rows.length);
  section.append(head);
  if(!rows.length)section.append(make('p','No records in this category.','form-hint'));
  for(const r of rows){
   const article=make('article',undefined,'vault-record'),top=make('div',undefined,'vault-record-head');
   top.append(make('strong',text(r.cells[0])||'Untitled item'));
   const button=make('button',expanded.has(r.id)?'Hide details':'Show details','secondary') as HTMLButtonElement;
   button.type='button';button.setAttribute('aria-expanded',String(expanded.has(r.id)));
   button.addEventListener('click',()=>{if(expanded.has(r.id))expanded.delete(r.id);else{expanded.clear();expanded.add(r.id);}lastActivity=Date.now();renderRecords();});
   top.append(button);article.append(top);
   // Sensitive values do not exist in the DOM until explicitly revealed.
   if(expanded.has(r.id)){
    const list=make('dl',undefined,'vault-fields');
    for(let i=0;i<Math.max(r.cells.length,r.labels.length);i++){
     const field=make('div',undefined,'vault-field');
     field.append(make('dt',r.labels[i]??'Field '+(i+1)),make('dd',text(r.cells[i])||'—'));list.append(field);
    }
    if(r.reminder!==undefined){const field=make('div',undefined,'vault-field');field.append(make('dt','Reminder'),make('dd',text(r.reminder)));list.append(field);}
    const saved=make('div',undefined,'vault-field');saved.append(make('dt','Saved at'),make('dd',r.savedAt||'—'));list.append(saved);article.append(list);
   }
   section.append(article);
  }
  groups.append(section);
 }
 if(!visible.length&&q)groups.append(make('p','No matching Vault items.'));
}
function showRecords(rows:VaultRecord[],label:string){
 records=rows;opened=true;manuallyLocked=false;reopen.hidden=true;lastActivity=Date.now();pass.value='';input.value='';passPanel.hidden=true;importPanel.hidden=true;workspace.hidden=false;mode.textContent=label;renderRecords();
}
async function unlock(){
 const source=pending;if(!source)return;
 const generation=++epoch,password=pass.value;pass.value='';report('Opening Vault locally…');
 try{
  const result=await openVaultExport(source,password);if(generation!==epoch)return;if(document.hidden||!screenVisible){clearVault();return;}
  showRecords(result,'PRIVATE · LOCAL VIEW ONLY');
  if(linkedRequest!==null&&embedded){window.parent.postMessage({type:'budget-vault:accepted',id:linkedRequest},'*');linkedRequest=null;}
 }catch{if(generation!==epoch)return;report('Could not open all records. Check the original CSV or existing Vault passphrase. No records were loaded.');}
}
async function importFile(file:Blob,request:number|null=null){
 const generation=++epoch,previous=pending;
 linkedRequest=request;pending=null;records=[];expanded.clear();opened=false;manuallyLocked=false;pass.value='';passPanel.hidden=true;reopen.hidden=true;
 workspace.hidden=true;importPanel.hidden=false;groups.replaceChildren();report('Reading original CSV…');
 try{
  if(file.size>20*1024*1024)throw new Error('file-too-large');
  const source=parseVaultExport(await file.text());if(generation!==epoch)return;
  pending=source;input.value='';
  if(source.meta.v===2)await unlock();else{passPanel.hidden=false;report('Use the passphrase from V1. No new password is required.');pass.focus();}
 }catch{if(generation===epoch){pending=previous;report('Invalid Vault CSV. Export the original Vault tab with its three column headings.');if(request!==null&&embedded)window.parent.postMessage({type:'budget-vault:rejected',id:request},'*');linkedRequest=null;}}
}
input.addEventListener('change',()=>{const file=input.files?.[0];if(file)void importFile(file);});
get('vault-unlock').addEventListener('click',()=>{void unlock();});
pass.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void unlock();}});
reopen.addEventListener('click',()=>{manuallyLocked=false;void unlock();});
get('vault-lock').addEventListener('click',()=>{manuallyLocked=true;clearVault();});
search.addEventListener('input',hideDetails);
document.addEventListener('pointerdown',()=>{lastActivity=Date.now();});
document.addEventListener('keydown',()=>{lastActivity=Date.now();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(opened||pending)&&!preview){clearVault();}else if(!document.hidden&&screenVisible&&!preview&&pending?.meta.v===2&&!opened&&!manuallyLocked){void unlock();}});
window.addEventListener('pagehide',()=>{if(!preview)clearVault('Vault closed.',true);});
window.setInterval(()=>{if(opened&&!preview&&Date.now()-lastActivity>=300000){manuallyLocked=true;clearVault('Vault locked after five minutes of inactivity.');}},1000);
if(embedded)window.parent.postMessage('budget-vault:ready','*');
if(preview){
 const examples:VaultRecord[]=[
  {id:'demo-card',type:'cards',cells:['Sample card','Synthetic holder','DEMO ONLY','—','—','15th','—','—','No real account'],labels:VAULT_COLUMNS.cards,savedAt:'Synthetic example'},
  {id:'demo-bank',type:'banks',cells:['Sample savings','Synthetic holder','DEMO ONLY'],labels:VAULT_COLUMNS.banks,savedAt:'Synthetic example'},
  {id:'demo-personal',type:'personal',cells:['Sample portal','DEMO ONLY','Example note'],labels:VAULT_COLUMNS.personal,savedAt:'Synthetic example'}
 ];
 showRecords(examples,'SYNTHETIC PREVIEW · NO PRIVATE DATA');
}
