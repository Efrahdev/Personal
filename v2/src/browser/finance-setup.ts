/** Finance-only setup forms. The browser previews commands; V2's outbox and server remain authoritative. */
import {planReconciliation} from '../application/reconciliation.js';
import {calendarDate,type CalendarDate} from '../domain/date.js';
import {cardConfig,configAt,configKey,parseConfigCommand,validateConfigChange,type ConfigCommand,type ConfigValue} from '../domain/financial-config.js';
import type {Account} from '../domain/contracts.js';
import {identifier,requireValid} from '../domain/validation.js';
import {paise,parseINR} from '../domain/money.js';
import type {ReplicaModel} from './financial-replica.js';

export type FinanceSetupRequest={kind:'balance'|'card-window';accountId:string;windowId?:string};
interface ChangeIds {operationId:string;observationId:string;capturedAt:string}
const h=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const read=(form:Pick<FormData,'get'>,name:string)=>String(form.get(name)??'').trim();
export const financeSetupActions={balance:'record-balance',cardWindow:'manage-card-window'} as const;
function accountFor(model:ReplicaModel,request:FinanceSetupRequest):Account {
  const a=model.accounts.get(request.accountId);
  requireValid(a&&!a.archived&&(a.kind==='asset'||a.kind==='liability'),'invalid-balance-account');
  if(request.kind==='card-window')requireValid(a.kind==='liability'&&a.purpose==='card','not-card-account');
  return a;
}
function tomorrowOf(input:CalendarDate):CalendarDate {
  const t=new Date(input+'T00:00:00.000Z');
  t.setUTCDate(t.getUTCDate()+1);
  return calendarDate(t.toISOString().slice(0,10));
}
function lastOf<T>(x:readonly T[]):T|undefined{return x[x.length-1];}
function equityOptions(model:ReplicaModel):Account[]{return [...model.accounts.values()].filter(a=>a.kind==='equity'&&!a.archived);}
function windowsFor(model:ReplicaModel,cardId:string){
  return cardConfig(model.configuration,cardId,model.cut.configSeq).windows.sort((a,b)=>a.start.localeCompare(b.start));
}
function configBasis(model:ReplicaModel,form:Pick<FormData,'get'>):void{
  requireValid(read(form,'journalBasis')===String(model.cut.journalSeq)&&read(form,'configBasis')===String(model.cut.configSeq),'balance-or-statement-changed-reopen');
}
function windowChange(model:ReplicaModel,a:Account,request:FinanceSetupRequest,form:Pick<FormData,'get'>):ConfigValue{
  const windows=windowsFor(model,a.id);
  const old=request.windowId===undefined?undefined:windows.find(w=>w.id===request.windowId);
  requireValid(request.windowId===undefined||old,'unknown-statement-window');
  const dueDate=calendarDate(read(form,'dueDate'));
  if(old)return {kind:'card-window',cardId:a.id,window:{...old,dueDate,ruleVersion:old.ruleVersion+1}};
  const start=calendarDate(read(form,'start')),statementDate=calendarDate(read(form,'statementDate'));
  requireValid(start<=statementDate&&statementDate<dueDate,'invalid-statement-window');
  requireValid(windows.every(w=>w.statementDate<start||w.start>statementDate),'overlapping-statement-window');
  const prior=lastOf(windows.filter(w=>w.statementDate<start)),next=windows.find(w=>w.start>statementDate);
  if(prior)requireValid(tomorrowOf(prior.statementDate)===start,'statement-start-must-follow-previous-close');
  if(next)requireValid(tomorrowOf(statementDate)===next.start,'statement-end-must-precede-next-start');
  const ruleVersion=Math.max(0,...windows.map(w=>w.ruleVersion))+1;
  return {kind:'card-window',cardId:a.id,window:{id:statementDate,start,statementDate,dueDate,ruleVersion}};
}

/** Use only after a form is submitted in an authenticated, consistent V2 staging workspace. */
export function financeSetupCommand(model:ReplicaModel,today:CalendarDate,request:FinanceSetupRequest,
  form:Pick<FormData,'get'>,ids:ChangeIds):ConfigCommand{
  configBasis(model,form);const a=accountFor(model,request);let value:ConfigValue;
  if(request.kind==='card-window'){
    value=windowChange(model,a,request,form);
  }else{
    const eq=read(form,'equityAccount'),accounts=equityOptions(model);
    requireValid(accounts.some(x=>x.id===eq),'select-an-active-reconciliation-account');
    const date=calendarDate(read(form,'effectiveDate')),raw=parseINR(read(form,'observed'));
    const direction=read(form,'liabilityDirection');
    if(a.kind==='liability')requireValid(raw>=0&&(direction==='owed'||direction==='credit'),'choose-owed-or-credit');
    const observed=a.kind==='liability'&&direction==='owed'?paise(-raw):raw;
    const observation={id:identifier(ids.observationId),accountId:a.id,date,capturedAt:ids.capturedAt,coveredThroughSeq:model.cut.journalSeq,observed};
    const statementId=a.purpose==='card'?read(form,'statementId'):undefined;
    if(a.purpose==='card')requireValid(statementId&&windowsFor(model,a.id).some(w=>w.id===statementId&&w.start<=date),'select-a-known-statement-covering-or-before-the-observation');
    planReconciliation(model.journal,model.accounts,observation,eq,today);
    value={kind:'observation',observation,equityAccount:eq,...(statementId===undefined?{}:{statementId})};
  }
  const latest=configAt(model.configuration,model.cut.configSeq),expectedVersion=latest.get(configKey(value))?.version??0;
  const command=parseConfigCommand({operationId:ids.operationId,expectedVersion,value},model.accounts);
  validateConfigChange(command.value,latest);
  return command;
}
export function renderFinanceSetupDialog(model:ReplicaModel,today:CalendarDate,request:FinanceSetupRequest,readOnlyMode=false):string{
  const a=accountFor(model,request);
  const windows=windowsFor(model,a.id);
  const current=request.windowId?windows.find(w=>w.id===request.windowId):undefined;
  const equity=equityOptions(model);
  const firstStart=windows.length?tomorrowOf(lastOf(windows)!.statementDate):'';
  const hasBalanceInputs=equity.length>0&&(a.purpose!=='card'||windows.length>0);
  const balance=request.kind==='balance';
  const labels=balance?(a.purpose==='card'?'Record card balance':'Record balance'):(current?'Update statement due date':'Add statement window');
  const obs='<label><span>Balance date</span><input required name="effectiveDate" type="date" value="'+h(today)+'" max="'+h(today)+'"></label>'+
    '<label><span>'+(a.kind==='liability'?'Amount (₹)':'Observed balance (₹)')+'</span><input name="observed" placeholder="0.00" type="text" inputmode="decimal" autocomplete="off" required></label>'+
    (a.kind==='liability'?'<label><span>Balance type</span><select name="liabilityDirection"><option value="owed">Amount owed</option><option value="credit">Credit balance</option></select></label>':'')+
    (a.purpose==='card'?'<label><span>Apply correction to statement</span><select required name="statementId"><option value="">Choose a statement</option>'+windows.map(w=>'<option value="'+h(w.id)+'">'+h(w.statementDate)+' · due '+h(w.dueDate)+'</option>').join('')+'</select></label>':'')+
    '<label><span>Reconciliation account</span><select required name="equityAccount">'+(equity.length===1?'':'<option value="">Choose an account</option>')+
    equity.map(r=>'<option value="'+h(r.id)+'">'+h(r.name)+'</option>').join('')+'</select></label>'+
    '<p class="full-field form-hint">Use the observed balance at the end of the selected date. This records a balance check, not income or spending.</p>'+
    (!hasBalanceInputs?'<p class="warning-note">'+(equity.length===0?'No active reconciliation account is configured.':'Configure a statement window before recording a card balance.')+'</p>':'');
  const statement=(current?'<p>Statement closed '+h(current.statementDate)+'. The period cannot be changed.</p>':
    '<label><span>Starts on</span><input required type="date" name="start" value="'+h(firstStart)+'"></label>'+
    '<label><span>Statement date</span><input required type="date" name="statementDate"></label>')+
    '<label><span>Payment due date</span><input required type="date" name="dueDate" value="'+h(current?.dueDate)+'"></label>'+
    '<p class="full-field form-hint">Enter the dates from your issuer. No historical statement boundary will be overwritten and future windows are not guessed.</p>';
  return '<dialog id="finance-setup-dialog" class="modal entry-dialog" aria-labelledby="finance-setup-title"><form data-form="finance-setup">'+
    '<input type="hidden" name="journalBasis" value="'+model.cut.journalSeq+'"><input type="hidden" name="configBasis" value="'+model.cut.configSeq+'">'+
    '<div class="modal-head"><div><div class="eyebrow">'+h(a.name)+'</div><h2 id="finance-setup-title">'+labels+'</h2></div></div>'+
    '<div class="form-grid">'+(balance?obs:statement)+(readOnlyMode?'<p class="full-field form-hint">Read-only preview. Changes are not saved.</p>':'')+'</div>'+
    '<div class="modal-actions"><button type="button" class="secondary" data-act="close-finance-setup">Cancel</button>'+
    '<button type="submit" class="primary"'+(readOnlyMode||(balance&&!hasBalanceInputs)?' disabled':'')+'>'+(balance?'Record balance':'Save statement')+'</button></div></form></dialog>';
}

export function financeSetupError(error:unknown):string{
  const code=error instanceof Error?error.message:'';
  const messages:Record<string,string>={
    'balance-or-statement-changed-reopen':'Your data changed while this form was open. Close it and reopen before saving.',
    'invalid-balance-account':'Choose an active bank, cash, investment or liability account.',
    'select-an-active-reconciliation-account':'Select an active reconciliation account.',
    'choose-owed-or-credit':'Enter a nonnegative amount and choose whether it is owed or a credit.',
    'select-a-known-statement-covering-or-before-the-observation':'Choose an existing statement that had started by the balance date.',
    'future-observation':'A balance observation can’t be dated in the future.',
    'invalid-statement-window':'The due date must be after the statement date, and the period must start on or before the statement date.',
    'overlapping-statement-window':'These dates overlap a saved statement. Check the existing dates and try again.',
    'statement-start-must-follow-previous-close':'Start the statement the day after the previous one closes.',
    'statement-end-must-precede-next-start':'End this statement the day before the next one starts.',
    'unknown-statement-window':'That statement could not be found. Close and reopen this form.',
    'Expected YYYY-MM-DD':'Enter a date for each required field.',
    'Invalid calendar date':'Check the dates and try again.',
    'Expected decimal INR with at most two fractional digits':'Enter an amount in rupees with no more than two decimal places.',
    'Unsafe paise amount':'The amount is too large to save safely.'
  };
  return messages[code]??'Could not save. Your balance or statement has not been confirmed.';
}
