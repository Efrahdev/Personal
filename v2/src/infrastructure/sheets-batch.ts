import type { Account, JournalRevision } from '../domain/contracts.js';
import { post, assertBalanced } from '../domain/ledger.js';
import { identifier, integer, parseEvent, requireValid } from '../domain/validation.js';
import { parseCommand } from '../application/commands.js';
import type { CommitResult } from '../application/ports.js';
export interface SheetLayout {
  readonly transactions: number; readonly ledger: number; readonly changeLog: number; readonly operations: number;
  readonly config: number; readonly cursorRow: number; readonly cursorColumn: number;
}
type Cell = { userEnteredValue: { stringValue: string } };
type Row = { values: Cell[] };
type Request = { appendCells: { sheetId: number; rows: Row[]; fields: 'userEnteredValue' } } | { updateCells: { start: {sheetId:number;rowIndex:number;columnIndex:number}; rows: Row[]; fields:'userEnteredValue' } };
export const row=(...values: string[]): Row => ({values:values.map(stringValue=>({userEnteredValue:{stringValue}}))});
export const append=(sheetId:number,rows:Row[]):Request=>({appendCells:{sheetId,rows,fields:'userEnteredValue'}});
/** Pure request encoder only. No API, credentials or spreadsheet ID. All cells
 * use explicit strings to prevent formula execution and Sheets number rounding. */
export function buildCommitBatch(layout:SheetLayout, actorId:string, input:unknown, revision:JournalRevision, receipt:Extract<CommitResult,{status:'committed'}>, payloadHash:string, accounts:ReadonlyMap<string,Account>): {requests:Request[]} {
  const ids=[layout.transactions,layout.ledger,layout.changeLog,layout.operations,layout.config];
  ids.forEach(id=>integer(id,0)); requireValid(new Set(ids).size===ids.length,'duplicate-sheet-id');
  integer(layout.cursorRow,0);integer(layout.cursorColumn,0);identifier(actorId);
  requireValid(/^[a-f0-9]{64}$/.test(payloadHash),'invalid-payload-hash');
  const cmd=parseCommand(input), id=cmd.kind==='save'?cmd.event.id:cmd.transactionId;
  integer(revision.revision,1);integer(revision.commitSeq,1);
  const nextSeq=integer(revision.commitSeq+1,1);
  requireValid(revision.transactionId===id && revision.revision===cmd.expectedRevision+1,'revision-command-mismatch');
  requireValid(receipt.status==='committed' && receipt.operationId===cmd.operationId && receipt.revision===revision.revision && receipt.commitSeq===revision.commitSeq,'receipt-mismatch');
  requireValid(typeof revision.recordedAt==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(revision.recordedAt) && Number.isFinite(Date.parse(revision.recordedAt)) && new Date(revision.recordedAt).toISOString()===revision.recordedAt,'invalid-clock');
  let eventJson='';
  if(cmd.kind==='save'){
    requireValid(revision.status==='active','revision-command-mismatch');
    requireValid(JSON.stringify(parseEvent(revision.event))===JSON.stringify(cmd.event),'event-command-mismatch');
    const expected=post(cmd.event,accounts);assertBalanced(revision.lines);
    requireValid(expected.length===revision.lines.length && expected.every((l,i)=>{const a=revision.lines[i];return a && l.accountId===a.accountId && l.side===a.side && l.amount===a.amount;}),'posting-mismatch');
    eventJson=JSON.stringify(cmd.event);
  }else requireValid(revision.status==='deleted' && revision.lines.length===0,'invalid-tombstone');
  const rev=String(revision.revision), seq=String(revision.commitSeq);
  const requests:Request[]=[append(layout.transactions,[row(id,rev,seq,revision.recordedAt,revision.status,eventJson)])];
  if(revision.lines.length)requests.push(append(layout.ledger,revision.lines.map((l,i)=>row(id,rev,String(i+1),l.accountId,l.side,String(l.amount)))));
  requests.push(append(layout.changeLog,[row(seq,'transaction',id,rev,revision.status==='deleted'?'delete':'upsert')]));
  requests.push(append(layout.operations,[row(actorId,cmd.operationId,payloadHash,'committed',seq,rev)]));
  requests.push({updateCells:{start:{sheetId:layout.config,rowIndex:layout.cursorRow,columnIndex:layout.cursorColumn},rows:[row(String(nextSeq))],fields:'userEnteredValue'}});
  return {requests};
}
