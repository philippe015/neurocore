'use strict';
const fs = require('node:fs');
const path = require('node:path');
const src = path.resolve(__dirname, '../www');
const dst = path.join(__dirname, 'www');
const files = ['index.html','neurocore.js','immersion.js','planet.js'];
// Copier les fichiers originaux de l'APK, sans réécrire le moteur ni le format de sauvegarde.
fs.rmSync(dst, {recursive:true,force:true});
fs.mkdirSync(dst, {recursive:true});
for (const file of files) fs.copyFileSync(path.join(src,file),path.join(dst,file));
let html = fs.readFileSync(path.join(dst,'index.html'),'utf8');
if (!html.includes('v1.70.0') || !html.includes('villageTrades')) throw Error('Source NeuroCore inattendue');
// Git Windows peut extraire les fichiers en CRLF ; les motifs sont définis en LF.
function patch(text, pairs){text=text.replace(/\r\n/g,'\n');for(const [from,to] of pairs){if(!text.includes(from))throw Error('Source vocale inattendue : '+from.slice(0,80));text=text.replace(from,to);}return text;}
const htmlPatches=[
  [
    "const gremlinVoice = new window.NeuroCore.GremlinVoice({",
    "const gremlinVoice = new window.NeuroCore.GremlinVoice({\n    nativePlugin:window.neurocoreWindowsVoice,"
  ],
  [
    "defOpt.textContent = 'Automatique (français prioritaire)';",
    "defOpt.textContent = 'Automatique · voix masculine (français prioritaire)';"
  ],
  [
    "nova.replaceChildren(new Option('Automatique · autre voix française si disponible',''));",
    "nova.replaceChildren(new Option('Automatique · voix féminine (français prioritaire)',''));"
  ],
  [
    "      sel.appendChild(opt);\n      nova.add(new Option(opt.textContent + (v.local === false ? ' · réseau' : ''),v.voiceURI));",
    "      opt.textContent += v.voiceURI.startsWith('onecore:') ? ' · Windows OneCore' : v.voiceURI.startsWith('sapi:') ? ' · SAPI' : ''; \n      if(v.gender==='male') sel.appendChild(opt);\n      if(v.gender==='female') nova.add(new Option(opt.textContent + (v.local === false ? ' · réseau' : ''),v.voiceURI));"
  ],
  [
    "    const local = gremlinVoice.voices.filter(v=>/^fr/i.test(v.lang) && v.local !== false);\n    const mainId = vp.voiceURI || local[0]?.voiceURI || '';\n    const alt = local.find(v=>v.voiceURI !== mainId);\n    const novaId = comp.voiceURI || alt?.voiceURI || (local.length ? mainId : '');",
    "    const choose=(gender,saved)=>{const options=gremlinVoice.voices.filter(v=>v.gender===gender); return options.find(v=>v.voiceURI===saved)||options.find(v=>/^fr[-_]FR$/i.test(v.lang))||options.find(v=>/^fr/i.test(v.lang))||options[0];};\n    const male=choose('male',vp.voiceURI), female=choose('female',comp.voiceURI);\n    const mainId=male?.voiceURI||'', novaId=female?.voiceURI||'';"
  ],
  [
    "    status.textContent = failed ? 'Lecture incomplète. Vérifie le moteur vocal Android et les voix françaises installées.'\n      : !played ? 'Les deux voix sont coupées.'\n      : mainId === novaId ? 'Même voix de base, hauteur et débit personnalisables.' : 'Lecture terminée.';",
    "    status.textContent = failed ? 'Lecture incomplète. Vérifie la sortie audio Windows et les voix installées.'\n      : !played ? 'Les deux voix sont coupées.'\n      : 'Lecture terminée · Gizemo : '+(male?.name||'voix de secours grave')+' · Nova : '+(female?.name||'voix de secours aiguë')+((!male||!female)?' · Une voix homme/femme manque dans Windows.':(male&&!/^fr/i.test(male.lang)||female&&!/^fr/i.test(female.lang))?' · Voix française à installer.':'');"
  ],
  [
    "engine.gremlin.setVoicePrefs({rate:0.80, pitch:1.05});\n    engine.companion.setPrefs({rate:1.00, pitch:1.38});",
    "engine.gremlin.setVoicePrefs({rate:0.85, pitch:1.00});\n    engine.companion.setPrefs({rate:0.95, pitch:1.00});"
  ]
];
const enginePatches=[
  [
    "  class GremlinVoice {",
    "  // Windows-only voice classification for browser fallback.\n  function windowsVoiceGender(v) {\n    const declared=String(v.gender||'').toLowerCase();\n    if(declared==='male'||declared==='female')return declared;\n    const name=String(v.name||v.voiceURI||'').toLowerCase();\n    if(/\\b(hortense|julie|zira|hazel|susan|catherine|caroline|marie|denise|sylvie|helene|hélène|audrey|amelie|amélie|virginie|coralie|sonia|aria|jenny|female)\\b/.test(name))return 'female';\n    if(/\\b(paul|david|mark|george|james|thomas|henri|fran[cç]ois|guillaume|remy|rémy|antoine|guy|male)\\b/.test(name))return 'male';\n    return '';\n  }\n  class GremlinVoice {"
  ],
  [
    "if (this.backend === 'android-native') return 'Voix Android native';",
    "if (this.backend === 'android-native') return 'Voix Windows native (SAPI)';"
  ],
  [
    "local: v.local !== false,\n            name: String(v.name || v.voiceURI || 'Voix Android'),",
    "local: v.local !== false,\n            gender: windowsVoiceGender(v),\n            name: String(v.name || v.voiceURI || 'Voix Windows'),"
  ],
  [
    "name: String(v.name || 'Voix'),\n            lang: String(v.lang || ''),",
    "name: String(v.name || 'Voix'),\n            local: v.localService !== false,\n            gender: windowsVoiceGender(v),\n            lang: String(v.lang || ''),"
  ],
  [
    "{ text: clean, lang, rate, pitch, voiceId: voiceURI, voice: voiceURI }",
    "{ text: clean, lang, rate, pitch, voiceId: voiceURI, voice: voiceURI, speaker:this.currentSpeaker }"
  ],
  [
    "          let chosen = null;\n          if (voiceURI) chosen = allVoices.find(v => v.voiceURI === voiceURI || v.name === voiceURI) || null;\n          if (!chosen) chosen = allVoices.find(v => /^fr[-_]?FR/i.test(v.lang || '')) || allVoices.find(v => /^fr/i.test(v.lang || '')) || null;\n          if (chosen) utt.voice = chosen;",
    "          const gender=this.currentSpeaker==='nova'?'female':'male';\n          const compatible=allVoices.filter(v=>windowsVoiceGender(v)===gender);\n          const french=allVoices.find(v=>/^fr/i.test(v.lang||''));\n          const chosen=compatible.find(v=>v.voiceURI===voiceURI||v.name===voiceURI)||compatible.find(v=>/^fr[-_]FR$/i.test(v.lang||''))||compatible.find(v=>/^fr/i.test(v.lang||''))||compatible[0]||french||allVoices[0];\n          if(chosen){utt.voice=chosen;utt.lang=chosen.lang||lang;}\n          if(!chosen||windowsVoiceGender(chosen)!==gender)utt.pitch=gender==='male'?Math.min(pitch,0.72):Math.max(pitch,1.35);"
  ],
  [
    "}, completion ? Math.max(15000, estMs*2) : estMs);",
    "}, Math.max(30000,estMs*4));"
  ]
];
html=patch(html,htmlPatches).replaceAll('v1.70.0','v1.70.2');
fs.writeFileSync(path.join(dst,'index.html'),html);
const enginePath=path.join(dst,'neurocore.js');
fs.writeFileSync(enginePath,patch(fs.readFileSync(enginePath,'utf8'),enginePatches));
console.log('NeuroCore Windows 1.70.2 : voix homme/femme, moteur de simulation Android conservé.');
