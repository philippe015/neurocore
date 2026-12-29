from playwright.sync_api import sync_playwright
import pathlib
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=['--no-sandbox'])
 p=b.new_page(viewport={'width':360,'height':780})
 p.set_default_timeout(12000)
 errors=[]
 p.on('pageerror',lambda e: errors.append(str(e)))
 p.goto(pathlib.Path("www/index.html").resolve().as_uri())
 p.click('#openIsland')
 p.click('#mailOpen')
 assert p.is_visible('#mailBox')
 p.click('#archDB > summary')
 assert p.locator('#archCards article').count()==4
 p.fill('#archQuery','planetarium')
 assert p.locator('#archCards article').count()==1
 p.locator('#archCards button').first.click()
 assert p.input_value('#pcInput')=='Astronomie'
 assert not p.is_checked('#pcAuto')
 p.fill('#pcInput','')
 p.fill('#archQuery','')
 p.select_option('#archPerson','1')
 assert p.locator('#archCards button').count()==16
 p.select_option('#archFilter','built')
 p.select_option('#archFilter','all')
 p.click('#archDB > summary')
 p.fill('#mailText','Bonjour, qui es-tu ?')
 p.press('#mailText','Enter')
 assert p.locator('#mailList .mine').count()==1
 assert p.input_value('#pcInput')==''
 assert not p.is_checked('#pcAuto')
 assert p.is_checked('#islandAway')
 assert '/512' not in p.locator('#islandMinds').text_content() or 'Souvenirs' in p.locator('#islandMinds').text_content()
 p.evaluate("""() => {
   const now = Date.now.bind(Date);
   window.dispatchEvent(new Event('pagehide'));
   Date.now = () => now()+30000;
   window.dispatchEvent(new Event('pageshow'));
 }""")
 assert '6 tours' in p.locator('#islandReport').text_content()
 assert '→' in p.locator('#islandSignals').text_content()
 assert p.locator('#mailList .nova').count()==1
 assert p.locator('#mailList .gizemo').count()==1
 assert 'Je suis Nova' in p.inner_text('#mailList')
 p.select_option('#mailTo','2')
 p.fill('#mailText','<img src=x> Raconte ton projet')
 p.click('#mailSend')
 assert p.locator('#mailList img').count()==0
 p.fill('#mailText','Savez-vous faire des recherches sur internet ?')
 p.click('#mailSend')
 p.click('#pcPanel summary')
 assert '/512' in p.locator('#islandMinds').text_content()
 p.evaluate("""() => {
   const now = Date.now.bind(Date);
   window.dispatchEvent(new Event('pagehide'));
   Date.now = () => now()+5000000;
   window.dispatchEvent(new Event('pageshow'));
 }""")
 p.wait_for_function("document.querySelector('#islandReport').textContent.includes('1000 tours')")
 assert 'Recherche Internet' in p.locator('#mailList').text_content()
 p.click('#mailOpen')
 p.locator('#mailList .followups button').last.click()
 assert p.input_value('#pcReader')=='1'
 assert p.input_value('#pcInput')==''
 assert not p.is_checked('#pcAuto')
 p.click('#gallery > summary')
 for creator in ['0','1']:
  p.select_option('#creator',creator)
  assert 'usages' in p.locator('#portfolio').text_content()
 p.click('#gallery > summary')
 p.click('#pcPanel summary')
 assert 'Améliorer au niveau' in p.locator('#islandChoices button:visible').inner_text()
 assert 'maximum' not in p.locator('#islandProject').text_content()
 assert int(p.locator('#islandProject').text_content().split('niveau ')[-1])>3
 assert p.locator('#islandMinds').text_content().count('32 neurones LIF')==2
 assert '8000 mots' in p.locator('#islandMinds').text_content()
 assert '4000 mots' in p.locator('#islandMinds').text_content()
 p.click('#islandPause')
 p.click('#nestCount')
 p.wait_for_function("document.getElementById('residents').textContent.includes('Parent')")
 assert p.locator('#nestRegions button').count()==8
 p.locator('#nestRegions button').first.click()
 before_child=p.evaluate('JSON.stringify(window.__neurocoreEngine.island.nests)')
 assert p.locator('#childName option').count()>=2
 assert p.locator('#childVotes progress').count()==4
 assert 'Charpentiers' in p.inner_text('#villageTrades')
 assert 'chantiers aidés' in p.inner_text('#villageTrades')
 assert 'signaux reçus' in p.inner_text('#childSocial')
 assert '→' in p.inner_text('#childSocial')
 p.select_option('#childName','1')
 assert 'Mika' not in p.inner_text('#childTraits') and 'Luka' in p.inner_text('#childTraits')
 p.click('#childMemory summary')
 assert 'Tour ' in p.inner_text('#childEvents')
 assert before_child==p.evaluate('JSON.stringify(window.__neurocoreEngine.island.nests)')
 assert p.is_checked('#layEggs')
 p.uncheck('#layEggs')
 assert not p.evaluate('window.__neurocoreEngine.island.laying')
 p.check('#layEggs')
 p.locator('#nestRegions button').last.click()
 assert 'Aurore' in p.inner_text('#nestPlace')
 p.locator('#nestRegions button').first.click()
 p.click('#nestCount')
 snapshot=p.evaluate("JSON.stringify(window.__neurocoreEngine.island)")
 p.click('#evolutionPanel > summary')
 p.wait_for_function("document.querySelector('#evolutionStats').textContent.includes('prévisions comparées')")
 assert p.locator('.synGrid button').count()==24
 for who in ['0','1']:
  p.select_option('#evolutionActor',who)
  assert 'essais' in p.inner_text('#synDetail')
  p.locator('#synNight button').last.click()
  assert 'Nuit' in p.inner_text('#synLabel')
 assert snapshot==p.evaluate("JSON.stringify(window.__neurocoreEngine.island)")
 p.click('#evolutionPanel > summary')
 p.click('#neuralDialogue > summary')
 p.click('#phraseBook > summary')
 p.wait_for_function("document.getElementById('phraseList').textContent.includes('→')")
 assert 'Nova' in p.inner_text('#phraseList')
 p.select_option('#phraseLimit','96')
 assert 'modulations' in p.inner_text('#phraseStats')
 p.click('#neuralDialogue > summary')
 p.click('#strategyPanel summary')
 assert p.inner_text('#strategyReports').count('objectifs atteints')==2
 assert 'Dernier bilan' in p.inner_text('#strategyReports')
 p.click('#strategyPanel summary')
 p.click('#selfPanel summary')
 p.select_option('#selfActor',index=1)
 p.select_option('#selfQuestion','existence')
 assert 'identité numérique nova' in p.inner_text('#selfStory')
 p.select_option('#selfActor',index=0)
 assert 'identité numérique gizemo' in p.inner_text('#selfStory')
 p.select_option('#selfQuestion','subjective')
 assert 'Conscience subjective · non établie' in p.inner_text('#selfStory')
 p.select_option('#selfActor',index=1)
 p.select_option('#selfQuestion','last')
 assert 'Bilan prévu' in p.inner_text('#selfStory')
 p.select_option('#selfQuestion','past')
 assert 'Tour ' in p.inner_text('#selfStory')
 p.select_option('#selfQuestion','experience')
 assert 'Chantiers mémorisés' in p.inner_text('#selfStory')
 p.select_option('#selfQuestion','team')
 assert 'Chantiers terminés' in p.inner_text('#selfStory')
 p.select_option('#selfQuestion','reflection')
 assert 'Prévision retenue' in p.inner_text('#selfStory')
 assert 'Erreurs récentes' in p.inner_text('#selfStory')
 p.select_option('#selfQuestion','strategy')
 assert 'Observations' in p.inner_text('#selfStory')
 assert 'Révisions de stratégie' in p.inner_text('#selfStory')
 assert p.is_visible('#peerHint')
 p.select_option('#selfQuestion','curious')
 assert p.is_visible('#selfSearch')
 assert not p.is_checked('#pcAuto')
 p.click('#selfPanel summary')
 assert p.locator('#islandSelect option').count()==48
 p.select_option('#islandSelect','0')
 p.click('#zonePrev')
 assert p.input_value('#islandSelect')=='42'
 p.click('#zoneNext')
 assert p.input_value('#islandSelect')=='0'
 p.click('#zoneName')
 assert p.get_attribute('#zoneName','aria-pressed')=='true'
 m=p.locator('#islandMap')
 def tap(x,y):
  r=m.bounding_box()
  m.click(position={'x':r['width']*x/600,'y':r['height']*y/480})
 tap(450,420)
 assert p.input_value('#islandSelect')=='42'
 tap(430,306)
 assert p.input_value('#islandSelect')=='47'
 assert 'Aurore' in p.inner_text('#zoneName')
 assert p.locator('#islandChoices button:visible').count()==1
 assert p.is_visible('#islandRecycle')
 assert 'Aurore 6/6' in p.inner_text('#zoneInfo')
 p.click('#climateNow')
 assert p.locator('#climateList button').count()==8
 p.wait_for_function("document.getElementById('seasonReports').textContent.includes('Portions mises de côté')")
 reports=p.inner_text('#seasonReports')
 assert reports.count(' · Objectif ')==2 and reports.count('Portions mises de côté')==2,reports
 assert 'observations hivernales' in p.inner_text('#seasonReports')
 assert 'Aurore' in p.inner_text('#seasonBuildings')
 assert 'Aurore' in p.inner_text('#biomeStats')
 p.locator('#climateList button').nth(5).click()
 assert 'Dunes' in p.inner_text('#biomeStats')
 assert p.input_value('#islandSelect')=='30'
 p.click('#climateNow')
 for sector in range(1,8):
  p.select_option('#islandSelect',str(sector*6))
  assert 'niveau' in p.inner_text('#islandProject')
  assert p.locator('#islandChoices button:visible').count()==1
 p.click('#islandChoices button:visible')
 assert 'Aurore' in p.inner_text('#islandGoal')
 p.select_option('#islandSelect','0')
 p.click('#zoneBuild')
 assert p.input_value('#islandSelect')=='42'
 p.select_option('#islandSelect','0')
 # Inspecter les 48 terrains sans agir sur la sauvegarde en pause.
 before=p.evaluate("JSON.stringify(window.__neurocoreEngine.island)")
 p.click('#planetSwitch')
 assert p.is_visible('#planetView') and not p.is_visible('#islandMap')
 assert '48 / 48' in p.inner_text('#planetTotal')
 globe=p.locator('#planetCanvas')
 p.wait_for_function("document.querySelector('#planetCanvas').getContext('2d').getImageData(450,360,1,1).data[3]>0")
 # Deux vrais contacts Chrome, puis relâchement séparé des doigts.
 cdp=p.context.new_cdp_session(p)
 cdp.send('Emulation.setTouchEmulationEnabled',{'enabled':True,'maxTouchPoints':2})
 globe.evaluate("el=>el.scrollIntoView({block:'center'})")
 box=globe.bounding_box()
 cx=box['x']+box['width']/2
 cy=box['y']+box['height']/2
 def contacts(kind,offsets):
  cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[dict(x=cx+d,y=cy,id=i) for i,d in enumerate(offsets)]})
 contacts('touchStart',[-20,20])
 contacts('touchMove',[-50,50])
 p.wait_for_function("parseInt(document.querySelector('#zoomValue').textContent)>200")
 contacts('touchMove',[-30,30])
 p.wait_for_function("parseInt(document.querySelector('#zoomValue').textContent)<190")
 contacts('touchEnd',[])
 cdp.send('Emulation.setTouchEmulationEnabled',{'enabled':False})
 assert p.is_visible('#planetView')
 p.click('#zoomReset')
 assert p.is_disabled('#zoomOut')
 for i in range(4):p.click('#zoomIn')
 assert p.is_disabled('#zoomIn') and p.inner_text('#zoomValue')=='400 %'
 p.click('#zoomOut')
 p.click('#zoomReset')
 assert p.inner_text('#zoomValue')=='100 %'
 globe.press('ArrowRight')
 globe.scroll_into_view_if_needed()
 rect=globe.bounding_box()
 x,y=rect['x']+rect['width']/2,rect['y']+rect['height']/2
 p.mouse.move(x,y)
 p.mouse.down()
 p.mouse.move(x-rect['width']*.4,y,steps=6)
 p.mouse.up()
 assert p.input_value('#planetRegion')!='0'
 for z in range(8):
  p.select_option('#planetRegion',str(z))
  assert p.locator('#planetLots button').count()==6
  assert p.locator('#planetLots button').first.inner_text().startswith(str(6*z+1)+' ·')
 p.click('#zoomIn')
 p.click('#zoomIn')
 assert p.inner_text('#zoomValue')=='225 %'
 p.wait_for_timeout(200)
 globe.click(position={'x':rect['width']*.5,'y':rect['height']*.36})
 if p.is_visible('#flightControls'):
  assert 'Aurore' in p.inner_text('#flightName')
  p.click('#flyMap')
 assert p.input_value('#islandSelect')=='43'
 assert p.is_visible('#islandMap')
 p.click('#planetSwitch')
 p.click('#planetNext')
 assert p.input_value('#planetRegion')=='0'
 p.locator('#planetLots button').first.click()
 assert p.input_value('#islandSelect')=='0'
 assert p.evaluate("JSON.stringify(window.__neurocoreEngine.island)")==before
 p.click('#islandFullscreen')
 for w,h in [(360,780),(844,390),(320,640),(1280,720)]:
  p.set_viewport_size(dict(width=w,height=h))
  r=p.locator('#islandMap').bounding_box()
  print(w,h,r,p.locator('#islandFullscreen').bounding_box())
  assert abs(r['width']/r['height']-1.25)<.01 and r['width']>250 and r['x']>=-1 and r['y']+r['height']<=h+1
  assert p.locator('#islandPanel').evaluate('d=>d.scrollWidth<=d.clientWidth')
 p.locator('#islandMap').click(position={'x':r['width']/2,'y':r['height']/2})
 assert p.locator('#pcPanel').evaluate('d=>d.open')
 assert p.locator('#pcIdeas button').count()==2
 assert 'Choix de' in p.locator('#buildingDesign').text_content()
 assert not p.is_checked('#pcAuto')
 p.click('#islandFullscreen')
 p.wait_for_function('!history.state?.novaFull')
 for action in ['Escape','Back','Close']:
  p.click('#islandFullscreen')
  if action=='Back':p.evaluate('history.back()')
  elif action=='Escape':p.keyboard.press('Escape')
  else:p.click('#closeIsland')
  p.wait_for_function('!history.state?.novaFull')
  assert p.locator('#islandPanel').is_visible()==(action!='Close')
  assert p.locator('#islandFullscreen').get_attribute('aria-pressed')=='false'
  assert p.locator('#islandPause').text_content()=='Reprendre'
 p.set_viewport_size(dict(width=360,height=780))
 cv=p.locator('#gremlinCanvas')
 cv.scroll_into_view_if_needed()
 assert p.input_value('#villageView')=='west'
 p.wait_for_function("document.querySelector('#gremlinCanvas').height>=350")
 def drawn():
  p.wait_for_function("""() => {
   const c=document.querySelector('#gremlinCanvas'),ctx=c.getContext('2d');
   return ctx.getImageData(1,1,1,1).data[3]>0
  }""")
 drawn()
 cv.click(position={'x':48,'y':85})
 assert p.input_value('#villageView')=='east'
 p.select_option('#villageView','classic')
 p.wait_for_function("document.querySelector('#gremlinCanvas').height<350")
 p.select_option('#villageView','west')
 p.click('#btnGremlinFullscreen')
 p.wait_for_function("document.querySelector('#gremlinFullscreen').contains(document.querySelector('#gremlinCanvas'))")
 drawn()
 p.click('#btnFsExit')
 p.click('#openIsland')
 p.click('#railPanel summary')
 assert p.locator('#railLine button').count()==8
 p.locator('#railLine button').nth(7).click()
 assert p.is_checked('#railAuto')
 assert p.locator('#railProgress').evaluate('el=>el.value')==8
 assert 'Boucle complète' in p.inner_text('#railReport')
 # Repartir sur une ligne vierge pour tester aussi la pose manuelle.
 p.evaluate('''() => {
   const w=window.__neurocoreEngine.island;
   w.rail=new w.constructor().rail;
 }''')
 p.uncheck('#railAuto')
 p.click('#digMine')
 assert 'Mode manuel' in p.inner_text('#railReport')
 assert 'Mine niv. 1' in p.inner_text('#railReport')
 p.click('#goG')
 assert 'Aurore' in p.inner_text('#goG')
 p.evaluate('window.__neurocoreEngine.island.rail.iron=4')
 p.locator('#railLine button').nth(0).click()
 p.click('#extendRail')
 assert 'Pose des rails' in p.inner_text('#extendRail')
 p.evaluate('''() => {
   const w=window.__neurocoreEngine.island;
   w.rail.end=2;w.rail.build=0;w.rail.dest[0]=null;
   w.zones[0]=0;w.pos[0]=0;w.beds[0]=null;
 }''')
 p.locator('#railLine button').nth(1).click()
 p.click('#railPanel summary')
 m.scroll_into_view_if_needed()
 tap(490,375)
 assert p.locator('#railPanel').evaluate('el=>el.open')
 assert 'Quai de Forêt' in p.inner_text('#platformInfo')
 assert 'Voyages autonomes' in p.inner_text('#passengerBox')
 assert not p.locator('#rideG,#rideN,#trainFrom,#trainTo').count()
 assert p.evaluate('window.__neurocoreEngine.island.rail.tickets.every(t=>!t)')
 assert p.locator('#islandPanel').evaluate('d=>d.scrollWidth<=d.clientWidth')
 assert not errors,errors
 print('OK')
