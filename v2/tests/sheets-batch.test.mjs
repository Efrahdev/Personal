import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {MemoryWriter} from '../dist/infrastructure/memory-writer.js';
import {accountIndex} from '../dist/domain/ledger.js';
import {parseCommand} from '../dist/application/commands.js';
import {buildCommitBatch} from '../dist/infrastructure/sheets-batch.js';
const accounts=[{id:'bank',kind:'asset',name:'Bank',archived:false,version:1},{id:'food',kind:'expense',name:'Food',archived:false,version:1}];
const index=accountIndex(accounts), layout={transactions:1,ledger:2,changeLog:3,operations:4,config:5,cursorRow:1,cursorColumn:1};
const hash=c=>createHash('sha256').update(JSON.stringify(parseCommand(c))).digest('hex');
const clock=()=> '2026-12-09T01:00:00.000Z';
async function fixture(){const w=new MemoryWriter(accounts,()=>true,clock);const c={kind:'save',operationId:'op',expectedRevision:0,event:{id:'t',kind:'expense',date:'2026-12-09',amount:Number.MAX_SAFE_INTEGER,categoryAccount:'food',fundingAccount:'bank',note:'=IMPORTXML("https://example.invalid","//x")'}};const receipt=await w.commit('owner',c);return {w,c,receipt,revision:w.history()[0]};}
const encode=({c,receipt,revision},l=layout,h=hash(c))=>buildCommitBatch(l,'owner',c,revision,receipt,h,index);
const values=r=>r.values.map(c=>c.userEnteredValue.stringValue);
test('single batch contains transaction, balanced lines, change, receipt and cursor',async()=>{const f=await fixture(), b=encode(f);assert.deepEqual(b.requests.map(r=>r.appendCells?.sheetId??r.updateCells.start.sheetId),[1,2,3,4,5]);assert.equal(b.requests[1].appendCells.rows.length,2);assert.deepEqual(values(b.requests[1].appendCells.rows[0]),['t','1','1','food','debit','9007199254740991']);assert.equal(JSON.parse(values(b.requests[0].appendCells.rows[0])[5]).note,f.c.event.note);assert.deepEqual(values(b.requests[3].appendCells.rows[0]),['owner','op',hash(f.c),'committed','1','1']);assert.deepEqual(values(b.requests[4].updateCells.rows[0]),['2']);for(const req of b.requests)for(const r of (req.appendCells??req.updateCells).rows)for(const c of r.values)assert.deepEqual(Object.keys(c.userEnteredValue),['stringValue']);});
test('tombstone has no postings and advances cursor',async()=>{const f=await fixture();const c={kind:'delete',operationId:'del',expectedRevision:1,transactionId:'t'};const receipt=await f.w.commit('owner',c),revision=f.w.history()[1];const b=encode({c,receipt,revision});assert.equal(b.requests.length,4);assert.deepEqual(values(b.requests[0].appendCells.rows[0]),['t','2','2',clock(),'deleted','']);assert.deepEqual(values(b.requests[1].appendCells.rows[0]),['2','transaction','t','2','delete']);assert.deepEqual(values(b.requests[3].updateCells.rows[0]),['3']);});
test('bad layout, receipt, hash or tampered ledger cannot be encoded',async()=>{const f=await fixture();assert.throws(()=>encode(f,{...layout,ledger:1}));assert.throws(()=>encode(f,layout,'bad'));assert.throws(()=>encode({...f,receipt:{...f.receipt,commitSeq:2}}));assert.throws(()=>encode({...f,revision:{...f.revision,revision:3}}));assert.throws(()=>encode({...f,revision:{...f.revision,lines:[{...f.revision.lines[0],accountId:'bank'},f.revision.lines[1]]}}));});
