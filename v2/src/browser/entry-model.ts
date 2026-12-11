/** Map the V1 controls onto V2 events. The legacy API, credentials, settlement rules
 * and persistence do NOT come along with the visual form. */
import type {Account,FinancialEvent} from '../domain/contracts.js';
import {calendarDate} from '../domain/date.js';
import {paise} from '../domain/money.js';
import {post} from '../domain/ledger.js';
import {parseEvent} from '../domain/validation.js';
export type PayMode='bank'|'card'|'cash'|'';
export type CategoryType='expense'|'income'|'payment'|'investment'|'transfer'|'legacy';
export interface EntryChoice { key:string; label:string; type:CategoryType; accountId?:string }
export interface EntryDraft {category:string; amount:string; date:string; note:string; member:string; tag:string; mode:PayMode; source:string; card:string; dest:string; refund:boolean; linked:string; reminder:boolean}
export const reminderWarning='V2 does not store reminders on individual entries. Turn off Remind me to save the entry without a reminder.';
export function categoryChoices(accounts:readonly Account[]):EntryChoice[]{
 const tr=(key:string,label:string,type:CategoryType):EntryChoice=>({key:'action:'+key,label,type});
 const byKind=(kind:'expense'|'income')=>accounts.filter(a=>a.kind===kind).map(a=>({key:'account:'+a.id,label:a.name,type:kind,accountId:a.id}));
 return [...byKind('expense'),...byKind('income'),tr('payment','Card bill payment','payment'),tr('loan','Loan given / repaid','legacy'),tr('savings','To savings / FD','legacy'),tr('investment','Investment','investment'),tr('atm','ATM cash','legacy'),tr('transfer','Transfer','transfer')];
}
export function draftFor(e:FinancialEvent|undefined,today:string,choices:readonly EntryChoice[],exampleRoles=false):EntryDraft{
 const d:EntryDraft={category:choices.find(c=>c.type==='expense'||c.type==='income')?.key||'',amount:'',date:today,note:'',member:'',tag:'',mode:'bank',source:'',card:'',dest:'',refund:false,linked:'',reminder:false};
 if(!e)return d;
 const a=BigInt(e.amount),fraction=(a%100n).toString().padStart(2,'0');
 Object.assign(d,{amount:String(a/100n)+(fraction==='00'?'':'.'+fraction),date:e.date,note:e.note||'',member:e.member||'',tag:e.tag||''});
 switch(e.kind){
 case 'expense':case 'refund':d.category='account:'+e.categoryAccount;d.source=e.fundingAccount;d.refund=e.kind==='refund';if(e.kind==='refund')d.linked=e.linkedTxnId||'';break;
 case 'income':d.category='account:'+e.categoryAccount;d.source=e.receivingAccount;break;
 case 'card-payment':d.category='action:payment';d.source=e.payingAccount;d.card=e.cardAccount;break;
 case 'transfer':d.category=exampleRoles&&e.destinationAccount==='investments'?'action:investment':'action:transfer';d.source=e.sourceAccount;d.dest=e.destinationAccount;break;
 case 'reconciliation':throw Error('Reconciliation adjustments are append-only. Use Record balance.');
 }
 return d;
}
export const cleanExpression=(text:string)=>text.toLowerCase().replace(/\b(rupees?|rs\.?|inr|only)(?![a-z])/g,' ').replace(/\/-/g,' ')
 .replace(/multiplied\s+by|\btimes\b|\binto\b|×/g,'*').replace(/divided\s+by|\bover\b|\bby\b|÷/g,'/')
 .replace(/\bplus\b|\band\b|\badd\b/g,'+').replace(/\bminus\b|\bless\b|−|–/g,'-').replace(/(\d)\s*x\s*(?=[\d(.])/g,'$1*')
 .replace(/[,₹\s]/g,'').replace(/[.=]+$/,'');
/** V1 keypad, dictation, unary minus, parentheses, trailing '+' and precedence.
 * One final exact rational rounding in paise. No binary rupee conversions, eval or code parsing. */
export function entryPaise(raw:string):number{
 const bad=()=>Error('Type an amount, like 450, 220+260 or 3×150.');
 if(raw.length>250)throw bad();let s=cleanExpression(raw);if(s.endsWith('+'))s+='0';
 const tok=s.match(/\d+(?:\.\d+)?|\.\d+|[-+*/()]/g);
 if(!tok||tok.join('')!==s||tok.length>100)throw bad();
 type Q=[bigint,bigint];let i=0;
 const atom=():Q=>{const t=tok[i++];if(t==='('){const q=sum();if(tok[i++]!==')')throw bad();return q;}
 if(t==='-'){const [n,d]=atom();return [-n,d];}if(!t||!/^\d|^\./.test(t))throw bad();
 const [int,frac='']=t.split('.');return [BigInt((int||'0')+frac),10n**BigInt(frac.length)];};
 const product=():Q=>{let [n,d]=atom();while(tok[i]==='*'||tok[i]==='/'){const op=tok[i++],[a,b]=atom();if(op==='/'){if(a===0n)throw Error('Cannot divide by zero.');n*=b;d*=a;}else{n*=a;d*=b;}}return [n,d];};
 const sum=():Q=>{let [n,d]=product();while(tok[i]==='+'||tok[i]==='-'){const op=tok[i++],[a,b]=product();n=n*b+(op==='+'?a:-a)*d;d*=b;}return [n,d];};
 const [n,d]=sum();if(i!==tok.length||!d)throw bad();const a=n<0n?-n:n,b=d<0n?-d:d;
 const cents=(200n*a+b)/(2n*b);if(cents>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Amount is outside the supported range.');
 return Number(cents)*((n<0n)!==(d<0n)?-1:1);
}
export function decimalRupees(n:number):string{const a=BigInt(Math.abs(n)),f=(a%100n).toString().padStart(2,'0');return (n<0?'-':'')+a/100n+(f==='00'?'':'.'+f.replace(/0$/,''));}
export function buildEntry(d:EntryDraft,choices:readonly EntryChoice[],accounts:ReadonlyMap<string,Account>,id:string):FinancialEvent{
 if(d.reminder)throw Error(reminderWarning);
 const c=choices.find(v=>v.key===d.category);if(!c)throw Error('Tap a category.');
 if(c.type==='legacy')throw Error('V2 has no “'+c.label+'” transfer category. Choose Transfer and both accounts to post without that legacy category.');
 const n=entryPaise(d.amount);if(!n)throw Error('The amount works out to zero.');
 if(n<0&&c.type!=='expense')throw Error('Only spending can take a minus sign.');
 if(d.refund&&(c.type==='income'||c.type==='payment'||c.type==='investment'))throw Error('V2 has no refund flag for this entry type. Untick it or select the original expense category.');
 if(d.linked.trim()&&!(c.type==='expense'&&(d.refund!==(n<0))))throw Error('This entry links to an original purchase. Keep it as a refund or explicitly clear the link in More.');
 let date;try{date=calendarDate(d.date);}catch{throw Error('Choose a valid date.');}
 if(d.note.trim().length>10000)throw Error('Note is longer than 10,000 characters. Shorten it before saving.');
 if(d.member.trim().length>256||d.tag.trim().length>256)throw Error('For whom and Tag must be 256 characters or fewer.');
 const base={id,date,amount:paise(Math.abs(n)),...(d.note.trim()?{note:d.note.trim()}:{}),...(d.member.trim()?{member:d.member.trim()}:{}),...(d.tag.trim()?{tag:d.tag.trim()}:{})};
 const get=(id:string,k:'asset'|'card'|'noncard')=>{const a=accounts.get(id);return !!a&&!a.archived&&(k==='card'?a.kind==='liability'&&a.purpose==='card':k==='asset'?a.kind==='asset':a.kind==='asset'||a.kind==='liability'&&a.purpose!=='card');};
 const requireSide=(v:boolean,m:string)=>{if(!v)throw Error(m);};
 let e:FinancialEvent;
 if(c.type==='expense'){const fundingAccount=d.mode==='card'?d.card:d.source;requireSide(get(fundingAccount,d.mode==='card'?'card':'asset'),'Choose the '+(d.mode==='card'?'card':'account')+' for this entry.');
   const refund=d.refund!==(n<0);e=refund?{...base,kind:'refund',categoryAccount:c.accountId!,fundingAccount,...(d.linked.trim()?{linkedTxnId:d.linked.trim()}:{})}:{...base,kind:'expense',categoryAccount:c.accountId!,fundingAccount};
 }else if(c.type==='income'){requireSide(d.mode!=='card','V2 income must go into an asset account. Select Cash or Bank.');requireSide(get(d.source,'asset'),'Choose the account receiving this income.');e={...base,kind:'income',categoryAccount:c.accountId!,receivingAccount:d.source};
 }else if(c.type==='payment'){requireSide(get(d.source,'asset'),'Choose the bank account you paid from.');requireSide(get(d.card,'card'),'Choose the card you are paying.');e={...base,kind:'card-payment',payingAccount:d.source,cardAccount:d.card};
 }else{requireSide(d.mode!=='card','Use Card bill payment for payments to a credit card.');requireSide(get(d.source,c.type==='investment'?'asset':'noncard'),'Choose the source account.');
   requireSide(get(d.dest,c.type==='investment'?'asset':'noncard'),c.type==='investment'?'Choose the investment.':'Choose the other account.');requireSide(d.source!==d.dest,'Choose two different accounts.');
   e={...base,kind:'transfer',sourceAccount:d.refund?d.dest:d.source,destinationAccount:d.refund?d.source:d.dest};}
 const verified=parseEvent(e);post(verified,accounts);return verified;
}
