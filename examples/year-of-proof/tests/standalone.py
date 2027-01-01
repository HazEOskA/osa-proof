import json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]; E=ROOT/'evidence'; URL=(ROOT/'standalone.html').as_uri()
bundle=json.loads((ROOT/'data/archive.json').read_text())
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    errors=[]; externals=[]
    ctx=browser.new_context(viewport={'width':1440,'height':1000},accept_downloads=True);page=ctx.new_page()
    page.on('pageerror',lambda e: errors.append(str(e)));page.on('request',lambda r:externals.append(r.url) if r.url.startswith('http') else None)
    page.goto(URL,timeout=10000);expect(page.locator('#integrity')).to_have_text('INTEGRITY PASS');expect(page.locator('.record')).to_have_count(17);expect(page.locator('#merged-count')).to_have_text('14');expect(page.locator('#record-result')).to_contain_text('PASS');assert not externals,externals
    page.screenshot(path=str(E/'desktop.png'),animations='disabled'); print('DESKTOP initial archive, metrics, no background network PASS',flush=True)
    page.locator('#search').fill('nsjail');expect(page.locator('.record')).to_have_count(1);page.locator('.record').click();expect(page.locator('#inspect-title')).to_contain_text('fail closed');expect(page.locator('#record-result')).to_contain_text('PASS');assert 'google/nsjail/pull/334' in page.locator('#inspect-meta a').first.get_attribute('href');print('SEARCH source selection PASS',flush=True)
    page.locator('#reset').click();page.locator('#category').select_option('Simulation');expect(page.locator('.record')).to_have_count(2);page.locator('#month').select_option('05');expect(page.locator('.record')).to_have_count(0);page.locator('#reset').click();expect(page.locator('.record')).to_have_count(17);print('FILTER intersection and reset PASS',flush=True)
    page.locator('[data-id="nsjail-334"]').click();page.locator('#tamper-panel summary').click();page.locator('#tamper-title').fill('Changed after sealing');page.locator('#tamper-check').click();expect(page.locator('#tamper-result')).to_contain_text('FAIL');page.locator('#inspector').screenshot(path=str(E/'tamper-inspector.png'),animations='disabled');page.locator('#tamper-reset').click();page.locator('#tamper-check').click();expect(page.locator('#tamper-result')).to_contain_text('PASS');print('TAMPER detection and reset PASS',flush=True)
    with page.expect_download() as download: page.locator('#download').click()
    assert json.loads(Path(download.value.path()).read_text())==bundle
    with page.expect_download() as download: page.locator('#export-record').click()
    proof=json.loads(Path(download.value.path()).read_text());assert proof['record']['id']=='nsjail-334';assert proof['proof']['merkle_root']==bundle['manifest']['merkle_root'];print('DOWNLOAD archive and selected proof PASS',flush=True)
    page.locator('#signature').fill('bad');page.locator('#verify-anchor').click();expect(page.locator('#anchor-result')).to_contain_text('Invalid transaction signature');assert not externals,externals
    assert not errors,errors;print('DESKTOP no JS page errors, invalid signature no network PASS',flush=True)
    for w,h,name in [(390,844,'mobile'),(768,1024,'tablet'),(320,720,'narrow-mobile')]:
        c=browser.new_context(viewport={'width':w,'height':h},device_scale_factor=1,is_mobile=w<600,has_touch=w<600);pg=c.new_page();pg.goto(URL);expect(pg.locator('#integrity')).to_have_text('INTEGRITY PASS');assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth+1');pg.screenshot(path=str(E/(name+'.png')),animations='disabled');pg.locator('#search').fill('Ghost Memory Lab');expect(pg.locator('.record')).to_have_count(1);pg.locator('.record').click();expect(pg.locator('#record-result')).to_contain_text('PASS');assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth+1');c.close();print(f'{name.upper()} {w}x{h} no horizontal overflow + interaction PASS',flush=True)
    ctx.close();browser.close()
print('STANDALONE BROWSER RESULT PASS',flush=True)
