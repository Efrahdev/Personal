import type { Account, JournalRevision } from '../domain/contracts.js';
import { accountIndex } from '../domain/ledger.js';
import { configKey, parseConfigCommand, validateConfigChange, type ConfigCommand, type ConfigRevision } from '../domain/financial-config.js';
import { parseCommand } from '../application/commands.js';
import type { FinancialCommand } from '../application/ports.js';
import type { Receipt } from '../application/commit-plan.js';
import { timestamp } from '../application/commit-plan.js';
import { identifier, integer, keys, record, requireValid } from '../domain/validation.js';
import { parsePage, type Page } from './local-sync.js';

export interface ConfigReceipt {
  readonly status:'committed';
  readonly operationId:string;
  readonly seq:number;
  readonly version:number;
  readonly journalSeq:number|null;
}
export interface SnapshotCut { readonly journalSeq:number; readonly configSeq:number; }
export interface SnapshotPage {
  readonly status:'ok';
  readonly basis:SnapshotCut;
  readonly accounts:readonly Account[];
  readonly journal:Page;
  readonly configuration:{readonly changes:readonly ConfigRevision[];readonly nextCursor:number;readonly hasMore:boolean};
}
export interface ReplicaModel {
  readonly cut:SnapshotCut;
  readonly accounts:ReadonlyMap<string,Account>;
  readonly journal:readonly JournalRevision[];
  readonly configuration:readonly ConfigRevision[];
}
type PendingJournal={operationId:string;command:FinancialCommand;ackSeq?:number;ackRevision?:number};
type PendingConfig={operationId:string;command:ConfigCommand;ackSeq?:number;ackVersion?:number;ackJournalSeq?:number|null};
type JournalHead={transactionId:string;revision:JournalRevision};
type ConfigHead={key:string;revision:ConfigRevision};
const STORE=['meta','journal','journalHeads','journalOutbox','configuration','configHeads','configReceipts','configOutbox'];

function request<T>(r:IDBRequest<T>):Promise<T>{return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function done(t:IDBTransaction):Promise<void>{return new Promise((resolve,reject)=>{t.oncomplete=()=>resolve();t.onabort=()=>reject(t.error??new Error('transaction-aborted'));t.onerror=()=>{};});}
function stableValue(value:unknown):unknown{
  if(Array.isArray(value))return value.map(stableValue);
  if(value!==null&&typeof value==='object')return Object.fromEntries(Object.keys(value as Record<string,unknown>).sort().map(key=>[key,stableValue((value as Record<string,unknown>)[key])]));
  return value;
}
function receiptKey(actor:string,operationId:string):string{return JSON.stringify([actor,operationId]);}
function journalMatches(p:PendingJournal,r:JournalRevision):boolean{
  const c=p.command,id=c.kind==='save'?c.event.id:c.transactionId;
  return r.commitSeq===p.ackSeq&&r.revision===p.ackRevision&&r.transactionId===id&&r.revision===c.expectedRevision+1&&(c.kind==='save'?r.status==='active'&&JSON.stringify(r.event)===JSON.stringify(c.event):r.status==='deleted');
}
function configMatches(p:PendingConfig,r:ConfigRevision):boolean{
  return r.seq===p.ackSeq&&r.version===p.ackVersion&&r.command.operationId===p.operationId&&JSON.stringify(r.command)===JSON.stringify(p.command)&&r.journalSeq===p.ackJournalSeq;
}
export function parseConfigRevision(input:unknown,accounts:ReadonlyMap<string,Account>):ConfigRevision{
  const v=record(input);keys(v,['seq','version','actor','hash','command','recordedAt','journalBasis','journalSeq']);
  const seq=integer(v.seq,1),version=integer(v.version,1),actor=identifier(v.actor);
  requireValid(typeof v.hash==='string'&&/^[a-f0-9]{64}$/.test(v.hash),'invalid-config-hash');
  requireValid(typeof v.recordedAt==='string','invalid-config-clock');
  const recordedAt=timestamp(v.recordedAt),journalBasis=integer(v.journalBasis,0),journalSeq=v.journalSeq===null?null:integer(v.journalSeq,1);
  const command=parseConfigCommand(v.command,accounts);
  requireValid(JSON.stringify(stableValue(command))===JSON.stringify(stableValue(v.command)),'noncanonical-config-command');
  requireValid(command.value.kind==='observation'||journalSeq===null,'unexpected-config-journal-link');
  if(journalSeq!==null)requireValid(command.value.kind==='observation'&&journalSeq===journalBasis+1,'invalid-config-journal-link');
  return {seq,version,actor,hash:v.hash,command,recordedAt,journalBasis,journalSeq};
}
export function parseSnapshot(input:unknown,journalCursor:number,configCursor:number):SnapshotPage{
  integer(journalCursor,0);integer(configCursor,0);
  const v=record(input);keys(v,['status','basis','accounts','journal','configuration']);
  requireValid(v.status==='ok'&&Array.isArray(v.accounts),'invalid-snapshot');
  const basis=record(v.basis);keys(basis,['journalSeq','configSeq']);
  const journalSeq=integer(basis.journalSeq,0),configSeq=integer(basis.configSeq,0);
  requireValid(journalSeq>=journalCursor&&configSeq>=configCursor,'snapshot-basis-behind-cursor');
  const accounts=accountIndex(v.accounts).values();
  const accountList=[...accounts];
  // The deployed snapshot envelope has status; its nested journal page omits it.
  const rawJournal=record(v.journal);
  const journal=parsePage(rawJournal.status===undefined?{...rawJournal,status:'ok'}:rawJournal,journalCursor);
  const rawConfig=record(v.configuration);keys(rawConfig,['changes','nextCursor','hasMore']);
  requireValid(Array.isArray(rawConfig.changes)&&rawConfig.changes.length<=200&&typeof rawConfig.hasMore==='boolean','invalid-config-page');
  const accountMap=accountIndex(accountList);
  const changes=rawConfig.changes.map(x=>parseConfigRevision(x,accountMap));
  const nextCursor=integer(rawConfig.nextCursor,0);
  requireValid(changes.every((r,i)=>r.seq===configCursor+i+1)&&nextCursor===configCursor+changes.length&&nextCursor<=configSeq&&rawConfig.hasMore===(nextCursor<configSeq),'invalid-config-cursor');
  requireValid(journal.nextCursor<=journalSeq&&journal.hasMore===(journal.nextCursor<journalSeq),'invalid-journal-basis');
  return {status:'ok',basis:{journalSeq,configSeq},accounts:accountList,journal,configuration:{changes,nextCursor,hasMore:rawConfig.hasMore}};
}

/** Browser replica for the V2 journal and configuration streams.
 * Reports are exposed only at a server-issued two-stream consistent cut. */
export class FinancialReplica {
  private constructor(private readonly db:IDBDatabase){}
  static async open(environment:string,actor:string):Promise<FinancialReplica>{
    requireValid(/^staging-[A-Za-z0-9_-]+$/.test(environment),'unsafe-environment');identifier(actor);
    const name=JSON.stringify(['budget-v2-finance',environment,actor]),r=indexedDB.open(name,2);
    r.onupgradeneeded=()=>{
      const db=r.result;
      if(!db.objectStoreNames.contains('meta'))db.createObjectStore('meta');
      if(!db.objectStoreNames.contains('journal'))db.createObjectStore('journal',{keyPath:'commitSeq'});
      if(!db.objectStoreNames.contains('journalHeads'))db.createObjectStore('journalHeads',{keyPath:'transactionId'});
      if(!db.objectStoreNames.contains('journalOutbox'))db.createObjectStore('journalOutbox',{keyPath:'operationId'}).createIndex('ackSeq','ackSeq',{unique:true});
      const configuration=db.createObjectStore('configuration',{keyPath:'seq'});
      if(!configuration.indexNames.contains('journalSeq'))configuration.createIndex('journalSeq','journalSeq',{unique:false});
      if(!db.objectStoreNames.contains('configHeads'))db.createObjectStore('configHeads',{keyPath:'key'});
      if(!db.objectStoreNames.contains('configReceipts'))db.createObjectStore('configReceipts',{keyPath:'receiptKey'});
      if(!db.objectStoreNames.contains('configOutbox'))db.createObjectStore('configOutbox',{keyPath:'operationId'}).createIndex('ackSeq','ackSeq',{unique:true});
    };
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      let settled=false;const timer=window.setTimeout(()=>{if(settled)return;settled=true;reject(new Error('local-database-open-timeout'));},15000);
      r.onblocked=()=>{if(settled)return;settled=true;window.clearTimeout(timer);reject(new Error('local-database-upgrade-blocked'));};
      r.onerror=()=>{if(settled)return;settled=true;window.clearTimeout(timer);reject(r.error??new Error('local-database-open-failed'));};
      r.onsuccess=()=>{const opened=r.result;if(settled){opened.close();return;}settled=true;window.clearTimeout(timer);opened.onversionchange=()=>opened.close();resolve(opened);};
    });
    return new FinancialReplica(db);
  }
  close():void{this.db.close();}
  private async tx<T>(stores:string[],mode:IDBTransactionMode,work:(t:IDBTransaction)=>Promise<T>):Promise<T>{
    const t=this.db.transaction(stores,mode),complete=done(t);void complete.catch(()=>{});
    try{const value=await work(t);await complete;return value;}catch(e){try{t.abort();}catch{}await complete.catch(()=>{});throw e;}
  }
  async cursors():Promise<{journal:number;configuration:number}>{
    return this.tx(['meta'],'readonly',async t=>({journal:integer((await request(t.objectStore('meta').get('journalCursor')))??0,0),configuration:integer((await request(t.objectStore('meta').get('configCursor')))??0,0)}));
  }
  async accounts():Promise<readonly Account[]>{
    return this.tx(['meta'],'readonly',async t=>{const v=await request(t.objectStore('meta').get('accounts'));return Array.isArray(v)?[...accountIndex(v).values()]:[];});
  }
  async consistentCut():Promise<SnapshotCut|null>{
    return this.tx(['meta'],'readonly',async t=>{const v=await request(t.objectStore('meta').get('consistentCut'));if(v===undefined)return null;const x=record(v);return {journalSeq:integer(x.journalSeq,0),configSeq:integer(x.configSeq,0)};});
  }
  async enqueueJournal(input:unknown):Promise<void>{
    const command=parseCommand(input),operationId=command.operationId;
    await this.tx(['journalOutbox'],'readwrite',async t=>{const s=t.objectStore('journalOutbox'),prior=await request(s.get(operationId)) as PendingJournal|undefined;requireValid(!prior||JSON.stringify(prior.command)===JSON.stringify(command),'operation-id-reuse');if(!prior)await request(s.add({operationId,command}));});
  }
  async pendingJournal():Promise<readonly PendingJournal[]>{
    return this.tx(['journalOutbox'],'readonly',async t=>await request(t.objectStore('journalOutbox').getAll()) as PendingJournal[]);
  }
  async acknowledgeJournal(input:Receipt):Promise<void>{
    const a=record(input);keys(a,['status','operationId','commitSeq','revision']);requireValid(a.status==='committed','invalid-receipt');
    const operationId=identifier(a.operationId),ackSeq=integer(a.commitSeq,1),ackRevision=integer(a.revision,1);
    await this.tx(['journalOutbox','journal','meta'],'readwrite',async t=>{
      const q=t.objectStore('journalOutbox'),p=await request(q.get(operationId)) as PendingJournal|undefined;if(!p)return;
      requireValid(ackRevision===p.command.expectedRevision+1&&(p.ackSeq===undefined||(p.ackSeq===ackSeq&&p.ackRevision===ackRevision)),'receipt-mismatch');
      const next={...p,ackSeq,ackRevision},cursor=integer((await request(t.objectStore('meta').get('journalCursor')))??0,0);
      if(ackSeq<=cursor){const r=await request(t.objectStore('journal').get(ackSeq)) as JournalRevision|undefined;requireValid(r&&journalMatches(next,r),'receipt-revision-mismatch');await request(q.delete(operationId));}
      else await request(q.put(next));
    });
  }
  async enqueueConfig(input:unknown):Promise<void>{
    const accounts=accountIndex(await this.accounts());requireValid(accounts.size>0,'accounts-not-synced');
    const command=parseConfigCommand(input,accounts),operationId=command.operationId;
    await this.tx(['configOutbox'],'readwrite',async t=>{const s=t.objectStore('configOutbox'),prior=await request(s.get(operationId)) as PendingConfig|undefined;requireValid(!prior||JSON.stringify(prior.command)===JSON.stringify(command),'operation-id-reuse');if(!prior)await request(s.add({operationId,command}));});
  }
  async pendingConfig():Promise<readonly PendingConfig[]>{
    return this.tx(['configOutbox'],'readonly',async t=>await request(t.objectStore('configOutbox').getAll()) as PendingConfig[]);
  }
  async acknowledgeConfig(input:ConfigReceipt):Promise<void>{
    const a=record(input);keys(a,['status','operationId','seq','version','journalSeq']);requireValid(a.status==='committed','invalid-config-receipt');
    const operationId=identifier(a.operationId),ackSeq=integer(a.seq,1),ackVersion=integer(a.version,1),ackJournalSeq=a.journalSeq===null?null:integer(a.journalSeq,1);
    await this.tx(['configOutbox','configuration','journal','meta'],'readwrite',async t=>{
      const q=t.objectStore('configOutbox'),p=await request(q.get(operationId)) as PendingConfig|undefined;if(!p)return;
      requireValid(ackVersion===p.command.expectedVersion+1&&(p.ackSeq===undefined||(p.ackSeq===ackSeq&&p.ackVersion===ackVersion&&p.ackJournalSeq===ackJournalSeq)),'config-receipt-mismatch');
      const next={...p,ackSeq,ackVersion,ackJournalSeq};
      const meta=t.objectStore('meta'),cc=integer((await request(meta.get('configCursor')))??0,0),jc=integer((await request(meta.get('journalCursor')))??0,0);
      if(ackSeq<=cc){
        const r=await request(t.objectStore('configuration').get(ackSeq)) as ConfigRevision|undefined;
        requireValid(r&&configMatches(next,r),'config-revision-mismatch');
        if(ackJournalSeq===null||ackJournalSeq<=jc){if(ackJournalSeq!==null)await this.assertLinkedJournal(t,ackJournalSeq,r);await request(q.delete(operationId));}
        else await request(q.put(next));
      }else await request(q.put(next));
    });
  }
  private async assertLinkedJournal(t:IDBTransaction,seq:number,config:ConfigRevision):Promise<void>{
    const linked=await request(t.objectStore('journal').get(seq)) as JournalRevision|undefined;
    requireValid(linked?.status==='active'&&linked.event.kind==='reconciliation'&&config.command.value.kind==='observation'&&linked.event.id===config.command.value.observation.id,'config-journal-link-mismatch');
  }
  async applySnapshot(input:unknown,fromJournal:number,fromConfig:number):Promise<void>{
    const page=parseSnapshot(input,fromJournal,fromConfig);
    await this.tx(STORE,'readwrite',async t=>{
      const meta=t.objectStore('meta');
      const journalCursor=integer((await request(meta.get('journalCursor')))??0,0),configCursor=integer((await request(meta.get('configCursor')))??0,0);
      requireValid(journalCursor===fromJournal&&configCursor===fromConfig,'stale-snapshot');
      const oldAccounts=await request(meta.get('accounts')) as Account[]|undefined;
      if(oldAccounts)requireValid(JSON.stringify(oldAccounts)===JSON.stringify(page.accounts),'account-catalogue-changed');
      else await request(meta.put(page.accounts,'accounts'));
      const journal=t.objectStore('journal'),journalHeads=t.objectStore('journalHeads'),journalOutbox=t.objectStore('journalOutbox');
      for(const r of page.journal.changes){
        const old=await request(journalHeads.get(r.transactionId)) as JournalHead|undefined,prior=old?.revision;
        requireValid(r.revision===(prior?.revision??0)+1&&prior?.status!=='deleted'&&(r.status!=='deleted'||prior),'invalid-revision-chain');
        await request(journal.add(r));await request(journalHeads.put({transactionId:r.transactionId,revision:r}));
        const pending=await request(journalOutbox.index('ackSeq').get(r.commitSeq)) as PendingJournal|undefined;
        if(pending){requireValid(journalMatches(pending,r),'receipt-revision-mismatch');await request(journalOutbox.delete(pending.operationId));}
      }
      const configStore=t.objectStore('configuration'),configHeads=t.objectStore('configHeads'),configReceipts=t.objectStore('configReceipts'),configOutbox=t.objectStore('configOutbox');
      const existing=await request(configHeads.getAll()) as ConfigHead[],latest=new Map(existing.map(x=>[x.key,x.revision]));
      let lastBasis=integer((await request(meta.get('configJournalBasis')))??0,0);
      for(let index=0;index<page.configuration.changes.length;index++){
        const r=page.configuration.changes[index]!;
        const key=configKey(r.command.value),prior=latest.get(key),expected=(prior?.version??0)+1;
        requireValid(r.seq===configCursor+index+1&&r.version===expected&&r.command.expectedVersion===expected-1&&r.journalBasis>=lastBasis&&r.journalBasis<=page.basis.journalSeq,'invalid-config-history');
        validateConfigChange(r.command.value,latest);
        const rk=receiptKey(r.actor,r.command.operationId),seen=await request(configReceipts.get(rk));
        requireValid(!seen,'duplicate-config-operation');
        await request(configStore.add(r));await request(configHeads.put({key,revision:r}));await request(configReceipts.add({receiptKey:rk,hash:r.hash,seq:r.seq}));
        latest.set(key,r);lastBasis=r.journalSeq??r.journalBasis;
        if(r.journalSeq!==null&&r.journalSeq<=page.journal.nextCursor)await this.assertLinkedJournal(t,r.journalSeq,r);
        const pending=await request(configOutbox.get(r.command.operationId)) as PendingConfig|undefined;
        if(pending&&pending.ackSeq!==undefined){requireValid(configMatches(pending,r),'config-revision-mismatch');if(r.journalSeq===null||r.journalSeq<=page.journal.nextCursor){if(r.journalSeq!==null)await this.assertLinkedJournal(t,r.journalSeq,r);await request(configOutbox.delete(pending.operationId));}}
        const byAck=await request(configOutbox.index('ackSeq').get(r.seq)) as PendingConfig|undefined;
        if(byAck){requireValid(configMatches(byAck,r),'config-revision-mismatch');if(r.journalSeq===null||r.journalSeq<=page.journal.nextCursor){if(r.journalSeq!==null)await this.assertLinkedJournal(t,r.journalSeq,r);await request(configOutbox.delete(byAck.operationId));}}
      }
      const nextJournal=page.journal.nextCursor,nextConfig=page.configuration.nextCursor;
      await request(meta.put(nextJournal,'journalCursor'));await request(meta.put(nextConfig,'configCursor'));await request(meta.put(lastBasis,'configJournalBasis'));
      const linkedConfigs=await request(configStore.index('journalSeq').getAll(IDBKeyRange.upperBound(nextJournal))) as ConfigRevision[];
      for(const revision of linkedConfigs)if(revision.journalSeq!==null)await this.assertLinkedJournal(t,revision.journalSeq,revision);
      if(nextJournal===page.basis.journalSeq&&nextConfig===page.basis.configSeq)await request(meta.put(page.basis,'consistentCut'));
      // A configuration acknowledgement may have arrived before its linked reconciliation row.
      const waiting=await request(configOutbox.getAll()) as PendingConfig[];
      for(const p of waiting)if(p.ackSeq!==undefined&&p.ackJournalSeq!==null&&p.ackJournalSeq!==undefined&&p.ackJournalSeq<=nextJournal&&p.ackSeq<=nextConfig){
        const r=await request(configStore.get(p.ackSeq)) as ConfigRevision|undefined;requireValid(r&&configMatches(p,r),'config-revision-mismatch');await this.assertLinkedJournal(t,p.ackJournalSeq,r);await request(configOutbox.delete(p.operationId));
      }
    });
  }
  async model():Promise<ReplicaModel|null>{
    const cut=await this.consistentCut();if(!cut)return null;
    return this.tx(['meta','journal','configuration'],'readonly',async t=>{
      const accounts=await request(t.objectStore('meta').get('accounts')) as Account[]|undefined;requireValid(Array.isArray(accounts),'accounts-not-synced');
      const journal=(await request(t.objectStore('journal').getAll()) as JournalRevision[]).filter(x=>x.commitSeq<=cut.journalSeq);
      const configuration=(await request(t.objectStore('configuration').getAll()) as ConfigRevision[]).filter(x=>x.seq<=cut.configSeq);
      return {cut,accounts:accountIndex(accounts),journal,configuration};
    });
  }
  async pendingCounts():Promise<{journal:number;configuration:number}>{
    return this.tx(['journalOutbox','configOutbox'],'readonly',async t=>({journal:await request(t.objectStore('journalOutbox').count()),configuration:await request(t.objectStore('configOutbox').count())}));
  }
}
