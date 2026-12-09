import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {headers} from '../dist/infrastructure/sheets-state.js';
import {configHeaders} from '../dist/infrastructure/config-state.js';
import {appsScriptHost} from '../dist/infrastructure/apps-script-host.js';
import {DurableWriter} from '../dist/infrastructure/durable-writer.js';
export const workbookId='synthetic-workbook-123456789',environment='staging-test',sheetIds=Object.fromEntries(Object.keys(headers).map((k,i)=>[k,i+1]));
const account=(id,kind)=>JSON.stringify({id,kind,name:id,archived:false,version:1});
export function fixture(extended=false){
  const tables=Object.fromEntries(Object.entries(headers).map(([k,v])=>[k,[v.slice()]]));
  tables.Accounts.push([account('bank','asset')],[account('food','expense')]);tables.Config.push(['environment',environment],['schema',extended?'v2-finance-2':'v2-finance-1'],['nextSeq','1']);
  const ids={...sheetIds,...(extended?{FinancialConfig:7}:{})};if(extended){tables.Config.push(['nextConfigSeq','1']);tables.FinancialConfig=[configHeaders.slice()];tables.Accounts.push([account('cash','asset')],[account('opening','equity')],[JSON.stringify({id:'card',kind:'liability',purpose:'card',name:'Card',archived:false,version:1})]);}
  const props=new Map([['BUDGET_V2_STAGING_ID',workbookId],['BUDGET_V2_ENVIRONMENT',environment]]);let held=false,mode='ok',calls=0,late=null;
  const apply=body=>{const next=structuredClone(tables);for(const r of body.requests){const req=r.appendCells??r.updateCells;const tab=Object.keys(ids).find(k=>ids[k]===(req.sheetId??req.start.sheetId));const values=req.rows.map(row=>row.values.map(c=>c.userEnteredValue.stringValue));if(r.appendCells)next[tab].push(...values);else next[tab][req.start.rowIndex][req.start.columnIndex]=values[0][0];}Object.assign(tables,next);};
  const services={LockService:{getScriptLock:()=>({tryLock:()=>{if(held||mode==='busy')return false;held=true;return true;},releaseLock:()=>{assert.equal(held,true);held=false;}})},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)??null,setProperty:(k,v)=>{props.set(k,v);},deleteProperty:k=>props.delete(k)})},Utilities:{DigestAlgorithm:{SHA_256:'sha'},Charset:{UTF_8:'utf'},computeDigest:(_,s)=>[...createHash('sha256').update(s).digest()]},Sheets:{Spreadsheets:{get(id,opts){assert.equal(held,true);assert.equal(id,workbookId);assert.equal(opts.ranges.length,extended?7:6);assert.equal(opts.includeGridData,true);assert.match(opts.fields,/sheets\\(properties\\(sheetId,title\\),data\\(startRow,startColumn,rowData\\(values\\(userEnteredValue\\)\\)\\)\\)/);return {spreadsheetId:id,sheets:Object.keys(tables).map(k=>({properties:{sheetId:ids[k],title:k},data:[{rowData:tables[k].map(row=>({values:row.map(v=>typeof v==='string'?{userEnteredValue:{stringValue:v}}:{userEnteredValue:v})}))}]}))};},batchUpdate(body,id){assert.equal(held,true);assert.equal(id,workbookId);assert.ok(props.has('budget-v2-pending:'+id));calls++;if(mode==='late'){late=body;throw Error('unknown outcome');}if(mode==='before')throw Error('failure before write');apply(body);if(mode==='after')throw Error('response lost');}}}};
  const config={workbookId,environment,forbiddenIds:['production-workbook-123456789'],sheetIds,...(extended?{metadataSheetId:7}:{})};
  const writer=()=>new DurableWriter(appsScriptHost(services,config),a=>a==='owner',a=>a==='owner');
  return {writer,tables,props,services,config,mode:m=>{mode=m;},calls:()=>calls,deliver:()=>{apply(late);late=null;}};
}
