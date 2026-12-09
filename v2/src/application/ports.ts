import type { FinancialEvent, JournalRevision } from '../domain/contracts.js';
export type FinancialCommand = Readonly<{ operationId: string; expectedRevision: number } & (
  | { kind: 'save'; event: FinancialEvent }
  | { kind: 'delete'; transactionId: string }
)>;
export type CommitResult = Readonly<
  | { status: 'committed'; operationId: string; commitSeq: number; revision: number }
  | { status: 'conflict'; operationId: string; currentRevision: number }
  | { status: 'rejected' | 'retryable'; operationId: string; code: string }
>;
/** Server-owned port. Implementations must authorise the actor, deduplicate,
 * validate versions, and commit journal, change log and receipt atomically. */
export interface FinancialWriter { commit(actorId: string, command: FinancialCommand): Promise<CommitResult>; }
export interface JournalReader { readRevision(transactionId: string, revision: number): Promise<JournalRevision | null>; }
/** Local implementation must persist the pending command before showing success. */
export interface DurableOutbox { enqueue(command: FinancialCommand): Promise<void>; acknowledge(result: Extract<CommitResult, {status: 'committed'}>): Promise<void>; }
