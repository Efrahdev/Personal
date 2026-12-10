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
 get('vault-tabs').replaceChildren();epoch++;if(forget)pending=null;records=[];expanded.clear();opened=false;input.value='';pass.value='';search.value='';passPanel.hidden=pending?.meta.v!==1;reopen.hidden=pending?.meta.v!==2;groups.replaceChildren();workspace.hidden=true;importPanel.hidden=false;report(message);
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
const bankColours:readonly [RegExp,string,string][]=[
 [/amazon/i,'#1b2430','#3a4a5e'],[/hdfc/i,'#0b3a7a','#1d5fb8'],[/icici/i,'#7a1d1d','#b4481c'],[/\bsbi\b|state bank/i,'#0f5a98','#2a8fd0'],[/axis/i,'#6e1838','#a52a5c'],[/hsbc/i,'#1f1f1f','#b0122a'],[/stan|standard chartered/i,'#0b5a3a','#1c74b8'],[/kotak/i,'#b0102a','#0e2a66'],[/amex|american express/i,'#18609e','#4b98cf'],[/\byes\b/i,'#0c3b78','#2a72d0'],[/idfc/i,'#6d1a28','#a52838'],[/bob|baroda/i,'#a63c0d','#c9601a'],[/dcb/i,'#1b3a6b','#2d65a8'],[/indusind/i,'#5a1a1a','#8c2f1f'],[/rbl/i,'#14325c','#2a5d9e'],[/federal/i,'#0d3b66','#d4a017'],[/au\b/i,'#5a2a82','#e46c2b']
];
const fallbackColours=[['#2d3a8c','#5160c9'],['#0f5e5a','#1f9a8f'],['#5b2a86','#8c4fc4'],['#7a3b10','#b8641c'],['#1d4e89','#3d84c6'],['#3f3f46','#6b7280']] as const;
function colours(name:string){const found=bankColours.find(([re])=>re.test(name));if(found)return [found[1],found[2]] as const;let h=0;for(const c of name)h=(h*31+c.charCodeAt(0))>>>0;return fallbackColours[h%fallbackColours.length]!;}
function lastFour(v:unknown){const d=text(v).replace(/\D/g,'');return d.length>=4?d.slice(-4):'····';}
function network(v:unknown){const d=text(v).replace(/\D/g,'');return /^3[47]/.test(d)?'AMEX':/^4/.test(d)?'VISA':/^(5[1-5]|2[2-7])/.test(d)?'Mastercard':/^(60|65|81|82|508|353|356)/.test(d)?'RuPay':/^3[068]/.test(d)?'Diners':'';}
const subgroups=new Map<string,(r:VaultRecord)=>boolean>([['aadhaar',r=>r.type==='personal'&&/a{1,2}dh?a{1,2}r/i.test(text(r.cells[0]))],['voter',r=>r.type==='personal'&&/voter|epic/i.test(text(r.cells[0]))]]);
let selectedTab='all';
function toggleRow(id:string){if(expanded.has(id))expanded.delete(id);else{expanded.clear();expanded.add(id);}lastActivity=Date.now();renderRecords();}
function dateCell(label:string,value:unknown){
 const cell=make('span',undefined,'vcx-cell');cell.append(make('small',label),make('b',text(value)||'—'),make('em',text(value)?'':'not set'));return cell;
}
function renderRecords(){
 groups.replaceChildren();if(!opened)return;
 const q=search.value.trim().toLocaleLowerCase('en-GB');
 const match=(r:VaultRecord,key:string)=>key==='all'||r.type===key||subgroups.get(key)?.(r)===true;
 const visible=records.filter(r=>match(r,selectedTab)&&text(r.cells[0]).toLocaleLowerCase('en-GB').includes(q));
 count.textContent=records.length+' records';
 const tabs=get('vault-tabs');tabs.replaceChildren();
 for(const [key,label] of [['all','All'],['cards','Credit cards'],['banks','Bank accounts'],['personal','Personal'],['aadhaar','Aadhaar'],['voter','Voter']]){
  const button=make('button',undefined,'chipb') as HTMLButtonElement;button.type='button';button.append(document.createTextNode(label+' '),make('span',String(records.filter(r=>match(r,key!)).length),'cnt'));button.setAttribute('aria-pressed',String(selectedTab===key));button.addEventListener('click',()=>{selectedTab=key!;expanded.clear();renderRecords();});tabs.append(button);
 }
 if(selectedTab==='all'&&!q){
  const hero=make('div',undefined,'vhero'),ic=make('div','✓','vh-ic'),t=make('div',undefined,'vh-t'),n=make('div',undefined,'vh-n');
  t.append(make('b','Your vault'),make('span','Private local file · never sent to staging'));
  for(const [key,label] of [['cards','cards'],['banks','accounts'],['personal','personal']]){
   const button=make('button') as HTMLButtonElement;button.type='button';button.append(make('b',String(records.filter(r=>r.type===key).length)),document.createTextNode(label!));button.addEventListener('click',()=>{selectedTab=key!;expanded.clear();renderRecords();});n.append(button);
  }hero.append(ic,t,n);groups.append(hero);
 }
 const types=[...titles.keys(),...new Set(visible.map(r=>r.type).filter(t=>!titles.has(t)))];
 for(const type of types){
  if(selectedTab!=='all'&&selectedTab!==type&&!(type==='personal'&&subgroups.has(selectedTab)))continue;
  const rows=visible.filter(r=>r.type===type).sort((a,b)=>text(a.cells[0]).localeCompare(text(b.cells[0])));
  if(!rows.length&&q)continue;
  const section=make('section',undefined,'vsec2 vault-group'),head=make('div',undefined,'vs-h');head.append(make('h2',titles.get(type)??'Other records'),make('span',String(rows.length),'hint'));section.append(head);
  const grid=make('div',undefined,type==='cards'?'vgrid':type==='banks'?'vgrid vgrid-b':'vplist');
  if(!rows.length)grid.append(make('p','No records in this category.','card empty'));
  for(const r of rows){
   const on=expanded.has(r.id),name=text(r.cells[0])||'Untitled item',[ca,cb]=colours(name);
   const article=make('article',undefined,'vitem vault-record '+(on?'open':'')),face=make('div',undefined,type==='cards'?'vcc vcx':type==='banks'?'vcc vacc':'vpr');
   face.style.setProperty('--ca',ca);face.style.setProperty('--cb',cb);
   const button=make('button',undefined,'vault-face-button') as HTMLButtonElement;button.type='button';button.setAttribute('aria-expanded',String(on));button.setAttribute('aria-label',(on?'Hide details for ':'Show details for ')+name);button.addEventListener('click',()=>toggleRow(r.id));
   if(type==='cards'||type==='banks'){
    const top=make('div',undefined,'vcc-top');top.append(make('span',name,'vcc-bank '+(type==='cards'?'vcx-bank':'')),make('span',network(r.cells[type==='cards'?2:6])||(type==='banks'?'SAVINGS':''),'vcc-net'));
    button.append(top);
    if(!on&&type==='cards'){
     const body=make('div',undefined,'vcx-body'),id=make('div',undefined,'vcx-id'),dates=make('div',undefined,'vcx-dates');
     id.append(make('span','••'+lastFour(r.cells[2]),'vcx-l4'),make('span',text(r.cells[1]),'vcx-name'));dates.append(dateCell('Statement',r.cells[5]),dateCell('Pay by',''));body.append(id,dates);button.append(body);
    }else if(!on){
     button.append(make('div','A/C  •••• •••• '+lastFour(r.cells[2]),'vcc-num'));
     const bot=make('div',undefined,'vcc-bot');bot.append(make('span',text(r.cells[1]),'vcc-name'));button.append(bot);
    }
   }else{
    button.classList.add('vault-personal-button');
    const initials=name.trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('').toUpperCase();
    const av=make('span',initials,'vp-av');av.style.setProperty('--ca',ca);
    const main=make('span',undefined,'vp-main');main.append(make('span',name,'vp-t'));button.append(av,main,make('span',on?'▴':'▾','vchev'));
   }
   face.append(button);article.append(face);
   if(on){
    const list=make('dl',undefined,'vdet vault-fields');
    for(let i=0;i<Math.max(r.cells.length,r.labels.length);i++){
     const field=make('div',undefined,'vf vault-field');
     field.append(make('dt',r.labels[i]??'Field '+(i+1),'vl'),make('dd',text(r.cells[i])||'—','vv'));list.append(field);
    }
    if(r.reminder!==undefined){const field=make('div',undefined,'vf vault-field');field.append(make('dt','Reminder','vl'),make('dd',text(r.reminder),'vv'));list.append(field);}
    const saved=make('div',undefined,'vf vault-field');saved.append(make('dt','Saved at','vl'),make('dd',r.savedAt||'—','vv'));list.append(saved);article.append(list);
   }
   grid.append(article);
  }section.append(grid);groups.append(section);
 }
 if(!visible.length&&q)groups.append(make('p','No matching Vault items.'));
}
function showRecords(rows:VaultRecord[],label:string){
 selectedTab='all';records=rows;opened=true;manuallyLocked=false;reopen.hidden=true;lastActivity=Date.now();pass.value='';input.value='';passPanel.hidden=true;importPanel.hidden=true;workspace.hidden=false;mode.textContent=label;renderRecords();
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
