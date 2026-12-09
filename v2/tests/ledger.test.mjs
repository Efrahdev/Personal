import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accountIndex,post,project,assertBalanced} from '../dist/domain/ledger.js';
import {parseEvent} from '../dist/domain/validation.js';
import {MemoryWriter} from '../dist/infrastructure/memory-writer.js';
const accounts=[['bank','asset'],['cash','asset'],['investment','asset'],['card','liability','card'],['loan','liability'],['food','expense'],['salary','income'],['opening','equity'],['unknown','clearing']].map(([id,kind,purpose])=>({id,kind,name:id,archived:false,version:1,...(purpose?{purpose}:{})}));
const index=accountIndex(accounts), today='2026-12-09';
const event=(id,kind,amount,fields={},date=today)=>({id,kind,amount,date,...fields});
const expense=(id,amount,fundingAccount='bank',date=today)=>event(id,'expense',amount,{categoryAccount:'food',fundingAccount},date);
const payment=(id,amount,date=today)=>event(id,'card-payment',amount,{cardAccount:'card',payingAccount:'bank'},date);
const save=(event,expectedRevision=0,operationId=event.id)=>({kind:'save',operationId,expectedRevision,event});
const del=(transactionId,expectedRevision,operationId='delete-'+transactionId)=>({kind:'delete',operationId,expectedRevision,transactionId});
const writer=()=>new MemoryWriter(accounts,actor=>actor==='owner',()=> '2026-12-09T01:00:00.000Z');
async function commit(w,c){const r=await w.commit('owner',c);assert.equal(r.status,'committed',JSON.stringify(r));return r;}
const balances=(w,date=today,cutoff)=>Object.fromEntries(project(w.history(),index,date,cutoff));
test('six event types produce equal debit and credit; refunds reverse expense',()=>{
  for(const [e,debit,credit] of [[expense('e',100),'food','bank'],[event('r','refund',100,{categoryAccount:'food',fundingAccount:'card'}),'card','food'],[event('i','income',100,{categoryAccount:'salary',receivingAccount:'bank'}),'bank','salary'],[event('t','transfer',100,{sourceAccount:'bank',destinationAccount:'cash'}),'cash','bank'],[payment('p',100),'card','bank'],[event('o','reconciliation',100,{debitAccount:'bank',creditAccount:'opening'}),'bank','opening']]){
    const lines=post(e,index);assertBalanced(lines);assert.deepEqual(lines,[{accountId:debit,side:'debit',amount:100},{accountId:credit,side:'credit',amount:100}]);
  }
});
test('runtime validation rejects malformed data and wrong account relationships',()=>{
  for(const e of [null,[],{...expense('x',100),amount:'100'},{...expense('x',100),amount:0},{...expense('x',100),amount:-1},{...expense('x',100),amount:1.5},{...expense('x',100),amount:Infinity},{...expense('x',100),date:'2026-02-29'},{...expense('x',100),id:'bad id'},{...expense('x',100),lines:[]},{...expense('x',100),kind:'bogus'},expense('x',100,'missing'),expense('x',100,'loan'),{...payment('x',100),cardAccount:'loan'},event('x','transfer',100,{sourceAccount:'bank',destinationAccount:'bank'}),event('x','transfer',100,{sourceAccount:'bank',destinationAccount:'card'}),event('x','reconciliation',100,{debitAccount:'food',creditAccount:'opening'})]) assert.throws(()=>post(e,index));
  assert.throws(()=>accountIndex([...accounts,accounts[0]]));
  assert.throws(()=>post(expense('x',100),accountIndex(accounts.map(a=>a.id==='bank'?{...a,archived:true}:a))));
  assert.throws(()=>assertBalanced([{accountId:'bank',side:'debit',amount:1},{accountId:'food',side:'credit',amount:2}]));
  assert.equal(parseEvent({...expense('x',100),note:'=1+1'}).note,'=1+1');
});
test('card purchase, refund, repayment, overpayment and future movement',async()=>{
  const w=writer();await commit(w,save(event('o','reconciliation',10000000,{debitAccount:'bank',creditAccount:'opening'})));await commit(w,save(expense('p',1000000,'card')));await commit(w,save(event('r','refund',200000,{categoryAccount:'food',fundingAccount:'card',linkedTxnId:'p'})));await commit(w,save(payment('f',800000,'2026-12-10')));
  assert.deepEqual(balances(w),{bank:10000000,opening:-10000000,food:800000,card:-800000});assert.equal(balances(w,'2026-12-10').card,0);assert.equal(balances(w,'2026-12-10').bank,9200000);
  await commit(w,save(payment('over',100000,'2026-12-10')));assert.equal(balances(w,'2026-12-10').card,100000);assert.equal(balances(w,'2026-12-10').food,800000);
});
test('income, ATM and investment never inflate expense',async()=>{
  const w=writer();await commit(w,save(event('s','income',3000000,{categoryAccount:'salary',receivingAccount:'bank'})));await commit(w,save(event('a','transfer',500000,{sourceAccount:'bank',destinationAccount:'cash'})));await commit(w,save(event('i','transfer',2000000,{sourceAccount:'bank',destinationAccount:'investment'})));assert.deepEqual(balances(w),{bank:500000,salary:-3000000,cash:500000,investment:2000000});
});
test('revision and effective-date cutoffs, deletion, audit history and no resurrection',async()=>{
  const w=writer();await commit(w,save(expense('p',100)));await commit(w,save(expense('p',200,'bank','2026-12-10'),1,'edit'));assert.equal(balances(w).food,undefined);assert.equal(balances(w,today,1).food,100);assert.equal(balances(w,'2026-12-10').food,200);await commit(w,del('p',2));assert.equal(balances(w,'2026-12-10').food,undefined);assert.equal((await w.readRevision('p',1)).event.amount,100);assert.equal((await w.commit('owner',save(expense('p',100),3,'resurrect'))).code,'deleted-transaction');assert.equal(w.history().length,3);
});
test('retry idempotency, conflicting edits, actor permission and invalid input',async()=>{
  const w=writer(), c=save(expense('p',100));const first=await commit(w,c);assert.deepEqual(await w.commit('owner',c),first);assert.equal((await w.commit('owner',save(expense('p',200),0,'p'))).code,'operation-id-reuse');assert.equal((await w.commit('guest',c)).code,'forbidden');assert.equal((await w.commit('owner',{...c,event:{...c.event,amount:0}})).status,'rejected');const r=await Promise.all([w.commit('owner',save(expense('p',200),1,'edit1')),w.commit('owner',save(expense('p',300),1,'edit2'))]);assert.deepEqual(r.map(x=>x.status).sort(),['committed','conflict']);assert.equal(w.history().length,2);assert.deepEqual(await w.commit('owner',c),first);
});
test('linked refund integrity and rejection leaves history unchanged',async()=>{
  const w=writer();const refund=(id,amount)=>event(id,'refund',amount,{categoryAccount:'food',fundingAccount:'bank',linkedTxnId:'p'});assert.equal((await w.commit('owner',save(refund('r',30)))).code,'unknown-refund-purchase');await commit(w,save(expense('p',100)));await commit(w,save(refund('r',30)));assert.equal((await w.commit('owner',save(refund('r2',80)))).code,'refund-exceeds-purchase');assert.equal((await w.commit('owner',save(expense('p',20),1,'edit'))).code,'refund-exceeds-purchase');assert.equal((await w.commit('owner',del('p',1))).code,'unknown-refund-purchase');assert.equal(w.history().length,2);await commit(w,del('r',1));await commit(w,del('p',1,'delete-p2'));
});
test('deterministic randomized sequence reconciles with independent arithmetic',async()=>{
  const w=writer();let seed=123456789;const next=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed;};let bank=0,card=0,food=0;
  for(let i=0;i<500;i++){const n=next()%10000+1,k=next()%3,id='t'+i;let e;if(k===0){e=expense(id,n);bank-=n;food+=n;}else if(k===1){e=expense(id,n,'card');card-=n;food+=n;}else{e=payment(id,n);bank-=n;card+=n;}await commit(w,save(e));}
  assert.deepEqual(balances(w),{bank,card,food});assert.equal(bank+card+food,0);assert.equal(w.history().length,500);
});
test('corrupt history and mismatched postings fail closed',async()=>{
  const w=writer();await commit(w,save(expense('p',100)));const r=w.history()[0];assert.throws(()=>project([r,r],index,today));assert.throws(()=>project([{...r,revision:2}],index,today));assert.throws(()=>project([{...r,lines:[{accountId:'food',side:'debit',amount:100},{accountId:'cash',side:'credit',amount:100}]}],index,today));r.event.amount=500;assert.equal(balances(w).food,100);
});
