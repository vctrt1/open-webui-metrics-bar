"""Optional native IndexedDB smoke test with a local Playwright installation."""
import os, threading
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

folder=Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(folder))) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as runtime:
            browser=runtime.chromium.launch(executable_path=os.getenv('CHROME_BIN') or None)
            try:
                page=browser.new_page()
                page.goto(f'http://127.0.0.1:{server.server_port}/tests/browser.html')
                page.wait_for_selector('output:text-matches("^(PASS|FAIL)")',timeout=45000)
                result=page.locator('output').inner_text()
                if not result.startswith('PASS'):
                    raise RuntimeError(page.locator('#reason').inner_text())
                print(result)
            finally:
                browser.close()
    finally:
        server.shutdown()
