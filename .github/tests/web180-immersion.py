from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
import os
from playwright.sync_api import sync_playwright

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
# Allow the parallel script requests made at startup on Windows and Linux.
class AppServer(ThreadingHTTPServer):
    request_queue_size=64
server=AppServer(('127.0.0.1',0),partial(Quiet,directory=str(Path('docs').resolve())))
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/app/?noworker=1'

def test(browser,mobile):
    p=browser.new_page(viewport={'width':390,'height':844} if mobile else {'width':1280,'height':800},has_touch=mobile,is_mobile=mobile and not os.getenv('NC_BROWSER_CHANNEL'),device_scale_factor=1)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(url)
    p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
    if mobile:
        # iOS / embedded browsers: fullscreen API may be absent.
        p.evaluate("Object.defineProperty(document.documentElement,'requestFullscreen',{value:undefined,configurable:true})")
    # Legacy preference must never open the fullscreen overlay on a first gesture.
    p.evaluate("window.__neurocoreEngine.gremlin.setVoicePrefs({fullscreenOnStart:true})")
    p.click('#btnSave')
    p.wait_for_timeout(1700)
    p.reload()
    p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
    if mobile:
        p.evaluate("Object.defineProperty(document.documentElement,'requestFullscreen',{value:undefined,configurable:true})")
    assert p.evaluate("!document.fullscreenElement && !document.getElementById('gremlinFullscreen').classList.contains('open')")
    p.click('#webEnterWorld')
    assert p.locator('#islandPanel').is_visible()
    assert p.evaluate("!document.fullscreenElement && !document.getElementById('islandPanel').classList.contains('isleFull') && !document.getElementById('gremlinFullscreen').classList.contains('open')")
    p.click('#islandFullscreen')
    p.wait_for_function("document.getElementById('islandPanel').classList.contains('isleFull')")
    assert p.locator('#islandMap').is_visible()
    assert p.locator('#islandSettings').is_hidden()
    assert p.locator('#nursery').is_hidden()
    assert p.locator('#focusSettings').is_visible() and p.locator('#focusPause').is_visible()
    assert p.evaluate("""()=>{const d=document.getElementById('islandPanel'),r=d.getBoundingClientRect(),c=document.getElementById('islandMap').getBoundingClientRect();
      return r.width>=innerWidth-3 && r.height>=innerHeight-3 && d.scrollWidth<=d.clientWidth+3 && c.width>=Math.min(innerWidth*.8,450);}"""), 'viewport or map size'
    p.click('#focusPause')
    assert p.locator('#focusPause').inner_text()=='Reprendre'
    p.click('#focusSettings')
    assert p.locator('#islandSettings').is_visible()
    assert p.locator('#nursery').is_visible()
    assert p.locator('#focusSettings').get_attribute('aria-expanded')=='true'
    p.click('#focusSettings')
    assert p.locator('#islandSettings').is_hidden()
    p.locator('#eyeButtons button').nth(1).click()
    p.wait_for_function("Number(document.getElementById('eyeWrap').dataset.frames||0)>0")
    assert p.locator('#eyeWrap').is_visible() and p.locator('#islandSettings').is_hidden()
    p.locator('#eyeButtons button').nth(2).click()
    p.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Nova')")
    p.click('#world3dSwitch')
    p.wait_for_function("document.getElementById('world3dStatus').textContent.startsWith('WebGL')")
    assert p.locator('#world3dCanvas').is_visible()
    assert p.locator('#world3dSite').is_hidden()
    p.click('#focusSettings')
    assert p.locator('#world3dSite').is_visible()
    p.click('#focusSettings')
    p.click('#planetSwitch')
    assert p.locator('#planetView').is_visible()
    assert p.locator('#planetLots').is_hidden()
    p.click('#islandFullscreen')
    p.wait_for_function("!document.getElementById('islandPanel').classList.contains('isleFull')")
    assert p.locator('#islandSettings').is_visible()
    p.click('#closeIsland')
    p.wait_for_function("!history.state?.novaFull")
    p.click('#webOpen3D')
    p.wait_for_function("!document.getElementById('islandPanel').classList.contains('isleFull') && document.getElementById('world3dPanel').open && !document.fullscreenElement")
    p.click('#closeIsland')
    assert p.locator('#islandPanel').is_hidden()
    p.wait_for_function("!history.state?.novaFull")
    p.click('#openIsland')
    assert p.locator('#islandSettings').is_visible()
    p.click('#closeIsland')
    assert not errors,errors
    print(('Mobile (repli CSS)' if mobile else 'Bureau')+': immersion, réglages, pause, toutes les vues, réduction et réouverture OK',flush=True)
    p.close()

with sync_playwright() as pw:
    channel=os.getenv('NC_BROWSER_CHANNEL')
    b=pw.chromium.launch(args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'],**({'channel':channel} if channel else {}))
    for mobile in [False,True]: test(b,mobile)
    b.close()
server.shutdown()
