import {openEntrySheet,type EntrySheet} from './entry-sheet.js';
import {planCommit} from '../application/commit-plan.js';
import type {FinancialCommand} from '../application/ports.js';
import type {EntryDraft} from './entry-model.js';
import {header as v1Header,symbols} from './finance-shell.js';
import * as F from './finance-views.js';
import {asOfFor,cachedProjection,periodFor,periods,visibleJournal,sortEntries,filteredEntryTotals} from './finance-projection.js';
import {financeSetupCommand,financeSetupError,renderFinanceSetupDialog,type FinanceSetupRequest} from './finance-setup.js';
import { BudgetApi, ApiError } from './api.js';
import { FinancialReplica, type ReplicaModel } from './financial-replica.js';
import { parseINR } from '../domain/money.js';
import { calendarDate, type CalendarDate } from '../domain/date.js';
import { cycleContaining } from '../domain/reporting.js';
import { createPreviewModel } from './preview-data.js';
import { cardConfig, configKey, type ConfigCommand, type ConfigValue } from '../domain/financial-config.js';
import type { AllocationSnapshot, ExpenseGroup } from '../domain/reporting.js';
import type { Account, FinancialEvent, JournalRevision } from '../domain/contracts.js';

const root=document.querySelector<HTMLElement>('#app');
if(!root)throw new Error('app-root-missing');
const ENDPOINT_KEY='budget.v2.endpoint';
const previewMode=new URLSearchParams(window.location.search).get('preview')==='1';
let endpoint=previewMode?'':localStorage.getItem(ENDPOINT_KEY)||'';
let api:BudgetApi|null=null,replica:FinancialReplica|null=null,model:ReplicaModel|null=null;
const views=['overview','transactions','cards','wealth','setup','trend','disc'];
const fromHash=()=>location.hash.slice(1)==='entries'?'transactions':location.hash.slice(1);
let editingVersion=0,entrySheet:EntrySheet|null=null;
let lastEntry:Pick<EntryDraft,'category'|'mode'|'source'|'card'|'dest'>|undefined; // Session only; cleared on lock.
let cycle='', trendLength=6, discAll=false, limit=100,setupRequest:FinanceSetupRequest|null=null,submitting=false;
const entryFilterDefaults={search:'',kind:'',category:'',account:'',sort:'added'};
let entryFilters={...entryFilterDefaults}; // In-memory only. Cleared on lock or change of connection.
const KEYP='personal.finance.presentation.';
const pref=(k:string)=>{try{return localStorage.getItem(KEYP+k)||'';}catch{return '';}};
const setPref=(k:string,v:string)=>{try{localStorage.setItem(KEYP+k,v);}catch{}};

const requestedView=fromHash()||new URLSearchParams(location.search).get('view')||'';
let environment='',view=views.includes(requestedView)?requestedView:'overview',editingId:string|null=null;
let connecting=false,busy=false,syncError='',notice='',lastSync=0,syncTimer:number|undefined,startupStage='Starting Budget V2';
let lastReport:ReturnType<typeof buildReport>|null=null;

const html=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const inr=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const fmt=(n:number|null|undefined)=>n===null||n===undefined?'—':inr.format(n/100);
const fmtDate=F.dateLabel;
const clockDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
function today():CalendarDate{
 const parts=clockDate.formatToParts(new Date());
 const get=(type:Intl.DateTimeFormatPartTypes)=>parts.find(x=>x.type===type)?.value||'';
 return calendarDate(get('year')+'-'+get('month')+'-'+get('day'));
}
function id(prefix:string){return prefix+'-'+crypto.randomUUID().replace(/-/g,'').toLowerCase();}
function accountName(id:string,accounts:ReadonlyMap<string,Account>){return accounts.get(id)?.name||'Unknown account';}
function eventTitle(e:FinancialEvent,accounts:ReadonlyMap<string,Account>):string{
 switch(e.kind){
  case 'expense':return accountName(e.categoryAccount,accounts);
  case 'refund':return 'Refund · '+accountName(e.categoryAccount,accounts);
  case 'income':return accountName(e.categoryAccount,accounts);
  case 'transfer':return accountName(e.sourceAccount,accounts)+' → '+accountName(e.destinationAccount,accounts);
  case 'card-payment':return 'Card payment · '+accountName(e.cardAccount,accounts);
  case 'reconciliation':return 'Balance reconciliation';
 }
}
function eventDetails(e:FinancialEvent,accounts:ReadonlyMap<string,Account>):string{
 switch(e.kind){
  case 'expense':return 'Paid from '+accountName(e.fundingAccount,accounts);
  case 'refund':return 'Returned to '+accountName(e.fundingAccount,accounts);
  case 'income':return 'Received into '+accountName(e.receivingAccount,accounts);
  case 'transfer':return 'From '+accountName(e.sourceAccount,accounts)+' to '+accountName(e.destinationAccount,accounts);
  case 'card-payment':return 'Paid from '+accountName(e.payingAccount,accounts);
  case 'reconciliation':return 'Balance adjustment';
 }
}
function eventAmount(e:FinancialEvent):string{
 const sign=e.kind==='expense'?'−':e.kind==='income'||e.kind==='refund'?'+':'';
 return sign+fmt(e.amount);
}
function eventKind(e:FinancialEvent):string{return ({expense:'Expense',refund:'Refund',income:'Income',transfer:'Transfer','card-payment':'Card payment',reconciliation:'Reconciliation'} as const)[e.kind];}
function buildReport(){
 if(!model)return null;
 const d=today();return cachedProjection(model,asOfFor(cycle||cycleContaining(d).id,d));
}
let vaultFrame:HTMLIFrameElement|null=null;
let openVaultOnConnect=requestedView==='vault';
let vaultReadGeneration=0;
function openVault(){
 if(!model||(!previewMode&&(!api||!replica)))return;
 if(!vaultFrame){
  const frame=document.createElement('iframe');frame.id='vault-frame';frame.title='Budget Vault';
  frame.setAttribute('sandbox','allow-scripts');
  frame.src='./vault.html'+(previewMode?'?preview=1':'');
  document.body.append(frame);vaultFrame=frame;
 }
 root!.hidden=true;vaultFrame.hidden=false;
 vaultFrame.contentWindow?.postMessage('budget-vault:show','*');
}
function returnToBudget(){
 if(!vaultFrame)return;
 if(!previewMode){disposeVault();return;}
 vaultFrame.contentWindow?.postMessage('budget-vault:hide','*');
 vaultFrame.hidden=true;root!.hidden=false;
}
function disposeVault(){vaultReadGeneration++;vaultFrame?.remove();vaultFrame=null;root!.hidden=false;}
window.addEventListener('message',event=>{
 if(!vaultFrame||event.source!==vaultFrame.contentWindow||event.origin!=='null')return;
 if(event.data==='budget-vault:load'&&!previewMode&&api&&!vaultFrame.hidden){
  const frame=vaultFrame,client=api,generation=++vaultReadGeneration;
  void client.readVault().then(csv=>{
   if(frame===vaultFrame&&client===api&&generation===vaultReadGeneration)frame.contentWindow?.postMessage({type:'budget-vault:data',csv},'*');
  }).catch(error=>{
   if(frame===vaultFrame&&client===api&&generation===vaultReadGeneration)frame.contentWindow?.postMessage({type:'budget-vault:error',code:error instanceof ApiError?error.code:'vault-read-failed'},'*');
  });
  return;
 }
 if(event.data==='budget-vault:back')returnToBudget();
 if(event.data?.type==='budget-vault:navigate'&&typeof event.data.view==='string'&&views.includes(event.data.view)){view=event.data.view;returnToBudget();render();}
});
function renderConnect(){
 root!.innerHTML='<main class="connect-shell"><section class="connect-card"><div class="brand"><span class="brand-mark">b</span><span>budget<span class="brand-v2"> V2</span></span></div><div class="eyebrow">PASSWORD-PROTECTED STAGING</div><h1>Unlock your workspace.</h1><p class="connect-copy">Enter your staging password. No email, verification code or account registration.</p><form data-form="endpoint" class="stack">'+(endpoint?'<details><summary>Staging connection</summary>':'')+'<label>Staging Apps Script web-app URL<input name="endpoint" type="url" required placeholder="https://script.google.com/macros/s/…/exec" value="'+html(endpoint)+'"></label>'+(endpoint?'</details>':'')+'<label>Password<input name="password" type="password" required autocomplete="current-password"></label><button class="primary" type="submit">Unlock workspace</button>'+(syncError?'<p class="error-text" role="alert">'+html(syncError==='incorrect-password'?'Incorrect password.':syncError)+'</p>':'')+'<p class="form-hint">The password is kept in memory only and is not saved by Budget V2.</p></form><div class="connect-foot"><span class="status-dot"></span>Synthetic staging · Google Sheets authoritative</div></section></main>';
}
function renderLoading(){
 root!.innerHTML='<main class="loading-shell"><div class="brand"><span class="brand-mark">b</span><span>budget<span class="brand-v2"> V2</span></span></div><div class="loader"></div><h2>Opening your financial workspace</h2><p>'+html(startupStage)+'</p></main>';
}
function renderStartupFailure(){
 root!.innerHTML='<main class="loading-shell"><div class="brand"><span class="brand-mark">b</span><span>budget<span class="brand-v2"> V2</span></span></div><section class="startup-error" role="alert"><div class="eyebrow">STARTUP INTERRUPTED</div><h2>Budget V2 could not finish opening.</h2><p><strong>Last stage:</strong> '+html(startupStage)+'</p><p><strong>Technical result:</strong> <code>'+html(syncError)+'</code></p><p>Your staging workbook and saved browser data have not been cleared. Do not reinstall the backend or delete browser storage.</p><div class="startup-actions"><button type="button" class="primary" data-act="retry-startup">Retry connection</button><button type="button" class="secondary" data-act="return-connection">Change connection</button></div></section></main>';
}
function renderActivity(rows:readonly Extract<JournalRevision,{status:'active'}>[],limit=100):string{
 if(!model)return '';
 const groups:{d:string;rs:typeof rows[number][]}[]=[],clock=today();
 for(const r of rows.slice(0,limit)){const g=groups[groups.length-1];if(g?.d===r.event.date)g.rs.push(r);else groups.push({d:r.event.date,rs:[r]});}
 return groups.map(g=>'<div class="eday"><div class="eday-h"><span>'+fmtDate(g.d)+'</span></div>'+g.rs.map(r=>{
 const e=r.event,title=eventTitle(e,model!.accounts),meta=[eventDetails(e,model!.accounts),e.note,e.member,e.date>clock?'Planned · future dated':''].filter(Boolean).join(' · ');
 const editable=e.kind!=='reconciliation';
 return '<button type="button" class="erow activity-row" '+(editable?'data-act="edit"':'disabled')+' data-id="'+html(e.id)+'" data-kind="'+e.kind+'"><span class="eav '+(e.kind==='income'?'inc':'')+'">'+F.icon('c-'+(e.kind==='card-payment'?'card':e.kind==='income'?'wallet':e.kind==='transfer'?'swap':'tag'))+'</span><span class="l"><span class="t1">'+html(title)+'<span class="etags"> '+html([eventKind(e),e.tag].filter(Boolean).join(' · '))+'</span></span><span class="t2">'+html(meta)+'</span></span><span class="amt num '+(e.kind==='income'||e.kind==='refund'?'inc':'')+'">'+html(eventAmount(e))+'</span></button>';}).join('')+'</div>').join('');
}
function renderBudgetDialog(report:ReturnType<typeof buildReport>):string{
 if(!model)return '';
 const current=report&&report.kind==='ready'?report.config.budget:null;
 const period=current?.period??periodFor(cycle||cycleContaining(today()).id);
 const allocations=new Map((current?.allocations??[]).map(a=>[a.accountId,a]));
 const expense=[...model.accounts.values()].filter(a=>a.kind==='expense'&&!a.archived);
 const rows=expense.map(a=>{
  const old=allocations.get(a.id),amount=old?.amount===null||old?.amount===undefined?'':String(old.amount/100);
  const group=old?.group??'Variable';
  return '<div class="budget-edit-row"><strong>'+html(a.name)+'</strong><select name="group-'+html(a.id)+'"><option '+(group==='Fixed'?'selected':'')+'>Fixed</option><option '+(group==='Variable'?'selected':'')+'>Variable</option><option '+(group==='Discretionary'?'selected':'')+'>Discretionary</option><option '+(group==='Sinking'?'selected':'')+'>Sinking</option></select><input name="amount-'+html(a.id)+'" inputmode="decimal" placeholder="Unknown" value="'+html(amount)+'"><label class="check-label"><input type="checkbox" name="unplanned-'+html(a.id)+'" '+(old?.unplanned?'checked':'')+'> Unplanned</label></div>';
 }).join('');
 return '<dialog id="budget-dialog" class="modal" aria-labelledby="budget-dialog-title"><form data-form="budget" method="dialog"><input type="hidden" name="budgetBasis" value="'+model.cut.configSeq+'"><div class="modal-head"><div><div class="eyebrow">VERSIONED BUDGET SNAPSHOT</div><h2 id="budget-dialog-title">Category allocations</h2><p>Each category keeps its own remaining amount. Overspending never reduces another category.</p></div><button class="icon-button" type="button" data-act="close-budget" aria-label="Close budget editor">×</button></div>'+(previewMode?'<p class="preview-form-note">Read-only prototype. Changes are not saved.</p>':'')+'<div class="cycle-note">Cycle '+fmtDate(period.start)+' – '+fmtDate(period.end)+' · Starts on the 25th</div><div class="budget-edit-list">'+rows+'</div><div class="modal-actions"><button class="secondary" type="button" data-act="close-budget">Cancel</button><button class="primary" type="submit">'+(previewMode?'Preview only — not saved':'Save budget')+'</button></div></form></dialog>';
}
function renderTransactions(){
 const ac=[...model!.accounts.values()],opts=(xs:Account[])=>xs.map(a=>'<option value="'+html(a.id)+'">'+html(a.name)+'</option>').join('');
 return '<section class="card"><div class="filters"><label>Type<select id="transaction-kind"><option value="">All types</option>'+['expense','refund','income','transfer','card-payment','reconciliation'].map(k=>'<option value="'+k+'">'+k+'</option>').join('')+'</select></label><label>Category<select id="transaction-category"><option value="">All categories</option>'+opts(ac.filter(a=>a.kind==='expense'||a.kind==='income'))+'</select></label><label>Paid with<select id="transaction-account"><option value="">All accounts</option>'+opts(ac.filter(a=>a.kind==='asset'||a.kind==='liability'))+'</select></label><label>Search<input id="transaction-search" type="search" placeholder="Description, name or note"></label><label>Sort by<select id="transaction-sort"><option value="added">Added most recently</option><option value="date">Effective date</option></select></label></div><div id="transaction-count" aria-live="polite"></div><div id="transaction-list"></div><p aria-label="Totals for all matching entries">Net spent: <strong id="filtered-spent"></strong> · Income: <strong id="filtered-income"></strong> · Transfers: <strong id="filtered-transfers"></strong></p><button class="btn" data-act="more-rows" id="more-rows">Show more entries</button></section>';
}
const searchIndex=new WeakMap<JournalRevision,string>();
function searchText(r:Extract<JournalRevision,{status:'active'}>){let s=searchIndex.get(r);if(s!==undefined)return s;const e=r.event;s=[eventTitle(e,model!.accounts),eventDetails(e,model!.accounts),eventKind(e),e.note??'',e.date,fmtDate(e.date),e.member??'',e.tag??''].join(' ').toLowerCase();searchIndex.set(r,s);return s;}
function applyTransactionFilters(){
 const list=document.querySelector<HTMLElement>('#transaction-list');if(!list||!model)return;
 const val=(k:string)=>(document.getElementById(k) as HTMLInputElement|null)?.value||'';
 const q=val('transaction-search').trim().toLowerCase(),kind=val('transaction-kind'),cat=val('transaction-category'),ac=val('transaction-account'),p=periodFor(cycle);
 const rows=visibleJournal(model).filter(r=>{const e=r.event;return e.date>=p.start&&e.date<=p.end&&(!kind||kind===e.kind)&&(!cat||'categoryAccount' in e&&e.categoryAccount===cat)&&(!ac||r.lines.some(l=>l.accountId===ac))&&(!q||searchText(r).includes(q));});
 entryFilters={search:val('transaction-search'),kind,category:cat,account:ac,sort:val('transaction-sort')==='date'?'date':'added'};
 sortEntries(model,rows,entryFilters.sort==='date'?'date':'added');
 const totals=filteredEntryTotals(rows); // Full filtered set, not the visible page.
 for(const k of ['spent','income','transfers'] as const){const node=document.getElementById('filtered-'+k);if(node)node.textContent=fmt(totals[k]);}

 list.innerHTML=rows.length?renderActivity(rows,limit):(q||kind||cat||ac?'<p class="empty">No matching entries. Clear the filters to see other entries in this cycle.</p>':'<p class="empty">No entries in this cycle.</p>');
 document.querySelector('#transaction-count')!.textContent=Math.min(rows.length,limit)+' of '+rows.length+' entries shown';document.querySelector<HTMLElement>('#more-rows')!.hidden=rows.length<=limit;
}
function renderSetupPanel(){
 const m=model!,accounts=[...m.accounts.values()].filter(a=>(a.kind==='asset'||a.kind==='liability')&&!a.archived),cards=accounts.filter(a=>a.purpose==='card');
 return '<section class="card"><div class="sec-h"><h2>Financial foundations</h2></div><p>Your budget cycle is fixed at the 25th through the 24th. Historical cycles are not reassigned.</p><button class="btn" data-act="open-budget">Edit category budgets</button></section>'+
 '<section class="card"><div class="sec-h"><h2>Record balances</h2></div>'+accounts.map(a=>'<div class="fin-row"><span>'+html(a.name)+'</span><button class="btn sm" data-act="record-balance" data-id="'+html(a.id)+'">Record balance</button></div>').join('')+'</section><section class="card"><div class="sec-h"><h2>Card statements</h2></div>'+cards.map(a=>'<div class="fin-row"><span>'+html(a.name)+'</span><button class="btn sm" data-act="manage-card-window" data-id="'+html(a.id)+'">Add statement window</button></div>'+cardConfig(m.configuration,a.id,m.cut.configSeq).windows.map(w=>'<div class="fin-row"><span>'+fmtDate(w.statementDate)+' · due '+fmtDate(w.dueDate)+'</span><button class="btn sm" data-act="manage-card-window" data-id="'+html(a.id)+'" data-window="'+html(w.id)+'">Edit due date</button></div>').join('')).join('')+'</section><section class="card"><h2>Connection</h2><p>'+(previewMode?'No Apps Script, Google Sheets or IndexedDB connection is active.':'Synthetic staging · journal '+m.cut.journalSeq+' · configuration '+m.cut.configSeq)+'</p>'+(previewMode?'':'<button class="btn" data-act="sync">Sync now</button> <button class="btn" data-act="lock">Lock</button>')+'</section>';
}
function renderWorkspace(){
 const now=today(),cur=cycleContaining(now).id,keys=periods(model!,now).filter(k=>k<=cur);if(!cycle||!keys.includes(cycle))cycle=cur;
 const p=buildReport()!;lastReport=p;const shown=pref('amounts')==='1';
 const content=view==='overview'?F.overview(model!,p,cycle,now,shown):view==='wealth'?F.wealth(model!,p):view==='cards'?F.cardBills(model!,p):view==='transactions'?renderTransactions():view==='trend'?F.trend(model!,now,cycle,trendLength):view==='disc'?F.discretionary(model!,now,cycle,discAll):renderSetupPanel();
 const title=F.navs.find(x=>x[0]===view)?.[1]||'Overview',legacyId=view==='transactions'?'entries':view;
 const vault='<button type="button" class="nv vault-link" data-act="open-vault"><span class="nvi">'+F.icon('i-vault')+'</span><span>Vault</span></button>';
 const theme=pref('theme');if(theme==='dark'||theme==='light')document.documentElement.dataset.theme=theme;
 document.body.dataset.view=legacyId;document.documentElement.style.setProperty('--fsu',pref('size')==='large'?'1.15':'1');
 const status=previewMode?'Read-only preview':busy?'Synchronising':syncError?'Sync needs attention':lastSync?'Last synced '+new Date(lastSync).toLocaleTimeString():'Not synced';
 root!.innerHTML=symbols+'<div class="app-shell fin-workspace"><div class="shell" id="shell">'+v1Header+'<nav class="navbar" id="navbar" aria-label="Sections">'+F.nav(view)+vault+'<button class="nv nv-more" data-act="more"><span class="nvi">'+F.icon('i-more')+'</span><span>More</span></button></nav></div><main class="wrap" id="main"><div class="pagehead"><h1>'+title+'</h1><small class="fin-env">'+(previewMode?'SYNTHETIC PREVIEW':'SYNTHETIC STAGING')+'</small></div><div class="notice-line" role="status" aria-live="polite">'+html(notice||syncError)+'</div><section class="view" id="v-'+legacyId+'">'+content+'</section></main><button class="fab" data-act="add" aria-label="Add entry">'+F.icon('i-plus')+'</button><dialog class="modal" id="finance-more"><h2>More</h2><div class="fin-more-links">'+F.nav(view,true)+'</div><button class="btn" data-act="close-more">Close</button></dialog><div id="finance-dialog-slot"></div></div>';
 const by=(id:string)=>document.getElementById(id)!;by('cycPick').innerHTML=keys.map(k=>'<option value="'+k+'" '+(k===cycle?'selected':'')+'>'+F.monthLabel(k)+(k===cur?' (now)':'')+'</option>').join('');
 const per=periodFor(cycle),dt=F.progress(cycle,now);by('cycLabel').textContent=new Intl.DateTimeFormat('en-GB',{month:'short',timeZone:'UTC'}).format(new Date(cycle+'-15T00:00:00Z'))+'-'+cycle.slice(2,4)+(cycle===cur?' (now)':'');by('cycRange').textContent=fmtDate(per.start)+' – '+fmtDate(per.end);by('cycDay').textContent=dt.label;by('cycFill').style.width=dt.f*100+'%';by('statusText').textContent=status;by('status').setAttribute('aria-label',status);
 (by('cycPrev') as HTMLButtonElement).disabled=keys.indexOf(cycle)>=keys.length-1;(by('cycNext') as HTMLButtonElement).disabled=keys.indexOf(cycle)<=0;
 root!.querySelectorAll<HTMLDetailsElement>('[data-fold]').forEach(d=>{d.open=pref('fold.'+d.dataset.fold)==='1';});
 if(view==='transactions'){
  for(const [key,value] of Object.entries(entryFilters)){const el=by('transaction-'+key) as HTMLInputElement|HTMLSelectElement;el.value=value;}
  applyTransactionFilters();
 }
}
function render(){
 const sheet=document.querySelector<HTMLLinkElement>('#finance-theme');if(sheet)sheet.media=model?'all':'not all';
 if(!model){document.body.removeAttribute('data-view');}
 // Do not erase a draft or close its dialog when an unrelated sync/timer completes.
 if(model&&root?.querySelector('dialog[open]'))return;
 if(model&&view==='transactions'&&document.activeElement?.closest('#v-entries .filters'))return;
 if(previewMode){if(!model){renderLoading();return;}renderWorkspace();return;}
 if(syncError&&!model&&api&&replica){renderStartupFailure();return;}
 if(connecting&&!model){renderLoading();return;}
 if(!api||!replica){renderConnect();return;}
 if(!model){renderLoading();return;}
 renderWorkspace();
}
function showNotice(message:string){notice=message;render();window.setTimeout(()=>{if(notice===message){notice='';render();}},3500);}
async function connectStaging(password:string){
 if(connecting||busy)return;
 if(!endpoint){renderConnect();return;}
 connecting=true;syncError='';
 try{
  startupStage='Verifying the synthetic staging service';renderLoading();
  const client=new BudgetApi(endpoint,password);
  const status=await client.health() as Record<string,unknown>;
  if(status.schema!=='v2-finance-2'||typeof status.environment!=='string'||!status.environment.startsWith('staging-')||status.configured!==true||status.accessMode!=='password-staging')throw new ApiError('wrong-staging-environment');
  environment=status.environment;
  startupStage='Opening the local financial database';renderLoading();
  const opened=await FinancialReplica.open(environment,'owner');
  api=client;replica=opened;localStorage.setItem(ENDPOINT_KEY,endpoint);
  await syncNow();
 }catch(e){syncError=e instanceof ApiError?e.code:e instanceof Error?e.message:'connection-failed';}
 finally{connecting=false;render();if(openVaultOnConnect&&api&&replica&&model){openVaultOnConnect=false;openVault();}}
}
function lockWorkspace(){
 entrySheet?.dialog.close();entrySheet=null;lastEntry=undefined;
 entryFilters={...entryFilterDefaults};
 disposeVault();
 if(syncTimer!==undefined){window.clearInterval(syncTimer);syncTimer=undefined;}
 api=null;replica?.close();replica=null;model=null;environment='';notice='';editingId=null;lastReport=null;
}
function changeConnection(){
 if(connecting||busy)return;
 lockWorkspace();syncError='';renderConnect();
}
async function syncNow():Promise<boolean>{
 if(!api||!replica||busy)return false;
 busy=true;syncError='';startupStage='Checking pending local transactions';render();
 let succeeded=false;
 try{
  for(const p of await replica.pendingJournal()){
   const result=await api.commitJournal(p.command);
   if(result.status==='committed')await replica.acknowledgeJournal(result);
   else throw new ApiError(result.status==='conflict'?'transaction-conflict':result.code);
  }
  startupStage='Checking pending local configuration';
  for(const p of await replica.pendingConfig()){
   const result=await api.commitConfiguration(p.command);
   if(result.status==='committed')await replica.acknowledgeConfig(result);
   else throw new ApiError(result.status==='conflict'?'configuration-conflict':result.code);
  }
  let caughtUp=false;
  for(let page=0;page<25;page++){
   startupStage='Fetching the consistent snapshot from Google Sheets';
   const cursor=await replica.cursors(),snapshot=await api.snapshot(cursor.journal,cursor.configuration,200);
   startupStage='Applying the snapshot to the local financial database';
   await replica.applySnapshot(snapshot,cursor.journal,cursor.configuration);
   const next=await replica.cursors();
   if(next.journal===snapshot.basis.journalSeq&&next.configuration===snapshot.basis.configSeq){caughtUp=true;break;}
   if(next.journal===cursor.journal&&next.configuration===cursor.configuration)throw new ApiError('sync-made-no-progress');
  }
  if(!caughtUp)throw new ApiError('sync-backlog');
  startupStage='Restoring the financial workspace';
  const nextModel=await replica.model();if(!model||!nextModel||model.cut.journalSeq!==nextModel.cut.journalSeq||model.cut.configSeq!==nextModel.cut.configSeq||model.accounts.size!==nextModel.accounts.size||[...nextModel.accounts].some(([id,a])=>model!.accounts.get(id)?.version!==a.version))model=nextModel;
  if(!model)throw new ApiError('consistent-snapshot-not-available');
  lastSync=Date.now();startupStage='Ready';succeeded=true;
  if(syncTimer===undefined)syncTimer=window.setInterval(()=>{void syncNow();},30000);
 }catch(e){
  syncError=e instanceof ApiError?e.code:e instanceof Error?e.message:'sync-failed';
  if(['incorrect-password','password-required','password-not-configured'].includes(syncError))lockWorkspace();
 }finally{busy=false;render();}
 return succeeded;
}
function openDialog(selector:string){const dialog=document.querySelector<HTMLDialogElement>(selector);if(dialog&&!dialog.open)dialog.showModal();}
function latestRevision(idValue:string){return model?.journal.filter(r=>r.transactionId===idValue).sort((a,b)=>b.revision-a.revision)[0]??null;}
// Existing V2 rule, same as the server. Preflight the current synced cut so a known bad
// linked refund or edit is not added to the offline queue. The server still decides on conflicts.
function preflightEntry(command:FinancialCommand){
 if(!model)throw Error('Reconnect to your workspace.');
 const latest=new Map<string,JournalRevision>();for(const r of model.journal){if(r.commitSeq>model.cut.journalSeq)continue;const old=latest.get(r.transactionId);if(!old||old.revision<r.revision)latest.set(r.transactionId,r);}
 try{const p=planCommit(command,latest,model.accounts,model.cut.journalSeq+1,()=>new Date().toISOString());
  if(p.result.status==='conflict')throw Error('This entry changed. Reopen it before saving.');
 }catch(e){const code=e instanceof Error?e.message:'invalid-entry';
  const messages:Record<string,string>={'unknown-refund-purchase':'A linked refund needs an existing, synchronised expense. Clear or correct the link first.','refund-purchase-mismatch':'The refund must use the same category and funding account as the original purchase and cannot predate it.','refund-exceeds-purchase':'Linked refunds must not exceed the original purchase. Review the amount before saving.'};
  throw Error(messages[code]||code);}
}
async function deleteEntry(idValue:string){
 if(previewMode){showNotice('Read-only prototype: no transaction was deleted.');return;}
 if(!replica)throw Error('Reconnect before deleting.');const latest=latestRevision(idValue);if(!latest||latest.status!=='active')throw Error('This entry is no longer active.');
 if(latest.revision!==editingVersion)throw Error('This entry changed. Reopen it before deleting.');
 const cmd:FinancialCommand={kind:'delete',operationId:id('op'),expectedRevision:latest.revision,transactionId:idValue};preflightEntry(cmd);await replica.enqueueJournal(cmd);
 entrySheet?.dialog.close();
 showNotice('Deletion saved locally; synchronising.');await syncNow();
}
function openEntry(idValue:string|null=null){
 if(!model)return;
 const active=idValue?visibleJournal(model).find(r=>r.transactionId===idValue):undefined;
 if(idValue&&!active){showNotice('This entry is no longer active.');return;}
 if(active?.event.kind==='reconciliation'){showNotice('Reconciliation adjustments are append-only. Use Record balance.');return;}
 editingId=idValue;editingVersion=active?.revision??0;
 const slot=document.getElementById('finance-dialog-slot');if(!slot)return;
 const current=openEntrySheet(slot,{model,now:today(),preview:previewMode,...(lastEntry?{last:lastEntry}:{}),...(active?{event:active.event}:{}),onDelete:()=>idValue?deleteEntry(idValue):Promise.resolve()});entrySheet=current;
 current.dialog.addEventListener('close',()=>{if(entrySheet===current){entrySheet=null;editingId=null;}},{once:true});
}
async function saveEntry(form:HTMLFormElement,again:boolean){
 const sheet=entrySheet;if(!sheet||sheet.form!==form)return;
 if(previewMode){sheet.dialog.close();showNotice('Read-only prototype: no transaction was saved.');return;}
 if(!replica||!model)throw Error('Reconnect to your workspace before saving.');
 const existing=editingId?latestRevision(editingId):null;
 if(editingId&&(!existing||existing.status!=='active'))throw new ApiError('transaction-no-longer-active');
 if(existing&&existing.revision!==editingVersion)throw Error('This entry changed. Close it and reopen before saving.');
 const event=sheet.event(editingId??id('txn'));
 const cmd:FinancialCommand={kind:'save',operationId:id('op'),expectedRevision:existing?.revision??0,event};preflightEntry(cmd);await replica.enqueueJournal(cmd);
 const {category,mode,source,card,dest}=sheet.values();lastEntry={category,mode:'bank',source:mode==='bank'?source:lastEntry?.source||'',card:card||lastEntry?.card||'',dest:dest||lastEntry?.dest||''};
 editingId=null;
 if(!again)sheet.dialog.close();else {sheet.resetAfterAdd();let msg=form.querySelector('[data-entry-status]');if(!msg){msg=document.createElement('small');msg.setAttribute('data-entry-status','');msg.setAttribute('role','status');form.querySelector('.entryfoot')!.prepend(msg);}msg.textContent='Entry saved on this device; server confirmation pending.';}
 showNotice('Entry stored on this device. Server confirmation is pending.');
 const ok=await syncNow();const msg=form.querySelector('[data-entry-status]');
 if(msg&&sheet.dialog.open)msg.textContent=ok?'Entry synchronised. Ready for another.':'Entry saved on this device; server confirmation pending.';
}
function openBudget(){const slot=document.getElementById('finance-dialog-slot');if(!slot)return;slot.innerHTML=renderBudgetDialog(buildReport());openDialog('#budget-dialog');}
async function saveBudget(form:HTMLFormElement){
 if(previewMode){document.querySelector<HTMLDialogElement>('#budget-dialog')?.close();showNotice('Read-only prototype: no budget changes were saved.');return;}
 if(!replica||!model)return;
 const report=buildReport(),current=report?.kind==='ready'?report.config.budget:null,period=current?.period??periodFor(cycle||cycleContaining(today()).id),fd=new FormData(form);
 if(String(fd.get('budgetBasis'))!==String(model.cut.configSeq))throw Error('Configuration changed. Reopen the budget to review it.');
 const previousArchived=current?.allocations.filter(a=>model!.accounts.get(a.accountId)?.archived)??[];
 const allocations:AllocationSnapshot['allocations']=[...model.accounts.values()].filter(a=>a.kind==='expense'&&!a.archived).map(a=>{
  const raw=String(fd.get('amount-'+a.id)||'').trim(),unplanned=fd.get('unplanned-'+a.id)==='on';
  const amount=unplanned?parseINR('0'):raw?parseINR(raw):null;
  return {accountId:a.id,group:String(fd.get('group-'+a.id)||'Variable') as ExpenseGroup,unplanned,amount};
 });
 const value:ConfigValue={kind:'budget',snapshot:{period,allocations:[...previousArchived,...allocations]}};
 const key=configKey(value),latest=model.configuration.filter(r=>configKey(r.command.value)===key).sort((a,b)=>b.version-a.version)[0];
 const command:ConfigCommand={operationId:id('cfg'),expectedVersion:latest?.version??0,value};
 await replica.enqueueConfig(command);
 document.querySelector<HTMLDialogElement>('#budget-dialog')?.close();
 showNotice('Budget configuration stored locally.');await syncNow();
}
root.addEventListener('click',event=>{
 const target=event.target as HTMLElement,button=target.closest<HTMLElement>('[data-act],[data-view]');
 if(!button||!root!.contains(button))return;
 const action=button.dataset.act;
 if(button.dataset.view&&views.includes(button.dataset.view)){event.preventDefault();document.querySelector<HTMLDialogElement>('#finance-more')?.close();const next=button.dataset.view; const h=next==='transactions'?'entries':next;if(location.hash!=='#'+h)history.pushState(null,'','#'+h);view=next;limit=100;render();window.scrollTo(0,0);return;}
 if(action==='more'){openDialog('#finance-more');return;}
 if(action==='close-more'){document.querySelector<HTMLDialogElement>('#finance-more')?.close();return;}
 if(action==='cyc-next'||action==='cyc-prev'){const keys=periods(model!,today()).filter(k=>k<=cycleContaining(today()).id);cycle=keys[keys.indexOf(cycle)+(action==='cyc-next'?-1:1)]??cycle;limit=100;render();return;}
 if(action==='explain'&&model&&lastReport){const slot=document.getElementById('finance-dialog-slot');if(slot){slot.innerHTML='<dialog class="modal" id="finance-why" aria-label="How it is worked out">'+F.explain(model,lastReport,button.dataset.metric||'',view!=='overview'||pref('amounts')==='1')+'<button type="button" class="btn" data-act="close-why">Done</button></dialog>';openDialog('#finance-why');}return;}
 if(action==='close-why'){document.querySelector<HTMLDialogElement>('#finance-why')?.close();return;}
 if(action==='money-eye'){setPref('amounts',pref('amounts')==='1'?'0':'1');render();return;}
 if(action==='theme'){const dark=document.documentElement.dataset.theme?document.documentElement.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;setPref('theme',dark?'light':'dark');render();return;}
 if(action==='text-size'){setPref('size',pref('size')==='large'?'normal':'large');render();return;}
 if(action==='status-info'){showNotice(previewMode?'Read-only preview. No financial data is sent.':syncError||'Open Setup to synchronise or lock the workspace.');return;}
 if(action==='more-rows'){limit+=100;applyTransactionFilters();return;}
 if(action==='trend-range'){trendLength=Number(button.dataset.n)||6;render();return;}
 if(action==='disc-range'){discAll=button.dataset.n==='all';render();return;}
 if((action==='record-balance'||action==='manage-card-window')&&button.dataset.id){setupRequest={kind:action==='record-balance'?'balance':'card-window',accountId:button.dataset.id,...(button.dataset.window?{windowId:button.dataset.window}:{})};const slot=document.getElementById('finance-dialog-slot');if(slot&&model){slot.innerHTML=renderFinanceSetupDialog(model,today(),setupRequest,previewMode);openDialog('#finance-setup-dialog');}return;}
 if(action==='close-finance-setup'){document.querySelector<HTMLDialogElement>('#finance-setup-dialog')?.close();setupRequest=null;return;}

 if(action==='sync'){void syncNow();return;}
 if(action==='retry-startup'){
  if(api&&replica){void syncNow();return;}
  renderConnect();return;
 }
 if(action==='open-vault'){openVault();return;}
 if(action==='return-connection'||action==='lock'){changeConnection();return;}
 if(action==='add'){openEntry();return;}
 if(action==='edit'){const idValue=button.dataset.id;if(idValue)openEntry(idValue);return;}
 if(action==='open-budget'){openBudget();return;}
 if(action==='close-budget'){document.querySelector<HTMLDialogElement>('#budget-dialog')?.close();return;}
 if(action==='change-endpoint'){changeConnection();return;}
});
root.addEventListener('input',event=>{
 const target=event.target as HTMLElement;if(target.id==='transaction-search'){limit=100;applyTransactionFilters();}
});
root.addEventListener('change',event=>{
 const target=event.target as HTMLElement;
 if(['transaction-kind','transaction-category','transaction-account','transaction-sort'].includes(target.id)){limit=100;applyTransactionFilters();}
 if(target.id==='cycPick'){cycle=(target as HTMLSelectElement).value;limit=100;render();}
});
root.addEventListener('submit',event=>{
 const form=event.target as HTMLFormElement;if(!form.matches('form[data-form]'))return;event.preventDefault();
 void (async()=>{
  try{
   const kind=form.dataset.form;
   if(kind==='endpoint'){
    if(connecting||busy)return;
    const fd=new FormData(form);endpoint=String(fd.get('endpoint')||'').trim();
    const password=String(fd.get('password')||'');
    await connectStaging(password);return;
   }
   if(kind==='finance-setup'){
    if(!model||!setupRequest||submitting||busy||!replica||previewMode)return;
    submitting=true;const dlg=form.closest('dialog');try{
     const command=financeSetupCommand(model,today(),setupRequest,new FormData(form),{operationId:id('cfg'),observationId:id('obs'),capturedAt:new Date().toISOString()});
     await replica.enqueueConfig(command);dlg?.close();setupRequest=null;showNotice('Saved on this device; server confirmation pending.');await syncNow();
    }catch(e){const msg=form.querySelector<HTMLElement>('[data-finance-error]')??form.appendChild(document.createElement('p'));msg.setAttribute('role','alert');msg.textContent=financeSetupError(e);}finally{submitting=false;}return;
   }
   if(kind==='entry'){if(submitting)return;submitting=true;try{await saveEntry(form,(event as SubmitEvent).submitter?.getAttribute('value')==='again');}finally{submitting=false;}return;}
   if(kind==='budget'){if(submitting)return;submitting=true;try{await saveBudget(form);}finally{submitting=false;}return;}
  }catch(e){const msg=e instanceof Error?e.message:'request-failed';if(form.closest('dialog[open]')){const error=form.querySelector('[role="alert"]')??form.appendChild(document.createElement('p'));error.setAttribute('role','alert');error.removeAttribute('hidden');error.textContent=msg;}else{syncError=msg;render();}}
 })();
});
window.addEventListener('popstate',()=>{const h=fromHash();view=views.includes(h)?h:'overview';render();});
root.addEventListener('toggle',e=>{const d=e.target as HTMLDetailsElement;if(d.dataset.fold)setPref('fold.'+d.dataset.fold,d.open?'1':'0');},true);
window.addEventListener('online',()=>{void syncNow();});
window.addEventListener('beforeunload',()=>{if(syncTimer!==undefined)window.clearInterval(syncTimer);});
void (async()=>{
 if(previewMode){environment='SYNTHETIC PREVIEW';model=createPreviewModel(today());render();return;}
 render();
})();
