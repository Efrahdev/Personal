import { integer, keys, record, requireValid, ValidationError } from '../domain/validation.js';
type ActionRequest =
 | {action:'health'|'vaultRead'}
 | {action:'commit';command:unknown}
 | {action:'configCommit';command:unknown}
 | {action:'pull';cursor:number;limit:number}
 | {action:'configPull';cursor:number;limit:number}
 | {action:'snapshot';journalCursor:number;configCursor:number;limit:number};
export type ApiRequest=ActionRequest & {readonly password:string};
export function parseApiRequest(input:unknown):ApiRequest{
 const envelope=record(input),password=envelope.password;
 requireValid(typeof password==='string'&&password.length>0,'password-required');
 const {password:_password,...body}=envelope;
 return {...parseAction(body),password};
}
function parseAction(input:unknown):ActionRequest{
 const v=record(input);requireValid(typeof v.action==='string','invalid-action');
 switch(v.action){
  case 'health':case 'vaultRead':keys(v,['action']);return {action:v.action};
  case 'commit':case 'configCommit':keys(v,['action','command']);return {action:v.action,command:record(v.command)};
  case 'pull':case 'configPull':{keys(v,['action','cursor','limit']);const cursor=integer(v.cursor,0),limit=integer(v.limit,1);requireValid(limit<=200,'invalid-limit');return {action:v.action,cursor,limit};}
  case 'snapshot':{keys(v,['action','journalCursor','configCursor','limit']);const journalCursor=integer(v.journalCursor,0),configCursor=integer(v.configCursor,0),limit=integer(v.limit,1);requireValid(limit<=200,'invalid-limit');return {action:v.action,journalCursor,configCursor,limit};}
  default:throw new ValidationError('invalid-action');
 }
}