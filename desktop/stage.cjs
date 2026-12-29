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
const html = fs.readFileSync(path.join(dst,'index.html'),'utf8');
if (!html.includes('v1.70.0') || !html.includes('villageTrades')) throw Error('Source NeuroCore inattendue');
console.log('NeuroCore Android 1.70.0 -> application Windows : 4 fichiers copiés.');
