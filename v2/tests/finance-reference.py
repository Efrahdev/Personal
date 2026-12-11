from pathlib import Path
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
import argparse,hashlib,json,os
parser=argparse.ArgumentParser(description="Compare original and rebuilt Overview presentation on synthetic, network-isolated inputs.")
parser.add_argument("v1_index",type=Path,help="Pinned production HTML as a read-only local reference")
parser.add_argument("output",type=Path,help="Destination for synthetic screenshots and geometry JSON")
args=parser.parse_args()
v1_bytes=args.v1_index.resolve().read_bytes()
assert hashlib.sha256(v1_bytes).hexdigest()=="6f719c93287a1f81caf5fbe086884e57f997783c3cf5a4d981773d58e5585d8e","Unknown V1 index; never run an unrecognised reference."
out=args.output.resolve();out.mkdir(parents=True,exist_ok=True)
ROOT=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
os.chdir(ROOT);srv=ThreadingHTTPServer(('127.0.0.1',0),Quiet);Thread(target=srv.serve_forever,daemon=True).start()
base='http://127.0.0.1:'+str(srv.server_port)+'/'
v1=v1_bytes.decode('utf-8')
fixture="""state.config=defaultConfig();state.config.categories=state.config.categories.filter(c=>['rent','groc','salary','eat','cardpay'].includes(c.id));state.config.categories[0].budget=20000;state.config.categories[1].budget=10000;
state.config.accounts=[{id:'bank',cls:'Bank',name:'Everyday account',liquid:true},{id:'cash',cls:'Cash',name:'Cash wallet',liquid:true}];state.config.cards=[{id:'card',name:'Everyday credit card',stmtDay:15,dueDay:4}];
const D=todayStr(),K=cycleKeyOf(D);state.cur=K;state.mode='cloud';state.view='overview';state.cycles={[K]:{txns:{a:{id:'a',cat:'rent',amount:15000,date:D,acct:'bank'},b:{id:'b',cat:'salary',amount:50000,date:D,acct:'bank'}}}};state.balances={[D]:{date:D,values:{bank:100000,cash:5000}}};state.cardfix={};state.openHist={};
const X=ctx();renderOverview(X);document.querySelectorAll('.view').forEach(v=>v.hidden=v.id!=='v-overview');document.querySelectorAll('.gate').forEach(x=>x.hidden=true);document.getElementById('navbar').hidden=false;document.getElementById('cycBar').hidden=false;document.getElementById('cycLabel').textContent=cycleLabel(K)+' (now)';document.getElementById('cycRange').textContent='25 Nov – 24 Dec';document.getElementById('cycDay').textContent='Day 17 of 30';document.querySelector('.nv[data-v=overview]').setAttribute('aria-current','page');document.body.dataset.view='overview'; document.body.dataset.qa='ready';
"""
assert v1.count('bootStore().then(start, start);')==1
v1=v1.replace('bootStore().then(start, start);',fixture)
def pctile(xs,p):return sorted(xs)[min(len(xs)-1,max(0,int(len(xs)*p+.999)-1))]
def run():
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox']);res={}
  for width in [1440,390,320]:
   cmp={}
   for ver in ['V1','V2']:
    ctx=b.new_context(viewport={'width':width,'height':860},service_workers='block',reduced_motion='reduce');pg=ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    def action(route):
     u=route.request.url
     if u==base+'v1-fixture.html':route.fulfill(status=200,content_type='text/html',body=v1)
     elif ver=='V2' and u.startswith(base+'dist-site/'):route.continue_()
     else:route.abort()
    pg.route('**/*',action)
    pg.goto(base+('v1-fixture.html' if ver=='V1' else 'dist-site/index.html?preview=1'));pg.wait_for_timeout(200)
    cmp[ver]={'rects':pg.evaluate("""() => Object.fromEntries(['.shell','.topbar','#navbar','.ovb','.ovw','.ovsec','.ovb-cv'].map(sel=>{const x=document.querySelector(sel),s=x&&getComputedStyle(x),r=x?.getBoundingClientRect();return [sel,x?{w:+r.width.toFixed(1),h:+r.height.toFixed(1),x:+r.x.toFixed(1),y:+r.y.toFixed(1),font:s.fontSize,radius:s.borderTopLeftRadius}:null]}))"""),'errors':errs}
    pg.screenshot(path=str(out/(ver+'-'+str(width)+'.png')));ctx.close()
   res[width]=cmp
  (out/'geometry.json').write_text(json.dumps(res,indent=2)+'\n');print('Compared original and target at: '+', '.join(map(str,res)));b.close();srv.shutdown()
run()
