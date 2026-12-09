import { configKey, parseConfigCommand, validateConfigChange, cardConfig, reminderConfig, intentKey, type ConfigCommand, type ConfigRevision } from '../domain/financial-config.js';
import { planCardReminders } from '../domain/reminders.js';
import { planReconciliation } from '../application/reconciliation.js';
import { planCommit, timestamp } from '../application/commit-plan.js';
import { identifier, integer, requireValid, ValidationError } from '../domain/validation.js';
import type { CalendarDate } from '../domain/date.js';
import { append, row, buildCommitBatch } from './sheets-batch.js';
import { receiptKey, type State } from './sheets-state.js';
import { recoverFence, type DurableHost } from './durable-writer.js';
export type ConfigResult={status:'committed';operationId:string;seq:number;version:number;journalSeq:number|null}|{status:'conflict';operationId:string;currentVersion:number}|{status:'rejected'|'retryable';operationId:string;code:string};
const ack=(r:ConfigRevision):ConfigResult=>({status:'committed',operationId:r.command.operationId,seq:r.seq,version:r.version,journalSeq:r.journalSeq});
/** Separate configuration cursor; journal and configuration share the same workbook, lock and fence. */
export class ConfigWriter {
  constructor(private readonly host:DurableHost,private readonly allowed:(actor:string)=>boolean,private readonly today:()=>CalendarDate){}
  commit(actor:string,input:unknown):ConfigResult{
    let operationId='invalid',held=false;const retry=(code:string):ConfigResult=>({status:'retryable',operationId,code});
    try{identifier(actor);if(!this.allowed(actor))return {status:'rejected',operationId,code:'forbidden'};held=this.host.lock();if(!held)return retry('busy');
      const state=this.host.read(),config=state.configuration,id=this.host.metadataSheetId;requireValid(config&&id!==undefined,'configuration-unavailable');
      let cmd:ConfigCommand;try{cmd=parseConfigCommand(input,state.accounts);operationId=cmd.operationId;}catch(e){return {status:'rejected',operationId,code:e instanceof ValidationError?e.code:'invalid-config'};}
      if(!recoverFence(this.host,state))return retry('unresolved-commit');const hash=this.host.hash(JSON.stringify(cmd));requireValid(/^[a-f0-9]{64}$/.test(hash),'invalid-hash');const k=receiptKey(actor,operationId),prior=config.receipts.get(k);
      if(prior)return prior.hash===hash?ack(prior):{status:'rejected',operationId,code:'operation-id-reuse'};
      if(state.receipts.has(k))return {status:'rejected',operationId,code:'operation-id-reuse'};
      const currentVersion=config.latest.get(configKey(cmd.value))?.version??0;if(cmd.expectedVersion!==currentVersion)return {status:'conflict',operationId,currentVersion};
      const seq=integer(config.nextSeq,1),version=integer(currentVersion+1,1),recordedAt=timestamp(this.host.clock()),journalBasis=state.nextSeq-1;let journalSeq:number|null=null;
      const requests:ReturnType<typeof buildCommitBatch>['requests']=[];
      try{validateConfigChange(cmd.value,config.latest);
        if(cmd.value.kind==='reminder-state'||cmd.value.kind==='reminder-intent'){
          const v=cmd.value;requireValid(v.identity.recipientId===actor,'recipient-forbidden');
          if(v.kind==='reminder-intent'){const i=v.identity;const candidates=planCardReminders({...cardConfig(config.history,i.cardId),...reminderConfig(config.history,actor),history:state.history,accounts:state.accounts,cardId:i.cardId,recipientId:actor,nowMs:Date.parse(recordedAt)});requireValid(candidates.some(c=>c.key===intentKey(i,v.slot)),'reminder-not-eligible');}
        }
        if(cmd.value.kind==='observation'){
        const v=cmd.value;const plan=planReconciliation(state.history,state.accounts,v.observation,v.equityAccount,this.today());
        if(plan.event){const command={kind:'save' as const,event:plan.event,operationId,expectedRevision:0};const p=planCommit(command,state.latest,state.accounts,state.nextSeq,()=>recordedAt);requireValid('next' in p,'reconciliation-conflict');requests.push(...buildCommitBatch(this.host.layout,actor,command,p.next,p.result,hash,state.accounts).requests);journalSeq=p.next.commitSeq;}
      }}catch(e){return {status:'rejected',operationId,code:e instanceof ValidationError?e.code:'invalid-config'};}
      const revision={seq,version,actor,hash,command:cmd,recordedAt,journalBasis,journalSeq};requests.push(append(id,[row(String(seq),String(version),actor,hash,recordedAt,String(journalBasis),journalSeq===null?'':String(journalSeq),JSON.stringify(cmd))]));
      requests.push({updateCells:{start:{sheetId:this.host.layout.config,rowIndex:4,columnIndex:1},rows:[row(String(integer(seq+1,1)))],fields:'userEnteredValue'}});
      this.host.setFence({actor,operationId,hash,seq,stream:'configuration'});try{this.host.apply({requests});}catch{if(!recoverFence(this.host,this.host.read()))return retry('unresolved-commit');return ack(revision);}this.host.clearFence();return ack(revision);
    }catch{return retry('storage-unavailable');}finally{if(held)this.host.unlock();}
  }
  pull(actor:string,cursor:number,limit:number):{status:'ok';changes:readonly ConfigRevision[];nextCursor:number;hasMore:boolean}|{status:'rejected'|'retryable';code:string}{let held=false;try{identifier(actor);integer(cursor,0);integer(limit,1);requireValid(limit<=200,'invalid-limit');if(!this.allowed(actor))return {status:'rejected',code:'forbidden'};held=this.host.lock();if(!held)return {status:'retryable',code:'busy'};const state:State=this.host.read(),config=state.configuration;requireValid(config,'configuration-unavailable');if(!recoverFence(this.host,state))return {status:'retryable',code:'unresolved-commit'};if(cursor>=config.nextSeq)return {status:'rejected',code:'cursor-ahead'};const changes=config.history.slice(cursor,cursor+limit),nextCursor=cursor+changes.length;return {status:'ok',changes,nextCursor,hasMore:nextCursor<config.nextSeq-1};}catch{return {status:'retryable',code:'storage-unavailable'};}finally{if(held)this.host.unlock();}}
}
