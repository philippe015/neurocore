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
 {'type':'node','id':11,'tags':{'tourism':'museum','name':'Musée test'},'lat':48.82361,'lon':2.4654293},
 {'type':'node','id':12,'tags':{'amenity':'library','name':'Bibliothèque test'},'lat':48.82371,'lon':2.4654293}
]}
with sync_playwright() as pw:
    channel=os.getenv('NC_BROWSER_CHANNEL')
    browser=pw.chromium.launch(channel=channel) if channel else pw.chromium.launch()
    for mobile in [False,True]:
        ctx=browser.new_context(viewport={'width':390 if mobile else 1280,'height':844},has_touch=mobile,is_mobile=mobile,service_workers='block')
        p=ctx.new_page(); calls=[]; errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        def route(r):
            calls.append(r.request.url)
            r.fulfill(status=200,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(data))
        p.route('https://overpass-api.de/**',route)
        p.goto(url);p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
        assert not calls
        p.locator('#earthPanel summary').click();assert not calls
        p.click('#earthLoad');p.wait_for_function("!document.getElementById('earthStart').disabled")
        assert len(calls)==1
        p.click('#earthStart')
        p.wait_for_function("document.getElementById('earthLog').textContent.includes('Musée test')")
        assert p.evaluate("window.__neurocoreEngine.gremlin.dialogueMemory.some(x=>x.source==='earth'&&x.a.includes('Musée test'))")
        assert not p.evaluate("!!document.fullscreenElement")
        p.locator('#earthPanel summary').click()
        p.wait_for_function("!document.getElementById('earthPanel').open && document.getElementById('earthStart').textContent==='Démarrer les promenades'")
        p.reload();p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
        p.locator('#earthPanel summary').click()
        assert 'Musée test' in p.locator('#earthLog').text_content()
        assert len(calls)==1
        assert not errors,errors
        ctx.close()
    browser.close()
server.shutdown()
print('Web 1.82.0 : marche et mémoire sur ordinateur et mobile simulé OK')
