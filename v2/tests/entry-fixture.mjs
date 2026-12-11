// JSONL adapter for the Chromium test, not part of the app bundle. No network,
// credentials, or access to Google Sheets: all writes land in the in-memory Sheets fake.
import readline from 'node:readline';
import {fixture} from './sheets-fixture.mjs';
import {appsScriptHost} from '../dist/infrastructure/apps-script-host.js';
const f=fixture(true),writer=f.writer(),host=appsScriptHost(f.services,f.config);
for(const [id,kind] of [['income','income'],['investment','asset'],['loan','liability']])f.tables.Accounts.push([JSON.stringify({id,kind,name:id,archived:false,version:1})]);
const snapshot=(q)=>{if(!host.lock())throw Error('busy');try{
 const x=host.read(),j=x.history,c=x.configuration.history,part=(xs,k)=>({changes:xs.slice(k,k+q.limit),nextCursor:Math.min(k+q.limit,xs.length),hasMore:k+q.limit<xs.length});
 return {status:'ok',basis:{journalSeq:j.length,configSeq:c.length},accounts:[...x.accounts.values()],journal:part(j,q.journalCursor),configuration:part(c,q.configCursor)};
}finally{host.unlock();}};
for await(const line of readline.createInterface({input:process.stdin})){
 const q=JSON.parse(line);let r;
 if(q.action==='health')r={ok:true,schema:'v2-finance-2',environment:'staging-entry-qa',configured:true,accessMode:'password-staging'};
 else if(q.action==='snapshot')r={ok:true,result:snapshot(q)};
 else if(q.action==='commit')r={ok:true,result:writer.commit('owner',q.command)};
 else r={ok:false,error:'out-of-scope-test-action'};
 process.stdout.write(JSON.stringify(r)+'\n');
}
