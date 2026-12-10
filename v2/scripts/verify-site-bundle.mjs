import {readFileSync,statSync} from 'node:fs';
const html=readFileSync('dist-site/index.html','utf8'),js=readFileSync('dist-site/app.js','utf8'),css=readFileSync('dist-site/styles.css','utf8'),manifest=JSON.parse(readFileSync('dist-site/manifest.webmanifest','utf8'));
for(const name of ['styles.css','app.js','manifest.webmanifest','sw.js'])if(!html.includes(name))throw new Error('missing site asset reference: '+name);
for(const token of ['budget.v2.endpoint','SYNTHETIC STAGING','SYNTHETIC PREVIEW','Read-only prototype','transaction-search','Billed outstanding','Unbudgeted category','journal','configuration'])if(!js.includes(token))throw new Error('missing app capability marker: '+token);
if(!css.includes('.mobile-nav')||!css.includes('@media(max-width:720px)')||!css.includes('.transaction-toolbar')||!css.includes('.preview-banner'))throw new Error('mobile or preview layout missing');
if(manifest.scope!=='./'||manifest.start_url!=='./'||manifest.display!=='standalone')throw new Error('invalid PWA manifest');
if(statSync('dist-site/app.js').size<20000)throw new Error('app bundle unexpectedly small');
process.stdout.write(JSON.stringify({ok:true,appBytes:statSync('dist-site/app.js').size,cssBytes:statSync('dist-site/styles.css').size,pwa:true})+'\n');
