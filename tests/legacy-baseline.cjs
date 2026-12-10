'use strict';
// Run only selected legacy functions on synthetic inputs, never boot the app.
function runBaseline(html,backend){
  const select=(s,rs)=>rs.map(([a,b])=>s.split(/\r?\n/).slice(a-1,b).join('\n')).join('\n');
  const src=select(html,[[2587,2589],[2591,2591],[2598,2604],[2909,3002],[3288,3295],[3313,3319],[3347,3363],[5905,5905],[6172,6188],[6193,6194],[6198,6198],[6205,6205],[6216,6271],[6584,6584]]);
  const create=new Function('state','todayStr',src+'\nreturn {ctx,cycleTotals,cycleKeyOf,cardLedger,cardOwedAsOf,budgetLeft,wealthCalc,afterRecord,stmtFor,dueFor};');
  const card={id:'card',name:'Synthetic card',stmtDay:15,dueDay:4};
  const categories=[
    {id:'food',name:'Food',type:'Expense',budget:10000},{id:'home',name:'Home',type:'Expense',budget:10000},
    {id:'disc',name:'Discretionary',type:'Expense',unplanned:true,budget:0},{id:'salary',name:'Salary',type:'Income'},
    {id:'cardpay',name:'Card payment',type:'Transfer',role:'cardpay'},{id:'atm',name:'ATM',type:'Transfer'},
    {id:'invest',name:'Investment',type:'Transfer',role:'invest'}];
  const accounts=[{id:'bank',cls:'Bank',liquid:true},{id:'cash',cls:'Cash',liquid:true},{id:'fd',cls:'FD',liquid:false},{id:'alias',cls:'Bank',pay:true,into:'bank'}];
  const txn=(id,cat,amount,extras={})=>({id,cat,amount,date:'2026-11-10',...extras});
  const make=(txns=[])=>{
    const state={config:{cycleStartDay:25,categories,accounts,cards:[card]},cycles:{fixture:{txns:Object.fromEntries(txns.map(t=>[t.id,t]))}},balances:{'2026-11-01':{date:'2026-11-01',values:{bank:100000,cash:1000,fd:0}}},cardfix:{}};
    const api=create(state,()=> '2026-12-09');return {api,X:api.ctx()};
  };
  const results=[];
  function check(name,actual,expected,v2Expected){
    results.push({name,kind:v2Expected===undefined?'preserve':'known-defect',ok:JSON.stringify(actual)===JSON.stringify(expected),actual,expected,...(v2Expected===undefined?{}:{v2Expected})});
  }
  {
    const {api,X}=make([txn('p','food',10000,{card:'card'}),txn('r','cardpay',10000,{card:'card',acct:'bank',date:'2026-11-20'})]);
    check('Card purchase and repayment: expenditure once',api.cycleTotals(X.txns,X).exp,10000);
    check('Card repayment clears debt',api.cardLedger(card,X).owed,0);
    check('Card repayment reduces bank only once',X.latest.bank.v,90000);
  }
  {
    const {api,X}=make([txn('p','food',10000,{card:'card'}),txn('r','food',2000,{card:'card',refund:true}),txn('s','cardpay',9000,{card:'card',acct:'bank'})]);
    check('Card refund reduces expenditure',api.cycleTotals(X.txns,X).exp,8000);
    check('Card overpayment remains credit',api.cardLedger(card,X).owed,-1000);
  }
  {
    const {api,X}=make([txn('a','atm',5000,{acct:'bank'}),txn('i','invest',20000,{acct:'bank',inv:'fd'}),txn('s','salary',30000,{acct:'alias'})]);
    check('ATM and investment do not count as expenditure',api.cycleTotals(X.txns,X).exp,0);
    check('Cash, investment, bank and salary alias',[X.latest.cash.v,X.latest.fd.v,X.latest.bank.v,api.cycleTotals(X.txns,X).inc],[6000,20000,105000,30000]);
  }
  {
    const {api,X}=make([txn('a','food',12000,{date:'2026-12-01',acct:'bank'}),txn('b','home',3000,{date:'2026-12-01',acct:'bank'}),txn('c','disc',500,{date:'2026-12-01',acct:'bank'})]);
    check('Remaining budget is per-category; discretionary does not consume allocations',api.budgetLeft(X).left,7000);
    check('Discretionary counts as expenditure',api.cycleTotals(X.txns,X).exp,15500);
    check('Owner-defined net worth subtracts remaining budget',api.wealthCalc(X).nw,78500);
    check('December to January cycle boundary',[api.cycleKeyOf('2026-12-24'),api.cycleKeyOf('2026-12-25')],['2026-12','2027-01']);
    check('Statement dates clamp in leap/non-leap February',[api.stmtFor('2024-02-15',31),api.stmtFor('2025-02-15',31)],['2024-02-29','2025-02-28']);
    check('Pay By next month when day precedes statement',api.dueFor('2026-12-15',4),'2027-01-04');
    check('Historical balance covers same-day movement',api.afterRecord({date:'2026-11-01',at:9999},{date:'2026-11-01',at:0}),false);
    check('Snapshot later-created entry included',api.afterRecord({date:'2026-11-01',at:3000},{date:'2026-11-01',at:2000}),true);
    check('Earlier entry in same second wrongly included',api.afterRecord({date:'2026-11-01',at:2100},{date:'2026-11-01',at:2900}),true,false);
  }
  {
    const {api,X}=make([txn('p','food',10000,{card:'card'}),txn('f','cardpay',10000,{card:'card',acct:'bank',date:'2026-12-10'})]);
    const L=api.cardLedger(card,X);
    check('Future repayment prematurely clears current card liability',L.owed,0,10000);
    check('Existing historical card helper excludes future payment',api.cardOwedAsOf(L,'2026-12-09'),10000);
    check('Future payment prematurely reduces bank',X.latest.bank.v,90000,100000);
  }
  // In-memory Sheet double and explicit injected failure.
  const backendSrc=select(backend,[[538,556],[558,562],[581,588],[656,667],[707,725]]);
  const sheet=initial=>{
    const data=initial.map(r=>r.slice());
    return {data,getLastRow:()=>data.length,getLastColumn:()=>4,deleteRow(n){data.splice(n-1,1);},deleteRows(n,count){data.splice(n-1,count);},getRange(row,col,n,m){const range={getValues:()=>data.slice(row-1,row-1+n).map(r=>r.slice(col-1,col-1+m)),setNumberFormat(){return range;},setValues(values){values.forEach((r,i)=>{const idx=row-1+i;data[idx]??=[];r.forEach((v,j)=>{data[idx][col-1+j]=v;});});return range;}};return range;}};
  };
  const book={Entries:sheet([['header'],['old-entry']]),Balances:sheet([['header'],['2026-12-09','bank','Bank',100],['2026-12-09','cash','Cash',50]]),CardFix:sheet([['header'],['old-card']])};
  const ss={getSheetByName:n=>book[n]};
  const server=new Function('writeConfig',backendSrc+'\nreturn {putBalance,replaceAll};')(()=>{throw Error('injected config failure');});
  server.putBalance(ss,'2026-12-09',{bank:200},{accounts:[{id:'bank',name:'Bank'}]});
  check('Single-account update erases other account on same date',book.Balances.data.slice(1).map(r=>r[1]),['bank'],['bank','cash']);
  // Independent fixture: reset balances before restore test.
  book.Balances=sheet([['header'],['2026-12-09','bank','Bank',100]]);
  let failed=false;try{server.replaceAll(ss,{config:{categories:[]}});}catch(e){if(e.message!=='injected config failure')throw e;failed=true;}
  check('Restore failure occurs after destructive clearing',[failed,book.Entries.data.length,book.Balances.data.length,book.CardFix.data.length],[true,1,1,1],[true,2,2,2]);
  return results;
}
if(typeof module!=='undefined' && require.main===module){
  const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
  const root=path.resolve(__dirname,'..'),ref='4b08b18835bc4d3f978433506edf28929f51fb15';
  const working=process.argv.includes('--working');
  const read=p=>working?fs.readFileSync(path.join(root,p),'utf8'):execFileSync('git',['show',ref+':'+p],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024});
  const results=runBaseline(read('index.html'),read('apps-script/Code.gs'));
  console.log(JSON.stringify({source:working?'working tree':ref,results},null,2));
  process.exitCode=results.some(r=>!r.ok)?1:0;
}
if(typeof module!=='undefined')module.exports={runBaseline};
