import { decodeConfig, configHeaders } from './config-state.js';
import { decode, decimal, headers, type Tab, type Tables } from './sheets-state.js';
import { type DurableHost, type Fence } from './durable-writer.js';
import { identifier, requireValid } from '../domain/validation.js';
import type { SheetLayout } from './sheets-batch.js';
export interface ScriptServices {
  LockService:{getScriptLock():{tryLock(ms:number):boolean;releaseLock():void}};
  PropertiesService:{getScriptProperties():{getProperty(k:string):string|null;setProperty(k:string,v:string):unknown;deleteProperty(k:string):unknown}};
  Sheets:{Spreadsheets:{get(id:string,options:{ranges:string[];includeGridData:boolean;fields:string}):unknown;batchUpdate(body:unknown,id:string):unknown}};
  Utilities:{DigestAlgorithm:{SHA_256:unknown};Charset:{UTF_8:unknown};computeDigest(algorithm:unknown,text:string,charset:unknown):number[]};
}
/** Construct only inside a separate staging Apps Script project. No web endpoint. */
export function appsScriptHost(s:ScriptServices,config:{workbookId:string;environment:string;forbiddenIds:readonly string[];sheetIds:Readonly<Record<Tab,number>>;metadataSheetId?:number}):DurableHost {
  const {workbookId,environment,sheetIds,metadataSheetId}=config;
  const extended=metadataSheetId!==undefined;const allHeaders=extended?{...headers,FinancialConfig:configHeaders}:headers;const names=Object.keys(allHeaders) as (Tab|'FinancialConfig')[];const layoutIds={...sheetIds,FinancialConfig:metadataSheetId};
  requireValid(/^[A-Za-z0-9_-]{20,}$/.test(workbookId) && /^staging-[A-Za-z0-9_-]+$/.test(environment) && Array.isArray(config.forbiddenIds) && !config.forbiddenIds.includes(workbookId),'unsafe-environment');
  const props=s.PropertiesService.getScriptProperties(),lock=s.LockService.getScriptLock(),key='budget-v2-pending:'+workbookId;
  requireValid(props.getProperty('BUDGET_V2_STAGING_ID')===workbookId && props.getProperty('BUDGET_V2_ENVIRONMENT')===environment,'staging-not-authorised');
  requireValid(new Set(names.map(t=>layoutIds[t])).size===names.length && names.every(t=>Number.isSafeInteger(layoutIds[t])&&layoutIds[t]!>=0),'invalid-layout');
  const layout:SheetLayout={transactions:sheetIds.Transactions,ledger:sheetIds.Ledger,changeLog:sheetIds.ChangeLog,operations:sheetIds.Operations,config:sheetIds.Config,cursorRow:3,cursorColumn:1};
  let held=false;const locked=()=>requireValid(held,'lock-required');
  return {layout,...(metadataSheetId===undefined?{}:{metadataSheetId}),lock(){requireValid(!held,'lock-already-held');held=lock.tryLock(10000);return held;},unlock(){locked();held=false;lock.releaseLock();},
    read(){locked();const response=s.Sheets.Spreadsheets.get(workbookId,{ranges:names.map(t=>`'${t}'!A:${String.fromCharCode(64+(t==='FinancialConfig'?configHeaders:headers[t]).length)}`),includeGridData:true,fields:'spreadsheetId,sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(userEnteredValue))))'}) as {spreadsheetId?:string;sheets?:{properties?:{sheetId?:number;title?:string};data?:{startRow?:number;startColumn?:number;rowData?:{values?:{userEnteredValue?:{stringValue?:string}}[]}[]}[]}[]};
      requireValid(response.spreadsheetId===workbookId && Array.isArray(response.sheets),'wrong-workbook');
      const tables:Partial<Record<Tab|'FinancialConfig',string[][]>>={};
      for(const sh of response.sheets){const tab=sh.properties?.title as Tab|'FinancialConfig';requireValid(names.includes(tab)&&!tables[tab]&&sh.properties?.sheetId===layoutIds[tab]&&sh.data?.length===1,'wrong-sheet');const g=sh.data[0]!;requireValid((g.startRow??0)===0&&(g.startColumn??0)===0,'wrong-range');
        const width=(tab==='FinancialConfig'?configHeaders:headers[tab]).length;const rows=(g.rowData??[]).map(r=>{const cells=r.values??[];requireValid(cells.length<=width,'unexpected-cell');return Array.from({length:width},(_,i)=>{const v=cells[i]?.userEnteredValue;if(v===undefined)return '';requireValid(Object.keys(v).length===1&&typeof v.stringValue==='string','non-text-cell');return v.stringValue;});});
        while(rows.length&&rows[rows.length-1]!.every(v=>v===''))rows.pop();tables[tab]=rows;
      }
      requireValid(names.every(t=>tables[t]!==undefined),'missing-sheet');const state=decode(tables as Tables,environment,extended);return extended?{...state,configuration:decodeConfig(tables.FinancialConfig!,state,decimal(tables.Config?.[4]?.[1]))}:state;
    },
    fence(){locked();const raw=props.getProperty(key);if(raw===null)return null;const f=JSON.parse(raw) as Fence;identifier(f.actor);identifier(f.operationId);requireValid(/^[a-f0-9]{64}$/.test(f.hash)&&Number.isSafeInteger(f.seq)&&f.seq>0&&(f.stream===undefined||f.stream==='configuration'),'invalid-fence');return f;},
    setFence(f){locked();requireValid(props.getProperty(key)===null,'pending-fence');props.setProperty(key,JSON.stringify(f));requireValid(props.getProperty(key)===JSON.stringify(f),'fence-not-persisted');},
    clearFence(){locked();props.deleteProperty(key);requireValid(props.getProperty(key)===null,'fence-not-cleared');},
    hash(text){return s.Utilities.computeDigest(s.Utilities.DigestAlgorithm.SHA_256,text,s.Utilities.Charset.UTF_8).map(b=>(b&255).toString(16).padStart(2,'0')).join('');},clock(){return new Date().toISOString();},
    apply(batch){locked();requireValid(props.getProperty(key)!==null,'missing-fence');s.Sheets.Spreadsheets.batchUpdate(batch,workbookId);}
  };
}
