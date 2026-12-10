import {readFileSync,statSync} from 'node:fs';
const code=readFileSync('dist-apps-script/Code.gs','utf8');
const manifest=JSON.parse(readFileSync('dist-apps-script/appsscript.json','utf8'));
if (/\\b\\d+n\\b/.test(code)) throw new Error('Apps Script bundle contains BigInt literal suffixes; use BigInt() calls for editor compatibility');
const nl=String.fromCharCode(10),slash=String.fromCharCode(92);
const entryPoints=['doGet','doPost','setupBudgetV2Staging','getStagingStatus','runStagingAcceptance'];
for(const name of entryPoints){const wrapper='function '+name+'(';if(!code.includes(nl+wrapper))throw new Error('missing Apps Script entry point: '+name);}
if(code.includes(slash+'nfunction doPost'))throw new Error('wrapper separators contain literal backslash-n');
if(!code.includes(nl+'function doPost('))throw new Error('wrapper lines are not separated by real newlines');
if(manifest.runtimeVersion!=='V8'||manifest.timeZone!=='Asia/Calcutta'||!manifest.dependencies.enabledAdvancedServices.some(x=>x.userSymbol==='Sheets'&&x.serviceId==='sheets'&&x.version==='v4'))throw new Error('invalid Apps Script manifest');
for(const scope of ['https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/script.send_mail','https://www.googleapis.com/auth/userinfo.email'])if(!manifest.oauthScopes.includes(scope))throw new Error('missing OAuth scope: '+scope);
const bytes=statSync('dist-apps-script/Code.gs').size;if(bytes<10000)throw new Error('Apps Script bundle unexpectedly small');
process.stdout.write(JSON.stringify({ok:true,codeBytes:bytes,manifest:'V8 + Sheets v4',entryPoints:entryPoints.length})+nl);
