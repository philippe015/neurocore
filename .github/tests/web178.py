from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import json
import os
import subprocess
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright

legacy = 'ebb047a1b16302d955a3008708437de5973a175a'
legacy_files = {}
for name in ('index.html', 'sw.js', 'local-ai-ui.js', 'snn-worker.js', 'web-worker-bridge.js', 'neurocore.js', 'planet.js', 'immersion.js', 'world3d.js', 'world3d-ui.js', 'web-episodic-ui.js', 'web-visit.js'):
    legacy_files[name] = (Path(os.environ['NC_LEGACY_DIR']) / name).read_bytes() if os.environ.get('NC_LEGACY_DIR') else subprocess.check_output(['git', 'show', f'{legacy}:docs/app/{name}'])


class Handler(SimpleHTTPRequestHandler):
    use_legacy = True

    def log_message(self, format, *args):
        pass

    def send_json(self, obj):
        data = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split('?')[0]
        if path == '/v1/models':
            self.send_json({'data': [{'id': 'test-local'}]})
            return
        name = path.removeprefix('/app/') or 'index.html'
        if self.use_legacy and path.startswith('/app/') and name in legacy_files:
            data = legacy_files[name]
            ctype = 'text/html; charset=utf-8' if name.endswith('.html') else 'application/javascript'
            self.send_response(200)
            self.send_header('Content-Type', ctype)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()

    def do_POST(self):
        assert self.path == '/v1/chat/completions'
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert body['model'] == 'test-local' and body['messages'][-1]['content'] == 'Bonjour Nova'
        assert 'État actuel' not in body['messages'][0]['content']
        self.send_json({'choices': [{'message': {'content': 'Bonjour, je suis Nova.'}, 'finish_reason': 'stop'}]})


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(Path('docs').resolve())))
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/app/'

launch_kwargs = {'args': ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader']}
if os.environ.get('PW_CHROMIUM'):
    launch_kwargs['executable_path'] = os.environ['PW_CHROMIUM']

with sync_playwright() as pw:
    b = pw.chromium.launch(**launch_kwargs)
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
    p = ctx.new_page()
    p.set_default_timeout(20000)
    errors = []
    console_errors = []
    external_requests = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' else None)
    p.on('request', lambda r: external_requests.append(r.url) if not r.url.startswith(f'http://127.0.0.1:{server.server_port}') and not r.url.startswith('data:') and not r.url.startswith('blob:') else None)

    # 1. Start on v1.77.0, mutate save state, then upgrade in-place to v1.91.0
    p.goto(url)
    p.wait_for_function("navigator.serviceWorker.controller !== null")
    assert p.title().startswith('NeuroCore Web v1.77.0')
    p.wait_for_function("document.getElementById('openIsland').disabled===false")
    p.click('#cognitionPanel > summary')
    p.wait_for_function("document.querySelectorAll('#cognitionReports section').length===2")
    p.uncheck('#cognitionEnabled')
    # Controlled old-world fixture: original terrain 48, historical service position and seasonal evidence.
    p.evaluate("()=>{const w=window.__neurocoreEngine.island;w.turn=1;w.plots[47]={kind:'home',level:2};w.pos[0]=50;w.explored[0]=128;w.seasonMemory[0].cells[31]={n:3,cold:2,hot:0,lean:0};}")
    p.click('#btnSave')
    p.wait_for_timeout(1600)

    Handler.use_legacy = False
    p.evaluate("window.ncOldController=navigator.serviceWorker.controller; navigator.serviceWorker.getRegistration().then(r=>r.update())")
    p.wait_for_function("caches.keys().then(k=>k.includes('neurocore-web-1.91.0-r1')&&!k.includes('neurocore-web-1.77.0-r1'))")
    p.wait_for_function("navigator.serviceWorker.controller!==window.ncOldController")
    p.reload()
    p.wait_for_function("document.getElementById('openIsland').disabled===false")
    assert p.title().startswith('NeuroCore Web v1.91.0')
    assert p.evaluate('window.__neurocoreEngine.island.cognitionEnabled') is False

    assert p.evaluate("window.__neurocoreEngine.island.mapSize===96")
    assert p.evaluate("window.__neurocoreEngine.island.plots[47].level===2")
    assert p.evaluate("window.__neurocoreEngine.island.pos[0]===98")
    assert p.evaluate("window.__neurocoreEngine.island.seasonMemory[0].cells[55].n===3")
    assert p.evaluate("window.__neurocoreEngine.island.plots.slice(48).every(p=>p===null)")

    # Verify real autonomous SNN learning travels back to the saved brain.
    try:
        p.wait_for_function("window.__neurocoreWorker && window.__neurocoreWorker.active === true",timeout=40000)
    except Exception:
        print("Worker au démarrage :",p.evaluate("JSON.stringify(window.__neurocoreWorker)"),"erreurs:",errors,"console:",console_errors,flush=True)
        raise
    p.click('#webPlasticityPanel > summary')
    p.wait_for_function("document.querySelectorAll('#webPlasticityReports section').length===5")
    p.wait_for_function("NeuroCorePlasticity.report(window.__neurocoreEngine.agent.net).learnedTicks>=128",timeout=30000)
    assert p.evaluate("window.__neurocoreWorker.ticksOffloaded>0")
    assert p.evaluate("window.__neurocoreEngine.exportBrainObject().agent.net.webPlasticity.learnedTicks>=128")
    p.click('#webPlasticityPanel > summary')
    # The migration starts with an empty episodic archive, without removing earlier learning.
    p.click('#webEpisodicPanel > summary')
    p.wait_for_function("document.querySelectorAll('#webEpisodicReports section').length===2")
    assert p.evaluate("window.__neurocoreEngine.island.minds.every(m=>m.episodic.episodes.length===0)")
    assert p.evaluate("Array.from(document.querySelectorAll('#webEpisodicReports section')).every(e=>e.getBoundingClientRect().width<=innerWidth)")
    p.click('#webEpisodicPanel > summary')
    before = p.evaluate("NeuroCorePlasticity.report(window.__neurocoreEngine.agent.net).learnedTicks")
    p.click('#btnSave')
    p.wait_for_timeout(1700)
    p.reload()
    p.wait_for_function("document.getElementById('openIsland').disabled===false")
    assert p.evaluate("NeuroCorePlasticity.report(window.__neurocoreEngine.agent.net).learnedTicks") >= before

    # 2. Verify Web Worker active + offloading + safe fallback
    try:
        p.wait_for_function("window.__neurocoreWorker && window.__neurocoreWorker.active === true",timeout=40000)
    except Exception:
        print("Worker au démarrage :",p.evaluate("JSON.stringify(window.__neurocoreWorker)"),"erreurs:",errors,"console:",console_errors,flush=True)
        raise
    assert 'Worker SNN : actif' in p.locator('#webWorkerBadge').inner_text()
    p.check('#webAutonomy')
    start_turn = p.evaluate('window.__neurocoreEngine.island.turn')
    p.wait_for_function(f'window.__neurocoreEngine.island.turn>{start_turn}', timeout=30000)
    assert p.evaluate('window.__neurocoreWorker.islandStepsOffloaded > 0') is True

    # Toggle Worker OFF -> safe main-thread fallback
    p.locator('#webWorkerEnabled').evaluate('(el) => { if (el.checked) el.click(); }')
    p.wait_for_function("window.__neurocoreWorker.active === false")
    assert 'Thread principal' in p.locator('#webWorkerBadge').inner_text()
    fb_turn = p.evaluate('window.__neurocoreEngine.island.turn')
    p.wait_for_function(f'window.__neurocoreEngine.island.turn>{fb_turn}', timeout=30000)
    p.locator('#webAutonomy').evaluate('(el) => { if (el.checked) el.click(); }')
    assert p.evaluate("window.__neurocoreWorker.enabled === false")
    p.locator('#webWorkerEnabled').evaluate('(el) => { el.checked = true; el.dispatchEvent(new Event("change", {bubbles:true})); }')
    try:
        p.wait_for_function("window.__neurocoreWorker.active === true", timeout=40000)
    except Exception:
        print('Worker reactivation:', p.evaluate("JSON.stringify(window.__neurocoreWorker)"), flush=True)
        raise

    # Run a controlled worker batch (real island turns, not invented memories).
    p.evaluate("async()=>{const e=window.__neurocoreEngine,b=NeuroCoreWorkerBridge;for(let i=0;i<24;i++)await b.stepIsland(e);}")
    # Build in the frontier through the real Worker, then save and reopen.
    p.evaluate("async()=>{const e=window.__neurocoreEngine,b=NeuroCoreWorkerBridge,w=e.island;w.auto=false;w.wood+=20;w.gems+=20;w.plan(95,'home');b.markIslandDirty();for(let i=0;i<30&&!e.island.plots[95];i++)await b.stepIsland(e);}")
    assert p.evaluate("window.__neurocoreEngine.island.plots[95]?.kind==='home'")

    # L'ouverture au clic est testée avant le lot. Tester aussi le clavier
    # sans dépendre de la position de l'en-tête après les tours accélérés.
    memory_toggle = p.locator('#webEpisodicPanel > summary')
    assert memory_toggle.is_visible()
    memory_toggle.press('Enter')
    p.locator('#webEpisodicPanel[open] #webEpisodicReports').wait_for(state='visible')
    p.wait_for_function("window.__neurocoreEngine.island.minds.every(m=>m.episodic.episodes.length>0)")
    p.wait_for_function("document.getElementById('webEpisodicReports').textContent.includes('Derniers souvenirs retenus')")
    saved_episodes = p.evaluate("window.__neurocoreEngine.island.minds.map(m=>m.episodic.episodes.length)")
    memory_toggle.press('Enter')
    p.locator('#webEpisodicReports').wait_for(state='hidden')
    p.click('#btnSave')
    p.wait_for_timeout(1800)
    p.reload()
    p.wait_for_function("document.getElementById('openIsland').disabled===false")
    assert p.evaluate("window.__neurocoreEngine.island.minds.map(m=>m.episodic.episodes.length)") == saved_episodes

    assert p.evaluate("window.__neurocoreEngine.island.plots[95]?.kind==='home'")
    print("Mobile : migration, STDP, Worker, construction frontière, souvenirs et restauration JSON validés",flush=True)

    # 3. Local AI 127.0.0.1 compatibility + Browser WebGPU AI opt-in (zero external network calls)
    p.click('#localAIPanel > summary')
    p.fill('#localAIPort', str(server.server_port))
    p.click('#localAIConnect')
    p.wait_for_function("document.getElementById('localAIModel').value==='test-local'")
    p.select_option('#localAISpeaker', 'nova')
    p.uncheck('#localAIVoice')
    p.fill('#localAIPrompt', 'Bonjour Nova')
    p.click('#localAISend')
    p.wait_for_function("document.getElementById('localAILog').textContent.includes('Bonjour, je suis Nova.')")

    # Switch to browser WebGPU AI -> zero external requests, clear French WebGPU unsupported message in headless
    p.select_option('#localAIMode', 'browser')
    p.wait_for_function("document.getElementById('browserAIBox').hidden === false")
    p.wait_for_function("document.getElementById('browserAIGpuHint').textContent.includes('WebGPU')",timeout=30000)
    assert len(external_requests) == 0, f'Unexpected external requests before opt-in: {external_requests}'
    p.click('#localAIPanel > summary')

    # 4. Web Mic UI present, OFF by default, graceful message
    assert p.locator('#webMicCard').is_visible()
    assert p.locator('#webMicPtt').get_attribute('aria-pressed') == 'false'
    assert p.locator('#webMicTarget option[value="gizmo"]').count() == 1
    assert p.locator('#webMicTarget option[value="nova"]').count() == 1
    mic_badge = p.locator('#webMicBadge').inner_text()
    assert 'Micro' in mic_badge

    # 5. Visit link round-trip (generate -> fresh context with own save -> strictly read-only -> leave -> visitor save untouched)
    p.click('#webVisitPanel > summary')
    p.fill('#visitOwnerInput', 'Philou Cyberpunk')
    p.click('#visitGenerateBtn')
    p.wait_for_function("document.getElementById('visitLinkOutput').value.includes('#visite=')")
    visit_url = p.input_value('#visitLinkOutput')
    assert len(visit_url) < 3500, f'Visit URL too long: {len(visit_url)}'
    # Verify snapshot privacy: no private fields
    snap_keys = p.evaluate("Object.keys(NeuroCoreVisit.buildSnapshot(window.__neurocoreEngine, 'Philou Cyberpunk'))")
    for forbidden in ('sequence', 'web', 'mail', 'library', 'curiosity', 'dialogueMemory', 'exchanges'):
        assert forbidden not in snap_keys

    # Fresh visitor context with its own save (cognitionEnabled = False)
    vctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
    vp = vctx.new_page()
    vp.set_default_timeout(20000)
    v_errors = []
    vp.on('pageerror', lambda e: v_errors.append(str(e)))
    vp.goto(url)
    vp.wait_for_function("document.getElementById('openIsland').disabled===false")
    vp.click('#cognitionPanel > summary')
    vp.wait_for_function("document.querySelectorAll('#cognitionReports section').length===2")
    vp.uncheck('#cognitionEnabled')
    vp.click('#btnSave')
    vp.wait_for_timeout(1500)

    # Open visit link in visitor context
    vp.goto(visit_url)
    vp.wait_for_function("window.__neurocoreVisitMode === true")
    vp.wait_for_function("document.getElementById('visitBanner').hidden === false")
    assert 'Visite de la planète de Philou Cyberpunk' in vp.locator('#visitBannerTitle').inner_text()
    assert vp.locator('#btnSave').is_disabled()
    assert vp.evaluate("window.__neurocoreEngine.island.plots[95]?.kind==='home'")
    # Open 3D in visit mode
    vp.click('#visitOpen3D')
    vp.wait_for_function("document.getElementById('world3dStatus').textContent.startsWith('WebGL')")
    vp.click('#closeIsland')
    # Leave visit mode -> visitor's own save must be untouched!
    vp.click('#visitLeaveBtn')
    vp.wait_for_function("document.getElementById('openIsland').disabled===false")
    assert vp.evaluate("window.__neurocoreVisitMode") is False
    assert vp.evaluate('window.__neurocoreEngine.island.cognitionEnabled') is False
    assert not v_errors, v_errors
    vctx.close()

    # 6. 3D WebGL + Offline reload + Catch-up
    p.click('#openIsland')
    p.click('#islandPause')
    assert p.locator('#islandSelect option').count()==96
    p.click('#sandboxFree')
    assert int(p.input_value('#islandSelect'))>=48
    p.select_option('#islandSelect','95')
    assert 'Volcans' in p.locator('#zoneName').inner_text()
    p.click('#zoneName')
    p.click('#zoneName')
    p.click('#world3dSwitch')
    p.wait_for_function("document.getElementById('world3dStatus').textContent.startsWith('WebGL')")
    assert p.locator('#world3dRegion option').count()==16
    assert p.input_value('#world3dRegion')=='15'
    assert p.locator('#world3dSite option').count()==6
    assert p.evaluate("""()=>{const c=document.getElementById('world3dCanvas'),g=c.getContext('webgl'),a=new Uint8Array(4);g.readPixels(Math.floor(c.width/2),Math.floor(c.height/2),1,1,g.RGBA,g.UNSIGNED_BYTE,a);return g.getError()===0&&a[1]>20&&a[2]>30}""")
    p.click('#closeIsland')
    p.click('#btnSave')
    p.wait_for_timeout(1500)
    ctx.set_offline(True)
    p.reload()
    p.wait_for_function("document.getElementById('openIsland').disabled===false")
    assert p.evaluate('window.__neurocoreEngine.island.cognitionEnabled') is False
    assert p.evaluate("navigator.serviceWorker.controller!==null")
    p.click('#openIsland')
    p.evaluate("""()=>{const w=window.__neurocoreEngine.island; w.awaySince=Date.now()-20000;
    window.dispatchEvent(new Event('focus'));}""")
    p.wait_for_function("window.__neurocoreEngine.island.awaySince===0")
    assert 'tours rattrapés' in p.locator('#islandReport').inner_text()

    assert not errors, errors
    assert not console_errors, console_errors
    assert len(external_requests) == 0, external_requests
    print('Web 1.78 : migration 1.77, 96 terrains, 16 secteurs, mémoire et consolidation, STDP et sauvegarde, Worker SNN + secours, IA locale & WebGPU opt-in (0 requête), lien de visite lecture seule, micro Web, 3D, hors connexion et rattrapage validés.')
    b.close()
server.shutdown()
