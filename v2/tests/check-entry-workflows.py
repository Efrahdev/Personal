"""Exercise actual V2 non-preview UI → IndexedDB → actual DurableWriter on a synthetic Sheets fake.
No outbound transport. Run npm test and npm run build:site first."""
import json,os,subprocess
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1];results=[]
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
def check(label,yes):
 assert yes,label
 results.append(label)
with ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root/'dist-site'))) as srv,sync_playwright() as pp:
 Thread(target=srv.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{srv.server_port}/'
 exe=os.environ.get('CHROMIUM_PATH');browser=pp.chromium.launch(**({'executable_path':exe} if exe else {}))
 for width in (390,1440):
  con=browser.new_context(viewport={'width':width,'height':880},is_mobile=width<600,has_touch=width<600,reduced_motion='reduce',service_workers='block')
  fake=subprocess.Popen(['node','tests/entry-fixture.mjs'],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
  def handle(q):
   fake.stdin.write(json.dumps(q)+'\n');fake.stdin.flush();return json.loads(fake.stdout.readline())
  writes=[];offsite=[];errors=[];post_errors=[];ep='https://script.google.com/macros/s/synthetic-entry-only/exec'
  def route(r):
   if r.request.url.startswith(base):r.continue_();return
   if r.request.url!=ep:offsite.append(r.request.url);r.abort();return
   q=json.loads(r.request.post_data);assert q.pop('password')=='fixture-only';resp=handle(q)
   if q['action']=='commit':
    if resp['result']['status']!='committed':post_errors.append(resp['result'])
    writes.append((q['command'],resp['result']))
   r.fulfill(status=200,content_type='application/json',headers={'access-control-allow-origin':'*'},body=json.dumps(resp))
  con.route('**/*',route);p=con.new_page();p.set_default_timeout(5000);p.on('pageerror',lambda e:errors.append(str(e)))
  sel=lambda q:p.locator(q)
  click=lambda q:sel(q).click()
  fill=lambda q,v:sel(q).fill(v)
  def pick(action,key,parent='#entryForm'):click(f'{parent} [data-act="{action}"][data-id="{key}"]')
  def start():click('#addTop:visible,.fab:visible' if width<600 else '#addTop');sel('#entryForm').wait_for()
  def act(n):return writes[n][0]
  def synced(n):
   p.wait_for_function("() => ![...document.querySelectorAll('#status')].some(el=>el.getAttribute('aria-label')==='Synchronising')")
   for _ in range(70):
    if len(writes)==n:return
    p.wait_for_timeout(40)
   raise AssertionError((len(writes),n,p.locator('body').inner_text()[-700:]))
  def save(n):click('#eSave');sel('#entry-dialog').wait_for(state='hidden');synced(n)
  def row(id):return f'#transaction-list button[data-id="{id}"]'
  try:
   p.goto(base+'index.html#entries')
   fill('[name=endpoint]',ep);fill('[name=password]','fixture-only');click('[data-form=endpoint] button[type=submit]');sel('#v-entries').wait_for()
   start();check('mobile begins without an editable focus / desktop begins in Amount',p.evaluate("document.activeElement.id")==('entryTitle' if width<600 else 'eAmt'))
   fill('#eAmt','(3×10)+2.75');check('calculator has a live result',sel('#eAmtCalc').is_visible())
   click('#eAmtCalc');check('calculator commits result into amount',sel('#eAmt').inner_text()=='32.75')
   p.locator('#eAmt').press('Enter');check('keyboard Next appends plus',sel('#eAmt').inner_text()=='32.75+');p.locator('#eAmt').press('Enter')
   click('#eSave');check('ambiguous asset requires selection; no first-row assumption',sel('#eErr').is_visible() and 'Choose' in sel('#eErr').inner_text() and not writes)
   pick('e-acct','bank');fill('#eNote','Synthetic  <no markup>');click('#eMore summary');fill('#eMember','Member <A>');fill('#eTag','QA & test');click('#eRemOn');sel('#eRemWhen').select_option('date');fill('#eRemDate','2027-02-02');fill('#eRemTag','future test')
   check('reminder shows date and honest unsupported notice',sel('#eRemDate').is_visible() and 'cannot save' in sel('#eRemShow').inner_text());click('#eSave')
   check('reminder blocks entire save without discarding the draft or delivering a transaction',not writes and sel('#eErr').is_visible() and 'reminders' in sel('#eErr').inner_text() and sel('#eNote').inner_text().startswith('Synthetic'))
   click('#eRemOn');click('#eAgain');synced(1);p.wait_for_function("document.querySelector('[data-entry-status]')?.textContent.includes('synchronised')")
   c=act(0);tid=c['event']['id'];check('Add another records exact type, amount, account, keyboard text',c['expectedRevision']==0 and c['event']['amount']==3275 and c['event']['fundingAccount']=='bank' and c['event']['note']=='Synthetic  <no markup>' and c['event']['member']=='Member <A>' and c['event']['tag']=='QA & test')
   check('Add another retains selections + member/tag and clears amount, note, refund and reminder',sel('#entryForm').is_visible() and not sel('#eAmt').inner_text() and not sel('#eNote').inner_text() and sel('#eTag').inner_text()=='QA & test' and sel('[data-act=e-acct][data-id=bank]').get_attribute('aria-pressed')=='true' and not sel('#eRemOn').is_checked())
   sel('#eAmt').fill('12');pick('e-chip','account:income');click('[data-act=e-pay][data-v=card]');click('#eSave');check('income may not be silently received on a credit card','asset account' in sel('#eErr').inner_text() and len(writes)==1)
   click('[data-act=e-pay][data-v=cash]');pick('e-acct','cash');save(2);check('income posted to explicitly chosen cash account',act(1)['event']['kind']=='income' and act(1)['event']['receivingAccount']=='cash')
   start();pick('e-chip','account:food');click('[data-act=e-pay][data-v=card]');pick('e-cardpick','card','#ePayChips');fill('#eAmt','20');save(3);card_buy=act(2)['event']['id'];check('card-funded purchase is not a card payment',act(2)['event']['kind']=='expense' and act(2)['event']['fundingAccount']=='card')
   start();click('[data-act=e-pay][data-v=card]');pick('e-cardpick','card','#ePayChips');fill('#eAmt','-5');click('#eMore summary');fill('#entry-link','missing-id');click('#eSave');check('nonexistent original purchase is not queued or sent',len(writes)==3 and 'existing' in sel('#eErr').inner_text());fill('#entry-link',card_buy);fill('#eAmt','-20.01');click('#eSave');check('over-refund is not queued or sent',len(writes)==3 and 'exceed' in sel('#eErr').inner_text());fill('#eAmt','-5');save(4);refundid=act(3)['event']['id'];check('negative expense becomes a linked refund',act(3)['event']['kind']=='refund' and act(3)['event']['linkedTxnId']==card_buy and act(3)['event']['amount']==500)
   click(row(refundid));check('edit restores original link, amount, refund and opens More',sel('#entry-link').input_value()==card_buy and sel('#eRefund').is_checked() and sel('#eAmt').inner_text()=='5')
   fill('#eNote','corrected');save(5);check('edit preserves entry ID, linked purchase ID and expected revision',act(4)['expectedRevision']==1 and act(4)['event']['id']==refundid and act(4)['event']['linkedTxnId']==card_buy)
   start();pick('e-chip','action:payment');check('card-payment hides Cash/Card segments and shows separate card being paid',not sel('[data-act=e-pay][data-v=cash]').is_visible() and sel('#ePayCardBox').is_visible())
   pick('e-acct','bank');pick('e-cardpick','card','#ePayCardChips');fill('#eAmt','18.50');save(6);check('card bill posts canonical liability payment, not spending',act(5)['event']['kind']=='card-payment' and act(5)['event']['payingAccount']=='bank' and act(5)['event']['cardAccount']=='card')
   start();pick('e-chip','action:investment');pick('e-acct','bank');pick('e-invpick','investment');fill('#eAmt','5×3');save(7)
   check('investment posts two distinct account IDs as a transfer',act(6)['event']['kind']=='transfer' and act(6)['event']['sourceAccount']=='bank' and act(6)['event']['destinationAccount']=='investment')
   start();pick('e-chip','action:atm');fill('#eAmt','11');click('#eSave');check('legacy transfer purpose never silently dropped',len(writes)==7 and 'legacy category' in sel('#eErr').inner_text())
   pick('e-chip','action:transfer');pick('e-acct','bank');pick('e-invpick','cash');click('#eMore summary');click('#eRefund');click('[data-act=e-date][data-d="-1"]');save(8)
   check('incoming transfer inverts explicit endpoints and uses Yesterday',act(7)['event']['sourceAccount']=='cash' and act(7)['event']['destinationAccount']=='bank' and act(7)['event']['date']<act(6)['event']['date'])
   click(row(refundid));click('#eDel');check('first delete only arms the action',len(writes)==8 and 'again' in sel('#eDel').inner_text());click('#eDel');synced(9);sel(row(refundid)).wait_for(state='detached')
   check('second delete creates a tombstone with correct ID and expected revision',act(8)['kind']=='delete' and act(8)['transactionId']==refundid and act(8)['expectedRevision']==2)
   start();sel('#eAmt').press('Escape');sel('#entry-dialog').wait_for(state='hidden');check('Escape cancels without additional writes',len(writes)==9)
   start();click('[data-act=close-entry]');check('Cancel closes the sheet without write or external network traffic',len(writes)==9 and not offsite and not errors and not post_errors)
   snapshot=handle({'action':'snapshot','journalCursor':0,'configCursor':0,'limit':200})['result']
   check('historical sheet projection agrees, including prior revisions and tombstone',snapshot['basis']['journalSeq']==9 and snapshot['journal']['changes'][-1]['status']=='deleted')
  finally:
   con.close();fake.stdin.close();fake.wait(timeout=5)
 browser.close();srv.shutdown()
print(json.dumps({'passed':len(results),'sizes':[390,1440],'checks':results},indent=2))
