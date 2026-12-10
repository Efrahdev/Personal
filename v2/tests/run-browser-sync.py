"""Real Chromium tests for IndexedDB sync and the standalone financial UI preview."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import os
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
                    viewport={'width': 1440, 'height': 1000},
                    service_workers='block'
                )
                ui_page = ui_context.new_page()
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
                        ui_results.append({'name': name, 'ok': False, 'error': str(error)})

                def overview_check():
                    body = ui_page.locator('body').inner_text().lower()
                    for text in ['overview', 'available liquid money', 'owner-defined net worth',
                                 'conventional net worth', 'income', 'expenditure', 'still to spend',
                                 'budget remaining', 'billed outstanding']:
                        assert text in body, f'missing overview content: {text}'
                    assert ui_page.locator('.preview-banner').count() == 1
                    assert ui_page.locator('.sidebar [data-view]').count() == 5
                    assert ui_page.locator('.sidebar [aria-current="page"]').count() == 1

                check_ui('standalone synthetic preview opens without a backend', overview_check)

                def transaction_check():
                    ui_page.locator('.sidebar [data-view="transactions"]').click()
                    ui_page.locator('#transaction-search').wait_for()
                    assert ui_page.locator('#transaction-list .activity-row').count() >= 10
                    ui_page.locator('#transaction-search').fill('groceries')
                    visible = ui_page.locator('#transaction-list .activity-row:not([hidden])')
                    assert visible.count() == 1
                    assert 'Groceries' in visible.first.inner_text()
                    ui_page.locator('#transaction-search').fill('')
                    ui_page.locator('#transaction-kind').select_option('expense')
                    rows = ui_page.locator('#transaction-list .activity-row:not([hidden])')
                    assert rows.count() > 0
                    for i in range(rows.count()):
                        assert rows.nth(i).get_attribute('data-kind') == 'expense'

                check_ui('transaction search and type filters work', transaction_check)

                def cards_check():
                    ui_page.locator('.sidebar [data-view="cards"]').click()
                    body = ui_page.locator('body').inner_text()
                    assert 'Net card debt' in body
                    assert 'Billed outstanding' in body
                    assert ui_page.locator('.status-pill').count() >= 2

                check_ui('card statements distinguish billed and due status', cards_check)

                def wealth_check():
                    ui_page.locator('.sidebar [data-view="wealth"]').click()
                    body = ui_page.locator('body').inner_text().lower()
                    assert 'owner-defined net worth' in body
                    assert 'conventional net worth' in body
                    assert 'available liquid' in body
                    assert 'balance unknown' not in body

                check_ui('wealth view labels both net-worth definitions', wealth_check)

                def setup_check():
                    ui_page.locator('.sidebar [data-view="setup"]').click()
                    body = ui_page.locator('body').inner_text()
                    assert 'Financial foundations' in body
                    assert 'Opening-balance capture and reconciliation are not yet available' in body
                    assert 'Card-rule editing is not yet available' in body
                    assert 'No Apps Script, Google Sheets or IndexedDB connection is active' in body

                check_ui('setup discloses unavailable workflows and preview isolation', setup_check)

                def read_only_check():
                    ui_page.locator('.sidebar [data-view="overview"]').click()
                    ui_page.locator('.main-content [data-act="add"]').click()
                    ui_page.locator('#entry-dialog').wait_for()
                    ui_page.locator('#entry-dialog input[name="amount"]').fill('1.00')
                    ui_page.locator('#entry-dialog button[type="submit"]').click()
                    assert 'Read-only prototype: no transaction was saved.' in ui_page.locator('.notice-line').inner_text()
                    ui_page.locator('.main-content [data-act="open-budget"]').click()
                    ui_page.locator('#budget-dialog').wait_for()
                    ui_page.locator('#budget-dialog button[type="submit"]').click()
                    assert 'Read-only prototype: no budget changes were saved.' in ui_page.locator('.notice-line').inner_text()

                check_ui('preview forms cannot save or mutate data', read_only_check)

                def mobile_check():
                    ui_page.set_viewport_size({'width': 390, 'height': 844})
                    assert ui_page.locator('.mobile-nav').is_visible()
                    assert not ui_page.locator('.sidebar').is_visible()
                    assert ui_page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
                    ui_page.set_viewport_size({'width': 320, 'height': 720})
                    assert ui_page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')

                check_ui('mobile navigation and narrow viewport avoid horizontal overflow', mobile_check)

                def vault_check():
                    link = ui_page.locator('.mobile-nav .vault-link')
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
                        live_context = browser.new_context(service_workers='block')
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
                            live_page.locator('.sidebar .vault-link').click()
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

                def file_preview_check():
                    file_url = (root / 'dist-site' / 'index.html').as_uri() + '?preview=1'
                    ui_page.unroute('**/*', route_ui)
                    ui_page.goto(file_url)
                    ui_page.locator('.app-shell').wait_for(timeout=10000)
                    assert ui_page.locator('.preview-banner').count() == 1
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
                            const cache = await caches.open('personal-financial-v2-shell-v10');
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
