import {readFileSync,statSync} from 'node:fs';
const code=readFileSync('dist-apps-script/Code.gs','utf8');
const manifest=JSON.parse(readFileSync('dist-apps-script/appsscript.json','utf8'));
for(const name of ['doGet','doPost','setupBudgetV2Staging','getStagingStatus','runStagingAcceptance'])if(!code.includes('function '+name+'('))throw new Error('missing Apps Script entry point: '+name);
if(code.includes('\\\\nfunction doPost'))throw new Error('invalid escaped wrapper separators');
if(manifest.runtimeVersion!=='V8'||manifest.timeZone!=='Asia/Calcutta'||!manifest.dependencies.enabledAdvancedServices.some(x=>x.userSymbol==='Sheets'&&x.serviceId==='sheets'&&x.version==='v4'))throw new Error('invalid Apps Script manifest');
if(statSync('dist-apps-script/Code.gs').size<10000)throw new Error('Apps Script bundle unexpectedly small');
process.stdout.write(JSON.stringify({ok:true,codeBytes:statSync('dist-apps-script/Code.gs').size,manifest:'V8 + Sheets v4',entryPoints:5})+'\\n');
