import type { Paise } from './money.js';
import type { CalendarDate } from './date.js';
export type AccountKind = 'asset' | 'liability' | 'expense' | 'income' | 'equity' | 'clearing';
export interface Account { readonly id: string; readonly kind: AccountKind; readonly name: string; readonly archived: boolean; readonly version: number; }
interface EventBase { readonly id: string; readonly date: CalendarDate; readonly amount: Paise; }
export type FinancialEvent = EventBase & (
  | { readonly kind: 'expense' | 'refund'; readonly categoryAccount: string; readonly fundingAccount: string }
  | { readonly kind: 'income'; readonly categoryAccount: string; readonly receivingAccount: string }
  | { readonly kind: 'transfer'; readonly sourceAccount: string; readonly destinationAccount: string }
  | { readonly kind: 'card-payment'; readonly cardAccount: string; readonly payingAccount: string }
  | { readonly kind: 'reconciliation'; readonly debitAccount: string; readonly creditAccount: string }
);
export type JournalLine = Readonly<{ accountId: string } & ({ side: 'debit'; amount: Paise } | { side: 'credit'; amount: Paise })>;
export type JournalRevision = Readonly<{ transactionId: string; revision: number; commitSeq: number; recordedAt: string } & (
  | { status: 'active'; event: FinancialEvent; lines: readonly JournalLine[] }
  | { status: 'deleted'; lines: readonly [] }
)>;
