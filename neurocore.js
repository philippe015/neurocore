/**
 * NeuroCore — Moteur réel de réseau de neurones impulsionnels (SNN) auto-apprenant
 * Zéro rétropropagation · Zéro dépendance externe · Node.js & Navigateur hors ligne
 *
 * Mécanismes biologiques implémentés :
 *  - Neurones impulsionnels à fuite (LIF adaptatif), période réfractaire absolue & relative
 *  - Plasticité intrinsèque homéostatique (seuil adaptatif theta)
 *  - Loi de Dale stricte (populations excitatrices E et inhibitrices I, inhibition latérale WTA)
 *  - STDP par paires (traces exponentielles pré/post, A+, A-, tau+, tau-, poids bornés)
 *  - Mise à l'échelle synaptique hétérosynaptique (normalisation des poids entrants excitateurs)
 *  - Plasticité à court terme STP (Tsodyks-Markram simplifié : facilitation u & dépression x)
 *  - R-STDP modulée par dopamine / surprise (traces d'éligibilité à décroissance lente)
 *  - Plasticité structurelle réelle (élagage des synapses faibles + bourgeonnement de nouvelles synapses)
 *  - Délais de conduction axonale (tampon circulaire 1..maxDelay ticks)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NeuroCore = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = '1.1.0';

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  /* =========================================================================
   * 1. Générateur pseudo-aléatoire déterministe sérialisable (Mulberry32)
   * ========================================================================= */
  class SeededRNG {
    constructor(seed) {
      this.state = (seed === undefined ? 1337 : (seed >>> 0)) || 1;
    }
    next() {
      let t = (this.state += 0x6D2B79F5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    range(lo, hi) {
      return lo + (hi - lo) * this.next();
    }
    int(lo, hi) {
      return lo + Math.floor(this.next() * (hi - lo + 1));
    }
    gaussian() {
      const u1 = Math.max(1e-12, this.next());
      const u2 = this.next();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    }
    toJSON() {
      return { state: this.state >>> 0 };
    }
    static fromJSON(data) {
      const r = new SeededRNG(1);
      r.state = (data && data.state !== undefined) ? (data.state >>> 0) : 1337;
      return r;
    }
  }

  /* =========================================================================
   * 2. Moteur SNN biologique unifié (SpikingNetwork)
   * ========================================================================= */
  class SpikingNetwork {
    constructor(config) {
      const cfg = config || {};
      this.rng = cfg.rng instanceof SeededRNG ? cfg.rng : new SeededRNG(cfg.seed || 42);
      this.dt = cfg.dt || 1.0; // 1 tick = 1 ms biologique
      this.tickCount = 0;

      // Constantes membranaires & homéostatiques
      this.tauM = cfg.tauM || 8.0;
      this.leak = Math.exp(-this.dt / this.tauM);
      this.vBase = cfg.vBase !== undefined ? cfg.vBase : 1.0;
      this.vReset = cfg.vReset !== undefined ? cfg.vReset : 0.0;
      this.refracAbs = cfg.refracAbs !== undefined ? cfg.refracAbs : 2;

      this.thetaPlus = cfg.thetaPlus !== undefined ? cfg.thetaPlus : 0.08;
      this.tauTheta = cfg.tauTheta || 60.0;
      this.thetaDecay = Math.exp(-this.dt / this.tauTheta);
      this.thetaMax = cfg.thetaMax !== undefined ? cfg.thetaMax : 3.0;
      this.targetRate = cfg.targetRate !== undefined ? cfg.targetRate : 0.05; // spikes/tick

      // Constantes STDP & R-STDP
      this.aPlus = cfg.aPlus !== undefined ? cfg.aPlus : 0.035;
      this.aMinus = cfg.aMinus !== undefined ? cfg.aMinus : 0.028;
      this.tauPlus = cfg.tauPlus || 12.0;
      this.tauMinus = cfg.tauMinus || 16.0;
      this.preDecay = Math.exp(-this.dt / this.tauPlus);
      this.postDecay = Math.exp(-this.dt / this.tauMinus);
      this.wMax = cfg.wMax !== undefined ? cfg.wMax : 2.0;

      // R-STDP traces d'éligibilité
      this.tauElig = cfg.tauElig || 35.0;
      this.eligDecay = Math.exp(-this.dt / this.tauElig);
      this.eligMax = cfg.eligMax !== undefined ? cfg.eligMax : 5.0;
      this.lrMod = cfg.lrMod !== undefined ? cfg.lrMod : 0.18;
      this.dopamine = 0.0;
      this.dopamineDecay = cfg.dopamineDecay !== undefined ? cfg.dopamineDecay : 0.7;

      // STP (Tsodyks-Markram simplifié)
      this.useSTP = cfg.useSTP !== undefined ? cfg.useSTP : true;
      this.stpU0 = cfg.stpU0 !== undefined ? cfg.stpU0 : 0.25;
      this.stpTauD = cfg.stpTauD || 25.0;
      this.stpTauF = cfg.stpTauF || 15.0;

      // Délais axonaux (tampon circulaire)
      this.maxDelay = cfg.maxDelay || 8;
      this.ringSize = this.maxDelay + 2;

      // Plasticité structurelle
      this.maxSynapses = cfg.maxSynapses || 4000;
      this.pruneThreshold = cfg.pruneThreshold !== undefined ? cfg.pruneThreshold : 0.015;
      this.pruneMinAge = cfg.pruneMinAge !== undefined ? cfg.pruneMinAge : 60;
      this.sproutThreshold = cfg.sproutThreshold !== undefined ? cfg.sproutThreshold : 0.25;
      this.sproutWeight = cfg.sproutWeight !== undefined ? cfg.sproutWeight : 0.08;
      this.structuralInterval = cfg.structuralInterval || 50;

      // Populations & synapses
      this.neurons = [];
      this.synapses = [];
      this._outSyn = []; // liste d'indices de synapses sortantes par neurone
      this._inSyn = [];  // liste d'indices de synapses entrantes par neurone
      this._synMap = new Map(); // "pre:post:delay" -> synapse index
      this._delayBuffer = []; // [neuronIdx][ringSlot] = courant accumulé

      // Règles de projections plastiques autorisées pour le bourgeonnement structurel
      // [{ preGroup, postGroup, delayMin, delayMax, modulatory, wMax }]
      this.sproutRules = [];

      // Télémétrie & historique raster
      this.stats = {
        totalSpikes: 0,
        pruned: 0,
        sprouted: 0,
        dopamineSum: 0,
        dopamineEvents: 0
      };
      this.rasterWindow = cfg.rasterWindow || 120;
      this.rasterHistory = []; // [{ tick, spikes: [idx, ...] }]
      this.lastSpikes = [];
    }

    addNeuron(opts) {
      const o = opts || {};
      const id = this.neurons.length;
      const n = {
        id,
        type: o.type === 'I' ? 'I' : 'E', // Loi de Dale
        group: o.group || 'default',
        v: 0.0,
        vPeak: 0.0,
        theta: o.theta || 0.0,
        vBase: o.vBase !== undefined ? o.vBase : this.vBase,
        refrac: 0,
        xPre: 0.0,
        xPost: 0.0,
        avgRate: 0.0,
        lastSpikeTick: -9999,
        homeostatic: o.homeostatic !== undefined ? o.homeostatic : (o.type !== 'I')
      };
      this.neurons.push(n);
      this._outSyn.push([]);
      this._inSyn.push([]);
      this._delayBuffer.push(new Float64Array(this.ringSize));
      return id;
    }

    addSynapse(pre, post, opts) {
      const o = opts || {};
      const delay = clamp(Math.round(o.delay || 1), 1, this.maxDelay);
      const key = pre + ':' + post + ':' + delay;
      if (this._synMap.has(key)) {
        return this._synMap.get(key);
      }
      const syn = {
        pre,
        post,
        w: clamp(o.w !== undefined ? o.w : 0.2, 0, o.wMax !== undefined ? o.wMax : this.wMax),
        wMax: o.wMax !== undefined ? o.wMax : this.wMax,
        delay,
        plastic: o.plastic !== undefined ? o.plastic : true,
        modulatory: o.modulatory !== undefined ? o.modulatory : false,
        u: this.stpU0,
        x: 1.0,
        e: 0.0,
        activity: 0.0,
        age: 0,
        alive: true
      };
      const idx = this.synapses.length;
      this.synapses.push(syn);
      this._outSyn[pre].push(idx);
      this._inSyn[post].push(idx);
      this._synMap.set(key, idx);
      return idx;
    }

    hasSynapse(pre, post, delay) {
      if (delay !== undefined) {
        return this._synMap.has(pre + ':' + post + ':' + delay);
      }
      const outs = this._outSyn[pre];
      for (let i = 0; i < outs.length; i++) {
        const s = this.synapses[outs[i]];
        if (s && s.alive && s.post === post) return true;
      }
      return false;
    }

    resetActivity() {
      for (let i = 0; i < this.neurons.length; i++) {
        const n = this.neurons[i];
        n.v = 0.0;
        n.refrac = 0;
        n.xPre = 0.0;
        n.xPost = 0.0;
        this._delayBuffer[i].fill(0.0);
      }
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive) continue;
        s.u = this.stpU0;
        s.x = 1.0;
      }
    }

    clearEligibility() {
      for (let i = 0; i < this.synapses.length; i++) {
        if (this.synapses[i].alive) this.synapses[i].e = 0.0;
      }
    }

    /**
     * Exécute un tick biologique complet (dt = 1 ms)
     * @param {Float64Array|Array|Object|null} externalCurrents courants sensoriels externes
     * @param {Object} opts { learn: boolean, dopamine: number, structural: boolean }
     * @returns {number[]} indices des neurones ayant émis un potentiel d'action
     */
    step(externalCurrents, opts) {
      const o = opts || {};
      const learn = o.learn !== undefined ? o.learn : true;
      const runStructural = o.structural !== undefined ? o.structural : learn;

      if (o.dopamine !== undefined && o.dopamine !== 0) {
        this.dopamine = clamp(this.dopamine + o.dopamine, -3.0, 3.0);
        this.stats.dopamineSum += o.dopamine;
        this.stats.dopamineEvents++;
      }

      this.tickCount++;
      const slot = this.tickCount % this.ringSize;
      const N = this.neurons.length;
      const fired = [];

      // 1. Intégration membranaire, fuite, courant synaptique retardé et déclenchement
      for (let i = 0; i < N; i++) {
        const n = this.neurons[i];
        const synCurrent = this._delayBuffer[i][slot];
        this._delayBuffer[i][slot] = 0.0;

        // Décroissance des traces STDP
        n.xPre *= this.preDecay;
        n.xPost *= this.postDecay;

        // Décroissance du seuil homéostatique adaptatif
        if (n.homeostatic) {
          n.theta *= this.thetaDecay;
        }

        let ext = 0.0;
        if (externalCurrents) {
          ext = externalCurrents[i] || 0.0;
        }

        if (n.refrac > 0) {
          n.refrac--;
          n.v = this.vReset;
          n.avgRate = n.avgRate * 0.985;
          continue;
        }

        // Équation membranaire à fuite
        n.v = n.v * this.leak + synCurrent + ext;
        // Plancher hyperpolarisant physiologique
        if (n.v < -2.5) n.v = -2.5;
        n.vPeak = n.v;

        const thresh = n.vBase + n.theta;
        if (n.v >= thresh) {
          fired.push(i);
          n.v = this.vReset;
          n.refrac = this.refracAbs;
          n.xPre = Math.min(3.0, n.xPre + 1.0);
          n.xPost = Math.min(3.0, n.xPost + 1.0);
          n.lastSpikeTick = this.tickCount;
          n.avgRate = n.avgRate * 0.985 + 0.015;
          if (n.homeostatic) {
            n.theta = Math.min(this.thetaMax, n.theta + this.thetaPlus);
          }
        } else {
          n.avgRate = n.avgRate * 0.985;
          // Légère récupération homéostatique si le neurone reste silencieux
          if (n.homeostatic && n.avgRate < this.targetRate * 0.25 && n.theta > 0) {
            n.theta = Math.max(0, n.theta - 0.0005);
          }
        }
      }

      // 2. Récupération STP, vieillissement et modulation dopaminergique R-STDP
      const hasDopamine = learn && Math.abs(this.dopamine) > 1e-4;
      const stpRecD = this.dt / this.stpTauD;
      const stpRecF = this.dt / this.stpTauF;
      for (let sIdx = 0; sIdx < this.synapses.length; sIdx++) {
        const s = this.synapses[sIdx];
        if (!s.alive) continue;
        s.age++;
        s.activity *= 0.992;
        if (this.useSTP) {
          s.x += (1.0 - s.x) * stpRecD;
          s.u += (this.stpU0 - s.u) * stpRecF;
        }
        if (s.modulatory) {
          if (hasDopamine && Math.abs(s.e) > 1e-6) {
            s.w = clamp(s.w + this.lrMod * this.dopamine * s.e, 0.0, s.wMax);
          }
          s.e *= this.eligDecay;
        }
      }

      // 3. Propagation axonale avec délai + STP + STDP pré-synaptique (LTD)
      for (let f = 0; f < fired.length; f++) {
        const pre = fired[f];
        const preNeuron = this.neurons[pre];
        const sign = preNeuron.type === 'I' ? -1.0 : 1.0;
        const outs = this._outSyn[pre];

        for (let k = 0; k < outs.length; k++) {
          const s = this.synapses[outs[k]];
          if (!s || !s.alive) continue;

          // STP Tsodyks-Markram simplifié
          let effFactor = 1.0;
          if (this.useSTP) {
            s.u = clamp(s.u + this.stpU0 * (1.0 - s.u), 0.05, 0.95);
            const released = s.u * s.x;
            s.x = clamp(s.x - released, 0.05, 1.0);
            effFactor = released / this.stpU0;
          }

          const current = sign * s.w * effFactor;
          const arriveSlot = (this.tickCount + s.delay) % this.ringSize;
          this._delayBuffer[s.post][arriveSlot] += current;
          s.activity = Math.min(5.0, s.activity + 0.25);

          // STDP pré-synaptique : si post a déjà déchargé récemment -> LTD
          // (Pour R-STDP modulée, la trace d'éligibilité reste non-négative afin que
          //  dopamine < 0 déprime toujours les synapses causales au lieu de les renforcer)
          if (learn && s.plastic && preNeuron.type === 'E') {
            const postNeuron = this.neurons[s.post];
            if (postNeuron.xPost > 1e-4) {
              const dw = -this.aMinus * postNeuron.xPost;
              if (s.modulatory) {
                s.e = Math.max(0, s.e + dw * 0.25);
              } else {
                s.w = clamp(s.w + dw, 0.0, s.wMax);
              }
            }
          }
        }
      }

      // 4. STDP post-synaptique (LTP) : si pre a déchargé avant post -> LTP
      if (learn && fired.length > 0) {
        for (let f = 0; f < fired.length; f++) {
          const post = fired[f];
          const ins = this._inSyn[post];
          for (let k = 0; k < ins.length; k++) {
            const s = this.synapses[ins[k]];
            if (!s || !s.alive || !s.plastic) continue;
            const preNeuron = this.neurons[s.pre];
            if (preNeuron.type !== 'E') continue;

            // Vérifie la causalité temporelle en tenant compte du délai axonal
            const dtSpike = this.tickCount - preNeuron.lastSpikeTick;
            if (dtSpike >= 1 && dtSpike <= this.maxDelay + 12) {
              // Bonus causal maximal quand dtSpike est proche du délai axonal
              const causalDt = Math.max(0, Math.abs(dtSpike - s.delay));
              const causalTrace = Math.exp(-causalDt / this.tauPlus);
              const dw = this.aPlus * causalTrace;
              s.activity = Math.min(5.0, s.activity + 0.5);
              if (s.modulatory) {
                s.e = clamp(s.e + dw, -this.eligMax, this.eligMax);
              } else {
                s.w = clamp(s.w + dw, 0.0, s.wMax);
              }
            }
          }
        }
      }

      // Décroissance de la dopamine globale
      this.dopamine *= this.dopamineDecay;
      if (Math.abs(this.dopamine) < 1e-4) this.dopamine = 0.0;

      // 5. Plasticité structurelle périodique (élagage + bourgeonnement)
      if (runStructural && this.structuralInterval > 0 && (this.tickCount % this.structuralInterval === 0)) {
        this.runStructuralPlasticity();
      }

      // Télémétrie & raster
      this.stats.totalSpikes += fired.length;
      this.lastSpikes = fired;
      this.rasterHistory.push({ tick: this.tickCount, spikes: fired });
      if (this.rasterHistory.length > this.rasterWindow) {
        this.rasterHistory.shift();
      }

      return fired;
    }

    /**
     * Applique directement une récompense dopaminergique sur les traces d'éligibilité
     */
    applyDopamine(reward) {
      if (!reward) return;
      this.dopamine = clamp(this.dopamine + reward, -3.0, 3.0);
      this.stats.dopamineSum += reward;
      this.stats.dopamineEvents++;
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive || !s.modulatory) continue;
        if (Math.abs(s.e) > 1e-6) {
          s.w = clamp(s.w + this.lrMod * reward * s.e, 0.0, s.wMax);
        }
      }
    }

    /**
     * Mise à l'échelle synaptique hétérosynaptique (normalise la somme des poids entrants excitateurs)
     */
    normalizeIncomingWeights(postIdx, targetSum, onlyDown) {
      const ins = this._inSyn[postIdx];
      let sum = 0.0;
      const activeSyns = [];
      for (let i = 0; i < ins.length; i++) {
        const s = this.synapses[ins[i]];
        if (!s || !s.alive || !s.plastic) continue;
        if (this.neurons[s.pre].type !== 'E') continue;
        sum += s.w;
        activeSyns.push(s);
      }
      if (activeSyns.length === 0 || sum <= 1e-9) return;
      if (onlyDown && sum <= targetSum) return;
      const factor = targetSum / sum;
      for (let i = 0; i < activeSyns.length; i++) {
        activeSyns[i].w = clamp(activeSyns[i].w * factor, 0.0, activeSyns[i].wMax);
      }
    }

    /**
     * Mise à l'échelle hétérosynaptique L2 (homéostasie d'Oja : préserve la norme euclidienne)
     */
    normalizeIncomingWeightsL2(postIdx, targetNorm) {
      const ins = this._inSyn[postIdx];
      let sumSq = 0.0;
      const activeSyns = [];
      for (let i = 0; i < ins.length; i++) {
        const s = this.synapses[ins[i]];
        if (!s || !s.alive || !s.plastic) continue;
        if (this.neurons[s.pre].type !== 'E') continue;
        sumSq += s.w * s.w;
        activeSyns.push(s);
      }
      const norm = Math.sqrt(sumSq);
      if (activeSyns.length === 0 || norm <= 1e-9) return;
      const factor = targetNorm / norm;
      for (let i = 0; i < activeSyns.length; i++) {
        activeSyns[i].w = clamp(activeSyns[i].w * factor, 0.0, activeSyns[i].wMax);
      }
    }

    /**
     * Plasticité structurelle : élagage des synapses faibles inutilisées + bourgeonnement
     */
    runStructuralPlasticity() {
      let aliveCount = 0;
      // 1. Élagage (Pruning)
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive) continue;
        if (s.plastic && s.age >= this.pruneMinAge && s.w < this.pruneThreshold && s.activity < 0.08) {
          s.alive = false;
          this._synMap.delete(s.pre + ':' + s.post + ':' + s.delay);
          this.stats.pruned++;
        } else {
          aliveCount++;
        }
      }

      // Compactage occasionnel des listes d'adjacence si beaucoup d'élagages
      if (this.stats.pruned > 0 && (this.tickCount % (this.structuralInterval * 5) === 0)) {
        this._compactAdjacency();
      }

      // 2. Bourgeonnement (Sprouting) entre neurones co-actifs non liés selon les règles
      if (this.sproutRules.length === 0 || aliveCount >= this.maxSynapses) return;

      const maxNewPerCycle = 6;
      let created = 0;
      for (let r = 0; r < this.sproutRules.length && created < maxNewPerCycle; r++) {
        const rule = this.sproutRules[r];
        const preCands = [];
        const postCands = [];
        for (let i = 0; i < this.neurons.length; i++) {
          const n = this.neurons[i];
          if (n.group === rule.preGroup && (n.xPre >= this.sproutThreshold || n.avgRate >= 0.02)) {
            preCands.push(i);
          }
          if (n.group === rule.postGroup && (n.xPost >= this.sproutThreshold || n.avgRate >= 0.02)) {
            postCands.push(i);
          }
        }
        if (preCands.length === 0 || postCands.length === 0) continue;

        const attempts = Math.min(12, preCands.length * postCands.length);
        for (let a = 0; a < attempts && created < maxNewPerCycle && aliveCount < this.maxSynapses; a++) {
          const pre = preCands[this.rng.int(0, preCands.length - 1)];
          const post = postCands[this.rng.int(0, postCands.length - 1)];
          if (pre === post) continue;
          const delay = this.rng.int(rule.delayMin || 1, rule.delayMax || 3);
          if (!this._synMap.has(pre + ':' + post + ':' + delay)) {
            this.addSynapse(pre, post, {
              w: this.sproutWeight,
              delay,
              plastic: true,
              modulatory: !!rule.modulatory,
              wMax: rule.wMax !== undefined ? rule.wMax : this.wMax
            });
            this.stats.sprouted++;
            aliveCount++;
            created++;
          }
        }
      }
    }

    _compactAdjacency() {
      for (let i = 0; i < this.neurons.length; i++) {
        this._outSyn[i] = this._outSyn[i].filter(idx => this.synapses[idx] && this.synapses[idx].alive);
        this._inSyn[i] = this._inSyn[i].filter(idx => this.synapses[idx] && this.synapses[idx].alive);
      }
    }

    getAliveSynapses() {
      const out = [];
      for (let i = 0; i < this.synapses.length; i++) {
        if (this.synapses[i].alive) out.push(this.synapses[i]);
      }
      return out;
    }

    getTelemetry() {
      const N = this.neurons.length;
      let rateSum = 0;
      let activeNeurons = 0;
      for (let i = 0; i < N; i++) {
        rateSum += this.neurons[i].avgRate;
        if (this.neurons[i].avgRate > 0.002) activeNeurons++;
      }
      let aliveSyn = 0;
      let weightSum = 0;
      for (let i = 0; i < this.synapses.length; i++) {
        if (this.synapses[i].alive) {
          aliveSyn++;
          weightSum += this.synapses[i].w;
        }
      }
      // 1 tick = 1 ms => avgRate (spikes/tick) * 1000 = Hz
      const meanHz = N > 0 ? (rateSum / N) * 1000 : 0;
      return {
        ticks: this.tickCount,
        neurons: N,
        activeNeurons,
        synapsesAlive: aliveSyn,
        synapsesPruned: this.stats.pruned,
        synapsesSprouted: this.stats.sprouted,
        meanWeight: aliveSyn > 0 ? weightSum / aliveSyn : 0,
        firingRateHz: meanHz,
        dopamine: this.dopamine,
        totalSpikes: this.stats.totalSpikes
      };
    }

    getWeightHistogram(bins) {
      const numBins = bins || 10;
      const counts = new Array(numBins).fill(0);
      let maxW = this.wMax;
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive || !s.plastic) continue;
        if (s.wMax > maxW) maxW = s.wMax;
      }
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive || !s.plastic) continue;
        const b = Math.min(numBins - 1, Math.floor((s.w / (maxW + 1e-9)) * numBins));
        counts[b]++;
      }
      return { bins: counts, maxW };
    }

    toJSON() {
      const aliveSyns = [];
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive) continue;
        aliveSyns.push([
          s.pre, s.post, s.w, s.wMax, s.delay,
          s.plastic ? 1 : 0, s.modulatory ? 1 : 0,
          s.u, s.x, s.e, s.activity, s.age
        ]);
      }
      return {
        rng: this.rng.toJSON(),
        config: {
          dt: this.dt, tauM: this.tauM, vBase: this.vBase, vReset: this.vReset,
          refracAbs: this.refracAbs, thetaPlus: this.thetaPlus, tauTheta: this.tauTheta,
          thetaMax: this.thetaMax, targetRate: this.targetRate,
          aPlus: this.aPlus, aMinus: this.aMinus, tauPlus: this.tauPlus, tauMinus: this.tauMinus,
          wMax: this.wMax, tauElig: this.tauElig, eligMax: this.eligMax, lrMod: this.lrMod,
          dopamineDecay: this.dopamineDecay, useSTP: this.useSTP, stpU0: this.stpU0,
          stpTauD: this.stpTauD, stpTauF: this.stpTauF, maxDelay: this.maxDelay,
          maxSynapses: this.maxSynapses, pruneThreshold: this.pruneThreshold,
          pruneMinAge: this.pruneMinAge, sproutThreshold: this.sproutThreshold,
          sproutWeight: this.sproutWeight, structuralInterval: this.structuralInterval,
          rasterWindow: this.rasterWindow
        },
        tickCount: this.tickCount,
        dopamine: this.dopamine,
        stats: { ...this.stats },
        sproutRules: this.sproutRules.map(r => ({ ...r })),
        neurons: this.neurons.map(n => ({ ...n })),
        delayBuffer: this._delayBuffer.map(arr => Array.from(arr)),
        synapses: aliveSyns
      };
    }

    static fromJSON(data) {
      const net = new SpikingNetwork({
        ...(data.config || {}),
        rng: SeededRNG.fromJSON(data.rng)
      });
      net.tickCount = data.tickCount || 0;
      net.dopamine = data.dopamine || 0;
      net.stats = { ...(data.stats || { totalSpikes: 0, pruned: 0, sprouted: 0, dopamineSum: 0, dopamineEvents: 0 }) };
      net.sproutRules = (data.sproutRules || []).map(r => ({ ...r }));
      for (let i = 0; i < data.neurons.length; i++) {
        const n = data.neurons[i];
        net.addNeuron({ type: n.type, group: n.group, vBase: n.vBase, theta: n.theta, homeostatic: n.homeostatic });
        Object.assign(net.neurons[i], n);
        if (data.delayBuffer && data.delayBuffer[i]) {
          net._delayBuffer[i] = Float64Array.from(data.delayBuffer[i]);
        }
      }
      for (let i = 0; i < data.synapses.length; i++) {
        const a = data.synapses[i];
        const idx = net.addSynapse(a[0], a[1], {
          w: a[2], wMax: a[3], delay: a[4],
          plastic: !!a[5], modulatory: !!a[6]
        });
        const s = net.synapses[idx];
        s.u = a[7]; s.x = a[8]; s.e = a[9]; s.activity = a[10]; s.age = a[11];
      }
      return net;
    }
  }

  /* =========================================================================
   * 3. Module 1 : SequenceLearner (Texte & Mémoire temporelle par STDP)
   * ========================================================================= */
  class SequenceLearner {
    constructor(opts) {
      const o = opts || {};
      this.maxVocab = o.maxVocab || 240;
      this.stepTicks = o.stepTicks || 5; // 5 ticks entre deux tokens consécutifs
      this.net = new SpikingNetwork({
        seed: o.seed || 101,
        tauM: 4.5,
        vBase: 1.55,
        refracAbs: 2,
        thetaPlus: 0.02,
        tauTheta: 30.0,
        aPlus: 0.16,
        aMinus: 0.02,
        tauPlus: 4.0,
        tauMinus: 6.0,
        wMax: 0.75,
        maxDelay: 10,
        maxSynapses: 5000,
        pruneThreshold: 0.02,
        pruneMinAge: 80,
        sproutThreshold: 0.2,
        sproutWeight: 0.05,
        structuralInterval: 100
      });

      this.tokenToId = new Map();
      this.idToToken = [];
      this.inhibId = this.net.addNeuron({ type: 'I', group: 'inhib', vBase: 0.8, homeostatic: false });
      this.net.sproutRules.push({
        preGroup: 'token',
        postGroup: 'token',
        delayMin: this.stepTicks,
        delayMax: this.stepTicks,
        modulatory: false,
        wMax: 2.2
      });

      this.tokensSeen = 0;
      this.lastSurprise = 0.0;
      this.avgSurprise = 0.5;
      this.history = []; // derniers scores de surprise
    }

    static tokenize(text) {
      if (!text || typeof text !== 'string') return [];
      const matches = text.toLowerCase().match(/[a-zà-öø-ÿ0-9'’-]+|[.,!?;:]/g);
      return matches ? matches.filter(t => t.length > 0) : [];
    }

    _ensureToken(token) {
      if (this.tokenToId.has(token)) return this.tokenToId.get(token);
      if (this.idToToken.length >= this.maxVocab) return -1;
      const nid = this.net.addNeuron({ type: 'E', group: 'token', vBase: 1.55, homeostatic: true });
      this.tokenToId.set(token, nid);
      this.idToToken.push({ token, nid });
      // Inhibition latérale biologique E -> I -> E (Loi de Dale)
      this.net.addSynapse(nid, this.inhibId, { w: 0.45, delay: 1, plastic: false });
      this.net.addSynapse(this.inhibId, nid, { w: 0.35, delay: 1, plastic: false });
      return nid;
    }

    _ensureTransitionSynapses(preId, postId, delay) {
      if (preId < 0 || postId < 0 || preId === postId) return;
      if (!this.net.hasSynapse(preId, postId, delay)) {
        const cap = delay > this.stepTicks ? 0.45 : 0.75;
        this.net.addSynapse(preId, postId, {
          w: 0.08,
          delay,
          plastic: true,
          modulatory: false,
          wMax: cap
        });
        this.net.stats.sprouted++;
      }
    }

    /**
     * Prédit le prochain token strictement à partir des décharges & dépolarisations
     * post-synaptiques évoquées dans SpikingNetwork
     */
    predictNext(contextTextOrTokens, topK) {
      const k = topK || 5;
      const tokens = Array.isArray(contextTextOrTokens)
        ? contextTextOrTokens
        : SequenceLearner.tokenize(contextTextOrTokens);
      if (tokens.length === 0 || this.idToToken.length === 0) return [];

      // Utilise les 2 derniers tokens connus comme contexte temporel
      const ctx = tokens.slice(-2);
      this.net.resetActivity();

      // Présente le contexte sans plasticité (détection de coïncidence sous-seuil 1-pas + 2-pas)
      for (let c = 0; c < ctx.length; c++) {
        const nid = this.tokenToId.get(ctx[c]);
        for (let t = 0; t < this.stepTicks; t++) {
          const ext = new Float64Array(this.net.neurons.length);
          if (nid !== undefined && t === 0) {
            ext[nid] = 2.4;
          }
          this.net.step(ext, { learn: false, structural: false });
        }
      }

      // Fenêtre d'observation post-synaptique immédiate (arrivée synchrone des délais 1-pas et 2-pas)
      const spikeCounts = new Float64Array(this.net.neurons.length);
      const peakV = new Float64Array(this.net.neurons.length);
      const probeTicks = 3;
      for (let t = 0; t < probeTicks; t++) {
        const fired = this.net.step(null, { learn: false, structural: false });
        for (let f = 0; f < fired.length; f++) {
          spikeCounts[fired[f]] += 1.0;
        }
        for (let i = 0; i < this.idToToken.length; i++) {
          const id = this.idToToken[i].nid;
          const vp = Math.max(this.net.neurons[id].v, this.net.neurons[id].vPeak);
          if (vp > peakV[id]) {
            peakV[id] = vp;
          }
        }
      }

      // Calcule le score purement issu des décharges + dépolarisation membranaire pré-reset
      const lastNid = this.tokenToId.get(ctx[ctx.length - 1]);
      const raw = [];
      let maxScore = -Infinity;
      for (let i = 0; i < this.idToToken.length; i++) {
        const entry = this.idToToken[i];
        if (entry.nid === lastNid) continue;
        const score = spikeCounts[entry.nid] * 0.8 + Math.max(0, peakV[entry.nid]) * 1.8;
        if (score > 0.01) {
          raw.push({
            token: entry.token,
            nid: entry.nid,
            spikes: spikeCounts[entry.nid],
            potential: peakV[entry.nid],
            score
          });
          if (score > maxScore) maxScore = score;
        }
      }

      if (raw.length === 0) return [];
      let sumExp = 0;
      const temp = 0.55;
      for (let i = 0; i < raw.length; i++) {
        raw[i]._e = Math.exp((raw[i].score - maxScore) / temp);
        sumExp += raw[i]._e;
      }
      raw.sort((a, b) => b.score - a.score);
      return raw.slice(0, k).map(r => ({
        token: r.token,
        probability: r._e / sumExp,
        spikes: r.spikes,
        potential: Number(r.potential.toFixed(3))
      }));
    }

    /**
     * Mesure la surprise moyenne (en [0, 1]) d'un texte avant/sans apprentissage
     */
    evaluate(textOrTokens) {
      const tokens = Array.isArray(textOrTokens)
        ? textOrTokens
        : SequenceLearner.tokenize(textOrTokens);
      if (tokens.length < 2) {
        return { top1: 0, top3: 0, meanSurprise: 1.0, total: 0 };
      }
      let top1Hits = 0;
      let top3Hits = 0;
      let surpriseSum = 0;
      let count = 0;

      for (let i = 0; i < tokens.length - 1; i++) {
        const ctx = i >= 1 ? [tokens[i - 1], tokens[i]] : [tokens[i]];
        const target = tokens[i + 1];
        const preds = this.predictNext(ctx, 5);
        count++;
        if (preds.length > 0 && preds[0].token === target) top1Hits++;
        if (preds.some((p, idx) => idx < 3 && p.token === target)) top3Hits++;
        const match = preds.find(p => p.token === target);
        const prob = match ? match.probability : 0.005;
        const surprisal = clamp(-Math.log2(prob) / 7.64, 0, 1); // normalisé sur [0,1]
        surpriseSum += surprisal;
      }

      return {
        top1: count > 0 ? top1Hits / count : 0,
        top3: count > 0 ? top3Hits / count : 0,
        meanSurprise: count > 0 ? surpriseSum / count : 1.0,
        total: count
      };
    }

    /**
     * Apprentissage continu en ligne par STDP + délais axonaux + bourgeonnement structurel
     */
    learnSequence(textOrTokens, opts) {
      const o = opts || {};
      const epochs = o.epochs || 1;
      const tokens = Array.isArray(textOrTokens)
        ? textOrTokens
        : SequenceLearner.tokenize(textOrTokens);
      if (tokens.length === 0) return { tokensProcessed: 0, meanSurprise: this.lastSurprise };

      let surpriseSum = 0;
      let surpriseCount = 0;

      for (let ep = 0; ep < epochs; ep++) {
        this.net.resetActivity();
        let prevId = -1;
        let prev2Id = -1;

        for (let i = 0; i < tokens.length; i++) {
          const nid = this._ensureToken(tokens[i]);
          if (nid < 0) continue;

          // Sur la première époque, mesure la surprise réelle avant présentation
          if (ep === 0 && prevId >= 0) {
            const ctx = prev2Id >= 0 ? [tokens[i - 2], tokens[i - 1]] : [tokens[i - 1]];
            // Mesure rapide à partir du potentiel déjà évoqué dans le réseau
            const preV = Math.max(0, this.net.neurons[nid].v);
            let maxOtherV = 0.01;
            for (let j = 0; j < this.idToToken.length; j++) {
              const cid = this.idToToken[j].nid;
              if (cid !== prevId && this.net.neurons[cid].v > maxOtherV) {
                maxOtherV = this.net.neurons[cid].v;
              }
            }
            const relConf = clamp(preV / (maxOtherV + 0.35), 0, 1);
            const sScore = clamp(1.0 - relConf, 0, 1);
            surpriseSum += sScore;
            surpriseCount++;
            this.lastSurprise = sScore;
            this.avgSurprise = this.avgSurprise * 0.9 + sScore * 0.1;
            if (ctx.length > 0) {
              this.history.push(Number(sScore.toFixed(3)));
              if (this.history.length > 60) this.history.shift();
            }
          }

          // Bourgeonnement ciblé des voies temporelles (délai 1-pas et délai 2-pas)
          if (prevId >= 0 && prevId !== nid) {
            this._ensureTransitionSynapses(prevId, nid, this.stepTicks);
          }
          if (prev2Id >= 0 && prev2Id !== nid) {
            this._ensureTransitionSynapses(prev2Id, nid, Math.min(this.net.maxDelay, this.stepTicks * 2));
          }

          // Présente le token courant pendant stepTicks ticks -> STDP renforce prev -> nid
          for (let t = 0; t < this.stepTicks; t++) {
            const ext = new Float64Array(this.net.neurons.length);
            if (t === 0) {
              ext[nid] = 2.4;
            }
            this.net.step(ext, { learn: true, structural: true });
          }

          // Normalisation hétérosynaptique des poids entrants de nid
          this.net.normalizeIncomingWeights(nid, 3.2, true);

          prev2Id = prevId;
          prevId = nid;
          this.tokensSeen++;
        }
      }

      return {
        tokensProcessed: tokens.length * epochs,
        vocabSize: this.idToToken.length,
        meanSurprise: surpriseCount > 0 ? surpriseSum / surpriseCount : this.lastSurprise
      };
    }

    getTopTransitions(limit) {
      const lim = limit || 12;
      const idMap = new Map();
      for (let i = 0; i < this.idToToken.length; i++) {
        idMap.set(this.idToToken[i].nid, this.idToToken[i].token);
      }
      const list = [];
      for (let i = 0; i < this.net.synapses.length; i++) {
        const s = this.net.synapses[i];
        if (!s.alive || !s.plastic) continue;
        const from = idMap.get(s.pre);
        const to = idMap.get(s.post);
        if (!from || !to) continue;
        list.push({ from, to, weight: Number(s.w.toFixed(3)), delay: s.delay });
      }
      list.sort((a, b) => b.weight - a.weight);
      return list.slice(0, lim);
    }

    toJSON() {
      return {
        maxVocab: this.maxVocab,
        stepTicks: this.stepTicks,
        inhibId: this.inhibId,
        idToToken: this.idToToken.map(e => ({ ...e })),
        tokensSeen: this.tokensSeen,
        lastSurprise: this.lastSurprise,
        avgSurprise: this.avgSurprise,
        history: this.history.slice(),
        net: this.net.toJSON()
      };
    }

    static fromJSON(data) {
      const sl = new SequenceLearner({ maxVocab: data.maxVocab, stepTicks: data.stepTicks });
      sl.net = SpikingNetwork.fromJSON(data.net);
      sl.inhibId = data.inhibId;
      sl.idToToken = (data.idToToken || []).map(e => ({ ...e }));
      sl.tokenToId = new Map();
      for (let i = 0; i < sl.idToToken.length; i++) {
        sl.tokenToId.set(sl.idToToken[i].token, sl.idToToken[i].nid);
      }
      sl.tokensSeen = data.tokensSeen || 0;
      sl.lastSurprise = data.lastSurprise || 0;
      sl.avgSurprise = data.avgSurprise || 0.5;
      sl.history = (data.history || []).slice();
      return sl;
    }
  }

  /* =========================================================================
   * 4. Module 2 : PatternLearner (Motifs 2D 12x12, WTA + STDP + R-STDP)
   * ========================================================================= */
  class PatternLearner {
    constructor(opts) {
      const o = opts || {};
      this.size = 12;
      this.inputCount = this.size * this.size; // 144 neurones sensoriels
      this.numClusters = o.numClusters || 12;
      this.presentTicks = o.presentTicks || 24;
      this.targetSumW = o.targetSumW || 0.22;

      this.net = new SpikingNetwork({
        seed: o.seed || 202,
        tauM: 14.0,
        vBase: 1.65,
        refracAbs: 3,
        thetaPlus: 0.18,
        tauTheta: 900.0,
        thetaMax: 1.4,
        aPlus: 0.025,
        aMinus: 0.008,
        tauPlus: 10.0,
        tauMinus: 12.0,
        wMax: 0.25,
        tauElig: 40.0,
        lrMod: 0.28,
        maxDelay: 4,
        maxSynapses: 3200,
        pruneThreshold: 0.004,
        pruneMinAge: 400,
        structuralInterval: 200
      });

      this.inputIds = [];
      for (let i = 0; i < this.inputCount; i++) {
        this.inputIds.push(this.net.addNeuron({ type: 'E', group: 'sensory', vBase: 1.0, homeostatic: false }));
      }
      this.clusterIds = [];
      for (let c = 0; c < this.numClusters; c++) {
        this.clusterIds.push(this.net.addNeuron({ type: 'E', group: 'cluster', vBase: 1.65, homeostatic: true }));
      }
      // Interneurones inhibiteurs latéraux dédiés par cluster (Loi de Dale, sans auto-inhibition)
      this.inhibIds = [];
      for (let c = 0; c < this.numClusters; c++) {
        this.inhibIds.push(this.net.addNeuron({ type: 'I', group: 'inhib', vBase: 0.45, homeostatic: false }));
      }
      this.inhibId = this.inhibIds[0];

      // Connexions plastiques 144 -> K avec poids aléatoires normalisés + délais axonaux 1..2
      for (let c = 0; c < this.numClusters; c++) {
        const cid = this.clusterIds[c];
        for (let i = 0; i < this.inputCount; i++) {
          const w = this.net.rng.range(0.008, 0.018);
          const delay = 1;
          this.net.addSynapse(this.inputIds[i], cid, {
            w, delay, plastic: true, modulatory: false, wMax: 0.25
          });
        }
        this.net.normalizeIncomingWeightsL2(cid, this.targetSumW);
        // Inhibition latérale WTA stricte : cluster c -> inhib_c -> tous les autres clusters j != c
        this.net.addSynapse(cid, this.inhibIds[c], { w: 1.8, delay: 1, plastic: false });
        for (let j = 0; j < this.numClusters; j++) {
          if (j === c) continue;
          this.net.addSynapse(this.inhibIds[c], this.clusterIds[j], { w: 4.5, delay: 1, plastic: false });
        }
      }

      this.clusterLabels = new Array(this.numClusters).fill('');
      this.clusterWins = new Array(this.numClusters).fill(0);
      this.lastWinner = -1;
      this.lastGrid = null;
      this.patternsSeen = 0;
    }

    _runPresentation(grid, learn) {
      this.net.resetActivity();
      const N = this.net.neurons.length;
      const spikeCounts = new Int32Array(this.numClusters);

      for (let t = 0; t < this.presentTicks; t++) {
        const ext = new Float64Array(N);
        for (let i = 0; i < this.inputCount; i++) {
          const px = grid[i] || 0;
          if (px > 0.05) {
            // Codage par taux d'impulsions proportionnel à l'intensité du pixel
            ext[this.inputIds[i]] = px * 0.42 + (t === 0 ? (i % 3) * 0.04 : 0);
          }
        }
        const fired = this.net.step(ext, { learn, structural: false });
        for (let f = 0; f < fired.length; f++) {
          const nid = fired[f];
          const cIdx = nid - this.inputCount;
          if (cIdx >= 0 && cIdx < this.numClusters) {
            spikeCounts[cIdx]++;
          }
        }
      }

      let bestC = 0;
      let bestSpikes = -1;
      let totalSpikes = 0;
      for (let c = 0; c < this.numClusters; c++) {
        totalSpikes += spikeCounts[c];
        if (spikeCounts[c] > bestSpikes) {
          bestSpikes = spikeCounts[c];
          bestC = c;
        }
      }

      // Si aucun neurone n'a déchargé (motif très faible), utilise le potentiel de membrane maximal
      if (totalSpikes === 0) {
        let bestV = -Infinity;
        for (let c = 0; c < this.numClusters; c++) {
          const v = this.net.neurons[this.clusterIds[c]].v;
          if (v > bestV) {
            bestV = v;
            bestC = c;
          }
        }
      }

      return {
        clusterId: bestC,
        spikeCounts: Array.from(spikeCounts),
        totalSpikes,
        confidence: totalSpikes > 0 ? bestSpikes / totalSpikes : 0
      };
    }

    /**
     * Apprentissage non supervisé WTA + STDP + homéostasie + normalisation hétérosynaptique
     */
    trainPattern(grid) {
      const res = this._runPresentation(grid, true);
      const winNid = this.clusterIds[res.clusterId];

      // Dépression douce des entrées inactives vers le neurone gagnant (compétition spatiale)
      const ins = this.net._inSyn[winNid];
      for (let i = 0; i < ins.length; i++) {
        const s = this.net.synapses[ins[i]];
        if (!s || !s.alive || !s.plastic) continue;
        const px = grid[s.pre] || 0;
        if (px < 0.1) {
          s.w = Math.max(0.0005, s.w * 0.65);
        } else {
          s.w = Math.min(s.wMax, s.w + 0.04 * px);
          // Trace d'éligibilité pour renforcement R-STDP ultérieur (✓ / ✗)
          s.e = clamp(s.e + px * 0.6, 0, 3.0);
        }
      }
      for (let c = 0; c < this.numClusters; c++) {
        if (res.spikeCounts[c] > 0 || c === res.clusterId) {
          this.net.normalizeIncomingWeightsL2(this.clusterIds[c], this.targetSumW);
        }
      }

      this.clusterWins[res.clusterId]++;
      this.lastWinner = res.clusterId;
      this.lastGrid = Array.from(grid);
      this.patternsSeen++;

      return {
        ...res,
        label: this.clusterLabels[res.clusterId] || ('Cluster #' + (res.clusterId + 1))
      };
    }

    /**
     * Classification purement par comptage de potentiels d'action (sans modifier les poids)
     */
    classify(grid) {
      // Sauvegarde temporaire des seuils homéostatiques pour ne pas perturber l'état lors de l'inférence
      const savedThetas = this.clusterIds.map(id => this.net.neurons[id].theta);
      const res = this._runPresentation(grid, false);
      for (let c = 0; c < this.numClusters; c++) {
        this.net.neurons[this.clusterIds[c]].theta = savedThetas[c];
      }
      this.lastWinner = res.clusterId;
      this.lastGrid = Array.from(grid);
      return {
        ...res,
        label: this.clusterLabels[res.clusterId] || ('Cluster #' + (res.clusterId + 1))
      };
    }

    /**
     * Renforcement dopaminergique R-STDP (✓ = +1, ✗ = -1) sur le dernier motif classifié
     */
    reinforce(clusterId, reward) {
      const cid = clusterId !== undefined ? clusterId : this.lastWinner;
      if (cid < 0 || cid >= this.numClusters || !this.lastGrid) return false;
      const nid = this.clusterIds[cid];
      const ins = this.net._inSyn[nid];
      this.net.dopamine = clamp(this.net.dopamine + reward, -3.0, 3.0);
      this.net.stats.dopamineSum += reward;
      this.net.stats.dopamineEvents++;

      for (let i = 0; i < ins.length; i++) {
        const s = this.net.synapses[ins[i]];
        if (!s || !s.alive || !s.plastic) continue;
        const px = this.lastGrid[s.pre] || 0;
        if (reward > 0) {
          const delta = px > 0.1 ? (0.12 * reward * px) : (-0.05 * reward);
          s.w = clamp(s.w + delta, 0.002, s.wMax);
        } else {
          const delta = px > 0.1 ? (0.14 * reward * px) : 0;
          s.w = clamp(s.w + delta, 0.002, s.wMax);
        }
      }
      if (reward < 0) {
        // Élève le seuil homéostatique du neurone pénalisé pour laisser un autre cluster répondre
        this.net.neurons[nid].theta = Math.min(this.net.thetaMax, this.net.neurons[nid].theta + 0.35);
      }
      this.net.normalizeIncomingWeightsL2(nid, this.targetSumW);
      return true;
    }

    setClusterLabel(clusterId, label) {
      if (clusterId >= 0 && clusterId < this.numClusters) {
        this.clusterLabels[clusterId] = String(label || '').trim().slice(0, 32);
      }
    }

    getClusterReceptiveField(clusterId) {
      const field = new Array(this.inputCount).fill(0);
      if (clusterId < 0 || clusterId >= this.numClusters) return field;
      const nid = this.clusterIds[clusterId];
      const ins = this.net._inSyn[nid];
      let maxW = 1e-6;
      for (let i = 0; i < ins.length; i++) {
        const s = this.net.synapses[ins[i]];
        if (!s || !s.alive || !s.plastic) continue;
        field[s.pre] = s.w;
        if (s.w > maxW) maxW = s.w;
      }
      for (let i = 0; i < field.length; i++) {
        field[i] = field[i] / maxW;
      }
      return field;
    }

    toJSON() {
      return {
        size: this.size,
        inputCount: this.inputCount,
        numClusters: this.numClusters,
        presentTicks: this.presentTicks,
        targetSumW: this.targetSumW,
        inputIds: this.inputIds.slice(),
        clusterIds: this.clusterIds.slice(),
        inhibId: this.inhibId,
        clusterLabels: this.clusterLabels.slice(),
        clusterWins: this.clusterWins.slice(),
        lastWinner: this.lastWinner,
        patternsSeen: this.patternsSeen,
        net: this.net.toJSON()
      };
    }

    static fromJSON(data) {
      const pl = new PatternLearner({
        numClusters: data.numClusters,
        presentTicks: data.presentTicks,
        targetSumW: data.targetSumW
      });
      pl.net = SpikingNetwork.fromJSON(data.net);
      pl.inputIds = (data.inputIds || []).slice();
      pl.clusterIds = (data.clusterIds || []).slice();
      pl.inhibId = data.inhibId;
      pl.clusterLabels = (data.clusterLabels || []).slice();
      pl.clusterWins = (data.clusterWins || []).slice();
      pl.lastWinner = data.lastWinner !== undefined ? data.lastWinner : -1;
      pl.patternsSeen = data.patternsSeen || 0;
      return pl;
    }
  }

  /* =========================================================================
   * 5. Module 3 : AnomalyDetector (Codage populationnel gaussien + STDP)
   * ========================================================================= */
  class AnomalyDetector {
    constructor(opts) {
      const o = opts || {};
      this.numFields = o.numFields || 24;
      this.minVal = o.minVal !== undefined ? o.minVal : 0;
      this.maxVal = o.maxVal !== undefined ? o.maxVal : 100;
      this.stepTicks = o.stepTicks || 6;

      this.centers = [];
      const span = this.maxVal - this.minVal;
      for (let i = 0; i < this.numFields; i++) {
        this.centers.push(this.minVal + (span * i) / (this.numFields - 1));
      }
      this.sigma = (span / (this.numFields - 1)) * 1.35;

      this.net = new SpikingNetwork({
        seed: o.seed || 303,
        tauM: 7.0,
        vBase: 1.0,
        refracAbs: 2,
        thetaPlus: 0.03,
        tauTheta: 50.0,
        aPlus: 0.09,
        aMinus: 0.025,
        tauPlus: 7.0,
        tauMinus: 10.0,
        wMax: 1.8,
        maxDelay: 8,
        maxSynapses: 2500,
        pruneThreshold: 0.01,
        pruneMinAge: 150,
        structuralInterval: 120
      });

      this.sensoryIds = [];
      this.predIds = [];
      for (let i = 0; i < this.numFields; i++) {
        this.sensoryIds.push(this.net.addNeuron({ type: 'E', group: 'sensory', vBase: 1.0, homeostatic: false }));
      }
      for (let i = 0; i < this.numFields; i++) {
        this.predIds.push(this.net.addNeuron({ type: 'E', group: 'predictor', vBase: 0.95, homeostatic: true }));
      }
      // Neurone tonique de contexte (apprend la distribution de base des valeurs normales)
      this.tonicId = this.net.addNeuron({ type: 'E', group: 'tonic', vBase: 0.8, homeostatic: false });
      this.inhibId = this.net.addNeuron({ type: 'I', group: 'inhib', vBase: 1.2, homeostatic: false });

      // Synapses plastiques sensorielles(t-1) -> prédicteur(t) avec délai = stepTicks
      for (let i = 0; i < this.numFields; i++) {
        // Connexion tonique -> prédicteur (familiarité)
        this.net.addSynapse(this.tonicId, this.predIds[i], {
          w: 0.06, delay: 1, plastic: true, wMax: 1.6
        });
        // Connexions temporelles retardées sensory -> predictor
        for (let j = 0; j < this.numFields; j++) {
          if (Math.abs(i - j) <= 8) {
            this.net.addSynapse(this.sensoryIds[i], this.predIds[j], {
              w: 0.04, delay: this.stepTicks, plastic: true, wMax: 1.8
            });
          }
        }
        this.net.addSynapse(this.predIds[i], this.inhibId, { w: 0.18, delay: 1, plastic: false });
        this.net.addSynapse(this.inhibId, this.predIds[i], { w: 0.16, delay: 1, plastic: false });
      }

      this.net.sproutRules.push({
        preGroup: 'sensory',
        postGroup: 'predictor',
        delayMin: this.stepTicks,
        delayMax: this.stepTicks,
        modulatory: false,
        wMax: 1.8
      });

      this.samplesSeen = 0;
      this.surpriseMean = 0.35;
      this.surpriseVar = 0.02;
      this.thresholdK = o.thresholdK !== undefined ? o.thresholdK : 2.3;
      this.history = []; // [{ value, expected, surprise, threshold, isAnomaly }]
      this.lastPredSpikes = new Float64Array(this.numFields);
    }

    _encodeGaussian(value) {
      const act = new Float64Array(this.numFields);
      const outOfRange = value < this.minVal - this.sigma || value > this.maxVal + this.sigma;
      const clampedVal = clamp(value, this.minVal, this.maxVal);
      for (let i = 0; i < this.numFields; i++) {
        const d = (clampedVal - this.centers[i]) / this.sigma;
        act[i] = Math.exp(-0.5 * d * d);
      }
      return { act, outOfRange };
    }

    observe(value, opts) {
      const o = opts || {};
      const learn = o.learn !== undefined ? o.learn : true;
      const val = Number(value);
      if (!Number.isFinite(val)) return null;

      const { act, outOfRange } = this._encodeGaussian(val);

      // 1. Décodage de l'attente (valeur prédite par la population prédictrice)
      let expected = (this.minVal + this.maxVal) * 0.5;
      let predNorm = 0;
      let weightedSum = 0;
      for (let i = 0; i < this.numFields; i++) {
        const p = this.lastPredSpikes[i];
        predNorm += p * p;
        weightedSum += p * this.centers[i];
      }
      const predSum = this.lastPredSpikes.reduce((a, b) => a + b, 0);
      if (predSum > 1e-6) {
        expected = weightedSum / predSum;
      }

      // 2. Mesure la surprise réelle : discordance entre le motif sensoriel entrant
      //    et les décharges prédites par la population prédictrice
      let dot = 0;
      let actNorm = 0;
      for (let i = 0; i < this.numFields; i++) {
        dot += act[i] * this.lastPredSpikes[i];
        actNorm += act[i] * act[i];
      }
      const cosSim = (predNorm > 1e-9 && actNorm > 1e-9)
        ? dot / (Math.sqrt(predNorm) * Math.sqrt(actNorm))
        : 0.0;
      let surprise = clamp(1.0 - cosSim, 0, 1);
      if (outOfRange) {
        surprise = Math.max(surprise, 0.92);
      }

      // 3. Seuil adaptatif d'anomalie
      const std = Math.sqrt(Math.max(0.0025, this.surpriseVar));
      const adaptiveThreshold = clamp(this.surpriseMean + this.thresholdK * std, 0.38, 0.88);
      const isAnomaly = this.samplesSeen >= 10 && surprise > adaptiveThreshold;

      // Met à jour les statistiques de base (lentement, et sans corrompre la baseline sur grosse anomalie)
      if (!isAnomaly || this.samplesSeen < 10) {
        const alpha = this.samplesSeen < 15 ? 0.18 : 0.06;
        const diff = surprise - this.surpriseMean;
        this.surpriseMean += alpha * diff;
        this.surpriseVar = (1 - alpha) * (this.surpriseVar + alpha * diff * diff);
      }

      // 4. Présente la valeur actuelle au réseau SNN et fait apprendre par STDP
      //    (si grosse anomalie détectée, porte de nouveauté : apprend très peu pour préserver la baseline)
      const shouldLearn = learn && (!isAnomaly || this.samplesSeen < 10);
      const N = this.net.neurons.length;
      const nextPred = new Float64Array(this.numFields);

      for (let t = 0; t < this.stepTicks; t++) {
        const ext = new Float64Array(N);
        // Neurone tonique actif au début du cycle
        if (t < 2) ext[this.tonicId] = 1.4;
        for (let i = 0; i < this.numFields; i++) {
          if (act[i] > 0.15) {
            ext[this.sensoryIds[i]] = act[i] * 1.45;
            // En apprentissage, le signal sensoriel enseigne la cible aux prédicteurs
            if (shouldLearn && t >= 2 && t < 4) {
              ext[this.predIds[i]] = act[i] * 1.15;
            }
          }
        }
        const fired = this.net.step(ext, { learn: shouldLearn, structural: shouldLearn });
        // Enregistre les décharges prédictives évoquées en fin de cycle pour le pas suivant
        for (let f = 0; f < fired.length; f++) {
          const pIdx = fired[f] - this.numFields;
          if (pIdx >= 0 && pIdx < this.numFields) {
            nextPred[pIdx] += 1.0;
          }
        }
      }

      // Sonde rapide de la prédiction pour le pas t+1 (strictement via potentiels synaptiques)
      const probePred = new Float64Array(this.numFields);
      for (let i = 0; i < this.numFields; i++) {
        const pid = this.predIds[i];
        // Combine décharges évoquées et potentiel membranaire + poids toniques appris
        const vPos = Math.max(0, this.net.neurons[pid].v);
        probePred[i] = nextPred[i] + vPos * 0.8;
      }
      // Ajoute l'activation anticipée par les synapses toniques/retardées
      for (let sIdx = 0; sIdx < this.net.synapses.length; sIdx++) {
        const s = this.net.synapses[sIdx];
        if (!s.alive || !s.plastic) continue;
        const pIdx = s.post - this.numFields;
        if (pIdx < 0 || pIdx >= this.numFields) continue;
        if (s.pre === this.tonicId) {
          probePred[pIdx] += s.w * 0.9;
        } else if (s.pre < this.numFields && act[s.pre] > 0.2) {
          probePred[pIdx] += s.w * act[s.pre] * 1.1;
        }
      }
      this.lastPredSpikes = probePred;

      if (shouldLearn) {
        for (let i = 0; i < this.numFields; i++) {
          this.net.normalizeIncomingWeights(this.predIds[i], 3.5, true);
        }
      }

      this.samplesSeen++;
      const record = {
        index: this.samplesSeen,
        value: Number(val.toFixed(3)),
        expected: Number(expected.toFixed(3)),
        surprise: Number(surprise.toFixed(3)),
        threshold: Number(adaptiveThreshold.toFixed(3)),
        isAnomaly
      };
      this.history.push(record);
      if (this.history.length > 120) this.history.shift();
      return record;
    }

    toJSON() {
      return {
        numFields: this.numFields,
        minVal: this.minVal,
        maxVal: this.maxVal,
        stepTicks: this.stepTicks,
        centers: this.centers.slice(),
        sigma: this.sigma,
        sensoryIds: this.sensoryIds.slice(),
        predIds: this.predIds.slice(),
        tonicId: this.tonicId,
        inhibId: this.inhibId,
        samplesSeen: this.samplesSeen,
        surpriseMean: this.surpriseMean,
        surpriseVar: this.surpriseVar,
        thresholdK: this.thresholdK,
        history: this.history.slice(),
        lastPredSpikes: Array.from(this.lastPredSpikes),
        net: this.net.toJSON()
      };
    }

    static fromJSON(data) {
      const ad = new AnomalyDetector({
        numFields: data.numFields,
        minVal: data.minVal,
        maxVal: data.maxVal,
        stepTicks: data.stepTicks,
        thresholdK: data.thresholdK
      });
      ad.net = SpikingNetwork.fromJSON(data.net);
      ad.centers = (data.centers || []).slice();
      ad.sigma = data.sigma;
      ad.sensoryIds = (data.sensoryIds || []).slice();
      ad.predIds = (data.predIds || []).slice();
      ad.tonicId = data.tonicId;
      ad.inhibId = data.inhibId;
      ad.samplesSeen = data.samplesSeen || 0;
      ad.surpriseMean = data.surpriseMean !== undefined ? data.surpriseMean : 0.35;
      ad.surpriseVar = data.surpriseVar !== undefined ? data.surpriseVar : 0.02;
      ad.history = (data.history || []).slice();
      ad.lastPredSpikes = Float64Array.from(data.lastPredSpikes || new Array(ad.numFields).fill(0));
      return ad;
    }
  }

  /* =========================================================================
   * 6. Module 4 : AutonomousAgent (Arène fermée 7x7, R-STDP purement impulsionnel)
   *    Mouvement N/S/E/O piloté EXCLUSIVEMENT par les décharges de 4 populations
   *    motrices. Zéro pathfinding codé en dur.
   * ========================================================================= */
  class AutonomousAgent {
    constructor(opts) {
      const o = opts || {};
      this.gridSize = o.gridSize || 7;
      this.decisionTicks = o.decisionTicks || 10;
      this.motorPopSize = 4; // 4 neurones moteurs par direction (16 au total)
      this.dirs = [
        { name: 'N', dx: 0, dy: -1 },
        { name: 'S', dx: 0, dy: 1 },
        { name: 'E', dx: 1, dy: 0 },
        { name: 'O', dx: -1, dy: 0 }
      ];

      // Arène 7x7 : bordures + 4 obstacles intérieurs (toutes les autres cases accessibles)
      this.walls = new Set();
      for (let i = 0; i < this.gridSize; i++) {
        this.walls.add(i + ',0');
        this.walls.add(i + ',' + (this.gridSize - 1));
        this.walls.add('0,' + i);
        this.walls.add((this.gridSize - 1) + ',' + i);
      }
      // Obstacles intérieurs symétriques
      this.walls.add('2,2');
      this.walls.add('4,2');
      this.walls.add('2,4');
      this.walls.add('4,4');

      this.net = new SpikingNetwork({
        seed: o.seed || 404,
        tauM: 8.0,
        vBase: 1.0,
        refracAbs: 2,
        thetaPlus: 0.02,
        tauTheta: 40.0,
        aPlus: 0.14,
        aMinus: 0.01,
        tauPlus: 8.0,
        tauMinus: 8.0,
        wMax: 2.4,
        tauElig: 55.0,
        eligMax: 5.0,
        lrMod: 0.25,
        dopamineDecay: 0.45,
        stpTauD: 6.0,
        stpTauF: 6.0,
        maxDelay: 4,
        maxSynapses: 800,
        pruneThreshold: 0.01,
        pruneMinAge: 400,
        sproutThreshold: 0.2,
        sproutWeight: 0.12,
        structuralInterval: 200
      });

      // 12 récepteurs sensoriels :
      // 0..3 : direction relative de la cible (N, S, E, O)
      // 4..7 : proximité d'un mur adjacent (N, S, E, O)
      // 8..11 : voie libre adjacente (N, S, E, O)
      this.sensoryIds = [];
      for (let i = 0; i < 12; i++) {
        this.sensoryIds.push(this.net.addNeuron({ type: 'E', group: 'sensory', vBase: 1.0, homeostatic: false }));
      }

      // 4 populations motrices (N, S, E, O) x 4 neurones = 16 neurones moteurs
      this.motorPops = [[], [], [], []];
      for (let d = 0; d < 4; d++) {
        for (let m = 0; m < this.motorPopSize; m++) {
          const mid = this.net.addNeuron({ type: 'E', group: 'motor', vBase: 1.0, homeostatic: true });
          this.motorPops[d].push(mid);
        }
      }

      // 4 interneurones inhibiteurs latéraux dédiés (un par direction motrice, Loi de Dale)
      this.inhibIds = [];
      for (let d = 0; d < 4; d++) {
        this.inhibIds.push(this.net.addNeuron({ type: 'I', group: 'inhib', vBase: 0.85, homeostatic: false }));
      }
      this.inhibId = this.inhibIds[0];

      // Synapses plastiques R-STDP : tous les récepteurs sensoriels -> tous les neurones moteurs
      for (let d = 0; d < 4; d++) {
        for (let m = 0; m < this.motorPopSize; m++) {
          const mid = this.motorPops[d][m];
          for (let s = 0; s < this.sensoryIds.length; s++) {
            this.net.addSynapse(this.sensoryIds[s], mid, {
              w: this.net.rng.range(0.35, 0.50),
              delay: 1,
              plastic: true,
              modulatory: true,
              wMax: 2.2
            });
          }
          this.net.addSynapse(mid, this.inhibIds[d], { w: 0.75, delay: 1, plastic: false });
          for (let other = 0; other < 4; other++) {
            if (other === d) continue;
            for (let om = 0; om < this.motorPopSize; om++) {
              this.net.addSynapse(this.inhibIds[d], this.motorPops[other][om], { w: 0.65, delay: 1, plastic: false });
            }
          }
        }
      }

      // Les 12 récepteurs sensoriels sont déjà reliés aux 16 neurones moteurs ;
      // le bourgeonnement ne recrée une synapse que si elle a été élaguée.
      this.net.sproutRules.push({
        preGroup: 'sensory',
        postGroup: 'motor',
        delayMin: 1,
        delayMax: 1,
        modulatory: true,
        wMax: 2.4
      });

      this.agentPos = { x: 3, y: 3 };
      this.goalPos = { x: 1, y: 1 };
      this._spawnGoal();

      this.steps = 0;
      this.goalsReached = 0;
      this.wallHits = 0;
      this.lastAction = 'N';
      this.lastDopamine = 0;
      this.lastMotorSpikes = [0, 0, 0, 0];
      this.recentEvents = []; // fenêtre glissante { goal: 0|1, wall: 0|1 }
      this.learningCurve = []; // [{ step, goalRate, wallRate }]
    }

    _isWall(x, y) {
      return x < 0 || y < 0 || x >= this.gridSize || y >= this.gridSize || this.walls.has(x + ',' + y);
    }

    _spawnGoal() {
      const free = [];
      for (let y = 1; y < this.gridSize - 1; y++) {
        for (let x = 1; x < this.gridSize - 1; x++) {
          if (this._isWall(x, y)) continue;
          if (x === this.agentPos.x && y === this.agentPos.y) continue;
          free.push({ x, y });
        }
      }
      if (free.length > 0) {
        const pick = free[this.net.rng.int(0, free.length - 1)];
        this.goalPos = { x: pick.x, y: pick.y };
      }
    }

    _encodeSensory() {
      const currents = new Float64Array(12);
      const dx = this.goalPos.x - this.agentPos.x;
      const dy = this.goalPos.y - this.agentPos.y;
      const dist = Math.max(1, Math.abs(dx) + Math.abs(dy));

      // 0..3 : direction relative de la cible (N, S, E, O)
      if (dy < 0) currents[0] = 1.05 + 0.55 * (-dy / dist);
      if (dy > 0) currents[1] = 1.05 + 0.55 * (dy / dist);
      if (dx > 0) currents[2] = 1.05 + 0.55 * (dx / dist);
      if (dx < 0) currents[3] = 1.05 + 0.55 * (-dx / dist);

      // 4..7 : proximité de mur adjacent ; 8..11 : voie libre adjacente
      for (let d = 0; d < 4; d++) {
        const nx = this.agentPos.x + this.dirs[d].dx;
        const ny = this.agentPos.y + this.dirs[d].dy;
        if (this._isWall(nx, ny)) {
          currents[4 + d] = 1.35;
          currents[8 + d] = 0.0;
        } else {
          currents[4 + d] = 0.0;
          currents[8 + d] = 0.35;
        }
      }
      return currents;
    }

    /**
     * Exécute un pas en boucle fermée :
     * Capteurs -> Spikes -> Populations motrices -> Action -> Environnement -> Dopamine -> R-STDP
     */
    step(opts) {
      const o = opts || {};
      const learn = o.learn !== undefined ? o.learn : true;
      const manualDopamine = o.manualDopamine || 0;
      const sensory = this._encodeSensory();
      const N = this.net.neurons.length;
      const motorSpikes = [0, 0, 0, 0];

      // Légère décroissance du bruit d'exploration au fil de la maturation (jamais nul)
      const noiseAmp = Math.max(0.10, 0.36 * Math.exp(-this.steps / 700));

      for (let t = 0; t < this.decisionTicks; t++) {
        const ext = new Float64Array(N);
        for (let s = 0; s < 12; s++) {
          ext[this.sensoryIds[s]] = sensory[s];
        }
        // Bruit synaptique spontané sur les populations motrices (exploration biologique)
        for (let d = 0; d < 4; d++) {
          for (let m = 0; m < this.motorPopSize; m++) {
            ext[this.motorPops[d][m]] = this.net.rng.next() * noiseAmp;
          }
        }
        const fired = this.net.step(ext, { learn, structural: learn });
        for (let f = 0; f < fired.length; f++) {
          const nid = fired[f];
          if (nid >= 12 && nid < 12 + 4 * this.motorPopSize) {
            const dirIdx = Math.floor((nid - 12) / this.motorPopSize);
            motorSpikes[dirIdx]++;
          }
        }
      }

      // Sélection d'action STRICTEMENT par le nombre de décharges motrices
      let bestDir = 0;
      let bestCount = motorSpikes[0];
      const ties = [0];
      for (let d = 1; d < 4; d++) {
        if (motorSpikes[d] > bestCount) {
          bestCount = motorSpikes[d];
          bestDir = d;
          ties.length = 0;
          ties.push(d);
        } else if (motorSpikes[d] === bestCount) {
          ties.push(d);
        }
      }
      if (ties.length > 1) {
        bestDir = ties[this.net.rng.int(0, ties.length - 1)];
      }

      const dir = this.dirs[bestDir];
      const nx = this.agentPos.x + dir.dx;
      const ny = this.agentPos.y + dir.dy;

      const prevDist = Math.abs(this.goalPos.x - this.agentPos.x) + Math.abs(this.goalPos.y - this.agentPos.y);
      let dopamine = manualDopamine;
      let hitWall = 0;
      let reachedGoal = 0;

      if (this._isWall(nx, ny)) {
        hitWall = 1;
        this.wallHits++;
        dopamine += -1.0;
      } else {
        this.agentPos.x = nx;
        this.agentPos.y = ny;
        if (nx === this.goalPos.x && ny === this.goalPos.y) {
          reachedGoal = 1;
          this.goalsReached++;
          dopamine += 1.0;
          this._spawnGoal();
        } else {
          const newDist = Math.abs(this.goalPos.x - this.agentPos.x) + Math.abs(this.goalPos.y - this.agentPos.y);
          // Signal dopaminergique de gradient chimiotactique (RPE local)
          dopamine += newDist < prevDist ? 0.50 : -0.35;
        }
      }

      // Applique la dopamine R-STDP sur les traces d'éligibilité de la population motrice active
      // (assignation de crédit biologique via copie d'efférence motrice)
      if (learn && Math.abs(dopamine) > 1e-4) {
        const chosenSet = new Set(this.motorPops[bestDir]);
        this.net.dopamine = clamp(this.net.dopamine + dopamine, -3.0, 3.0);
        this.net.stats.dopamineSum += dopamine;
        this.net.stats.dopamineEvents++;
        for (let i = 0; i < this.net.synapses.length; i++) {
          const s = this.net.synapses[i];
          if (!s.alive || !s.modulatory) continue;
          if (!reachedGoal && !manualDopamine && !chosenSet.has(s.post)) continue;
          if (s.e > 1e-6) {
            s.w = clamp(s.w + this.net.lrMod * dopamine * s.e, 0.02, s.wMax);
          }
        }
        // Mise à l'échelle synaptique homéostatique L2 (Oja : empêche le silence tout en préservant le contraste)
        for (let d = 0; d < 4; d++) {
          for (let m = 0; m < this.motorPopSize; m++) {
            this.net.normalizeIncomingWeightsL2(this.motorPops[d][m], 1.65);
          }
        }
        this.net.clearEligibility();
      }

      this.steps++;
      this.lastAction = dir.name;
      this.lastDopamine = dopamine;
      this.lastMotorSpikes = motorSpikes;
      this.recentEvents.push({ goal: reachedGoal, wall: hitWall });
      if (this.recentEvents.length > 100) this.recentEvents.shift();

      if (this.steps % 25 === 0) {
        const wLen = this.recentEvents.length || 1;
        let gSum = 0, wSum = 0;
        for (let i = 0; i < this.recentEvents.length; i++) {
          gSum += this.recentEvents[i].goal;
          wSum += this.recentEvents[i].wall;
        }
        this.learningCurve.push({
          step: this.steps,
          goalRate: Number(((gSum / wLen) * 100).toFixed(1)),
          wallRate: Number(((wSum / wLen) * 100).toFixed(1))
        });
        if (this.learningCurve.length > 80) this.learningCurve.shift();
      }

      return {
        step: this.steps,
        action: dir.name,
        motorSpikes,
        hitWall: !!hitWall,
        reachedGoal: !!reachedGoal,
        dopamine,
        agentPos: { ...this.agentPos },
        goalPos: { ...this.goalPos }
      };
    }

    getState() {
      const wLen = this.recentEvents.length || 1;
      let gSum = 0, wSum = 0;
      for (let i = 0; i < this.recentEvents.length; i++) {
        gSum += this.recentEvents[i].goal;
        wSum += this.recentEvents[i].wall;
      }
      return {
        gridSize: this.gridSize,
        walls: Array.from(this.walls),
        agentPos: { ...this.agentPos },
        goalPos: { ...this.goalPos },
        steps: this.steps,
        goalsReached: this.goalsReached,
        wallHits: this.wallHits,
        recentGoalRate: Number(((gSum / wLen) * 100).toFixed(1)),
        recentWallRate: Number(((wSum / wLen) * 100).toFixed(1)),
        lastAction: this.lastAction,
        lastDopamine: this.lastDopamine,
        lastMotorSpikes: this.lastMotorSpikes.slice(),
        learningCurve: this.learningCurve.slice()
      };
    }

    toJSON() {
      return {
        gridSize: this.gridSize,
        decisionTicks: this.decisionTicks,
        motorPopSize: this.motorPopSize,
        walls: Array.from(this.walls),
        sensoryIds: this.sensoryIds.slice(),
        motorPops: this.motorPops.map(p => p.slice()),
        inhibId: this.inhibId,
        agentPos: { ...this.agentPos },
        goalPos: { ...this.goalPos },
        steps: this.steps,
        goalsReached: this.goalsReached,
        wallHits: this.wallHits,
        lastAction: this.lastAction,
        lastDopamine: this.lastDopamine,
        lastMotorSpikes: this.lastMotorSpikes.slice(),
        recentEvents: this.recentEvents.slice(),
        learningCurve: this.learningCurve.slice(),
        net: this.net.toJSON()
      };
    }

    static fromJSON(data) {
      const ag = new AutonomousAgent({
        gridSize: data.gridSize,
        decisionTicks: data.decisionTicks
      });
      ag.net = SpikingNetwork.fromJSON(data.net);
      ag.walls = new Set(data.walls || []);
      ag.sensoryIds = (data.sensoryIds || []).slice();
      ag.motorPops = (data.motorPops || []).map(p => p.slice());
      ag.inhibId = data.inhibId;
      ag.agentPos = { ...data.agentPos };
      ag.goalPos = { ...data.goalPos };
      ag.steps = data.steps || 0;
      ag.goalsReached = data.goalsReached || 0;
      ag.wallHits = data.wallHits || 0;
      ag.lastAction = data.lastAction || 'N';
      ag.lastDopamine = data.lastDopamine || 0;
      ag.lastMotorSpikes = (data.lastMotorSpikes || [0, 0, 0, 0]).slice();
      ag.recentEvents = (data.recentEvents || []).slice();
      ag.learningCurve = (data.learningCurve || []).slice();
      return ag;
    }
  }

  /* =========================================================================
   * 7. Façade unifiée NeuroCore + Persistance complète JSON / localStorage
   * ========================================================================= */

  /* =========================================================================
   * 8. Module 5 : WebLearner (v1.1) — Apprentissage automatique depuis le web
   *    Extraction de texte brut uniquement (aucun script distant exécuté),
   *    uniquement http:/https:, apprentissage réel par STDP dans SequenceLearner.
   * ========================================================================= */
  const WEB_BINARY_EXT = /\.(?:pdf|zip|rar|7z|gz|tar|bz2|xz|png|jpe?g|gif|webp|bmp|ico|svgz?|tiff?|mp3|mp4|m4a|m4v|wav|ogg|oga|ogv|webm|flac|avi|mov|mkv|exe|dmg|apk|msi|bin|iso|docx?|xlsx?|pptx?|odt|ods|odp|css|js|mjs|json|xml|rss|atom|woff2?|ttf|otf|eot|epub|csv)$/i;

  const WEB_NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™',
    hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’',
    ldquo: '“', rdquo: '”', sbquo: '‚', bdquo: '„', bull: '•', middot: '·', deg: '°', euro: '€',
    eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â', auml: 'ä', ccedil: 'ç',
    ocirc: 'ô', ouml: 'ö', ucirc: 'û', ugrave: 'ù', uuml: 'ü', icirc: 'î', iuml: 'ï', oelig: 'œ',
    Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç', Ecirc: 'Ê', Ocirc: 'Ô', times: '×', divide: '÷',
    plusmn: '±', frac12: '½', frac14: '¼', sect: '§', para: '¶', dagger: '†', prime: '′', Prime: '″',
    alpha: 'α', beta: 'β', gamma: 'γ', mu: 'µ', pi: 'π', shy: '', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: ''
  };

  function decodeHtmlEntities(str) {
    if (!str) return '';
    return String(str).replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]{1,31});/g, (m, ent) => {
      if (ent[0] === '#') {
        const cp = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
        if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) return ' ';
        try { return String.fromCodePoint(cp); } catch (e) { return ' '; }
      }
      return Object.prototype.hasOwnProperty.call(WEB_NAMED_ENTITIES, ent) ? WEB_NAMED_ENTITIES[ent] : m;
    });
  }

  function isHttpUrl(u) {
    try {
      const p = new URL(String(u));
      return p.protocol === 'http:' || p.protocol === 'https:';
    } catch (e) {
      return false;
    }
  }

  function normalizeUrl(u) {
    try {
      const p = new URL(String(u));
      if (p.protocol !== 'http:' && p.protocol !== 'https:') return null;
      p.hash = '';
      return p.href;
    } catch (e) {
      return null;
    }
  }

  function abortError() {
    const e = new Error('Apprentissage web interrompu.');
    e.name = 'AbortError';
    return e;
  }

  function sleepAbortable(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) { reject(abortError()); return; }
      if (!ms || ms <= 0) { resolve(); return; }
      const t = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      function onAbort() {
        clearTimeout(t);
        reject(abortError());
      }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** Extraction de texte lisible depuis du HTML (texte brut uniquement). */
  function extractTextFromHtml(html) {
    let s = String(html == null ? '' : html);
    let title = '';
    const tm = s.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (tm) title = decodeHtmlEntities(tm[1]).replace(/\s+/g, ' ').trim().slice(0, 200);

    s = s.replace(/<!--[\s\S]*?-->/g, ' ');
    const dropTags = ['script', 'style', 'noscript', 'svg', 'nav', 'header', 'footer', 'aside', 'template', 'iframe', 'select', 'form', 'canvas', 'object', 'head'];
    for (let pass = 0; pass < 2; pass++) {
      for (const tag of dropTags) {
        s = s.replace(new RegExp('<' + tag + '\\b[^>]*>[\\s\\S]*?<\\/' + tag + '\\s*>', 'gi'), ' ');
      }
    }
    // Balises non fermées restantes de scripts/styles : supprimer jusqu'à la fin
    s = s.replace(/<(script|style)\b[^>]*>[\s\S]*$/gi, ' ');

    const blockRe = /<\/?(?:p|div|br|hr|li|ul|ol|dl|dd|dt|h[1-6]|section|article|main|blockquote|pre|table|thead|tbody|tr|td|th|figure|figcaption|details|summary|address)\b[^>]*>/gi;
    s = s.replace(blockRe, '\n');
    s = s.replace(/<[^>]*>/g, ' ');
    s = decodeHtmlEntities(s);
    s = s.replace(/\u00a0/g, ' ');

    const lines = s.split(/\n+/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const sentences = [];
    const seen = new Set();
    for (const line of lines) {
      const parts = line.split(/(?<=[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ0-9«"“(])/);
      for (let part of parts) {
        part = part.trim();
        if (!part) continue;
        const words = part.match(/[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]*/g) || [];
        if (words.length < 5) continue;                 // menus / fragments courts
        // Ligne sans ponctuation de phrase = libellés de liens / menu
        if (!/[.!?:;…]/.test(part) && words.length < 14) continue;
        if (part.length > 1200) part = part.slice(0, 1200);
        const letters = (part.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) || []).length;
        if (letters / part.length < 0.6) continue;      // trop de symboles / chiffres
        const longWords = words.filter(w => w.length >= 3).length;
        if (longWords / words.length < 0.35) continue;
        if (/[{};=<>]|function\s*\(|=>/.test(part)) continue; // résidus de code
        const seps = (part.match(/[|•·›»]/g) || []).length;
        if (seps >= 3) continue;                         // fils d'Ariane / menus
        const key = part.toLowerCase();
        if (seen.has(key)) continue;                     // blocs répétés (menus)
        seen.add(key);
        sentences.push(part);
      }
    }
    return { title, text: sentences.join('\n'), sentences };
  }

  /** Extraction sûre des liens : uniquement http:/https:, résolution relative, dédoublonnage. */
  function extractLinks(html, baseUrl, opts) {
    const o = opts || {};
    const out = [];
    const seen = new Set();
    let base;
    try { base = new URL(String(baseUrl)); } catch (e) { return out; }
    if (base.protocol !== 'http:' && base.protocol !== 'https:') return out;
    const src = String(html == null ? '' : html).replace(/<!--[\s\S]*?-->/g, ' ');
    const re = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
    let m;
    const maxLinks = o.maxLinks || 300;
    while ((m = re.exec(src)) !== null && out.length < maxLinks) {
      let href = decodeHtmlEntities(m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : m[3])).trim();
      if (!href || href[0] === '#') continue;
      if (/^(?:javascript|mailto|tel|data|file|blob|ftp|sms|about|intent):/i.test(href)) continue;
      let u;
      try { u = new URL(href, base); } catch (e) { continue; }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      if (u.username || u.password) continue;
      u.hash = '';
      if (WEB_BINARY_EXT.test(u.pathname)) continue;
      if (o.sameDomainOnly && u.hostname !== base.hostname) continue;
      const key = u.href;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(key);
    }
    return out;
  }

  class WebLearner {
    constructor(engine, opts) {
      const o = opts || {};
      this.engine = engine;
      this.historyMax = o.historyMax || 100;
      this.maxCharsPerPage = o.maxCharsPerPage || 16000;
      this.vocabCap = o.vocabCap || 4000;
      this.history = [];
      this.visitedUrls = [];
      this._visited = new Set();
      this.totalPages = 0;
      this.totalWords = 0;
      this.lastError = null;
      this.running = false;
      // Pages vues pendant le crawl actif : conservées même si l'historique est effacé en cours de route.
      this._crawlVisited = null;
    }

    _markVisited(key) {
      if (!key) return;
      if (this._crawlVisited) { this._crawlVisited.add(key); this._crawlSeen.add(key); }
      if (this._visited.has(key)) return;
      this._visited.add(key);
      this.visitedUrls.push(key);
      if (this.visitedUrls.length > 500) {
        const removed = this.visitedUrls.shift();
        this._visited.delete(removed);
      }
    }

    hasVisited(key) { return this._visited.has(key); }

    // Pendant un crawl actif, « déjà vue » tient compte des pages connues au démarrage du crawl,
    // même si clearHistory() a été appelé entre-temps.
    _isVisitedForCrawl(key) {
      return this._visited.has(key) || !!(this._crawlVisited && this._crawlVisited.has(key));
    }

    clearHistory() {
      this.history = [];
      if (this.running && this._crawlVisited) {
        // Crawl en cours : on n'oublie que les pages des crawls précédents.
        // Les pages déjà vues par le crawl actif restent marquées, sinon elles seraient
        // re-téléchargées et ré-apprises en boucle (doublons).
        // On ne conserve dans la liste persistante que les pages réellement vues pendant ce crawl ;
        // la protection contre les doublons pendant le crawl est assurée par _crawlVisited.
        const keep = this.visitedUrls.filter(k => this._crawlVisited.has(k) && this._crawlSeen && this._crawlSeen.has(k));
        this.visitedUrls = keep;
        this._visited = new Set(keep);
      } else {
        this.visitedUrls = [];
        this._visited = new Set();
      }
      this.totalPages = 0;
      this.totalWords = 0;
      this.lastError = null;
    }

    /**
     * Apprentissage réel : les phrases de la page alimentent SequenceLearner (STDP).
     * La surprise est mesurée sur la page AVANT puis APRÈS l'apprentissage.
     */
    learnFromText(text, sourceUrl, opts) {
      const o = opts || {};
      const seq = this.engine.sequence;
      let clean = String(text == null ? '' : text).replace(/[ \t]+/g, ' ').trim();
      if (clean.length > this.maxCharsPerPage) clean = clean.slice(0, this.maxCharsPerPage);
      const epochs = Math.max(1, Math.min(8, o.epochs || 2));

      // Le vocabulaire SNN s'étend à la demande (les cerveaux v1.0 gardent leur propre limite)
      if (seq.maxVocab < this.vocabCap) seq.maxVocab = this.vocabCap;
      if (o.title && seq.maxVocab < this.vocabCap) seq.maxVocab = this.vocabCap;

      const allTokens = SequenceLearner.tokenize(clean);
      const words = allTokens.filter(t => !/^[.,!?;:]$/.test(t)).length;
      const sentences = clean.split(/\n+/).filter(Boolean).length;

      // Échantillon d'évaluation (préfixe) pour garder la mesure rapide sur mobile
      const evalTokens = allTokens.slice(0, o.evalTokens || 450);
      const vocabBefore = seq.idToToken.length;
      const before = seq.evaluate(evalTokens);
      seq.learnSequence(allTokens, { epochs });
      const after = seq.evaluate(evalTokens);

      const entry = {
        url: String(sourceUrl || ''),
        title: String(o.title || '').slice(0, 200),
        words,
        sentences,
        surpriseBefore: Number(before.meanSurprise.toFixed(3)),
        surpriseAfter: Number(after.meanSurprise.toFixed(3)),
        top1After: Number(after.top1.toFixed(3)),
        newWords: seq.idToToken.length - vocabBefore,
        vocabSize: seq.idToToken.length,
        timestamp: new Date().toISOString()
      };
      this.history.push(entry);
      if (this.history.length > this.historyMax) this.history.splice(0, this.history.length - this.historyMax);
      this.totalPages++;
      this.totalWords += words;
      if (sourceUrl) this._markVisited(String(sourceUrl));
      return entry;
    }

    async _fetchWithTimeout(url, opts) {
      const o = opts || {};
      if (typeof fetch !== 'function') throw new Error('fetch indisponible dans cet environnement.');
      const timeoutMs = o.timeoutMs || 15000;
      const ctrl = new AbortController();
      const ext = o.signal;
      const onExt = () => ctrl.abort();
      if (ext) {
        if (ext.aborted) throw abortError();
        ext.addEventListener('abort', onExt, { once: true });
      }
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
      try {
        return await fetch(url, {
          signal: ctrl.signal,
          redirect: 'follow',
          credentials: 'omit',
          headers: { 'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8' }
        }).then(async (res) => ({ res, body: await WebLearner._readCapped(res, o.maxBytes || 512000) }));
      } catch (e) {
        if (ext && ext.aborted) throw abortError();
        if (timedOut) throw new Error('Délai dépassé (' + timeoutMs + ' ms).');
        throw e;
      } finally {
        clearTimeout(timer);
        if (ext) ext.removeEventListener('abort', onExt);
      }
    }

    static async _readCapped(res, maxBytes) {
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        while (total < maxBytes) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          total += value.length;
        }
        try { await reader.cancel(); } catch (e) { /* flux déjà terminé */ }
        const buf = new Uint8Array(Math.min(total, maxBytes));
        let off = 0;
        for (const c of chunks) {
          const take = Math.min(c.length, buf.length - off);
          if (take <= 0) break;
          buf.set(c.subarray(0, take), off);
          off += take;
        }
        return new TextDecoder('utf-8').decode(buf);
      }
      const t = await res.text();
      return t.length > maxBytes ? t.slice(0, maxBytes) : t;
    }

    /**
     * Charge une page http(s) et renvoie son texte lisible + ses liens.
     * opts.proxyPrefix : préfixe de proxy CORS optionnel (navigateur).
     */
    async fetchPage(url, opts) {
      const o = opts || {};
      const norm = normalizeUrl(url);
      if (!norm) throw new Error('URL refusée (seuls http:// et https:// sont autorisés) : ' + String(url).slice(0, 120));
      let target = norm;
      if (o.proxyPrefix) {
        if (!isHttpUrl(o.proxyPrefix)) throw new Error('Préfixe de proxy invalide (http/https requis).');
        target = String(o.proxyPrefix) + encodeURIComponent(norm);
      }
      let got;
      try {
        got = await this._fetchWithTimeout(target, o);
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
        throw new Error(inBrowser
          ? 'Chargement impossible (réseau, hors ligne ou blocage CORS du navigateur) : ' + (e.message || e)
          : 'Chargement impossible : ' + (e.message || e));
      }
      const res = got.res;
      if (res.url && !o.proxyPrefix && !isHttpUrl(res.url)) {
        throw new Error('Redirection vers un protocole non autorisé.');
      }
      if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (res.statusText || ''));
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const isHtml = ct.includes('text/html') || ct.includes('application/xhtml');
      const isText = ct.includes('text/plain');
      if (ct && !isHtml && !isText) throw new Error('Type de contenu non pris en charge : ' + ct.split(';')[0]);
      const finalUrl = (!o.proxyPrefix && res.url && isHttpUrl(res.url)) ? res.url : norm;
      const body = got.body;
      let extracted;
      if (isText || (!ct && !/<html|<body|<p\b|<div\b/i.test(body))) {
        const sentences = body.split(/\n+/).map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length > 0);
        extracted = { title: '', text: sentences.join('\n'), sentences };
      } else {
        extracted = extractTextFromHtml(body);
      }
      return {
        url: finalUrl,
        title: extracted.title,
        text: extracted.text,
        sentences: extracted.sentences,
        links: isHtml || !ct ? extractLinks(body, finalUrl, { sameDomainOnly: !!o.sameDomainOnly }) : [],
        contentType: ct
      };
    }

    _wikiLang(lang) {
      const l = String(lang || 'fr').toLowerCase();
      if (!/^[a-z]{2,3}$/.test(l)) return 'fr';
      return l;
    }

    async _wikiApi(lang, params, opts) {
      const l = this._wikiLang(lang);
      const qs = new URLSearchParams(Object.assign({ format: 'json', formatversion: '2', origin: '*' }, params));
      const url = 'https://' + l + '.wikipedia.org/w/api.php?' + qs.toString();
      const { res, body } = await this._fetchWithTimeout(url, Object.assign({ maxBytes: 3000000 }, opts || {}));
      if (!res.ok) throw new Error('Wikipédia : HTTP ' + res.status);
      try { return JSON.parse(body); } catch (e) { throw new Error('Réponse Wikipédia illisible.'); }
    }

    /**
     * Article Wikipédia via l'API MediaWiki (origin=* : fonctionne sans proxy CORS dans le navigateur).
     */
    async fetchWikipediaArticle(topicOrTitle, opts) {
      const o = opts || {};
      const lang = this._wikiLang(o.lang);
      let topic = String(topicOrTitle || '').trim();
      const m = topic.match(/^https?:\/\/([a-z]{2,3})\.wikipedia\.org\/wiki\/([^?#]+)/i);
      if (m) { try { topic = decodeURIComponent(m[2]).replace(/_/g, ' '); } catch (e) { topic = m[2]; } }
      if (!topic) throw new Error('Sujet Wikipédia vide.');
      const maxLinks = o.maxLinks || 60;
      const data = await this._wikiApi(lang, {
        action: 'query', redirects: '1', prop: 'extracts|info|links', inprop: 'url',
        explaintext: '1', exsectionformat: 'plain', plnamespace: '0', pllimit: String(maxLinks),
        titles: topic
      }, o);
      const page = data && data.query && data.query.pages && data.query.pages[0];
      if (!page || page.missing || page.invalid) throw new Error('Article Wikipédia introuvable : ' + topic);
      const stopSections = /^(?:voir aussi|notes et références|notes|références|bibliographie|annexes|liens externes|articles connexes|see also|references|notes and references|external links|bibliography|further reading)\s*$/i;
      const rawLines = String(page.extract || '').split(/\n+/);
      const sentences = [];
      for (let line of rawLines) {
        line = line.replace(/\s+/g, ' ').trim();
        if (!line) continue;
        if (stopSections.test(line)) break;
        if (/^={2,}.*={2,}$/.test(line)) continue;
        for (let part of line.split(/(?<=[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ0-9«"“(])/)) {
          part = part.trim();
          const words = part.match(/[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]*/g) || [];
          if (words.length >= 4) sentences.push(part);
        }
      }
      // Liens internes classés par ordre d'apparition dans le texte (les plus pertinents d'abord),
      // en écartant les pages chronologiques (années, dates) peu liées au sujet.
      const bodyLower = sentences.join(' ').toLowerCase();
      const chronoRe = /^(?:\d{1,4}(?:er)?(?:\s+(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre))?(?:\s+(?:av\.|apr\.)\s*j\.-c\.)?(?:\s+en\s+.*|\s+au\s+.*)?|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|liste\s.*|chronologie\s.*|\d+(?:st|nd|rd|th)? century.*|\d{3,4}s)$/i;
      const links = (page.links || [])
        .filter(l => l && l.title && !l.missing && !chronoRe.test(String(l.title).trim()))
        .map(l => {
          const t = String(l.title);
          const pos = bodyLower.indexOf(t.toLowerCase());
          return { t, pos: pos < 0 ? Number.MAX_SAFE_INTEGER : pos };
        })
        .sort((a, b) => a.pos - b.pos)
        .map(x => x.t);
      const url = page.fullurl || ('https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(page.title.replace(/ /g, '_')));
      return { title: page.title, url, text: sentences.join('\n'), sentences, links, lang };
    }

    async fetchWikipediaRandom(opts) {
      const o = opts || {};
      const lang = this._wikiLang(o.lang);
      const data = await this._wikiApi(lang, { action: 'query', generator: 'random', grnnamespace: '0', grnlimit: '1' }, o);
      const page = data && data.query && data.query.pages && data.query.pages[0];
      if (!page) throw new Error('Aucun article aléatoire reçu.');
      return this.fetchWikipediaArticle(page.title, Object.assign({}, o, { lang }));
    }

    /**
     * Exploration automatique en largeur (BFS) + apprentissage STDP page par page.
     */
    async crawlAndLearn(seed, options) {
      const o = options || {};
      const mode = o.mode === 'wikipedia' ? 'wikipedia' : 'url';
      const lang = this._wikiLang(o.lang);
      const maxPages = Math.max(1, Math.min(25, Math.floor(o.maxPages || 3)));
      const maxDepth = Math.max(0, Math.min(6, Math.floor(o.maxDepth !== undefined ? o.maxDepth : 2)));
      const delayMs = Math.max(0, Math.min(10000, o.delayMs !== undefined ? o.delayMs : 400));
      const sameDomainOnly = o.sameDomainOnly !== undefined ? !!o.sameDomainOnly : true;
      const skipVisited = o.skipVisited !== undefined ? !!o.skipVisited : true;
      const signal = o.signal;
      const progress = typeof o.onProgress === 'function' ? o.onProgress : () => {};
      const emit = (ev) => { try { progress(ev); } catch (e) { /* callback UI */ } };

      const summary = {
        mode, learned: [], skipped: [], errors: [], pagesLearned: 0, wordsLearned: 0,
        surpriseBeforeMean: null, surpriseAfterMean: null, aborted: false, vocabSize: 0
      };
      if (this.running) {
        summary.errors.push({ url: String(seed), error: 'Un apprentissage web est déjà en cours.' });
        return summary;
      }
      this.running = true;
      // Instantané : pages déjà connues avant ce crawl + pages vues pendant ce crawl.
      this._crawlVisited = new Set(this._visited);
      this._crawlSeen = new Set();
      this.lastError = null;

      const keyOf = (id) => mode === 'wikipedia' ? ('wiki:' + lang + ':' + String(id).replace(/_/g, ' ').trim().toLowerCase()) : normalizeUrl(id);
      const queue = [];
      const queued = new Set();
      const enqueue = (id, depth) => {
        const k = keyOf(id);
        if (!k || queued.has(k) || depth > maxDepth) return false;
        queued.add(k);
        queue.push({ id, key: k, depth });
        return true;
      };

      try {
        let seedId = String(seed || '').trim();
        if (!seedId) throw new Error('Graine vide : indiquez un sujet ou une URL.');
        if (mode === 'url') {
          if (!/^[a-z][a-z0-9+.-]*:/i.test(seedId)) seedId = 'https://' + seedId;
          if (!isHttpUrl(seedId)) throw new Error('URL refusée (seuls http:// et https:// sont autorisés).');
          seedId = normalizeUrl(seedId);
        }
        enqueue(seedId, 0);

        let attempts = 0;
        const maxAttempts = maxPages * 4 + 5;
        let fetchedAny = false;
        while (queue.length > 0 && summary.pagesLearned < maxPages && attempts < maxAttempts) {
          if (signal && signal.aborted) { summary.aborted = true; break; }
          const item = queue.shift();
          if (skipVisited && this._isVisitedForCrawl(item.key)) {
            if (this._crawlVisited) { this._crawlVisited.add(item.key); this._crawlSeen.add(item.key); }
            summary.skipped.push({ url: String(item.id), reason: 'déjà apprise' });
            emit({ type: 'skipped', url: String(item.id), reason: 'déjà apprise', learned: summary.pagesLearned, maxPages });
            continue;
          }
          attempts++;
          if (fetchedAny) {
            try { await sleepAbortable(delayMs, signal); } catch (e) { summary.aborted = true; break; }
          }
          fetchedAny = true;
          emit({ type: 'fetching', url: String(item.id), depth: item.depth, learned: summary.pagesLearned, maxPages, queued: queue.length });

          let page;
          try {
            page = mode === 'wikipedia'
              ? await this.fetchWikipediaArticle(item.id, { lang, signal, timeoutMs: o.timeoutMs })
              : await this.fetchPage(item.id, { signal, timeoutMs: o.timeoutMs, proxyPrefix: o.proxyPrefix, sameDomainOnly: false });
          } catch (e) {
            if (e && e.name === 'AbortError') { summary.aborted = true; break; }
            const msg = String((e && e.message) || e);
            this.lastError = msg;
            this._markVisited(item.key);
            summary.errors.push({ url: String(item.id), error: msg });
            emit({ type: 'error', url: String(item.id), error: msg, learned: summary.pagesLearned, maxPages });
            continue;
          }

          this._markVisited(item.key);
          const pageUrl = page.url || String(item.id);
          emit({ type: 'content', url: pageUrl, title: page.title || '', text: String(page.text || '').slice(0, 12000), characters: String(page.text || '').length, depth: item.depth, learned: summary.pagesLearned, maxPages });
          // Cède la main à l’interface afin d’afficher les données avant le calcul STDP.
          await new Promise(resolve => setTimeout(resolve, 0));
          if (signal && signal.aborted) { summary.aborted = true; break; }
          if (mode === 'wikipedia') this._markVisited('wiki:' + lang + ':' + String(page.title).toLowerCase());
          else { const nk = normalizeUrl(pageUrl); if (nk) this._markVisited(nk); }

          // Liens sortants -> file BFS
          let added = 0;
          if (item.depth < maxDepth) {
            let candidates = page.links || [];
            if (mode === 'url' && sameDomainOnly) {
              let host = '';
              try { host = new URL(pageUrl).hostname; } catch (e) { host = ''; }
              candidates = candidates.filter(l => { try { return new URL(l).hostname === host; } catch (e) { return false; } });
            }
            for (const l of candidates) {
              const k = keyOf(l);
              if (!k) continue;
              if (skipVisited && this._isVisitedForCrawl(k)) continue;
              if (enqueue(l, item.depth + 1)) added++;
            }
          }

          if (!page.text || SequenceLearner.tokenize(page.text).length < 6) {
            summary.skipped.push({ url: pageUrl, reason: 'aucun texte lisible' });
            emit({ type: 'skipped', url: pageUrl, title: page.title, reason: 'aucun texte lisible', queuedLinks: added, learned: summary.pagesLearned, maxPages });
            continue;
          }

          const entry = this.learnFromText(page.text, mode === 'wikipedia' ? ('wiki:' + lang + ':' + String(page.title).toLowerCase()) : (normalizeUrl(pageUrl) || pageUrl), {
            title: page.title || '',
            epochs: o.epochs || 2
          });
          entry.displayUrl = pageUrl;
          summary.learned.push(entry);
          summary.pagesLearned++;
          summary.wordsLearned += entry.words;
          emit({ type: 'learned', page: entry, url: pageUrl, title: entry.title, queuedLinks: added, queued: queue.length, depth: item.depth, learned: summary.pagesLearned, maxPages });
          // Laisse respirer l'interface entre deux pages
          await new Promise(r => setTimeout(r, 0));
        }
      } catch (e) {
        if (e && e.name === 'AbortError') summary.aborted = true;
        else {
          const msg = String((e && e.message) || e);
          this.lastError = msg;
          summary.errors.push({ url: String(seed), error: msg });
          emit({ type: 'error', url: String(seed), error: msg, learned: summary.pagesLearned, maxPages });
        }
      } finally {
        this.running = false;
        this._crawlVisited = null;
        this._crawlSeen = null;
      }

      if (summary.learned.length > 0) {
        summary.surpriseBeforeMean = Number((summary.learned.reduce((a, p) => a + p.surpriseBefore, 0) / summary.learned.length).toFixed(3));
        summary.surpriseAfterMean = Number((summary.learned.reduce((a, p) => a + p.surpriseAfter, 0) / summary.learned.length).toFixed(3));
      }
      summary.vocabSize = this.engine.sequence.idToToken.length;
      summary.totalPages = this.totalPages;
      summary.totalWords = this.totalWords;
      emit({ type: 'done', summary });
      return summary;
    }

    toJSON() {
      return {
        historyMax: this.historyMax,
        maxCharsPerPage: this.maxCharsPerPage,
        vocabCap: this.vocabCap,
        history: this.history.map(h => ({ ...h })),
        visitedUrls: this.visitedUrls.slice(),
        totalPages: this.totalPages,
        totalWords: this.totalWords,
        lastError: this.lastError
      };
    }

    static fromJSON(engine, data) {
      const w = new WebLearner(engine, data || {});
      if (!data) return w;
      w.history = Array.isArray(data.history) ? data.history.map(h => ({ ...h })) : [];
      w.visitedUrls = Array.isArray(data.visitedUrls) ? data.visitedUrls.map(String) : [];
      w._visited = new Set(w.visitedUrls);
      w.totalPages = data.totalPages || 0;
      w.totalWords = data.totalWords || 0;
      w.lastError = data.lastError || null;
      return w;
    }
  }

  /* =========================================================================
   * 7. Façade unifiée NeuroCore + Persistance complète JSON / localStorage
   * ========================================================================= */
  class NeuroCoreEngine {
    constructor(opts) {
      const o = opts || {};
      this.seed = o.seed || 2026;
      this.sequence = new SequenceLearner({ seed: this.seed + 1 });
      this.pattern = new PatternLearner({ seed: this.seed + 2 });
      this.anomaly = new AnomalyDetector({ seed: this.seed + 3 });
      this.agent = new AutonomousAgent({ seed: this.seed + 4 });
      this.web = new WebLearner(this, o.web || {});
    }

    getTelemetry() {
      const tSeq = this.sequence.net.getTelemetry();
      const tPat = this.pattern.net.getTelemetry();
      const tAno = this.anomaly.net.getTelemetry();
      const tAgt = this.agent.net.getTelemetry();

      const totalNeurons = tSeq.neurons + tPat.neurons + tAno.neurons + tAgt.neurons;
      const activeNeurons = tSeq.activeNeurons + tPat.activeNeurons + tAno.activeNeurons + tAgt.activeNeurons;
      const synapsesAlive = tSeq.synapsesAlive + tPat.synapsesAlive + tAno.synapsesAlive + tAgt.synapsesAlive;
      const synapsesPruned = tSeq.synapsesPruned + tPat.synapsesPruned + tAno.synapsesPruned + tAgt.synapsesPruned;
      const synapsesSprouted = tSeq.synapsesSprouted + tPat.synapsesSprouted + tAno.synapsesSprouted + tAgt.synapsesSprouted;
      const meanHz = totalNeurons > 0
        ? (tSeq.firingRateHz * tSeq.neurons + tPat.firingRateHz * tPat.neurons +
           tAno.firingRateHz * tAno.neurons + tAgt.firingRateHz * tAgt.neurons) / totalNeurons
        : 0;
      const dopamine = (tPat.dopamine + tAgt.dopamine) / 2;
      const surprise = (this.sequence.avgSurprise + this.anomaly.surpriseMean) / 2;

      return {
        neurons: totalNeurons,
        activeNeurons,
        synapsesAlive,
        synapsesPruned,
        synapsesSprouted,
        firingRateHz: Number(meanHz.toFixed(1)),
        dopamine: Number(dopamine.toFixed(3)),
        avgSurprise: Number(surprise.toFixed(3)),
        modules: { sequence: tSeq, pattern: tPat, anomaly: tAno, agent: tAgt }
      };
    }

    exportBrain() {
      return JSON.stringify({
        format: 'neurocore-brain',
        version: VERSION,
        exportedAt: new Date().toISOString(),
        seed: this.seed,
        sequence: this.sequence.toJSON(),
        pattern: this.pattern.toJSON(),
        anomaly: this.anomaly.toJSON(),
        agent: this.agent.toJSON(),
        web: this.web.toJSON()
      });
    }

    importBrain(jsonStrOrObj) {
      const data = typeof jsonStrOrObj === 'string' ? JSON.parse(jsonStrOrObj) : jsonStrOrObj;
      if (!data || data.format !== 'neurocore-brain') {
        throw new Error('Format de cerveau NeuroCore invalide.');
      }
      this.seed = data.seed || 2026;
      if (data.sequence) this.sequence = SequenceLearner.fromJSON(data.sequence);
      if (data.pattern) this.pattern = PatternLearner.fromJSON(data.pattern);
      if (data.anomaly) this.anomaly = AnomalyDetector.fromJSON(data.anomaly);
      if (data.agent) this.agent = AutonomousAgent.fromJSON(data.agent);
      // Cerveaux v1.0 : pas de champ web -> historique web vierge (compatibilité totale)
      this.web = WebLearner.fromJSON(this, data.web || null);
      return true;
    }

    saveToLocalStorage(key) {
      const k = key || 'neurocore_brain_v1';
      try {
        if (typeof localStorage === 'undefined') return false;
        localStorage.setItem(k, this.exportBrain());
        return true;
      } catch (e) {
        return false;
      }
    }

    loadFromLocalStorage(key) {
      const k = key || 'neurocore_brain_v1';
      try {
        if (typeof localStorage === 'undefined') return false;
        const raw = localStorage.getItem(k);
        if (!raw) return false;
        return this.importBrain(raw);
      } catch (e) {
        return false;
      }
    }
  }

  /* =========================================================================
   * Utilitaires de motifs 12x12 intégrés (pour tests & démonstrations)
   * ========================================================================= */
  function generateShapeGrid(shape, rng, noiseRate) {
    const g = new Float64Array(144);
    const nr = noiseRate || 0;
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) {
        let on = false;
        if (shape === '+') {
          on = (x >= 5 && x <= 6 && y >= 1 && y <= 10) || (y >= 5 && y <= 6 && x >= 1 && x <= 10);
        } else if (shape === 'O') {
          const dx = x - 5.5, dy = y - 5.5;
          const r = Math.sqrt(dx * dx + dy * dy);
          on = r >= 3.3 && r <= 5.0;
        } else if (shape === '/') {
          on = Math.abs((11 - x) - y) <= 1 && x >= 1 && x <= 10 && y >= 1 && y <= 10;
        } else if (shape === 'T') {
          on = (y >= 1 && y <= 2 && x >= 1 && x <= 10) || (x >= 5 && x <= 6 && y >= 1 && y <= 10);
        }
        let val = on ? 1.0 : 0.0;
        if (nr > 0 && rng && rng.next() < nr) {
          val = val > 0.5 ? 0.0 : 1.0;
        }
        g[y * 12 + x] = val;
      }
    }
    return g;
  }

  return {
    VERSION,
    SeededRNG,
    SpikingNetwork,
    SequenceLearner,
    PatternLearner,
    AnomalyDetector,
    AutonomousAgent,
    NeuroCoreEngine,
    WebLearner,
    extractTextFromHtml,
    extractLinks,
    decodeHtmlEntities,
    generateShapeGrid
  };
}));
