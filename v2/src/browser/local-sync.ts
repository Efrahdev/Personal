import { parseCommand } from '../application/commands.js';
import type { FinancialCommand } from '../application/ports.js';
import type { JournalLine, JournalRevision } from '../domain/contracts.js';
import { identifier, integer, keys, parseEvent, record, requireValid } from '../domain/validation.js';
import { assertBalanced } from '../domain/ledger.js';
import { paise } from '../domain/money.js';
import { timestamp, type Receipt } from '../application/commit-plan.js';
export interface Page { readonly status:'ok'; readonly changes:readonly JournalRevision[]; readonly nextCursor:number; readonly hasMore:boolean; }
type Pending={operationId:string;command:FinancialCommand;ackSeq?:number;ackRevision?:number};
function parseRevision(input:unknown):JournalRevision {
  const v=record(input),transactionId=identifier(v.transactionId),revision=integer(v.revision,1),commitSeq=integer(v.commitSeq,1);
  requireValid(typeof v.recordedAt==='string' && Array.isArray(v.lines),'invalid-revision');const meta={transactionId,revision,commitSeq,recordedAt:timestamp(v.recordedAt)};
  if(v.status==='deleted'){keys(v,['transactionId','revision','commitSeq','recordedAt','status','lines']);requireValid(v.lines.length===0,'invalid-tombstone');return {...meta,status:'deleted',lines:[]};}
  requireValid(v.status==='active','invalid-status');keys(v,['transactionId','revision','commitSeq','recordedAt','status','event','lines']);const event=parseEvent(v.event);requireValid(event.id===transactionId,'transaction-id-mismatch');
  const lines:JournalLine[]=v.lines.map(l=>{const o=record(l);keys(o,['accountId','side','amount']);requireValid(o.side==='debit'||o.side==='credit','invalid-side');return {accountId:identifier(o.accountId),side:o.side,amount:paise(integer(o.amount,1))};});assertBalanced(lines);
  // Canonical event-to-line correspondence; account-kind checks remain server-owned.
  let debit:string,credit:string;
  switch(event.kind){case 'expense':[debit,credit]=[event.categoryAccount,event.fundingAccount];break;case 'refund':[debit,credit]=[event.fundingAccount,event.categoryAccount];break;case 'income':[debit,credit]=[event.receivingAccount,event.categoryAccount];break;case 'transfer':[debit,credit]=[event.destinationAccount,event.sourceAccount];break;case 'card-payment':[debit,credit]=[event.cardAccount,event.payingAccount];break;case 'reconciliation':[debit,credit]=[event.debitAccount,event.creditAccount];break;}
  requireValid(debit!==credit&&lines.length===2&&lines[0]?.accountId===debit&&lines[0].side==='debit'&&lines[0].amount===event.amount&&lines[1]?.accountId===credit&&lines[1].side==='credit'&&lines[1].amount===event.amount,'posting-mismatch');return {...meta,status:'active',event,lines};
}
export function parsePage(input:unknown,cursor:number):Page {
  integer(cursor,0);const p=record(input);keys(p,['status','changes','nextCursor','hasMore']);requireValid(p.status==='ok'&&Array.isArray(p.changes)&&p.changes.length<=200&&typeof p.hasMore==='boolean','invalid-page');
  const changes=p.changes.map(parseRevision);requireValid(changes.every((r,i)=>r.commitSeq===cursor+i+1)&&integer(p.nextCursor,0)===cursor+changes.length&&(!p.hasMore||changes.length>0),'invalid-page-cursor');return {status:'ok',changes,nextCursor:p.nextCursor as number,hasMore:p.hasMore};
}
function request<T>(r:IDBRequest<T>):Promise<T>{return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function done(t:IDBTransaction):Promise<void>{return new Promise((resolve,reject)=>{t.oncomplete=()=>resolve();t.onabort=()=>reject(t.error??new Error('transaction-aborted'));t.onerror=()=>{};});}
function matches(p:Pending,r:JournalRevision):boolean {
  const c=p.command,id=c.kind==='save'?c.event.id:c.transactionId;
  return r.commitSeq===p.ackSeq&&r.revision===p.ackRevision&&r.transactionId===id&&r.revision===c.expectedRevision+1&&(c.kind==='save'?r.status==='active'&&JSON.stringify(r.event)===JSON.stringify(c.event):r.status==='deleted');
}
/** Staging-only browser persistence. Actor/environment must come from verified session context. */
export class LocalSync {
  private constructor(private readonly db:IDBDatabase){}
  static async open(environment:string,actor:string):Promise<LocalSync>{requireValid(/^staging-[A-Za-z0-9_-]+$/.test(environment),'unsafe-environment');identifier(actor);const r=indexedDB.open(JSON.stringify(['budget-v2',environment,actor]),1);
    r.onupgradeneeded=()=>{const db=r.result;db.createObjectStore('meta');db.createObjectStore('revisions',{keyPath:'commitSeq'});db.createObjectStore('heads',{keyPath:'transactionId'});const q=db.createObjectStore('outbox',{keyPath:'operationId'});q.createIndex('ackSeq','ackSeq',{unique:true});};
    const db=await request(r);db.onversionchange=()=>db.close();return new LocalSync(db);
  }
  close():void{this.db.close();}
  private async tx<T>(stores:string[],mode:IDBTransactionMode,work:(t:IDBTransaction)=>Promise<T>):Promise<T>{const t=this.db.transaction(stores,mode),complete=done(t);void complete.catch(()=>{});try{const value=await work(t);await complete;return value;}catch(e){try{t.abort();}catch{}await complete.catch(()=>{});throw e;}}
  async cursor():Promise<number>{return this.tx(['meta'],'readonly',async t=>integer((await request(t.objectStore('meta').get('cursor')))??0,0));}
  async enqueue(input:unknown):Promise<void>{const command=parseCommand(input),operationId=command.operationId;await this.tx(['outbox'],'readwrite',async t=>{const s=t.objectStore('outbox'),prior=await request(s.get(operationId)) as Pending|undefined;requireValid(!prior||JSON.stringify(prior.command)===JSON.stringify(command),'operation-id-reuse');if(!prior)await request(s.add({operationId,command}));});}
  async pending():Promise<readonly Pending[]>{return this.tx(['outbox'],'readonly',async t=>await request(t.objectStore('outbox').getAll()) as Pending[]);}
  async acknowledge(input:Receipt):Promise<void>{const a=record(input);keys(a,['status','operationId','commitSeq','revision']);requireValid(a.status==='committed','invalid-receipt');const operationId=identifier(a.operationId),ackSeq=integer(a.commitSeq,1),ackRevision=integer(a.revision,1);
    await this.tx(['outbox','revisions','meta'],'readwrite',async t=>{const q=t.objectStore('outbox'),p=await request(q.get(operationId)) as Pending|undefined;if(!p)return;requireValid(ackRevision===p.command.expectedRevision+1&& (p.ackSeq===undefined||(p.ackSeq===ackSeq&&p.ackRevision===ackRevision)),'receipt-mismatch');const next={...p,ackSeq,ackRevision};const cursor=integer((await request(t.objectStore('meta').get('cursor')))??0,0);if(ackSeq<=cursor){const r=await request(t.objectStore('revisions').get(ackSeq)) as JournalRevision|undefined;requireValid(r&&matches(next,r),'receipt-revision-mismatch');await request(q.delete(operationId));}else await request(q.put(next));});
  }
  async applyPage(from:number,input:unknown):Promise<void>{const page=parsePage(input,from);await this.tx(['meta','revisions','heads','outbox'],'readwrite',async t=>{const meta=t.objectStore('meta'),revs=t.objectStore('revisions'),heads=t.objectStore('heads'),q=t.objectStore('outbox');const cursor=integer((await request(meta.get('cursor')))??0,0);requireValid(cursor===from,'stale-page');for(const r of page.changes){const old=await request(heads.get(r.transactionId)) as JournalRevision|undefined;requireValid(r.revision===(old?.revision??0)+1&&old?.status!=='deleted'&&(r.status!=='deleted'||old),'invalid-revision-chain');await request(revs.add(r));await request(heads.put(r));const p=await request(q.index('ackSeq').get(r.commitSeq)) as Pending|undefined;if(p){requireValid(matches(p,r),'receipt-revision-mismatch');await request(q.delete(p.operationId));}}await request(meta.put(page.nextCursor,'cursor'));});}
  async history():Promise<readonly JournalRevision[]>{return this.tx(['revisions'],'readonly',async t=>await request(t.objectStore('revisions').getAll()) as JournalRevision[]);}
}
