import {readFileSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {migrateV1DryRun} from '../dist/migration/legacy-dry-run.js';
const root=realpathSync(fileURLToPath(new URL('../../',import.meta.url)));
function privateInput(path){
  const real=realpathSync(resolve(path)),rel=relative(root,real);
  if(rel===''||(!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel)))throw new Error('Private input must be outside the repository');
  return JSON.parse(readFileSync(real,'utf8'));
}
try{
  if(process.argv.length!==4)throw new Error('Expected private export and options JSON paths');
  const result=migrateV1DryRun(privateInput(process.argv[2]),privateInput(process.argv[3]));
  const issueCounts=Object.create(null);
  for(const issue of result.issues)issueCounts[issue.code]=(issueCounts[issue.code]??0)+1;
  console.log(JSON.stringify({readyToImport:result.readyToImport,coverage:result.coverage,issueCounts,cycleCount:result.cycles.length,cyclesWithDifferences:result.cycles.filter(c=>Object.values(c.difference).some(v=>v!=='0')).length},null,2));
  if(!result.readyToImport)process.exitCode=2;
}catch{
  // Never print source data, filenames, raw JSON parse messages or stack traces.
  console.error('Migration dry-run failed. Check the private export schema, options and paths.');
  process.exitCode=1;
}
