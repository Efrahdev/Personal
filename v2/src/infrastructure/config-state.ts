import { configKey, parseConfigCommand, validateConfigChange, type ConfigRevision, type Configuration } from '../domain/financial-config.js';
import { identifier, integer, parseEvent, requireValid } from '../domain/validation.js';
import { timestamp } from '../application/commit-plan.js';
import { planReconciliation } from '../application/reconciliation.js';
import { decimal, receiptKey, type State } from './sheets-state.js';
export const configHeaders=['seq','version','actor','hash','recordedAt','journalBasis','journalSeq','commandJson'] as const;
export function decodeConfig(rows:readonly (readonly string[])[],state:State,expectedNextSeq:number):Configuration {
  requireValid(JSON.stringify(rows[0])===JSON.stringify(configHeaders),'invalid-config-header');const history:ConfigRevision[]=[],latest=new Map<string,ConfigRevision>(),receipts=new Map<string,ConfigRevision>();let lastBasis=0;
  for(const row of rows.slice(1)){
    requireValid(row.length===configHeaders.length&&row.every(x=>typeof x==='string'),'invalid-config-row');const [s,v,a,h,at,b,j,json]=row;
    const seq=decimal(s),version=decimal(v),actor=identifier(a),hash=h!,recordedAt=timestamp(at!),journalBasis=decimal(b,0),journalSeq=j===''?null:decimal(j),command=parseConfigCommand(JSON.parse(json!),state.accounts),key=configKey(command.value),rk=receiptKey(actor,command.operationId);
    requireValid(seq===history.length+1&&version===(latest.get(key)?.version??0)+1&&command.expectedVersion===version-1&&/^[a-f0-9]{64}$/.test(hash)&&!receipts.has(rk)&&journalBasis>=lastBasis&&journalBasis<state.nextSeq,'invalid-config-history');
    validateConfigChange(command.value,latest);const value=command.value,linked=state.receipts.get(rk);
    if(value.kind==='observation'){
      requireValid(value.observation.coveredThroughSeq===journalBasis,'invalid-observation-basis');const plan=planReconciliation(state.history.slice(0,journalBasis),state.accounts,value.observation,value.equityAccount,value.observation.date);
      requireValid((plan.event===null)===(journalSeq===null),'missing-reconciliation');
      if(plan.event){requireValid(journalSeq===journalBasis+1&&linked?.hash===hash&&linked.result.commitSeq===journalSeq,'invalid-observation-receipt');const rev=state.history[journalSeq-1];requireValid(rev?.status==='active'&&JSON.stringify(rev.event)===JSON.stringify(parseEvent(plan.event))&&rev.revision===1&&state.latest.get(rev.transactionId)?.revision===1,'invalid-observation-journal');}
      else requireValid(!linked&&!state.latest.has(value.observation.id),'observation-id-used');
    }else requireValid(journalSeq===null&&!linked,'invalid-config-receipt');
    const r={seq,version,actor,hash,command,recordedAt,journalBasis,journalSeq};history.push(r);latest.set(key,r);receipts.set(rk,r);lastBasis=journalSeq??journalBasis;
  }
  requireValid(expectedNextSeq===history.length+1,'invalid-config-cursor');
  const managed=new Set(history.filter(r=>r.journalSeq!==null).map(r=>r.journalSeq));
  requireValid(state.history.every(r=>r.status!=='active'||r.event.kind!=='reconciliation'||managed.has(r.commitSeq)),'orphan-reconciliation');
  return {history,latest,receipts,nextSeq:integer(history.length+1,1)};
}
