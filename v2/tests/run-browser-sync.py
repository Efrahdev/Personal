"""Optional real Chromium IndexedDB smoke suite; no external requests."""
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
                print(json.dumps({'browser': browser.version, 'results': results}, indent=2))
                if not results or not all(r['ok'] for r in results):
                    raise SystemExit(1)
            finally:
                browser.close()
    finally:
        server.shutdown()
        worker.join()
