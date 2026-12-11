import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ENTRY_HEADERS,parseLegacyConfig,migrateV1DryRun} from '../dist/migration/legacy-dry-run.js';
import {accountIndex,project,assertBalanced} from '../dist/domain/ledger.js';
const config={cycleStartDay:25,accounts:[{id:'bank',cls:'Bank',name:'Synthetic bank'},{id:'cash',cls:'Cash',name:'Synthetic cash'},{id:'fund',cls:'FD',name:'Synthetic investment'}],cards:[{id:'card',name:'Synthetic card'}],cardsRemoved:[{id:'oldcard',name:'Synthetic archived card'}],categories:[{id:'food',name:'Synthetic food',type:'Expense'},{id:'salary',name:'Synthetic salary',type:'Income'},{id:'repay',name:'Card repayment',type:'Transfer',role:'cardpay'},{id:'invest',name:'Investment',type:'Transfer',role:'invest'},{id:'atm',name:'ATM',type:'Transfer'},{id:'adjust',name:'Card correction',type:'Transfer',role:'cardadj'}]};
const configRows=(c=config)=>[['Key','Value','Note'],['config part 1',JSON.stringify(c),'']];
const entry=(id,type,cat,amount,acct='',card='',refund='',date='2026-11-25',cycle='Dec-26')=>[id,date,cycle,type,'',amount,'','','','Synthetic member','Synthetic tag',refund,cat,acct,card,'original-created','original-saved'];
const source=(entries=[],overrides={})=>({entries:[ENTRY_HEADERS,...entries],balances:[['Date','Account ID','Account','Balance']],cardFix:[['Card ID','Card','Statement date','Your figure']],config:configRows(),...overrides});
const options={recordedAt:'2026-12-10T00:00:00.000Z',atmDestinations:{atm:'cash'}};
const run=(entries,opts={},overrides={})=>migrateV1DryRun(source(entries,overrides),{...options,...opts});
test('legacy chunks are ordered, complete, and fixed cycle enforced',()=>{
 const s=JSON.stringify(config),half=Math.floor(s.length/2);
 assert.deepEqual(parseLegacyConfig([['Key','Value','Note'],['config part 2',s.slice(half)],['config part 1',s.slice(0,half)]]),config);
 assert.throws(()=>parseLegacyConfig([['Key','Value','Note'],['config part 2',s]]),/missing-config-chunk/);
 assert.throws(()=>parseLegacyConfig(configRows({...config,cycleStartDay:1})),/unsupported-cycle-start/);
});
test('purchase, refund and payment post once and reconcile exactly in paise',()=>{
 const r=run([entry('purchase','Expense','food',10000,'','card'),entry('refund','Expense','food','2000.05','','card','Yes'),entry('payment','Transfer','repay',7999.95,'bank','card')]);
 assert.equal(r.coverage.converted,3);assert.equal(r.coverage.rejected,0);
 for(const j of r.journal)assertBalanced(j.lines);
 const balances=project(r.journal,accountIndex(r.accounts),'2026-12-01');
 assert.equal(balances.get('v1-card-card'),0);assert.equal(balances.get('v1-a-bank'),-799995);assert.equal(balances.get('v1-cat-food'),799995);
 assert.deepEqual(r.cycles[0].difference,{incomePaise:'0',expenditurePaise:'0',transferPaise:'0'});
 assert.equal(r.readyToImport,false);assert.equal(r.provenance[0].createdAt,'original-created');
});
test('ATM and inv: destination are transfers, not expenditure',()=>{
 const r=run([entry('atm','Transfer','atm',5000,'bank'),entry('invest','Transfer','invest',20000,'bank','inv:fund'),entry('salary','Income','salary',30000,'bank')]);
 const b=project(r.journal,accountIndex(r.accounts),'2026-12-01');
 assert.equal(b.get('v1-a-bank'),500000);assert.equal(b.get('v1-a-cash'),500000);assert.equal(b.get('v1-a-fund'),2000000);
 assert.equal(r.cycles[0].candidate.expenditurePaise,'0');assert.equal(r.cycles[0].candidate.incomePaise,'3000000');
});
test('unknown funding is explicit clearing, never an inferred bank',()=>{
 const r=run([entry('missing','Expense','food',12.34)]);
 assert.equal(r.journal[0].event.fundingAccount,'v1-unknown-funding');
 assert.ok(r.issues.some(x=>x.code==='unknown-funding-account'));assert.equal(r.readyToImport,false);
});
test('card adjustment is quarantined; source and candidate totals disclose difference',()=>{
 const r=run([entry('correction','Transfer','adjust',25,'','card')]);
 assert.equal(r.coverage.rejected,1);assert.equal(r.journal.length,0);assert.equal(r.cycles[0].difference.transferPaise,'2500');
 assert.ok(r.issues.some(x=>x.code==='card-adjustment-needs-statement-assignment'));
});
test('dates retain 25th-24th boundary and reject mismatched legacy cycles',()=>{
 const r=run([entry('before','Expense','food',1,'bank','','','2026-11-24','Nov-26'),entry('after','Expense','food',1,'bank'),entry('bad','Expense','food',1,'bank','','','2026-11-25','Nov-26')]);
 assert.deepEqual(r.cycles.map(x=>x.cycle),['2026-11','2026-12']);
 assert.equal(r.coverage.rejected,1);assert.ok(r.issues.some(x=>x.code==='legacy-cycle-mismatch'));
});
test('duplicate IDs and malformed amounts reject rather than silently round or drop',()=>{
 const a=entry('duplicate','Expense','food',1,'bank');
 const r=run([a,a,entry('precision','Expense','food','1.001','bank'),entry('negative','Expense','food',-1,'bank')]);
 assert.equal(r.coverage.rejected,4);assert.equal(r.journal.length,0);
 assert.equal(r.issues.filter(x=>x.code==='duplicate-source-id').length,2);
});
test('archived cards remain valid for historical postings; unknown IDs reject',()=>{
 const r=run([entry('archived','Expense','food',1,'','oldcard'),entry('bad','Expense','food',1,'bad-bank')]);
 assert.equal(r.coverage.converted,1);assert.equal(r.coverage.rejected,1);
 assert.equal(r.accounts.find(a=>a.id==='v1-card-oldcard').archived,true);
});
test('snapshot evidence and issuer adjustments block import without fabricating opening balances',()=>{
 const r=run([],{},{balances:[['Date','Account ID','Account','Balance'],['2026-11-25','bank','Synthetic bank',100],['2026-11-25','time:bank','',123]],cardFix:[['Card ID','Card','Statement date','Your figure'],['card','Synthetic card','2026-11-25',50]]});
 assert.equal(r.coverage.balanceRows,2);assert.equal(r.coverage.cardFixRows,1);assert.equal(r.journal.length,0);
 assert.ok(r.issues.some(x=>x.code==='snapshot-timestamp-needs-coverage'));assert.ok(r.issues.some(x=>x.code==='issuer-figure-needs-statement-assignment'));
});
test('same export and options are deterministic; caller-provided import timestamp is not historical timestamp',()=>{
 const a=entry('a','Expense','food',1,'bank'),b=entry('b','Expense','food',2,'bank');
 assert.deepEqual(run([b,a]),run([b,a]));assert.deepEqual(run([b,a]).journal,run([a,b]).journal);
 assert.equal(run([a]).journal[0].recordedAt,options.recordedAt);
});
test('ambiguous loan or owed class requires explicit classification',()=>{
 const cfg={...config,accounts:[...config.accounts,{id:'loan',cls:'Loan',name:'Synthetic loan'}]};
 const r=run([],{},{config:configRows(cfg)});
 assert.ok(r.issues.some(x=>x.code==='account-class-needs-policy'));
 const fixed=run([],{accountKinds:{loan:'liability'}},{config:configRows(cfg)});
 assert.equal(fixed.accounts.find(x=>x.id==='v1-a-loan').kind,'liability');
});
