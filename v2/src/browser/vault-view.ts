import {VAULT_COLUMNS,type VaultRecord} from './legacy-vault.js';
function get<T extends HTMLElement>(id:string):T{const e=document.getElementById(id);if(!e)throw new Error('vault-page-missing');return e as T;}
const workspace=get('vault-workspace'),importPanel=get('vault-import'),groups=get('vault-groups'),search=get<HTMLInputElement>('vault-search'),mode=get('vault-mode'),count=get('vault-count');
const preview=new URLSearchParams(location.search).get('preview')==='1';
const embedded=window.parent!==window;
let records:VaultRecord[]=[],opened=false,lastActivity=0;
const expanded=new Set<string>();
const titles=new Map<string,string>([['cards','Credit cards'],['banks','Savings accounts'],['personal','Personal information']]);
const text=(v:unknown):string=>v===null||v===undefined?'':typeof v==='object'?JSON.stringify(v):String(v);
function make(tag:string,value?:string,className?:string):HTMLElement{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(className)e.className=className;return e;}
function hideDetails(){expanded.clear();renderRecords();}
get('vault-back').addEventListener('click',event=>{
 if(!embedded)return;
 event.preventDefault();hideDetails();window.parent.postMessage('budget-vault:back','*');
});
window.addEventListener('message',event=>{
 if(embedded&&event.source===window.parent&&event.origin===location.origin&&(event.data==='budget-vault:hide'||event.data==='budget-vault:show'))hideDetails();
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

search.addEventListener('input',hideDetails);
document.addEventListener('visibilitychange',()=>{if(document.hidden)hideDetails();});
get('vault-lock').addEventListener('click',hideDetails);
if(preview){
 records=[
  {id:'demo-card',type:'cards',cells:['Sample card','Synthetic holder','DEMO ONLY','—','—','15th','—','—','No real account'],labels:VAULT_COLUMNS.cards,savedAt:'Synthetic example'},
  {id:'demo-bank',type:'banks',cells:['Sample savings','Synthetic holder','DEMO ONLY'],labels:VAULT_COLUMNS.banks,savedAt:'Synthetic example'},
  {id:'demo-personal',type:'personal',cells:['Sample portal','DEMO ONLY','Example note'],labels:VAULT_COLUMNS.personal,savedAt:'Synthetic example'}
 ];
 opened=true;importPanel.hidden=true;workspace.hidden=false;mode.textContent='SYNTHETIC PREVIEW · NO PRIVATE DATA';renderRecords();
}else{
 importPanel.replaceChildren(make('h2','Private Vault'),make('p','Open Vault from Budget to read the private Google Sheet. The public preview does not accept private records.'));
}
