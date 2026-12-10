import type { Account, JournalRevision } from './contracts.js';
import { calendarDate, type CalendarDate } from './date.js';
import { activeAsOf, post } from './ledger.js';
import { checkedPaise } from './reporting.js';
import { identifier, integer, requireValid } from './validation.js';

export type DueRule={readonly kind:'day-of-month';readonly day:number}|{readonly kind:'days-after';readonly days:number};
export interface StatementWindow {readonly id:string;readonly start:CalendarDate;readonly statementDate:CalendarDate;readonly dueDate:CalendarDate;readonly ruleVersion:number;}
function monthDate(y:number,m:number,day:number):CalendarDate {
  const n=y*12+m-1,year=Math.floor(n/12),month=n%12+1;
  const leap=year%4===0&&(year%100!==0||year%400===0),last=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1]!;
  return calendarDate(`${String(year).padStart(4,'0')}-${String(month).padStart(2,'0')}-${String(Math.min(day,last)).padStart(2,'0')}`);
}
function dayParts(date:CalendarDate):[number,number,number]{calendarDate(date);return [Number(date.slice(0,4)),Number(date.slice(5,7)),Number(date.slice(8,10))];}
function addDays(date:CalendarDate,days:number):CalendarDate {const [y,m,d]=dayParts(date),t=new Date(0);t.setUTCFullYear(y,m-1,d);t.setUTCDate(t.getUTCDate()+days);return calendarDate(t.toISOString().slice(0,10));}
export function statementDateFor(date:CalendarDate,day:number):CalendarDate {
  integer(day,1);requireValid(day<=31,'invalid-statement-day');const [y,m]=dayParts(date),candidate=monthDate(y,m,day);return candidate>=date?candidate:monthDate(y,m+1,day);
}
export function paymentDue(statement:CalendarDate,rule:DueRule):CalendarDate {
  const [y,m]=dayParts(statement);if(rule.kind==='days-after'){integer(rule.days,1);requireValid(rule.days<=366,'invalid-due-offset');return addDays(statement,rule.days);}
  requireValid(rule.kind==='day-of-month','invalid-due-rule');integer(rule.day,1);requireValid(rule.day<=31,'invalid-due-day');const candidate=monthDate(y,m,rule.day);return candidate>statement?candidate:monthDate(y,m+1,rule.day);
}
/** Generate a window for a constant rule; persist it before changing card rules. */
export function statementWindow(date:CalendarDate,day:number,due:DueRule,ruleVersion:number):StatementWindow {
  integer(ruleVersion,1);const statementDate=statementDateFor(date,day),[y,m]=dayParts(statementDate);
  return {id:statementDate,start:addDays(monthDate(y,m-1,day),1),statementDate,dueDate:paymentDue(statementDate,due),ruleVersion};
}
/** Explicit assignment is required for every card reconciliation (opening or issuer adjustment).
 * Amounts are always derived from the ledger; never supplied independently. */
export interface StatementAssignment {readonly transactionId:string;readonly statementId:string;}
interface Movement {date:CalendarDate;amount:bigint;statementId:string|null;adjustment:boolean;}
function allocate(windows:readonly StatementWindow[],movements:readonly Movement[],date:CalendarDate){
  const billed=new Map<string,bigint>();let pool=BigInt(0);
  for(const m of movements)if(m.date<=date){if(m.statementId===null)pool-=m.amount;else billed.set(m.statementId,(billed.get(m.statementId)??BigInt(0))+m.amount);}
  for(const amount of billed.values())if(amount<BigInt(0))pool-=amount;
  const rows=windows.map(w=>{const amount=billed.get(w.id)??BigInt(0),paid=amount>BigInt(0)?(pool<amount?pool:amount):BigInt(0);pool-=paid;return {window:w,billed:amount,paid,left:amount>BigInt(0)?amount-paid:BigInt(0)};});
  return {rows,credit:pool};
}
/** Current or historical position from explicit versioned windows and canonical journal. */
export function cardReport(history:readonly JournalRevision[],accounts:ReadonlyMap<string,Account>,cardId:string,windows:readonly StatementWindow[],assignments:readonly StatementAssignment[],asOf:CalendarDate,cutoff=Number.MAX_SAFE_INTEGER){
  calendarDate(asOf);integer(cutoff,0);const card=accounts.get(identifier(cardId));requireValid(card?.kind==='liability'&&card.purpose==='card','not-card-account');
  const ordered=[...windows].sort((a,b)=>a.statementDate.localeCompare(b.statementDate)),byId=new Map<string,StatementWindow>();let previous:StatementWindow|undefined;
  for(const w of ordered){identifier(w.id);calendarDate(w.start);calendarDate(w.statementDate);calendarDate(w.dueDate);integer(w.ruleVersion,1);requireValid(!byId.has(w.id)&&w.start<=w.statementDate&&w.dueDate>w.statementDate&&(!previous||w.start===addDays(previous.statementDate,1)),'invalid-statement-windows');byId.set(w.id,w);previous=w;}
  const assigned=new Map<string,string>();for(const a of assignments){identifier(a.transactionId);requireValid(byId.has(a.statementId)&&!assigned.has(a.transactionId),'invalid-statement-assignment');assigned.set(a.transactionId,a.statementId);}
  const movements:Movement[]=[];let debt=BigInt(0);
  for(const r of activeAsOf(history,asOf,cutoff)){
    const expected=post(r.event,accounts,true);requireValid(expected.length===r.lines.length&&expected.every((l,i)=>{const a=r.lines[i];return a&&a.accountId===l.accountId&&a.side===l.side&&a.amount===l.amount;}),'posting-mismatch');
    const line=r.lines.find(l=>l.accountId===cardId);if(!line)continue;
    const amount=BigInt(line.amount)*(line.side==='credit'?BigInt(1):-BigInt(1));debt+=amount;
    const e=r.event;let statementId:string|null=null,adjustment=false;
    if(e.kind==='card-payment'){requireValid(amount<BigInt(0)&&!assigned.has(e.id),'invalid-card-payment');}
    else if(e.kind==='expense'||e.kind==='refund'){
      requireValid(!assigned.has(e.id),'unexpected-statement-assignment');const w=ordered.find(w=>w.start<=e.date&&e.date<=w.statementDate);requireValid(w,'missing-statement-window');statementId=w.id;
    }else if(e.kind==='reconciliation'){const id=assigned.get(e.id);requireValid(id&&byId.has(id),'unassigned-card-adjustment');statementId=id;adjustment=true;}
    else requireValid(false,'unsupported-card-movement');
    movements.push({date:e.date,amount,statementId,adjustment});
  }
  const current=allocate(ordered,movements,asOf);let dueNow=BigInt(0),upcoming=BigInt(0);
  const rows=current.rows.filter(r=>r.window.start<=asOf||r.billed!==BigInt(0)).map(r=>{
    const w=r.window,closed=w.statementDate<asOf;if(closed)dueNow+=r.left;else upcoming+=r.left;
    let onTime:boolean|null=null;
    if(closed&&r.billed>BigInt(0)&&r.left===BigInt(0)){
      const deadline=w.dueDate<asOf?w.dueDate:asOf;
      // A later issuer/opening correction can change the historical billed amount;
      // without issuer history we cannot honestly classify its timeliness.
      const lateAdjustment=movements.some(m=>m.adjustment&&m.date>deadline&&m.statementId!==null&&byId.get(m.statementId)!.statementDate<=w.statementDate);
      if(!lateAdjustment){const then=allocate(ordered,movements,deadline).rows.find(x=>x.window.id===w.id)!;onTime=then.left===BigInt(0)&&then.billed===r.billed;}
    }
    const status=!closed?'upcoming':r.billed<=BigInt(0)?'nothing-to-pay':r.left===BigInt(0)?(onTime===null?'paid-timing-unknown':onTime?'paid':'paid-late'):w.dueDate<asOf?'overdue':w.dueDate===asOf?'due-today':'outstanding';
    return {...w,billed:checkedPaise(r.billed),paid:checkedPaise(r.paid),outstanding:checkedPaise(r.left),closed,onTime,status};
  });
  requireValid(dueNow+upcoming-current.credit===debt,'card-ledger-mismatch');
  return {cardId,asOf,cutoff,statements:rows,dueNow:checkedPaise(dueNow),upcoming:checkedPaise(upcoming),credit:checkedPaise(current.credit),owed:checkedPaise(debt)};
}
