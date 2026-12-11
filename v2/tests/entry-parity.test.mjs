import test from 'node:test';
import assert from 'node:assert/strict';
import {entryPaise,decimalRupees,categoryChoices,draftFor,buildEntry} from '../dist-browser/browser/entry-model.js';
const a=(id,kind,name=id,purpose)=>({id,kind,name,archived:false,version:1,...(purpose?{purpose}:{})});
const ac=[a('asset-x','asset','An ambiguous name'),a('asset-y','asset','An ambiguous name'),a('c','liability','Synthetic card','card'),a('debt','liability'),a('wk','expense'),a('pay','income'),a('clear','clearing')],map=new Map(ac.map(a=>[a.id,a])),cs=categoryChoices(ac);
const base=()=>({...draftFor(undefined,'2026-12-10',cs),source:'asset-x',amount:'450',note:'',member:'',tag:''});
const build=d=>buildEntry({...base(),...d},cs,map,'id');
test('V1 field calculator: dictation, parentheses, unary minus, final plus, exact rational round and magnitude',()=>{
 for(const [input,expected] of [['3 x 150',45000],['220 plus 260',48000],['Rs. 1,000/-',100000],['-12.25',-1225],['5−(3×2)',-100],['(1/3)*3',100],['450+',45000],['.025',3],['−.025',-3],['1200 divided by 4',30000],['.1 plus .2',30],['90071992547409.91',Number.MAX_SAFE_INTEGER]])assert.equal(entryPaise(input),expected,input);
 for (const q of ['','0/0','3*','alert(1)','1e5','5(3)','(3+1','1'.repeat(251),'90071992547409.92'])assert.throws(()=>entryPaise(q));
 assert.equal(decimalRupees(Number.MAX_SAFE_INTEGER),'90071992547409.91');assert.equal(decimalRupees(-10),'-0.1');
});
test('canonical data-changing distinctions survive all five entry types and V1 negative-checkbox truth table',()=>{
 assert.equal(build({}).kind,'expense');assert.equal(build({refund:true}).kind,'refund');assert.equal(build({amount:'-1'}).kind,'refund');
 assert.equal(build({amount:'-1',refund:true}).kind,'expense');assert.equal(build({category:'account:pay'}).receivingAccount,'asset-x');
 assert.equal(build({category:'action:payment',card:'c'}).payingAccount,'asset-x');assert.equal(build({mode:'card',card:'c'}).fundingAccount,'c');
 for(const kind of ['transfer','investment'])assert.equal(build({category:'action:'+kind,dest:'asset-y'}).destinationAccount,'asset-y');
 assert.deepEqual([build({category:'action:transfer',dest:'debt',refund:true}).sourceAccount,build({category:'action:transfer',dest:'debt',refund:true}).destinationAccount],['debt','asset-x']);
});
test('no synthetic assignment, category or reminder is silently discarded',()=>{
 for(const op of [{source:''},{source:'clear'},{source:'c'},{mode:'card',card:'debt'},{category:'action:transfer',dest:'asset-x'},{category:'action:investment',dest:'debt'},{category:'action:payment',card:'c',refund:true},{category:'action:investment',dest:'asset-y',refund:true},{category:'account:pay',mode:'card',card:'c'},{category:'account:pay',refund:true},{category:'action:transfer',dest:'debt',amount:'-1'},{category:'action:loan'},{category:'action:savings'},{category:'action:atm'},{reminder:true},{date:'2026-02-29'},{category:'bogus'},{amount:'0'},{linked:'parent'}])assert.throws(()=>build(op),undefined,JSON.stringify(op));
 assert.equal(base().source,'asset-x');assert.equal(draftFor(undefined,'2026-12-10',cs).source,'');
});
test('edit keeps optional linkage, long text, exact rupees and posting sides; a cleared/expired identity cannot be posted',()=>{
 const old=build({amount:'90071992547409.91',refund:true,linked:'parent',note:'n'.repeat(501),member:'Alice <1>',tag:'work & kits'});
 const d=draftFor(old,'2026-12-10',cs);assert.deepEqual(buildEntry(d,cs,map,'id'),old);
 assert.throws(()=>buildEntry({...d,refund:false},cs,map,'id'),/link/i);assert.throws(()=>build({note:'x'.repeat(10001)}),/longer/);
 assert.throws(()=>buildEntry({...base(),source:'asset-x'},cs,new Map([...map,['asset-x',{...ac[0],archived:true}]]),'id'),/Choose/);
 assert.throws(()=>draftFor({...old,kind:'reconciliation'},'2026-12-10',cs),/append-only/);
});
