"""Read-only historical V1 visual reference and synthetic V2 screenshots.

Never point a browser at the live V1 site, authenticate, read owner storage, or
send a request to either Apps Script backend. Historical HTML is fetched by
commit and verified as a Git blob, held in a temporary directory, not published.
Only synthetic screenshots and geometry metrics are retained. This is evidence
for review, NOT a declaration of visual equivalence.
"""
from datetime import datetime, timezone
from functools import partial
from hashlib import sha1
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.request import urlopen
import json
import re
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'visual-evidence'
REFERENCE = 'afdaf2278df2c4c5fd800fea9ab4f9c031eaccdb'
BLOB = '5fdffb4ac49b10b30ca29c20631f5d41f5444cd3'
URL = 'https://raw.githubusercontent.com/Efrahdev/budget/' + REFERENCE + '/index.html'
DATE = datetime(2026, 12, 10, 6, 0, tzinfo=timezone.utc)

def legacy_reference(fixture):
    with urlopen(URL, timeout=25) as response:
        data = response.read(2_000_000)
    actual = sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
    if actual != BLOB:
        raise RuntimeError('Historical V1 reference blob mismatch')
    html = data.decode('utf-8')
    # Disable production URL before executing a single line of legacy JavaScript.
    html, count = re.subn(r"const API_URL\s*=\s*['\"][^'\"]+['\"]", "const API_URL = 'https://invalid.test/never'", html)
    if count != 1:
        raise RuntimeError('Unexpected legacy endpoint declaration')
    # No external scripts, fonts, service workers, frames, network or forms.
    csp = """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; worker-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'">"""
    html = html.replace('<head>', '<head>' + csp, 1)
    startup = 'bootStore().then(start, start);'
    if html.count(startup) != 1:
        raise RuntimeError('Unexpected legacy startup marker')
    seed = """
    // Isolated synthetic presentation fixture, never a real session.
    const visual = """ + json.dumps(fixture, ensure_ascii=True).replace('<','\\u003c') + """;
    const allocations = visual.configuration.find(r => r.command.value.kind === 'budget').command.value.snapshot.allocations;
    const byId = new Map(allocations.map(a => [a.accountId, a]));
    const policy = new Map(visual.configuration.filter(r=>r.command.value.kind==='wealth-policy').map(r=>[r.command.value.policy.accountId,r.command.value.policy]));
    state.config = {v:1,cycleStartDay:25,categories:visual.accounts.filter(a=>a.kind==='expense'||a.kind==='income').map(a=>{
      const b=byId.get(a.id);return {id:a.id,name:a.name,type:a.kind==='expense'?'Expense':'Income',group:b?.group||'',budget:(b?.amount||0)/100,unplanned:!!b?.unplanned};
    }).concat([{id:'cardpay',name:'Card bill payment',type:'Transfer',role:'cardpay',budget:0},{id:'invest',name:'Investment',type:'Transfer',role:'invest',budget:0},{id:'atm',name:'ATM cash',type:'Transfer',role:'atm',budget:0}]),
      accounts:visual.accounts.filter(a=>(a.kind==='asset'||a.kind==='liability')&&a.purpose!=='card').map(a=>({id:a.id,name:a.name,owner:'Demo',cls:a.id==='cash-wallet'?'Cash':a.id==='investments'?'FD':a.kind==='liability'?'Loan':'Bank',liquid:!!policy.get(a.id)?.liquid,counted:true,matures:''})),
      cards:visual.accounts.filter(a=>a.purpose==='card').map(a=>({id:a.id,name:a.name,stmtDay:15,dueDay:4,limit:100000}))};
    state.cycles={};state.balances={};state.cardfix={};
    for(const row of visual.journal){
      const e=row.event;
      if(e.kind==='reconciliation'){
        const a=state.config.accounts.find(a=>a.id===e.debitAccount||a.id===e.creditAccount);
        if(a){const b=state.balances[e.date]||(state.balances[e.date]={date:e.date,values:{}});b.values[a.id]=(b.values[a.id]||0)+(a.id===e.debitAccount?e.amount:-e.amount)/100;}
        continue;
      }
      const t={id:e.id,date:e.date,amount:e.amount/100,note:e.note||'',member:e.member||'',tag:e.tag||'',at:Date.parse(row.recordedAt)};
      if(e.kind==='expense'||e.kind==='refund'){t.cat=e.categoryAccount;t.refund=e.kind==='refund';if(state.config.cards.some(c=>c.id===e.fundingAccount))t.card=e.fundingAccount;else t.acct=e.fundingAccount;}
      else if(e.kind==='income'){t.cat=e.categoryAccount;t.acct=e.receivingAccount;}
      else if(e.kind==='card-payment'){t.cat='cardpay';t.card=e.cardAccount;t.acct=e.payingAccount;}
      else if(e.kind==='transfer'){t.cat=e.destinationAccount==='cash-wallet'?'atm':'invest';t.acct=e.sourceAccount;t.inv=e.destinationAccount;}
      else continue;
      const k=cycleKeyOf(t.date);(state.cycles[k]||(state.cycles[k]={txns:{}})).txns[t.id]=t;
    }
    Sync.me={role:'Owner',name:'Synthetic reference'};Sync.session='synthetic-fixture-only';Sync.last=Date.now();
    state.mode='cloud';state.got={config:true,cycles:true,balances:true};state.cur=cycleKeyOf(todayStr());state.curPinned=true;CT.pre=true;
    V.loaded=true;V.meta={v:2,mode:'open'};V.key={};V.schema={};V.rows=[
      {id:'demo-card',t:'cards',L:2,c:['Sample card','Synthetic holder','0000','','','15th','','','No real account']},
      {id:'demo-bank',t:'banks',L:2,c:['Sample savings','Synthetic holder','0000','','','','','','','']},
      {id:'demo-personal',t:'personal',c:['Sample portal','DEMO ONLY','Example note']}
    ];
    state.notes=[];state.people=[];N.loaded=true;
    localStorage.setItem('budgetTracker.showMoney','1');
    window.visualReference={show(v){state.view=v;render();},entry(){openEntry();}};
    render();
    document.documentElement.classList.remove('tb-hide');
    """
    return html.replace(startup, seed)

class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

def start_server(folder):
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(folder)))
    Thread(target=server.serve_forever, daemon=True).start()
    return server, f'http://127.0.0.1:{server.server_port}/'

def geometry(page, selector):
    return page.locator(selector).first.evaluate("""el => {
      const r=el.getBoundingClientRect(),c=getComputedStyle(el);
      return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height),
       font:c.fontFamily,fontSize:c.fontSize,background:c.backgroundColor,borderRadius:c.borderRadius};
    }""")

def run():
    OUT.mkdir(exist_ok=True)
    v2server, v2url = start_server(ROOT)
    evidence = {'reference_commit':REFERENCE,'reference_blob':BLOB,'date':DATE.isoformat(),'comparisons':[],
                'limitations':['Synthetic fixture only','Original external fonts blocked for both browsers',
                'Reader and Contacts depend on separate V1 applications; not compared by this harness',
                'Layout metrics and screenshots require visual review; no pixel-equivalence claim']}
    try:
        with TemporaryDirectory() as folder, sync_playwright() as p:
            browser = p.chromium.launch()
            def new_context(url, width, height, theme):
                context = browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,
                   timezone_id='Asia/Kolkata',service_workers='block',reduced_motion='reduce')
                context.route('**/*',lambda route:route.continue_() if route.request.url.startswith(url) else route.abort())
                return context
            setup = new_context(v2url,1440,1000,'light')
            page = setup.new_page()
            page.goto(v2url+'dist-site/index.html?preview=1')
            fixture = page.evaluate("""async () => {
              const {createPreviewModel}=await import('/dist-browser/browser/preview-data.js');
              const m=createPreviewModel('2026-12-10');
              return {accounts:[...m.accounts.values()],journal:m.journal,configuration:m.configuration};
            }""")
            setup.close()
            Path(folder,'index.html').write_text(legacy_reference(fixture),encoding='utf-8')
            v1server,v1url=start_server(folder)
            try:
                for width,height,theme in [(1440,1000,'light'),(390,844,'light'),(390,844,'dark')]:
                    c1=new_context(v1url,width,height,theme);c2=new_context(v2url,width,height,theme)
                    a=c1.new_page();b=c2.new_page()
                    errors=[];a.on('pageerror',lambda e:errors.append('V1: '+str(e)));b.on('pageerror',lambda e:errors.append('V2: '+str(e)))
                    for q,url in [(a,v1url),(b,v2url+'dist-site/index.html?preview=1')]:
                        q.clock.install(time=DATE);q.goto(url);q.evaluate("document.fonts.ready")
                    a.wait_for_function('!!window.visualReference')
                    b.locator('.app-shell').wait_for()
                    b.locator('.ovw-eye').click()
                    for view,selector in [('overview','.ovb'),('entries','.eday'),('wealth','.wx-hero'),('cards','.cbh'),('setup','.srw'),('trend','.thero'),('disc','.dtop'),('notes','#v-notes')]:
                        a.evaluate('(v)=>window.visualReference.show(v)',view)
                        key='transactions' if view=='entries' else view
                        nav=b.locator('.navbar [data-view="'+key+'"]')
                        if not nav.is_visible():
                            b.locator('.nv-more').click()
                            nav=b.locator('.v2-more [data-view="'+key+'"]')
                        nav.click()
                        for q in (a,b):q.evaluate('window.scrollTo(0,0)')
                        a.locator('#v-'+view).wait_for(state='visible')
                        b.locator('#v-'+view).wait_for(state='visible')
                        prefix=f'{width}x{height}-{theme}-{view}'
                        a.screenshot(path=str(OUT/(prefix+'-v1.png')),animations='disabled')
                        b.screenshot(path=str(OUT/(prefix+'-v2.png')),animations='disabled')
                        row={'viewport':[width,height],'theme':theme,'screen':view,'v1':{},'v2':{},'status':'review-required'}
                        for side,q in [('v1',a),('v2',b)]:
                            for name,sel in [('header','.topbar'),('navigation','.navbar'),('main','#main'),('primary',selector)]:
                                if q.locator(sel).count() and q.locator(sel).first.is_visible():row[side][name]=geometry(q,sel)
                        evidence['comparisons'].append(row)
                    if errors:raise RuntimeError('Synthetic visual render reported browser errors: '+repr(errors[:5]))
                    c1.close();c2.close()
            finally:
                v1server.shutdown();browser.close()
    finally:
        v2server.shutdown()
        (OUT/'comparison.json').write_text(json.dumps(evidence,indent=2),encoding='utf-8')
    print(json.dumps({'reference':REFERENCE,'pairs':len(evidence['comparisons']),'visual_equivalence':'not-certified'}))

if __name__=='__main__': run()
