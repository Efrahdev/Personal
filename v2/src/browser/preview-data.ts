import { calendarDate, type CalendarDate } from '../domain/date.js';
import { accountIndex, post } from '../domain/ledger.js';
import { cycleContaining, type AllocationSnapshot } from '../domain/reporting.js';
import { statementWindow } from '../domain/card-statements.js';
import { paise } from '../domain/money.js';
import type { Account, FinancialEvent, JournalRevision } from '../domain/contracts.js';
import type { ConfigCommand, ConfigRevision, ConfigValue } from '../domain/financial-config.js';
import type { ReplicaModel } from './financial-replica.js';

function shiftDate(value:CalendarDate,days:number):CalendarDate{
 const [year,month,day]=value.split('-').map(Number);
 return calendarDate(new Date(Date.UTC(year!,month!-1,day!+days)).toISOString().slice(0,10));
}
function laterDate(a:CalendarDate,b:CalendarDate):CalendarDate{return a>b?a:b;}
function earlierDate(a:CalendarDate,b:CalendarDate):CalendarDate{return a<b?a:b;}

/** Synthetic, deterministic, read-only data used only by the standalone UI preview. */
export function createPreviewModel(asOfInput:string):ReplicaModel{
 const asOf=calendarDate(asOfInput),period=cycleContaining(asOf,25),openingDate=shiftDate(period.start,-90);
 const accounts:Account[]=[
  {id:'bank-main',kind:'asset',name:'Everyday account',archived:false,version:1},
  {id:'cash-wallet',kind:'asset',name:'Cash wallet',archived:false,version:1},
  {id:'investments',kind:'asset',name:'Investments & deposits',archived:false,version:1},
  {id:'personal-loan',kind:'liability',name:'Personal loan',archived:false,version:1},
  {id:'card-everyday',kind:'liability',purpose:'card',name:'Everyday credit card',archived:false,version:1},
  {id:'housing',kind:'expense',name:'Housing',archived:false,version:1},
  {id:'groceries',kind:'expense',name:'Groceries',archived:false,version:1},
  {id:'utilities',kind:'expense',name:'Utilities',archived:false,version:1},
  {id:'transport',kind:'expense',name:'Transport',archived:false,version:1},
  {id:'dining',kind:'expense',name:'Dining',archived:false,version:1},
  {id:'entertainment',kind:'expense',name:'Entertainment',archived:false,version:1},
  {id:'salary',kind:'income',name:'Salary',archived:false,version:1},
  {id:'opening-equity',kind:'equity',name:'Opening balances',archived:false,version:1},
  {id:'unresolved-clearing',kind:'clearing',name:'Unresolved funding',archived:false,version:1}
 ];
 const accountMap=accountIndex(accounts),journal:JournalRevision[]=[];
 let journalSeq=0;
 const recordedAt=asOf+'T12:00:00.000Z';
 const addEvent=(event:FinancialEvent):void=>{
  journal.push({transactionId:event.id,revision:1,commitSeq:++journalSeq,recordedAt,status:'active',event,lines:post(event,accountMap,true)});
 };
 addEvent({id:'preview-opening-bank',kind:'reconciliation',date:openingDate,amount:paise(18500000),debitAccount:'bank-main',creditAccount:'opening-equity'});
 addEvent({id:'preview-opening-cash',kind:'reconciliation',date:openingDate,amount:paise(850000),debitAccount:'cash-wallet',creditAccount:'opening-equity'});
 addEvent({id:'preview-opening-investments',kind:'reconciliation',date:openingDate,amount:paise(45000000),debitAccount:'investments',creditAccount:'opening-equity'});
 addEvent({id:'preview-opening-loan',kind:'reconciliation',date:openingDate,amount:paise(6000000),debitAccount:'opening-equity',creditAccount:'personal-loan'});
 const withinCycle=(daysAgo:number):CalendarDate=>laterDate(period.start,shiftDate(asOf,-daysAgo));
 addEvent({id:'preview-salary',kind:'income',date:period.start,amount:paise(15000000),categoryAccount:'salary',receivingAccount:'bank-main'});
 addEvent({id:'preview-rent',kind:'expense',date:withinCycle(10),amount:paise(3200000),categoryAccount:'housing',fundingAccount:'bank-main'});
 addEvent({id:'preview-groceries',kind:'expense',date:withinCycle(3),amount:paise(1180000),categoryAccount:'groceries',fundingAccount:'bank-main'});
 addEvent({id:'preview-utilities',kind:'expense',date:withinCycle(8),amount:paise(320000),categoryAccount:'utilities',fundingAccount:'bank-main'});
 addEvent({id:'preview-transport',kind:'expense',date:withinCycle(2),amount:paise(245000),categoryAccount:'transport',fundingAccount:'bank-main'});
 addEvent({id:'preview-dining',kind:'expense',date:withinCycle(1),amount:paise(195000),categoryAccount:'dining',fundingAccount:'bank-main'});
 addEvent({id:'preview-entertainment-cash',kind:'expense',date:withinCycle(1),amount:paise(310000),categoryAccount:'entertainment',fundingAccount:'cash-wallet'});
 addEvent({id:'preview-investment-transfer',kind:'transfer',date:withinCycle(4),amount:paise(2000000),sourceAccount:'bank-main',destinationAccount:'investments'});
 addEvent({id:'preview-atm-withdrawal',kind:'transfer',date:withinCycle(6),amount:paise(500000),sourceAccount:'bank-main',destinationAccount:'cash-wallet'});
 const dueRule={kind:'day-of-month' as const,day:4};
 const currentWindow=statementWindow(asOf,15,dueRule,1);
 const previousWindow=statementWindow(shiftDate(currentWindow.start,-1),15,dueRule,1);
 const nextWindow=statementWindow(shiftDate(currentWindow.statementDate,1),15,dueRule,1);
 const previousPaymentDate=earlierDate(asOf,shiftDate(previousWindow.dueDate,-2));
 const currentPurchaseDate=earlierDate(asOf,laterDate(period.start,laterDate(currentWindow.start,shiftDate(asOf,-2))));
 addEvent({id:'preview-card-previous-purchase',kind:'expense',date:previousWindow.start,amount:paise(650000),categoryAccount:'entertainment',fundingAccount:'card-everyday'});
 addEvent({id:'preview-card-payment',kind:'card-payment',date:previousPaymentDate,amount:paise(400000),cardAccount:'card-everyday',payingAccount:'bank-main'});
 addEvent({id:'preview-card-current-purchase',kind:'expense',date:currentPurchaseDate,amount:paise(1240000),categoryAccount:'entertainment',fundingAccount:'card-everyday'});
 addEvent({id:'preview-card-refund',kind:'refund',date:asOf,amount:paise(120000),categoryAccount:'entertainment',fundingAccount:'card-everyday',linkedTxnId:'preview-card-current-purchase'});
 const configuration:ConfigRevision[]=[];
 let configSeq=0;
 const addConfig=(value:ConfigValue):void=>{
  const seq=++configSeq,command:ConfigCommand={operationId:'preview-config-'+seq,expectedVersion:0,value};
  configuration.push({seq,version:1,actor:'preview',hash:'0'.repeat(64),command,recordedAt,journalBasis:journalSeq,journalSeq:null});
 };
 const budget:AllocationSnapshot={period,allocations:[
  {accountId:'housing',group:'Fixed',unplanned:false,amount:paise(3200000)},
  {accountId:'groceries',group:'Variable',unplanned:false,amount:paise(1000000)},
  {accountId:'utilities',group:'Fixed',unplanned:false,amount:paise(400000)},
  {accountId:'transport',group:'Variable',unplanned:false,amount:paise(500000)},
  {accountId:'dining',group:'Variable',unplanned:false,amount:paise(400000)},
  {accountId:'entertainment',group:'Discretionary',unplanned:true,amount:paise(0)}
 ]};
 addConfig({kind:'budget',snapshot:budget});
 for(const [accountId,liquid] of [['bank-main',true],['cash-wallet',true],['investments',false],['personal-loan',false],['card-everyday',false]] as const){
  addConfig({kind:'wealth-policy',effectiveFrom:openingDate,policy:{accountId,counted:true,liquid,knownFrom:openingDate}});
 }
 for(const window of [previousWindow,currentWindow,nextWindow])addConfig({kind:'card-window',cardId:'card-everyday',window});
 return {cut:{journalSeq,configSeq},accounts:accountMap,journal,configuration};
}
