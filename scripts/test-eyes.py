from pathlib import Path
from playwright.sync_api import sync_playwright
import base64
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    p=browser.new_page(viewport={'width':380,'height':800},has_touch=True)
    p.set_default_timeout(10000)
    errors=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    p.on('console',lambda m:print(m.text[:250]) if m.type=='error' else None)
    p.goto(Path('www/index.html').resolve().as_uri())
    p.click('#openIsland')
    p.click('#islandPause')
    p.evaluate("""()=>{
      const e=window.__neurocoreEngine,w=e.island;
      e.companion.enabled=true;
      w.plots[0]={kind:'home',level:1};w.plots[1]={kind:'garden',level:1};
      w.plots[2]={kind:'tower',level:1};w.ripe=4;w.food=2;
      for(const [site,protection] of [[1,'shade'],[2,'insulation']]){
        w.plots[site].level=2;
        w.designs[site]={style:1,who:0,architecture:'Test',creation:{frame:1,units:3,start:0,uses:0,output:0,protection}};
      }
      e.gremlin.hunger=.95;w.novaHunger=.45;w.pos=[3,4];w.zones=[0,0];
      w.rail.end=3;w.rail.mines[3]=1;
      w.turn=220;
      w.nests[0]=[1,40,80,120,160,200].map((laid,k)=>({laid,parent:k%2}));
    }""")
    views=p.locator('#eyeButtons button')
    def scene(name):
        p.wait_for_timeout(250)
        data=base64.b64encode(p.locator('#eyeWrap').screenshot(type='jpeg',quality=65)).decode()
        for k in range(0,len(data),3000):print(name+'_'+data[k:k+3000])
        assert p.evaluate("document.getElementById('eyeCanvas').getContext('webgl').getError()===0")
    def saved():
        return p.evaluate('JSON.stringify(window.__neurocoreEngine.island)')
    assert p.locator('#eyeButtons').bounding_box()['y'] < p.locator('#islandMap').bounding_box()['y']
    before=saved()
    p.click('#planetSwitch')
    p.select_option('#planetRegion','0')
    p.click('#flyIn')
    p.wait_for_function("document.querySelector('#flightDepth').value==='100'")
    assert p.is_visible('#flightControls')
    def aerial_image(tag):
        p.wait_for_timeout(200)
        data=p.eval_on_selector('#planetCanvas', '''c=>{
          const out=document.createElement('canvas');out.width=360;out.height=288;
          out.getContext('2d').drawImage(c,0,0,360,288);
          return out.toDataURL('image/jpeg',.76).split(',')[1]
        }''')
        for k in range(0,len(data),3000):print(tag+'_'+data[k:k+3000])
        assert p.evaluate("document.getElementById('eyeCanvas').getContext('webgl').getError()===0")
        return data
    low=aerial_image('LOW')
    p.locator('#planetCanvas').press('ArrowLeft')
    p.locator('#flightDepth').fill('56')
    high=aerial_image('HIGH')
    assert high!=low
    p.click('#flyBack')
    p.wait_for_selector('#orbitControls',state='visible')
    assert saved()==before
    p.click('#flyIn')
    views.nth(1).tap()
    p.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Village')")
    assert not p.is_visible('#islandMap')
    scene('GIZ')
    p.check('#eyeMind')
    p.wait_for_function("document.getElementById('eyeData').textContent.includes('Faim')")
    assert 'Repère au départ' in p.inner_text('#eyeData')
    p.locator('#eyeCanvas').press('ArrowRight')
    p.click('#eyeReset')
    views.nth(2).tap()
    p.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Nova')")
    scene('NOVA')
    views.first.tap()
    assert p.is_visible('#islandMap') and saved()==before
    p.evaluate("""()=>{const w=window.__neurocoreEngine.island;
      w.rail.station=0;w.rail.dir=1;w.rail.tickets=[{onboard:true,to:2},{onboard:true,to:2}]}""")
    views.nth(1).tap()
    p.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Train')")
    scene('RAIL')
    p.click('#eyePeer')
    p.wait_for_function("document.getElementById('eyePeer').getAttribute('aria-pressed')==='true'")
    scene('PEER')
    p.click('#eyeReset')
    p.evaluate("""()=>{const w=window.__neurocoreEngine.island;
      w.rail.tickets=[null,null];w.beds=[0,null];w.pos[0]=0;w.turn=244}""")
    p.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Refuge')")
    scene('HOME')
    p.click('#islandFullscreen')
    for width,height in [(320,660),(844,390)]:
        p.set_viewport_size(dict(width=width,height=height))
        assert p.locator('#islandPanel').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    p.click('#closeIsland')
    p.click('#openIsland')
    assert p.is_visible('#islandMap')
    assert not errors,errors
    browser.close()
