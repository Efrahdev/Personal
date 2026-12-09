import type { FinancialCommand, CommitResult } from '../application/ports.js';
import { planCommit } from '../application/commit-plan.js';
import { parseCommand } from '../application/commands.js';
import { identifier, integer, requireValid, ValidationError } from '../domain/validation.js';
import { receiptKey, type State } from './sheets-state.js';
import { buildCommitBatch, type SheetLayout } from './sheets-batch.js';
import type { JournalRevision } from '../domain/contracts.js';
export type Fence={actor:string;operationId:string;hash:string;seq:number};
export interface DurableHost {
  lock():boolean; unlock():void; read():State;
  fence():Fence|null; setFence(value:Fence):void; clearFence():void;
  hash(payload:string):string; clock():string; layout:SheetLayout;
  apply(batch:ReturnType<typeof buildCommitBatch>):void;
}
/** Trusted actor identity must be supplied by the server, never the request body. */
export class DurableWriter {
  constructor(private readonly host:DurableHost,private readonly canWrite:(actor:string,cmd:FinancialCommand,state:State)=>boolean,private readonly canReadAll:(actor:string)=>boolean){}
  private recover(state:State):boolean {
    const pending=this.host.fence();if(!pending)return true;
    const r=state.receipts.get(receiptKey(pending.actor,pending.operationId));
    if(!r || r.hash!==pending.hash || r.result.commitSeq!==pending.seq)return false;
    this.host.clearFence();return true;
  }
  commit(actor:string,input:unknown):CommitResult {
    let cmd:FinancialCommand;try{identifier(actor);cmd=parseCommand(input);}catch(e){return {status:'rejected',operationId:'invalid',code:e instanceof ValidationError?e.code:'invalid-command'};}
    const operationId=cmd.operationId,retry=(code:string):CommitResult=>({status:'retryable',operationId,code});
    let acquired=false;
    try{
      acquired=this.host.lock();if(!acquired)return retry('busy');
      const state=this.host.read();if(!this.canWrite(actor,cmd,state))return {status:'rejected',operationId,code:'forbidden'};
      if(!this.recover(state))return retry('unresolved-commit');
      const hash=this.host.hash(JSON.stringify(cmd));requireValid(/^[a-f0-9]{64}$/.test(hash),'invalid-hash');
      const prior=state.receipts.get(receiptKey(actor,operationId));if(prior)return prior.hash===hash?{...prior.result}:{status:'rejected',operationId,code:'operation-id-reuse'};
      let plan;try{plan=planCommit(cmd,state.latest,state.accounts,state.nextSeq,()=>this.host.clock());}catch(e){if(e instanceof ValidationError)return {status:'rejected',operationId,code:e.code};throw e;}
      if(!('next' in plan))return plan.result;
      const batch=buildCommitBatch(this.host.layout,actor,cmd,plan.next,plan.result,hash,state.accounts);
      // Persist a global write fence BEFORE the uncertain external call. Never
      // clear a missing receipt automatically: an in-flight request may land late.
      this.host.setFence({actor,operationId,hash,seq:plan.next.commitSeq});
      try{this.host.apply(batch);}catch{const after=this.host.read();if(!this.recover(after))return retry('unresolved-commit');return {...plan.result};}
      this.host.clearFence();return {...plan.result};
    }catch{return retry('storage-unavailable');}finally{if(acquired)this.host.unlock();}
  }
  /** Owner-only feed until scoped auth/visibility and revocation are implemented. */
  pull(actor:string,cursor:number,limit:number):{status:'ok';changes:readonly JournalRevision[];nextCursor:number;hasMore:boolean}|{status:'rejected'|'retryable';code:string}{
    let acquired=false;try{identifier(actor);integer(cursor,0);integer(limit,1);requireValid(limit<=200,'invalid-limit');if(!this.canReadAll(actor))return {status:'rejected',code:'forbidden'};
      acquired=this.host.lock();if(!acquired)return {status:'retryable',code:'busy'};const state=this.host.read();if(!this.recover(state))return {status:'retryable',code:'unresolved-commit'};
      if(cursor>=state.nextSeq)return {status:'rejected',code:'cursor-ahead'};
      const changes=state.history.slice(cursor,cursor+limit),nextCursor=cursor+changes.length;return {status:'ok',changes,nextCursor,hasMore:nextCursor<state.nextSeq-1};
    }catch{return {status:'retryable',code:'storage-unavailable'};}finally{if(acquired)this.host.unlock();}
  }
}
