import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPreviewModel} from '../dist-browser/browser/preview-data.js';
import {financeSetupCommand,renderFinanceSetupDialog} from '../dist-browser/browser/finance-setup.js';
import {cardConfig} from '../dist/domain/financial-config.js';
import {planReconciliation} from '../dist/application/reconciliation.js';
const day='2026-12-09';
const context=()=>createPreviewModel(day);
const ids={operationId:'cfg-verify-1',observationId:'balance-test-1',capturedAt:'2026-12-09T01:00:00.000Z'};
const form=(m,fields)=>({get:k=>({journalBasis:String(m.cut.journalSeq),configBasis:String(m.cut.configSeq),...fields})[k]??null});
const bank={kind:'balance',accountId:'bank-main'};
const card={kind:'balance',accountId:'card-everyday'};
const explicit={kind:'card-window',accountId:'card-everyday'};
const balance={effectiveDate:day,observed:'1234.56',equityAccount:'opening-equity'};
test('balance captures exact signed integer paise on the current cut, no synthetic event sent by the browser',()=>{
 const m=context(),v=financeSetupCommand(m,day,bank,form(m,balance),ids);
 assert.deepEqual(v,{operationId:ids.operationId,expectedVersion:0,value:{kind:'observation',equityAccount:'opening-equity',observation:{id:ids.observationId,accountId:'bank-main',date:day,capturedAt:ids.capturedAt,coveredThroughSeq:m.cut.journalSeq,observed:123456}}});
 const change=planReconciliation(m.journal,m.accounts,v.value.observation,v.value.equityAccount,day);
 assert.equal(change.prior+change.delta,123456);
});
test('an observation with no difference does not add a posting',()=>{
 const m=context(),v=financeSetupCommand(m,day,bank,form(m,balance),ids);
 const first=planReconciliation(m.journal,m.accounts,v.value.observation,v.value.equityAccount,day);
 assert.notEqual(first.prior,null);
 const same=financeSetupCommand(m,day,bank,form(m,{...balance,observed:(first.prior/100).toFixed(2)}),ids);
 assert.equal(planReconciliation(m.journal,m.accounts,same.value.observation,same.value.equityAccount,day).event,null);
});
test('stale cuts, ambiguous or non-equity selections, and future observations fail closed',()=>{
 const m=context();
 assert.throws(()=>financeSetupCommand(m,day,bank,form(m,{...balance,journalBasis:'0'}),ids),/changed-reopen/);
 assert.throws(()=>financeSetupCommand(m,day,bank,form(m,{...balance,configBasis:'0'}),ids),/changed-reopen/);
 assert.throws(()=>financeSetupCommand(m,day,bank,form(m,{...balance,equityAccount:'bank-main'}),ids),/reconciliation-account/);
 assert.throws(()=>financeSetupCommand(m,day,bank,form(m,{...balance,effectiveDate:'2026-12-10'}),ids),/future-observation/);
 assert.throws(()=>financeSetupCommand(m,day,bank,form(m,{...balance,observed:'100.123'}),ids),/fractional digits/);
});
test('card amount owed is a credit balance in the ledger; card credit reverses the sign',()=>{
 const m=context(),statementId=cardConfig(m.configuration,card.accountId).windows.find(w=>w.start<=day&&day<=w.statementDate).id;
 const get=(direction,amount='1234.56')=>financeSetupCommand(m,day,card,form(m,{...balance,observed:amount,statementId,liabilityDirection:direction}),ids);
 assert.equal(get('owed').value.observation.observed,-123456);
 assert.equal(get('credit').value.observation.observed,123456);
 assert.equal(get('owed').value.statementId,statementId);
 assert.throws(()=>get('owed','-2.00'),/choose-owed-or-credit/);
 assert.throws(()=>financeSetupCommand(m,day,card,form(m,{...balance,liabilityDirection:'owed',statementId:'unknown'}),ids),/known-statement/);
});
test('explicit window may append seamlessly; invalid overlap and gap cannot enter the outbox',()=>{
 const m=context(),state={start:'2027-01-16',statementDate:'2027-02-15',dueDate:'2027-03-04'};
 const v=financeSetupCommand(m,day,explicit,form(m,state),ids);
 assert.equal(v.expectedVersion,0);
 assert.deepEqual(v.value.window,{id:state.statementDate,...state,ruleVersion:2});
 assert.throws(()=>financeSetupCommand(m,day,explicit,form(m,{...state,start:'2027-01-17'}),ids),/follow-previous-close/);
 assert.throws(()=>financeSetupCommand(m,day,explicit,form(m,{...state,start:'2027-01-15'}),ids),/overlapping-statement-window/);
 assert.throws(()=>financeSetupCommand(m,day,explicit,form(m,{...state,dueDate:'2027-02-15'}),ids),/invalid-statement-window/);
});
test('editing due date cannot move statement dates and uses the current version',()=>{
 const m=context(),windowId='2026-12-15',old=cardConfig(m.configuration,card.accountId).windows.find(x=>x.id===windowId);
 const v=financeSetupCommand(m,day,{...explicit,windowId},form(m,{dueDate:'2027-01-05',start:'2000-01-01',statementDate:'2000-01-01'}),ids);
 assert.equal(v.expectedVersion,1);
 assert.deepEqual(v.value.window,{...old,dueDate:'2027-01-05',ruleVersion:2});
});
test('preview action remains unavailable for writes and discloses the scope',()=>{
 const m=context(),sample=renderFinanceSetupDialog(m,day,card,true);
 assert.match(sample,/<button type="submit" class="primary" disabled>/);
 assert.match(sample,/Read-only preview/);
 assert.match(sample,/Apply correction to statement/);
});
test('form commands save through the durable configuration writer and preserve idempotent atomic reconciliation',async()=>{
 const {fixture}=await import('./sheets-fixture.mjs');
 const {appsScriptHost}=await import('../dist/infrastructure/apps-script-host.js');
 const {ConfigWriter}=await import('../dist/infrastructure/config-writer.js');
 const {project}=await import('../dist/domain/ledger.js');
 const f=fixture(true),port=()=>appsScriptHost(f.services,f.config);
 const snapshot=()=>{const h=port();assert.equal(h.lock(),true);try{const s=h.read();return {accounts:s.accounts,journal:s.history,configuration:s.configuration.history,cut:{journalSeq:s.history.length,configSeq:s.configuration.history.length}};}finally{h.unlock();}};
 const writer=new ConfigWriter(port(),a=>a==='owner',()=>day);
 const m=snapshot(),first=financeSetupCommand(m,day,{kind:'balance',accountId:'bank'},form(m,{...balance,equityAccount:'opening'}),ids);
 const ack=writer.commit('owner',first);assert.equal(ack.status,'committed');
 assert.equal(writer.commit('owner',first).journalSeq,ack.journalSeq);
 const s=snapshot();assert.equal(s.cut.journalSeq,1);assert.equal(s.cut.configSeq,1);
 assert.equal(project(s.journal,s.accounts,day).get('bank'),123456);
 assert.equal(project(s.journal,s.accounts,day).has('cash'),false);
 const repeat=financeSetupCommand(s,day,{kind:'balance',accountId:'bank'},form(s,{...balance,equityAccount:'opening'}),{...ids,observationId:'balance-verified-2',operationId:'cfg-op-2'});
 const same=writer.commit('owner',repeat);assert.equal(same.status,'committed');assert.equal(same.journalSeq,null);
 const t=snapshot();assert.equal(t.cut.journalSeq,1);assert.equal(t.cut.configSeq,2);
});
