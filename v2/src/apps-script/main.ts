import {appsScriptHost,type ScriptServices} from '../infrastructure/apps-script-host.js';
import {DurableWriter,recoverFence,type DurableHost} from '../infrastructure/durable-writer.js';
import {ConfigWriter} from '../infrastructure/config-writer.js';
import {reportFinance} from '../domain/reporting.js';
import {cardReport} from '../domain/card-statements.js';
import {planCardReminders} from '../domain/reminders.js';
import {reportingConfig,cardConfig,reminderConfig} from '../domain/financial-config.js';
import {calendarDate,type CalendarDate} from '../domain/date.js';
import {ValidationError,requireValid} from '../domain/validation.js';
import type {Tab} from '../infrastructure/sheets-state.js';
import {parseApiRequest,type ApiRequest} from './protocol.js';

declare const LockService:ScriptServices['LockService'];
declare const PropertiesService:ScriptServices['PropertiesService'];
declare const Sheets:ScriptServices['Sheets'];
declare const Utilities:ScriptServices['Utilities']&{getUuid():string;formatDate(date:Date,zone:string,format:string):string};
declare const SpreadsheetApp:{getActiveSpreadsheet():{
 getId():string;getSpreadsheetTimeZone():string;
 getSheets():Array<{getName():string;getSheetId():number;getLastRow():number;getRange(a1:string):{getDisplayValues():string[][]}}>;
 getSheetByName(name:string):{getLastRow():number;getRange(a1:string):{getDisplayValues():string[][]}}|null;
}|null};
declare const Session:{getEffectiveUser():{getEmail():string};getActiveUser():{getEmail():string}};
declare const MailApp:{sendEmail(message:{to:string;subject:string;body:string}):void};
declare const ContentService:{MimeType:{JSON:unknown};createTextOutput(text:string):{setMimeType(mime:unknown):unknown}};
declare const Logger:{log(value:string):void};

const FORBIDDEN_HASHES=new Set([
 '8e33bfb8e58772a9bc44839f70cd61079717f62cdb78dcbb662de0da23e44d6e',
 'd3b58c8259137ca4e739a5d0fce03d900a366b8ed46126a4ad53879b9e0872f5',
 '32eefbd0949d9c60ba1ffdfac1fa7324e70977b1bc3c96f04a58077ce6f8badb',
 '6e3ecf79fd70ddd7e64de039d550a58a20b4fd29748f934cf5b056ed897a8693'
]);
const TABS=['Accounts','Transactions','Ledger','ChangeLog','Operations','Config','FinancialConfig'] as const;
const ACTOR='owner',LOGIN_TTL=10*60*1000,SESSION_TTL=30*24*60*60*1000;
const props=()=>PropertiesService.getScriptProperties();
const hex=(a:number[])=>a.map(n=>(n<0?n+256:n).toString(16).padStart(2,'0')).join('');
const sha256=(s:string)=>hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8));
const json=(v:unknown)=>ContentService.createTextOutput(JSON.stringify(v)).setMimeType(ContentService.MimeType.JSON);
const prop=(k:string)=>{const v=props().getProperty(k);requireValid(v!==null&&v.length>0,'staging-not-configured');return v;};

function runtimeConfig(){
 const p=props(),workbookId=prop('BUDGET_V2_STAGING_ID'),environment=prop('BUDGET_V2_ENVIRONMENT');
 const allSheetIds=JSON.parse(prop('BUDGET_V2_SHEET_IDS')) as Record<string,number>;
 const sheetId=(name:string)=>{const value=allSheetIds[name];requireValid(Number.isSafeInteger(value),'invalid-staging-sheet-id');return value as number;};
 const sheetIds:Record<Tab,number>={Accounts:sheetId('Accounts'),Transactions:sheetId('Transactions'),Ledger:sheetId('Ledger'),ChangeLog:sheetId('ChangeLog'),Operations:sheetId('Operations'),Config:sheetId('Config')};
 const metadataSheetId=Number(prop('BUDGET_V2_METADATA_SHEET_ID'));
 const forbiddenIds=JSON.parse(p.getProperty('BUDGET_V2_FORBIDDEN_IDS')||'[]') as string[];
 requireValid(/^staging-[A-Za-z0-9_-]+$/.test(environment)&&Number.isSafeInteger(metadataSheetId)&&Array.isArray(forbiddenIds)&&!FORBIDDEN_HASHES.has(sha256(workbookId))&&metadataSheetId===allSheetIds.FinancialConfig&&Object.keys(allSheetIds).length===TABS.length&&TABS.every(t=>Number.isSafeInteger(allSheetIds[t]))&&new Set(Object.values(allSheetIds)).size===TABS.length&&prop('BUDGET_V2_SCHEMA')==='v2-finance-2','invalid-staging-properties');
 return {workbookId,environment,forbiddenIds,sheetIds,metadataSheetId};
}
function createHost():DurableHost{return appsScriptHost({LockService,PropertiesService,Sheets,Utilities},runtimeConfig());}
function today():CalendarDate{return calendarDate(Utilities.formatDate(new Date(),prop('BUDGET_V2_TIME_ZONE'),'yyyy-MM-dd'));}
function readState(host:DurableHost){
 const acquired=host.lock();requireValid(acquired,'busy');
 try{const state=host.read();requireValid(recoverFence(host,state),'unresolved-commit');return state;}
 finally{host.unlock();}
}
function snapshot(host:DurableHost,journalCursor:number,configCursor:number,limit:number){
 const acquired=host.lock();requireValid(acquired,'busy');
 try{
  const state=host.read(),config=state.configuration;requireValid(config,'configuration-unavailable');requireValid(recoverFence(host,state),'unresolved-commit');
  const j=state.history.length,c=config.history.length;requireValid(journalCursor<=j&&configCursor<=c,'cursor-ahead');
  const journalChanges=state.history.slice(journalCursor,journalCursor+limit),configChanges=config.history.slice(configCursor,configCursor+limit);
  return {status:'ok',basis:{journalSeq:j,configSeq:c},accounts:[...state.accounts.values()],journal:{changes:journalChanges,nextCursor:journalCursor+journalChanges.length,hasMore:journalCursor+journalChanges.length<j},configuration:{changes:configChanges,nextCursor:configCursor+configChanges.length,hasMore:configCursor+configChanges.length<c}};
 }finally{host.unlock();}
}
function statusPayload(){
 const c=runtimeConfig(),state=readState(createHost()),p=props();
 return {ok:true,environment:c.environment,schema:p.getProperty('BUDGET_V2_SCHEMA'),timeZone:p.getProperty('BUDGET_V2_TIME_ZONE'),accountCount:state.accounts.size,journalRevisions:state.history.length,configurationRevisions:state.configuration?.history.length??0,journalCursor:state.nextSeq-1,configurationCursor:(state.configuration?.nextSeq??1)-1,configured:true};
}

/** Run once from the Apps Script editor opened from the synthetic staging workbook. */
export function setupBudgetV2Staging(){
 const ss=SpreadsheetApp.getActiveSpreadsheet();requireValid(ss,'open-staging-spreadsheet-first');
 const id=ss.getId();requireValid(!FORBIDDEN_HASHES.has(sha256(id)),'production-or-backup-workbook-forbidden');
 const sheets=ss.getSheets(),names=sheets.map(s=>s.getName());
 requireValid(names.length===TABS.length&&TABS.every(n=>names.includes(n)),'unexpected-staging-tabs');
 const byName=new Map(sheets.map(s=>[s.getName(),s])),config=byName.get('Config');requireValid(config,'missing-config-tab');
 const rows=config.getRange('A1:B5').getDisplayValues();
 requireValid(rows[0]?.[0]==='key'&&rows[0]?.[1]==='value'&&rows[1]?.[0]==='environment'&&/^staging-[A-Za-z0-9_-]+$/.test(rows[1]?.[1]??'')&&rows[2]?.[0]==='schema'&&rows[2]?.[1]==='v2-finance-2'&&rows[3]?.[0]==='nextSeq'&&rows[3]?.[1]==='1'&&rows[4]?.[0]==='nextConfigSeq'&&rows[4]?.[1]==='1'&&config.getLastRow()===5,'invalid-staging-config');
 const zone=ss.getSpreadsheetTimeZone();requireValid(zone==='Asia/Calcutta'||zone==='Asia/Kolkata','wrong-staging-time-zone');
 const accountSheet=byName.get('Accounts');requireValid(accountSheet&&accountSheet.getLastRow()===15,'invalid-synthetic-account-count');
 const accountRows=accountSheet.getRange('A2:A15').getDisplayValues();
 requireValid(accountRows.every(r=>{try{const account=JSON.parse(r[0]??'null');return typeof account?.name==='string'&&account.name.includes('(synthetic)');}catch{return false;}}),'non-synthetic-account-catalogue');
 for(const name of ['Transactions','Ledger','ChangeLog','Operations','FinancialConfig'])requireValid(byName.get(name)?.getLastRow()===1,'staging-workbook-not-empty');
 const owner=(Session.getEffectiveUser().getEmail()||Session.getActiveUser().getEmail()).trim().toLowerCase();
 requireValid(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner),'owner-email-unavailable');
 const environment=rows[1]?.[1]??'',p=props();
 requireValid(!p.getProperty('BUDGET_V2_STAGING_ID')||p.getProperty('BUDGET_V2_STAGING_ID')===id,'staging-workbook-already-pinned');
 requireValid(!p.getProperty('BUDGET_V2_OWNER_EMAIL')||p.getProperty('BUDGET_V2_OWNER_EMAIL')===owner,'staging-owner-mismatch');
 requireValid(!p.getProperty('BUDGET_V2_ENVIRONMENT')||p.getProperty('BUDGET_V2_ENVIRONMENT')===environment,'staging-environment-mismatch');
 const sheetIds:Record<string,number>={};for(const s of sheets)sheetIds[s.getName()]=s.getSheetId();
 p.setProperty('BUDGET_V2_STAGING_ID',id);
 p.setProperty('BUDGET_V2_ENVIRONMENT',environment);
 p.setProperty('BUDGET_V2_SHEET_IDS',JSON.stringify(sheetIds));
 p.setProperty('BUDGET_V2_METADATA_SHEET_ID',String(sheetIds.FinancialConfig));
 p.setProperty('BUDGET_V2_OWNER_EMAIL',owner);
 p.setProperty('BUDGET_V2_FORBIDDEN_IDS',p.getProperty('BUDGET_V2_FORBIDDEN_IDS')||'[]');
 p.setProperty('BUDGET_V2_SCHEMA','v2-finance-2');
 p.setProperty('BUDGET_V2_TIME_ZONE',zone);
 p.setProperty('BUDGET_V2_E2E_DATE',p.getProperty('BUDGET_V2_E2E_DATE')||Utilities.formatDate(new Date(),zone,'yyyy-MM-dd'));
 p.setProperty('BUDGET_V2_CONFIGURED_AT',new Date().toISOString());
 return {ok:true,environment,schema:'v2-finance-2',timeZone:zone,tabs:TABS,ownerConfigured:true,knownProductionAndBackupWorkbooksRejected:true};
}
export function getStagingStatus(){return statusPayload();}

function newToken(){return (Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase();}
function requestLogin(email:string){
 const p=props(),owner=prop('BUDGET_V2_OWNER_EMAIL');
 if(email.trim().toLowerCase()!==owner)return {ok:true,sent:true};
 const now=Date.now(),key='BUDGET_V2_LOGIN_RATE',raw=p.getProperty(key),rate=raw?JSON.parse(raw):{count:0,windowStart:now};
 if(now-rate.windowStart>60*60*1000){rate.count=0;rate.windowStart=now;}
 if(rate.count>=5)return {ok:true,sent:true};
 rate.count++;p.setProperty(key,JSON.stringify(rate));
 const code=newToken(),codeKey='BUDGET_V2_LOGIN:'+code;
 p.setProperty(codeKey,JSON.stringify({email:owner,expiresAt:now+LOGIN_TTL}));
 try{MailApp.sendEmail({to:owner,subject:'Budget V2 staging sign-in code',body:'Your Budget V2 staging sign-in code is:\n\n'+code+'\n\nIt expires in 10 minutes.'});}
 catch{p.deleteProperty(codeKey);throw new ValidationError('login-delivery-failed');}
 return {ok:true,sent:true};
}
function consumeLogin(code:string){
 const p=props(),key='BUDGET_V2_LOGIN:'+code,raw=p.getProperty(key);if(!raw)throw new ValidationError('invalid-login-code');
 p.deleteProperty(key);const data=JSON.parse(raw),owner=prop('BUDGET_V2_OWNER_EMAIL');
 requireValid(data.email===owner&&Number.isSafeInteger(data.expiresAt)&&data.expiresAt>Date.now(),'expired-login-code');
 const session=newToken(),expiresAt=Date.now()+SESSION_TTL;
 p.setProperty('BUDGET_V2_SESSION:'+session,JSON.stringify({email:owner,expiresAt}));
 return {ok:true,session,expiresAt};
}
function authenticate(session:string){
 const p=props(),key='BUDGET_V2_SESSION:'+session,raw=p.getProperty(key);if(!raw)throw new ValidationError('signed-out');
 const data=JSON.parse(raw),owner=prop('BUDGET_V2_OWNER_EMAIL');
 if(data.email!==owner||!Number.isSafeInteger(data.expiresAt)||data.expiresAt<=Date.now()){p.deleteProperty(key);throw new ValidationError('signed-out');}
 return ACTOR;
}
function writer(host:DurableHost){return new DurableWriter(host,a=>a===ACTOR,a=>a===ACTOR);}
function configWriter(host:DurableHost){return new ConfigWriter(host,a=>a===ACTOR,()=>today());}
function dispatch(req:ApiRequest):unknown{
 if(req.action==='requestLogin')return requestLogin(req.email);
 if(req.action==='consumeLogin')return consumeLogin(req.token);
 const actor=authenticate(req.session);
 if(req.action==='logout'){props().deleteProperty('BUDGET_V2_SESSION:'+req.session);return {ok:true};}
 if(req.action==='health')return statusPayload();
 const host=createHost();
 switch(req.action){
  case 'commit':return {ok:true,result:writer(host).commit(actor,req.command)};
  case 'configCommit':return {ok:true,result:configWriter(host).commit(actor,req.command)};
  case 'pull':return {ok:true,result:writer(host).pull(actor,req.cursor,req.limit)};
  case 'configPull':return {ok:true,result:configWriter(host).pull(actor,req.cursor,req.limit)};
  case 'snapshot':return {ok:true,result:snapshot(host,req.journalCursor,req.configCursor,req.limit)};
  default:throw new ValidationError('invalid-action');
 }
}
function errorCode(error:unknown){return error instanceof ValidationError?error.code:'internal-error';}
export function doPost(e?:{postData?:{contents?:string}}){
 const raw=e?.postData?.contents;if(!raw||raw.length>60000)return json({ok:false,error:'invalid-request'});
 try{return json(dispatch(parseApiRequest(JSON.parse(raw))));}
 catch(error){return json({ok:false,error:errorCode(error)});}
}
export function doGet(){return json({ok:true,service:'budget-v2-staging',status:'available'});}

function shiftDate(date:CalendarDate,days:number):CalendarDate{
 const y=Number(date.slice(0,4)),m=Number(date.slice(5,7)),d=Number(date.slice(8,10));
 return calendarDate(new Date(Date.UTC(y,m-1,d+days)).toISOString().slice(0,10));
}
type TestResult={name:string;ok:boolean;detail?:unknown};
function check(results:TestResult[],name:string,condition:boolean,detail?:unknown){
 results.push({name,ok:condition,...(detail===undefined?{}:{detail})});
 requireValid(condition,'e2e-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase());
}
function commitEvent(w:DurableWriter,command:unknown){
 const r=w.commit(ACTOR,command);requireValid(r.status==='committed',r.status==='rejected'||r.status==='retryable'?r.code:'unexpected-conflict');return r;
}
function commitConfig(w:ConfigWriter,command:unknown){
 const r=w.commit(ACTOR,command);requireValid(r.status==='committed',r.status==='rejected'||r.status==='retryable'?r.code:'unexpected-conflict');return r;
}

/** Deterministic, idempotent synthetic acceptance. Never sends reminders or reads production data. */
export function runStagingAcceptance(){
 const results:TestResult[]=[];
 try{
  const testDate=calendarDate(prop('BUDGET_V2_E2E_DATE')),testClock=testDate+'T09:30:00.000Z',base=createHost(),host:DurableHost={...base,clock:()=>testClock};
  const w=writer(host),cw=configWriter(host),period={id:'e2e-'+testDate,start:shiftDate(testDate,-30),end:shiftDate(testDate,30)};
  const status=statusPayload();check(results,'staging schema and workbook pin',status.ok&&status.schema==='v2-finance-2'&&status.environment.startsWith('staging-'),{environment:status.environment,schema:status.schema});
  const allocations=[
   {accountId:'expense-food',group:'Variable',unplanned:false,amount:300000},
   {accountId:'expense-housing',group:'Fixed',unplanned:false,amount:1000000},
   {accountId:'expense-transport',group:'Variable',unplanned:false,amount:200000},
   {accountId:'expense-health',group:'Sinking',unplanned:false,amount:100000},
   {accountId:'expense-shopping',group:'Discretionary',unplanned:false,amount:1000000},
   {accountId:'expense-discretionary',group:'Discretionary',unplanned:true,amount:0}
  ];
  const budget={operationId:'e2e-budget',expectedVersion:0,value:{kind:'budget',snapshot:{period,allocations}}};
  const b1=commitConfig(cw,budget),b2=commitConfig(cw,budget);
  check(results,'versioned budget and persistent idempotency',JSON.stringify(b1)===JSON.stringify(b2),{version:b1.version});
  const known=shiftDate(testDate,-60);
  for(const [accountId,liquid] of [['bank-main',true],['cash-wallet',true],['investment-portfolio',false],['card-primary',false]] as const)
   commitConfig(cw,{operationId:'e2e-policy-'+accountId,expectedVersion:0,value:{kind:'wealth-policy',effectiveFrom:known,policy:{accountId,counted:true,liquid,knownFrom:known}}});
  const closed={id:'e2e-card-closed',start:shiftDate(testDate,-30),statementDate:shiftDate(testDate,-1),dueDate:shiftDate(testDate,1),ruleVersion:1};
  const open={id:'e2e-card-open',start:testDate,statementDate:shiftDate(testDate,6),dueDate:shiftDate(testDate,21),ruleVersion:1};
  commitConfig(cw,{operationId:'e2e-window-closed',expectedVersion:0,value:{kind:'card-window',cardId:'card-primary',window:closed}});
  commitConfig(cw,{operationId:'e2e-window-open',expectedVersion:0,value:{kind:'card-window',cardId:'card-primary',window:open}});
  const openingCmd={operationId:'e2e-opening-bank',expectedVersion:0,value:{kind:'observation',equityAccount:'equity-opening',observation:{id:'e2e-opening-bank',accountId:'bank-main',date:shiftDate(testDate,-2),capturedAt:testClock,coveredThroughSeq:0,observed:10000000}}};
  const opening=commitConfig(cw,openingCmd),openingAgain=commitConfig(cw,openingCmd);
  check(results,'opening balance observation creates one balanced journal event',opening.journalSeq===1&&JSON.stringify(opening)===JSON.stringify(openingAgain),{journalSeq:opening.journalSeq});
  const events=[
   {operationId:'e2e-income',expectedRevision:0,kind:'save',event:{id:'e2e-income',kind:'income',date:testDate,amount:5000000,categoryAccount:'income-salary',receivingAccount:'bank-main'}},
   {operationId:'e2e-bank-expense',expectedRevision:0,kind:'save',event:{id:'e2e-bank-expense',kind:'expense',date:testDate,amount:100000,categoryAccount:'expense-food',fundingAccount:'bank-main'}},
   {operationId:'e2e-cash-transfer',expectedRevision:0,kind:'save',event:{id:'e2e-cash-transfer',kind:'transfer',date:testDate,amount:200000,sourceAccount:'bank-main',destinationAccount:'cash-wallet'}},
   {operationId:'e2e-investment-transfer',expectedRevision:0,kind:'save',event:{id:'e2e-investment-transfer',kind:'transfer',date:testDate,amount:1000000,sourceAccount:'bank-main',destinationAccount:'investment-portfolio'}},
   {operationId:'e2e-card-purchase-closed',expectedRevision:0,kind:'save',event:{id:'e2e-card-purchase-closed',kind:'expense',date:shiftDate(testDate,-2),amount:500000,categoryAccount:'expense-shopping',fundingAccount:'card-primary'}},
   {operationId:'e2e-card-refund',expectedRevision:0,kind:'save',event:{id:'e2e-card-refund',kind:'refund',date:shiftDate(testDate,-1),amount:50000,categoryAccount:'expense-shopping',fundingAccount:'card-primary',linkedTxnId:'e2e-card-purchase-closed'}},
   {operationId:'e2e-card-partial-payment',expectedRevision:0,kind:'save',event:{id:'e2e-card-partial-payment',kind:'card-payment',date:testDate,amount:100000,cardAccount:'card-primary',payingAccount:'bank-main'}},
   {operationId:'e2e-card-purchase-open',expectedRevision:0,kind:'save',event:{id:'e2e-card-purchase-open',kind:'expense',date:testDate,amount:100000,categoryAccount:'expense-shopping',fundingAccount:'card-primary'}},
   {operationId:'e2e-formula-safe',expectedRevision:0,kind:'save',event:{id:'e2e-formula-safe',kind:'expense',date:testDate,amount:100,categoryAccount:'expense-discretionary',fundingAccount:'bank-main',note:'=HYPERLINK("https://example.invalid","not executed")'}}
  ];
  let bankExpense:unknown=null;
  for(const cmd of events){const r=commitEvent(w,cmd);if(cmd.operationId==='e2e-bank-expense')bankExpense=r;}
  const duplicate=commitEvent(w,events[1]);
  check(results,'financial event retry is idempotent',JSON.stringify(bankExpense)===JSON.stringify(duplicate));
  const changed=events[1] as {operationId:string;expectedRevision:number;kind:string;event:{amount:number}};
  const reuse=w.commit(ACTOR,{...changed,event:{...changed.event,amount:changed.event.amount+1}});
  check(results,'same operation ID with changed payload is rejected',reuse.status==='rejected'&&reuse.code==='operation-id-reuse');
  let state=readState(host),cc=cardConfig(state.configuration!.history,'card-primary');
  const before=cardReport(state.history,state.accounts,'card-primary',cc.windows,cc.assignments,testDate),closedRow=before.statements.find(x=>x.id===closed.id);
  check(results,'card statement nets refund and partial payment',closedRow?.outstanding===350000&&before.owed===450000,{closedOutstanding:closedRow?.outstanding,totalOwed:before.owed});
  const rc=reminderConfig(state.configuration!.history,ACTOR),planned=planCardReminders({history:state.history,accounts:state.accounts,cardId:'card-primary',windows:cc.windows,assignments:cc.assignments,recipientId:ACTOR,nowMs:Date.parse(testClock),states:rc.states,alreadyAttempted:rc.alreadyAttempted});
  check(results,'ledger-derived reminder becomes eligible',planned.length===1,{eligible:planned.length});
  const identity={cardId:'card-primary',statementId:closed.id,due:closed.dueDate,recipientId:ACTOR};
  const intentCmd={operationId:'e2e-reminder-intent',expectedVersion:0,value:{kind:'reminder-intent',identity,slot:testDate+'T15'}};
  const intent=commitConfig(cw,intentCmd),intentAgain=commitConfig(cw,intentCmd);
  check(results,'persistent reminder intention is deduplicated',JSON.stringify(intent)===JSON.stringify(intentAgain)&&intent.journalSeq===null);
  commitEvent(w,{operationId:'e2e-card-full-payment',expectedRevision:0,kind:'save',event:{id:'e2e-card-full-payment',kind:'card-payment',date:testDate,amount:350000,cardAccount:'card-primary',payingAccount:'bank-main'}});
  state=readState(host);cc=cardConfig(state.configuration!.history,'card-primary');
  const after=cardReport(state.history,state.accounts,'card-primary',cc.windows,cc.assignments,testDate),afterCfg=reminderConfig(state.configuration!.history,ACTOR);
  const afterPlan=planCardReminders({history:state.history,accounts:state.accounts,cardId:'card-primary',windows:cc.windows,assignments:cc.assignments,recipientId:ACTOR,nowMs:Date.parse(testClock),states:afterCfg.states,alreadyAttempted:afterCfg.alreadyAttempted});
  check(results,'full payment clears due statement without false reminder',after.dueNow===0&&after.owed===100000&&afterPlan.length===0,{dueNow:after.dueNow,owed:after.owed,reminders:afterPlan.length});
  const bankRecon=commitConfig(cw,{operationId:'e2e-bank-reconciliation',expectedVersion:0,value:{kind:'observation',equityAccount:'equity-opening',observation:{id:'e2e-bank-reconciliation',accountId:'bank-main',date:testDate,capturedAt:testClock,coveredThroughSeq:11,observed:13250400}}});
  check(results,'bank observation commits linked balanced adjustment',bankRecon.journalSeq===12,{journalSeq:bankRecon.journalSeq});
  const zero=commitConfig(cw,{operationId:'e2e-zero-cash',expectedVersion:0,value:{kind:'observation',equityAccount:'equity-opening',observation:{id:'e2e-zero-cash',accountId:'cash-wallet',date:testDate,capturedAt:testClock,coveredThroughSeq:12,observed:200000}}});
  check(results,'zero difference observation persists without a fake transaction',zero.journalSeq===null);
  const final=readState(host),cfg=reportingConfig(final.configuration!.history,testDate);requireValid(cfg.budget,'e2e-budget-missing');
  const report=reportFinance(final.history,final.accounts,testDate,cfg.budget,cfg.policies),fc=cardConfig(final.configuration!.history,'card-primary');
  const card=cardReport(final.history,final.accounts,'card-primary',fc.windows,fc.assignments,testDate),wealth=report.wealth,balances=report.balances;
  check(results,'income expenditure and savings reconcile',report.totals.income===5000000&&report.totals.expenditure===650100&&report.totals.savings===4349900,{income:report.totals.income,expenditure:report.totals.expenditure,savings:report.totals.savings});
  check(results,'budget allocations and remaining amount reconcile',report.budget.remaining===1950000&&report.budget.unknownAllocations.length===0,{remaining:report.budget.remaining,unknown:report.budget.unknownAllocations.length});
  check(results,'account balances reconcile',balances.get('bank-main')===13250400&&balances.get('cash-wallet')===200000&&balances.get('investment-portfolio')===1000000,{bank:balances.get('bank-main'),cash:balances.get('cash-wallet'),investment:balances.get('investment-portfolio')});
  check(results,'liquid wealth and both net worth definitions reconcile',wealth.complete&&wealth.conventionalNetWorth===14350400&&wealth.availableLiquid===11400400&&wealth.ownerNetWorth===12400400,{conventional:wealth.conventionalNetWorth,available:wealth.availableLiquid,owner:wealth.ownerNetWorth});
  check(results,'card liability and statement report reconcile',card.owed===100000&&card.dueNow===0&&card.upcoming===100000,{owed:card.owed,dueNow:card.dueNow,upcoming:card.upcoming});
  const formula=final.latest.get('e2e-formula-safe');
  check(results,'formula-like note remains inert plain text',formula?.status==='active'&&formula.event.note==='=HYPERLINK("https://example.invalid","not executed")');
  const unauthorized=w.commit('intruder',{operationId:'e2e-unauthorised',expectedRevision:0,kind:'save',event:{id:'e2e-unauthorised',kind:'expense',date:testDate,amount:100,categoryAccount:'expense-food',fundingAccount:'bank-main'}});
  check(results,'unauthorised actor cannot write',unauthorized.status==='rejected'&&unauthorized.code==='forbidden');
  const snap=snapshot(host,0,0,200);
  check(results,'journal and configuration cursors share one consistent cut',snap.basis.journalSeq===12&&snap.basis.configSeq===11&&snap.journal.nextCursor===12&&snap.configuration.nextCursor===11,snap.basis);
  const failed=results.filter(r=>!r.ok).length,result={ok:failed===0,tests:results.length,passed:results.length-failed,failed,journalRevisions:final.history.length,configurationRevisions:final.configuration!.history.length,metrics:{incomePaise:report.totals.income,expenditurePaise:report.totals.expenditure,savingsPaise:report.totals.savings,budgetRemainingPaise:report.budget.remaining,bankBalancePaise:balances.get('bank-main'),cashBalancePaise:balances.get('cash-wallet'),investmentBalancePaise:balances.get('investment-portfolio'),cardOwedPaise:card.owed,conventionalNetWorthPaise:wealth.conventionalNetWorth,availableLiquidPaise:wealth.availableLiquid,ownerNetWorthPaise:wealth.ownerNetWorth},results};
  Logger.log(JSON.stringify(result));return result;
 }catch(error){const result={ok:false,tests:results.length,passed:results.filter(r=>r.ok).length,failed:results.filter(r=>!r.ok).length+1,error:error instanceof ValidationError?error.code:'internal-error',results};Logger.log(JSON.stringify(result));return result;}
}
