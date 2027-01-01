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
 {'type':'way','id':11,'tags':{'building':'house','height':'12'},'nodes':[4,5,6,7,4],'geometry':[point(48.82355,2.46547),point(48.82355,2.46559),point(48.82367,2.46559),point(48.82367,2.46547),point(48.82355,2.46547)]}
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
        p.click('#webWorldPause')
        p.evaluate("(()=>{const w=window.__neurocoreEngine.island;w.wood=44;w.gems=28;w.food=7;w.plots[0]={kind:'home',level:3};w.pos=[0,0];})()")
        p.locator('#earthPanel summary').click();assert not calls
        p.click('#earthLoad');p.wait_for_function("!document.getElementById('earthImportColony').disabled")
        p.click('#earthImportColony');p.wait_for_function("!document.querySelector('#earthColonyTools').hidden")
        assert p.evaluate("window.__neurocoreEngine.island.wood===44 && window.__neurocoreEngine.island.plots[0].level===3")
        assert 'Bois 44' in p.locator('#earthColonyStats').text_content()
        assert p.locator('#earthStart').is_disabled()
        p.click('#earthView3D');p.wait_for_function("Number(document.querySelector('#earth3DCanvas').dataset.buildings)>=2")
        p.click('#earthViewGizmo')
        assert p.locator('#earth3DCanvas').get_attribute('data-node')=='colony:0'
        p.select_option('#earthColonySite','1');p.select_option('#earthColonyKind','tower');p.click('#earthColonyPlan')
        assert p.evaluate("window.__neurocoreEngine.island.project.site===1 && window.__neurocoreEngine.island.project.kind==='tower'")
        p.click('#webBackup');p.wait_for_function("document.querySelector('#toast').textContent.includes('Cerveau sauvegardé')")
        p.reload();p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
        p.locator('#earthPanel summary').click();p.click('#earthResumeColony')
        p.wait_for_function("!document.querySelector('#earthColonyTools').hidden")
        assert len(calls)==1
        assert p.evaluate("window.__neurocoreEngine.island.plots[0].level===3")
        assert p.evaluate("window.NeuroCoreEarth.isColonyActive()")
        # La même simulation avance même si le panneau du monde d'origine est fermé.
        if p.locator('#earthColonyPause').text_content().startswith('Reprendre'):p.click('#earthColonyPause')
        turn=p.evaluate("window.__neurocoreEngine.island.turn")
        p.wait_for_function("t=>window.__neurocoreEngine.island.turn>t",arg=turn,timeout=20000)
        p.click('#earthLeaveColony')
        assert not p.evaluate("window.NeuroCoreEarth.isColonyActive()")
        assert not errors,errors
        ctx.close()
    browser.close()
server.shutdown()
print('Web 1.84.0 : transfert, construction, persistance hors ligne, simulation unique et retour exploration OK')
