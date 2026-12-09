import type { Account, JournalRevision } from '../domain/contracts.js';
import { accountIndex } from '../domain/ledger.js';
import { identifier, ValidationError } from '../domain/validation.js';
import { planCommit } from '../application/commit-plan.js';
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
      const plan=planCommit(cmd,this.latest,this.accounts,this.log.length+1,this.clock);
      if(!('next' in plan))return plan.result;
      this.latest.set(plan.next.transactionId,plan.next);this.log.push(plan.next);this.receipts.set(key,{payload,result:plan.result});return {...plan.result};
    } catch(e) { if(e instanceof ValidationError)return {status:'rejected',operationId,code:e.code}; throw e; }
  }
  async readRevision(transactionId:string,revision:number):Promise<JournalRevision|null>{const found=this.log.find(r=>r.transactionId===transactionId && r.revision===revision);return found?clone(found):null;}
  history():readonly JournalRevision[]{return this.log.map(clone);}
}
function clone<T>(value:T):T{return JSON.parse(JSON.stringify(value)) as T;}
