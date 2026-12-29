'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const ps = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
const prefix = "[Console]::InputEncoding=[System.Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $ErrorActionPreference='Stop';";
const listScript=prefix+"\n$rows = @()\ntry {\n  Add-Type -AssemblyName System.Speech\n  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer\n  try {\n    $rows += @($s.GetInstalledVoices() | Where-Object Enabled | ForEach-Object {\n      $i = $_.VoiceInfo\n      @{name=$i.Name;voiceURI=('sapi:'+$i.Name);token=$i.Name;lang=$i.Culture.Name;gender=$i.Gender.ToString().ToLowerInvariant();local=$true;engine='sapi'}\n    })\n  } finally {$s.Dispose()}\n} catch { [Console]::Error.WriteLine($_.Exception.Message) }\ntry {\n  $null=[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]\n  $rows += @([Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | ForEach-Object {\n    @{name=$_.DisplayName;voiceURI=('onecore:'+$_.Id);token=$_.Id;lang=$_.Language;gender=$_.Gender.ToString().ToLowerInvariant();local=$true;engine='onecore'}\n  })\n} catch { [Console]::Error.WriteLine($_.Exception.Message) }\nConvertTo-Json -InputObject @($rows) -Compress\n";
const speakScript=prefix+"\n$p=[Console]::In.ReadToEnd() | ConvertFrom-Json\nforeach($v in $p.candidates) {\n  $s=$null; $mem=$null; $stream=$null; $inputStream=$null; $player=$null\n  try {\n    $pitch=[double]$p.pitch\n    if($v.gender -ne $p.gender) {\n      if($p.gender -eq 'male'){$pitch=[Math]::Min($pitch,0.72)}\n      else{$pitch=[Math]::Max($pitch,1.35)}\n    }\n    if($v.engine -eq 'onecore') {\n      Add-Type -AssemblyName System.Runtime.WindowsRuntime\n      $null=[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]\n      $null=[Windows.Media.SpeechSynthesis.SpeechSynthesisStream,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]\n      $s=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::new()\n      $voice=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object {$_.Id -eq $v.token} | Select-Object -First 1\n      if(!$voice){throw 'Voice not found'}\n      $s.Voice=$voice\n      try {$s.Options.SpeakingRate=[double]$p.rate; $s.Options.AudioPitch=$pitch} catch {}\n      $asTask=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetGenericArguments().Length -eq 1 -and $_.GetParameters().Length -eq 1} | Select-Object -First 1\n      $task=$asTask.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null,@($s.SynthesizeTextToStreamAsync([string]$p.text)))\n      $task.GetAwaiter().GetResult() | Out-Null\n      $stream=$task.Result\n      $inputStream=[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream.GetInputStreamAt(0))\n      $mem=New-Object System.IO.MemoryStream\n      $inputStream.CopyTo($mem)\n    } else {\n      Add-Type -AssemblyName System.Speech\n      $s=New-Object System.Speech.Synthesis.SpeechSynthesizer\n      $s.SelectVoice([string]$v.token)\n      $s.Rate=[int]$p.sapiRate\n      $s.Volume=100\n      $culture=$s.Voice.Culture.Name\n      $txt=[System.Security.SecurityElement]::Escape([string]$p.text)\n      $pct=[int][Math]::Round(($pitch-1)*100)\n      $signed=if($pct -ge 0){'+'+$pct}else{[string]$pct}\n      $ssml=\"<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$culture'><prosody pitch='$signed%'>$txt</prosody></speak>\"\n      $mem=New-Object System.IO.MemoryStream\n      $s.SetOutputToWaveStream($mem)\n      try{$s.SpeakSsml($ssml)}catch{\n        $s.SetOutputToNull()\n        $mem.SetLength(0);$mem.Position=0\n        $s.SetOutputToWaveStream($mem)\n        $s.Speak([string]$p.text)\n      }\n      $s.SetOutputToNull()\n    }\n    if($mem.Length -le 44){throw 'Empty speech audio'}\n    $mem.Position=0\n    if(!$p.probe){\n      $player=[System.Media.SoundPlayer]::new($mem)\n      $player.Load()\n      $player.PlaySync()\n    }\n    @{name=$v.name;gender=$v.gender;lang=$v.lang;engine=$v.engine;bytes=$mem.Length;fallback=($v.gender -ne $p.gender)} | ConvertTo-Json -Compress\n    exit 0\n  } catch { [Console]::Error.WriteLine($_.Exception.Message) }\n  finally {\n    if($player){$player.Dispose()}\n    if($inputStream){$inputStream.Dispose()}\n    if($stream){$stream.Dispose()}\n    if($s){$s.Dispose()}\n    if($mem){$mem.Dispose()}\n  }\n}\nexit 1\n";

function launch(script) {
  return spawn(ps,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});
}
const desired=speaker=>speaker==='nova'?'female':'male';
function voiceCandidates(voices,speaker,requested) {
  const gender=desired(speaker);
  const score=v=>(v.gender===gender?100:0)+((v.voiceURI===requested||v.name===requested)&&v.gender===gender?80:0)+(/^fr[-_]FR$/i.test(v.lang)?30:/^fr(?:[-_]|$)/i.test(v.lang)?20:0)+(v.engine==='sapi'?2:0);
  return voices.filter(v=>v && v.voiceURI).slice().sort((a,b)=>score(b)-score(a));
}
function selectVoice(voices,speaker,requested) {
  return voiceCandidates(voices,speaker,requested)[0]||null;
}
function run(script,input,timeout) {
  const child=launch(script);
  let out='',err='';
  const promise=new Promise((resolve,reject)=>{
    child.stdout.setEncoding('utf8').on('data',s=>{out+=s;});
    child.stderr.setEncoding('utf8').on('data',s=>{err+=s;});
    const timer=setTimeout(()=>{child.kill();reject(Error('Windows TTS timed out'));},timeout);
    child.once('error',e=>{clearTimeout(timer);reject(e);});
    child.stdin.on('error',()=>{});
    child.once('close',code=>{
      clearTimeout(timer);
      if(code!==0)return reject(Error(err||'Windows TTS failed'));
      try{resolve(JSON.parse(out.trim().replace(/^\uFEFF/,'')));}catch(e){reject(e);}
    });
    child.stdin.end(input?JSON.stringify(input):'','utf8');
  });
  return {child,promise};
}
class WindowsVoice {
  constructor(send){this.send=send;this.seq=0;this.active=null;this.voices=null;this.listPromise=null;}
  async list(){
    if(this.voices)return this.voices;
    if(!this.listPromise)this.listPromise=run(listScript,null,15000).promise.then(v=>{this.voices=Array.isArray(v)?v:[];return this.voices;}).catch(()=>{this.voices=[];return this.voices;}).finally(()=>{this.listPromise=null;});
    return this.listPromise;
  }
  stop(){this.seq++;const old=this.active;this.active=null;if(old)old.child.kill();return {ok:true};}
  payload(input,voices,probe=false){
    const text=typeof input?.text==='string'?input.text.trim().slice(0,6000):'';
    const rate=Math.max(.5,Math.min(2,Number(input?.rate)||1)),pitch=Math.max(.5,Math.min(2,Number(input?.pitch)||1));
    return {text,rate,pitch,sapiRate:Math.max(-10,Math.min(10,Math.round(Math.log2(rate)*10))),gender:desired(input?.speaker),candidates:voiceCandidates(voices,input?.speaker,input?.voiceId).slice(0,12),probe};
  }
  async probe(speaker){
    const voices=await this.list(),input=this.payload({speaker,text:'Bonjour, je suis NeuroCore.',pitch:1,rate:1},voices,true);
    if(!input.candidates.length)throw Error('Aucune voix Windows');
    return run(speakScript,input,30000).promise;
  }
  async speak(input){
    this.stop();const seq=this.seq;
    const voices=await this.list();
    if(seq!==this.seq)return {spoken:false,reason:'stop'};
    const payload=this.payload(input,voices);
    if(!payload.text||!payload.candidates.length)return {spoken:false,reason:'missing-voice'};
    const id='win-'+seq, {child,promise}=run(speakScript,payload,120000);
    this.active={child,id};
    this.send({id,state:'start'});
    promise.then(result=>{
      if(this.active?.id!==id)return;
      this.active=null;this.send({id,state:'done',...result});
    }).catch(error=>{
      if(this.active?.id!==id)return;
      this.active=null;this.send({id,state:'error',reason:String(error.message).slice(0,400)});
    });
    const v=payload.candidates[0];
    return {spoken:true,id,gender:v.gender,lang:v.lang,voice:v.name,fallback:v.gender!==payload.gender};
  }
}
module.exports={WindowsVoice,selectVoice,voiceCandidates};
