"""Real Chromium tests for IndexedDB sync and the standalone financial UI preview."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import os
import traceback
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(root))) as server:
    worker = Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        with sync_playwright() as p:
            options = {'headless': True}
            if os.environ.get('CHROMIUM_PATH'):
                options['executable_path'] = os.environ['CHROMIUM_PATH']
            browser = p.chromium.launch(**options)
            try:
                page = browser.new_page()
                page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(f'http://127.0.0.1:{server.server_port}/') else route.abort())
                page.goto(f'http://127.0.0.1:{server.server_port}/tests/browser-sync.html')
                page.wait_for_function('Array.isArray(window.testResults)', timeout=15000)
                results = page.evaluate('window.testResults')

                ui_context = browser.new_context(
                    viewport={'width': 1440, 'height': 1000}
                )
                ui_page = ui_context.new_page()
                ui_page.set_default_timeout(4000)
                local_prefix = f'http://127.0.0.1:{server.server_port}/'
                external_requests = []
                page_errors = []
                ui_page.on('pageerror', lambda error: page_errors.append(str(error)))

                def route_ui(route):
                    if route.request.url.startswith(local_prefix):
                        route.continue_()
                    else:
                        external_requests.append(route.request.url)
                        route.abort()

                ui_page.route('**/*', route_ui)
                ui_page.goto(local_prefix + 'dist-site/index.html?preview=1')
                ui_page.locator('.app-shell').wait_for(timeout=10000)
                ui_results = []

                def check_ui(name, action):
                    try:
                        action()
                        ui_results.append({'name': name, 'ok': True})
                    except Exception as error:
                        ui_results.append({'name': name, 'ok': False, 'error': traceback.format_exc(limit=3)})
                        ui_page.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")

                def go(view):
                    nav = ui_page.locator(f'#navbar [data-view="{view}"]')
                    if nav.is_visible():
                        nav.click()
                    else:
                        ui_page.locator('#navbar [data-act="more"]').click()
                        ui_page.locator(f'#finance-more [data-view="{view}"]').click()
                    legacy_id = 'entries' if view == 'transactions' else view
                    ui_page.locator('#v-' + legacy_id).wait_for()

                def overview_check():
                    assert ui_page.locator('#v-overview .ovb').is_visible()
                    assert ui_page.locator('#v-overview .ovw').is_visible()
                    for group in ('spend','net','left','cards','bank'):
                        assert ui_page.locator(f'#v-overview details[data-fold="{group}"]').count() == 1
                    assert ui_page.locator('.fin-env').inner_text() == 'SYNTHETIC PREVIEW'
                    assert ui_page.locator('#navbar [aria-current="page"]').count() == 1
                    for absent in ('notes', 'contacts', 'read', 'reader'):
                        assert ui_page.locator(f'#navbar [data-view="{absent}"]').count() == 0
                    original = ui_page.locator('#cycPick').input_value()
                    assert ui_page.locator('#cycRange').inner_text().count('–') == 1
                    if ui_page.locator('#cycPick option').count() > 1:
                        ui_page.locator('#cycPick').select_option(index=1)
                        assert ui_page.locator('#cycPick').input_value() != original
                        ui_page.locator('#cycPick').select_option(original)
                    eye = ui_page.locator('[data-act="money-eye"]')
                    before = eye.get_attribute('aria-pressed')
                    eye.click()
                    assert eye.get_attribute('aria-pressed') != before
                    eye.click()
                    spend = ui_page.locator('#v-overview details[data-fold="spend"]')
                    if spend.evaluate('d => d.open'):
                        spend.locator('summary').click()
                        ui_page.locator('#v-overview details[data-fold="spend"]:not([open])').wait_for()
                    spend.locator('summary').click()
                    ui_page.locator('#v-overview details[data-fold="spend"][open]').wait_for()
                    ui_page.wait_for_function("localStorage.getItem('personal.finance.presentation.fold.spend') === '1'")
                    go('wealth')
                    go('overview')
                    assert spend.evaluate('d => d.open')

                check_ui('synthetic finance shell preserves cycle selector, private amounts and disclosure state', overview_check)

                def transaction_check():
                    go('transactions')
                    ui_page.locator('#transaction-search').wait_for()
                    assert ui_page.locator('#transaction-list .activity-row').count() >= 5
                    ui_page.locator('#transaction-search').fill('groceries')
                    visible = ui_page.locator('#transaction-list .activity-row')
                    assert visible.count() >= 1 and all('groceries' in text.lower() for text in visible.all_text_contents())
                    ui_page.locator('#transaction-search').fill('fixture-no-match-4e6434')
                    assert 'No matching entries' in ui_page.locator('#transaction-list').inner_text()
                    ui_page.locator('#transaction-search').fill('')
                    ui_page.locator('#transaction-kind').select_option('expense')
                    rows = ui_page.locator('#transaction-list .activity-row')
                    assert rows.count() > 0
                    assert all(r.get_attribute('data-kind') == 'expense' for r in rows.all())
                    assert ui_page.locator('#transaction-account').count() == 1
                    assert ui_page.locator('#transaction-category').count() == 1
                    ui_page.locator('#transaction-sort').select_option('date')
                    assert ui_page.locator('#filtered-income').inner_text() in ('₹0.00','₹0')
                    assert ui_page.locator('#filtered-transfers').inner_text() in ('₹0.00','₹0')
                    go('wealth')
                    go('transactions')
                    assert ui_page.locator('#transaction-kind').input_value() == 'expense'
                    assert ui_page.locator('#transaction-sort').input_value() == 'date'
                    ui_page.locator('#transaction-kind').select_option('')
                    ui_page.locator('#transaction-sort').select_option('added')

                check_ui('entries search and finance filters work on the selected cycle', transaction_check)

                def cards_check():
                    go('cards')
                    body = ui_page.locator('#v-cards').inner_text().lower()
                    assert 'total owed on cards' in body and 'pay next' in body
                    statement = ui_page.locator('#v-cards details.fin-statement').first
                    statement.locator('summary').click()
                    assert 'Pay by' in statement.inner_text()
                    assert 'Paid or credited' in statement.inner_text()

                check_ui('card statements disclose explicit dates, charges and credits', cards_check)

                def wealth_check():
                    go('wealth')
                    summary = ui_page.locator('#v-wealth details[data-fold="wealth-sum"]')
                    summary.locator('summary').click()
                    ui_page.locator('#v-wealth details[data-fold="wealth-sum"][open]').wait_for()
                    ui_page.wait_for_function("document.querySelector('#v-wealth details[data-fold=\"wealth-sum\"]').innerText.toLowerCase().includes('conventional net worth')")
                    assert 'Balance unknown' not in ui_page.locator('#v-wealth').inner_text()

                check_ui('wealth exposes distinct net-worth and liability views', wealth_check)

                def setup_check():
                    go('setup')
                    assert '25th through the 24th' in ui_page.locator('#v-setup').inner_text()
                    assert 'No Apps Script, Google Sheets or IndexedDB connection is active' in ui_page.locator('#v-setup').inner_text()
                    for selector, phrase, field in [
                        ('[data-act="record-balance"][data-id="bank-main"]', 'Record balance', 'observed'),
                        ('[data-act="record-balance"][data-id="card-everyday"]', 'Record card balance', 'statementId'),
                        ('[data-act="manage-card-window"]:not([data-window])', 'Add statement window', 'statementDate'),
                        ('[data-act="manage-card-window"][data-window]', 'Update statement due date', 'dueDate'),
                    ]:
                        ui_page.locator('#v-setup '+selector).first.click()
                        d=ui_page.locator('#finance-setup-dialog')
                        assert d.locator('h2').inner_text() == phrase
                        assert d.locator(f'[name="{field}"]').is_visible()
                        assert not d.locator('button[type="submit"]').is_enabled()
                        if phrase=='Update statement due date':
                            assert d.locator('[name="start"]').count()==0 and d.locator('[name="statementDate"]').count()==0
                        d.locator('[data-act="close-finance-setup"]').click()
                        assert not d.is_visible()

                check_ui('finance setup opens safe preview forms for bank, card and issuer dates', setup_check)

                def read_only_check():
                    go('overview')
                    ui_page.locator('#addTop:visible, .fab:visible').first.click()
                    ui_page.locator('#entry-dialog').wait_for()
                    entry=ui_page.locator('#entry-dialog')
                    entry.locator('input[name="amount"]').fill('1.00')
                    for field in ['categoryAccount','fundingAccount']:
                        choice=entry.locator(f'select[name="{field}"]:visible')
                        choice.select_option(index=1)
                    entry.locator('button[type="submit"]').click()
                    assert 'Read-only prototype: no transaction was saved.' in ui_page.locator('.notice-line').inner_text()
                    assert not ui_page.locator('#entry-dialog').is_visible()
                    go('setup')
                    ui_page.locator('#v-setup [data-act="open-budget"]').click()
                    ui_page.locator('#budget-dialog').wait_for()
                    ui_page.locator('#budget-dialog button[type="submit"]').click()
                    assert 'Read-only prototype: no budget changes were saved.' in ui_page.locator('.notice-line').inner_text()
                    assert not ui_page.locator('#budget-dialog').is_visible()

                check_ui('preview entry and budget forms cannot save or mutate data', read_only_check)

                def mobile_check():
                    for width in [390, 320]:
                        ui_page.set_viewport_size({'width': width, 'height': 820})
                        assert ui_page.locator('#navbar [data-act="more"]').is_visible()
                        for view in ['overview','transactions','cards','wealth','trend','disc','setup']:
                            go(view)
                            assert ui_page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), (view,width)
                    go('overview')

                check_ui('all finance screens are reachable without horizontal overflow at 320/390 pixels', mobile_check)

                def vault_check():
                    link = ui_page.locator('#navbar .vault-link')
                    assert link.get_attribute('data-act') == 'open-vault'
                    vault_page = ui_context.new_page()
                    vault_page.route('**/*', route_ui)
                    vault_page.on('pageerror', lambda error: page_errors.append(str(error)))
                    try:
                        vault_page.goto(local_prefix + 'dist-site/vault.html?preview=1')
                        assert vault_page.locator('#vault-count').inner_text() == '75 records'
                        assert vault_page.locator('.vault-card-tile').count() == 9
                        assert vault_page.locator('#vault-stat-cards').inner_text() == '9'
                        assert vault_page.locator('#vault-stat-banks').inner_text() == '9'
                        assert vault_page.locator('#vault-stat-personal').inner_text() == '57'
                        vault_page.set_viewport_size({'width':1695,'height':876})
                        assert vault_page.locator('.vault-grid').first.evaluate("el => getComputedStyle(el).gridTemplateColumns.split(' ').length") == 2
                        assert vault_page.locator('.vault-sidebar').evaluate('el => Math.round(el.getBoundingClientRect().width)') == 298
                        assert vault_page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
                        vault_page.screenshot(path=str(root / 'dist-site' / 'vault-reference-desktop.png'))
                        vault_page.set_viewport_size({'width':390,'height':844})
                        assert vault_page.locator('.vault-grid').first.evaluate("el => getComputedStyle(el).gridTemplateColumns.split(' ').length") == 1
                        assert vault_page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
                        vault_page.screenshot(path=str(root / 'dist-site' / 'vault-reference-mobile.png'))
                        assert vault_page.locator('.vault-field').count() == 0
                        vault_page.locator('.vault-record button').first.click()
                        assert vault_page.locator('.vault-field').count() >= 9
                        vault_page.locator('#vault-search').fill('Sample savings')
                        assert vault_page.locator('.vault-record').count() == 1
                        assert vault_page.locator('.vault-field').count() == 0
                        fixture = vault_page.evaluate("""async () => {
                            const enc = new TextEncoder();
                            const b64 = bytes => btoa(String.fromCharCode(...bytes));
                            const hash = await crypto.subtle.digest('SHA-256',enc.encode('budget-tracker/open-vault/v1'));
                            const key = await crypto.subtle.importKey('raw',hash,'AES-GCM',false,['encrypt']);
                            const id = 'synthetic-vault-1', iv = crypto.getRandomValues(new Uint8Array(12));
                            const record = {t:'personal',c:['Synthetic item','demo identifier','<b>literal note</b>']};
                            const ciphertext = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},key,enc.encode(JSON.stringify(record))));
                            const meta = 'meta.' + btoa(JSON.stringify({v:2,mode:'open'}));
                            return ['ID,Encrypted data,Saved at','_meta,'+meta+',demo',id+',v1.'+b64(iv)+'.'+b64(ciphertext)+',demo'].join('\u005cn');
                        }""")
                        assert vault_page.locator('#vault-file').count() == 0
                        # HTTP preview does not register the app's HTTPS-only worker.
                        # Playwright's 'block' worker shim throws in the opaque Vault iframe on Chromium 151+.
                        live_context = browser.new_context()
                        live_page = live_context.new_page()
                        calls = []
                        endpoint = 'https://script.google.com/macros/s/synthetic-test/exec'
                        def live_route(route):
                            if route.request.url.startswith(local_prefix):
                                route.continue_()
                                return
                            assert route.request.url == endpoint
                            req = json.loads(route.request.post_data)
                            calls.append(req['action'])
                            assert req['password'] == 'synthetic-test-password'
                            if req['action'] == 'health':
                                reply = {'ok': True, 'schema': 'v2-finance-2', 'environment': 'staging-vault-test', 'configured': True, 'accessMode': 'password-staging'}
                            elif req['action'] == 'snapshot':
                                reply = {'ok': True, 'result': {'status': 'ok', 'basis': {'journalSeq': 0, 'configSeq': 0}, 'accounts': [], 'journal': {'changes': [], 'nextCursor': 0, 'hasMore': False}, 'configuration': {'changes': [], 'nextCursor': 0, 'hasMore': False}}}
                            elif req['action'] == 'vaultRead':
                                reply = {'ok': True, 'result': fixture}
                            else:
                                raise AssertionError(req['action'])
                            route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=json.dumps(reply))
                        try:
                            live_page.route('**/*', live_route)
                            live_page.goto(local_prefix + 'dist-site/vault.html')
                            live_page.wait_for_url('**/index.html?view=vault')
                            live_page.locator('input[name="endpoint"]').fill(endpoint)
                            live_page.locator('input[name="password"]').fill('synthetic-test-password')
                            live_page.locator('[data-form="endpoint"] button[type="submit"]').click()
                            live_frame = live_page.frame_locator('#vault-frame')
                            live_frame.locator('#vault-workspace').wait_for(state='visible')
                            assert live_frame.locator('#vault-count').inner_text() == '1 records'
                            assert live_frame.locator('#vault-passphrase').is_hidden()
                            live_frame.locator('.vault-record button').click()
                            assert '<b>literal note</b>' in live_frame.locator('body').inner_text()
                            assert live_frame.locator('.vault-field dd b').count() == 0
                            live_frame.locator('#vault-lock').click()
                            live_frame.locator('#vault-workspace').wait_for(state='visible')
                            assert calls.count('vaultRead') == 2
                            live_frame.locator('#vault-back').click()
                            live_page.locator('#app').wait_for(state='visible')
                            live_page.locator('#navbar .vault-link').click()
                            live_page.frame_locator('#vault-frame').locator('#vault-workspace').wait_for(state='visible')
                            assert calls.count('vaultRead') == 3
                        finally:
                            live_context.close()
                        ui_page.bring_to_front()
                        original_url = ui_page.url
                        link.click()
                        frame = ui_page.frame_locator('#vault-frame')
                        frame.locator('#vault-workspace').wait_for(state='visible')
                        assert ui_page.locator('#app').is_hidden()
                        assert frame.locator('#vault-count').inner_text() == '75 records'
                        frame.locator('#vault-back').click()
                        ui_page.locator('#app').wait_for(state='visible')
                        assert ui_page.url == original_url

                    finally:
                        vault_page.close()

                check_ui('Vault reads through the existing Budget connection on open and refresh', vault_check)

                def finance_write_path_check():
                    # Local browser + real IndexedDB + intercepted synthetic protocol, never live Sheets.
                    con = browser.new_context()
                    ui = con.new_page()
                    ui.set_default_timeout(4000)
                    revisions = []
                    endpoint = 'https://script.google.com/macros/s/budget-finance-fixture/exec'
                    accounts = [
                        {'id':'bank','kind':'asset','name':'Fixture bank','archived':False,'version':1},
                        {'id':'card','kind':'liability','purpose':'card','name':'Fixture card','archived':False,'version':1},
                        {'id':'equity','kind':'equity','name':'Fixture reconciliation','archived':False,'version':1},
                    ]
                    def route_finance(route):
                        if route.request.url.startswith(local_prefix):
                            route.continue_()
                            return
                        if route.request.url != endpoint:
                            route.abort()
                            return
                        request = json.loads(route.request.post_data)
                        action = request['action']
                        if action == 'health':
                            result = {'schema':'v2-finance-2','environment':'staging-finance-fixture','configured':True,'accessMode':'password-staging'}
                            reply = {'ok':True,**result}
                        elif action == 'snapshot':
                            start = request['configCursor']
                            reply = {'ok':True,'result':{'status':'ok','basis':{'journalSeq':0,'configSeq':len(revisions)},'accounts':accounts,
                                     'journal':{'changes':[],'nextCursor':0,'hasMore':False},
                                     'configuration':{'changes':revisions[start:],'nextCursor':len(revisions),'hasMore':False}}}
                        elif action == 'configCommit':
                            command = request['command']
                            revisions.append({'seq':len(revisions)+1,'version':1,'actor':'owner','hash':'a'*64,
                                              'command':command,'recordedAt':'2026-12-09T09:00:00.000Z','journalBasis':0,'journalSeq':None})
                            reply = {'ok':True,'result':{'status':'committed','operationId':command['operationId'],
                                     'seq':len(revisions),'version':1,'journalSeq':None}}
                        else:
                            reply = {'ok':False,'error':'unexpected-fixture-action'}
                        route.fulfill(status=200,content_type='application/json',headers={'access-control-allow-origin':'*'},body=json.dumps(reply))
                    try:
                        ui.route('**/*',route_finance)
                        ui.goto(local_prefix + 'dist-site/index.html')
                        ui.locator('input[name="endpoint"]').fill(endpoint)
                        ui.locator('input[name="password"]').fill('synthetic-test-password')
                        ui.locator('[data-form="endpoint"] button[type="submit"]').click()
                        ui.locator('#navbar [data-view="setup"]').click()
                        ui.locator('#v-setup [data-act="record-balance"][data-id="bank"]').click()
                        d=ui.locator('#finance-setup-dialog')
                        d.locator('input[name="observed"]').fill('0.00')
                        d.locator('button[type="submit"]').click()
                        ui.locator('#v-setup').get_by_text('Synthetic staging · journal 0 · configuration 1',exact=True).wait_for()
                        obs=revisions[0]['command']['value']
                        assert obs['kind']=='observation' and obs['observation']['observed']==0
                        assert obs['observation']['coveredThroughSeq']==0 and obs['equityAccount']=='equity'
                        ui.locator('#v-setup [data-act="manage-card-window"]:not([data-window])').click()
                        d=ui.locator('#finance-setup-dialog')
                        for name,date in [('start','2026-11-16'),('statementDate','2026-12-15'),('dueDate','2027-01-05')]:
                            d.locator(f'input[name="{name}"]').fill(date)
                        d.locator('button[type="submit"]').click()
                        ui.locator('#v-setup').get_by_text('Synthetic staging · journal 0 · configuration 2',exact=True).wait_for()
                        window=revisions[1]['command']['value']
                        assert window['kind']=='card-window' and window['window']['dueDate']=='2027-01-05'
                        assert ui.locator('#v-setup [data-window="2026-12-15"]').count()==1
                    finally:
                        con.close()

                check_ui('balance and statement forms sync through real IndexedDB and a fake V2 endpoint', finance_write_path_check)

                def file_preview_check():
                    file_url = (root / 'dist-site' / 'index.html').as_uri() + '?preview=1'
                    ui_page.unroute('**/*', route_ui)
                    ui_page.goto(file_url)
                    ui_page.locator('.app-shell').wait_for(timeout=10000)
                    assert ui_page.locator('.fin-env').count() == 1
                    assert 'overview' in ui_page.locator('body').inner_text().lower()

                check_ui('preview opens directly from the extracted HTML file', file_preview_check)
                check_ui('preview makes no external requests', lambda: (
                    None if not external_requests else (_ for _ in ()).throw(AssertionError(str(external_requests)))
                ))
                check_ui('preview has no uncaught browser errors', lambda: (
                    None if not page_errors else (_ for _ in ()).throw(AssertionError(str(page_errors)))
                ))

                def vault_cache_check():
                    cache_context = browser.new_context(service_workers='allow')
                    cache_page = cache_context.new_page()
                    try:
                        cache_page.goto(local_prefix + 'dist-site/index.html?preview=1')
                        cache_page.locator('.app-shell').wait_for()
                        cache_page.evaluate("""async () => {
                            await navigator.serviceWorker.register('./sw.js',{scope:'./'});
                            await navigator.serviceWorker.ready;
                        }""")
                        cache_page.wait_for_function('!!navigator.serviceWorker.controller')
                        cache_page.goto(local_prefix + 'dist-site/vault.html?preview=1')
                        cache_page.locator('#vault-workspace').wait_for(state='visible')
                        # The standalone Back link must return the Budget document, not Vault HTML.
                        cache_page.locator('#vault-back').click()
                        cache_page.locator('#app').wait_for(state='visible')
                        assert cache_page.locator('#vault-app').count() == 0
                        # Verify the two separate offline shell keys after both navigations.
                        assert cache_page.evaluate("""async () => {
                            const key = (await caches.keys()).find(k=>k.startsWith('personal-financial-v2-shell-'));
                            if (!key) return false;
                            const cache = await caches.open(key);
                            const index = await cache.match(new URL('./index.html',location.href));
                            const vault = await cache.match(new URL('./vault.html',location.href));
                            return !!index && !!vault && (await index.text()).includes('id="app"') && (await vault.text()).includes('id="vault-app"');
                        }""")
                        cache_context.set_offline(True)
                        cache_page.goto(local_prefix + 'dist-site/vault.html?preview=1')
                        cache_page.locator('#vault-workspace').wait_for(state='visible')
                        cache_page.goto(local_prefix + 'dist-site/index.html?preview=1')
                        cache_page.locator('.app-shell').wait_for()
                        assert cache_page.locator('#vault-app').count() == 0
                    finally:
                        cache_context.close()

                check_ui('real service worker keeps Budget and Vault routes separate online and offline', vault_cache_check)

                results.extend(ui_results)
                ui_context.close()
                print(json.dumps({'browser': browser.version, 'results': results}, indent=2))
                if not results or not all(r['ok'] for r in results):
                    raise SystemExit(1)
            finally:
                browser.close()
    finally:
        server.shutdown()
        worker.join()
