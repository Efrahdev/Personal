import type {ReplicaModel} from './financial-replica.js';
import {calendarDate,type CalendarDate} from '../domain/date.js';
import {cycleContaining,reportFinance} from '../domain/reporting.js';
import {cardConfig,reportingConfig} from '../domain/financial-config.js';
import {cardReport} from '../domain/card-statements.js';
import type {JournalRevision} from '../domain/contracts.js';
type Active=Extract<JournalRevision,{status:'active'}>;
export function periodFor(key:string){return cycleContaining(calendarDate(key+'-24'),25);}
const periodsMemo=new WeakMap<ReplicaModel,{today:CalendarDate;keys:readonly string[]}>();
export function periods(model:ReplicaModel,now:CalendarDate):readonly string[]{
 const cached=periodsMemo.get(model);if(cached?.today===now)return cached.keys;
 const keys=new Set([cycleContaining(now).id]);
 for(const v of model.configuration)if(v.seq<=model.cut.configSeq&&v.command.value.kind==='budget')keys.add(v.command.value.snapshot.period.id);
 for(const r of model.journal)if(r.commitSeq<=model.cut.journalSeq&&r.status==='active')keys.add(cycleContaining(r.event.date).id);
 const result=[...keys].sort().reverse();periodsMemo.set(model,{today:now,keys:result});return result;
}
export function asOfFor(key:string,now:CalendarDate){const p=periodFor(key);return p.end<now?p.end:now;}
const activeByModel=new WeakMap<ReplicaModel,Active[]>();
export function visibleJournal(model:ReplicaModel){
 let cached=activeByModel.get(model);if(cached)return cached;
 const latest=new Map<string,JournalRevision>();for(const row of model.journal){const old=latest.get(row.transactionId);if(row.commitSeq<=model.cut.journalSeq&&(!old||row.revision>old.revision))latest.set(row.transactionId,row);}
 cached=[...latest.values()].filter((r):r is Active=>r.status==='active').sort((a,b)=>b.event.date.localeCompare(a.event.date)||b.commitSeq-a.commitSeq);activeByModel.set(model,cached);return cached;
}
// Preserve original insertion order across edits; never read revisions past the model cut.
const addedMemo=new WeakMap<ReplicaModel,Map<string,number>>();
export function sortEntries(model:ReplicaModel,rows:Active[],order:'date'|'added'){
 let first=addedMemo.get(model);
 if(!first){first=new Map();for(const r of model.journal){if(r.commitSeq>model.cut.journalSeq)continue;const seq=first.get(r.transactionId);if(seq===undefined||seq>r.commitSeq)first.set(r.transactionId,r.commitSeq);}addedMemo.set(model,first);}
 const seq=first;
 return rows.sort((a,b)=>(order==='date'?b.event.date.localeCompare(a.event.date):0)||(seq.get(b.transactionId)??b.commitSeq)-(seq.get(a.transactionId)??a.commitSeq)||a.transactionId.localeCompare(b.transactionId));
}
export function filteredEntryTotals(rows:readonly Active[]){
 let spent=0n,income=0n,transfers=0n;
 for(const {event:e} of rows){switch(e.kind){case 'expense':spent+=BigInt(e.amount);break;case 'refund':spent-=BigInt(e.amount);break;case 'income':income+=BigInt(e.amount);break;case 'transfer':case 'card-payment':transfers+=BigInt(e.amount);break;}}
 const safe=(n:bigint)=>{const v=Number(n);return Number.isSafeInteger(v)?v:null;};
 return {spent:safe(spent),income:safe(income),transfers:safe(transfers)};
}
export function project(model:ReplicaModel,asOf:CalendarDate,withCards=true){
 const config=reportingConfig(model.configuration,asOf,model.cut.configSeq),cards=[...model.accounts.values()].filter(a=>a.kind==='liability'&&a.purpose==='card'&&!a.archived);
 const cardReports=(withCards?cards:[]).map(account=>{
  const c=cardConfig(model.configuration,account.id,model.cut.configSeq);
  try{return {account,report:c.windows.length&&c.windows.some(w=>w.start<=asOf&&asOf<=w.statementDate)?cardReport(model.journal,model.accounts,account.id,c.windows,c.assignments,asOf,model.cut.journalSeq):null,error:''};}
  catch(err){return {account,report:null,error:err instanceof Error?err.message:'statement-unavailable'};}
 });
 if(!config.budget)return {kind:'unconfigured' as const,asOf,config,cardReports};
 return {kind:'ready' as const,asOf,config,cardReports,report:reportFinance(model.journal,model.accounts,asOf,config.budget,config.policies,model.cut.journalSeq),transactions:visibleJournal(model)};
}
export type Projection=ReturnType<typeof project>;
const memo=new WeakMap<ReplicaModel,Map<string,Projection>>();
export function cachedProjection(model:ReplicaModel,asOf:CalendarDate,withCards=true):Projection{
 let map=memo.get(model);if(!map){map=new Map();memo.set(model,map);}
 const key=asOf+':'+withCards;const hit=map.get(key);if(hit)return hit;
 const value=project(model,asOf,withCards);if(map.size>=36)map.delete(map.keys().next().value!);map.set(key,value);return value;
}
