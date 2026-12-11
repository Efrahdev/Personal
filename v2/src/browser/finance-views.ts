import type {ReplicaModel} from './financial-replica.js';
import type {FinancialEvent} from '../domain/contracts.js';
import {cycleContaining} from '../domain/reporting.js';
import {asOfFor,cachedProjection,periodFor,periods,visibleJournal,type Projection} from './finance-projection.js';
import {type CalendarDate} from '../domain/date.js';
import {cardConfig,reportingConfig} from '../domain/financial-config.js';

export const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const rupees=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2});
export const money=(v:number|null|undefined)=>v==null?'—':rupees.format(v/100);
const dates=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const months=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
export const dateLabel=(v:string)=>dates.format(new Date(v+'T00:00:00Z'));
export const monthLabel=(v:string)=>months.format(new Date(v+'-15T00:00:00Z'));
export const icon=(id:string)=>'<svg class="ic" aria-hidden="true"><use href="#'+id+'"/></svg>';
export const navs=[['transactions','Entries','i-entries'],['overview','Overview','i-home'],['wealth','Wealth','i-wealth'],['cards','Card bills','i-card'],['trend','Trend','i-trend'],['disc','Discretionary','i-spark'],['setup','Setup','i-sliders']] as const;
const viewId=(key:string)=>key==='transactions'?'entries':key;
export const nav=(view:string,more=false)=>navs.map(([k,s,i])=>'<a class="'+(more?'mtile':'nv'+(['transactions','overview'].includes(k)?'':' nv-2'))+'" href="#'+viewId(k)+'" data-view="'+k+'" '+(k===view?'aria-current="page"':'')+'><span class="nvi">'+icon(i)+'</span><span>'+s+'</span></a>').join('');
export const progress=(key:string,now:string)=>{const p=periodFor(key),num=(s:string)=>Date.parse(s+'T00:00:00Z')/86400000,days=num(p.end)-num(p.start)+1,day=Math.max(0,Math.min(days,num(now)-num(p.start)+1));return {days,day,f:day/days,label:now>p.end?'Cycle closed':day?'Day '+day+' of '+days:'Not started'};};
const row=(l:string,v:string,sub='')=>'<div class="fin-row"><span>'+esc(l)+(sub?'<small>'+esc(sub)+'</small>':'')+'</span><strong class="num">'+esc(v)+'</strong></div>';
const button=(act:string,label:string,id='')=>'<button type="button" class="btn sm" data-act="'+act+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
const jump=(k:string,label:string)=>'<button type="button" class="btn sm" data-view="'+k+'">'+esc(label)+'</button>';
const empty=(t:string)=>'<div class="card empty">'+esc(t)+'</div>';
const detail=(id:string,label:string,value:string,body:string,cl='')=>'<details class="ovx ovsec '+cl+'" data-fold="'+id+'"><summary class="ovsec-h"><span class="ovx-lbl">'+esc(label)+'</span><span class="ovsec-v num">'+esc(value)+'</span><span class="ovsec-cv">'+icon('i-down')+'</span></summary><div class="ovsec-b">'+body+'</div></details>';
export function overview(model:ReplicaModel,p:Projection,key:string,now:string,shown:boolean):string{
 if(p.kind!=='ready')return empty('No budget snapshot for '+monthLabel(key)+'. Unknown amounts are not zero.')+button('open-budget','Set category allocations');
 const r=p.report,w=r.wealth,b=r.budget,inc=r.totals.income,exp=r.totals.expenditure;
 const m=(v:number|null|undefined)=>!shown&&v!=null?'₹XXX':money(v),pct=(v:number)=>!shown?'•••':v.toFixed(1)+'%';
 const budget=b.unknownAllocations.length?null:b.knownAllocated,gap=budget==null?null:budget-exp;
 const dt=progress(key,now),width=budget?Math.min(100,Math.max(0,exp/budget*100)):0;
 const cell=(k:string,v:string,c='')=>'<button type="button" class="ovb-c fin-metric" data-act="explain" data-metric="'+esc(k)+'" title="'+esc(k.startsWith('Actual savings')?k+' = income less expenditure'+(k.endsWith('%')?', divided by income':''):k)+'" aria-label="'+esc(k+': '+v+'. How it is worked out')+'"><span class="ovb-cl">'+(k==='Actual savings'?'Savings':k==='Actual savings %'?'Savings %':k)+'</span><span class="ovb-cv num '+c+'">'+v+'</span></button>';
 const kpis='<section class="card ovb" aria-label="Budget summary"><div class="ovb-top"><span class="ovb-eye">'+monthLabel(key)+'</span><span class="ovb-day">'+dt.label+'</span></div><div class="ovb-meter"><i class="'+(gap!=null&&gap<0?'bad':'good')+'" style="width:'+width+'%"></i><b class="pace" style="left:'+dt.f*100+'%"></b></div><div class="ovb-grid">'+cell('Budget',m(budget))+cell('Spent',m(exp))+cell(gap!=null&&gap<0?'Over':'Left',m(gap==null?null:Math.abs(gap)),gap!=null&&gap<0?'neg':'')+cell('Income',m(inc))+cell('Actual savings',m(r.totals.savings),r.totals.savings<0?'neg':'pos')+cell('Actual savings %',inc>0?pct(100*r.totals.savings/inc):'—')+'</div></section>';
 const fig=(k:string,v:string,sub='')=>'<span class="ovw-f"><span class="ovw-fl">'+k+'</span><b class="num">'+v+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span>';
 const hero='<div class="ovw"><a class="ovw-hit" href="#wealth" data-view="wealth" aria-label="Open Wealth"></a><span class="ovw-ic">'+icon('i-wealth')+'</span><span class="ovw-m"><span class="ovw-l">Net worth</span><b class="ovw-v num">'+m(w.ownerNetWorth)+'</b></span><span class="ovw-acts"><button type="button" class="ovw-eye" data-act="money-eye" aria-label="'+(shown?'Hide amounts':'Show amounts')+'" aria-pressed="'+shown+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="3"/>'+(shown?'':'<path d="m3 3 18 18"/>')+'</svg></button><span class="ovw-go">'+icon('i-right')+'</span></span><span class="ovw-figs">'+fig('Liquid money',m(w.availableLiquid),'After bills and budget')+fig('Liabilities',m(w.complete?w.netLiabilities:null))+fig('Gross assets',m(w.complete?w.liquidAssets+w.nonLiquidAssets:null))+'</span></div>';
 const tiles=b.rows.filter(a=>a.allocated!==0||a.spent).map(a=>{
  const n=model.accounts.get(a.accountId)?.name??a.accountId,cap=a.allocated,ratio=cap?Math.max(0,Math.min(100,a.spent/cap*100)):0;
  const fast=cap!=null&&cap>0&&dt.f>0&&dt.f<1&&a.group!=='Fixed'&&a.group!=='Sinking'&&a.spent>cap*Math.min(1,Math.max(dt.f,3/dt.days)+.05)+50;
  const status=cap===null?['none','Allocation unknown']:a.unplanned||!cap?[a.spent>0?'pur':'none',a.spent>0?'Outside the plan':'No budget']:a.spent>cap+50?['bad','Over budget']:fast?['warn','Running fast']:['good','On track'];
  return '<button type="button" class="htile fin-metric" data-act="explain" data-metric="cat:'+esc(a.accountId)+'"><div class="hn"><span class="eav">'+icon('c-'+(/grocer/i.test(n)?'cart':/transpor/i.test(n)?'bus':/housing/i.test(n)?'home':'tag'))+'</span><span>'+esc(n)+'</span></div><div class="ha num fit">'+m(a.spent)+'</div><div class="hb"><i class="'+status[0]+'" style="width:'+ratio+'%"></i></div><div class="hs '+status[0]+'"><i class="sd '+status[0]+'"></i>'+status[1]+' · '+m(a.remaining)+' left</div></button>';
 }).join('');
 const cardsKnown=p.cardReports.every(c=>!!c.report),cardsDue=cardsKnown?p.cardReports.reduce((s,c)=>s+c.report!.dueNow,0):null;
 return kpis+hero+'<div class="wx ov-wx">'+detail('spend','Spending',b.rows.length+' categories','<div class="hgrid">'+tiles+'</div>'+button('open-budget','Edit budget'),'ovx-spend')+
 detail('net','Net position',m(w.availableLiquid),row('Liquid assets',m(w.complete?w.liquidAssets:null))+row('Less net liabilities',m(w.complete?w.netLiabilities:null))+row('Less unspent category reserves',m(b.remaining))+row('Available liquid money',m(w.availableLiquid)),'ovx-net')+
 detail('left','Left to spend',m(b.remaining),b.rows.map(a=>row(model.accounts.get(a.accountId)?.name??a.accountId,m(a.remaining))).join(''),'ovx-left')+
 detail('cards','Credit cards',m(cardsDue),p.cardReports.map(c=>row(c.account.name,m(c.report?.dueNow),c.report?'Billed outstanding':'Statement coverage unknown')).join('')+jump('cards','View card bills'),'ovx-card')+
 detail('bank','Liquid accounts',m(w.complete?w.liquidAssets:null),r.balances.size?[...model.accounts.values()].filter(a=>a.kind==='asset'&&p.config.policies.some(pol=>pol.accountId===a.id&&pol.liquid&&pol.counted)).map(a=>row(a.name,m(w.unknownAccounts.includes(a.id)?null:r.balances.get(a.id)??0))).join('')+jump('wealth','View wealth'):empty('No balances yet.'),'ovx-bank')+'</div>';
}

export function wealth(model:ReplicaModel,p:Projection):string{
 if(p.kind!=='ready')return empty('A cycle budget is needed to calculate budget-adjusted wealth.');
 const w=p.report.wealth,fig=(l:string,v:number|null,sub:string)=>'<div class="wx-chip"><span>'+l+'</span><b>'+money(v)+'</b><small>'+esc(sub)+'</small></div>';
 const groups=(['asset','liability'] as const).map(kind=>{
  const ac=[...model.accounts.values()].filter(a=>a.kind===kind);
  return detail(kind,kind==='asset'?'Assets':'Liabilities',ac.length+' accounts',ac.map(a=>row(a.name,w.unknownAccounts.includes(a.id)?'Balance unknown':money(p.report.balances.get(a.id)??0),a.purpose==='card'?'Credit card':kind)+button('record-balance','Record balance',a.id)).join(''),'ovx-bank');
 });
 return '<div class="wx"><section class="wx-hero"><div class="wx-top"><span class="wx-lbl">Net worth</span></div><strong class="wx-nw fit">'+money(w.ownerNetWorth)+'</strong><div class="wx-sub">Liquid money + non-liquid assets</div><div class="wx-chips">'+fig('Liquid money',w.availableLiquid,'After liabilities and this cycle’s budget')+fig('Liabilities',w.complete?-w.netLiabilities:null,'Loans, cards, money owed')+fig('Gross assets',w.complete?w.liquidAssets+w.nonLiquidAssets:null,'Before liabilities')+'</div></section>'+detail('wealth-sum','What counts',w.complete?'Complete':'Incomplete',row('Conventional net worth',money(w.conventionalNetWorth))+row('Less remaining budget',money(p.report.budget.remaining))+row('Owner-defined net worth',money(w.ownerNetWorth)),'ovx-net')+groups.join('')+(w.unknownAccounts.length?empty('Opening balances or policies are missing; incomplete totals are not shown.'):'')+'</div>';
}
export function cardBills(model:ReplicaModel,p:Projection):string{
 const good=p.cardReports.every(c=>c.report),sum=(f:'owed'|'dueNow'|'upcoming')=>good?p.cardReports.reduce((s,c)=>s+c.report![f],0):null;
 const unpaid=p.cardReports.flatMap(c=>(c.report?.statements??[]).filter(s=>s.closed&&s.outstanding>0).map(s=>({s,c}))).sort((a,b)=>a.s.dueDate.localeCompare(b.s.dueDate));const nx=unpaid[0];
 const shown=visibleJournal(model).filter(r=>r.event.date<=p.asOf);
 const k=(a:string,v:string)=>'<div class="cbh-k"><span class="cbh-l">'+a+'</span><b class="num">'+v+'</b></div>';
 return '<section class="cbh tone-'+(nx?.s.status==='overdue'?'bad':'good')+'"><div class="cbh-top"><div><span class="cbh-l">Total owed on cards</span><span class="cbh-v num">'+money(sum('owed'))+'</span><span class="cbh-s">'+p.cardReports.length+' card accounts</span></div><div class="cbh-due"><span class="cbh-l">Pay next</span><b class="num">'+(!good?'Unknown':nx?money(nx.s.outstanding):'Nothing due')+'</b><span>'+(nx?esc(nx.c.account.name)+' · '+dateLabel(nx.s.dueDate):'')+'</span></div></div><div class="cbh-grid">'+k('Billed, to pay',money(sum('dueNow')))+k('Upcoming statements',money(sum('upcoming')))+k('Bills left to pay',good?String(unpaid.length):'—')+'</div></section>'+
 p.cardReports.map(c=>{
  const cfg=cardConfig(model.configuration,c.account.id,model.cut.configSeq);
  const manage=button('manage-card-window','Add statement window',c.account.id);
  if(!c.report)return '<section class="card"><h2>'+esc(c.account.name)+'</h2><p>Statement coverage unavailable. Amounts are unknown, not zero.</p>'+manage+'</section>';
  return '<section class="card"><div class="sec-h"><h2>'+esc(c.account.name)+'</h2>'+manage+'</div>'+c.report.statements.slice().reverse().map(s=>{
   const lines=shown.filter(r=>{const e=r.event;if(e.kind==='expense'||e.kind==='refund')return e.fundingAccount===c.account.id&&e.date>=s.start&&e.date<=s.statementDate;
   return e.kind==='reconciliation'&&cfg.assignments.some(a=>a.transactionId===e.id&&a.statementId===s.id);});
   return '<details class="fin-statement"><summary><span>'+dateLabel(s.statementDate)+' · '+esc(s.status.replace(/-/g,' '))+'</span><b>'+money(s.outstanding)+'</b></summary>'+row('Pay by',dateLabel(s.dueDate))+row('Billed',money(s.billed))+row('Paid or credited',money(s.paid))+lines.map(r=>{const e=r.event;return row(e.note||('categoryAccount' in e?model.accounts.get(e.categoryAccount)?.name:e.kind)||e.kind,money(e.kind==='refund'?-e.amount:e.kind==='reconciliation'&&e.debitAccount===c.account.id?-e.amount:e.amount),dateLabel(e.date));}).join('')+'<button class="btn sm" data-act="manage-card-window" data-id="'+esc(c.account.id)+'" data-window="'+esc(s.id)+'">Edit due date</button></details>';
  }).join('')+(c.report.credit?row('Unapplied credit',money(c.report.credit)):'')+'</section>';
 }).join('')+empty('Card purchases count once on their spending date. Paying a statement moves money; it is not another expense.');
}
export function trend(model:ReplicaModel,now:CalendarDate,sel:string,range:number):string{
 const keys=periods(model,now).filter(k=>k<=sel&&k<=cycleContaining(now).id);
 const configs=keys.slice(0,range).reverse().map(k=>({k,p:cachedProjection(model,asOfFor(k,now),false)}));
 const catIds=new Set<string>();for(const {p} of configs)if(p.kind==='ready')for(const a of p.report.budget.rows)if(a.allocated||a.spent)catIds.add(a.accountId);
 const heat='<section class="card"><div class="sec-h"><h2>Categories month by month</h2></div><div class="fin-heat"><table><thead><tr><th>Category</th>'+configs.map(({k})=>'<th>'+monthLabel(k)+'</th>').join('')+'</tr></thead><tbody>'+[...catIds].map(id=>'<tr><th scope="row">'+esc(model.accounts.get(id)?.name??id)+'</th>'+configs.map(({p})=>{const a=p.kind==='ready'?p.report.budget.rows.find(a=>a.accountId===id):null;return '<td class="'+(a&&a.allocated!=null&&a.spent>a.allocated?'neg':'')+'">'+(a?money(a.spent):'—')+'</td>';}).join('')+'</tr>').join('')+'</tbody></table></div></section>';
 const vals=configs.flatMap(({p})=>p.kind==='ready'?[p.report.totals.expenditure,p.report.totals.income]:[]),scale=Math.max(1,...vals);
 return '<div class="seg">'+[3,6,12].map(i=>'<button class="segb" data-act="trend-range" data-n="'+i+'" aria-pressed="'+(i===range)+'">'+i+' cycles</button>').join('')+'</div><section class="card"><div class="sec-h"><h2>Income and spending</h2><span class="hint">Configured cycles · ₹</span></div><div class="fin-chart">'+configs.map(({k,p})=>p.kind!=='ready'?row(monthLabel(k),'No budget snapshot'):'<div class="fin-series"><b>'+monthLabel(k)+'</b>'+(['income','expenditure'] as const).map(metric=>'<div><small>'+metric+'</small><span><i class="'+metric+'" style="width:'+Math.min(100,Math.max(0,100*p.report.totals[metric]/scale))+'%"></i></span><strong>'+money(p.report.totals[metric])+'</strong></div>').join('')+'</div>').join('')+'</div></section><section class="card"><div class="sec-h"><h2>Actual savings by cycle</h2></div>'+configs.map(({k,p})=>row(monthLabel(k),p.kind==='ready'?money(p.report.totals.savings) :'—')).join('')+'</section>'+heat;
}
export function discretionary(model:ReplicaModel,now:CalendarDate,sel:string,all:boolean):string{
 const cats=new Map<string,Set<string>>();let unknown=0;
 const rows=visibleJournal(model).filter(r=>{const e=r.event;if(e.kind!=='expense'&&e.kind!=='refund'||e.date>now)return false;const k=cycleContaining(e.date).id;if(!all&&k!==sel)return false;
 let ids=cats.get(k);if(!ids){const b=reportingConfig(model.configuration,e.date,model.cut.configSeq).budget;ids=new Set(b?.allocations.filter(a=>a.group==='Discretionary').map(a=>a.accountId)??[]);cats.set(k,ids);if(!b)unknown++;}return ids.has(e.categoryAccount);});
 let paid=0,back=0;for(const r of rows){if(r.event.kind==='refund')back+=r.event.amount;else paid+=r.event.amount;}
 return '<div class="seg"><button class="segb" data-act="disc-range" data-n="all" aria-pressed="'+all+'">All time</button><button class="segb" data-act="disc-range" data-n="cycle" aria-pressed="'+!all+'">'+monthLabel(sel)+'</button></div><section class="card"><div class="sec-h"><h2>Discretionary spending</h2></div>'+row('Paid',money(paid))+row('Received back',money(back))+row('Net spent',money(paid-back))+'</section><section class="card dlist"><div class="dhead"><span>Date</span><span>Description</span><span>Amount</span></div>'+rows.map(r=>{const e=r.event as Extract<FinancialEvent,{kind:'expense'|'refund'}>;return '<div class="drow"><span class="dd">'+dateLabel(e.date)+'</span><span class="ddesc"><b>'+esc(e.note||model.accounts.get(e.categoryAccount)?.name)+'</b><small>'+esc(model.accounts.get(e.fundingAccount)?.name)+'</small></span><strong class="damt num">'+money(e.kind==='refund'?-e.amount:e.amount)+'</strong></div>';}).join('')+(rows.length?'':empty('No discretionary spending in the selected range.'))+'</section>'+(unknown?empty('Some cycles lack a historical category allocation and were excluded. Missing categories were not inferred.'):'');
}

// Trace a displayed value back to the same projection and revision cut; no secondary financial store.
export function explain(model:ReplicaModel,p:Projection,metric:string,allowMoney:boolean):string{
 if(p.kind!=='ready')return empty('There is no budget snapshot for this reporting date.');
 const m=(n:number|null|undefined)=>!allowMoney&&n!=null?'₹XXX':money(n),r=p.report,b=r.budget,w=r.wealth;
 let title=metric,text='',items='';
 if(metric.startsWith('cat:')){
  const id=metric.slice(4),cat=b.rows.find(a=>a.accountId===id);if(!cat)return empty('Category unavailable.');
  title=model.accounts.get(id)?.name??id;text='Refunds reduce spending in the original category. Overspending here does not consume another category’s reserve.';
  items=row('Allocation',m(cat.allocated))+row('Net spending',m(cat.spent))+row('Remaining in this category',m(cat.remaining));
 }else if(metric==='Spent'||metric==='Income'){
  const income=metric==='Income';text=income?'Only posted income in this cycle. Transfers, refunds and balance checks are excluded.':'Cycle expenses less refunds. Card purchases count on the purchase date; repayments and transfers do not count again.';
  if(income){const map=new Map<string,bigint>();for(const {event:e} of p.transactions)if(e.kind==='income'&&e.date>=p.config.budget!.period.start&&e.date<=p.asOf)map.set(e.categoryAccount,(map.get(e.categoryAccount)??0n)+BigInt(e.amount));items=[...map].map(([id,v])=>row(model.accounts.get(id)?.name??id,m(Number(v)))).join('');}
  else items=b.rows.map(a=>row(model.accounts.get(a.accountId)?.name??a.accountId,m(a.spent))).join('');
 }else if(metric==='Actual savings'||metric==='Actual savings %'){
  text='Actual savings = income received − expenditure incurred. The percentage divides actual savings by positive income. This differs from the old app’s budget-reserved Saved figure.';
  items=row('Income',m(r.totals.income))+row('Less expenditure',m(r.totals.expenditure))+row('Actual savings',m(r.totals.savings));
 }else if(metric==='Wealth'){
  text='Conventional net worth is counted assets less net liabilities. Owner-defined net worth also reserves each category’s unspent budget. Missing opening balances or allocations are never assumed to be zero.';
  items=row('Conventional net worth',m(w.conventionalNetWorth))+row('Less unspent reserves',m(b.remaining))+row('Owner-defined net worth',m(w.ownerNetWorth));
 }else{
  text=metric==='Budget'?'The cycle’s versioned category allocations. A missing allocation makes the total unknown.':'The overall plan less net expenditure. This signed difference is not the same as individually protected category reserves.';
  items=b.rows.map(a=>row(model.accounts.get(a.accountId)?.name??a.accountId,m(a.allocated))).join('')+row('Known allocated',m(b.knownAllocated))+row('Net expenditure',m(r.totals.expenditure));
 }
 return '<h2>'+esc(title)+'</h2><p>'+esc(text)+'</p>'+items+'<p class="hint">Effective as of '+dateLabel(p.asOf)+' · journal '+model.cut.journalSeq+' · configuration '+model.cut.configSeq+'</p>';
}
