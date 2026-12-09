import { requireValid } from '../domain/validation.js';
import type { FinancialCommand, CommitResult } from '../application/ports.js';
import type { ConfigCommand } from '../domain/financial-config.js';
import type { ConfigReceipt } from './financial-replica.js';

export class ApiError extends Error {
  constructor(readonly code:string){super(code);this.name='ApiError';}
}
export interface LoginSession {readonly session:string;readonly expiresAt:number;}
export interface ApiSnapshot {readonly status:'ok';readonly basis:{readonly journalSeq:number;readonly configSeq:number};readonly accounts:unknown[];readonly journal:unknown;readonly configuration:unknown;}
function endpointUrl(value:string):string{
  let url:URL;try{url=new URL(value.trim());}catch{throw new ApiError('invalid-endpoint');}
  requireValid(url.protocol==='https:'&&url.hostname==='script.google.com'&&/^\/macros\/s\/[^/]+\/(exec|dev)$/.test(url.pathname),'invalid-endpoint');
  return url.toString();
}
/** Thin transport adapter. Uses a plain-text JSON body to avoid Apps Script CORS preflight. */
export class BudgetApi {
  readonly endpoint:string;
  constructor(endpoint:string,private readonly session:string|null=null){this.endpoint=endpointUrl(endpoint);if(session!==null)requireValid(/^[a-f0-9]{64}$/.test(session),'invalid-session');}
  withSession(session:string):BudgetApi{return new BudgetApi(this.endpoint,session);}
  private async post<T>(body:Record<string,unknown>):Promise<T>{
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
    try{
      const response=await fetch(this.endpoint,{method:'POST',body:JSON.stringify(body),redirect:'follow',credentials:'omit',signal:controller.signal});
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
  async requestLogin(email:string):Promise<void>{
    requireValid(typeof email==='string'&&email.trim().length>0&&email.length<=254,'invalid-email');
    await this.post<{ok:true;sent:true}>({action:'requestLogin',email});
  }
  async consumeLogin(code:string):Promise<LoginSession>{
    requireValid(/^[a-f0-9]{64}$/.test(code),'invalid-login-code');
    const result=await this.post<{ok:true;session:string;expiresAt:number}>({action:'consumeLogin',token:code});
    requireValid(/^[a-f0-9]{64}$/.test(result.session)&&Number.isSafeInteger(result.expiresAt)&&result.expiresAt>Date.now(),'invalid-session-response');
    return {session:result.session,expiresAt:result.expiresAt};
  }
  private authenticated():string{if(!this.session)throw new ApiError('signed-out');return this.session;}
  async commitJournal(command:FinancialCommand):Promise<CommitResult>{
    const result=await this.post<{ok:true;result:CommitResult}>({action:'commit',session:this.authenticated(),command});
    return result.result;
  }
  async commitConfiguration(command:ConfigCommand):Promise<ConfigReceipt|{status:'conflict';operationId:string;currentVersion:number}|{status:'rejected'|'retryable';operationId:string;code:string}>{
    const result=await this.post<{ok:true;result:ConfigReceipt|{status:'conflict';operationId:string;currentVersion:number}|{status:'rejected'|'retryable';operationId:string;code:string}}>({action:'configCommit',session:this.authenticated(),command});
    return result.result;
  }
  async snapshot(journalCursor:number,configCursor:number,limit=200):Promise<ApiSnapshot>{
    requireValid(Number.isSafeInteger(journalCursor)&&journalCursor>=0&&Number.isSafeInteger(configCursor)&&configCursor>=0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=200,'invalid-cursor');
    const result=await this.post<{ok:true;result:ApiSnapshot}>({action:'snapshot',session:this.authenticated(),journalCursor,configCursor,limit});
    return result.result;
  }
  async health():Promise<unknown>{return this.post({action:'health',session:this.authenticated()});}
  async logout():Promise<void>{await this.post({action:'logout',session:this.authenticated()});}
}
export { endpointUrl as validateAppsScriptEndpoint };
