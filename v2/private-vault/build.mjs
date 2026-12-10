import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
const out='dist-private-vault';
mkdirSync(out,{recursive:true});
const bundle=await build({entryPoints:['private-vault/view.ts'],bundle:true,platform:'browser',format:'iife',target:'es2020',legalComments:'none',minify:true,write:false});
const css=readFileSync('site/styles.css','utf8');
let html=readFileSync('site/vault.html','utf8')
 .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,'')
 .replace(/<link rel="icon"[^>]*>/,'')
 .replace('<link rel="stylesheet" href="./styles.css">','<style>'+css+'</style>')
 .replace('<script defer src="./vault.js"></script>','')
 .replace(/href="\.\/index\.html([^"]*)"/g,'href="https://efrahdev.github.io/Personal/$1" target="_top"');
const js=bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
html=html.replace('</body>','<script>'+js+'</script></body>');
if(html.includes('vault-file')||html.includes('Select your private Vault CSV')||!html.includes('getVaultCsv'))throw new Error('private Vault build invalid');
writeFileSync(out+'/Vault.html',html);
copyFileSync('private-vault/Code.gs',out+'/Code.gs');
copyFileSync('private-vault/appsscript.json',out+'/appsscript.json');
