from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(Path('docs').resolve())))
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/app/'
with sync_playwright() as pw:
    b=pw.chromium.launch(args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    ctx=b.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,device_scale_factor=2)
    p=ctx.new_page();p.set_default_timeout(15000)
    errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto(url)
    p.wait_for_function("navigator.serviceWorker.controller !== null")
    assert p.title().startswith('NeuroCore Web v1.72.0')
    p.click('#openIsland');p.click('#islandPause');p.click('#world3dSwitch')
    p.wait_for_function("document.getElementById('world3dStatus').textContent.startsWith('WebGL')")
    assert p.evaluate("""()=>{const c=document.getElementById('world3dCanvas'),g=c.getContext('webgl'),a=new Uint8Array(4);g.readPixels(Math.floor(c.width/2),Math.floor(c.height/2),1,1,g.RGBA,g.UNSIGNED_BYTE,a);return g.getError()===0&&a[1]>20&&a[2]>30}""")
    p.select_option('#world3dRegion','3');p.click('#world3dFocus')
    assert p.input_value('#world3dZoom')=='94'
    p.click('#world3dMap');assert p.locator('#islandMap').is_visible()
    p.click('#closeIsland');p.click('#cognitionPanel > summary')
    p.wait_for_function("document.querySelectorAll('#cognitionReports section').length===2")
    p.uncheck('#cognitionEnabled')
    assert p.evaluate('window.__neurocoreEngine.island.cognitionEnabled')==False
    p.click('#btnSave')
    p.wait_for_timeout(1500)
    ctx.set_offline(True);p.reload()
    p.wait_for_function("document.getElementById('openIsland').disabled===false")
    assert p.evaluate('window.__neurocoreEngine.island.cognitionEnabled')==False
    assert p.evaluate("navigator.serviceWorker.controller!==null")
    p.click('#openIsland')
    # Verify catch-up with a simulated elapsed interval and real focus handler.
    p.evaluate("""()=>{const w=window.__neurocoreEngine.island; w.awaySince=Date.now()-20000;
    window.dispatchEvent(new Event('focus'));}""")
    p.wait_for_function("window.__neurocoreEngine.island.awaySince===0")
    assert 'tours rattrapés' in p.locator('#islandReport').inner_text()
    assert not errors,errors
    print('Web 1.72 : rendu WebGL, carte, cognition, sauvegarde persistante, hors ligne et rattrapage validés.')
    b.close()
server.shutdown()
