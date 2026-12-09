import { decode, headers, type Tab, type Tables } from './sheets-state.js';
import { type DurableHost, type Fence } from './durable-writer.js';
import { identifier, requireValid } from '../domain/validation.js';
import type { SheetLayout } from './sheets-batch.js';
export interface ScriptServices {
  LockService:{getScriptLock():{tryLock(ms:number):boolean;releaseLock():void}};
  PropertiesService:{getScriptProperties():{getProperty(k:string):string|null;setProperty(k:string,v:string):unknown;deleteProperty(k:string):unknown}};
  Sheets:{Spreadsheets:{get(id:string,options:{ranges:string[];fields:string}):unknown;batchUpdate(body:unknown,id:string):unknown}};
  Utilities:{DigestAlgorithm:{SHA_256:unknown};Charset:{UTF_8:unknown};computeDigest(algorithm:unknown,text:string,charset:unknown):number[]};
}
const tabs=Object.keys(headers) as Tab[];
/** Construct only inside a separate staging Apps Script project. No web endpoint. */
export function appsScriptHost(s:ScriptServices,config:{workbookId:string;environment:string;forbiddenIds:readonly string[];sheetIds:Readonly<Record<Tab,number>>}):DurableHost {
  const {workbookId,environment,sheetIds}=config;
  requireValid(/^[A-Za-z0-9_-]{20,}$/.test(workbookId) && /^staging-[A-Za-z0-9_-]+$/.test(environment) && config.forbiddenIds.length>0 && !config.forbiddenIds.includes(workbookId),'unsafe-environment');
  const props=s.PropertiesService.getScriptProperties(),lock=s.LockService.getScriptLock(),key='budget-v2-pending:'+workbookId;
  requireValid(props.getProperty('BUDGET_V2_STAGING_ID')===workbookId && props.getProperty('BUDGET_V2_ENVIRONMENT')===environment,'staging-not-authorised');
  requireValid(new Set(tabs.map(t=>sheetIds[t])).size===tabs.length && tabs.every(t=>Number.isSafeInteger(sheetIds[t])&&sheetIds[t]>=0),'invalid-layout');
  const layout:SheetLayout={transactions:sheetIds.Transactions,ledger:sheetIds.Ledger,changeLog:sheetIds.ChangeLog,operations:sheetIds.Operations,config:sheetIds.Config,cursorRow:3,cursorColumn:1};
  let held=false;const locked=()=>requireValid(held,'lock-required');
  return {layout,lock(){requireValid(!held,'lock-already-held');held=lock.tryLock(10000);return held;},unlock(){locked();held=false;lock.releaseLock();},
    read(){locked();const response=s.Sheets.Spreadsheets.get(workbookId,{ranges:tabs.map(t=>`'${t}'!A:${String.fromCharCode(64+headers[t].length)}`),fields:'spreadsheetId,sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(userEnteredValue))))'}) as {spreadsheetId?:string;sheets?:{properties?:{sheetId?:number;title?:string};data?:{startRow?:number;startColumn?:number;rowData?:{values?:{userEnteredValue?:{stringValue?:string}}[]}[]}[]}[]};
      requireValid(response.spreadsheetId===workbookId && Array.isArray(response.sheets),'wrong-workbook');
      const tables:Partial<Record<Tab,string[][]>>={};
      for(const sh of response.sheets){const tab=sh.properties?.title as Tab;requireValid(tabs.includes(tab)&&!tables[tab]&&(sh.properties?.sheetId??0)===sheetIds[tab]&&sh.data?.length===1,'wrong-sheet');const g=sh.data[0]!;requireValid((g.startRow??0)===0&&(g.startColumn??0)===0,'wrong-range');
        const rows=(g.rowData??[]).map(r=>{const cells=r.values??[];requireValid(cells.length<=headers[tab].length,'unexpected-cell');return Array.from({length:headers[tab].length},(_,i)=>{const v=cells[i]?.userEnteredValue;if(v===undefined)return '';requireValid(Object.keys(v).length===1&&typeof v.stringValue==='string','non-text-cell');return v.stringValue;});});
        while(rows.length&&rows[rows.length-1]!.every(v=>v===''))rows.pop();tables[tab]=rows;
      }
      requireValid(tabs.every(t=>tables[t]!==undefined),'missing-sheet');return decode(tables as Tables,environment);
    },
    fence(){locked();const raw=props.getProperty(key);if(raw===null)return null;const f=JSON.parse(raw) as Fence;identifier(f.actor);identifier(f.operationId);requireValid(/^[a-f0-9]{64}$/.test(f.hash)&&Number.isSafeInteger(f.seq)&&f.seq>0,'invalid-fence');return f;},
    setFence(f){locked();requireValid(props.getProperty(key)===null,'pending-fence');props.setProperty(key,JSON.stringify(f));requireValid(props.getProperty(key)===JSON.stringify(f),'fence-not-persisted');},
    clearFence(){locked();props.deleteProperty(key);requireValid(props.getProperty(key)===null,'fence-not-cleared');},
    hash(text){return s.Utilities.computeDigest(s.Utilities.DigestAlgorithm.SHA_256,text,s.Utilities.Charset.UTF_8).map(b=>(b&255).toString(16).padStart(2,'0')).join('');},clock(){return new Date().toISOString();},
    apply(batch){locked();requireValid(props.getProperty(key)!==null,'missing-fence');s.Sheets.Spreadsheets.batchUpdate(batch,workbookId);}
  };
}
