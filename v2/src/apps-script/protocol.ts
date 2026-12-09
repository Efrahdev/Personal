import { integer, keys, record, requireValid, ValidationError } from '../domain/validation.js';
export type ApiRequest =
 | {action:'requestLogin';email:string}
 | {action:'consumeLogin';token:string}
 | {action:'logout';session:string}
 | {action:'health';session:string}
 | {action:'commit';session:string;command:unknown}
 | {action:'configCommit';session:string;command:unknown}
 | {action:'pull';session:string;cursor:number;limit:number}
 | {action:'configPull';session:string;cursor:number;limit:number}
 | {action:'snapshot';session:string;journalCursor:number;configCursor:number;limit:number};
const token=(v:unknown,code:string)=>{requireValid(typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),code);return v;};
const email=(v:unknown)=>{requireValid(typeof v==='string','invalid-email');const s=v.trim().toLowerCase();requireValid(s.length<=254&&/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(s),'invalid-email');return s;};
export function parseApiRequest(input:unknown):ApiRequest{
 const v=record(input);requireValid(typeof v.action==='string','invalid-action');
 switch(v.action){
  case 'requestLogin':keys(v,['action','email']);return {action:v.action,email:email(v.email)};
  case 'consumeLogin':keys(v,['action','token']);return {action:v.action,token:token(v.token,'invalid-login-code')};
  case 'logout':case 'health':keys(v,['action','session']);return {action:v.action,session:token(v.session,'invalid-session')};
  case 'commit':case 'configCommit':keys(v,['action','session','command']);return {action:v.action,session:token(v.session,'invalid-session'),command:record(v.command)};
  case 'pull':case 'configPull':{keys(v,['action','session','cursor','limit']);const cursor=integer(v.cursor,0),limit=integer(v.limit,1);requireValid(limit<=200,'invalid-limit');return {action:v.action,session:token(v.session,'invalid-session'),cursor,limit};}
  case 'snapshot':{keys(v,['action','session','journalCursor','configCursor','limit']);const journalCursor=integer(v.journalCursor,0),configCursor=integer(v.configCursor,0),limit=integer(v.limit,1);requireValid(limit<=200,'invalid-limit');return {action:v.action,session:token(v.session,'invalid-session'),journalCursor,configCursor,limit};}
  default:throw new ValidationError('invalid-action');
 }
}