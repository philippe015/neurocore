'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const ps = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
const prefix = "[Console]::InputEncoding=[System.Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Speech;";
const listScript = prefix + "\n$s = New-Object System.Speech.Synthesis.SpeechSynthesizer\ntry {\n  $rows = @($s.GetInstalledVoices() | Where-Object Enabled | ForEach-Object {\n    $i = $_.VoiceInfo\n    @{ name=$i.Name; voiceURI=$i.Name; lang=$i.Culture.Name; gender=$i.Gender.ToString().ToLowerInvariant(); local=$true }\n  })\n  ConvertTo-Json -InputObject $rows -Compress\n} finally { $s.Dispose() }";
const speakScript = prefix + "\n$p = [Console]::In.ReadToEnd() | ConvertFrom-Json\n$s = New-Object System.Speech.Synthesis.SpeechSynthesizer\ntry {\n  $s.SelectVoice([string]$p.voiceURI)\n  $s.Rate = [int]$p.sapiRate\n  $s.Volume = 100\n  $culture = $s.Voice.Culture.Name\n  $txt = [System.Security.SecurityElement]::Escape([string]$p.text)\n  $pitch = [int]$p.pitch\n  $ssml = \"<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$culture'><prosody pitch='$pitch%'>$txt</prosody></speak>\"\n  $s.SpeakSsml($ssml)\n} finally { $s.Dispose() }";

function launch(script) {
  return spawn(ps, ['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')], {
    windowsHide:true, shell:false, stdio:['pipe','pipe','pipe']
  });
}
function selectVoice(voices, speaker, requested) {
  const gender = speaker === 'nova' ? 'female' : 'male';
  const compatible = voices.filter(v => v.gender === gender);
  return compatible.find(v => v.voiceURI === requested) || compatible.find(v => /^fr[-_]FR$/i.test(v.lang)) ||
    compatible.find(v => /^fr(?:[-_]|$)/i.test(v.lang)) || compatible[0] || null;
}
function discover() {
  return new Promise((resolve,reject) => {
    const child = launch(listScript);
    let output='', err='';
    child.stdout.setEncoding('utf8').on('data', s => { output += s; });
    child.stderr.setEncoding('utf8').on('data', s => { err += s; });
    child.stdin.end();
    const timer=setTimeout(()=>{child.kill();reject(Error('Windows TTS enumeration timed out'));},8000);
    child.once('error', e=>{clearTimeout(timer);reject(e);});
    child.once('close', code=>{
      clearTimeout(timer);
      if(code!==0) return reject(Error(err || 'Windows TTS unavailable'));
      try {
        const raw=JSON.parse(output.trim().replace(/^\uFEFF/,''));
        resolve(Array.isArray(raw)?raw:[]);
      } catch(e){reject(e);}
    });
  });
}
class WindowsVoice {
  constructor(send) { this.send=send; this.seq=0; this.active=null; this.voices=null; this.listPromise=null; }
  async list() {
    if(this.voices) return this.voices;
    if(!this.listPromise) this.listPromise=discover().then(v=>{this.voices=v;return v;}).catch(()=>{this.voices=[];return this.voices;}).finally(()=>{this.listPromise=null;});
    return this.listPromise;
  }
  stop() {
    this.seq++;
    const old=this.active; this.active=null;
    if(old)old.child.kill();
    return {ok:true};
  }
  async speak(input) {
    this.stop();
    const seq=this.seq;
    const text=typeof input?.text==='string'?input.text.trim().slice(0,6000):'';
    if(!text) return {spoken:false, reason:'empty'};
    const voices=await this.list();
    if(seq!==this.seq) return {spoken:false, reason:'stop'};
    const voice=selectVoice(voices,input.speaker,input.voiceId);
    if(!voice) return {spoken:false, reason:'missing-gender-voice'};
    const rate=Math.max(.5,Math.min(2,Number(input.rate)||1));
    const pitch=Math.max(.5,Math.min(2,Number(input.pitch)||1));
    const id='win-'+seq;
    const child=launch(speakScript);
    this.active={child,id};
    const finish=state=>{
      if(this.active?.id!==id)return;
      this.active=null;this.send({id,state});
    };
    child.stdout.resume(); child.stderr.resume();
    child.once('error',()=>finish('error'));
    child.once('close',code=>finish(code===0?'done':'error'));
    child.stdin.on('error',()=>finish('error'));
    child.stdin.end(JSON.stringify({text,voiceURI:voice.voiceURI,sapiRate:Math.max(-10,Math.min(10,Math.round(Math.log2(rate)*10))),pitch:Math.round((pitch-1)*100)}),'utf8');
    this.send({id,state:'start'});
    return {spoken:true,id,gender:voice.gender,lang:voice.lang,voice:voice.name};
  }
}
module.exports={WindowsVoice,selectVoice};
