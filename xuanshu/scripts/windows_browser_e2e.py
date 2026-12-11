#!/usr/bin/env python3
"""Smoke real browser-to-HTTP requests without a FastAPI in-process bridge."""
import argparse
import calendar
import os
import socket
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import ProxyHandler, build_opener

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def open_tool(page, group, tool):
    """Open a tool as a person would: from its group at the top of the page, from 全部功能 once scrolled down."""
    if page.locator('#group-' + group).is_visible():
        page.locator('#group-' + group).click()
        page.locator(f'[data-tab="{tool}"]').click()
    else:
        page.locator('#tool-all').click()
        page.locator(f'#tool-sheet .sheet-tool[data-tool="{tool}"]').click()
    assert page.locator(f'[data-tab="{tool}"]').get_attribute('aria-selected') == 'true'


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--chromium', type=Path, required=True)
    args = p.parse_args()
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    url = f'http://127.0.0.1:{port}'
    env = os.environ.copy()
    for name in ('MCP_BEARER_TOKEN', 'DEPLOYMENT_MODE', 'ASTRO_ALLOWED_HOSTS', 'MCP_ALLOWED_ORIGINS'):
        env.pop(name, None)
    server = subprocess.Popen(
        [sys.executable, '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1',
         '--port', str(port), '--log-level', 'warning'],
        cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        opener = build_opener(ProxyHandler({}))
        for _ in range(100):
            if server.poll() is not None:
                raise RuntimeError('Uvicorn quit before ready')
            try:
                with opener.open(url + '/health', timeout=2) as r:
                    if r.status == 200:
                        break
            except OSError:
                time.sleep(.1)
        else:
            raise RuntimeError('Uvicorn did not become ready')
        errors, responses = [], []
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=str(args.chromium), headless=True)
            try:
                desktop = browser.new_page(viewport={'width': 1440, 'height': 900})
                desktop.on('pageerror', lambda e: errors.append(str(e)))
                desktop.on('requestfailed', lambda r: errors.append(r.url))
                desktop.on('response', lambda r: responses.append((r.status, r.url))
                           if '/api/' in r.url else None)
                desktop.goto(url + '/', wait_until='networkidle')
                assert desktop.locator('.tab').count() == 29
                # The strip shows the tools of one group at a time; the group of the open tool is pressed.
                assert desktop.locator('.tab:visible').count() < 29
                assert desktop.locator('.tool-group[aria-pressed="true"]').count() == 1
                # Ctrl+K opens the palette: synonyms find a tool and Enter opens it, with its group.
                desktop.keyboard.press('Control+k')
                assert desktop.locator('#tool-search').evaluate('(el) => document.activeElement === el')
                desktop.locator('#tool-search').fill('MCP')
                desktop.locator('#tool-palette .palette-opt').first.wait_for()
                desktop.keyboard.press('Enter')
                assert desktop.locator('[data-tab="integration"]').get_attribute('aria-selected') == 'true'
                assert desktop.locator('#group-report').get_attribute('aria-pressed') == 'true'
                assert desktop.evaluate('location.hash') == '#tool=integration'
                # Let the page finish its own requests first: a reload would cut them off.
                desktop.get_by_text('工具数与 /api/capabilities 的计数', exact=False).first.wait_for(state='attached', timeout=30000)
                desktop.reload(wait_until='networkidle')
                assert desktop.locator('[data-tab="integration"]').get_attribute('aria-selected') == 'true'
                # A group's button shows its tools; Home and End go to the first and last tool of the group.
                desktop.locator('#group-chat').click()
                desktop.locator('[data-tab="consult"]').click()
                desktop.locator('[data-tab="consult"]').focus()
                desktop.keyboard.press('Home')
                assert desktop.locator('[data-tab="chat"]').get_attribute('aria-selected') == 'true'
                desktop.keyboard.press('End')
                assert desktop.locator('[data-tab="consult"]').get_attribute('aria-selected') == 'true'
                # Escape closes the palette and clears what was typed.
                desktop.keyboard.press('Control+k')
                desktop.locator('#tool-search').fill('四化')
                desktop.locator('#tool-palette .palette-opt').first.wait_for()
                desktop.locator('#tool-search').press('Escape')
                assert desktop.locator('#palette-dialog[open]').count() == 0
                assert desktop.locator('#tool-search').input_value() == ''
                desktop.get_by_role('button',name='年度事业',exact=True).click()
                assert '事业' in desktop.locator('#consult-question').input_value()
                # Asked automatically, a question that needs the birth data says so in a card after the run.
                desktop.locator('#consult-intent').select_option('auto')
                desktop.locator('#consult-question').fill('2027年职业选择')
                desktop.locator('#consult-run').click()
                desktop.get_by_text('需要补充', exact=False).first.wait_for()
                desktop.locator('#consult-use-birth').check()
                desktop.locator('#consult-run').click()
                desktop.get_by_text('annual_transformations', exact=False).first.wait_for()
                # The result, starting below the fold, is scrolled into view: let the scroll come to rest.
                desktop.wait_for_timeout(300)
                desktop.evaluate('''() => new Promise(done => {let y = -1, still = 0;
                  const tick = () => {if (scrollY === y) still++; else still = 0; y = scrollY; if (still > 5) done(); else requestAnimationFrame(tick);}; tick();})''')
                assert desktop.locator('#consult-copy-markdown').is_visible()
                desktop.context.grant_permissions(['clipboard-read','clipboard-write'], origin=url)
                desktop.locator('#consult-copy-markdown').click()
                desktop.locator('#consult-copy-markdown', has_text='已复制报告').wait_for(timeout=5000)
                assert len(desktop.evaluate('navigator.clipboard.readText()')) > 80
                open_tool(desktop, 'chart', 'bazi')
                desktop.locator('#run-btn').click()
                desktop.locator('.pillar-stem').first.wait_for()
                assert desktop.locator('.pillar-stem').count() == 4
                assert desktop.locator('#stale-birth-warning').is_hidden()
                original_date=desktop.locator('#birth_datetime').input_value()
                desktop.locator('#birth_datetime').fill('2000-08-16T04:01')
                assert desktop.locator('#stale-birth-warning').is_visible()
                assert desktop.locator('#download-json').is_disabled()
                desktop.locator('#birth_datetime').fill(original_date)
                assert desktop.locator('#stale-birth-warning').is_hidden()
                assert desktop.locator('#download-json').is_enabled()
                # Opened on "now", the Qimen page casts this moment's chart by itself.
                desktop.locator('[data-tab="qimen"]').click()
                desktop.locator('.qimen-cell').first.wait_for()
                assert desktop.locator('.qimen-cell').count() == 9
                desktop.locator('[data-tab="professional"]').click()
                desktop.locator('#gender').select_option('female')
                desktop.locator('#professional-run').click()
                desktop.wait_for_function(
                    "() => document.querySelector('#result')?.textContent.includes('iztro-py')",
                    timeout=30000)
                open_tool(desktop, 'timing', 'calendar')
                desktop.locator('#calendar-grid').wait_for(timeout=30000)
                year = int(desktop.locator('#calendar-year').input_value())
                month = int(desktop.locator('#calendar-month').input_value())
                assert desktop.locator('#calendar-grid .cal-day').count() == calendar.monthrange(year, month)[1]
                open_tool(desktop, 'report', 'integration')
                assert desktop.locator('#integration-copy').is_visible()
                assert any('mcpServers' in v for v in desktop.locator('#result pre').all_text_contents())
                mobile = browser.new_page(viewport={'width': 390, 'height': 844},
                                          is_mobile=True, has_touch=True)
                mobile.on('pageerror', lambda e: errors.append(str(e)))
                mobile.goto(url + '/#tool=consult', wait_until='networkidle')
                assert mobile.locator('#consult-question').is_visible()
                # On a phone the strip leads with the button that lists every tool; the search is a button in the bar.
                assert mobile.locator('#tool-all').is_visible() and mobile.locator('#tool-search-open').is_visible()
                assert mobile.locator('.consult-shortcuts button').count() == 5
                # Qimen is usable without first generating the natal chart.
                # Its own result must also be marked stale if birth inputs change.
                standalone=browser.new_page(viewport={'width':1024,'height':768})
                standalone.on('pageerror', lambda e: errors.append(str(e)))
                standalone.goto(url + '/#tool=qimen', wait_until='networkidle')
                assert standalone.locator('[data-tab="qimen"]').get_attribute('aria-selected') == 'true'
                standalone.locator('.qimen-cell').first.wait_for()
                assert standalone.locator('#stale-birth-warning').is_hidden()
                # Cast for this moment, the chart does not depend on the birth data; cast from the birth moment, it does.
                standalone.locator('#birth_datetime').fill('2000-08-16T04:01')
                assert standalone.locator('#stale-birth-warning').is_hidden()
                standalone.locator('#qimen-moment').select_option('birth')
                standalone.locator('#qimen-run').click()
                standalone.locator('.qimen-cell').first.wait_for()
                assert standalone.locator('#stale-birth-warning').is_hidden()
                standalone.locator('#birth_datetime').fill('2000-08-16T04:02')
                assert standalone.locator('#stale-birth-warning').is_visible()
                standalone.locator('#birth_datetime').fill('2000-08-16T04:01')
                assert standalone.locator('#stale-birth-warning').is_hidden()
            finally:
                browser.close()
        assert not errors, errors
        assert len(responses) >= 6, responses
        assert all(code == 200 for code, _ in responses), responses
        print(f'PASS: real Chrome-to-Uvicorn HTTP, {len(responses)} API requests, desktop/mobile')
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait(timeout=5)


if __name__ == '__main__':
    main()
