from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
import os
from playwright.sync_api import sync_playwright

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(Path('docs').resolve())))
Thread(target=server.serve_forever, daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/app/?noworker=1'

def test_view(browser, expected):
    p=browser.new_page(viewport={'width':1280,'height':800})
    p.set_default_timeout(40000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(url)
    p.wait_for_function("document.getElementById('openIsland').disabled===false")
    # Real late-game data from the simulation, including a region added in 1.78.
    p.evaluate("""()=>{const e=window.__neurocoreEngine,w=e.island;
      for(let i=0;i<180;i++)w.step(e.gremlin,e.companion);
      w.auto=false;w.cancelPlan();w.zones=[15,15];w.pos=[90,95];
      const baby={parent:0,laid:w.turn-40};baby.mind=w.newGrimliMind(baby,15,0);w.nests[15]=[baby];w.guardiansEnabled=true;
      w.rail.tickets=[null,null];w.beds=[null,null];w.explored=[65535,65535];
      e.gremlin.sleeping=false;e.gremlin.energy=.95;e.gremlin.hunger=.1;
      e.companion.enabled=true;e.companion.energy=.95;w.novaHunger=.1;
    }""")
    p.click('#openIsland')
    p.click('#islandPause')
    p.locator('#nursery > summary').click()
    p.locator('#nestRegions button').nth(15).click()
    assert 'Néva' in p.locator('#guardianStatus').inner_text()
    p.locator('#guardianToggle').uncheck()
    assert 'suspendu' in p.locator('#guardianStatus').inner_text()
    p.locator('#guardianToggle').check()
    assert p.evaluate("!!window.__neurocoreEngine.island.guardianPose(15,1)")
    p.locator('#nursery > summary').click()
    for i,name in ((1,'Gizmo'),(2,'Nova'),(1,'Gizmo')):
        prior=p.evaluate("Number(document.getElementById('eyeWrap').dataset.frames||0)")
        p.locator('#eyeButtons button').nth(i).click()
        p.wait_for_function(f"Number(document.getElementById('eyeWrap').dataset.frames||0)>{prior}")
        assert p.locator('#eyeWrap').is_visible()
        assert p.locator('#eyeWrap').get_attribute('data-renderer')==expected, p.locator('#eyeError').inner_text()
        assert p.locator('#eyeTitle').inner_text().strip()
        assert p.evaluate("""(backend)=>{const c=document.getElementById(backend==='software'?'eyeFallbackCanvas':'eyeCanvas');
          if(c.hidden)return false;
          const gl=backend==='webgl'?c.getContext('webgl'):null,ctx=backend==='software'?c.getContext('2d'):null;
          for(const [x,y] of [[.5,.75],[.35,.8],[.65,.85],[.5,.5]]){
            let data;if(gl){data=new Uint8Array(4);gl.readPixels(Math.floor(c.width*x),Math.floor(c.height*(1-y)),1,1,gl.RGBA,gl.UNSIGNED_BYTE,data)}
            else data=ctx.getImageData(Math.floor(c.width*x),Math.floor(c.height*y),1,1).data;
            if(data[3]>0&&(data[0]+data[1]+data[2])>15)return !gl||gl.getError()===gl.NO_ERROR;
          }return false;}""",expected), 'no actual pixels rendered'
    # View-switch navigation does not leave the canvas hidden.
    p.locator('#eyeButtons button').nth(0).click()
    assert p.locator('#eyeWrap').is_hidden()
    p.locator('#eyeButtons button').nth(2).click()
    p.wait_for_function("document.getElementById('eyeWrap').dataset.renderer!==undefined && !document.getElementById('eyeWrap').hidden")
    p.click('#closeIsland')
    assert not errors, errors
    print(f'{expected}: GIZEMO + Nova, terrain 96, pixels réels et navigation OK',flush=True)
    p.close()

with sync_playwright() as pw:
    channel=os.environ.get('NC_BROWSER_CHANNEL')
    args=['--enable-unsafe-swiftshader','--use-angle=swiftshader']
    options={'channel':channel} if channel else {}
    b=pw.chromium.launch(args=args,**options)
    test_view(b,'webgl');b.close()
    b=pw.chromium.launch(args=['--disable-webgl'],**options)
    test_view(b,'software');b.close()
server.shutdown()
