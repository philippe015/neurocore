"""NeuroCore Web 1.91 · interaction réelle, avec et sans WebGL."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Server(ThreadingHTTPServer):
    request_queue_size = 64


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check_page(browser, backend, mobile):
    context = browser.new_context(viewport={'width': 390 if mobile else 1280, 'height': 844},
                                  has_touch=mobile, is_mobile=mobile, service_workers='block')
    p = context.new_page()
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(url)
    assert 'v1.91.0' in p.title()
    p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
    if p.locator('#webWorldPause').inner_text() == 'Pause':
        p.click('#webWorldPause')
    p.click('#webEnterWorld')
    p.click('#cameraToggle')
    p.wait_for_function("document.querySelector('#eyeWrap').dataset.camera")
    assert p.locator('#eyeWrap').get_attribute('data-renderer') == backend
    # Les commandes sont en position absolue, leur parent est sans hauteur.
    for selector in ('#cameraStick', '#cameraUp', '#cameraDown'):
        assert p.locator(selector).is_visible(), selector
    assert p.locator('#cameraResident').is_disabled()
    assert p.locator('#cameraRegion option').count() == 16
    assert p.locator('#islandPanel').evaluate('d=>d.scrollWidth<=d.clientWidth+3')
    assert not p.evaluate('!!document.fullscreenElement')
    print(backend, 'Ouverture sur une région vide et commandes visibles OK', flush=True)
    p.locator('#eyeButtons button').nth(0).click()
    p.evaluate("""()=>{
      const w=window.__neurocoreEngine.island;
      w.turn=228;
      w.plots[90]={kind:'tower',level:2};
      w.nests[15]=[1,156,200].map((laid,k)=>{
        const r={parent:k%2,laid};r.mind=w.newGrimliMind(r,15,k);return r;
      });
      const m=w.nests[15][0].mind;
      for(let t=216;t<228;t++){m.energy=.95;m.decide(t,200,w.climate(15),true);}
      m.energy=.95;w.advanceEducation(15,[]);
    }""")
    p.click('#cameraToggle')
    p.wait_for_function("document.querySelector('#eyeTitle').textContent.includes('Ormi')")
    assert p.input_value('#cameraRegion') == '15'
    assert p.locator('#cameraResident option').count() == 2  # œuf exclu
    p.select_option('#cameraResident', '1')
    p.wait_for_function("document.querySelector('#eyeTitle').textContent.includes('Orka')")
    assert 'À l’école' in p.locator('#eyeAction').inner_text()
    assert p.locator('#cameraAim').is_visible()
    assert p.locator('#cameraStick').is_hidden()
    assert p.locator('#islandMap').is_hidden()
    canvas = '#eyeCanvas' if backend == 'webgl' else '#eyeFallbackCanvas'
    assert p.locator(canvas).is_visible()
    assert p.locator(canvas).evaluate("""c=>{
      const gl=c.id==='eyeCanvas'?c.getContext('webgl'):null;
      for(let j=1;j<=4;j++){
        let pixel=new Uint8Array(4),x=Math.floor(c.width/2),y=Math.floor(c.height*j/5);
        if(gl)gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        else pixel=c.getContext('2d').getImageData(x,y,1,1).data;
        if(pixel[3]&&pixel[0]+pixel[1]+pixel[2]>20)return !gl||gl.getError()===gl.NO_ERROR;
      }
      return false;
    }""")
    print(backend, 'Regard de la jeune Orka à l’école et rendu 3D OK', flush=True)
    if mobile:
        cdp = context.new_cdp_session(p)
        box = p.locator(canvas).bounding_box()
        x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
        def pinch(kind, d):
            pts = [] if not d else [{'x': x+sign*d, 'y': y, 'id': k+1} for k, sign in enumerate([-1, 1])]
            cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': pts})
        pinch('touchStart', 22)
        for size in (28, 37, 46, 58):
            pinch('touchMove', size)
        pinch('touchEnd', 0)
        p.wait_for_function("Number(document.querySelector('#eyeWrap').dataset.zoom)>1.7")
        assert p.evaluate("visualViewport.scale===1")
        p.click('#eyeZoomReset')
    camera = "document.querySelector('#eyeWrap').dataset.camera"
    start = p.evaluate(camera)
    p.click('#cameraDeck [data-mode=follow]')
    p.wait_for_function("before=>"+camera+"!==before && document.querySelector('#eyeAction').textContent.includes('Suivi')", arg=start)
    assert 'Orka' in p.locator('#eyeTitle').inner_text()
    p.click('#cameraDeck [data-mode=free]')
    p.wait_for_function("document.querySelector('#eyeTitle').textContent.includes('Vol libre')")
    initial = p.evaluate(camera)
    if mobile:
        pad = p.locator('#cameraStick').bounding_box()
        p.mouse.move(pad['x'] + pad['width']/2, pad['y'] + 12)
        p.mouse.down()
    else:
        p.locator(canvas).focus()
        p.keyboard.down('z')
    p.wait_for_function("before=>"+camera+"!==before", arg=initial)
    if mobile:
        p.mouse.up()
    else:
        p.keyboard.up('z')
    p.click('#cameraUp')
    p.wait_for_function("Number("+camera+".split(',')[1])>6")
    p.click('#cameraHome')
    p.wait_for_function("initial=>"+camera+"===initial", arg=initial)
    print(backend, 'Navigation, suivi et vol libre OK', flush=True)
    p.select_option('#cameraRegion', '0')
    assert p.locator('#cameraResident').is_disabled()
    p.select_option('#cameraRegion', '15')
    p.wait_for_function("document.querySelector('#eyeTitle').textContent.includes('Ormi')")
    p.locator('#eyeButtons button').nth(0).click()
    p.click('#nursery > summary')
    p.select_option('#childName', '1')
    p.click('#childFollow')
    p.wait_for_function("document.querySelector('#eyeTitle').textContent.includes('Orka') && document.querySelector('#eyeAction').textContent.includes('Suivi')")
    p.click('#islandFullscreen')
    p.wait_for_function("document.querySelector('#islandPanel').classList.contains('isleFull')")
    assert p.locator('#cameraDeck').is_visible()
    assert p.locator('#nursery').is_hidden()
    p.click('#planetSwitch')
    assert p.locator('#cameraDeck').is_hidden()
    assert p.locator('#planetView').is_visible()
    p.click('#cameraToggle')
    p.wait_for_function("document.querySelector('#eyeTitle').textContent.includes('Ormi')")
    assert p.locator('#planetView').is_hidden()
    p.click('#closeIsland')
    assert p.evaluate("window.__neurocoreEngine.island.turn") == 228
    assert not errors, errors
    context.close()
    print(backend, 'mobile' if mobile else 'bureau', 'regard, suivi, vol, école, zoom et immersion OK', flush=True)


with Server(('127.0.0.1', 0), partial(Quiet, directory=str(Path('docs').resolve()))) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/app/?noworker=1'
    channel = os.getenv('NC_BROWSER_CHANNEL')
    try:
        with sync_playwright() as pw:
            for backend, args in [('webgl', ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']),
                                  ('software', ['--disable-webgl'])]:
                b = pw.chromium.launch(args=args, **({'channel': channel} if channel else {}))
                try:
                    check_page(b, backend, backend == 'software')
                finally:
                    b.close()
    finally:
        server.shutdown()
