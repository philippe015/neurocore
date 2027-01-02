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

def pinch(p,cdp,selector,scale=2.0,slide=False):
    r=p.locator(selector).bounding_box()
    assert r and r['width']>80 and r['height']>80
    x=r['x']+r['width']/2;y=r['y']+r['height']/2
    d=min(r['width'],r['height'])*.10
    def contacts(a,b=None):
        pts=[{'x':x+a,'y':y,'id':1}]
        if b is not None: pts.append({'x':x+b,'y':y,'id':2})
        return pts
    def send(kind,points): cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':points})
    send('touchStart',contacts(-d,d))
    for j in range(1,7):
        a=d*(1+(scale-1)*j/6)
        send('touchMove',contacts(-a,a))
    send('touchEnd',[])
    # A subsequent one-finger drag must not cause a click or reset.
    if slide:
        send('touchStart',contacts(0))
        for j in range(1,5):send('touchMove',contacts(j*5))
        send('touchEnd',[])
    p.wait_for_timeout(150)

def run(browser,backend):
    ctx=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,device_scale_factor=1)
    p=ctx.new_page();errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
    cdp=ctx.new_cdp_session(p)
    p.goto(url);p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
    p.evaluate("Object.defineProperty(document.documentElement,'requestFullscreen',{value:undefined,configurable:true})")
    p.click('#webEnterWorld');p.click('#islandFullscreen');p.click('#focusPause')
    before=p.input_value('#islandSelect')
    pinch(p,cdp,'#islandMap',2,True)
    p.wait_for_function("Number(document.getElementById('islandMap').dataset.zoom)>1.5")
    assert p.input_value('#islandSelect')==before
    assert p.evaluate("document.getElementById('islandMap').getContext('2d').getTransform().a>2"), 'actual drawing transform'
    assert p.evaluate('visualViewport.scale===1'), 'browser zoomed instead of world'
    pinch(p,cdp,'#islandMap',.1)
    p.wait_for_function("Number(document.getElementById('islandMap').dataset.zoom)===1")
    p.click('#mapZoomReset')
    p.click('#planetSwitch')
    pinch(p,cdp,'#planetCanvas',2.2,True)
    p.wait_for_function("Number(document.getElementById('planetCanvas').dataset.zoom)>1.5")
    assert p.locator('#flightControls').is_hidden()
    pinch(p,cdp,'#planetCanvas',3.3)
    assert p.locator('#flightControls').is_hidden(),'pinch triggered unwanted descent'
    assert p.input_value('#islandSelect')==before
    p.click('#zoomReset')
    for actor in [1,2]:
        p.locator('#eyeButtons button').nth(actor).click()
        p.wait_for_function("Number(document.getElementById('eyeWrap').dataset.frames||0)>0")
        assert p.locator('#eyeWrap').get_attribute('data-renderer')==backend
        p.wait_for_function("Number(document.querySelector('#eyeWrap').dataset.sceneryVertices)>100")
        sel='#eyeCanvas' if backend=='webgl' else '#eyeFallbackCanvas'
        pinch(p,cdp,sel,2,True)
        p.wait_for_function("Number(document.getElementById('eyeWrap').dataset.zoom)>1.5")
        p.click('#eyeZoomReset')
        assert float(p.locator('#eyeWrap').get_attribute('data-zoom'))==1
    if backend=='webgl':
        p.click('#world3dSwitch')
        p.wait_for_function("document.getElementById('world3dStatus').textContent.startsWith('WebGL')")
        pinch(p,cdp,'#world3dCanvas',2,True)
        assert int(p.input_value('#world3dZoom'))>=45
        assert p.locator('#world3dPanel').is_visible()
        pinch(p,cdp,'#world3dCanvas',.1)
        assert int(p.input_value('#world3dZoom'))==0
    p.click('#closeIsland')
    assert not errors,errors
    print(backend+': gestes tactiles réels CDP, carte + globe + Gizmo + Nova, sans sélection et sans zoom navigateur OK',flush=True)
    ctx.close()

with sync_playwright() as pw:
    channel=os.getenv('NC_BROWSER_CHANNEL')
    options={'channel':channel} if channel else {}
    for backend,args in [('webgl',['--enable-unsafe-swiftshader','--use-angle=swiftshader']),('software',['--disable-webgl'])]:
        b=pw.chromium.launch(args=args,**options);run(b,backend);b.close()
server.shutdown()
