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
