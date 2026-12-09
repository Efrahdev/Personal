import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSnapshot} from '../dist-browser/browser/financial-replica.js';
const accounts=[{id:'bank',kind:'asset',name:'Bank',archived:false,version:1},{id:'food',kind:'expense',name:'Food',archived:false,version:1}];
const command={operationId:'budget-1',expectedVersion:0,value:{kind:'budget',snapshot:{period:{id:'2026-12',start:'2026-12-01',end:'2026-12-31'},allocations:[{accountId:'food',group:'Variable',unplanned:false,amount:10000}]}}};
const config={seq:1,version:1,actor:'owner',hash:'a'.repeat(64),command,recordedAt:'2026-12-09T01:00:00.000Z',journalBasis:0,journalSeq:null};
const journal={transactionId:'txn-1',revision:1,commitSeq:1,recordedAt:'2026-12-09T01:00:00.000Z',status:'active',event:{id:'txn-1',kind:'expense',date:'2026-12-09',amount:500,categoryAccount:'food',fundingAccount:'bank'},lines:[{accountId:'food',side:'debit',amount:500},{accountId:'bank',side:'credit',amount:500}]};
const input={status:'ok',basis:{journalSeq:1,configSeq:1},accounts,journal:{status:'ok',changes:[journal],nextCursor:1,hasMore:false},configuration:{changes:[config],nextCursor:1,hasMore:false}};
test('snapshot parser validates both streams against one basis',()=>{
 const p=parseSnapshot(input,0,0);assert.equal(p.basis.journalSeq,1);assert.equal(p.basis.configSeq,1);assert.equal(p.journal.changes.length,1);assert.equal(p.configuration.changes[0].command.operationId,'budget-1');assert.equal(p.accounts.length,2);
});
test('snapshot parser rejects mixed cuts, bad cursors and unknown fields',()=>{
 assert.throws(()=>parseSnapshot({...input,basis:{journalSeq:0,configSeq:1}},0,0));
 assert.throws(()=>parseSnapshot({...input,configuration:{...input.configuration,nextCursor:0}},0,0));
 assert.throws(()=>parseSnapshot({...input,extra:true},0,0));
 assert.throws(()=>parseSnapshot(input,1,0));
});
