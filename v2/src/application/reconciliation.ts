import type { Account, FinancialEvent, JournalRevision } from '../domain/contracts.js';
import { calendarDate, type CalendarDate } from '../domain/date.js';
import { project, post } from '../domain/ledger.js';
import { paise, type Paise } from '../domain/money.js';
import { checkedPaise } from '../domain/reporting.js';
import { identifier, integer, requireValid } from '../domain/validation.js';
import { timestamp } from './commit-plan.js';
export interface BalanceObservation {readonly id:string;readonly accountId:string;readonly date:CalendarDate;readonly capturedAt:string;readonly coveredThroughSeq:number;readonly observed:Paise;}
/** Preview an observed signed balance against a specific complete ledger revision. Not a persisted snapshot. */
export function planReconciliation(history:readonly JournalRevision[],accounts:ReadonlyMap<string,Account>,observation:BalanceObservation,equityAccount:string,today:CalendarDate):{observation:BalanceObservation;prior:Paise|null;delta:Paise;event:FinancialEvent|null}{
  identifier(observation.id);identifier(observation.accountId);identifier(equityAccount);calendarDate(observation.date);calendarDate(today);timestamp(observation.capturedAt);paise(observation.observed);integer(observation.coveredThroughSeq,0);
  requireValid(observation.date<=today,'future-observation');
  const seqs=new Set(history.map(r=>integer(r.commitSeq,1)));requireValid(seqs.size===history.length&&history.every(r=>r.commitSeq<=history.length),'incomplete-history');requireValid(observation.coveredThroughSeq===history.length,'stale-observation');
  const a=accounts.get(observation.accountId),equity=accounts.get(equityAccount);requireValid(a&&(a.kind==='asset'||a.kind==='liability')&&!a.archived&&equity?.kind==='equity'&&!equity.archived,'invalid-reconciliation-account');
  requireValid(!history.some(r=>r.transactionId===observation.id),'observation-id-used');
  const prior=project(history,accounts,observation.date,observation.coveredThroughSeq).get(a.id)??null;
  // A confirmed observation anchors the account, even when no prior posting exists.
  const delta=checkedPaise(BigInt(observation.observed)-BigInt(prior??0));
  if(delta===0)return {observation,prior,delta,event:null};
  const event:FinancialEvent={id:observation.id,kind:'reconciliation',date:observation.date,amount:paise(Math.abs(delta)),debitAccount:delta>0?a.id:equity.id,creditAccount:delta>0?equity.id:a.id};post(event,accounts);
  return {observation,prior,delta,event};
}
/** Later corrections to covered history are visible, never silently re-anchored. */
export function observationVariance(history:readonly JournalRevision[],accounts:ReadonlyMap<string,Account>,observation:BalanceObservation,cutoff=Number.MAX_SAFE_INTEGER):Paise|null {
  const actual=project(history,accounts,observation.date,cutoff).get(observation.accountId);return actual===undefined?null:checkedPaise(BigInt(actual)-BigInt(paise(observation.observed)));
}
