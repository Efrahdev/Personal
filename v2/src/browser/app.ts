import { BudgetApi, ApiError } from './api.js';
import { FinancialReplica, type ReplicaModel } from './financial-replica.js';
import { parseINR } from '../domain/money.js';
import { calendarDate, type CalendarDate } from '../domain/date.js';
import { cycleContaining, reportFinance } from '../domain/reporting.js';
import { activeAsOf } from '../domain/ledger.js';
import { cardConfig, configKey, reportingConfig, type ConfigCommand, type ConfigValue } from '../domain/financial-config.js';
import type { AllocationSnapshot, ExpenseGroup } from '../domain/reporting.js';
import { cardReport } from '../domain/card-statements.js';
import type { Account, FinancialEvent, JournalRevision } from '../domain/contracts.js';

const root=document.querySelector<HTMLElement>('#app');
if(!root)throw new Error('app-root-missing');
const ENDPOINT_KEY='budget.v2.endpoint',SESSION_KEY='budget.v2.session';
type SavedSession={endpoint:string;token:string;expiresAt:number};
let endpoint=localStorage.getItem(ENDPOINT_KEY)||'';
let api:BudgetApi|null=null,replica:FinancialReplica|null=null,model:ReplicaModel|null=null;
let environment='',view='overview',loginStep:'endpoint'|'email'|'code'='endpoint',emailValue='',editingId:string|null=null;
let busy=false,syncError='',notice='',lastSync=0,syncTimer:number|undefined;
let lastReport:ReturnType<typeof buildReport>|null=null;

const html=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const inr=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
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
function eventAmount(e:FinancialEvent):string{
 const sign=e.kind==='expense'?'−':e.kind==='income'||e.kind==='refund'?'+':'';
 return sign+fmt(e.amount);
}
function eventTone(e:FinancialEvent):string{return e.kind==='income'||e.kind==='refund'?'positive':e.kind==='expense'?'negative':'neutral';}
function eventKind(e:FinancialEvent):string{return ({expense:'Expense',refund:'Refund',income:'Income',transfer:'Transfer','card-payment':'Card payment',reconciliation:'Reconciliation'} as const)[e.kind];}
function buildReport(){
 if(!model)return null;
 const asOf=today(),config=reportingConfig(model.configuration,asOf,model.cut.configSeq);
 if(!config.budget)return {kind:'unconfigured' as const,asOf,config};
 const report=reportFinance(model.journal,model.accounts,asOf,config.budget,config.policies,model.cut.journalSeq);
 const cards=model.accounts.values? [...model.accounts.values()].filter(a=>a.kind==='liability'&&a.purpose==='card'):[];
 const cardReports=cards.map(card=>{
  const cfg=cardConfig(model!.configuration,card.id,model!.cut.configSeq);
  try{return {account:card,report:cfg.windows.length?cardReport(model!.journal,model!.accounts,card.id,cfg.windows,cfg.assignments,asOf,model!.cut.journalSeq):null,error:''};}
  catch(e){return {account:card,report:null,error:e instanceof Error?e.message:'statement-unavailable'};}
 });
 return {kind:'ready' as const,asOf,config,report,cardReports,transactions:currentRevisions(model.journal).sort((a,b)=>b.event.date.localeCompare(a.event.date)||b.commitSeq-a.commitSeq)};
}
function navButton(key:string,label:string,icon:string){
 return '<button class="nav-item '+(view===key?'active':'')+'" data-view="'+key+'"><span class="nav-icon">'+icon+'</span><span>'+label+'</span></button>';
}
const icons={overview:'◫',transactions:'≡',cards:'▣',wealth:'◇',setup:'⚙'};
function renderConnect(){
 const hasEndpoint=!!endpoint;
 root!.innerHTML='<main class="connect-shell"><section class="connect-card"><div class="brand"><span class="brand-mark">b</span><span>budget<span class="brand-v2"> V2</span></span></div><div class="eyebrow">PRIVATE FINANCIAL WORKSPACE</div><h1>One clear view of your money.</h1><p class="connect-copy">An offline-first household finance tracker. Your existing Budget Tracker remains untouched while this isolated staging version is tested.</p>'+
 (loginStep==='endpoint'||!hasEndpoint?
 '<form data-form="endpoint" class="stack"><label>Staging Apps Script web-app URL<input name="endpoint" type="url" required placeholder="https://script.google.com/macros/s/…/exec" value="'+html(endpoint)+'"></label><button class="primary" type="submit">Connect staging service</button><p class="form-hint">Use the deployment URL from the separate V2 staging Apps Script project.</p></form>':
 loginStep==='email'?
 '<form data-form="login" class="stack"><label>Owner email<input name="email" type="email" required autocomplete="email" value="'+html(emailValue)+'" placeholder="you@example.com"></label><button class="primary" type="submit">Email me a sign-in code</button><button class="link-button" type="button" data-act="change-endpoint">Change endpoint</button></form>':
 '<form data-form="code" class="stack"><label>One-time sign-in code<input name="code" inputmode="text" autocomplete="one-time-code" pattern="[a-fA-F0-9]{64}" maxlength="64" required placeholder="Paste the 64-character code"></label><button class="primary" type="submit">Verify and open tracker</button><button class="link-button" type="button" data-act="back-email">Use another email</button></form>')+
 '<div class="connect-foot"><span class="status-dot"></span>Staging only · Google Sheets remains authoritative · No paid infrastructure</div></section></main>';
}
function renderLoading(){
 root!.innerHTML='<main class="loading-shell"><div class="brand"><span class="brand-mark">b</span><span>budget<span class="brand-v2"> V2</span></span></div><div class="loader"></div><h2>Opening your financial workspace</h2><p>Verifying the staging service and restoring the last consistent local copy.</p></main>';
}
function bar(value:number,maximum:number){const pct=maximum>0?Math.max(0,Math.min(100,value/maximum*100)):0;return '<span class="bar-track"><span class="bar-fill" style="width:'+pct.toFixed(1)+'%"></span></span>';}
function renderMetric(label:string,value:string,sub:string,tone=''){
 return '<article class="metric-card"><div class="metric-label">'+label+'</div><div class="metric-value '+tone+'">'+value+'</div><div class="metric-sub">'+sub+'</div></article>';
}
function renderBudgetRows(report:ReturnType<typeof buildReport> extends infer T?T:never):string{
 if(!report||report.kind!=='ready')return '';
 const rows=report.report.budget.rows.slice().sort((a,b)=>(b.spent??0)-(a.spent??0));
 return rows.map(r=>{
  const allocation=r.allocated,spent=r.spent,ratio=allocation&&allocation>0?Math.min(100,Math.max(0,spent/allocation*100)):0;
  return '<div class="budget-row"><div class="budget-row-top"><div><strong>'+html(accountName(r.accountId,model!.accounts))+'</strong><span class="subtle">'+html(r.group)+(r.unplanned?' · Unplanned':'')+'</span></div><div class="budget-amount"><strong>'+fmt(spent)+'</strong><span>of '+(allocation===null?'not set':fmt(allocation))+'</span></div></div><div class="bar-track"><span class="bar-fill '+(ratio>100?'over':'')+'" style="width:'+ratio.toFixed(1)+'%"></span></div><div class="budget-row-bottom"><span>'+(r.remaining===null?'Allocation unknown':fmt(r.remaining)+' remaining')+'</span><span>'+ (allocation&&allocation>0?Math.round(ratio)+'% used':'—')+'</span></div></div>';
 }).join('')||'<p class="empty-state">No expense categories are configured.</p>';
}
function renderActivity(rows:readonly Extract<JournalRevision,{status:'active'}>[],limit=8):string{
 if(!model)return '';
 return rows.slice(0,limit).map(r=>{
  const e=r.event,editable=e.kind!=='reconciliation';
  return '<article class="activity-row"><div class="activity-icon '+eventTone(e)+'">'+(e.kind==='income'?'↙':e.kind==='transfer'?'⇄':e.kind==='card-payment'?'▣':e.kind==='refund'?'↗':'↗')+'</div><div class="activity-main"><strong>'+html(eventTitle(e,model!.accounts))+'</strong><span>'+html(eventKind(e))+' · '+fmtDate(e.date)+(e.note?' · '+html(e.note):'')+'</span></div><div class="activity-value '+eventTone(e)+'">'+eventAmount(e)+'</div>'+(editable?'<div class="activity-actions"><button type="button" data-act="edit" data-id="'+html(e.id)+'" aria-label="Edit entry">Edit</button><button type="button" data-act="delete" data-id="'+html(e.id)+'" aria-label="Delete entry">×</button></div>':'')+'</article>';
 }).join('')||'<p class="empty-state">No transactions yet. Add your first entry to begin.</p>';
}
function renderOverview(report:ReturnType<typeof buildReport>):string{
 if(!report)return '<div class="empty-state">No financial snapshot is available yet.</div>';
 if(report.kind==='unconfigured')return '<section class="setup-callout"><div class="eyebrow">FIRST-TIME SETUP</div><h2>Your first budget cycle is not configured.</h2><p>V2 will use the established 25th-to-24th household cycle. Set category allocations before the tracker calculates remaining budget or budget-adjusted wealth.</p><button class="primary" data-act="open-budget">Configure this cycle</button></section>';
 const r=report.report,w=r.wealth,b=r.budget;
 const due=report.cardReports.reduce((sum,c)=>sum+(c.report?.dueNow??0),0);
 const upcoming=report.cardReports.reduce((sum,c)=>sum+(c.report?.upcoming??0),0);
 const remaining=b.remaining;
 const hero=w.availableLiquid===null?'Not fully reconciled':fmt(w.availableLiquid);
 const budgetSub=remaining===null?'Some category allocations are unknown':fmt(b.knownAllocated)+' allocated across categories';
 const groups=[['Fixed',b.groups.get('Fixed')??0],['Variable',b.groups.get('Variable')??0],['Discretionary',b.groups.get('Discretionary')??0],['Sinking',b.groups.get('Sinking')??0]];
 return '<section class="wealth-hero"><div><div class="eyebrow light">AVAILABLE LIQUID MONEY</div><div class="hero-number">'+hero+'</div><p>Liquid assets − liabilities − remaining budget</p></div><div class="hero-side"><span>Owner-defined net worth</span><strong>'+fmt(w.ownerNetWorth)+'</strong><span>Conventional net worth</span><strong>'+fmt(w.conventionalNetWorth)+'</strong></div></section>'+
 '<div class="metric-grid">'+renderMetric('Income',fmt(r.totals.income),'This budget cycle','positive')+renderMetric('Expenditure',fmt(r.totals.expenditure),'Net of refunds','negative')+renderMetric('Savings',fmt(r.totals.savings),'Income less expenditure','')+renderMetric('Still to spend',fmt(remaining),budgetSub,'')+'</div>'+
 '<div class="dashboard-grid"><section class="panel"><div class="panel-head"><div><div class="eyebrow">CATEGORY CONTROL</div><h2>Budget remaining</h2></div><button class="text-button" data-act="open-budget">Edit budget</button></div><div class="budget-list">'+renderBudgetRows(report)+'</div><div class="group-strip">'+groups.map(([g,v])=>'<div><span>'+g+'</span><strong>'+fmt(Number(v))+'</strong></div>').join('')+'</div></section>'+
 '<section class="panel"><div class="panel-head"><div><div class="eyebrow">CREDIT OBLIGATIONS</div><h2>Card position</h2></div><button class="text-button" data-view="cards">View cards</button></div><div class="card-stat"><span>Due now</span><strong>'+fmt(due)+'</strong></div><div class="card-stat"><span>Upcoming statements</span><strong>'+fmt(upcoming)+'</strong></div>'+report.cardReports.map(c=>'<div class="mini-card"><span>'+html(c.account.name)+'</span><strong>'+(c.report?fmt(c.report.owed):c.error?'Needs statement setup':'Not configured')+'</strong></div>').join('')+'</section></div>'+
 '<section class="panel"><div class="panel-head"><div><div class="eyebrow">LATEST ACTIVITY</div><h2>Recent transactions</h2></div><button class="text-button" data-view="transactions">All transactions</button></div><div class="activity-list">'+renderActivity(report.transactions,6)+'</div></section>';
}
function renderTransactions(report:ReturnType<typeof buildReport>):string{
 if(!report||report.kind!=='ready')return renderOverview(report);
 return '<section class="panel"><div class="panel-head"><div><div class="eyebrow">CANONICAL JOURNAL</div><h2>Transactions</h2><p>Each saved entry is a balanced, versioned journal event.</p></div><button class="primary small" data-act="add">Add entry</button></div><div class="activity-list">'+renderActivity(report.transactions,100)+'</div></section>';
}
function renderCards(report:ReturnType<typeof buildReport>):string{
 if(!report||report.kind!=='ready')return '<section class="panel"><h2>Card statements</h2><p>Configure a budget cycle first.</p></section>';
 return report.cardReports.map(c=>{
  if(!c.report)return '<section class="panel"><div class="panel-head"><div><div class="eyebrow">CARD ACCOUNT</div><h2>'+html(c.account.name)+'</h2></div><span class="pill warning">Setup required</span></div><p>Statement windows are not yet configured. V2 will not guess statement dates or due dates.</p></section>';
  const x=c.report;
  return '<section class="panel"><div class="panel-head"><div><div class="eyebrow">CARD STATEMENT LEDGER</div><h2>'+html(c.account.name)+'</h2></div><span class="pill">'+html(String(x.statements.length))+' statements</span></div><div class="metric-grid three">'+renderMetric('Total outstanding',fmt(x.owed),'Ledger-derived liability')+renderMetric('Due now',fmt(x.dueNow),'Closed statements')+renderMetric('Upcoming',fmt(x.upcoming),'Open statements')+'</div><div class="statement-list">'+x.statements.map(s=>'<div class="statement-row"><div><strong>'+fmtDate(s.statementDate)+'</strong><span>Due '+fmtDate(s.dueDate)+' · '+html(s.status.replace(/-/g,' '))+'</span></div><div><strong>'+fmt(s.outstanding)+'</strong><span>Paid '+fmt(s.paid)+' of '+fmt(s.billed)+'</span></div></div>').join('')+'</div></section>';
 }).join('')||'<section class="panel"><h2>No credit cards</h2><p>Card accounts will appear here when configured.</p></section>';
}
function renderWealth(report:ReturnType<typeof buildReport>):string{
 if(!report||report.kind!=='ready')return renderOverview(report);
 const w=report.report.wealth,balances=report.report.balances;
 const rows=[...model!.accounts.values()].filter(a=>a.kind==='asset'||a.kind==='liability');
 return '<section class="wealth-hero"><div><div class="eyebrow light">OWNER-DEFINED NET WORTH</div><div class="hero-number">'+fmt(w.ownerNetWorth)+'</div><p>Available liquid money plus non-liquid assets</p></div><div class="hero-side"><span>Conventional net worth</span><strong>'+fmt(w.conventionalNetWorth)+'</strong><span>Available liquid</span><strong>'+fmt(w.availableLiquid)+'</strong></div></section><div class="metric-grid three">'+renderMetric('Liquid assets',fmt(w.liquidAssets),'Cash and bank balances')+renderMetric('Non-liquid assets',fmt(w.nonLiquidAssets),'Investments and other assets')+renderMetric('Net liabilities',fmt(w.netLiabilities),'Loans and card debt')+'</div><section class="panel"><div class="panel-head"><div><div class="eyebrow">ACCOUNT POSITIONS</div><h2>Assets and liabilities</h2></div><span class="pill '+(w.complete?'success':'warning')+'">'+(w.complete?'Complete':'Incomplete')+'</span></div><div class="account-list">'+rows.map(a=>'<div class="account-row"><div><strong>'+html(a.name)+'</strong><span>'+html(a.kind)+(a.purpose==='card'?' · Credit card':'')+'</span></div><strong>'+ (w.unknownAccounts.includes(a.id)?'<span class="unknown">Balance unknown</span>':fmt(balances.get(a.id)??0))+'</strong></div>').join('')+'</div>'+(w.unknownAccounts.length?'<p class="warning-note">Unknown account positions: '+w.unknownAccounts.map(x=>html(accountName(x,model!.accounts))).join(', ')+'. Record an opening balance or reconciliation before treating wealth as complete.</p>':'')+(w.unresolvedClearing.length?'<p class="warning-note">Unresolved legacy funding remains in clearing: '+w.unresolvedClearing.map(html).join(', ')+'.</p>':'')+'</section>';
}
function renderSetup(report:ReturnType<typeof buildReport>):string{
 if(!model)return '';
 const expense=[...model.accounts.values()].filter(a=>a.kind==='expense'),wealth=[...model.accounts.values()].filter(a=>a.kind==='asset'||a.kind==='liability'),cards=wealth.filter(a=>a.purpose==='card');
 const budgetReady=!!(report&&report.kind==='ready'),unknown=report&&report.kind==='ready'?report.report.wealth.unknownAccounts:[];
 return '<section class="panel"><div class="eyebrow">CONFIGURATION</div><h2>Financial foundations</h2><p>V2 keeps transactions, configuration and derived reports separate. A report is released only when both journal and configuration streams share a consistent server snapshot.</p><div class="setup-grid"><article><span class="setup-count">'+expense.length+'</span><strong>Expense categories</strong><span>Budget allocations are stored as versioned snapshots.</span><button class="text-button" data-act="open-budget">Configure budget</button></article><article><span class="setup-count">'+wealth.length+'</span><strong>Balance accounts</strong><span>'+(unknown?.length?unknown.length+' account positions still need evidence.':'Account policies are configured.')+'</span><button class="text-button" data-view="wealth">Review wealth</button></article><article><span class="setup-count">'+cards.length+'</span><strong>Credit cards</strong><span>Statement windows and due dates are explicit, never inferred.</span><button class="text-button" data-view="cards">Review statements</button></article></div></section><section class="panel"><div class="eyebrow">STAGING SERVICE</div><h2>Connection details</h2><div class="account-row"><span>Environment</span><strong>'+html(environment)+'</strong></div><div class="account-row"><span>Schema</span><strong>v2-finance-2</strong></div><div class="account-row"><span>Journal cursor</span><strong>'+model.cut.journalSeq+'</strong></div><div class="account-row"><span>Configuration cursor</span><strong>'+model.cut.configSeq+'</strong></div><div class="account-row"><span>Accounts loaded</span><strong>'+model.accounts.size+'</strong></div><div class="account-row"><span>Budget status</span><strong>'+ (budgetReady?'Configured':'Not configured')+'</strong></div><button class="secondary" data-act="change-endpoint">Change staging endpoint</button></section>';
}
function renderBudgetDialog(report:ReturnType<typeof buildReport>):string{
 if(!model)return '';
 const current=report&&report.kind==='ready'?report.config.budget:null;
 const period=current?.period??cycleContaining(today(),25);
 const allocations=new Map((current?.allocations??[]).map(a=>[a.accountId,a]));
 const expense=[...model.accounts.values()].filter(a=>a.kind==='expense'&&!a.archived);
 const rows=expense.map(a=>{
  const old=allocations.get(a.id),amount=old?.amount===null||old?.amount===undefined?'':String(old.amount/100);
  const group=old?.group??'Variable';
  return '<div class="budget-edit-row"><strong>'+html(a.name)+'</strong><select name="group-'+html(a.id)+'"><option '+(group==='Fixed'?'selected':'')+'>Fixed</option><option '+(group==='Variable'?'selected':'')+'>Variable</option><option '+(group==='Discretionary'?'selected':'')+'>Discretionary</option><option '+(group==='Sinking'?'selected':'')+'>Sinking</option></select><input name="amount-'+html(a.id)+'" inputmode="decimal" placeholder="Unknown" value="'+html(amount)+'"><label class="check-label"><input type="checkbox" name="unplanned-'+html(a.id)+'" '+(old?.unplanned?'checked':'')+'> Unplanned</label></div>';
 }).join('');
 return '<dialog id="budget-dialog" class="modal"><form data-form="budget" method="dialog"><div class="modal-head"><div><div class="eyebrow">VERSIONED BUDGET SNAPSHOT</div><h2>Category allocations</h2><p>Each category keeps its own remaining amount. Overspending never reduces another category.</p></div><button class="icon-button" type="button" data-act="close-budget">×</button></div><div class="cycle-note">Cycle '+fmtDate(period.start)+' – '+fmtDate(period.end)+' · Starts on the 25th</div><div class="budget-edit-list">'+rows+'</div><div class="modal-actions"><button class="secondary" type="button" data-act="close-budget">Cancel</button><button class="primary" type="submit">Save budget</button></div></form></dialog>';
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
 return '<dialog id="entry-dialog" class="modal"><form data-form="entry"><div class="modal-head"><div><div class="eyebrow">JOURNAL ENTRY</div><h2>'+(editingId?'Edit transaction':'Add transaction')+'</h2><p>Amounts are stored as exact integer paise. Transfers and card repayments are not expenditure.</p></div><button class="icon-button" type="button" data-act="close-entry">×</button></div><div class="form-grid"><label>Type<select name="kind" id="entry-kind"><option value="expense" '+(kind==='expense'?'selected':'')+'>Expense</option><option value="refund" '+(kind==='refund'?'selected':'')+'>Refund</option><option value="income" '+(kind==='income'?'selected':'')+'>Income</option><option value="transfer" '+(kind==='transfer'?'selected':'')+'>Transfer</option><option value="card-payment" '+(kind==='card-payment'?'selected':'')+'>Card payment</option></select></label><label>Amount (₹)<input name="amount" inputmode="decimal" required placeholder="0.00" value="'+(e?html((e.amount/100).toFixed(2)):'')+'"></label><label>Date<input name="date" type="date" required value="'+html(e?.date??today())+'"></label><label>Note<input name="note" maxlength="10000" placeholder="Optional note" value="'+html(e?.note??'')+'"></label>'+
 '<div class="entry-fields" data-for="expense refund"><label>Category<select name="categoryAccount">'+options(expenses,val('categoryAccount'))+'</select></label><label>Paid from<select name="fundingAccount">'+options(funding,val('fundingAccount'))+'</select></label></div>'+
 '<div class="entry-fields" data-for="income"><label>Income category<select name="categoryAccount">'+options(incomes,val('categoryAccount'))+'</select></label><label>Received into<select name="receivingAccount">'+options(assets,val('receivingAccount'))+'</select></label></div>'+
 '<div class="entry-fields" data-for="transfer"><label>From<select name="sourceAccount">'+options(assets,val('sourceAccount'))+'</select></label><label>To<select name="destinationAccount">'+options(assets,val('destinationAccount'))+'</select></label></div>'+
 '<div class="entry-fields" data-for="card-payment"><label>Card<select name="cardAccount">'+options(cards,val('cardAccount'))+'</select></label><label>Paid from<select name="payingAccount">'+options(assets,val('payingAccount'))+'</select></label></div>'+
 '<label class="full-field entry-fields" data-for="refund">Linked purchase ID (optional)<input name="linkedTxnId" value="'+html(val('linkedTxnId'))+'" placeholder="Original transaction ID"></label></div><div class="modal-actions"><button class="secondary" type="button" data-act="close-entry">Cancel</button><button class="primary" type="submit">Save transaction</button></div></form></dialog>';
}
function renderWorkspace(){
 const report=buildReport();lastReport=report;
 const title=({overview:'Overview',transactions:'Transactions',cards:'Credit cards',wealth:'Wealth',setup:'Setup'} as Record<string,string>)[view]||'Overview';
 const content=view==='overview'?renderOverview(report):view==='transactions'?renderTransactions(report):view==='cards'?renderCards(report):view==='wealth'?renderWealth(report):renderSetup(report);
 const pendingText=busy?'Synchronising':syncError?html(syncError):'All changes synced';
 const pendingClass=busy?'sync':syncError?'error':'ok';
 root!.innerHTML='<div class="app-shell"><header class="topbar"><a class="brand"><span class="brand-mark">b</span><span>budget<span class="brand-v2"> V2</span></span></a><div class="topbar-right"><span class="environment-pill">SYNTHETIC STAGING</span><span class="sync-indicator '+pendingClass+'"><i></i>'+pendingText+'</span><button class="icon-button" data-act="sync" title="Synchronise now">↻</button><button class="icon-button" data-act="logout" title="Sign out">⇥</button></div></header><div class="app-layout"><aside class="sidebar"><div class="sidebar-label">WORKSPACE</div>'+navButton('overview','Overview',icons.overview)+navButton('transactions','Transactions',icons.transactions)+navButton('cards','Cards',icons.cards)+navButton('wealth','Wealth',icons.wealth)+'<div class="sidebar-label second">MANAGE</div>'+navButton('setup','Setup',icons.setup)+'<div class="sidebar-bottom"><span class="status-dot"></span><span>Google Sheets authoritative</span></div></aside><main class="main-content"><div class="page-heading"><div><div class="eyebrow">'+html(environment)+'</div><h1>'+title+'</h1><p>As of '+fmtDate(today())+' · Budget cycle starts on the 25th</p></div><button class="primary" data-act="add">＋ Add entry</button></div><div class="notice-line" role="status">'+(notice?html(notice):'')+(syncError?'<span class="error-text">'+html(syncError)+'</span>':'')+'</div><div class="page-content">'+content+'</div></main></div><nav class="mobile-nav">'+navButton('overview','Home',icons.overview)+navButton('transactions','Activity',icons.transactions)+navButton('cards','Cards',icons.cards)+navButton('wealth','Wealth',icons.wealth)+navButton('setup','Setup',icons.setup)+'</nav>'+renderEntryDialog()+renderBudgetDialog(report)+'</div>';
}
function render(){
 if(!api||!replica){renderConnect();return;}
 if(!model){renderLoading();return;}
 renderWorkspace();
}
function showNotice(message:string){notice=message;render();window.setTimeout(()=>{if(notice===message){notice='';render();}},3500);}
async function connectWithSession(token:string,expiresAt:number){
 api=new BudgetApi(endpoint,token);
 const status=await api.health() as Record<string,unknown>;
 requireStatus(status);
 environment=String(status.environment);
 replica=await FinancialReplica.open(environment,'owner');
 await syncNow();
 if(syncTimer!==undefined)window.clearInterval(syncTimer);
 syncTimer=window.setInterval(()=>{void syncNow();},30000);
}
function requireStatus(status:Record<string,unknown>){
 if(status.schema!=='v2-finance-2'||typeof status.environment!=='string'||!status.environment.startsWith('staging-')||status.configured!==true)throw new ApiError('wrong-staging-environment');
}
async function restoreSession(){
 const raw=sessionStorage.getItem(SESSION_KEY);if(!raw)return false;
 try{
  const saved=JSON.parse(raw) as SavedSession;
  if(saved.expiresAt<=Date.now()||saved.endpoint!==endpoint){sessionStorage.removeItem(SESSION_KEY);return false;}
  await connectWithSession(saved.token,saved.expiresAt);return true;
 }catch(e){
  if(e instanceof ApiError&&['signed-out','invalid-session','wrong-staging-environment'].includes(e.code)){sessionStorage.removeItem(SESSION_KEY);api=null;replica?.close();replica=null;model=null;return false;}
  syncError=e instanceof ApiError?e.code:'connection-failed';render();return true;
 }
}
async function syncNow(){
 if(!api||!replica||busy)return;
 busy=true;syncError='';render();
 try{
  for(const p of await replica.pendingJournal()){
   const result=await api.commitJournal(p.command);
   if(result.status==='committed')await replica.acknowledgeJournal(result);
   else throw new ApiError(result.status==='conflict'?'transaction-conflict':result.code);
  }
  for(const p of await replica.pendingConfig()){
   const result=await api.commitConfiguration(p.command);
   if(result.status==='committed')await replica.acknowledgeConfig(result);
   else throw new ApiError(result.status==='conflict'?'configuration-conflict':result.code);
  }
  let caughtUp=false;
  for(let page=0;page<25;page++){
   const cursor=await replica.cursors(),snapshot=await api.snapshot(cursor.journal,cursor.configuration,200);
   await replica.applySnapshot(snapshot,cursor.journal,cursor.configuration);
   const next=await replica.cursors();
   if(next.journal===snapshot.basis.journalSeq&&next.configuration===snapshot.basis.configSeq){caughtUp=true;break;}
   if(next.journal===cursor.journal&&next.configuration===cursor.configuration)throw new ApiError('sync-made-no-progress');
  }
  if(!caughtUp)throw new ApiError('sync-backlog');
  model=await replica.model();lastSync=Date.now();
 }catch(e){
  syncError=e instanceof ApiError?e.code:e instanceof Error?e.message:'sync-failed';
  if(e instanceof ApiError&&['signed-out','invalid-session'].includes(e.code)){
   sessionStorage.removeItem(SESSION_KEY);api=null;replica.close();replica=null;model=null;loginStep='email';
  }
 }finally{busy=false;render();}
}
function updateEntryFields(){
 const form=document.querySelector<HTMLFormElement>('[data-form="entry"]');if(!form)return;
 const kind=(form.querySelector('[name="kind"]') as HTMLSelectElement).value;
 form.querySelectorAll<HTMLElement>('.entry-fields').forEach(el=>{const allowed=(el.dataset.for||'').split(' ');el.hidden=!allowed.includes(kind);});
}
function openDialog(selector:string){const dialog=document.querySelector<HTMLDialogElement>(selector);if(dialog&&!dialog.open)dialog.showModal();}
function latestRevision(idValue:string){return model?.journal.filter(r=>r.transactionId===idValue).sort((a,b)=>b.revision-a.revision)[0]??null;}
async function deleteEntry(idValue:string){
 if(!replica)return;const latest=latestRevision(idValue);if(!latest||latest.status!=='active')return;
 if(!window.confirm('Delete this transaction? The audit history will be retained.'))return;
 await replica.enqueueJournal({kind:'delete',operationId:id('op'),expectedRevision:latest.revision,transactionId:idValue});
 showNotice('Deletion saved locally; synchronising.');await syncNow();
}
function openEntry(idValue:string|null=null){
 editingId=idValue;render();openDialog('#entry-dialog');updateEntryFields();
}
async function saveEntry(form:HTMLFormElement){
 if(!replica||!model)return;
 const fd=new FormData(form),kind=String(fd.get('kind')||'expense'),amountText=String(fd.get('amount')||''),date=calendarDate(String(fd.get('date')||'')),note=String(fd.get('note')||'').trim();
 const amount=parseINR(amountText);if(amount<=0)throw new ApiError('amount-must-be-positive');
 const existing=editingId?latestRevision(editingId):null;
 if(editingId&&(!existing||existing.status!=='active'))throw new ApiError('transaction-no-longer-active');
 const base={id:editingId??id('txn'),date,amount,...(note?{note}:{})};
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
 if(!replica||!model)return;
 const report=buildReport(),current=report?.kind==='ready'?report.config.budget:null,period=current?.period??cycleContaining(today(),25),fd=new FormData(form);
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
 if(!button)return;
 const action=button.dataset.act;
 if(button.dataset.view){view=button.dataset.view;render();return;}
 if(action==='sync'){void syncNow();return;}
 if(action==='add'){openEntry();return;}
 if(action==='edit'){const idValue=button.dataset.id;if(idValue)openEntry(idValue);return;}
 if(action==='delete'){const idValue=button.dataset.id;if(idValue)void deleteEntry(idValue).catch(e=>showNotice(e instanceof Error?e.message:'delete-failed'));return;}
 if(action==='open-budget'){openBudget();return;}
 if(action==='close-entry'){document.querySelector<HTMLDialogElement>('#entry-dialog')?.close();editingId=null;return;}
 if(action==='close-budget'){document.querySelector<HTMLDialogElement>('#budget-dialog')?.close();return;}
 if(action==='change-endpoint'){if(api){api=null;replica?.close();replica=null;model=null;sessionStorage.removeItem(SESSION_KEY);}endpoint='';localStorage.removeItem(ENDPOINT_KEY);loginStep='endpoint';renderConnect();return;}
 if(action==='back-email'){loginStep='email';renderConnect();return;}
 if(action==='logout'){void (async()=>{try{await api?.logout();}catch{}sessionStorage.removeItem(SESSION_KEY);api=null;replica?.close();replica=null;model=null;loginStep='email';renderConnect();})();return;}
});
root.addEventListener('change',event=>{
 const target=event.target as HTMLElement;if(target.id==='entry-kind')updateEntryFields();
});
root.addEventListener('submit',event=>{
 const form=event.target as HTMLFormElement;if(!form.matches('form[data-form]'))return;event.preventDefault();
 void (async()=>{
  try{
   const kind=form.dataset.form;
   if(kind==='endpoint'){
    const fd=new FormData(form);endpoint=String(fd.get('endpoint')||'').trim();new BudgetApi(endpoint);localStorage.setItem(ENDPOINT_KEY,endpoint);loginStep='email';renderConnect();return;
   }
   if(kind==='login'){
    const fd=new FormData(form);emailValue=String(fd.get('email')||'').trim();const client=new BudgetApi(endpoint);await client.requestLogin(emailValue);loginStep='code';showNotice('A one-time code has been sent if this email is the configured owner.');renderConnect();return;
   }
   if(kind==='code'){
    const fd=new FormData(form),client=new BudgetApi(endpoint),session=await client.consumeLogin(String(fd.get('code')||'').trim().toLowerCase());
    sessionStorage.setItem(SESSION_KEY,JSON.stringify({endpoint,token:session.session,expiresAt:session.expiresAt} satisfies SavedSession));
    await connectWithSession(session.session,session.expiresAt);return;
   }
   if(kind==='entry'){await saveEntry(form);return;}
   if(kind==='budget'){await saveBudget(form);return;}
  }catch(e){syncError=e instanceof ApiError?e.code:e instanceof Error?e.message:'request-failed';render();}
 })();
});
window.addEventListener('online',()=>{void syncNow();});
window.addEventListener('beforeunload',()=>{if(syncTimer!==undefined)window.clearInterval(syncTimer);});
void (async()=>{
 if(!endpoint){loginStep='endpoint';render();return;}
 loginStep='email';
 if(await restoreSession())return;
 render();
})();
