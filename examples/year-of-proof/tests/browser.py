import json, os, subprocess, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
E=ROOT/'evidence'; E.mkdir(exist_ok=True)
PORT='4173'; URL='http://127.0.0.1:'+PORT
server_log=open(E/'server.log','w')
server=subprocess.Popen(['node','server.mjs'],cwd=ROOT,env={**os.environ,'PORT':PORT},stdout=server_log,stderr=subprocess.STDOUT)
def check_http(path,method,status):
    try:
        with urllib.request.urlopen(urllib.request.Request(URL+path,method=method),timeout=3) as r:
            assert r.status==status,(path,r.status,status)
            if status==200: assert r.headers.get('X-Content-Type-Options')=='nosniff'
    except urllib.error.HTTPError as e: assert e.code==status,(path,e.code,status)
    print('HTTP',method,path,status,'PASS',flush=True)
try:
    for i in range(50):
        try: urllib.request.urlopen(URL,timeout=.3).close();break
        except Exception: time.sleep(.1)
    else: raise RuntimeError('server did not start')
    check_http('/','GET',200);check_http('/data/archive.json','GET',200);check_http('/','HEAD',200);check_http('/package.json','GET',404);check_http('/evidence/server.log','GET',404);check_http('/','POST',405)
    bundle=json.loads((ROOT/'data/archive.json').read_text())
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        errors=[]; externals=[]
        desktop=browser.new_context(viewport={'width':1440,'height':1000},device_scale_factor=1,accept_downloads=True)
        page=desktop.new_page();page.on('pageerror',lambda e: errors.append(str(e)));page.on('request',lambda r: externals.append(r.url) if not r.url.startswith(URL) and not r.url.startswith('blob:') else None)
        page.goto(URL);expect(page.locator('#integrity')).to_have_text('INTEGRITY PASS');expect(page.locator('.record')).to_have_count(17);expect(page.locator('#merged-count')).to_have_text('14');expect(page.locator('#record-result')).to_contain_text('PASS');assert not externals,externals
        page.screenshot(path=str(E/'desktop.png'),animations='disabled'); print('DESKTOP initial archive, metrics, no background network PASS',flush=True)
        page.locator('#search').fill('nsjail');expect(page.locator('.record')).to_have_count(1);page.locator('.record').click();expect(page.locator('#inspect-title')).to_contain_text('fail closed');expect(page.locator('#record-result')).to_contain_text('PASS');assert 'google/nsjail/pull/334' in page.locator('#inspect-meta a').first.get_attribute('href');print('SEARCH source selection PASS',flush=True)
        page.locator('#reset').click();page.locator('#category').select_option('Simulation');expect(page.locator('.record')).to_have_count(2);page.locator('#month').select_option('05');expect(page.locator('.record')).to_have_count(0);expect(page.locator('.empty')).to_contain_text('No records');page.locator('#reset').click();expect(page.locator('.record')).to_have_count(17);print('FILTER intersection and reset PASS',flush=True)
        page.locator('[data-id="nsjail-334"]').click();page.locator('#tamper-panel summary').click();page.locator('#tamper-title').fill('Changed after sealing');page.locator('#tamper-check').click();expect(page.locator('#tamper-result')).to_contain_text('FAIL');page.locator('#inspector').scroll_into_view_if_needed();page.locator('#inspector').screenshot(path=str(E/'tamper-inspector.png'),animations='disabled');page.locator('#tamper-reset').click();page.locator('#tamper-check').click();expect(page.locator('#tamper-result')).to_contain_text('PASS');expect(page.locator('#integrity')).to_have_text('INTEGRITY PASS');print('TAMPER detection and reset PASS',flush=True)
        with page.expect_download() as download: page.locator('#download').click()
        downloaded=json.loads(Path(download.value.path()).read_text());assert downloaded==bundle
        with page.expect_download() as download: page.locator('#export-record').click()
        proof=json.loads(Path(download.value.path()).read_text());assert proof['record']['id']=='nsjail-334';assert proof['proof']['merkle_root']==bundle['manifest']['merkle_root'];print('DOWNLOAD archive and selected proof PASS',flush=True)
        page.locator('#signature').fill('bad');page.locator('#verify-anchor').click();expect(page.locator('#anchor-result')).to_contain_text('Invalid transaction signature');assert not externals,externals
        # RPC responses here are synthetic fixtures, never a live Solana test.
        signature='1'*64; signer='1'*32; requests=[]
        def fixture(route):
            req=route.request.post_data_json;requests.append(req['method']);assert req['method'] in ('getGenesisHash','getTransaction')
            result='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG' if req['method']=='getGenesisHash' else {'slot':321,'meta':{'err':None},'transaction':{'signatures':[signature],'message':{'accountKeys':[{'pubkey':signer,'signer':True}],'instructions':[{'programId':'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr','parsed':'OSA:YEAR_OF_PROOF:v1:2026:'+bundle['archive_digest']}]}}}
            route.fulfill(status=200,headers={'Access-Control-Allow-Origin':URL},json={'jsonrpc':'2.0','id':1,'result':result})
        page.route('https://api.devnet.solana.com/',fixture);page.locator('#signature').fill(signature);page.locator('#signer').fill(signer);page.locator('#verify-anchor').click();expect(page.locator('#anchor-result')).to_contain_text('MATCHED_PINNED_SIGNER');assert requests==['getGenesisHash','getTransaction'];print('ANCHOR UI invalid input + synthetic RPC fixture PASS (NOT LIVE)',flush=True)
        assert not errors,errors;print('DESKTOP no JS page errors PASS',flush=True)
        # Real local HTTP: fail closed if the delivered archive is modified (intercepted fixture).
        tampered=browser.new_context(viewport={'width':1024,'height':768});tp=tampered.new_page();bad=json.loads(json.dumps(bundle));bad['records'][0]['title']='Tampered';tp.route('**/data/archive.json',lambda route:route.fulfill(status=200,json=bad));tp.goto(URL);expect(tp.locator('#integrity')).to_have_text('INTEGRITY FAILED');expect(tp.locator('#download')).to_be_disabled();print('FRONTEND tampered archive fails closed PASS',flush=True);tampered.close()
        for w,h,name in [(390,844,'mobile'),(768,1024,'tablet'),(320,720,'narrow-mobile')]:
            ctx=browser.new_context(viewport={'width':w,'height':h},device_scale_factor=1,is_mobile=w<600,has_touch=w<600);pg=ctx.new_page();pg.goto(URL);expect(pg.locator('#integrity')).to_have_text('INTEGRITY PASS');assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),(name,pg.evaluate('document.documentElement.scrollWidth'),w);pg.screenshot(path=str(E/(name+'.png')),animations='disabled');pg.locator('#search').fill('Ghost Memory Lab');expect(pg.locator('.record')).to_have_count(1);pg.locator('.record').click();expect(pg.locator('#record-result')).to_contain_text('PASS');assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth+1');ctx.close();print(f'{name.upper()} {w}x{h} no horizontal overflow + interaction PASS',flush=True)
        desktop.close();browser.close()
    print('BROWSER/HTTP RESULT PASS',flush=True)
finally:
    server.terminate();server.wait(timeout=5);server_log.close()
