import type { Account, JournalRevision } from '../domain/contracts.js';
import { post } from '../domain/ledger.js';
import { integer, requireValid } from '../domain/validation.js';
import type { FinancialCommand, CommitResult } from './ports.js';
export type Receipt = Extract<CommitResult,{status:'committed'}>;
export type Plan = {result:Receipt; next:JournalRevision} | {result:Extract<CommitResult,{status:'conflict'}>};
export function timestamp(value:string):string {
  requireValid(typeof value==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString()===value,'invalid-clock'); return value;
}
/** Pure commit decision, shared by all persistence adapters. */
export function planCommit(cmd:FinancialCommand, latest:ReadonlyMap<string,JournalRevision>, accounts:ReadonlyMap<string,Account>, seq:number, clock:()=>string):Plan {
  const transactionId=cmd.kind==='save'?cmd.event.id:cmd.transactionId;
  const old=latest.get(transactionId), currentRevision=old?.revision??0;
  if(cmd.expectedRevision!==currentRevision)return {result:{status:'conflict',operationId:cmd.operationId,currentRevision}};
  requireValid(old?.status!=='deleted','deleted-transaction'); requireValid(cmd.kind!=='delete'||old,'unknown-transaction');
  const revision=integer(currentRevision+1,1),commitSeq=integer(seq,1); integer(seq+1,1);
  const meta={transactionId,revision,commitSeq,recordedAt:timestamp(clock())};
  const next:JournalRevision=cmd.kind==='save'?{...meta,status:'active',event:cmd.event,lines:post(cmd.event,accounts)}:{...meta,status:'deleted',lines:[]};
  const prospective=new Map(latest); prospective.set(transactionId,next); validateRefunds(prospective);
  return {next,result:{status:'committed',operationId:cmd.operationId,revision,commitSeq}};
}
export function validateRefunds(latest:ReadonlyMap<string,JournalRevision>):void {
  const sums=new Map<string,bigint>();
  for(const r of latest.values())if(r.status==='active' && r.event.kind==='refund' && r.event.linkedTxnId!==undefined){
    const e=r.event,id=r.event.linkedTxnId,p=latest.get(id);
    requireValid(p?.status==='active' && p.event.kind==='expense','unknown-refund-purchase');
    requireValid(e.categoryAccount===p.event.categoryAccount && e.fundingAccount===p.event.fundingAccount && e.date>=p.event.date,'refund-purchase-mismatch');
    const sum=(sums.get(id)??BigInt(0))+BigInt(e.amount);requireValid(sum<=BigInt(p.event.amount),'refund-exceeds-purchase');sums.set(id,sum);
  }
}
