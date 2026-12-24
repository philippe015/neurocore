#!/usr/bin/env node
'use strict';

/**
 * NeuroCore — ajuste le projet Android généré par « npx cap add android ».
 *
 * Exécuté dans la CI GitHub Actions après « npx cap add android » (et avant
 * « npx cap sync android ») ; peut aussi être relancé localement sans risque :
 * le script est idempotent (le relancer ne change plus rien).
 *
 *  1. Vérifie que www/index.html et www/neurocore.js existent et sont valides.
 *  2. android/app/build.gradle : applicationId "fr.neurocore.app",
 *     versionCode 2, versionName "1.1.0".
 *  3. android/variables.gradle : minSdkVersion 23, compileSdkVersion 35,
 *     targetSdkVersion 35 (valeurs de l'APK d'origine).
 *  4. android/app/src/main/AndroidManifest.xml : conserve
 *     android.permission.INTERNET et passe android:allowBackup="false".
 *
 * Code de sortie 1 en cas d'erreur (fichier manquant ou motif introuvable).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP_ID = 'fr.neurocore.app';
const VERSION_CODE = 2;
const VERSION_NAME = '1.1.0';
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
    fs.writeFileSync(path.join(ROOT, rel), after);
    changes.push(rel);
  }
}

/** Remplace avec un motif ; signale une erreur si le motif est absent. */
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
    // Vérifie la syntaxe des scripts intégrés.
    const inline = html.match(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi) || [];
    inline.forEach((block, i) => {
      const code = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
      try {
        new Function(code); // eslint-disable-line no-new-func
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
      console.log(rel + ' : permission INTERNET ajoutée');
    } else {
      errors.push(rel + ' : balise </manifest> introuvable');
    }
  }
  writeIfChanged(rel, before, t);
}

function verify() {
  const g = read('android/app/build.gradle') || '';
  const v = read('android/variables.gradle') || '';
  const m = read('android/app/src/main/AndroidManifest.xml') || '';
  const checks = [
    ['applicationId ' + APP_ID, g.includes('applicationId "' + APP_ID + '"')],
    ['versionCode ' + VERSION_CODE, new RegExp('versionCode\\s+' + VERSION_CODE + '\\b').test(g)],
    ['versionName ' + VERSION_NAME, g.includes('versionName "' + VERSION_NAME + '"')],
    ['minSdkVersion ' + SDK.minSdkVersion, /minSdkVersion\s*=\s*23\b/.test(v)],
    ['compileSdkVersion ' + SDK.compileSdkVersion, /compileSdkVersion\s*=\s*35\b/.test(v)],
    ['targetSdkVersion ' + SDK.targetSdkVersion, /targetSdkVersion\s*=\s*35\b/.test(v)],
    ['permission INTERNET', m.includes('android.permission.INTERNET')],
    ['allowBackup=false', /android:allowBackup="false"/.test(m)],
  ];
  for (const [label, ok] of checks) {
    console.log((ok ? '  OK   ' : '  FAIL ') + label);
    if (!ok) errors.push('Vérification échouée : ' + label);
  }
}

checkWeb();
if (!fs.existsSync(path.join(ROOT, 'android'))) {
  errors.push('Dossier android/ introuvable : lancez d\'abord « npx cap add android »');
} else {
  patchAppGradle();
  patchVariables();
  patchManifest();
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
