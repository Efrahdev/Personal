import type { Account } from './contracts.js';
import { calendarDate, type CalendarDate } from './date.js';
import { paise } from './money.js';
import type { AllocationSnapshot, ExpenseGroup, WealthPolicy } from './reporting.js';
import type { StatementWindow } from './card-statements.js';
import type { BalanceObservation } from '../application/reconciliation.js';
import { timestamp } from '../application/commit-plan.js';
import { identifier, integer, keys, record, requireValid, ValidationError } from './validation.js';

export type ConfigValue =
  | { kind:'budget'; snapshot:AllocationSnapshot }
  | { kind:'wealth-policy'; effectiveFrom:CalendarDate; policy:WealthPolicy }
  | { kind:'card-window'; cardId:string; window:StatementWindow }
  | { kind:'observation'; observation:BalanceObservation; equityAccount:string; statementId?:string }
  | { kind:'reminder-state'; identity:ReminderIdentity; dismissed:boolean; done:boolean; snoozeUntil:number|null }
  | { kind:'reminder-intent'; identity:ReminderIdentity; slot:string };
export interface ReminderIdentity {cardId:string;statementId:string;due:CalendarDate;recipientId:string;}
export const reminderKey=(v:ReminderIdentity)=>JSON.stringify([v.cardId,v.statementId,v.due,v.recipientId]);
export const intentKey=(v:ReminderIdentity,slot:string)=>JSON.stringify([reminderKey(v),slot,'push']);
export interface ConfigCommand {operationId:string; expectedVersion:number; value:ConfigValue;}
export interface ConfigRevision {seq:number; version:number; actor:string; hash:string; command:ConfigCommand; recordedAt:string; journalBasis:number; journalSeq:number|null;}
export interface Configuration {history:readonly ConfigRevision[];latest:ReadonlyMap<string,ConfigRevision>;receipts:ReadonlyMap<string,ConfigRevision>;nextSeq:number;}
const date=(v:unknown)=>{requireValid(typeof v==='string','invalid-date');try{return calendarDate(v);}catch{throw new ValidationError('invalid-date');}};
const bool=(v:unknown)=>{requireValid(typeof v==='boolean','invalid-boolean');return v;};
const signed=(v:unknown)=>{requireValid(typeof v==='number'&&Number.isSafeInteger(v),'invalid-amount');return paise(v);};
export function configKey(v:ConfigValue):string {
  switch(v.kind){case 'budget':return JSON.stringify([v.kind,v.snapshot.period.id]);case 'wealth-policy':return JSON.stringify([v.kind,v.policy.accountId,v.effectiveFrom]);case 'card-window':return JSON.stringify([v.kind,v.cardId,v.window.id]);case 'observation':return JSON.stringify([v.kind,v.observation.id]);case 'reminder-state':return JSON.stringify([v.kind,reminderKey(v.identity)]);case 'reminder-intent':return JSON.stringify([v.kind,intentKey(v.identity,v.slot)]);}
}
export function parseConfigCommand(input:unknown,accounts:ReadonlyMap<string,Account>):ConfigCommand {
  const c=record(input);keys(c,['operationId','expectedVersion','value']);const v=record(c.value),base={operationId:identifier(c.operationId),expectedVersion:integer(c.expectedVersion,0)};let value:ConfigValue;
  switch(v.kind){
    case 'budget':{keys(v,['kind','snapshot']);const s=record(v.snapshot);keys(s,['period','allocations']);const p=record(s.period);keys(p,['id','start','end']);const period={id:identifier(p.id),start:date(p.start),end:date(p.end)};requireValid(period.start<=period.end,'invalid-period');requireValid(Array.isArray(s.allocations)&&s.allocations.length<=300,'invalid-allocations');const seen=new Set<string>();const allocations=s.allocations.map(raw=>{const a=record(raw);keys(a,['accountId','group','unplanned','amount']);const accountId=identifier(a.accountId),unplanned=bool(a.unplanned),amount=a.amount===null?null:paise(integer(a.amount,0));requireValid(accounts.get(accountId)?.kind==='expense'&&!seen.has(accountId),'invalid-allocation-account');seen.add(accountId);requireValid(typeof a.group==='string'&&['Fixed','Variable','Discretionary','Sinking'].includes(a.group)&&(!unplanned||amount===0),'invalid-allocation');return {accountId,group:a.group as ExpenseGroup,unplanned,amount};});value={kind:v.kind,snapshot:{period,allocations}};break;}
    case 'wealth-policy':{keys(v,['kind','effectiveFrom','policy']);const p=record(v.policy);keys(p,['accountId','counted','liquid','knownFrom']);const accountId=identifier(p.accountId),a=accounts.get(accountId);requireValid(a&&(a.kind==='asset'||a.kind==='liability'),'invalid-wealth-account');value={kind:v.kind,effectiveFrom:date(v.effectiveFrom),policy:{accountId,counted:bool(p.counted),liquid:bool(p.liquid),knownFrom:p.knownFrom===null?null:date(p.knownFrom)}};break;}
    case 'card-window':{keys(v,['kind','cardId','window']);const cardId=identifier(v.cardId),a=accounts.get(cardId),w=record(v.window);keys(w,['id','start','statementDate','dueDate','ruleVersion']);requireValid(a?.kind==='liability'&&a.purpose==='card','not-card-account');const window={id:identifier(w.id),start:date(w.start),statementDate:date(w.statementDate),dueDate:date(w.dueDate),ruleVersion:integer(w.ruleVersion,1)};requireValid(window.start<=window.statementDate&&window.statementDate<window.dueDate,'invalid-statement-window');value={kind:v.kind,cardId,window};break;}
    case 'observation':{keys(v,['kind','observation','equityAccount','statementId']);const o=record(v.observation);keys(o,['id','accountId','date','capturedAt','coveredThroughSeq','observed']);const accountId=identifier(o.accountId),a=accounts.get(accountId),equityAccount=identifier(v.equityAccount);requireValid(a&&(a.kind==='asset'||a.kind==='liability')&&accounts.get(equityAccount)?.kind==='equity','invalid-observation-account');requireValid(typeof o.capturedAt==='string','invalid-clock');const observation={id:identifier(o.id),accountId,date:date(o.date),capturedAt:timestamp(o.capturedAt),coveredThroughSeq:integer(o.coveredThroughSeq,0),observed:signed(o.observed)};const statementId=v.statementId===undefined?undefined:identifier(v.statementId);requireValid((a.purpose==='card')===(statementId!==undefined),'statement-assignment-required');value={kind:v.kind,observation,equityAccount,...(statementId===undefined?{}:{statementId})};break;}
    case 'reminder-state':case 'reminder-intent':{
      const i=record(v.identity);keys(i,['cardId','statementId','due','recipientId']);const identity={cardId:identifier(i.cardId),statementId:identifier(i.statementId),due:date(i.due),recipientId:identifier(i.recipientId)};requireValid(accounts.get(identity.cardId)?.purpose==='card','not-card-account');
      if(v.kind==='reminder-state'){keys(v,['kind','identity','dismissed','done','snoozeUntil']);value={kind:v.kind,identity,dismissed:bool(v.dismissed),done:bool(v.done),snoozeUntil:v.snoozeUntil===null?null:integer(v.snoozeUntil,0)};}
      else{keys(v,['kind','identity','slot']);requireValid(typeof v.slot==='string'&&/^\d{4}-\d{2}-\d{2}T(09|15|21)$/.test(v.slot),'invalid-slot');date(v.slot.slice(0,10));value={kind:v.kind,identity,slot:v.slot};}break;}
    default:throw new ValidationError('invalid-config-kind');
  }
  const out={...base,value};requireValid(JSON.stringify(out).length<=45000,'config-too-large');return out;
}
export function configAt(history:readonly ConfigRevision[],cutoff=Number.MAX_SAFE_INTEGER):ReadonlyMap<string,ConfigRevision>{integer(cutoff,0);const latest=new Map<string,ConfigRevision>();for(const r of history)if(r.seq<=cutoff)latest.set(configKey(r.command.value),r);return latest;}
export function validateConfigChange(value:ConfigValue,latest:ReadonlyMap<string,ConfigRevision>):void {
  const old=latest.get(configKey(value))?.command.value;
  switch(value.kind){
    case 'budget':{const p=value.snapshot.period;if(old?.kind==='budget')requireValid(JSON.stringify(old.snapshot.period)===JSON.stringify(p),'immutable-period-boundary');for(const r of latest.values()){const v=r.command.value;if(v.kind==='budget'&&v.snapshot.period.id!==p.id)requireValid(v.snapshot.period.end<p.start||v.snapshot.period.start>p.end,'overlapping-budget-period');}break;}
    case 'card-window':{const w=value.window;if(old?.kind==='card-window')requireValid(old.window.start===w.start&&old.window.statementDate===w.statementDate&&w.ruleVersion>=old.window.ruleVersion,'immutable-statement-boundary');for(const r of latest.values()){const v=r.command.value;if(v.kind==='card-window'&&v.cardId===value.cardId&&v.window.id!==w.id)requireValid(v.window.statementDate<w.start||v.window.start>w.statementDate,'overlapping-statement-window');}break;}
    case 'observation':requireValid(!old,'observation-id-used');if(value.statementId!==undefined)requireValid(latest.get(JSON.stringify(['card-window',value.observation.accountId,value.statementId])),'unknown-statement-window');break;
    case 'reminder-state':case 'reminder-intent':{const i=value.identity,w=latest.get(JSON.stringify(['card-window',i.cardId,i.statementId]))?.command.value;requireValid(w?.kind==='card-window'&&w.window.dueDate===i.due,'stale-reminder');if(value.kind==='reminder-intent')requireValid(!old,'intent-already-recorded');break;}
    case 'wealth-policy':break;
  }
}
export function reportingConfig(history:readonly ConfigRevision[],asOf:CalendarDate,cutoff=Number.MAX_SAFE_INTEGER){calendarDate(asOf);const latest=configAt(history,cutoff),policies=new Map<string,{effectiveFrom:CalendarDate;policy:WealthPolicy}>();let budget:AllocationSnapshot|null=null;for(const r of latest.values()){const v=r.command.value;if(v.kind==='budget'&&v.snapshot.period.start<=asOf&&v.snapshot.period.end>=asOf)budget=v.snapshot;if(v.kind==='wealth-policy'&&v.effectiveFrom<=asOf&&(!policies.has(v.policy.accountId)||policies.get(v.policy.accountId)!.effectiveFrom<v.effectiveFrom))policies.set(v.policy.accountId,v);}
  return {budget,policies:[...policies.values()].map(x=>x.policy)};
}
export function cardConfig(history:readonly ConfigRevision[],cardId:string,cutoff=Number.MAX_SAFE_INTEGER){const windows:StatementWindow[]=[],assignments:{transactionId:string;statementId:string}[]=[];for(const r of configAt(history,cutoff).values()){const v=r.command.value;if(v.kind==='card-window'&&v.cardId===cardId)windows.push(v.window);if(v.kind==='observation'&&v.observation.accountId===cardId&&v.statementId!==undefined&&r.journalSeq!==null)assignments.push({transactionId:v.observation.id,statementId:v.statementId});}return {windows,assignments};}

export function reminderConfig(history:readonly ConfigRevision[],recipientId:string){const states:{key:string;dismissed:boolean;done:boolean;snoozeUntil:number|null}[]=[],alreadyAttempted=new Set<string>();for(const r of configAt(history).values()){const v=r.command.value;if(v.kind==='reminder-state'&&v.identity.recipientId===recipientId)states.push({key:reminderKey(v.identity),dismissed:v.dismissed,done:v.done,snoozeUntil:v.snoozeUntil});if(v.kind==='reminder-intent'&&v.identity.recipientId===recipientId)alreadyAttempted.add(intentKey(v.identity,v.slot));}return {states,alreadyAttempted};}
