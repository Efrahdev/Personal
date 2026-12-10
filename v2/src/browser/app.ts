import { canLinkVaultFile, chooseVaultFile, readVaultFile, rememberVaultFile, savedVaultFile, forgetVaultFile, type VaultFileHandle } from './vault-file-reference.js';
import { renderV1Shell, folded, icon, cycleLabel } from './v1-shell.js';
import { BudgetApi, ApiError } from './api.js';
import { FinancialReplica, type ReplicaModel } from './financial-replica.js';
import { parseINR } from '../domain/money.js';
import { calendarDate, type CalendarDate } from '../domain/date.js';
import { cycleContaining, reportFinance } from '../domain/reporting.js';
import { activeAsOf } from '../domain/ledger.js';
import { createPreviewModel } from './preview-data.js';
import { cardConfig, configKey, reportingConfig, type ConfigCommand, type ConfigValue } from '../domain/financial-config.js';
import type { AllocationSnapshot, ExpenseGroup } from '../domain/reporting.js';
import { cardReport } from '../domain/card-statements.js';
import type { Account, FinancialEvent, JournalRevision } from '../domain/contracts.js';

const root=document.querySelector<HTMLElement>('#app');
if(!root)throw new Error('app-root-missing');
const ENDPOINT_KEY='budget.v2.endpoint';
const previewMode=new URLSearchParams(window.location.search).get('preview')==='1';
let endpoint=previewMode?'':localStorage.getItem(ENDPOINT_KEY)||'';
let api:BudgetApi|null=null,replica:FinancialReplica|null=null,model:ReplicaModel|null=null;
let environment='',view='overview',editingId:string|null=null;
let selectedCycle='',moreOpen=false,trendRange=6,discRange='all',discTag:string|null=null;
const openFolds=new Set<string>();
const entryFilters={category:'',kind:'',payment:'',query:'',sort:'added' as 'added'|'date'};
let theme=localStorage.getItem('budget.v2.theme')||'';
if(theme==='dark'||theme==='light')document.documentElement.dataset.theme=theme;
let textScale=Number(localStorage.getItem('budget.v2.textScale')||1);if(![1,1.15,1.3].includes(textScale))textScale=1;document.documentElement.style.setProperty('--fsu',String(textScale));
let moneyShown=localStorage.getItem('budget.v2.showMoney')==='1';
let connecting=false,busy=false,syncError='',notice='',lastSync=0,syncTimer:number|undefined,startupStage='Starting Budget V2';
let lastReport:ReturnType<typeof buildReport>|null=null;

const html=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const inr=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2});
const fmt=(n:number|null|undefined)=>n===null||n===undefined?'—':inr.format(n/100);
const fmtDate=(value:string)=>{const [y,m,d]=value.split('-').map(Number);return new Intl.DateTimeFormat('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(y!,m!-1,d!)));};
function today():CalendarDate{
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const get=(type:Intl.DateTimeFormatPartTypes)=>parts.find(x=>x.type===type)?.value||'';
 return calendarDate(get('year')+'-'+get('month')+'-'+get('day'));
}
function id(prefix:string){return prefix+'-'+crypto.randomUUID().replace(/-/g,'').toLowerCase();}
function accountName(id:string,accounts:ReadonlyMap<string,Account>){return accounts.get(id)?.name||'Unknown account';}
function currentRevisions(rows:readonly JournalRevision[]):Extract<JournalRevision,{status:'active'}>[] {
 const latest=new Map<string,JournalRevision>();for(const r of rows){const old=latest.get(r.transactionId);if(!old||r.revision>old.revision)latest.set(r.transactionId,r);}
 return [...latest.values()].filter((r):r is Extract<JournalRevision,{status:'active'}>=>r.status==='active');
}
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
function eventTone(e:FinancialEvent):string{return e.kind==='income'||e.kind==='refund'?'positive':e.kind==='expense'?'negative':'neutral';}
function eventKind(e:FinancialEvent):string{return ({expense:'Expense',refund:'Refund',income:'Income',transfer:'Transfer','card-payment':'Card payment',reconciliation:'Reconciliation'} as const)[e.kind];}
function periods(){
 const current=cycleContaining(today(),25),items=new Map([[current.id,current]]);
 if(model){for(const r of currentRevisions(model.journal)){const p=cycleContaining(r.event.date,25);items.set(p.id,p);}
 for(const c of model.configuration){const v=c.command.value;if(v.kind==='budget')items.set(v.snapshot.period.id,v.snapshot.period);}}
 const keys=[...items.keys()].sort(),first=keys[0]??current.id,last=keys[keys.length-1]??current.id;
 const ordinal=(key:string)=>Number(key.slice(0,4))*12+Number(key.slice(5,7))-1;
 const lower=ordinal(first),upper=Math.max(ordinal(last),ordinal(current.id)+1);
 // Expose empty cycles as navigation targets, not invented historical budgets.
 // The cap prevents pathological imported date ranges from locking the interface.
 for(let i=Math.max(lower,upper-239);i<=upper;i++){
  const y=Math.floor(i/12),m=i%12+1;
  const p=cycleContaining(calendarDate(String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-01'),25);items.set(p.id,p);
 }
 return [...items.values()].sort((a,b)=>a.id.localeCompare(b.id));
}
function chosenPeriod(){const ps=periods();return ps.find(p=>p.id===selectedCycle)??cycleContaining(today(),25);}
function chosenDate(){const p=chosenPeriod(),now=today();return p.end<now?p.end:p.start>now?p.start:now;}
function buildReport(){
 if(!model)return null;
 const asOf=chosenDate(),config=reportingConfig(model.configuration,asOf,model.cut.configSeq);
 const cards=[...model.accounts.values()].filter(a=>a.kind==='liability'&&a.purpose==='card'&&!a.archived);
 const cardReports=cards.map(card=>{
  const cfg=cardConfig(model!.configuration,card.id,model!.cut.configSeq);
  try{return {account:card,report:cfg.windows.length?cardReport(model!.journal,model!.accounts,card.id,cfg.windows,cfg.assignments,asOf,model!.cut.journalSeq):null,error:''};}
  catch(e){return {account:card,report:null,error:e instanceof Error?e.message:'statement-unavailable'};}
 });
 if(!config.budget)return {kind:'unconfigured' as const,asOf,config,cardReports};
 const report=reportFinance(model.journal,model.accounts,asOf,config.budget,config.policies,model.cut.journalSeq);
 return {kind:'ready' as const,asOf,config,report,cardReports,transactions:currentRevisions(model.journal).filter(r=>r.event.date>=config.budget!.period.start&&r.event.date<=config.budget!.period.end).sort((a,b)=>b.event.date.localeCompare(a.event.date)||b.commitSeq-a.commitSeq)};
}
function navButton(key:string,label:string,icon:string){
 return '<button type="button" class="nav-item '+(view===key?'active':'')+'" data-view="'+key+'" '+(view===key?'aria-current="page"':'')+'><span class="nav-icon" aria-hidden="true">'+icon+'</span><span>'+label+'</span></button>';
}
const icons={overview:'◫',transactions:'≡',cards:'▣',wealth:'◇',setup:'⚙'};
let vaultFrame:HTMLIFrameElement|null=null,vaultBar:HTMLElement|null=null,vaultHandle:VaultFileHandle|null=null;
let vaultReady=false,vaultSequence=0,vaultPending:{id:number;handle:VaultFileHandle}|null=null;
function vaultStatus(message:string,reconnect=false){
 if(!vaultBar)return;
 vaultBar.querySelector<HTMLElement>('[data-vault-status]')!.textContent=message;
 const retry=vaultBar.querySelector<HTMLButtonElement>('[data-vault-reconnect]')!;
 retry.hidden=!reconnect;
}
async function sendVaultFile(handle:VaultFileHandle,requestAccess:boolean){
 const frame=vaultFrame;if(!frame||!vaultReady||frame.hidden)return;
 const seq=++vaultSequence;
 try{
  const file=await readVaultFile(handle,requestAccess);
  if(frame!==vaultFrame||seq!==vaultSequence||frame.hidden)return;
  if(!file){vaultStatus('Your linked Vault needs browser permission.',true);return;}
  vaultPending={id:seq,handle};
  frame.contentWindow?.postMessage({type:'budget-vault:file',id:seq,file},'*');
  vaultStatus('Opening your saved Vault…');
 }catch{if(frame===vaultFrame&&seq===vaultSequence)vaultStatus('Could not read the linked file. Reconnect it or select another CSV.',true);}
}
async function restoreVaultReference(){
 if(previewMode||!canLinkVaultFile()||!vaultReady)return;
 const frame=vaultFrame;
 try{
  const handle=await savedVaultFile();
  if(frame!==vaultFrame||!frame||frame.hidden)return;
  vaultHandle=handle;
  if(handle)await sendVaultFile(handle,false);
  else vaultStatus('Link your existing CSV once to reopen it after a refresh.');
 }catch{if(frame===vaultFrame)vaultStatus('File linking is unavailable. You can still open a CSV for this session.');}
}
function createVaultBar(){
 const bar=document.createElement('div');bar.id='vault-file-bar';bar.className='vault-file-bar';
 bar.innerHTML='<span data-vault-status role="status">Checking saved Vault…</span><button type="button" class="btn sm" data-vault-reconnect hidden>Reconnect</button><button type="button" class="btn sm" data-vault-link>Link Vault file</button><button type="button" class="btn sm ghost" data-vault-forget>Forget link</button>';
 const link=bar.querySelector<HTMLButtonElement>('[data-vault-link]')!;
 const retry=bar.querySelector<HTMLButtonElement>('[data-vault-reconnect]')!;
 const forget=bar.querySelector<HTMLButtonElement>('[data-vault-forget]')!;
 link.addEventListener('click',()=>{void(async()=>{
  const frame=vaultFrame;if(!frame||!vaultReady)return;
  try{const handle=await chooseVaultFile();if(frame!==vaultFrame)return;vaultHandle=handle;await sendVaultFile(handle,false);}
  catch(error){if(frame===vaultFrame&&!(error instanceof DOMException&&error.name==='AbortError'))vaultStatus('Could not link this file.');}
 })();});
 retry.addEventListener('click',()=>{if(vaultHandle)void sendVaultFile(vaultHandle,true);});
 forget.addEventListener('click',()=>{void(async()=>{
  const frame=vaultFrame;vaultSequence++;vaultPending=null;vaultHandle=null;
  try{await forgetVaultFile();if(frame===vaultFrame){frame?.contentWindow?.postMessage('budget-vault:forget','*');vaultStatus('Vault file link removed.');}}
  catch{if(frame===vaultFrame)vaultStatus('Could not remove the saved link.');}
 })();});
 document.body.append(bar);vaultBar=bar;
}
function openVault(){
 if(!model||(!previewMode&&(!api||!replica)))return;
 if(!vaultFrame){
  const frame=document.createElement('iframe');frame.id='vault-frame';frame.title='Budget Vault';
  frame.setAttribute('sandbox','allow-scripts');
  frame.src='./vault.html'+(previewMode?'?preview=1':'');
  document.body.append(frame);vaultFrame=frame;vaultReady=false;
  if(!previewMode&&canLinkVaultFile()){createVaultBar();frame.classList.add('vault-file-linked-layout');}
 }
 root!.hidden=true;vaultFrame.hidden=false;if(vaultBar)vaultBar.hidden=false;
 vaultFrame.contentWindow?.postMessage('budget-vault:show','*');
}
function returnToBudget(){
 if(!vaultFrame)return;
 vaultSequence++;vaultPending=null;
 vaultFrame.contentWindow?.postMessage('budget-vault:hide','*');
 vaultFrame.hidden=true;if(vaultBar)vaultBar.hidden=true;root!.hidden=false;
}
function disposeVault(){vaultSequence++;vaultPending=null;vaultHandle=null;vaultReady=false;vaultFrame?.remove();vaultBar?.remove();vaultFrame=null;vaultBar=null;root!.hidden=false;}
window.addEventListener('message',event=>{
 if(!vaultFrame||event.source!==vaultFrame.contentWindow||event.origin!=='null')return;
 if(event.data==='budget-vault:back'){returnToBudget();return;}
 if(event.data==='budget-vault:ready'){
  vaultReady=true;if(!vaultFrame.hidden)void restoreVaultReference();return;
 }
 if(previewMode||!event.data||typeof event.data!=='object'||!vaultPending||event.data.id!==vaultPending.id)return;
 if(event.data.type==='budget-vault:accepted'){
  const p=vaultPending;vaultPending=null;
  void rememberVaultFile(p.handle).then(()=>{if(vaultFrame&&!vaultFrame.hidden)vaultStatus('Vault file linked · retained across refreshes when browser permission allows.');}).catch(()=>vaultStatus('Vault opened, but its file link could not be saved.'));
 }else if(event.data.type==='budget-vault:rejected'){vaultPending=null;vaultStatus('The selected CSV is not a valid Vault. Existing saved link unchanged.');}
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
function bar(value:number,maximum:number){const pct=maximum>0?Math.max(0,Math.min(100,value/maximum*100)):0;return '<span class="bar-track"><span class="bar-fill" style="width:'+pct.toFixed(1)+'%"></span></span>';}
function renderMetric(label:string,value:string,sub:string,tone=''){
 return '<article class="metric-card"><div class="metric-label">'+label+'</div><div class="metric-value '+tone+'">'+value+'</div><div class="metric-sub">'+sub+'</div></article>';
}
function renderBudgetRows(report:ReturnType<typeof buildReport> extends infer T?T:never):string{
 if(!report||report.kind!=='ready')return '';
 const rows=report.report.budget.rows.slice().sort((a,b)=>(b.spent??0)-(a.spent??0));
 return rows.map(r=>{
  const allocation=r.allocated,spent=r.spent,unplanned=r.unplanned===true;
  const rawRatio=allocation===null||unplanned?0:allocation>0?spent/allocation*100:spent>0?100:0;
  const barWidth=Math.min(100,Math.max(0,rawRatio)),over=!unplanned&&allocation!==null&&spent>allocation;
  const allocationLabel=unplanned?'unbudgeted':allocation===null?'not set':fmt(allocation);
  const usageLabel=unplanned?'No allocation cap':allocation===null?'Allocation unknown':allocation>0?(over?Math.round(rawRatio)+'% used · '+fmt(spent-allocation)+' over':Math.round(rawRatio)+'% used'):(over?fmt(spent)+' over zero allocation':'—');
  const barMarkup=unplanned||allocation===null?'':'<div class="bar-track"><span class="bar-fill '+(over?'over':'')+'" style="width:'+barWidth.toFixed(1)+'%"></span></div>';
  const remainingLabel=unplanned?'Unbudgeted category':r.remaining===null?'Allocation unknown':fmt(r.remaining)+' remaining';
  return '<div class="budget-row"><div class="budget-row-top"><div><strong>'+html(accountName(r.accountId,model!.accounts))+'</strong><span class="subtle">'+html(r.group)+(unplanned?' · Unplanned':'')+'</span></div><div class="budget-amount"><strong>'+fmt(spent)+'</strong><span>'+(unplanned?'unbudgeted spend':'of '+allocationLabel)+'</span></div></div>'+barMarkup+'<div class="budget-row-bottom"><span>'+remainingLabel+'</span><span class="'+(over?'over-label':'')+'">'+usageLabel+'</span></div></div>';
 }).join('')||'<p class="empty-state">No expense categories are configured.</p>';
}
function renderActivity(rows:readonly Extract<JournalRevision,{status:'active'}>[],limit=8):string{
 if(!model)return '';
 return rows.slice(0,limit).map(r=>{
  const e=r.event,editable=!previewMode&&e.kind!=='reconciliation',title=eventTitle(e,model!.accounts),detail=eventDetails(e,model!.accounts),planned=e.date>today();
  const search=[title,detail,eventKind(e),fmtDate(e.date),e.note??''].join(' ').toLocaleLowerCase();
  return '<article class="activity-row" data-kind="'+e.kind+'" data-search="'+html(search)+'"><div class="activity-icon '+eventTone(e)+'" aria-hidden="true">'+(e.kind==='income'?'↙':e.kind==='transfer'?'⇄':e.kind==='card-payment'?'▣':e.kind==='refund'?'↗':'↗')+'</div><div class="activity-main"><strong>'+html(title)+'</strong><span>'+html(eventKind(e))+' · '+fmtDate(e.date)+(detail?' · '+html(detail):'')+(e.note?' · '+html(e.note):'')+'</span>'+(planned?'<span class="planned-label">Planned · future dated</span>':'')+'</div><div class="activity-value '+eventTone(e)+'">'+eventAmount(e)+'</div>'+(editable?'<div class="activity-actions"><button type="button" data-act="edit" data-id="'+html(e.id)+'" aria-label="Edit entry">Edit</button><button type="button" data-act="delete" data-id="'+html(e.id)+'" aria-label="Delete entry">×</button></div>':'')+'</article>';
 }).join('')||'<p class="empty-state">No transactions yet. Add your first entry to begin.</p>';
}
const CAT_ICON: [RegExp,string][] = [[/card/, 'card'], [/transport|\bbus\b|\bvan\b|\bcab\b|uber|\bola\b|metro|train|schtr/, 'bus'], [/groc|grocer|kirana|supermarket|ration|vegetable|sabzi/, 'cart'],
  [/\bcar\b|bike|petrol|fuel|diesel|parking|toll/, 'car'], [/school|fee|tuition|college|class/, 'cap'], [/\bmed|doctor|hospital|pharma|health|chemist/, 'med'],
  [/eat|food|dining|restaurant|order|swiggy|zomato|cafe/, 'food'], [/electric|power|cesc|\blight|\bgas\b|water/, 'bolt'], [/insur|premium/, 'shield'],
  [/disc|travel|trip|holiday|shop|cloth/, 'spark'], [/salary|wage|income|bonus/, 'wallet'], [/interest|dividend/, 'pct'], [/\batm\b|cash/, 'cash'],
  [/sav|\bfd\b|deposit|invest|tosave/, 'save'], [/maid|help|cook|driver|staff/, 'user'], [/lend|repaid|given|transfer/, 'swap'], [/emi|loan|rent|home|house|maint|society/, 'home'],
  [/gift|festiv/, 'gift'], [/phone|mobile|internet|wifi|broadband|dth/, 'wifi'], [/adjust/, 'sliders'], [/misc|other/, 'tag']];
function categoryIcon(a:Account|undefined,unplanned=false,transfer=false){
 const hit=a&&CAT_ICON.find(([re])=>re.test(a.id+' '+a.name.toLowerCase()));
 const tone=transfer?' trf':a?.kind==='income'?' inc':unplanned?' pur':'';
 return '<span class="eav'+tone+'" aria-hidden="true">'+(hit?icon('c-'+hit[1]):html((a?.name||'?')[0]?.toUpperCase()))+'</span>';
}
function renderOverview(report:ReturnType<typeof buildReport>):string{
 if(!report)return '<section class="card empty">No financial snapshot is available yet.</section>';
 if(report.kind==='unconfigured')return '<section class="card empty"><h2>Your budget for this cycle is not configured.</h2><p>Set category allocations for the fixed 25th-to-24th cycle.</p><button class="btn primary" data-act="open-budget">Configure this cycle</button></section>';
 const r=report.report,w=r.wealth,b=r.budget,p=chosenPeriod();
 const elapsed=Math.max(0,Math.min(1,(Date.parse(report.asOf)-Date.parse(p.start)+86400000)/(Date.parse(p.end)-Date.parse(p.start)+86400000)));
 const budget=b.remaining===null?null:b.knownAllocated,left=b.remaining,spent=r.totals.expenditure,saved=r.totals.savings;
 const netLeft=budget===null?null:budget-spent;
 const tone=budget!==null&&spent>budget?'bad':budget!==null&&budget>0&&spent/budget>elapsed?'warn':'good';
 const width=budget===null?0:budget>0?Math.max(0,Math.min(100,spent/budget*100)):spent>0?100:0;
 const m=(n:number|null)=>n===null?'—':moneyShown?fmt(n):'₹XXX';
 const cell=(label:string,value:string,t='')=>'<div class="ovb-c"><span class="ovb-cl">'+label+'</span><span class="ovb-cv num '+t+'">'+value+'</span></div>';
 const summary='<section class="card ovb"><div class="ovb-top"><span class="ovb-eye">'+html(cycleLabel(p))+'</span><span class="ovb-day">'+(p.end<today()?'Closed':'Day '+Math.max(1,Math.round(elapsed*((Date.parse(p.end)-Date.parse(p.start))/86400000+1)))+' / '+((Date.parse(p.end)-Date.parse(p.start))/86400000+1))+'</span></div><div class="ovb-meter"><i class="'+tone+'" style="width:'+width+'%"></i><b class="pace" style="left:'+(elapsed*100)+'%"></b></div><div class="ovb-grid">'+cell('Budget',m(budget))+cell('Spent',m(spent),tone)+cell(netLeft!==null&&netLeft<0?'Over':'Left',m(netLeft===null?null:Math.abs(netLeft)),netLeft!==null&&netLeft<0?'neg':'pos')+cell('Income',m(r.totals.income))+cell('Saved',m(saved),saved<0?'neg':'pos')+cell('Saved %',moneyShown&&r.totals.income>0?(saved/r.totals.income*100).toFixed(1)+'%':'—')+'</div></section>';
 const fig=(l:string,v:number|null,sub='')=>'<span class="ovw-f"><span class="ovw-fl">'+l+'</span><b class="num">'+m(v)+'</b>'+(sub?'<small>'+sub+'</small>':'')+'</span>';
 const wealth='<div class="ovw"><button class="ovw-hit" type="button" data-view="wealth" aria-label="Open Wealth"></button><span class="ovw-ic">'+icon('i-wealth')+'</span><span class="ovw-m"><span class="ovw-l">Net worth</span><b class="ovw-v num">'+m(w.ownerNetWorth)+'</b></span><span class="ovw-acts"><button class="ovw-eye" data-act="money-eye" type="button" aria-pressed="'+moneyShown+'" aria-label="'+(moneyShown?'Hide amounts':'Show amounts')+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3.1"/>'+(!moneyShown?'<path d="M4 4l16 16"/>':'')+'</svg></button><span class="ovw-go">'+icon('i-right')+'</span></span><span class="ovw-figs">'+fig('Liquid money',w.availableLiquid)+fig('Liabilities',-w.netLiabilities)+fig('Gross assets',w.liquidAssets+w.nonLiquidAssets)+'</span></div>';
 const tiles=b.rows.map(row=>{
  const n=row.spent,a=row.allocated,cl=row.unplanned?'pur':a===null?'none':n>a?'bad':row.group!=='Fixed'&&row.group!=='Sinking'&&a>0&&n/a>Math.min(1,elapsed+.05)?'warn':'good',ratio=row.unplanned?100:a&&a>0?Math.max(0,Math.min(100,n/a*100)):n>0?100:0;
  const note=row.unplanned?'no budget · extra spending':a===null?'Allocation unknown':m(a)+' · '+m(row.remaining)+' left';
  return '<div class="htile"><div class="hn">'+categoryIcon(model!.accounts.get(row.accountId),row.unplanned===true)+'<span>'+html(accountName(row.accountId,model!.accounts))+'</span></div><div class="ha num fit">'+m(n)+'</div><div class="hb"><i class="'+cl+'" style="width:'+ratio+'%"></i></div><div class="hs '+cl+'"><span>'+note+'</span></div></div>';
 }).join('');
 const billed=report.cardReports.every(c=>c.report!==null)?report.cardReports.reduce((sum,c)=>sum+(c.report?.dueNow??0),0):null;
 const cards=report.cardReports.map(c=>'<div class="account-row"><span>'+html(c.account.name)+'</span><strong>'+m(c.report?.owed??null)+'</strong></div>').join('');
 const accounts=[...model!.accounts.values()].filter(a=>a.kind==='asset').map(a=>'<div class="account-row"><span>'+html(a.name)+'</span><strong>'+m(w.unknownAccounts.includes(a.id)?null:r.balances.get(a.id)??0)+'</strong></div>').join('');
 const fold=(key:string,label:string,value:string,body:string)=>folded(key,label,value,body,openFolds.has(key));
 return summary+wealth+'<div class="wx ov-wx">'+fold('spend','Spending',b.rows.length+' categories','<div class="hgrid">'+tiles+'</div><button class="btn sm" data-act="open-budget">Edit budget</button>')+fold('net','After bills &amp; budget',m(w.availableLiquid),'<p>Available liquid money after liabilities and remaining budget.</p><span>Owner-defined net worth '+m(w.ownerNetWorth)+'</span><br><span>Conventional net worth '+m(w.conventionalNetWorth)+'</span>')+fold('left','Still to spend',m(left),'<p>Still to spend: '+m(left)+'</p>')+fold('cards','Card bills',m(billed),cards+'<button class="btn sm" data-view="cards">View cards</button>')+fold('banks','Account balances','',accounts)+'</div><p class="hint">Saved means actual income less expenditure in V2; unknown allocations and account balances are not invented.</p>';
}
function renderTransactions(_report:ReturnType<typeof buildReport>):string{
 if(!model)return '';
 const p=chosenPeriod(),first=new Map<string,number>();
 for(const r of model.journal){const n=first.get(r.transactionId);if(n===undefined||r.commitSeq<n)first.set(r.transactionId,r.commitSeq);}
 const added=(r:JournalRevision)=>first.get(r.transactionId)??r.commitSeq;
 const rows=currentRevisions(model.journal).filter(r=>r.event.date>=p.start&&r.event.date<=p.end).sort((a,b)=>entryFilters.sort==='date'?b.event.date.localeCompare(a.event.date)||added(b)-added(a):added(b)-added(a)||b.event.date.localeCompare(a.event.date));
 const categories=[...model.accounts.values()].filter(a=>a.kind==='expense'||a.kind==='income'),payments=[...model.accounts.values()].filter(a=>a.kind==='asset'||a.purpose==='card');
 const opts=(xs:Account[],selected:string)=>xs.map(a=>'<option value="'+html(a.id)+'" '+(a.id===selected?'selected':'')+'>'+html(a.name)+'</option>').join('');
 const types=[['','All types'],['expense','Expense'],['income','Income'],['refund','Refund'],['transfer','Transfer'],['card-payment','Card payment'],['reconciliation','Reconciliation']];
 const groups:{date:string;rows:typeof rows}[]=[];for(const r of rows){const g=groups[groups.length-1];if(g?.date===r.event.date)g.rows.push(r);else groups.push({date:r.event.date,rows:[r]});}
 const label=(date:string)=>new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
 const body=groups.map(({date,rows:list})=>'<div class="eday"><div class="eday-h"><span>'+html(label(date))+'</span><span class="num" data-day-total></span></div>'+list.map(r=>{
 const e=r.event,category=e.kind==='expense'||e.kind==='refund'||e.kind==='income'?e.categoryAccount:'',payment=e.kind==='expense'||e.kind==='refund'?e.fundingAccount:e.kind==='income'?e.receivingAccount:e.kind==='card-payment'?e.cardAccount:e.kind==='transfer'?e.sourceAccount:'';
 const account=model!.accounts.get(category),transfer=e.kind==='transfer'||e.kind==='card-payment',title=account?.name??eventTitle(e,model!.accounts),detail=eventDetails(e,model!.accounts),search=[title,detail,eventKind(e),e.note,e.member,e.tag].join(' ').toLowerCase();
 const edit=!previewMode&&e.kind!=='reconciliation',tags=[transfer?'Transfer':'',e.kind==='refund'?'Refund':'',e.tag].filter(Boolean).map(html).join(' · ');
 const mark=transfer?'<span class="eav trf">'+icon(e.kind==='card-payment'?'c-card':'c-swap')+'</span>':categoryIcon(account);
 return '<'+(edit?'button type="button" data-act="edit" data-id="'+html(e.id)+'"':'article')+' class="activity-row erow" data-kind="'+e.kind+'" data-category="'+html(category)+'" data-payment="'+html(payment)+'" data-search="'+html(search)+'" data-amount="'+e.amount+'" data-added="'+added(r)+'" data-date="'+e.date+'">'+mark+'<span class="l"><span class="t1">'+html(title)+(tags?' <span class="etags">'+tags+'</span>':'')+'</span><span class="t2">'+html([e.note,detail,e.member].filter(Boolean).join(' · '))+'</span></span><span class="amt num '+(e.kind==='income'||e.kind==='refund'?'inc':transfer?'trf':'')+'">'+eventAmount(e)+'</span></'+(edit?'button':'article')+'>';
 }).join('')+'</div>').join('');
 return '<div class="filters"><select id="fCat" aria-label="Filter by category"><option value="">All categories</option>'+opts(categories,entryFilters.category)+'</select><select id="transaction-kind" aria-label="Filter by type">'+types.map(([key,label])=>'<option value="'+key+'" '+(key===entryFilters.kind?'selected':'')+'>'+label+'</option>').join('')+'</select><select id="fPay" aria-label="Filter by payment"><option value="">All payments</option>'+opts(payments,entryFilters.payment)+'</select><select id="fSort" aria-label="Sort entries"><option value="added" '+(entryFilters.sort==='added'?'selected':'')+'>Latest added first</option><option value="date" '+(entryFilters.sort==='date'?'selected':'')+'>Entry date (newest first)</option></select><input id="transaction-search" type="search" value="'+html(entryFilters.query)+'" placeholder="Search notes, tags, people" aria-label="Search entries"></div><div class="card ledger" id="transaction-list">'+body+'<p id="transaction-empty" class="empty" '+(rows.length?'hidden':'')+'>No entries match.</p><div class="foot"><span id="transaction-count">'+rows.length+' entries</span><span>Spent <b class="num" id="filtered-spent"></b></span><span>Income <b class="num" id="filtered-income"></b></span><span>Moved between accounts <b class="num" id="filtered-transfers"></b></span></div></div>';
}
function applyTransactionFilters():void{
 const list=document.querySelector<HTMLElement>('#transaction-list');if(!list)return;
 const query=(document.querySelector<HTMLInputElement>('#transaction-search')?.value||'').trim().toLocaleLowerCase();
 const kind=document.querySelector<HTMLSelectElement>('#transaction-kind')?.value||'';
 const category=document.querySelector<HTMLSelectElement>('#fCat')?.value||'',payment=document.querySelector<HTMLSelectElement>('#fPay')?.value||'';
 entryFilters.query=document.querySelector<HTMLInputElement>('#transaction-search')?.value||'';entryFilters.kind=kind;entryFilters.category=category;entryFilters.payment=payment;
 const rows=Array.from(list.querySelectorAll<HTMLElement>('.activity-row'));let visible=0,spent=0,income=0,transfers=0;
 for(const row of rows){const matches=(!query||(row.dataset.search||'').includes(query))&&(!kind||row.dataset.kind===kind)&&(!category||row.dataset.category===category)&&(!payment||row.dataset.payment===payment);row.hidden=!matches;if(matches){visible++;const n=Number(row.dataset.amount||0);if(row.dataset.kind==='expense')spent+=n;else if(row.dataset.kind==='refund')spent-=n;else if(row.dataset.kind==='income')income+=n;else if(row.dataset.kind==='transfer'||row.dataset.kind==='card-payment')transfers+=n;}}
 list.querySelectorAll<HTMLElement>('.eday').forEach(g=>{const vs=Array.from(g.querySelectorAll<HTMLElement>('.activity-row:not([hidden])'));g.hidden=!vs.length;const n=vs.reduce((v,r)=>v+(r.dataset.kind==='expense'?1:r.dataset.kind==='refund'?-1:0)*Number(r.dataset.amount||0),0),total=g.querySelector('[data-day-total]');if(total)total.textContent=n?fmt(n):'';});
 const empty=document.querySelector<HTMLElement>('#transaction-empty');if(empty){empty.hidden=visible!==0;empty.textContent=visible===0&&(query||kind||category||payment)?'No entries match. Clear the filters to see everything in '+cycleLabel(chosenPeriod())+'.':'No entries match. Tap + to add one.';}
 const count=document.querySelector<HTMLElement>('#transaction-count');if(count)count.textContent=visible+(visible===1?' entry':' entries');
 for(const [id,n] of [['filtered-spent',spent],['filtered-income',income],['filtered-transfers',transfers]] as const){const el=document.getElementById(id);if(el)el.textContent=fmt(n);}
}
function renderCards(report:ReturnType<typeof buildReport>):string{
 if(!report)return '<section class="card empty">No financial snapshot is available.</section>';
 const reports=report.cardReports,complete=reports.every(c=>c.report!==null),owed=reports.reduce((n,c)=>n+(c.report?.owed??0),0),billed=reports.reduce((n,c)=>n+(c.report?.dueNow??0),0);
 const due=reports.flatMap(c=>(c.report?.statements??[]).filter(s=>s.closed&&s.outstanding>0).map(s=>({name:c.account.name,s}))).sort((a,b)=>a.s.dueDate.localeCompare(b.s.dueDate));
 const upcomingRows=reports.flatMap(c=>{const open=(c.report?.statements??[]).filter(s=>!s.closed);return open.map((s,i)=>({s,first:i===0}));});
 const nextAmt=upcomingRows.filter(x=>x.first).reduce((n,x)=>n+x.s.outstanding,0),later=upcomingRows.filter(x=>!x.first).reduce((n,x)=>n+x.s.outstanding,0);
 const nextSd=upcomingRows.filter(x=>x.first).map(x=>x.s.statementDate).sort()[0],next=due[0];
 const tone=!complete?'calm':next?.s.status==='overdue'?'bad':next?.s.status==='due-today'?'warn':next?'calm':'good';
 const amount=(v:number)=>complete?fmt(v):'—';
 const metric=(label:string,v:string,sub:string,colour:string)=>'<div class="cbh-k"><span class="dot '+colour+'"></span><span class="cbh-l">'+label+'</span><b class="num">'+v+'</b><small>'+sub+'</small></div>';
 const bar=complete&&billed+nextAmt+later>0?'<div class="cbh-bar" role="img" aria-label="Outstanding bills by statement">'+[[billed,'b1'],[nextAmt,'b2'],[later,'b3']].filter(([n])=>Number(n)>0).map(([n,c])=>'<i class="'+c+'" style="flex:'+n+'"></i>').join('')+'</div>':'';
 const hero='<section class="cbh tone-'+tone+'"><div class="cbh-top"><div><span class="cbh-l">Total owed on cards</span><span class="cbh-v num">'+amount(owed)+'</span><span class="cbh-s">'+reports.length+' cards · billed plus not yet billed</span></div><div class="cbh-due"><span class="cbh-l">Pay next</span><b class="num">'+(next?fmt(next.s.outstanding):complete?'Nothing due':'Unknown')+'</b>'+(next?'<span>'+html(next.name)+'</span><span class="cbh-pill">'+html(next.s.status.replace(/-/g,' '))+' · '+fmtDate(next.s.dueDate)+'</span>':'')+'</div></div>'+bar+'<div class="cbh-grid">'+metric('Billed, to pay',amount(billed),due.length+' bills waiting','b1')+metric('Next statement',amount(nextAmt),nextSd?'Stmt Date '+fmtDate(nextSd):'No open statement','b2')+metric('Following statements',amount(later),'After the next statement','b3')+metric('Bills left to pay',complete?String(due.length):'—',next?'Oldest due '+fmtDate(next.s.dueDate):'No waiting bill','b0')+'</div></section>';
 const tiles=reports.map(c=>{
  const x=c.report,unpaid=x?.statements.filter(t=>t.closed&&t.outstanding>0)??[],n=x?.statements.find(t=>!t.closed);
  const itemRows=currentRevisions(model!.journal).filter(r=>{const e=r.event;return (e.kind==='expense'||e.kind==='refund')&&e.fundingAccount===c.account.id||e.kind==='card-payment'&&e.cardAccount===c.account.id;}).sort((a,b)=>b.event.date.localeCompare(a.event.date));
  const entries='<details class="ct-ent" data-fold="card-entries-'+html(c.account.id)+'" '+(openFolds.has('card-entries-'+c.account.id)?'open':'')+'><summary>Entries on this card <span class="muted">'+itemRows.length+' entries</span></summary><div class="ce-g"><ul>'+itemRows.map(r=>'<li class="ce-r"><span class="ce-d"><b>'+html(eventTitle(r.event,model!.accounts))+'</b><small>'+fmtDate(r.event.date)+'</small></span><span class="ce-v num">'+eventAmount(r.event)+'</span></li>').join('')+'</ul></div></details>';
  return '<article class="ctile"><header class="ct-h" style="--card-a:#1d4e89;--card-b:#3d84c6"><div><div class="ct-name">'+html(c.account.name)+'</div><div class="ct-sub">'+(n?'Stmt Date '+fmtDate(n.statementDate)+' · Pay By '+fmtDate(n.dueDate):'Card statement ledger')+'</div></div><div class="ct-owed"><span class="lbl">Total owed</span><span class="v num">'+fmt(x?.owed)+'</span></div></header>'+(x?'<div class="ct-grid"><div class="ct-box"><span>Billed outstanding</span><strong class="num">'+fmt(x.dueNow)+'</strong>'+(unpaid.length?'<p class="hint">Pay by '+fmtDate(unpaid[0]!.dueDate)+'</p>':'<p class="hint">Nothing billed to pay</p>')+'</div><div class="ct-box"><span>Next statement</span><strong class="num">'+fmt(n?.outstanding)+'</strong>'+(n?'<p class="hint">Stmt Date '+fmtDate(n.statementDate)+' · Pay By '+fmtDate(n.dueDate)+'</p>':'')+'</div></div>'+entries+'<details class="ct-hist" data-fold="card-'+html(c.account.id)+'" '+(openFolds.has('card-'+c.account.id)?'open':'')+'><summary>Bills and what is on them</summary><div class="statement-list">'+x.statements.map(t=>'<div class="statement-row"><div><strong>Stmt Date '+fmtDate(t.statementDate)+'</strong><span>Pay By '+fmtDate(t.dueDate)+'</span></div><div class="statement-amount"><strong>'+fmt(t.outstanding)+'</strong><span>Paid '+fmt(t.paid)+' of '+fmt(t.billed)+'</span><span class="status-pill">'+html(t.status.replace(/-/g,' '))+'</span></div></div>').join('')+'</div></details>':'<div class="empty">Statement windows are not configured. Card-rule editing is not yet available.</div>')+'</article>';
 }).join('');
 return '<a class="hint" href="#overview" data-view="overview">‹ Back to Overview</a>'+hero+'<div class="ctiles">'+tiles+'</div><p class="hint">Paying a card bill is a transfer, not new spending.</p>';
}
function renderWealth(report:ReturnType<typeof buildReport>):string{
 if(!report||report.kind!=='ready')return renderOverview(report);
 const w=report.report.wealth,balances=report.report.balances,policies=new Map(report.config.policies.map(p=>[p.accountId,p]));
 const chip=(name:string,value:number|null,sub:string)=>'<div class="wx-chip"><span>'+name+'</span><b>'+fmt(value)+'</b><small>'+sub+'</small></div>';
 const hero='<section class="wx-hero"><div class="wx-top"><span class="wx-lbl">Net worth</span></div><div class="wx-nw fit">'+fmt(w.ownerNetWorth)+'</div><div class="wx-sub">Liquid money + non-liquid assets</div><div class="wx-chips">'+chip('Liquid money',w.availableLiquid,'After liabilities and this month’s budget')+chip('Liabilities',-w.netLiabilities,'Loans, cards, money owed')+chip('Gross assets',w.liquidAssets+w.nonLiquidAssets,'Before liabilities')+'</div></section>';
 const rows=[...model!.accounts.values()].filter(a=>(a.kind==='asset'||a.kind==='liability')&&policies.get(a.id)?.counted!==false);
 const value=(a:Account)=>w.unknownAccounts.includes(a.id)?null:balances.get(a.id)??0;
 const spec=(a:Account)=>a.purpose==='card'?{label:'Credit cards',ic:'c-card',colour:'#e5484d'}:a.kind==='liability'||(value(a)??0)<0?{label:'Liabilities',ic:'c-wallet',colour:'#e5484d'}:policies.get(a.id)?.liquid?{label:'Liquid assets',ic:'i-bank',colour:'#2563eb'}:{label:'Non-liquid assets',ic:'c-save',colour:'#8b5cf6'};
 const gross=w.liquidAssets+w.nonLiquidAssets;
 const amounts=[{label:'Liquid assets',value:w.liquidAssets,colour:'#2563eb'},{label:'Non-liquid assets',value:w.nonLiquidAssets,colour:'#8b5cf6'}].filter(a=>a.value>0);
 const alloc=gross>0?'<section class="wx-card wx-alloc"><div class="wx-h in"><h2>Where it sits</h2><span class="num">'+fmt(gross)+'</span></div><div class="wx-bar" role="img" aria-label="Known assets by liquidity">'+amounts.map((a,i)=>'<i style="--kc:'+a.colour+';flex:'+a.value+';--i:'+i+'"></i>').join('')+'</div><div class="wx-legend">'+amounts.map(a=>'<span><i style="--kc:'+a.colour+'"></i>'+a.label+'<b>'+Math.round(a.value/gross*100)+'%</b></span>').join('')+'</div></section>':'';
 const assets=rows.filter(a=>a.purpose!=='card'&&a.kind==='asset'&&(value(a)===null||(value(a)??0)>=0)),liabs=rows.filter(a=>!assets.includes(a));
 const tile=(a:Account,base:number)=>{const t=spec(a),v=value(a),share=base&&v!==null?Math.min(100,Math.abs(v)/base*100):null;return '<div class="wx-k solo" style="--kc:'+t.colour+'"><div class="wx-row"><span class="wx-ic" style="--kc:'+t.colour+'">'+icon(t.ic)+'</span><span class="wx-m"><b>'+html(a.name)+'</b><small>'+t.label+(share!==null?' · '+Math.round(share)+'%':'')+'</small></span><span class="wx-v"><b class="num">'+fmt(v)+'</b></span>'+(share!==null?'<span class="wx-share"><i style="width:'+Math.max(2,share)+'%"></i></span>':'')+'</div></div>';};
 const block=(label:string,list:Account[],total:number,cls:string)=>'<section class="wx-group '+cls+'"><div class="wx-h"><h2>'+label+'</h2><span class="num">'+fmt(list.some(a=>value(a)===null)?null:total)+'</span></div><div class="wx-list">'+list.slice().sort((a,b)=>Math.abs(value(b)??0)-Math.abs(value(a)??0)).map(a=>tile(a,Math.abs(total))).join('')+'</div></section>';
 const left=report.report.budget.remaining,aside='<section class="wx-group g-aside"><div class="wx-h"><h2>Set aside</h2><span class="num">'+fmt(left===null?null:-left)+'</span></div><div class="wx-list"><div class="wx-k solo" style="--kc:#f59e0b"><div class="wx-row"><span class="wx-ic" style="--kc:#f59e0b">'+icon('i-cal')+'</span><span class="wx-m"><b>Still to spend this month</b><small>'+html(cycleLabel(chosenPeriod()))+' budget left · taken off net worth</small></span><span class="wx-v"><b class="num">'+fmt(left===null?null:-left)+'</b></span></div></div></div></section>';
 const hist=periods().filter(p=>p.end<=report.asOf).slice(-12).map(p=>({p,v:reportPeriod(p)?.wealth.ownerNetWorth??null})).filter(x=>x.v!==null);
 const values=hist.map(x=>x.v!),lo=Math.min(...values),hi=Math.max(...values),span=Math.max(1,hi-lo);
 const chart=hist.length>=2?'<div class="chart"><svg viewBox="0 0 640 150" role="img" aria-label="Net worth at recorded cycle ends"><polyline fill="none" stroke="var(--good)" stroke-width="3" points="'+hist.map((x,i)=>(12+i*616/(hist.length-1))+','+(130-(x.v!-lo)/span*112)).join(' ')+'"/></svg></div>':'<div class="empty">Not enough complete historical balances to draw a net worth line.</div>';
 return '<div class="wx">'+hero+alloc+'<div class="wx-cols">'+block('Assets',assets,gross,'g0')+block('Liabilities',liabs,-w.netLiabilities,'g1')+aside+'</div><section class="wx-card wx-trend"><div class="wx-h in"><h2>Net worth over time</h2><span>From recorded balances</span></div>'+chart+'</section><section class="wx-card"><div class="wx-h in"><h2>Conventional net worth</h2><span class="num">'+fmt(w.conventionalNetWorth)+'</span></div><p class="hint">Before setting aside this cycle’s budget.</p></section>'+(w.unknownAccounts.length?'<p class="hint">Some account positions are unknown. Record opening balances before treating wealth as complete.</p>':'')+'</div>';
}
function reportPeriod(p:ReturnType<typeof chosenPeriod>){
 if(!model)return null;
 const asOf=p.end<today()?p.end:p.start>today()?p.start:today();
 const cfg=reportingConfig(model.configuration,asOf,model.cut.configSeq);
 return reportFinance(model.journal,model.accounts,asOf,cfg.budget??{period:p,allocations:[]},cfg.policies,model.cut.journalSeq);
}
function renderTrend(){
 const rows=periods().filter(p=>p.start<=today()).slice(trendRange===0?0:-trendRange).map(p=>({p,r:reportPeriod(p)!})),closed=rows.filter(x=>x.p.end<today());
 const sum=(key:'income'|'expenditure'|'savings')=>rows.reduce((n,x)=>n+x.r.totals[key],0);
 const income=sum('income'),spent=sum('expenditure'),saved=sum('savings');
 const known=closed.filter(x=>!x.r.budget.unknownAllocations.length),within=known.filter(x=>x.r.totals.expenditure<=x.r.budget.knownAllocated).length;
 const month=(p:ReturnType<typeof chosenPeriod>)=>new Intl.DateTimeFormat('en-GB',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(p.end+'T00:00:00Z'));
 const best=rows.filter(x=>x.r.totals.income>0).sort((a,b)=>b.r.totals.savings-a.r.totals.savings)[0];
 const stat=(label:string,v:string,sub:string)=>'<div class="tstat"><span class="lbl">'+label+'</span><span class="v fit">'+v+'</span><span class="sub">'+sub+'</span></div>';
 const range='<div class="seg trange" role="group" aria-label="How far back">'+[[6,'6 months'],[12,'12 months'],[0,'All']].map(([n,l])=>'<button type="button" class="segb" data-act="t-range" data-value="'+n+'" aria-pressed="'+(trendRange===n)+'">'+l+'</button>').join('')+'</div>';
 const hero='<section class="card thero"><div class="th-main"><span class="lbl">Saved in these '+rows.length+' months</span><span class="v fit">'+fmt(saved)+'</span><span class="sub">income '+fmt(income)+' · spent '+fmt(spent)+' · actual income less expenditure</span></div><div class="th-row">'+stat('Average spend',closed.length?fmt(closed.reduce((n,x)=>n+x.r.totals.expenditure,0)/closed.length):'—','closed cycles')+stat('Within budget',known.length?within+' of '+known.length:'—','closed cycles with known allocations')+stat('Best month',best?month(best.p):'—',best?'saved '+fmt(best.r.totals.savings):'no income yet')+'</div></section>';
 const max=Math.max(1,...rows.flatMap(x=>[x.r.totals.income,x.r.totals.expenditure,x.r.budget.knownAllocated])),width=640,h=180,step=width/Math.max(1,rows.length),bw=Math.min(22,step/4);
 const chart='<svg viewBox="0 0 '+width+' '+(h+26)+'" role="img" aria-label="Income and spending by cycle">'+rows.map((x,i)=>{
 const cx=(i+.5)*step,inc=Math.max(0,x.r.totals.income)/max*(h-15),exp=Math.max(0,x.r.totals.expenditure)/max*(h-15);
 return '<g><rect x="'+(cx-bw-2)+'" y="'+(h-inc)+'" width="'+bw+'" height="'+inc+'" rx="3" fill="var(--viz-inc)"/><rect x="'+(cx+2)+'" y="'+(h-exp)+'" width="'+bw+'" height="'+exp+'" rx="3" fill="var(--accent)"/><text x="'+cx+'" y="'+(h+16)+'" text-anchor="middle" font-size="10" fill="var(--ink-3)">'+html(month(x.p))+'</text></g>';
 }).join('')+'</svg>';
 const cats=[...model!.accounts.values()].filter(a=>a.kind==='expense');
 const heat='<div class="tscroll heatwrap"><table class="heat"><thead><tr><th>Category</th>'+rows.map(x=>'<th class="n">'+html(month(x.p))+'</th>').join('')+'</tr></thead><tbody>'+cats.map(a=>'<tr><th scope="row">'+html(a.name)+'</th>'+rows.map(x=>{const row=x.r.budget.rows.find(b=>b.accountId===a.id);return '<td class="n hc '+(!row||row.allocated===null?'zero':row.unplanned?'pur':row.spent>row.allocated?'bad':'good')+'">'+(row?fmt(row.spent):'—')+'</td>';}).join('')+'</tr>').join('')+'</tbody></table></div>';
 return range+hero+'<section class="card"><div class="sec-h"><h2>Income and spending</h2></div><div class="chart">'+chart+'</div><div class="legend"><span><i class="sw inc"></i>Income</span><span><i class="sw spent good"></i>Spent</span></div></section><section class="card"><div class="sec-h"><h2>Categories, month by month</h2></div>'+heat+'</section>';
}
function renderDiscretionary(){
 if(!model)return '';
 const p=chosenPeriod(),cfgByCycle=new Map<string,Set<string>>();
 let rows=currentRevisions(model.journal).filter(r=>{
  const e=r.event;if(e.kind!=='expense'&&e.kind!=='refund')return false;
  const cycle=cycleContaining(e.date,25);
  if(discRange==='month'&&cycle.id!==p.id)return false;
  let ids=cfgByCycle.get(cycle.id);
  if(!ids){const c=reportingConfig(model!.configuration,e.date,model!.cut.configSeq);ids=new Set((c.budget?.allocations??[]).filter(a=>a.unplanned).map(a=>a.accountId));cfgByCycle.set(cycle.id,ids);}
  return ids.has(e.categoryAccount);
 });
 const tags=new Set(rows.map(r=>r.event.tag??''));
 const tagBar='<div class="chips dtags">'+[null,...tags].map(t=>'<button class="chipb" type="button" data-act="d-tag" data-value="'+html(t===null?'__all':t)+'" aria-pressed="'+(discTag===t)+'">'+html(t===null?'All tags':t||'No tag')+'</button>').join('')+'</div>';
 if(discTag!==null)rows=rows.filter(r=>(r.event.tag??'')===discTag);
 const paid=rows.reduce((n,r)=>n+(r.event.kind==='expense'?r.event.amount:0),0),received=rows.reduce((n,r)=>n+(r.event.kind==='refund'?r.event.amount:0),0);
 const top='<section class="card dtop"><div class="dt-main"><span class="lbl">Discretionary '+(discRange==='month'?'this cycle':'so far')+'</span><span class="v fit">'+fmt(paid-received)+'</span><span class="sub">spent outside the budget · '+rows.length+' entries</span></div><div class="dt-row"><div><span class="lbl">Paid</span><span class="v2 num">'+fmt(paid)+'</span></div><div><span class="lbl">Received</span><span class="v2 num">'+fmt(received)+'</span></div></div></section>';
 const bar='<div class="dbar"><div class="seg"><button class="segb" data-act="d-range" data-value="all" type="button" aria-pressed="'+(discRange==='all')+'">All time</button><button class="segb" data-act="d-range" data-value="month" type="button" aria-pressed="'+(discRange==='month')+'">'+html(p.id)+'</button></div><button class="btn primary sm" data-act="add">+ Add</button></div>';
 const groups=new Map<string,typeof rows>();for(const r of rows.sort((a,b)=>b.event.date.localeCompare(a.event.date)||b.commitSeq-a.commitSeq)){const k=cycleContaining(r.event.date,25).id,list=groups.get(k)??[];list.push(r);groups.set(k,list);}
 const body=[...groups].map(([k,list])=>'<div class="dgrp"><div class="dgh">'+html(k)+'</div>'+list.map(r=>'<button type="button" class="drow" data-act="edit" data-id="'+html(r.transactionId)+'"><span class="dd">'+fmtDate(r.event.date)+'</span><span class="ddesc"><span class="t1">'+html(r.event.note||eventTitle(r.event,model!.accounts))+'</span><span class="t2">'+html(r.event.tag||eventDetails(r.event,model!.accounts))+'</span></span><span class="damt num '+(r.event.kind==='refund'?'rec':'')+'">'+eventAmount(r.event)+'</span></button>').join('')+'</div>').join('');
 return top+bar+tagBar+'<section class="card dlist"><div class="dhead"><span>Date</span><span>Description</span><span>Amount</span></div>'+(body||'<div class="empty">No discretionary spending in the selected range.</div>')+'</section><p class="hint">Unplanned categories are identified by the budget configuration for each historical cycle. Unclassified history is not guessed.</p>';
}
function renderSetup(report:ReturnType<typeof buildReport>):string{
 if(!model)return '';
 const accounts=[...model.accounts.values()],categories=accounts.filter(a=>a.kind==='expense'||a.kind==='income'),wealth=accounts.filter(a=>a.kind==='asset'||a.kind==='liability');
 const allocations=new Map((report?.config.budget?.allocations??[]).map(a=>[a.accountId,a]));
 const row=(a:Account,detail:string,ico:string,value:string)=>'<details class="edrow srw" data-fold="setup-'+html(a.id)+'" '+(openFolds.has('setup-'+a.id)?'open':'')+'><summary class="sr-h"><span class="eav sr-kind">'+icon(ico)+'</span><span class="sr-tx"><span class="sr-nm">'+html(a.name)+'</span><span class="sr-sub">'+html(detail)+'</span></span><span class="sr-tag">'+value+'</span><span class="sr-cv">'+icon('i-down')+'</span></summary><div class="sr-body"><div class="sr-f"><span class="sr-l">Name</span><strong>'+html(a.name)+'</strong></div><div class="sr-f"><span class="sr-l">Type</span><strong>'+html(a.kind)+'</strong></div>'+(a.kind==='expense'?'<button class="btn sm" data-act="open-budget">Edit monthly budget</button>':'')+'</div></details>';
 const sections=[
 {key:'cycle',title:'Cycle',chip:'Cycle',ic:'i-cal',group:0,summary:'Starts on the 25th of each month',body:'<div class="sday"><p class="sday-q">Each cycle starts on day</p><div class="sday-grid"><span class="sday-d" aria-current="true">25</span></div><p class="hint sday-h">The cycle is fixed from the 25th through the 24th.</p></div>'},
 {key:'cats',title:'Categories and monthly budgets',chip:'Budgets',ic:'i-sliders',group:0,summary:categories.length+' categories · '+(report?.kind==='ready'?fmt(report.report.budget.knownAllocated)+' known monthly allocation':'budget not configured'),body:'<div class="ed srl">'+categories.map(a=>{const b=allocations.get(a.id);return row(a,a.kind==='expense'?(b?.unplanned?'Unplanned':b?.group??'Expense'):'Income','c-wallet',a.kind==='income'?'Income':fmt(b?.amount));}).join('')+'</div><div class="row-actions"><button class="btn sm primary" data-act="open-budget">Edit budget</button></div>'},
 {key:'accts',title:'Accounts',chip:'Accounts',ic:'i-bank',group:0,summary:wealth.length+' accounts',body:'<div class="ed srl">'+wealth.map(a=>row(a,a.purpose==='card'?'Credit card':a.kind,a.purpose==='card'?'i-card':'i-bank','')).join('')+'</div><p class="hint">Opening balance capture and card-rule editing are not yet available.</p>'},
 {key:'rem',title:'Reminders',chip:'Reminders',ic:'i-bell',group:1,summary:'Not connected in V2',body:'<p class="hint">Reminder management is not yet available in this staging build.</p>'},
 {key:'sync',title:'Account and sync',chip:'Sync',ic:'i-sync',group:1,summary:previewMode?'Synthetic preview':syncError||'Synced to staging',body:'<div class="account-row"><span>Environment</span><strong>'+html(environment)+'</strong></div><div class="account-row"><span>Schema</span><strong>v2-finance-2</strong></div><div class="account-row"><span>Journal cursor</span><strong>'+model.cut.journalSeq+'</strong></div><div class="account-row"><span>Configuration cursor</span><strong>'+model.cut.configSeq+'</strong></div>'+(previewMode?'':'<div class="row-actions"><button class="btn" data-act="sync">Sync now</button><button class="btn" data-act="change-endpoint">Change staging endpoint</button></div>')},
 {key:'app',title:'Use it as an app',chip:'App',ic:'i-install',group:1,summary:'Browser or installed app',body:'<p class="hint">Use your browser’s install option when available.</p>'},
 {key:'backup',title:'Backup',chip:'Backup',ic:'i-archive',group:2,summary:'Google Sheets is authoritative',body:'<p class="hint">Full V2 export and restore are not yet available. Your private Vault file is independent of this staging workbook.</p>'}
 ];
 const rail='<nav class="stp-rail" aria-label="Setup sections"><div class="stp-chips">'+sections.map(x=>'<button type="button" class="stp-chip" data-act="stp-go" data-value="'+x.key+'"><i></i>'+x.chip+'</button>').join('')+'</div><button class="stp-all" type="button" data-act="stp-all" aria-label="Expand or collapse all sections">'+icon('i-unfold')+'</button></nav>';
 const group=(name:string,n:number)=>{const xs=sections.filter(x=>x.group===n);return '<div class="stp-group"><div class="stp-gh"><span>'+name+'</span><i></i><b>'+xs.length+'</b></div>'+xs.map(x=>'<details class="stp card" id="stp-'+x.key+'" data-fold="stp-'+x.key+'" '+(openFolds.has('stp-'+x.key)?'open':'')+'><summary class="stp-h"><span class="stp-ic" aria-hidden="true">'+(x.key==='cycle'?'<span class="stp-day"><small>Day</small>25</span>':icon(x.ic))+'</span><span class="stp-tx"><span class="stp-t">'+x.title+'</span><span class="stp-s">'+html(x.summary)+'</span></span><span class="stp-cv">'+icon('i-down')+'</span></summary><div class="stp-b">'+x.body+'</div></details>').join('')+'</div>';};
 return rail+group('Money plan',0)+group('People and access',1)+group('Your data',2);
}
function renderBudgetDialog(report:ReturnType<typeof buildReport>):string{
 if(!model)return '';
 const current=report&&report.kind==='ready'?report.config.budget:null;
 const period=current?.period??chosenPeriod();
 const allocations=new Map((current?.allocations??[]).map(a=>[a.accountId,a]));
 const expense=[...model.accounts.values()].filter(a=>a.kind==='expense'&&!a.archived);
 const rows=expense.map(a=>{
  const old=allocations.get(a.id),amount=old?.amount===null||old?.amount===undefined?'':String(old.amount/100);
  const group=old?.group??'Variable';
  return '<div class="budget-edit-row"><strong>'+html(a.name)+'</strong><select name="group-'+html(a.id)+'"><option '+(group==='Fixed'?'selected':'')+'>Fixed</option><option '+(group==='Variable'?'selected':'')+'>Variable</option><option '+(group==='Discretionary'?'selected':'')+'>Discretionary</option><option '+(group==='Sinking'?'selected':'')+'>Sinking</option></select><input name="amount-'+html(a.id)+'" inputmode="decimal" placeholder="Unknown" value="'+html(amount)+'"><label class="check-label"><input type="checkbox" name="unplanned-'+html(a.id)+'" '+(old?.unplanned?'checked':'')+'> Unplanned</label></div>';
 }).join('');
 return '<dialog id="budget-dialog" class="modal" aria-labelledby="budget-dialog-title"><form data-form="budget" method="dialog"><div class="modal-head"><div><div class="eyebrow">VERSIONED BUDGET SNAPSHOT</div><h2 id="budget-dialog-title">Category allocations</h2><p>Each category keeps its own remaining amount. Overspending never reduces another category.</p></div><button class="icon-button" type="button" data-act="close-budget" aria-label="Close budget editor">×</button></div>'+(previewMode?'<p class="preview-form-note">Read-only prototype. Changes are not saved.</p>':'')+'<div class="cycle-note">Cycle '+fmtDate(period.start)+' – '+fmtDate(period.end)+' · Starts on the 25th</div><div class="budget-edit-list">'+rows+'</div><div class="modal-actions"><button class="secondary" type="button" data-act="close-budget">Cancel</button><button class="primary" type="submit">'+(previewMode?'Preview only — not saved':'Save budget')+'</button></div></form></dialog>';
}
function renderEntryDialog(){
 if(!model)return '';
 const event=editingId?currentRevisions(model.journal).find(r=>r.transactionId===editingId)?.event:null;
 const accounts=[...model.accounts.values()];
 const options=(list:Account[],selected='')=>'<option value="">Choose account</option>'+list.map(a=>'<option value="'+html(a.id)+'" '+(a.id===selected?'selected':'')+'>'+html(a.name)+'</option>').join('');
 const expenses=accounts.filter(a=>a.kind==='expense'&&!a.archived),incomes=accounts.filter(a=>a.kind==='income'&&!a.archived);
 const assets=accounts.filter(a=>a.kind==='asset'&&!a.archived),funding=[...assets,...accounts.filter(a=>a.kind==='liability'&&a.purpose==='card'&&!a.archived)];
 const cards=accounts.filter(a=>a.kind==='liability'&&a.purpose==='card'&&!a.archived);
 const e=event as (FinancialEvent&{kind:string})|null;
 const val=(key:string)=>e&&key in e?String((e as unknown as Record<string,unknown>)[key]):'';
 const kind=e?.kind==='reconciliation'?'expense':e?.kind??'expense';
 const typeOptions=[['expense','Expense'],['income','Income'],['transfer','Transfer'],['card-payment','Card payment'],['refund','Refund']];
 const chipSelect=(label:string,name:string,list:Account[],selected:string)=>'<div class="field"><span>'+label+'</span><div class="chips gridchips wide" data-chip-select="'+name+'">'+list.map(a=>'<button type="button" class="chipb" data-act="entry-chip" data-field="'+name+'" data-value="'+html(a.id)+'" aria-pressed="'+(a.id===selected)+'">'+html(a.name)+'</button>').join('')+'</div><select name="'+name+'" aria-label="'+label+'" class="v2-chip-value">'+options(list,selected)+'</select></div>';
 const typeSeg='<div class="seg v2-entry-types" role="group" aria-label="Type">'+typeOptions.map(([key,label])=>'<button type="button" class="segb" data-act="entry-type" data-value="'+key+'" aria-pressed="'+(kind===key)+'">'+label+'</button>').join('')+'</div><select name="kind" id="entry-kind" class="v2-chip-value" aria-label="Entry type">'+typeOptions.map(([key,label])=>'<option value="'+key+'" '+(kind===key?'selected':'')+'>'+label+'</option>').join('')+'</select>';
 const amount='<label class="field"><span>Amount</span><input class="amount-in" name="amount" inputmode="decimal" required placeholder="0.00" value="'+(e?html((e.amount/100).toFixed(2)):'')+'"></label>';
 const note='<label class="field"><span>Note</span><input name="note" maxlength="10000" placeholder="What was it? (optional)" value="'+html(e?.note??'')+'"></label>';
 const date='<div class="field"><span>Date</span><div class="seg seg3"><button class="segb" type="button" data-act="entry-date" data-value="0">Today</button><button class="segb" type="button" data-act="entry-date" data-value="-1">Yesterday</button><button class="segb" type="button" data-act="entry-date" data-value="other">'+icon('i-cal')+'Other day</button></div><input name="date" type="date" required aria-label="Entry date" value="'+html(e?.date??today())+'"></div>';
 return '<dialog id="entry-dialog" class="modal sheet v2-entry-sheet" aria-labelledby="entry-dialog-title"><form data-form="entry"><div class="modal-head"><h2 id="entry-dialog-title">'+(editingId?'Edit entry':'Add entry')+'</h2><button class="btn sm ghost" type="button" data-act="close-entry" aria-label="Close transaction editor">×</button></div>'+(previewMode?'<p class="preview-form-note">Read-only prototype. Nothing is saved.</p>':'')+amount+typeSeg+
 '<div class="entry-fields" data-for="expense refund">'+chipSelect('Category','categoryAccount',expenses,val('categoryAccount'))+'</div><div class="entry-fields" data-for="income">'+chipSelect('Income category','categoryAccount',incomes,val('categoryAccount'))+'</div>'+note+
 '<div class="entry-fields" data-for="expense refund">'+chipSelect('Paid with','fundingAccount',funding,val('fundingAccount'))+'</div>'+
 '<div class="entry-fields" data-for="income">'+chipSelect('Received into','receivingAccount',assets,val('receivingAccount'))+'</div>'+
 '<div class="entry-fields" data-for="transfer">'+chipSelect('From','sourceAccount',assets,val('sourceAccount'))+chipSelect('To','destinationAccount',assets,val('destinationAccount'))+'</div>'+
 '<div class="entry-fields" data-for="card-payment">'+chipSelect('Card being paid','cardAccount',cards,val('cardAccount'))+chipSelect('Paid from','payingAccount',assets,val('payingAccount'))+'</div>'+date+
 '<details class="emore"><summary>More: for whom, tag, refund</summary><div class="two"><label class="field"><span>For whom</span><input name="member" value="'+html(e?.member??'')+'"></label><label class="field"><span>Tag</span><input name="tag" value="'+html(e?.tag??'')+'"></label></div><label class="field entry-fields" data-for="refund"><span>Linked purchase ID (optional)</span><input name="linkedTxnId" value="'+html(val('linkedTxnId'))+'"></label></details><div class="sheet-actions entryfoot">'+(editingId&&!previewMode?'<button class="btn danger" type="button" data-act="delete" data-id="'+html(editingId)+'">Delete</button>':'')+'<button class="btn ghost" type="button" data-act="close-entry">Cancel</button><button class="btn primary" type="submit">'+(previewMode?'Preview only — not saved':'Save entry')+'</button></div></form></dialog>';

}
function renderWorkspace(){
 const report=buildReport();lastReport=report;
 const p=chosenPeriod(),days=(Date.parse(p.end)-Date.parse(p.start))/86400000+1,day=Math.floor((Date.parse(today())-Date.parse(p.start))/86400000)+1;
 const content=view==='overview'?renderOverview(report):view==='transactions'?renderTransactions(report):view==='cards'?renderCards(report):view==='wealth'?renderWealth(report):view==='setup'?renderSetup(report):view==='trend'?renderTrend():view==='disc'?renderDiscretionary():'<section class="card empty"><h2>'+html(({notes:'Notes',read:'Reader',contacts:'Contacts',trend:'Trend',disc:'Discretionary'} as Record<string,string>)[view]||'Section')+'</h2><p>This V1 section is not connected to a V2 data service yet.</p></section>';
 document.body.dataset.view=view==='transactions'?'entries':view;
 root!.innerHTML=renderV1Shell({view,period:p,periods:periods(),currentCycle:cycleContaining(today(),25).id,day:day<1?'Not started':day>days?'Closed':'Day '+day+' of '+days,progress:Math.max(0,Math.min(100,day/days*100)),status:previewMode?'Synthetic preview':busy?'Synchronising':syncError||'All changes synced',preview:previewMode,busy,more:moreOpen,theme:theme|| (matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'),content,dialogs:renderEntryDialog()+renderBudgetDialog(report),notice:notice||syncError});
 if(view==='transactions')applyTransactionFilters();
}
function render(){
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
 finally{connecting=false;render();}
}
function lockWorkspace(){
 Object.assign(entryFilters,{category:'',kind:'',payment:'',query:'',sort:'added'});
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
  model=await replica.model();
  if(!model)throw new ApiError('consistent-snapshot-not-available');
  lastSync=Date.now();startupStage='Ready';succeeded=true;
  if(syncTimer===undefined)syncTimer=window.setInterval(()=>{void syncNow();},30000);
 }catch(e){
  syncError=e instanceof ApiError?e.code:e instanceof Error?e.message:'sync-failed';
  if(['incorrect-password','password-required','password-not-configured'].includes(syncError))lockWorkspace();
 }finally{busy=false;render();}
 return succeeded;
}
function updateEntryFields(){
 const form=document.querySelector<HTMLFormElement>('[data-form="entry"]');if(!form)return;
 const kind=(form.querySelector('[name="kind"]') as HTMLSelectElement).value;
 form.querySelectorAll<HTMLElement>('.entry-fields').forEach(el=>{const allowed=(el.dataset.for||'').split(' ');el.hidden=!allowed.includes(kind);el.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLButtonElement>('input,select,button').forEach(control=>{control.disabled=el.hidden;});if(el instanceof HTMLLabelElement)el.querySelectorAll<HTMLInputElement>('input').forEach(control=>{control.disabled=el.hidden;});});
}
function openDialog(selector:string){const dialog=document.querySelector<HTMLDialogElement>(selector);if(dialog&&!dialog.open)dialog.showModal();}
function latestRevision(idValue:string){return model?.journal.filter(r=>r.transactionId===idValue).sort((a,b)=>b.revision-a.revision)[0]??null;}
async function deleteEntry(idValue:string){
 if(previewMode){showNotice('Read-only prototype: no transaction was deleted.');return;}
 if(!replica)return;const latest=latestRevision(idValue);if(!latest||latest.status!=='active')return;
 if(!window.confirm('Delete this transaction? The audit history will be retained.'))return;
 await replica.enqueueJournal({kind:'delete',operationId:id('op'),expectedRevision:latest.revision,transactionId:idValue});
 showNotice('Deletion saved locally; synchronising.');await syncNow();
}
function openEntry(idValue:string|null=null){
 editingId=idValue;render();openDialog('#entry-dialog');updateEntryFields();
}
async function saveEntry(form:HTMLFormElement){
 if(previewMode){document.querySelector<HTMLDialogElement>('#entry-dialog')?.close();showNotice('Read-only prototype: no transaction was saved.');return;}
 if(!replica||!model)return;
 const fd=new FormData(form),kind=String(fd.get('kind')||'expense'),amountText=String(fd.get('amount')||''),date=calendarDate(String(fd.get('date')||'')),note=String(fd.get('note')||'').trim();
 const amount=parseINR(amountText);if(amount<=0)throw new ApiError('amount-must-be-positive');
 const existing=editingId?latestRevision(editingId):null;
 if(editingId&&(!existing||existing.status!=='active'))throw new ApiError('transaction-no-longer-active');
 const member=String(fd.get('member')||'').trim(),tag=String(fd.get('tag')||'').trim();
 const base={id:editingId??id('txn'),date,amount,...(note?{note}:{}),...(member?{member}:{}),...(tag?{tag}:{})};
 let event:FinancialEvent;
 switch(kind){
  case 'expense':event={...base,kind:'expense',categoryAccount:String(fd.get('categoryAccount')||''),fundingAccount:String(fd.get('fundingAccount')||'')};break;
  case 'refund':event={...base,kind:'refund',categoryAccount:String(fd.get('categoryAccount')||''),fundingAccount:String(fd.get('fundingAccount')||''),...(String(fd.get('linkedTxnId')||'').trim()?{linkedTxnId:String(fd.get('linkedTxnId')).trim()}:{})};break;
  case 'income':event={...base,kind:'income',categoryAccount:String(fd.get('categoryAccount')||''),receivingAccount:String(fd.get('receivingAccount')||'')};break;
  case 'transfer':event={...base,kind:'transfer',sourceAccount:String(fd.get('sourceAccount')||''),destinationAccount:String(fd.get('destinationAccount')||'')};break;
  case 'card-payment':event={...base,kind:'card-payment',cardAccount:String(fd.get('cardAccount')||''),payingAccount:String(fd.get('payingAccount')||'')};break;
  default:throw new ApiError('invalid-entry-type');
 }
 await replica.enqueueJournal({kind:'save',operationId:id('op'),expectedRevision:existing?.revision??0,event});
 editingId=null;
 const dialog=document.querySelector<HTMLDialogElement>('#entry-dialog');dialog?.close();
 showNotice('Entry stored on this device. Server confirmation is pending.');
 await syncNow();
}
function openBudget(){openDialog('#budget-dialog');}
async function saveBudget(form:HTMLFormElement){
 if(previewMode){document.querySelector<HTMLDialogElement>('#budget-dialog')?.close();showNotice('Read-only prototype: no budget changes were saved.');return;}
 if(!replica||!model)return;
 const report=buildReport(),current=report?.kind==='ready'?report.config.budget:null,period=current?.period??chosenPeriod(),fd=new FormData(form);
 const allocations:AllocationSnapshot['allocations']=[...model.accounts.values()].filter(a=>a.kind==='expense'&&!a.archived).map(a=>{
  const raw=String(fd.get('amount-'+a.id)||'').trim(),unplanned=fd.get('unplanned-'+a.id)==='on';
  const amount=unplanned?parseINR('0'):raw?parseINR(raw):null;
  return {accountId:a.id,group:String(fd.get('group-'+a.id)||'Variable') as ExpenseGroup,unplanned,amount};
 });
 const value:ConfigValue={kind:'budget',snapshot:{period,allocations}};
 const key=configKey(value),latest=model.configuration.filter(r=>configKey(r.command.value)===key).sort((a,b)=>b.version-a.version)[0];
 const command:ConfigCommand={operationId:id('cfg'),expectedVersion:latest?.version??0,value};
 await replica.enqueueConfig(command);
 document.querySelector<HTMLDialogElement>('#budget-dialog')?.close();
 showNotice('Budget configuration stored locally.');await syncNow();
}
root.addEventListener('click',event=>{
 const target=event.target as HTMLElement,button=target.closest<HTMLElement>('[data-act],[data-view]');
 if(!button||!root.contains(button))return;
 const action=button.dataset.act;
 if(button.dataset.view){event.preventDefault();view=button.dataset.view;moreOpen=false;render();return;}
 if(action==='sync'){void syncNow();return;}
 if(action==='retry-startup'){
  if(api&&replica){void syncNow();return;}
  renderConnect();return;
 }
 if(action==='open-vault'){moreOpen=false;openVault();return;}
 if(action==='more'){moreOpen=!moreOpen;render();return;}
 if(action==='theme'){theme=(theme|| (matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'))==='dark'?'light':'dark';document.documentElement.dataset.theme=theme;localStorage.setItem('budget.v2.theme',theme);render();return;}
 if(action==='text-size'){textScale=textScale===1?1.15:textScale===1.15?1.3:1;document.documentElement.style.setProperty('--fsu',String(textScale));localStorage.setItem('budget.v2.textScale',String(textScale));return;}
 if(action==='stp-go'){const d=document.getElementById('stp-'+button.dataset.value) as HTMLDetailsElement|null;if(d){d.open=true;d.scrollIntoView({block:'start'});}return;}
 if(action==='stp-all'){const ds=Array.from(root!.querySelectorAll<HTMLDetailsElement>('details.stp')),open=!ds.every(d=>d.open);ds.forEach(d=>d.open=open);return;}
 if(action==='t-range'){trendRange=Number(button.dataset.value);render();return;}
 if(action==='d-range'){discRange=button.dataset.value==='month'?'month':'all';discTag=null;render();return;}
 if(action==='d-tag'){discTag=button.dataset.value==='__all'?null:button.dataset.value??'';render();return;}
 if(action==='money-eye'){moneyShown=!moneyShown;localStorage.setItem('budget.v2.showMoney',moneyShown?'1':'0');render();return;}
 if(action==='cyc-prev'||action==='cyc-next'){const ps=periods(),i=ps.findIndex(p=>p.id===chosenPeriod().id),p=ps[i+(action==='cyc-prev'?-1:1)];if(p){selectedCycle=p.id;render();}return;}
 if(action==='return-connection'||action==='lock'){changeConnection();return;}
 if(action==='entry-type'){const field=document.querySelector<HTMLSelectElement>('#entry-kind');if(field){field.value=button.dataset.value??'expense';updateEntryFields();field.closest('form')?.querySelectorAll<HTMLElement>('[data-act="entry-type"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.value===field.value)));}return;}
 if(action==='entry-chip'){const group=button.closest<HTMLElement>('[data-chip-select]'),field=group?.parentElement?.querySelector<HTMLSelectElement>('select');if(field&&group){field.value=button.dataset.value??'';group.querySelectorAll<HTMLElement>('[data-act="entry-chip"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.value===field.value)));}return;}
 if(action==='entry-date'){const field=document.querySelector<HTMLInputElement>('#entry-dialog input[name="date"]');if(field){if(button.dataset.value==='other'){try{field.showPicker();}catch{field.focus();}}else{const d=new Date(today()+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+Number(button.dataset.value));field.value=d.toISOString().slice(0,10);}}return;}
 if(action==='add'){openEntry();return;}
 if(action==='edit'){const idValue=button.dataset.id;if(idValue)openEntry(idValue);return;}
 if(action==='delete'){const idValue=button.dataset.id;if(idValue)void deleteEntry(idValue).catch(e=>showNotice(e instanceof Error?e.message:'delete-failed'));return;}
 if(action==='open-budget'){openBudget();return;}
 if(action==='close-entry'){document.querySelector<HTMLDialogElement>('#entry-dialog')?.close();editingId=null;return;}
 if(action==='close-budget'){document.querySelector<HTMLDialogElement>('#budget-dialog')?.close();return;}
 if(action==='change-endpoint'){changeConnection();return;}
});
root.addEventListener('toggle',event=>{const d=event.target as HTMLDetailsElement;if(d.dataset.fold){if(d.open)openFolds.add(d.dataset.fold);else openFolds.delete(d.dataset.fold);}},true);
root.addEventListener('input',event=>{
 const target=event.target as HTMLElement;if(target.id==='transaction-search')applyTransactionFilters();
});
root.addEventListener('change',event=>{
 const target=event.target as HTMLElement;
 if(target.id==='cycPick'){selectedCycle=(target as HTMLSelectElement).value;render();return;}
 if(target.id==='entry-kind')updateEntryFields();
 if(target.id==='fSort'){entryFilters.sort=(target as HTMLSelectElement).value==='date'?'date':'added';render();return;}
 if(['transaction-kind','fCat','fPay'].includes(target.id))applyTransactionFilters();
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
   if(kind==='entry'){await saveEntry(form);return;}
   if(kind==='budget'){await saveBudget(form);return;}
  }catch(e){syncError=e instanceof ApiError?e.code:e instanceof Error?e.message:'request-failed';render();}
 })();
});
window.addEventListener('online',()=>{void syncNow();});
window.addEventListener('beforeunload',()=>{if(syncTimer!==undefined)window.clearInterval(syncTimer);});
void (async()=>{
 if(previewMode){environment='SYNTHETIC PREVIEW';model=createPreviewModel(today());render();return;}
 render();
})();
