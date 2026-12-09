import type { Account, JournalRevision } from '../domain/contracts.js';
import { accountIndex, assertBalanced, post } from '../domain/ledger.js';
import { identifier, integer, requireValid, ValidationError } from '../domain/validation.js';
import { parseCommand } from '../application/commands.js';
import type { CommitResult, FinancialWriter, JournalReader } from '../application/ports.js';
/** Synthetic single-process reference adapter. No durability or production authentication. */
export class MemoryWriter implements FinancialWriter, JournalReader {
  private readonly accounts: ReadonlyMap<string,Account>;
  private readonly latest = new Map<string,JournalRevision>();
  private readonly log: JournalRevision[]=[];
  private readonly receipts=new Map<string,{payload:string;result:Extract<CommitResult,{status:'committed'}>}>();
  constructor(accounts:readonly unknown[], private readonly authorise:(actorId:string,command:ReturnType<typeof parseCommand>)=>boolean, private readonly clock:()=>string) {this.accounts=accountIndex(accounts);}
  async commit(actorId:string,input:unknown):Promise<CommitResult>{
    // No awaits between read and mutation: the reference adapter is serial within one JS process.
    let operationId='invalid';
    try {
      identifier(actorId); const cmd=parseCommand(input); operationId=cmd.operationId;
      if(!this.authorise(actorId,cmd)) return {status:'rejected',operationId,code:'forbidden'};
      const key=JSON.stringify([actorId,operationId]), payload=JSON.stringify(cmd), prior=this.receipts.get(key);
      if(prior) return prior.payload === payload ? {...prior.result} : {status:'rejected',operationId,code:'operation-id-reuse'};
      const transactionId=cmd.kind === 'save' ? cmd.event.id : cmd.transactionId;
      const old=this.latest.get(transactionId), currentRevision=old?.revision ?? 0;
      if(cmd.expectedRevision !== currentRevision) return {status:'conflict',operationId,currentRevision};
      requireValid(old?.status !== 'deleted','deleted-transaction');
      requireValid(cmd.kind !== 'delete' || old,'unknown-transaction');
      const revision=integer(currentRevision+1,1), commitSeq=integer(this.log.length+1,1), recordedAt=this.clock();
      requireValid(typeof recordedAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(recordedAt) && Number.isFinite(Date.parse(recordedAt)) && new Date(recordedAt).toISOString()===recordedAt,'invalid-clock');
      const meta={transactionId,revision,commitSeq,recordedAt};
      let next:JournalRevision;
      if(cmd.kind === 'save') { const lines=post(cmd.event,this.accounts); assertBalanced(lines); next={...meta,status:'active',event:cmd.event,lines}; }
      else next={...meta,status:'deleted',lines:[]};
      // Revalidate current linked refunds against the prospective state before committing.
      const prospective=new Map(this.latest); prospective.set(transactionId,next);
      const sums=new Map<string,bigint>();
      for(const r of prospective.values()) if(r.status === 'active' && r.event.kind === 'refund' && r.event.linkedTxnId !== undefined){
        const e=r.event, id=r.event.linkedTxnId, purchase=prospective.get(id);
        requireValid(purchase?.status === 'active' && purchase.event.kind === 'expense','unknown-refund-purchase');
        requireValid(e.categoryAccount === purchase.event.categoryAccount && e.fundingAccount === purchase.event.fundingAccount && e.date >= purchase.event.date,'refund-purchase-mismatch');
        const sum=(sums.get(id) ?? 0n)+BigInt(e.amount); requireValid(sum <= BigInt(purchase.event.amount),'refund-exceeds-purchase'); sums.set(id,sum);
      }
      const result={status:'committed' as const,operationId,commitSeq,revision};
      this.latest.set(transactionId,next); this.log.push(next); this.receipts.set(key,{payload,result}); return {...result};
    } catch(e) { if(e instanceof ValidationError)return {status:'rejected',operationId,code:e.code}; throw e; }
  }
  async readRevision(transactionId:string,revision:number):Promise<JournalRevision|null>{const found=this.log.find(r=>r.transactionId===transactionId && r.revision===revision);return found?clone(found):null;}
  history():readonly JournalRevision[]{return this.log.map(clone);}
}
function clone<T>(value:T):T{return JSON.parse(JSON.stringify(value)) as T;}
