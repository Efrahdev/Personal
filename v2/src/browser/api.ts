import { requireValid } from '../domain/validation.js';
import type { FinancialCommand, CommitResult } from '../application/ports.js';
import type { ConfigCommand } from '../domain/financial-config.js';
import type { ConfigReceipt } from './financial-replica.js';

export class ApiError extends Error {
  constructor(readonly code:string){super(code);this.name='ApiError';}
}
export interface ApiSnapshot {readonly status:'ok';readonly basis:{readonly journalSeq:number;readonly configSeq:number};readonly accounts:unknown[];readonly journal:unknown;readonly configuration:unknown;}
function endpointUrl(value:string):string{
  let url:URL;try{url=new URL(value.trim());}catch{throw new ApiError('invalid-endpoint');}
  requireValid(url.protocol==='https:'&&url.hostname==='script.google.com'&&/^\/macros\/s\/[^/]+\/(exec|dev)$/.test(url.pathname),'invalid-endpoint');
  return url.toString();
}
/** Thin transport adapter. Uses a plain-text JSON body to avoid Apps Script CORS preflight. */
export class BudgetApi {
  readonly endpoint:string;
  constructor(endpoint:string,private readonly password:string){this.endpoint=endpointUrl(endpoint);requireValid(typeof password==='string'&&password.length>0,'password-required');}
  private async post<T>(body:Record<string,unknown>):Promise<T>{
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
    try{
      const response=await fetch(this.endpoint,{method:'POST',body:JSON.stringify({...body,password:this.password}),redirect:'follow',credentials:'omit',cache:'no-store',signal:controller.signal});
      if(!response.ok)throw new ApiError('http-'+response.status);
      let payload:unknown;try{payload=await response.json();}catch{throw new ApiError('bad-reply');}
      if(payload===null||typeof payload!=='object'||Array.isArray(payload))throw new ApiError('bad-reply');
      const result=payload as Record<string,unknown>;
      if(result.ok!==true)throw new ApiError(typeof result.error==='string'?result.error:'request-failed');
      return payload as T;
    }catch(error){
      if(error instanceof ApiError)throw error;
      if(error instanceof DOMException&&error.name==='AbortError')throw new ApiError('timeout');
      throw new ApiError(navigator.onLine===false?'offline':'network');
    }finally{clearTimeout(timeout);}
  }
  async commitJournal(command:FinancialCommand):Promise<CommitResult>{
    const result=await this.post<{ok:true;result:CommitResult}>({action:'commit',command});
    return result.result;
  }
  async commitConfiguration(command:ConfigCommand):Promise<ConfigReceipt|{status:'conflict';operationId:string;currentVersion:number}|{status:'rejected'|'retryable';operationId:string;code:string}>{
    const result=await this.post<{ok:true;result:ConfigReceipt|{status:'conflict';operationId:string;currentVersion:number}|{status:'rejected'|'retryable';operationId:string;code:string}}>({action:'configCommit',command});
    return result.result;
  }
  async snapshot(journalCursor:number,configCursor:number,limit=200):Promise<ApiSnapshot>{
    requireValid(Number.isSafeInteger(journalCursor)&&journalCursor>=0&&Number.isSafeInteger(configCursor)&&configCursor>=0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=200,'invalid-cursor');
    const result=await this.post<{ok:true;result:ApiSnapshot}>({action:'snapshot',journalCursor,configCursor,limit});
    return result.result;
  }
  async readVault():Promise<string>{const r=await this.post<{ok:true;result:unknown}>({action:'vaultRead'});if(typeof r.result!=='string')throw new ApiError('invalid-vault-response');return r.result;}
  async health():Promise<unknown>{return this.post({action:'health'});}
}
export { endpointUrl as validateAppsScriptEndpoint };
