from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
import os,json
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(Path('docs').resolve())))
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/app/?noworker=1'
def point(lat,lon): return {'lat':lat,'lon':lon}
data={'elements':[
 {'type':'way','id':10,'tags':{'highway':'footway'},'nodes':[1,2,3],'geometry':[point(48.82351,2.4654293),point(48.82361,2.4654293),point(48.82371,2.4654293)]},
 {'type':'way','id':11,'tags':{'building':'house','height':'12'},'nodes':[4,5,6,7,4],'geometry':[point(48.82355,2.46547),point(48.82355,2.46559),point(48.82367,2.46559),point(48.82367,2.46547),point(48.82355,2.46547)]},
 {'type':'node','id':12,'tags':{'amenity':'library','name':'Bibliothèque test'},'lat':48.82361,'lon':2.4654293}
]}
with sync_playwright() as pw:
    channel=os.getenv('NC_BROWSER_CHANNEL')
    browser=pw.chromium.launch(channel=channel) if channel else pw.chromium.launch()
    for mobile in [False,True]:
        ctx=browser.new_context(viewport={'width':390 if mobile else 1280,'height':844},has_touch=mobile,is_mobile=mobile,service_workers='block')
        p=ctx.new_page();calls=[];errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        def route(r):
            calls.append(r.request.url)
            r.fulfill(status=200,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(data))
        p.route('https://overpass-api.de/**',route)
        p.goto(url);p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
        p.locator('#earthPanel summary').click();assert not calls
        p.click('#earthLoad');p.wait_for_function("!document.getElementById('earthView3D').disabled")
        p.click('#earthView3D')
        p.wait_for_function("Number(document.querySelector('#earth3DCanvas').dataset.faces)>0")
        assert p.locator('#earthMap').is_hidden()
        assert p.locator('#earth3DCanvas').is_visible()
        assert p.evaluate("Number(document.querySelector('#earth3DCanvas').dataset.buildings)>0")
        pixels=p.evaluate("document.querySelector('#earth3DCanvas').toDataURL()")
        p.click('#earthViewGizmo')
        assert p.locator('#earth3DCanvas').get_attribute('data-agent')=='Gizmo'
        assert p.locator('#earth3DCanvas').get_attribute('data-mode')=='eyes'
        assert p.evaluate("document.querySelector('#earth3DCanvas').toDataURL()")!=pixels
        p.click('#earthViewNova')
        assert p.locator('#earth3DCanvas').get_attribute('data-agent')=='Nova'
        p.click('#earthZoomIn')
        assert float(p.locator('#earth3DCanvas').get_attribute('data-zoom'))>1
        if mobile:
            cdp=ctx.new_cdp_session(p)
            p.locator('#earth3DCanvas').scroll_into_view_if_needed()
            b=p.locator('#earth3DCanvas').bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2
            cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x-25,'y':y,'id':1},{'x':x+25,'y':y,'id':2}]})
            cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x-45,'y':y,'id':1},{'x':x+45,'y':y,'id':2}]})
            cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
            p.wait_for_function("Number(document.querySelector('#earth3DCanvas').dataset.zoom)>1.2")
            assert p.evaluate('visualViewport.scale===1')
        p.click('#earthCameraReset')
        assert float(p.locator('#earth3DCanvas').get_attribute('data-zoom'))==1
        p.click('#earthStart')
        p.wait_for_function("document.querySelector('#earth3DCanvas').dataset.node!=='1'")
        assert not p.evaluate('!!document.fullscreenElement')
        p.click('#earthViewMap');assert p.locator('#earth3DCanvas').is_hidden();assert p.locator('#earthMap').is_visible()
        assert len(calls)==1 and not errors,errors
        ctx.close()
    browser.close()
server.shutdown()
print('Web 1.83.0 : vue 3D, yeux Gizmo/Nova, pixels, zoom tactile et marche sur ordinateur/mobile OK')
