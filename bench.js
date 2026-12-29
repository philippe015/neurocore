#!/usr/bin/env node
'use strict';

const assert = require('assert');
const NeuroCore = require('./neurocore.js');
const { extractTextFromHtml } = NeuroCore;

const {
  SeededRNG,
  SpikingNetwork,
  SequenceLearner,
  PatternLearner,
  AnomalyDetector,
  AutonomousAgent,
  NeuroCoreEngine,
  generateShapeGrid,
  WebLearner
} = NeuroCore;

function pct(v) { return (v * 100).toFixed(1) + '%'; }

console.log('====================================================================');
console.log('  NeuroCore v' + NeuroCore.VERSION + ' — Suite de benchmarks d\'auto-apprentissage SNN');
console.log('  (Graines déterministes · Zéro rétropropagation · Zéro triche)');
console.log('====================================================================\n');

let allPassed = true, checksRun = 0;
function check(name, cond, detail) {
  checksRun++;
  const status = cond ? 'PASS' : 'FAIL';
  if (!cond) allPassed = false;
  console.log('  [' + status + '] ' + name + (detail ? ' — ' + detail : ''));
}

/* ---------------------------------------------------------------------------
 * TEST 1 : Apprentissage séquentiel non supervisé (Texte français par STDP)
 * --------------------------------------------------------------------------- */
console.log('TEST 1 — Apprentissage séquentiel non supervisé (SequenceLearner / STDP)');
{
  const corpus = [
    'le capteur incendie detecte une fumee dense dans le couloir nord.',
    'le poste central declenche une alarme sonore et verrouille les portes.',
    'la ronde de nuit verifie chaque issue de secours et le tableau electrique.',
    'le systeme neuronal renforce ses synapses actives par plasticite locale.',
    'chaque potentiel d action propage un signal electrique vers les neurones voisins.'
  ].join(' ');

  const unseen = 'un dauphin violet calcule une pyramide galactique sur mars.';

  const seq = new SequenceLearner({ seed: 101 });
  const before = seq.evaluate(corpus);

  // Apprentissage en ligne purement par STDP + délais axonaux + bourgeonnement
  seq.learnSequence(corpus, { epochs: 6 });

  const after = seq.evaluate(corpus);
  const unseenEval = seq.evaluate(unseen);

  console.log('  Avant STDP : Top-1 = ' + pct(before.top1) + ', Top-3 = ' + pct(before.top3) + ', Surprise = ' + before.meanSurprise.toFixed(3));
  console.log('  Après STDP : Top-1 = ' + pct(after.top1) + ', Top-3 = ' + pct(after.top3) + ', Surprise = ' + after.meanSurprise.toFixed(3));
  console.log('  Phrase inconnue : Surprise = ' + unseenEval.meanSurprise.toFixed(3) + ' (vs apprise ' + after.meanSurprise.toFixed(3) + ')');

  check('Amélioration Top-1 > +60 pts', after.top1 - before.top1 >= 0.60, pct(before.top1) + ' -> ' + pct(after.top1));
  check('Top-3 après apprentissage >= 85%', after.top3 >= 0.85, pct(after.top3));
  check('Surprise apprise nettement inférieure à phrase inconnue', after.meanSurprise < unseenEval.meanSurprise - 0.25);
}
console.log('');

/* ---------------------------------------------------------------------------
 * TEST 2 : Clustering non supervisé de motifs 2D 12x12 (WTA + STDP)
 * --------------------------------------------------------------------------- */
console.log('TEST 2 — Clustering non supervisé 2D 12x12 (PatternLearner / WTA + STDP)');
{
  const shapes = ['+', 'O', '/', 'T'];
  const rngData = new SeededRNG(777);

  // Jeu de test bruité JAMAIS vu pendant l'entraînement (10% de pixels inversés)
  const testSet = [];
  for (let s = 0; s < shapes.length; s++) {
    for (let k = 0; k < 15; k++) {
      testSet.push({ shape: shapes[s], grid: generateShapeGrid(shapes[s], rngData, 0.10) });
    }
  }

  function evalPurity(learner, dataset) {
    const clusterVotes = new Map();
    for (let i = 0; i < dataset.length; i++) {
      const pred = learner.classify(dataset[i].grid);
      const cid = pred.clusterId;
      if (!clusterVotes.has(cid)) clusterVotes.set(cid, {});
      const map = clusterVotes.get(cid);
      map[dataset[i].shape] = (map[dataset[i].shape] || 0) + 1;
    }
    let correct = 0;
    const distinctWinners = new Set();
    for (const [cid, counts] of clusterVotes.entries()) {
      let bestShape = '';
      let bestCount = 0;
      for (const sh of Object.keys(counts)) {
        if (counts[sh] > bestCount) { bestCount = counts[sh]; bestShape = sh; }
      }
      correct += bestCount;
      distinctWinners.add(bestShape);
    }
    return {
      purity: correct / dataset.length,
      clustersUsed: clusterVotes.size,
      shapesSeparated: distinctWinners.size
    };
  }

  const pat = new PatternLearner({ seed: 202, numClusters: 12 });
  const before = evalPurity(pat, testSet);

  // Entraînement NON SUPERVISÉ (aucune étiquette fournie) sur des variantes bruitées
  const rngTrain = new SeededRNG(888);
  for (let epoch = 0; epoch < 12; epoch++) {
    // Ordre mélangé
    const order = [0, 1, 2, 3];
    for (let i = order.length - 1; i > 0; i--) {
      const j = rngTrain.int(0, i);
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    for (let o = 0; o < order.length; o++) {
      const grid = generateShapeGrid(shapes[order[o]], rngTrain, 0.08);
      pat.trainPattern(grid);
    }
  }

  const after = evalPurity(pat, testSet);

  console.log('  Avant WTA+STDP : Pureté = ' + pct(before.purity) + ' (' + before.clustersUsed + ' clusters actifs, ' + before.shapesSeparated + '/4 formes séparées)');
  console.log('  Après WTA+STDP : Pureté = ' + pct(after.purity) + ' (' + after.clustersUsed + ' clusters actifs, ' + after.shapesSeparated + '/4 formes séparées)');

  check('Pureté sur échantillons bruités inédits >= 85%', after.purity >= 0.85, pct(after.purity));
  check('Amélioration pureté significative', after.purity > before.purity + 0.25, pct(before.purity) + ' -> ' + pct(after.purity));
  check('4/4 formes distinctement séparées sans étiquettes', after.shapesSeparated === 4, after.shapesSeparated + '/4');
}
console.log('');

/* ---------------------------------------------------------------------------
 * TEST 3 : Détection d'anomalies en ligne (Codage gaussien + STDP)
 * --------------------------------------------------------------------------- */
console.log('TEST 3 — Détection d\'anomalies sur flux numérique (AnomalyDetector)');
{
  const det = new AnomalyDetector({ seed: 303, minVal: 0, maxVal: 100 });
  const rng = new SeededRNG(505);

  // Phase de chauffe : flux normal sinusoïdal autour de 50 (+/- 8)
  for (let i = 0; i < 60; i++) {
    const v = 50 + 8 * Math.sin(i * 0.35) + rng.gaussian() * 1.5;
    det.observe(v, { learn: true });
  }

  // Phase d'évaluation : 80 points normaux + 12 pics d'anomalie injectés
  const anomalyIndices = new Set([6, 14, 21, 29, 36, 44, 51, 58, 65, 72, 79, 85]);
  let tp = 0, fp = 0, fn = 0, tn = 0;
  let normSurpriseSum = 0, normCount = 0;
  let anomSurpriseSum = 0, anomCount = 0;

  for (let i = 0; i < 92; i++) {
    const isTrueAnom = anomalyIndices.has(i);
    let v;
    if (isTrueAnom) {
      v = (i % 2 === 0) ? (92 + rng.range(0, 8)) : (3 + rng.range(0, 6));
    } else {
      v = 50 + 8 * Math.sin((60 + i) * 0.35) + rng.gaussian() * 1.5;
    }
    const res = det.observe(v, { learn: true });
    if (isTrueAnom) {
      anomSurpriseSum += res.surprise;
      anomCount++;
      if (res.isAnomaly) tp++; else fn++;
    } else {
      normSurpriseSum += res.surprise;
      normCount++;
      if (res.isAnomaly) fp++; else tn++;
    }
  }

  const precision = (tp + fp) > 0 ? tp / (tp + fp) : 0;
  const recall = (tp + fn) > 0 ? tp / (tp + fn) : 0;
  const normMean = normSurpriseSum / normCount;
  const anomMean = anomSurpriseSum / anomCount;

  console.log('  Surprise moyenne normale : ' + normMean.toFixed(3) + ' | Surprise anomalies : ' + anomMean.toFixed(3));
  console.log('  TP=' + tp + ' FP=' + fp + ' FN=' + fn + ' TN=' + tn + ' | Précision = ' + pct(precision) + ', Rappel = ' + pct(recall));

  check('Surprise anomalies >> surprise normale', anomMean > normMean + 0.35, normMean.toFixed(3) + ' vs ' + anomMean.toFixed(3));
  check('Précision >= 85% et Rappel >= 85%', precision >= 0.85 && recall >= 0.85, 'P=' + pct(precision) + ' R=' + pct(recall));
}
console.log('');

/* ---------------------------------------------------------------------------
 * TEST 4 : Agent autonome R-STDP en boucle fermée (Zéro pathfinding)
 * --------------------------------------------------------------------------- */
console.log('TEST 4 — Agent autonome R-STDP en boucle fermée (AutonomousAgent)');
{
  // Phase 1 : 250 pas sur réseau naïf (AVANT apprentissage R-STDP)
  const naiveAgent = new AutonomousAgent({ seed: 404 });
  let earlyGoals = 0, earlyWalls = 0;
  for (let i = 0; i < 250; i++) {
    const r = naiveAgent.step({ learn: false });
    if (r.reachedGoal) earlyGoals++;
    if (r.hitWall) earlyWalls++;
  }

  // Phase 2 : apprentissage continu R-STDP en boucle fermée (1500 pas)
  const agent = new AutonomousAgent({ seed: 404 });
  for (let i = 0; i < 1500; i++) {
    agent.step({ learn: true });
  }

  // Phase 3 : 250 pas d'évaluation APRÈS apprentissage R-STDP
  let lateGoals = 0, lateWalls = 0;
  for (let i = 0; i < 250; i++) {
    const r = agent.step({ learn: true });
    if (r.reachedGoal) lateGoals++;
    if (r.hitWall) lateWalls++;
  }

  console.log('  Avant R-STDP (250 pas naïfs) : Cibles atteintes = ' + earlyGoals + ', Collisions mur = ' + earlyWalls);
  console.log('  Après R-STDP (250 pas)       : Cibles atteintes = ' + lateGoals + ', Collisions mur = ' + lateWalls);

  check('Cibles atteintes nettement en hausse', lateGoals >= earlyGoals + 15 && lateGoals >= 20, earlyGoals + ' -> ' + lateGoals);
  check('Collisions mur nettement réduites', lateWalls <= earlyWalls * 0.45, earlyWalls + ' -> ' + lateWalls);
}
console.log('');

/* ---------------------------------------------------------------------------
 * TEST 5 : Stabilité biologique & plasticité structurelle sur 5 000+ ticks
 * --------------------------------------------------------------------------- */
console.log('TEST 5 — Stabilité biologique & plasticité structurelle (5 000+ ticks)');
{
  const net = new SpikingNetwork({
    seed: 505,
    tauM: 8.0,
    vBase: 1.0,
    thetaPlus: 0.10,
    tauTheta: 60.0,
    aPlus: 0.03,
    aMinus: 0.025,
    wMax: 1.5,
    maxDelay: 5,
    maxSynapses: 500,
    pruneThreshold: 0.05,
    pruneMinAge: 80,
    sproutThreshold: 0.18,
    sproutWeight: 0.12,
    structuralInterval: 50
  });

  // 20 neurones excitateurs + 4 inhibiteurs (Loi de Dale)
  for (let i = 0; i < 20; i++) net.addNeuron({ type: 'E', group: 'exc', homeostatic: true });
  for (let i = 0; i < 4; i++) net.addNeuron({ type: 'I', group: 'inh', homeostatic: false });

  // Connectivité initiale sparse incluant des synapses faibles (candidates à l'élagage)
  for (let i = 0; i < 20; i++) {
    for (let j = 0; j < 20; j++) {
      if (i === j) continue;
      const r = net.rng.next();
      if (r < 0.25) {
        net.addSynapse(i, j, {
          w: r < 0.10 ? 0.015 : net.rng.range(0.15, 0.45),
          delay: net.rng.int(1, 5),
          plastic: true
        });
      }
    }
    // Boucle E <-> I
    const inhIdx = 20 + (i % 4);
    net.addSynapse(i, inhIdx, { w: 0.45, delay: 1, plastic: false });
    net.addSynapse(inhIdx, i, { w: 0.55, delay: 1, plastic: false });
  }

  net.sproutRules.push({ preGroup: 'exc', postGroup: 'exc', delayMin: 1, delayMax: 5, modulatory: false, wMax: 1.5 });

  let badNum = false;
  let maxWSeen = 0;
  for (let t = 0; t < 5500; t++) {
    const ext = new Float64Array(24);
    // Stimulation en rafales sur un sous-ensemble tournant de neurones
    const base = Math.floor(t / 40) % 20;
    ext[base] = 1.3;
    ext[(base + 1) % 20] = 1.1;
    ext[(base + 2) % 20] = 0.8;
    net.step(ext, { learn: true, structural: true });

    if (t % 250 === 0) {
      for (let i = 0; i < net.neurons.length; i++) {
        const n = net.neurons[i];
        if (!Number.isFinite(n.v) || !Number.isFinite(n.theta)) badNum = true;
      }
      for (let i = 0; i < net.synapses.length; i++) {
        const s = net.synapses[i];
        if (!s.alive) continue;
        if (!Number.isFinite(s.w) || s.w < 0 || s.w > s.wMax + 1e-6) badNum = true;
        if (s.w > maxWSeen) maxWSeen = s.w;
      }
    }
  }

  const tel = net.getTelemetry();
  console.log('  Ticks = ' + tel.ticks + ' | Taux moyen = ' + tel.firingRateHz.toFixed(1) + ' Hz | Poids max = ' + maxWSeen.toFixed(3));
  console.log('  Synapses vivantes = ' + tel.synapsesAlive + ' | Élaguées (pruned) = ' + tel.synapsesPruned + ' | Créées (sprouted) = ' + tel.synapsesSprouted);

  check('Zéro NaN / Infinity et poids strictement bornés', !badNum && maxWSeen <= 1.5 + 1e-6);
  check('Taux de décharge borné et physiologique (1..250 Hz)', tel.firingRateHz >= 1 && tel.firingRateHz <= 250, tel.firingRateHz.toFixed(1) + ' Hz');
  check('Plasticité structurelle réelle (pruned > 0 et sprouted > 0)', tel.synapsesPruned > 0 && tel.synapsesSprouted > 0, 'pruned=' + tel.synapsesPruned + ', sprouted=' + tel.synapsesSprouted);
}
console.log('');

/* ---------------------------------------------------------------------------
 * TEST 6 : Persistance exacte aller-retour JSON (exportBrain -> importBrain)
 * --------------------------------------------------------------------------- */
console.log('TEST 6 — Persistance JSON complète aller-retour (exportBrain / importBrain)');
{
  const engineA = new NeuroCoreEngine({ seed: 2026 });
  engineA.sequence.learnSequence('le reseau neuronal apprend vite et retient les sequences.', { epochs: 4 });
  const rng = new SeededRNG(99);
  engineA.pattern.trainPattern(generateShapeGrid('+', rng, 0.05));
  engineA.pattern.setClusterLabel(engineA.pattern.lastWinner, 'Croix');
  for (let i = 0; i < 20; i++) engineA.anomaly.observe(50 + Math.sin(i * 0.4) * 5, { learn: true });
  for (let i = 0; i < 40; i++) engineA.agent.step({ learn: true });

  const json = engineA.exportBrain();
  const engineB = new NeuroCoreEngine({ seed: 9999 });
  engineB.importBrain(json);

  // Vérifie prédictions identiques
  const predSeqA = engineA.sequence.predictNext('le reseau', 3);
  const predSeqB = engineB.sequence.predictNext('le reseau', 3);

  const probeGrid = generateShapeGrid('+', new SeededRNG(12), 0.05);
  const predPatA = engineA.pattern.classify(probeGrid);
  const predPatB = engineB.pattern.classify(probeGrid);

  const predAnoA = engineA.anomaly.observe(95, { learn: false });
  const predAnoB = engineB.anomaly.observe(95, { learn: false });

  const stepAgA = engineA.agent.step({ learn: false });
  const stepAgB = engineB.agent.step({ learn: false });

  const eqSeq = JSON.stringify(predSeqA) === JSON.stringify(predSeqB);
  const eqPat = JSON.stringify(predPatA) === JSON.stringify(predPatB);
  const eqAno = JSON.stringify(predAnoA) === JSON.stringify(predAnoB);
  const eqAg  = JSON.stringify(stepAgA) === JSON.stringify(stepAgB);

  console.log('  Taille JSON exporté : ' + (json.length / 1024).toFixed(1) + ' Ko');
  console.log('  Égalité exacte : Sequence=' + eqSeq + ', Pattern=' + eqPat + ', Anomaly=' + eqAno + ', Agent=' + eqAg);

  check('Prédictions 100% identiques après exportBrain -> importBrain', eqSeq && eqPat && eqAno && eqAg);
}


/* ---------------------------------------------------------------------------
 * TEST 7 : Apprentissage web automatique (WebLearner) sur serveur local
 * --------------------------------------------------------------------------- */
async function test7() {
  console.log('TEST 7 — Apprentissage web automatique (WebLearner, serveur HTTP local)');
  const http = require('http');
  const pages = {
    '/': {
      title: 'Poste de sécurité &amp; incendie',
      body: '<p>Le poste de sécurité surveille les alarmes incendie pendant toute la nuit.</p>' +
        '<p>L\'agent de sécurité vérifie chaque issue de secours avant la fermeture du bâtiment.</p>' +
        '<p>La ronde de nuit contrôle le tableau électrique et le désenfumage de l\'entrepôt.</p>',
      links: '<a href="page2.html">Rondes</a> <a href="/page2.html#section">Doublon</a> <a href="javascript:alert(\'piege\')">Piège</a> <a href="mailto:test@exemple.fr">Courriel</a> <a href="doc.pdf">PDF</a> <a href="https://externe.example.org/">Externe</a>'
    },
    '/page2.html': {
      title: 'Rondes de nuit',
      body: '<p>La ronde de nuit contrôle le tableau électrique et le désenfumage de l\'entrepôt.</p>' +
        '<p>Le chef de poste répartit les agents de sécurité entre le jour et la nuit.</p>' +
        '<p>Chaque anomalie est notée dans la main courante du poste de sécurité.</p>',
      links: '<a href="/">Accueil</a> <a href="page3.html">Alarme</a>'
    },
    '/page3.html': {
      title: 'Alarme incendie',
      body: '<p>Quand une alarme incendie se déclenche, l\'agent lève le doute immédiatement.</p>' +
        '<p>Le poste de sécurité prévient les secours si la fumée est confirmée dans le bâtiment.</p>' +
        '<p>L\'évacuation des occupants commence dès que l\'alarme générale retentit.</p>',
      links: '<a href="sous/page4.html">Évacuation</a> <a href="../page2.html">Rondes</a>'
    },
    '/sous/page4.html': {
      title: 'Évacuation',
      body: '<p>L\'évacuation des occupants commence dès que l\'alarme générale retentit.</p>' +
        '<p>Les issues de secours doivent rester dégagées pendant toute l\'évacuation du bâtiment.</p>' +
        '<p>Le point de rassemblement accueille les occupants évacués loin du bâtiment.</p>',
      links: '<a href="/page3.html">Alarme</a>'
    }
  };
  const hits = [];
  const server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    hits.push(p);
    const pg = pages[p];
    if (!pg) { res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<p>Page introuvable sur ce serveur de test.</p>'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!DOCTYPE html><html lang="fr"><head><title>' + pg.title + '</title>' +
      '<style>.menu { color: stylegarbage; } body { font-size: 14px; }</style>' +
      '<script>var scriptgarbage = "alertesecrete"; function piege(){ window.location = "javascript:void(0)"; }</script>' +
      '</head><body><header><a href="/">En-tête du site</a></header><nav><a href="/">Accueil</a> <a href="/page2.html">Menu</a> | <a href="#">Contact</a></nav>' +
      '<!-- commentaire caché : commentairegarbage -->' +
      '<main><h1>' + pg.title + '</h1>' + pg.body + '<p>' + pg.links + '</p></main>' +
      '<aside>Barre latérale&nbsp;: liens divers</aside><footer>Pied de page &copy; 2026</footer></body></html>');
  });

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const base = 'http://127.0.0.1:' + port + '/';

    const engine = new NeuroCoreEngine({ seed: 2026 });
    const events = [];
    const t0 = Date.now();
    const summary = await engine.web.crawlAndLearn(base, {
      maxPages: 4, maxDepth: 3, delayMs: 0,
      onProgress: (ev) => events.push(ev)
    });
    const elapsed = Date.now() - t0;

    const learnedUrls = summary.learned.map(p => p.displayUrl.replace(base, '/'));
    const vocab = engine.sequence.idToToken.map(e => e.token);
    const garbage = ['scriptgarbage', 'stylegarbage', 'alertesecrete', 'commentairegarbage', 'javascript', 'piege'].filter(g => vocab.includes(g));
    const trapVisited = engine.web.visitedUrls.some(u => /javascript:|mailto:|\.pdf|externe\.example/.test(u));
    const uniqueHits = new Set(hits);
    const crawlHits = hits.length;

    console.log('  Pages apprises : ' + summary.pagesLearned + ' (' + learnedUrls.join(', ') + ') en ' + elapsed + ' ms');
    console.log('  Requêtes serveur : ' + hits.length + ' (' + [...uniqueHits].join(', ') + ') | Liens piégés/externes visités : ' + trapVisited);
    console.log('  Vocabulaire : ' + vocab.length + ' mots | Résidus script/style/piège : ' + (garbage.length ? garbage.join(', ') : 'aucun'));
    for (const p of summary.learned) {
      console.log('    - ' + (p.title || p.displayUrl) + ' : ' + p.words + ' mots, surprise ' + p.surpriseBefore.toFixed(3) + ' → ' + p.surpriseAfter.toFixed(3));
    }

    // Réévaluation APRÈS exploration de toutes les pages (mémoire consolidée)
    const reBefore = summary.surpriseBeforeMean;
    let reAfterSum = 0;
    for (const p of Object.keys(pages)) {
      const html = '<p>' + pages[p].body.replace(/<[^>]+>/g, ' ') + '</p>';
      const txt = NeuroCore.extractTextFromHtml(html).text;
      reAfterSum += engine.sequence.evaluate(txt).meanSurprise;
    }
    const reAfter = reAfterSum / 4;
    console.log('  Surprise moyenne des pages avant apprentissage : ' + reBefore.toFixed(3) + ' → après exploration : ' + reAfter.toFixed(3) +
      ' (moyenne après chaque page : ' + summary.surpriseAfterMean.toFixed(3) + ')');

    // Persistance de l'historique web
    const json = engine.exportBrain();
    const clone = new NeuroCoreEngine({ seed: 1 });
    clone.importBrain(json);
    const histEq = JSON.stringify(clone.web.history) === JSON.stringify(engine.web.history) &&
      clone.web.totalPages === engine.web.totalPages && clone.web.totalWords === engine.web.totalWords &&
      JSON.stringify(clone.web.visitedUrls) === JSON.stringify(engine.web.visitedUrls);
    const probe = 'le poste de sécurité';
    const predEq = JSON.stringify(engine.sequence.predictNext(probe, 5)) === JSON.stringify(clone.sequence.predictNext(probe, 5));

    // Compatibilité ascendante : un cerveau v1.0 (sans champ web) se charge toujours
    const legacy = JSON.parse(engine.exportBrain());
    delete legacy.web;
    legacy.version = '1.0.0';
    const legacyEngine = new NeuroCoreEngine({ seed: 5 });
    legacyEngine.importBrain(JSON.stringify(legacy));
    const legacyOk = legacyEngine.web.totalPages === 0 &&
      JSON.stringify(legacyEngine.sequence.predictNext(probe, 5)) === JSON.stringify(engine.sequence.predictNext(probe, 5));

    // Arrêt immédiat par AbortController
    const engine2 = new NeuroCoreEngine({ seed: 77 });
    const ac = new AbortController();
    const s2 = await engine2.web.crawlAndLearn(base, {
      maxPages: 4, maxDepth: 3, delayMs: 150, skipVisited: false, signal: ac.signal,
      onProgress: (ev) => { if (ev.type === 'learned' && ev.learned === 1) ac.abort(); }
    });
    console.log('  Arrêt AbortController : ' + s2.pagesLearned + ' page apprise, aborted=' + s2.aborted);

    // Refus des URL non http(s)
    let refused = false;
    try { await engine2.web.fetchPage('file:///etc/passwd'); } catch (e) { refused = /refusée/.test(e.message); }
    let refusedJs = false;
    try { await engine2.web.fetchPage('javascript:alert(1)'); } catch (e) { refusedJs = /refusée/.test(e.message); }

    check('4 pages apprises automatiquement', summary.pagesLearned === 4 && uniqueHits.size === 4, summary.pagesLearned + ' pages');
    check('Aucun résidu script/style/commentaire dans le vocabulaire', garbage.length === 0);
    check('Liens javascript:/mailto:/PDF/externes et doublons ignorés', !trapVisited && crawlHits === 4, crawlHits + ' requêtes');
    check('Surprise nettement réduite après exploration', reAfter <= reBefore - 0.25, reBefore.toFixed(3) + ' → ' + reAfter.toFixed(3));
    check('Historique web + prédictions identiques après exportBrain -> importBrain', histEq && predEq, 'historique=' + histEq + ', prédictions=' + predEq);
    check('Cerveau v1.0 (sans champ web) toujours importable', legacyOk);
    check('AbortController arrête proprement l\'exploration', s2.aborted && s2.pagesLearned === 1);
    check('URL non http(s) refusées (file:, javascript:)', refused && refusedJs);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 8 : Agent R-STDP arène riche 9x9 + Créature Gremlin SNN + Rétro-compat v1.1
 * --------------------------------------------------------------------------- */
function test8() {
  console.log('TEST 8 — Agent R-STDP arène riche 9x9 + Gremlin SNN + Persistance v1.1/v1.2');
  // 1. Arène riche 9x9 : naïf vs apprentissage R-STDP + triple neuromodulation + sommeil
  const naiveRich = new AutonomousAgent({ seed: 404, arena: 'rich' });
  let earlyGoals = 0, earlyWalls = 0;
  for (let i = 0; i < 250; i++) {
    const r = naiveRich.step({ learn: false });
    if (r.reachedGoal) earlyGoals++;
    if (r.hitWall) earlyWalls++;
  }

  const rich = new AutonomousAgent({ seed: 404, arena: 'rich' });
  for (let i = 0; i < 1500; i++) rich.step({ learn: true });
  const beforeSleepE = rich.energy;
  const rep = rich.consolidateSleep(6);
  let lateGoals = 0, lateWalls = 0;
  for (let i = 0; i < 250; i++) {
    const r = rich.step({ learn: true });
    if (r.reachedGoal) lateGoals++;
    if (r.hitWall) lateWalls++;
  }
  const stRich = rich.getState();
  const visitedTiles = stRich.visitCounts.filter(v => v > 0).length;

  console.log('  Arène riche 9x9 — Naïf : cibles=' + earlyGoals + ', murs=' + earlyWalls +
    ' | Appris : cibles=' + lateGoals + ', murs=' + lateWalls +
    ' | Jouets=' + stRich.toyHits + ' | Cases visitées=' + visitedTiles + '/81');
  console.log('  Neuromodulateurs — NA=' + stRich.noradrenaline.toFixed(3) +
    ', 5-HT=' + stRich.serotonin.toFixed(3) + ', Énergie=' + stRich.energy.toFixed(3) +
    ' | Sommeil : replayed=' + rep.replayed + ', cycles=' + stRich.sleepCycles);

  check('Arène riche 9x9 : cibles nettement en hausse (>= +12)', lateGoals >= earlyGoals + 12, earlyGoals + ' -> ' + lateGoals);
  check('Arène riche 9x9 : collisions mur fortement réduites', lateWalls <= earlyWalls * 0.45, earlyWalls + ' -> ' + lateWalls);
  check('Exploration riche : jouets touchés > 0 et couverture >= 20 cases', stRich.toyHits > 0 && visitedTiles >= 20, 'jouets=' + stRich.toyHits + ', cases=' + visitedTiles);
  check('Consolidation par sommeil active et restaure l\'énergie', rep.replayed > 0 && stRich.sleepCycles >= 1 && rep.energy >= beforeSleepE, 'replayed=' + rep.replayed);

  // 2. GremlinCreature piloté par le vrai cerveau NeuroCore
  const eng = new NeuroCoreEngine({ seed: 2026 });
  eng.agent.setArena('rich');
  const g = eng.gremlin;
  g.setName('Néo-SNN');

  // Parole honnête quand vocabulaire < 6 mots
  const emptySpeech = g.composeSpeech('bonjour');
  const honestSmallVocab = /Apprends-moi encore/i.test(emptySpeech);

  // Interactions tactiles + locomotion SNN
  const aff0 = g.affection;
  g.pet(1.0);
  const affAfterPet = g.affection;
  g.feed(0.65, 0.55);
  const foodSpawned = g.food.active;
  g.play(0.70, 0.45);
  const toySpawned = g.toy.active;
  for (let i = 0; i < 15; i++) g.tick({ learn: true });
  g.scold();
  const moodAfterScold = g.mood;
  const sleepRes = g.toggleSleep(true);
  const sleepingOk = g.sleeping && g.mood === 'endormie' && g.sleepCycles >= 1 && sleepRes.replay.replayed >= 0;
  g.toggleSleep(false);

  // Apprentissage vocal via SequenceLearner -> parole issue du cerveau
  g.talk('le gremlin neurocore explore les neurones et aime jouer avec la lumiere bleue.');
  const talkRes = g.talk('le gremlin neurocore');
  const vocabWords = new Set(eng.sequence.idToToken.map(e => e.token));
  const replyTokens = talkRes.reply.split(/\s+/).filter(Boolean);
  const replyFromBrain = replyTokens.length > 0 && replyTokens.every(w => vocabWords.has(w));

  console.log('  Gremlin "' + g.name + '" : affection ' + aff0.toFixed(2) + '->' + affAfterPet.toFixed(2) +
    ' | humeur après gronder=' + moodAfterScold + ' | réponse SNN="' + talkRes.reply + '"');

  check('Gremlin : réponse honnête quand vocabulaire trop petit', honestSmallVocab, emptySpeech);
  check('Gremlin : caresser/nourrir/jouer/gronder/sommeil fonctionnels', affAfterPet > aff0 && foodSpawned && toySpawned && moodAfterScold === 'boudeuse' && sleepingOk);
  check('Gremlin : parole générée 100% depuis le vocabulaire appris par SequenceLearner', replyFromBrain, talkRes.reply);

  // 3. Aller-retour JSON v1.2 (gremlin + arène riche) + rétro-compatibilité v1.1 (sans champ gremlin)
  const exportedV12 = eng.exportBrain();
  const engReloaded = new NeuroCoreEngine({ seed: 1111 });
  engReloaded.importBrain(exportedV12);
  const roundTripOk = engReloaded.gremlin.name === 'Néo-SNN' &&
    engReloaded.agent.arena === 'rich' &&
    engReloaded.gremlin.interactions.pets === g.interactions.pets &&
    engReloaded.gremlin.speech === g.speech;

  const v11Obj = JSON.parse(exportedV12);
  v11Obj.version = '1.1.0';
  delete v11Obj.gremlin;
  const engFromV11 = new NeuroCoreEngine({ seed: 7777 });
  engFromV11.importBrain(v11Obj);
  const compatV11Ok = engFromV11.gremlin && engFromV11.gremlin.name === 'Gizmo-SNN' && engFromV11.sequence.tokenToId.size === eng.sequence.tokenToId.size;

  check('Persistance aller-retour v1.2 (Gremlin + arène riche)', roundTripOk);
  check('Rétro-compatibilité cerveau v1.1 (sans champ gremlin)', compatV11Ok);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 9 : Gremlin SNN Cerveau complet (5 modules fusionnés + v1.1/v1.2/v1.3)
 * --------------------------------------------------------------------------- */
async function test9() {
  console.log('TEST 9 — Gremlin SNN Cerveau complet (5 modules : Langage, Vision, Vigilance, Motricité, Web)');
  const eng = new NeuroCoreEngine({ seed: 2026 });
  const g = eng.gremlin;
  const rng = new SeededRNG(314);

  // 1. Vision (PatternLearner 12x12 -> Gremlin observePattern)
  const cross = generateShapeGrid('+', rng, 0.04);
  const circle = generateShapeGrid('O', rng, 0.04);
  const vLearn = g.observePattern(cross, { train: true, label: 'Croix' });
  for (let i = 0; i < 4; i++) g.observePattern(generateShapeGrid('+', rng, 0.05), { train: true });
  const vRec = g.observePattern(generateShapeGrid('+', rng, 0.05), { train: false });
  const vNew = g.observePattern(circle, { train: false });
  const visionOk = vLearn && vRec && vRec.recognized && vRec.label === 'Croix' &&
    g.visionState.patternsObserved >= 6 && g.visionState.recognizedCount >= 1 &&
    g.journal.some(j => j.lobe === 'vision');

  // 2. Vigilance (AnomalyDetector -> réflexe d'alerte puis retour au calme)
  for (let i = 0; i < 35; i++) {
    g.observeStreamValue(50 + Math.sin(i * 0.35) * 5);
  }
  const naBeforeAlert = eng.agent.noradrenaline;
  const alertRes = g.observeStreamValue(98);
  const alertTriggered = alertRes.isAnomaly && g.vigilanceState.isAlert && g.mood === 'alerte' &&
    eng.agent.noradrenaline >= naBeforeAlert && g.journal.some(j => j.lobe === 'vigilance');
  for (let i = 0; i < 4; i++) g.observeStreamValue(50);
  const recoveredCalm = !g.vigilanceState.isAlert && g.mood !== 'alerte';

  // 3. Curiosité Web (serveur HTTP local -> WebLearner -> onWebPageLearned -> parole SNN)
  const http = require('http');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<html><head><title>Cerveau Gremlin Bio</title></head><body><p>Le gremlin impulsionnel observe les neurones lumineux et retient chaque motif visuel avec curiosite.</p></body></html>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let webOk = false;
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    const wRes = await eng.web.crawlAndLearn(url, { mode: 'url', maxPages: 1, maxDepth: 0, epochs: 2, delayMs: 0 });
    const talkAfterWeb = g.talk('le gremlin impulsionnel');
    webOk = wRes.pagesLearned === 1 && g.webState.pagesNotified >= 1 &&
      g.webState.lastTitle === 'Cerveau Gremlin Bio' &&
      eng.sequence.tokenToId.size >= 10 &&
      talkAfterWeb.reply.length > 0 &&
      g.journal.some(j => j.lobe === 'web');
  } finally {
    await new Promise((r) => server.close(r));
  }

  // 4. Consolidation multi-modules par sommeil + Indice cortex 5 lobes
  for (let i = 0; i < 20; i++) g.tick({ learn: true });
  const sleepAll = g.consolidateSleepAll(5);
  const cortex = g.getCortexStatus();
  const sleepMultiOk = sleepAll.vocabWords >= 10 && sleepAll.activeClusters >= 1 &&
    sleepAll.anomalySamples >= 35 && sleepAll.webPages >= 1 && cortex.indexPct >= 30;

  // 5. Persistance aller-retour v1.3 + rétro-compatibilité v1.2 et v1.1
  const jsonV13 = eng.exportBrain();
  const engReload = new NeuroCoreEngine({ seed: 999 });
  engReload.importBrain(jsonV13);
  const rtV13Ok = engReload.gremlin.visionState.lastLabel === g.visionState.lastLabel &&
    engReload.gremlin.vigilanceState.anomaliesDetected === g.vigilanceState.anomaliesDetected &&
    engReload.gremlin.webState.pagesNotified === g.webState.pagesNotified &&
    engReload.gremlin.journal.length === g.journal.length &&
    engReload.gremlin.getCortexStatus().indexPct === cortex.indexPct;

  const objV12 = JSON.parse(jsonV13);
  objV12.version = '1.2.0';
  delete objV12.gremlin.visionState;
  delete objV12.gremlin.vigilanceState;
  delete objV12.gremlin.webState;
  delete objV12.gremlin.journal;
  const engFromV12 = new NeuroCoreEngine({ seed: 888 });
  engFromV12.importBrain(objV12);
  const compatV12Ok = engFromV12.gremlin && engFromV12.gremlin.visionState && Array.isArray(engFromV12.gremlin.journal);

  const objV11 = JSON.parse(jsonV13);
  objV11.version = '1.1.0';
  delete objV11.gremlin;
  const engFromV11 = new NeuroCoreEngine({ seed: 777 });
  engFromV11.importBrain(objV11);
  const compatV11Ok = engFromV11.gremlin && engFromV11.gremlin.name === 'Gizmo-SNN' && engFromV11.gremlin.getCortexStatus().indexPct > 0;

  console.log('  Cortex 5 lobes : indice=' + cortex.indexPct + '% | Lang=' + cortex.lobes.langage.vocabWords +
    ' mots | Vis=' + cortex.lobes.vision.activeClusters + ' clusters | Vig=' + cortex.lobes.vigilance.anomalies +
    ' anom. | Mot=' + cortex.lobes.motricite.steps + ' pas | Web=' + cortex.lobes.web.pages + ' p.');
  console.log('  Sommeil multi-modules : replayed=' + sleepAll.replayed + ', journal=' + g.journal.length + ' entrées');

  check('Vision : observePattern reconnaît la forme apprise et met à jour le cortex', visionOk, 'label=' + (vRec && vRec.label));
  check('Vigilance : pic d\'anomalie déclenche alerte (mood=alerte) puis retour au calme', alertTriggered && recoveredCalm, 'surprise=' + alertRes.surprise.toFixed(2));
  check('Web : page apprise notifie le Gremlin et enrichit sa parole SNN', webOk, g.webState.lastTitle || '');
  check('Sommeil multi-modules & indice cortex 5 lobes cohérents', sleepMultiOk, 'index=' + cortex.indexPct + '%');
  check('Persistance v1.3 + rétro-compatibilité v1.2 et v1.1', rtV13Ok && compatV12Ok && compatV11Ok);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 10 : Vision sur le web (HTML -> BMP binaire -> 12x12 -> PatternLearner -> Gremlin)
 * --------------------------------------------------------------------------- */
function makeTestBmp24(width, height, drawPixelFn) {
  const rowStride = Math.floor((width * 3 + 3) / 4) * 4;
  const imgSize = rowStride * height;
  const buf = Buffer.alloc(54 + imgSize);
  buf[0] = 0x42; buf[1] = 0x4d; // 'BM'
  buf.writeUInt32LE(54 + imgSize, 2);
  buf.writeUInt32LE(54, 10); // data offset
  buf.writeUInt32LE(40, 14); // DIB header size
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22); // bottom-up
  buf.writeUInt16LE(1, 26); // planes
  buf.writeUInt16LE(24, 28); // 24 bpp
  buf.writeUInt32LE(0, 30); // BI_RGB
  buf.writeUInt32LE(imgSize, 34);
  for (let y = 0; y < height; y++) {
    const rowOff = 54 + (height - 1 - y) * rowStride;
    for (let x = 0; x < width; x++) {
      const [r, g, bl] = drawPixelFn(x, y, width, height);
      const p = rowOff + x * 3;
      buf[p] = bl; buf[p + 1] = g; buf[p + 2] = r;
    }
  }
  return buf;
}

async function test10() {
  console.log('TEST 10 — Vision sur le web (images binaires -> 12x12 -> PatternLearner -> Gremlin)');
  const http = require('http');
  const crossBmp = makeTestBmp24(48, 48, (x, y, w, h) => {
    const on = (Math.abs(x - w / 2) < 5 && y >= 6 && y < h - 6) || (Math.abs(y - h / 2) < 5 && x >= 6 && x < w - 6);
    return on ? [240, 245, 255] : [14, 18, 26];
  });
  const ringBmp = makeTestBmp24(48, 48, (x, y, w, h) => {
    const d = Math.hypot(x - w / 2, y - h / 2);
    const on = d >= 11 && d <= 18;
    return on ? [245, 235, 190] : [14, 18, 26];
  });

  const hits = [];
  const server = http.createServer((req, res) => {
    const u = (req.url || '/').split('?')[0];
    hits.push(u);
    if (u === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<html><head><title>Galerie Formes SNN</title></head><body>
        <p>Cette page présente deux motifs géométriques lumineux pour l'apprentissage visuel du Gremlin impulsionnel.</p>
        <img src="/cross.bmp" alt="Croix lumineuse" width="96" height="96">
        <img src="/cross.bmp" alt="Doublon croix" width="96" height="96">
        <img src="/ring.bmp" alt="Anneau solaire" width="96" height="96">
        <img src="/broken.bmp" alt="Image absente" width="96" height="96">
        <img src="/pixel-1x1.bmp" alt="Tracker" width="1" height="1">
        <img src="/favicon.ico" alt="Icone">
        <img src="data:image/png;base64,AAAA" alt="Inline">
        <img src="javascript:alert(1)" alt="Trap">
      </body></html>`);
    } else if (u === '/cross.bmp') {
      res.writeHead(200, { 'Content-Type': 'image/bmp' });
      res.end(crossBmp);
    } else if (u === '/ring.bmp') {
      res.writeHead(200, { 'Content-Type': 'image/bmp' });
      res.end(ringBmp);
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  try {
    const baseUrl = 'http://127.0.0.1:' + server.address().port + '/';
    const eng = new NeuroCoreEngine({ seed: 2026 });
    const imgEvents = [];
    const summary = await eng.web.crawlAndLearn(baseUrl, {
      mode: 'url',
      maxPages: 1,
      maxDepth: 0,
      epochs: 2,
      delayMs: 0,
      learnImages: true,
      maxImagesPerPage: 4,
      maxImagesTotal: 10,
      onProgress: (ev) => { if (ev.type === 'image') imgEvents.push(ev); }
    });

    const learnedImgs = eng.web.images;
    const trapFetched = hits.some(h => h.includes('pixel') || h.includes('favicon'));
    const g1 = learnedImgs[0] && learnedImgs[0].grid144;
    const g2 = learnedImgs[1] && learnedImgs[1].grid144;
    let diffCells = 0;
    if (g1 && g2) {
      for (let i = 0; i < 144; i++) if (Math.abs(g1[i] - g2[i]) > 0.2) diffCells++;
    }
    const densityOk = learnedImgs.length === 2 && learnedImgs.every(im => im.activeCells >= 12 && im.activeCells <= 95);
    const gremlinSynced = eng.gremlin.visionState.webImagesObserved === 2 &&
      eng.gremlin.journal.some(j => /Vision web/i.test(j.text)) &&
      eng.gremlin.getCortexStatus().lobes.vision.webImages === 2;

    // Aller-retour JSON compact (pas d'octets BMP bruts) + rétro-compat v1.3 / v1.1
    const exported = eng.exportBrain();
    const webImagesJsonLen = JSON.stringify(eng.web.toJSON().images).length;
    const engReload = new NeuroCoreEngine({ seed: 123 });
    engReload.importBrain(exported);
    const rtOk = engReload.web.images.length === 2 &&
      engReload.web.images[0].label === learnedImgs[0].label &&
      engReload.web.images[0].grid144.length === 144;

    const objV13 = JSON.parse(exported);
    objV13.version = '1.3.0';
    delete objV13.web.images;
    delete objV13.web.totalImages;
    const engFromV13 = new NeuroCoreEngine({ seed: 456 });
    engFromV13.importBrain(objV13);
    const compatV13Ok = Array.isArray(engFromV13.web.images) && engFromV13.web.images.length === 0;

    // AbortController interrompt proprement
    const ctrl = new AbortController();
    ctrl.abort();
    const engAbort = new NeuroCoreEngine({ seed: 789 });
    const abRes = await engAbort.web.crawlAndLearn(baseUrl, { mode: 'url', maxPages: 1, learnImages: true, signal: ctrl.signal });

    console.log('  Images apprises : ' + summary.imagesLearned + ' | ignorées : ' + summary.imagesSkipped +
      ' (' + JSON.stringify(summary.imageSkipReasons) + ') | diff 12x12 = ' + diffCells + ' cases');
    console.log('  Taille web.images JSON : ' + webImagesJsonLen + ' octets (compact, 0 octet BMP brut)');

    check('2 images BMP décodées et apprises + 1 erreur 404 gérée proprement', summary.imagesLearned === 2 && summary.imagesSkipped === 1 && summary.imageSkipReasons.http === 1);
    check('Pièges (data:, javascript:, 1x1, favicon, doublons) strictement filtrés', !trapFetched && imgEvents.length === 3);
    check('Champs récepteurs 12x12 distincts et bien calibrés pour WTA+STDP', densityOk && diffCells >= 16, 'diff=' + diffCells);
    check('Gremlin synchronisé (Vision web, journal, cortex)', gremlinSynced);
    check('Persistance JSON compacte v1.4 + rétro-compat v1.3 + AbortController', rtOk && compatV13Ok && webImagesJsonLen < 6000 && abRes.aborted);
  } finally {
    await new Promise((r) => server.close(r));
  }
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 11 : Parole du Gremlin (converse, apprentissage dialogue, GremlinVoice)
 * --------------------------------------------------------------------------- */
async function test11() {
  console.log('TEST 11 — Parole du Gremlin (dialogue SNN, réglages voix, GremlinVoice)');
  const { GremlinVoice } = NeuroCore;
  const eng = new NeuroCoreEngine({ seed: 1501 });
  const g = eng.gremlin;

  // 1. Honnêteté quand vocabulaire trop pauvre
  const lowRes = g.speakSpontaneous();
  const honestLow = /Apprends-moi encore/i.test(lowRes.reply) && /0\/6/.test(lowRes.reply);

  // 2. Dialogue avec apprentissage activé (défaut)
  const r1 = g.converse('Bonjour Gremlin, la science des neurones impulsionnels éclaire ta mémoire biologique.');
  const vocabAfter1 = eng.sequence.tokenToId.size;
  const r2 = g.converse('la science des neurones', { learn: false });
  const vocabAfterNoLearn = eng.sequence.tokenToId.size;
  const replyFromVocab = NeuroCore.SequenceLearner.tokenize(r2.reply).some(tok => eng.sequence.tokenToId.has(tok));

  // 3. Historique de parole borné à 16 entrées + persistance voicePrefs
  g.setVoicePrefs({ enabled: true, speakOnEvents: true, rate: 1.25, pitch: 1.35, voiceURI: 'fr-FR-test' });
  for (let i = 0; i < 12; i++) g.converse('les neurones renforcent la mémoire ' + i);
  const histBounded = g.speechHistory.length === 16;

  const exported = eng.exportBrain();
  const eng2 = new NeuroCoreEngine({ seed: 999 });
  eng2.importBrain(exported);
  const prefsPersisted = eng2.gremlin.voicePrefs.rate === 1.25 &&
    eng2.gremlin.voicePrefs.pitch === 1.35 &&
    eng2.gremlin.voicePrefs.speakOnEvents === true &&
    eng2.gremlin.voicePrefs.voiceURI === 'fr-FR-test' &&
    eng2.gremlin.speechHistory.length === 16;

  // 4. GremlinVoice avec plugin Android natif simulé (vérifie le routage hybride + état speaking)
  const spokenCalls = [];
  const speakingTransitions = [];
  const mockNative = {
    isAvailable: async () => ({ available: true, engine: 'android-tts' }),
    getVoices: async () => ({ voices: [{ name: 'Français Android', lang: 'fr-FR', voiceURI: 'fr-fr-x-mock' }] }),
    speak: async (opts) => { spokenCalls.push(opts); return { ok: true }; },
    stop: async () => ({ ok: true })
  };
  const voice = new GremlinVoice({
    nativePlugin: mockNative,
    onSpeakingChange: (s) => speakingTransitions.push(s)
  });
  await voice.ready();
  const spRes = await voice.speak(r2.reply, { rate: 1.1, pitch: 1.2, voiceURI: 'fr-fr-x-mock' });
  voice.stop();

  console.log('  Vocabulaire après dialogue : ' + vocabAfter1 + ' mots | réponse SNN : « ' + r2.reply + ' »');
  console.log('  Moteur vocal simulé : ' + voice.getBackendLabel() + ' (' + voice.voices.length + ' voix)');

  check('Réponse honnête avec compteur exact quand vocabulaire < 6 mots', honestLow, lowRes.reply);
  check('converse() enrichit SequenceLearner (learn=true) et le laisse intact (learn=false)', vocabAfter1 >= 8 && vocabAfterNoLearn === vocabAfter1 && replyFromVocab);
  check('Historique de parole borné à 16 et voicePrefs persistés en JSON', histBounded && prefsPersisted);
  check('GremlinVoice détecte le plugin natif, transmet rate/pitch/voice et gère speaking', spRes.ok && spRes.backend === 'android-native' && spokenCalls.length === 1 && spokenCalls[0].rate === 1.1 && speakingTransitions.includes(true) && speakingTransitions.includes(false));
  console.log('');
}

/* ---------------------------------------------------------------------------
 * TEST 12 : NeuroSaveManager (multi-couches, rotation, checksum, récupération)
 * --------------------------------------------------------------------------- */
async function test12() {
  console.log('TEST 12 — Sauvegarde automatique multi-couches & récupération (NeuroSaveManager)');
  const { NeuroSaveManager, computeChecksum } = NeuroCore;

  function makeMemAdapter(name, label) {
    const map = new Map();
    return {
      name, label, map,
      available: () => true,
      put: async (k, v) => { map.set(k, v); return true; },
      get: async (k) => map.has(k) ? map.get(k) : null,
      remove: async (k) => { map.delete(k); }
    };
  }

  const adNative = makeMemAdapter('native', 'Android natif');
  const adIdb = makeMemAdapter('idb', 'IndexedDB');
  const adLs = makeMemAdapter('ls', 'localStorage');

  const eng = new NeuroCoreEngine({ seed: 1502 });
  const mgr = new NeuroCore.NeuroSaveManager(eng, { adapters: [adNative, adIdb, adLs], debounceMs: 50, periodicMs: 0 });

  // 1. 4 états successifs → vérifie rotation current -> backup_1 -> backup_2 -> backup_3
  eng.gremlin.name = 'Néo-v1';
  eng.sequence.learnSequence('premier souvenir neuronal de base dans le cortex', { epochs: 2 });
  const s1 = await mgr.flushNow({ reason: 'step1' });

  eng.gremlin.name = 'Néo-v2';
  eng.sequence.learnSequence('deuxieme souvenir sur les synapses impulsionnelles', { epochs: 2 });
  await mgr.flushNow({ reason: 'step2' });

  eng.gremlin.name = 'Néo-v3';
  eng.sequence.learnSequence('troisieme souvenir avec vision et vigilance active', { epochs: 2 });
  await mgr.flushNow({ reason: 'step3' });

  eng.gremlin.name = 'Néo-v4';
  eng.sequence.learnSequence('quatrieme souvenir complet du gremlin autonome', { epochs: 2 });
  const s4 = await mgr.flushNow({ reason: 'step4' });

  const snaps = await mgr.listSnapshots();
  const keysPresent = snaps.map(x => x.key).join(',');
  const checksumDeterministic = computeChecksum('neurocore-test') === computeChecksum('neurocore-test') &&
    computeChecksum('neurocore-test') !== computeChecksum('neurocore-test-2');

  // 2. Garde anti-écrasement vide : un cerveau vide ne doit PAS écraser un cerveau riche
  const emptyEng = new NeuroCoreEngine({ seed: 9999 });
  const emptyMgr = new NeuroCore.NeuroSaveManager(emptyEng, { adapters: [adNative, adIdb, adLs], debounceMs: 50, periodicMs: 0 });
  const guardedRes = await emptyMgr.flushNow({ reason: 'accidental_empty' });

  // 3. Corruption volontaire de current sur TOUTES les couches → récupération automatique depuis backup_1 !
  adNative.map.set('current', '{"format":"neurocore-snapshot","checksum":"deadbeef","payload":{"sequence":{},"agent":{}}}');
  adIdb.map.set('current', '{CORRUPTED_JSON');
  adLs.map.set('current', '{"format":"neurocore-snapshot","checksum":"00000000","payload":{"sequence":{},"agent":{}}}');

  const recEng = new NeuroCoreEngine({ seed: 777 });
  const recMgr = new NeuroCore.NeuroSaveManager(recEng, { adapters: [adNative, adIdb, adLs], debounceMs: 50, periodicMs: 0 });
  const recRes = await recMgr.loadBest();

  // 4. Sélection de la source valide la plus récente entre plusieurs couches (ex. localStorage effacé → IDB/Native gagne)
  adLs.map.clear();
  const syncEng = new NeuroCoreEngine({ seed: 888 });
  const syncMgr = new NeuroCore.NeuroSaveManager(syncEng, { adapters: [adNative, adIdb, adLs], debounceMs: 50, periodicMs: 0 });
  const syncRes = await syncMgr.loadBest();
  const lsAutoRepaired = adLs.map.has('current');

  // 5. Rétro-compatibilité : snapshot brut hérité v1.4 dans localStorage
  const legacyAd = makeMemAdapter('ls', 'localStorage');
  const legacyPayload = JSON.parse(eng.exportBrain());
  legacyPayload.version = '1.4.0';
  delete legacyPayload.gremlin.voicePrefs;
  delete legacyPayload.gremlin.speechHistory;
  legacyAd.map.set('current', JSON.stringify(legacyPayload));
  const legEng = new NeuroCoreEngine({ seed: 555 });
  const legMgr = new NeuroCore.NeuroSaveManager(legEng, { adapters: [legacyAd], debounceMs: 50, periodicMs: 0 });
  const legRes = await legMgr.loadBest();

  console.log('  Snapshots actifs : ' + keysPresent + ' | sauvegarde v4 = ' + s4.bytes + ' octets (' + s4.layers.join('+') + ')');
  console.log('  Récupération après corruption : recovered=' + recRes.recoveredFromBackup + ', from=' + recRes.key + ', nom=' + recEng.gremlin.name);

  check('Rotation complète current + backup_1..3 et checksum FNV-1a déterministe', s1.ok && s4.ok && keysPresent === 'current,backup_1,backup_2,backup_3' && checksumDeterministic);
  check('Garde anti-écrasement : un cerveau vide ne remplace pas un cerveau riche', !guardedRes.ok && guardedRes.guarded === true);
  check('Récupération automatique depuis backup_1 lorsque current est corrompu', recRes.restored && recRes.recoveredFromBackup && recRes.hadCorruption && recRes.key === 'backup_1' && recEng.gremlin.name === 'Néo-v3');
  check('Restauration multi-couches quand localStorage est vide + auto-réparation LS', syncRes.restored && syncEng.gremlin.name === 'Néo-v3' && lsAutoRepaired);
  check('Rétro-compatibilité sauvegarde brute v1.4 (sans voicePrefs ni enveloppe)', legRes.restored && legEng.gremlin.name === 'Néo-v4' && legEng.gremlin.voicePrefs.enabled === true);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 13 : Curiosité autonome sur Wikipédia FR (CuriosityEngine)
 * --------------------------------------------------------------------------- */
async function test13() {
  console.log('TEST 13 — Curiosité autonome sur Wikipédia FR (CuriosityEngine)');
  const http = require('http');
  const axonBmp = makeTestBmp24(48, 48, (x, y, w, h) => {
    const on = (Math.abs(y - h / 2) < 5 && x >= 4 && x < w - 4) || (x > 34 && Math.abs(x - y) < 5);
    return on ? [230, 245, 255] : [12, 18, 28];
  });
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/bmp' });
    res.end(axonBmp);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));

  try {
    const bmpUrl = 'http://127.0.0.1:' + srv.address().port + '/axone.bmp';
    const eng = new NeuroCoreEngine({ seed: 1601 });
    const cur = eng.curiosity;

    // 1. OFF par défaut (0 requête)
    const offByDefault = cur.enabled === false;

    // 2. Alimentation depuis converse() avec filtrage stop-words FR + déduplication
    eng.gremlin.converse("Bonjour Gremlin, parlons de l'axone et des mitochondries !");
    eng.gremlin.converse("Parlons encore de l'axone !"); // doublon ignoré
    const qKeys = cur.queue.map(q => q.key);
    const extractedOk = qKeys.includes('axone') && qKeys.includes('mitochondries') &&
      !qKeys.includes('bonjour') && !qKeys.includes('parlons') && !qKeys.includes('gremlin') &&
      qKeys.filter(k => k === 'axone').length === 1;
    const nextCand = cur.peekNext();
    const chatReasonOk = nextCand && nextCand.reasonType === 'chat_surprise';

    // 3. Exploration 1 (mock Wikipédia FR avec texte + image BMP + liens internes)
    cur.setConfig({ maxPagesPerSession: 2, cooldownSec: 15, learnImages: true, announceVoice: true });
    const mockFetch = async (topic) => {
      if (/introuvable/i.test(topic)) throw new Error('Article Wikipédia introuvable : ' + topic);
      return {
        title: topic === 'Axone' ? 'Axone' : topic,
        url: 'https://fr.wikipedia.org/wiki/' + encodeURIComponent(topic),
        text: "L'axone est le prolongement nerveux qui conduit le potentiel d'action depuis le corps cellulaire du neurone jusqu'aux synapses. La gaine de myéline accélère la conduction saltatoire le long de la fibre nerveuse.",
        links: ['Myéline', "Potentiel d'action", 'Spécial:Page', 'Synapse'],
        images: [{ url: bmpUrl, label: 'Schéma axone' }]
      };
    };

    const r1 = await cur.exploreNext({ manual: false, fetchArticle: mockFetch });
    const linkQueued = cur.queue.some(q => q.key === 'myeline' && q.reasonType === 'wiki_link');
    const badNsBlocked = !cur.queue.some(q => q.key.startsWith('spécial:'));
    const announceOk = r1.ok && /Je suis allé lire Axone/i.test(r1.record.announcement) && /image/i.test(r1.record.announcement);

    // 4. Erreur propre sur article introuvable (ne plante pas, marque visité)
    const rFail = await cur.exploreNext({ manual: true, topic: 'SujetIntrouvableXYZ', fetchArticle: mockFetch });
    const failHandled = !rFail.ok && rFail.skipped === true && cur.isVisited('SujetIntrouvableXYZ');

    // 5. Budget de session respecté (2e page OK, 3e page non-manuelle refusée)
    const r2 = await cur.exploreNext({ manual: false, fetchArticle: mockFetch });
    const r3 = await cur.exploreNext({ manual: false, fetchArticle: mockFetch });
    const budgetOk = r2.ok && !r3.ok && r3.budgetReached === true;

    // 6. Persistance JSON v1.6 + rétro-compatibilité v1.5 (sans champ curiosity)
    const exported = eng.exportBrain();
    const eng2 = new NeuroCoreEngine({ seed: 999 });
    eng2.importBrain(exported);
    const persistOk = eng2.curiosity.history.length === cur.history.length &&
      eng2.curiosity.visited.includes('axone') &&
      eng2.curiosity.maxPagesPerSession === 2 &&
      eng2.curiosity.enabled === false; // toujours OFF après rechargement !

    const v15Obj = JSON.parse(exported);
    v15Obj.version = '1.5.0';
    delete v15Obj.curiosity;
    const engFromV15 = new NeuroCoreEngine({ seed: 555 });
    engFromV15.importBrain(v15Obj);
    const compatV15Ok = engFromV15.curiosity && engFromV15.curiosity.enabled === false && engFromV15.curiosity.seeds.length >= 6;

    console.log('  Découvertes : ' + cur.history.filter(h => h.status === 'learned').length +
      ' apprises, ' + cur.history.filter(h => h.status === 'skipped').length + ' ignorée | file=' + cur.queue.length + ' | visités=' + cur.visited.length);
    console.log('  Annonce : « ' + (r1.record ? r1.record.announcement : '') + ' »');

    check('Curiosité OFF par défaut au démarrage', offByDefault);
    check('Extraction depuis converse() filtre stop-words FR, priorise chat_surprise et déduplique', extractedOk && chatReasonOk);
    check('Exploration apprend texte + image BMP 12x12 + liens wiki_link (namespace Spécial: filtré) + annonce vocale', r1.ok && r1.record.wordsAdded >= 20 && r1.record.imageLearned && linkQueued && badNsBlocked && announceOk);
    check('Article introuvable géré proprement (skipped + marqué visité)', failHandled);
    check('Budget maxPagesPerSession respecté (2/2 puis budgetReached)', budgetOk);
    check('Persistance JSON v1.6 + rétro-compatibilité v1.5', persistOk && compatV15Ok);
  } finally {
    await new Promise((r) => srv.close(r));
  }
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 14 : Mode plein écran & gestes tactiles du Gremlin (GremlinTouchController)
 * --------------------------------------------------------------------------- */
async function test14() {
  console.log('TEST 14 — Plein écran & interactions tactiles du Gremlin (GremlinTouchController)');
  const { GremlinTouchController } = NeuroCore;
  const eng = new NeuroCoreEngine({ seed: 1701 });
  const g = eng.gremlin;
  const gp = { x: 0.5, y: 0.58 };

  // 1. Classification des zones
  const zHead = GremlinTouchController.classifyZone({ x: 0.5, y: 0.46 }, gp);
  const zBody = GremlinTouchController.classifyZone({ x: 0.5, y: 0.64 }, gp);
  const zGround = GremlinTouchController.classifyZone({ x: 0.15, y: 0.80 }, gp);

  // 2. Caresse par glissement avec throttle 550 ms
  const tc = new GremlinTouchController();
  let pets = 0;
  const count = (acts, type) => acts.filter(a => a.type === type).length;
  tc.pointerDown({ x: 0.5, y: 0.5 }, 0, gp);
  for (let i = 1; i <= 12; i++) {
    pets += count(tc.pointerMove({ x: 0.5 + i * 0.008, y: 0.5 + (i % 2) * 0.01 }, i * 150, gp), 'pet');
  }
  tc.pointerUp({ x: 0.6, y: 0.5 }, 1900, gp);
  const petThrottleOk = pets >= 2 && pets <= 4;

  // 3. Tapotements : tête → caresse, corps → bond, 4 taps rapides → agacement honnête
  const t2 = new GremlinTouchController();
  t2.pointerDown({ x: 0.5, y: 0.45 }, 0, gp);
  const headTap = t2.pointerUp({ x: 0.5, y: 0.45 }, 80, gp);
  const t3 = new GremlinTouchController();
  t3.pointerDown({ x: 0.5, y: 0.64 }, 2000, gp);
  const bodyTap = t3.pointerUp({ x: 0.5, y: 0.64 }, 2080, gp);
  const rapid = [];
  for (let i = 0; i < 3; i++) {
    t3.pointerDown({ x: 0.5, y: 0.64 }, 2500 + i * 200, gp);
    rapid.push(...t3.pointerUp({ x: 0.5, y: 0.64 }, 2560 + i * 200, gp));
    rapid.push(...t3.tick(2600 + i * 200, gp));
  }

  // 4. Double-tap sur le Gremlin → parole
  const t4 = new GremlinTouchController();
  t4.pointerDown({ x: 0.5, y: 0.6 }, 5000, gp);
  t4.pointerUp({ x: 0.5, y: 0.6 }, 5060, gp);
  t4.pointerDown({ x: 0.51, y: 0.6 }, 5200, gp);
  t4.pointerUp({ x: 0.51, y: 0.6 }, 5260, gp);
  const dbl = t4.tick(5260 + 400, gp);

  // 5. Appui long sur le sol → friandise ; effets réels sur le Gremlin
  const t5 = new GremlinTouchController();
  t5.setTool('feed');
  t5.pointerDown({ x: 0.2, y: 0.78 }, 0, gp);
  const early = t5.tick(300, gp);
  const longActs = t5.tick(600, gp);
  t5.pointerUp({ x: 0.2, y: 0.78 }, 700, gp);
  const before = { hunger: g.hunger, energy: g.energy, affection: g.affection, da: eng.agent.lastDopamine };
  g.setAutonomous(true);
  if (longActs[0]) g.feed(longActs[0].x, longActs[0].y);
  const foodPlaced = g.food.active;
  let ate = false;
  for (let i = 0; i < 120 && !ate; i++) {
    g.tick({ learn: true });
    if (g.lastReaction.type === 'eat') ate = true;
  }
  const after = { hunger: g.hunger, energy: g.energy, affection: g.affection, da: eng.agent.lastDopamine };

  // 6. Lancer de balle : vélocité transmise, Gremlin court l'attraper
  const t6 = new GremlinTouchController();
  t6.setTool('play');
  t6.pointerDown({ x: 0.2, y: 0.7 }, 0, gp);
  t6.pointerMove({ x: 0.3, y: 0.66 }, 60, gp);
  t6.pointerMove({ x: 0.42, y: 0.62 }, 120, gp);
  const throwActs = t6.pointerUp({ x: 0.55, y: 0.58 }, 180, gp);
  const throwAct = throwActs.find(a => a.type === 'throwToy');
  let caught = false;
  if (throwAct) {
    g.play(throwAct.x, throwAct.y);
    g.toy.vx = throwAct.vx; g.toy.vy = throwAct.vy;
    for (let i = 0; i < 150 && !caught; i++) {
      g.tick({ learn: true });
      if (g.lastReaction.type === 'catch') caught = true;
    }
  }

  // 7. Option fullscreenOnStart : défaut false, sérialisée v1.7, rétro-compat v1.6
  const fsDefault = g.voicePrefs.fullscreenOnStart === false;
  g.setVoicePrefs({ fullscreenOnStart: true });
  const exp = eng.exportBrain();
  const e2 = new NeuroCoreEngine({ seed: 3 });
  e2.importBrain(exp);
  const fsPersist = e2.gremlin.voicePrefs.fullscreenOnStart === true;
  const v16 = JSON.parse(exp);
  v16.version = '1.6.0';
  delete v16.gremlin.voicePrefs.fullscreenOnStart;
  const e3 = new NeuroCoreEngine({ seed: 4 });
  e3.importBrain(v16);
  const fsCompat = e3.gremlin.voicePrefs.fullscreenOnStart === false;

  console.log('  Zones : tête=' + zHead + ', corps=' + zBody + ', sol=' + zGround + ' | caresses glissement (1,8 s) = ' + pets);
  console.log('  Friandise : poursuivie=' + foodPlaced + ', mangée=' + ate + ' | faim ' + before.hunger.toFixed(3) + ' → ' + after.hunger.toFixed(3) +
    ' | énergie ' + before.energy.toFixed(3) + ' → ' + after.energy.toFixed(3) + ' | affection ' + before.affection.toFixed(3) + ' → ' + after.affection.toFixed(3));
  console.log('  Lancer : vx=' + (throwAct ? throwAct.vx.toFixed(4) : '—') + ', vy=' + (throwAct ? throwAct.vy.toFixed(4) : '—') + ' | attrapée=' + caught);

  check('Classification tête / corps / sol', zHead === 'head' && zBody === 'body' && zGround === 'ground');
  check('Caresse par glissement limitée par throttle (~550 ms)', petThrottleOk, 'pets=' + pets);
  check('Tap tête → caresse + clignement, tap corps → bond, taps rapides → agacement', count(headTap, 'pet') === 1 && count(headTap, 'blink') === 1 && count(bodyTap, 'hop') === 1 && count(rapid, 'annoyed') === 1);
  check('Double-tap sur le Gremlin → parole', count(dbl, 'speak') === 1);
  check('Appui long sol (~550 ms) dépose une friandise poursuivie puis mangée (faim↓ énergie↑)', early.length === 0 && longActs.length === 1 && longActs[0].type === 'dropFood' && foodPlaced && ate && after.hunger < before.hunger + 0.3 && after.energy > before.energy - 0.3 && after.affection >= before.affection);
  check('Lancer de balle avec vélocité + Gremlin l\'attrape', !!throwAct && Math.hypot(throwAct.vx, throwAct.vy) > 0.004 && caught);
  check('fullscreenOnStart défaut false, persisté v1.7, rétro-compat v1.6', fsDefault && fsPersist && fsCompat);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 15 : Homéostasie SFA, Mémoire de travail, Sommeil priorisé & Optimisations v1.8
 * --------------------------------------------------------------------------- */
async function test15() {
  console.log('TEST 15 — Homéostasie SFA, Mémoire de travail, Sommeil priorisé & Optimisations v1.8');

  // 1. Homéostasie + SFA sur simulation longue (3 000 ticks) + récupération sommeil
  const net = new SpikingNetwork({ seed: 1801 });
  const rng = new NeuroCore.SeededRNG(1801);
  for (let i = 0; i < 64; i++) net.addNeuron({ type: 'E' });
  for (let i = 0; i < 16; i++) net.addNeuron({ type: 'I' });
  for (let i = 0; i < 80; i++) {
    for (let j = 0; j < 80; j++) {
      if (i !== j && rng.next() < 0.12) net.addSynapse(i, j, { w: 0.16, delay: 1 + (i % 3) });
    }
  }
  const ext = new Float64Array(80);
  for (let i = 0; i < 24; i++) ext[i] = 1.5;
  const t0 = performance.now();
  for (let t = 0; t < 3000; t++) net.step(ext, { learn: true, structural: true });
  const elapsedMs = performance.now() - t0;
  const telBeforeSleep = net.getTelemetry();
  const homeoBefore = net.getHomeostasisMetrics();
  const rec = net.recoverSleepAdaptation(0.60);
  const homeoAfter = net.getHomeostasisMetrics();

  const sfaStable = telBeforeSleep.firingRateHz >= 1 && telBeforeSleep.firingRateHz <= 250 &&
    homeoBefore.meanAdaptation > 0.01 && rec.adaptationRecovered > 0.005 &&
    homeoAfter.meanAdaptation < homeoBefore.meanAdaptation;

  // 2. Mémoire de travail à court terme (dialogue + vision + web + anomalie + décroissance + curiosité)
  const eng = new NeuroCoreEngine({ seed: 1802 });
  eng.sequence.learnSequence('les dauphins nagent dans les océans profonds et chantent sous la lune bleue', { epochs: 3 });
  const g1 = new Array(144).fill(0);
  for (let i = 0; i < 12; i++) { g1[6 * 12 + i] = 1; g1[i * 12 + 6] = 1; }
  eng.gremlin.observePattern(g1, { train: true, label: 'Étoile' });
  eng.gremlin.onWebPageLearned({ title: 'Dauphin', words: 42, images: 1 });
  eng.gremlin.converse('les dauphins chantent');
  // Test anomalie → NA spike + trace mémoire de travail (plage nominale 0..100)
  for (let i = 0; i < 45; i++) eng.gremlin.observeStreamValue(50 + 2 * Math.sin(i * 0.35));
  eng.agent.noradrenaline = 0.35;
  const naBefore = eng.agent.noradrenaline;
  eng.gremlin.observeStreamValue(99);
  const naAfter = eng.agent.noradrenaline;
  const wmInitial = eng.gremlin.getWorkingMemory();
  const hasChat = wmInitial.some(it => it.kind === 'chat');
  const hasVision = wmInitial.some(it => it.kind === 'vision');
  const hasWeb = wmInitial.some(it => it.kind === 'web');
  const hasAnom = wmInitial.some(it => it.kind === 'anomaly');

  // Boost intrinsèque CuriosityEngine sur un sujet présent dans la mémoire de travail
  const scoreMatch = eng.curiosity.scoreItem({ topic: 'Dauphin', priority: 0.5, reasonType: 'seed' });
  const scoreOther = eng.curiosity.scoreItem({ topic: 'Quartz', priority: 0.5, reasonType: 'seed' });
  const curiosityBoostOk = scoreMatch > scoreOther;

  // Décroissance exponentielle sur ticks
  const wBeforeDecay = wmInitial[0].weight;
  for (let i = 0; i < 40; i++) eng.gremlin.tick({ learn: false });
  const wmAfter = eng.gremlin.getWorkingMemory();
  const topAfter = wmAfter.find(it => it.label === wmInitial[0].label);
  const decayOk = !topAfter || topAfter.weight < wBeforeDecay * 0.7;

  // 3. Sommeil priorisé + élagage synaptique intelligent (conserve >= 2 synapses vitales par neurone)
  for (let i = 0; i < 40; i++) eng.agent.step({ learn: true });
  // Injecte quelques synapses faibles bruitées pour vérifier l'élagage ciblé sans détruire le réseau
  for (let i = 0; i < 12; i++) {
    const sIdx = eng.agent.net.addSynapse(i % 10, (i + 5) % eng.agent.net.neurons.length, { w: 0.006, delay: 7, plastic: true });
    if (eng.agent.net.synapses[sIdx]) { eng.agent.net.synapses[sIdx].w = 0.006; eng.agent.net.synapses[sIdx].activity = 0.0; }
  }
  const sleepRep = eng.gremlin.consolidateSleepAll(5);
  const sleepOk = sleepRep.episodesReplayed > 0 &&
    sleepRep.synapsesPruned > 0 &&
    typeof sleepRep.synapsesConsolidated === 'number' &&
    sleepRep.adaptationRecovered >= 0 &&
    sleepRep.stabilityGain >= 0 &&
    eng.agent.net.getTelemetry().synapsesAlive > 40;

  // 4. Rétro-compatibilité JSON v1.7 (neurones objets, sans workingMemory/sfa) -> v1.8 + compaction JSON + dirty-skip
  const v18Json = eng.exportBrain();
  const v18Bytes = Buffer.byteLength(v18Json, 'utf8');
  const legacyObj = JSON.parse(v18Json);
  legacyObj.version = '1.7.0';
  delete legacyObj.gremlin.workingMemory;
  delete legacyObj.gremlin.lastSleepReport;
  // Reconstruit un réseau au format objet v1.7 pour tester la rétro-compatibilité stricte
  for (const key of ['sequence', 'pattern', 'anomaly', 'agent']) {
    const netObj = legacyObj[key].net;
    delete netObj.neuronsFormat;
    netObj.neurons = netObj.neurons.map(a => ({
      id: a[0], type: a[1], group: a[2], v: a[3], vPeak: a[4], vBase: a[5],
      theta: a[6], refrac: a[8], xPre: a[9], xPost: a[10], lastSpikeTick: a[11], avgRate: a[12], homeostatic: !!a[13]
    }));
    netObj.delayBuffer = netObj.delayBuffer.map(d => Array.isArray(d) ? d : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  }
  const legacyBytes = Buffer.byteLength(JSON.stringify(legacyObj), 'utf8');
  const restored = new NeuroCoreEngine({ seed: 99 });
  restored.importBrain(legacyObj);
  const compatOk = restored.gremlin.name === eng.gremlin.name &&
    Array.isArray(restored.gremlin.workingMemory) &&
    restored.agent.net.neurons.every(n => typeof n.sfa === 'number');
  const compactOk = v18Bytes < legacyBytes * 0.85;

  // NeuroSaveManager dirty-skip quand aucune modification
  const memStore = new Map();
  const memAd = {
    name: 'mem', label: 'Mémoire',
    available: () => true,
    get: async (k) => memStore.has(k) ? memStore.get(k) : null,
    put: async (k, v) => { memStore.set(k, String(v)); return true; },
    remove: async (k) => { memStore.delete(k); }
  };
  const saveMgr = new NeuroCore.NeuroSaveManager(eng, { adapters: [memAd], debounceMs: 50, periodicMs: 0 });
  await saveMgr.flushNow({ reason: 'init', force: true });
  saveMgr.dirty = false;
  const skipRes = await saveMgr.flushNow({ reason: 'idle' });
  const dirtySkipOk = !!(skipRes && skipRes.ok && skipRes.skipped === true);

  console.log('  SFA 3 000 pas : ' + elapsedMs.toFixed(1) + ' ms (' + Math.round(3000 / (elapsedMs / 1000)) + ' pas/s) | taux=' + telBeforeSleep.firingRateHz.toFixed(1) + ' Hz | adapt ' + homeoBefore.meanAdaptation + ' → ' + homeoAfter.meanAdaptation);
  console.log('  Mémoire de travail : ' + wmInitial.length + ' traces (chat=' + hasChat + ', vision=' + hasVision + ', web=' + hasWeb + ', anom=' + hasAnom + ') | NA ' + naBefore.toFixed(2) + ' → ' + naAfter.toFixed(2));
  console.log('  Sommeil priorisé : rejeux=' + sleepRep.episodesReplayed + ', élaguées=' + sleepRep.synapsesPruned + ', consolidées=' + sleepRep.synapsesConsolidated + ', récupSFA=' + sleepRep.adaptationRecovered);
  console.log('  JSON v1.8 compact : ' + (v18Bytes / 1024).toFixed(1) + ' Ko vs format v1.7 ' + (legacyBytes / 1024).toFixed(1) + ' Ko (-' + ((1 - v18Bytes / legacyBytes) * 100).toFixed(1) + '%)');

  check('Homéostasie + SFA stables sur 3 000 ticks + récupération au sommeil', sfaStable);
  check('Mémoire de travail (dialogue, vision, web, anomalie) + pic NA + décroissance exponentielle', hasChat && hasVision && hasWeb && hasAnom && naAfter > naBefore && decayOk);
  check('CuriosityEngine booste les sujets liés à la mémoire de travail active', curiosityBoostOk, scoreMatch.toFixed(2) + ' vs ' + scoreOther.toFixed(2));
  check('Sommeil priorisé : rejeu + élagage synaptique intelligent + bilan honnête', sleepOk);
  check('Rétro-compatibilité JSON v1.7 → v1.8 + compaction > 15% + dirty-skip NeuroSaveManager', compatOk && compactOk && dirtySkipOk, 'compat=' + compatOk + ', compact=' + compactOk + ', dirtySkip=' + dirtySkipOk);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 16 : Apprentissage rapide du dialogue, Pack FR & Environnement vivant (v1.9)
 * --------------------------------------------------------------------------- */
async function test16() {
  console.log('TEST 16 — Apprentissage rapide du dialogue, Pack FR & Environnement vivant (v1.9)');
  const eng = new NeuroCoreEngine({ seed: 1901 });
  const g = eng.gremlin;

  // 1. Starter pack NON chargé automatiquement au démarrage (cerveau vierge respecté)
  const cleanStart = g.dialogueMemory.length === 0 && g.starterLoaded === false && g.fastLearn === true;

  // 2. Enseignement direct Q -> R + rappel immédiat dans converse() + feedback 👍/👎
  const taught = g.teachResponse('Quel est ton plat préféré ?', 'J’adore les orbes de dopamine !');
  const rTaught = g.converse('Quel est ton plat préféré ?');
  const recallOk = rTaught.reply === 'J’adore les orbes de dopamine !' && rTaught.matchedPairId === taught.id && rTaught.matchScore >= 0.7;

  const wBefore = taught.weight;
  const fbUp = g.giveDialogueFeedback(true);
  const wAfterUp = taught.weight;
  const fbDown = g.giveDialogueFeedback(false);
  const wAfterDown = taught.weight;
  const feedbackOk = fbUp.ok && fbDown.ok && wAfterUp > wBefore && wAfterDown < wAfterUp;

  // 3. Pack d'amorce français 1 clic -> enrichit réellement SequenceLearner + dialogueMemory
  const packRes = g.loadStarterPackFR();
  const rBonj = g.converse('Bonjour !');
  const rHow = g.converse('Comment vas-tu ?');
  const rWho = g.converse('Qui es-tu ?');
  const rLearn = g.converse('Qu’as-tu appris ?');
  const noLeadingPunct = [rBonj.reply, rHow.reply, rWho.reply, rLearn.reply].every(s => s && !/^[,.;:!?]/.test(s));
  const starterOk = packRes.totalPairs >= 30 && packRes.vocabSize >= 80 && g.starterLoaded === true &&
    /bonjour/i.test(rBonj.reply) && /bien/i.test(rHow.reply) && /gremlin/i.test(rWho.reply) && noLeadingPunct;

  // 4. Environnement évolutif (thème auto jour/crépuscule/nuit, plante 0..3, orbe, miniature 12x12, hit-test)
  const themeDay = g.resolveHabitatTheme(11) === 'day';
  const themeSunset = g.resolveHabitatTheme(19) === 'sunset';
  const themeNight = g.resolveHabitatTheme(23) === 'night';
  const gridCross = new Array(144).fill(0);
  for (let i = 0; i < 12; i++) { gridCross[6 * 12 + i] = 1; gridCross[i * 12 + 6] = 1; }
  g.observePattern(gridCross, { train: true, label: 'Étoile' });
  for (let i = 0; i < 10; i++) g.pet(0.8);
  const props = g.getHabitatProps(22);
  const propsOk = themeDay && themeSunset && themeNight &&
    props.theme === 'night' &&
    props.plantStage >= 2 &&
    props.orbCrystals >= 1 &&
    Array.isArray(props.visionGrid12) && props.visionGrid12.length === 144;

  // Hit-test : Gremlin prioritaire, puis nid/orbe/cadre/plante
  g.pos = { x: 0.50, y: 0.58 };
  const hitGremlin = g.hitTestHabitatProp(0.50, 0.58) === null;
  const hitNest = g.hitTestHabitatProp(props.zones.nest.x, props.zones.nest.y) === 'nest';
  const hitOrb = g.hitTestHabitatProp(props.zones.orb.x, props.zones.orb.y) === 'orb';
  const hitVision = g.hitTestHabitatProp(props.zones.visionFrame.x, props.zones.visionFrame.y) === 'visionFrame';
  const hitPlant = g.hitTestHabitatProp(props.zones.plant.x, props.zones.plant.y) === 'plant';
  const nestAct = g.interactHabitatProp('nest');
  const hitOk = hitGremlin && hitNest && hitOrb && hitVision && hitPlant && nestAct && nestAct.action === 'sleep' && g.sleeping === true;

  // 5. Persistance JSON v1.9 + rétro-compatibilité v1.8 -> v1.9
  g.habitatTheme = 'sunset';
  const v19Json = eng.exportBrain();
  const eng2 = new NeuroCoreEngine({ seed: 2 });
  eng2.importBrain(v19Json);
  const persistOk = eng2.gremlin.dialogueMemory.length === g.dialogueMemory.length &&
    eng2.gremlin.habitatTheme === 'sunset' &&
    eng2.gremlin.starterLoaded === true;

  const v18Legacy = JSON.parse(v19Json);
  v18Legacy.version = '1.8.0';
  delete v18Legacy.gremlin.dialogueMemory;
  delete v18Legacy.gremlin.habitatTheme;
  delete v18Legacy.gremlin.fastLearn;
  delete v18Legacy.gremlin.starterLoaded;
  const engLegacy = new NeuroCoreEngine({ seed: 3 });
  engLegacy.importBrain(v18Legacy);
  const compatOk = Array.isArray(engLegacy.gremlin.dialogueMemory) &&
    engLegacy.gremlin.habitatTheme === 'auto' &&
    engLegacy.gremlin.fastLearn === true;

  console.log('  Pack FR : ' + packRes.totalPairs + ' dialogues, ' + packRes.vocabSize + ' mots en ' + packRes.elapsedMs + ' ms');
  console.log('  Exemples : "Bonjour !" → « ' + rBonj.reply.slice(0, 52) + ' » | "Plat préféré ?" → « ' + rTaught.reply + ' »');
  console.log('  Habitat : thème(22h)=' + props.theme + ', plante stade ' + props.plantStage + '/3, cristaux=' + props.orbCrystals + ', vision 12×12=' + (props.visionGrid12 ? 'OK' : 'non'));

  check('Starter pack OFF au démarrage (cerveau vierge préservé)', cleanStart);
  check('Enseignement Q→R (teachResponse) + rappel immédiat + feedback 👍/👎', recallOk && feedbackOk);
  check('Pack FR 1 clic enrichit SequenceLearner & dialogueMemory, réponses naturelles sans virgule de tête', starterOk);
  check('Habitat évolutif (thèmes auto, plante, orbe, vision 12×12, hit-test & sommeil au nid)', propsOk && hitOk);
  check('Persistance JSON v1.9 + rétro-compatibilité v1.8 → v1.9', persistOk && compatOk);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 17 : Anti-répétition stricte, curiosité diversifiée & synthèse Q→R (v1.10)
 * --------------------------------------------------------------------------- */
async function test17() {
  console.log('TEST 17 — Anti-répétition, curiosité multi-domaines & synthèse Q→R (v1.10)');
  const { canonicalTopicKey, isLowValueWikiTopic, CURIOSITY_MULTI_DOMAIN_SEEDS } = NeuroCore;

  // 1. Normalisation canonique (accents, casse, underscores, URI, ligatures, ponctuation)
  const normOk =
    canonicalTopicKey('Mémoire') === 'memoire' &&
    canonicalTopicKey('memoire') === 'memoire' &&
    canonicalTopicKey('Syst%C3%A8me_nerveux!') === 'systeme nerveux' &&
    canonicalTopicKey('Cœur_humain') === 'coeur humain' &&
    canonicalTopicKey('  « Énergie_géothermique » ') === 'energie geothermique';

  // 2. Filtrage pages méta, homonymies, listes et chronologies
  const filterOk =
    isLowValueWikiTopic('Catégorie:Biologie') &&
    isLowValueWikiTopic('Annexe:Glossaire') &&
    isLowValueWikiTopic('Mercure (homonymie)') &&
    isLowValueWikiTopic('Liste des planètes') &&
    isLowValueWikiTopic('1994') &&
    isLowValueWikiTopic('1998 en science') &&
    isLowValueWikiTopic('XXe siècle') &&
    isLowValueWikiTopic('14 juillet') &&
    !isLowValueWikiTopic('Bioluminescence') &&
    !isLowValueWikiTopic('Trou noir');

  // 3. Anti-répétition stricte (doublons, redirections, empreinte de contenu) + persistance
  const eng = new NeuroCoreEngine({ seed: 1101 });
  const cur = eng.curiosity;
  const longBioText = 'La bioluminescence est la production et l’émission de lumière par un organisme vivant résultant d’une réaction chimique au cours de laquelle l’énergie chimique est convertie en énergie lumineuse. Ce phénomène fascinant se rencontre chez de nombreuses espèces marines des abysses, chez les lucioles et chez certains champignons nocturnes.';
  const longSpaceText = 'Un trou noir est un objet céleste si compact que l’intensité de son champ gravitationnel empêche toute forme de matière ou de rayonnement de s’en échapper. De tels objets ne peuvent ni émettre, ni diffuser la lumière et sont donc noirs, ce qui en astronomie revient à dire qu’ils sont optiquement invisibles.';
  const longOceanText = 'Les abysses désignent les profondeurs océaniques situées au-delà de deux mille mètres sous la surface des mers, caractérisées par l’obscurité totale, des températures glaciales et une pression hydrostatique colossale. Malgré ces conditions extrêmes, une faune singulière prospère autour des sources hydrothermales.';

  const articles = {
    'bioluminescence': {
      title: 'Bioluminescence',
      url: 'https://fr.wikipedia.org/wiki/Bioluminescence',
      text: longBioText,
      sentences: longBioText.split(/(?<=\.)\s+/),
      links: ['Abysses', 'Bioluminescent', 'Liste des poissons', '2024', 'Trou noir'],
      images: []
    },
    'lumiere vivante': {
      // Redirection vers Bioluminescence déjà visité !
      title: 'Bioluminescence',
      redirectedFrom: 'Lumière vivante',
      url: 'https://fr.wikipedia.org/wiki/Bioluminescence',
      text: longBioText,
      sentences: longBioText.split(/(?<=\.)\s+/),
      links: [],
      images: []
    },
    'copie biolum': {
      // Titre différent mais même texte (empreinte FNV-1a identique)
      title: 'Émission lumineuse biologique',
      url: 'https://fr.wikipedia.org/wiki/Emission_lumineuse',
      text: longBioText,
      sentences: longBioText.split(/(?<=\.)\s+/),
      links: [],
      images: []
    },
    'trou noir': {
      title: 'Trou noir',
      url: 'https://fr.wikipedia.org/wiki/Trou_noir',
      text: longSpaceText,
      sentences: longSpaceText.split(/(?<=\.)\s+/),
      links: ['Nébuleuse', 'Exoplanète'],
      images: []
    },
    'abysses': {
      title: 'Abysses',
      url: 'https://fr.wikipedia.org/wiki/Abysses',
      text: longOceanText,
      sentences: longOceanText.split(/(?<=\.)\s+/),
      links: ['Récif corallien'],
      images: []
    }
  };
  const mockFetch = async (topic) => {
    const k = canonicalTopicKey(topic);
    if (articles[k]) return articles[k];
    const txt = 'Le sujet ' + topic + ' représente un domaine remarquable de la connaissance humaine, étudié par les chercheurs pour comprendre les mécanismes naturels, historiques et scientifiques qui façonnent notre monde moderne et inspirent de nouvelles découvertes passionnantes.';
    return { title: topic, url: 'https://fr.wikipedia.org/wiki/' + encodeURIComponent(topic), text: txt, sentences: [txt], links: ['Fractale', 'Acoustique'], images: [] };
  };

  // Enseigne d'abord une réponse utilisateur protégée sur Bioluminescence
  eng.gremlin.teachResponse('Parle-moi de Bioluminescence', 'Ma réponse perso sur la lumière vivante !', { source: 'user', silent: true });

  const rBio = await cur.exploreNext({ manual: true, topic: 'Bioluminescence', fetchArticle: mockFetch });
  const rDupDirect = await cur.exploreNext({ manual: true, topic: 'bioluminescénce', fetchArticle: mockFetch }); // accent différent -> bloqué
  const rDupRedirect = await cur.exploreNext({ manual: true, topic: 'Lumière vivante', fetchArticle: mockFetch }); // redirection -> bloqué
  const rDupFp = await cur.exploreNext({ manual: true, topic: 'Copie biolum', fetchArticle: mockFetch }); // empreinte identique -> bloqué
  const antiRepOk = rBio.ok && !rDupDirect.ok && rDupDirect.duplicate === true &&
    !rDupRedirect.ok && rDupRedirect.duplicate === true &&
    !rDupFp.ok && rDupFp.duplicate === true &&
    cur.skippedDuplicates >= 3;

  // Vérifie que la paire utilisateur sur Bioluminescence n'a PAS été écrasée, mais que Trou noir reçoit une Q→R auto !
  const rSpace = await cur.exploreNext({ manual: true, topic: 'Trou noir', fetchArticle: mockFetch });
  const askUser = eng.gremlin.converse('Parle-moi de Bioluminescence', { learn: false });
  const askAuto = eng.gremlin.converse('Qu’est-ce que Trou noir ?', { learn: false });
  const qaSynthOk = rSpace.ok && rSpace.record.qaAdded === true &&
    /réponse perso/i.test(askUser.reply) &&
    /objet céleste|champ gravitationnel/i.test(askAuto.reply);

  // 4. Pénalité anti-cluster sur les radicaux récents
  cur.setConfig({ mode: 'explorer' });
  const scoreCluster = cur.scoreItem({ topic: 'Bioluminescent marin', key: 'bioluminescent marin', domain: 'Biologie', reasonType: 'wiki_link', priority: 0.9 });
  const scoreFresh = cur.scoreItem({ topic: 'Architecture gothique', key: 'architecture gothique', domain: 'Architecture', reasonType: 'wiki_link', priority: 0.9 });
  const antiClusterOk = scoreFresh > scoreCluster + 0.8 && CURIOSITY_MULTI_DOMAIN_SEEDS.length >= 60;

  // 5. Mode Aléatoire + exploreSurprise() avec mock fetchRandomTitles (sans répétition)
  const randPool = ['Catégorie:Test', 'Bioluminescence', 'Machine d’Anticythère', 'Fjord', 'Origami'];
  const mockRandom = async () => randPool.slice();
  cur.setConfig({ mode: 'random' });
  const rRand1 = await cur.exploreSurprise({ fetchArticle: mockFetch, fetchRandomTitles: mockRandom });
  const rRand2 = await cur.exploreNext({ manual: true, fetchArticle: mockFetch, fetchRandomTitles: mockRandom });
  const randomOk = rRand1.ok && rRand2.ok &&
    canonicalTopicKey(rRand1.record.title) === 'machine d anticythere' &&
    canonicalTopicKey(rRand2.record.title) === 'fjord' &&
    rRand1.record.title !== rRand2.record.title;

  // 6. Persistance v1.10 (mode, skippedDuplicates, visited, fingerprints) + rétro-compat v1.9
  const exported = eng.exportBrain();
  const eng2 = new NeuroCoreEngine({ seed: 1102 });
  eng2.importBrain(exported);
  const rAfterReload = await eng2.curiosity.exploreNext({ manual: true, topic: 'Bioluminescence', fetchArticle: mockFetch });
  const persistV110Ok = eng2.curiosity.mode === 'random' &&
    eng2.curiosity.skippedDuplicates >= cur.skippedDuplicates &&
    eng2.curiosity.isVisited('Trou_noir') &&
    !rAfterReload.ok && rAfterReload.duplicate === true &&
    eng2.curiosity.enabled === false;

  const v19Legacy = JSON.parse(exported);
  v19Legacy.version = '1.9.0';
  v19Legacy.curiosity = {
    maxPagesPerSession: 5, cooldownSec: 25, announceVoice: true, learnImages: true,
    seeds: ['Neurone', 'Synapse'], queue: [{ topic: 'Mémoire', reason: 'test', reasonType: 'seed', priority: 0.5 }],
    visited: ['Neurone', 'Mémoire'], history: []
  };
  const engLegacy = new NeuroCoreEngine({ seed: 1103 });
  engLegacy.importBrain(v19Legacy);
  const compatV19Ok = engLegacy.curiosity.mode === 'balanced' &&
    engLegacy.curiosity.isVisited('Memoire') &&
    engLegacy.curiosity.queue.length === 0; // 'Mémoire' déjà visité purgé de la file !

  console.log('  Pool multi-domaines : ' + CURIOSITY_MULTI_DOMAIN_SEEDS.length + ' sujets | Doublons bloqués : ' + cur.skippedDuplicates + ' | Visités : ' + cur.visited.length);
  console.log('  Anti-cluster : frais=' + scoreFresh.toFixed(2) + ' vs cluster=' + scoreCluster.toFixed(2) + ' | Aléatoire : ' + rRand1.record.title + ' → ' + rRand2.record.title);

  check('canonicalTopicKey normalise accents, casse, underscores, URI & ligatures', normOk);
  check('isLowValueWikiTopic filtre méta, homonymies, listes, années & dates', filterOk);
  check('Anti-répétition bloque doublons directs, redirections & empreintes identiques', antiRepOk);
  check('Synthèse Q→R automatique depuis Wikipédia sans écraser les paires utilisateur', qaSynthOk);
  check('Pénalité anti-cluster & pool multi-domaines (>= 60 sujets)', antiClusterOk);
  check('Découverte aléatoire & bouton Sujet surprise (modes Explorer / Aléatoire)', randomOk);
  check('Persistance v1.10 (visited, fingerprints, mode, doublons) & rétro-compat v1.9', persistV110Ok && compatV19Ok);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 18 : Synapses SNN avancées — STC, Triplet-STDP/BCM, R-STDP double échelle & Persistance v1.11
 * --------------------------------------------------------------------------- */
async function test18() {
  console.log('TEST 18 — Synapses SNN avancées : STC, BCM, R-STDP double échelle & Santé (v1.11)');

  // 1. Synaptic Tagging & Capture (STC) : tag pendant apprentissage + capture PRP -> consolidation wBase
  const sl = new NeuroCore.SequenceLearner({ seed: 101 });
  const corpusA = 'le soleil brille sur la mer bleue et les oiseaux chantent doucement dans le ciel clair';
  const corpusB = 'la lune eclaire la foret sombre et les loups hurlent doucement dans la nuit froide et les oiseaux volent loin';
  const corpusNoise = 'un robot marche vite dans la ville moderne et la pluie tombe sur le toit rouge et le vent souffle fort';
  sl.learnSequence(corpusA, { epochs: 5 });
  const capRes = sl.net.captureTaggedSynapses(1.0);
  const evalA1 = sl.evaluate(corpusA);
  const healthAfterA = sl.net.getSynapticHealth();

  // Apprentissage interférent (corpus B + bruit) : les synapses consolidées résistent à l'oubli catastrophique
  sl.learnSequence(corpusB, { epochs: 5 });
  sl.learnSequence(corpusNoise, { epochs: 4 });
  const evalA2 = sl.evaluate(corpusA);
  const healthAfterB = sl.net.getSynapticHealth();
  const stcCaptureOk = capRes.captured >= 10 && healthAfterA.consolidatedCount >= 5 && healthAfterA.meanConsolidation > 0.05;
  const antiForgetOk = evalA2.top1 >= 0.80 && evalA2.meanSurprise <= 0.10;

  // 2. Métaplasticité BCM + soft-bounding : évite la saturation massive et garde des poids riches
  const bcmActive = sl.net.neurons.some(n => n.homeostatic && typeof n.bcmTheta === 'number' && n.bcmTheta > 0);
  const satRatio = healthAfterB.totalPlastic > 0 ? healthAfterB.saturatedCount / healthAfterB.totalPlastic : 0;
  const bcmHealthOk = bcmActive && satRatio < 0.35 && healthAfterB.weightEntropy > 1.8 && healthAfterB.healthScore >= 60;

  // 3. R-STDP double échelle (e + eSlow) : crédit différé via applyDopamine après délai silencieux
  const delayedNet = new NeuroCore.SpikingNetwork({ seed: 1112, aPlus: 0.12, lrMod: 0.35, tauElig: 8, tauEligSlow: 90, eligSlowMix: 0.5 });
  const preId = delayedNet.addNeuron({ type: 'E', group: 'in', vBase: 1.0, homeostatic: false });
  const postId = delayedNet.addNeuron({ type: 'E', group: 'out', vBase: 1.0, homeostatic: true });
  const synIdx = delayedNet.addSynapse(preId, postId, { w: 0.35, delay: 1, plastic: true, modulatory: true, wMax: 2.0 });
  const wBefore = delayedNet.synapses[synIdx].w;
  // Pré puis post déchargent (causal), puis délai silencieux de 30 ticks (e rapide quasi nul, eSlow encore actif!)
  delayedNet.step([2.5, 0], { learn: true, structural: false });
  delayedNet.step([0, 2.5], { learn: true, structural: false });
  for (let t = 0; t < 30; t++) delayedNet.step(null, { learn: true, structural: false });
  const eFastAfterDelay = delayedNet.synapses[synIdx].e;
  const eSlowAfterDelay = delayedNet.synapses[synIdx].eSlow;
  delayedNet.applyDopamine(1.0);
  const wAfter = delayedNet.synapses[synIdx].w;
  const dualEligOk = eSlowAfterDelay > eFastAfterDelay * 2 && wAfter > wBefore + 0.005 && delayedNet.synapses[synIdx].consol > 0;

  // 4. Élagage intelligent protège les synapses consolidées + bourgeonnement de sauvetage
  const pNet = new NeuroCore.SpikingNetwork({ seed: 1113, pruneThreshold: 0.05, pruneMinAge: 10, structuralInterval: 10 });
  const p0 = pNet.addNeuron({ type: 'E', group: 'src', vBase: 1.0 });
  const p1 = pNet.addNeuron({ type: 'E', group: 'dst', vBase: 1.0 });
  const p2 = pNet.addNeuron({ type: 'E', group: 'dst', vBase: 1.0 });
  const sConsol = pNet.addSynapse(p0, p1, { w: 0.01, wBase: 0.01, consol: 0.65, delay: 1, plastic: true });
  const sNoise = pNet.addSynapse(p0, p2, { w: 0.01, wBase: 0.01, consol: 0.0, delay: 1, plastic: true });
  pNet.synapses[sConsol].age = 100; pNet.synapses[sConsol].activity = 0.0;
  pNet.synapses[sNoise].age = 100; pNet.synapses[sNoise].activity = 0.0;
  pNet.runStructuralPlasticity();
  const smartPruneOk = pNet.synapses[sConsol].alive === true && pNet.synapses[sNoise].alive === false;

  // 5. Persistance JSON v1.11 (wBase/consol/tag/eSlow + synapticHealth) & rétro-compat v1.8/v1.9/v1.10
  const eng = new NeuroCoreEngine({ seed: 1114 });
  eng.sequence.learnSequence(corpusA, { epochs: 3 });
  eng.gremlin.teachResponse('comment ca va', 'Je vais super bien merci !');
  const sleepRep = eng.gremlin.consolidateSleepAll(4);
  const hBefore = eng.getSynapticHealth();
  const exported = eng.exportBrain();
  const engReloaded = new NeuroCoreEngine({ seed: 1115 });
  engReloaded.importBrain(exported);
  const hAfter = engReloaded.getSynapticHealth();
  const persistV111Ok = sleepRep.synapsesCaptured >= 0 &&
    hBefore.totalPlastic === hAfter.totalPlastic &&
    hAfter.consolidatedCount > 0 &&
    Math.abs(hBefore.meanConsolidation - hAfter.meanConsolidation) < 0.02;

  // Rétro-compatibilité v1.10 : tuples synapses de longueur 12 (sans wBase/consol/tag/eSlow) et neurones de longueur 14
  const legacyV110 = JSON.parse(exported);
  legacyV110.version = '1.10.0';
  for (const mod of ['sequence', 'pattern', 'anomaly', 'agent']) {
    legacyV110[mod].net.synapses = legacyV110[mod].net.synapses.map(a => a.slice(0, 12));
    legacyV110[mod].net.neurons = legacyV110[mod].net.neurons.map(a => Array.isArray(a) ? a.slice(0, 14) : a);
  }
  const engLegacy = new NeuroCoreEngine({ seed: 1116 });
  engLegacy.importBrain(legacyV110);
  const compatV110Ok = engLegacy.getSynapticHealth().totalPlastic === hBefore.totalPlastic &&
    engLegacy.sequence.net.synapses.every(s => typeof s.wBase === 'number' && typeof s.consol === 'number' && typeof s.tag === 'number');

  console.log('  STC : capturées=' + capRes.captured + ' | rétention A=' + (evalA2.top1 * 100).toFixed(1) + '% (surp ' + evalA2.meanSurprise.toFixed(3) + ') | sat=' + (satRatio * 100).toFixed(1) + '% | entropie=' + healthAfterB.weightEntropy.toFixed(2));
  console.log('  R-STDP différé : eFast=' + eFastAfterDelay.toFixed(4) + ' vs eSlow=' + eSlowAfterDelay.toFixed(4) + ' | w ' + wBefore.toFixed(3) + ' → ' + wAfter.toFixed(3) + ' | Santé=' + hAfter.healthScore + '%');

  check('STC : capture PRP + consolidation wBase/consol lors de l\'apprentissage', stcCaptureOk);
  check('Protection contre l\'oubli catastrophique (corpus A préservé après corpus B + bruit)', antiForgetOk, 'top1=' + evalA2.top1.toFixed(3) + ', surp=' + evalA2.meanSurprise.toFixed(3));
  check('Métaplasticité BCM + soft-bounding : saturation contenue & bonne entropie des poids', bcmHealthOk, 'sat=' + (satRatio * 100).toFixed(1) + '%, H=' + healthAfterB.weightEntropy.toFixed(2));
  check('R-STDP double échelle (e + eSlow) : apprentissage sous récompense différée', dualEligOk, 'w ' + wBefore.toFixed(3) + ' → ' + wAfter.toFixed(3));
  check('Élagage intelligent : protège les synapses consolidées et élague le bruit non consolidé', smartPruneOk);
  check('Persistance JSON v1.11 (wBase/consol/tag/eSlow) & rétro-compatibilité v1.10', persistV111Ok && compatV110Ok);
  console.log('');
}


/* -------------------------------------------------------------------------
 * TEST 19 : Vision caméra locale sur appareil (CameraVisionEngine v1.12)
 *   - OFF par défaut (zéro accès matériel / réseau au démarrage)
 *   - processGrid12 -> PatternLearner + STC + mise à jour habitat/visionState
 *   - Étiquetage d'objets réels (« Tasse », « Clavier ») + reconnaissance ultérieure
 *     + mémoire de travail & Q->R sans écraser les réponses enseignées utilisateur
 *   - Détection de mouvement / changement de scène -> AnomalyDetector + pic NA
 *   - Arrêt propre / arrière-plan libérant les pistes MediaStream
 *   - Persistance JSON v1.12 (visionLabels, prefs) + rétro-compatibilité v1.11
 * ------------------------------------------------------------------------- */
function test19() {
  console.log('TEST 19 — Vision caméra locale SNN (CameraVisionEngine v1.12)');
  const eng = new NeuroCoreEngine({ seed: 1212 });
  const cam = eng.camera;

  // 1. OFF par défaut
  const defaultOffOk = !!cam && cam.enabled === false && cam.active === false &&
    cam.framesProcessed === 0 && cam.facingMode === 'environment';

  // Deux motifs 12x12 bien distincts simulant « Tasse » (forme O) et « Clavier » (grille horizontale)
  const rng = new SeededRNG(1212);
  const gridTasse = generateShapeGrid('O', rng, 0.02);
  const gridClavier = new Float64Array(144);
  for (let y = 3; y <= 8; y++) {
    for (let x = 1; x <= 10; x++) {
      if ((y % 2 === 1) || (x === 1 || x === 10)) gridClavier[y * 12 + x] = 0.95;
    }
  }

  // 2. processGrid12 -> PatternLearner + STC + habitat lastGrid
  const beforeTagged = eng.pattern.net.getSynapticHealth().consolidatedCount + eng.pattern.net.getSynapticHealth().taggedCount;
  const f1 = cam.processGrid12(gridTasse, { source: 'camera', nowMs: 1000 });
  const afterTagged = eng.pattern.net.getSynapticHealth().consolidatedCount + eng.pattern.net.getSynapticHealth().taggedCount;
  const processOk = f1 && f1.framesProcessed === 1 && eng.pattern.lastGrid && eng.pattern.lastGrid.length === 144 &&
    eng.gremlin.visionState.patternsObserved >= 1 && afterTagged >= beforeTagged;

  // 3. Protection des réponses Q->R utilisateur + apprentissage d'objets (« Tasse », « Clavier »)
  eng.gremlin.teachResponse('Que vois-tu ?', 'Réponse personnalisée par Philou.', { source: 'correction', silent: true });
  const tTasse = cam.teachGridLabel(gridTasse, 'Tasse', { nowMs: 2000 });
  const tClavier = cam.teachGridLabel(gridClavier, 'Clavier', { nowMs: 3000 });

  // Vérifie que la réponse utilisateur sur « Que vois-tu ? » n'a PAS été écrasée,
  // mais que « À quoi ressemble Tasse ? » a bien été enregistrée
  const dmUser = eng.gremlin.dialogueMemory.find(d => d.q === 'Que vois-tu ?');
  const dmObj = eng.gremlin.dialogueMemory.find(d => /tasse/i.test(d.q));
  const dialogueSafeOk = !!dmUser && dmUser.a.includes('Philou') && !!dmObj && /Tasse/i.test(dmObj.a);

  // Reconnaissance ultérieure (sans apprentissage) des deux objets + mémoire de travail
  const recTasse = cam.processGrid12(gridTasse, { forceLearn: false, nowMs: 4000 });
  const recClavier = cam.processGrid12(gridClavier, { forceLearn: false, nowMs: 5000 });
  const wmHasObjects = eng.gremlin.getWorkingMemory().some(w => /Tasse|Clavier/i.test(w.label));
  const labelRecogOk = tTasse.ok && tClavier.ok &&
    recTasse.recognized && recTasse.label === 'Tasse' &&
    recClavier.recognized && recClavier.label === 'Clavier' && wmHasObjects;

  // 4. Mouvement / changement de scène brusque -> AnomalyDetector + pic NA
  for (let i = 0; i < 24; i++) eng.anomaly.observe(2.0, { learn: true });
  cam.processGrid12(new Float64Array(144), { forceLearn: false, nowMs: 6000 }); // scène calme
  const naBefore = eng.agent.noradrenaline;
  const fullBright = new Float64Array(144).fill(0.95);
  const spikeRes = cam.processGrid12(fullBright, { forceLearn: false, nowMs: 7000 });
  const naAfter = eng.agent.noradrenaline;
  const motionOk = spikeRes.motionScore >= 0.5 && spikeRes.motionSpike === true &&
    spikeRes.anomaly && spikeRes.anomaly.isAnomaly === true && naAfter > naBefore;

  // 5. Arrêt propre & pause en arrière-plan libérant les pistes MediaStream
  let tracksStopped = 0;
  cam.stream = {
    getTracks: () => [{ stop: () => { tracksStopped++; } }, { stop: () => { tracksStopped++; } }]
  };
  cam.active = true;
  cam.enabled = true;
  cam.pauseForBackground();
  const stopOk = tracksStopped === 2 && cam.active === false && cam.enabled === false && cam.stream === null;

  // 6. Persistance JSON v1.12 + rétro-compatibilité v1.11 (sans champ camera)
  cam.setPrefs({ facingMode: 'user', intervalMs: 600, announceVoice: true });
  const exported = eng.exportBrain();
  const engReloaded = new NeuroCoreEngine({ seed: 1213 });
  engReloaded.importBrain(exported);
  const persistV112Ok = engReloaded.camera.enabled === false &&
    engReloaded.camera.active === false &&
    engReloaded.camera.facingMode === 'user' &&
    engReloaded.camera.intervalMs === 600 &&
    engReloaded.camera.announceVoice === true &&
    engReloaded.camera.visionLabels.length === 2 &&
    engReloaded.camera.visionLabels.some(l => l.label === 'Tasse') &&
    engReloaded.camera.visionLabels.some(l => l.label === 'Clavier');

  const legacyV111 = JSON.parse(exported);
  legacyV111.version = '1.11.0';
  delete legacyV111.camera;
  const engLegacy = new NeuroCoreEngine({ seed: 1214 });
  engLegacy.importBrain(legacyV111);
  const compatV111Ok = !!engLegacy.camera && engLegacy.camera.enabled === false &&
    engLegacy.camera.visionLabels.length === 0;

  console.log('  Caméra : frames=' + cam.framesProcessed + ' | objets=' + cam.visionLabels.map(v => v.label).join(', ') +
    ' | mvt=' + spikeRes.motionScore.toFixed(2) + ' | NA ' + naBefore.toFixed(2) + '→' + naAfter.toFixed(2));
  check('CameraVisionEngine éteint par défaut (0 appel matériel au démarrage)', defaultOffOk);
  check('processGrid12 entraîne PatternLearner (STC) et met à jour visionState / habitat 12x12', processOk);
  check('Étiquetage & reconnaissance d’objets (« Tasse », « Clavier ») + mémoire de travail', labelRecogOk);
  check('Dialogue Q->R caméra sûr (respecte les réponses enseignées par l’utilisateur)', dialogueSafeOk);
  check('Détection de mouvement / changement de scène -> AnomalyDetector + pic NA', motionOk);
  check('pauseForBackground / stop libère proprement toutes les pistes MediaStream', stopOk);
  check('Persistance JSON v1.12 (visionLabels & prefs) + rétro-compatibilité v1.11', persistV112Ok && compatV111Ok);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 20 : Parole libre autonome SNN (v1.13)
 * --------------------------------------------------------------------------- */
function test20() {
  console.log('TEST 20 — Parole libre autonome SNN (generateFreeSequence, modes, STC 👍/👎, v1.13)');
  const eng = new NeuroCoreEngine({ seed: 2013 });
  const g = eng.gremlin;

  // 1. Timer autonome OFF par défaut au démarrage + 0 déclenchement si OFF
  const defaultOff = g.freeSpeechEnabled === false &&
    g.speechMode === 'free' &&
    g.freeSpeechIntervalSec === 45 &&
    g.maybeSpeakSpontaneously(Date.now() + 120000) === null;

  // 2. Honnêteté sur cerveau vierge / minuscule
  const tiny1 = g.speakFreely({ mode: 'creative' });
  const tiny2 = g.speakFreely({ mode: 'free' });
  const tinyHonestOk = /0\/6/.test(tiny1.text) && /0\/6/.test(tiny2.text) && tiny1.text !== tiny2.text;

  // 3. Alimente les vraies synapses (Pack FR + phrases variées + mémoire de travail + vision + web)
  g.loadStarterPackFR();
  eng.sequence.learnSequence('les etoiles brillent doucement dans la nuit calme et curieuse.', { epochs: 3 });
  eng.sequence.learnSequence('les synapses relient les souvenirs lumineux et les idees nouvelles.', { epochs: 3 });
  eng.sequence.learnSequence('le petit gremlin observe la tasse bleue pres du jardin tranquille.', { epochs: 3 });

  // 4. SequenceLearner.generateFreeSequence : variété, anti-boucle de bigrammes, nettoyage français, arêtes réelles
  const seqOutputs = new Set();
  let allClean = true;
  let hasRealChains = true;
  let noBigramLoops = true;
  for (let i = 0; i < 8; i++) {
    const out = eng.sequence.generateFreeSequence(i % 2 === 0 ? 'les' : 'synapses', {
      temperature: 1.05,
      maxWords: 10,
      minWords: 4,
      topK: 8
    });
    if (!out.text || /^[,.;:!?]/.test(out.text) || !/[.!?…]$/.test(out.text)) allClean = false;
    if (!Array.isArray(out.chain) || out.chain.length === 0) hasRealChains = false;
    // Vérifie qu'aucun bigramme n'apparaît deux fois dans la chaîne
    const seenBg = new Set();
    for (const e of out.chain) {
      const k = e.from + '→' + e.to;
      if (seenBg.has(k)) noBigramLoops = false;
      seenBg.add(k);
    }
    seqOutputs.add(out.text);
  }
  const genFreeOk = seqOutputs.size >= 3 && allClean && hasRealChains && noBigramLoops;

  // 5. Contexte vivant (workingMemory + visionLabels + curiosity history) tissé dans speakFreely()
  g.pushWorkingMemory('Télescope', 'chat', 0.92);
  const gridObj = new Array(144).fill(0);
  for (let i = 0; i < 144; i++) if ((i % 12) >= 3 && (i % 12) <= 8) gridObj[i] = 0.85;
  eng.camera.processGrid12(gridObj, { train: true });
  eng.camera.teachGridLabel(gridObj, 'Tasse');
  eng.curiosity.history.push({ title: 'Aurore boréale', key: 'aurore boreale', ts: Date.now(), words: 45 });

  const outGuided = g.speakFreely({ mode: 'guided' });
  const outCreative = g.speakFreely({ mode: 'creative' });
  const outVision = g.speakFreely({ mode: 'free', source: 'vision' });
  const outWeb = g.speakFreely({ mode: 'free', source: 'web' });
  const outMem = g.speakFreely({ mode: 'free', source: 'memory' });
  const outQuest = g.speakFreely({ mode: 'free', source: 'question' });

  const freeBatch = [];
  for (let i = 0; i < 6; i++) freeBatch.push(g.speakFreely({ mode: 'free' }).text);
  const uniqueFreeBatch = new Set(freeBatch).size;
  const modesContextOk = Boolean(outGuided.text) &&
    outCreative.source === 'snn' && outCreative.chain.length > 0 &&
    outVision.source === 'vision' && /Tasse/i.test(outVision.text) &&
    outWeb.source === 'web' && /Aurore boréale/i.test(outWeb.text) &&
    outMem.source === 'memory' &&
    outQuest.source === 'question' && /\?$/.test(outQuest.text) &&
    uniqueFreeBatch >= 5;

  // 6. Notation 👍 (+1) / 👎 (-1) modifie réellement les poids synaptiques SequenceLearner de la chaîne
  const edge0 = outCreative.chain[0];
  const preId = eng.sequence.tokenToId.get(edge0.from);
  const postId = eng.sequence.tokenToId.get(edge0.to);
  const getEdgeWeight = () => {
    const s = eng.sequence.net.synapses.find(x => x.alive && x.plastic && x.pre === preId && x.post === postId);
    return s ? s.w : 0;
  };
  const w0 = getEdgeWeight();
  const rUp = g.rateFreeThought(outCreative.id, 1);
  const wUp = getEdgeWeight();
  const rDown = g.rateFreeThought(outCreative.id, -1);
  const wDown = getEdgeWeight();
  const ratingOk = rUp.ok && rUp.updatedEdges >= 1 && wUp > w0 &&
    rDown.ok && rDown.updatedEdges >= 1 && wDown < wUp &&
    g.freeSpeechLog.find(it => it.id === outCreative.id).rating === -1;

  // 7. maybeSpeakSpontaneously respecte pause, sommeil, réveil et cadence
  g.setFreeSpeechPrefs({ freeSpeechEnabled: true, freeSpeechIntervalSec: 20 });
  const t0 = 1700000000000;
  g._lastSpontaneousAt = t0;
  const blockedCooldown = g.maybeSpeakSpontaneously(t0 + 10000) === null;
  g.pauseFreeSpeechForBackground();
  const blockedBg = g.maybeSpeakSpontaneously(t0 + 30000) === null;
  g.resumeFreeSpeechFromBackground();
  g.sleeping = true;
  const blockedSleep = g.maybeSpeakSpontaneously(t0 + 30000) === null;
  g.sleeping = false;
  const wakeSpoke = g.maybeSpeakSpontaneously(t0 + 30000);
  const afterInterval = g.maybeSpeakSpontaneously(t0 + 55000);
  const timerOk = blockedCooldown && blockedBg && blockedSleep &&
    Boolean(wakeSpoke && wakeSpoke.text) && Boolean(afterInterval && afterInterval.text);

  // 8. Persistance JSON v1.13 (freeSpeechEnabled reste OFF au redémarrage à froid) + rétro-compatibilité v1.12
  g.setFreeSpeechPrefs({ speechMode: 'creative', freeSpeechIntervalSec: 90, freeSpeechCreativity: 1.05, freeSpeechEnabled: true });
  const snap113 = eng.exportBrain();
  const eng2 = new NeuroCoreEngine({ seed: 2 });
  eng2.importBrain(snap113);
  const persistV113Ok = eng2.gremlin.speechMode === 'creative' &&
    eng2.gremlin.freeSpeechIntervalSec === 90 &&
    Math.abs(eng2.gremlin.freeSpeechCreativity - 1.05) < 0.01 &&
    eng2.gremlin.freeSpeechEnabled === false &&
    eng2.gremlin.freeSpeechLog.length === g.freeSpeechLog.length;

  const v112Legacy = JSON.parse(snap113);
  v112Legacy.version = '1.12.0';
  delete v112Legacy.gremlin.fsCfg;
  delete v112Legacy.gremlin.fsLog;
  const engLegacy = new NeuroCoreEngine({ seed: 3 });
  engLegacy.importBrain(v112Legacy);
  const compatV112Ok = engLegacy.gremlin.speechMode === 'free' &&
    engLegacy.gremlin.freeSpeechEnabled === false &&
    engLegacy.gremlin.freeSpeechIntervalSec === 45 &&
    Array.isArray(engLegacy.gremlin.freeSpeechLog);

  console.log('  Échantillons libres : SNN=« ' + outCreative.text + ' » | Vision=« ' + outVision.text.slice(0, 62) + ' »');
  console.log('  Variété : ' + seqOutputs.size + '/8 SNN distincts | ' + uniqueFreeBatch + '/6 pensées libres distinctes | poids ' + w0.toFixed(3) + ' → ' + wUp.toFixed(3) + ' → ' + wDown.toFixed(3));

  check('Parole libre autonome OFF par défaut au démarrage (0 déclenchement spontané)', defaultOff);
  check('Réponse honnête et variée lorsque le vocabulaire est encore minuscule', tinyHonestOk);
  check('generateFreeSequence : sorties variées, sans boucle de bigrammes, français propre & arêtes réelles', genFreeOk);
  check('speakFreely() couvre Guidé/Libre/Créatif et tisse workingMemory, visionLabels & Wikipédia', modesContextOk);
  check('rateFreeThought(👍/👎) renforce (STC) / affaiblit réellement les synapses de la chaîne', ratingOk);
  check('maybeSpeakSpontaneously() respecte cadence, sommeil, réveil et pause arrière-plan', timerOk);
  check('Persistance JSON v1.13 (timer OFF à froid) & rétro-compatibilité v1.12', persistV113Ok && compatV112Ok);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 21 : Persistance STC sans perte, Garde démarrage, Backup externe & Porte Web (v1.14)
 * --------------------------------------------------------------------------- */
async function test21() {
  console.log('TEST 21 — Persistance STC sans perte, Garde démarrage, Backup externe & Porte Web (v1.14)');

  // 1. Sérialisation STC complète sans perte sur les 4 réseaux SNN
  const eng = new NeuroCoreEngine({ seed: 2026 });
  if (typeof eng.gremlin.loadFrenchStarterPack === 'function') eng.gremlin.loadFrenchStarterPack();
  eng.sequence.learnSequence('le soleil illumine les montagnes et les océans bleus de la terre', { epochs: 4 });
  const rng = new SeededRNG(2101);
  eng.pattern.trainPattern(generateShapeGrid('O', rng, 0.05));
  eng.pattern.trainPattern(generateShapeGrid('+', rng, 0.05));
  for (let i = 0; i < 30; i++) eng.anomaly.observe(45 + 6 * Math.sin(i * 0.3), { learn: true });
  for (let i = 0; i < 30; i++) eng.agent.step({ learn: true });
  eng.gremlin.consolidateSleepAll(3);

  const healthBefore = eng.getSynapticHealth();
  const rawJson = eng.exportBrain();
  const eng2 = new NeuroCoreEngine({ seed: 999 });
  eng2.importBrain(rawJson);
  const healthAfter = eng2.getSynapticHealth();

  let maxWBaseDiff = 0, maxConsolDiff = 0, maxTagDiff = 0, maxESlowDiff = 0, totalSynsChecked = 0;
  for (const mod of ['sequence', 'pattern', 'anomaly', 'agent']) {
    const sA = eng[mod].net.synapses.filter(s => s.alive);
    const sB = eng2[mod].net.synapses.filter(s => s.alive);
    for (let i = 0; i < Math.min(sA.length, sB.length); i++) {
      totalSynsChecked++;
      maxWBaseDiff = Math.max(maxWBaseDiff, Math.abs((sA[i].wBase ?? sA[i].w) - (sB[i].wBase ?? sB[i].w)));
      maxConsolDiff = Math.max(maxConsolDiff, Math.abs((sA[i].consol || 0) - (sB[i].consol || 0)));
      maxTagDiff = Math.max(maxTagDiff, Math.abs((sA[i].tag || 0) - (sB[i].tag || 0)));
      maxESlowDiff = Math.max(maxESlowDiff, Math.abs((sA[i].eSlow || 0) - (sB[i].eSlow || 0)));
    }
  }
  const stcZeroLossOk = maxWBaseDiff <= 0.001 && maxConsolDiff <= 0.001 && maxTagDiff <= 0.001 && maxESlowDiff <= 0.001 &&
    Math.abs(healthBefore.meanConsolidation - healthAfter.meanConsolidation) <= 0.0005;

  // 2. Garde de démarrage anti-écrasement + récupération automatique depuis backup externe (MediaStore/SAF)
  let extSavedContent = null;
  const mockNative = {
    async saveBackup() { return { ok: true }; },
    async loadBackup() { return { found: false }; },
    async saveExternalBackup({ content }) { extSavedContent = content; return { ok: true, mediastoreOk: true, savedAt: Date.now() }; },
    async loadExternalBackup() {
      await new Promise(r => setTimeout(r, 25));
      return extSavedContent ? { found: true, source: 'mediastore', content: extSavedContent } : { found: false };
    }
  };
  const emptyAdapters = [{
    name: 'mem', label: 'Mémoire', available: () => true,
    get: async () => null, put: async () => true, remove: async () => {}
  }];
  const mgrA = new NeuroCore.NeuroSaveManager(eng, { adapters: emptyAdapters, nativePlugin: mockNative, externalMirrorMinMs: 0 });
  const manualRes = await mgrA.flushNow({ reason: 'manual', force: true });
  const extMirrorOk = !!(manualRes && manualRes.ok && extSavedContent && extSavedContent.length > 1000);

  const freshEng = new NeuroCoreEngine({ seed: 111 });
  const mgrB = new NeuroCore.NeuroSaveManager(freshEng, { adapters: emptyAdapters, nativePlugin: mockNative });
  const loadP = mgrB.loadBest();
  const guardBlockedDirty = mgrB.isRestoring === true && mgrB.markDirty() === false;
  const guardFlushRes = await mgrB.flushNow({ reason: 'auto' });
  const guardBlockedFlush = guardFlushRes && guardFlushRes.reason === 'restoring';
  const recRes = await loadP;
  const extRecoverOk = !!(recRes && recRes.restored && recRes.recoveredFromExternal &&
    freshEng.sequence.idToToken.length === eng.sequence.idToToken.length &&
    mgrB.isRestoring === false);

  // 3. Porte Web (WebPortalEngine) : OFF à froid, anti-SSRF strict, HTML sûr, promenade lien-par-lien & persistance
  const portal = eng.portal;
  const coldOffOk = portal && portal.autoEnabled === false && portal.outOfHome === false && portal.strolling === false;

  const validUrlOk = NeuroCore.validatePublicUrl('https://fr.wikivoyage.org/wiki/Paris').ok === true;
  const badUrls = [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,<h1>x</h1>',
    'http://127.0.0.1/admin',
    'http://localhost:8080/',
    'http://10.0.0.1/',
    'http://192.168.1.42/',
    'http://172.16.0.5/',
    'http://169.254.169.254/latest/meta-data/',
    'http://100.64.0.1/',
    'http://[::1]/',
    'http://[fc00::1]/',
    'http://2130706433/',
    'https://example.org/image.png'
  ];
  const ssrfBlockedAll = badUrls.every(u => NeuroCore.validatePublicUrl(u).ok === false);

  const parsedHtml = NeuroCore.parseSafeHtml(
    '<html><head><title>Astronomie &amp; Étoiles</title><script>evil()</script><style>body{}</style></head>' +
    '<body><main>Les nébuleuses forment de nouvelles étoiles lumineuses dans la galaxie.</main>' +
    '<a href="https://example.org/galaxie">Découvrir les galaxies</a>' +
    '<a href="javascript:alert(1)">Piège</a>' +
    '<a href="http://127.0.0.1/secret">Local</a></body></html>',
    'https://example.org/nebuleuse'
  );
  const htmlSafeOk = parsedHtml.title === 'Astronomie & Étoiles' &&
    !parsedHtml.text.includes('evil') &&
    parsedHtml.links.length === 1 &&
    parsedHtml.links[0].url === 'https://example.org/galaxie';

  // Simulation d'une promenade réelle sur 2 étapes liées (offline, déterministe)
  const pages = {
    'https://example.org/nebuleuse': '<html><head><title>Nébuleuse</title></head><body><p>Une nébuleuse est un immense nuage interstellaire de poussières cosmiques et de gaz ionisé.</p><a href="https://example.org/galaxie">Galaxie spirale</a></body></html>',
    'https://example.org/galaxie': '<html><head><title>Galaxie spirale</title></head><body><p>Une galaxie spirale rassemble des milliards d étoiles en rotation autour d un noyau lumineux.</p></body></html>'
  };
  const walkEng = new NeuroCoreEngine({ seed: 2102 });
  walkEng.portal.fetchImpl = async (url) => ({
    ok: !!pages[url],
    status: pages[url] ? 200 : 404,
    url,
    text: async () => pages[url] || ''
  });
  walkEng.portal.setConfig({ mode: 'open' });
  const r1 = await walkEng.portal.enterUrl('https://example.org/nebuleuse');
  const r2 = await walkEng.portal.strollNext({ manual: true });
  const walkOk = !!(r1.ok && r2.ok &&
    r1.entry.title === 'Nébuleuse' &&
    r2.entry.title === 'Galaxie spirale' &&
    walkEng.portal.portalLog.length === 2 &&
    walkEng.portal.visitedUrls.has('https://example.org/nebuleuse') &&
    walkEng.portal.visitedUrls.has('https://example.org/galaxie') &&
    walkEng.sequence.idToToken.length >= 10);

  // Persistance JSON v1.14 (portalLog + bookmarks + autoEnabled forcé OFF au rechargement)
  walkEng.portal.addBookmark('https://example.org/nebuleuse', 'Nébuleuse');
  walkEng.portal.autoEnabled = true;
  const walkJson = walkEng.exportBrain();
  walkEng.portal.goHome();
  const walkRestored = new NeuroCoreEngine({ seed: 1 });
  walkRestored.importBrain(walkJson);
  const portalPersistOk = walkRestored.portal.autoEnabled === false &&
    walkRestored.portal.portalLog.length === 2 &&
    walkRestored.portal.bookmarks.some(bm => bm.url === 'https://example.org/nebuleuse') &&
    walkRestored.portal.visitedUrls.has('https://example.org/galaxie');

  console.log('  STC sans perte (' + totalSynsChecked + ' synapses) : maxΔ wBase=' + maxWBaseDiff.toFixed(4) + ', consol=' + maxConsolDiff.toFixed(4) + ', tag=' + maxTagDiff.toFixed(4) + ', eSlow=' + maxESlowDiff.toFixed(4) + ' | JSON=' + (rawJson.length / 1024).toFixed(1) + ' Ko');
  console.log('  Porte Web : SSRF ' + badUrls.length + '/' + badUrls.length + ' bloquées | promenade 2 étapes (' + walkEng.sequence.idToToken.length + ' mots appris)');

  check('Sérialisation STC complète sans perte (wBase/consol/tag/eSlow) sur les 4 réseaux', stcZeroLossOk);
  check('Garde de démarrage anti-écrasement pendant loadBest() + miroir & récupération externe auto', extMirrorOk && guardBlockedDirty && guardBlockedFlush && extRecoverOk);
  check('Porte Web OFF au démarrage + anti-SSRF strict (' + badUrls.length + ' URL dangereuses bloquées)', coldOffOk && validUrlOk && ssrfBlockedAll);
  check('Extraction HTML sûre (sans script/style/liens locaux) & promenade lien-par-lien SNN', htmlSafeOk && walkOk);
  check('Persistance JSON v1.14 (portalLog, bookmarks, anti-répétition, auto OFF à froid)', portalPersistOk);
  console.log('');
}


/* =========================================================================
 * TEST 22 : Apprentissage profond Porte Web (vocab 800, multi-lobes, rappel, v1.15)
 * ========================================================================= */
async function test22() {
  console.log('TEST 22 — Apprentissage profond Porte Web (vocab 800, STC, rappel chat & compat v1.14, v1.15)');
  const t0 = Date.now();
  const eng = new NeuroCoreEngine({ seed: 2201 });
  const g = eng.gremlin;

  // 1. Charge d'abord le Pack d'amorce FR (qui saturait l'ancien plafond 240/240 en v1.14)
  g.loadStarterPackFR();
  g.teachResponse('Quel est mon animal préféré ?', 'Ton animal préféré est le renard roux.', { source: 'user' });
  const vocabAfterStarter = eng.sequence.idToToken.length;
  const cortexAfterStarter = g.getCortexStatus().indexPct;
  const dmAfterStarter = g.dialogueMemory.length;

  // 2. HTML avec nav/footer/cookies + entités HTML à nettoyer + 3 étapes riches liées + 1 page JS pauvre
  const mockPages = {
    'https://example.org/kyoto':
      '<html><head><title>Kyoto &amp; Temples</title></head><body>' +
      '<nav><a href="/login">Se connecter</a> Accepter les cookies</nav>' +
      '<div class="cookie-banner">Accepter les cookies et la politique de confidentialit&eacute;.</div>' +
      '<article><p>Kyoto est une ancienne capitale imp&eacute;riale du Japon c&eacute;l&egrave;bre pour ses temples bouddhistes, ses jardins zen et ses sanctuaires shinto&iuml;stes comme Fushimi Inari.</p>' +
      '<p>Ses quartiers historiques comme Gion perp&eacute;tuent l&#39;artisanat traditionnel, la c&eacute;r&eacute;monie du th&eacute; et les pavillons d&#39;or.</p>' +
      '<a href="https://example.org/tardigrade">Explorer les tardigrades</a></article>' +
      '<footer>Mentions l&eacute;gales &middot; Tout accepter</footer></body></html>',
    'https://example.org/tardigrade':
      '<html><head><title>Tardigrade</title></head><body><main>' +
      '<p>Les tardigrades sont des animaux microscopiques extr&ecirc;mophiles capables de survivre au vide spatial, aux radiations intenses et &agrave; la d&eacute;shydratation totale gr&acirc;ce &agrave; la cryptobiose.</p>' +
      '<a href="https://example.org/bioluminescence">Bioluminescence abyssale</a></main></body></html>',
    'https://example.org/bioluminescence':
      '<html><head><title>Bioluminescence abyssale</title></head><body><article>' +
      '<p>La bioluminescence abyssale est produite par une r&eacute;action biochimique entre la lucif&eacute;rine et la lucif&eacute;rase chez les poissons-lanternes, les m&eacute;duses et les c&eacute;phalopodes des grands fonds oc&eacute;aniques.</p>' +
      '</article></body></html>',
    'https://example.org/spa-vide':
      '<html><head><title>App SPA</title></head><body><div id="root">Please enable JavaScript to run this app.</div></body></html>'
  };

  eng.portal.fetchImpl = async (url) => ({
    ok: !!mockPages[url],
    status: mockPages[url] ? 200 : 404,
    url,
    text: async () => mockPages[url] || ''
  });
  eng.portal.setConfig({ mode: 'open' });

  const parsedKyoto = NeuroCore.parseSafeHtml(mockPages['https://example.org/kyoto'], 'https://example.org/kyoto');
  const htmlCleanOk = parsedKyoto.title === 'Kyoto & Temples' &&
    parsedKyoto.text.includes('impériale') &&
    parsedKyoto.text.includes("l'artisanat") &&
    !/accepter les cookies|mentions légales|se connecter/i.test(parsedKyoto.text) &&
    parsedKyoto.poorContent === false;

  const s1 = await eng.portal.enterUrl('https://example.org/kyoto');
  const s2 = await eng.portal.strollNext({ manual: true });
  const s3 = await eng.portal.strollNext({ manual: true });
  const stops = [s1.entry, s2.entry, s3.entry];

  const totalNewWords = stops.reduce((acc, e) => acc + (e.newWords || 0), 0);
  const totalNewSyn = stops.reduce((acc, e) => acc + (e.newSynapses || 0), 0);
  const vocabAfterStroll = eng.sequence.idToToken.length;
  const cortexAfterStroll = g.getCortexStatus().indexPct;
  const dmAfterStroll = g.dialogueMemory.length;

  const deepLearnOk = !!(s1.ok && s2.ok && s3.ok &&
    stops.every(e => !e.poorContent && e.newWords > 0 && e.newSynapses > 0 && e.reinforcedTransitions > 0 && e.concepts.length >= 3) &&
    vocabAfterStroll > 240 &&
    vocabAfterStroll >= vocabAfterStarter + 30 &&
    totalNewWords >= 30 &&
    totalNewSyn >= 150 &&
    cortexAfterStroll > cortexAfterStarter &&
    dmAfterStroll > dmAfterStarter &&
    eng.pattern.patternsSeen >= 3 &&
    eng.anomaly.samplesSeen >= 3);

  const rKyoto = g.talk('Parle-moi de Kyoto & Temples');
  const rTardi = g.talk('Que sais-tu sur Tardigrade ?');
  const rProm = g.talk('Qu’as-tu vu en promenade ?');
  const rUser = g.talk('Quel est mon animal préféré ?');
  const chatRecallOk = /japon|temples|bouddhistes|kyoto/i.test(rKyoto.reply) &&
    /microscopiques|cryptobiose|spatial|tardigrades/i.test(rTardi.reply) &&
    /promenade|bioluminescence|tardigrade/i.test(rProm.reply) &&
    /renard roux/i.test(rUser.reply);

  const vocabBeforePoor = eng.sequence.idToToken.length;
  const sPoor = await eng.portal.enterUrl('https://example.org/spa-vide');
  const poorHonestOk = !!(sPoor.ok && sPoor.entry &&
    sPoor.entry.poorContent === true &&
    sPoor.entry.newWords === 0 &&
    sPoor.entry.xpGain === 0 &&
    eng.sequence.idToToken.length === vocabBeforePoor);

  const vocabAtExport = eng.sequence.idToToken.length;
  const savedV15 = eng.exportBrain();
  const savedObj = typeof savedV15 === 'string' ? JSON.parse(savedV15) : savedV15;
  const jsonKb = JSON.stringify(savedObj).length / 1024;
  const engRestored = new NeuroCoreEngine({ seed: 1 });
  engRestored.importBrain(savedV15);
  const persistV15Ok = engRestored.sequence.idToToken.length === vocabAtExport && vocabAtExport >= vocabAfterStroll &&
    engRestored.sequence.maxVocab >= 800 &&
    engRestored.portal.portalLog.length === 4 &&
    engRestored.gremlin.dialogueMemory.length >= dmAfterStroll &&
    jsonKb < 900;

  const legacyV14 = JSON.parse(JSON.stringify(savedObj));
  const seqObj = legacyV14.sequence || (legacyV14.modules && legacyV14.modules.sequence);
  seqObj.maxVocab = 240;
  seqObj.net.maxSynapses = 5000;
  const engLegacy = new NeuroCoreEngine({ seed: 1 });
  engLegacy.importBrain(legacyV14);
  const vocabLegacyBefore = engLegacy.sequence.idToToken.length;
  engLegacy.portal._ingestDiscovery({
    url: 'https://example.org/aurore',
    domain: 'example.org',
    title: 'Aurore boréale',
    text: 'Une aurore boréale illumine la magnétosphère polaire lorsque le vent solaire excite les atomes d oxygène et d azote en haute atmosphère.',
    links: [],
    source: 'open',
    sourceLabel: 'Web ouvert'
  });
  const legacyUpgradeOk = engLegacy.sequence.maxVocab >= 800 &&
    engLegacy.sequence.net.maxSynapses >= 12000 &&
    engLegacy.sequence.idToToken.length > vocabLegacyBefore;

  const elapsedMs = Date.now() - t0;
  console.log('  Après Pack FR (' + vocabAfterStarter + ' mots, Cortex ' + cortexAfterStarter + '%) → 3 étapes Porte Web : +' + totalNewWords + ' mots (' + vocabAfterStroll + '/800), +' + totalNewSyn + ' synapses, Cortex ' + cortexAfterStroll + '%, JSON=' + jsonKb.toFixed(1) + ' Ko (' + elapsedMs + ' ms)');
  console.log('  Rappel chat : Kyoto=« ' + rKyoto.reply.slice(0, 72) + '… » | Promenade=« ' + rProm.reply.slice(0, 72) + '… »');
  check('Extraction HTML propre (nav/footer/cookies retirés, entités décodées)', htmlCleanOk);
  check('Porte Web après Pack FR : +mots >240, +synapses, multi-lobes & Cortex % en hausse', deepLearnOk);
  check('Rappel en chat des sujets & de la promenade (+ paires utilisateur préservées)', chatRecallOk);
  check('Page pauvre / JS-shell signalée honnêtement (0 fait retenu, 0 faux gain)', poorHonestOk);
  check('Persistance JSON v1.15 (>240 mots, compact) & déblocage auto des sauvegardes v1.14 (240→800)', persistV15Ok && legacyUpgradeOk);
  console.log('');
}


/* ============================================================================
 * TEST 23 : NeuroCore v1.16.0 — Auto-upgrade mémoire (800→2000), élagage
 * intelligent sans indice pendant, parole FR fluide, prénom configurable &
 * statut sauvegarde externe honnête
 * ============================================================================ */
async function test23() {
  console.log('--- TEST 23 : v1.16.0 (Mémoire 2000 + élagage + parole fluide + prénom + ext backup) ---');
  const t0 = Date.now();

  // 1. Auto-upgrade d'une sauvegarde v1.15.0 saturée (800 mots / 240 dialogues / 12000 synapses)
  const engV15 = new NeuroCoreEngine({ seed: 116 });
  engV15.gremlin.loadStarterPackFR();
  const extraTokens = [];
  for (let i = 0; i < 650; i++) extraTokens.push('concept' + i);
  engV15.sequence.learnSequence(extraTokens.join(' '), { epochs: 1 });
  // Consolide STC sur un sous-ensemble
  engV15.sequence.net.captureTaggedSynapses(0.95);
  for (let i = 0; i < 210; i++) {
    engV15.gremlin.teachWebKnowledge('Sujet ' + i, 'Découverte encyclopédique numéro ' + i + ' sur les réseaux biologiques.', { source: 'portal' });
  }
  const exported = JSON.parse(engV15.exportBrain());
  // Simule une vraie sauvegarde v1.15.0 plafonnée à 800 / 12000 / 240
  exported.sequence.maxVocab = 800;
  exported.sequence.net.config.maxSynapses = 12000;
  if (exported.gremlin.dialogueMemory.length > 240) exported.gremlin.dialogueMemory.length = 240;
  const v15Words = exported.sequence.idToToken.length;
  const v15Dialogues = exported.gremlin.dialogueMemory.length;
  const v15ConsolBefore = exported.sequence.net.synapses.filter(s => s.length >= 14 && s[13] > 0).length;

  const engUp = new NeuroCoreEngine({ seed: 1 });
  engUp.importBrain(exported);
  const v16ConsolAfter = engUp.sequence.net.synapses.filter(s => s.alive && s.consol > 0).length;
  const upgradeOk =
    engUp.sequence.maxVocab === 8000 &&
    engUp.sequence.net.maxSynapses === 96000 &&
    engUp.sequence.idToToken.length === v15Words &&
    engUp.gremlin.dialogueMemory.length === v15Dialogues &&
    v16ConsolAfter === v15ConsolBefore;

  // 2. Élagage intelligent du vocabulaire au plafond : protège mots consolidés/protégés, 0 indice pendant
  const slSmall = new SequenceLearner({ maxVocab: 12, maxSynapses: 200, seed: 7 });
  slSmall.learnSequence('bonjour cerveau synaptique protégé', { epochs: 3, protected: true });
  slSmall.net.captureTaggedSynapses(0.95);
  slSmall.learnSequence('alpha beta gamma delta epsilon zeta eta theta', { epochs: 1 });
  const beforeCap = slSmall.idToToken.length;
  // Déclenche 3 évictions intelligentes
  slSmall.learnSequence('nouveau1 nouveau2 nouveau3', { epochs: 1 });
  const protKept = ['bonjour', 'cerveau', 'synaptique', 'protégé'].every(w => slSmall.tokenToId.has(w));
  const newInserted = ['nouveau1', 'nouveau2', 'nouveau3'].every(w => slSmall.tokenToId.has(w));
  // Vérifie invariants stricts : 0 indice pendant dans synapses / _outSyn / _inSyn / _synMap
  let invariantsOk = slSmall.idToToken.length === 12 && slSmall.tokenToId.size === 12 && slSmall.evictedCount >= 3;
  const nLen = slSmall.net.neurons.length;
  for (let i = 0; i < slSmall.net.synapses.length; i++) {
    const s = slSmall.net.synapses[i];
    if (s.alive && (s.pre < 0 || s.pre >= nLen || s.post < 0 || s.post >= nLen)) invariantsOk = false;
  }
  for (let nid = 0; nid < nLen; nid++) {
    for (const idx of slSmall.net._outSyn[nid]) {
      const s = slSmall.net.synapses[idx];
      if (!s || !s.alive || s.pre !== nid) invariantsOk = false;
    }
    for (const idx of slSmall.net._inSyn[nid]) {
      const s = slSmall.net.synapses[idx];
      if (!s || !s.alive || s.post !== nid) invariantsOk = false;
    }
  }
  const smartPruneOk = beforeCap === 12 && protKept && newInserted && invariantsOk;

  // 3. Parole française fluide : 30+ phrases générées sans infinitif nu pendant après groupe nominal
  const engSpeech = new NeuroCoreEngine({ seed: 42 });
  engSpeech.sequence.learnSequence(
    'dentelle point d\'alençon frotter dentelle point d\'alençon briller marche marcher écouter observer lumière étoile océan frotter',
    { epochs: 3 }
  );
  const directClean = SequenceLearner.cleanFreeTokens(['dentelle', 'point', "d'alençon", 'frotter']);
  let bareInfinitiveCount = 0;
  for (let i = 0; i < 32; i++) {
    const out = engSpeech.gremlin.speakFreely({ mode: i % 2 === 0 ? 'free' : 'creative', source: 'snn' });
    const raw = (out.text || '').replace(/[«»"'.,!?…]+/g, ' ').trim();
    const parts = raw.split(/s+/).filter(Boolean);
    if (parts.length >= 2) {
      const last = parts[parts.length - 1];
      const prev = parts[parts.length - 2];
      if (SequenceLearner.isLikelyFrenchInfinitive(last) && !SequenceLearner.precedesInfinitive(prev)) {
        bareInfinitiveCount++;
      }
    }
  }
  const speechSmoothOk = directClean === "Dentelle point d'alençon." && bareInfinitiveCount === 0;

  // 4. Prénom configurable (défaut "Philou", personnalisé "Alex", vide -> "Dis-moi"), persisté en JSON
  const engName = new NeuroCoreEngine({ seed: 99 });
  engName.gremlin.pushWorkingMemory('Dentelle', 'web', 0.9);
  engName.gremlin.pushWorkingMemory('Optique', 'chat', 0.8);
  const defaultOk = engName.gremlin.userName === 'Philou';
  const qDefault = engName.gremlin.speakFreely({ source: 'question' }).text;

  engName.gremlin.setUserName('Alex');
  const exportedAlex = engName.exportBrain();
  const engAlex = new NeuroCoreEngine({ seed: 1 });
  engAlex.importBrain(exportedAlex);
  engAlex.gremlin.pushWorkingMemory('Dentelle', 'web', 0.9);
  engAlex.gremlin.pushWorkingMemory('Optique', 'chat', 0.8);
  const alexNameOk = engAlex.gremlin.userName === 'Alex';
  const qAlex = engAlex.gremlin.speakFreely({ source: 'question' }).text;

  engAlex.gremlin.setUserName('');
  const exportedBlank = engAlex.exportBrain();
  const engBlank = new NeuroCoreEngine({ seed: 1 });
  engBlank.importBrain(exportedBlank);
  engBlank.gremlin.pushWorkingMemory('Dentelle', 'web', 0.9);
  engBlank.gremlin.pushWorkingMemory('Optique', 'chat', 0.8);
  const qBlank = engBlank.gremlin.speakFreely({ source: 'question' }).text;

  const userNameOk =
    defaultOk &&
    qDefault.includes('Dis Philou,') &&
    alexNameOk &&
    qAlex.includes('Dis Alex,') &&
    engBlank.gremlin.userName === '' &&
    qBlank.includes('Dis-moi,');

  // 5. Statut sauvegarde externe honnête (navigateur / OK avec octets / erreur)
  const smWeb = new NeuroCore.NeuroSaveManager(engName, { adapters: [] });
  const sumWeb = smWeb.getExternalBackupSummary();

  const mockNativeOk = {
    saveExternalBackup: async ({ content }) => ({
      ok: true, mediastoreOk: true, safOk: false, target: 'MediaStore',
      fileName: 'neurocore-cerveau.json', savedAt: Date.now(), bytes: content.length
    })
  };
  const smOk = new NeuroCore.NeuroSaveManager(engName, { adapters: [], nativePlugin: mockNativeOk });
  const sumPending = smOk.getExternalBackupSummary();
  await smOk.saveExternalMirror();
  const sumOk = smOk.getExternalBackupSummary();

  const mockNativeErr = {
    saveExternalBackup: async () => ({ ok: false, error: 'Permission refusée' })
  };
  const smErr = new NeuroCore.NeuroSaveManager(engName, { adapters: [], nativePlugin: mockNativeErr });
  await smErr.saveExternalMirror();
  const sumErr = smErr.getExternalBackupSummary();

  const extStatusOk =
    sumWeb.state === 'web_only' && !sumWeb.ok && /Android uniquement/i.test(sumWeb.pillText) &&
    sumPending.state === 'pending' && !sumPending.ok &&
    sumOk.state === 'ok' && sumOk.ok && sumOk.sizeBytes > 0 && /Ext OK/.test(sumOk.pillText) && /Ko/.test(sumOk.pillText) &&
    sumErr.state === 'error' && !sumErr.ok && /Permission refusée/.test(sumErr.error || '');

  const elapsedMs = Date.now() - t0;
  console.log('  Upgrade v1.15→v1.16 : maxVocab=' + engUp.sequence.maxVocab + ', maxSynapses=' + engUp.sequence.net.maxSynapses + ', STC=' + v16ConsolAfter + ' | Prune évictions=' + slSmall.evictedCount + ' | clean="' + directClean + '" | Ext="' + sumOk.pillText + '" (' + elapsedMs + ' ms)');
  check('Auto-upgrade v1.15→v1.16 (800→8000 mots, 12k→96k synapses, 0 perte, STC intact)', upgradeOk);
  check('Élagage vocabulaire intelligent (mots protégés gardés, nouveaux insérés, 0 indice pendant)', smartPruneOk);
  check('Parole libre FR fluide (0 infinitif nu pendant sur 32 essais + cleanFreeTokens)', speechSmoothOk);
  check('Prénom configurable (défaut Philou, Alex persisté JSON, vide -> Dis-moi)', userNameOk);
  check('Statut sauvegarde externe honnête (web_only / pending / OK+Ko / erreur)', extStatusOk);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 24 : NeuroCore v1.17.0 — Écoute microphone, anti-écho TTS, énergie
 *           ambiante, dialogue vocal FR, rétro-compatibilité & repli propre
 * --------------------------------------------------------------------------- */
async function test24() {
  console.log('--- TEST 24 : v1.17.0 (Microphone, anti-écho TTS, ambiant, dialogue FR & repli) ---');
  const t0 = Date.now();
  const { GremlinMic } = NeuroCore;

  // 1. Machine d'état micro (idle -> listening -> paused_tts -> listening -> idle) via plugin natif simulé
  let fakeNow = 100000;
  const listeners = {};
  let startCalls = 0;
  let stopCalls = 0;
  const mockNative = {
    micStatus: async () => ({ available: true, hasPermission: true, recognitionAvailable: true, audioRecordAvailable: true }),
    requestMicPermission: async () => ({ available: true, hasPermission: true }),
    startListening: async (opts) => { startCalls++; return { ok: true, mode: opts.energyOnly ? 'ambient' : 'speech' }; },
    stopListening: async () => { stopCalls++; return { ok: true }; },
    addListener: (ev, fn) => { listeners[ev] = fn; }
  };

  const stateHistory = [];
  const acceptedTranscripts = [];
  const mic = new GremlinMic({
    nativePlugin: mockNative,
    mode: 'dialogue',
    continuous: true,
    pauseOnTTS: true,
    echoCooldownMs: 250,
    now: () => fakeNow,
    onStateChange: (st) => stateHistory.push(st.state),
    onTranscript: (ev) => { if (ev.isFinal) acceptedTranscripts.push(ev.text); }
  });

  const initIdle = mic.state === 'idle' && mic.backend === 'android-native';
  const rStart = await mic.start();
  const startedListening = rStart.ok && mic.state === 'listening' && startCalls === 1;

  // TTS démarre -> pause auto du micro
  mic.notifyTTSState(true, 'Bonjour, j adore explorer la lumière des étoiles !');
  const pausedDuringTTS = mic.state === 'paused_tts' && stopCalls >= 1;

  // Un transcript pendant paused_tts est rejeté comme écho
  const droppedWhilePaused = mic.processTranscript('Bonjour j adore explorer', true, { now: fakeNow + 50 });

  // Fin de TTS -> reprise automatique après cooldown
  fakeNow += 500;
  mic.notifyTTSState(false, 'Bonjour, j adore explorer la lumière des étoiles !');
  await new Promise(r => setTimeout(r, 320));
  const resumedListening = mic.state === 'listening' && startCalls === 2;

  // 2. Filtre anti-écho après TTS : rejette une phrase similaire dans la fenêtre, accepte une vraie question utilisateur
  fakeNow += 450;
  const echoAttempt = mic.processTranscript('Bonjour j adore explorer la lumière des étoiles', true, { now: fakeNow });
  const realUserSpeech = mic.processTranscript('Quelle est ta constellation préférée ce soir ?', true, { now: fakeNow });
  const echoFilterOk = !droppedWhilePaused.accepted && droppedWhilePaused.reason === 'echo' &&
    !echoAttempt.accepted && echoAttempt.reason === 'echo' &&
    realUserSpeech.accepted && acceptedTranscripts.length === 1 &&
    mic.getStatus().echoDroppedCount >= 2;

  await mic.stop();
  const stoppedIdle = mic.state === 'idle';
  const stateMachineOk = initIdle && startedListening && pausedDuringTTS && resumedListening && stoppedIdle &&
    stateHistory.includes('listening') && stateHistory.includes('paused_tts') && stateHistory[stateHistory.length - 1] === 'idle';

  // 3. Mode ambiant : lissage d'énergie, pic sonore / claquement -> réveil + éveil cortical + anti-spam cooldown
  const eng = new NeuroCoreEngine({ seed: 117 });
  eng.gremlin.sleeping = true;
  const naBefore = eng.agent.noradrenaline;
  const quietRes = eng.gremlin.observeSoundLevel({ norm: 0.08, peak: 0.10 }, { isEvent: false, now: 1000 });
  const clapRes = eng.gremlin.observeSoundLevel({ norm: 0.84, peak: 0.90, kind: 'clap' }, { isEvent: true, now: 2000 });
  const spamRes = eng.gremlin.observeSoundLevel({ norm: 0.88, peak: 0.92, kind: 'clap' }, { isEvent: true, now: 2600 });
  const afterCooldownRes = eng.gremlin.observeSoundLevel({ norm: 0.62, peak: 0.65, kind: 'voice' }, { isEvent: true, now: 5000 });
  const ambientOk = !quietRes.reacted &&
    clapRes.reacted && clapRes.wokeUp && clapRes.mood === 'alerte' && !eng.gremlin.sleeping &&
    eng.agent.noradrenaline > naBefore &&
    !spamRes.reacted &&
    afterCooldownRes.reacted && eng.gremlin.soundEventsCount === 2 &&
    eng.gremlin.lastSoundLevel > 0.2;

  // 4. Dialogue vocal FR -> apprentissage SNN + persistance micPrefs + rétro-compatibilité v1.16.0
  const vocabBefore = eng.sequence.idToToken.length;
  const histBefore = eng.gremlin.speechHistory.length;
  const convRes = eng.gremlin.converse(acceptedTranscripts[0], { learn: true });
  const speechLearnOk = Boolean(convRes && convRes.reply) &&
    convRes.learnedTokens > 0 &&
    eng.sequence.idToToken.length > vocabBefore &&
    eng.gremlin.speechHistory.length >= histBefore + 2;

  eng.gremlin.setMicPrefs({ mode: 'ambient', continuous: true, pauseOnTTS: false });
  const exported117 = eng.exportBrain();
  const engReload = new NeuroCoreEngine({ seed: 2 });
  engReload.importBrain(exported117);
  const micPrefsPersistOk = engReload.gremlin.micPrefs.mode === 'ambient' &&
    engReload.gremlin.micPrefs.continuous === true &&
    engReload.gremlin.micPrefs.pauseOnTTS === false;

  const v116Legacy = JSON.parse(exported117);
  v116Legacy.version = '1.16.0';
  delete v116Legacy.gremlin.micPrefs;
  const engLegacy = new NeuroCoreEngine({ seed: 3 });
  engLegacy.importBrain(v116Legacy);
  const v116CompatOk = engLegacy.gremlin.micPrefs.mode === 'dialogue' &&
    engLegacy.gremlin.micPrefs.continuous === false &&
    engLegacy.gremlin.micPrefs.pauseOnTTS === true;

  // 5. Repli gracieux sans plugin natif ni Web Speech API (zéro crash)
  const micNone = new GremlinMic({ nativePlugin: null });
  const resNone = await micNone.start();
  const fallbackOk = micNone.backend === 'none' && !resNone.ok && /indisponible/i.test(resNone.error || '') && micNone.state === 'error';

  const elapsedMs = Date.now() - t0;
  console.log('  States=[' + stateHistory.join('→') + '] | echoDropped=' + mic.getStatus().echoDroppedCount + ' | soundEvents=' + eng.gremlin.soundEventsCount + ' | vocab ' + vocabBefore + '→' + eng.sequence.idToToken.length + ' (' + elapsedMs + ' ms)');
  check('Machine d\'état micro (idle → listening → paused_tts → listening → idle)', stateMachineOk);
  check('Anti-écho TTS (filtre parole propre & accepte vraie parole utilisateur)', echoFilterOk);
  check('Écoute ambiante (lissage énergie, réveil sur claquement, éveil NA, anti-spam cooldown)', ambientOk);
  check('Dialogue vocal FR → apprentissage SNN + persistance micPrefs & rétro-compat v1.16', speechLearnOk && micPrefsPersistOk && v116CompatOk);
  check('Repli gracieux sans plugin natif ni Web Speech API (zéro crash)', fallbackOk);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 25 : NeuroCore v1.17.1 — Non-régression QA (regex transcription FR,
 *           parole libre verbes conjugués, annulation micro, TTS voiceId,
 *           reprise single-shot après TTS & journal audio ambiant)
 * --------------------------------------------------------------------------- */
async function test25() {
  console.log('--- TEST 25 : v1.17.1 (Non-régression QA micro, regex FR, TTS & journal) ---');
  const t0 = Date.now();
  const { GremlinMic, GremlinVoice } = NeuroCore;

  // 1. Transcription FR : préservation intégrale des lettres 's' et normalisation des espaces
  const mic = new GremlinMic({ nativePlugin: null });
  const r1 = mic.processTranscript('Salut,   je suis   Philou, les étoiles brillent ce soir !', true);
  const preserveS = r1.accepted && r1.text === 'Salut, je suis Philou, les étoiles brillent ce soir !';
  const normEcho = GremlinMic.normalizeEchoText('Les étoiles sont superbes !');
  const echoNormOk = normEcho === 'les etoiles sont superbes';

  // 2. Reprise single-shot si start() est appelé pendant que le TTS parle
  let startCalls = 0;
  const mockNat = {
    micStatus: async () => ({ available: true, hasPermission: true }),
    startListening: async () => { startCalls++; return { ok: true, mode: 'speech' }; },
    stopListening: async () => ({ ok: true }),
    addListener: () => {}
  };
  const micSingle = new GremlinMic({ nativePlugin: mockNat, mode: 'dialogue', continuous: false, pauseOnTTS: true, echoCooldownMs: 200 });
  micSingle.notifyTTSState(true, 'Je parle un instant.');
  const rWait = await micSingle.start();
  const waitingDuringTTS = rWait.ok && micSingle.state === 'paused_tts' && startCalls === 0;
  micSingle.notifyTTSState(false, 'Je parle un instant.');
  await new Promise(r => setTimeout(r, 260));
  const startedAfterTTS = micSingle.state === 'listening' && startCalls === 1;
  await micSingle.stop();

  // 3. Annulation propre si stop() est appelé pendant l'attente de permission micro
  let resolvePerm;
  let startedAfterCancel = false;
  const mockSlowPerm = {
    micStatus: async () => ({ available: true, hasPermission: false }),
    requestMicPermission: () => new Promise(res => { resolvePerm = res; }),
    startListening: async () => { startedAfterCancel = true; return { ok: true }; },
    stopListening: async () => ({ ok: true }),
    addListener: () => {}
  };
  const micCancel = new GremlinMic({ nativePlugin: mockSlowPerm });
  const pStart = micCancel.start();
  await new Promise(r => setTimeout(r, 20));
  await micCancel.stop();
  resolvePerm({ hasPermission: true });
  const rCancel = await pStart;
  const cancelGuardOk = !rCancel.ok && rCancel.cancelled === true && !startedAfterCancel && micCancel.state === 'idle';

  // 4. GremlinVoice envoie voiceId + gère spoken:false sans bloquer speaking=true
  let sentVoiceId = '';
  const mockTTS = {
    isAvailable: async () => ({ available: true }),
    getVoices: async () => ({ voices: [{ name: 'fr-fr-x-vlf-local', lang: 'fr-FR' }] }),
    speak: async (opts) => { sentVoiceId = opts.voiceId || ''; return { spoken: false, reason: 'busy' }; },
    stop: async () => ({ stopped: true }),
    addListener: () => {}
  };
  const gv = new GremlinVoice({ nativePlugin: mockTTS });
  await gv.ready();
  await gv.speak('Bonjour', { voiceURI: 'fr-fr-x-vlf-local', beepFallback: false });
  const voiceFixOk = sentVoiceId === 'fr-fr-x-vlf-local';
  gv.stop();

  // 5. Journal Cortex alimenté sur événement sonore ambiant
  const eng = new NeuroCoreEngine({ seed: 1171 });
  const jBefore = eng.gremlin.journal.length;
  const sRes = eng.gremlin.observeSoundLevel({ norm: 0.78, peak: 0.85, kind: 'clap' }, { isEvent: true, now: 10000 });
  const journalOk = sRes.reacted && eng.gremlin.journal.length > jBefore &&
    eng.gremlin.journal.some(j => j.lobe === 'audio' && /Son ambiant/i.test(j.text));

  const elapsedMs = Date.now() - t0;
  console.log('  transcript="' + r1.text.slice(0, 32) + '…" | echoNorm="' + normEcho + '" | singleShotResume=' + startedAfterTTS + ' | voiceId=' + sentVoiceId + ' (' + elapsedMs + ' ms)');
  check('Transcription FR préserve les « s » & normalise les espaces + écho', preserveS && echoNormOk);
  check('Reprise single-shot après fin de parole TTS (start() pendant TTS)', waitingDuringTTS && startedAfterTTS);
  check('Garde annulation micro pendant attente de permission', cancelGuardOk);
  check('GremlinVoice Android transmet voiceId & gère spoken:false', voiceFixOk);
  check('Événement sonore ambiant journalisé dans le Cortex', journalOk);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 26 : NeuroCore v1.17.2 — Diagnostic ambient_fallback, sauvetage partiel,
 *           anti-écho réponses courtes FR & Dictée système (recognizeOnceIntent)
 * --------------------------------------------------------------------------- */
async function test26() {
  console.log('--- TEST 26 : v1.17.2 (ambient_fallback, partiel retenu, anti-écho court & dictée système) ---');
  const t0 = Date.now();
  const { GremlinMic } = NeuroCore;

  // 1. ambient_fallback explicitement signalé (jamais caché sous 'speech')
  const fbListeners = {};
  const mockFallback = {
    micStatus: async () => ({ available: true, hasPermission: true, recognitionAvailable: false, onDeviceAvailable: false, intentAvailable: true, audioRecordAvailable: true }),
    startListening: async () => ({ ok: true, mode: 'ambient_fallback', speechFallback: true, lastNativeEvent: 'ambient_fallback' }),
    stopListening: async () => ({ ok: true }),
    addListener: (ev, fn) => { fbListeners[ev] = fn; }
  };
  const micFb = new GremlinMic({ nativePlugin: mockFallback, mode: 'dialogue' });
  const rFb = await micFb.start();
  const fbOk = rFb.ok && rFb.mode === 'ambient_fallback' && rFb.speechFallback === true &&
    micFb.actualMode === 'ambient_fallback' && micFb.getDiagnostics().speechFallback === true;
  await micFb.stop();

  // 2. Sauvetage du dernier texte partiel sur ERROR_NO_MATCH (speech_7) sans doublon
  let fakeNow = 500000;
  const pListeners = {};
  const finals = [];
  const mockPartial = {
    micStatus: async () => ({ available: true, hasPermission: true, recognitionAvailable: true }),
    startListening: async () => ({ ok: true, mode: 'speech' }),
    stopListening: async () => ({ ok: true }),
    addListener: (ev, fn) => { pListeners[ev] = fn; }
  };
  const micP = new GremlinMic({
    nativePlugin: mockPartial,
    now: () => fakeNow,
    onTranscript: (ev) => { if (ev.isFinal) finals.push(ev); }
  });
  await micP.start();
  pListeners.micResult({ text: 'Bonjour petit Gremlin', isFinal: false });
  fakeNow += 400;
  pListeners.micState({ state: 'error', code: 'speech_7', message: 'Aucune parole reconnue' });
  // Si un deuxième état idle arrive ensuite, aucun doublon ne doit être émis
  pListeners.micState({ state: 'idle', code: 'speech_7' });
  const partialRescueOk = finals.length === 1 &&
    finals[0].text === 'Bonjour petit Gremlin' &&
    finals[0].promotedFromPartial === true;
  await micP.stop();

  // 3. Anti-écho assoupli : autorise « bonjour » / « salut » / « oui » à dt >= 300ms, bloque l'écho exact & dt < 200ms
  let tEcho = 600000;
  const micE = new GremlinMic({ nativePlugin: null, echoCooldownMs: 750, now: () => tEcho });
  micE.notifyTTSState(true, 'Bonjour Philou, comment vas-tu aujourd hui ?');
  tEcho += 500;
  micE.notifyTTSState(false, 'Bonjour Philou, comment vas-tu aujourd hui ?');
  const blockedSimultaneous = !micE.processTranscript('oui', true, { now: tEcho + 120 }).accepted;
  const allowedBonjour = micE.processTranscript('bonjour', true, { now: tEcho + 400 }).accepted;
  const allowedSalut = micE.processTranscript('salut', true, { now: tEcho + 450 }).accepted;
  const allowedOui = micE.processTranscript('oui', true, { now: tEcho + 500 }).accepted;
  const blockedExactEcho = !micE.processTranscript('Bonjour Philou, comment vas-tu aujourd hui ?', true, { now: tEcho + 550 }).accepted;
  const echoShortOk = blockedSimultaneous && allowedBonjour && allowedSalut && allowedOui && blockedExactEcho;

  // 4. recognizeOnceIntent() : injecte la dictée système dans onTranscript (source='intent') + repli hors Android
  const intentEvents = [];
  const mockIntent = {
    micStatus: async () => ({ available: true, hasPermission: true, intentAvailable: true }),
    startListening: async () => ({ ok: true, mode: 'speech' }),
    stopListening: async () => ({ ok: true }),
    recognizeOnceIntent: async () => ({ ok: true, text: 'Les étoiles brillent ce soir', alternatives: ['Les étoiles brillent ce soir'] }),
    addListener: () => {}
  };
  const micI = new GremlinMic({
    nativePlugin: mockIntent,
    onTranscript: (ev) => intentEvents.push(ev)
  });
  const rIntent = await micI.recognizeOnceIntent();
  const micWebOnly = new GremlinMic({ nativePlugin: null });
  const rWebIntent = await micWebOnly.recognizeOnceIntent();
  const intentOk = rIntent.ok && rIntent.source === 'intent' &&
    intentEvents.length === 1 && intentEvents[0].isFinal && intentEvents[0].source === 'intent' &&
    intentEvents[0].text === 'Les étoiles brillent ce soir' &&
    !rWebIntent.ok && /Android/i.test(rWebIntent.error || '');

  const elapsedMs = Date.now() - t0;
  console.log('  fallback=' + rFb.mode + ' | rescued="' + (finals[0] ? finals[0].text : '') + '" | shortEchoAllowed=' + (allowedBonjour && allowedOui) + ' | intent="' + (intentEvents[0] ? intentEvents[0].text : '') + '" (' + elapsedMs + ' ms)');
  check('Détection explicite ambient_fallback & actualMode', fbOk);
  check('Sauvetage partiel sur ERROR_NO_MATCH sans doublon', partialRescueOk);
  check('Anti-écho autorise réponses courtes FR (« bonjour », « salut », « oui ») et bloque écho réel', echoShortOk);
  check('Dictée système recognizeOnceIntent() + repli propre hors Android', intentOk);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 27 : NeuroCore v1.17.3 — Reconnexion auto après erreur 11/10
 * --------------------------------------------------------------------------- */
async function test27() {
  console.log('--- TEST 27 : v1.17.3 (reconnexion auto speech_11 / speech_10) ---');
  const t0 = Date.now();
  const { GremlinMic } = NeuroCore;

  // 1. reconnecting_11 / reconnecting_10 : reste actif, _wantListening conservé, pas d'état error
  const listeners = {};
  const finals = [];
  let startCalls = 0;
  const mock = {
    micStatus: async () => ({ available: true, hasPermission: true, recognitionAvailable: true }),
    startListening: async () => { startCalls++; return { ok: true, mode: 'speech' }; },
    stopListening: async () => ({ ok: true }),
    addListener: (ev, fn) => { listeners[ev] = fn; }
  };
  const mic = new GremlinMic({
    nativePlugin: mock,
    mode: 'dialogue',
    continuous: true,
    onTranscript: (ev) => { if (ev.isFinal) finals.push(ev); }
  });
  await mic.start();
  listeners.micResult({ text: 'Bonjour petit Gremlin', isFinal: false });
  listeners.micResult({ text: 'Bonjour petit Gremlin', isFinal: true, promotedFromPartial: true });
  listeners.micState({ state: 'listening', code: 'reconnecting_11', message: 'Reconnexion vocale…', mode: 'speech' });
  const st11 = mic.getStatus();
  const reconnect11Ok = st11.state === 'listening' && st11.reconnecting === true && mic._wantListening === true && st11.state !== 'error';

  listeners.micState({ state: 'listening', code: 'reconnecting_10', message: 'Pause courte du service vocal…', mode: 'speech' });
  const st10 = mic.getStatus();
  const reconnect10Ok = st10.state === 'listening' && st10.reconnecting === true && mic._wantListening === true;

  // partial already promoted: a later idle must not emit it again
  listeners.micState({ state: 'idle', code: 'speech_11' });
  const noDup = finals.length === 1 && finals[0].text === 'Bonjour petit Gremlin';
  await mic.stop();

  // 2. Si speech_11 passe quand même en erreur pendant l'écoute continue : une seule relance JS, annulée par stop()
  const listeners2 = {};
  let starts2 = 0;
  const mock2 = {
    micStatus: async () => ({ available: true, hasPermission: true, recognitionAvailable: true }),
    startListening: async () => { starts2++; return { ok: true, mode: 'speech' }; },
    stopListening: async () => ({ ok: true }),
    addListener: (ev, fn) => { listeners2[ev] = fn; }
  };
  const mic2 = new GremlinMic({ nativePlugin: mock2, mode: 'dialogue', continuous: true });
  await mic2.start();
  const startsAfterUser = starts2;
  listeners2.micState({ state: 'error', code: 'speech_11', message: 'Erreur micro (11)' });
  const held = mic2.state === 'listening' && mic2.getStatus().reconnecting === true && mic2._wantListening === true;
  await new Promise(r => setTimeout(r, 1350));
  const retriedOnce = starts2 === startsAfterUser + 1 && mic2.state === 'listening';

  listeners2.micState({ state: 'error', code: 'speech_11', message: 'Erreur micro (11)' });
  const secondNotLooping = mic2.state === 'error' && mic2._wantListening === false;

  const listeners3 = {};
  let starts3 = 0;
  const mock3 = {
    micStatus: async () => ({ available: true, hasPermission: true, recognitionAvailable: true }),
    startListening: async () => { starts3++; return { ok: true, mode: 'speech' }; },
    stopListening: async () => ({ ok: true }),
    addListener: (ev, fn) => { listeners3[ev] = fn; }
  };
  const mic3 = new GremlinMic({ nativePlugin: mock3, mode: 'dialogue', continuous: true });
  await mic3.start();
  const beforeStop = starts3;
  listeners3.micState({ state: 'error', code: 'speech_11', message: 'Erreur micro (11)' });
  await mic3.stop();
  await new Promise(r => setTimeout(r, 1350));
  const stopCancels = starts3 === beforeStop && mic3.state === 'idle' && mic3._wantListening === false;

  const elapsedMs = Date.now() - t0;
  console.log('  reconnect11=' + reconnect11Ok + ' | reconnect10=' + reconnect10Ok + ' | noDup=' + noDup + ' | retriedOnce=' + retriedOnce + ' | stopCancels=' + stopCancels + ' (' + elapsedMs + ' ms)');
  check('reconnecting_11 / reconnecting_10 restent actifs sans état erreur', reconnect11Ok && reconnect10Ok);
  check('Partiel déjà promu non réémis après speech_11', noDup);
  check('Relance JS bornée si speech_11 passe en erreur, stop() annule la relance', held && retriedOnce && secondNotLooping && stopCancels);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 28 : NeuroCore v1.17.4 — Stress Curiosité + Micro continu + TTS
 *           (apprentissage SNN asynchrone sans gel, protection paused_tts,
 *            filtrage des anciens callbacks TTS onStop)
 * --------------------------------------------------------------------------- */
async function test28() {
  console.log('--- TEST 28 : v1.17.4 (Stress Curiosité + Micro continu + TTS anti-blocage) ---');
  const t0 = Date.now();
  const { GremlinMic, GremlinVoice } = NeuroCore;

  // 1. Apprentissage Curiosité sur long article Wikipédia (30 Ko) sans gel synchrone du thread principal
  const eng = new NeuroCoreEngine({ seed: 1174 });
  const longSents = [];
  for (let i = 0; i < 160; i++) {
    longSents.push('La physique quantique relie les particules élémentaires aux champs modernes numéro ' + i + '.');
  }
  let maxLag = 0;
  let lastT = Date.now();
  const lagInt = setInterval(() => {
    const now = Date.now();
    const lag = now - lastT - 15;
    if (lag > maxLag) maxLag = lag;
    lastT = now;
  }, 15);
  const expRes = await eng.curiosity.exploreNext({
    manual: true,
    topic: 'Physique quantique',
    learnImages: false,
    fetchArticle: async () => ({
      title: 'Physique quantique',
      url: 'https://fr.wikipedia.org/wiki/Physique_quantique',
      text: longSents.join('\n'),
      sentences: longSents,
      links: ['Atome', 'Photon'],
      images: [],
      lang: 'fr'
    })
  });
  await new Promise(r => setTimeout(r, 25));
  clearInterval(lagInt);
  const noFreezeOk = expRes.ok && maxLag < 500 && !eng.curiosity.running;

  // 2. reconnecting_11 et error natifs tardifs pendant paused_tts NE cassent PAS la reprise micro
  const listeners = {};
  let starts = 0;
  const mockNat = {
    micStatus: async () => ({ available: true, hasPermission: true, recognitionAvailable: true }),
    startListening: async () => { starts++; return { ok: true, mode: 'speech' }; },
    stopListening: async () => ({ ok: true }),
    addListener: (ev, fn) => { listeners[ev] = fn; }
  };
  const mic = new GremlinMic({ nativePlugin: mockNat, mode: 'dialogue', continuous: true, pauseOnTTS: true, echoCooldownMs: 200 });
  await mic.start(); // starts = 1
  mic.notifyTTSState(true, 'Découverte Wikipédia : Physique quantique');
  listeners.micState({ state: 'listening', code: 'reconnecting_11', message: 'Reconnexion vocale…' });
  listeners.micState({ state: 'error', code: 'speech_8', message: 'Service vocal occupé' });
  const stillPaused = mic.state === 'paused_tts' && mic._wantListening === true;
  mic.notifyTTSState(false, 'Découverte Wikipédia : Physique quantique');
  await new Promise(r => setTimeout(r, 260));
  const resumedCleanly = mic.state === 'listening' && starts === 2 && !mic.getStatus().reconnecting;
  await mic.stop();

  // 3. GremlinVoice filtre les callbacks ttsState 'stop' d'un ancien énoncé
  const ttsListeners = {};
  let uttCounter = 0;
  const mockTTS = {
    isAvailable: async () => ({ available: true }),
    getVoices: async () => ({ voices: [] }),
    speak: async () => ({ spoken: true, id: 'utt-' + (++uttCounter) }),
    stop: async () => ({ stopped: true }),
    addListener: (ev, fn) => { ttsListeners[ev] = fn; }
  };
  const gv = new GremlinVoice({ nativePlugin: mockTTS });
  await gv.ready();
  await gv.speak('Réponse dialogue vocal');
  await gv.speak('Annonce découverte Curiosité');
  ttsListeners.ttsState({ state: 'stop', id: 'utt-1' });
  const ignoredStaleStop = gv.speaking === true;
  ttsListeners.ttsState({ state: 'done', id: 'utt-2' });
  const endedCurrent = gv.speaking === false;
  gv.stop();

  const elapsedMs = Date.now() - t0;
  console.log('  maxLag=' + maxLag + 'ms | stillPaused=' + stillPaused + ' | resumed=' + resumedCleanly + ' | ttsIdFilter=' + (ignoredStaleStop && endedCurrent) + ' (' + elapsedMs + ' ms)');
  check('Apprentissage Curiosité découpé en lots asynchrones (0 gel UI, maxLag < 500 ms)', noFreezeOk);
  check('Protection paused_tts contre reconnecting_11 et speech_8 tardifs + reprise auto', stillPaused && resumedCleanly);
  check('GremlinVoice filtre les callbacks ttsState obsolètes par utteranceId', ignoredStaleStop && endedCurrent);
  console.log('');
}


/* ---------------------------------------------------------------------------
 * TEST 29 : NeuroCore v1.18.0 — Compagnon SNN autonome (mémoire séparée,
 *           échanges anti-ennui, rétro-compatibilité, persistance & stress)
 * --------------------------------------------------------------------------- */
async function test29() {
  console.log('--- TEST 29 : v1.18.0 (Compagnon SNN autonome + stress Curiosité/Micro/TTS) ---');
  const t0 = Date.now();
  const { CompanionGremlin, GremlinMic, GremlinVoice } = NeuroCore;

  // 1. Réseau SNN propre et séparé du Gremlin principal
  const eng = new NeuroCoreEngine({ seed: 1180 });
  const comp = eng.companion;
  const distinctSnnOk =
    comp instanceof CompanionGremlin &&
    comp.name === 'Nova' &&
    comp.enabled === true &&
    comp.voiceEnabled === true &&
    comp.sequence !== eng.sequence &&
    comp.sequence.net !== eng.sequence.net &&
    comp.sequence.tokenToId.size >= 15 &&
    comp.sequence.net.getTelemetry().synapsesAlive > 0;

  // 2. Rétro-compatibilité : importBrain d'un cerveau v1.17.4 sans clé companion
  eng.sequence.learnSequence('le soleil éclaire le jardin paisible', { epochs: 2 });
  const mainVocabBefore = eng.sequence.tokenToId.size;
  const legacyObj = eng.exportBrainObject();
  delete legacyObj.companion;
  const engLegacy = new NeuroCoreEngine({ seed: 1 });
  engLegacy.importBrain(JSON.stringify(legacyObj));
  const compatOk =
    engLegacy.sequence.tokenToId.size === mainVocabBefore &&
    engLegacy.companion instanceof CompanionGremlin &&
    engLegacy.companion.name === 'Nova' &&
    engLegacy.companion.sequence.tokenToId.size >= 15;

  // 3. Échanges automatiques (ennui) + manuels, baisse d'ennui, reset isolé
  eng.companion.boredom = 0.72;
  const autoReady = eng.companion.shouldAutoExchange({ nowMs: Date.now() + 60000, isBusy: false });
  const autoBlockedBusy = !eng.companion.shouldAutoExchange({ nowMs: Date.now() + 60000, isBusy: true });
  const exAuto = await eng.companion.exchangeOnce({ auto: true, topic: 'étoiles' });
  const exMan = await eng.companion.exchangeOnce({ manual: true });
  const exchangeOk =
    autoReady && autoBlockedBusy &&
    exAuto.ok && exMan.ok &&
    typeof exAuto.companionLine === 'string' && exAuto.companionLine.length >= 6 &&
    typeof exAuto.gremlinReply === 'string' && exAuto.gremlinReply.length >= 6 &&
    eng.companion.exchangeCount === 2 &&
    eng.companion.boredom < 0.72 &&
    eng.companion.exchanges.length === 4;

  // 4. Persistance aller-retour + temps de sérialisation rapide
  eng.companion.setPrefs({ name: 'Lumina', voiceEnabled: true });
  const tSer0 = Date.now();
  const rawJson = eng.exportBrain();
  const serMs = Date.now() - tSer0;
  const engRestored = new NeuroCoreEngine({ seed: 2 });
  engRestored.importBrain(rawJson);
  const persistOk =
    engRestored.companion.name === 'Lumina' &&
    engRestored.companion.voiceEnabled === true &&
    engRestored.companion.exchangeCount === 2 &&
    engRestored.companion.exchanges.length === 4 &&
    engRestored.companion.sequence.tokenToId.size === eng.companion.sequence.tokenToId.size &&
    serMs < 250;

  // resetMemory() ne touche PAS le Gremlin principal
  const mainVocabPreReset = engRestored.sequence.tokenToId.size;
  engRestored.companion.resetMemory();
  const resetIsolatedOk =
    engRestored.companion.exchangeCount === 0 &&
    engRestored.companion.exchanges.length === 0 &&
    engRestored.sequence.tokenToId.size === mainVocabPreReset;

  // 5. Stress simultané : Compagnon + Curiosité Wikipédia + Micro continu + TTS
  let maxLag = 0;
  let lastT = Date.now();
  const lagInt = setInterval(() => {
    const now = Date.now();
    const lag = now - lastT - 15;
    if (lag > maxLag) maxLag = lag;
    lastT = now;
  }, 15);

  const micListeners = {};
  let micStarts = 0;
  const mockNat = {
    micStatus: async () => ({ available: true, hasPermission: true, recognitionAvailable: true }),
    startListening: async () => { micStarts++; return { ok: true, mode: 'speech' }; },
    stopListening: async () => ({ ok: true }),
    addListener: (ev, fn) => { micListeners[ev] = fn; }
  };
  const mic = new GremlinMic({ nativePlugin: mockNat, mode: 'dialogue', continuous: true, pauseOnTTS: true, echoCooldownMs: 120 });
  await mic.start();

  const ttsListeners = {};
  const mockTts = {
    isAvailable: async () => ({ available: true }),
    getVoices: async () => ({ voices: [] }),
    speak: async () => ({ spoken: true, id: 'utt-comp-2' }),
    stop: async () => ({ stopped: true }),
    addListener: (ev, fn) => { ttsListeners[ev] = fn; }
  };
  const gv = new GremlinVoice({ nativePlugin: mockTts });
  await gv.ready();

  const sents = [];
  for (let i = 0; i < 60; i++) sents.push('Les constellations guident les voyageurs curieux la nuit numéro ' + i + '.');
  const curioP = eng.curiosity.exploreNext({
    manual: true,
    topic: 'Constellation',
    learnImages: false,
    fetchArticle: async () => ({
      title: 'Constellation',
      url: 'https://fr.wikipedia.org/wiki/Constellation',
      text: sents.join('\n'),
      sentences: sents,
      links: ['Étoile'],
      images: [],
      lang: 'fr'
    })
  });
  const compP = eng.companion.exchangeOnce({ manual: true, topic: 'Constellation' });
  mic.notifyTTSState(true, 'Coucou Gizmo-SNN !');
  micListeners.micState({ state: 'listening', code: 'reconnecting_11', message: 'Reconnexion…' });
  micListeners.micState({ state: 'error', code: 'speech_8', message: 'Occupé' });
  const spkP = gv.speak('Coucou Gizmo-SNN !', { pitch: 1.24, rate: 1.04 });
  await new Promise(r => setTimeout(r, 10));
  ttsListeners.ttsState({ state: 'stop', id: 'utt-stale-old' });
  const stillSpeakingNew = gv.speaking === true;
  ttsListeners.ttsState({ state: 'done', id: 'utt-comp-2' });
  await Promise.all([curioP, compP, spkP]);
  mic.notifyTTSState(false, 'Coucou Gizmo-SNN !');
  await new Promise(r => setTimeout(r, 280));
  clearInterval(lagInt);
  const stressOk =
    maxLag < 200 &&
    stillSpeakingNew &&
    !eng.curiosity.running &&
    !eng.companion._exchanging &&
    mic.state === 'listening' &&
    micStarts === 2;
  await mic.stop();

  const elapsedMs = Date.now() - t0;
  console.log('  distinctSnn=' + distinctSnnOk + ' | compat=' + compatOk + ' | exchange=' + exchangeOk + ' | persist=' + persistOk + ' (' + serMs + 'ms) | resetIso=' + resetIsolatedOk + ' | stress=' + stressOk + ' (maxLag=' + maxLag + 'ms) (' + elapsedMs + ' ms)');
  check('Compagnon SNN séparé + défauts (Nova, actif ON, voix ON)', distinctSnnOk);
  check('Rétro-compatibilité importBrain sans companion (v1.14–v1.17.4)', compatOk);
  check('Échanges anti-ennui auto/manuel + baisse d ennui + reset isolé', exchangeOk && resetIsolatedOk);
  check('Persistance aller-retour compagnon SNN + sérialisation rapide', persistOk);
  check('Stress simultané Compagnon + Curiosité + Micro continu + TTS (< 200 ms lag, zéro blocage)', stressOk);
  console.log('');
}

test7().then(async () => {
  test8();
  await test9();
  await test10();
  await test11();
  await test12();
  await test13();
  await test14();
  await test15();
  await test16();
  await test17();
  await test18();
  test19();
  test20();
  await test21();
  await test22();
  await test23();
  await test24();
  await test25();
  await test26();
  await test27();
  await test28();
  {
    const e=new NeuroCoreEngine({seed:1300}), w=e.island,g=e.gremlin,c=e.companion;
    w.auto=false;w.plan(0,'tower');w.wood=2;w.xp[0]=45;
    const before=JSON.stringify(w);
    assert.deepStrictEqual(w.targets(g,c),[49,48]);
    assert.match(w.teamReport(g,c),/cristal/);
    assert.strictEqual(JSON.stringify(w),before);
    w.step(g,c);
    assert.deepStrictEqual([w.wood,w.gems,w.planning.changes],[3,4,2]);
    check('Planification sur deux tours et prévisualisation sans effet de bord',true);
    const copy=new w.constructor(JSON.parse(JSON.stringify(w)));
    assert.deepStrictEqual(copy.planning,w.planning);
    copy.food=4;g.hunger=1;copy.novaHunger=1;
    assert.deepStrictEqual(copy.decisions(g,c).map(j=>j.action),['eat','eat']);
    copy.step(g,c);
    c.enabled=false;
    assert.strictEqual(copy.targets(g,c)[1],null);
    c.enabled=true;
    check('Coordination respectant la faim et la désactivation de Nova',true);
    for(let i=0;i<8 && copy.project;i++)copy.step(g,c);
    assert.strictEqual(copy.planning.done,1);
    assert(copy.planning.rates[1]>1);
    assert.strictEqual(copy.planning.rates[0],1);
    assert.strictEqual(copy.planning.active,null);
    assert.match(copy.teamReport(g,c),/résultat/);
    w.cancelPlan();assert.strictEqual(w.planning.active,null);
    check('Reprise du chantier, annulation et étalonnage distinct du duo',true);
  }
  {
    const e=new NeuroCoreEngine({seed:1310}),w=e.island,g=e.gremlin,c=e.companion;
    w.auto=false;c.enabled=false;w.plan(0,'tower');
    w.step(g,c);
    const copy=new w.constructor(JSON.parse(JSON.stringify(w)));
    assert.deepStrictEqual(copy.experience,w.experience);
    copy.cancelPlan();
    assert.strictEqual(copy.experience.pending[0][0],0);
    assert.strictEqual(copy.experience.recent[0].length,0);
    for(let i=0;i<20 && w.project;i++)w.step(g,c);
    assert(w.priorities(0)[2].score>0);
    assert.strictEqual(w.experience.recent[1].length,0);
    check('Bilan individuel des collectes, reprise et annulation sans faux souvenir',true);
    w.plots=Array.from({length:48},(_,i)=>({kind:['home','mill','tower','garden','garden','home'][i%6],level:i<6?1:3}));
    w.auto=true;w.choose(g,c);
    assert.strictEqual(w.project.kind,'mill');
    assert.match(w.experienceReport(0),/À niveau égal/);
    w.plan(2,'tower');w.choose(g,c);
    assert.strictEqual(w.project.kind,'tower');
    w.cancelPlan();w.plots[1].level=2;
    w.choose(g,c);assert.notStrictEqual(w.project.kind,'mill');
    check('Les bilans départagent les bâtiments sans remplacer un ordre ni favoriser un niveau supérieur',true);
    w.cancelPlan();w.plots[1].level=1;
    c.enabled=true;
    w.experience.recent=[[[10,0,0,4,0]],[[10,9,0,0,0]]];
    w.choose(g,c);assert.strictEqual(w.project.kind,'garden');
    w.cancelPlan();c.enabled=false;w.choose(g,c);assert.strictEqual(w.project.kind,'mill');
    const before=JSON.stringify(w);w.experienceReport(0);assert.strictEqual(JSON.stringify(w),before);
    for(let i=0;i<500;i++)w.step(g,c);
    assert.strictEqual(w.experience.recent[0].length,6);
    assert.strictEqual(w.experience.recent[1].length,1);
    check('Bilan commun, retour au solo, consultation neutre et six expériences par compagnon',true);
  }
  {
    const e=new NeuroCoreEngine({seed:1320}),w=e.island,g=e.gremlin,c=e.companion;
    const [a,b]=w.profiles;
    w.auto=false;w.plan(0,'tower');w.food=1;g.hunger=.98;w.novaHunger=.1;
    const empty=JSON.stringify(w);
    assert.match(a.selfReport(w,0,g,c,true),/non établie/);
    a.selfReport(w,0,g,c);w.targets(g,c);
    assert.strictEqual(JSON.stringify(w),empty);
    w.step(g,c);
    assert.strictEqual(a.self.own.action,'eat');
    assert.strictEqual(a.self.seen.action,'gather');
    assert.deepStrictEqual(b.self.seen,a.self.own);
    assert.strictEqual(b.self.meal.n,0);
    const frozen=JSON.stringify(b.self);
    c.enabled=false;w.step(g,c);
    assert.strictEqual(JSON.stringify(b.self),frozen);
    assert.strictEqual(a.self.seen.turn,1);
    check('Modèle de soi, attribution des actes et absence de souvenirs en pause',true);
    const saved=JSON.parse(JSON.stringify(w));
    assert.deepStrictEqual(new w.constructor(saved).profiles[0].self,a.self);
    delete saved.profiles[0].self;
    const old=new w.constructor(saved).profiles[0];
    assert.strictEqual(old.steps,a.steps);assert.strictEqual(old.self.first,0);
    assert.strictEqual(old.self.own,null);
    assert.strictEqual(new a.constructor(1,a).self.first,0);
    check('Continuité du profil après chargement et migration sans passé inventé',true);
    w.cancelPlan();w.plots[0]={kind:'home',level:1};w.food=3;
    g.energy=.2;g.hunger=.1;w.step(g,c);
    assert.strictEqual(a.self.rest.n,0);
    w.step(g,c);assert.strictEqual(a.self.rest.n,1);
    assert.match(a.selfReport(w,0,g,c,true),/tour de sommeil/);
    w.beds[0]=null;
    const neutral=new w.constructor({food:3,plots:[{kind:'home',level:1}]});
    const fresh=neutral.profiles[0];
    assert.strictEqual(fresh.plan(neutral,0,.4,.55).action,'sleep');
    for(let i=1;i<=2;i++)fresh.registerSelf(i,{action:'eat',x:[1,.95,.3]},.74,.35);
    assert.strictEqual(fresh.plan(neutral,0,.4,.55).action,'eat');
    fresh.registerSelf(3,{action:'eat',x:[1,.4,.3]},.74,0);
    assert.strictEqual(fresh.self.meal.n,2);
    assert.strictEqual(fresh.self.fullMeals,1);
    assert.strictEqual(fresh.self.relief,.4);
    check('Pronostics personnels, effet sur les objectifs et exclusion des mesures tronquées',true);
  }
  {
    const e=new NeuroCoreEngine({seed:1330}),w=e.island,g=e.gremlin,c=e.companion;
    const [a,b]=w.profiles;
    const first=a.predictResult('eat',false,.8);
    assert.strictEqual(first.history,null);
    a.checkResult(1,first,.1);
    assert.strictEqual(a.checks[1].n,0);
    a.outcomes[1].own=.1;a.outcomes[1].n=6;
    for(let i=0;i<4;i++){
      const p=a.predictResult('eat',false,.8);
      assert.strictEqual(p.weight,0);
      a.checkResult(i+2,p,.1);
    }
    const p=a.predictResult('eat',false,.8);
    assert.strictEqual(p.weight,.75);
    assert(Math.abs(p.expected-.1)<Math.abs(p.net-.1));
    assert.strictEqual(a.predictResult('eat',true,.8).weight,0);
    assert.strictEqual(b.predictResult('eat',false,.8).weight,0);
    check('Deux prévisions indépendantes, quatre comparaisons et séparation jour/nuit',true);
    for(let i=0;i<16;i++)a.checkResult(6+i,a.predictResult('eat',false,.8),.8);
    assert.strictEqual(a.historyWeight(1),0);
    w.food=1;g.hunger=.98;w.novaHunger=.1;
    const before=JSON.stringify(w.profiles);
    assert.strictEqual(w.decisions(g,c)[0].action,'eat');
    a.reflection();w.targets(g,c);
    assert.strictEqual(JSON.stringify(w.profiles),before);
    check('Retour au réseau après inversion des résultats, faim prioritaire et aperçu neutre',true);
    const sim=new NeuroCoreEngine({seed:1331}),isle=sim.island;
    for(let t=0;t<240;t++)isle.step(sim.gremlin,sim.companion);
    const data=JSON.parse(JSON.stringify(isle));
    const copy=new isle.constructor(data);
    for(const profile of copy.profiles){
      const original=isle.profiles[profile.id==='nova'?1:0];
      assert.deepStrictEqual(profile.checks,original.checks);
      assert.strictEqual(profile.reflection(),original.reflection());
      assert(profile.checks.some(r=>r.n>0));
      profile.checks.forEach((r,k)=>assert.strictEqual(r.n,Math.max(0,profile.outcomes[k].n-1)));
    }
    delete data.profiles[0].checks;delete data.profiles[0].lastCheck;
    const old=new isle.constructor(data).profiles[0];
    assert(old.checks.every(r=>!r.n));assert(old.steps>0);
    check('Vérification après action uniquement, restauration et migration sans comparaison fictive',true);
  }
  {
    const e=new NeuroCoreEngine({seed:1340}),Island=e.island.constructor;
    const plots=Array.from({length:6},(_,i)=>({kind:'home',level:i+1}));
    const w=new Island({plots,pos:[6,8],beds:[5,null],project:{site:3,kind:'home'},wood:42});
    assert.deepStrictEqual(w.pos,[48,50]);assert.strictEqual(w.plots.length,48);
    assert.deepStrictEqual(w.plots.slice(0,6),plots);
    assert.strictEqual(w.beds[0],5);assert.strictEqual(w.project.site,3);assert.strictEqual(w.wood,42);
    assert.deepStrictEqual(new Island({pos:[7,1]}).pos,[49,1]);
    check('Migration des six terrains, services, stocks, lit et projet',true);
    const x=e.island;x.auto=false;x.wood=x.gems=100;
    for(let id=6;id<48;id++)assert(x.plan(id,'home'));
    x.cancelPlan();
    assert(!x.step(e.gremlin,e.companion));
    assert(x.plan(0,'home'));assert.strictEqual(x.plots[0],null);
    x.step(e.gremlin,e.companion);assert.strictEqual(x.plots[0].level,1);
    check('48 terrains constructibles, chantier réalisé par les compagnons',true);
    const y=new Island({auto:false});e.companion.enabled=false;
    y.plots[0]={kind:'home',level:1};y.turn=47;
    y.targets(e.gremlin,e.companion);assert.deepStrictEqual(y.explored,[0,0]);
    y.step(e.gremlin,e.companion);assert.deepStrictEqual(y.explored,[128,0]);
    assert.deepStrictEqual(new Island(JSON.parse(JSON.stringify(y))).zones,[7,0]);
    check('Exploration individuelle persistante sans visite fictive pendant un aperçu',true);
    const old={mapSize:48,plots:Array.from({length:48},(_,i)=>({kind:'home',level:i<6?91:3})),
      designs:Array(48).fill({who:1,style:2,source:'soleil'}),beds:[47,1],project:{site:33,kind:'home'},wood:12,gems:76};
    const m=new Island(old);
    assert.deepStrictEqual(m.beds,[null,1]);assert.strictEqual(m.project,null);
    assert.strictEqual(m.reserve.filter(Boolean).length,42);
    assert.deepStrictEqual(m.plots.slice(0,6),old.plots.slice(0,6));
    assert(m.plots.slice(6).every(p=>!p));assert.strictEqual(m.wood,12);assert.strictEqual(m.gems,76);
    const back=new Island(JSON.parse(JSON.stringify(m)));back.toggleLegacy();
    assert.deepStrictEqual(back.plots,old.plots);assert.deepStrictEqual(back.designs,old.designs);
    const hidden=new Island(JSON.parse(JSON.stringify(back)));hidden.toggleLegacy();
    assert.deepStrictEqual(hidden.plots,m.plots);
    check('Archive réversible des 42 constructions, conservation du Village et annulation du chantier extérieur',true);
  }
  {
    const e=new NeuroCoreEngine({seed:1370}),w=e.island,g=e.gremlin,c=e.companion;
    w.auto=false;
    assert(w.sendMail('Bonjour, qui es-tu ?',3));
    assert(!w.sendMail('   ',1) && !w.sendMail('x'.repeat(401),1) && !w.sendMail('x',4));
    const before=JSON.stringify(w);
    assert.deepStrictEqual(w.targets(g,c),[50,null]);
    assert.strictEqual(JSON.stringify(w),before);
    w.step(g,c);
    assert(w.mail[0].replies[0].text.includes(g.name));assert.strictEqual(w.mail[0].replies[1],null);
    const save=JSON.parse(e.exportBrain());e.importBrain(save);
    const x=e.island;
    x.step(e.gremlin,e.companion);
    assert(x.mail[0].replies[1].text.includes(c.name));
    assert.deepStrictEqual(x.mail[0].replies.map(r=>r.turn),[1,2]);
    assert(!x.step(e.gremlin,e.companion));
    check('Courrier au duo, lecture sur ordinateur et reprise sans doublon',true);
    const y=new w.constructor({auto:false}),a=e.gremlin,d=e.companion;
    d.enabled=false;a.sleeping=true;y.sendMail('Comment vas-tu ?',3);
    assert(!y.step(a,d));a.sleeping=false;a.hunger=.97;y.food=1;
    y.step(a,d);assert(!y.mail[0].replies[0]);
    y.terminalUser=0;y.step(a,d);assert(!y.mail[0].replies[0]);y.terminalUser=null;
    y.step(a,d);assert(y.mail[0].replies[0]);assert(!y.mail[0].replies[1]);
    d.enabled=true;y.step(a,d);assert(y.mail[0].replies[1]);
    check('Sommeil, repas, recherche Web et désactivation laissent le courrier en attente',true);
    const z=new w.constructor({auto:false});
    z.sendMail('Retiens que ma couleur est indigo',2);z.step(a,d);
    z.sendMail('Rappelle-moi ma note',3);z.step(a,d);z.step(a,d);
    assert(!z.mail[1].replies[0].text.includes('indigo'));
    assert(z.mail[1].replies[1].text.includes('indigo'));
    assert(!z.mail[0].replies[0]);
    check('Notes et réponses séparées par destinataire',true);
    const box=new w.constructor({auto:false});
    for(let i=0;i<60;i++)assert(box.sendMail('Bonjour '+i,1));
    assert(!box.sendMail('trop',1));
    box.step(a,d);assert(box.sendMail('suite',1));assert.strictEqual(box.mail.length,60);
    assert.strictEqual(box.mail[0].text,'Bonjour 1');
    assert.deepStrictEqual(new w.constructor({mail:[null,{to:4,text:'non'}]}).mail,[]);
    check('Historique borné, conservation des messages en attente et anciennes sauvegardes',true);
  }
  {
    const e=new NeuroCoreEngine({seed:1380}),g=e.gremlin,c=e.companion;
    let w=e.island;w.auto=false;
    const ask=(text,to=3)=>{
      assert(w.sendMail(text,to));
      const m=w.mail[w.mail.length-1];
      for(let t=0;t<5&&w.pendingMail(m);t++)w.step(g,c);
      assert(!w.pendingMail(m));return m.replies;
    };
    for(const r of ask('Savez-vous faire des recherches sur internet ?'))assert.match(r.text,/Recherche Internet/);
    for(const q of ['Prévoir un portail pour se promener sur internet','Exploration internet','Et Nova ?']){
      for(const r of ask(q))assert.match(r.text,/Porte Web/);
    }
    assert.strictEqual(w.library.length,0);
    assert(ask('Quels secteurs avez-vous explorés ?').every(r=>r.topic==='island'));
    check('Recherche, portail et exploration des secteurs distingués sans appel Internet',true);
    assert(ask('Le découvert est-il effectué ?').every(r=>r.topic==='ambiguous'&&r.text.endsWith('?')));
    assert(ask('Oui les lectures ?').every(r=>r.topic==='reading'));
    assert(ask('Observatoire').every(r=>r.topic==='science'));
    check('Demande de précision et reprise du sujet des découvertes',true);
    w.library=['Informatique','Abattage','Architecture'].map((title,j)=>({who:j%2,title,answer:'Extrait '+j,question:'Sujet',url:'https://fr.wikipedia.org/wiki/'+title}));
    const reading=ask('Qu’avez-vous lu ?');
    assert.match(reading[0].text,/Informatique/);assert.match(reading[1].text,/Abattage/);
    w=new w.constructor(JSON.parse(JSON.stringify(w)));
    const sources=ask('La source ?');
    assert.match(sources[0].text,/wiki\/Informatique/);assert.match(sources[1].text,/wiki\/Abattage/);
    assert.match(ask('Une autre ?',1)[0].text,/Architecture/);
    assert.match(ask('La source ?',1)[0].text,/wiki\/Architecture/);
    check('Lecture et source propres au destinataire, même après recharge',true);
    ask('Exploration Internet',2);
    ask('Retiens que le code est indigo',1);
    assert.match(ask('Et toi ?',2)[1].text,/Porte Web/);
    const privateReply=ask('Rappelle-moi ma note',2)[1];
    assert(!privateReply.text.includes('indigo'));
    assert(ask('Votre projet ?').every(r=>r.topic==='goal'));
    assert(ask('Comment ça va').every(r=>r.topic==='state'));
    check('Relances privées, changement de sujet et conservation des notes',true);
  }
  await test29();
  {
    const e=new NeuroCoreEngine(),g=e.gremlin,c=e.companion,w=e.island;
    const [a,b]=w.profiles;
    w.auto=false;w.plots[0]={kind:'home',level:1};w.food=3;
    g.hunger=.52;g.energy=.9;c.enabled=false;
    assert(a.plan(w,0,g.hunger,g.energy).forecast);
    assert(a.plan(w,0,.2,.44).forecast);
    w.step(g,c);
    assert(a.lastForecast && !a.observations && !b.observations);
    c.enabled=true;c.energy=.1;w.step(g,c);
    assert(!a.observations && !b.observations);
    check('Anticipation sur trois tours et absence d’échange en solo ou au repos',true);
  }
  {
    const e=new NeuroCoreEngine(),w=e.island;
    let changes=0;
    for(let t=0;t<500;t++){
      w.choose(e.gremlin);
      const decide=()=>w.decisions(e.gremlin,e.companion).map(j=>j.action);
      const a=decide();
      for(const p of w.profiles)p.advice=function(...args){
        return {...Object.getPrototypeOf(this).advice.call(this,...args),social:0};
      };
      const b=decide();
      for(const p of w.profiles)delete p.advice;
      if(a.some((v,i)=>v!==b[i]))changes++;
      w.step(e.gremlin,e.companion);
    }
    assert(changes>0);
    for(const p of w.profiles){
      assert(p.trials>0 && p.revisions>0 && p.observations>0);
      assert.strictEqual(p.observations,p.outcomes.reduce((s,r)=>s+r.peers,0));
    }
    check('Influence effective des observations sur les décisions LIF',true);
    const copy=new NeuroCoreEngine();copy.importBrain(e.exportBrain());
    assert.deepStrictEqual(copy.island.profiles,w.profiles);
    const p=copy.island.profiles[0];
    const record={action:'study',reward:.8,x:[1,.2,.1,0,0,0]};
    const night=p.advice('study',true).social;
    for(let i=0;i<8;i++)p.observe(501,'Nova',record);
    assert.strictEqual(p.advice('study',true).social,night);
    const before=p.advice('study',false).trust;
    p.outcomes[4].n+=10;
    assert(p.advice('study',false).trust<before);
    check('Sauvegarde sociale, séparation jour/nuit et autonomie progressive',true);
  }
  {
    const e=new NeuroCoreEngine(),w=e.island,g=e.gremlin,c=e.companion;
    const initial=JSON.stringify(w.profiles);
    w.decisions(g,c);w.targets(g,c);
    assert.strictEqual(JSON.stringify(w.profiles),initial);
    c.enabled=false;
    for(let i=0;i<30;i++)w.step(g,c);
    assert.strictEqual(w.profiles[1].steps,0);
    assert.strictEqual(w.profiles[0].steps,30);
    assert.strictEqual(w.profiles[0].other,w.profiles[1].id);
    assert.match(w.profiles[0].last,/Bilan prévu/);
    check('Identités et souvenirs distincts, aperçus sans apprentissage',true);
    c.enabled=true;
    let changed=0;
    for(let t=0;t<500;t++){
      w.choose(g);
      const decide=()=>w.decisions(g,c).map(j=>j.action);
      const a=decide();
      for(const p of w.profiles)p.plan=()=>({action:'none'});
      const b=decide();
      for(const p of w.profiles)delete p.plan;
      if(a.some((v,i)=>v!==b[i]))changed++;
      w.step(g,c);
    }
    assert(changed>0);
    assert(w.profiles.every(p=>p.completed>0&&p.samples.some(n=>n>5)&&p.events.length<=64));
    assert.strictEqual(w.researchPlan(0).reason,'Question personnelle');
    assert.strictEqual(w.library.length,0);
    check('Influence des objectifs, suivi des prévisions et curiosité hors ligne',true);
    const copy=new NeuroCoreEngine();copy.importBrain(e.exportBrain());
    assert.deepStrictEqual(copy.island.profiles,w.profiles);
    const old=JSON.parse(e.exportBrain());delete old.island.profiles;
    copy.importBrain(old);
    assert.deepStrictEqual(copy.island.minds,w.minds);
    assert.strictEqual(copy.island.profiles[0].steps,0);
    check('Histoires sauvegardées et migration sans inventer de passé',true);
  }
  {
    const e=new NeuroCoreEngine(),w=e.island;
    w.auto=false;w.plan(0,'home');
    assert.notStrictEqual(w.researchPlan(0).topic,w.researchPlan(1).topic);
    let tries=0;
    e.web.searchWikipedia=async()=>['Vide','Erreur','Énergie solaire'];
    e.web.fetchWikipediaArticle=async title=>{
      tries++;
      if(title==='Vide')return {poorContent:true};
      if(title==='Erreur')throw Error('Indisponible');
      return {title,url:'https://fr.wikipedia.org/wiki/Solaire',links:['Électricité','http://localhost'],text:'L’énergie solaire permet de produire de la chaleur et de l’électricité à partir de la lumière du Soleil.'};
    };
    const r=await w.consult(e,'Énergie solaire',0);
    assert.strictEqual(tries,3);
    assert.deepStrictEqual(r.next,['Électricité']);
    assert.strictEqual(w.recallOnline('solaire').title,r.title);
    check('Recherche multi-articles, pistes de lecture et rappel local',true);
    assert.strictEqual(w.designFor('home',1).style,1);
    assert.strictEqual(w.designFor('garden',1).style,0);
    w.wood=3;w.gems=1;
    w.step(e.gremlin,e.companion);
    assert.deepStrictEqual(w.designs[0],{style:2,who:0,source:'Énergie solaire'});
    const copy=new NeuroCoreEngine();copy.importBrain(e.exportBrain());
    assert.deepStrictEqual(copy.island.designs,w.designs);
    copy.island.recycle(0);
    assert.strictEqual(copy.island.designs[0],null);
    check('Styles personnels, inspiration de lecture, sauvegarde et démontage',true);
  }
  {
    const e=new NeuroCoreEngine(),[mind,nova]=e.island.minds;
    const old=JSON.parse(JSON.stringify(mind));
    old.state=old.state.slice(0,8);
    delete old.contextWeights;
    old.weights[1][2]=.04;
    old.state[1]=[.02,.01,.1];
    const upgraded=new mind.constructor(old);
    assert.deepStrictEqual(upgraded.state.slice(0,8),old.state);
    assert.deepStrictEqual(upgraded.weights,old.weights);
    assert.strictEqual(upgraded.state.length,32);
    assert.strictEqual(upgraded.learnedLinks,0);
    check('Migration des huit neurones et des poids existants vers 32 LIF',true);
    // Expérience contrôlée : la même action rapporte le jour et coûte la nuit.
    const task={action:'study',site:0,drive:.55};
    const input=(night,hunger)=>[1,hunger,.5,night,0,0];
    for(let i=0;i<32;i++){
      const job=mind.predict([task],input(i%2,.33));
      mind.finish(job,{energy:1},i%2?-.7:.7,false);
    }
    assert(mind.learnedLinks>0 && nova.learnedLinks===0);
    assert(mind.state.slice(8).some(([s,t,r])=>s>0&&t>0&&r>0));
    const trained=new mind.constructor({contextWeights:mind.contextWeights});
    const options=[task,{action:'walk',site:1,drive:.55}];
    for(const night of [0,1]){
      const job=trained.predict(options,input(night,.36));
      const estimate=trained.estimate('study',job.activity);
      assert(Math.abs(estimate-(night?-.7:.7))<.1);
      assert.strictEqual(job.action,night?'walk':'study');
      assert.strictEqual(nova.estimate('study',job.activity),0);
    }
    check('Apprentissage jour/nuit isolé, prédiction et sélection par les nouveaux neurones',true);
  }
  {
    const e=new NeuroCoreEngine(),w=e.island;
    w.auto=false;
    w.plots[0]={kind:'tower',level:3};
    w.tech=[3,3,3];
    assert(w.plan(0,'tower'));
    w.wood=12;w.gems=20;
    w.step(e.gremlin,e.companion);
    assert.strictEqual(w.plots[0].level,4);
    w.plots[0].level=1000;
    w.wood=3003;w.gems=5005;
    w.tech=[100,100,100];w.research=[101,102,103];
    assert(w.plan(0,'tower'));
    const copy=new NeuroCoreEngine();copy.importBrain(e.exportBrain());
    const x=copy.island;
    assert.deepStrictEqual(x.research,w.research);
    assert.deepStrictEqual(x.tech,w.tech);
    assert.deepStrictEqual(x.cost,[3003,5005]);
    x.step(copy.gremlin,copy.companion);
    assert.strictEqual(x.plots[0].level,1001);
    assert.strictEqual(x.wood+x.gems,0);
    check('Chantier manuel 3 → 4 et 1000 → 1001 après restauration',true);
  }
  {
    const e=new NeuroCoreEngine(),w=e.island;
    w.leaveIslandRunning(1);
    assert.strictEqual(w.resumeIsland(e.gremlin,e.companion,28800001).turns,5760);
    assert.strictEqual(w.plots.length,48);
    assert(w.plots.slice(0,6).every(p=>p && p.level>=20) && w.plots.slice(6).every(p=>p && p.level>=1));
    assert.deepStrictEqual(w.explored,[255,255]);
    w.leaveIslandRunning(28800001);
    assert.strictEqual(w.resumeIsland(e.gremlin,e.companion,57600001).turns,5760);
    assert(w.plots.slice(0,6).every(p=>p && p.level>33) && w.plots.slice(6).every(p=>p && p.level>=1));
    assert(w.tech.every(t=>t>3));
    assert(w.project && w.wood>=0 && w.gems>=0);
    check('Deux reprises de huit heures avec des constructions sur les huit cartes',true);
  }
  {
    const e=new NeuroCoreEngine(),w=e.island,g=e.gremlin,c=e.companion;
    for(let i=0;i<16;i++)w.step(g,c);
    const old=JSON.parse(e.exportBrain());
    const copy=new NeuroCoreEngine();copy.importBrain(old);
    assert.deepStrictEqual(copy.island.minds,w.minds);
    // Les tours à bord ne produisent pas de souvenir de décision.
    for(let i=0;i<700;i++)w.step(g,c);
    assert(w.minds.every(m=>m.memory.length===512 && m.capacity===512));
    copy.importBrain(e.exportBrain());
    assert.deepStrictEqual(copy.island.minds,w.minds);
    check('Migration des 16 souvenirs et conservation des 512 derniers par compagnon',true);
    const t=1000000;
    w.awayEnabled=false;assert(!w.leaveIslandRunning(t));
    w.awayEnabled=true;assert(w.leaveIslandRunning(t));
    assert(!w.leaveIslandRunning(t+500));
    copy.importBrain(e.exportBrain());
    const x=copy.island;
    let run=()=>x.resumeIsland(copy.gremlin,copy.companion,t+600000,100);
    assert.deepStrictEqual(run(),{turns:100,left:20});
    assert.deepStrictEqual(run(),{turns:20,left:0});
    assert.strictEqual(run().turns,0);
    w.awaySince=0;
    for(let i=0;i<120;i++){w.step(g,c);w.choose(g);}
    assert.deepStrictEqual(JSON.parse(JSON.stringify(x)),JSON.parse(JSON.stringify(w)));
    x.leaveIslandRunning(t);
    assert.strictEqual(x.resumeIsland(copy.gremlin,copy.companion,t+86400000,1).left,5759);
    assert.strictEqual(x.resumeIsland(copy.gremlin,copy.companion,t-1).turns,0);
    check('Veille, reprise unique après restauration, plafond et horloge reculée',true);
  }
  {
    const e=new NeuroCoreEngine(),w=e.island,g=e.gremlin,c=e.companion;
    w.auto=false;
    w.plots[0]={kind:'garden',level:1};
    w.plots[1]={kind:'tower',level:1};
    w.plots[2]={kind:'home',level:1};
    w.ripe=3;
    const initial=JSON.stringify(w);
    w.decisions(g,c);w.targets(g,c);
    assert.strictEqual(JSON.stringify(w),initial);
    const step=SpikingNetwork.prototype.step;
    let ticks=0;
    try {
      SpikingNetwork.prototype.step=function(...args){ticks++;return step.apply(this,args);};
      w.step(g,c);
    } finally {SpikingNetwork.prototype.step=step;}
    assert.strictEqual(ticks,24);
    assert(w.minds.every(m=>m.spikes>0&&m.state.some(([s,t,r])=>s>0&&t>0&&r>0)));
    check('Deux réseaux LIF adaptatifs, aperçu sans effet',true);
    c.enabled=false;
    const frozen=JSON.stringify(w.minds[1]);
    for(let k=0;k<12;k++){
      g.energy=.9;g.hunger=.93;w.food=2;
      w.step(g,c);
    }
    assert.strictEqual(JSON.stringify(w.minds[1]),frozen);
    const probe=new NeuroCoreEngine().island;
    probe.auto=false;probe.plots=w.plots;probe.food=2;
    const fresh=probe.minds[0];
    const trained=new w.minds[0].constructor({weights:w.minds[0].weights});
    let differences=0;
    for(let k=0;k<1000;k++){
      g.hunger=.35+.26*(k%50)/49;g.energy=.65+.35*Math.floor(k/50)/19;
      probe.minds[0]=fresh;
      const a=probe.decisions(g,c)[0].action;
      probe.minds[0]=trained;
      if(a!==probe.decisions(g,c)[0].action)differences++;
    }
    assert(differences>0 && differences<1000);
    check('Effet des poids appris seuls · '+differences+'/1000 choix différents',true);
    g.energy=.1;g.hunger=.1;
    const prev=JSON.stringify(w.minds[0].weights);
    w.step(g,c);
    assert.strictEqual(w.minds[0].replays,1);
    assert.notStrictEqual(JSON.stringify(w.minds[0].weights),prev);
    const copy=new NeuroCoreEngine();copy.importBrain(e.exportBrain());
    assert.deepStrictEqual(copy.island.minds,w.minds);
    check('Consolidation au refuge et restauration des deux mémoires',true);
  }

  {
    const e=new NeuroCoreEngine(), old=JSON.parse(e.exportBrain());
    Object.assign(old.companion,{maxVocab:400,maxSynapses:4500,maxDialogues:120});
    e.importBrain(old);
    const w=e.island;
    assert.strictEqual(e.sequence.maxVocab,8000);
    assert.strictEqual(e.companion.sequence.maxVocab,4000);
    assert.strictEqual(e.companion.sequence.net.maxSynapses,48000);
    assert.strictEqual(e.companion.maxDialogues,500);
    w.terminalUser=1;
    assert.strictEqual(w.decisions(e.gremlin,e.companion)[1].action,'computer');
    assert(!e.exportBrain().includes('terminalUser'));
    check('Ordinateur et migration des deux réseaux',true);
    const start=[e.sequence,e.companion.sequence].map(s=>s.net.neurons.length);
    e.web.searchWikipedia=async q=>[q];
    e.web.fetchWikipediaArticle=async title=>({title,url:'https://fr.wikipedia.org/wiki/Irrigation',links:['Agronomie'],text:'L’irrigation apporte artificiellement de l’eau aux plantes pour favoriser leur croissance.'});
    e.web._wikiApi=async()=>({query:{pages:[{extlinks:[{url:'https://example.org/culture'}]}]}});
    e.portal._fetchOpenUrl=async url=>({url,title:'Culture',text:'Pour améliorer les récoltes, la technique d’irrigation distribue de l’eau aux cultures.'});
    const result=await w.consult(e,'Irrigation',1,{auto:true,external:true});
    assert(result.extra && w.computerTopic()==='Agronomie');
    assert(e.sequence.net.neurons.length>start[0] && e.companion.sequence.net.neurons.length>start[1]);
    const clone=new NeuroCoreEngine();clone.importBrain(e.exportBrain());
    assert.strictEqual(clone.companion.sequence.idToToken.length,e.companion.sequence.idToToken.length);
    assert.match(clone.gremlin.journalCommand('Ordinateur irrigation'),/wikipedia/);
    check('Simulation Web, source complémentaire, neurones et rappel après import',true);
    await assert.rejects(()=>w.consult(e,'http://127.0.0.1/',0));
    await assert.rejects(()=>w.consult(e,'Autre',0,{live:()=>false}));
    await w.consult(e,'https://example.org/culture',0);
    assert.strictEqual(w.library.length,2);
    check('Page publique, annulation et refus des adresses locales',true);
  }
  {
    const e=new NeuroCoreEngine(), g=e.gremlin,c=e.companion,w=e.island;
    w.auto=false;
    w.plots[0]={kind:'garden',level:1};w.ripe=3;
    w.step(g,c);
    assert.strictEqual(w.food,3);
    w.food=1;g.hunger=0.85;w.novaHunger=0.98;
    w.step(g,c);
    assert.strictEqual(w.food,0);
    assert(w.novaHunger<0.5 && g.hunger>0.85);
    w.food=1;w.step(g,c);
    assert(g.hunger<0.5 && w.food===0);
    check('Repas autonomes et partage de la dernière portion',true);
    w.plots[1]={kind:'home',level:2};
    g.energy=0.1;c.energy=0.2;w.step(g,c);
    assert.deepStrictEqual(w.beds,[1,1]);
    const copy=new NeuroCoreEngine();copy.importBrain(e.exportBrain());
    assert.deepStrictEqual(copy.island.beds,[1,1]);
    copy.island.recycle(1);assert.deepStrictEqual(copy.island.beds,[null,null]);
    for(let i=0;i<5;i++)w.step(g,c);
    assert(w.beds.every(v=>v===null)&&g.energy>0.8&&c.energy>0.8);
    w.turn=25;g.energy=0.65;c.enabled=false;w.step(g,c);
    assert.strictEqual(w.beds[0],1);
    check('Sommeil au refuge, réveil, nuit et démontage',true);
    w.plots[2]={kind:'tower',level:2};c.enabled=true;
    for(let i=0;i<240;i++)w.step(g,c);
    assert(w.visits.every(v=>v>0));
    assert(w.tech.every(t=>t>3));
    assert.strictEqual(w.harvestDelay,1);
    assert(w.food>=0&&w.food<=12);
    copy.importBrain(e.exportBrain());
    assert.deepStrictEqual(copy.island.tech,w.tech);
    assert.deepStrictEqual(copy.island.research,w.research);
    w.plan(2,'tower');w.wood=0;w.gems=0;
    for(let i=0;i<20;i++)w.step(g,c);
    assert.strictEqual(w.plots[2].level,3);
    assert(w.wood>=0&&w.gems>=0);
    check('Études, améliorations, sauvegarde et reprise du chantier',true);
  }
  {
    const e=new NeuroCoreEngine();
    const step=()=>e.island.step(e.gremlin,e.companion);
    const w=e.island;
    w.auto=false;
    assert(!step());
    assert(!w.plan(48,'home') && !w.plan(1,'unknown'));
    assert(w.plan(2,'garden'));
    step();
    assert.deepStrictEqual([w.wood,w.gems],[1,1]);
    const old=JSON.parse(e.exportBrain());
    e.importBrain(old);
    assert.deepStrictEqual(e.island.project,{site:2,kind:'garden'});
    step();step();
    assert.deepStrictEqual(e.island.plots[2],{kind:'garden',level:1});
    assert.strictEqual(e.island.wood+e.island.gems,0);
    assert(!e.island.plan(2,'home'));
    assert(e.island.recycle(2) && !e.island.recycle(2));
    assert.deepStrictEqual([e.island.wood,e.island.gems],[1,1]);
    delete old.island;
    e.importBrain(old);
    assert.strictEqual(e.island.turn,0);
    e.companion.enabled=false;e.gremlin.sleeping=true;
    assert(!step());
    e.gremlin.sleeping=false;
    for(let i=0;i<180;i++) {
      step();
      assert(e.island.wood>=0 && e.island.gems>=0);
    }
    assert(e.island.plots.filter(Boolean).length>6);
    for(let i=180;i<850;i++)step();
    assert(e.island.plots.slice(0,6).every(p=>p&&p.level>=3) && e.island.plots.slice(6).every(p=>p && p.level>=1));
    assert.strictEqual(e.island.xp[1],0);
    assert(!e.island.plan(0,e.island.plots[0].kind==='home'?'garden':'home'));
    const snapshot=e.exportBrain();
    e.importBrain(snapshot);
    assert.deepStrictEqual(JSON.parse(e.exportBrain()).island,JSON.parse(snapshot).island);
    check('Île : ressources, projets, amélioration, recyclage, jeu solo et sauvegarde',true);
  }
  {
    const e = new NeuroCoreEngine();
    const settings = () => [e.gremlin.voicePrefs.rate, e.gremlin.voicePrefs.pitch, e.companion.rate, e.companion.pitch];
    assert.deepStrictEqual(settings(), [0.8,1.05,1,1.38]);
    const old = JSON.parse(e.exportBrain());
    delete old.gremlin.voicePrefs.defaultsVersion;
    Object.assign(old.gremlin.voicePrefs,{rate:1,pitch:1.15,enabled:false,voiceURI:'fr-A'});
    Object.assign(old.companion,{voiceProfileVersion:1,rate:1.04,voiceEnabled:false});
    e.importBrain(old);
    assert.deepStrictEqual(settings(), [0.8,1.05,1,1.38]);
    assert(!e.companion.voiceEnabled && !e.gremlin.voicePrefs.enabled);
    assert.strictEqual(e.gremlin.voicePrefs.voiceURI,'fr-A');
    old.gremlin.voicePrefs.rate=0.95;
    old.companion.rate=0.91;
    e.importBrain(old);
    assert.deepStrictEqual(settings(), [0.95,1.05,0.91,1.38]);
    e.gremlin.setVoicePrefs({rate:1,pitch:1.15});
    e.companion.setPrefs({rate:1.04});
    e.importBrain(e.exportBrain());
    assert.deepStrictEqual(settings(),[1,1.15,1.04,1.38]);
    check('Profils vocaux : valeurs initiales, migration unique et réglages personnalisés',true);
  }
  {
    const engine = new NeuroCoreEngine();
    engine.companion.setPrefs({voiceURI:'fr-2',pitch:1.41,rate:0.91,voiceEnabled:false});
    const old = JSON.parse(engine.exportBrain());
    engine.importBrain(old);
    assert.strictEqual(engine.companion.voiceEnabled,false);
    assert.strictEqual(engine.companion.voiceURI,'fr-2');
    assert.strictEqual(engine.companion.pitch,1.41);
    delete old.companion.voiceProfileVersion;
    engine.importBrain(old);
    assert(engine.companion.voiceEnabled);
    let listener, ready=0;
    const calls=[];
    const voice=new NeuroCore.GremlinVoice({nativePlugin:{
      isAvailable:async()=>({available:++ready>1}),
      addListener:(name,fn)=>{listener=fn;},
      getVoices:async()=>({voices:[]}),
      stop:()=>{},
      speak:async opts=>{calls.push(opts.voiceId);return {spoken:true,id:String(calls.length)};}
    }});
    await voice.ready();
    const turn = async () => {
      const first=await voice.speak('Nova',{waitForEnd:true,voiceURI:'fr-2'});
      if(first.ok) await voice.speak('Gremlin',{waitForEnd:true,voiceURI:'fr-1'});
    };
    const pending=turn();
    const tick=()=>new Promise(r=>setTimeout(r,10));
    await tick();
    listener({state:'stop',id:'old'});
    await tick();
    assert.deepStrictEqual(calls,['fr-2']);
    listener({state:'done',id:'1'});
    await tick();
    assert.deepStrictEqual(calls,['fr-2','fr-1']);
    listener({state:'done',id:'2'});
    await pending;
    const cancel=turn(); await tick(); voice.stop(); await cancel;
    assert.strictEqual(calls.length,3);
    check('Deux voix, démarrage différé, alternance, arrêt et persistance',true);
  }
  {
    const engine = new NeuroCoreEngine();
    const g = engine.gremlin;
    const now = new Date(2026, 2, 30, 12).getTime();
    const ask = (txt, date = now) => g.journalCommand(txt, true, date);
    assert.strictEqual(ask('Bonjour'), null);
    g.journalCommand('Retiens que privé', false);
    assert.strictEqual(g.episodes.length, 0);
    ask('Retiens que Nova observe une étoile', new Date(2026, 2, 29, 11).getTime());
    ask('Retiens que Nova observe la lune');
    ask('Retiens que Nova observe la lune');
    assert.strictEqual(g.episodes.length, 2);
    assert.match(ask('Mes souvenirs d’hier'), /étoile/);
    assert.match(ask('Rappelle-moi Nova'), /lune/);
    assert.match(ask('Et avant ?'), /étoile/);
    ask('Corrige le dernier souvenir : Nova observe une planète');
    assert.match(ask('Mes souvenirs aujourd’hui'), /planète/);
    assert.match(ask('Rappelle-moi etoile'), /étoile/);
    assert.match(ask('Mes souvenirs sur Paris'), /Aucun/);
    const saved = JSON.parse(engine.exportBrain());
    engine.importBrain(saved);
    assert.deepStrictEqual(engine.gremlin.episodes, g.episodes);
    assert(engine.gremlin.forgetEpisode(0));
    assert(!engine.exportBrain().includes('Nova observe une planète'));
    delete saved.gremlin.episodes;
    engine.importBrain(saved);
    assert.strictEqual(engine.gremlin.episodes.length, 0);
    for (let i=0; i<505; i++) engine.gremlin.journalCommand('Retiens que test ' + i);
    assert.strictEqual(engine.gremlin.episodes.length, 500);
    assert.strictEqual(engine.gremlin.episodes[499].text, 'test 5');
    check('Journal personnel : rappel, correction, limites, effacement et migration', true);
  }
  console.log('====================================================================');
  {
    const e=new NeuroCoreEngine(),[mind,nova]=e.island.minds;
    {
      const a=new mind.constructor(),b=new mind.constructor(),x=[1,.2,.2,0,0,0];
      const act=(action,reward)=>a.finish(a.predict([{action,site:0,drive:.6}],x),{energy:1},reward,false);
      act('study',.9);
      act('walk',-.6);
      assert(a.lesson('study',x).next<0 && a.taste[4]>0);
      for(let k=0;k<513;k++)act('walk',0);
      assert(!a.memory.some(m=>m.action==='study'));
      assert.strictEqual(a.lesson('study',x).landmark.reward,.9);
      assert.strictEqual(a.lesson('study',[1,0,0,1]).landmark,null);
      assert.deepStrictEqual(new mind.constructor(JSON.parse(JSON.stringify(a))),a);
      check('Mémoire durable, préférence et anticipation après 515 actions',true);
      const initial=b.bias('study',x);
      assert(initial>0 && b.bias('study',[1,.7,.2,0,0,0])===0);
      b.observePeer({action:'study',x,reward:.9});
      assert(b.bias('study',x)>initial && b.taste[4]===0);
      b.learnResult({action:'study',x,reward:.7});
      const trust=b.lesson('study',x).trust;
      b.observePeer({action:'study',x,reward:.9});
      b.learnResult({action:'study',x,reward:-.7});
      assert(trust>0 && b.lesson('study',x).trust<trust && a.lesson('study',x).trust===0);
      check('Curiosité limitée et confiance individuelle après vérification des conseils',true);
    }
    {
      const Mind=mind.constructor, a=new Mind(), x=[1,.33,.5,0,0,0];
      const tasks=['study','walk'].map((action,site)=>({action,site,drive:.55}));
      const first=a.predict(tasks,x);
      const trace=first.activity.flatMap((v,k)=>v?[[k,v]]:[]);
      const event=(action,reward)=>({action,reward,trace});
      a.learnFuture(1,event(first.action,0));
      a.learnFuture(2,event('gather',.6));
      assert.strictEqual(a.forecasts,0);
      const restored=new Mind(JSON.parse(JSON.stringify(a)));
      for(const m of [a,restored]){
        m.learnFuture(3,event('build',-1));
        assert.strictEqual(m.lastForecast.delay,2);
        assert(m.futureDrive(first.action,first.activity)<0);
        m.learnFuture(4,event('study',.8));
        assert.strictEqual(m.forecasts,3);
        assert(m.future[1].flat().some(v=>v>0));
        assert(m.future[0].flat().some(v=>v<0));
      }
      assert.deepStrictEqual(a,restored);
      assert.strictEqual(nova.forecasts,0);
      assert.strictEqual(a.futureDrive(first.action,first.activity.map((v,k)=>k===18?1:0)),0);
      check('Anticipation · horizons distincts, contexte, reprise et séparation des compagnons',true);
      for(const stop of ['eat','sleep','computer',null]){
        const b=new Mind();
        b.learnFuture(1,event('walk',0));
        if(stop)b.learnFuture(2,event(stop,1));
        b.learnFuture(3,event('build',1));
        assert.strictEqual(b.forecasts,0);
      }
      assert.strictEqual(new Mind({pending:[{turn:1,action:'study',trace:[[45,1]]}]}).pending[0].trace.length,0);
      check('Anticipation · ruptures de séquence et import de traces invalides',true);
      const careful=new Mind(),r=careful.reliability[0][0];
      const wrong={expected:1,raw:1,median:0};
      careful.future[0][0].fill(1);
      const initial=careful.futureDrive('walk',first.activity);
      for(let n=0;n<3;n++)careful.assess(r,wrong,0);
      assert(r.cautious && !careful.reliability[1][0].cautious);
      assert(Math.abs(careful.futureDrive('walk',first.activity)-initial*.2)<1e-9);
      careful.assess(r,wrong,1);
      assert(r.cautious);
      careful.assess(r,wrong,1);
      assert(!r.cautious && careful.forecastFor(0,0,1).expected<.2);
      assert.deepStrictEqual(new Mind(JSON.parse(JSON.stringify(careful))),careful);
      check('Prudence · trois erreurs, influence réduite, reprise et médiane',true);
      const frozenPrediction=new Mind();
      frozenPrediction.learnFuture(1,event('walk',0));
      frozenPrediction.future[0][0].fill(1);
      frozenPrediction.learnFuture(2,event('walk',0));
      frozenPrediction.learnFuture(3,event('walk',.5));
      assert.strictEqual(frozenPrediction.lastForecast.expected,0);
      assert.strictEqual(frozenPrediction.reliability[0][0].error,.5);
      check('Prévision enregistrée au moment du choix, sans résultat futur',true);
      const trained=new Mind();
      for(let n=1;n<=40;n++)trained.learnFuture(n,event(first.action,-1));
      assert(Math.abs(trained.lastForecast.expected+1)<.01);
      const frozen=JSON.stringify(trained);
      assert.notStrictEqual(trained.predict(tasks,x).action,first.action);
      assert.strictEqual(trained.predict([{action:'eat',drive:.8,site:0}],x).action,'eat');
      assert.strictEqual(JSON.stringify(trained),frozen);
      check('Anticipation · convergence, choix neuronal modifié et aperçu sans apprentissage',true);
    }
    {
      const sim=new NeuroCoreEngine(),w=sim.island,g=sim.gremlin,c=sim.companion;
      const start={hunger:.6,energy:.95,food:0,ripe:2,garden:true,home:true,
        study:true,wood:1,gems:0,project:true};
      const roots=[{action:'harvest'},{action:'study'},{action:'gather',site:48}];
      const before=JSON.stringify([w,start,roots]);
      const routes=w.comparePlans(0,roots,start);
      assert.strictEqual(routes.length,3);
      assert.deepStrictEqual(routes.find(r=>r.steps[0]==='harvest').steps.slice(0,2),['harvest','eat']);
      assert(routes.every(r=>r.steps.length<=3 && Number.isFinite(r.score)));
      assert.strictEqual(JSON.stringify([w,start,roots]),before);
      const safe=w.comparePlans(0,roots,{...start,hunger:.1,food:3,ripe:1});
      assert.strictEqual(safe.find(r=>r.steps[0]==='gather').steps[1],'build');
      assert.deepStrictEqual(w.comparePlans(0,[{action:'eat'}],start),[]);
      check('Plans · récolte avant repas, collecte avant construction, simulation sans effet',true);
      w.plots[0]={kind:'garden',level:1};w.plots[1]={kind:'home',level:1};
      w.ripe=3;w.food=1;w.auto=true;c.enabled=false;g.energy=.95;g.hunger=.1;
      const job=w.decisions(g,c)[0];
      assert.strictEqual(job.routes[0][0],job.action);
      assert.notStrictEqual(job.routes[1][0],job.action);
      g.hunger=.95;
      assert.strictEqual(w.decisions(g,c)[0].action,'eat');
      g.hunger=.1;g.energy=.1;
      assert.strictEqual(w.decisions(g,c)[0].action,'sleep');
      check('Plans · réévaluation et priorité aux besoins vitaux',true);
    }
    {
      const Mind=mind.constructor,a=new Mind(),b=new Mind(),pair=['gather','build'];
      const play=(who,turn,action,reward)=>{
        const job=who.predict([{action,site:0,drive:.6}],[1,.2,.2,0,0,1]);
        who.finish({...job,turn},{energy:1},reward,false);
      };
      for(let t=1;t<=6;t++){
        play(a,t,pair[(t-1)%2],.5);
        b.learnStrategies(a,t);
        if(t<6)assert.strictEqual(b.tips.length,0);
      }
      assert(a.strategyBias(pair)>b.strategyBias(pair)&&b.strategyBias(pair)>0);
      assert.strictEqual(b.strategies.length,0);
      const third=new Mind();
      third.learnStrategies(b,6);
      assert.strictEqual(third.tips.length,0);
      check('Stratégie · partage après trois succès, sans copie des expériences ni relais',true);
      for(let t=7;t<=12;t++)play(b,t,pair[(t-1)%2],-.1);
      assert.strictEqual(b.strategyBias(pair),-.35);
      assert(a.strategyBias(pair)>0);
      assert.deepStrictEqual(new Mind(JSON.parse(JSON.stringify(b))),b);
      play(b,14,'walk',.5);
      assert(!b.strategies.some(s=>s.key==='build/walk'));
      play(b,15,'sleep',.5);play(b,16,'study',.5);
      assert(!b.strategies.some(s=>s.key.includes('sleep')));
      assert.strictEqual(new Mind({strategies:[{key:'bogus/build'}]}).strategies.length,0);
      check('Stratégie · échecs personnels, sauvegarde, interruption et repos',true);
    }
    {
      const sim=new NeuroCoreEngine(),w=sim.island,g=sim.gremlin,c=sim.companion;
      w.plots[0]={kind:'garden',level:1};w.plots[1]={kind:'home',level:1};
      w.auto=true;c.enabled=true;g.energy=c.energy=.94;
      g.hunger=.60;w.novaHunger=.59;w.food=1;w.ripe=2;
      const decide=()=>w.decisions(g,c);
      const before=JSON.stringify(w),jobs=decide();
      assert.strictEqual(jobs[1].action,'eat');
      assert.strictEqual(jobs[0].action,'harvest');
      assert(jobs[0].prevention);
      assert.strictEqual(JSON.stringify(w),before);
      w.food=2;w.novaHunger=.55;
      assert(decide().every(j=>j.action==='eat' && j.prevention));
      check('Prévention · dernière portion, récolte et seuils individuels',true);
      g.hunger=w.novaHunger=.1;g.energy=.38;c.energy=.32;
      assert(decide().every(j=>j.action==='sleep' && j.prevention));
      w.plots[1]=null;
      assert(decide().every(j=>j.action!=='sleep'));
      w.food=0;w.ripe=0;g.hunger=.6;
      assert(decide().every(j=>!['eat','harvest'].includes(j.action)));
      check('Prévention · énergie, refuge absent et jardin vide',true);
    }
    {
      const sim=new NeuroCoreEngine(),w=sim.island,g=sim.gremlin,c=sim.companion;
      w.auto=false;c.enabled=true;
      const step=()=>{g.energy=c.energy=1;g.hunger=w.novaHunger=0;w.step(g,c);};
      for(let site=0;site<48;site++){
        assert(w.sendTo(0,site)&&w.sendTo(1,47-site));
        step();
        assert.deepStrictEqual(w.pos,[site,47-site]);
      }
      assert.deepStrictEqual(w.explored,[255,255]);
      w.rail.auto=false;
      assert(!w.sendTo(1,48)&&!w.dig(0)&&w.dig(1)&&!w.dig(2));
      for(let k=0;k<12;k++)step();
      assert.strictEqual(w.rail.stock[1],4);
      w.sendTo(0,6);step();assert.strictEqual(w.rail.bags[0],4);
      step();assert.strictEqual(w.rail.iron,4);assert.strictEqual(w.gems,4);
      assert(w.layTrack()&&!w.layTrack());
      step();
      const copy=new NeuroCoreEngine();copy.importBrain(sim.exportBrain());
      assert.deepStrictEqual(copy.island.rail,w.rail);
      step();step();assert.strictEqual(w.rail.end,1);
      for(let k=0;k<20;k++)step();
      assert(w.rail.iron>=4 && w.gems===4+w.rail.iron);
      check('Île · 48 destinations, transport manuel, chantier sauvegardé et livraisons',true);
      w.rail.iron=200;
      for(let z=2;z<8;z++){
        assert(w.dig(z)&&w.layTrack());
        step();step();step();
      }
      assert(w.rail.end===7&&!w.rail.loop);
      const stops=new Set();
      for(let k=0;k<14;k++){step();stops.add(w.rail.station);}
      assert.strictEqual(stops.size,8);
      assert(w.layTrack()&&!w.layTrack());
      step();step();step();
      assert(w.rail.loop&&!w.layTrack()&&w.rail.end===7);
      assert(w.dig(7)&&w.dig(7)&&!w.dig(7));
      assert(w.plots.every(p=>!p));
      check('Train · aller-retour complet, mines plafonnées et terrains préservés',true);
      const a=new mind.constructor();
      for(let t=1;t<=10;t++){
        const action=t%2?'walk':t<=4?'gather':'study';
        const job=a.predict([{action,site:0,drive:.7}],[1,.1,.1,0,0,1]);
        a.finish({...job,turn:t},{energy:1},t<=4?-.1:.5,false);
        if(t===4)assert(a.strategyBias(['walk','study'])>a.strategyBias(['walk','gather']));
      }
      assert.strictEqual(a.review.tries,3);
      assert.strictEqual(a.review.wins,3);
      assert.deepStrictEqual(new mind.constructor(JSON.parse(JSON.stringify(a))),a);
      check('Autoévaluation · objectif après deux échecs et bilan de trois alternatives',true);
    }
    {
      const sim=new NeuroCoreEngine(),w=sim.island;
      w.auto=false;sim.companion.enabled=true;
      const step=()=>{sim.gremlin.energy=sim.companion.energy=1;sim.gremlin.hunger=w.novaHunger=0;w.step(sim.gremlin,sim.companion);};
      assert(w.dig(1));
      for(let t=0;t<12;t++)step();
      assert.strictEqual(w.rail.stock[1],4);
      step();
      assert.strictEqual(w.rail.bags.filter(Boolean).length,1);
      step();
      assert.strictEqual(w.rail.build,3);
      assert.strictEqual(w.rail.iron,0);
      step();step();step();
      assert.strictEqual(w.rail.end,1);
      for(let k=0;k<40;k++)step();
      assert(w.rail.end>1);
      for(let k=0;k<120;k++)step();
      assert(w.rail.loop && w.rail.end===7 && !w.rail.build);
      check('Rail automatique · collecte unique, coût, trois tours et boucle au-delà de la mine',true);
      const far=new NeuroCoreEngine();
      far.island.dig(7);
      for(let t=0;t<150;t++)far.island.step(far.gremlin,far.companion);
      assert.strictEqual(far.island.rail.end,7);
      check('Rail automatique · Aurore reliée sans intervention en solo',true);
    }
    {
      const sim=new NeuroCoreEngine(),w=sim.island,g=sim.gremlin,c=sim.companion;
      c.enabled=true;w.auto=false;
      const r=w.rail;
      r.end=4;r.station=0;r.stock[2]=5;
      assert(!w.reserveTrain(0,0)&&!w.reserveTrain(0,5));
      assert(w.reserveTrain(0,3)&&w.reserveTrain(1,2));
      assert(!w.sendTo(1,15));
      const step=()=>w.step(g,c);
      step();
      assert.deepStrictEqual(w.zones,[1,1]);
      assert(!w.cancelTrain(0));
      const copy=new NeuroCoreEngine();copy.importBrain(sim.exportBrain());
      assert.deepStrictEqual(copy.island.rail,r);
      step();copy.island.step(copy.gremlin,copy.companion);
      assert.deepStrictEqual(copy.island.rail,r);
      assert(!r.tickets[1]&&r.tickets[0].onboard&&r.cargo===5);
      step();
      assert.deepStrictEqual(w.zones,[3,2]);
      assert(!r.tickets.some(Boolean));
      assert(w.reserveTrain(0,0)&&w.cancelTrain(0)&&w.reserveTrain(0,0));
      step();
      assert(!r.tickets[0].onboard&&r.station===4&&w.zones[0]===3);
      for(let t=0;t<4;t++)step();
      assert(w.zones[0]===0&&r.iron===5&&r.cargo===0);
      check('Train · deux voyageurs, descente distincte, sauvegarde, retour et fret',true);
      for(let a=0;a<8;a++)for(let b=0;b<8;b++){
        if(a===b)continue;
        r.end=7;r.station=4;r.dir=-1;w.zones[0]=a;w.pos[0]=6*a;
        assert(w.reserveTrain(0,b));
        for(let t=0;t<21 && r.tickets[0];t++)step();
        assert(!r.tickets[0]&&w.zones[0]===b&&w.pos[0]===6*b);
      }
      check('Train · 56 trajets entre les huit gares dans les deux sens',true);
    }
    {
      const e=new NeuroCoreEngine(),w=e.island;
      w.auto=false;w.rail.end=3;w.zones[0]=7;w.pos[0]=42;
      assert(!w.reserveTrain(0,2,4)&&!w.reserveTrain(0,2,2));
      assert(w.reserveTrain(0,2,1)&&!w.boarding(0));
      assert(w.cancelTrain(0)&&w.zones[0]===7);
      assert(w.reserveTrain(0,2,1));
      const copy=new NeuroCoreEngine();copy.importBrain(e.exportBrain());
      for(const sim of [e,copy]){
        const island=sim.island;
        island.step(sim.gremlin,sim.companion);
        assert(island.zones[0]===1&&island.boarding(0));
        island.step(sim.gremlin,sim.companion);
        assert(island.zones[0]===2&&!island.rail.tickets[0]);
      }
      check('Gare · accès à pied, billet sauvegardé, annulation et descente',true);
    }
    {
      const sim=new NeuroCoreEngine(),w=sim.island,g=sim.gremlin,c=sim.companion;
      w.rail.end=3;w.rail.station=1;w.rail.dir=-1;w.rail.mines[3]=1;c.enabled=true;
      const intent={action:'walk'},options=[{action:'walk',drive:.4}];
      assert(w.trainChoice(0,.1,.95,intent,options));
      assert(!w.trainChoice(0,.7,.95,intent,options));
      assert(!w.trainChoice(0,.1,.3,intent,options));
      assert(!w.trainChoice(0,.1,.95,intent,[{action:'study',drive:2}]));
      const frozen=JSON.stringify(w);
      w.decisions(g,c);w.targets(g,c);
      assert.strictEqual(JSON.stringify(w),frozen);
      check('Train · renoncement selon la faim, la fatigue et les priorités, aperçu neutre',true);
      for(let t=0;t<300;t++)w.step(g,c);
      assert(w.rail.visits.every(row=>row.some(Boolean)));
      assert(w.rail.journeys.every(j=>j&&j.reason));
      const restored=new NeuroCoreEngine();restored.importBrain(sim.exportBrain());
      assert.deepStrictEqual(restored.island.rail,w.rail);
      check('Train · deux compagnons autonomes sans réservation humaine et mémoire des trajets',true);
    }
    const episode=(action,reward,k)=>({action,reward,x:[1,0,0,0,0,0],trace:[[k,1]]});
    mind.memory=[episode('study',.9,0),episode('study',-.8,0),episode('walk',.7,12),
      episode('eat',.6,2),episode('build',.5,3),episode('computer',.01,4)];
    const sleep=mind.predict([{action:'sleep',drive:1,site:0}],[1,0,1,1,0,0]);
    mind.finish(sleep,{energy:.3},0,true);
    assert.strictEqual(mind.sleepUpdates,3);
    assert.strictEqual(mind.lastSleep.action,'study');
    assert(mind.lastSleep.after<mind.lastSleep.before);
    assert(mind.contextWeights[4][0]<0 && mind.contextWeights[4][12]===0);
    assert(mind.contextWeights[0][12]>0 && mind.contextWeights[6][3]===0);
    assert.strictEqual(nova.learnedLinks,0);
    check('Sommeil · priorité aux erreurs, contexte actif et séparation des compagnons',true);
    mind.finish(sleep,{energy:.4},.3,false);
    assert.strictEqual(mind.sleepUpdates,3);
    const copy=new mind.constructor(JSON.parse(JSON.stringify(mind)));
    assert.deepStrictEqual(copy,mind);
    const legacy=new mind.constructor({memory:[{action:'study',reward:.9},episode('walk',1,99)]});
    legacy.replaySleep();
    assert.strictEqual(legacy.learnedLinks,0);
    check('Sommeil · restauration, anciennes traces et absence de double correction',true);
    const trial=new mind.constructor();
    const x=[1,.33,.5,0,0,0],tasks=[{action:'study',site:0,drive:.55},{action:'walk',site:1,drive:.55}];
    const job=trial.predict(tasks,x);
    const baseline=job.action;
    trial.memory.push({...episode(baseline,-1,0),trace:job.activity.flatMap((v,k)=>v?[[k,v]]:[])});
    trial.replaySleep();
    trial.memory=[];
    assert.notStrictEqual(trial.predict(tasks,x).action,baseline);
    check('Sommeil · effet des seules connexions révisées sur un choix LIF à égalité',true);
  }
  console.log('  RÉSULTAT GLOBAL : ' + (allPassed ? 'TOUS LES BENCHMARKS RÉUSSIS (' + checksRun + '/' + checksRun + ')' : 'CERTAINS TESTS ONT ÉCHOUÉ'));
  console.log('====================================================================');
  process.exit(allPassed ? 0 : 1);
}).catch((e) => {
  console.error('TEST 7 — erreur :', e);
  process.exit(1);
});
