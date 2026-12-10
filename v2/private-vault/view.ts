import {parseVaultExport,openVaultExport,type VaultExport,type VaultRecord} from '../src/browser/legacy-vault.js';
declare const google:{script:{run:{withSuccessHandler(fn:(csv:string)=>void):{withFailureHandler(fn:()=>void):{getVaultCsv():void}}}}};
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const workspace=el('vault-workspace'),panel=el('vault-import'),status=el('vault-status'),groups=el('vault-groups'),search=el<HTMLInputElement>('vault-search'),pass=el<HTMLInputElement>('vault-password'),passPanel=el('vault-passphrase'),reload=el<HTMLButtonElement>('vault-reopen');
let generation=0, pending:VaultExport|null=null, records:VaultRecord[]=[], expanded:string|null=null, opened=false, locked=false,lastActivity=0;
const names=new Map([['cards','Credit cards'],['banks','Savings accounts'],['personal','Personal information']]);
const str=(v:unknown)=>v==null?'':typeof v==='object'?JSON.stringify(v):String(v);
function node(tag:string,t?:string,c?:string){const n=document.createElement(tag);if(t!==undefined)n.textContent=t;if(c)n.className=c;return n;}
function clear(message:string){generation++;pending=null;records=[];expanded=null;opened=false;groups.replaceChildren();search.value='';pass.value='';passPanel.hidden=true;workspace.hidden=true;panel.hidden=false;reload.hidden=false;reload.disabled=false;status.textContent=message;}
function draw(){
 groups.replaceChildren();if(!opened)return;
 el('vault-count').textContent=records.length+' records';
 const q=search.value.trim().toLocaleLowerCase('en-GB'),visible=records.filter(r=>str(r.cells[0]).toLocaleLowerCase('en-GB').includes(q));
 for(const type of [...names.keys(),...new Set(visible.map(r=>r.type).filter(t=>!names.has(t)))]){
  const rows=visible.filter(r=>r.type===type);if(!rows.length&&q)continue;
  const section=node('section',undefined,'vault-group');section.append(node('h3',(names.get(type)??'Other records')+' · '+rows.length));
  if(!rows.length)section.append(node('p','No records in this category.','form-hint'));
  for(const r of rows){
   const article=node('article',undefined,'vault-record'),top=node('div',undefined,'vault-record-head'),button=node('button',expanded===r.id?'Hide details':'Show details','secondary') as HTMLButtonElement;
   button.type='button';button.setAttribute('aria-expanded',String(expanded===r.id));button.onclick=()=>{expanded=expanded===r.id?null:r.id;draw();};
   top.append(node('strong',str(r.cells[0])||'Untitled item'),button);article.append(top);
   if(expanded===r.id){const list=node('dl',undefined,'vault-fields');const field=(label:string,value:unknown)=>{const d=node('div',undefined,'vault-field');d.append(node('dt',label),node('dd',str(value)||'—'));list.append(d);};
    for(let i=0;i<Math.max(r.labels.length,r.cells.length);i++)field(r.labels[i]??'Field '+(i+1),r.cells[i]);
    if(r.reminder!==undefined)field('Reminder',r.reminder);field('Saved at',r.savedAt);article.append(list);}
   section.append(article);
  }groups.append(section);
 }
 if(!visible.length&&q)groups.append(node('p','No matching Vault items.'));
}
async function unlock(source:VaultExport,password:string,g:number){
 try{const rows=await openVaultExport(source,password);if(g!==generation||document.hidden)return;pending=null;records=rows;opened=true;lastActivity=Date.now();pass.value='';passPanel.hidden=true;panel.hidden=true;workspace.hidden=false;el('vault-mode').textContent='PRIVATE · GOOGLE SHEETS';draw();}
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
search.oninput=()=>{expanded=null;draw();};
document.addEventListener('visibilitychange',()=>{if(document.hidden)clear('Vault closed.');else if(!locked)load();});
window.addEventListener('pagehide',()=>clear('Vault closed.'));
document.addEventListener('pointerdown',()=>{lastActivity=Date.now();});
document.addEventListener('keydown',()=>{lastActivity=Date.now();});
window.setInterval(()=>{if(opened&&Date.now()-lastActivity>=300000){locked=true;clear('Vault locked after five minutes.');}},1000);
load();
