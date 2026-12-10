import type { Account, AccountKind, FinancialEvent, JournalLine, JournalRevision } from './contracts.js';
import { calendarDate, effectiveOn, type CalendarDate } from './date.js';
import { paise, type Paise } from './money.js';
import { identifier, integer, parseAccount, parseEvent, requireValid } from './validation.js';
export function accountIndex(input: readonly unknown[]): ReadonlyMap<string, Account> {
  const result = new Map<string,Account>();
  for (const value of input) { const account = parseAccount(value); requireValid(!result.has(account.id),'duplicate-account'); result.set(account.id,account); }
  return result;
}
const balanceKinds: readonly AccountKind[] = ['asset','liability','clearing'];
/** Every posting is generated from a validated event; caller supplies no journal lines. */
export function post(input: unknown, accounts: ReadonlyMap<string, Account>, historical = false): readonly JournalLine[] {
  const e = parseEvent(input);
  const account = (id: string, kinds: readonly AccountKind[]): Account => {
    const a = accounts.get(id); requireValid(a && a.id === id,'unknown-account');
    requireValid(historical || !a.archived,'archived-account'); requireValid(kinds.includes(a.kind),'wrong-account-kind'); return a;
  };
  const funding = (id: string) => { const a=account(id,balanceKinds); requireValid(a.kind !== 'liability' || a.purpose === 'card','not-card-account'); return a; };
  let debit: string, credit: string;
  switch(e.kind) {
    case 'expense': case 'refund': account(e.categoryAccount,['expense']); funding(e.fundingAccount); [debit,credit] = e.kind === 'expense' ? [e.categoryAccount,e.fundingAccount] : [e.fundingAccount,e.categoryAccount]; break;
    case 'income': account(e.categoryAccount,['income']); account(e.receivingAccount,['asset','clearing']); [debit,credit]=[e.receivingAccount,e.categoryAccount]; break;
    case 'transfer': { const from=account(e.sourceAccount,balanceKinds), to=account(e.destinationAccount,balanceKinds); requireValid(from.purpose !== 'card' && to.purpose !== 'card','use-card-event'); [debit,credit]=[to.id,from.id]; break; }
    case 'card-payment': { const card=account(e.cardAccount,['liability']); requireValid(card.purpose === 'card','not-card-account'); account(e.payingAccount,['asset','clearing']); [debit,credit]=[card.id,e.payingAccount]; break; }
    case 'reconciliation': { const d=account(e.debitAccount,[...balanceKinds,'equity']), c=account(e.creditAccount,[...balanceKinds,'equity']); requireValid((d.kind === 'equity') !== (c.kind === 'equity'),'reconciliation-needs-equity'); [debit,credit]=[d.id,c.id]; break; }
  }
  requireValid(debit !== credit,'same-account');
  return [{accountId:debit,side:'debit',amount:e.amount},{accountId:credit,side:'credit',amount:e.amount}];
}
export function assertBalanced(lines: readonly JournalLine[]): void {
  requireValid(lines.length >= 2,'missing-postings'); let net=BigInt(0);
  for (const line of lines) { identifier(line.accountId); integer(line.amount,1); requireValid(line.side === 'debit' || line.side === 'credit','invalid-side'); net += BigInt(line.amount)*(line.side === 'debit' ? BigInt(1) : -BigInt(1)); }
  requireValid(net === BigInt(0),'unbalanced-journal');
}
/** Select latest known revision BEFORE filtering effective dates; edits may move dates. */
export function activeAsOf(history: readonly JournalRevision[], asOf: CalendarDate, cutoff=Number.MAX_SAFE_INTEGER): readonly Extract<JournalRevision,{status:'active'}>[] {
  calendarDate(asOf); integer(cutoff,0);
  const latest=new Map<string,JournalRevision>(), sequences=new Set<number>();
  for (const r of [...history].sort((a,b)=>a.commitSeq-b.commitSeq)) {
    identifier(r.transactionId); integer(r.commitSeq,1); integer(r.revision,1);
    requireValid(!sequences.has(r.commitSeq),'duplicate-sequence'); sequences.add(r.commitSeq);
    if (r.commitSeq > cutoff) continue;
    const previous=latest.get(r.transactionId);
    requireValid(r.revision === (previous?.revision ?? 0)+1 && previous?.status !== 'deleted','invalid-revision-history');
    requireValid(r.status === 'active' || (r.status === 'deleted' && previous && r.lines.length === 0),'invalid-revision-status');
    if (r.status === 'active') { requireValid(r.event.id === r.transactionId,'transaction-id-mismatch'); parseEvent(r.event); assertBalanced(r.lines); }
    latest.set(r.transactionId,r);
  }
  return [...latest.values()].filter((r): r is Extract<JournalRevision,{status:'active'}> => r.status === 'active' && effectiveOn(r.event.date,asOf));
}
/** Signed debit-minus-credit balances. Absent account is unknown, not zero. */
export function project(history: readonly JournalRevision[], accounts: ReadonlyMap<string,Account>, asOf: CalendarDate, cutoff=Number.MAX_SAFE_INTEGER): ReadonlyMap<string,Paise> {
  const totals=new Map<string,bigint>();
  for (const r of activeAsOf(history,asOf,cutoff)) {
    const expected=post(r.event,accounts,true);
    requireValid(expected.length === r.lines.length && expected.every((l,i)=>{const actual=r.lines[i]; return actual && actual.accountId === l.accountId && actual.side === l.side && actual.amount === l.amount;}),'posting-mismatch');
    for(const l of r.lines) totals.set(l.accountId,(totals.get(l.accountId) ?? BigInt(0))+BigInt(l.amount)*(l.side === 'debit' ? BigInt(1) : -BigInt(1)));
  }
  return new Map([...totals].map(([id,value])=>{requireValid(value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= -BigInt(Number.MAX_SAFE_INTEGER),'balance-overflow'); return [id,paise(Number(value))];}));
}
