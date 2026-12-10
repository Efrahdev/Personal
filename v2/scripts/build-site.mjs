import {build} from 'esbuild';
import {copyFileSync,mkdirSync,statSync,writeFileSync} from 'node:fs';
mkdirSync('dist-site',{recursive:true});
await build({entryPoints:['src/browser/app.ts'],bundle:true,platform:'browser',format:'iife',globalName:'BudgetV2App',target:'es2020',legalComments:'none',minify:true,outfile:'dist-site/app.js'});
await build({entryPoints:['src/browser/vault-view.ts'],bundle:true,platform:'browser',format:'iife',target:'es2020',legalComments:'none',minify:true,outfile:'dist-site/vault.js'});
for(const file of ['index.html','vault.html','styles.css','v1-design.css','v1-adapter.css','manifest.webmanifest','sw.js','icon.svg'])copyFileSync('site/'+file,'dist-site/'+file);
const result={ok:true,files:['index.html','vault.html','styles.css','v1-design.css','v1-adapter.css','app.js','vault.js','manifest.webmanifest','sw.js','icon.svg'],appBytes:statSync('dist-site/app.js').size};
writeFileSync('dist-site/build-info.json',JSON.stringify(result,null,2)+'\n');
process.stdout.write(JSON.stringify(result)+'\n');
