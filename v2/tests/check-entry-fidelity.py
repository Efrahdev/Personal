"""Independent V1 vs V2 comparison using the pinned V1 input and the built, local V2 site.
All observations are fictional. Browser requests cannot leave loopback. No financial save.
Run: python tests/check-entry-fidelity.py /path/to/pinned/v1/index.html /path/to/output"""
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
import sys,os,json,hashlib
root=Path(__file__).resolve().parents[1];source=Path(sys.argv[1]).read_text();out=Path(sys.argv[2]);out.mkdir(exist_ok=True,parents=True)
assert hashlib.sha256(source.encode()).hexdigest()=='6f719c93287a1f81caf5fbe086884e57f997783c3cf5a4d981773d58e5585d8e'
# Use the actual V1 openEntry() and event handlers as an independent oracle. Replace boot, not render logic.
hook="""window.testOpen=(values)=>{
 state.mode='ready';Sync.me={role:'Owner'};state.config=defaultConfig();state.got={config:true,cycles:true,balances:true};state.cycles={};state.balances={};
 state.config.categories=values.cats.map(([id,name,type])=>({id,name,type,budget:0,unplanned:id==='entertainment',...(id==='invest'?{role:'invest'}:id==='cardpay'?{role:'cardpay'}:{})}));
 state.config.accounts=[{id:'fixture-bank',name:'Everyday account',cls:'Bank',counted:true,liquid:true},{id:'cash',name:'Cash wallet',cls:'Cash',counted:true,liquid:true},{id:'fixture-invest',name:'Investments & deposits',cls:'FD',counted:true,liquid:false}];
 state.config.cards=[{id:'fixture-card',name:'Everyday credit card',stmtDay:10,dueDay:28}];
 state.balances[todayStr()]={date:todayStr(),values:{'fixture-bank':values.bank,cash:values.cash}};
 openEntry();};"""
assert source.count('bootStore().then(start, start);')==1
fixture=source.replace('bootStore().then(start, start);',hook)
cats=[(n,n.capitalize(),'Expense') for n in ['housing','groceries','utilities','transport','dining','entertainment']]+[
 ('salary','Salary','Income'),('cardpay','Card bill payment','Transfer'),('lend','Loan given / repaid','Transfer'),('tosave','To savings / FD','Transfer'),('invest','Investment','Transfer'),('atm','ATM cash','Transfer'),('xfer','Transfer','Transfer')]
nodes={'form':'#entryForm','title':'#entryTitle','amount-box':'.amtbox','amount':'#eAmt','category':'#eCatLbl','category grid':'#eCatChips','first chip':'#eCatChips button','last chip':'#eCatChips button:last-child','note':'#eNote','pay':'#ePaySeg','bank-segment':'#ePaySeg button:nth-child(2)','accounts':'#ePayChips','account chip':'#ePayChips button','date':'#eDateSeg','other day':'#eCalBtn','date icon':'#eCalBtn svg','reminder':'#eRemF .ck-line','reminder icon':'#eRemF svg','reminder toggle':'#eRemOn','summary':'#eMore summary','member':'#eMember','tag':'#eTag','refund':'#eRefund','reminder period':'#eRemWhen','reminder date':'#eRemDate','reminder tag':'#eRemTag','footer':'.entryfoot','key':'.calcb','cancel':'[data-act="close-entry"]','again':'#eAgain','save':'#eSave'}
props='fontFamily fontSize fontWeight color backgroundColor borderRadius boxShadow lineHeight display alignItems paddingTop paddingRight paddingBottom paddingLeft minHeight gridTemplateColumns letterSpacing gap borderTopWidth borderTopStyle borderRightWidth borderBottomWidth borderLeftWidth'.split()
js="""([nodes,props])=>Object.fromEntries(Object.entries(nodes).map(([key,sel])=>{const e=document.querySelector('#entryForm '+sel)||document.querySelector(sel);const st=getComputedStyle(e),r=e.getBoundingClientRect();return [key,{styles:Object.fromEntries(props.map(p=>[p,st[p]])),rect:[r.x,r.y,r.width,r.height].map(n=>Math.round(n*10)/10),visible:!!r.width&&!!r.height}] }))"""
def capture(p):
 return p.evaluate(js,[nodes,props])
actions=lambda p:p.locator('#entryForm :is(button,[role=textbox],select,input,summary):visible').evaluate_all(r"""xs=>xs.map(e=>[e.id||e.getAttribute('data-act')||e.getAttribute('data-calc')||e.tagName,(e.textContent||'').trim().replace(/\s+/g,' ')])""")
diffs=[];branches=[]
def audit(p1,p2,key,scroll=True):
 a,b=capture(p1),capture(p2);ds=[]
 for k,v in a.items():
  w=b[k]
  if v['visible']!=w['visible']:ds.append([k,'visible',v['visible'],w['visible']]);continue
  if not v['visible']: continue
  for prop,x in v['styles'].items():
   if x!=w['styles'][prop]:ds.append([k,prop,x,w['styles'][prop]])
  for i,(x,y) in enumerate(zip(v['rect'],w['rect'])):
   if abs(x-y)>1.0:ds.append([k,'xywh'[i],x,y])
 aa,bb=actions(p1),actions(p2)
 if aa!=bb:ds.append(['actions','order/text',aa,bb])
 if ds:diffs.extend([[key,*d] for d in ds])
 (out/(key+'.json')).write_text(json.dumps({'reference':a,'candidate':b,'actions':aa,'candidateActions':bb,'differences':ds},indent=2))
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
with ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root/'dist-site'))) as srv,sync_playwright() as pp:
 Thread(target=srv.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{srv.server_port}/';b=pp.chromium.launch(**({'executable_path':os.environ['CHROMIUM_PATH']} if os.getenv('CHROMIUM_PATH') else {}))
 for w,h,theme in [(320,800,'light'),(390,844,'light'),(390,844,'dark'),(1440,1000,'light'),(1440,1000,'dark')]:
  name=f'{w}-{theme}';con=b.new_context(viewport={'width':w,'height':h},is_mobile=w<600,has_touch=w<600,device_scale_factor=1,reduced_motion='reduce',service_workers='block')
  blocked=[]
  def route(r):
   if r.request.url==base+'fixture-v1':r.fulfill(status=200,content_type='text/html',body=fixture)
   elif r.request.url.startswith(base):r.continue_()
   else:blocked.append(r.request.url.split('?')[0]);r.abort()
  con.route('**/*',route)
  v2=con.new_page();v2.goto(base+'index.html?preview=1');v2.locator('.fab:visible,#addTop:visible').first.click();v2.locator('#entryForm').wait_for()
  def bal():
   import re
   return float((re.search(r'₹\s*([\d,.]+)',v2.locator('#ePayHint').inner_text()).group(1)).replace(',',''))
  bank=bal();v2.locator('[data-act=e-pay][data-v=cash]').click();cash=bal();v2.locator('[data-act=e-pay][data-v=bank]').click()
  v1=con.new_page();v1.goto(base+'fixture-v1');v1.evaluate('(v)=>window.testOpen(v)',{'cats':cats,'bank':bank,'cash':cash})
  for page in [v1,v2]:
   page.evaluate('(theme)=>document.documentElement.dataset.theme=theme',theme)
   page.wait_for_timeout(200)
   page.evaluate("""()=>{document.querySelector('#eAmt').blur();document.querySelector('#entryForm').scrollTop=0;}""")
   page.wait_for_timeout(650)
  for k,p in [('v1',v1),('v2',v2)]:
   p.locator('#entryForm').screenshot(path=str(out/(name+'-'+k+'.png')),animations='disabled')
  audit(v1,v2,name+'-base')
  for page in [v1,v2]:
   page.locator('#eMore summary').click();page.locator('#eRemOn').check();page.locator('#eRemWhen').select_option('date')
   page.evaluate("""()=>{document.activeElement.blur();document.querySelector('#entryForm').scrollTop=0;}""")
  v1.wait_for_timeout(550);v2.wait_for_timeout(550)
  audit(v1,v2,name+'-expanded')
  # Independent V1 and V2 event handlers: exercise alternate branches, not just initial markup.
  for page in [v1,v2]:page.locator('#eRemOn').uncheck()
  for v1cat,v2cat,mode in [('salary','account:salary','bank'),('grocery-placeholder','account:groceries','card'),('cardpay','action:payment','bank'),('invest','action:investment','bank'),('entertainment','account:entertainment','cash')]:
   for page,cat in [(v1,'groceries' if v1cat=='grocery-placeholder' else v1cat),(v2,v2cat)]:
    page.locator(f'#eCatChips button[data-id="{cat}"]').click()
    page.locator(f'#ePaySeg button[data-v="{mode}"]').click()
   controls=lambda page:dict(label=page.locator('#ePayLbl').inner_text(),payment=page.locator('#ePayCardBox').is_visible(),investment=page.locator('#eInvBox').is_visible(),discretionary=page.locator('#eDiscTagBox').is_visible(),rail=page.locator('#ePaySeg button:visible').all_text_contents(),date=page.locator('#eDateSeg button:visible').all_text_contents(),refund=page.locator('#eRefundLbl').inner_text())
   x,y=controls(v1),controls(v2);assert x==y,(name,v2cat,x,y);branches.append((name,v2cat))
  con.close()
 b.close();srv.shutdown()
(out/'summary.json').write_text(json.dumps({'sourceSha256':hashlib.sha256(source.encode()).hexdigest(),'comparisons':10,'conditionalPairs':branches,'nodesPerComparison':len(nodes),'propertiesPerNode':len(props),'differences':diffs},indent=2))
from collections import Counter
print('DIFFERENCES',len(diffs),Counter((n,p) for _,n,p,*_ in diffs).most_common(40))

# The honest V2 reminder text may wrap by one line depending on the installed system font.
assert not [d for d in diffs if not (d[0].endswith('expanded') and d[1] in {'summary','member','tag','refund'} and d[2]=='y' and abs(d[3]-d[4])<20)],'Unexplained V1/V2 visual discrepancy; see summary.json'
