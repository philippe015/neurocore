from playwright.sync_api import sync_playwright
from pathlib import Path
from subprocess import run, Popen, PIPE
import base64,json
page=Path('docs/index.html')
dest=Path('docs/media')
movie=dest/'Demo-NeuroCore-v1.51.0.mp4'
poster=movie.with_suffix('.jpg')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome",args=["--no-sandbox","--disable-gpu"])
    p=browser.new_page(viewport={'width':540,'height':1250},device_scale_factor=2,reduced_motion='reduce')
    p.set_default_timeout(10000)
    p.route('https://**',lambda r:r.abort())
    p.on("pageerror",lambda exc:print('Erreur:',str(exc)))
    p.goto(page.resolve().as_uri())
    # Cadrer les commandes et les sorties réelles du laboratoire.
    p.add_style_tag(content="""header, #labPair .labRead,#labPair .labFocus, #labPair .labWhy,
      #vision151>p.muted,#vision151>summary,#vision151>p:first-of-type{display:none!important}
      *{animation:none!important;transition:none!important;scroll-behavior:auto!important}
      #labPair article{padding:12px} #labPair h3{margin:0 0 8px}
      #labPair .labGrid{margin-top:10px}
      #vision151,#dialogueCapture{background:#102037;padding:18px;border-radius:16px}
      #vision151 .stimuli{justify-content:center}
      #vision151 button:focus,#labLearn:focus{background:#81f5db;color:#081525}
      #visionResult,#dialogueCapture p{font-size:18px;line-height:1.5;color:#edf5ff}
      #dialogueCapture h4,#dialogueCapture h3{margin:12px 0;font-size:22px}
      #dialogueCapture .muted,#labReception,#labReception+*{display:none}
      #dialogueCapture h4:last-of-type{display:none}
    """)
    p.evaluate("document.querySelector('#labSignals').parentElement.id='dialogueCapture'")
    images=[]
    def photo(selector):
        data=p.locator(selector).screenshot(type='png',animations='disabled')
        images.append('data:image/png;base64,'+base64.b64encode(data).decode())
    def sequence():
        for k in range(1,13):
            p.locator('#labFrame').evaluate("(el,k)=>{el.value=k;el.oninput()}",k)
            photo('#labPair article:first-child')
    sequence()
    p.locator('#labPair article:first-child [title$="Construit"]').click()
    assert 'passe de' in p.inner_text('#labResult')
    print(p.inner_text('#labResult'))
    sequence()
    p.click('#labReset')
    photo('#dialogueCapture')
    for n in range(2):
        p.click('#labLearn')
        photo('#dialogueCapture')
        print(p.inner_text('#labWords'))
    p.evaluate("document.getElementById('vision151').open=true")
    for shape in ['+','O','/','T']:
        p.locator('[data-shape="'+shape+'"]').click()
        print(p.inner_text('#visionResult'))
        photo('#vision151')
    p.evaluate("""async data=>{
      window.shots=await Promise.all(data.map(async url=>{const im=new Image();im.src=url;await im.decode();return im}));
    }""",images)
    p.add_script_tag(path='.github/demo/montage.js')
    def frame(i):
        return base64.b64decode(p.evaluate('(i)=>window.movieFrame(i)',i))
    for i,t in enumerate([2,6,9,13,17,21,24,27,30,34]):
        Path('still%02d.jpg'%i).write_bytes(frame(int(t*24)))
    run(['ffmpeg','-v','error','-i','still%02d.jpg','-vf','scale=208:260,tile=5x2','-frames:v','1','-q:v','5','sheet.jpg'],check=True)
    data=base64.b64encode(Path('sheet.jpg').read_bytes()).decode()
    for n in range(0,len(data),3000):print('STILL_'+data[n:n+3000],flush=True)
    poster.write_bytes(frame(58))
    proc=Popen(['ffmpeg','-loglevel','error','-y','-f','image2pipe','-framerate','24','-vcodec','mjpeg','-i','-','-i','.github/film/pulse.m4a','-map','0:v','-map','1:a','-c:v','libx264','-crf','18','-preset','veryfast','-pix_fmt','yuv420p','-af','afade=t=in:d=0.12,afade=t=out:st=35:d=1','-c:a','aac','-b:a','160k','-movflags','+faststart','-t','36',str(movie)],stdin=PIPE)
    for i in range(864):
        proc.stdin.write(frame(i))
        if i%144==0:print('Images',i,flush=True)
    proc.stdin.close()
    assert proc.wait()==0
    browser.close()
info=json.loads(run(['ffprobe','-v','error','-show_entries','stream=codec_name,duration,width,height,nb_frames','-of','json',str(movie)],capture_output=True,check=True).stdout)['streams']
print(info,movie.stat().st_size)
assert len(info)==2 and all(abs(float(s['duration'])-36)<.05 for s in info)
assert int(info[0]['nb_frames'])==864 and info[0]['width']==960 and info[0]['height']==1200
