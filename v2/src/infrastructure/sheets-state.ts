import type { Account, JournalLine, JournalRevision } from '../domain/contracts.js';
import { accountIndex, post } from '../domain/ledger.js';
import { identifier, integer, parseEvent, requireValid } from '../domain/validation.js';
import { paise } from '../domain/money.js';
import type { Configuration } from '../domain/financial-config.js';
import { timestamp, validateRefunds, type Receipt } from '../application/commit-plan.js';
export const headers={Accounts:['accountJson'],Transactions:['id','revision','commitSeq','recordedAt','status','eventJson'],Ledger:['id','revision','lineNo','accountId','side','amountPaise'],ChangeLog:['commitSeq','entity','id','revision','action'],Operations:['actorId','operationId','payloadHash','status','commitSeq','revision'],Config:['key','value']} as const;
export type Tab=keyof typeof headers;
export type Tables=Readonly<Record<Tab,readonly (readonly string[])[]>>;
export type StoredReceipt={actorId:string;hash:string;result:Receipt};
export type State={accounts:ReadonlyMap<string,Account>;history:readonly JournalRevision[];latest:ReadonlyMap<string,JournalRevision>;receipts:ReadonlyMap<string,StoredReceipt>;nextSeq:number;configuration?:Configuration};
export const receiptKey=(actor:string,op:string)=>JSON.stringify([actor,op]);
export function decimal(s:unknown,min=1):number {requireValid(typeof s==='string' && /^(0|[1-9]\d*)$/.test(s),'invalid-cell-integer');return integer(Number(s),min);}
export function decode(t:Tables,environment:string,extended=false):State {
  const rows=(name:Tab)=>{const r=t[name],h=headers[name];requireValid(r.length>0 && JSON.stringify(r[0])===JSON.stringify(h),'invalid-header');for(const v of r.slice(1))requireValid(v.length===h.length && v.every(x=>typeof x==='string'),'invalid-row');return r.slice(1);};
  const config=rows('Config');requireValid(config.length===(extended?4:3) && config[0]?.[0]==='environment' && config[0]?.[1]===environment && config[1]?.[0]==='schema' && config[1]?.[1]===(extended?'v2-finance-2':'v2-finance-1') && config[2]?.[0]==='nextSeq' && (!extended||config[3]?.[0]==='nextConfigSeq'),'wrong-environment-or-schema');
  const nextSeq=decimal(config[2]?.[1]),accounts=accountIndex(rows('Accounts').map(r=>JSON.parse(r[0]!)));
  const postings=new Map<string,JournalLine[]>();
  for(const [id,rev,lineNo,account,side,amount] of rows('Ledger')){const key=JSON.stringify([identifier(id),decimal(rev)]),list=postings.get(key)??[];requireValid(decimal(lineNo)===list.length+1 && (side==='debit'||side==='credit'),'invalid-posting');list.push({accountId:identifier(account),side,amount:paise(decimal(amount))});postings.set(key,list);}
  const history:JournalRevision[]=[],latest=new Map<string,JournalRevision>();
  for(const [id,rev,seq,at,status,json] of rows('Transactions')){
    const transactionId=identifier(id),revision=decimal(rev),commitSeq=decimal(seq),old=latest.get(transactionId);requireValid(commitSeq===history.length+1 && revision===(old?.revision??0)+1 && old?.status!=='deleted','invalid-history');
    const meta={transactionId,revision,commitSeq,recordedAt:timestamp(at!)};const key=JSON.stringify([transactionId,revision]),lines=postings.get(key)??[];postings.delete(key);let item:JournalRevision;
    if(status==='active'){const event=parseEvent(JSON.parse(json!));requireValid(event.id===transactionId && JSON.stringify(post(event,accounts,true))===JSON.stringify(lines),'posting-mismatch');item={...meta,status,event,lines};}
    else {requireValid(status==='deleted' && old && lines.length===0 && json==='','invalid-tombstone');item={...meta,status:'deleted',lines:[]};}
    history.push(item);latest.set(transactionId,item);
  }
  requireValid(postings.size===0 && nextSeq===history.length+1,'invalid-cursor-or-orphan');validateRefunds(latest);
  const changes=rows('ChangeLog'),ops=rows('Operations');requireValid(changes.length===history.length && ops.length===history.length,'incomplete-commit');
  const receipts=new Map<string,StoredReceipt>();
  for(let i=0;i<history.length;i++){
    const r=history[i]!,c=changes[i]!,o=ops[i]!;
    requireValid(JSON.stringify(c)===JSON.stringify([String(r.commitSeq),'transaction',r.transactionId,String(r.revision),r.status==='deleted'?'delete':'upsert']),'invalid-change');
    const actorId=identifier(o[0]),operationId=identifier(o[1]),hash=o[2]!,key=receiptKey(actorId,operationId);
    requireValid(/^[a-f0-9]{64}$/.test(hash) && o[3]==='committed' && decimal(o[4])===r.commitSeq && decimal(o[5])===r.revision && !receipts.has(key),'invalid-receipt');
    receipts.set(key,{actorId,hash,result:{status:'committed',operationId,commitSeq:r.commitSeq,revision:r.revision}});
  }
  return {accounts,history,latest,receipts,nextSeq};
}
