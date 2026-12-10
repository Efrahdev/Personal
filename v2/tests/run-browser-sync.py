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
                    for text in ['overview', 'budget', 'spent', 'income', 'saved', 'net worth', 'liquid money', 'card bills', 'still to spend']:
                        assert text in body, f'missing overview content: {text}'
                    assert ui_page.locator('.preview-banner').count() == 1
                    assert ui_page.locator('.navbar .nv').count() == 12
                    assert ui_page.locator('.ovb-grid .ovb-c').count() == 6
                    assert ui_page.locator('.ovw').count() == 1
                    assert ui_page.locator('#cycPick').count() == 1
                    ui_page.locator('.ovw-eye').click()
                    assert '₹XXX' not in ui_page.locator('.ovb').inner_text()
                    ui_page.locator('.ovw-eye').click()
                    assert '₹XXX' in ui_page.locator('.ovb').inner_text()
                    assert ui_page.locator('.navbar [aria-current="page"]').count() == 1

                check_ui('standalone synthetic preview opens without a backend', overview_check)

                def transaction_check():
                    ui_page.locator('.navbar [data-view="transactions"]').click()
                    ui_page.locator('#transaction-search').wait_for()
                    assert ui_page.locator('#transaction-list .activity-row').count() >= 5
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

                def entries_order_check():
                    ui_page.locator('#transaction-kind').select_option('')
                    ui_page.locator('#transaction-search').fill('')
                    ui_page.locator('#fSort').select_option('added')
                    added = ui_page.locator('.activity-row').evaluate_all("(rs)=>rs.map(r=>Number(r.dataset.added))")
                    assert len(added)>=5 and added==sorted(added,reverse=True)
                    ui_page.locator('#fSort').select_option('date')
                    dates = ui_page.locator('.activity-row').evaluate_all("(rs)=>rs.map(r=>r.dataset.date)")
                    assert dates==sorted(dates,reverse=True)
                    ui_page.locator('#transaction-search').fill('groceries')
                    assert ui_page.locator('.activity-row:not([hidden])').count()==1
                    ui_page.locator('.navbar [data-view="overview"]').click()
                    ui_page.locator('.navbar [data-view="transactions"]').click()
                    assert ui_page.locator('#fSort').input_value()=='date'
                    assert ui_page.locator('#transaction-search').input_value()=='groceries'
                    assert ui_page.locator('.activity-row:not([hidden])').count()==1
                    assert ui_page.locator('#transaction-count').inner_text()=='1 entry'
                    assert ui_page.locator('#filtered-income').inner_text()=='₹0'
                    assert ui_page.locator('#filtered-transfers').inner_text()=='₹0'
                    ui_page.locator('#transaction-search').fill('no-such-synthetic-entry')
                    assert ui_page.locator('#transaction-empty').is_visible()
                    assert 'Clear the filters' in ui_page.locator('#transaction-empty').inner_text()
                    ui_page.locator('#transaction-search').fill('')

                check_ui('UI-017–019 original entry order, filter retention and empty state', entries_order_check)


                def cards_check():
                    ui_page.locator('.navbar [data-view="cards"]').click()
                    body = ui_page.locator('body').inner_text()
                    assert 'total owed on cards' in body.lower(), 'Card summary missing: '+body[:1200]
                    assert 'Billed outstanding' in body, 'Card bill label missing: '+body[:1200]
                    assert ui_page.locator('.cbh-grid .cbh-k').count() == 4
                    assert ui_page.locator('.ctile').count() >= 1, 'No card tiles'
                    ui_page.locator('.ct-hist summary').first.click()
                    ui_page.locator('.ct-hist[open] .status-pill').first.wait_for(state='visible', timeout=5000)
                    assert ui_page.locator('.status-pill:visible').count() >= 1, 'No visible statement status'

                check_ui('card statements distinguish billed and due status', cards_check)

                def wealth_check():
                    ui_page.locator('.navbar [data-view="wealth"]').click()
                    body = ui_page.locator('body').inner_text().lower()
                    assert 'net worth' in body
                    assert ui_page.locator('.wx-cols .wx-group').count() == 3
                    assert ui_page.locator('.wx-alloc').is_visible()
                    assert 'conventional net worth' in body
                    assert 'liquid money' in body
                    assert 'balance unknown' not in body

                check_ui('wealth view labels both net-worth definitions', wealth_check)

                def setup_check():
                    ui_page.locator('.navbar [data-view="setup"]').click()
                    body = ui_page.locator('body').inner_text()
                    assert ui_page.locator('.stp-rail').is_visible()
                    assert ui_page.locator('.stp-group').count()==3
                    assert 'categories and monthly budgets' in body.lower(), 'Setup category heading missing: '+body[:1000]
                    ui_page.locator('#stp-accts > summary').click()
                    ui_page.locator('#stp-accts[open] > .stp-b').wait_for(state='visible', timeout=5000)
                    assert 'opening balance capture and card-rule editing are not yet available' in ui_page.locator('#stp-accts').inner_text().lower(), 'Accounts disclosure missing'
                    ui_page.locator('#stp-sync > summary').click()
                    ui_page.locator('#stp-sync[open] > .stp-b').wait_for(state='visible', timeout=5000)
                    assert 'synthetic preview' in ui_page.locator('#stp-sync').inner_text().lower(), 'Sync preview disclosure missing'
                    assert 'v2-finance-2' in ui_page.locator('#stp-sync').inner_text().lower(), 'Schema missing from Sync panel'

                check_ui('setup discloses unavailable workflows and preview isolation', setup_check)

                def read_only_check():
                    ui_page.locator('.navbar [data-view="overview"]').click()
                    ui_page.locator('#addTop').click()
                    ui_page.locator('#entry-dialog').wait_for()
                    ui_page.locator('#entry-dialog input[name="amount"]').fill('1.00')
                    ui_page.locator('#entry-dialog [data-chip-select="categoryAccount"]:visible .chipb').first.click()
                    ui_page.locator('#entry-dialog [data-chip-select="fundingAccount"]:visible .chipb').first.click()
                    assert ui_page.locator('#entry-dialog form').evaluate('(form) => form.checkValidity()'), 'Entry form invalid'
                    ui_page.locator('#entry-dialog button[type="submit"]').click()
                    ui_page.locator('.notice-line').filter(has_text='Read-only prototype: no transaction was saved.').wait_for(timeout=5000)
                    assert 'Read-only prototype: no transaction was saved.' in ui_page.locator('.notice-line').inner_text(), 'Transaction result: '+ui_page.locator('.notice-line').inner_text()
                    ui_page.locator('.ovx-spend summary').click()
                    ui_page.locator('.main-content [data-act="open-budget"]').click()
                    ui_page.locator('#budget-dialog').wait_for()
                    ui_page.locator('#budget-dialog button[type="submit"]').click()
                    ui_page.locator('.notice-line').filter(has_text='Read-only prototype: no budget changes were saved.').wait_for(timeout=5000)
                    assert 'Read-only prototype: no budget changes were saved.' in ui_page.locator('.notice-line').inner_text(), 'Budget result: '+ui_page.locator('.notice-line').inner_text()

                check_ui('preview forms cannot save or mutate data', read_only_check)

                def mobile_check():
                    ui_page.set_viewport_size({'width': 390, 'height': 844})
                    assert ui_page.locator('.navbar').is_visible()
                    assert ui_page.locator('.nv-more').is_visible()
                    assert not ui_page.locator('.navbar [data-view="setup"]').is_visible()
                    ui_page.locator('.nv-more').click()
                    assert ui_page.locator('.v2-more [data-view="setup"]').is_visible()
                    ui_page.locator('.v2-more [data-act="more"]').click()
                    assert ui_page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
                    ui_page.set_viewport_size({'width': 320, 'height': 720})
                    assert ui_page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')

                check_ui('mobile navigation and narrow viewport avoid horizontal overflow', mobile_check)

                def vault_check():
                    link = ui_page.locator('.navbar .vault-link')
                    assert link.get_attribute('data-act') == 'open-vault'
                    vault_page = ui_context.new_page()
                    vault_page.route('**/*', route_ui)
                    vault_page.on('pageerror', lambda error: page_errors.append(str(error)))
                    try:
                        vault_page.goto(local_prefix + 'dist-site/vault.html?preview=1')
                        assert vault_page.locator('#vault-count').inner_text() == '3 records'
                        assert vault_page.locator('.vault-field').count() == 0
                        vault_page.locator('.vault-record button').first.click()
                        assert vault_page.locator('.vault-field').count() >= 9
                        vault_page.locator('#vault-search').fill('Sample savings')
                        assert vault_page.locator('.vault-record').count() == 1
                        assert vault_page.locator('.vault-field').count() == 0
                        vault_page.goto(local_prefix + 'dist-site/vault.html')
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
                        before = vault_page.evaluate('JSON.stringify([Object.keys(localStorage),Object.keys(sessionStorage)])')
                        vault_page.locator('#vault-file').set_input_files({'name':'vault.csv','mimeType':'text/csv','buffer':fixture.encode()})
                        vault_page.locator('#vault-workspace').wait_for(state='visible')
                        assert vault_page.locator('#vault-count').inner_text() == '1 records'
                        assert 'literal note' not in vault_page.locator('body').inner_text()
                        vault_page.locator('.vault-record button').click()
                        assert '<b>literal note</b>' in vault_page.locator('body').inner_text()
                        assert vault_page.locator('.vault-field dd b').count() == 0
                        vault_page.locator('#vault-lock').click()
                        assert vault_page.locator('#vault-workspace').is_hidden()
                        assert vault_page.locator('.vault-record').count() == 0
                        assert vault_page.evaluate('JSON.stringify([Object.keys(localStorage),Object.keys(sessionStorage)])') == before
                        # Reopen without reselecting the CSV after a manual lock.
                        vault_page.locator('#vault-reopen').click()
                        vault_page.locator('#vault-workspace').wait_for(state='visible')
                        assert vault_page.locator('#vault-count').inner_text() == '1 records'
                        # Actual Budget navigation, in the same tab, with an imported legacy fixture.
                        # Preview host loads the real viewer only for the synthetic import test.
                        ui_page.bring_to_front()
                        original_url = ui_page.url
                        link.click()
                        frame = ui_page.frame_locator('#vault-frame')
                        frame.locator('#vault-workspace').wait_for(state='visible')
                        assert ui_page.locator('#app').is_hidden()
                        ui_page.locator('#vault-frame').evaluate("(el) => {el.src='./vault.html'}")
                        frame.locator('#vault-file').wait_for(state='visible')
                        frame.locator('#vault-file').set_input_files({'name':'vault.csv','mimeType':'text/csv','buffer':fixture.encode()})
                        frame.locator('#vault-workspace').wait_for(state='visible')
                        assert frame.locator('#vault-count').inner_text() == '1 records'
                        frame.locator('.vault-record button').click()
                        assert '<b>literal note</b>' in frame.locator('body').inner_text()
                        for _ in range(3):
                            frame.locator('#vault-back').click()
                            ui_page.locator('#app').wait_for(state='visible')
                            assert ui_page.url == original_url
                            assert ui_page.locator('#vault-frame').is_hidden()
                            assert frame.locator('.vault-field').count() == 0
                            link.click()
                            frame.locator('#vault-workspace').wait_for(state='visible')
                            assert frame.locator('#vault-count').inner_text() == '1 records'
                            assert frame.locator('#vault-file').is_hidden()
                            assert ui_page.url == original_url
                        frame.locator('#vault-back').click()
                        ui_page.locator('#app').wait_for(state='visible')

                    finally:
                        vault_page.close()

                check_ui('Vault import survives three Budget navigation round trips without reimport or storage', vault_check)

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
                            const cache = await caches.open('personal-financial-v2-shell-v8');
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

                def vault_file_reference_check():
                    # Actual Chromium structured-clone of a file handle, independent of the native chooser.
                    # OPFS holds only a synthetic fixture in this disposable test context.
                    page = ui_context.new_page()
                    try:
                        page.goto(local_prefix + 'tests/browser-sync.html')
                        page.wait_for_function('Array.isArray(window.testResults)')
                        result = page.evaluate("""async () => {
                            const m = await import('/dist-browser/browser/vault-file-reference.js');
                            const root = await navigator.storage.getDirectory();
                            const handle = await root.getFileHandle('synthetic-vault.csv',{create:true});
                            const stream = await handle.createWritable();
                            await stream.write('synthetic only');await stream.close();
                            await m.rememberVaultFile(handle);
                            const restored = await m.savedVaultFile();
                            return !!restored && await restored.isSameEntry(handle);
                        }""")
                        assert result, 'Browser could not persist the synthetic file reference'
                        page.reload()
                        result = page.evaluate("""async () => {
                            const m = await import('/dist-browser/browser/vault-file-reference.js');
                            const restored = await m.savedVaultFile();
                            const file = restored && await restored.getFile();
                            const correct = !!file && await file.text()==='synthetic only';
                            await m.forgetVaultFile();
                            return correct && (await m.savedVaultFile())===null;
                        }""")
                        assert result, 'File reference failed to survive reload or Forget'
                    finally:
                        page.close()

                check_ui('Chromium restores a durable file handle after reload and forget removes it', vault_file_reference_check)

                def linked_vault_refresh_check():
                    # No real endpoint, credentials or workbook: route every request to a synthetic fixture.
                    context = browser.new_context(service_workers='block')
                    page = context.new_page()
                    endpoint = 'https://script.google.com/macros/s/synthetic-vault-test/exec'
                    try:
                        page.goto(local_prefix + 'dist-site/index.html')
                        fixture = page.evaluate("""async () => {
                            const {createPreviewModel} = await import('/dist-browser/browser/preview-data.js');
                            const now = new Date();
                            const date = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
                            const model = createPreviewModel(date);
                            const enc = new TextEncoder(), b64 = bytes => btoa(String.fromCharCode(...bytes));
                            const hash = await crypto.subtle.digest('SHA-256',enc.encode('budget-tracker/open-vault/v1'));
                            const key = await crypto.subtle.importKey('raw',hash,'AES-GCM',false,['encrypt']);
                            const id='synthetic-linked-item',iv=crypto.getRandomValues(new Uint8Array(12));
                            const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},key,enc.encode(JSON.stringify({t:'personal',c:['Synthetic linked item','test','fixture']}))));
                            const csv=['ID,Encrypted data,Saved at','_meta,meta.'+btoa(JSON.stringify({v:2,mode:'open'}))+',demo',id+',v1.'+b64(iv)+'.'+b64(ct)+',demo'].join(String.fromCharCode(10));
                            const root=await navigator.storage.getDirectory(),handle=await root.getFileHandle('synthetic-linked-vault.csv',{create:true}),stream=await handle.createWritable();
                            await stream.write(csv);await stream.close();
                            return {cut:model.cut,accounts:[...model.accounts.values()],journal:model.journal,configuration:model.configuration};
                        }""")
                        def mock_route(route):
                            if route.request.url.startswith(local_prefix):
                                route.continue_()
                                return
                            if route.request.url != endpoint:
                                route.abort()
                                return
                            data=json.loads(route.request.post_data or '{}')
                            if data.get('password') != 'x':
                                body={'ok':False,'error':'incorrect-password'}
                            elif data.get('action')=='health':
                                body={'ok':True,'schema':'v2-finance-2','environment':'staging-vault-link-test','configured':True,'accessMode':'password-staging'}
                            elif data.get('action')=='snapshot':
                                j,c=data['journalCursor'],data['configCursor']
                                body={'ok':True,'result':{'status':'ok','basis':fixture['cut'],'accounts':fixture['accounts'],'journal':{'changes':fixture['journal'][j:],'nextCursor':fixture['cut']['journalSeq'],'hasMore':False},'configuration':{'changes':fixture['configuration'][c:],'nextCursor':fixture['cut']['configSeq'],'hasMore':False}}}
                            else:
                                body={'ok':False,'error':'unexpected-test-route'}
                            route.fulfill(status=200,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(body))
                        page.route('**/*',mock_route)
                        # Native chooser is the only mocked browser feature. The handle, IDB,
                        # file read, parent/iframe messages and decrypt path are genuine.
                        page.add_init_script("""window.showOpenFilePicker = async () => {
                            const root=await navigator.storage.getDirectory();
                            return [await root.getFileHandle('synthetic-linked-vault.csv')];
                        };""")
                        page.reload()
                        def unlock_app():
                            field=page.locator('input[name="endpoint"]')
                            if not field.is_visible():
                                page.locator('details summary').click()
                            field.fill(endpoint)
                            page.locator('input[name="password"]').fill('x')
                            page.locator('form[data-form="endpoint"] button[type="submit"]').click()
                            page.locator('.app-shell').wait_for(timeout=15000)
                        unlock_app()
                        page.locator('.navbar .vault-link').click()
                        page.locator('[data-vault-status]').filter(has_text='Link your existing CSV once').wait_for(timeout=5000)
                        page.locator('[data-vault-link]').click()
                        frame=page.frame_locator('#vault-frame')
                        frame.locator('#vault-workspace').wait_for(state='visible',timeout=10000)
                        assert frame.locator('#vault-count').inner_text()=='1 records'
                        page.locator('[data-vault-status]').filter(has_text='Vault file linked').wait_for(timeout=5000)
                        page.reload()
                        unlock_app()
                        page.locator('.navbar .vault-link').click()
                        frame=page.frame_locator('#vault-frame')
                        frame.locator('#vault-workspace').wait_for(state='visible',timeout=10000)
                        assert frame.locator('#vault-count').inner_text()=='1 records'
                        assert frame.locator('#vault-file').is_hidden()
                        assert 'Synthetic linked item' in frame.locator('#vault-groups').inner_text()
                        page.locator('[data-vault-forget]').click()
                        frame.locator('#vault-import').wait_for(state='visible')
                        assert frame.locator('.vault-record').count()==0
                    finally:
                        context.close()

                check_ui('linked Vault restores after full app reload and password unlock (synthetic endpoint)', linked_vault_refresh_check)

                def closed_dialog_check():
                    ui_page.goto(local_prefix + 'dist-site/index.html?preview=1')
                    ui_page.locator('.app-shell').wait_for()
                    assert ui_page.locator('#entry-dialog').is_hidden(), 'Closed entry editor must not appear'
                    assert ui_page.locator('#budget-dialog').is_hidden(), 'Closed budget editor must not appear'
                    add = ui_page.locator('#addTop')
                    if not add.is_visible():
                        add = ui_page.locator('.fab[data-act="add"]')
                    add.click()
                    assert ui_page.locator('#entry-dialog').is_visible()
                    ui_page.locator('#entry-dialog [data-act="close-entry"]').first.click()
                    assert ui_page.locator('#entry-dialog').is_hidden(), 'Closed entry editor must disappear'

                check_ui('V1 styling never reveals closed V2 native dialogs', closed_dialog_check)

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
