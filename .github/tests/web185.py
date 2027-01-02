from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
import os
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
# Allow the parallel script requests made at startup on Windows and Linux.
class AppServer(ThreadingHTTPServer):
    request_queue_size=64
server=AppServer(('127.0.0.1',0),partial(Quiet,directory=str(Path('docs').resolve())))
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/app/?noworker=1'
with sync_playwright() as pw:
    channel=os.getenv('NC_BROWSER_CHANNEL')
    browser=pw.chromium.launch(channel=channel) if channel else pw.chromium.launch()
    for mobile in [False,True]:
        ctx=browser.new_context(viewport={'width':390 if mobile else 1280,'height':844},has_touch=mobile,is_mobile=mobile,service_workers='block')
        p=ctx.new_page();errors=[];earth=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.on('request',lambda r:earth.append(r.url) if any(x in r.url.lower() for x in ('openstreetmap','overpass','web-earth')) else None)
        p.goto(url);p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
        assert p.locator('#earthPanel').count()==0 and '1.90.0' in p.title()
        if p.locator('#webWorldPause').inner_text()=='Pause':p.click('#webWorldPause')
        p.evaluate("""()=>{
          const w=window.__neurocoreEngine.island;w.turn=234;w.wood=44;w.gems=28;w.food=7;
          w.plots[0]={kind:'mill',level:1};w.plots[1]={kind:'garden',level:1};w.ripe=2;
          w.nests[0]=[0,1,2].map((trade,k)=>{const r={parent:k%2,laid:1+k*36};r.mind=w.newGrimliMind(r,0,k);r.mind.social.trade=trade;r.mind.history=[{turn:w.turn,id:0,reward:.5,expected:.2}];return r;});
          w.advanceCivilization([]);w.advanceNature();w.urban.regions[0].wood=4;w.urban.roads=[1];w.nests[0][0].mind.decide(w.turn,200,w.climate(0),true);
        }""")
        p.click('#webEnterWorld');p.locator('#islandPanel').wait_for(state='visible')
        assert not p.evaluate('!!document.fullscreenElement')
        p.wait_for_function("document.querySelector('#islandMap').dataset.biome==='meadow'")
        p.locator('#climatePanel summary').click()
        p.wait_for_function("document.querySelector('#natureStats').textContent.includes('Oiseaux') && Number(document.querySelector('#islandMap').dataset.wildlife)>0")
        p.locator('#climatePanel summary').click()
        p.locator('#nursery > summary').click()
        p.locator('#childLearning summary').click()
        p.wait_for_function("document.querySelector('#childLearningStats').textContent.includes('Mémoire 1/48') && document.querySelector('#childLearningStats').textContent.includes('Taux adaptatif')")
        p.locator('#nursery > summary').click()
        p.locator('#civilizationPanel summary').click()
        assert p.locator('#civilizationRegions button').count()==16
        p.wait_for_function("document.querySelector('#civilizationSummary').textContent.includes('3 adultes') && document.querySelector('#civilizationSummary').textContent.includes('1 bois, 1 cristal, 1 provisions')")
        summary=p.locator('#civilizationSummary').inner_text()
        assert '3 adultes' in summary and '1 bois, 1 cristal, 1 provisions' in summary,summary
        p.wait_for_function("document.querySelector('#urbanSummary').textContent.includes('1 routes') && document.querySelector('#civilizationRegions button').textContent.includes('Stock local : 4 bois')")
        p.uncheck('#urbanAuto')
        assert p.evaluate("!window.__neurocoreEngine.island.urban.enabled")
        p.evaluate("""()=>{
          const w=window.__neurocoreEngine.island;w.turn=228;
          w.plots[6]={kind:'home',level:1};w.plots[8]={kind:'tower',level:1};
          w.nests[1]=[1,156].map((laid,k)=>{const r={parent:k,laid};r.mind=w.newGrimliMind(r,1,k);return r;});
          const m=w.nests[1][0].mind;
          for(let t=216;t<228;t++){m.energy=.95;m.decide(t,200,w.climate(1),true);}
          m.energy=.95;w.advanceEducation(1,[]);w.turn=232;w.advanceResearch(1,[]);w.turn=234;
        }""")
        p.locator('#civilizationRegions button').nth(1).click()
        p.locator('#civilizationPanel summary').click()
        p.locator('#nursery > summary').click()
        p.locator('#schoolPanel > summary').click()
        p.wait_for_function("document.querySelector('#schoolStats').textContent.includes('1 cours') && document.querySelector('#schoolStats').textContent.includes('1 participation')")
        p.locator('#schoolArchive summary').click()
        p.wait_for_function("document.querySelector('#schoolArchiveList').textContent.includes('expérience du tour')")
        assert 'Étude' in p.locator('#schoolArchiveList').inner_text()
        assert 'Cours' in p.locator('#schoolArchiveList').inner_text()
        assert p.locator('#schoolPanel').evaluate('d=>d.scrollWidth<=d.clientWidth+3')
        p.click('#schoolLocate')
        assert p.locator('#islandSelect').input_value()=='8'
        assert p.locator('#islandMap').get_attribute('data-zoom')=='2'
        p.uncheck('#educationAuto')
        assert p.evaluate("!window.__neurocoreEngine.island.education.enabled")
        p.locator('#nursery > summary').click()
        p.locator('#civilizationPanel summary').click()
        p.locator('#civilizationRegions button').nth(15).click()
        assert p.locator('#islandSelect').input_value()=='90'
        p.wait_for_function("document.querySelector('#islandMap').dataset.biome==='volcanic'")
        p.uncheck('#civilizationWork')
        assert p.evaluate("!window.__neurocoreEngine.island.civilization.enabled")
        p.click('#closeIsland');p.click('#webBackup')
        p.wait_for_function("document.querySelector('#toast').textContent.includes('Cerveau sauvegardé')")
        p.reload();p.wait_for_function("!document.getElementById('webEnterWorld').disabled")
        assert p.evaluate("!window.__neurocoreEngine.island.civilization.enabled && window.__neurocoreEngine.island.civilization.regions[0].wood===1 && window.__neurocoreEngine.island.plots[0].kind==='mill' && window.__neurocoreEngine.island.ecosystem.lastDay===6 && !window.__neurocoreEngine.island.urban.enabled && window.__neurocoreEngine.island.urban.roads[0]===1 && window.__neurocoreEngine.island.nests[0][0].mind.learning.lived===1 && !window.__neurocoreEngine.island.education.enabled && window.__neurocoreEngine.island.education.regions[1].sessions===1 && window.__neurocoreEngine.island.education.regions[1].studies.length===1")
        assert not errors,errors
        assert not earth,earth
        ctx.close()
    browser.close()
server.shutdown()
print('Web 1.90.0 : planète locale, 16 villages, navigation, production, sauvegarde et aucun accès terrestre PC/mobile OK')
