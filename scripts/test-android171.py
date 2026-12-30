from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    p=b.new_page(viewport={'width':380,'height':800},has_touch=True,is_mobile=True,device_scale_factor=2)
    p.set_default_timeout(15000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto(Path('www/index.html').resolve().as_uri())
    p.click('#openIsland')
    p.click('#islandPause')
    p.click('#world3dSwitch')
    assert p.locator('#world3dPanel').is_visible()
    assert not p.locator('#islandMap').is_visible()
    p.wait_for_function("document.getElementById('world3dStatus').textContent.startsWith('WebGL')")
    assert p.evaluate("""()=>{const c=document.getElementById('world3dCanvas'),g=c.getContext('webgl'),a=new Uint8Array(4);g.readPixels(Math.floor(c.width/2),Math.floor(c.height/2),1,1,g.RGBA,g.UNSIGNED_BYTE,a);return g.getError()===0&&a[1]>20&&a[2]>30}""")
    p.select_option('#world3dRegion','3')
    p.click('#world3dFocus')
    assert p.input_value('#world3dZoom')=='94'
    p.click('#world3dOrbit')
    p.evaluate("""()=>{
      const c=document.getElementById('world3dCanvas');const ev=(type,id,x,y)=>c.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:x,clientY:y,bubbles:true}));
      ev('pointerdown',1,100,100);ev('pointerdown',2,150,100);ev('pointermove',2,210,100);
      ev('pointerup',2,210,100);ev('pointerup',1,100,100);
    }""")
    assert int(p.input_value('#world3dZoom'))>25
    p.select_option('#world3dSite','19')
    p.click('#world3dMap')
    assert p.locator('#islandMap').is_visible()
    assert not p.locator('#world3dPanel').is_visible()
    assert p.input_value('#islandSelect')=='19'
    p.click('#world3dSwitch')
    p.click('#planetSwitch')
    assert p.locator('#planetView').is_visible() and not p.locator('#world3dPanel').is_visible()
    p.click('#closeIsland')
    p.click('#cognitionPanel > summary')
    assert p.locator('#cognitionReports section').count()==2
    p.uncheck('#cognitionEnabled')
    assert p.evaluate('window.__neurocoreEngine.island.cognitionEnabled')==False
    assert not errors,errors
    print('Android 3D : WebGL pixels, zoom tactile à deux doigts, région, retour carte, globe classique et observatoire validés')
    b.close()
