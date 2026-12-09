import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPreviewModel} from '../dist-browser/browser/preview-data.js';
import {post} from '../dist/domain/ledger.js';
import {reportFinance} from '../dist/domain/reporting.js';
import {reportingConfig,cardConfig} from '../dist/domain/financial-config.js';
import {cardReport} from '../dist/domain/card-statements.js';

test('synthetic preview preserves financial rules and reconciles card debt',()=>{
 const asOf='2026-12-09',model=createPreviewModel(asOf);
 const config=reportingConfig(model.configuration,asOf,model.cut.configSeq);
 assert.ok(config.budget);
 const report=reportFinance(model.journal,model.accounts,asOf,config.budget,config.policies,model.cut.journalSeq);
 assert.equal(report.totals.income,15000000);
 assert.equal(report.totals.expenditure,6570000);
 assert.equal(report.totals.savings,8430000);
 assert.equal(report.budget.remaining,540000);
 assert.equal(report.budget.rows.find(x=>x.accountId==='groceries').remaining,0);
 assert.equal(report.budget.rows.find(x=>x.accountId==='utilities').remaining,80000);
 assert.equal(report.budget.rows.find(x=>x.accountId==='entertainment').unplanned,true);
 assert.equal(report.budget.groups.get('Discretionary'),1430000);
 assert.equal(report.wealth.availableLiquid,18590000);
 assert.equal(report.wealth.ownerNetWorth,65590000);
 assert.equal(report.wealth.conventionalNetWorth,66130000);
 assert.equal(report.wealth.ownerNetWorth,report.wealth.availableLiquid+report.wealth.nonLiquidAssets);
 assert.equal(report.wealth.conventionalNetWorth,report.wealth.liquidAssets+report.wealth.nonLiquidAssets-report.wealth.netLiabilities);
 assert.equal(report.wealth.complete,true);
 for(const revision of model.journal){
  if(revision.status!=='active')continue;
  assert.deepEqual(revision.lines,post(revision.event,model.accounts,true));
 }
 const cardConfigValue=cardConfig(model.configuration,'card-everyday',model.cut.configSeq);
 const card=cardReport(model.journal,model.accounts,'card-everyday',cardConfigValue.windows,cardConfigValue.assignments,asOf,model.cut.journalSeq);
 assert.equal(card.owed,1370000);
 assert.equal(card.dueNow,250000);
 assert.equal(card.upcoming,1120000);
});

test('synthetic preview builds valid budgets and contiguous card windows across cycle boundaries',()=>{
 for(const asOf of ['2026-12-09','2026-12-25','2027-01-04','2027-02-24','2027-02-25','2024-02-29']){
  const model=createPreviewModel(asOf),config=reportingConfig(model.configuration,asOf,model.cut.configSeq);
  assert.ok(config.budget,asOf);
  const cards=cardConfig(model.configuration,'card-everyday',model.cut.configSeq).windows;
  assert.equal(cards.length,3,asOf);
  const dayAfter=(date)=>{const [y,m,d]=date.split('-').map(Number);return new Date(Date.UTC(y,m-1,d+1)).toISOString().slice(0,10);};
  assert.equal(cards[1].start,dayAfter(cards[0].statementDate),asOf);
  assert.equal(cards[2].start,dayAfter(cards[1].statementDate),asOf);
  const report=reportFinance(model.journal,model.accounts,asOf,config.budget,config.policies,model.cut.journalSeq);
  assert.equal(report.wealth.complete,true,asOf);
 }
});
