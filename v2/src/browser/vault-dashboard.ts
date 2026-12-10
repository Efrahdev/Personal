import {VAULT_COLUMNS,type VaultRecord} from './legacy-vault.js';

const NS='http://www.w3.org/2000/svg';
const paths:Record<string,string>={
 shield:'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11 M9 12l2 2 4-5',
 card:'M3 5h18v14H3z M3 9h18 M6 15h4',
 bank:'M3 10h18L12 3 3 10z M5 10v8 M10 10v8 M14 10v8 M19 10v8 M3 21h18',
 personal:'M4 3h13v18H4z M8 8h5 M8 12h5 M8 16h3',
 other:'M4 4h16v16H4z M4 10h16 M10 4v16'
};
function icon(name:string){const svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');const p=document.createElementNS(NS,'path');p.setAttribute('d',paths[name]??paths.other!);svg.append(p);return svg;}
const get=<T extends HTMLElement=HTMLElement>(id:string):T=>{const e=document.getElementById(id);if(!e)throw Error('vault-page-missing');return e as T;};
const str=(v:unknown):string=>v==null?'':typeof v==='object'?JSON.stringify(v):String(v);
function node(tag:string,value?:string,cls?:string){const el=document.createElement(tag);if(value!==undefined)el.textContent=value;if(cls)el.className=cls;return el;}
const groups=get('vault-groups'),search=get<HTMLInputElement>('vault-search');
const categories=[['cards','Credit cards','card'],['banks','Savings accounts','bank'],['personal','Personal information','personal']] as const;
function field(r:VaultRecord,pattern:RegExp):string{const i=r.labels.findIndex(s=>pattern.test(s.trim()));return i<0?'':str(r.cells[i]).trim();}
function cardNumber(r:VaultRecord){const raw=field(r,/^(cc number|card (?:no\.?|number)|credit card number)$/i)||str(r.cells[2]);const digits=raw.replace(/\D/g,'');return {last:digits.length>=4?digits.slice(-4):'—',network:digits.length>=12?(digits.startsWith('4')?'VISA':/^(5[1-5]|2[2-7])/.test(digits)?'MASTERCARD':/^3[47]/.test(digits)?'AMEX':''):'',};}
function issuer(r:VaultRecord){const name=str(r.cells[0]).trim()||'Untitled card';const found=name.match(/\b(AXIS|HDFC|HSBC|ICICI|SBI|KOTAK|IDFC|RBL|YES|AMEX|INDUSIND)\b/i);return found?found[0].toUpperCase():name;}
function tone(r:VaultRecord){const name=issuer(r).toUpperCase(),product=(str(r.cells[0])+' '+str(r.cells[1])).toUpperCase();if(name==='AXIS')return 'axis';if(name==='HDFC')return 'hdfc';if(name==='HSBC')return 'hsbc';if(name==='ICICI')return product.includes('AMAZON')?'slate':'icici';if(name==='SBI')return 'sbi';return 'slate';}
function ordinal(n:number){return n+([11,12,13].includes(n%100)?'th':({1:'st',2:'nd',3:'rd'} as Record<number,string>)[n%10]??'th');}
function dateBadge(value:string,now=new Date()):[string,string]{
 const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'numeric',day:'numeric'}),parts=Object.fromEntries(fmt.formatToParts(now).map(p=>[p.type,p.value]));
 const y=Number(parts.year),m=Number(parts.month)-1,d=Number(parts.day),today=Date.UTC(y,m,d);
 const day=value.trim().match(/^(\d{1,2})(?:st|nd|rd|th)?$/i),iso=value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
 let target:number,shown:number;
 if(day){const n=Number(day[1]);if(n<1||n>31)return ['—','Not set'];const at=(month:number)=>Date.UTC(y,month,Math.min(n,new Date(Date.UTC(y,month+1,0)).getUTCDate()));target=at(m);if(target<today)target=at(m+1);shown=new Date(target).getUTCDate();}
 else if(iso){const yy=Number(iso[1]),mm=Number(iso[2])-1,dd=Number(iso[3]);target=Date.UTC(yy,mm,dd);const check=new Date(target);if(check.getUTCFullYear()!==yy||check.getUTCMonth()!==mm||check.getUTCDate()!==dd)return ['—','Not set'];shown=dd;}
 else return ['—','Not set'];
 const days=Math.round((target-today)/86400000);return [ordinal(shown),days===0?'today':days>0?'in '+days+' day'+(days===1?'':'s'):Math.abs(days)+' day'+(days===-1?'':'s')+' ago'];
}
function dates(label:string,value:string){const wrap=node('div',undefined,'vault-card-date'),[date,hint]=dateBadge(value);wrap.append(node('span',label,'vault-date-label'),node('strong',date),node('small',hint));return wrap;}
function details(r:VaultRecord){const list=node('dl',undefined,'vault-fields');const add=(label:string,value:unknown)=>{const f=node('div',undefined,'vault-field');f.append(node('dt',label),node('dd',str(value)||'—'));list.append(f);};for(let i=0;i<Math.max(r.labels.length,r.cells.length);i++)add(r.labels[i]??'Field '+(i+1),r.cells[i]);if(r.reminder!==undefined)add('Reminder',r.reminder);add('Saved at',r.savedAt);return list;}
let records:VaultRecord[]=[],expanded:string|null=null;
function render(){
 groups.replaceChildren();const q=search.value.trim().toLocaleLowerCase('en-GB');const visible=records.filter(r=>str(r.cells[0]).toLocaleLowerCase('en-GB').includes(q));
 get('vault-count').textContent=records.length+' records';
 for(const [kind] of categories)get('vault-stat-'+kind).textContent=String(records.filter(r=>r.type===kind).length);
 const types=[...categories,...[...new Set(visible.map(r=>r.type).filter(t=>!categories.some(([k])=>k===t)))].map(t=>[t,'Other records','other'] as const)];
 for(const [kind,title,glyph] of types){
  const rows=visible.filter(r=>r.type===kind);if(!rows.length&&q)continue;
  const section=node('section',undefined,'vault-group'),head=node('header',undefined,'vault-group-title'),chip=node('span',undefined,'vault-section-icon');chip.append(icon(glyph));head.append(chip,node('h2',title),node('span',String(rows.length),'vault-section-count'));section.append(head);
  const grid=node('div',undefined,'vault-grid');section.append(grid);
  if(!rows.length)grid.append(node('p','No records in this category.','form-hint'));
  for(const r of rows){
   const article=node('article',undefined,'vault-record'),button=node('button',undefined,kind==='cards'?'vault-card-tile vault-tone-'+tone(r):'vault-simple-tile') as HTMLButtonElement;
   button.type='button';button.setAttribute('aria-expanded',String(expanded===r.id));button.setAttribute('aria-label',(expanded===r.id?'Hide details for ':'Show details for ')+(str(r.cells[0])||'Untitled item'));
   button.onclick=()=>{expanded=expanded===r.id?null:r.id;render();document.getElementById('vault-record-'+r.id)?.querySelector('button')?.focus({preventScroll:true});};article.id='vault-record-'+r.id;
   if(kind==='cards'){
    const {last,network}=cardNumber(r),top=node('div',undefined,'vault-card-top'),bottom=node('div',undefined,'vault-card-bottom'),identity=node('div',undefined,'vault-card-identity'),number=node('div',undefined,'vault-card-number'),schedule=node('div',undefined,'vault-card-schedule');
    top.append(node('strong',issuer(r)),node('span',field(r,/^(network|card network)$/i)||network,'vault-card-network'));
    number.append(node('span','••','vault-mask'),node('span',last));identity.append(number,node('div',str(r.cells[1]).toUpperCase()||'—','vault-card-holder'));
    schedule.append(dates('STATEMENT',field(r,/^(stmt(?:\.? date)?|statement(?: date| day)?)$/i)),dates('PAY BY',field(r,/^(pay by|due(?: date| day)?|payment due(?: date)?)$/i)));
    bottom.append(identity,schedule);button.append(top,bottom);
   }else{const chip=node('span',undefined,'vault-section-icon');chip.append(icon(glyph));const info=node('span',undefined,'vault-simple-info');info.append(node('strong',str(r.cells[0])||'Untitled item'),node('small',kind==='banks'?'Account details':'Personal record'));button.append(chip,info,node('span','›','vault-chevron'));}
   article.append(button);if(expanded===r.id)article.append(details(r));grid.append(article);
  }groups.append(section);
 }
 if(!visible.length&&q)groups.append(node('p','No matching Vault items.'));
}
export function setVaultRecords(rows:VaultRecord[]){records=rows;expanded=null;render();}
export function clearVaultRecords(){records=[];expanded=null;groups.replaceChildren();search.value='';get('vault-count').textContent='';for(const [kind] of categories)get('vault-stat-'+kind).textContent='0';}
export function closeVaultDetails(){expanded=null;render();}
search.addEventListener('input',closeVaultDetails);
export function previewRecords():VaultRecord[]{
 const issuers=['AXIS','HDFC','HDFC','HSBC','ICICI','ICICI','ICICI','SBI','SBI'],days=[25,15,19,25,10,12,18,22,27],due=[14,4,8,14,28,30,6,11,16];
 const cards=issuers.map((bank,i):VaultRecord=>({id:'demo-card-'+i,type:'cards',cells:[bank,i===4?'AMAZON':'DEMO HOLDER '+(i+1),'400000000000'+String(9001+i),'—','—',String(days[i]),'—','—','Synthetic example',String(due[i])],labels:[...VAULT_COLUMNS.cards,'Pay by'],savedAt:'Synthetic example'}));
 const accounts=Array.from({length:9},(_,i):VaultRecord=>({id:'demo-bank-'+i,type:'banks',cells:[i===0?'Sample savings':'Sample account '+(i+1),'Synthetic holder','DEMO ONLY'],labels:VAULT_COLUMNS.banks,savedAt:'Synthetic example'}));
 const personal=Array.from({length:57},(_,i):VaultRecord=>({id:'demo-personal-'+i,type:'personal',cells:['Sample portal '+(i+1),'DEMO ONLY','Example note'],labels:VAULT_COLUMNS.personal,savedAt:'Synthetic example'}));
 return [...cards,...accounts,...personal];
}

export function wireVaultAppearance(){
 const app=get('vault-app');
 for(const [id,cls] of [['vault-font','is-large'],['vault-theme','is-dark']] as const){
  const b=get<HTMLButtonElement>(id);b.setAttribute('aria-pressed','false');b.onclick=()=>{b.setAttribute('aria-pressed',String(app.classList.toggle(cls)));};
 }
}
