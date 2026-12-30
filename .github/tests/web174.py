from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import json
import subprocess
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
legacy='e1ed068e0327012d93b0e544321619b93a2d2cd5'
legacy_files={}
for name in ('index.html','sw.js','web-install.js'):
    legacy_files[name]=subprocess.check_output(['git','show',f'{legacy}:docs/app/{name}'])
class Handler(SimpleHTTPRequestHandler):
    use_legacy=True
    def send_json(self,obj):
        data=json.dumps(obj).encode()
        self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
    def do_GET(self):
        path=self.path.split('?')[0]
        if path=='/v1/models':
            self.send_json({'data':[{'id':'test-local'}]});return
        name=path.removeprefix('/app/') or 'index.html'
        if self.use_legacy and path.startswith('/app/') and name in legacy_files:
            data=legacy_files[name]
            self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8' if name.endswith('.html') else 'application/javascript');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data);return
        super().do_GET()
    def do_POST(self):
        assert self.path=='/v1/chat/completions'
        body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert body['model']=='test-local' and body['messages'][-1]['content']=='Bonjour Nova'
        assert 'État actuel' not in body['messages'][0]['content']
        self.send_json({'choices':[{'message':{'content':'Bonjour, je suis Nova.'},'finish_reason':'stop'}]})
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(Path('docs').resolve())))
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
    p.wait_for_function("document.getElementById('openIsland').disabled===false")
    p.click('#cognitionPanel > summary')
    p.wait_for_function("document.querySelectorAll('#cognitionReports section').length===2")
    p.uncheck('#cognitionEnabled')
    p.click('#btnSave');p.wait_for_timeout(1600)
    # Upgrade the service worker in place, retaining the same origin and the existing brain.
    Handler.use_legacy=False
    p.evaluate("window.ncOldController=navigator.serviceWorker.controller; navigator.serviceWorker.getRegistration().then(r=>r.update())")
    p.wait_for_function("caches.keys().then(k=>k.includes('neurocore-web-1.74.0-r1')&&!k.includes('neurocore-web-1.72.0-r1'))")
    p.wait_for_function("navigator.serviceWorker.controller!==window.ncOldController")
    p.reload();p.wait_for_function("document.getElementById('openIsland').disabled===false")
    assert p.title().startswith('NeuroCore Web v1.74.0')
    assert p.evaluate('window.__neurocoreEngine.island.cognitionEnabled')==False
    assert p.evaluate("NeuroCoreWebVoice.pick([{name:'Thomas',lang:'fr-FR',voiceURI:'t'},{name:'Amélie',lang:'fr-FR',voiceURI:'a'}],'','female').voiceURI==='a'")
    p.click('#localAIPanel > summary');p.fill('#localAIPort',str(server.server_port));p.click('#localAIConnect')
    p.wait_for_function("document.getElementById('localAIModel').value==='test-local'")
    p.select_option('#localAISpeaker','nova');p.uncheck('#localAIVoice');p.fill('#localAIPrompt','Bonjour Nova');p.click('#localAISend')
    p.wait_for_function("document.getElementById('localAILog').textContent.includes('Bonjour, je suis Nova.')")
    p.click('#localAIPanel > summary')
    p.check('#webAutonomy');start=p.evaluate('window.__neurocoreEngine.island.turn')
    p.wait_for_function(f'window.__neurocoreEngine.island.turn>{start}',timeout=12000)
    p.click('#webWorldPause');paused=p.evaluate('window.__neurocoreEngine.island.turn');p.wait_for_timeout(5500)
    assert p.evaluate('window.__neurocoreEngine.island.turn')==paused
    p.uncheck('#webAutonomy');p.click('#webWorldPause')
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
    print('Web 1.74 : migration PWA 1.72, sauvegarde, autonomie, pause, voix, IA locale simulée, 3D, cognition, hors connexion et rattrapage validés.')
    b.close()
server.shutdown()
