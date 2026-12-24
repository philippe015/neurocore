#!/usr/bin/env node
'use strict';

/**
 * NeuroCore — Apprentissage web automatique en ligne de commande (Node.js, sans dépendance).
 *
 *   node learn-web.js https://exemple.fr/page --max-pages 3 --brain brain.json
 *   node learn-web.js --wiki "Sécurité incendie" --lang fr --max-pages 3 --brain brain.json
 */

const fs = require('fs');
const path = require('path');
const NeuroCore = require('./neurocore.js');

function usage() {
  console.log([
    'NeuroCore v' + NeuroCore.VERSION + ' — Apprentissage web automatique (CLI)',
    '',
    'Utilisation :',
    '  node learn-web.js <URL> [options]',
    '  node learn-web.js --wiki "Sujet" [--lang fr|en] [options]',
    '',
    'Options :',
    '  --max-pages N       Nombre maximal de pages apprises (défaut 3, max 25)',
    '  --max-depth N       Profondeur maximale des liens suivis (défaut 2)',
    '  --delay MS          Délai poli entre deux chargements (défaut 400 ms)',
    '  --wiki "Sujet"      Mode Wikipédia (sujet ou titre d\'article)',
    '  --lang fr|en        Langue Wikipédia (défaut fr)',
    '  --brain chemin.json Charge le cerveau s\'il existe, puis le sauvegarde (écriture atomique)',
    '  --allow-external    Suit aussi les liens vers d\'autres domaines (mode URL)',
    '  --epochs N          Passes STDP par page (défaut 2)',
    '  --verbose           Affiche les détails de chaque événement',
    '  --help              Affiche cette aide'
  ].join('\n'));
}

function parseArgs(argv) {
  const a = { _: [], maxPages: 3, maxDepth: 2, delay: 400, lang: 'fr', wiki: null, brain: null, allowExternal: false, epochs: 2, verbose: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    const next = () => { i++; if (i >= argv.length) throw new Error('Valeur manquante après ' + t); return argv[i]; };
    if (t === '--max-pages') a.maxPages = parseInt(next(), 10);
    else if (t === '--max-depth') a.maxDepth = parseInt(next(), 10);
    else if (t === '--delay') a.delay = parseInt(next(), 10);
    else if (t === '--wiki') a.wiki = next();
    else if (t === '--lang') a.lang = next();
    else if (t === '--brain') a.brain = next();
    else if (t === '--epochs') a.epochs = parseInt(next(), 10);
    else if (t === '--allow-external') a.allowExternal = true;
    else if (t === '--verbose') a.verbose = true;
    else if (t === '--help' || t === '-h') a.help = true;
    else if (t.startsWith('--')) throw new Error('Option inconnue : ' + t);
    else a._.push(t);
  }
  return a;
}

function saveAtomic(file, text) {
  const abs = path.resolve(file);
  const tmp = abs + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, abs);
}

function f3(x) { return (x === null || x === undefined) ? '—' : Number(x).toFixed(3); }

async function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error('Erreur : ' + e.message); usage(); process.exit(2); }
  if (args.help || (!args.wiki && args._.length === 0)) { usage(); process.exit(args.help ? 0 : 2); }
  if (!Number.isFinite(args.maxPages) || args.maxPages < 1) args.maxPages = 3;
  if (!Number.isFinite(args.maxDepth) || args.maxDepth < 0) args.maxDepth = 2;
  if (!Number.isFinite(args.delay) || args.delay < 0) args.delay = 400;

  const engine = new NeuroCore.NeuroCoreEngine({ seed: 2026 });
  const vocabStart = engine.sequence.idToToken.length;
  if (args.brain && fs.existsSync(args.brain)) {
    try {
      engine.importBrain(fs.readFileSync(args.brain, 'utf8'));
      console.log('Cerveau chargé : ' + args.brain + ' (' + engine.sequence.idToToken.length + ' mots connus, ' + engine.web.totalPages + ' pages web déjà apprises)');
    } catch (e) {
      console.error('Impossible de lire le cerveau ' + args.brain + ' : ' + e.message);
      process.exit(1);
    }
  }
  const vocabBefore = engine.sequence.idToToken.length;

  const mode = args.wiki ? 'wikipedia' : 'url';
  const seed = args.wiki || args._[0];
  console.log('====================================================================');
  console.log('  NeuroCore v' + NeuroCore.VERSION + ' — Apprentissage web automatique');
  console.log('  Mode : ' + (mode === 'wikipedia' ? 'Wikipédia (' + args.lang + ')' : 'URL') + ' | Graine : ' + seed);
  console.log('  Pages max : ' + args.maxPages + ' | Profondeur max : ' + args.maxDepth + ' | Délai : ' + args.delay + ' ms');
  console.log('====================================================================');

  const controller = new AbortController();
  process.on('SIGINT', () => { console.log('\nArrêt demandé (Ctrl+C)…'); controller.abort(); });

  const summary = await engine.web.crawlAndLearn(seed, {
    mode,
    lang: args.lang,
    maxPages: args.maxPages,
    maxDepth: args.maxDepth,
    delayMs: args.delay,
    sameDomainOnly: !args.allowExternal,
    epochs: args.epochs,
    signal: controller.signal,
    onProgress: (ev) => {
      if (ev.type === 'fetching') {
        if (args.verbose) console.log('  → Chargement : ' + ev.url + ' (profondeur ' + ev.depth + ')');
      } else if (ev.type === 'learned') {
        const p = ev.page;
        console.log('  ✓ [' + ev.learned + '/' + ev.maxPages + '] ' + (p.title || '(sans titre)'));
        console.log('      ' + ev.url);
        console.log('      ' + p.words + ' mots · ' + p.sentences + ' phrases · surprise ' + f3(p.surpriseBefore) + ' → ' + f3(p.surpriseAfter) +
          ' · +' + p.newWords + ' nouveaux mots · ' + ev.queuedLinks + ' liens ajoutés à la file');
      } else if (ev.type === 'skipped') {
        console.log('  – Ignorée : ' + ev.url + ' (' + ev.reason + ')');
      } else if (ev.type === 'error') {
        console.log('  ✗ Erreur : ' + ev.url + ' — ' + ev.error);
      }
    }
  });

  console.log('--------------------------------------------------------------------');
  console.log('  Pages apprises : ' + summary.pagesLearned + ' | Mots ingérés : ' + summary.wordsLearned +
    ' | Ignorées : ' + summary.skipped.length + ' | Erreurs : ' + summary.errors.length + (summary.aborted ? ' | Interrompu' : ''));
  console.log('  Surprise moyenne des pages : ' + f3(summary.surpriseBeforeMean) + ' → ' + f3(summary.surpriseAfterMean));
  console.log('  Vocabulaire : ' + vocabBefore + ' → ' + engine.sequence.idToToken.length + ' mots' + (vocabStart !== vocabBefore ? '' : ''));
  console.log('  Historique web total : ' + engine.web.totalPages + ' pages, ' + engine.web.totalWords + ' mots');

  if (args.brain && summary.pagesLearned > 0) {
    try {
      saveAtomic(args.brain, engine.exportBrain());
      console.log('  Cerveau sauvegardé : ' + args.brain);
    } catch (e) {
      console.error('  Échec de sauvegarde : ' + e.message);
      process.exit(1);
    }
  } else if (args.brain) {
    console.log('  Aucune page apprise : cerveau non modifié.');
  }
  console.log('====================================================================');
  process.exit(summary.pagesLearned > 0 ? 0 : 1);
}

main().catch((e) => { console.error('Erreur inattendue : ' + (e && e.message)); process.exit(1); });
