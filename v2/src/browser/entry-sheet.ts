import {entryMarkup} from './entry-markup.js';
import {categoryChoices,draftFor,entryPaise,cleanExpression,decimalRupees,buildEntry,type EntryDraft,type PayMode} from './entry-model.js';
import type {FinancialEvent} from '../domain/contracts.js';
import {cardConfig,reportingConfig} from '../domain/financial-config.js';
import type {CalendarDate} from '../domain/date.js';
import {visibleJournal,cachedProjection} from './finance-projection.js';
import type {ReplicaModel} from './financial-replica.js';
type Options={model:ReplicaModel; event?:FinancialEvent; now:CalendarDate; preview:boolean; last?:Pick<EntryDraft,'category'|'mode'|'source'|'card'|'dest'>; onDelete:()=>Promise<void>;};
export type EntrySheet=ReturnType<typeof openEntrySheet>;
const h=(x:string)=>x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const day=(d:string,n:number)=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
const fmtDate=(s:string,year:boolean)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',...(year?{year:'numeric' as const}:{}),timeZone:'UTC'}).format(new Date(s+'T00:00:00Z'));
function boxFocus(el:HTMLElement){el.focus({preventScroll:false});const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const sel=window.getSelection();sel?.removeAllRanges();sel?.addRange(r);}
function putText(el:HTMLElement,text:string){boxFocusIfNeeded(el);const sel=window.getSelection();if(!sel?.rangeCount||!sel.anchorNode||!el.contains(sel.anchorNode)){el.append(document.createTextNode(text));boxFocus(el);return;}
 const range=sel.getRangeAt(0);range.deleteContents();const n=document.createTextNode(text);range.insertNode(n);range.setStartAfter(n);range.collapse(true);sel.removeAllRanges();sel.addRange(range);}
function boxFocusIfNeeded(el:HTMLElement){if(document.activeElement!==el)boxFocus(el);}
export function openEntrySheet(slot:HTMLElement,{model,event,now,preview,last,onDelete}:Options){
 const acct=[...model.accounts.values()].filter(a=>!a.archived||!!event&&Object.values(event).includes(a.id));
 const cards=acct.filter(a=>a.kind==='liability'&&a.purpose==='card'),assets=acct.filter(a=>a.kind==='asset'),
     noncard=acct.filter(a=>a.kind==='asset'||a.kind==='liability'&&a.purpose!=='card');
 const choices=categoryChoices(acct),d=draftFor(event,now,choices,preview);
 const selected=()=>choices.find(c=>c.key===d.category);
 // Only the pinned preview supplies explicit, known roles for its three test assets. For other
 // workbooks do not identify a bank, cash wallet or investment by name, ID prefix or first-row position.
 const role=(id:string)=>preview?({ 'bank-main':'bank','cash-wallet':'cash','investments':'investment'} as Record<string,string>)[id]:'';
 if(event){if(cards.some(a=>a.id===d.source)){d.mode='card';d.card=d.source;d.source='';}
 else if(d.source&&selected()?.type!=='payment'&&selected()?.type!=='investment'){d.mode=(role(d.source)==='cash'?'cash':role(d.source)==='bank'?'bank':'');}}
 else if(last&&choices.some(c=>c.key===last.category))Object.assign(d,last,{mode:'bank'});
 const edit=!!event,openedFrom=document.activeElement instanceof HTMLElement?document.activeElement:null;
 slot.innerHTML=entryMarkup;const dialog=slot.querySelector('dialog')!,form=dialog.querySelector('form')!;
 const el=<T extends HTMLElement=HTMLElement>(id:string)=>form.querySelector<T>('#'+id)!;
 const val=(k:string)=>el(k).textContent?.replace(/\s*\n\s*/g,' ').trim()||'';
 const bad=el('eErr'),showError=(m:string)=>{bad.textContent=m;bad.hidden=!m;};
 const label=(i:string,s:string)=>{el(i).textContent=s},input=(i:string)=>el<HTMLInputElement>(i),remOn=input('eRemOn'),refund=input('eRefund');
 const calc=el('eAmtCalc'),amt=el('eAmt'),more=el<HTMLDetailsElement>('eMore'),remWhen=el<HTMLSelectElement>('eRemWhen'),cat=el<HTMLSelectElement>('eCat');
 const box=(i:string,s:string)=>{el(i).textContent=s;};
 const yes=(a:HTMLElement,b:boolean)=>a.setAttribute('aria-pressed',String(b));
 function chip(id:string,name:string,a:string,on:boolean,tip=''){return '<button type="button" class="chipb" data-act="'+a+'" data-id="'+h(id)+'" aria-pressed="'+on+'"'+(tip?' title="'+h(tip)+'"':'')+'>'+h(name)+'</button>';}
 function paint(id:string,markup:string){const e=el(id);if(e.innerHTML!==markup)e.innerHTML=markup;}
 const sourceChoices=(ty:string)=>ty==='transfer'?noncard:assets;
 const pnow=cachedProjection(model,now,false);
 const displayAmount=(id:string,name:string)=>{if(pnow.kind!=='ready')return name+': no verified opening balance yet.';
  const known=pnow.config.policies.find(p=>p.accountId===id)?.knownFrom;
  if(!known||known>now)return name+': no verified opening balance yet.';
  const n=pnow.report.balances.get(id);return name+' now: '+new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2}).format((n??0)/100);};
 const riskText:Record<string,string>={income:'V2 income must go into an asset account. Select Cash or Bank.',transfer:'Use Card bill payment for payments to a credit card.'};
 function payment(){
  const ty=selected()?.type||'expense',payment=ty==='payment',investment=ty==='investment',standard=ty==='transfer';
  if((payment||investment)&&d.mode!=='bank'){d.mode='bank';d.source='';}label('ePayLbl',payment||investment?'Paid from':ty==='income'?'Received in':ty==='transfer'||ty==='legacy'?'From':'Paid with');
  el('ePaySeg').classList.toggle('seg3',!payment&&!investment);
  el('ePaySeg').querySelectorAll<HTMLElement>('[data-v]').forEach(b=>{yes(b,b.dataset.v===d.mode);b.hidden=(payment||investment)&&b.dataset.v!=='bank';});
  const all=sourceChoices(ty),defined=preview&&d.mode!=='';const opts=defined&&!standard?all.filter(a=>role(a.id)===d.mode):all;
  let source=opts.find(a=>a.id===d.source);if(!source){d.source='';if(defined&&opts.length===1){source=opts[0];d.source=source!.id;}}
  if(!cards.some(a=>a.id===d.card))d.card=cards.length===1?cards[0]!.id:'';
  const p=el('ePayChips'),show=d.mode==='card'?cards:opts;
  p.hidden=!show.length||d.mode==='cash'&&defined&&opts.length===1;
  paint('ePayChips',show.map(a=>chip(a.id,a.name+(a.archived?' (archived)':''),d.mode==='card'?'e-cardpick':'e-acct',a.id===(d.mode==='card'?d.card:d.source))).join(''));
  el('ePayCardBox').hidden=!payment;
  paint('ePayCardChips',payment?cards.map(a=>chip(a.id,a.name,'e-cardpick',a.id===d.card)).join(''):'');
  el('eInvBox').hidden=!investment&&!standard;
  const ds=investment?(preview?assets.filter(a=>role(a.id)==='investment'):assets):noncard;
  const destinations=ds.filter(a=>a.id!==d.source);
  if((investment||standard)&&!destinations.some(a=>a.id===d.dest))d.dest=investment&&preview&&destinations.length===1?destinations[0]!.id:'';
  el('eInvBox').querySelector('span')!.textContent=standard?(d.refund?'Money coming from':'To account'):'Into which investment';
  el('eInvChips').setAttribute('aria-label',standard?'Other account':'Into which investment');
  paint('eInvChips',investment||standard?destinations.map(a=>chip(a.id,a.name,'e-invpick',a.id===d.dest)).join(''):'');
  const card=cards.find(k=>k.id===d.card),dest=ds.find(a=>a.id===d.dest);
  let hint='';
  if(ty==='legacy')hint='This original V1 category is not stored by V2. Use Transfer with both accounts if you do not need its legacy label.';
  else if(d.mode==='card'&&riskText[ty])hint=riskText[ty]!;
  else if(payment&&card)hint='Reduces what you owe on '+card.name+'. A transfer, so not counted as spending.';
  else if(investment&&dest)hint='Moves money into '+dest.name+'. V2 records a transfer between the two accounts, not spending.';
  else if(d.mode==='card'&&card){const w=cardConfig(model.configuration,card.id,model.cut.configSeq).windows.find(x=>x.start<=d.date&&d.date<=x.statementDate);if(w)hint='Stmt Date '+fmtDate(w.statementDate,true)+' · Pay By '+fmtDate(w.dueDate,true)+'.';}
  else if(d.mode==='card'&&!cards.length)hint='No active credit card accounts in V2.';
  else if(!source&&d.mode!=='card')hint=all.length?'Choose the account. V2 does not label assets as bank, cash or investment.':'No active funding accounts are configured in V2.';
  else if(d.mode==='')hint='Recorded account: '+(source?.name||'not available')+'. V2 does not store a Cash or Bank label.';
  else if(source&&!standard&&d.mode!=='card')hint=displayAmount(source.id,d.mode==='cash'?'Cash in hand':source.name);
  else if(standard)hint='V2 records a transfer between two distinct accounts. The chosen direction determines which account increases.';
  label('ePayHint',hint);el('ePayHint').hidden=!hint;
  label('eRefundLbl',ty==='legacy'||standard?'Money coming in (e.g. a loan repaid to you), not going out':'This is a refund (reduces spending in its category)');
 }
 function tags(){const c=selected(),cfg=reportingConfig(model.configuration,d.date as CalendarDate,model.cut.configSeq);
  const categoryIds=new Set((cfg.budget?.allocations||[]).filter(x=>x.unplanned).map(x=>x.accountId));
  const on=!!c?.accountId&&categoryIds.has(c.accountId),box=el('eDiscTagBox');box.hidden=!on;if(!on)return;
  const cur=val('eTag'),values=new Set(visibleJournal(model).flatMap(r=>{const e=r.event;return 'categoryAccount' in e&&categoryIds.has(e.categoryAccount)&&e.tag?[e.tag]:[];}));
  paint('eDiscTags',[...values].sort((a,b)=>a.localeCompare(b)).map(s=>chip(s,s,'e-dtag',s===cur)).join('')+'<button type="button" class="chipb chip-new" data-act="e-dtag-new">+ New tag</button>');}
 function setCat(key:string){d.category=key;cat.value=key;el('eCatChips').querySelectorAll<HTMLElement>('[data-id]').forEach(b=>yes(b,b.dataset.id===key));payment();tags();linkVisibility();}
 function setDate(s:string){d.date=s;input('eDate').value=s;input('eDatePick').value=s;const which=s===now?'0':s===day(now,-1)?'-1':'cal';
  el('eDateSeg').querySelectorAll<HTMLElement>('[data-act]').forEach(b=>yes(b,(b.dataset.d||'cal')===which));const bt=el('eCalBtn');bt.lastChild!.textContent=which==='cal'?fmtDate(s,s.slice(0,4)!==now.slice(0,4)):'Other day';reminder();payment();tags();}
 function reminder(){const on=remOn.checked,custom=remWhen.value==='date';el('eRemBox').hidden=!on;el('eRemDateF').hidden=!custom;
  if(on&&custom&&!input('eRemDate').value)input('eRemDate').value=day(now,30);
  const due=custom?input('eRemDate').value:day(d.date,Number(remWhen.value));
  label('eRemShow',on?(due?'Reminder for '+fmtDate(due,true)+' · ':'')+'V2 cannot save this reminder':'');}
 function updateCalc(){const raw=val('eAmt');if(!raw||/^\d+(?:\.\d+)?$/.test(cleanExpression(raw))){calc.textContent='';calc.className='';return;}
  try{const cents=entryPaise(raw);calc.textContent='= '+new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2}).format(cents/100);calc.className='';}
  catch{calc.textContent=/[+*/(\-]$/.test(cleanExpression(raw))?'':"Can't work this out";calc.className='bad';}}
 const linkedField=document.createElement('label');linkedField.className='field entry-link';linkedField.hidden=true;linkedField.innerHTML='<span>Linked purchase ID (optional)</span><input id="entry-link" type="text" autocomplete="off" aria-label="Linked purchase ID (optional)">';more.appendChild(linkedField);const linked=input('entry-link');linked.value=d.linked;
 function linkVisibility(){const isSpend=selected()?.type==='expense';let negative=false;try{negative=entryPaise(val('eAmt'))<0;}catch{}linkedField.hidden=!linked.value.trim()&&!(isSpend&&(refund.checked!==negative));}
 function values():EntryDraft{return {...d,amount:val('eAmt'),date:input('eDate').value,note:val('eNote'),member:val('eMember'),tag:val('eTag'),linked:linked.value.trim(),refund:refund.checked,reminder:remOn.checked};}
 const textbox=['eAmt','eNote','eMember','eTag','eRemTag'];for(const k of textbox){const e=el(k);e.setAttribute('contenteditable','plaintext-only');if(e.contentEditable!=='plaintext-only')e.contentEditable='true';e.addEventListener('paste',ev=>{ev.preventDefault();putText(e,(ev.clipboardData?.getData('text/plain')||'').replace(/\s*[\r\n]+\s*/g,' '));e.dispatchEvent(new Event('input',{bubbles:true}));});}
 label('entryTitle',edit?'Edit entry':'Add entry');box('eAmt',d.amount);box('eNote',d.note);box('eMember',d.member);box('eTag',d.tag);
 refund.checked=d.refund;more.open=!!(d.member||d.tag||d.refund||d.linked);
 const cs=(xs:typeof choices)=>xs.map(c=>chip(c.key,c.label,'e-chip',c.key===d.category,c.label)).join('');
 paint('eCatChips',cs(choices.filter(c=>c.type==='expense'))+(choices.some(c=>c.type!=='expense')?'<span class="chipsep" aria-hidden="true"></span>':'')+cs(choices.filter(c=>c.type!=='expense')));
 cat.innerHTML=choices.map(c=>'<option value="'+h(c.key)+'">'+h(c.label)+'</option>').join('');
 const del=el<HTMLButtonElement>('eDel'),again=el<HTMLButtonElement>('eAgain');del.hidden=!edit;again.hidden=edit;again.value='again';
 const save=el<HTMLButtonElement>('eSave');
 if(preview){save.title='Read-only preview: no entry will be saved';again.title=save.title;del.title='Read-only preview: no entry will be deleted';}
 form.querySelector('.entryfoot')!.prepend(bad); // V1 moves errors to the sticky action bar on boot.
 setCat(d.category);setDate(d.date);updateCalc();
 form.addEventListener('input',ev=>{const t=ev.target as HTMLElement;if(textbox.includes(t.id)&&!t.textContent)t.replaceChildren();if(t.id==='eAmt'){updateCalc();linkVisibility();}if(t.id==='eTag')tags();});
 form.addEventListener('change',ev=>{const t=ev.target as HTMLElement;if(t.id==='eDatePick'&&input(t.id).value)setDate(input(t.id).value);
  if(t.id==='eRemOn'||t.id==='eRemWhen'||t.id==='eRemDate')reminder();if(t.id==='eRefund'){d.refund=refund.checked;linkVisibility();payment();}});
 form.addEventListener('keydown',ev=>{if(ev.key!=='Enter'||ev.isComposing)return;const t=ev.target as HTMLElement;if(!textbox.includes(t.id))return;ev.preventDefault();
  if(t.id==='eAmt'&&/[\d)]$/.test(cleanExpression(val('eAmt')))){box('eAmt',val('eAmt').replace(/[\s.]+$/,'')+'+');boxFocus(amt);updateCalc();}
  else if(t.id==='eNote')form.requestSubmit(save);else t.blur();});
 form.addEventListener('pointerdown',ev=>{if((ev.target as HTMLElement).closest('[data-calc]'))ev.preventDefault();});
 let armed=false;
 form.addEventListener('click',ev=>{const t=ev.target as HTMLElement,b=t.closest<HTMLElement>('button'),lbl=t.closest<HTMLElement>('[data-focus]');if(!b){if(t===amt.parentElement)boxFocus(amt);else if(lbl&&lbl.firstElementChild?.contains(t))boxFocus(el(lbl.dataset.focus!));return;}
  const act=b.dataset.act,k=b.dataset.id||'',op=b.dataset.calc;
  if(op){if(op==='='){try{box('eAmt',decimalRupees(entryPaise(val('eAmt'))));boxFocus(amt);}catch{}}
   else {const waiting=val('eAmt').match(/[-+×÷*/−–]\s*$/);if(waiting&&(op!=='-'||waiting[0].includes('+'))){box('eAmt',val('eAmt').slice(0,waiting.index));boxFocus(amt);}putText(amt,op);}updateCalc();linkVisibility();return;}
  if(b===again){const prev=save.value;save.value='again';form.requestSubmit(save);save.value=prev;return;}
  if(b===del){if(preview){showError('Read-only prototype: no transaction was deleted.');return;}
   if(!armed){armed=true;del.classList.add('armed');del.textContent='Tap again to delete';return;}
   del.disabled=true;void onDelete().catch(e=>{del.disabled=false;showError(e instanceof Error?e.message:'Deletion failed.');});return;}
  if(act==='close-entry'){dialog.close();return;}
  if(act==='e-cal'){const p=input('eDatePick');try{p.showPicker();}catch{p.focus();p.click();}}
  else if(act==='e-date')setDate(day(now,Number(b.dataset.d)));
  else if(act==='e-chip')setCat(k);
  else if(act==='e-pay'){if(d.mode!==b.dataset.v){d.mode=b.dataset.v as PayMode;d.source='';}payment();}
  else if(act==='e-acct'){d.source=k;payment();}
  else if(act==='e-cardpick'){d.card=k;payment();}
  else if(act==='e-invpick'){d.dest=k;payment();}
  else if(act==='e-dtag'){box('eTag',val('eTag')===k?'':k);tags();}
  else if(act==='e-dtag-new'){more.open=true;boxFocus(el('eTag'));}});
 dialog.querySelector('#entryScrim')!.addEventListener('click',e=>{if(e.target===e.currentTarget)dialog.close();});
 const coarse=window.matchMedia('(pointer:coarse)').matches;
 const viewport=window.visualViewport,initial=Math.max(window.innerHeight,viewport?.height||0);
 const onResize=()=>{const keyboard=!!(coarse&&viewport&&initial-viewport.height>130);document.documentElement.classList.toggle('entry-kb',keyboard);
  dialog.style.setProperty('--nvh',viewport?.height+'px');dialog.style.setProperty('--nvt',(viewport?.offsetTop||0)+'px');};
 viewport?.addEventListener('resize',onResize);viewport?.addEventListener('scroll',onResize);
 dialog.addEventListener('close',()=>{viewport?.removeEventListener('resize',onResize);viewport?.removeEventListener('scroll',onResize);document.documentElement.classList.remove('entry-kb');dialog.remove();if(openedFrom?.isConnected)openedFrom.focus({preventScroll:true});},{once:true});
 dialog.showModal();onResize();if(!edit&&!coarse)boxFocus(amt);else el('entryTitle').focus({preventScroll:true});form.scrollTop=0;
 return {dialog,form,values,showError,event:(id:string)=>buildEntry(values(),choices,model.accounts,id),
 resetAfterAdd(){box('eAmt','');box('eNote','');refund.checked=false;d.refund=false;linked.value='';remOn.checked=false;remWhen.value='60';input('eRemDate').value='';box('eRemTag','');updateCalc();reminder();payment();linkVisibility();showError('');if(!coarse||document.documentElement.classList.contains('entry-kb'))boxFocus(amt);else (document.activeElement as HTMLElement)?.blur();form.scrollTop=0;}};
}
