import {build} from 'esbuild';
import {copyFileSync,mkdirSync,writeFileSync} from 'node:fs';
const out=await build({entryPoints:['src/apps-script/main.ts'],bundle:true,platform:'browser',format:'iife',globalName:'BudgetV2',target:'es2020',legalComments:'none',minify:false,write:false,sourcemap:false});
mkdirSync('dist-apps-script',{recursive:true});
const nl=String.fromCharCode(10);
const wrappers=['function doGet(e) { return BudgetV2.doGet(e); }','function doPost(e) { return BudgetV2.doPost(e); }','function setupBudgetV2Staging() { return BudgetV2.setupBudgetV2Staging(); }','function getStagingStatus() { return BudgetV2.getStagingStatus(); }','function runStagingAcceptance() { return BudgetV2.runStagingAcceptance(); }'].join(nl)+nl;
writeFileSync('dist-apps-script/Code.gs',out.outputFiles[0].text+nl+wrappers,'utf8');
copyFileSync('apps-script/appsscript.json','dist-apps-script/appsscript.json');
