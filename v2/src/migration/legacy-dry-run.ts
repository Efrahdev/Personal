import type { Account, AccountKind, FinancialEvent, JournalRevision } from '../domain/contracts.js';
import { accountIndex, assertBalanced, post, project } from '../domain/ledger.js';
import { parseINR } from '../domain/money.js';
import { calendarDate } from '../domain/date.js';
import { cycleContaining } from '../domain/reporting.js';
import { identifier, parseEvent, record, requireValid, ValidationError } from '../domain/validation.js';
import { timestamp } from '../application/commit-plan.js';

/** Offline only: no Sheets, network, local storage, or persistence adapter imports. */
export const ENTRY_HEADERS=['ID','Date','Cycle','Type','Category','Amount','Account','Card','Note','For whom','Tag','Refund','Category ID','Account ID','Card ID','Created at','Saved at'] as const;
type Rows=readonly (readonly unknown[])[];
export interface LegacyExport {
  readonly entries:Rows; readonly balances:Rows; readonly cardFix:Rows; readonly config:Rows;
}
export interface MigrationOptions {
  readonly recordedAt:string;
  /** Explicit classification for ambiguous Loan/Owed or other unsupported legacy classes. */
  readonly accountKinds?:Readonly<Record<string,'asset'|'liability'|'clearing'>>;
  readonly aliases?:Readonly<Record<string,string>>;
  /** Explicit cash wallet for an ATM category; never choose an account by its display name. */
  readonly atmDestinations?:Readonly<Record<string,string>>;
}
type Issue={readonly sheet:'Entries'|'Balances'|'CardFix'|'Config';readonly row:number;readonly code:string;readonly blocking:true};
type Candidate=Extract<JournalRevision,{status:'active'}>;
type Totals={income:bigint;expenditure:bigint;transfers:bigint};
const empty=():Totals=>({income:0n,expenditure:0n,transfers:0n});
const nonblank=(r:readonly unknown[])=>r.some(v=>v!==undefined&&v!==null&&v!=='');
const cell=(r:readonly unknown[],i:number)=>r[i]??'';
const str=(v:unknown)=>{requireValid(typeof v==='string','expected-text');return v;};
function header(rows:Rows,expected:readonly string[]){
  requireValid(rows[0]?.length===expected.length&&expected.every((v,i)=>rows[0]?.[i]===v),'unexpected-legacy-header');
}
function text(v:unknown){return v===''||v===undefined?undefined:str(v);}
function money(v:unknown){requireValid(typeof v==='string'||typeof v==='number','invalid-legacy-amount');const p=parseINR(String(v));requireValid(p>0,'nonpositive-legacy-amount');return p;}
function prefix(p:string,id:unknown){return identifier(p+identifier(id));}
function lookup(obj:Readonly<Record<string,string>>|undefined,key:string){return obj&&Object.prototype.hasOwnProperty.call(obj,key)?obj[key]:undefined;}
function configuredRows(input:unknown):Record<string,unknown>[] {
  requireValid(Array.isArray(input),'invalid-legacy-config-array');return input.map(record);
}
/** Config is stored in numbered JSON chunks. Other keys (including credentials) are not consumed. */
export function parseLegacyConfig(rows:Rows){
  header(rows,['Key','Value','Note']);
  const chunks=new Map<number,string>();
  for(const r of rows.slice(1)){
    const m=/^config part ([1-9][0-9]*)$/i.exec(String(cell(r,0)));
    if(!m)continue;
    const i=Number(m[1]);requireValid(Number.isSafeInteger(i)&&!chunks.has(i),'duplicate-config-chunk');
    chunks.set(i,str(cell(r,1)));
  }
  requireValid(chunks.size>0,'missing-config');
  const parts=[];for(let i=1;i<=chunks.size;i++){const v=chunks.get(i);requireValid(v!==undefined,'missing-config-chunk');parts.push(v);}
  const c=record(JSON.parse(parts.join('')));
  requireValid(c.cycleStartDay===25,'unsupported-cycle-start');
  return c;
}
const assets=new Set(['FD','Bond','Retirement','Cash','Equity','Bank','Gold','ETF']);
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function matchingCycle(date:string,legacy:unknown){
  const period=cycleContaining(calendarDate(date),25).id;
  const month=months[Number(period.slice(5,7))-1]!;
  const normalized=str(legacy).replace(/^Sept-/i,'Sep-');
  requireValid(normalized.toLowerCase()===(month+'-'+period.slice(2,4)).toLowerCase(),'legacy-cycle-mismatch');
  return period;
}
function issueCode(e:unknown){return e instanceof ValidationError?e.code:e instanceof RangeError?'invalid-date-or-amount':'invalid-legacy-record';}
function total(map:Map<string,Totals>,cycle:string,type:string,amount:bigint,refund:boolean){
  const t=map.get(cycle)??empty();
  if(type==='Expense')t.expenditure+=refund?-amount:amount;
  else if(type==='Income')t.income+=amount;
  else if(type==='Transfer')t.transfers+=amount;
  else throw new ValidationError('unknown-legacy-type');
  map.set(cycle,t);
}
function printable(t:Totals){return {incomePaise:t.income.toString(),expenditurePaise:t.expenditure.toString(),transferPaise:t.transfers.toString()};}

/**
 * Convert a private, current-state V1 export into candidate journal revisions.
 * No historical edit log is fabricated. Unresolved coverage prevents import.
 * Returned candidates/provenance are sensitive and must remain private.
 */
export function migrateV1DryRun(source:LegacyExport,options:MigrationOptions){
  timestamp(options.recordedAt);
  header(source.entries,ENTRY_HEADERS);
  header(source.balances,['Date','Account ID','Account','Balance']);
  header(source.cardFix,['Card ID','Card','Statement date','Your figure']);
  const config=parseLegacyConfig(source.config);
  const issues:Issue[]=[];
  const add=(sheet:Issue['sheet'],row:number,code:string)=>issues.push({sheet,row,code,blocking:true});
  const accounts:Account[]=[];
  const accountIds=new Map<string,string>(),cardIds=new Map<string,string>(),categories=new Map<string,Record<string,unknown>>();
  const catalogue=(id:string,kind:AccountKind,name:unknown,archived=false,purpose?:'card')=>{
    accounts.push({id,kind,name:str(name),archived,version:1,...(purpose?{purpose}:{})});return id;
  };
  const clearing=catalogue('v1-unknown-funding','clearing','Unresolved legacy funding');
  const seenAccounts=new Set<string>();
  for(const a of configuredRows(config.accounts)){
    const id=identifier(a.id);requireValid(!seenAccounts.has(id),'duplicate-legacy-account');seenAccounts.add(id);
    const explicit=lookup(options.accountKinds,id);
    requireValid(explicit===undefined||['asset','liability','clearing'].includes(explicit),'invalid-account-kind-override');
    const kind=explicit as 'asset'|'liability'|'clearing'|undefined ?? (assets.has(String(a.cls))?'asset':undefined);
    if(!kind){add('Config',0,'account-class-needs-policy');continue;}
    accountIds.set(id,catalogue(prefix('v1-a-',id),kind,a.name));
  }
  for(const [archived,items] of [[false,configuredRows(config.cards)],[true,configuredRows(config.cardsRemoved??[])]] as const){
    for(const a of items){const id=identifier(a.id);requireValid(!cardIds.has(id),'duplicate-legacy-card');cardIds.set(id,catalogue(prefix('v1-card-',id),'liability',a.name,archived,'card'));}
  }
  for(const c of configuredRows(config.categories)){
    const id=identifier(c.id);requireValid(!categories.has(id),'duplicate-legacy-category');categories.set(id,c);
    if(c.type==='Expense'||c.type==='Income')catalogue(prefix('v1-cat-',id),c.type==='Expense'?'expense':'income',c.name);
  }
  const index=accountIndex(accounts);
  const resolveAccount=(legacy:string)=>{const id=accountIds.get(lookup(options.aliases,legacy)??legacy);requireValid(id,'unresolved-account');return id;};
  const resolveCard=(legacy:string)=>{const id=cardIds.get(legacy);requireValid(id,'unresolved-card');return id;};
  const counts=new Map<string,number>();
  const inputRows=source.entries.slice(1).map((r,i)=>({r,row:i+2})).filter(x=>nonblank(x.r));
  for(const {r} of inputRows){const id=String(cell(r,0));counts.set(id,(counts.get(id)??0)+1);}
  const converted:{event:FinancialEvent;row:number;cycle:string;legacyId:string;createdAt:unknown;savedAt:unknown;legacyCycle:unknown}[]=[];
  const sourceTotals=new Map<string,Totals>(),candidateTotals=new Map<string,Totals>();
  let rejected=0;
  for(const {r,row} of inputRows){
    try{
      const legacyId=identifier(cell(r,0)),date=calendarDate(str(cell(r,1))),cycle=matchingCycle(date,cell(r,2));
      const type=str(cell(r,3)),amount=money(cell(r,5)),refundFlag=cell(r,11);
      requireValid(refundFlag===''||refundFlag==='Yes','invalid-refund-flag');
      const refund=refundFlag==='Yes';
      requireValid(!refund||type==='Expense','refund-on-non-expense');
      // Source-side totals include every structurally valid row, even if mapping later fails.
      total(sourceTotals,cycle,type,BigInt(amount),refund);
      requireValid(counts.get(legacyId)===1,'duplicate-source-id');
      const categoryId=identifier(cell(r,12)),category=categories.get(categoryId);
      requireValid(category&&category.type===type,'unresolved-category-or-type');
      const acct=str(cell(r,13)),card=str(cell(r,14));
      const note=text(cell(r,8)),member=text(cell(r,9)),tag=text(cell(r,10));
      const base={id:prefix('v1-t-',legacyId),date,amount,...(note!==undefined?{note}:{}),...(member!==undefined?{member}:{}),...(tag!==undefined?{tag}:{})};
      const funding=()=>{if(acct)return resolveAccount(acct);add('Entries',row,'unknown-funding-account');return clearing;};
      let event:FinancialEvent;
      if(type==='Expense'){
        requireValid(!(acct&&card),'ambiguous-funding');
        event={...base,kind:refund?'refund':'expense',categoryAccount:prefix('v1-cat-',categoryId),fundingAccount:card?resolveCard(card):funding()};
      }else if(type==='Income'){
        requireValid(!card,'income-card-unsupported');
        event={...base,kind:'income',categoryAccount:prefix('v1-cat-',categoryId),receivingAccount:funding()};
      }else if(category.role==='cardpay'){
        event={...base,kind:'card-payment',cardAccount:resolveCard(card),payingAccount:funding()};
      }else if(category.role==='invest'){
        requireValid(card.startsWith('inv:')&&acct,'unresolved-investment-destination');
        event={...base,kind:'transfer',sourceAccount:resolveAccount(acct),destinationAccount:resolveAccount(card.slice(4))};
      }else if(category.role==='cardadj'){
        throw new ValidationError('card-adjustment-needs-statement-assignment');
      }else{
        const destination=lookup(options.atmDestinations,categoryId);
        requireValid(destination&&acct&&!card,'unresolved-transfer-counterpart');
        event={...base,kind:'transfer',sourceAccount:resolveAccount(acct),destinationAccount:resolveAccount(destination)};
      }
      event=parseEvent(event);assertBalanced(post(event,index,true));
      converted.push({event,row,cycle,legacyId,createdAt:cell(r,15),savedAt:cell(r,16),legacyCycle:cell(r,2)});
    }catch(e){rejected++;add('Entries',row,issueCode(e));}
  }
  converted.sort((a,b)=>a.event.date<b.event.date?-1:a.event.date>b.event.date?1:a.event.id<b.event.id?-1:a.event.id>b.event.id?1:0);
  const journal:Candidate[]=converted.map((c,i)=>({transactionId:c.event.id,revision:1,commitSeq:i+1,recordedAt:options.recordedAt,status:'active',event:c.event,lines:post(c.event,index,true)}));
  // Independent V2 projection validates every candidate posting and safe account totals.
  project(journal,index,calendarDate('9999-12-31'));
  // Derive candidate totals from posted account kinds and sides, not from source row classification.
  for(const j of journal){
    const cycle=cycleContaining(j.event.date,25).id,t=candidateTotals.get(cycle)??empty();
    for(const line of j.lines){
      const kind=index.get(line.accountId)?.kind,n=BigInt(line.amount);
      if(kind==='expense')t.expenditure+=line.side==='debit'?n:-n;
      if(kind==='income')t.income+=line.side==='credit'?n:-n;
    }
    if(j.event.kind==='transfer'||j.event.kind==='card-payment')t.transfers+=BigInt(j.event.amount);
    candidateTotals.set(cycle,t);
  }
  const cycles=[...new Set([...sourceTotals.keys(),...candidateTotals.keys()])].sort().map(cycle=>{
    const s=sourceTotals.get(cycle)??empty(),c=candidateTotals.get(cycle)??empty();
    return {cycle,source:printable(s),candidate:printable(c),difference:printable({income:s.income-c.income,expenditure:s.expenditure-c.expenditure,transfers:s.transfers-c.transfers})};
  });
  const balances=source.balances.slice(1).filter(nonblank);
  const cardFix=source.cardFix.slice(1).filter(nonblank);
  // Do not convert observations into opening cash or count covered card purchases twice.
  source.balances.slice(1).forEach((r,i)=>{if(nonblank(r))add('Balances',i+2,String(cell(r,1)).startsWith('time:')?'snapshot-timestamp-needs-coverage':'balance-observation-needs-coverage');});
  source.cardFix.slice(1).forEach((r,i)=>{if(nonblank(r))add('CardFix',i+2,'issuer-figure-needs-statement-assignment');});
  add('Config',0,'budget-history-card-openings-and-wealth-policy-not-migrated');
  return {kind:'private-dry-run' as const,readyToImport:false as const,accounts,journal,provenance:converted.map(c=>({transactionId:c.event.id,sourceRow:c.row,legacyId:c.legacyId,legacyCycle:c.legacyCycle,createdAt:c.createdAt,savedAt:c.savedAt})),issues,cycles,coverage:{entryRows:inputRows.length,converted:journal.length,rejected,balanceRows:balances.length,cardFixRows:cardFix.length}};
}
