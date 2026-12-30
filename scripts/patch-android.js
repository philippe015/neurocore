#!/usr/bin/env node
'use strict';

/**
 * NeuroCore — ajuste le projet Android généré par « npx cap add android ».
 * Idempotent (le relancer ne change plus rien).
 *
 *  1. Vérifie que www/index.html et www/neurocore.js existent et sont valides.
 *  2. android/app/build.gradle : applicationId "fr.neurocore.app",
 *     versionCode 82, versionName "1.72.0".
 *  3. android/variables.gradle : minSdkVersion 23, compileSdkVersion 35,
 *     targetSdkVersion 35.
 *  4. android/app/src/main/AndroidManifest.xml : conserve INTERNET,
 *     android:allowBackup="false", et ajoute <queries> pour TTS_SERVICE.
 *  5. Installe GremlinNativePlugin.java et l'enregistre dans MainActivity.java.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP_ID = 'fr.neurocore.app';
const VERSION_CODE = 82;
const VERSION_NAME = '1.72.0';
const SDK = { minSdkVersion: 23, compileSdkVersion: 35, targetSdkVersion: 35 };

const changes = [];
const errors = [];

function read(rel) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) {
    errors.push('Fichier introuvable : ' + rel);
    return null;
  }
  return fs.readFileSync(p, 'utf8');
}

function writeIfChanged(rel, before, after) {
  if (before !== after) {
    const full = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, after);
    changes.push(rel);
  }
}

function replaceRequired(rel, text, re, replacement, label) {
  if (!re.test(text)) {
    errors.push(rel + ' : motif introuvable pour ' + label);
    return text;
  }
  return text.replace(re, replacement);
}

// 1. Fichiers web -----------------------------------------------------------
function checkWeb() {
  const html = read('www/index.html');
  const js = read('www/neurocore.js');
  if (html !== null) {
    if (!/<html[\s>]/i.test(html) || !/<\/html>/i.test(html)) {
      errors.push('www/index.html : structure HTML incomplète');
    }
    if (!/<script\s+src=["']neurocore\.js["']/.test(html)) {
      errors.push('www/index.html : <script src="neurocore.js"> introuvable');
    }
    const inline = html.match(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi) || [];
    inline.forEach((block, i) => {
      const code = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
      try {
        new Function(code);
      } catch (e) {
        errors.push('www/index.html : erreur de syntaxe dans le script intégré n°' + (i + 1) + ' : ' + e.message);
      }
    });
  }
  if (js !== null) {
    if (js.trim().length < 1000) errors.push('www/neurocore.js : fichier vide ou tronqué');
    try {
      new Function(js);
    } catch (e) {
      errors.push('www/neurocore.js : erreur de syntaxe : ' + e.message);
    }
  }
  if (html !== null && js !== null) {
    console.log('www/ : index.html (' + html.length + ' caractères) et neurocore.js (' + js.length + ' caractères) OK');
  }
}

// 2. app/build.gradle ------------------------------------------------------
function patchAppGradle() {
  const rel = 'android/app/build.gradle';
  const before = read(rel);
  if (before === null) return;
  let t = before;
  t = replaceRequired(rel, t, /applicationId\s+["'][^"']*["']/, 'applicationId "' + APP_ID + '"', 'applicationId');
  t = replaceRequired(rel, t, /versionCode\s+\d+/, 'versionCode ' + VERSION_CODE, 'versionCode');
  t = replaceRequired(rel, t, /versionName\s+["'][^"']*["']/, 'versionName "' + VERSION_NAME + '"', 'versionName');
  if (!t.includes('NEUROCORE_STABLE_SIGNING')) {
    const signingBlock = [
      '    // NEUROCORE_STABLE_SIGNING : clé fixe via variables CI (repli debug local sinon)',
      '    signingConfigs {',
      '        neurocoreStable {',
      '            def ksPath = System.getenv("KEYSTORE_PATH")',
      '            if (ksPath != null && !ksPath.isEmpty()) {',
      '                storeFile file(ksPath)',
      '                storeType "PKCS12"',
      '                storePassword System.getenv("KEYSTORE_PASSWORD")',
      '                keyAlias System.getenv("KEY_ALIAS")',
      '                keyPassword System.getenv("KEY_PASSWORD")',
      '            }',
      '        }',
      '    }',
      '    buildTypes {',
      '        debug {',
      '            def ksPath = System.getenv("KEYSTORE_PATH")',
      '            if (ksPath != null && !ksPath.isEmpty()) {',
      '                signingConfig signingConfigs.neurocoreStable',
      '            }',
      '        }'
    ].join('\n');
    t = replaceRequired(rel, t, /    buildTypes \{/, signingBlock, 'signingConfigs / buildTypes');
  }
  writeIfChanged(rel, before, t);
}

// 3. variables.gradle ------------------------------------------------------
function patchVariables() {
  const rel = 'android/variables.gradle';
  const before = read(rel);
  if (before === null) return;
  let t = before;
  for (const [key, value] of Object.entries(SDK)) {
    t = replaceRequired(rel, t, new RegExp(key + '\\s*=\\s*\\d+'), key + ' = ' + value, key);
  }
  writeIfChanged(rel, before, t);
}

// 4. AndroidManifest.xml ---------------------------------------------------
function patchManifest() {
  const rel = 'android/app/src/main/AndroidManifest.xml';
  const before = read(rel);
  if (before === null) return;
  let t = before;
  if (/android:allowBackup\s*=\s*["'][^"']*["']/.test(t)) {
    t = t.replace(/android:allowBackup\s*=\s*["'][^"']*["']/g, 'android:allowBackup="false"');
  } else if (/<application\b/.test(t)) {
    t = t.replace(/<application\b/, '<application\n        android:allowBackup="false"');
  } else {
    errors.push(rel + ' : balise <application> introuvable');
  }
  if (!/android\.permission\.INTERNET/.test(t)) {
    if (/<\/manifest>/.test(t)) {
      t = t.replace(/<\/manifest>/, '    <uses-permission android:name="android.permission.INTERNET" />\n</manifest>');
    } else {
      errors.push(rel + ' : balise </manifest> introuvable');
    }
  }
  if (!/android\.permission\.CAMERA/.test(t)) {
    if (/<\/manifest>/.test(t)) {
      t = t.replace(/<\/manifest>/, '    <uses-permission android:name="android.permission.CAMERA" />\n</manifest>');
    } else {
      errors.push(rel + ' : balise </manifest> introuvable pour permission CAMERA');
    }
  }
  if (!/android\.hardware\.camera/.test(t)) {
    if (/<\/manifest>/.test(t)) {
      t = t.replace(/<\/manifest>/, '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>');
    } else {
      errors.push(rel + ' : balise </manifest> introuvable pour uses-feature camera');
    }
  }
  if (!/android\.permission\.RECORD_AUDIO/.test(t)) {
    if (/<\/manifest>/.test(t)) {
      t = t.replace(/<\/manifest>/, '    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n</manifest>');
    } else {
      errors.push(rel + ' : balise </manifest> introuvable pour permission RECORD_AUDIO');
    }
  }
  if (!/android\.hardware\.microphone/.test(t)) {
    if (/<\/manifest>/.test(t)) {
      t = t.replace(/<\/manifest>/, '    <uses-feature android:name="android.hardware.microphone" android:required="false" />\n</manifest>');
    } else {
      errors.push(rel + ' : balise </manifest> introuvable pour uses-feature microphone');
    }
  }
  for(const permission of ['WAKE_LOCK','FOREGROUND_SERVICE','FOREGROUND_SERVICE_SPECIAL_USE','POST_NOTIFICATIONS']){
    if(!t.includes('android.permission.'+permission))t=t.replace('</manifest>','    <uses-permission android:name="android.permission.'+permission+'" />\n</manifest>');
  }
  if(!t.includes('.PlanetBackgroundService')){
    t=t.replace('</application>',`    <service android:name=".PlanetBackgroundService" android:exported="false" android:stopWithTask="true" android:foregroundServiceType="specialUse">
      <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="User-initiated continuous offline simulation while screen is off" />
    </service>
</application>`);
  }
  const desiredQueryEntries = [
    ['android.intent.action.TTS_SERVICE', '        <intent>\n            <action android:name="android.intent.action.TTS_SERVICE" />\n        </intent>'],
    ['android.speech.RecognitionService', '        <intent>\n            <action android:name="android.speech.RecognitionService" />\n        </intent>'],
    ['android.speech.action.RECOGNIZE_SPEECH', '        <intent>\n            <action android:name="android.speech.action.RECOGNIZE_SPEECH" />\n        </intent>'],
    ['com.google.android.googlequicksearchbox', '        <package android:name="com.google.android.googlequicksearchbox" />'],
    ['com.google.android.tts', '        <package android:name="com.google.android.tts" />'],
    ['com.google.android.as', '        <package android:name="com.google.android.as" />'],
  ];
  const missingQueries = desiredQueryEntries.filter(([needle]) => !t.includes(needle)).map(([, xml]) => xml);
  if (missingQueries.length > 0) {
    if (/<\/queries>/.test(t)) {
      t = t.replace(/<\/queries>/, missingQueries.join('\n') + '\n    </queries>');
    } else if (/<\/manifest>/.test(t)) {
      t = t.replace(/<\/manifest>/, '    <queries>\n' + missingQueries.join('\n') + '\n    </queries>\n</manifest>');
    } else {
      errors.push(rel + ' : balise </manifest> introuvable pour <queries> TTS/Speech');
    }
  }
  writeIfChanged(rel, before, t);
}

// 5. Plugin natif GremlinNativePlugin.java + MainActivity.java -------------
function patchNativePlugin() {
  const srcRel = 'android-native/GremlinNativePlugin.java';
  const dstRel = 'android/app/src/main/java/fr/neurocore/app/GremlinNativePlugin.java';
  const src = read(srcRel);
  if (src === null) return;
  const dstPath = path.join(ROOT, dstRel);
  const prevDst = fs.existsSync(dstPath) ? fs.readFileSync(dstPath, 'utf8') : null;
  writeIfChanged(dstRel, prevDst, src);

  for(const name of ['PlanetBackgroundPlugin.java','PlanetBackgroundService.java']){
    const from=read('android-native/'+name),to='android/app/src/main/java/fr/neurocore/app/'+name;
    if(from!==null){const target=path.join(ROOT,to);writeIfChanged(to,fs.existsSync(target)?fs.readFileSync(target,'utf8'):null,from);}
  }
  const mainRel = 'android/app/src/main/java/fr/neurocore/app/MainActivity.java';
  const before = read(mainRel);
  if (before === null) return;
  const patched = [
    'package fr.neurocore.app;',
    '',
    'import android.graphics.Color;',
    'import android.os.Bundle;',
    'import android.view.View;',
    'import android.view.Window;',
    'import androidx.core.graphics.Insets;',
    'import androidx.core.view.ViewCompat;',
    'import androidx.core.view.WindowCompat;',
    'import androidx.core.view.WindowInsetsCompat;',
    'import androidx.core.view.WindowInsetsControllerCompat;',
    'import com.getcapacitor.BridgeActivity;',
    '',
    'public class MainActivity extends BridgeActivity {',
    '    @Override',
    '    public void onCreate(Bundle savedInstanceState) {',
    '        registerPlugin(GremlinNativePlugin.class);',
    '        registerPlugin(PlanetBackgroundPlugin.class);',
    '        super.onCreate(savedInstanceState);',
    '',
    '        int darkBg = Color.parseColor("#0b0f14");',
    '        Window window = getWindow();',
    '        if (window != null) {',
    '            window.getDecorView().setBackgroundColor(darkBg);',
    '            WindowInsetsControllerCompat controller =',
    '                WindowCompat.getInsetsController(window, window.getDecorView());',
    '            if (controller != null) {',
    '                controller.setAppearanceLightStatusBars(false);',
    '                controller.setAppearanceLightNavigationBars(false);',
    '            }',
    '        }',
    '',
    '        final View contentView = findViewById(android.R.id.content);',
    '        if (contentView != null) {',
    '            contentView.setBackgroundColor(darkBg);',
    '            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {',
    '                Insets bars = windowInsets.getInsets(',
    '                    WindowInsetsCompat.Type.systemBars()',
    '                    | WindowInsetsCompat.Type.displayCutout()',
    '                    | WindowInsetsCompat.Type.ime()',
    '                );',
    '                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);',
    '                return WindowInsetsCompat.CONSUMED;',
    '            });',
    '            ViewCompat.requestApplyInsets(contentView);',
    '        }',
    '    }',
    '}',
    ''
  ].join('\n');
  writeIfChanged(mainRel, before, patched);
}

function verify() {
  const g = read('android/app/build.gradle') || '';
  const v = read('android/variables.gradle') || '';
  const m = read('android/app/src/main/AndroidManifest.xml') || '';
  const ma = read('android/app/src/main/java/fr/neurocore/app/MainActivity.java') || '';
  const pl = read('android/app/src/main/java/fr/neurocore/app/GremlinNativePlugin.java') || '';
  const checks = [
    ['applicationId ' + APP_ID, g.includes('applicationId "' + APP_ID + '"')],
    ['versionCode ' + VERSION_CODE, new RegExp('versionCode\\s+' + VERSION_CODE + '\\b').test(g)],
    ['versionName ' + VERSION_NAME, g.includes('versionName "' + VERSION_NAME + '"')],
    ['signingConfig fixe (NEUROCORE_STABLE_SIGNING)', g.includes('NEUROCORE_STABLE_SIGNING')],
    ['minSdkVersion ' + SDK.minSdkVersion, /minSdkVersion\s*=\s*23\b/.test(v)],
    ['compileSdkVersion ' + SDK.compileSdkVersion, /compileSdkVersion\s*=\s*35\b/.test(v)],
    ['targetSdkVersion ' + SDK.targetSdkVersion, /targetSdkVersion\s*=\s*35\b/.test(v)],
    ['service de veille', m.includes('.PlanetBackgroundService') && m.includes('specialUse') && ma.includes('registerPlugin(PlanetBackgroundPlugin.class)')],
    ['permission INTERNET', m.includes('android.permission.INTERNET')],
    ['allowBackup=false', /android:allowBackup="false"/.test(m)],
    ['permission CAMERA', m.includes('android.permission.CAMERA')],
    ['uses-feature camera (optional)', m.includes('android.hardware.camera')],
    ['permission RECORD_AUDIO', m.includes('android.permission.RECORD_AUDIO')],
    ['uses-feature microphone (optional)', m.includes('android.hardware.microphone')],
    ['queries TTS_SERVICE', m.includes('android.intent.action.TTS_SERVICE')],
    ['queries RecognitionService', m.includes('android.speech.RecognitionService')],
    ['queries RECOGNIZE_SPEECH', m.includes('android.speech.action.RECOGNIZE_SPEECH')],
    ['queries speech providers', m.includes('com.google.android.googlequicksearchbox')],
    ['GremlinNativePlugin.java présent', /@CapacitorPlugin\([\s\S]*?name\s*=\s*"GremlinNative"/.test(pl)],
    ['MainActivity.java enregistre GremlinNativePlugin', ma.includes('registerPlugin(GremlinNativePlugin.class)')],
    ['MainActivity.java applique les marges Android 15 (WindowInsetsCompat)', ma.includes('setOnApplyWindowInsetsListener')],
  ];
  for (const [label, ok] of checks) {
    console.log((ok ? '  OK   ' : '  FAIL ') + label);
    if (!ok) errors.push('Vérification échouée : ' + label);
  }
}

require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'stage-android.js')],{stdio:'inherit'});
require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'stage-background-android.js')],{stdio:'inherit'});
checkWeb();
if (!fs.existsSync(path.join(ROOT, 'android'))) {
  errors.push('Dossier android/ introuvable : lancez d\'abord « npx cap add android »');
} else {
  patchAppGradle();
  patchVariables();
  patchManifest();
  patchNativePlugin();
}

if (errors.length === 0) {
  console.log(changes.length ? 'Fichiers modifiés : ' + changes.join(', ') : 'Aucune modification nécessaire (déjà à jour)');
  verify();
}

if (errors.length) {
  console.error('patch-android : ' + errors.length + ' erreur(s)');
  errors.forEach((e) => console.error('  - ' + e));
  process.exit(1);
}
console.log('patch-android : terminé');


