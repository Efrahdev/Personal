import { calendarDate } from './date.js';
import { paise } from './money.js';
import type { Account, AccountKind, FinancialEvent } from './contracts.js';
export class ValidationError extends Error { constructor(readonly code: string) { super(code); } }
export function requireValid(condition: unknown, code: string): asserts condition { if (!condition) throw new ValidationError(code); }
export function record(value: unknown): Record<string, unknown> {
  requireValid(value !== null && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null), 'invalid-object');
  return value as Record<string, unknown>;
}
export function keys(value: Record<string, unknown>, allowed: readonly string[]): void { requireValid(Object.keys(value).every(k => allowed.includes(k)), 'unknown-field'); }
export function identifier(value: unknown): string { requireValid(typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value), 'invalid-id'); return value; }
export function integer(value: unknown, min: number): number { requireValid(typeof value === 'number' && Number.isSafeInteger(value) && value >= min, 'invalid-integer'); return value; }
function optionalText(value: unknown, max: number): string | undefined { if (value === undefined) return undefined; requireValid(typeof value === 'string' && value.length <= max, 'invalid-text'); return value; }
export function parseAccount(input: unknown): Account {
  const v = record(input); keys(v, ['id','kind','name','archived','version','purpose']);
  requireValid(typeof v.kind === 'string' && ['asset','liability','expense','income','equity','clearing'].includes(v.kind), 'invalid-account-kind');
  requireValid(typeof v.name === 'string' && v.name.trim().length > 0 && v.name.length <= 256 && typeof v.archived === 'boolean', 'invalid-account');
  requireValid(v.purpose === undefined || (v.purpose === 'card' && v.kind === 'liability'), 'invalid-purpose');
  return {id:identifier(v.id),kind:v.kind as AccountKind,name:v.name,archived:v.archived,version:integer(v.version,1),...(v.purpose === 'card' ? {purpose:'card' as const} : {})};
}
export function parseEvent(input: unknown): FinancialEvent {
  const v = record(input); requireValid(typeof v.date === 'string','invalid-date');
  let date; try { date = calendarDate(v.date); } catch { throw new ValidationError('invalid-date'); }
  const note = optionalText(v.note, 10000), member = optionalText(v.member, 256), tag = optionalText(v.tag, 256);
  const base = {id:identifier(v.id),date,amount:paise(integer(v.amount,1)),...(note !== undefined ? {note} : {}),...(member !== undefined ? {member} : {}),...(tag !== undefined ? {tag} : {})};
  const fields = ['id','date','amount','kind','note','member','tag'];
  switch(v.kind) {
    case 'expense': case 'refund': {
      keys(v,[...fields,'categoryAccount','fundingAccount',...(v.kind === 'refund' ? ['linkedTxnId'] : [])]);
      const pair = {categoryAccount:identifier(v.categoryAccount),fundingAccount:identifier(v.fundingAccount)};
      if(v.kind === 'expense') return {...base,kind:v.kind,...pair};
      const link = v.linkedTxnId === undefined ? undefined : identifier(v.linkedTxnId);
      requireValid(link !== base.id,'self-linked-refund');
      return {...base,kind:v.kind,...pair,...(link !== undefined ? {linkedTxnId:link} : {})};
    }
    case 'income': keys(v,[...fields,'categoryAccount','receivingAccount']); return {...base,kind:v.kind,categoryAccount:identifier(v.categoryAccount),receivingAccount:identifier(v.receivingAccount)};
    case 'transfer': keys(v,[...fields,'sourceAccount','destinationAccount']); return {...base,kind:v.kind,sourceAccount:identifier(v.sourceAccount),destinationAccount:identifier(v.destinationAccount)};
    case 'card-payment': keys(v,[...fields,'cardAccount','payingAccount']); return {...base,kind:v.kind,cardAccount:identifier(v.cardAccount),payingAccount:identifier(v.payingAccount)};
    case 'reconciliation': keys(v,[...fields,'debitAccount','creditAccount']); return {...base,kind:v.kind,debitAccount:identifier(v.debitAccount),creditAccount:identifier(v.creditAccount)};
    default: throw new ValidationError('invalid-event-kind');
  }
}
