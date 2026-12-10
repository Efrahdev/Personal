import type { Account, JournalRevision } from './contracts.js';
import { calendarDate, type CalendarDate } from './date.js';
import { activeAsOf, post } from './ledger.js';
import { paise, type Paise } from './money.js';
import { identifier, integer, requireValid } from './validation.js';

const max=BigInt(Number.MAX_SAFE_INTEGER);
export function checkedPaise(value:bigint):Paise {
  requireValid(value>=-max && value<=max,'report-overflow');return paise(Number(value));
}
function accumulate(map:Map<string,bigint>,id:string,n:bigint):void {map.set(id,(map.get(id)??BigInt(0))+n);}
function narrow(map:ReadonlyMap<string,bigint>):ReadonlyMap<string,Paise>{return new Map([...map].map(([id,v])=>[id,checkedPaise(v)]));}
export interface BudgetPeriod { readonly id:string;readonly start:CalendarDate;readonly end:CalendarDate; }
const date=(y:number,m:number,d:number)=>calendarDate(`${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`);
function shiftMonth(y:number,m:number,delta:number):[number,number]{const n=y*12+m-1+delta;return [Math.floor(n/12),n%12+1];}
/** Legacy convention: the cycle is named for the month in which it ends. Persist boundaries for history. */
export function cycleContaining(asOf:CalendarDate,startDay=25):BudgetPeriod {
  calendarDate(asOf);integer(startDay,1);requireValid(startDay<=28,'invalid-cycle-day');
  const y=Number(asOf.slice(0,4)),m=Number(asOf.slice(5,7)),d=Number(asOf.slice(8,10));
  const [ey,em]=shiftMonth(y,m,startDay>1&&d>=startDay?1:0);
  const [sy,sm]=shiftMonth(ey,em,startDay===1?0:-1);
  const endDay=startDay===1?[31,ey%4===0&&(ey%100!==0||ey%400===0)?29:28,31,30,31,30,31,31,30,31,30,31][em-1]!:startDay-1;
  return {id:`${String(ey).padStart(4,'0')}-${String(em).padStart(2,'0')}`,start:date(sy,sm,startDay),end:date(ey,em,endDay)};
}
export type ExpenseGroup='Fixed'|'Variable'|'Discretionary'|'Sinking';
export interface Allocation {readonly accountId:string;readonly group:ExpenseGroup;readonly unplanned:boolean;readonly amount:Paise|null;}
export interface AllocationSnapshot {readonly period:BudgetPeriod;readonly allocations:readonly Allocation[];}
export interface WealthPolicy {readonly accountId:string;readonly counted:boolean;readonly liquid:boolean;readonly knownFrom:CalendarDate|null;}
/** One validated ledger selection feeds all projections. No separate running balance. */
export function reportFinance(history:readonly JournalRevision[],accounts:ReadonlyMap<string,Account>,asOf:CalendarDate,budget:AllocationSnapshot,policies:readonly WealthPolicy[],cutoff=Number.MAX_SAFE_INTEGER){
  calendarDate(asOf);integer(cutoff,0);const period=budget.period;identifier(period.id);calendarDate(period.start);calendarDate(period.end);
  requireValid(period.start<=asOf&&asOf<=period.end,'as-of-outside-budget-period');
  const expense=new Map<string,bigint>(),income=new Map<string,bigint>(),balances=new Map<string,bigint>();let transfers=BigInt(0);
  for(const r of activeAsOf(history,asOf,cutoff)){
    const expected=post(r.event,accounts,true);requireValid(expected.length===r.lines.length&&expected.every((l,i)=>{const a=r.lines[i];return a&&a.accountId===l.accountId&&a.side===l.side&&a.amount===l.amount;}),'posting-mismatch');
    for(const l of r.lines)accumulate(balances,l.accountId,BigInt(l.amount)*(l.side==='debit'?BigInt(1):-BigInt(1)));
    const e=r.event;if(e.date<period.start)continue;
    const amount=BigInt(e.amount);
    switch(e.kind){case 'expense':accumulate(expense,e.categoryAccount,amount);break;case 'refund':accumulate(expense,e.categoryAccount,-amount);break;case 'income':accumulate(income,e.categoryAccount,amount);break;case 'transfer':case 'card-payment':transfers+=amount;break;case 'reconciliation':break;}
  }
  const allocations=new Map<string,Allocation>();
  for(const a of budget.allocations){identifier(a.accountId);requireValid(accounts.get(a.accountId)?.kind==='expense'&&!allocations.has(a.accountId),'invalid-allocation-account');requireValid(['Fixed','Variable','Discretionary','Sinking'].includes(a.group)&&typeof a.unplanned==='boolean','invalid-allocation');if(a.amount!==null)integer(a.amount,0);requireValid(!a.unplanned||a.amount===0,'unplanned-budget-must-be-zero');allocations.set(a.accountId,a);}
  const rows=[],unknownAllocations:string[]=[],groups=new Map<string,bigint>([['Fixed',BigInt(0)],['Variable',BigInt(0)],['Discretionary',BigInt(0)],['Sinking',BigInt(0)],['Unclassified',BigInt(0)]]);
  let spent=BigInt(0),earned=BigInt(0),knownAllocated=BigInt(0),knownRemaining=BigInt(0);
  // Archived categories with historical spending still participate. Missing historical allocation is not inferred.
  for(const id of new Set([...accounts.values()].filter(a=>a.kind==='expense'&&!a.archived).map(a=>a.id).concat([...allocations.keys()],[...expense.keys()]))){
    const a=allocations.get(id),net=expense.get(id)??BigInt(0);spent+=net;accumulate(groups,a?.group??'Unclassified',net);
    const allocation=a?.amount??null;let remaining:bigint|null=null;
    if(allocation===null)unknownAllocations.push(id);else{const cap=BigInt(allocation);knownAllocated+=cap;remaining=cap>BigInt(0)&&cap-net>BigInt(0)?cap-net:BigInt(0);knownRemaining+=remaining;}
    rows.push({accountId:id,group:a?.group??'Unclassified',unplanned:a?.unplanned??null,allocated:allocation,spent:checkedPaise(net),remaining:remaining===null?null:checkedPaise(remaining)});
  }
  for(const v of income.values())earned+=v;
  const budgetComplete=unknownAllocations.length===0;
  const totals={income:checkedPaise(earned),expenditure:checkedPaise(spent),savings:checkedPaise(earned-spent),transferVolume:checkedPaise(transfers)};
  const budgetResult={period,rows,groups:narrow(groups),incomeByCategory:narrow(income),knownAllocated:checkedPaise(knownAllocated),knownRemaining:checkedPaise(knownRemaining),remaining:budgetComplete?checkedPaise(knownRemaining):null,unknownAllocations};
  const wealth=wealthFromBalances(accounts,balances,asOf,policies,budgetComplete?knownRemaining:null);
  return {asOf,cutoff,totals,budget:budgetResult,balances:narrow(balances),wealth};
}
function wealthFromBalances(accounts:ReadonlyMap<string,Account>,balances:ReadonlyMap<string,bigint>,asOf:CalendarDate,policies:readonly WealthPolicy[],reserved:bigint|null){
  const policy=new Map<string,WealthPolicy>();
  for(const p of policies){const a=accounts.get(identifier(p.accountId));requireValid(a&&(a.kind==='asset'||a.kind==='liability')&&!policy.has(p.accountId)&&typeof p.counted==='boolean'&&typeof p.liquid==='boolean','invalid-wealth-policy');if(p.knownFrom!==null)calendarDate(p.knownFrom);policy.set(p.accountId,p);}
  const unknownAccounts:string[]=[],unresolvedClearing:string[]=[];let liquidAssets=BigInt(0),nonLiquidAssets=BigInt(0),liabilities=BigInt(0),cardCredit=BigInt(0);
  for(const a of accounts.values()){
    const value=balances.get(a.id)??BigInt(0);if(a.kind==='clearing'){if(value!==BigInt(0))unresolvedClearing.push(a.id);continue;}if(a.kind!=='asset'&&a.kind!=='liability')continue;
    const p=policy.get(a.id);if(p?.counted===false)continue;
    if(!p||p.knownFrom===null||p.knownFrom>asOf){unknownAccounts.push(a.id);continue;}
    if(value<BigInt(0))liabilities-=value;else if(a.purpose==='card')cardCredit+=value;else if(p.liquid)liquidAssets+=value;else nonLiquidAssets+=value;
  }
  const netDebt=liabilities-cardCredit,knownNetWorth=liquidAssets+nonLiquidAssets-netDebt,complete=unknownAccounts.length===0&&unresolvedClearing.length===0;
  const available=complete&&reserved!==null?liquidAssets-netDebt-reserved:null;
  return {liquidAssets:checkedPaise(liquidAssets),nonLiquidAssets:checkedPaise(nonLiquidAssets),grossLiabilities:checkedPaise(liabilities),cardCredit:checkedPaise(cardCredit),netLiabilities:checkedPaise(netDebt),knownNetWorthBeforeBudget:checkedPaise(knownNetWorth),conventionalNetWorth:complete?checkedPaise(knownNetWorth):null,availableLiquid:available===null?null:checkedPaise(available),ownerNetWorth:available===null?null:checkedPaise(available+nonLiquidAssets),unknownAccounts,unresolvedClearing,complete:complete&&reserved!==null};
}
