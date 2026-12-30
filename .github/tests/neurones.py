from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--no-sandbox","--enable-unsafe-swiftshader","--use-angle=swiftshader"])
    page = browser.new_page(viewport={"width": 360, "height": 780}, has_touch=True)
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.route("https://**", lambda route: route.abort())
    page.goto(Path("docs/index.html").resolve().as_uri()+"#cerveau")
    page.locator("#planete").scroll_into_view_if_needed()
    page.wait_for_function("document.querySelector('#novaGlobe').getContext('2d').getImageData(450,360,1,1).data[3]>0")
    assert page.locator("#novaRegion option").count()==8
    page.select_option("#novaRegion","7")
    page.tap("#nearer")
    assert "150" in page.inner_text("#scaleNova")
    page.tap("#descend")
    page.wait_for_function("document.querySelector('#depth').value==='100'")
    assert "Aurore" in page.inner_text("#landmark")
    page.locator("#depth").fill("54")
    page.tap("#ascend")
    page.wait_for_selector("#descend",state="visible")
    assert page.locator('a[href$="neurocore-v1.72.0-debug.apk"]').count()>=2
    assert page.locator('a[href="app/"]').count()>=3
    for width in (320,390,920,1440):
        page.set_viewport_size({"width":width,"height":800})
        assert page.locator("#planete").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
    page.set_viewport_size({"width":360,"height":780})
    page.locator("#cerveau").scroll_into_view_if_needed()
    movie=page.locator("#film > video")
    assert movie.get_attribute("playsinline") is not None
    assert movie.locator("source").get_attribute("src").endswith("NeuroCore-Cercle-v1.51.0.mp4")
    movie.evaluate("v=>{v.muted=true; return v.play()}")
    page.wait_for_function("document.querySelector('#film > video').currentTime > 0.1")
    assert movie.evaluate("v=>{v.pause();return Math.abs(v.duration-36)<0.1 && v.videoWidth===960}")
    assert not errors, errors
    lab = page.locator("#neuroLab")
    assert lab.locator(".band button").count() == 64
    assert page.inner_text("#labSignals").count("→") == 2
    assert page.inner_text("#labReception").count("sans signal") == 2
    giz = lab.locator("article").first
    assert giz.locator(".spark").count() > 0
    assert giz.locator(".spark").count() == sum(map(int,giz.locator(".band button span").all_text_contents()))
    giz.locator('[title$="Construit"]').tap()
    print(page.inner_text("#labResult"))
    assert "passe de" in page.inner_text("#labResult")
    assert "signal A1 pris en compte" in page.inner_text("#labReception")
    before = page.inner_text("#labContext")
    page.tap("#labReplay")
    page.locator("#labFrame").press("Home")
    assert page.inner_text("#labContext") == before
    assert page.inner_text("#labTime") == "Pas 1 / 12"
    for scene, expected in (("food","Mange"),("night","Dort"),("fruit","Récolte"),
                            ("build","Construit"),("pc","Lit"),("rail","Départ choisi")):
        page.tap('[data-scene="'+scene+'"]')
        if scene=="night": assert "→" not in page.inner_text("#labSignals")
        assert expected in giz.locator("h3").inner_text(), scene
    page.tap("#labRun")
    page.tap('[data-scene="choice"]')
    page.tap("#labAuto")
    page.wait_for_function("document.querySelector('#labContext').textContent.startsWith('Tour 3 ')")
    page.tap("#labAuto")
    page.tap("#labReset")
    assert page.inner_text("#labContext").startswith("Tour 1 ")
    page.tap('#nouveautes a[href="#lexique"]')
    assert page.locator("#lexique").is_visible()
    page.tap("#labLearn")
    assert page.inner_text("#labContext").startswith("Tour 31 ")
    assert "Exemples du duo" in page.inner_text("#labWords")
    page.tap("#labLong")
    assert page.inner_text("#labContext").startswith("Tour 331 ")
    assert page.inner_text("#labForecast").count("erreur moyenne")==2
    page.tap('#nouveautes a[href="#vision151"]')
    assert page.locator("#vision151").evaluate("el=>el.open")
    page.tap('[data-shape="+"]')
    assert "Réponse · Croix" in page.inner_text("#visionResult")
    page.locator("#immersion").scroll_into_view_if_needed()
    page.tap("#again153")
    page.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Village')")
    page.tap('#eyeButtons button:last-child')
    page.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Nova')")
    page.select_option("#scene153","train")
    page.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Train')")
    page.tap("#eyePeer")
    page.wait_for_function("document.getElementById('eyePeer').getAttribute('aria-pressed')==='true'")
    page.tap("#eyeReset")
    page.check("#eyeMind")
    page.wait_for_function("document.getElementById('eyeData').textContent.includes('Faim')")
    page.select_option("#scene153","home")
    page.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Refuge')")
    page.select_option("#scene153","mine")
    page.wait_for_function("document.getElementById('eyeTitle').textContent.includes('Mine')")
    for width in (320, 390, 920, 1440):
        page.set_viewport_size({"width":width,"height":800})
        assert page.locator("#nouveautes").evaluate("el=>el.scrollWidth<=el.clientWidth+1"),width
        assert lab.evaluate("el=>el.scrollWidth<=el.clientWidth+1"),width
    assert not errors, errors
    print("OK · 64 neurones, 7 scènes, stimulation, relecture, mode auto et 4 largeurs")
    browser.close()
