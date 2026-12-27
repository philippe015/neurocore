from playwright.sync_api import sync_playwright
from pathlib import Path
from subprocess import run, Popen, PIPE
import base64,json
source=Path('www/index.html').read_text()
marker="  const villageView=$('villageView');"
assert source.count(marker)==1
source=source.replace(marker,Path('.github/duo/story.js').read_text()+'\n'+marker)
source=source.replace('src="neurocore.js"','src="../docs/js/moteur-151.js"')
# Le film affiche les deux noms au générique uniquement.
source=source.replace("    const label=comp.name || 'Nova';","    if(comp.film){ctx.restore();return;}\n    const label=comp.name || 'Nova';")
page=Path('www/capture.html')
page.write_text(source)
dest=Path('docs/media')
dest.mkdir(exist_ok=True)
movie=dest/'NeuroCore-Cercle-v1.51.0.mp4'
poster=dest/'NeuroCore-Cercle-v1.51.0.jpg'
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome",args=["--no-sandbox","--disable-gpu"])
    p=browser.new_page()
    p.on("pageerror",lambda exc:print('Erreur:',str(exc)))
    p.goto(page.resolve().as_uri())
    p.evaluate('window.initTrailer()')
    def frame(i):
        return base64.b64decode(p.evaluate('(i)=>window.movieFrame(i)',i))
    for i,t in enumerate([2,6,9,11,16,20,23,25,29,34]):
        Path('still%02d.jpg'%i).write_bytes(frame(int(t*24)))
    run(['ffmpeg','-v','error','-i','still%02d.jpg','-vf','scale=208:260,tile=5x2','-frames:v','1','-q:v','5','sheet.jpg'],check=True)
    data=base64.b64encode(Path('sheet.jpg').read_bytes()).decode()
    for n in range(0,len(data),3000):print('STILL_'+data[n:n+3000],flush=True)
    poster.write_bytes(frame(49))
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
