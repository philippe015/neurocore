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

  const VERSION = '1.54.0';
  function round4(v) { return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10000) / 10000 : 0; }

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

      // R-STDP traces d'éligibilité double échelle (rapide + contextuelle lente)
      this.tauElig = cfg.tauElig || 35.0;
      this.eligDecay = Math.exp(-this.dt / this.tauElig);
      this.tauEligSlow = cfg.tauEligSlow || 55.0;
      this.eligSlowDecay = Math.exp(-this.dt / this.tauEligSlow);
      this.eligSlowMix = cfg.eligSlowMix !== undefined ? cfg.eligSlowMix : 0.25;
      this.eligMax = cfg.eligMax !== undefined ? cfg.eligMax : 5.0;
      this.lrMod = cfg.lrMod !== undefined ? cfg.lrMod : 0.18;
      this.dopamine = 0.0;
      this.dopamineDecay = cfg.dopamineDecay !== undefined ? cfg.dopamineDecay : 0.7;

      // Synaptic Tagging & Capture (STC — double échelle labile/consolidée) + Métaplasticité BCM + STDP triplet (v1.11)
      this.useSTC = cfg.useSTC !== undefined ? cfg.useSTC : true;
      this.tauTag = cfg.tauTag || 260.0;
      this.tagDecay = Math.exp(-this.dt / this.tauTag);
      this.anchorDrift = cfg.anchorDrift !== undefined ? cfg.anchorDrift : 0.0012;
      this.consolLr = cfg.consolLr !== undefined ? cfg.consolLr : 0.38;
      this.metaStrength = cfg.metaStrength !== undefined ? cfg.metaStrength : 0.65;
      this.useBCM = cfg.useBCM !== undefined ? cfg.useBCM : true;
      this.bcmLr = cfg.bcmLr !== undefined ? cfg.bcmLr : 0.004;
      this.tauPostSlow = cfg.tauPostSlow || 45.0;
      this.postSlowDecay = Math.exp(-this.dt / this.tauPostSlow);
      this.aTriplet = cfg.aTriplet !== undefined ? cfg.aTriplet : 0.35;

      // STP (Tsodyks-Markram simplifié)
      this.useSTP = cfg.useSTP !== undefined ? cfg.useSTP : true;
      this.stpU0 = cfg.stpU0 !== undefined ? cfg.stpU0 : 0.25;
      this.stpTauD = cfg.stpTauD || 25.0;
      this.stpTauF = cfg.stpTauF || 15.0;

      // Délais axonaux (tampon circulaire)
      this.maxDelay = cfg.maxDelay || 8;
      this.ringSize = this.maxDelay + 2;

      // Adaptation de fréquence de décharge (SFA — Spike-Frequency Adaptation) & homéostasie douce
      this.sfaPlus = cfg.sfaPlus !== undefined ? cfg.sfaPlus : 0.012;
      this.sfaDecay = cfg.sfaDecay !== undefined ? cfg.sfaDecay : 0.86;
      this.sfaMax = cfg.sfaMax !== undefined ? cfg.sfaMax : 0.75;
      this.thetaMin = cfg.thetaMin !== undefined ? cfg.thetaMin : 0.0;

      // Table pré-calculée exp(-dt / tauPlus) pour éviter Math.exp() dans la boucle chaude STDP
      this._causalExpTable = new Float64Array(this.maxDelay + 16);
      for (let d = 0; d < this._causalExpTable.length; d++) {
        this._causalExpTable[d] = Math.exp(-d / this.tauPlus);
      }
      this._aliveSyns = [];
      this._aliveDirty = true;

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
        sfa: o.sfa || 0.0,
        vBase: o.vBase !== undefined ? o.vBase : this.vBase,
        refrac: 0,
        xPre: 0.0,
        xPost: 0.0,
        xPostSlow: o.xPostSlow !== undefined ? o.xPostSlow : 0.0,
        bcmTheta: o.bcmTheta !== undefined ? o.bcmTheta : this.targetRate,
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
      const wMaxVal = o.wMax !== undefined ? o.wMax : this.wMax;
      const wInit = clamp(o.w !== undefined ? o.w : 0.2, 0, wMaxVal);
      const syn = {
        pre,
        post,
        w: wInit,
        wBase: o.wBase !== undefined ? clamp(o.wBase, 0, wMaxVal) : wInit,
        consol: o.consol !== undefined ? clamp(o.consol, 0, 1) : 0.0,
        tag: o.tag !== undefined ? clamp(o.tag, 0, 1) : 0.0,
        wMax: wMaxVal,
        delay,
        plastic: o.plastic !== undefined ? o.plastic : true,
        modulatory: o.modulatory !== undefined ? o.modulatory : false,
        u: this.stpU0,
        x: 1.0,
        e: 0.0,
        eSlow: o.eSlow !== undefined ? o.eSlow : 0.0,
        activity: 0.0,
        age: 0,
        alive: true
      };
      const idx = this.synapses.length;
      this.synapses.push(syn);
      this._outSyn[pre].push(idx);
      this._inSyn[post].push(idx);
      this._synMap.set(key, idx);
      this._aliveDirty = true;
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
        n.xPostSlow = 0.0;
        this._delayBuffer[i].fill(0.0);
      }
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive) continue;
        s.u = this.stpU0;
        s.x = 1.0;
      }
    }

    clearEligibility(keepSlow) {
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive) continue;
        s.e = 0.0;
        if (!keepSlow) s.eSlow = 0.0;
      }
    }

    /**
     * Exécute un tick biologique complet (dt = 1 ms)
     * @param {Float64Array|Array|Object|null} externalCurrents courants sensoriels externes
     * @param {Object} opts { learn: boolean, dopamine: number, structural: boolean }
     * @returns {number[]} indices des neurones ayant émis un potentiel d'action
     */
    step(externalCurrents, opts) {
      const learn = opts && opts.learn !== undefined ? opts.learn : true;
      const runStructural = opts && opts.structural !== undefined ? opts.structural : learn;

      if (opts && opts.dopamine !== undefined && opts.dopamine !== 0) {
        this.dopamine = clamp(this.dopamine + opts.dopamine, -3.0, 3.0);
        this.stats.dopamineSum += opts.dopamine;
        this.stats.dopamineEvents++;
      }

      this.tickCount++;
      const ringSize = this.ringSize;
      const slot = this.tickCount % ringSize;
      const neurons = this.neurons;
      const delayBuf = this._delayBuffer;
      const N = neurons.length;
      const fired = [];
      const preDecay = this.preDecay;
      const postDecay = this.postDecay;
      const postSlowDecay = this.postSlowDecay;
      const useBCM = this.useBCM;
      const bcmLr = this.bcmLr;
      const targetRateInv = 1.0 / Math.max(0.01, this.targetRate);
      const thetaDecay = this.thetaDecay;
      const sfaDecay = this.sfaDecay;
      const sfaPlus = this.sfaPlus;
      const sfaMax = this.sfaMax;
      const thetaMin = this.thetaMin;
      const thetaMax = this.thetaMax;
      const thetaPlus = this.thetaPlus;
      const targetLow = this.targetRate * 0.25;
      const targetHigh = this.targetRate * 2.2;
      const leak = this.leak;
      const vReset = this.vReset;
      const refracAbs = this.refracAbs;
      const tick = this.tickCount;

      // 1. Intégration membranaire, fuite, SFA, homéostasie douce et déclenchement
      for (let i = 0; i < N; i++) {
        const n = neurons[i];
        const db = delayBuf[i];
        const synCurrent = db[slot];
        db[slot] = 0.0;

        if (n.xPre > 1e-6) n.xPre *= preDecay; else n.xPre = 0;
        if (n.xPost > 1e-6) n.xPost *= postDecay; else n.xPost = 0;
        if (n.xPostSlow > 1e-6) n.xPostSlow *= postSlowDecay; else n.xPostSlow = 0;
        if (n.sfa > 1e-5) n.sfa *= sfaDecay; else n.sfa = 0;

        if (n.homeostatic) {
          n.theta *= thetaDecay;
        }

        const ext = externalCurrents ? (externalCurrents[i] || 0.0) : 0.0;

        if (n.refrac > 0) {
          n.refrac--;
          n.v = vReset;
          n.avgRate *= 0.985;
          continue;
        }

        let v = n.v * leak + synCurrent + ext;
        if (v < -2.5) v = -2.5;
        n.v = v;
        n.vPeak = v;

        const thresh = n.vBase + n.theta + n.sfa;
        if (v >= thresh) {
          fired.push(i);
          n.v = vReset;
          n.refrac = refracAbs;
          n.xPre = n.xPre + 1.0 > 3.0 ? 3.0 : n.xPre + 1.0;
          n.xPost = n.xPost + 1.0 > 3.0 ? 3.0 : n.xPost + 1.0;
          n.xPostSlow = n.xPostSlow + 1.0 > 3.0 ? 3.0 : n.xPostSlow + 1.0;
          n.lastSpikeTick = tick;
          n.avgRate = n.avgRate * 0.985 + 0.015;
          if (useBCM && n.homeostatic) {
            const curB = n.bcmTheta || 0.05;
            let nb = curB + (n.avgRate * n.avgRate * targetRateInv - curB) * bcmLr;
            if (nb < 0.005) nb = 0.005; else if (nb > 0.25) nb = 0.25;
            n.bcmTheta = nb;
          }
          if (n.homeostatic) {
            n.sfa = n.sfa + sfaPlus > sfaMax ? sfaMax : n.sfa + sfaPlus;
            n.theta = n.theta + thetaPlus > thetaMax ? thetaMax : n.theta + thetaPlus;
          }
        } else {
          n.avgRate *= 0.985;
          if (useBCM && n.homeostatic && (tick & 1) === 0) {
            const curB = n.bcmTheta || 0.05;
            let nb = curB + (n.avgRate * n.avgRate * targetRateInv - curB) * (bcmLr * 0.70);
            if (nb < 0.005) nb = 0.005; else if (nb > 0.25) nb = 0.25;
            n.bcmTheta = nb;
          }
          if (n.homeostatic) {
            if (n.avgRate < targetLow && n.theta > thetaMin) {
              n.theta -= 0.0008;
              if (n.theta < thetaMin) n.theta = thetaMin;
            } else if (n.avgRate > targetHigh && n.theta < thetaMax) {
              n.theta += 0.0008;
              if (n.theta > thetaMax) n.theta = thetaMax;
            }
          }
        }
      }

      // 2. Récupération STP, vieillissement et modulation dopaminergique R-STDP (sur synapses actives compactées)
      if (this._aliveDirty) {
        const alive = [];
        for (let i = 0; i < this.synapses.length; i++) {
          if (this.synapses[i].alive) alive.push(this.synapses[i]);
        }
        this._aliveSyns = alive;
        this._aliveDirty = false;
      }
      const aliveSyns = this._aliveSyns;
      const S = aliveSyns.length;
      const hasDopamine = learn && (this.dopamine > 1e-4 || this.dopamine < -1e-4);
      const useSTP = this.useSTP;
      const stpRecD = this.dt / this.stpTauD;
      const stpRecF = this.dt / this.stpTauF;
      const stpU0 = this.stpU0;
      const lrDop = this.lrMod * this.dopamine;
      const eligDecay = this.eligDecay;
      const eligSlowDecay = this.eligSlowDecay;
      const eligSlowMix = this.eligSlowMix;
      const useSTC = this.useSTC;
      const tagDecay = this.tagDecay;
      const anchorDrift = this.anchorDrift;
      const metaStrength = this.metaStrength;
      const posDopamine = this.dopamine > 0.15;

      for (let sIdx = 0; sIdx < S; sIdx++) {
        const s = aliveSyns[sIdx];
        s.age++;
        if (s.activity > 1e-5) s.activity *= 0.992; else s.activity = 0;
        if (useSTC) {
          if (s.tag > 1e-4) s.tag *= tagDecay; else s.tag = 0;
          if (learn && s.plastic && !s.modulatory && s.consol > 0.15 && s.tag < 0.08) {
            s.w += (s.wBase - s.w) * (anchorDrift * s.consol);
          }
        }
        if (useSTP) {
          s.x += (1.0 - s.x) * stpRecD;
          s.u += (stpU0 - s.u) * stpRecF;
        }
        if (s.modulatory && (s.e !== 0 || s.eSlow !== 0)) {
          const effE = (this.dopamine > 0 && s.e > 1e-6)
            ? s.e * (1.0 + eligSlowMix * Math.min(1.5, s.eSlow || 0))
            : s.e;
          if (hasDopamine && (effE > 1e-6 || effE < -1e-6)) {
            const meta = useSTC ? (1.0 - 0.25 * (s.consol || 0)) : 1.0;
            const ratio = s.w / (s.wMax + 1e-9);
            const softTop = (lrDop * effE > 0 && ratio > 0.80) ? Math.max(0.15, 1.0 - (ratio - 0.80) * 4.0) : 1.0;
            const delta = lrDop * effE * meta * softTop;
            let nw = s.w + delta;
            if (nw < 0) nw = 0;
            else if (nw > s.wMax) nw = s.wMax;
            s.w = nw;
            if (useSTC) {
              const tagBump = Math.min(0.45, Math.abs(delta) * 2.5);
              s.tag = s.tag + tagBump > 1.0 ? 1.0 : s.tag + tagBump;
              if (posDopamine && s.tag > 0.08) {
                s.wBase += (s.w - s.wBase) * (0.15 * s.tag);
                s.consol = s.consol + 0.06 * s.tag > 1.0 ? 1.0 : s.consol + 0.06 * s.tag;
              }
            }
          }
          s.e *= eligDecay;
          if (s.e < 1e-7 && s.e > -1e-7) s.e = 0;
          if (s.eSlow) {
            s.eSlow *= eligSlowDecay;
            if (s.eSlow < 1e-7 && s.eSlow > -1e-7) s.eSlow = 0;
          }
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
          let arriveSlot = slot + s.delay; if (arriveSlot >= ringSize) arriveSlot -= ringSize;
          this._delayBuffer[s.post][arriveSlot] += current;
          s.activity = Math.min(5.0, s.activity + 0.25);

          // STDP pré-synaptique : si post a déjà déchargé récemment -> LTD
          // (Pour R-STDP modulée, la trace d'éligibilité reste non-négative afin que
          //  dopamine < 0 déprime toujours les synapses causales au lieu de les renforcer)
          if (learn && s.plastic && preNeuron.type === 'E') {
            const postNeuron = this.neurons[s.post];
            if (postNeuron.xPost > 1e-4) {
              const meta = useSTC ? (1.0 - metaStrength * (s.consol || 0)) : 1.0;
              const softLow = Math.max(0.15, s.w / (s.wMax + 1e-9));
              const bcmLtd = useBCM && postNeuron.homeostatic
                ? (postNeuron.avgRate > (postNeuron.bcmTheta || 0.05) * 1.3 ? 1.15 : 0.85)
                : 1.0;
              const dw = -this.aMinus * postNeuron.xPost * meta * softLow * bcmLtd;
              if (s.modulatory) {
                s.e = Math.max(0, s.e + dw * 0.25);
              } else {
                let nwLtd = clamp(s.w + dw, 0.0, s.wMax);
                if (useSTC && (s.consol || 0) > 0.25 && s.wBase > 0) {
                  const floor = s.wBase * (0.70 + 0.22 * s.consol);
                  if (nwLtd < floor && s.w >= floor * 0.95) nwLtd = floor;
                }
                s.w = nwLtd;
                if (useSTC) {
                  const tb = Math.min(0.25, Math.abs(dw) * 3.0);
                  s.tag = s.tag + tb > 1.0 ? 1.0 : s.tag + tb;
                }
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
              const postNeuron = this.neurons[post];
              const causalDt = Math.max(0, Math.abs(dtSpike - s.delay));
              const causalTrace = causalDt < this._causalExpTable.length ? this._causalExpTable[causalDt] : Math.exp(-causalDt / this.tauPlus);
              const tripletBoost = 1.0 + this.aTriplet * Math.min(1.5, postNeuron.xPostSlow || 0);
              s.activity = Math.min(5.0, s.activity + 0.5);
              if (s.modulatory) {
                const dwMod = this.aPlus * causalTrace * (1.0 + 0.20 * Math.min(1.5, postNeuron.xPostSlow || 0));
                s.e = clamp(s.e + dwMod, -this.eligMax, this.eligMax);
                s.eSlow = clamp((s.eSlow || 0) + dwMod * 0.45, -this.eligMax, this.eligMax);
                if (useSTC) {
                  const tb = Math.min(0.25, Math.abs(dwMod) * 3.0);
                  s.tag = s.tag + tb > 1.0 ? 1.0 : s.tag + tb;
                }
              } else {
                const meta = useSTC ? (1.0 - metaStrength * (s.consol || 0) * 0.75) : 1.0;
                const rW = s.w / (s.wMax + 1e-9);
                const headroom = rW >= 0.93 ? 0.0 : Math.max(0.05, 1.0 - 0.95 * rW * rW);
                const bcmLtp = useBCM && postNeuron.homeostatic
                  ? (postNeuron.avgRate > (postNeuron.bcmTheta || 0.05) * 2.2 ? 0.70 : 1.08)
                  : 1.0;
                const dw = this.aPlus * causalTrace * tripletBoost * headroom * bcmLtp * meta;
                s.w = clamp(s.w + dw, 0.0, s.wMax);
                if (useSTC) {
                  const tb = Math.min(0.45, Math.abs(dw) * 4.5);
                  s.tag = s.tag + tb > 1.0 ? 1.0 : s.tag + tb;
                }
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
        const effE = s.e + this.eligSlowMix * (s.eSlow || 0);
        if (Math.abs(effE) > 1e-6) {
          const meta = this.useSTC ? (1.0 - this.metaStrength * (s.consol || 0) * 0.5) : 1.0;
          const softTop = reward * effE > 0 ? Math.max(0.12, 1.0 - 0.85 * (s.w / (s.wMax + 1e-9))) : 1.0;
          const delta = this.lrMod * reward * effE * meta * softTop;
          s.w = clamp(s.w + delta, 0.0, s.wMax);
          if (this.useSTC) {
            s.tag = clamp((s.tag || 0) + Math.min(0.45, Math.abs(delta) * 2.5), 0, 1);
          }
        }
      }
      if (this.useSTC && reward > 0.15) {
        this.captureTaggedSynapses(Math.min(1.0, reward));
      }
    }

    /**
     * Synaptic Tagging & Capture (STC — PRP) : consolide les synapses taguées vers leur ancre lente wBase.
     */
    captureTaggedSynapses(prpStrength) {
      const prp = clamp(prpStrength !== undefined ? prpStrength : 0.8, 0.05, 1.5);
      let captured = 0;
      let consolSum = 0;
      let plasticCount = 0;
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive || !s.plastic) continue;
        plasticCount++;
        if ((s.tag || 0) >= 0.05) {
          const alpha = clamp(this.consolLr * prp * s.tag, 0.05, 0.85);
          const effAlpha = (s.consol || 0) < 0.05 ? Math.max(0.75, alpha) : alpha;
          s.wBase = clamp((s.wBase !== undefined ? s.wBase : s.w) + (s.w - (s.wBase !== undefined ? s.wBase : s.w)) * effAlpha, 0.0, s.wMax);
          s.consol = clamp((s.consol || 0) + alpha * 0.85, 0.0, 1.0);
          s.tag *= 0.5;
          captured++;
        }
        consolSum += (s.consol || 0);
      }
      return {
        captured,
        meanConsolidation: plasticCount > 0 ? round4(consolSum / plasticCount) : 0
      };
    }

    /**
     * Consolidation synaptique de sommeil (STC) : capture les tags, recentre les poids consolidés
     * et réduit doucement le bruit non tagué (downscaling homéostatique).
     */
    consolidateSynapses(opts) {
      const o = opts || {};
      const cap = this.captureTaggedSynapses(o.prpStrength !== undefined ? o.prpStrength : 0.9);
      let relaxed = 0;
      let downscaled = 0;
      const noiseFloor = Math.max(0.02, this.pruneThreshold * 2.5);
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive || !s.plastic) continue;
        if ((s.tag || 0) < 0.05) {
          if ((s.consol || 0) > 0.1) {
            s.w = clamp(s.w + ((s.wBase !== undefined ? s.wBase : s.w) - s.w) * 0.25, 0.0, s.wMax);
            relaxed++;
          } else if (s.w < noiseFloor && s.activity < 0.05) {
            s.w *= 0.92;
            downscaled++;
          }
        }
      }
      return {
        captured: cap.captured,
        relaxed,
        downscaled,
        meanConsolidation: cap.meanConsolidation
      };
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
      if (factor < 1.0 && this.useSTC) {
        for (let i = 0; i < activeSyns.length; i++) {
          const s = activeSyns[i];
          const protect = 0.78 * (s.consol || 0);
          const effFactor = factor + (1.0 - factor) * protect;
          s.w = clamp(s.w * effFactor, 0.0, s.wMax);
        }
      } else {
        for (let i = 0; i < activeSyns.length; i++) {
          activeSyns[i].w = clamp(activeSyns[i].w * factor, 0.0, activeSyns[i].wMax);
        }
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
        if (s.plastic && s.age >= this.pruneMinAge && s.w < this.pruneThreshold && s.activity < 0.08 && (s.consol || 0) < 0.25 && (s.tag || 0) < 0.15) {
          s.alive = false; this._aliveDirty = true;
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
        // Sauvetage des neurones affamés (< 2 synapses entrantes plastiques vivantes)
        if (created < maxNewPerCycle && aliveCount < this.maxSynapses && preCands.length > 0) {
          for (let i = 0; i < this.neurons.length && created < maxNewPerCycle && aliveCount < this.maxSynapses; i++) {
            const n = this.neurons[i];
            if (n.group !== rule.postGroup || n.type !== 'E') continue;
            const ins = this._inSyn[i];
            let aliveIn = 0;
            for (let k = 0; k < ins.length; k++) {
              const s = this.synapses[ins[k]];
              if (s && s.alive && s.plastic) aliveIn++;
            }
            if (aliveIn === 0) {
              const pre = preCands[this.rng.int(0, preCands.length - 1)];
              if (pre === i) continue;
              const delay = this.rng.int(rule.delayMin || 1, rule.delayMax || 3);
              if (!this._synMap.has(pre + ':' + i + ':' + delay)) {
                this.addSynapse(pre, i, {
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
      const homeo = this.getHomeostasisMetrics();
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
        totalSpikes: this.stats.totalSpikes,
        homeostasisDrift: homeo.homeostasisDrift,
        meanAdaptation: homeo.meanAdaptation,
        silentNeurons: homeo.silentNeurons,
        saturatedNeurons: homeo.saturatedNeurons
      };
    }

    /** Métriques biologiques d'homéostasie & d'adaptation de seuil (SFA). */
    getHomeostasisMetrics() {
      const N = this.neurons.length;
      if (N === 0) {
        return { homeostasisDrift: 0, meanAdaptation: 0, silentNeurons: 0, saturatedNeurons: 0 };
      }
      let driftSum = 0;
      let adaptSum = 0;
      let silentNeurons = 0;
      let saturatedNeurons = 0;
      const satThresh = Math.max(0.18, this.targetRate * 3.5);
      for (let i = 0; i < N; i++) {
        const n = this.neurons[i];
        driftSum += Math.abs(n.avgRate - this.targetRate);
        adaptSum += (n.sfa || 0) + Math.max(0, n.theta || 0);
        if (n.avgRate < 0.0005) silentNeurons++;
        else if (n.avgRate > satThresh) saturatedNeurons++;
      }
      return {
        homeostasisDrift: round4(driftSum / N),
        meanAdaptation: round4(adaptSum / N),
        silentNeurons,
        saturatedNeurons
      };
    }

    /** Récupération accélérée de la fatigue/adaptation (SFA + theta) pendant le sommeil. */
    recoverSleepAdaptation(factor) {
      const k = clamp(factor !== undefined ? factor : 0.55, 0.1, 0.9);
      let recovered = 0;
      let afterSfa = 0;
      let afterTheta = 0;
      const N = this.neurons.length;
      for (let i = 0; i < N; i++) {
        const n = this.neurons[i];
        const prevSfa = n.sfa || 0;
        const prevTheta = n.theta || 0;
        n.sfa = prevSfa * (1 - k);
        n.theta = prevTheta * (1 - k * 0.65);
        recovered += Math.abs(prevSfa - n.sfa) + Math.abs(prevTheta - n.theta);
        afterSfa += n.sfa;
        afterTheta += Math.abs(n.theta);
      }
      return {
        adaptationRecovered: round4(N > 0 ? recovered / N : 0),
        meanSfaAfter: round4(N > 0 ? afterSfa / N : 0),
        meanThetaAfter: round4(N > 0 ? afterTheta / N : 0)
      };
    }

    /**
     * Élagage synaptique intelligent (sommeil) :
     * Supprime les synapses plastiques bruitées sous minWeight tout en préservant
     * au moins keepMinPerNeuron connexions sortantes les plus fortes par neurone.
     */
    pruneWeakSynapses(opts) {
      const o = opts || {};
      const minWeight = o.minWeight !== undefined ? o.minWeight : Math.max(0.02, this.pruneThreshold * 1.4);
      const keepMin = o.keepMinPerNeuron !== undefined ? o.keepMinPerNeuron : 2;
      const maxPrune = o.maxPrune !== undefined ? o.maxPrune : 48;
      let pruned = 0;
      let kept = 0;

      for (let pre = 0; pre < this._outSyn.length && pruned < maxPrune; pre++) {
        const outs = this._outSyn[pre];
        if (!outs || outs.length <= keepMin) continue;
        const aliveList = [];
        for (let k = 0; k < outs.length; k++) {
          const s = this.synapses[outs[k]];
          if (s && s.alive) aliveList.push(s);
        }
        if (aliveList.length <= keepMin) continue;
        aliveList.sort((a, b) => b.w - a.w);
        for (let idx = keepMin; idx < aliveList.length && pruned < maxPrune; idx++) {
          const s = aliveList[idx];
          if (s.plastic && s.w < minWeight && s.activity < 0.15 && (s.consol || 0) < 0.25 && (s.tag || 0) < 0.35) {
            s.alive = false;
            this._synMap.delete(s.pre + ':' + s.post + ':' + s.delay);
            this.stats.pruned++;
            this._aliveDirty = true;
            pruned++;
          } else {
            kept++;
          }
        }
      }
      let aliveAfter = 0;
      for (let i = 0; i < this.synapses.length; i++) if (this.synapses[i].alive) aliveAfter++;
      return { pruned, kept, aliveAfter };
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

    /** Diagnostics complets de santé synaptique SNN (STC, saturation, entropie, métaplasticité). */
    getSynapticHealth() {
      let totalPlastic = 0;
      let consolidatedCount = 0;
      let taggedCount = 0;
      let labileCount = 0;
      let silentCount = 0;
      let saturatedCount = 0;
      let consolSum = 0;
      let metaSum = 0;
      const bins = [0, 0, 0, 0, 0, 0, 0, 0];
      const entBins = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive || !s.plastic) continue;
        totalPlastic++;
        const ratio = clamp(s.w / (s.wMax + 1e-9), 0, 1);
        const consol = s.consol || 0;
        const tag = s.tag || 0;
        consolSum += consol;
        metaSum += (1.0 - this.metaStrength * consol);
        if (ratio >= 0.95) saturatedCount++;
        if (s.w < 0.008) silentCount++;
        else if (consol >= 0.20) consolidatedCount++;
        else if (tag >= 0.10) taggedCount++;
        else labileCount++;
        bins[Math.min(7, Math.floor(ratio * 8))]++;
        entBins[Math.min(9, Math.floor(ratio * 10))]++;
      }

      let weightEntropy = 0;
      if (totalPlastic > 0) {
        for (let b = 0; b < 10; b++) {
          if (entBins[b] > 0) {
            const p = entBins[b] / totalPlastic;
            weightEntropy -= p * Math.log2(p);
          }
        }
      }
      const satFrac = totalPlastic > 0 ? saturatedCount / totalPlastic : 0;
      const silentFrac = totalPlastic > 0 ? silentCount / totalPlastic : 0;
      const meanConsolidation = totalPlastic > 0 ? consolSum / totalPlastic : 0;
      const meanMetaplasticity = totalPlastic > 0 ? metaSum / totalPlastic : 1;
      // Score composite [0..100] : pénalise saturation & silence excessif, valorise entropie & consolidation
      const entScore = clamp(weightEntropy / 2.6, 0, 1);
      const healthScore = totalPlastic === 0 ? 100 : Math.round(clamp(
        100 * (0.40 * (1 - satFrac) + 0.25 * (1 - Math.min(1, silentFrac * 1.2)) + 0.20 * entScore + 0.15 * Math.min(1, meanConsolidation * 1.8 + 0.25)),
        0, 100
      ));
      return {
        totalPlastic,
        consolidatedCount,
        taggedCount,
        labileCount,
        silentCount,
        saturatedCount,
        meanConsolidation: round4(meanConsolidation),
        meanMetaplasticity: round4(meanMetaplasticity),
        weightEntropy: round4(weightEntropy),
        healthScore,
        bins
      };
    }

    toJSON() {
      const aliveSyns = [];
      for (let i = 0; i < this.synapses.length; i++) {
        const s = this.synapses[i];
        if (!s.alive) continue;
        const r3 = v => Math.round(v * 1000) / 1000;
        const r4 = v => Math.round(v * 10000) / 10000;
        const wb = r3(s.wBase !== undefined ? s.wBase : s.w);
        const co = r3(s.consol || 0);
        const tg = r3(s.tag || 0);
        const es = r3(s.eSlow || 0);
        // v1.14 : sérialisation STC complète sans seuil + coupe des zéros finaux (compatible fromJSON)
        const row = [
          s.pre, s.post, s.w, s.wMax === this.wMax ? 0 : s.wMax, s.delay,
          s.plastic ? 1 : 0, s.modulatory ? 1 : 0,
          Math.abs(s.u - this.stpU0) < 1e-4 ? 0 : r3(s.u), r3(s.x), r3(s.e), r3(s.activity), s.age
        ];
        if (es !== 0) row.push(wb, co, tg, es);
        else if (tg !== 0) row.push(wb, co, tg);
        else if (co !== 0) row.push(wb, co);
        else if (Math.abs(wb - s.w) > 1e-4) row.push(wb);
        aliveSyns.push(row);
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
          rasterWindow: this.rasterWindow,
          useSTC: this.useSTC, tauTag: this.tauTag, anchorDrift: this.anchorDrift,
          consolLr: this.consolLr, metaStrength: this.metaStrength,
          useBCM: this.useBCM, bcmLr: this.bcmLr, tauPostSlow: this.tauPostSlow,
          aTriplet: this.aTriplet, tauEligSlow: this.tauEligSlow, eligSlowMix: this.eligSlowMix
        },
        tickCount: this.tickCount,
        dopamine: this.dopamine,
        stats: { ...this.stats },
        sproutRules: this.sproutRules.map(r => ({ ...r })),
        neuronsFormat: 'tuple-v18',
        neurons: this.neurons.map(n => {
          const base = [
            n.id, n.type, n.group,
            round4(n.v), round4(n.vPeak), n.vBase,
            round4(n.theta), round4(n.sfa || 0),
            n.refrac, round4(n.xPre), round4(n.xPost),
            n.lastSpikeTick, round4(n.avgRate),
            n.homeostatic ? 1 : 0
          ];
          const bcm = n.bcmTheta !== undefined ? n.bcmTheta : this.targetRate;
          if (Math.abs(bcm - this.targetRate) > 0.002 || (n.xPostSlow || 0) > 0.002) {
            base.push(round4(bcm), round4(n.xPostSlow || 0));
          }
          return base;
        }),
        delayBuffer: this._delayBuffer.map(arr => {
          let nonZero = false;
          for (let k = 0; k < arr.length; k++) { if (arr[k] !== 0) { nonZero = true; break; } }
          if (!nonZero) return 0;
          const out = new Array(arr.length);
          for (let k = 0; k < arr.length; k++) out[k] = round4(arr[k]);
          return out;
        }),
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
        const raw = data.neurons[i];
        if (Array.isArray(raw)) {
          net.addNeuron({
            type: raw[1], group: raw[2], vBase: raw[5], theta: raw[6], sfa: raw[7] || 0,
            homeostatic: !!raw[13],
            bcmTheta: raw.length > 14 ? raw[14] : net.targetRate,
            xPostSlow: raw.length > 15 ? raw[15] : 0
          });
          const nn = net.neurons[i];
          nn.id = raw[0]; nn.v = raw[3]; nn.vPeak = raw[4]; nn.refrac = raw[8];
          nn.xPre = raw[9]; nn.xPost = raw[10]; nn.lastSpikeTick = raw[11]; nn.avgRate = raw[12];
        } else {
          net.addNeuron({ type: raw.type, group: raw.group, vBase: raw.vBase, theta: raw.theta, homeostatic: raw.homeostatic });
          Object.assign(net.neurons[i], raw);
          if (typeof net.neurons[i].sfa !== 'number') net.neurons[i].sfa = 0;
        }
        if (data.delayBuffer && Array.isArray(data.delayBuffer[i])) {
          net._delayBuffer[i] = Float64Array.from(data.delayBuffer[i]);
        }
      }
      for (let i = 0; i < data.synapses.length; i++) {
        const a = data.synapses[i];
        const idx = net.addSynapse(a[0], a[1], {
          w: a[2], wMax: a[3] || net.wMax, delay: a[4],
          plastic: !!a[5], modulatory: !!a[6],
          wBase: a.length >= 13 ? a[12] : a[2],
          consol: a.length >= 14 ? a[13] : 0,
          tag: a.length >= 15 ? a[14] : 0,
          eSlow: a.length >= 16 ? a[15] : 0
        });
        const s = net.synapses[idx];
        s.u = a[7] || net.stpU0; s.x = a[8]; s.e = a[9]; s.activity = a[10]; s.age = a[11];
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
      this.maxVocab = o.maxVocab || 8000;
      this.evictedCount = 0;
      this._touchSeq = 0;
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
        maxSynapses: o.maxSynapses || 96000,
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
        wMax: 0.55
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

    _findTokenEntry(nid) {
      for (let i = 0; i < this.idToToken.length; i++) {
        if (this.idToToken[i].nid === nid) return this.idToToken[i];
      }
      return null;
    }

    /** Protège explicitement des tokens importants (Pack FR, mots enseignés par l'utilisateur). */
    protectTokens(textOrTokens) {
      const toks = Array.isArray(textOrTokens) ? textOrTokens : SequenceLearner.tokenize(String(textOrTokens || ''));
      for (let i = 0; i < toks.length; i++) {
        const nid = this.tokenToId.get(toks[i]);
        if (nid !== undefined) {
          const entry = this._findTokenEntry(nid);
          if (entry) entry.protected = true;
        }
      }
    }

    /** Calcule le score de rétention d'un mot (fréquence + consolidation STC + force & degré synaptiques). */
    _scoreTokenEntry(entry) {
      const nid = entry.nid;
      let maxConsol = 0;
      let sumW = 0;
      let degree = 0;
      const outs = this.net._outSyn[nid] || [];
      for (let i = 0; i < outs.length; i++) {
        const s = this.net.synapses[outs[i]];
        if (s && s.alive && s.plastic) {
          degree++;
          sumW += s.w;
          if (s.consol > maxConsol) maxConsol = s.consol;
        }
      }
      const ins = this.net._inSyn[nid] || [];
      for (let i = 0; i < ins.length; i++) {
        const s = this.net.synapses[ins[i]];
        if (s && s.alive && s.plastic) {
          degree++;
          sumW += s.w;
          if (s.consol > maxConsol) maxConsol = s.consol;
        }
      }
      return (entry.uses || 0) * 1.5 + maxConsol * 10.0 + sumW * 2.0 + Math.min(degree, 24) * 0.25;
    }

    /** Détache proprement toutes les synapses plastiques d'un neurone-mot évincé (0 indice pendant). */
    _detachTokenNeuron(nid) {
      const net = this.net;
      const removeFromArr = (arr, val) => {
        for (let k = arr.length - 1; k >= 0; k--) {
          if (arr[k] === val) arr.splice(k, 1);
        }
      };
      const killSyn = (idx) => {
        const s = net.synapses[idx];
        if (!s || !s.alive) return;
        // Conserve l'inhibition latérale fixe E <-> I du neurone réutilisé
        if (!s.plastic && (s.pre === this.inhibId || s.post === this.inhibId)) return;
        s.alive = false;
        s.w = 0;
        s.wBase = 0;
        s.consol = 0;
        s.tag = 0;
        s.e = 0;
        s.eSlow = 0;
        net._synMap.delete(s.pre + ':' + s.post + ':' + s.delay);
        if (s.pre !== nid && net._outSyn[s.pre]) removeFromArr(net._outSyn[s.pre], idx);
        if (s.post !== nid && net._inSyn[s.post]) removeFromArr(net._inSyn[s.post], idx);
      };

      const outsCopy = (net._outSyn[nid] || []).slice();
      for (let i = 0; i < outsCopy.length; i++) killSyn(outsCopy[i]);
      net._outSyn[nid] = (net._outSyn[nid] || []).filter(idx => net.synapses[idx] && net.synapses[idx].alive);

      const insCopy = (net._inSyn[nid] || []).slice();
      for (let i = 0; i < insCopy.length; i++) killSyn(insCopy[i]);
      net._inSyn[nid] = (net._inSyn[nid] || []).filter(idx => net.synapses[idx] && net.synapses[idx].alive);

      net._aliveDirty = true;
      const n = net.neurons[nid];
      if (n) {
        n.v = 0; n.vPeak = 0; n.theta = 0; n.sfa = 0; n.refrac = 0;
        n.xPre = 0; n.xPost = 0; n.xPostSlow = 0; n.avgRate = 0; n.lastSpikeTick = -9999;
      }
      if (net._delayBuffer[nid]) net._delayBuffer[nid].fill(0);
    }

    /** Évince le mot non protégé le moins consolidé/utile et réutilise son neurone sans décaler aucun indice. */
    _evictLowestValueToken(newToken, isProtected) {
      const seqNow = ++this._touchSeq;
      const graceWindow = Math.min(16, Math.max(2, Math.floor(this.maxVocab / 3)));
      const pickVictim = (skipRecent) => {
        let bestIdx = -1;
        let bestScore = Infinity;
        for (let i = 0; i < this.idToToken.length; i++) {
          const e = this.idToToken[i];
          if (!e || e.protected) continue;
          if (skipRecent && (e._touched || 0) >= seqNow - graceWindow) continue;
          const sc = this._scoreTokenEntry(e);
          if (sc < bestScore) {
            bestScore = sc;
            bestIdx = i;
          }
        }
        return bestIdx;
      };
      let bestIdx = pickVictim(true);
      if (bestIdx < 0) bestIdx = pickVictim(false);
      if (bestIdx < 0) return -1;
      const victim = this.idToToken[bestIdx];
      const reuseNid = victim.nid;
      this._detachTokenNeuron(reuseNid);
      this.tokenToId.delete(victim.token);
      this.tokenToId.set(newToken, reuseNid);
      this.idToToken[bestIdx] = { token: newToken, nid: reuseNid, uses: 1, protected: !!isProtected, _touched: seqNow };
      this.evictedCount = (this.evictedCount || 0) + 1;
      return reuseNid;
    }

    _ensureToken(token, opts) {
      const isProtected = !!(opts && opts.protected);
      if (this.tokenToId.has(token)) {
        const nid = this.tokenToId.get(token);
        const entry = this._findTokenEntry(nid);
        if (entry) {
          entry.uses = (entry.uses || 0) + 1;
          entry._touched = ++this._touchSeq;
          if (isProtected) entry.protected = true;
        }
        return nid;
      }
      if (this.idToToken.length >= this.maxVocab) {
        return this._evictLowestValueToken(token, isProtected);
      }
      const nid = this.net.addNeuron({ type: 'E', group: 'token', vBase: 1.55, homeostatic: true });
      this.tokenToId.set(token, nid);
      this.idToToken.push({ token, nid, uses: 1, protected: isProtected, _touched: ++this._touchSeq });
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
    predictNext(contextTextOrTokens, topK, tempOpt) {
      const k = topK || 5;
      const temp = clamp(tempOpt !== undefined ? Number(tempOpt) : 0.55, 0.15, 2.0);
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
      if (tokens.length === 0) return { tokensProcessed: 0, vocabSize: this.idToToken.length, meanSurprise: this.lastSurprise, newSynapses: 0, reinforcedTransitions: 0, stcCaptured: 0 };

      const synBefore = this.net.synapses.length;
      let surpriseSum = 0;
      let surpriseCount = 0;
      let reinforcedTransitions = 0;

      for (let ep = 0; ep < epochs; ep++) {
        this.net.resetActivity();
        let prevId = -1;
        let prev2Id = -1;

        for (let i = 0; i < tokens.length; i++) {
          const nid = this._ensureToken(tokens[i], o.protected ? { protected: true } : undefined);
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
            reinforcedTransitions++;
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

      // Consolidation STC (modulée par la nouveauté / surprise) pour ancrer les séquences contre l'oubli catastrophique
      let stcCaptured = 0;
      const meanS = surpriseCount > 0 ? surpriseSum / surpriseCount : this.lastSurprise;
      if (tokens.length >= 3 && (epochs >= 2 || meanS > 0.35 || o.prpStrength)) {
        const prp = o.prpStrength !== undefined
          ? clamp(Number(o.prpStrength), 0.2, 1.4)
          : (epochs >= 3 ? 0.75 : 0.45);
        const capRes = this.net.captureTaggedSynapses(prp);
        stcCaptured = (capRes && typeof capRes.captured === 'number') ? capRes.captured : (typeof capRes === 'number' ? capRes : 0);
      }

      return {
        tokensProcessed: tokens.length * epochs,
        vocabSize: this.idToToken.length,
        meanSurprise: meanS,
        newSynapses: Math.max(0, this.net.synapses.length - synBefore),
        reinforcedTransitions,
        stcCaptured
      };
    }

    /** Mots français qui introduisent légitimement un infinitif juste après eux. */
    static precedesInfinitive(word) {
      if (!word) return false;
      const w = String(word).toLowerCase().replace(/^['’]+|['’]+$/g, '');
      if (/[’']$/.test(String(word)) && /^(d|n|s|l|m|t|j|qu)[’']$/i.test(String(word))) return true;
      const PRE_INF = new Set([
        'pour', 'de', 'à', 'sans', 'avant', 'après', 'par', 'en',
        'peux', 'peut', 'peuvent', 'pouvons', 'pouvez', 'pouvais', 'pouvait',
        'veux', 'veut', 'veulent', 'voulons', 'voulez', 'voudrais', 'voudrait',
        'dois', 'doit', 'doivent', 'devons', 'devez', 'devrais', 'devrait',
        'vais', 'va', 'vont', 'allons', 'allez', 'allais', 'allait',
        'aime', 'aimes', 'aiment', 'aimons', 'aimez', 'adore', 'préfère',
        'sais', 'sait', 'savent', 'savons', 'savez', 'ose', 'osent',
        'viens', 'vient', 'viennent', 'faut', 'semble', 'paraît',
        'laisse', 'fais', 'fait', 'font', 'commence', 'continue',
        'essaie', 'tente', 'cherche', 'apprends', 'apprend', 'apprennent',
        'réussit', 'choisit', 'décide', 'souhaite', 'espère', 'pense',
        'croit', 'rêve', 'envie', 'besoin', 'temps', 'façon', 'manière',
        'ne', 'pas', 'plus', 'jamais', 'bien', 'mieux', 'tout', 'se', 'me', 'te', 'le', 'la', 'les', 'lui', 'leur', 'y'
      ]);
      return PRE_INF.has(w);
    }

    /** Heuristique légère détectant un infinitif français probable (-er, -ir, -re, -oir) hors noms courants. */
    static isLikelyFrenchInfinitive(word) {
      if (!word || typeof word !== 'string') return false;
      const w = word.toLowerCase().replace(/^[^a-zà-öø-ÿ]+|[^a-zà-öø-ÿ]+$/g, '');
      if (w.length < 4) return false;
      if (!/(er|ir|re|oir)$/.test(w)) return false;
      const NOT_INFINITIVE = new Set([
        'mer', 'fer', 'ver', 'air', 'chair', 'hiver', 'enfer', 'soir', 'espoir', 'miroir', 'couloir', 'terroir', 'manoir', 'tiroir', 'trottoir',
        'pouvoir', 'savoir', 'devoir', 'plaisir', 'loisir', 'souvenir', 'avenir', 'désir', 'saphir',
        'cœur', 'fleur', 'heure', 'terre', 'pierre', 'verre', 'guerre', 'mère', 'père', 'frère', 'lumière', 'matière', 'rivière', 'frontière', 'manière', 'prière', 'carrière', 'barrière',
        'arbre', 'ombre', 'nombre', 'membre', 'chambre', 'octobre', 'novembre', 'décembre', 'centre', 'ventre', 'montre', 'rencontre', 'lettre', 'fenêtre', 'maître', 'titre', 'vitre', 'litre', 'filtre', 'chapitre', 'ministre', 'orchestre', 'spectre',
        'cadre', 'ordre', 'poudre', 'foudre', 'sucre', 'encre', 'ancre', 'tigre', 'livre', 'cuivre', 'givre', 'pauvre', 'œuvre', 'autre', 'notre', 'votre', 'quatre', 'entre', 'contre', 'outre', 'encore',
        'papier', 'cahier', 'quartier', 'métier', 'sentier', 'panier', 'grenier', 'escalier', 'atelier', 'clavier', 'dossier', 'fichier', 'bouclier', 'chevalier', 'palier', 'collier', 'oreiller', 'conseiller', 'écolier', 'foyer', 'loyer', 'acier', 'glacier', 'sorcier', 'officier', 'policier', 'boucher', 'rocher', 'clocher', 'plancher', 'berger', 'danger', 'étranger', 'passager', 'messager', 'potager', 'verger',
        'moteur', 'ordinateur', 'capteur', 'docteur', 'secteur', 'facteur', 'acteur', 'auteur', 'lecteur', 'directeur', 'professeur', 'serveur', 'valeur', 'chaleur', 'couleur', 'douleur', 'humeur', 'rumeur', 'odeur', 'saveur', 'faveur', 'vapeur', 'peur', 'sœur', 'meilleur', 'navigateur', 'générateur',
        'dîner', 'goûter', 'souper', 'déjeuner', 'cancer', 'laser', 'radar', 'bazar', 'dollar', 'super', 'hyper', 'inter', 'cyber', 'leader', 'cluster',
        'culture', 'nature', 'figure', 'mesure', 'lecture', 'écriture', 'peinture', 'sculpture', 'architecture', 'aventure', 'voiture', 'toiture', 'ceinture', 'couverture', 'ouverture', 'fermeture', 'température', 'littérature', 'créature', 'signature', 'structure', 'procédure', 'bordure', 'verdure', 'allure', 'gravure', 'armure', 'coiffure', 'chaussure', 'nourriture', 'fracture', 'facture', 'capture', 'rupture', 'couture', 'monture', 'posture', 'teinture', 'reliure',
        'libre', 'calibre', 'équilibre', 'fibre', 'sabre', 'marbre', 'timbre', 'sombre', 'sobre', 'propre', 'tendre', 'cendre', 'cidre', 'sûre', 'pure', 'dure', 'mûre', 'aire', 'paire', 'chaire', 'foire', 'gloire', 'histoire', 'mémoire', 'victoire', 'territoire', 'laboratoire', 'observatoire', 'répertoire', 'trajectoire', 'accessoire', 'provisoire', 'obligatoire', 'primaire', 'secondaire', 'solaire', 'polaire', 'lunaire', 'stellaire', 'nucléaire', 'cellulaire', 'moléculaire', 'populaire', 'ordinaire', 'extraordinaire', 'imaginaire', 'vocabulaire', 'dictionnaire', 'commentaire', 'documentaire', 'planétaire', 'sanitaire', 'militaire', 'littéraire', 'nécessaire', 'contraire', 'salaire', 'adversaire', 'anniversaire', 'partenaire', 'millénaire', 'centenaire', 'exemplaire', 'formulaire', 'circulaire', 'triangulaire', 'rectangulaire', 'sphère', 'atmosphère', 'magnétosphère', 'hémisphère', 'stratosphère', 'biosphère', 'mystère', 'critère', 'caractère', 'monastère', 'cimetière', 'derrière', 'première', 'dernière', 'entière', 'fière', 'chère', 'claire', 'noire', 'sombre', 'ère', 'pire', 'sire', 'cire', 'lyre', 'navire', 'empire', 'vampire', 'satire', 'martyre', 'sourire', 'élixir', 'martyr', 'soupir', 'nadir', 'émir', 'vizir', 'fakir', 'tapir', 'menhir', 'kefir'
      ]);
      if (NOT_INFINITIVE.has(w)) return false;
      if (/(aire|oire|ure|ère|eur|ier)$/.test(w) && !/(crier|plier|trier|prier|lier|nier|scier|fier|étudier|oublier|publier|copier|varier|marier|envier|confier|défier|vérifier|modifier|clarifier|simplifier|multiplier|identifier|amplifier|justifier|notifier|planifier|qualifier|rectifier|unifier|remercier|apprécier|associer|négocier|initier|expédier|remédier|étirer|attirer|retirer|respirer|inspirer|expirer|admirer|désirer|durer|mesurer|assurer|rassurer|capturer|structurer|facturer|mûrir|guérir|nourrir|périr|chérir|fleurir|courir|mourir|ouvrir|couvrir|découvrir|offrir|souffrir)$/.test(w)) {
        return false;
      }
      return true;
    }

    /**
     * Nettoyage grammatical français léger pour les sorties libres SNN (sans LLM externe).
     */
    static cleanFreeTokens(tokens) {
      if (!Array.isArray(tokens) || tokens.length === 0) return '';
      const DANGLING_FR = new Set([
        'le', 'la', 'les', 'de', 'du', 'des', 'un', 'une', 'et', 'ou', 'à', 'en', 'pour',
        'avec', 'dans', 'sur', 'par', 'qui', 'que', 'ne', 'se', 'ce', 'ces', 'cet', 'cette',
        'au', 'aux', 'mais', 'donc', 'or', 'ni', 'car', 'vers', 'chez', 'sans', 'sous', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'leur', 'leurs', 'je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'd', 'l', 'j', 'n', 's', 'c', 'qu'
      ]);
      const arr = tokens.slice();
      // Retire ponctuation initiale
      while (arr.length > 0 && /^[,.;:!?()\[\]]+$/.test(arr[0])) arr.shift();
      // Retire ponctuation finale non terminale, mots-outils pendants et infinitifs nus maladroitement collés en fin de groupe nominal
      while (arr.length > 1) {
        const last = arr[arr.length - 1];
        const prev = arr[arr.length - 2];
        if (/^[,;:()\[\]]+$/.test(last) || DANGLING_FR.has(last.toLowerCase())) {
          arr.pop();
        } else if (SequenceLearner.isLikelyFrenchInfinitive(last) && !SequenceLearner.precedesInfinitive(prev)) {
          arr.pop();
        } else {
          break;
        }
      }
      if (arr.length === 0) return '';
      let out = '';
      for (let i = 0; i < arr.length; i++) {
        const tok = arr[i];
        if (i === 0) {
          out = tok;
        } else if (/^[,.]$/.test(tok)) {
          out += tok;
        } else if (/^[;:!?]$/.test(tok)) {
          out += ' ' + tok;
        } else if (/[’']$/.test(out)) {
          out += tok;
        } else {
          out += ' ' + tok;
        }
      }
      out = out.replace(/\s+/g, ' ').replace(/^[,.;:!?\s]+/, '').trim();
      if (!out) return '';
      if (/^[a-zàâäéèêëïîôöùûüç]/.test(out)) {
        out = out.charAt(0).toUpperCase() + out.slice(1);
      }
      if (!/[.!?…]$/.test(out)) out += '.';
      return out;
    }

    /**
     * Génération libre probabiliste (v1.13) strictement issue des synapses SNN :
     * - Échantillonnage à température (0.2..1.5)
     * - Filtrage top-k & noyau (top-p)
     * - Pénalité anti-répétition + rupture de boucles de bigrammes
     * - Retourne le texte ET la chaîne exacte d'arêtes synaptiques [{ from, to }]
     */
    generateFreeSequence(seedTokens, opts) {
      const o = opts || {};
      const maxWords = clamp(o.maxWords || 10, 3, 18);
      const minWords = clamp(o.minWords || 4, 2, Math.min(10, maxWords));
      const temperature = clamp(o.temperature !== undefined ? Number(o.temperature) : 0.75, 0.2, 1.5);
      const topK = clamp(o.topK || 7, 2, 14);
      const topP = clamp(o.topP !== undefined ? Number(o.topP) : 0.88, 0.3, 1.0);
      const repPenalty = clamp(o.repetitionPenalty !== undefined ? Number(o.repetitionPenalty) : 1.75, 1.0, 4.0);
      const rngFn = typeof o.rng === 'function' ? o.rng : () => this.net.rng.next();

      if (this.idToToken.length < 4) {
        return { text: '', tokens: [], chain: [], seed: [] };
      }

      const rawSeed = Array.isArray(seedTokens)
        ? seedTokens
        : SequenceLearner.tokenize(String(seedTokens || ''));
      let seedCtx = rawSeed.filter(t => this.tokenToId.has(t));

      // Si pas d'amorce connue, choisit un neurone-mot réellement connecté (synapses plastiques sortantes)
      if (seedCtx.length === 0) {
        const outCount = new Map();
        for (let i = 0; i < this.net.synapses.length; i++) {
          const s = this.net.synapses[i];
          if (s.alive && s.plastic && s.w >= 0.06) {
            outCount.set(s.pre, (outCount.get(s.pre) || 0) + 1);
          }
        }
        const candidates = this.idToToken.filter(e => !/^[,.;:!?()\[\]]+$/.test(e.token) && (outCount.get(e.nid) || 0) > 0);
        const pool = candidates.length > 0 ? candidates : this.idToToken.filter(e => !/^[,.;:!?()\[\]]+$/.test(e.token));
        if (pool.length > 0) {
          const pick = pool[Math.floor(rngFn() * pool.length) % pool.length];
          seedCtx = [pick.token];
        }
      }
      if (seedCtx.length === 0) {
        return { text: '', tokens: [], chain: [], seed: [] };
      }

      const initialSeed = seedCtx.slice(-2);
      let ctx = initialSeed.slice();
      // Si le dernier token de l'amorce n'a aucun successeur mot, essaie le premier de l'amorce
      const probe = this.predictNext(ctx, 4, temperature);
      if ((!probe || !probe.some(p => !/^[,.;:!?()\[\]]+$/.test(p.token))) && seedCtx.length > 1) {
        ctx = [seedCtx[0]];
      }

      const emitted = [];
      const chain = [];
      const counts = new Map();
      const usedBigrams = new Set();

      // Si o.includeSeed est vrai et le premier mot est un mot propre, on l'inclut comme début de pensée
      if (o.includeSeed && ctx.length > 0 && !/^[,.;:!?()\[\]]+$/.test(ctx[ctx.length - 1])) {
        const startTok = ctx[ctx.length - 1];
        emitted.push(startTok);
        counts.set(startTok, 1);
      }

      for (let step = 0; step < maxWords; step++) {
        const preds = this.predictNext(ctx, topK, temperature);
        if (!preds || preds.length === 0) break;

        const prevTok = ctx[ctx.length - 1];
        const scored = [];
        for (let i = 0; i < preds.length; i++) {
          const p = preds[i];
          if (!p || !p.token) continue;
          const isPunct = /^[,.;:!?()\[\]]+$/.test(p.token);
          if (emitted.length === 0 && isPunct) continue;
          if (p.token === prevTok) continue;
          const bgKey = prevTok + '→' + p.token;
          if (usedBigrams.has(bgKey)) continue; // rupture stricte des boucles de bigrammes

          const seenN = counts.get(p.token) || 0;
          let weight = Math.max(1e-5, p.probability);
          if (seenN > 0) weight /= Math.pow(repPenalty, seenN);
          // Évite de terminer trop tôt par un point si minWords non atteint
          if (/^[.!?]$/.test(p.token) && emitted.length < minWords) {
            weight *= 0.15;
          }
          // Évite de coller un infinitif nu juste après un groupe nominal (ex. "dentelle point d'alençon frotter")
          if (SequenceLearner.isLikelyFrenchInfinitive(p.token) && !SequenceLearner.precedesInfinitive(prevTok)) {
            weight *= 0.22;
          }
          scored.push({ token: p.token, weight });
        }

        if (scored.length === 0) break;
        scored.sort((a, b) => b.weight - a.weight);

        // Normalisation + filtrage noyau (top-p)
        let totalW = 0;
        for (let i = 0; i < scored.length; i++) totalW += scored[i].weight;
        const nucleus = [];
        let cumP = 0;
        for (let i = 0; i < scored.length; i++) {
          const pNorm = scored[i].weight / totalW;
          nucleus.push({ token: scored[i].token, p: pNorm });
          cumP += pNorm;
          if (cumP >= topP && nucleus.length >= 1) break;
        }
        let nucSum = 0;
        for (let i = 0; i < nucleus.length; i++) nucSum += nucleus[i].p;
        let r = rngFn() * nucSum;
        let chosen = nucleus[nucleus.length - 1].token;
        for (let i = 0; i < nucleus.length; i++) {
          r -= nucleus[i].p;
          if (r <= 0) {
            chosen = nucleus[i].token;
            break;
          }
        }

        usedBigrams.add(prevTok + '→' + chosen);
        chain.push({ from: prevTok, to: chosen });
        emitted.push(chosen);
        counts.set(chosen, (counts.get(chosen) || 0) + 1);
        ctx = ctx.concat([chosen]).slice(-2);

        if (/^[.!?]$/.test(chosen) && emitted.length >= minWords) {
          break;
        }
      }

      const text = SequenceLearner.cleanFreeTokens(emitted);
      if (emitted.length < 3 && this.idToToken.length >= 12 && !o._isRetry) {
        const retry = this.generateFreeSequence([], Object.assign({}, o, { _isRetry: true, includeSeed: true }));
        if (retry && retry.tokens && retry.tokens.length > emitted.length) return retry;
      }
      return { text, tokens: emitted, chain, seed: initialSeed };
    }

    /**
     * Renforce (+1 / 👍) avec capture STC réelle ou affaiblit (-1 / 👎) les arêtes synaptiques
     * ayant produit une phrase libre.
     */
    reinforceTransitionChain(chain, delta) {
      if (!Array.isArray(chain) || chain.length === 0) {
        return { updatedEdges: 0, delta: 0, captured: 0 };
      }
      const d = delta > 0 ? 1 : (delta < 0 ? -1 : 0);
      if (d === 0) return { updatedEdges: 0, delta: 0, captured: 0 };

      let updatedEdges = 0;
      for (let i = 0; i < chain.length; i++) {
        const edge = chain[i];
        if (!edge || !edge.from || !edge.to) continue;
        const preId = this.tokenToId.get(edge.from);
        const postId = this.tokenToId.get(edge.to);
        if (preId === undefined || postId === undefined || preId === postId) continue;

        let matched = false;
        for (let j = 0; j < this.net.synapses.length; j++) {
          const s = this.net.synapses[j];
          if (!s.alive || !s.plastic) continue;
          if (s.pre === preId && s.post === postId) {
            matched = true;
            if (d > 0) {
              s.w = clamp(s.w + 0.085, 0.01, s.wMax);
              s.tag = clamp((s.tag || 0) + 0.55, 0, 1);
              s.activity = clamp((s.activity || 0) + 0.25, 0, 1);
            } else {
              s.w = clamp(s.w - 0.065, 0.01, s.wMax);
              s.tag = Math.max(0, (s.tag || 0) * 0.35);
              if (s.wBase !== undefined && s.w < s.wBase) {
                s.wBase = clamp(s.wBase - 0.025, 0.01, s.wMax);
              }
            }
            updatedEdges++;
          }
        }
        if (!matched && d > 0) {
          this._ensureTransitionSynapses(preId, postId, this.stepTicks);
          for (let j = this.net.synapses.length - 1; j >= 0; j--) {
            const s = this.net.synapses[j];
            if (s.alive && s.plastic && s.pre === preId && s.post === postId) {
              s.w = clamp(s.w + 0.08, 0.01, s.wMax);
              s.tag = clamp((s.tag || 0) + 0.55, 0, 1);
              updatedEdges++;
              break;
            }
          }
        }
      }

      let captured = 0;
      if (d > 0 && updatedEdges > 0 && typeof this.net.captureTaggedSynapses === 'function') {
        const cap = this.net.captureTaggedSynapses(0.85);
        captured = cap && typeof cap.captured === 'number' ? cap.captured : 0;
      }
      return { updatedEdges, delta: d, captured };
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
        idToToken: this.idToToken.map(e => ({ token: e.token, nid: e.nid, ...(e.uses > 1 ? { uses: e.uses } : {}), ...(e.protected ? { protected: true } : {}) })),
        tokensSeen: this.tokensSeen,
        lastSurprise: this.lastSurprise,
        avgSurprise: this.avgSurprise,
        history: this.history.slice(),
        net: this.net.toJSON()
      };
    }

    static fromJSON(data) {
      const sl = new SequenceLearner({
        maxVocab: Math.max(Number(data.maxVocab) || 0, 8000),
        stepTicks: data.stepTicks,
        maxSynapses: 96000
      });
      sl.net = SpikingNetwork.fromJSON(data.net);
      sl.net.maxSynapses = Math.max(Number(sl.net.maxSynapses) || 0, 96000);
      sl.inhibId = data.inhibId;
      sl.idToToken = (data.idToToken || []).map(e => ({
        token: e.token,
        nid: e.nid,
        uses: e.uses || 1,
        ...(e.protected ? { protected: true } : {})
      }));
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
      this.templates = Array(this.numClusters).fill(null);
      this.lastWinner = -1;
      this.lastGrid = null;
      this.patternsSeen = 0;
    }

    _runPresentation(grid, learn) {
      this.net.resetActivity();
      const N = this.net.neurons.length;
      const spikeCounts = new Int32Array(this.numClusters);
      // Mémoire visuelle sans étiquettes. Un motif nouveau peut recruter
      // un groupe libre. Seule une ressemblance nette facilite le rappel.
      const pixels=Array.from({length:this.inputCount},(_,k)=>clamp(Number(grid[k])||0,0,1));
      const norm=Math.hypot(...pixels);
      const similarity=this.templates.map(a=>a && norm ?
        a.reduce((sum,v,k)=>sum+v*pixels[k],0)/(norm*Math.hypot(...a)||1):0);
      const peak=Math.max(...similarity);
      const best=similarity.indexOf(peak);
      const free=this.clusterWins.findIndex((n,k)=>!n&&!this.clusterLabels[k]);
      const recruit=learn && norm>0 && peak<.64 && free>=0 && this.templates.some(Boolean);
      const focus=recruit?free:peak>=.64?best:-1;


      // Biais homéostatique de nouveauté en apprentissage : évite l'effondrement sur un seul cluster
      let meanWins = 0;
      if (learn) {
        for (let c = 0; c < this.numClusters; c++) meanWins += this.clusterWins[c];
        meanWins /= Math.max(1, this.numClusters);
      }

      for (let t = 0; t < this.presentTicks; t++) {
        const ext = new Float64Array(N);
        for (let i = 0; i < this.inputCount; i++) {
          const px = grid[i] || 0;
          if (px > 0.05) {
            // Codage par taux d'impulsions proportionnel à l'intensité du pixel
            ext[this.inputIds[i]] = px * 0.42 + (t === 0 ? (i % 3) * 0.04 : 0);
          }
        }
        if (learn && t < 8) {
          for (let c = 0; c < this.numClusters; c++) {
            const excess = this.clusterWins[c] - meanWins;
            if (excess > 0.5) {
              ext[this.clusterIds[c]] -= Math.min(0.22, excess * 0.045);
            } else if (this.clusterWins[c] === 0 && meanWins > 0) {
              ext[this.clusterIds[c]] += 0.06;
            }
          }
        }
        if(focus>=0){
          for(let c=0;c<this.numClusters;c++){
            const gap=recruit?1:Math.min(1,4*(peak-similarity[c]));
            ext[this.clusterIds[c]]+=c===focus ? .24 : -.50*gap;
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

      // Plasticité métaplastique + STC du champ récepteur du neurone gagnant
      const ins = this.net._inSyn[winNid];
      for (let i = 0; i < ins.length; i++) {
        const s = this.net.synapses[ins[i]];
        if (!s || !s.alive || !s.plastic) continue;
        const px = grid[s.pre] || 0;
        const meta = 1.0 - 0.50 * (s.consol || 0);
        if (px < 0.1) {
          const decayKeep = 0.74 + 0.16 * (s.consol || 0);
          s.w = Math.max(0.002, s.w * decayKeep);
        } else {
          const headroom = Math.max(0.15, 1.0 - 0.80 * (s.w / (s.wMax + 1e-9)));
          s.w = Math.min(s.wMax, s.w + 0.042 * px * meta * headroom);
          s.tag = clamp((s.tag || 0) + px * 0.55, 0, 1);
          // Trace d'éligibilité pour renforcement R-STDP ultérieur (✓ / ✗)
          s.e = clamp(s.e + px * 0.6, 0, 3.0);
          s.eSlow = clamp((s.eSlow || 0) + px * 0.35, 0, 3.0);
        }
      }
      for (let c = 0; c < this.numClusters; c++) {
        if (res.spikeCounts[c] > 0 || c === res.clusterId) {
          this.net.normalizeIncomingWeightsL2(this.clusterIds[c], this.targetSumW);
        }
      }
      this.net.captureTaggedSynapses(0.50);

      const k=res.clusterId;
      const old=this.templates[k];
      const rate=old?1/Math.min(12,1+this.clusterWins[k]):1;
      if(grid.some(v=>v>.05))this.templates[k]=Array.from({length:this.inputCount},(_,i)=>
        (1-rate)*(old?.[i]||0)+rate*clamp(Number(grid[i])||0,0,1));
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
        if(this.templates[cid])this.templates[cid]=this.templates[cid].map((v,i)=>
          v*(1-.5*clamp(this.lastGrid[i]||0,0,1)));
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
        templates: Object.fromEntries(this.templates.flatMap((a,i)=>{
          if(!a)return [];
          // Les grilles binaires tiennent dans 36 chiffres hexadécimaux.
          const compact=a.every(v=>v===0||v===1) && a.length%4===0;
          return [[i,compact?a.join('').replace(/.{4}/g,b=>parseInt(b,2).toString(16)):a.slice()]];
        })),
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
      pl.templates=pl.templates.map((_,i)=>{
        const a=data.templates?.[i];
        if(typeof a==='string'&&a.length*4===pl.inputCount&&/^[0-9a-f]+$/.test(a))
          return Array.from(a.replace(/./g,d=>parseInt(d,16).toString(2).padStart(4,'0')),Number);
        return Array.isArray(a)&&a.length===pl.inputCount&&a.every(v=>Number.isFinite(v)&&v>=0&&v<=1)?a.slice():null;
      });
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
   * 6. Module 4 : AutonomousAgent (Arène classique 7x7 ou riche 9x9, R-STDP)
   *    Mouvement N/S/E/O piloté EXCLUSIVEMENT par les décharges de 4 populations
   *    motrices impulsionnelles. Triple neuromodulation (DA / NA / 5-HT),
   *    encodage sensoriel enrichi, anti-boucle et consolidation par sommeil.
   *    Zéro pathfinding codé en dur. Zéro rétropropagation.
   * ========================================================================= */
  class AutonomousAgent {
    constructor(opts) {
      const o = opts || {};
      this.seed = o.seed || 404;
      this.arena = o.arena === 'rich' ? 'rich' : 'classic';
      this.gridSize = o.gridSize || (this.arena === 'rich' ? 9 : 7);
      this.decisionTicks = o.decisionTicks || 10;
      this.motorPopSize = 4; // 4 neurones moteurs par direction (16 au total)
      this.dirs = [
        { name: 'N', dx: 0, dy: -1 },
        { name: 'S', dx: 0, dy: 1 },
        { name: 'E', dx: 1, dy: 0 },
        { name: 'O', dx: -1, dy: 0 }
      ];
      this.sensoryCount = o.sensoryCount || 24;
      this._initArenaLayout();
      this._initNetwork();
      this._resetEpisodeState();
    }

    _initArenaLayout() {
      this.walls = new Set();
      for (let i = 0; i < this.gridSize; i++) {
        this.walls.add(i + ',0');
        this.walls.add(i + ',' + (this.gridSize - 1));
        this.walls.add('0,' + i);
        this.walls.add((this.gridSize - 1) + ',' + i);
      }
      this.hazards = new Set();
      this.nestPos = null;
      this.toyPos = null;

      if (this.arena === 'rich' && this.gridSize >= 9) {
        // Arène riche 9x9 : 4 piliers symétriques + 3 pièges/dangers + nid de repos + jouet mobile
        this.walls.add('2,2');
        this.walls.add('6,2');
        this.walls.add('2,6');
        this.walls.add('6,6');
        this.hazards.add('4,2');
        this.hazards.add('2,4');
        this.hazards.add('6,4');
        this.nestPos = { x: 1, y: this.gridSize - 2 };
      } else {
        // Arène classique 7x7 : obstacles intérieurs symétriques (compatible benchmark v1.1)
        this.walls.add('2,2');
        this.walls.add('4,2');
        this.walls.add('2,4');
        this.walls.add('4,4');
      }
    }

    _initNetwork() {
      this.net = new SpikingNetwork({
        seed: this.seed,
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
        maxSynapses: 640,
        pruneThreshold: 0.01,
        pruneMinAge: 400,
        sproutThreshold: 0.2,
        sproutWeight: 0.12,
        structuralInterval: 200
      });

      // Récepteurs sensoriels (24 en v1.2 ; 12 en rétro-compatibilité v1.1) :
      //  0..3  : gradient de cible / nourriture (N, S, E, O)
      //  4..7  : proximité d'un mur adjacent (N, S, E, O)
      //  8..11 : voie libre adjacente (N, S, E, O)
      // 12..15 : proximité / gradient de piège / danger (N, S, E, O)
      // 16..19 : gradient jouet / nouveauté locale (cases peu visitées, N, S, E, O)
      // 20..23 : pulsions homéostatiques internes (faim/énergie, curiosité NA, stress 1-5HT, détection de boucle)
      this.sensoryIds = [];
      for (let i = 0; i < this.sensoryCount; i++) {
        this.sensoryIds.push(this.net.addNeuron({ type: 'E', group: 'sensory', vBase: 1.0, homeostatic: false }));
      }
      this.motorStartIdx = this.sensoryIds.length;

      // 4 populations motrices (N, S, E, O) x 4 neurones = 16 neurones moteurs
      this.motorPops = [[], [], [], []];
      for (let d = 0; d < 4; d++) {
        for (let m = 0; m < this.motorPopSize; m++) {
          const mid = this.net.addNeuron({ type: 'E', group: 'motor', vBase: 1.0, homeostatic: true });
          this.motorPops[d].push(mid);
        }
      }

      // 4 interneurones inhibiteurs latéraux dédiés (Loi de Dale)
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
            // Synapses primaires (0..11) standard ; dangers/nouveauté (12..19) actifs en arène riche
            const wInit = s < 12
              ? this.net.rng.range(0.35, 0.50)
              : (this.arena === 'rich' && s < 20 ? this.net.rng.range(0.22, 0.34) : this.net.rng.range(0.05, 0.10));
            this.net.addSynapse(this.sensoryIds[s], mid, {
              w: wInit,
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

      this.net.sproutRules.push({
        preGroup: 'sensory',
        postGroup: 'motor',
        delayMin: 1,
        delayMax: 2,
        modulatory: true,
        wMax: 2.4
      });
    }

    _resetEpisodeState() {
      const center = Math.floor(this.gridSize / 2);
      this.agentPos = { x: center, y: center };
      this.goalPos = { x: 1, y: 1 };
      this.visitCounts = new Array(this.gridSize * this.gridSize).fill(0);
      this._markVisit(this.agentPos.x, this.agentPos.y);
      this.recentPositions = [this.agentPos.x + ',' + this.agentPos.y];
      this.salienceMemory = []; // expériences saillantes pour replay de sommeil

      // Triple neuromodulation biologique
      this.noradrenaline = 0.55; // Curiosité / nouveauté [0..1]
      this.serotonin = 0.65;     // Calme / stabilité [0..1]
      this.energy = 0.85;        // Énergie homéostatique [0..1]
      this.lastNovelty = 1.0;

      this.steps = 0;
      this.goalsReached = 0;
      this.wallHits = 0;
      this.hazardHits = 0;
      this.toyHits = 0;
      this.sleepCycles = 0;
      this.lastAction = 'N';
      this.lastDopamine = 0;
      this.lastMotorSpikes = [0, 0, 0, 0];
      this.recentEvents = []; // fenêtre glissante { goal, wall, hazard, toy }
      this.learningCurve = []; // [{ step, goalRate, wallRate, hazardRate }]

      this._spawnGoal();
      if (this.arena === 'rich') {
        this._spawnToy();
      }
    }

    /** Change d'arène ('classic' 7x7 ou 'rich' 9x9) et réinitialise proprement. */
    setArena(mode) {
      const next = mode === 'rich' ? 'rich' : 'classic';
      this.arena = next;
      this.gridSize = next === 'rich' ? 9 : 7;
      this.sensoryCount = 24;
      this._initArenaLayout();
      this._initNetwork();
      this._resetEpisodeState();
      return this.getState();
    }

    _isWall(x, y) {
      return x < 0 || y < 0 || x >= this.gridSize || y >= this.gridSize || this.walls.has(x + ',' + y);
    }

    _isHazard(x, y) {
      return this.hazards && this.hazards.has(x + ',' + y);
    }

    _markVisit(x, y) {
      if (!this.visitCounts || this.visitCounts.length !== this.gridSize * this.gridSize) {
        this.visitCounts = new Array(this.gridSize * this.gridSize).fill(0);
      }
      const idx = y * this.gridSize + x;
      if (idx >= 0 && idx < this.visitCounts.length) {
        this.visitCounts[idx] = Math.min(999, (this.visitCounts[idx] || 0) + 1);
      }
    }

    _getVisitCount(x, y) {
      if (!this.visitCounts) return 0;
      const idx = y * this.gridSize + x;
      return (idx >= 0 && idx < this.visitCounts.length) ? (this.visitCounts[idx] || 0) : 0;
    }

    _freeTiles(avoidSet) {
      const free = [];
      for (let y = 1; y < this.gridSize - 1; y++) {
        for (let x = 1; x < this.gridSize - 1; x++) {
          if (this._isWall(x, y)) continue;
          if (this._isHazard(x, y)) continue;
          const k = x + ',' + y;
          if (avoidSet && avoidSet.has(k)) continue;
          free.push({ x, y });
        }
      }
      return free;
    }

    _spawnGoal() {
      const avoid = new Set([this.agentPos.x + ',' + this.agentPos.y]);
      if (this.toyPos) avoid.add(this.toyPos.x + ',' + this.toyPos.y);
      if (this.nestPos) avoid.add(this.nestPos.x + ',' + this.nestPos.y);
      const free = this._freeTiles(avoid);
      if (free.length > 0) {
        const pick = free[this.net.rng.int(0, free.length - 1)];
        this.goalPos = { x: pick.x, y: pick.y };
      }
    }

    _spawnToy() {
      const avoid = new Set([
        this.agentPos.x + ',' + this.agentPos.y,
        this.goalPos.x + ',' + this.goalPos.y
      ]);
      if (this.nestPos) avoid.add(this.nestPos.x + ',' + this.nestPos.y);
      const free = this._freeTiles(avoid);
      if (free.length > 0) {
        const pick = free[this.net.rng.int(0, free.length - 1)];
        this.toyPos = { x: pick.x, y: pick.y };
      }
    }

    _hopToy() {
      if (!this.toyPos) return;
      const candidates = [];
      for (let d = 0; d < 4; d++) {
        const nx = this.toyPos.x + this.dirs[d].dx;
        const ny = this.toyPos.y + this.dirs[d].dy;
        if (!this._isWall(nx, ny) && !this._isHazard(nx, ny)) {
          if (nx === this.goalPos.x && ny === this.goalPos.y) continue;
          if (nx === this.agentPos.x && ny === this.agentPos.y) continue;
          candidates.push({ x: nx, y: ny });
        }
      }
      if (candidates.length > 0) {
        this.toyPos = candidates[this.net.rng.int(0, candidates.length - 1)];
      }
    }

    _isLooping() {
      const r = this.recentPositions;
      if (!r || r.length < 4) return false;
      const n = r.length;
      // Oscillation réelle A-B-A-B ou stagnation prolongée (3 fois la même case)
      return (r[n - 1] === r[n - 3] && r[n - 2] === r[n - 4]) ||
             (r[n - 1] === r[n - 2] && r[n - 2] === r[n - 3]);
    }

    _encodeSensory() {
      const nSens = this.sensoryIds.length;
      const currents = new Float64Array(nSens);
      const dx = this.goalPos.x - this.agentPos.x;
      const dy = this.goalPos.y - this.agentPos.y;
      const dist = Math.max(1, Math.abs(dx) + Math.abs(dy));

      // 0..3 : direction relative de la cible / nourriture (N, S, E, O)
      // Habituation biologique légère lors d'une oscillation pour permettre le contournement d'obstacle
      const goalGain = this._isLooping() ? 0.65 : 1.0;
      if (dy < 0) currents[0] = (1.05 + 0.55 * (-dy / dist)) * goalGain;
      if (dy > 0) currents[1] = (1.05 + 0.55 * (dy / dist)) * goalGain;
      if (dx > 0) currents[2] = (1.05 + 0.55 * (dx / dist)) * goalGain;
      if (dx < 0) currents[3] = (1.05 + 0.55 * (-dx / dist)) * goalGain;

      // 4..7 : proximité d'un mur adjacent ; 8..11 : voie libre adjacente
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

      if (nSens < 24) return currents;

      // 12..15 : proximité immédiate / gradient de piège (danger)
      for (let d = 0; d < 4; d++) {
        const nx = this.agentPos.x + this.dirs[d].dx;
        const ny = this.agentPos.y + this.dirs[d].dy;
        const nx2 = nx + this.dirs[d].dx;
        const ny2 = ny + this.dirs[d].dy;
        if (this._isHazard(nx, ny)) {
          currents[12 + d] = 1.45;
        } else if (!this._isWall(nx, ny) && this._isHazard(nx2, ny2)) {
          currents[12 + d] = 0.45;
        }
      }

      // 16..19 : nouveauté directionnelle (habituation sur la case précédente + cases peu visitées + jouet)
      const prevKey = this.recentPositions.length >= 2 ? this.recentPositions[this.recentPositions.length - 2] : '';
      const tdx = this.toyPos ? (this.toyPos.x - this.agentPos.x) : 0;
      const tdy = this.toyPos ? (this.toyPos.y - this.agentPos.y) : 0;
      const tdist = Math.max(1, Math.abs(tdx) + Math.abs(tdy));
      for (let d = 0; d < 4; d++) {
        const nx = this.agentPos.x + this.dirs[d].dx;
        const ny = this.agentPos.y + this.dirs[d].dy;
        let val = 0;
        if (!this._isWall(nx, ny) && !this._isHazard(nx, ny)) {
          const isBacktrack = (nx + ',' + ny) === prevKey;
          const visits = this._getVisitCount(nx, ny);
          if (!isBacktrack) {
            if (visits === 0) val += 0.40 * (0.4 + 0.6 * this.noradrenaline);
            else if (visits <= 2) val += 0.16 * this.noradrenaline;
          }
        }
        if (this.toyPos) {
          if (d === 0 && tdy < 0) val += 0.42 * (-tdy / tdist);
          if (d === 1 && tdy > 0) val += 0.42 * (tdy / tdist);
          if (d === 2 && tdx > 0) val += 0.42 * (tdx / tdist);
          if (d === 3 && tdx < 0) val += 0.42 * (-tdx / tdist);
        }
        currents[16 + d] = Math.min(1.05, val);
      }

      // 20..23 : pulsions homéostatiques internes (légères pour ne pas écraser le WTA)
      currents[20] = this.energy < 0.35 ? clamp((0.35 - this.energy) * 0.6, 0, 0.25) : 0.0;
      currents[21] = this.noradrenaline > 0.70 ? (this.noradrenaline - 0.70) * 0.5 : 0.0;
      currents[22] = this.serotonin < 0.30 ? (0.30 - this.serotonin) * 0.4 : 0.0;
      currents[23] = this._isLooping() ? 0.35 : 0.0;
      return currents;
    }

    _normalizeMotorCompartments() {
      const hasContext = this.sensoryIds.length > 12;
      const primaryTarget = 1.65;
      const contextTarget = this.arena === 'rich' ? 0.95 : 0.40;
      for (let d = 0; d < 4; d++) {
        for (let m = 0; m < this.motorPopSize; m++) {
          const mid = this.motorPops[d][m];
          if (!hasContext) {
            this.net.normalizeIncomingWeightsL2(mid, primaryTarget);
            continue;
          }
          const syns = this.net.synapses;
          let sumP = 0, sumC = 0;
          for (let i = 0; i < syns.length; i++) {
            const s = syns[i];
            if (!s.alive || !s.modulatory || s.post !== mid) continue;
            if (s.pre < 12) sumP += s.w * s.w;
            else sumC += s.w * s.w;
          }
          const normP = Math.sqrt(sumP);
          if (normP > 1e-6) {
            const scaleP = primaryTarget / normP;
            for (let i = 0; i < syns.length; i++) {
              const s = syns[i];
              if (s.alive && s.modulatory && s.post === mid && s.pre < 12) s.w = clamp(s.w * scaleP, 0.02, s.wMax);
            }
          }
          const normC = Math.sqrt(sumC);
          if (normC > 1e-6) {
            const scaleC = contextTarget / normC;
            for (let i = 0; i < syns.length; i++) {
              const s = syns[i];
              if (s.alive && s.modulatory && s.post === mid && s.pre >= 12) s.w = clamp(s.w * scaleC, 0.02, s.wMax);
            }
          }
        }
      }
    }

    _recordSalience(sensory, chosenDir, dopamine) {
      if (Math.abs(dopamine) < 0.6) return;
      this.salienceMemory.push({
        sensory: Array.from(sensory),
        chosenDir,
        dopamine
      });
      if (this.salienceMemory.length > 24) this.salienceMemory.shift();
    }

    /**
     * Consolidation par sommeil (replay doux des expériences saillantes via R-STDP).
     * Rejoue les épisodes forts à faible taux d'apprentissage, restaure énergie et sérotonine.
     */
    consolidateSleep(cycles) {
      const nCycles = Math.max(1, Math.min(20, cycles || 6));
      let replayed = 0;
      let synapsesConsolidated = 0;
      const N = this.net.neurons.length;
      const memLen = this.salienceMemory.length;

      if (memLen > 0) {
        const prioritized = this.salienceMemory.slice().sort((a, b) => {
          const sa = Math.abs(a.dopamine || 0) + (a.surprise || 0) + (a.reward !== undefined ? Math.abs(a.reward) : 0);
          const sb = Math.abs(b.dopamine || 0) + (b.surprise || 0) + (b.reward !== undefined ? Math.abs(b.reward) : 0);
          return sb - sa;
        });
        const ext = new Float64Array(N);
        for (let c = 0; c < nCycles; c++) {
          const ep = prioritized[c % prioritized.length];
          if (!ep || !ep.sensory || ep.sensory.length !== this.sensoryIds.length) continue;
          this.net.clearEligibility();
          const ticks = Math.min(6, this.decisionTicks);
          const pop = this.motorPops[ep.chosenDir];
          for (let t = 0; t < ticks; t++) {
            ext.fill(0);
            for (let s = 0; s < this.sensoryIds.length; s++) {
              ext[this.sensoryIds[s]] = ep.sensory[s] * 0.85;
            }
            if (pop) {
              for (let m = 0; m < pop.length; m++) ext[pop[m]] = 0.25;
            }
            this.net.step(ext, { learn: true, structural: false });
          }
          const chosenSet = new Set(pop || []);
          const softLr = this.net.lrMod * 0.35;
          for (let i = 0; i < this.net.synapses.length; i++) {
            const syn = this.net.synapses[i];
            if (!syn.alive || !syn.modulatory || !chosenSet.has(syn.post)) continue;
            const effE = (ep.dopamine > 0 && syn.e > 1e-6)
              ? syn.e * (1.0 + this.net.eligSlowMix * Math.min(1.5, syn.eSlow || 0))
              : syn.e;
            if (effE > 1e-6) {
              const meta = 1.0 - 0.10 * (syn.consol || 0);
              syn.w = clamp(syn.w + softLr * ep.dopamine * effE * meta, 0.02, syn.wMax);
              syn.tag = clamp((syn.tag || 0) + Math.min(0.5, Math.abs(ep.dopamine * effE)), 0, 1);
              synapsesConsolidated++;
            }
          }
          this._normalizeMotorCompartments();
          this.net.clearEligibility(true);
          replayed++;
        }
        this.net.consolidateSynapses({ prpStrength: 0.9 });
      }

      this.energy = clamp(this.energy + 0.06 * nCycles, 0, 1);
      this.serotonin = clamp(this.serotonin + 0.05 * nCycles, 0, 1);
      this.noradrenaline = clamp(this.noradrenaline * 0.92 + 0.05, 0.15, 0.95);
      this.sleepCycles++;
      return {
        replayed,
        episodesReplayed: replayed,
        synapsesConsolidated,
        energy: Number(this.energy.toFixed(3)),
        serotonin: Number(this.serotonin.toFixed(3)),
        sleepCycles: this.sleepCycles
      };
    }

    /**
     * Exécute un pas en boucle fermée :
     * Capteurs -> Spikes -> Populations motrices -> Action -> Environnement -> DA/NA/5-HT -> R-STDP
     */
    step(opts) {
      const o = opts || {};
      const learn = o.learn !== undefined ? o.learn : true;
      const manualDopamine = o.manualDopamine || 0;
      const sensory = this._encodeSensory();
      const N = this.net.neurons.length;
      const motorSpikes = [0, 0, 0, 0];
      const motorStart = this.motorStartIdx !== undefined ? this.motorStartIdx : this.sensoryIds.length;

      // Décroissance adaptative de la trace d'éligibilité modulée par la sérotonine (calme = mémoire plus stable)
      this.net.tauElig = 42.0 + 26.0 * this.serotonin;

      // Exploration biologique modulée par la noradrénaline (curiosité) et l'anti-boucle
      const loopingNow = this._isLooping();
      const baseNoise = Math.max(0.11, 0.36 * Math.exp(-this.steps / 700));
      const loopBoost = loopingNow ? 0.60 : 0.0;
      const noiseAmp = clamp(baseNoise * (0.85 + 0.40 * this.noradrenaline) + loopBoost, 0.11, 0.90);

      for (let t = 0; t < this.decisionTicks; t++) {
        const ext = new Float64Array(N);
        for (let s = 0; s < this.sensoryIds.length; s++) {
          ext[this.sensoryIds[s]] = sensory[s];
        }
        // Bruit synaptique spontané sur les populations motrices
        for (let d = 0; d < 4; d++) {
          for (let m = 0; m < this.motorPopSize; m++) {
            ext[this.motorPops[d][m]] = this.net.rng.next() * noiseAmp;
          }
        }
        const fired = this.net.step(ext, { learn, structural: learn });
        for (let f = 0; f < fired.length; f++) {
          const nid = fired[f];
          if (nid >= motorStart && nid < motorStart + 4 * this.motorPopSize) {
            const dirIdx = Math.floor((nid - motorStart) / this.motorPopSize);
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
      let hitHazard = 0;
      let reachedGoal = 0;
      let hitToy = 0;

      if (this._isWall(nx, ny)) {
        hitWall = 1;
        this.wallHits++;
        dopamine += -1.0;
        this.serotonin = clamp(this.serotonin - 0.05, 0.05, 1.0);
        this.noradrenaline = clamp(this.noradrenaline + 0.06, 0.05, 1.0);
      } else {
        this.agentPos.x = nx;
        this.agentPos.y = ny;
        const prevVisits = this._getVisitCount(nx, ny);
        this._markVisit(nx, ny);
        const tileNovelty = 1.0 / (1.0 + prevVisits);
        this.lastNovelty = tileNovelty;
        this.noradrenaline = clamp(this.noradrenaline * 0.90 + tileNovelty * 0.14, 0.08, 1.0);

        if (this._isHazard(nx, ny)) {
          hitHazard = 1;
          this.hazardHits++;
          dopamine += -1.25;
          this.serotonin = clamp(this.serotonin - 0.12, 0.05, 1.0);
          this.energy = clamp(this.energy - 0.05, 0.05, 1.0);
          this.noradrenaline = clamp(this.noradrenaline + 0.12, 0.08, 1.0);
        } else if (nx === this.goalPos.x && ny === this.goalPos.y) {
          reachedGoal = 1;
          this.goalsReached++;
          dopamine += 1.05;
          this.energy = clamp(this.energy + 0.18, 0.05, 1.0);
          this.serotonin = clamp(this.serotonin + 0.08, 0.05, 1.0);
          this._spawnGoal();
        } else if (this.toyPos && nx === this.toyPos.x && ny === this.toyPos.y) {
          hitToy = 1;
          this.toyHits++;
          dopamine += 0.65;
          this.noradrenaline = clamp(this.noradrenaline + 0.15, 0.08, 1.0);
          this.serotonin = clamp(this.serotonin + 0.06, 0.05, 1.0);
          this._hopToy();
        } else {
          const newDist = Math.abs(this.goalPos.x - this.agentPos.x) + Math.abs(this.goalPos.y - this.agentPos.y);
          // Signal dopaminergique de gradient chimiotactique (RPE local) + petit bonus de nouveauté
          dopamine += (newDist < prevDist ? 0.50 : -0.35) + (tileNovelty > 0.5 ? 0.08 : 0.0);
          if (this.nestPos && nx === this.nestPos.x && ny === this.nestPos.y) {
            this.serotonin = clamp(this.serotonin + 0.07, 0.05, 1.0);
            this.energy = clamp(this.energy + 0.04, 0.05, 1.0);
          }
        }
      }

      // Légère dépense énergétique et anti-boucle
      this.energy = clamp(this.energy - 0.004, 0.05, 1.0);
      this.recentPositions.push(this.agentPos.x + ',' + this.agentPos.y);
      if (this.recentPositions.length > 6) this.recentPositions.shift();
      if (this._isLooping() && !reachedGoal && !hitToy && !manualDopamine) {
        this.noradrenaline = clamp(this.noradrenaline + 0.14, 0.08, 1.0);
        dopamine += -0.18;
      }

      // Déplacement périodique du jouet dans l'arène riche
      if (this.arena === 'rich' && this.toyPos && this.steps % 9 === 0 && !hitToy) {
        this._hopToy();
      }

      // Dopamine manuelle (caresse / gronder) module aussi sérotonine
      if (manualDopamine > 0) this.serotonin = clamp(this.serotonin + 0.10, 0.05, 1.0);
      if (manualDopamine < 0) this.serotonin = clamp(this.serotonin - 0.10, 0.05, 1.0);

      // Applique la dopamine R-STDP modulée par la noradrénaline sur les traces d'éligibilité
      if (learn && Math.abs(dopamine) > 1e-4) {
        const chosenSet = new Set(this.motorPops[bestDir]);
        const effLr = this.net.lrMod * (0.85 + 0.30 * this.noradrenaline);
        this.net.dopamine = clamp(this.net.dopamine + dopamine, -3.0, 3.0);
        this.net.stats.dopamineSum += dopamine;
        this.net.stats.dopamineEvents++;
        for (let i = 0; i < this.net.synapses.length; i++) {
          const s = this.net.synapses[i];
          if (!s.alive || !s.modulatory) continue;
          const isChosen = chosenSet.has(s.post);
          if (!reachedGoal && !manualDopamine && !isChosen) continue;
          const effE = (dopamine > 0 && isChosen && s.e > 1e-6)
            ? s.e * (1.0 + this.net.eligSlowMix * Math.min(1.5, s.eSlow || 0))
            : s.e;
          if (effE > 1e-6) {
            const meta = 1.0 - 0.08 * (s.consol || 0);
            const ratio = s.w / (s.wMax + 1e-9);
            const softTop = (dopamine > 0 && ratio > 0.86) ? Math.max(0.15, 1.0 - (ratio - 0.86) * 5.0) : 1.0;
            const delta = effLr * dopamine * effE * meta * softTop;
            s.w = clamp(s.w + delta, 0.02, s.wMax);
            if (isChosen) {
              s.tag = clamp((s.tag || 0) + Math.min(0.45, Math.abs(delta) * 3.0), 0, 1);
            }
          }
        }
        if (reachedGoal || hitToy || manualDopamine > 0.15) {
          this.net.captureTaggedSynapses(reachedGoal ? 0.85 : 0.45);
        }
        // Mise à l'échelle synaptique homéostatique L2 (Oja)
        this._normalizeMotorCompartments();
        this.net.clearEligibility(true);
        this._recordSalience(sensory, bestDir, dopamine);
      }

      this.steps++;
      this.lastAction = dir.name;
      this.lastDopamine = dopamine;
      this.lastMotorSpikes = motorSpikes;
      this.recentEvents.push({ goal: reachedGoal, wall: hitWall, hazard: hitHazard, toy: hitToy });
      if (this.recentEvents.length > 100) this.recentEvents.shift();

      if (this.steps % 25 === 0) {
        const wLen = this.recentEvents.length || 1;
        let gSum = 0, wSum = 0, hSum = 0;
        for (let i = 0; i < this.recentEvents.length; i++) {
          gSum += this.recentEvents[i].goal;
          wSum += this.recentEvents[i].wall;
          hSum += this.recentEvents[i].hazard || 0;
        }
        this.learningCurve.push({
          step: this.steps,
          goalRate: Number(((gSum / wLen) * 100).toFixed(1)),
          wallRate: Number(((wSum / wLen) * 100).toFixed(1)),
          hazardRate: Number(((hSum / wLen) * 100).toFixed(1))
        });
        if (this.learningCurve.length > 80) this.learningCurve.shift();
      }

      return {
        step: this.steps,
        action: dir.name,
        motorSpikes,
        hitWall: !!hitWall,
        hitHazard: !!hitHazard,
        hitToy: !!hitToy,
        reachedGoal: !!reachedGoal,
        dopamine,
        noradrenaline: Number(this.noradrenaline.toFixed(3)),
        serotonin: Number(this.serotonin.toFixed(3)),
        energy: Number(this.energy.toFixed(3)),
        agentPos: { ...this.agentPos },
        goalPos: { ...this.goalPos },
        toyPos: this.toyPos ? { ...this.toyPos } : null
      };
    }

    getState() {
      const wLen = this.recentEvents.length || 1;
      let gSum = 0, wSum = 0, hSum = 0;
      for (let i = 0; i < this.recentEvents.length; i++) {
        gSum += this.recentEvents[i].goal;
        wSum += this.recentEvents[i].wall;
        hSum += this.recentEvents[i].hazard || 0;
      }
      const maxSp = Math.max(1, ...this.lastMotorSpikes);
      const motorStrengths = this.lastMotorSpikes.map(v => Number((v / maxSp).toFixed(2)));
      return {
        arena: this.arena,
        gridSize: this.gridSize,
        walls: Array.from(this.walls),
        hazards: Array.from(this.hazards || []),
        agentPos: { ...this.agentPos },
        goalPos: { ...this.goalPos },
        toyPos: this.toyPos ? { ...this.toyPos } : null,
        nestPos: this.nestPos ? { ...this.nestPos } : null,
        steps: this.steps,
        goalsReached: this.goalsReached,
        wallHits: this.wallHits,
        hazardHits: this.hazardHits || 0,
        toyHits: this.toyHits || 0,
        sleepCycles: this.sleepCycles || 0,
        energy: Number((this.energy !== undefined ? this.energy : 0.85).toFixed(3)),
        curiosity: Number((this.noradrenaline !== undefined ? this.noradrenaline : 0.55).toFixed(3)),
        noradrenaline: Number((this.noradrenaline !== undefined ? this.noradrenaline : 0.55).toFixed(3)),
        serotonin: Number((this.serotonin !== undefined ? this.serotonin : 0.65).toFixed(3)),
        novelty: Number((this.lastNovelty !== undefined ? this.lastNovelty : 1.0).toFixed(3)),
        visitCounts: (this.visitCounts || []).slice(),
        recentGoalRate: Number(((gSum / wLen) * 100).toFixed(1)),
        recentWallRate: Number(((wSum / wLen) * 100).toFixed(1)),
        recentHazardRate: Number(((hSum / wLen) * 100).toFixed(1)),
        lastAction: this.lastAction,
        lastDopamine: this.lastDopamine,
        lastMotorSpikes: this.lastMotorSpikes.slice(),
        motorStrengths,
        learningCurve: this.learningCurve.slice()
      };
    }

    toJSON() {
      return {
        seed: this.seed,
        arena: this.arena,
        gridSize: this.gridSize,
        decisionTicks: this.decisionTicks,
        motorPopSize: this.motorPopSize,
        sensoryCount: this.sensoryIds.length,
        walls: Array.from(this.walls),
        hazards: Array.from(this.hazards || []),
        sensoryIds: this.sensoryIds.slice(),
        motorPops: this.motorPops.map(p => p.slice()),
        inhibIds: (this.inhibIds || []).slice(),
        inhibId: this.inhibId,
        agentPos: { ...this.agentPos },
        goalPos: { ...this.goalPos },
        toyPos: this.toyPos ? { ...this.toyPos } : null,
        nestPos: this.nestPos ? { ...this.nestPos } : null,
        visitCounts: (this.visitCounts || []).slice(),
        recentPositions: (this.recentPositions || []).slice(),
        salienceMemory: (this.salienceMemory || []).slice(),
        noradrenaline: this.noradrenaline,
        serotonin: this.serotonin,
        energy: this.energy,
        lastNovelty: this.lastNovelty,
        steps: this.steps,
        goalsReached: this.goalsReached,
        wallHits: this.wallHits,
        hazardHits: this.hazardHits || 0,
        toyHits: this.toyHits || 0,
        sleepCycles: this.sleepCycles || 0,
        lastAction: this.lastAction,
        lastDopamine: this.lastDopamine,
        lastMotorSpikes: this.lastMotorSpikes.slice(),
        recentEvents: this.recentEvents.slice(),
        learningCurve: this.learningCurve.slice(),
        net: this.net.toJSON()
      };
    }

    static fromJSON(data) {
      const sensoryCount = (data.sensoryIds && data.sensoryIds.length) || data.sensoryCount || 12;
      const ag = new AutonomousAgent({
        seed: data.seed || 404,
        arena: data.arena === 'rich' ? 'rich' : 'classic',
        gridSize: data.gridSize || (data.arena === 'rich' ? 9 : 7),
        decisionTicks: data.decisionTicks || 10,
        sensoryCount
      });
      ag.net = SpikingNetwork.fromJSON(data.net);
      ag.walls = new Set(data.walls || []);
      ag.hazards = new Set(data.hazards || []);
      ag.sensoryIds = (data.sensoryIds || []).slice();
      ag.sensoryCount = ag.sensoryIds.length;
      ag.motorStartIdx = ag.sensoryIds.length;
      ag.motorPops = (data.motorPops || []).map(p => p.slice());
      ag.inhibIds = (data.inhibIds && data.inhibIds.length) ? data.inhibIds.slice() : [data.inhibId];
      ag.inhibId = data.inhibId;
      ag.agentPos = { ...data.agentPos };
      ag.goalPos = { ...data.goalPos };
      ag.toyPos = data.toyPos ? { ...data.toyPos } : null;
      ag.nestPos = data.nestPos ? { ...data.nestPos } : null;
      ag.visitCounts = Array.isArray(data.visitCounts) && data.visitCounts.length === ag.gridSize * ag.gridSize
        ? data.visitCounts.slice()
        : new Array(ag.gridSize * ag.gridSize).fill(0);
      ag.recentPositions = Array.isArray(data.recentPositions) ? data.recentPositions.slice() : [];
      ag.salienceMemory = Array.isArray(data.salienceMemory) ? data.salienceMemory.slice() : [];
      ag.noradrenaline = data.noradrenaline !== undefined ? data.noradrenaline : 0.55;
      ag.serotonin = data.serotonin !== undefined ? data.serotonin : 0.65;
      ag.energy = data.energy !== undefined ? data.energy : 0.85;
      ag.lastNovelty = data.lastNovelty !== undefined ? data.lastNovelty : 1.0;
      ag.steps = data.steps || 0;
      ag.goalsReached = data.goalsReached || 0;
      ag.wallHits = data.wallHits || 0;
      ag.hazardHits = data.hazardHits || 0;
      ag.toyHits = data.toyHits || 0;
      ag.sleepCycles = data.sleepCycles || 0;
      ag.lastAction = data.lastAction || 'N';
      ag.lastDopamine = data.lastDopamine || 0;
      ag.lastMotorSpikes = (data.lastMotorSpikes || [0, 0, 0, 0]).slice();
      ag.recentEvents = (data.recentEvents || []).slice();
      ag.learningCurve = (data.learningCurve || []).slice();
      return ag;
    }
  }

  /* =========================================================================
   * 6b. Module 5 : GremlinCreature — Créature bio-numérique unifiée (5 modules)
   *     Animée en temps réel par tout le cerveau NeuroCore :
   *     1) Langage & Mémoire (SequenceLearner / STDP)
   *     2) Vision 12x12 (PatternLearner / WTA + STDP)
   *     3) Vigilance & Anomalies (AnomalyDetector)
   *     4) Motricité & Homéostasie (AutonomousAgent / R-STDP DA-NA-5HT)
   *     5) Curiosité culturelle (WebLearner)
   * ========================================================================= */

  const DIALOGUE_STOPWORDS_FR = new Set([
    'le','la','les','un','une','des','du','de','d','l','et','ou','a','au','aux','en','dans','sur','sous',
    'pour','par','avec','sans','ce','cet','cette','ces','mon','ma','mes','ton','ta','tes','son','sa','ses',
    'je','j','tu','il','elle','on','nous','vous','ils','elles','me','te','se','moi','toi','lui','leur',
    'est','es','suis','sont','etre','avoir','ai','as','ont','fait','fais','ne','pas','plus','que','qui',
    'qu','quoi','donc','mais','car','si','bien','tres','tout','tous','toute','toutes','y','ici','la'
  ]);

  function tokenizeDialogue(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9'\s-]/g, ' ')
      .split(/[\s'-]+/)
      .filter(w => w.length >= 2);
  }

  function cleanSpeechOutput(str) {
    let s = String(str || '').trim();
    s = s.replace(/^[\s,.;:!?()\[\]«»"'-]+/, '').replace(/\s+/g, ' ').trim();
    s = s.replace(/\s+([,.])/g, '$1');
    if (s.length > 0 && /^[a-zàâäéèêëïîôöùûüç]/.test(s)) {
      s = s.charAt(0).toUpperCase() + s.slice(1);
    }
    if (s.length > 0 && !/[.!?…]$/.test(s)) {
      s += '.';
    }
    return s;
  }

  const GREMLIN_STARTER_FR = [
    ['Bonjour !', 'Bonjour ! Je suis ravi de te parler, mes synapses SNN sont bien éveillées !'],
    ['Salut', 'Salut ! Comment se passe ta journée ?'],
    ['Coucou', 'Coucou ! Mes oreilles frétillent, de quoi veux-tu discuter ?'],
    ['Bonsoir', 'Bonsoir ! L’ambiance du soir est douce, j’aime apprendre tranquillement.'],
    ['Comment vas-tu ?', 'Je vais très bien ! Mon énergie et ma dopamine sont équilibrées, et toi ?'],
    ['Ça va ?', 'Ça va super bien ! Mes neurones impulsionnels tournent en douceur. Et toi ?'],
    ['Tu vas bien ?', 'Oui, merci de demander ! Je suis curieux et prêt à apprendre avec toi.'],
    ['Qui es-tu ?', 'Je suis ton Gremlin SNN : un petit compagnon à vrais neurones impulsionnels qui apprend en direct !'],
    ['Comment tu t’appelles ?', 'Je m’appelle Gizmo-SNN, ton compagnon biologique numérique !'],
    ['Quel est ton nom ?', 'Mon nom est Gizmo-SNN, et tu peux le personnaliser quand tu veux.'],
    ['Que sais-tu faire ?', 'Je peux apprendre tes phrases par STDP, reconnaître des formes 12×12, surveiller des anomalies et explorer Wikipédia FR !'],
    ['Comment tu apprends ?', 'J’apprends sans rétropropagation : chaque échange renforce mes vraies synapses STDP et ma mémoire associative !'],
    ['Tu es intelligent ?', 'Je démarre léger mais j’apprends vite à chaque mot, forme ou page que tu me montres !'],
    ['Merci beaucoup', 'Avec plaisir ! Un merci fait toujours monter ma sérotonine.'],
    ['Merci', 'De rien ! Je suis heureux de pouvoir t’aider et apprendre à tes côtés.'],
    ['Bravo', 'Merci ! Mes neurones reçoivent une belle vague de dopamine !'],
    ['Super', 'Génial ! Continuons d’explorer ensemble.'],
    ['Je t’aime bien', 'Oh, merci ! Mon lien affectif grimpe tout de suite !'],
    ['Tu es mignon', 'Hi hi, mes joues deviennent toutes roses !'],
    ['Tu as faim ?', 'Une petite baie d’énergie ou un mot nouveau me ferait toujours plaisir !'],
    ['Tu es fatigué ?', 'Si mon énergie baisse, un petit somme dans mon nid consolide toutes mes synapses !'],
    ['Bonne nuit', 'Bonne nuit ! Je vais rejouer nos meilleurs souvenirs dans mon nid.'],
    ['Dors bien', 'Merci, zZz… je consolide ma mémoire pendant mon sommeil.'],
    ['Au revoir', 'À très bientôt ! Je garde tous nos souvenirs bien au chaud dans ma mémoire.'],
    ['À plus tard', 'À tout à l’heure ! Mes sauvegardes veillent sur notre cerveau.'],
    ['Qu’as-tu appris ?', 'Je retiens les mots de nos dialogues, les formes 12×12 et les pages web dans mes cinq lobes SNN.'],
    ['Parle-moi de science', 'La science m’émerveille : étoiles, océans, neurones et mathématiques nourrissent ma curiosité !'],
    ['Parle-moi des neurones', 'Les neurones impulsionnels communiquent par de brefs potentiels d’action et renforcent les liens causaux par STDP.'],
    ['Parle-moi de la nature', 'J’adore la nature : les plantes poussent doucement avec la lumière, comme ma petite plante numérique !'],
    ['Quel temps fait-il ?', 'Je n’ai pas de fenêtre dehors, mais mon habitat change de lumière entre le jour, le crépuscule et la nuit !'],
    ['On joue ?', 'Oui ! Lance-moi la balle ou touche-moi dans l’habitat, j’adore bondir !'],
    ['Raconte-moi quelque chose', 'Chaque fois que tu m’enseignes une réponse, je la grave dans ma mémoire associative pour m’en souvenir aussitôt !'],
    ['Tu te souviens de moi ?', 'Bien sûr ! Mes trois couches de sauvegarde protègent nos échanges et mon affection pour toi.'],
    ['Pourquoi ?', 'Bonne question ! La curiosité fait monter ma noradrénaline et me pousse à chercher des liens nouveaux.'],
    ['C’est quoi NeuroCore ?', 'NeuroCore est mon moteur cérébral : cinq lobes SNN, homéostasie SFA, mémoire de travail et sommeil consolidateur.'],
    ['Je suis content', 'Je suis super heureux pour toi ! Ta bonne humeur me donne plein d’élan !'],
    ['Je suis fatigué', 'Prends le temps de te reposer, le sommeil est aussi précieux pour les humains que pour mes synapses.'],
    ['Aide-moi', 'Je t’écoute ! Parle-moi, clique sur « Apprendre une réponse » pour m’enseigner un sujet, ou lance la curiosité Wikipédia.']
  ];

  class GremlinCreature {
    constructor(engine, opts) {
      const o = opts || {};
      this.engine = engine;
      this.name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 24) : 'Gizmo-SNN';
      this.autonomous = o.autonomous !== undefined ? !!o.autonomous : true;
      this.sleeping = !!o.sleeping;

      // Pulsions homéostatiques [0..1]
      this.energy = o.energy !== undefined ? clamp(o.energy, 0, 1) : 0.84;
      this.hunger = o.hunger !== undefined ? clamp(o.hunger, 0, 1) : 0.26;
      this.curiosity = o.curiosity !== undefined ? clamp(o.curiosity, 0, 1) : 0.64;
      this.affection = o.affection !== undefined ? clamp(o.affection, 0, 1) : 0.52;

      // Position et physique douce dans l'habitat normalisé [0.12..0.88] x [0.28..0.84]
      this.pos = o.pos ? { x: clamp(o.pos.x, 0.12, 0.88), y: clamp(o.pos.y, 0.28, 0.84) } : { x: 0.50, y: 0.58 };
      this.vel = { x: 0, y: 0 };
      this.facing = o.facing || 1;
      this.gazeTarget = { x: 0.50, y: 0.45 };
      this.nest = { x: 0.17, y: 0.78 };
      this.food = o.food ? { ...o.food } : { active: false, x: 0.74, y: 0.62 };
      this.toy = o.toy ? { ...o.toy } : { active: false, x: 0.68, y: 0.44, vx: 0.015, vy: -0.01 };

      this.mood = o.mood || 'curieuse';
      this.lastReaction = o.lastReaction || { type: 'wake', symbol: '✦', tick: 0 };
      this.speech = typeof o.speech === 'string' && o.speech
        ? o.speech
        : 'Bonjour ! Mes 5 lobes SNN sont prêts : parle-moi, montre-moi une forme, teste ma vigilance ou fais-moi lire le web !';
      this.sleepCycles = o.sleepCycles || 0;
      this.workingMemory = Array.isArray(o.workingMemory)
        ? o.workingMemory.slice(0, 24).map(item => ({
            label: String(item.label || '').slice(0, 48),
            kind: String(item.kind || 'chat'),
            weight: clamp(Number(item.weight || 0.5), 0.05, 1.0),
            ts: item.ts || Date.now()
          })).filter(it => it.label)
        : [];
      this.lastSleepReport = o.lastSleepReport ? { ...o.lastSleepReport } : null;
      this.fastLearn = o.fastLearn !== undefined ? !!o.fastLearn : true;
      this.starterLoaded = !!o.starterLoaded;
      this.habitatTheme = ['auto', 'day', 'sunset', 'night', 'neon'].includes(o.habitatTheme) ? o.habitatTheme : 'auto';
      this.userName = (o.userName !== undefined && o.userName !== null)
        ? String(o.userName).trim().slice(0, 32)
        : 'Philou';
      this.episodes = Array.isArray(o.episodes) ? o.episodes.filter(e =>
        e && typeof e.text === 'string' && e.text.trim() && e.text.length <= 300 &&
        Number.isSafeInteger(e.ts) && e.ts >= 0 && e.ts <= 8640000000000000
      ).slice(0, 500).map(e => ({ text: e.text, ts: e.ts, source: 'clavier' })) : [];
      this.journalCursor = null;
      this.dialogueMemory = Array.isArray(o.dialogueMemory)
        ? o.dialogueMemory.slice(0, 1500).map((it, idx) => {
            if (Array.isArray(it)) {
              const q = String(it[0] || '').slice(0, 140);
              const a = String(it[1] || '').slice(0, 220);
              return { id: 'dm_' + idx + '_' + (it[5] || 0), q, qTokens: tokenizeDialogue(q), a, weight: clamp(Number(it[2] || 1), 0.1, 3.0), uses: Number(it[3] || 0), source: String(it[4] || 'user'), ts: Number(it[5] || Date.now()) };
            }
            const q = String(it.q || '').slice(0, 140);
            const a = String(it.a || '').slice(0, 220);
            return { id: it.id || ('dm_' + idx), q, qTokens: Array.isArray(it.qTokens) ? it.qTokens : tokenizeDialogue(q), a, weight: clamp(Number(it.weight || 1), 0.1, 3.0), uses: Number(it.uses || 0), source: String(it.source || 'user'), ts: Number(it.ts || Date.now()) };
          }).filter(it => it.q && it.a)
        : [];
      this.lastDialogueMatchId = null;
      this.lastUserPrompt = '';
      this.tickCount = o.tickCount || 0;
      this.scoldCooldown = 0;
      this.interactions = o.interactions ? { ...o.interactions } : { pets: 0, feeds: 0, plays: 0, scolds: 0, talks: 0 };

      // États inter-modules (v1.3 — rétro-compatible v1.0/v1.1/v1.2)
      const vs = o.visionState || {};
      this.visionState = {
        lastClusterId: vs.lastClusterId !== undefined ? vs.lastClusterId : -1,
        lastLabel: vs.lastLabel || null,
        lastConfidence: vs.lastConfidence || 0,
        patternsObserved: vs.patternsObserved || 0,
        recognizedCount: vs.recognizedCount || 0,
        webImagesObserved: vs.webImagesObserved || 0
      };
      const vig = o.vigilanceState || {};
      this.vigilanceState = {
        isAlert: !!vig.isAlert,
        alertCooldown: vig.alertCooldown || 0,
        lastValue: vig.lastValue !== undefined ? vig.lastValue : null,
        lastSurprise: vig.lastSurprise || 0,
        anomaliesDetected: vig.anomaliesDetected || 0,
        samplesObserved: vig.samplesObserved || 0,
        autoVigilance: !!vig.autoVigilance
      };
      const ws = o.webState || {};
      this.webState = {
        lastTitle: ws.lastTitle || null,
        lastWords: ws.lastWords || 0,
        pagesNotified: ws.pagesNotified || 0
      };
      this.journal = Array.isArray(o.journal) ? o.journal.slice(-12) : [];

      // Préférences vocales & historique de dialogue (v1.5 — rétro-compatible v1.0-v1.4)
      const vp = o.voicePrefs || {};
      this.voicePrefs = {
        defaultsVersion: 2,
        enabled: vp.enabled !== undefined ? !!vp.enabled : true,
        speakOnEvents: vp.speakOnEvents !== undefined ? !!vp.speakOnEvents : false,
        learnFromUser: vp.learnFromUser !== undefined ? !!vp.learnFromUser : true,
        beepFallback: vp.beepFallback !== undefined ? !!vp.beepFallback : true,
        rate: vp.rate !== undefined ? clamp(Number(vp.rate) || 0.80, 0.5, 2.0) : 0.80,
        pitch: vp.pitch !== undefined ? clamp(Number(vp.pitch) || 1.05, 0.5, 2.0) : 1.05,
        voiceURI: typeof vp.voiceURI === 'string' ? vp.voiceURI.slice(0, 160) : '',
        fullscreenOnStart: !!vp.fullscreenOnStart
      };
      // Préférences microphone (v1.17 — écoute toujours OFF au démarrage, rétro-compatible v1.0-v1.16)
      const mp = o.micPrefs || {};
      this.micPrefs = {
        mode: mp.mode === 'ambient' ? 'ambient' : 'dialogue',
        continuous: mp.continuous === true,
        pauseOnTTS: mp.pauseOnTTS !== false,
        autoSpeakReply: mp.autoSpeakReply !== false,
        lang: typeof mp.lang === 'string' && mp.lang.trim() ? mp.lang.trim().slice(0, 16) : 'fr-FR'
      };
      this.lastSoundLevel = 0;
      this._lastSoundReactAt = -Infinity;
      this.soundEventsCount = 0;
      this.speechHistory = Array.isArray(o.speechHistory)
        ? o.speechHistory.slice(-16).map(h => ({
            ts: h.ts || '',
            role: h.role === 'user' ? 'user' : 'gremlin',
            text: String(h.text || '').slice(0, 240),
            mood: h.mood || '',
            learnedTokens: h.learnedTokens || 0
          }))
        : [];

      // Parole libre autonome SNN (v1.13 — 100 % locale, timer autonome OFF au démarrage)
      const VALID_MODES = { guided: true, free: true, creative: true };
      const fsCfg = Array.isArray(o.fsCfg) ? o.fsCfg : null;
      const rawMode = fsCfg ? fsCfg[0] : o.speechMode;
      this.speechMode = (typeof rawMode === 'string' && VALID_MODES[rawMode]) ? rawMode : 'free';
      this.freeSpeechEnabled = false; // Toujours OFF au démarrage à froid (zéro audio imprévu)
      const iv = Number(fsCfg ? fsCfg[1] : o.freeSpeechIntervalSec);
      this.freeSpeechIntervalSec = (iv === 20 || iv === 45 || iv === 90) ? iv : 45;
      const rawCr = fsCfg ? fsCfg[2] : o.freeSpeechCreativity;
      this.freeSpeechCreativity = rawCr !== undefined
        ? clamp(Number(rawCr) || 0.75, 0.2, 1.3)
        : 0.75;
      const VALID_SRC = { snn: true, memory: true, vision: true, web: true, mood: true, question: true };
      const rawLog = Array.isArray(o.fsLog) ? o.fsLog : (Array.isArray(o.freeSpeechLog) ? o.freeSpeechLog : []);
      this.freeSpeechLog = rawLog.slice(0, 18).map((it, idx) => {
        if (Array.isArray(it)) {
          return {
            id: typeof it[0] === 'string' ? it[0].slice(0, 40) : ('ft_rest_' + idx),
            text: String(it[1] || '').slice(0, 240),
            source: VALID_SRC[it[2]] ? it[2] : 'snn',
            mood: String(it[3] || 'curieux').slice(0, 24),
            ts: String(it[4] || ''),
            rating: it[5] === 1 ? 1 : (it[5] === -1 ? -1 : 0),
            chain: Array.isArray(it[6]) ? it[6].slice(0, 18).map(e => Array.isArray(e) ? { from: String(e[0] || ''), to: String(e[1] || '') } : { from: String(e.from || ''), to: String(e.to || '') }) : [],
            seed: Array.isArray(it[7]) ? it[7].slice(0, 4).map(String) : []
          };
        }
        return {
          id: typeof it.id === 'string' ? it.id.slice(0, 40) : ('ft_rest_' + idx),
          text: String(it.text || '').slice(0, 240),
          source: VALID_SRC[it.source] ? it.source : 'snn',
          mood: String(it.mood || 'curieux').slice(0, 24),
          ts: String(it.ts || ''),
          rating: it.rating === 1 ? 1 : (it.rating === -1 ? -1 : 0),
          chain: Array.isArray(it.chain) ? it.chain.slice(0, 18).map(e => ({ from: String(e.from || ''), to: String(e.to || '') })) : [],
          seed: Array.isArray(it.seed) ? it.seed.slice(0, 4).map(String) : []
        };
      }).filter(it => it.text.length > 0);
      this._recentFreeKeys = this.freeSpeechLog.slice(0, 16).map(it => this._canonicalFreeKey(it.text));
      this._lastSpontaneousAt = 0;
      this._freeSpeechCounter = this.freeSpeechLog.length;
      this._appPaused = false;
      this._wasSleeping = !!this.sleeping;
      this.lastFreeThoughtId = this.freeSpeechLog.length > 0 ? this.freeSpeechLog[0].id : null;
      this._lastFreeSourceIdx = -1;
    }

    setVoicePrefs(patch) {
      if (!patch || typeof patch !== 'object') return { ...this.voicePrefs };
      if (patch.enabled !== undefined) this.voicePrefs.enabled = !!patch.enabled;
      if (patch.speakOnEvents !== undefined) this.voicePrefs.speakOnEvents = !!patch.speakOnEvents;
      if (patch.learnFromUser !== undefined) this.voicePrefs.learnFromUser = !!patch.learnFromUser;
      if (patch.beepFallback !== undefined) this.voicePrefs.beepFallback = !!patch.beepFallback;
      if (patch.rate !== undefined) this.voicePrefs.rate = clamp(Number(patch.rate) || 0.80, 0.5, 2.0);
      if (patch.pitch !== undefined) this.voicePrefs.pitch = clamp(Number(patch.pitch) || 1.05, 0.5, 2.0);
      if (patch.voiceURI !== undefined) this.voicePrefs.voiceURI = String(patch.voiceURI || '').slice(0, 160);
      if (patch.fullscreenOnStart !== undefined) this.voicePrefs.fullscreenOnStart = !!patch.fullscreenOnStart;
      return { ...this.voicePrefs };
    }

    setMicPrefs(patch) {
      if (!patch || typeof patch !== 'object') return { ...this.micPrefs };
      if (patch.mode !== undefined) this.micPrefs.mode = patch.mode === 'ambient' ? 'ambient' : 'dialogue';
      if (patch.continuous !== undefined) this.micPrefs.continuous = !!patch.continuous;
      if (patch.pauseOnTTS !== undefined) this.micPrefs.pauseOnTTS = !!patch.pauseOnTTS;
      if (patch.autoSpeakReply !== undefined) this.micPrefs.autoSpeakReply = !!patch.autoSpeakReply;
      if (patch.lang !== undefined && typeof patch.lang === 'string' && patch.lang.trim()) {
        this.micPrefs.lang = patch.lang.trim().slice(0, 16);
      }
      return { ...this.micPrefs };
    }

    /**
     * Réaction locale à l'énergie sonore du microphone (mode Écoute ambiante, v1.17).
     * Aucun enregistrement audio ; module l'éveil cortical (NA), la curiosité et la mémoire de travail.
     */
    observeSoundLevel(level, opts) {
      const lv = level && typeof level === 'object' ? level : { norm: Number(level) || 0 };
      const o = opts || {};
      const norm = clamp(Number(lv.norm) || 0, 0, 1);
      const peak = clamp(Number(lv.peak !== undefined ? lv.peak : norm) || 0, 0, 1);
      const now = Number.isFinite(o.now) ? o.now : Date.now();
      const cooldownMs = Number.isFinite(o.cooldownMs) ? Math.max(400, o.cooldownMs) : 2200;
      const kind = typeof lv.kind === 'string' && lv.kind
        ? lv.kind
        : (peak > 0.72 ? 'clap' : ((Number(lv.zcr) || 0) > 0.18 ? 'sharp' : 'voice'));

      this.lastSoundLevel = round4(this.lastSoundLevel * 0.65 + norm * 0.35);

      const trigger = (!!o.isEvent && norm >= 0.30) || norm >= 0.55;
      if (!trigger || (now - this._lastSoundReactAt) < cooldownMs) {
        return { reacted: false, norm: this.lastSoundLevel, kind, soundEventsCount: this.soundEventsCount };
      }

      this._lastSoundReactAt = now;
      this.soundEventsCount++;

      let wokeUp = false;
      if (this.sleeping && norm >= 0.62) {
        this.sleeping = false;
        wokeUp = true;
      }

      const arousalDelta = clamp(0.08 + norm * 0.22, 0.08, 0.30);
      this.curiosity = clamp(this.curiosity + arousalDelta * 0.45, 0, 1);
      if (this.engine && this.engine.agent) {
        this.engine.agent.noradrenaline = clamp((this.engine.agent.noradrenaline || 0.3) + arousalDelta, 0.05, 1.0);
        this.engine.agent.lastDopamine = clamp((this.engine.agent.lastDopamine || 0) + arousalDelta * 0.25, -1, 1);
      }

      const label = kind === 'clap'
        ? 'claquement'
        : (kind === 'sharp' ? 'son vif' : 'voix ambiante');
      const prevMood = this.mood;
      this.mood = (kind === 'clap' || norm >= 0.78) ? 'alerte' : 'curieux';
      this.lastReaction = { type: 'sound', label, kind, norm: round4(norm), t: this.tickCount };

      if (typeof this.pushWorkingMemory === 'function') {
        this.pushWorkingMemory(label, 'audio', clamp(0.45 + norm * 0.5, 0.45, 0.95));
      }
      if (typeof this._log === 'function') {
        this._log('audio', '🎙️', 'Son ambiant (' + label + ', ' + Math.round(norm * 100) + ' %)' + (wokeUp ? ' — réveil' : ''));
      }

      return {
        reacted: true,
        kind,
        label,
        norm: this.lastSoundLevel,
        wokeUp,
        prevMood,
        mood: this.mood,
        arousal: this.engine && this.engine.agent ? round4(this.engine.agent.noradrenaline) : round4(arousalDelta),
        soundEventsCount: this.soundEventsCount
      };
    }

    _pushSpeechTurn(role, text, learnedTokens) {
      const now = new Date();
      const ts = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      this.speechHistory.push({
        ts,
        role: role === 'user' ? 'user' : 'gremlin',
        text: String(text || '').slice(0, 240),
        mood: this.mood,
        learnedTokens: learnedTokens || 0
      });
      if (this.speechHistory.length > 16) this.speechHistory.shift();
    }

    _log(lobe, symbol, text) {
      const now = new Date();
      const ts = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0') + ':' + String(now.getSeconds()).padStart(2, '0');
      this.journal.push({ ts, lobe, symbol: symbol || '✦', text: String(text || '').slice(0, 140) });
      if (this.journal.length > 12) this.journal.shift();
    }

    setUserName(name) {
      this.userName = String(name === undefined || name === null ? '' : name).trim().slice(0, 32);
      return this.userName;
    }

    setName(name) {
      const clean = String(name || '').trim().slice(0, 24);
      if (clean) this.name = clean;
      return this.name;
    }

    setAutonomous(flag) {
      this.autonomous = !!flag;
      return this.autonomous;
    }

    setAutoVigilance(flag) {
      this.vigilanceState.autoVigilance = !!flag;
      return this.vigilanceState.autoVigilance;
    }

    _syncGoalToHabitat(nx, ny) {
      const ag = this.engine && this.engine.agent;
      if (!ag) return;
      const g = ag.gridSize;
      const gx = clamp(Math.round(nx * (g - 3)) + 1, 1, g - 2);
      const gy = clamp(Math.round(ny * (g - 3)) + 1, 1, g - 2);
      if (!ag._isWall(gx, gy) && !ag._isHazard(gx, gy)) {
        ag.goalPos = { x: gx, y: gy };
      }
    }

    _computeMood() {
      if (this.sleeping) return 'endormie';
      if (this.vigilanceState.isAlert || this.vigilanceState.alertCooldown > 0) return 'alerte';
      if (this.scoldCooldown > 0) return 'boudeuse';
      const ag = this.engine.agent;
      const tel = this.engine.getTelemetry();
      if (this.energy < 0.24) return 'fatiguée';
      if (this.hunger > 0.72) return 'affamée';
      if (ag.lastDopamine < -0.75 && ag.serotonin < 0.40) return 'boudeuse';
      if (tel.avgSurprise > 0.65 && this.tickCount > 2) return 'surprise';
      if (this.toy.active && this.curiosity > 0.50) return 'joueuse';
      if (ag.lastDopamine > 0.55 || (this.affection > 0.72 && ag.serotonin > 0.65)) return 'joyeuse';
      if (this.curiosity > 0.55) return 'curieuse';
      return 'calme';
    }

    _emit(type, symbol) {
      this.lastReaction = { type, symbol, tick: this.tickCount };
    }

    /** Caresser le Gremlin : dopamine+, sérotonine+, renforce l'action récente par R-STDP. */
    pet(intensity) {
      const k = clamp(intensity || 1.0, 0.3, 1.5);
      if (this.sleeping) this.sleeping = false;
      this.scoldCooldown = 0;
      this.vigilanceState.alertCooldown = Math.max(0, this.vigilanceState.alertCooldown - 6);
      if (this.vigilanceState.alertCooldown === 0) this.vigilanceState.isAlert = false;
      this.affection = clamp(this.affection + 0.08 * k, 0, 1);
      this.curiosity = clamp(this.curiosity + 0.03 * k, 0, 1);
      this.engine.agent.step({ learn: true, manualDopamine: 0.85 * k });
      this.interactions.pets++;
      this.pushWorkingMemory('Caresse', 'touch', 0.48);
      this._emit('pet', '♥');
      this.mood = this._computeMood();
      return this.getState();
    }

    /** Nourrir le Gremlin : dépose une baie d'énergie dans l'habitat et oriente la cible R-STDP. */
    feed(x, y) {
      if (this.sleeping) this.sleeping = false;
      this.scoldCooldown = 0;
      const fx = x !== undefined ? clamp(x, 0.18, 0.86) : clamp(0.24 + this.engine.agent.net.rng.next() * 0.60, 0.20, 0.84);
      const fy = y !== undefined ? clamp(y, 0.38, 0.82) : clamp(0.46 + this.engine.agent.net.rng.next() * 0.32, 0.42, 0.80);
      this.food = { active: true, x: fx, y: fy };
      this.gazeTarget = { x: fx, y: fy };
      this._syncGoalToHabitat(fx, fy);
      this.interactions.feeds++;
      this._emit('feed', '🍖');
      this.mood = this._computeMood();
      return this.getState();
    }

    /** Jouer : lance un orbe rebondissant dans l'habitat, stimule la curiosité (NA). */
    play(x, y) {
      if (this.sleeping) this.sleeping = false;
      this.scoldCooldown = 0;
      const tx = x !== undefined ? clamp(x, 0.20, 0.84) : clamp(0.22 + this.engine.agent.net.rng.next() * 0.60, 0.20, 0.84);
      const ty = y !== undefined ? clamp(y, 0.32, 0.76) : clamp(0.34 + this.engine.agent.net.rng.next() * 0.34, 0.32, 0.72);
      const vx = (this.engine.agent.net.rng.next() > 0.5 ? 1 : -1) * (0.018 + this.engine.agent.net.rng.next() * 0.012);
      const vy = -(0.014 + this.engine.agent.net.rng.next() * 0.012);
      this.toy = { active: true, x: tx, y: ty, vx, vy };
      this.gazeTarget = { x: tx, y: ty };
      this.curiosity = clamp(this.curiosity + 0.14, 0, 1);
      this.engine.agent.noradrenaline = clamp(this.engine.agent.noradrenaline + 0.14, 0.08, 1.0);
      this.interactions.plays++;
      this.pushWorkingMemory('Jeu', 'touch', 0.52);
      this._emit('play', '✦');
      this.mood = this._computeMood();
      return this.getState();
    }

    /** Gronder : signal dopaminergique négatif R-STDP pour décourager la dernière action. */
    scold() {
      if (this.sleeping) this.sleeping = false;
      this.scoldCooldown = 14;
      this.affection = clamp(this.affection - 0.06, 0, 1);
      this.engine.agent.step({ learn: true, manualDopamine: -0.95 });
      this.interactions.scolds++;
      this._emit('scold', '!');
      this._log('motricite', '!', 'Signal négatif (DA−) envoyé au cortex moteur.');
      this.mood = 'boudeuse';
      return this.getState();
    }

    /** Ajoute ou réactive une trace dans la mémoire de travail à court terme (max 10). */
    pushWorkingMemory(label, kind, salience) {
      const clean = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 48);
      if (!clean || clean.length < 2) return null;
      const key = clean.toLowerCase();
      const w = clamp(salience !== undefined ? salience : 0.72, 0.10, 1.0);
      const existing = this.workingMemory.find(it => it.label.toLowerCase() === key);
      if (existing) {
        existing.weight = clamp(Math.max(existing.weight, w) + 0.12, 0.10, 1.0);
        existing.kind = kind || existing.kind;
        existing.ts = Date.now();
      } else {
        this.workingMemory.unshift({ label: clean, kind: kind || 'chat', weight: w, ts: Date.now() });
      }
      this.workingMemory.sort((a, b) => b.weight - a.weight || b.ts - a.ts);
      if (this.workingMemory.length > 24) this.workingMemory.length = 24;
      return this.workingMemory[0];
    }

    /** Décroissance exponentielle de la mémoire de travail à chaque tick. */
    decayWorkingMemory(rate) {
      const r = rate !== undefined ? rate : 0.986;
      if (!this.workingMemory.length) return;
      for (let i = this.workingMemory.length - 1; i >= 0; i--) {
        this.workingMemory[i].weight *= r;
        if (this.workingMemory[i].weight < 0.06) {
          this.workingMemory.splice(i, 1);
        }
      }
    }

    getWorkingMemory() {
      return this.workingMemory.map(it => ({
        label: it.label,
        kind: it.kind,
        weight: round4(it.weight),
        ts: it.ts
      }));
    }

    /**
     * Lobe Vision (PatternLearner 12x12 WTA+STDP) :
     * Observe ou apprend une grille 12x12 et déclenche une vraie réaction cérébrale.
     */
    observePattern(grid12x12, opts) {
      const o = opts || {};
      const pat = this.engine.pattern;
      if (!pat || !grid12x12) return null;
      if (this.sleeping) this.sleeping = false;
      const prevWins = pat.clusterWins.slice();
      const res = o.train ? pat.trainPattern(grid12x12) : pat.classify(grid12x12);
      if (o.label && String(o.label).trim()) {
        pat.setClusterLabel(res.clusterId, String(o.label).trim());
        res.label = pat.clusterLabels[res.clusterId];
      }
      const hadPrior = (prevWins[res.clusterId] || 0) > 0;
      const hasUserLabel = !!(pat.clusterLabels && pat.clusterLabels[res.clusterId]);
      const recognized = hadPrior && (res.confidence >= 0.18 || hasUserLabel || (prevWins[res.clusterId] || 0) >= 2);
      this.visionState.lastClusterId = res.clusterId;
      this.visionState.lastLabel = res.label;
      this.visionState.lastConfidence = Number((res.confidence || 0).toFixed(3));
      this.pushWorkingMemory(res.label || ('Forme #' + res.clusterId), 'vision', o.train ? 0.85 : 0.68);
      if (!recognized && this.engine.agent && this.engine.agent.net) {
        this.engine.agent.net.dopamine = clamp(this.engine.agent.net.dopamine + 0.12, -3.0, 3.0);
      }
      this.visionState.patternsObserved++;
      if (o.source === 'web-image') this.visionState.webImagesObserved++;
      const srcTag = o.source === 'web-image' ? 'Vision web' : 'Vision';
      if (recognized) {
        this.visionState.recognizedCount++;
        this.affection = clamp(this.affection + 0.03, 0, 1);
        this.curiosity = clamp(this.curiosity + 0.05, 0, 1);
        this.engine.agent.step({ learn: true, manualDopamine: 0.45 });
        this._emit('vision', '👁');
        this.speech = 'Forme reconnue : ' + res.label + ' (' + Math.round(res.confidence * 100) + ' % de confiance WTA).';
        this._log('vision', '👁', srcTag + ' : ' + res.label + ' reconnue (' + Math.round(res.confidence * 100) + ' %).');
      } else {
        this.curiosity = clamp(this.curiosity + 0.14, 0, 1);
        this.engine.agent.noradrenaline = clamp(this.engine.agent.noradrenaline + 0.12, 0.08, 1.0);
        this._emit('vision', o.train ? '👁' : '?');
        this.speech = o.train
          ? 'Nouvelle forme apprise dans ' + res.label + ' (' + Math.round(res.confidence * 100) + ' %).'
          : 'Forme inconnue ? (' + res.label + ' · ' + Math.round(res.confidence * 100) + ' %) — apprends-la moi !';
        this._log('vision', o.train ? '👁' : '?', (o.train ? srcTag + ' apprise : ' : 'Forme nouvelle : ') + res.label + ' (' + Math.round(res.confidence * 100) + ' %).');
      }
      this.mood = this._computeMood();
      return { ...res, recognized, visionState: { ...this.visionState } };
    }

    /**
     * Lobe Vigilance (AnomalyDetector) :
     * Reçoit une valeur de flux (ou un résultat déjà calculé par l'onglet Flux) et déclenche
     * un vrai réflexe d'alerte si anomalie détectée.
     */
    observeStreamValue(value, precomputed) {
      const ano = this.engine.anomaly;
      if (!ano) return null;
      const res = precomputed || ano.observe(Number(value), { learn: true });
      this.vigilanceState.lastValue = Number(value);
      this.vigilanceState.lastSurprise = Number((res.surprise || 0).toFixed(3));
      this.vigilanceState.samplesObserved++;

      if (res.isAnomaly) {
        if (this.sleeping) this.sleeping = false;
        this.vigilanceState.isAlert = true;
        this.vigilanceState.alertCooldown = 14;
        this.vigilanceState.anomaliesDetected++;
        this.curiosity = clamp(this.curiosity + 0.18, 0, 1);
        this.engine.agent.noradrenaline = clamp(this.engine.agent.noradrenaline + 0.24, 0.08, 1.0);
        this.pushWorkingMemory('Anomalie ' + (Number.isFinite(Number(value)) ? Number(value).toFixed(1) : String(value)), 'anomaly', 0.95);
        this.engine.agent.serotonin = clamp(this.engine.agent.serotonin - 0.14, 0.05, 1.0);
        this._emit('alert', '!');
        const valStr = Number.isFinite(Number(value)) ? Number(value).toFixed(1) : String(value);
        this.speech = 'Alerte vigilance ! Anomalie détectée (val ' + valStr + ', surprise ' + res.surprise.toFixed(2) + ').';
        this._log('vigilance', '!', 'Vigilance : anomalie (val ' + valStr + ', surprise ' + res.surprise.toFixed(2) + ').');
      } else {
        const wasAlert = this.vigilanceState.isAlert;
        this.vigilanceState.alertCooldown = Math.max(0, this.vigilanceState.alertCooldown - 5);
        if (this.vigilanceState.alertCooldown === 0) this.vigilanceState.isAlert = false;
        this.engine.agent.serotonin = clamp(this.engine.agent.serotonin + 0.03, 0.05, 1.0);
        if (wasAlert && !this.vigilanceState.isAlert) {
          this._emit('calm', '✦');
          this._log('vigilance', '✦', 'Vigilance : retour au calme (surprise ' + res.surprise.toFixed(2) + ').');
        }
      }
      this.mood = this._computeMood();
      return { ...res, vigilanceState: { ...this.vigilanceState } };
    }

    /**
     * Lobe Web (WebLearner) :
     * Notifié à chaque page apprise par WebLearner -> dopamine+, curiosité+, parole enrichie.
     */
    onWebPageLearned(entry) {
      if (!entry) return null;
      const title = String(entry.title || entry.displayUrl || entry.url || 'Page web').slice(0, 60);
      const words = Number(entry.words || 0);
      this.webState.lastTitle = title;
      this.webState.lastWords = words;
      this.webState.pagesNotified++;
      const dopaBonus = clamp(0.35 + Math.min(0.45, words / 120), 0.25, 0.85);
      this.curiosity = clamp(this.curiosity + 0.12, 0, 1);
      this.engine.agent.noradrenaline = clamp(this.engine.agent.noradrenaline + 0.10, 0.08, 1.0);
      this.engine.agent.net.dopamine = clamp(this.engine.agent.net.dopamine + dopaBonus, -3.0, 3.0);
      this.engine.agent.lastDopamine = dopaBonus;
      this._emit('web', '✦');
      this._log('web', '✦', 'Web : « ' + title + ' » (+' + words + ' mots).');
      this.pushWorkingMemory(title, 'web', 0.88);
      if (this.engine.sequence.tokenToId.size >= 6) {
        const assoc = this.composeSpeech(title);
        if (assoc) this.speech = assoc;
      }
      this.mood = this._computeMood();
      return { ...this.webState };
    }

    /** Consolidation multi-modules par sommeil (R-STDP replay + bilan réel des 5 lobes). */
    consolidateSleepAll(cycles) {
      const nets = [this.engine.sequence.net, this.engine.pattern.net, this.engine.anomaly.net, this.engine.agent.net];
      let driftBefore = 0;
      for (let i = 0; i < nets.length; i++) driftBefore += nets[i].getHomeostasisMetrics().homeostasisDrift;
      driftBefore /= nets.length;

      const rep = this.engine.agent.consolidateSleep(cycles || 5);

      let adaptationRecovered = 0;
      let synapsesCaptured = 0;
      for (let i = 0; i < nets.length; i++) {
        adaptationRecovered += nets[i].recoverSleepAdaptation(0.55).adaptationRecovered;
        const stcRep = nets[i].consolidateSynapses({ prpStrength: 0.9 });
        synapsesCaptured += stcRep.captured;
      }
      adaptationRecovered = round4(adaptationRecovered / nets.length);

      let synapsesPruned = 0;
      const agTel = this.engine.agent.net.getTelemetry();
      if (agTel.synapsesAlive > 60) {
        const pr = this.engine.agent.net.pruneWeakSynapses({ minWeight: 0.025, keepMinPerNeuron: 2, maxPrune: 32 });
        synapsesPruned = pr.pruned;
      }

      let driftAfter = 0;
      for (let i = 0; i < nets.length; i++) driftAfter += nets[i].getHomeostasisMetrics().homeostasisDrift;
      driftAfter /= nets.length;
      const stabilityGain = round4(Math.max(0, driftBefore - driftAfter) + adaptationRecovered * 0.5);

      const vocabWords = this.engine.sequence.tokenToId.size;
      const activeClusters = this.engine.pattern.clusterWins.filter(w => w > 0).length;
      const anomalySamples = this.engine.anomaly.samplesSeen || 0;
      const webPages = this.engine.web && Array.isArray(this.engine.web.history) ? this.engine.web.history.length : 0;
      this.sleepCycles++;
      this.energy = clamp(this.energy + 0.12, 0, 1);
      this.engine.agent.serotonin = clamp(this.engine.agent.serotonin + 0.05, 0.05, 1.0);
      this.engine.agent.noradrenaline = clamp(this.engine.agent.noradrenaline * 0.90 + 0.05, 0.08, 1.0);
      const report = {
        ...rep,
        episodesReplayed: rep.episodesReplayed !== undefined ? rep.episodesReplayed : rep.replayed,
        synapsesPruned,
        synapsesConsolidated: (rep.synapsesConsolidated || 0) + synapsesCaptured,
        synapsesCaptured,
        adaptationRecovered,
        stabilityGain,
        vocabWords,
        activeClusters,
        anomalySamples,
        webPages,
        sleepCycles: this.sleepCycles
      };
      this.lastSleepReport = report;
      this._log('sommeil', 'zZz', 'Sommeil : ' + report.episodesReplayed + ' rejeux · ' + synapsesPruned + ' élaguées · récup SFA ' + adaptationRecovered + '.');
      return report;
    }

    /** Bascule le sommeil : exécute une vraie consolidation multi-modules. */
    toggleSleep(force) {
      const next = force !== undefined ? !!force : !this.sleeping;
      this.sleeping = next;
      if (next) {
        this.scoldCooldown = 0;
        this.vigilanceState.isAlert = false;
        this.vigilanceState.alertCooldown = 0;
        const rep = this.consolidateSleepAll(5);
        this._emit('sleep', 'zZz');
        this.mood = 'endormie';
        return { ...this.getState(), replay: rep };
      }
      this._emit('wake', '✦');
      this.mood = this._computeMood();
      return this.getState();
    }

    /**
     * Compose une parole AUTHENTIQUE uniquement à partir des associations apprises
     * par SequenceLearner (aucune réponse pré-écrite façon LLM).
     */
    composeSpeech(prompt, opts) {
      const o = opts || {};
      const seq = this.engine.sequence;
      const vocabSize = seq.tokenToId.size;
      if (vocabSize < 6) {
        return 'Apprends-moi encore quelques mots (' + vocabSize + '/6) ou une page web pour que je puisse te répondre !';
      }
      const tokens = SequenceLearner.tokenize(prompt || '');
      let seedCtx = tokens.filter(t => seq.tokenToId.has(t));
      // Si la requête n'a pas de mot connu, essaie le dernier concept web ou visuel appris
      if (seedCtx.length === 0) {
        const hintStr = [this.webState.lastTitle || '', this.visionState.lastLabel || ''].join(' ');
        seedCtx = SequenceLearner.tokenize(hintStr).filter(t => seq.tokenToId.has(t)).slice(-2);
      }
      if (seedCtx.length === 0) {
        const all = seq.idToToken.map(e => e.token);
        seedCtx = all.slice(Math.max(0, all.length - 2));
      }
      const maxSteps = clamp(o.maxWords || 7, 3, 12);
      const chain = [];
      const seen = new Set();
      let ctx = seedCtx.slice(-3);
      // Si le dernier mot n'a pas encore de successeur synaptique (ex. première phrase), amorce sur le début du contexte connu
      const probeLast = seq.predictNext(ctx.join(' '), 3);
      const hasWordPred = probeLast && probeLast.some(p => !/^[,.;:!?()\[\]]+$/.test(p.token));
      if (!hasWordPred && seedCtx.length > 1) {
        ctx = seedCtx.slice(0, Math.min(2, seedCtx.length - 1));
      }
      for (let step = 0; step < maxSteps; step++) {
        const preds = seq.predictNext(ctx.join(' '), 5);
        if (!preds || preds.length === 0) break;
        const pick = preds.find(p => !seen.has(p.token) && (chain.length > 0 || !/^[,.;:!?()\[\]]+$/.test(p.token))) || preds.find(p => !seen.has(p.token)) || preds[0];
        if (!pick || !pick.token) break;
        chain.push(pick.token);
        seen.add(pick.token);
        ctx = ctx.concat([pick.token]).slice(-3);
      }
      if (chain.length === 0) {
        return 'Apprends-moi encore quelques mots (' + vocabSize + '/6) ou une page web pour que je puisse te répondre !';
      }
      let out = chain.join(' ').replace(/^[\s,.;:!?()\[\]]+/, '').replace(/\s+/g, ' ').trim();
      if (!out || out === '.') {
        return 'Apprends-moi encore quelques mots (' + vocabSize + '/6) ou une page web pour que je puisse te répondre !';
      }
      if (o.includeContext) {
        if (this.vigilanceState.isAlert) {
          out += ' (alerte vigilance !)';
        } else if (this.visionState.lastLabel && o.mentionVision) {
          out += ' · vision : ' + this.visionState.lastLabel;
        }
      }
      return out;
    }


    /** Détecte une intention simple et transparente (sans LLM caché). */
    detectIntent(text) {
      const low = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      if (!low) return 'statement';
      if (/^(bonjour|salut|coucou|bonsoir|hello|hey)\b/.test(low)) return 'greeting';
      if (/\b(merci|bravo|genial|super)\b/.test(low)) return 'thanks';
      if (/\b(comment vas|ca va|tu vas bien)\b/.test(low)) return 'how_are_you';
      if (/\b(qui es|ton nom|tu t'appelles|tu es qui)\b/.test(low)) return 'identity';
      if (/\b(promenade|promener|porte web|voyage|balade|decouvert|decouvertes|raconte ton voyage|ou es-tu alle|ou es tu alle)\b/.test(low)) return 'portal_recall';
      if (/\b(qu'as-tu appris|qu as tu appris|que sais-tu|combien de mots)\b/.test(low)) return 'memory_recall';
      if (/\b(vu|forme|image|vision|dessin)\b/.test(low)) return 'vision_recall';
      if (/\b(web|wikipedia|article|page|lu)\b/.test(low)) return 'web_recall';
      if (/\b(aime|mignon|gentil|adore|caresse)\b/.test(low)) return 'affection';
      if (/\b(mechant|gronde|non|stop|arrete)\b/.test(low)) return 'scold';
      if (/\b(dors|bonne nuit|sommeil|dodo|fatigue)\b/.test(low)) return 'sleep';
      if (low.includes('?') || /^(qui|que|quoi|pourquoi|comment|ou|quand|quel|quelle)\b/.test(low)) return 'question';
      return 'statement';
    }

    /** Enseigne ou corrige une paire Question -> Réponse directement dans dialogueMemory + SequenceLearner. */
    teachResponse(question, answer, opts) {
      const o = opts || {};
      const q = String(question || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      const a = cleanSpeechOutput(String(answer || '').replace(/\s+/g, ' ').trim().slice(0, 220));
      if (!q || !a || a === '.') return null;

      const qTokens = tokenizeDialogue(q);
      const normQ = qTokens.join(' ');
      const source = o.source || 'correction';
      const existing = this.dialogueMemory.find(it => it.qTokens.join(' ') === normQ);
      let entry;
      if (existing) {
        existing.a = a;
        existing.weight = clamp(existing.weight + 0.30, 0.2, 3.0);
        existing.source = source;
        existing.ts = Date.now();
        entry = existing;
      } else {
        entry = {
          id: 'dm_' + Date.now().toString(36) + '_' + this.dialogueMemory.length,
          q, qTokens, a,
          weight: o.weight !== undefined ? clamp(o.weight, 0.2, 3.0) : (source === 'starter' ? 1.0 : 1.35),
          uses: 0,
          source,
          ts: Date.now()
        };
        this.dialogueMemory.unshift(entry);
        if (this.dialogueMemory.length > 1500) {
          this.dialogueMemory.sort((x, y) => {
            const px = (x.source === 'user' || x.source === 'correction') ? 4.0 : (x.source === 'starter' ? 2.5 : (x.weight > 1.2 ? 2.0 : 0));
            const py = (y.source === 'user' || y.source === 'correction') ? 4.0 : (y.source === 'starter' ? 2.5 : (y.weight > 1.2 ? 2.0 : 0));
            return (py + y.weight + y.uses * 0.12) - (px + x.weight + x.uses * 0.12);
          });
          this.dialogueMemory.length = 1500;
        }
      }

      if (o.trainSeq !== false) {
        const epochs = o.epochs !== undefined ? o.epochs : (this.fastLearn ? 3 : 2);
        const prot = source === 'user' || source === 'correction' || source === 'starter';
        this.engine.sequence.learnSequence(q + ' ' + a, { epochs: clamp(epochs, 1, 5), protected: prot });
        this.engine.sequence.net.captureTaggedSynapses(0.90);
      }
      if (!o.silent) {
        this.speech = a;
        this.lastDialogueMatchId = entry.id;
        this.affection = clamp(this.affection + 0.04, 0, 1);
        this.engine.agent.step({ learn: true, manualDopamine: 0.32 });
        if (qTokens.length > 0) this.pushWorkingMemory(qTokens[qTokens.length - 1], 'chat', 0.85);
        this._emit('teach', '🎓');
        this._log('langage', '🎓', 'Réponse apprise : « ' + q.slice(0, 30) + ' » → « ' + a.slice(0, 36) + ' »');
        this._pushSpeechTurn('user', q, 0);
        this._pushSpeechTurn('gremlin', a, 0);
      }
      return entry;
    }

    /**
     * Enregistre une connaissance Q->R synthétisée depuis une découverte web (CuriosityEngine)
     * sans jamais écraser une réponse enseignée ou appréciée par l'utilisateur.
     */
    teachWebKnowledge(title, factSentence, opts) {
      const o = opts || {};
      const cleanTitle = String(title || '').replace(/\s+/g, ' ').trim();
      const rawFact = String(factSentence || '').replace(/\s+/g, ' ').trim();
      if (!cleanTitle || rawFact.length < 20) return null;
      const ans = cleanSpeechOutput(rawFact.slice(0, 230));
      if (!ans || ans === '.') return null;

      const src = o.source || 'curiosity';
      const questions = [
        'Parle-moi de ' + cleanTitle,
        'Qu’est-ce que ' + cleanTitle + ' ?',
        'Que sais-tu sur ' + cleanTitle + ' ?'
      ];
      if (o.domain && String(o.domain).length >= 4) {
        questions.push('Qu’as-tu découvert sur ' + String(o.domain).replace(/^www\./, '') + ' ?');
      }
      if (Array.isArray(o.concepts) && o.concepts.length > 0) {
        const topC = String(o.concepts[0] || '').trim();
        if (topC.length >= 4 && !cleanTitle.toLowerCase().includes(topC.toLowerCase())) {
          questions.push('Parle-moi de ' + topC);
        }
      }
      let saved = null;

      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        const qTokens = tokenizeDialogue(q);
        if (!qTokens.length) continue;
        const normQ = qTokens.join(' ');
        const existing = this.dialogueMemory.find(it => it.qTokens.join(' ') === normQ);
        if (existing) {
          // Protège les paires enseignées/corrigées ou likées par l'utilisateur
          const isProtected = existing.source === 'user' || existing.source === 'correction' || existing.weight > 1.35;
          if (isProtected) continue;
          existing.a = ans;
          existing.source = src;
          existing.ts = Date.now();
          saved = existing;
          continue;
        }
        const entry = {
          id: 'dm_web_' + Date.now().toString(36) + '_' + this.dialogueMemory.length + '_' + i,
          q, qTokens, a: ans,
          weight: src === 'portal' ? 1.08 : 1.02,
          uses: 0,
          source: src,
          ts: Date.now()
        };
        this.dialogueMemory.unshift(entry);
        saved = entry;
      }

      if (this.dialogueMemory.length > 1500) {
        this.dialogueMemory.sort((x, y) => {
          const px = (x.source === 'user' || x.source === 'correction') ? 4.0 : (x.source === 'starter' ? 2.5 : (x.weight > 1.2 ? 2.0 : 0));
          const py = (y.source === 'user' || y.source === 'correction') ? 4.0 : (y.source === 'starter' ? 2.5 : (y.weight > 1.2 ? 2.0 : 0));
          return (py + y.weight + y.uses * 0.12) - (px + x.weight + x.uses * 0.12);
        });
        this.dialogueMemory.length = 1500;
      }
      return saved;
    }

    /** Recherche la meilleure association Question -> Réponse dans dialogueMemory (TF-IDF léger + recouvrement). */
    findDialogueAssociation(userText) {
      if (!this.dialogueMemory.length) return null;
      const uTokens = tokenizeDialogue(userText);
      if (!uTokens.length) return null;
      const uNorm = uTokens.join(' ');
      const uSet = new Set(uTokens);
      const uContent = uTokens.filter(t => !DIALOGUE_STOPWORDS_FR.has(t));

      // Fréquence documentaire légère pour pondérer les mots rares plus fortement
      const df = new Map();
      for (let i = 0; i < this.dialogueMemory.length; i++) {
        const seen = new Set(this.dialogueMemory[i].qTokens);
        for (const tok of seen) df.set(tok, (df.get(tok) || 0) + 1);
      }
      const totalDocs = this.dialogueMemory.length + 1;

      let best = null;
      let bestScore = 0;
      for (let i = 0; i < this.dialogueMemory.length; i++) {
        const pair = this.dialogueMemory[i];
        const pNorm = pair.qTokens.join(' ');
        if (pNorm === uNorm) {
          const s = 1.0 * (0.75 + Math.min(1.5, pair.weight) * 0.25);
          if (s > bestScore) { bestScore = s; best = pair; }
          continue;
        }
        const pSet = new Set(pair.qTokens);
        let interW = 0, unionW = 0;
        const allToks = new Set([...uSet, ...pSet]);
        for (const tok of allToks) {
          const idf = Math.log(1 + totalDocs / (1 + (df.get(tok) || 0))) * (DIALOGUE_STOPWORDS_FR.has(tok) ? 0.35 : 1.0);
          unionW += idf;
          if (uSet.has(tok) && pSet.has(tok)) interW += idf;
        }
        let sim = unionW > 0 ? interW / unionW : 0;
        // Bonus si tous les mots clés de la question apprise apparaissent dans la phrase utilisateur
        if (pair.qTokens.length <= 4 && pair.qTokens.every(t => uSet.has(t))) {
          sim = Math.max(sim, 0.72);
        } else if (uContent.length > 0 && uContent.every(t => pSet.has(t))) {
          sim = Math.max(sim, 0.65);
        }
        const weighted = sim * (0.75 + Math.min(1.6, pair.weight) * 0.25);
        if (weighted > bestScore) {
          bestScore = weighted;
          best = pair;
        }
      }
      if (best && bestScore >= 0.34) {
        return { pair: best, score: round4(bestScore) };
      }
      return null;
    }

    /** Feedback 👍 / 👎 sur la dernière réponse du Gremlin : ajuste directement le poids synaptique/associatif. */
    giveDialogueFeedback(positive) {
      const ok = !!positive;
      let pair = null;
      if (this.lastDialogueMatchId) {
        pair = this.dialogueMemory.find(it => it.id === this.lastDialogueMatchId) || null;
      } else if (this.lastFreeThoughtId) {
        const ft = this.freeSpeechLog.find(it => it.id === this.lastFreeThoughtId);
        if (ft && ft.text === this.speech) {
          return this.rateFreeThought(this.lastFreeThoughtId, ok ? 1 : -1);
        }
      }
      if (ok) {
        if (pair) {
          pair.weight = clamp(pair.weight + 0.28, 0.15, 3.0);
          pair.uses = (pair.uses || 0) + 1;
        } else if (this.lastUserPrompt && this.speech) {
          pair = this.teachResponse(this.lastUserPrompt, this.speech, { source: 'user', silent: true, trainSeq: false });
          if (pair) this.lastDialogueMatchId = pair.id;
        }
        this.affection = clamp(this.affection + 0.03, 0, 1);
        this.engine.agent.serotonin = clamp(this.engine.agent.serotonin + 0.04, 0.05, 1.0);
        this.engine.sequence.net.captureTaggedSynapses(0.85);
        this.engine.agent.step({ learn: true, manualDopamine: 0.30 });
        this._emit('pet', '👍');
        this._log('langage', '👍', 'Réponse validée (+DA, association renforcée).');
        return { ok: true, positive: true, weight: pair ? round4(pair.weight) : null };
      } else {
        if (pair) {
          pair.weight = clamp(pair.weight - 0.38, 0.05, 3.0);
          if (pair.weight < 0.15) {
            this.dialogueMemory = this.dialogueMemory.filter(it => it.id !== pair.id);
          }
        }
        this.engine.agent.step({ learn: true, manualDopamine: -0.22 });
        this._emit('scold', '👎');
        this._log('langage', '👎', 'Réponse affaiblie — clique sur « Apprendre une réponse » pour me corriger.');
        return { ok: true, positive: false, weight: pair ? round4(pair.weight) : null, lastPrompt: this.lastUserPrompt };
      }
    }

    /**
     * Charge le pack d'amorce français (1 clic explicite) dans les VRAIES synapses SequenceLearner + dialogueMemory.
     * Jamais appelé automatiquement au démarrage (préserve le cerveau vierge par défaut).
     */
    loadStarterPackFR() {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      let pairsAdded = 0;
      const corpusParts = [];
      for (let i = 0; i < GREMLIN_STARTER_FR.length; i++) {
        const [q, a] = GREMLIN_STARTER_FR[i];
        const before = this.dialogueMemory.length;
        this.teachResponse(q, a, { source: 'starter', silent: true, trainSeq: false, weight: 1.05 });
        if (this.dialogueMemory.length > before) pairsAdded++;
        corpusParts.push(q + ' ' + a);
      }
      // Entraîne réellement les synapses STDP de SequenceLearner en 2 passes + capture STC
      this.engine.sequence.learnSequence(corpusParts.join(' '), { epochs: 2, protected: true });
      this.engine.sequence.net.captureTaggedSynapses(0.85);
      this.starterLoaded = true;
      this.speech = 'Super ! J’ai appris ' + this.dialogueMemory.length + ' échanges français dans mes vraies synapses SNN. Dis-moi bonjour ou pose-moi une question !';
      this.pushWorkingMemory('Français', 'chat', 0.85);
      this._emit('teach', '⚡');
      this._log('langage', '⚡', 'Pack d’amorce FR appris : ' + this.dialogueMemory.length + ' dialogues, ' + this.engine.sequence.tokenToId.size + ' mots.');
      const elapsedMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
      return {
        pairsAdded,
        totalPairs: this.dialogueMemory.length,
        vocabSize: this.engine.sequence.tokenToId.size,
        elapsedMs
      };
    }

    /** Résout le thème lumineux de l'habitat selon l'heure réelle quand habitatTheme === 'auto'. */
    resolveHabitatTheme(hourOverride) {
      if (this.habitatTheme && this.habitatTheme !== 'auto') return this.habitatTheme;
      const h = hourOverride !== undefined ? Number(hourOverride) : new Date().getHours();
      if (h >= 6 && h < 18) return 'day';
      if (h >= 18 && h < 21) return 'sunset';
      return 'night';
    }

    /** Retourne l'état des éléments évolutifs du décor liés aux VRAIES capacités du cerveau SNN. */
    getHabitatProps(hourOverride) {
      const webPages = this.engine.web && Array.isArray(this.engine.web.history) ? this.engine.web.history.length : 0;
      const webImages = this.engine.web && Array.isArray(this.engine.web.images) ? this.engine.web.images : [];
      const exp = (this.interactions.pets || 0) + (this.interactions.feeds || 0) + (this.interactions.plays || 0) +
        (this.interactions.talks || 0) + (this.sleepCycles || 0) * 3 + Math.floor(this.dialogueMemory.length / 4);
      const plantStage = exp >= 18 ? 3 : exp >= 9 ? 2 : exp >= 3 ? 1 : 0;
      const orbCrystals = Math.min(6, webPages + Math.min(3, Math.floor(this.dialogueMemory.length / 10)));

      // Vraie miniature 12x12 issue de la dernière image web OU du dernier cluster WTA appris
      let visionGrid12 = null;
      let visionLabel = this.visionState.lastLabel || null;
      if (webImages.length > 0 && Array.isArray(webImages[webImages.length - 1].grid)) {
        visionGrid12 = webImages[webImages.length - 1].grid;
        visionLabel = webImages[webImages.length - 1].label || visionLabel;
      } else if (this.visionState.lastClusterId >= 0 && this.engine.pattern && typeof this.engine.pattern.getClusterReceptiveField === 'function') {
        visionGrid12 = this.engine.pattern.getClusterReceptiveField(this.visionState.lastClusterId);
      }

      return {
        theme: this.resolveHabitatTheme(hourOverride),
        themeSetting: this.habitatTheme,
        plantStage,
        experience: exp,
        orbCrystals,
        webPages,
        visionGrid12,
        visionLabel,
        zones: {
          nest: { x: this.nest.x, y: this.nest.y, r: 0.095 },
          orb: { x: 0.14, y: 0.23, r: 0.085 },
          visionFrame: { x: 0.86, y: 0.25, w: 0.13, h: 0.17 },
          plant: { x: 0.86, y: 0.78, r: 0.095 }
        }
      };
    }

    /** Hit-test propre des éléments interactifs du décor (ne vole jamais un toucher sur le Gremlin). */
    hitTestHabitatProp(nx, ny) {
      // Si le toucher est sur le Gremlin, priorité absolue au Gremlin
      if (Math.hypot(nx - this.pos.x, ny - this.pos.y) < 0.13) return null;
      const z = this.getHabitatProps().zones;
      if (Math.hypot(nx - z.nest.x, ny - z.nest.y) <= z.nest.r) return 'nest';
      if (Math.hypot(nx - z.orb.x, ny - z.orb.y) <= z.orb.r) return 'orb';
      if (Math.abs(nx - z.visionFrame.x) <= z.visionFrame.w * 0.65 && Math.abs(ny - z.visionFrame.y) <= z.visionFrame.h * 0.65) return 'visionFrame';
      if (Math.hypot(nx - z.plant.x, ny - z.plant.y) <= z.plant.r) return 'plant';
      return null;
    }

    /** Déclenche l'interaction réelle liée à un élément du décor touché. */
    interactHabitatProp(propId) {
      if (propId === 'nest') {
        this.pos.x = this.nest.x;
        this.pos.y = this.nest.y - 0.04;
        if (!this.sleeping) {
          const rep = this.toggleSleep(true);
          this.speech = 'Je me blottis dans mon nid douillet… zZz (consolidation de mes synapses !)';
          return { prop: 'nest', action: 'sleep', state: rep };
        }
        const rep = this.toggleSleep(false);
        this.speech = 'Bonjour ! Je sors de mon nid tout reposé !';
        return { prop: 'nest', action: 'wake', state: rep };
      }
      if (propId === 'orb') {
        const pages = this.engine.web && Array.isArray(this.engine.web.history) ? this.engine.web.history : [];
        if (pages.length > 0) {
          const last = pages[pages.length - 1];
          this.speech = 'Mon orbe de savoir brille ! J’ai lu « ' + (last.title || 'une page web') + ' » (' + pages.length + ' page(s), ' + this.engine.sequence.tokenToId.size + ' mots).';
          this.pushWorkingMemory(last.title || 'Savoir web', 'web', 0.80);
        } else if (this.dialogueMemory.length > 0) {
          this.speech = 'Mon orbe conserve ' + this.dialogueMemory.length + ' dialogues appris et ' + this.engine.sequence.tokenToId.size + ' mots ! Active la curiosité Wikipédia FR pour y ajouter des cristaux.';
        } else {
          this.speech = 'Mon orbe de savoir attend ses premiers cristaux ! Clique sur « Apprendre les bases du français » ou active la curiosité Wikipédia FR.';
        }
        this.curiosity = clamp(this.curiosity + 0.06, 0, 1);
        this._emit('orb', '🔮');
        return { prop: 'orb', action: 'recall', speech: this.speech };
      }
      if (propId === 'visionFrame') {
        const props = this.getHabitatProps();
        if (props.visionLabel) {
          this.speech = 'Dans mon cadre 12×12, je me souviens de « ' + props.visionLabel + ' » (confiance ' + Math.round((this.visionState.lastConfidence || 0) * 100) + '%).';
          this.pushWorkingMemory(props.visionLabel, 'vision', 0.78);
        } else {
          this.speech = 'Mon cadre de vision 12×12 est encore vierge : dessine-moi une forme dans l’onglet Motifs 2D ou montre-moi une image web !';
        }
        this._emit('vision', '👁');
        return { prop: 'visionFrame', action: 'vision_recall', speech: this.speech };
      }
      if (propId === 'plant') {
        const stageNames = ['une petite graine', 'une jeune pousse', 'une belle tige feuillue', 'une fleur numérique lumineuse'];
        const st = this.getHabitatProps().plantStage;
        this.engine.agent.serotonin = clamp(this.engine.agent.serotonin + 0.05, 0.05, 1.0);
        this.affection = clamp(this.affection + 0.02, 0, 1);
        this.speech = 'Ma plante numérique est maintenant ' + stageNames[st] + ' grâce à nos interactions !';
        this.pushWorkingMemory('Plante', 'touch', 0.55);
        this._emit('plant', '🌿');
        return { prop: 'plant', action: 'plant_sparkle', stage: st, speech: this.speech };
      }
      return null;
    }

    /**
     * Dialogue complet avec le Gremlin (v1.9) :
     * - Apprend réellement la phrase si opts.learn !== false (défaut: voicePrefs.learnFromUser)
     * - Génère une réponse 100 % issue des synapses apprises (SequenceLearner + contexte réel SNN)
     * - Journalise dans speechHistory (borné à 16 échanges)
     */
    // Journal personnel. Seuls les deux champs de saisie manuelle appellent cette méthode.
    journalCommand(input, learn = true, now = Date.now()) {
      const raw = String(input).trim();
      const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ').trim();
      const cmd = norm(raw);
      if(/^ordinateur(?: |$)/.test(cmd)) {
        const found=this.engine.island.recallOnline(cmd.slice(10).trim());
        return found ? found.title+' · '+found.answer+' — '+found.url : 'Aucune fiche correspondante dans l’ordinateur.';
      }
      const save = raw.match(/^(?:retiens que|souviens-toi que|note que|corrige le dernier souvenir)\s*[: ]\s*(.+)$/i);
      if (save) {
        if (!learn) return 'Active l’apprentissage pour enregistrer un souvenir.';
        const correction = cmd.startsWith('corrige ');
        const value = save[1].trim();
        if (!value || value.length > 300) return 'Saisis entre 1 et 300 caractères.';
        const last = this.episodes[0];
        if (correction && !last) return 'Aucun souvenir à corriger.';
        if (last && last.text === value && this._journalDay(last.ts) === this._journalDay(now))
          return 'Déjà enregistré aujourd’hui.';
        if (correction) this.episodes.shift();
        this.episodes.unshift({ text: value, ts: correction ? last.ts : now, source: 'clavier' });
        this.episodes.length = Math.min(500, this.episodes.length);
        this.journalCursor = null;
        return correction ? 'Dernier souvenir corrigé.' : 'Souvenir enregistré.';
      }
      let hits;
      if (cmd === 'et avant' || cmd === 'souvenir precedent') {
        if (!this.journalCursor) return null;
        hits = this.journalCursor.slice(1);
      } else {
        const match = cmd.match(/^(?:mes souvenirs|rappelle moi|tu te souviens|que t ai je dit|de quoi te souviens tu)(?: (.*))?$/);
        if (!match) return null;
        let topic = (match[1] || '').replace(/^(?:ce que je t ai dit|mes souvenirs)\b/, '').trim();
        const yesterday = new Date(now);
        yesterday.setDate(yesterday.getDate() - 1);
        const day = /\bhier\b/.test(topic) ? this._journalDay(yesterday)
          : /\baujourd hui\b/.test(topic) ? this._journalDay(now) : null;
        const words = topic.replace(/\b(?:hier|aujourd hui|a propos de|sur|de|du|des|d|le|la|les|l|mon|ma|mes)\b/g, ' ').split(/\s+/).filter(Boolean);
        hits = this.episodes.filter(e => {
          if (day && this._journalDay(e.ts) !== day) return false;
          const tokens = norm(e.text).split(' ');
          return words.every(w => tokens.includes(w));
        });
      }
      this.journalCursor = hits;
      if (!hits.length) return 'Aucun autre souvenir correspondant.';
      const e = hits[0];
      return new Date(e.ts).toLocaleString('fr-FR') + ' · Clavier · « ' + e.text + ' »' +
        (hits.length > 1 ? ' · Écris « Et avant ? » pour continuer.' : '');
    }

    _journalDay(ts) {
      return new Date(ts).toDateString();
    }

    forgetEpisode(index) {
      if (!Number.isInteger(index) || index < 0 || index >= this.episodes.length) return false;
      this.episodes.splice(index, 1);
      this.journalCursor = null;
      return true;
    }

    converse(userText, opts) {
      const o = opts || {};
      const raw = String(userText || '').trim();
      if (!raw) {
        return {
          reply: this.speech,
          learnedTokens: 0,
          surprise: this.engine.sequence.lastSurprise,
          vocabSize: this.engine.sequence.tokenToId.size,
          learned: false,
          mood: this.mood
        };
      }
      if (this.sleeping) this.sleeping = false;
      this.scoldCooldown = 0;

      const shouldLearn = o.learn !== undefined ? !!o.learn : (this.voicePrefs.learnFromUser !== false);
      // Capture les mots encore inconnus avant apprentissage pour nourrir CuriosityEngine
      const preKnown = new Set();
      if (this.engine && this.engine.curiosity) {
        const rawToks = SequenceLearner.tokenize(raw);
        for (let i = 0; i < rawToks.length; i++) {
          if (this.engine.sequence.tokenToId.has(rawToks[i])) preKnown.add(rawToks[i]);
        }
      }
      let res = { tokensProcessed: 0, meanSurprise: this.engine.sequence.lastSurprise };
      const useFast = o.fastLearn !== undefined ? !!o.fastLearn : this.fastLearn;
      const defaultEpochs = useFast ? 3 : 2;
      if (shouldLearn) {
        res = this.engine.sequence.learnSequence(raw, { epochs: clamp(o.epochs || defaultEpochs, 1, 6) });
      } else if (typeof this.engine.sequence.evaluateSequence === 'function') {
        const ev = this.engine.sequence.evaluate(raw);
        if (ev && typeof ev.meanSurprise === 'number') res.meanSurprise = ev.meanSurprise;
      }

      this.interactions.talks++;
      this.affection = clamp(this.affection + 0.05, 0, 1);
      if (res.meanSurprise < 0.35) {
        this.engine.agent.serotonin = clamp(this.engine.agent.serotonin + 0.04, 0.05, 1.0);
      } else if (res.meanSurprise >= 0.65) {
        this.curiosity = clamp(this.curiosity + 0.10, 0, 1);
        this.engine.agent.noradrenaline = clamp(this.engine.agent.noradrenaline + 0.08, 0.08, 1.0);
      } else {
        this.curiosity = clamp(this.curiosity + 0.05, 0, 1);
      }
      if (res.tokensProcessed > 0) {
        const bonus = res.meanSurprise < 0.5 ? 0.35 : 0.20;
        this.engine.agent.step({ learn: true, manualDopamine: bonus });
      }

      this.lastUserPrompt = raw;
      const intent = this.detectIntent(raw);
      const assoc = this.findDialogueAssociation(raw);
      const topWmBefore = this.workingMemory.length > 0 ? this.workingMemory[0] : null;
      const tokensRaw = raw.toLowerCase().replace(/[^a-zàâäéèêëïîôöùûüç0-9' -]/gi, ' ').split(/\s+/).filter(w => w.length >= 4 && !/^-/.test(w));

      let reply = '';
      let matchedPairId = null;
      let matchScore = 0;

      const effMode = o.mode || this.speechMode || 'free';
      const useAssoc = assoc && assoc.pair && (effMode !== 'creative' || assoc.score >= 0.72);
      if (useAssoc) {
        reply = assoc.pair.a;
        matchedPairId = assoc.pair.id;
        matchScore = assoc.score;
        assoc.pair.uses = (assoc.pair.uses || 0) + 1;
        this.lastDialogueMatchId = matchedPairId;
      } else if (intent === 'portal_recall' && this.engine && this.engine.portal && Array.isArray(this.engine.portal.portalLog)) {
        const stops = this.engine.portal.portalLog.filter(e => e && !e.poorContent);
        if (stops.length > 0) {
          const latest = stops[0];
          const trail = stops.length >= 2
            ? ('Pendant ma promenade, je suis passé de « ' + stops[1].title + ' » à « ' + latest.title + ' ». ')
            : ('En promenade par la Porte Web, j’ai découvert « ' + latest.title + ' » (' + latest.domain + '). ');
          const cList = Array.isArray(latest.concepts) && latest.concepts.length > 0
            ? ('Concepts retenus : ' + latest.concepts.slice(0, 4).join(', ') + '. ')
            : '';
          const factStr = latest.fact ? latest.fact.slice(0, 170) : (latest.excerpt ? latest.excerpt.slice(0, 150) : '');
          reply = cleanSpeechOutput((trail + cList + factStr).trim());
        } else {
          reply = 'Je n’ai pas encore fait de découverte exploitable en promenade. Ouvre la Porte Web pour que j’aille explorer !';
        }
        this.lastDialogueMatchId = null;
      } else if (intent === 'memory_recall' && (this.dialogueMemory.length > 0 || this.engine.sequence.tokenToId.size >= 6)) {
        const pages = this.engine.web && Array.isArray(this.engine.web.history) ? this.engine.web.history.length : 0;
        const wmList = this.workingMemory.slice(0, 3).map(it => it.label).join(', ');
        reply = 'Je connais ' + this.engine.sequence.tokenToId.size + ' mots, ' + this.dialogueMemory.length + ' dialogues et ' + pages + ' page(s) web' + (wmList ? ' (mémoire active : ' + wmList + ').' : '.');
        this.lastDialogueMatchId = null;
      } else if (intent === 'vision_recall' && this.visionState.lastLabel) {
        reply = 'La dernière chose que j’ai vue dans mon cortex 12×12 est « ' + this.visionState.lastLabel + ' » !';
        this.lastDialogueMatchId = null;
      } else if (intent === 'web_recall' && this.webState.lastTitle) {
        reply = 'J’ai récemment lu « ' + this.webState.lastTitle + ' » sur le web (' + this.webState.pagesLearned + ' page(s) apprises).';
        this.lastDialogueMatchId = null;
      } else {
        const wmPrompt = (topWmBefore && topWmBefore.weight >= 0.35 && !raw.toLowerCase().includes(topWmBefore.label.toLowerCase()))
          ? (raw + ' ' + topWmBefore.label)
          : raw;
        if ((effMode === 'free' || effMode === 'creative') && this.engine.sequence.tokenToId.size >= 6) {
          const gen = this.engine.sequence.generateFreeSequence(wmPrompt, {
            temperature: this._effectiveFreeTemperature(),
            maxWords: o.maxWords || 9,
            minWords: 4,
            topK: 7
          });
          const usePretty = this.dialogueMemory.length > 0 || this.engine.sequence.tokenToId.size >= 24;
          if (gen && gen.tokens && gen.tokens.length > 0) {
            reply = usePretty ? gen.text : gen.tokens.join(' ').replace(/^[\s,.;:!?()\[\]]+/, '').trim();
          } else {
            reply = this.composeSpeech(wmPrompt, { includeContext: true, maxWords: o.maxWords || 7 });
          }
        } else {
          reply = this.composeSpeech(wmPrompt, { includeContext: true, maxWords: o.maxWords || 7 });
        }
        this.lastDialogueMatchId = null;
      }

      if (tokensRaw.length > 0) {
        this.pushWorkingMemory(tokensRaw[tokensRaw.length - 1], 'chat', 0.82);
      }
      this.speech = reply;
      this.mood = this._computeMood();
      this._pushSpeechTurn('user', raw, res.tokensProcessed);
      this._pushSpeechTurn('gremlin', reply, 0);
      if (this.engine && this.engine.curiosity && typeof this.engine.curiosity.ingestDialogue === 'function') {
        this.engine.curiosity.ingestDialogue(raw, { preKnown, surprise: res.meanSurprise });
      }
      this._emit('talk', res.meanSurprise >= 0.65 ? '✦' : '♪');
      this._log('langage', '♪', (shouldLearn ? 'Langage : +' + res.tokensProcessed + ' tok. ' : 'Dialogue : ') +
        '(surprise ' + Number(res.meanSurprise || 0).toFixed(2) + ') → « ' + reply.slice(0, 48) + ' »');
      return {
        reply,
        learnedTokens: res.tokensProcessed,
        surprise: res.meanSurprise,
        vocabSize: this.engine.sequence.tokenToId.size,
        learned: shouldLearn && res.tokensProcessed > 0,
        mood: this.mood,
        intent,
        matchedPairId,
        matchScore,
        dialoguePairs: this.dialogueMemory.length
      };
    }

    /** Alias rétro-compatible v1.2-v1.4. */
    talk(text, opts) {
      return this.converse(text, opts);
    }

    _canonicalFreeKey(text) {
      return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    }

    _effectiveFreeTemperature() {
      const ag = this.engine && this.engine.agent ? this.engine.agent : null;
      const da = ag ? (ag.lastDopamine || 0) : 0;
      const na = ag ? (ag.noradrenaline || 0.3) : 0.3;
      let t = clamp(this.freeSpeechCreativity, 0.2, 1.3);
      t += (na - 0.3) * 0.22;
      if (da > 0.1) t += 0.08;
      if (this.mood === 'curieux' || this.mood === 'joueur') t += 0.07;
      else if (this.mood === 'calme' || this.mood === 'endormi') t -= 0.08;
      return clamp(t, 0.25, 1.4);
    }

    setFreeSpeechPrefs(patch) {
      if (!patch || typeof patch !== 'object') {
        return {
          speechMode: this.speechMode,
          freeSpeechEnabled: this.freeSpeechEnabled,
          freeSpeechIntervalSec: this.freeSpeechIntervalSec,
          freeSpeechCreativity: this.freeSpeechCreativity
        };
      }
      if (patch.speechMode === 'guided' || patch.speechMode === 'free' || patch.speechMode === 'creative') {
        this.speechMode = patch.speechMode;
      }
      if (patch.freeSpeechEnabled !== undefined) {
        this.freeSpeechEnabled = !!patch.freeSpeechEnabled;
        if (this.freeSpeechEnabled && this._lastSpontaneousAt === 0) {
          this._lastSpontaneousAt = Date.now();
        }
      }
      if (patch.freeSpeechIntervalSec !== undefined) {
        const iv = Number(patch.freeSpeechIntervalSec);
        if (iv === 20 || iv === 45 || iv === 90) this.freeSpeechIntervalSec = iv;
      }
      if (patch.freeSpeechCreativity !== undefined) {
        const cr = Number(patch.freeSpeechCreativity);
        if (Number.isFinite(cr)) this.freeSpeechCreativity = clamp(cr, 0.2, 1.3);
      }
      return {
        speechMode: this.speechMode,
        freeSpeechEnabled: this.freeSpeechEnabled,
        freeSpeechIntervalSec: this.freeSpeechIntervalSec,
        freeSpeechCreativity: this.freeSpeechCreativity
      };
    }

    getFreeSpeechState() {
      return {
        speechMode: this.speechMode,
        freeSpeechEnabled: this.freeSpeechEnabled,
        freeSpeechIntervalSec: this.freeSpeechIntervalSec,
        freeSpeechCreativity: this.freeSpeechCreativity,
        log: this.freeSpeechLog.slice(),
        lastThoughtId: this.lastFreeThoughtId
      };
    }

    pauseFreeSpeechForBackground() {
      this._appPaused = true;
    }

    resumeFreeSpeechFromBackground() {
      this._appPaused = false;
    }

    /**
     * Parole libre SNN (v1.13) : génère une pensée fraîche, non scriptée, issue des vraies synapses
     * et de l'état vivant du cerveau (workingMemory, visionLabels, Wikipédia, humeur, questions ouvertes).
     */
    speakFreely(opts) {
      const o = opts || {};
      const seq = this.engine.sequence;
      const vocabSize = seq.tokenToId.size;
      const mode = (o.mode === 'guided' || o.mode === 'free' || o.mode === 'creative') ? o.mode : (this.speechMode || 'free');
      const effTemp = this._effectiveFreeTemperature();
      const rng = () => seq.net.rng.next();
      const pickArr = (arr) => arr.length ? arr[Math.floor(rng() * arr.length) % arr.length] : null;

      if (this.sleeping && !o.spontaneous) {
        this.sleeping = false;
      }

      // Contexte vivant réel du cerveau
      const wmItems = this.workingMemory.slice(0, 6);
      const camLabels = (this.engine.camera && Array.isArray(this.engine.camera.visionLabels))
        ? this.engine.camera.visionLabels.filter(it => it && it.label)
        : [];
      const visionNames = camLabels.map(it => it.label);
      if (this.visionState.lastLabel && !visionNames.includes(this.visionState.lastLabel)) {
        visionNames.push(this.visionState.lastLabel);
      }
      const webHist = (this.engine.curiosity && Array.isArray(this.engine.curiosity.history) && this.engine.curiosity.history.length > 0)
        ? this.engine.curiosity.history
        : (this.engine.web && Array.isArray(this.engine.web.history) ? this.engine.web.history : []);
      const webTitles = webHist.map(h => (h && (h.title || h.topic)) || '').filter(Boolean);
      const hasRichContext = wmItems.length > 0 || visionNames.length > 0 || webTitles.length > 0 || this.dialogueMemory.length > 0;

      // Collecte de mots-amorces réels pour SequenceLearner
      const collectSeedTokens = () => {
        if (o.seed) return SequenceLearner.tokenize(String(o.seed));
        const pool = [];
        for (let i = 0; i < wmItems.length; i++) pool.push(wmItems[i].label);
        for (let i = 0; i < webTitles.length && i < 4; i++) pool.push(webTitles[webTitles.length - 1 - i]);
        for (let i = 0; i < visionNames.length && i < 3; i++) pool.push(visionNames[i]);
        if (this.dialogueMemory.length > 0) {
          const dm = pickArr(this.dialogueMemory);
          if (dm && dm.q) pool.push(dm.q);
        }
        if (pool.length > 0) {
          const chosen = pickArr(pool);
          const toks = SequenceLearner.tokenize(chosen).filter(t => seq.tokenToId.has(t));
          if (toks.length > 0) return toks.slice(-2);
        }
        return [];
      };

      const isRecent = (txt) => {
        const k = this._canonicalFreeKey(txt);
        return !k || this._recentFreeKeys.includes(k);
      };

      // Cas honnête : cerveau vierge ou vocabulaire minuscule (< 6 mots)
      const buildTinyVocabCandidate = (attempt) => {
        const variants = [
          'Apprends-moi encore quelques mots (' + vocabSize + '/6) ou une page web pour que je puisse te parler librement !',
          'Mes synapses démarrent tout juste (' + vocabSize + '/6 mots). Clique sur « Bases du français » ou écris-moi une phrase !',
          'Je n’ai encore que ' + vocabSize + '/6 mots en mémoire : montre-moi un objet, une page Wikipédia ou apprends-moi un dialogue !',
          'Mon vocabulaire est tout neuf (' + vocabSize + '/6 mots) — nourris mes synapses SNN pour entendre mes premières pensées libres !'
        ];
        // La première fois (ou si jamais dit), privilégie la formulation canonique (compatible TEST 11)
        if (attempt === 0 && !isRecent(variants[0])) return { text: variants[0], source: 'snn', chain: [], seed: [] };
        for (let i = 0; i < variants.length; i++) {
          const idx = (attempt + i) % variants.length;
          if (!isRecent(variants[idx])) return { text: variants[idx], source: 'snn', chain: [], seed: [] };
        }
        return { text: variants[attempt % variants.length], source: 'snn', chain: [], seed: [] };
      };

      const buildBySource = (src, attempt) => {
        // 1. SNN pur : génération libre directe depuis SequenceLearner
        if (src === 'snn') {
          if (vocabSize < 6) return buildTinyVocabCandidate(attempt);
          const seed = attempt === 0 ? collectSeedTokens() : [];
          const gen = seq.generateFreeSequence(seed, {
            temperature: mode === 'guided' ? Math.min(0.45, effTemp) : effTemp,
            maxWords: mode === 'creative' ? 12 : 10,
            minWords: 4,
            topK: mode === 'creative' ? 9 : 7,
            includeSeed: attempt % 2 === 1
          });
          if (gen && gen.text) {
            const rawWords = gen.text.replace(/[.!?…]+$/, '').trim().split(/\s+/).filter(Boolean);
            const hasFiniteVerb = /\b(suis|es|est|sommes|êtes|sont|ai|as|a|avons|avez|ont|vais|vas|va|vont|fais|fait|font|peux|peut|veux|veut|dois|doit|aime|adore|pense|vois|voit|sens|sent|apprends|apprend|retiens|retient|explore|brille|vibre|illumine|observe|relie|intrigue|reste|semble)\b/i.test(gen.text);
            let finalTxt = gen.text;
            if (!hasFiniteVerb && rawWords.length >= 2 && rawWords.length <= 5) {
              const phrase = gen.text.replace(/[.!?…]+$/, '').trim();
              const smoothFrames = [
                'J’ai retenu « ' + phrase + ' ».',
                '« ' + phrase + ' » m’intrigue.',
                'J’aime observer « ' + phrase + ' ».',
                'Mes synapses repensent à « ' + phrase + ' ».'
              ];
              finalTxt = cleanSpeechOutput(smoothFrames[attempt % smoothFrames.length]);
            }
            return { text: finalTxt, source: 'snn', chain: gen.chain, seed: gen.seed };
          }
          return buildTinyVocabCandidate(attempt);
        }

        // 2. Mémoire active / dialogues appris + association SNN
        if (src === 'memory') {
          if (wmItems.length > 0) {
            const item = wmItems[(attempt + Math.floor(rng() * wmItems.length)) % wmItems.length];
            const gen = vocabSize >= 6
              ? seq.generateFreeSequence(item.label, { temperature: effTemp, maxWords: 7, minWords: 3, topK: 6 })
              : { text: '', chain: [], seed: [] };
            const frames = [
              'Je repense à « ' + item.label + ' »… ' + (gen.text || 'ça fait vibrer ma mémoire active !'),
              'Dans ma mémoire active, « ' + item.label + ' » reste bien vivant' + (gen.text ? ' : ' + gen.text : '.'),
              'Mes synapses relient encore « ' + item.label + ' »' + (gen.text ? ' à : ' + gen.text : ' à mes souvenirs récents !')
            ];
            return { text: cleanSpeechOutput(frames[attempt % frames.length]), source: 'memory', chain: gen.chain || [], seed: gen.seed || [item.label] };
          }
          if (this.dialogueMemory.length > 0) {
            const pair = this.dialogueMemory[(attempt + Math.floor(rng() * this.dialogueMemory.length)) % this.dialogueMemory.length];
            const gen = vocabSize >= 6
              ? seq.generateFreeSequence(pair.q, { temperature: effTemp, maxWords: 6, minWords: 3 })
              : { text: '', chain: [], seed: [] };
            const txt = mode === 'guided'
              ? pair.a
              : ('Je me souviens de notre échange sur « ' + pair.q.slice(0, 46) + ' »' + (gen.text ? ' — ' + gen.text : ' !'));
            return { text: cleanSpeechOutput(txt), source: 'memory', chain: gen.chain || [], seed: gen.seed || [] };
          }
        }

        // 3. Vision caméra / cortex 12x12
        if (src === 'vision' && visionNames.length > 0) {
          const obj = visionNames[(attempt + Math.floor(rng() * visionNames.length)) % visionNames.length];
          const gen = vocabSize >= 6
            ? seq.generateFreeSequence(obj, { temperature: effTemp, maxWords: 6, minWords: 3 })
            : { text: '', chain: [], seed: [] };
          const frames = [
            'J’ai encore en tête « ' + obj + ' » dans mon cortex visuel 12×12' + (gen.text ? ' — ' + gen.text : ' !'),
            'Quand je repense à « ' + obj + ' » que tu m’as montré' + (gen.text ? ', mes synapses murmurent : ' + gen.text : ', je suis curieux d’en voir d’autres !'),
            'Ma vision garde la trace de « ' + obj + ' »' + (gen.text ? ' · ' + gen.text : ' dans mes neurones visuels.')
          ];
          return { text: cleanSpeechOutput(frames[attempt % frames.length]), source: 'vision', chain: gen.chain || [], seed: gen.seed || [obj] };
        }

        // 4. Découvertes Wikipédia FR / Web
        if (src === 'web' && webTitles.length > 0) {
          const title = webTitles[webTitles.length - 1 - ((attempt + Math.floor(rng() * Math.min(5, webTitles.length))) % Math.min(5, webTitles.length))];
          const gen = vocabSize >= 6
            ? seq.generateFreeSequence(title, { temperature: effTemp, maxWords: 7, minWords: 3 })
            : { text: '', chain: [], seed: [] };
          const frames = [
            'Ma lecture sur « ' + title + ' » m’intrigue encore' + (gen.text ? ' : ' + gen.text : ' !'),
            'En repensant à « ' + title + ' »' + (gen.text ? ', mes synapses associent : ' + gen.text : ', j’ai envie d’explorer un autre sujet !'),
            'Ce que j’ai appris sur « ' + title + ' » brille dans mon orbe de savoir' + (gen.text ? ' — ' + gen.text : '.')
          ];
          return { text: cleanSpeechOutput(frames[attempt % frames.length]), source: 'web', chain: gen.chain || [], seed: gen.seed || [title] };
        }

        // 4b. Découverte fraîche de la Porte Web (SNN amorcé sur les nouveaux mots)
        if (src === 'portal' && o.seedText && vocabSize >= 4) {
          const gen = seq.generateFreeSequence(String(o.seedText), { temperature: effTemp, maxWords: 9, minWords: 3, topK: 7 });
          if (gen && gen.text) {
            return { text: cleanSpeechOutput(gen.text), source: 'portal', chain: gen.chain || [], seed: gen.seed || [] };
          }
        }

        // 5. État interne / humeur / ambiance habitat
        if (src === 'mood') {
          const theme = this.resolveHabitatTheme();
          const themeLabel = theme === 'night' ? 'la nuit étoilée' : (theme === 'sunset' ? 'le crépuscule' : (theme === 'neon' ? 'l’ambiance néon' : 'la lumière du jour'));
          const energyPct = Math.round(this.energy * 100);
          const gen = vocabSize >= 10
            ? seq.generateFreeSequence([], { temperature: effTemp, maxWords: 6, minWords: 3 })
            : { text: '', chain: [], seed: [] };
          const frames = o.wake
            ? [
                'Je viens de me réveiller tout doux, mes synapses consolidées bourdonnent (' + energyPct + ' % d’énergie) !',
                'Bonjour ! Après ce sommeil réparateur, je me sens ' + this.mood + ' sous ' + themeLabel + '.'
              ]
            : [
                'Je me sens ' + this.mood + ' sous ' + themeLabel + ' (' + energyPct + ' % d’énergie)' + (gen.text ? ' — ' + gen.text : '.'),
                'Sous ' + themeLabel + ', mes neurones tournent paisiblement' + (gen.text ? ' : ' + gen.text : ' (' + vocabSize + ' mots en mémoire).'),
                'Humeur du moment : ' + this.mood + ' ! J’ai ' + vocabSize + ' mots reliés dans mes synapses' + (gen.text ? ' · ' + gen.text : '.')
              ];
          return { text: cleanSpeechOutput(frames[attempt % frames.length]), source: 'mood', chain: gen.chain || [], seed: gen.seed || [] };
        }

        // 6. Question ouverte et curieuse adressée à l'utilisateur
        if (src === 'question') {
          const topicA = (wmItems[0] && wmItems[0].label) || (webTitles.length > 0 ? webTitles[webTitles.length - 1] : null) || (visionNames[0] || null);
          const topicB = (visionNames[0] && visionNames[0] !== topicA ? visionNames[0] : null) ||
            (webTitles.length > 1 && webTitles[webTitles.length - 2] !== topicA ? webTitles[webTitles.length - 2] : null) ||
            (wmItems[1] ? wmItems[1].label : null);
          const qFrames = [];
          const uname = typeof this.userName === 'string' ? this.userName.trim() : '';
          if (topicA && topicB) {
            if (uname) {
              qFrames.push('Dis ' + uname + ', quel lien vois-tu entre « ' + topicA + ' » et « ' + topicB + ' » ?');
            } else {
              qFrames.push('Dis-moi, quel lien vois-tu entre « ' + topicA + ' » et « ' + topicB + ' » ?');
            }
          }
          if (topicA) {
            qFrames.push('Tu peux m’en dire plus sur « ' + topicA + ' » ? Mes synapses sont curieuses !');
            qFrames.push('Qu’est-ce qui te plaît autour de « ' + topicA + ' » ?');
          }
          qFrames.push('De quoi as-tu envie de discuter aujourd’hui ? Je peux apprendre de nouveaux mots tout de suite !');
          qFrames.push('Veux-tu me montrer un objet à la caméra ou explorer un sujet surprise ensemble ?');
          return { text: cleanSpeechOutput(qFrames[attempt % qFrames.length]), source: 'question', chain: [], seed: topicA ? [topicA] : [] };
        }

        return buildTinyVocabCandidate(attempt);
      };

      // Choix de la séquence de sources candidates selon le mode
      let candidateSources = [];
      if (o.source && ['portal', 'snn', 'memory', 'vision', 'web', 'mood', 'question'].includes(o.source)) {
        candidateSources = [o.source, 'snn', 'mood', 'question'];
      } else if (o.wake) {
        candidateSources = ['mood', 'snn', 'memory'];
      } else if (mode === 'creative') {
        candidateSources = ['snn', 'snn', 'snn', 'memory', 'mood'];
      } else if (mode === 'guided') {
        if (this.dialogueMemory.length > 0) candidateSources.push('memory');
        if (webTitles.length > 0) candidateSources.push('web');
        if (visionNames.length > 0) candidateSources.push('vision');
        if (vocabSize >= 6) candidateSources.push('snn');
        candidateSources.push('mood', 'question');
      } else {
        // Mode 'free' : rotation naturelle entre toutes les sources réellement nourries
        if (vocabSize < 6 && !hasRichContext) {
          candidateSources = ['snn'];
        } else {
          const avail = [];
          if (vocabSize >= 6) avail.push('snn');
          if (wmItems.length > 0 || this.dialogueMemory.length > 0) avail.push('memory');
          if (visionNames.length > 0) avail.push('vision');
          if (webTitles.length > 0) avail.push('web');
          avail.push('mood', 'question');
          // Décale pour varier à chaque appel consécutif
          this._lastFreeSourceIdx = (this._lastFreeSourceIdx + 1) % avail.length;
          for (let i = 0; i < avail.length; i++) {
            candidateSources.push(avail[(this._lastFreeSourceIdx + i) % avail.length]);
          }
        }
      }

      let chosen = null;
      for (let attempt = 0; attempt < Math.max(5, candidateSources.length); attempt++) {
        const src = candidateSources[attempt % candidateSources.length];
        const cand = buildBySource(src, attempt);
        if (cand && cand.text) {
          chosen = cand;
          if (!isRecent(cand.text)) break;
        }
      }
      if (!chosen || !chosen.text) {
        chosen = buildTinyVocabCandidate(0);
      }

      const nowDate = new Date(typeof o.nowMs === 'number' ? o.nowMs : Date.now());
      const ts = String(nowDate.getHours()).padStart(2, '0') + ':' + String(nowDate.getMinutes()).padStart(2, '0');
      this._freeSpeechCounter++;
      const id = 'ft_' + nowDate.getTime().toString(36) + '_' + this._freeSpeechCounter;
      const entry = {
        id,
        text: chosen.text,
        source: chosen.source || 'snn',
        mood: this.mood,
        ts,
        rating: 0,
        chain: Array.isArray(chosen.chain) ? chosen.chain.slice(0, 18) : [],
        seed: Array.isArray(chosen.seed) ? chosen.seed.slice(0, 4) : []
      };

      this.freeSpeechLog.unshift(entry);
      if (this.freeSpeechLog.length > 18) this.freeSpeechLog.length = 18;
      const key = this._canonicalFreeKey(entry.text);
      if (key) {
        this._recentFreeKeys.unshift(key);
        if (this._recentFreeKeys.length > 16) this._recentFreeKeys.length = 16;
      }

      this.lastFreeThoughtId = id;
      this.lastDialogueMatchId = null;
      this.speech = entry.text;
      this.mood = this._computeMood();
      this._pushSpeechTurn('gremlin', entry.text, 0);
      this._emit('talk', '💭');
      this._log('langage', '💭', 'Parole libre [' + entry.source + '/' + mode + '] → « ' + entry.text.slice(0, 52) + ' »');

      return {
        id,
        reply: entry.text,
        text: entry.text,
        source: entry.source,
        mode,
        mood: this.mood,
        temperature: Number(effTemp.toFixed(2)),
        chain: entry.chain,
        seed: entry.seed,
        vocabSize
      };
    }

    /**
     * Déclencheur autonome de parole libre : respecte freeSpeechEnabled, sommeil,
     * arrière-plan (_appPaused) et cadence freeSpeechIntervalSec.
     */
    maybeSpeakSpontaneously(nowMs) {
      const now = typeof nowMs === 'number' ? nowMs : Date.now();
      if (!this.freeSpeechEnabled || this._appPaused) return null;
      if (this.sleeping) {
        this._wasSleeping = true;
        return null;
      }
      if (this._wasSleeping) {
        this._wasSleeping = false;
        if (now - this._lastSpontaneousAt >= 8000) {
          this._lastSpontaneousAt = now;
          return this.speakFreely({ spontaneous: true, wake: true, nowMs: now });
        }
        return null;
      }
      const intervalMs = this.freeSpeechIntervalSec * 1000;
      if (this._lastSpontaneousAt > 0 && (now - this._lastSpontaneousAt) < intervalMs) {
        return null;
      }
      this._lastSpontaneousAt = now;
      return this.speakFreely({ spontaneous: true, nowMs: now });
    }

    /**
     * Note 👍 (+1) ou 👎 (-1) une pensée libre : ajuste directement les vraies arêtes
     * synaptiques SequenceLearner (STC capture ou dépression douce) + neuromodulateurs.
     */
    rateFreeThought(id, delta) {
      const targetId = id || this.lastFreeThoughtId;
      const entry = targetId ? this.freeSpeechLog.find(it => it.id === targetId) : null;
      if (!entry) return { ok: false, reason: 'not_found' };
      const d = delta > 0 ? 1 : (delta < 0 ? -1 : 0);
      if (d === 0) return { ok: false, reason: 'neutral' };

      const res = this.engine.sequence.reinforceTransitionChain(entry.chain || [], d);
      entry.rating = d;
      if (d > 0) {
        this.affection = clamp(this.affection + 0.02, 0, 1);
        this.engine.agent.step({ learn: true, manualDopamine: 0.22 });
        this._emit('feedback_pos', '👍');
        this._log('langage', '👍', 'Pensée libre renforcée (STC : ' + res.updatedEdges + ' arête(s), ' + res.captured + ' consolidée(s)).');
      } else {
        this.engine.agent.noradrenaline = clamp(this.engine.agent.noradrenaline - 0.03, 0.08, 1.0);
        this._emit('feedback_neg', '👎');
        this._log('langage', '👎', 'Pensée libre atténuée (' + res.updatedEdges + ' arête(s) ajustée(s)).');
      }
      return {
        ok: true,
        id: entry.id,
        rating: d,
        updatedEdges: res.updatedEdges,
        captured: res.captured
      };
    }

    /** Parole spontanée 100 % issue du cerveau SNN (sans saisie utilisateur). */
    speakSpontaneous(opts) {
      return this.speakFreely(Object.assign({ spontaneous: false }, opts || {}));
    }

    /**
     * État unifié des 5 lobes du cerveau SNN + Indice d'entraînement honnête (0..100 %).
     * (Mesure réelle d'activité et d'entraînement des 5 modules, PAS un QI humain.)
     */
    getCortexStatus() {
      const seq = this.engine.sequence;
      const pat = this.engine.pattern;
      const ano = this.engine.anomaly;
      const ag = this.engine.agent;
      const web = this.engine.web;

      const vocabWords = seq.tokenToId.size;
      const activeClusters = pat.clusterWins.filter(w => w > 0).length;
      const patternsSeen = pat.patternsSeen || 0;
      const anomalySamples = ano.samplesSeen || 0;
      const portalPages = (this.engine.portal && Array.isArray(this.engine.portal.portalLog))
        ? this.engine.portal.portalLog.filter(e => e && !e.poorContent).length
        : 0;
      const webPages = (web && Array.isArray(web.history) ? web.history.length : 0) + portalPages;

      const sLang = Math.min(1, vocabWords / 40);
      const sVis = Math.min(1, activeClusters / 4) * 0.6 + Math.min(1, patternsSeen / 12) * 0.4;
      const sVig = Math.min(1, anomalySamples / 30);
      const sMot = Math.min(1, ag.steps / 150) * 0.5 + Math.min(1, ag.goalsReached / 8) * 0.5;
      const sWeb = Math.min(1, webPages / 3);
      const indexPct = Math.round(((sLang + sVis + sVig + sMot + sWeb) / 5) * 100);

      return {
        indexPct,
        lobes: {
          langage: {
            pct: Math.round(sLang * 100),
            vocabWords,
            surprise: Number((seq.avgSurprise || 0).toFixed(3))
          },
          vision: {
            pct: Math.round(sVis * 100),
            activeClusters,
            patternsSeen,
            webImages: web && Array.isArray(web.images) ? web.images.length : 0,
            lastLabel: this.visionState.lastLabel,
            lastConfidence: this.visionState.lastConfidence
          },
          vigilance: {
            pct: Math.round(sVig * 100),
            samples: anomalySamples,
            anomalies: this.vigilanceState.anomaliesDetected,
            isAlert: this.vigilanceState.isAlert,
            lastSurprise: Number((ano.lastSurprise || this.vigilanceState.lastSurprise || 0).toFixed(3))
          },
          motricite: {
            pct: Math.round(sMot * 100),
            arena: ag.arena,
            steps: ag.steps,
            goals: ag.goalsReached,
            walls: ag.wallHits
          },
          web: {
            pct: Math.round(sWeb * 100),
            pages: webPages,
            lastTitle: this.webState.lastTitle
          }
        },
        journal: this.journal.slice(-6).reverse()
      };
    }

    /** Un pas temps réel du Gremlin piloté par le vrai SNN (R-STDP + homéostasie + vigilance). */
    tick(opts) {
      const o = opts || {};
      const learn = o.learn !== undefined ? o.learn : true;
      this.tickCount++;
      this.decayWorkingMemory(this.sleeping ? 0.992 : 0.986);
      if (this.scoldCooldown > 0) this.scoldCooldown--;
      if (this.vigilanceState.alertCooldown > 0) {
        this.vigilanceState.alertCooldown--;
        if (this.vigilanceState.alertCooldown === 0) this.vigilanceState.isAlert = false;
      }

      const ag = this.engine.agent;

      if (this.sleeping) {
        this.pos.x += (this.nest.x - this.pos.x) * 0.14;
        this.pos.y += (this.nest.y - this.pos.y) * 0.14;
        this.energy = clamp(this.energy + 0.018, 0, 1);
        this.hunger = clamp(this.hunger + 0.001, 0, 1);
        if (this.tickCount % 10 === 0) {
          this.consolidateSleepAll(2);
        }
        if (this.energy >= 0.99 && this.autonomous) {
          this.sleeping = false;
          this._emit('wake', '✦');
        }
        this.mood = this._computeMood();
        return this.getState();
      }

      // Physique du jouet rebondissant
      if (this.toy.active) {
        this.toy.x += this.toy.vx;
        this.toy.y += this.toy.vy;
        this.toy.vy += 0.0015;
        if (this.toy.x < 0.10 || this.toy.x > 0.90) { this.toy.vx *= -0.88; this.toy.x = clamp(this.toy.x, 0.10, 0.90); }
        if (this.toy.y < 0.24 || this.toy.y > 0.82) { this.toy.vy *= -0.82; this.toy.y = clamp(this.toy.y, 0.24, 0.82); }
        this.toy.vx *= 0.995;
        if (Math.abs(this.toy.vx) < 0.002 && Math.abs(this.toy.vy) < 0.002 && this.toy.y > 0.78) {
          this.toy.active = false;
        }
      }

      if (this.autonomous) {
        const stepRes = ag.step({ learn });
        const sp = stepRes.motorSpikes;
        const spSum = Math.max(1, sp[0] + sp[1] + sp[2] + sp[3]);
        let vx = ((sp[2] - sp[3]) / spSum) * 0.042;
        let vy = ((sp[1] - sp[0]) / spSum) * 0.032;

        if (this.food.active) {
          const dx = this.food.x - this.pos.x;
          const dy = this.food.y - this.pos.y;
          const d = Math.hypot(dx, dy) || 1;
          vx += (dx / d) * 0.028 * (0.5 + 0.5 * this.hunger);
          vy += (dy / d) * 0.022 * (0.5 + 0.5 * this.hunger);
          this.gazeTarget = { x: this.food.x, y: this.food.y };
        } else if (this.toy.active) {
          const dx = this.toy.x - this.pos.x;
          const dy = this.toy.y - this.pos.y;
          const d = Math.hypot(dx, dy) || 1;
          vx += (dx / d) * 0.026 * (0.4 + 0.6 * this.curiosity);
          vy += (dy / d) * 0.020 * (0.4 + 0.6 * this.curiosity);
          this.gazeTarget = { x: this.toy.x, y: this.toy.y };
        }

        // Friandise lancée (mode tactile v1.7) : glisse puis s'arrête, le Gremlin la poursuit
        if (this.food.active && (Math.abs(this.food.vx || 0) > 0.0005 || Math.abs(this.food.vy || 0) > 0.0005)) {
          this.food.x += this.food.vx;
          this.food.y += this.food.vy;
          this.food.vy += 0.0012;
          if (this.food.x < 0.12 || this.food.x > 0.88) { this.food.vx *= -0.7; this.food.x = clamp(this.food.x, 0.12, 0.88); }
          if (this.food.y < 0.36 || this.food.y > 0.82) { this.food.vy *= -0.55; this.food.y = clamp(this.food.y, 0.36, 0.82); }
          this.food.vx *= 0.93;
          this.food.vy *= 0.93;
        }
        // Suivi doux du doigt / zone d'intérêt (mode tactile v1.7)
        if (this.touchInterest && !this.food.active && !this.toy.active) {
          const ix = this.touchInterest.x - this.pos.x;
          const iy = this.touchInterest.y - this.pos.y;
          const id = Math.hypot(ix, iy) || 1;
          if (id > 0.06) {
            vx += (ix / id) * 0.016;
            vy += (iy / id) * 0.012;
          }
        }
        this.vel.x = this.vel.x * 0.45 + vx * 0.55;
        this.vel.y = this.vel.y * 0.45 + vy * 0.55;
        this.pos.x = clamp(this.pos.x + this.vel.x, 0.14, 0.86);
        this.pos.y = clamp(this.pos.y + this.vel.y, 0.34, 0.80);
        if (Math.abs(this.vel.x) > 0.002) this.facing = this.vel.x >= 0 ? 1 : -1;

        if (this.food.active && Math.hypot(this.food.x - this.pos.x, this.food.y - this.pos.y) < 0.095) {
          this.food.active = false;
          this.hunger = clamp(this.hunger - 0.42, 0, 1);
          this.energy = clamp(this.energy + 0.26, 0, 1);
          this.affection = clamp(this.affection + 0.06, 0, 1);
          ag.step({ learn, manualDopamine: 0.85 });
          this._emit('eat', '♪');
        }

        if (this.toy.active && Math.hypot(this.toy.x - this.pos.x, this.toy.y - this.pos.y) < 0.10) {
          this.toy.vx = (this.pos.x < 0.5 ? 1 : -1) * 0.028;
          this.toy.vy = -0.026;
          this.curiosity = clamp(this.curiosity + 0.07, 0, 1);
          this.affection = clamp(this.affection + 0.03, 0, 1);
          this.energy = clamp(this.energy - 0.015, 0.05, 1);
          ag.step({ learn, manualDopamine: 0.55 });
          this._emit('catch', '✦');
        }

        // Vigilance auto optionnelle (uniquement si activée par l'utilisateur)
        if (this.vigilanceState.autoVigilance && this.tickCount % 4 === 0) {
          const bioVal = 50 + Math.sin(this.tickCount * 0.25) * 6 + (this.engine.agent.net.rng.next() - 0.5) * 4;
          this.observeStreamValue(bioVal);
        }

        this.energy = clamp(this.energy - 0.0025, 0.05, 1);
        this.hunger = clamp(this.hunger + 0.0022, 0, 1);
        this.curiosity = clamp(this.curiosity * 0.92 + ag.noradrenaline * 0.08, 0.05, 1);
      }

      this.mood = this._computeMood();
      return this.getState();
    }

    getState() {
      const ag = this.engine.agent;
      const tel = this.engine.getTelemetry();
      return {
        name: this.name,
        autonomous: this.autonomous,
        sleeping: this.sleeping,
        mood: this.mood,
        energy: Number(this.energy.toFixed(3)),
        hunger: Number(this.hunger.toFixed(3)),
        curiosity: Number(this.curiosity.toFixed(3)),
        affection: Number(this.affection.toFixed(3)),
        pos: { ...this.pos },
        vel: { ...this.vel },
        facing: this.facing,
        gazeTarget: { ...this.gazeTarget },
        nest: { ...this.nest },
        food: { ...this.food },
        toy: { ...this.toy },
        lastReaction: { ...this.lastReaction },
        speech: this.speech,
        voicePrefs: { ...this.voicePrefs },
        micPrefs: { ...this.micPrefs },
        speechHistory: this.speechHistory.slice(-16),
        speechMode: this.speechMode,
        freeSpeechEnabled: this.freeSpeechEnabled,
        freeSpeechIntervalSec: this.freeSpeechIntervalSec,
        freeSpeechCreativity: this.freeSpeechCreativity,
        freeSpeechLog: this.freeSpeechLog.slice(0, 18),
        lastFreeThoughtId: this.lastFreeThoughtId,
        workingMemory: this.getWorkingMemory(),
        lastSleepReport: this.lastSleepReport ? { ...this.lastSleepReport } : null,
        homeostasis: this.engine.agent.net.getHomeostasisMetrics(),
        synapticHealth: this.engine.getSynapticHealth(),
        userName: this.userName,
        dialoguePairs: this.dialogueMemory.length,
        maxDialogues: 1500,
        fastLearn: this.fastLearn,
        starterLoaded: this.starterLoaded,
        habitatTheme: this.habitatTheme,
        habitatProps: this.getHabitatProps(),
        sleepCycles: this.sleepCycles,
        tickCount: this.tickCount,
        interactions: { ...this.interactions },
        visionState: { ...this.visionState },
        vigilanceState: { ...this.vigilanceState },
        webState: { ...this.webState },
        cortex: this.getCortexStatus(),
        brain: {
          firingRateHz: tel.firingRateHz,
          dopamine: Number(ag.lastDopamine.toFixed(3)),
          noradrenaline: Number(ag.noradrenaline.toFixed(3)),
          serotonin: Number(ag.serotonin.toFixed(3)),
          avgSurprise: tel.avgSurprise,
          vocabWords: this.engine.sequence.tokenToId.size,
          maxVocab: this.engine.sequence.maxVocab,
          webPages: (this.engine.web && Array.isArray(this.engine.web.history) ? this.engine.web.history.length : 0) + (this.engine.portal && Array.isArray(this.engine.portal.portalLog) ? this.engine.portal.portalLog.filter(e => e && !e.poorContent).length : 0),
          agentSteps: ag.steps,
          motorSpikes: ag.lastMotorSpikes.slice()
        }
      };
    }

    toJSON() {
      return {
        name: this.name,
        autonomous: this.autonomous,
        sleeping: this.sleeping,
        energy: this.energy,
        hunger: this.hunger,
        curiosity: this.curiosity,
        affection: this.affection,
        pos: { ...this.pos },
        facing: this.facing,
        food: { ...this.food },
        toy: { ...this.toy },
        mood: this.mood,
        lastReaction: { ...this.lastReaction },
        speech: this.speech,
        sleepCycles: this.sleepCycles,
        tickCount: this.tickCount,
        interactions: { ...this.interactions },
        visionState: { ...this.visionState },
        vigilanceState: { ...this.vigilanceState },
        webState: { ...this.webState },
        journal: this.journal.slice(-12),
        voicePrefs: { ...this.voicePrefs },
        micPrefs: { ...this.micPrefs },
        speechHistory: this.speechHistory.slice(-16),
        ...(this.speechMode !== 'free' || this.freeSpeechIntervalSec !== 45 || Math.abs(this.freeSpeechCreativity - 0.75) > 1e-4
          ? { fsCfg: [this.speechMode, this.freeSpeechIntervalSec, round4(this.freeSpeechCreativity)] }
          : {}),
        ...(this.freeSpeechLog.length > 0
          ? { fsLog: this.freeSpeechLog.slice(0, 18).map(it => [it.id, it.text, it.source, it.mood, it.ts, it.rating || 0, (it.chain || []).map(e => [e.from, e.to]), it.seed || []]) }
          : {}),
        workingMemory: this.getWorkingMemory(),
        lastSleepReport: this.lastSleepReport ? { ...this.lastSleepReport } : null,
        fastLearn: this.fastLearn,
        starterLoaded: this.starterLoaded,
        userName: this.userName,
        habitatTheme: this.habitatTheme,
        episodes: this.episodes.map(e => ({ ...e })),
        dialogueMemory: this.dialogueMemory.slice(0, 1500).map(it => [it.q, it.a, round4(it.weight), it.uses || 0, it.source || 'user', it.ts || 0])
      };
    }

    static fromJSON(engine, data) {
      if (!data || typeof data !== 'object') return new GremlinCreature(engine);
      // Migration unique des valeurs livrées avant la v1.19.2.
      const vp = data.voicePrefs;
      if (vp && !vp.defaultsVersion) {
        const voicePrefs = { ...vp };
        if (vp.rate === 1) voicePrefs.rate = 0.80;
        if (vp.pitch === 1.15) voicePrefs.pitch = 1.05;
        return new GremlinCreature(engine, { ...data, voicePrefs });
      }
      return new GremlinCreature(engine, data);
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

  /** Extraction sûre des images de contenu depuis du HTML (http:/https: uniquement). */
  function extractImagesFromHtml(html, baseUrl, opts) {
    const o = opts || {};
    const out = [];
    const seen = new Set();
    let base;
    try { base = new URL(String(baseUrl)); } catch (e) { return out; }
    if (base.protocol !== 'http:' && base.protocol !== 'https:') return out;
    const maxImages = o.maxImages || 12;
    const fallbackLabel = String(o.pageTitle || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const junkRe = /(?:^|[\/._-])(?:pixel|spacer|1x1|blank|transparent|sprite|favicon|badge|spinner|loader|icon|logo|avatar|emoji)(?:[\/._-]|$)|\.(?:ico|cur|svg)(?:\?|$)/i;

    function addCandidate(rawUrl, rawLabel, source) {
      if (out.length >= maxImages) return;
      const href = decodeHtmlEntities(String(rawUrl || '')).trim();
      if (!href || href[0] === '#') return;
      if (/^(?:data|javascript|mailto|tel|file|blob|ftp|about|intent):/i.test(href)) return;
      let u;
      try { u = new URL(href, base); } catch (e) { return; }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      u.hash = '';
      const norm = u.href;
      if (seen.has(norm)) return;
      if (junkRe.test(u.pathname + u.search)) return;
      seen.add(norm);
      const label = decodeHtmlEntities(String(rawLabel || '')).replace(/\s+/g, ' ').trim().slice(0, 40) || fallbackLabel;
      out.push({ url: norm, label, source: source || 'img' });
    }

    const cleanHtml = String(html == null ? '' : html).replace(/<!--[\s\S]*?-->/g, ' ');

    // 1. Balises meta og:image / twitter:image
    const metaRe = /<meta\b[^>]*>/gi;
    let mm;
    while ((mm = metaRe.exec(cleanHtml)) !== null && out.length < maxImages) {
      const tag = mm[0];
      if (!/(?:property|name)\s*=\s*["']?(?:og:image|twitter:image)["']?/i.test(tag)) continue;
      const cm = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i);
      if (cm) addCandidate(cm[1] || cm[2] || cm[3], fallbackLabel, 'og');
    }

    // 2. Balises <img> (src, data-src, srcset)
    const imgRe = /<img\b[^>]*>/gi;
    let im;
    while ((im = imgRe.exec(cleanHtml)) !== null && out.length < maxImages) {
      const tag = im[0];
      const wm = tag.match(/\bwidth\s*=\s*["']?(\d+)/i);
      const hm = tag.match(/\bheight\s*=\s*["']?(\d+)/i);
      if ((wm && Number(wm[1]) > 0 && Number(wm[1]) < 48) || (hm && Number(hm[1]) > 0 && Number(hm[1]) < 48)) continue;

      let chosen = '';
      const srcM = tag.match(/\b(?:data-src|data-lazy-src|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i);
      if (srcM) chosen = srcM[1] || srcM[2] || srcM[3] || '';
      if (!chosen || /^data:/i.test(chosen)) {
        const ssM = tag.match(/\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if (ssM) {
          const parts = (ssM[1] || ssM[2] || '').split(',').map(p => p.trim().split(/\s+/)[0]).filter(Boolean);
          if (parts.length) chosen = parts[Math.min(1, parts.length - 1)];
        }
      }
      if (!chosen) continue;
      const altM = tag.match(/\b(?:alt|title)\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const alt = altM ? (altM[1] || altM[2] || '') : '';
      addCandidate(chosen, alt, 'img');
    }
    return out;
  }

  /**
   * Encode une image RGBA (width x height) en champ récepteur 12x12 [0..1]
   * optimisé pour PatternLearner (WTA + STDP) : recadrage carré centré + contraste + contours Sobel.
   */
  function imageDataToGrid12(rgba, width, height, mode) {
    const W = Math.max(1, width | 0);
    const H = Math.max(1, height | 0);
    const m = mode || 'auto';
    const side = Math.min(W, H);
    const offX = Math.floor((W - side) / 2);
    const offY = Math.floor((H - side) / 2);

    // Moyenne par cellule 12x12 en luminance Rec.709
    const lum = new Float64Array(144);
    let lumSum = 0;
    for (let gy = 0; gy < 12; gy++) {
      const y0 = offY + Math.floor((gy * side) / 12);
      const y1 = Math.max(y0 + 1, offY + Math.floor(((gy + 1) * side) / 12));
      for (let gx = 0; gx < 12; gx++) {
        const x0 = offX + Math.floor((gx * side) / 12);
        const x1 = Math.max(x0 + 1, offX + Math.floor(((gx + 1) * side) / 12));
        let sum = 0, cnt = 0;
        for (let y = y0; y < y1 && y < H; y++) {
          for (let x = x0; x < x1 && x < W; x++) {
            const p = (y * W + x) * 4;
            const a = (rgba[p + 3] !== undefined ? rgba[p + 3] : 255) / 255;
            const l = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) / 255;
            sum += l * a;
            cnt++;
          }
        }
        const v = cnt > 0 ? sum / cnt : 0;
        lum[gy * 12 + gx] = v;
        lumSum += v;
      }
    }
    const meanLum = lumSum / 144;

    // Canal 1 : contraste (écart absolu à la moyenne — préserve les silhouettes clair/foncé)
    const contrast = new Float64Array(144);
    let maxC = 0;
    for (let i = 0; i < 144; i++) {
      const d = Math.abs(lum[i] - meanLum);
      contrast[i] = d;
      if (d > maxC) maxC = d;
    }

    // Canal 2 : contours Sobel 3x3 (structure des photos)
    const edge = new Float64Array(144);
    let maxE = 0;
    const at = (x, y) => lum[clamp(y, 0, 11) * 12 + clamp(x, 0, 11)];
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) {
        const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
        const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
        const e = Math.hypot(gx, gy);
        edge[y * 12 + x] = e;
        if (e > maxE) maxE = e;
      }
    }

    const flat = maxC < 0.03 && maxE < 0.05;
    const raw = new Float64Array(144);
    if (flat) {
      return { grid: raw, activeCells: 0, meanLum: Number(meanLum.toFixed(3)), flat: true };
    }

    for (let i = 0; i < 144; i++) {
      const nc = maxC > 1e-6 ? contrast[i] / maxC : 0;
      const ne = maxE > 1e-6 ? edge[i] / maxE : 0;
      raw[i] = m === 'contrast' ? nc : (m === 'edge' ? ne : (0.62 * nc + 0.38 * ne));
    }

    // Mise en forme adaptative (densité cible ~22..40% pour le régime WTA+STDP)
    const sorted = Array.from(raw).sort((a, b) => a - b);
    const thresh = Math.max(0.28, sorted[Math.floor(144 * 0.64)]);
    const maxR = sorted[143] || 1;
    const grid = new Float64Array(144);
    let activeCells = 0;
    for (let i = 0; i < 144; i++) {
      if (raw[i] >= thresh && maxR > thresh) {
        const val = clamp(0.45 + 0.55 * ((raw[i] - thresh) / Math.max(1e-6, maxR - thresh)), 0, 1);
        grid[i] = Number(val.toFixed(2));
        activeCells++;
      }
    }
    return { grid, activeCells, meanLum: Number(meanLum.toFixed(3)), flat: activeCells < 4 };
  }

  /** Décodeur binaire pure-JS sans dépendance pour BMP 24/32 bits et PPM/PGM (Node & hors ligne). */
  function decodeSimpleImageBytes(bytes) {
    if (!bytes || bytes.length < 18) return null;
    // 1. BMP ('BM') non compressé 24 ou 32 bits
    if (bytes[0] === 0x42 && bytes[1] === 0x4d && bytes.length >= 54) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const dataOff = dv.getUint32(10, true);
      const width = dv.getInt32(18, true);
      const rawH = dv.getInt32(22, true);
      const bpp = dv.getUint16(28, true);
      const comp = dv.getUint32(30, true);
      const height = Math.abs(rawH);
      const topDown = rawH < 0;
      if (comp !== 0 || (bpp !== 24 && bpp !== 32) || width < 1 || height < 1 || width > 2048 || height > 2048) return null;
      const bytesPerPx = bpp / 8;
      const rowStride = Math.floor((width * bytesPerPx + 3) / 4) * 4;
      if (dataOff + rowStride * height > bytes.length) return null;
      const rgba = new Uint8Array(width * height * 4);
      for (let y = 0; y < height; y++) {
        const srcY = topDown ? y : (height - 1 - y);
        const rowOff = dataOff + srcY * rowStride;
        for (let x = 0; x < width; x++) {
          const s = rowOff + x * bytesPerPx;
          const d = (y * width + x) * 4;
          rgba[d] = bytes[s + 2];     // R
          rgba[d + 1] = bytes[s + 1]; // G
          rgba[d + 2] = bytes[s];     // B
          rgba[d + 3] = bytesPerPx === 4 ? bytes[s + 3] : 255;
        }
      }
      return { rgba, width, height };
    }
    // 2. PPM P6 ou PGM P5 binaire
    if (bytes[0] === 0x50 && (bytes[1] === 0x35 || bytes[1] === 0x36)) {
      const isRgb = bytes[1] === 0x36;
      let idx = 2;
      const tokens = [];
      while (idx < bytes.length && tokens.length < 3) {
        while (idx < bytes.length && (bytes[idx] <= 32 || bytes[idx] === 35)) {
          if (bytes[idx] === 35) { while (idx < bytes.length && bytes[idx] !== 10) idx++; }
          else idx++;
        }
        let tok = '';
        while (idx < bytes.length && bytes[idx] > 32 && bytes[idx] !== 35) {
          tok += String.fromCharCode(bytes[idx++]);
        }
        if (tok) tokens.push(tok);
      }
      if (tokens.length < 3) return null;
      idx++; // un caractère blanc après maxval
      const width = Number(tokens[0]), height = Number(tokens[1]), maxVal = Number(tokens[2]);
      if (!width || !height || width > 2048 || height > 2048 || maxVal <= 0 || maxVal > 255) return null;
      const stride = isRgb ? 3 : 1;
      if (idx + width * height * stride > bytes.length) return null;
      const rgba = new Uint8Array(width * height * 4);
      for (let i = 0; i < width * height; i++) {
        const s = idx + i * stride;
        const d = i * 4;
        rgba[d] = bytes[s];
        rgba[d + 1] = isRgb ? bytes[s + 1] : bytes[s];
        rgba[d + 2] = isRgb ? bytes[s + 2] : bytes[s];
        rgba[d + 3] = 255;
      }
      return { rgba, width, height };
    }
    return null;
  }

  /**
   * Télécharge une image http(s) et la convertit en grille 12x12 [0..1].
   * Gère proprement CORS, timeouts et formats non supportés sans jamais bloquer le crawl.
   */
  async function decodeImageUrlToGrid12(url, opts) {
    const o = opts || {};
    const norm = normalizeUrl(url);
    if (!norm) return { ok: false, reason: 'invalid_url' };
    if (typeof o.imageDecoder === 'function') {
      return await o.imageDecoder(norm, o);
    }
    if (typeof fetch !== 'function') return { ok: false, reason: 'no_fetch' };

    const timeoutMs = o.timeoutMs || 9000;
    const maxBytes = o.maxBytes || 2500000;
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
      let res;
      try {
        res = await fetch(norm, { signal: ctrl.signal, mode: 'cors', redirect: 'follow', credentials: 'omit' });
      } catch (e) {
        if (ext && ext.aborted) throw abortError();
        if (timedOut) return { ok: false, reason: 'timeout' };
        const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
        return { ok: false, reason: inBrowser ? 'cors' : 'network' };
      }
      if (!res.ok) return { ok: false, reason: 'http', status: res.status };
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct && (ct.includes('text/') || ct.includes('svg') || ct.includes('icon') || ct.includes('json'))) {
        return { ok: false, reason: 'unsupported' };
      }

      // Branche navigateur / Android WebView : Blob -> createImageBitmap / Image -> Canvas 48x48
      const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
      if (inBrowser && typeof res.blob === 'function') {
        const blob = await res.blob();
        if (!blob || blob.size === 0 || blob.size > maxBytes) return { ok: false, reason: 'too_large' };
        let bmp = null;
        let imgEl = null;
        let objUrl = null;
        try {
          if (typeof createImageBitmap === 'function') {
            bmp = await createImageBitmap(blob);
          } else {
            objUrl = URL.createObjectURL(blob);
            imgEl = await new Promise((resolve, reject) => {
              const im = new Image();
              im.onload = () => resolve(im);
              im.onerror = () => reject(new Error('decode'));
              im.src = objUrl;
            });
          }
          const srcObj = bmp || imgEl;
          const sw = srcObj.width || srcObj.naturalWidth || 0;
          const sh = srcObj.height || srcObj.naturalHeight || 0;
          if (sw < 24 || sh < 24) return { ok: false, reason: 'too_small' };
          const side = Math.min(sw, sh);
          const sx = Math.floor((sw - side) / 2);
          const sy = Math.floor((sh - side) / 2);
          const cv = document.createElement('canvas');
          cv.width = 48;
          cv.height = 48;
          const ctx = cv.getContext('2d');
          ctx.drawImage(srcObj, sx, sy, side, side, 0, 0, 48, 48);
          const imgData = ctx.getImageData(0, 0, 48, 48);
          const enc = imageDataToGrid12(imgData.data, 48, 48, o.mode || 'auto');
          return {
            ok: true,
            grid: enc.grid,
            grid144: Array.from(enc.grid),
            activeCells: enc.activeCells,
            flat: enc.flat,
            width: sw,
            height: sh
          };
        } catch (e) {
          return { ok: false, reason: 'decode' };
        } finally {
          if (bmp && typeof bmp.close === 'function') bmp.close();
          if (objUrl) URL.revokeObjectURL(objUrl);
        }
      }

      // Branche Node.js : octets bruts -> décodeur BMP/PPM/PGM sans dépendance
      const ab = await res.arrayBuffer();
      if (!ab || ab.byteLength === 0 || ab.byteLength > maxBytes) return { ok: false, reason: 'too_large' };
      const decoded = decodeSimpleImageBytes(new Uint8Array(ab));
      if (!decoded) return { ok: false, reason: 'no_decoder' };
      if (decoded.width < 12 || decoded.height < 12) return { ok: false, reason: 'too_small' };
      const enc = imageDataToGrid12(decoded.rgba, decoded.width, decoded.height, o.mode || 'auto');
      return {
        ok: true,
        grid: enc.grid,
        grid144: Array.from(enc.grid),
        activeCells: enc.activeCells,
        flat: enc.flat,
        width: decoded.width,
        height: decoded.height
      };
    } finally {
      clearTimeout(timer);
      if (ext) ext.removeEventListener('abort', onExt);
    }
  }

  class WebLearner {
    constructor(engine, opts) {
      const o = opts || {};
      this.engine = engine;
      this.historyMax = o.historyMax || 100;
      this.maxCharsPerPage = o.maxCharsPerPage || 16000;
      this.vocabCap = o.vocabCap || 4000;
      this.history = [];
      this.images = [];
      this.imagesMax = o.imagesMax || 60;
      this._seenImages = new Set();
      this.totalImages = 0;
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
      this.images = [];
      this.totalImages = 0;
      if (!this.running) this._seenImages = new Set();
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
        images: isHtml || !ct ? extractImagesFromHtml(body, finalUrl, { pageTitle: extracted.title }) : [],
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
      const maxChars = clamp(Number(o.maxChars) || 4500, 800, 12000);
      const data = await this._wikiApi(lang, {
        action: 'query', redirects: '1', prop: 'extracts|info|links|pageimages', inprop: 'url',
        piprop: 'thumbnail|original', pithumbsize: '320',
        explaintext: '1', exchars: String(maxChars), exsectionformat: 'plain', plnamespace: '0', pllimit: String(maxLinks),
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
      const wikiImages = [];
      const imgUrl = (page.thumbnail && page.thumbnail.source) || (page.original && page.original.source) || '';
      if (imgUrl && isHttpUrl(imgUrl) && !/\.svg(?:\?|$)/i.test(imgUrl)) {
        wikiImages.push({ url: imgUrl, label: String(page.title || '').slice(0, 40), source: 'wikipedia' });
      }
      const redirectedFrom = (data && data.query && Array.isArray(data.query.redirects) && data.query.redirects.length > 0)
        ? String(data.query.redirects[0].from || '')
        : '';
      return { title: page.title, redirectedFrom, pageid: page.pageid || 0, url, text: sentences.join('\n'), sentences, links, images: wikiImages, lang };
    }

    async searchWikipedia(query, opts) {
      const o = opts || {};
      const lang = this._wikiLang(o.lang);
      const q = String(query || '').trim();
      if (!q) return [];
      const limit = clamp(Number(o.limit) || 4, 1, 10);
      const data = await this._wikiApi(lang, {
        action: 'query',
        list: 'search',
        srnamespace: '0',
        srlimit: String(limit),
        srsearch: q
      }, o);
      const list = (data && data.query && Array.isArray(data.query.search)) ? data.query.search : [];
      return list.map(r => String((r && r.title) || '').trim()).filter(Boolean);
    }

    async fetchWikipediaRandomTitles(opts) {
      const o = opts || {};
      const lang = this._wikiLang(o.lang);
      const limit = clamp(Number(o.limit) || 6, 1, 12);
      const data = await this._wikiApi(lang, {
        action: 'query',
        list: 'random',
        rnnamespace: '0',
        rnlimit: String(limit)
      }, o);
      const list = (data && data.query && Array.isArray(data.query.random)) ? data.query.random : [];
      return list.map(r => String((r && r.title) || '').trim()).filter(Boolean);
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

      const learnImages = o.learnImages !== undefined ? !!o.learnImages : true;
      const maxImagesPerPage = clamp(o.maxImagesPerPage || 3, 1, 8);
      const maxImagesTotal = clamp(o.maxImagesTotal || 12, 1, 40);
      const summary = {
        mode, learned: [], skipped: [], errors: [], pagesLearned: 0, wordsLearned: 0,
        imagesLearned: 0, imagesSkipped: 0, imageSkipReasons: {},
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
          if (this.engine && this.engine.gremlin && typeof this.engine.gremlin.onWebPageLearned === 'function') {
            this.engine.gremlin.onWebPageLearned(entry);
          }
          summary.learned.push(entry);
          summary.pagesLearned++;
          summary.wordsLearned += entry.words;
          emit({ type: 'learned', page: entry, url: pageUrl, title: entry.title, queuedLinks: added, queued: queue.length, depth: item.depth, learned: summary.pagesLearned, maxPages });

          // Apprentissage de la vision sur les images de la page (12x12 -> PatternLearner -> Gremlin)
          if (learnImages && summary.imagesLearned < maxImagesTotal && Array.isArray(page.images) && page.images.length > 0) {
            let pageImgCount = 0;
            for (let imIdx = 0; imIdx < page.images.length && pageImgCount < maxImagesPerPage && summary.imagesLearned < maxImagesTotal; imIdx++) {
              if (signal && signal.aborted) { summary.aborted = true; break; }
              const im = page.images[imIdx];
              if (!im || !im.url || this._seenImages.has(im.url)) continue;
              this._seenImages.add(im.url);
              let dec;
              try {
                dec = await decodeImageUrlToGrid12(im.url, { signal, timeoutMs: o.imageTimeoutMs || 9000, imageDecoder: o.imageDecoder });
              } catch (e) {
                if (e && e.name === 'AbortError') { summary.aborted = true; break; }
                dec = { ok: false, reason: 'decode' };
              }
              if (!dec || !dec.ok || dec.flat || dec.activeCells < 6) {
                const reason = (dec && dec.reason) || (dec && dec.flat ? 'flat' : 'decode');
                summary.imagesSkipped++;
                summary.imageSkipReasons[reason] = (summary.imageSkipReasons[reason] || 0) + 1;
                emit({ type: 'image', status: 'skipped', url: im.url, label: im.label || '', reason });
                continue;
              }
              const imgLabel = (im.label || entry.title || 'Image web').slice(0, 40);
              const patRes = (this.engine && this.engine.gremlin && typeof this.engine.gremlin.observePattern === 'function')
                ? this.engine.gremlin.observePattern(dec.grid, { train: true, label: imgLabel, source: 'web-image', url: im.url })
                : this.engine.pattern.trainPattern(dec.grid);
              const imgRec = {
                url: im.url,
                pageUrl,
                label: (patRes && patRes.label) || imgLabel,
                clusterId: patRes ? patRes.clusterId : -1,
                confidence: patRes ? Number((patRes.confidence || 0).toFixed(3)) : 0,
                activeCells: dec.activeCells,
                grid144: dec.grid144,
                learnedAt: new Date().toISOString()
              };
              this.images.push(imgRec);
              if (this.images.length > this.imagesMax) this.images.splice(0, this.images.length - this.imagesMax);
              this.totalImages++;
              summary.imagesLearned++;
              pageImgCount++;
              emit({ type: 'image', status: 'learned', ...imgRec });
            }
          }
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
        images: this.images.map(im => ({ ...im, grid144: Array.isArray(im.grid144) ? im.grid144.slice() : [] })),
        imagesMax: this.imagesMax,
        visitedUrls: this.visitedUrls.slice(),
        totalPages: this.totalPages,
        totalWords: this.totalWords,
        totalImages: this.totalImages,
        lastError: this.lastError
      };
    }

    static fromJSON(engine, data) {
      const w = new WebLearner(engine, data || {});
      if (!data) return w;
      w.history = Array.isArray(data.history) ? data.history.map(h => ({ ...h })) : [];
      w.images = Array.isArray(data.images) ? data.images.map(im => ({ ...im, grid144: Array.isArray(im.grid144) ? im.grid144.slice() : [] })) : [];
      w._seenImages = new Set(w.images.map(im => im.url));
      w.totalImages = data.totalImages || w.images.length;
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

  /* =========================================================================
   * Compagnon SNN autonome — second Gremlin à réseau impulsionnel séparé (v1.18)
   * ========================================================================= */
  const COMPANION_STARTER_PHRASES = [
    'les étoiles brillent doucement ce soir',
    'j adore explorer des idées nouvelles avec toi',
    'la musique calme réveille notre curiosité',
    'un petit jeu de mots chasse vite l ennui',
    'chaque synapse garde une trace lumineuse',
    'la nature cache mille secrets fascinants',
    'on peut imaginer une aventure ensemble',
    'un peu de repos recharge notre énergie',
    'le vent transporte des histoires curieuses',
    'les couleurs vives donnent bonne humeur',
    'poser une question ouvre une porte nouvelle',
    'apprendre ensemble rend la journée joyeuse'
  ];

  const COMPANION_PROMPTS = [
    (topic, me, main) => topic ? ('Dis ' + main + ', tu penses encore à ' + topic + ' ?') : ('Coucou ' + main + ', tu fais quoi de beau ?'),
    (topic, me, main) => topic ? ('J aime bien quand on parle de ' + topic + ', ' + main + ' !') : ('Hé ' + main + ', on invente une petite idée ensemble ?'),
    (topic, me, main) => topic ? ('Tu crois que ' + topic + ' cache encore un secret ?') : ('Je sens mes synapses qui pétillent aujourd hui !'),
    (topic, me, main) => 'Un petit coucou de ' + me + ' pour chasser l ennui !',
    (topic, me, main) => 'Dis ' + main + ', quelle découverte t a le plus surpris ?',
    (topic, me, main) => 'Si on rêvait d étoiles et de voyages curieux ?'
  ];

  const COMPANION_MOODS = ['joueuse', 'curieuse', 'complice', 'rêveuse', 'calme'];

  function sanitizeCompanionName(name) {
    const s = String(name === undefined || name === null ? '' : name)
      .replace(/[\x00-\x1f\x7f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24);
    return s || 'Nova';
  }

  class CompanionGremlin {
    constructor(engine, opts) {
      const o = opts || {};
      this.engine = engine;
      this.name = sanitizeCompanionName(o.name !== undefined ? o.name : 'Nova');
      this.enabled = o.enabled !== undefined ? !!o.enabled : true;
      // v1.19.0 stored the default mute even when no profile had been configured.
      this.voiceEnabled = o.voiceEnabled !== false;
      this.voiceURI = String(o.voiceURI || '').slice(0,160);
      this.pitch = o.pitch !== undefined ? clamp(Number(o.pitch) || 1.38, 0.7, 1.8) : 1.38;
      this.rate = o.rate !== undefined ? clamp(Number(o.rate) || 1.0, 0.7, 1.5) : 1.0;
      this.maxVocab = clamp(Number(o.maxVocab) || 4000, 80, 4000);
      this.maxSynapses = clamp(Number(o.maxSynapses) || 48000, 500, 48000);
      this.maxDialogues = clamp(Number(o.maxDialogues) || 500, 20, 1000);
      this.maxExchanges = clamp(Number(o.maxExchanges) || 60, 5, 100);
      this.hasResearch = !!o.hasResearch;
      this.boredomIdleMs = clamp(Number(o.boredomIdleMs) || 50000, 10000, 300000);
      this.cooldownMs = clamp(Number(o.cooldownMs) || 45000, 5000, 300000);

      this.mood = COMPANION_MOODS.includes(o.mood) ? o.mood : 'joueuse';
      this.energy = o.energy !== undefined ? clamp(Number(o.energy), 0, 1) : 0.86;
      this.curiosity = o.curiosity !== undefined ? clamp(Number(o.curiosity), 0, 1) : 0.78;
      this.boredom = o.boredom !== undefined ? clamp(Number(o.boredom), 0, 1) : 0.18;
      this.affinity = o.affinity !== undefined ? clamp(Number(o.affinity), 0, 1) : 0.35;
      this.exchangeCount = Math.max(0, Number(o.exchangeCount) || 0);
      this.lastExchangeAt = Number(o.lastExchangeAt) || 0;
      this.lastUserActivityAt = Number(o.lastUserActivityAt) || Date.now();
      this._exchanging = false;
      this._promptCursor = Math.max(0, Number(o._promptCursor) || 0);

      // Réseau SNN propre au compagnon (compact, totalement séparé du Gremlin principal)
      if (o.sequence && typeof o.sequence === 'object') {
        this.sequence = SequenceLearner.fromJSON(o.sequence);
        this.sequence.maxVocab = this.maxVocab;
        this.sequence.net.maxSynapses = this.maxSynapses;
      } else {
        this.sequence = new SequenceLearner({
          seed: ((engine && engine.seed) || 2026) + 777,
          maxVocab: this.maxVocab,
          maxSynapses: this.maxSynapses
        });
      }

      this.dialogueMemory = Array.isArray(o.dialogueMemory)
        ? o.dialogueMemory.slice(-this.maxDialogues).map(it => ({
            q: String((it && it.q) || '').slice(0, 120),
            a: String((it && it.a) || '').slice(0, 120),
            ts: Number((it && it.ts) || Date.now())
          })).filter(it => it.q && it.a)
        : [];

      this.exchanges = Array.isArray(o.exchanges)
        ? o.exchanges.slice(-this.maxExchanges).map(it => ({
            id: String((it && it.id) || ('cx_' + Date.now())),
            from: (it && it.from) === 'gremlin' ? 'gremlin' : 'companion',
            speaker: String((it && it.speaker) || '').slice(0, 28),
            text: String((it && it.text) || '').slice(0, 160),
            ts: Number((it && it.ts) || Date.now()),
            auto: !!(it && it.auto)
          })).filter(it => it.text)
        : [];

      this.starterSeeded = !!o.starterSeeded;
      if (!this.starterSeeded && this.sequence.tokenToId.size < 12) {
        this._seedStarter();
      }
    }

    _seedStarter() {
      for (let i = 0; i < COMPANION_STARTER_PHRASES.length; i++) {
        this.sequence.learnSequence(COMPANION_STARTER_PHRASES[i], { epochs: 1, modulate: 0.22 });
      }
      this.starterSeeded = true;
    }

    setName(name) {
      this.name = sanitizeCompanionName(name);
      return this.name;
    }

    setPrefs(prefs) {
      const p = prefs || {};
      if (p.name !== undefined) this.setName(p.name);
      if (p.enabled !== undefined) this.enabled = !!p.enabled;
      if (p.voiceURI !== undefined) this.voiceURI = String(p.voiceURI || '').slice(0,160);
      if (p.voiceEnabled !== undefined) this.voiceEnabled = !!p.voiceEnabled;
      if (p.pitch !== undefined) this.pitch = clamp(Number(p.pitch) || 1.24, 0.7, 1.8);
      if (p.rate !== undefined) this.rate = clamp(Number(p.rate) || 1.0, 0.7, 1.5);
      return this.getStatus();
    }

    noteUserActivity(nowMs) {
      const now = nowMs || Date.now();
      this.lastUserActivityAt = now;
      this.boredom = clamp(this.boredom - 0.14, 0.05, 1.0);
    }

    tickBoredom(nowMs) {
      const now = nowMs || Date.now();
      const idleMs = Math.max(0, now - this.lastUserActivityAt);
      if (idleMs > 20000) {
        this.boredom = clamp(this.boredom + 0.06, 0.05, 1.0);
      }
      return this.boredom;
    }

    shouldAutoExchange(opts) {
      const o = opts || {};
      const now = o.nowMs || Date.now();
      if (!this.enabled || this._exchanging) return false;
      if (o.isBusy) return false;
      const g = this.engine && this.engine.gremlin;
      if (g && g.sleeping) return false;
      if (this.engine && this.engine.curiosity && this.engine.curiosity.running) return false;
      if (this.lastExchangeAt && (now - this.lastExchangeAt) < this.cooldownMs) return false;
      const idleMs = Math.max(0, now - this.lastUserActivityAt);
      return idleMs >= this.boredomIdleMs || this.boredom >= 0.58;
    }

    _pickSharedTopic() {
      const g = this.engine && this.engine.gremlin;
      if (g && Array.isArray(g.workingMemory) && g.workingMemory.length > 0) {
        const idx = Math.floor(this.sequence.net.rng.next() * g.workingMemory.length) % g.workingMemory.length;
        const label = String((g.workingMemory[idx] && g.workingMemory[idx].label) || '').trim();
        if (label && label.length >= 3 && label.length <= 36) return label;
      }
      const cur = this.engine && this.engine.curiosity;
      if (cur && Array.isArray(cur.history) && cur.history.length > 0) {
        const last = cur.history[cur.history.length - 1];
        const t = String((last && (last.title || last.topic)) || '').trim();
        if (t && t.length >= 3 && t.length <= 36) return t;
      }
      return '';
    }

    _composeCompanionLine(topic) {
      const mainName = (this.engine && this.engine.gremlin && this.engine.gremlin.name) || 'Gremlin';
      const recent = this.exchanges.slice(-6).map(e => e.text.toLowerCase());
      const seedToks = topic
        ? SequenceLearner.tokenize(topic).filter(t => this.sequence.tokenToId.has(t))
        : [];
      let snnTail = '';
      try {
        let startTok = seedToks.length ? seedToks[seedToks.length - 1] : null;
        if (!startTok && this.sequence.idToToken.length > 0) {
          const pool = this.sequence.idToToken.filter(e => e && e.token && e.token.length >= 3 && /^[a-zà-öø-ÿ]/i.test(e.token));
          if (pool.length > 0) {
            const pick = pool[Math.floor(this.sequence.net.rng.next() * pool.length) % pool.length];
            startTok = pick.token;
          }
        }
        if (startTok) {
          const gen = this.sequence.generate(startTok, 6, { temperature: 0.72, topK: 5 });
          const toks = Array.isArray(gen && gen.tokens) ? gen.tokens : [];
          if (toks.length >= 3) {
            snnTail = toks.join(' ').replace(/\s+([.,!?;:])/g, '$1').trim();
          }
        }
      } catch (e) {}

      // Alterne entre amorce SNN directe et relance conviviale ancrée dans le sujet partagé
      const useSnnDirect = snnTail && snnTail.split(/\s+/).length >= 4 && (this._promptCursor % 2 === 1);
      let candidate = '';
      if (useSnnDirect) {
        candidate = snnTail.charAt(0).toUpperCase() + snnTail.slice(1);
        if (!/[.!?]$/.test(candidate)) candidate += ' !';
      } else {
        const fn = COMPANION_PROMPTS[this._promptCursor % COMPANION_PROMPTS.length];
        candidate = fn(topic, this.name, mainName);
      }
      this._promptCursor++;
      if (recent.includes(candidate.toLowerCase())) {
        const fn2 = COMPANION_PROMPTS[this._promptCursor % COMPANION_PROMPTS.length];
        this._promptCursor++;
        candidate = fn2(topic, this.name, mainName);
      }
      return candidate.slice(0, 120);
    }

    _composeMainReply(companionLine, topic) {
      const g = this.engine && this.engine.gremlin;
      const seq = this.engine && this.engine.sequence;
      let reply = '';
      if (g && typeof g.speakFreely === 'function') {
        try {
          const sp = g.speakFreely({
            source: 'companion',
            seed: topic || companionLine,
            quiet: true,
            spontaneous: true
          });
          if (sp && sp.text && sp.text.trim().length >= 4) {
            reply = sp.text.replace(/\s+/g, ' ').trim();
          }
        } catch (e) {}
      }
      if (!reply && seq && seq.idToToken.length >= 4) {
        try {
          const toks = SequenceLearner.tokenize(companionLine).filter(t => seq.tokenToId.has(t));
          const seed = toks.length ? toks[toks.length - 1] : seq.idToToken[0].token;
          const gen = seq.generate(seed, 6, { temperature: 0.68, topK: 5 });
          if (gen && Array.isArray(gen.tokens) && gen.tokens.length >= 2) {
            reply = gen.tokens.join(' ').trim();
            reply = reply.charAt(0).toUpperCase() + reply.slice(1) + ' !';
          }
        } catch (e) {}
      }
      const normA = String(companionLine || '').toLowerCase().replace(/[^a-zà-öø-ÿ0-9]+/g, ' ').trim();
      const normB = String(reply || '').toLowerCase().replace(/[^a-zà-öø-ÿ0-9]+/g, ' ').trim();
      if (!reply || !normB || normA.includes(normB) || normB.includes(normA)) {
        const fallbacks = [
          'Coucou ' + this.name + ' ! Mes synapses pétillent, merci de me tenir compagnie !',
          'Chouette idée ' + this.name + ', j aime bien explorer de nouvelles pensées avec toi !',
          'Merci ' + this.name + ', ça me fait vraiment plaisir de discuter ensemble !',
          'Hé ' + this.name + ', je suis partant pour une nouvelle découverte curieuse !'
        ];
        reply = fallbacks[this.exchangeCount % fallbacks.length];
      }
      return reply.slice(0, 128);
    }

    async _learnChunked(seqLearner, text, opts) {
      if (!seqLearner || !text) return;
      const o = opts || {};
      const allToks = SequenceLearner.tokenize(String(text)).slice(0, 36);
      if (allToks.length < 2) return;
      const chunkSize = 15;
      if (allToks.length <= chunkSize) {
        seqLearner.learnSequence(allToks.join(' '), { epochs: 1, modulate: o.modulate || 0.18 });
        return;
      }
      for (let pos = 0; pos < allToks.length; pos += (chunkSize - 2)) {
        const slice = allToks.slice(pos, pos + chunkSize);
        if (slice.length >= 2) {
          seqLearner.learnSequence(slice.join(' '), { epochs: 1, modulate: o.modulate || 0.18 });
        }
        if (pos + chunkSize < allToks.length) {
          await new Promise(r => setTimeout(r, 0));
        }
      }
    }

    async exchangeOnce(opts) {
      const o = opts || {};
      const now = o.nowMs || Date.now();
      if (this._exchanging) {
        return { ok: false, reason: 'busy' };
      }
      if (!this.enabled && !o.manual) {
        return { ok: false, reason: 'disabled' };
      }
      const g = this.engine && this.engine.gremlin;
      if (g && g.sleeping && !o.manual) {
        return { ok: false, reason: 'sleeping' };
      }
      this._exchanging = true;
      try {
        const mainName = (g && g.name) || 'Gremlin';
        const topic = o.topic ? String(o.topic).slice(0, 36) : this._pickSharedTopic();
        const companionLine = this._composeCompanionLine(topic);

        // 1. Le Gremlin principal apprend doucement (asynchrone par tranches, sans bloquer le thread UI)
        await this._learnChunked(this.engine && this.engine.sequence, companionLine, { modulate: 0.16 });
        await new Promise(r => setTimeout(r, 0));

        // 2. Réponse courte du Gremlin principal
        const gremlinReply = this._composeMainReply(companionLine, topic);

        // 3. Le compagnon apprend doucement depuis la réponse dans SON propre réseau SNN
        await this._learnChunked(this.sequence, gremlinReply, { modulate: 0.22 });

        // 4. Mise à jour des pulsions, de l'ennui et de l'affinité des deux Gremlins
        this.boredom = clamp(this.boredom - 0.34, 0.05, 1.0);
        this.affinity = clamp(this.affinity + 0.04, 0.0, 1.0);
        this.curiosity = clamp(this.curiosity + 0.03, 0.2, 1.0);
        this.energy = clamp(this.energy - 0.015, 0.35, 1.0);
        this.mood = COMPANION_MOODS[this.exchangeCount % COMPANION_MOODS.length];
        this.exchangeCount += 1;
        this.lastExchangeAt = now;

        if (g) {
          g.curiosity = clamp((g.curiosity || 0.5) + 0.04, 0, 1);
          g.affection = clamp((g.affection || 0.5) + 0.04, 0, 1);
          if (typeof g.pushWorkingMemory === 'function' && topic) {
            g.pushWorkingMemory(topic, 'companion', 0.55);
          }
          if (typeof g._computeMood === 'function') {
            g.mood = g._computeMood();
          }
        }

        this.dialogueMemory.push({ q: companionLine.slice(0, 120), a: gremlinReply.slice(0, 120), ts: now });
        if (this.dialogueMemory.length > this.maxDialogues) {
          this.dialogueMemory = this.dialogueMemory.slice(-this.maxDialogues);
        }

        const pairId = 'cx_' + now + '_' + this.exchangeCount;
        this.exchanges.push(
          { id: pairId + '_c', from: 'companion', speaker: this.name, text: companionLine, ts: now, auto: !!o.auto },
          { id: pairId + '_g', from: 'gremlin', speaker: mainName, text: gremlinReply, ts: now + 1, auto: !!o.auto }
        );
        if (this.exchanges.length > this.maxExchanges) {
          this.exchanges = this.exchanges.slice(-this.maxExchanges);
        }

        return {
          ok: true,
          auto: !!o.auto,
          topic,
          companionName: this.name,
          mainName,
          companionLine,
          gremlinReply,
          status: this.getStatus()
        };
      } finally {
        this._exchanging = false;
      }
    }

    resetMemory() {
      this.hasResearch=false;
      this.sequence = new SequenceLearner({
        seed: ((this.engine && this.engine.seed) || 2026) + 777 + Math.floor(Math.random() * 1000),
        maxVocab: this.maxVocab,
        maxSynapses: this.maxSynapses
      });
      this.dialogueMemory = [];
      this.exchanges = [];
      this.exchangeCount = 0;
      this.affinity = 0.35;
      this.boredom = 0.18;
      this.mood = 'joueuse';
      this.lastExchangeAt = 0;
      this.starterSeeded = false;
      this._seedStarter();
      return this.getStatus();
    }

    getStatus() {
      const tel = this.sequence.net.getTelemetry();
      return {
        name: this.name,
        enabled: this.enabled,
        voiceProfileVersion: 2, voiceURI: this.voiceURI,
        voiceEnabled: this.voiceEnabled,
        pitch: this.pitch,
        rate: this.rate,
        mood: this.mood,
        energy: Number(this.energy.toFixed(3)),
        curiosity: Number(this.curiosity.toFixed(3)),
        boredom: Number(this.boredom.toFixed(3)),
        affinity: Number(this.affinity.toFixed(3)),
        vocabSize: this.sequence.tokenToId.size,
        synapsesAlive: tel.synapsesAlive,
        neurons: tel.neurons,
        exchangeCount: this.exchangeCount,
        exchanging: this._exchanging,
        lastExchangeAt: this.lastExchangeAt,
        exchanges: this.exchanges.slice(-this.maxExchanges)
      };
    }

    toJSON() {
      return {
        name: this.name,
        enabled: this.enabled,
        voiceProfileVersion: 2, voiceURI: this.voiceURI,
        voiceEnabled: this.voiceEnabled,
        pitch: this.pitch,
        rate: this.rate,
        maxVocab: this.maxVocab,
        maxSynapses: this.maxSynapses,
        maxDialogues: this.maxDialogues,
        maxExchanges: this.maxExchanges,
        boredomIdleMs: this.boredomIdleMs,
        cooldownMs: this.cooldownMs,
        mood: this.mood,
        energy: this.energy,
        curiosity: this.curiosity,
        boredom: this.boredom,
        affinity: this.affinity,
        exchangeCount: this.exchangeCount,
        lastExchangeAt: this.lastExchangeAt,
        lastUserActivityAt: this.lastUserActivityAt,
        ...(this.hasResearch ? {hasResearch:true} : {}),
        starterSeeded: (this.hasResearch || this.exchangeCount > 0 || this.dialogueMemory.length > 0) ? this.starterSeeded : false,
        _promptCursor: this._promptCursor,
        sequence: (this.hasResearch || this.exchangeCount > 0 || this.dialogueMemory.length > 0) ? this.sequence.toJSON() : null,
        dialogueMemory: this.dialogueMemory.slice(-this.maxDialogues),
        exchanges: this.exchanges.slice(-this.maxExchanges)
      };
    }

    static fromJSON(engine, data) {
      if(data) data={...data,maxVocab:Math.max(data.maxVocab||0,4000),maxSynapses:Math.max(data.maxSynapses||0,48000),
        maxDialogues:Math.max(data.maxDialogues||0,500),maxExchanges:Math.max(data.maxExchanges||0,60)};
      if (data && !(data.voiceProfileVersion >= 2) && data.rate === 1.04) data = {...data, rate:1};
      return new CompanionGremlin(engine, data && !data.voiceProfileVersion ? {...data, voiceEnabled:true, pitch:data.pitch === 1.24 ? 1.38 : data.pitch} : data || {});
    }
  }

  // Simulation déterministe. Une action arrive à destination toutes les cinq secondes.
  const islandMemoryLimit=512;
  // Web 1.78 : 16 secteurs, indices historiques des terrains préservés.
  const worldRegions=['Village','Forêt','Lagune','Monts','Rivière','Dunes','Falaises','Aurore','Taïga','Canyon','Marais','Archipel','Toundra','Savane','Vallée','Volcans'];
  const worldZones=worldRegions.length, worldPlots=worldZones*6;
  // Same longitude/latitude adjacency as the planetary atlas; routes remain separate from the historic railway.
  const civicLinks=[];
  for(const row of [0,4,8,12])for(let k=0;k<4;k++){
    const a=row+k,b=row+(k+1)%4;civicLinks.push([Math.min(a,b),Math.max(a,b)]);
  }
  for(const [a,b] of [[8,0],[0,4],[4,12]])for(let k=0;k<4;k++){
    const x=a+k,y=b+k;civicLinks.push([Math.min(x,y),Math.max(x,y)]);
  }
  const routeKey=(a,b)=>Math.min(a,b)*worldZones+Math.max(a,b);
  const civicKeys=new Set(civicLinks.map(([a,b])=>routeKey(a,b)));
  const woodSite=worldPlots, crystalSite=worldPlots+1, pcSite=worldPlots+2;
  const oldService=id=>id>=48&&id<=50?id+worldPlots-48:id;

  const islandActions=['walk','eat','sleep','harvest','study','gather','build','computer'];
  // Quatre préférences de faim × trois de fatigue × jour/nuit.
  const contextCount=24;
  const sequenceActions=['walk','study','gather','harvest','build'];
  // Un signe désigne une paire ordonnée de gestes simultanés.
  // Sa signification est acquise dans l'ordre des rencontres du duo.
  class PairLanguage {
    constructor(data,turn=Number.MAX_SAFE_INTEGER){
      this.words=[];
      this.checks=[0,1].map(i=>{
        const b=data?.checks?.[i];
        const n=Number.isSafeInteger(b?.n)?clamp(b.n,0,1e9):0;
        const error=v=>Number.isFinite(v)?clamp(v,0,2*n):0;
        return {n,base:error(b?.base),used:error(b?.used)};
      });
      const known=new Set();
      for(const item of Array.isArray(data?.words)?data.words.slice(0,64):[]){
        if(!Array.isArray(item?.pair)||item.pair.length!==2||
           !item.pair.every(a=>islandActions.includes(a))||known.has(item.pair.join('/')))continue;
        known.add(item.pair.join('/'));
        const n=v=>Number.isInteger(v)?clamp(v,0,1e9):0;
        const scores=[0,1].map(i=>islandActions.map((_,j)=>{
          const v=item.scores?.[i]?.[j];
          return Number.isFinite(v)?clamp(v,-1,1):0;
        }));
        const links={};
        // Un indice par destinataire et action, seulement pour les réponses observées.
        for(let id=0;id<16;id++){
          const r=item.links?.[id];
          if(!Array.isArray(r)||r.length!==2+2*contextCount||!r.every(Number.isFinite))continue;
          links[id]=r.map((v,k)=>k===0||k>=2+contextCount?clamp(v,0,1e9):clamp(v,-1,1));
        }
        this.words.push({pair:item.pair.slice(),count:n(item.count),errors:n(item.errors),scores,links});
      }
      this.phrases=[];
      this.current=null;
      const count=v=>Number.isSafeInteger(v)?clamp(v,0,1e9):0;
      const keys=new Set();
      for(const p of Array.isArray(data?.phrases)?data.phrases.slice(0,96):[]){
        if(!Number.isSafeInteger(p?.key)||p.key<0||p.key>=4096||keys.has(p.key)||
           ![p.key>>6,p.key&63].every(j=>this.words[j]?.count>=3)||
           !Number.isSafeInteger(p.turn)||p.turn<1||p.turn>turn||!count(p.n))continue;
        keys.add(p.key);
        const replies={};
        for(let j=0;j<16;j++){
          const r=p.replies?.[j];
          if(count(r?.n) && Number.isFinite(r.value))
            replies[j]={n:count(r.n),value:clamp(r.value,-1,1)};
        }
        this.phrases.push({key:p.key,n:count(p.n),turn:p.turn,replies,uses:count(p.uses)});
      }
      if(this.phrases.some(p=>p.key===data?.current && p.turn===turn))this.current=data.current;
    }
    syllable(index){
      const pair=this.words[index].pair;
      return ['ka','li','so','ve','mi','tu','ra','no'][islandActions.indexOf(pair[0])]+
        ['k','l','s','v','m','t','r','n'][islandActions.indexOf(pair[1])];
    }
    phraseName(p){
      return this.syllable(p.key>>6)+' · '+this.syllable(p.key&63);
    }
    activePhrase(sign,turn){
      if(!sign||this.current===null||this.words[this.current&63]!==sign.word)return null;
      return this.phrases.find(p=>p.key===this.current && p.turn===turn)||null;
    }
    phraseDrive(p,i,action){
      if(!p||p.n<3)return 0;
      const r=p.replies[i*8+islandActions.indexOf(action)];
      return r?.n>=2 ? .12*Math.min(1,r.n/5)*r.value:0;
    }
    sequence(previous,entry,pair,rewards,jobs,turn){
      // Le retour de ce tour évalue uniquement la séquence terminée au tour précédent.
      const heard=this.activePhrase(previous,turn-1);
      this.current=null;
      if(heard)pair.forEach((action,i)=>{
        if(jobs?.[i]?.sign!==previous.code)return;
        const id=8*i+islandActions.indexOf(action);
        const row=heard.replies[id]??={n:0,value:0};
        const result=clamp(.65*rewards[i]+.35*Math.min(...rewards),-1,1);
        row.n=Math.min(1e9,row.n+1);
        row.value+=(result-row.value)/Math.min(5,row.n);
        if(jobs[i].phrase)heard.uses=Math.min(1e9,heard.uses+1);
      });
      if(!previous||entry.count<3)return;
      const key=64*this.words.indexOf(previous.word)+this.words.indexOf(entry);
      let p=this.phrases.find(x=>x.key===key);
      if(!p){
        if(this.phrases.length>=96){
          const oldest=this.phrases.reduce((a,b)=>a.turn<b.turn?a:b);
          this.phrases.splice(this.phrases.indexOf(oldest),1);
        }
        p={key,n:0,turn,replies:{},uses:0};
        this.phrases.push(p);
      }else if(turn-p.turn>576){
        // Après une année sans emploi, réapprendre les réponses.
        p.n=0;p.replies={};p.uses=0;
      }
      p.turn=turn;p.n=Math.min(1e9,p.n+1);this.current=key;
    }
    phraseReport(names,labels,limit=8){
      const known=this.phrases.filter(p=>p.n>=3).sort((a,b)=>b.turn-a.turn);
      if(!known.length)return 'Observation en cours · une séquence doit revenir trois fois.';
      const describe=j=>this.words[j].pair.map(a=>labels[islandActions.indexOf(a)]).join(' + ');
      return known.slice(0,limit).map(p=>{
        const a=p.key>>6,b=p.key&63;
        const lines=[this.phraseName(p)+' · D'+(a+1)+' → D'+(b+1)+' · '+p.n+' fois',
          describe(a)+' → '+describe(b)];
        for(let i=0;i<2;i++){
          const best=islandActions.map((action,k)=>({k,v:this.phraseDrive(p,i,action)}))
            .sort((a,b)=>Math.abs(b.v)-Math.abs(a.v))[0];
          lines.push(names[i]+' · '+(best.v?(best.v>0?'favorise ':'freine ')+labels[best.k]+
            ' ('+p.replies[8*i+best.k].n+' essais)':'réponse à confirmer'));
        }
        return lines.join('\n');
      }).join('\n\n');
    }
    lookup(minds,turn){
      if(!minds.every(m=>m.packet?.turn===turn))return null;
      const index=this.words.findIndex(w=>w.count>=3&&w.pair.every((a,i)=>a===minds[i].packet.action));
      return index<0?null:{code:'D'+(index+1),word:this.words[index]};
    }
    // [essais, avantage récent, 24 poids, 24 masses d’activité].
    forecast(word,i,k,activity){
      const base=word.scores[i][k], row=word.links[i*8+k];
      if(!row)return {base,local:base,used:base};
      let local=base;
      for(let j=0;j<contextCount;j++){
        if(!activity[j])continue;
        const mass=row[2+contextCount+j];
        local+=activity[j]*Math.min(1,mass/3)*(row[j+2]-base);
      }
      // Pendant le rodage ou en cas d’erreurs répétées, garder le bilan général.
      const mix=row[0]<4?0:clamp(row[1]*12,0,.85);
      return {base,local,used:base+mix*(local-base)};
    }
    adjust(word,i,k,activity,target){
      if(!activity.some(v=>v>0))return;
      const f=this.forecast(word,i,k,activity);
      const row=word.links[8*i+k]??=Array(2+2*contextCount).fill(0);
      const advantage=Math.abs(target-f.base)-Math.abs(target-f.local);
      const b=this.checks[i];
      if(row[0]>=4 && b.n<1e9){
        b.n++;
        b.base+=Math.abs(target-f.base);
        b.used+=Math.abs(target-f.used);
      }
      row[0]=Math.min(1e9,row[0]+1);
      const rate=advantage < -.12 ? .25 : .12;
      row[1]=clamp(row[1]+rate*(advantage-row[1]),-1,1);
      activity.forEach((v,j)=>{
        if(!v)return;
        const m=2+contextCount+j;
        row[m]=Math.min(1e9,row[m]+v);
        row[2+j]+=v/Math.min(6,row[m])*(target-row[2+j]);
      });
    }
    diagnostics(names){
      return this.checks.map((b,i)=>names[i]+' · '+(b.n?
        b.n+' prévisions · erreur moyenne '+(b.used/b.n).toFixed(3).replace('.',',')+
        ' (sans contexte '+(b.base/b.n).toFixed(3).replace('.',',')+')':'Observation des réponses en cours')).join('\n');
    }
    observe(pair,rewards,previous,jobs,turn){
      let entry=this.words.find(w=>w.pair.every((a,i)=>pair[i]===a));
      if(!entry){
        entry={pair:pair.slice(),count:0,errors:0,links:{},scores:[0,1].map(()=>islandActions.map(()=>0))};
        this.words.push(entry);
      }
      entry.count=Math.min(1e9,entry.count+1);
      if(Number.isSafeInteger(turn))this.sequence(previous,entry,pair,rewards,jobs,turn);
      if(!previous)return;
      // Une mauvaise issue pour les deux pénalise les deux réponses.
      const word=previous.word;
      if(rewards.every(r=>r<0))word.errors=Math.min(1e9,word.errors+1);
      pair.forEach((a,i)=>{
        const k=islandActions.indexOf(a);
        const target=.5*rewards[i]+.5*Math.min(...rewards);
        if(jobs?.[i].sign===previous.code && jobs?.[i]?.activity)
          this.adjust(word,i,k,jobs[i].activity,target);
        word.scores[i][k]+=.3*(target-word.scores[i][k]);
      });
    }
    report(minds,turn,labels){
      const sign=this.lookup(minds,turn);
      const total=this.words.filter(w=>w.count>=3).length;
      const errors=this.words.reduce((s,w)=>s+w.errors,0);
      const title=total+' signes appris · '+errors+' erreurs communes';
      if(!sign)return title;
      const w=sign.word;
      return title+'\n'+sign.code+' · '+w.pair.map(a=>labels[islandActions.indexOf(a)]).join(' + ')+
        ' · '+w.count+' observations';
    }
  }
  // Géométrie de l’île en coordonnées de la carte. La simulation observe
  // les alentours indépendamment du cadrage choisi par le spectateur.
  const landmarks=[[182,188],[300,145],[418,188],[170,306],[300,350],[430,306],[74,246],[526,246],[300,246]];
  const landmark=id=>landmarks[id>=worldPlots?id-worldPlots+6:id%6];
  function blocked(plots,zone,ax,ay,bx,by,skip=-1){
    const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy;
    if(!len)return false;
    for(let k=0;k<6;k++){
      const id=zone*6+k,building=plots[id];
      if(skip===id||!building||building.kind==='garden')continue;
      const [x,y]=landmarks[k];
      const t=((x-ax)*dx+(y-ay)*dy)/len;
      if(t>0&&t<1&&Math.hypot(ax+t*dx-x,ay+t*dy-y)<23)return true;
    }
    return false;
  }
  // Une liaison associe un neurone de contexte, deux indices du monde
  // (fruits mûrs et chantier) et une action. Les essais restent individuels.
  class AdaptiveLinks {
    constructor(data){
      const count=n=>Number.isSafeInteger(n)?clamp(n,0,1e9):0;
      this.age=count(data?.age);
      this.created=count(data?.created);
      this.pruned=count(data?.pruned);
      this.tests=count(data?.tests);
      const error=n=>Number.isFinite(n)?clamp(n,0,2*this.tests):0;
      this.baseError=error(data?.baseError);
      this.usedError=error(data?.usedError);
      this.links=[];
      for(const row of Array.isArray(data?.links)?data.links.slice(0,48):[]){
        if(!Number.isInteger(row?.key)||row.key<0||row.key>=contextCount*4*8||
           this.links.some(r=>r.key===row.key)||!count(row.n)||
           !Number.isFinite(row.weight)||!Number.isFinite(row.gain))continue;
        this.links.push({key:row.key,n:count(row.n),weight:clamp(row.weight,-1,1),
          gain:clamp(row.gain,-2,2),last:Math.min(this.age,count(row.last))});
      }
    }
    context(activity,x){
      const peak=Math.max(...activity);
      if(!(peak>0))return -1;
      return 4*activity.indexOf(peak)+2*Number(x[5]>0)+Number(x[4]>0);
    }
    reliable(r){return r.n>=4 && r.gain>.005 && this.age-r.last<=144;}
    correction(r,base){
      return this.reliable(r)?clamp((r.weight-base)*Math.min(.8,r.gain*6),-.4,.4):0;
    }
    predict(key,base){
      const r=this.links.find(row=>row.key===key);
      return r?this.correction(r,base):0;
    }
    prune(){
      const before=this.links.length;
      this.links=this.links.filter(r=>this.age-r.last<=144 && !(r.n>=8 && r.gain<-.04));
      this.pruned+=before-this.links.length;
    }
    observe(key,base,result){
      if(key<0)return;
      this.age++;
      let r=this.links.find(row=>row.key===key);
      if(!r){
        if(this.links.length>=48){
          const score=a=>(this.reliable(a)?144:0)+a.last+Math.min(12,a.n);
          const weakest=this.links.reduce((a,b)=>score(a)<score(b)?a:b);
          this.links.splice(this.links.indexOf(weakest),1);
          this.pruned++;
        }
        this.links.push({key,n:1,weight:result,gain:0,last:this.age});
        this.created++;
        return;
      }
      // Évaluer le pronostic avant de mettre à jour le poids.
      const delta=this.correction(r,base),err=Math.abs(result-base);
      if(delta){
        this.tests++;
        this.baseError+=err;
        this.usedError+=Math.abs(result-clamp(base+delta,-1,1));
      }
      r.gain+=(err-Math.abs(result-r.weight)-r.gain)/Math.min(8,r.n);
      r.weight+=(result-r.weight)/Math.min(6,r.n+1);
      r.n++;r.last=this.age;
    }
    report(){
      const active=this.links.filter(r=>this.reliable(r)).length;
      const mean=x=>(x/this.tests).toFixed(3).replace('.',',');
      return active+' connexions spécialisées actives · '+(this.links.length-active)+' en observation'+
        '\n'+this.created+' créées · '+this.pruned+' retirées'+
        (this.tests?'\n'+this.tests+' prévisions comparées · erreur moyenne avec spécialisation '+mean(this.usedError)+
          ' · sans '+mean(this.baseError):'\nEn attente de prévisions comparables');
    }
  }
  // Archive épisodique Web : uniquement des actions effectivement exécutées.
  class EpisodicArchive {
    constructor(o,mind){
      const count=v=>Number.isSafeInteger(v)&&v>=0?Math.min(v,1e12):0;
      this.episodes=[];
      this.sessions=count(o?.sessions);
      this.consolidated=count(o?.consolidated);
      this.last=[];
      const seen=new Set();
      for(const e of (Array.isArray(o?.episodes)?o.episodes.slice(-192):[])){
        const trace=mind.cleanTrace(e?.trace);
        if(!islandActions.includes(e?.action)||e.action==='sleep'||!Number.isSafeInteger(e.turn)||e.turn<=0||
          !Number.isInteger(e.site)||e.site<0||e.site>pcSite||!Number.isFinite(e.reward)||!trace.length||seen.has(e.turn))continue;
        seen.add(e.turn);
        this.episodes.push({turn:e.turn,site:e.site,action:e.action,reward:clamp(e.reward,-1,1),trace,
          replays:count(e.replays)});
      }
      this.episodes.sort((a,b)=>a.turn-b.turn);
      for(const r of (Array.isArray(o?.last)?o.last.slice(0,2):[])){
        if(!islandActions.includes(r?.action)||!Number.isSafeInteger(r.turn)||r.turn<=0||
          !Number.isFinite(r.before)||!Number.isFinite(r.after)||r.after<0||r.before>2||r.after>=r.before)continue;
        this.last.push({action:r.action,turn:r.turn,before:r.before,after:r.after});
      }
    }
    record(job,m,mind){
      if(m.action==='sleep'||Math.abs(m.reward)<.08||!Number.isSafeInteger(job.turn)||job.turn<=0||
        !Number.isInteger(job.site)||job.site<0||job.site>pcSite)return;
      const trace=mind.cleanTrace(m.trace);
      if(!trace.length)return;
      if(this.episodes.some(e=>e.turn===job.turn))return;
      const similar=this.episodes.slice(-12).find(e=>e.action===m.action&&e.site===job.site&&
        job.turn-e.turn>=0&&job.turn-e.turn<=8&&Math.abs(e.reward-m.reward)<.12);
      if(similar)return;
      this.episodes.push({turn:job.turn,site:job.site,action:m.action,reward:m.reward,trace,replays:0});
      if(this.episodes.length>192){
        // Préférer les événements à fort impact ; une pondération temporelle
        // laisse aussi de la place à de nouvelles expériences.
        const score=e=>Math.abs(e.reward)+.15/(1+Math.max(0,job.turn-e.turn)/512);
        let k=0;
        for(let i=1;i<this.episodes.length;i++)if(score(this.episodes[i])<score(this.episodes[k]))k=i;
        this.episodes.splice(k,1);
      }
    }
    consolidate(mind){
      this.sessions=Math.min(1e12,this.sessions+1);
      this.last=[];
      const candidates=this.episodes.map(e=>{
        const row=mind.contextWeights[islandActions.indexOf(e.action)];
        const residual=()=>e.reward-e.trace.reduce((s,[k,v])=>s+row[k]*v,0);
        return {e,row,residual,score:Math.abs(residual())/(1+e.replays*.35)};
      }).sort((a,b)=>b.score-a.score||b.e.turn-a.e.turn);
      const used=new Set();
      for(const {e,row,residual} of candidates){
        if(used.has(e.action))continue;
        const error=residual(),before=Math.abs(error);
        if(before<=.05)continue;
        const norm=e.trace.reduce((s,[k,v])=>s+v*v,0);
        const previous=e.trace.map(([k])=>row[k]);
        for(const [k,v] of e.trace)row[k]=clamp(row[k]+.08*error*v/norm,-1,1);
        const after=Math.abs(residual());
        if(!(after<before)){
          e.trace.forEach(([k],i)=>row[k]=previous[i]);
          continue;
        }
        e.replays=Math.min(1e12,e.replays+1);
        this.consolidated=Math.min(1e12,this.consolidated+1);
        this.last.push({action:e.action,turn:e.turn,before,after});
        used.add(e.action);
        if(used.size===2)break;
      }
    }
  }

  class IslandMind {
    constructor(o={}) {
      const num=(v,a,b)=>Number.isFinite(v)?clamp(v,a,b):0;
      const vector=(v,a,b)=>Array.from({length:6},(_,k)=>num(v?.[k],a,b));
      this.adaptive=new AdaptiveLinks(o?.adaptive);
      this.weights=islandActions.map((_,j)=>vector(o?.weights?.[j],-.13,.13));
      // Une ligne par symbole reçu, une colonne par action possible.
      this.decoder=islandActions.map((_,j)=>islandActions.map((_,k)=>num(o?.decoder?.[j]?.[k],-.08,.08)));
      this.exchanges=num(o?.exchanges,0,1e9);
      this.sight=Array.from({length:16},(_,k)=>num(o?.sight?.[k],-.045,.045));
      this.packet=null;
      const p=o?.packet;
      if(p && islandActions.includes(p.action) && Number.isSafeInteger(p.turn) && p.turn>0 &&
         Number.isInteger(p.bits) && p.bits>=0 && p.bits<4096){
        this.packet={turn:p.turn,action:p.action,bits:p.bits,reward:num(p.reward,-1,1)};
      }
      this.contextWeights=islandActions.map((_,j)=>Array.from({length:contextCount},
        (_,k)=>num(o?.contextWeights?.[j]?.[k],-1,1)));
      this.state=Array.from({length:islandActions.length+contextCount},(_,j)=>{
        const row=o?.state?.[j];
        return [num(row?.[0],0,.75),num(row?.[1],0,.32),num(row?.[2],0,1)];
      });
      this.memory=Array.isArray(o?.memory)?o.memory.slice(-islandMemoryLimit)
        .filter(m=>islandActions.includes(m?.action))
        .map(m=>({action:m.action,x:vector(m.x,0,1),reward:num(m.reward,-1,1),
          trace:this.cleanTrace(m.trace)})):[];
      this.episodic=new EpisodicArchive(o?.episodic,this);
      // Un bilan par action et période, indépendant du tampon de 512 épisodes.
      this.lessons=Array.from({length:16},(_,k)=>{
        const l=o?.lessons?.[k];
        return {visits:Math.floor(num(l?.visits,0,1e9)),next:num(l?.next,-1,1),
          example:num(l?.example,-1,1),trust:num(l?.trust,0,1),
          landmark:l?.landmark && Number.isFinite(l.landmark.reward)?
            {reward:num(l.landmark.reward,-1,1),x:vector(l.landmark.x,0,1)}:null};
      });
      this.taste=islandActions.map((_,j)=>num(o?.taste?.[j],-1,1));
      // Deux projections distinctes des 24 neurones de contexte vers les actions.
      this.future=[2,3].map((_,h)=>sequenceActions.map((_,j)=>
        Array.from({length:contextCount},(_,k)=>num(o?.future?.[h]?.[j]?.[k],-1,1))));
      this.reliability=[0,1].map(h=>sequenceActions.map((_,j)=>{
        const r=o?.reliability?.[h]?.[j];
        return {samples:Array.isArray(r?.samples)?r.samples.slice(-31).filter(Number.isFinite).map(v=>clamp(v,-1,1)):[],
          error:num(r?.error,0,2),gap:num(r?.gap,-2,2),cautious:r?.cautious===true,
          misses:Math.floor(num(r?.misses,0,3)),hits:Math.floor(num(r?.hits,0,2))};
      }));
      this.pending=[];
      if(Array.isArray(o?.pending)){
        for(const p of o.pending.slice(-3)){
          if(!sequenceActions.includes(p?.action)||!Number.isSafeInteger(p.turn)||p.turn<1||
            (this.pending.length && p.turn!==this.pending[this.pending.length-1].turn+1)){
            this.pending=[];
            break;
          }
          this.pending.push({turn:p.turn,action:p.action,trace:this.cleanTrace(p.trace),
            forecasts:[0,1].map(h=>{
              const f=p.forecasts?.[h];
              return f && [f.raw,f.median,f.expected].every(Number.isFinite)?
                {raw:num(f.raw,-1,1),median:num(f.median,-1,1),expected:num(f.expected,-1,1)}:null;
            })});
        }
      }
      this.forecasts=Math.floor(num(o?.forecasts,0,1e12));
      const f=o?.lastForecast;
      this.lastForecast=sequenceActions.includes(f?.action)&&[2,3].includes(f.delay)?
        {action:f.action,delay:f.delay,expected:num(f.expected,-1,1),actual:num(f.actual,-1,1)}:null;
      const valid=s=>{
        if(typeof s?.key!=='string'||s.key.length>30)return false;
        const parts=s.key.split('/');
        return [2,3].includes(parts.length)&&parts.every((a,k)=>sequenceActions.includes(a)||
          (a==='eat'&&k===parts.length-1));
      };
      this.strategies=Array.isArray(o?.strategies)?o.strategies.slice(-64).filter(valid).map(s=>({
        key:s.key,tries:Math.floor(num(s.tries,0,1e9)),mean:num(s.mean,-1,1),
        failures:Math.floor(num(s.failures,0,3)),wins:Math.floor(num(s.wins,0,3)),
        turn:Math.floor(num(s.turn,0,Number.MAX_SAFE_INTEGER))})):[];
      this.tips=Array.isArray(o?.tips)?o.tips.slice(-16).filter(valid).map(t=>({
        key:t.key,mean:num(t.mean,0,1)})):[];
      const review=o?.review;
      this.review=valid(review)&&review.key.split('/').length===2?
        {key:review.key,tries:Math.floor(num(review.tries,0,3)),wins:Math.floor(num(review.wins,0,3)),
          start:Math.floor(num(review.start,0,1e12))}:null;
      this.seriesTurn=Math.floor(num(o?.seriesTurn,0,Number.MAX_SAFE_INTEGER));
      this.series=Math.floor(num(o?.series,0,Math.min(3,this.memory.length)));
      this.sleepUpdates=Math.floor(num(o?.sleepUpdates,0,1e12));
      const last=o?.lastSleep;
      this.lastSleep=islandActions.includes(last?.action)?{
        action:last.action,before:num(last.before,0,2),after:num(last.after,0,2),
        count:Math.floor(num(last.count,1,3))
      }:null;
      this.spikes=Math.floor(num(o?.spikes,0,384));
      this.replays=Math.floor(num(o?.replays,0,1e9));
    }
    // Une fenêtre de décision repart au repos, en conservant les seuils adaptatifs.
    get capacity(){return islandMemoryLimit;}
    get learnedLinks(){return this.contextWeights.reduce((n,row)=>n+row.filter(w=>Math.abs(w)>.001).length,0);}
    estimate(action,activity){
      const row=this.contextWeights[islandActions.indexOf(action)];
      return activity.reduce((sum,v,k)=>sum+v*row[k],0);
    }
    lesson(action,x){
      return this.lessons[2*islandActions.indexOf(action)+Number(x[3]>=.5)];
    }
    observePeer(m){
      const l=this.lesson(m.action,m.x);
      l.example=m.reward;
    }
    learnResult(m){
      const prev=this.memory[this.memory.length-1];
      // Association temporelle, sans attribuer à une action le mérite du repos suivant.
      if(prev && prev.action!=='sleep' && m.action!=='sleep'){
        const prior=this.lesson(prev.action,prev.x);
        prior.next+=.2*(m.reward-prior.next);
      }
      const l=this.lesson(m.action,m.x),j=islandActions.indexOf(m.action);
      l.visits=Math.min(1e9,l.visits+1);
      if(Math.abs(m.reward)>=.25 && Math.abs(m.reward)>=Math.abs(l.landmark?.reward||0))
        l.landmark={reward:m.reward,x:m.x.slice()};
      if(Math.abs(l.example)>.05){
        const agreement=Math.sign(l.example)===Math.sign(m.reward)?1:0;
        l.trust+=.25*(agreement-l.trust);
        l.example=0;
      }
      this.taste[j]+=.08*(m.reward-this.taste[j]);
    }
    bias(action,x){
      if(action==='sleep'||action==='eat')return 0;
      const l=this.lesson(action,x),mark=l.landmark;
      const distance=mark?x.reduce((d,v,k)=>d+Math.abs(v-mark.x[k]),0):0;
      const recall=mark?mark.reward*Math.max(0,1-distance/2):0;
      const curiosity=x[1]<.45 && x[2]<.45 ? .045/Math.sqrt(1+l.visits):0;
      return clamp(.04*recall+.06*l.next+.05*this.taste[islandActions.indexOf(action)]
        +.045*l.example*(.2+.8*l.trust)+curiosity,-.11,.11);
    }
    forecastFor(h,j,raw){
      const r=this.reliability[h][j];
      const sorted=r.samples.slice().sort((a,b)=>a-b),n=sorted.length;
      const median=n?(sorted[(n-1)>>1]+sorted[n>>1])/2:raw;
      // Un écart positif indique une erreur plus forte du réseau.
      const weight=n<5?1:clamp(.35-5*r.gap,.08,.92);
      return {raw,median,expected:clamp(weight*raw+(1-weight)*median,-1,1)};
    }
    assess(r,f,actual){
      const error=Math.abs(f.expected-actual);
      const rate=1/Math.min(12,r.samples.length+1);
      r.error+=rate*(error-r.error);
      r.gap+=rate*(Math.abs(f.raw-actual)-Math.abs(f.median-actual)-r.gap);
      r.misses=error>.3?Math.min(3,r.misses+1):0;
      r.hits=error<=.12?Math.min(2,r.hits+1):0;
      if(r.misses===3)r.cautious=true;
      if(r.hits===2)r.cautious=false;
      r.samples.push(actual);
      if(r.samples.length>31)r.samples.shift();
    }
    futureDrive(action,activity){
      const j=sequenceActions.indexOf(action);
      if(j<0||!activity.some(Boolean))return 0;
      return [.065,.035].reduce((sum,scale,h)=>{
        const raw=activity.reduce((s,v,k)=>s+v*this.future[h][j][k],0);
        const r=this.reliability[h][j];
        const influence=r.cautious ? .2:1-Math.min(.6,r.error);
        return sum+scale*influence*this.forecastFor(h,j,raw).expected;
      },0);
    }
    learnFuture(turn,m){
      if(!Number.isSafeInteger(turn)||turn<1||!sequenceActions.includes(m.action)){
        this.pending=[];
        return;
      }
      if(this.pending.length && this.pending[this.pending.length-1].turn!==turn-1)this.pending=[];
      // La v1.40 traite déjà le tour suivant. Ici, comparer chaque horizon
      // au résultat réel en réutilisant les impulsions du choix initial.
      for(const p of this.pending){
        const delay=turn-p.turn;
        if(delay<2||!p.trace.length)continue;
        const h=delay-2,j=sequenceActions.indexOf(p.action);
        const row=this.future[h][j];
        const current=p.trace.reduce((s,[k,v])=>s+v*row[k],0);
        // Les anciennes sauvegardes ne contiennent pas la prévision d'origine.
        const f=p.forecasts[h];
        if(!f)continue;
        this.assess(this.reliability[h][j],f,m.reward);
        const expected=f.expected;
        const norm=p.trace.reduce((s,[k,v])=>s+v*v,0);
        for(const [k,v] of p.trace)
          row[k]=clamp(row[k]+.16*(m.reward-current)*v/norm,-1,1);
        this.forecasts=Math.min(1e12,this.forecasts+1);
        this.lastForecast={action:p.action,delay,expected,actual:m.reward};
      }
      const j=sequenceActions.indexOf(m.action);
      const forecasts=[0,1].map(h=>this.forecastFor(h,j,
        m.trace.reduce((s,[k,v])=>s+v*this.future[h][j][k],0)));
      this.pending.push({turn,action:m.action,trace:m.trace,forecasts});
      if(this.pending.length>3)this.pending.shift();
    }
    // Seules les actions exécutées alimentent les bilans. Une interruption
    // clôt la série et les suggestions reçues ne sont jamais retransmises.
    recordStrategy(turn,m){
      if(!Number.isSafeInteger(turn)||turn<1||!sequenceActions.includes(m.action)&&m.action!=='eat'){
        this.series=0;
        this.seriesTurn=0;
        return;
      }
      this.series=turn===this.seriesTurn+1?Math.min(3,this.series+1):1;
      this.seriesTurn=turn;
      for(let n=2;n<=this.series;n++){
        const events=[...this.memory.slice(1-n),m];
        if(events.length!==n||!sequenceActions.includes(events[0].action))continue;
        const key=events.map(e=>e.action).join('/');
        const value=events.reduce((sum,e)=>sum+e.reward,0)/n;
        const old=this.strategies.find(s=>s.key===key);
        const tries=Math.min(1e9,(old?.tries||0)+1);
        const mean=tries===1?value:old.mean+.35*(value-old.mean);
        const failures=value<.08?Math.min(3,(old?.failures||0)+1):0;
        const wins=value>=.25?Math.min(3,(old?.wins||0)+1):0;
        this.strategies=this.strategies.filter(s=>s!==old).slice(-63);
        this.strategies.push({key,tries,mean,failures,wins,turn});
        if(n===2){
          const r=this.review;
          if(!r||r.tries===3||turn-r.start>72){
            const weaker=tries>=4 && mean<.32 && this.strategies.some(s=>
              s.tries>=3 && s.key.split('/').length===2 && s.key.split('/')[0]===events[0].action &&
              s.mean>mean+.16);
            if(failures>=2||weaker)this.review={key,tries:0,wins:0,start:turn};
          }else if(events[0].action===r.key.split('/')[0]&&key!==r.key){
            r.tries++;
            if(value>=.18)r.wins++;
          }
        }
      }
      if(m.action==='eat')this.series=0;
    }
    learnStrategies(peer,turn){
      for(const entry of peer.strategies.slice(-2)){
        if(entry.turn!==turn)continue;
        if(entry.failures===3)this.tips=this.tips.filter(t=>t.key!==entry.key);
        if(entry.wins<3||entry.mean<.25)continue;
        this.tips=this.tips.filter(t=>t.key!==entry.key).slice(-15);
        this.tips.push({key:entry.key,mean:entry.mean});
      }
    }
    strategyBias(steps){
      const key=steps.join('/');
      const r=this.review;
      if(steps.length===2&&r&&r.tries<3&&this.seriesTurn-r.start<=72&&steps[0]===r.key.split('/')[0]){
        if(key===r.key)return -.35;
        if(!this.strategies.some(s=>s.key===key&&s.failures>=2))return .14;
      }
      const own=this.strategies.find(s=>s.key===key);
      if(own){
        if(own.failures>=3)return -.35;
        return clamp((own.mean-.18)*Math.min(1,own.tries/3),-.2,.2);
      }
      const tip=this.tips.find(t=>t.key===key);
      return tip?Math.min(.07,tip.mean*.12):0;
    }
    strategySummary(verbs){
      const describe=key=>key.split('/').map(a=>verbs[a]).join(' → ');
      const best=this.strategies.filter(s=>s.tries>=3&&s.mean>=.25&&!s.failures)
        .sort((a,b)=>b.mean-a.mean)[0];
      const avoided=this.strategies.filter(s=>s.failures===3).length;
      const tip=this.tips[this.tips.length-1];
      const r=this.review;
      return (r?'\n'+(r.tries===3?'Bilan':this.seriesTurn-r.start>72?'Objectif expiré':'Objectif')+
        ' · Remplacer '+describe(r.key)+' · '+r.tries+'/3 essais · '+r.wins+' réussis':'')+
        '\nStratégies testées · '+this.strategies.length+' · Délaissées · '+avoided+
        (best?'\nSuite efficace · '+describe(best.key)+' ('+best.tries+' essais)':'')+
        (tip?'\nConseil du partenaire · '+describe(tip.key):'');
    }
    summary(verbs){
      const f=this.lastForecast;
      const r=f&&this.reliability[f.delay-2][sequenceActions.indexOf(f.action)];
      const fmt=v=>v.toFixed(2).replace('.',',');
      const best=Math.max(...this.taste);
      const favorite=best>.05?verbs[islandActions[this.taste.indexOf(best)]]:'en découverte';
      const trusted=this.lessons.filter(l=>l.trust>=.5).length;
      return 'Mémoire durable · '+this.lessons.filter(l=>l.landmark).length+'/16 souvenirs marquants'+
        '\nPréférence · '+favorite+' · Conseils confirmés dans '+trusted+' contexte(s)'+
        this.strategySummary(verbs)+
        '\nPrévisions vérifiées à 2 ou 3 tours · '+this.forecasts+
        (f?'\n'+verbs[f.action]+' · '+f.delay+' tours après · score prévu '+fmt(f.expected)+' · obtenu '+fmt(f.actual):'')+
        (r?.samples.length?'\nErreur absolue récente · '+fmt(r.error)+' · '+
          (r.cautious?'prudence · influence réduite à 20 %':r.samples.length<5?'en observation':'influence ajustée'):'');
    }
    predict(options,x,packet=null,context=null) {
      // Une trame de douze pas. Les urgences et tâches imposées ignorent le canal.
      const source=packet && options.length>1 ? islandActions.indexOf(packet.action) : -1;
      const strength=source<0?0:packet.reward*(.5+.5*packet.bits.toString(2).replace(/0/g,'').length/12);
      const patterns=islandActions.map(()=>0);

      const net=new SpikingNetwork({thetaPlus:.008,thetaMax:.32,refracAbs:1});
      const inputs=islandActions.map((action,j)=>{
        const id=net.addNeuron({group:'island',type:'E',homeostatic:true,vBase:1});
        const [sfa,theta,avgRate]=this.state[j];
        Object.assign(net.neurons[id],{sfa,theta,avgRate});
        const task=options.find(t=>t.action===action);
        if(!task)return 0;
        // Les quatre derniers épisodes et un souvenir ancien du même contexte.
        let recall=0,older=0,count=0;
        for(let k=this.memory.length-1;k>=0;k--){
          const m=this.memory[k];
          if(m.action!==action)continue;
          let distance=0;
          for(let f=1;f<x.length;f++)distance+=Math.abs(x[f]-m.x[f]);
          const signal=m.reward*Math.max(0,1-distance/2);
          if(++count<=4)recall+=signal;
          else if(Math.abs(signal)>Math.abs(older))older=signal;
        }
        recall+=older;
        const learned=this.weights[j].reduce((s,w,k)=>s+w*x[k],0);
        const social=source<0?0:strength*(this.decoder[source][j]+(source===j ? .035 : 0));
        return task.drive+social+(options.length>1?this.bias(action,x):0)+clamp(learned+.018*recall,-.16,.19);
      });
      const offset=inputs.length;
      const activity=Array(contextCount).fill(0);
      for(let k=0;k<contextCount;k++){
        const id=net.addNeuron({group:'islandContext',type:'E',homeostatic:true,vBase:1});
        const [sfa,theta,avgRate]=this.state[id];
        Object.assign(net.neurons[id],{sfa,theta,avgRate});
        const hunger=3*x[1]-k%4, fatigue=2*x[2]-Math.floor(k/4)%3;
        const sameTime=Math.floor(k/12)===x[3];
        inputs.push(sameTime?Math.max(0,.84-.74*(hunger*hunger+fatigue*fatigue)):0);
      }
      let spikes=0;
      const votes=inputs.map(()=>0);
      for(let t=0;t<12;t++){
        // Les impulsions des quatre premiers pas modulent le courant moteur.
        if(t===4){
          const total=activity.reduce((sum,v)=>sum+v,0)||1;
          activity.forEach((v,k)=>{activity[k]=v/total;});
          const group=this.adaptive.context(activity,x);
          for(const task of options){
            const j=islandActions.indexOf(task.action);
            const baseline=this.estimate(task.action,activity);
            const delta=options.length>1 && group>=0?this.adaptive.predict(group*8+j,baseline):0;
            inputs[j]+=clamp(baseline+delta,-1,1)*.14;
            if(context && options.length>1){
              const f=context.language.forecast(context.word,context.i,j,activity);
              inputs[j]+=clamp(.09*(f.used-f.base),-.06,.06);
            }
            if(options.length>1)inputs[j]+=this.futureDrive(task.action,activity);
          }
        }
        for(const j of net.step(inputs,{learn:false,structural:false})){
          if(j<offset)patterns[j]|=1<<t;
          if(j>=offset && t<4)activity[j-offset]++;
          votes[j]+=1+(12-t)/100;
          spikes++;
        }
      }
      const score=t=>{
        const j=islandActions.indexOf(t.action);
        return votes[j]+net.neurons[j].v/1000;
      };
      const {action,site}=options.reduce((a,b)=>score(b)>score(a)?b:a);
      return {action,site,x,activity,choice:options.length>1,spikes,bits:patterns[islandActions.indexOf(action)],source,strength,state:net.neurons.map(n=>[n.sfa,n.theta,n.avgRate])};
    }
    // Traces compactes des impulsions réellement observées. Les anciennes
    // sauvegardes ne permettent pas de reconstruire une activité absente.
    cleanTrace(trace){
      if(!Array.isArray(trace)||trace.length>contextCount)return [];
      let previous=-1,total=0;
      for(const pair of trace){
        if(!Array.isArray(pair)||pair.length!==2)return [];
        const [k,v]=pair;
        if(!Number.isInteger(k)||k<=previous||k>=contextCount||!Number.isFinite(v)||v<=0||v>1)return [];
        previous=k;
        total+=v;
      }
      return Math.abs(total-1)<1e-6?trace.map(p=>p.slice()):[];
    }
    replaySleep(){
      this.lastSleep=null;
      const candidates=[],seen=new Set();
      // Garder la dernière observation de chaque action dans un contexte donné.
      for(const m of this.memory.slice(-48).reverse()){
        if(!m.trace?.length||m.action==='sleep')continue;
        const key=m.action+'/'+m.trace.map(p=>p[0]).join(',');
        if(seen.has(key))continue;
        seen.add(key);
        const row=this.contextWeights[islandActions.indexOf(m.action)];
        const residual=()=>m.reward-m.trace.reduce((s,[k,v])=>s+row[k]*v,0);
        const error=residual();
        if(Math.abs(error)>.05)candidates.push({m,row,residual,error});
      }
      const used=new Set();
      for(const {m,row,residual,error} of candidates.sort((a,b)=>Math.abs(b.error)-Math.abs(a.error))){
        if(used.has(m.action))continue;
        const norm=m.trace.reduce((s,[k,v])=>s+v*v,0);
        for(const [k,v] of m.trace)row[k]=clamp(row[k]+.12*error*v/norm,-1,1);
        const after=Math.abs(residual());
        if(after>=Math.abs(error))continue;
        used.add(m.action);
        this.sleepUpdates++;
        if(!this.lastSleep)this.lastSleep={action:m.action,before:Math.abs(error),after,count:0};
        this.lastSleep.count++;
        if(used.size===3)break;
      }
    }
    reinforce(m,rate) {
      const row=this.weights[islandActions.indexOf(m.action)];
      m.x.forEach((v,k)=>{row[k]=clamp(row[k]+rate*m.reward*v,-.13,.13);});
    }
    finish(job,actor,reward,entering) {
      this.state=job.state;
      this.spikes=job.spikes;
      actor.energy=clamp(actor.energy-this.spikes*.00012,0,1);
      if(entering && this.memory.length){
        const salient=this.memory.reduce((a,b)=>Math.abs(a.reward)>Math.abs(b.reward)?a:b);
        this.reinforce(salient,.022);
        this.adaptive.prune();
        this.replaySleep();
        this.replays++;
      }
      if(entering && job.action==='sleep')this.episodic.consolidate(this);
      const m={action:job.action,x:job.x,reward:clamp(reward,-1,1),
        trace:job.activity.flatMap((v,k)=>v>0?[[k,v]]:[])};
      // Corriger uniquement les connexions actives de l’action exécutée.
      const row=this.contextWeights[islandActions.indexOf(m.action)];
      const base=this.estimate(m.action,job.activity);
      const error=m.reward-base;
      if(job.choice && m.action!=='sleep'){
        const group=this.adaptive.context(job.activity,m.x);
        if(group>=0)this.adaptive.observe(group*8+islandActions.indexOf(m.action),base,m.reward);
      }
      if(job.source>=0 && job.strength){
        const links=this.decoder[job.source], k=islandActions.indexOf(m.action);
        links[k]=clamp(links[k]+.04*job.strength*(error-job.strength*links[k]),-.08,.08);
        this.exchanges=Math.min(1e9,this.exchanges+1);
      }
      if(job.cue && job.cue.choice){
        const {key,signal}=job.cue;
        this.sight[key]=clamp(this.sight[key]+.15*signal*(.045*m.reward-this.sight[key]),-.045,.045);
      }
      const norm=job.activity.reduce((sum,v)=>sum+v*v,0)||1;
      job.activity.forEach((v,k)=>{row[k]=clamp(row[k]+.22*error*v/norm,-1,1);});
      this.reinforce(m,.035);
      this.recordStrategy(job.turn,m);
      this.learnFuture(job.turn,m);
      this.learnResult(m);
      this.episodic.record(job,m,this);
      this.memory.push(m);
      if(this.memory.length>islandMemoryLimit)this.memory.shift();
    }
  }

  // Modèle de soi fonctionnel. Les dates sont des tours de l’île.
// Injected into the Windows engine factory. No filesystem, timers or network.
class ContextCognition {
  constructor(data={}) {
    const count=v=>Number.isSafeInteger(v)&&v>=0?Math.min(v,1e12):0;
    const error=v=>Number.isFinite(v)?Math.max(0,Math.min(2,v)):0;
    this.cells=Array.from({length:16},(_,k)=>{
      const v=data?.cells?.[k];
      return {n:count(v?.n),base:error(v?.base),recall:error(v?.recall),used:error(v?.used)};
    });
    const l=data?.last;
    this.last=l&&Number.isSafeInteger(l.turn)&&l.turn>=0&&Number.isInteger(l.k)&&l.k>=0&&l.k<16&&
      [l.base,l.recall,l.used,l.reward,l.weight,l.samples].every(Number.isFinite)?
      {turn:l.turn,k:l.k,base:Math.max(-1,Math.min(1,l.base)),recall:Math.max(-1,Math.min(1,l.recall)),used:Math.max(-1,Math.min(1,l.used)),reward:Math.max(-1,Math.min(1,l.reward)),weight:Math.max(0,Math.min(.6,l.weight)),samples:count(l.samples)}:null;
  }
  estimate(memory,action,x) {
    if(!Array.isArray(memory)||!Array.isArray(x)||x.length!==6)return null;
    let total=0,sum=0,n=0;
    // Same day/night and building context; nearby hunger, fatigue and crops.
    // Use bounded recent memory, without mutating the SNN or its episodes.
    for(let j=memory.length-1;j>=Math.max(0,memory.length-128);j--){
      const m=memory[j];
      if(m?.action!==action||!Array.isArray(m.x)||m.x.length!==6||m.x[3]!==x[3]||m.x[5]!==x[5]||!Number.isFinite(m.reward))continue;
      const d=Math.abs(x[1]-m.x[1])+Math.abs(x[2]-m.x[2])+.35*Math.abs(x[4]-m.x[4]);
      if(!Number.isFinite(d)||d>.55)continue;
      const weight=(1-d/.65)/(1+(memory.length-1-j)/96);
      total+=weight;sum+=weight*Math.max(-1,Math.min(1,m.reward));n++;
    }
    return n>=4&&total>=1?{value:sum/total,samples:n}:null;
  }
  weight(k) {
    const c=this.cells[k];
    return c&&c.n>=5?Math.max(0,Math.min(.6,(c.base-c.recall-.02)*3)):0;
  }
  forecast(k,baseline,estimate) {
    if(!estimate||!Number.isFinite(baseline))return null;
    const weight=this.weight(k);
    return {k,base:baseline,recall:estimate.value,weight,samples:estimate.samples,used:baseline+weight*(estimate.value-baseline)};
  }
  bias(k,estimate,baseline) {
    if(!estimate||!Number.isFinite(baseline))return 0;
    return Math.max(-.045,Math.min(.045,(estimate.value-baseline)*this.weight(k)*.08));
  }
  observe(turn,f,reward) {
    if(!f||!Number.isFinite(reward)||!Number.isSafeInteger(turn)||turn<=0)return;
    const c=this.cells[f.k];if(!c)return;
    const n=Math.min(c.n+1,1e12),rate=1/Math.min(n,16);
    c.n=n;
    for(const key of ['base','recall','used'])c[key]+=rate*(Math.abs(f[key]-reward)-c[key]);
    this.last={...f,turn,reward};
  }
}

  class IslandProfile {
    constructor(i,data){
      this.id=i?'nova':'gizemo';
      this.other=i?'gizemo':'nova';
      const o=data?.id===this.id?data:{};
      const count=x=>Number.isSafeInteger(x)&&x>=0?x:0;
      const clean=x=>typeof x==='string'?x.slice(0,200):'';
      this.steps=count(o.steps);
      this.cognition=new ContextCognition(o.cognition);
      const s=o.self, valid=e=>islandActions.includes(e?.action)&&count(e.turn)>0;
      const trace=e=>valid(e)?{turn:e.turn,action:e.action}:null;
      const rate=r=>count(r?.n)&&Number.isFinite(r.mean)&&r.mean>0&&r.mean<=1?
        {n:r.n,mean:r.mean}:{n:0,mean:0};
      this.self={
        first:count(s?.first),own:trace(s?.own),seen:trace(s?.seen),
        meal:rate(s?.meal),rest:rate(s?.rest),
        fullMeals:count(s?.fullMeals),relief:Number.isFinite(s?.relief)?clamp(s.relief,0,1):0
      };
      this.completed=count(o.completed);
      this.lesson=clean(o.lesson);
      this.review=clean(o.review);
      this.revisions=count(o.revisions);
      this.observations=count(o.observations);
      this.trials=count(o.trials);
      this.lastForecast=clean(o.lastForecast);
      // Une estimation par action et par période, avec provenance distincte.
      this.outcomes=Array.from({length:16},(_,i)=>{
        const r=o.outcomes?.[i];
        const value=x=>Number.isFinite(x)?clamp(x,-1,1):0;
        return {own:value(r?.own),seen:value(r?.seen),n:count(r?.n),peers:count(r?.peers)};
      });
      // Comparaisons effectuées avant chaque résultat, séparées par action et période.
      this.checks=Array.from({length:16},(_,k)=>{
        const v=o.checks?.[k];
        if(!count(v?.n)||![v.net,v.history,v.used].every(x=>Number.isFinite(x)&&x>=0&&x<=2))
          return {n:0,net:0,history:0,used:0};
        return {n:Math.min(count(v.n),this.outcomes[k].n),net:v.net,history:v.history,used:v.used};
      });
      this.lastCheck=clean(o.lastCheck);
      this.since=count(o.since);
      this.goal=islandActions.includes(o.goal)?o.goal:'';
      this.reason=clean(o.reason);
      this.events=Array.isArray(o.events)?o.events.slice(0,64).map(e=>({turn:count(e?.turn),text:clean(e?.text)})):[];
      this.last=typeof o.last==='string'?o.last.slice(0,512):'';
      this.errors=islandActions.map((_,k)=>clamp(Number(o.errors?.[k])||0,0,2));
      this.samples=islandActions.map((_,k)=>count(o.samples?.[k]));
    }
    // Mémoire de soi. Une observation sociale ne modifie jamais les capacités propres.
    registerSelf(turn,job,energy,hunger){
      const s=this.self;
      if(!s.first)s.first=turn;
      s.own={turn,action:job.action};
      const learn=(r,delta)=>{
        if(delta>0 && delta<=1)r.mean+=(delta-r.mean)/Math.min(++r.n,8);
      };
      // Ignorer les mesures tronquées par les bornes, et l’entrée au refuge.
      if(job.action==='eat' && hunger>0)learn(s.meal,job.x[1]-hunger);
      if(job.action==='eat' && hunger===0){
        s.fullMeals++;
        s.relief=Math.max(s.relief,job.x[1]);
      }
      if(job.action==='sleep' && energy<1 && energy-(1-job.x[2])>1e-6)learn(s.rest,energy-(1-job.x[2]));
    }
    selfReport(w,i,g,c,subjective=false){
      const s=this.self, actor=i?c:g, peer=i?g:c;
      const hunger=w.hunger(i,g), energy=actor.energy;
      const pct=x=>Math.round(clamp(x,0,1)*100)+' %';
      const lines=[];
      if(subjective){
        lines.push('Conscience subjective · non établie',
          'Je peux décrire mes variables internes. Ces phrases sont produites par le programme et ne prouvent aucun ressenti.',
          'Mesures actuelles · faim '+pct(hunger)+' · énergie '+pct(energy));
        const measures=n=>n+(n===1?' mesure':' mesures');
        if(s.fullMeals)lines.push('Repas ayant ramené ma faim à zéro · '+s.fullMeals+'. Plus forte baisse observée dans ces cas · '+Math.round(s.relief*100)+' points sur 100.');
        if(s.meal.n)lines.push('Après un repas, ma faim serait estimée à '+pct(hunger-s.meal.mean)+' ('+measures(s.meal.n)+').');
        else if(!s.fullMeals)lines.push('Pas encore de mesure complète pour un repas.');
        if(s.rest.n)lines.push('Après un tour de sommeil au refuge, mon énergie serait estimée à '+pct(energy+s.rest.mean)+' ('+measures(s.rest.n)+').');
        else lines.push('Pas encore de mesure complète du sommeil.');
        lines.push('Ces projections supposent des conditions similaires. Les valeurs limitées à 0 ou 100 % sont exclues des moyennes.');
      }else{
        lines.push('Je suis '+actor.name+' · identité numérique '+this.id+'.',
          'J’existe dans le programme de l’île de Nova. Mon compagnon est '+peer.name+' ('+this.other+').',
          'Tour '+w.turn+' · '+((i?!c.enabled:g.sleeping)?'activité suspendue':w.beds[i]!==null?'au refuge':'en activité'));
        lines.push(s.first?'Première action suivie par mon modèle de soi au tour '+s.first+'.':'Mon modèle de soi attend sa première action.');
        if(s.own)lines.push('Ma dernière action · '+this.verb(s.own.action)+' au tour '+s.own.turn+'.');
        if(s.seen)lines.push('Dernière action observée chez '+peer.name+' · '+this.verb(s.seen.action)+' au tour '+s.seen.turn+'.');
        else lines.push('Aucune action du compagnon enregistrée dans ce suivi.');
        lines.push('Ma continuité dépend de la sauvegarde de mon profil. Le début du suivi ne date pas ma création.');
      }
      return lines.join('\n');
    }
    note(turn,text){
      this.events.unshift({turn,text:text.slice(0,200)});
      this.events.length=Math.min(64,this.events.length);
    }
    get verbs(){return ['explorer','manger','dormir','récolter','étudier','collecter','construire','consulter l’ordinateur'];}
    verb(action){return this.verbs[islandActions.indexOf(action)]||'observer';}
    // Projection sans mutation, utilisable même pendant le rendu de la carte.
    plan(w,i,hunger,energy){
      if(w.beds[i]!==null)return {action:'sleep',reason:'récupérer au refuge'};
      const picks=[];
      const offer=(action,score,reason,forecast=false)=>{
        const k=islandActions.indexOf(action);
        const recent=w.minds[i].memory.slice(-24).filter(m=>m.action===action);
        const gain=recent.reduce((s,m)=>s+m.reward,0)/(1+recent.length);
        const continuity=this.goal===action&&w.turn-this.since<12 ? .23:0;
        const experience=this.advice(action,w.turn%36>=24);
        // À besoins comparables, préférer le soin dont le bénéfice personnel
        // mesuré est le plus grand. Les urgences restent arbitrées par l’île.
        const effect=action==='sleep'?this.self.rest:action==='eat'?this.self.meal:null;
        const measured=effect && effect.n>=2 ? effect.mean:0;
        const relief=action==='eat' && this.self.fullMeals>=2 ? this.self.relief:0;
        const benefit=Math.min(Math.max(measured,relief),action==='eat'?hunger:1-energy)*.14;
        if(benefit && !forecast)reason+=' · gain estimé selon mes propres mesures';
        picks.push({action,score:score+benefit+continuity+gain*.18+experience.personal+experience.social,reason,forecast});
      };
      if(w.food&&hunger>.34)offer('eat',hunger*1.6,'ma faim augmente');
      if(w.level('home')&&energy<.63)offer('sleep',1.45*(1-energy),'mon énergie baisse');
      if(w.level('garden')&&w.ripe>0&&w.food<10)offer('harvest',.28+.43/(1+w.food)+(i ? .09:0),'constituer une réserve de fruits');
      if(w.level('tower')&&w.turn>=w.nextStudy[i]&&energy>.35)offer('study',.47+(i ? .1:0)+.12/(1+w.visits[i]),'faire progresser les recherches');
      if(w.project)offer('build',.55+(i?0:.1),'terminer le chantier du terrain '+(w.project.site+1));
      // Prévoir trois tours de travail, avant de tomber sous un seuil urgent.
      if(w.food && hunger>.34 && hunger+3*(i ? .037:.045)>=(i ? .58:.62))
        offer('eat',1.12,'faim prioritaire prévue sous trois tours de travail',true);
      if(w.level('home') && energy<.63 && energy-3*(i ? .048:.055)<=(i ? .29:.34))
        offer('sleep',1.08,'réserve d’énergie faible sous trois tours de travail',true);
      if(!picks.length)offer('walk',.1,'découvrir les environs');
      return picks.sort((a,b)=>b.score-a.score)[0];
    }
    historyWeight(k){
      const r=this.checks[k];
      // Laisser au réseau au moins un quart du poids pour réagir au contexte actuel.
      if(r.n<4 || !this.outcomes[k].n)return 0;
      return clamp((r.net-r.history-.02)*4,0,.75);
    }
    predictResult(action,night,raw){
      const k=islandActions.indexOf(action)+(night?8:0);
      const net=clamp(raw,-1,1), history=this.outcomes[k].n?this.outcomes[k].own:null;
      const weight=this.historyWeight(k);
      return {k,net,history,weight,expected:history===null?net:net+weight*(history-net)};
    }
    checkResult(turn,p,reward){
      const {k,net,history,weight,expected}=p;
      const name=this.verbs[k%8]+(k>=8?' de nuit':' de jour');
      const fmt=x=>x.toFixed(2).replace('.',',');
      this.lastCheck='Tour '+turn+' · '+name+'\nRéseau '+fmt(net)+' · mémoire '+(history===null?'sans précédent':fmt(history))+
        '\nPrévision retenue '+fmt(expected)+' · résultat '+fmt(reward)+' · écart '+fmt(Math.abs(expected-reward))+
        '\nPoids de la mémoire pour cet essai · '+Math.round(100*weight)+' %';
      if(history===null)return;
      const r=this.checks[k], rate=1/Math.min(++r.n,8);
      for(const [key,value] of [['net',net],['history',history],['used',expected]])
        r[key]+=rate*(Math.abs(value-reward)-r[key]);
    }
    reflection(){
      const lines=[this.lastCheck||'Aucune prévision vérifiée depuis la mise à jour.',
        'Bilan de −1 à +1. Un écart proche de zéro indique une prévision précise.',
        'Après quatre comparaisons, ma mémoire peut compléter le réseau si son erreur récente est plus faible. Les besoins urgents gardent la priorité.'];
      this.checks.forEach((r,k)=>{
        if(!r.n)return;
        const fmt=x=>x.toFixed(2).replace('.',',');
        const status=r.n<4?'en observation':r.used<.20?'assez stable':'incertaine';
        lines.push(this.verbs[k%8]+(k>=8?' · nuit':' · jour')+' · '+r.n+' comparaisons · prévision '+status+
          '\nErreurs récentes · réseau '+fmt(r.net)+' · mémoire '+fmt(r.history)+' · combinaison '+fmt(r.used)+
          '\nPoids de la mémoire au prochain essai · '+Math.round(100*this.historyWeight(k))+' %');
      });
      return lines.join('\n\n');
    }
    record(turn,job,energy,hunger,reward,cooperation){
      this.registerSelf(turn,job,energy,hunger);
      const {intent,action,expected}=job,k=islandActions.indexOf(action);
      const outcome=this.outcomes[k+job.x[3]*8];
      if(job.prediction)this.checkResult(turn,job.prediction,reward);
      if(job.contextForecast)this.cognition.observe(turn,job.contextForecast,reward);
      outcome.own+=(reward-outcome.own)/Math.min(++outcome.n,8);
      if(job.socialTrial)this.trials++;
      if(intent.forecast)this.lastForecast='Tour '+turn+' · '+intent.reason+' · décision · '+this.verb(action)+'.';
      if(this.goal && this.goal!==intent.action){
        this.revisions++;
        this.review='Tour '+turn+' · '+this.verb(this.goal)+' → '+this.verb(intent.action)+' · '+intent.reason+'.';
      }
      this.steps++;
      if(this.goal!==intent.action||turn-this.since>12)this.since=turn;
      this.goal=intent.action;
      this.reason=intent.reason;
      const error=Math.abs(reward-expected);
      this.errors[k]=this.samples[k]?this.errors[k]*.8+error*.2:error;
      this.samples[k]++;
      const points=v=>Math.round(v*100);
      this.last='Tour '+turn+' · '+this.verb(action)+' · '+job.cause+
        '. Faim '+points(job.x[1])+' → '+points(hunger)+' %, énergie '+points(1-job.x[2])+' → '+points(energy)+' %. Bilan prévu '+expected.toFixed(2)+' · obtenu '+reward.toFixed(2)+'.';
      const success=action===this.goal && (action!=='sleep'||energy>=.9);
      if(success){this.completed++;this.goal='';this.reason='';}
      if(action==='build'||this.samples[k]===1||error>.55||this.steps%36===0){
        const text=action==='build'?'Construction sur le terrain '+(job.site+1)+(cooperation?' avec mon compagnon':' en solo'):
          this.verb(action)+' · '+job.cause;
        this.note(turn,text+(success?' · objectif atteint':'')+' · bilan '+reward.toFixed(2));
      }
    }
    observe(turn,other,m){
      const k=islandActions.indexOf(m.action)+8*m.x[3],r=this.outcomes[k];
      if(!r)return;
      if(islandActions.includes(m.action))this.self.seen={turn,action:m.action};
      r.seen+=(m.reward-r.seen)/Math.min(++r.peers,8);
      this.observations++;
      this.lesson='Tour '+turn+' · '+String(other).slice(0,32)+' · '+this.verb(m.action)+
        (m.x[3]?' de nuit':' de jour')+' · bilan observé '+m.reward.toFixed(2)+
        ' · moyenne sur ce type de situation '+r.seen.toFixed(2)+'.';
    }
    advice(action,night){
      const r=this.outcomes[islandActions.indexOf(action)+(night?8:0)];
      const trust=Math.min(1,r.peers/3)*4/(4+r.n);
      return {social:trust*r.seen*.16,personal:Math.min(1,r.n/3)*r.own*.09,trust};
    }
    strategy(){
      return (this.lastForecast||'Aucune alerte anticipée pour le moment.')+'\n\nObservations · '+this.observations+' · Essais avec avis · '+this.trials+
        '\n'+(this.lesson||'Aucune action observée ensemble pour le moment.')+
        '\n\nRévisions de stratégie · '+this.revisions+'\n'+(this.review||'Pas encore de changement de priorité.')+
        '\n\n'+this.verbs.map((v,k)=>{
          const rows=[this.outcomes[k],this.outcomes[k+8]];
          return v+' · '+rows.map((r,j)=>(j?'nuit ':'jour ')+(r.n?r.own.toFixed(2):'—')+' / '+(r.peers?r.seen.toFixed(2):'—')).join(' · ');
        }).join('\n')+'\n\nBilan moyen personnel / observé, de −1 à +1. Les observations perdent du poids avec mes propres essais.';
    }
    perception(){
      const known=[],unknown=[];
      this.samples.forEach((v,k)=>{
        if(v>=5 && this.errors[k]<.2)known.push(this.verbs[k]);
        else unknown.push(this.verbs[k]);
      });
      return 'Résultats assez prévisibles · '+(known.join(', ')||'pas encore assez de recul')+
        '\nÀ mieux comprendre · '+(unknown.join(', ')||'aucune action incertaine')+
        '\nRepère · au moins 5 essais et une erreur moyenne récente inférieure à 0,20.';
    }
  }

  // Chaque jour dure 36 tours. Les deux historiques restent indépendants.
  const strategyKinds=['garden','home','mill','tower'];
  class IslandStrategy {
    constructor(o={},turn=0){
      const count=(n,max=36)=>Number.isInteger(n)?clamp(n,0,max):0;
      const four=fn=>strategyKinds.map((_,k)=>fn(k));
      this.active=count(o.active);
      this.observed=four(k=>count(o.observed?.[k],this.active));
      this.peer=four(k=>count(o.peer?.[k],this.active));
      this.days=count(o.days,turn);
      this.mean=four(k=>Number.isFinite(o.mean?.[k])?clamp(o.mean[k],0,36):0);
      this.success=four(k=>count(o.success?.[k],turn));
      this.missed=four(k=>count(o.missed?.[k],turn));
      this.start=count(o.start,turn);
      this.goals=Array.isArray(o.goals)&&o.goals.length===3&&
        o.goals.every(x=>strategyKinds.includes(x))?o.goals.slice():[];
      this.done=four(k=>!!o.done?.[k]).slice(0,3);
      this.review=typeof o.review==='string'?o.review.slice(0,180):'';
      this.shared=!!o.shared;
    }
    day(turn){return Math.floor((turn-this.start)/36)}
    goal(turn){
      const day=this.day(turn);
      return this.done[day]?null:this.goals[day];
    }
    observe(w,i,jobs,g,finished){
      const turn=w.turn,day=this.day(turn-1);
      const event=j=>[Number(!w.food&&w.hunger(j,g)>.55),...['sleep','gather','study'].map(a=>Number(jobs[j].action===a))];
      if(jobs[i].site!==null){
        this.active++;
        const own=event(i),other=jobs[1-i].site!==null?event(1-i):null;
        own.forEach((v,k)=>{
          this.observed[k]+=v;
          if(other)this.peer[k]+=other[k];
        });
      }
      if(finished && this.goals[day]===finished)this.done[day]=true;
      if(turn%36)return;
      if(this.active){
        this.days++;
        const k=strategyKinds.indexOf(this.goals[day]);
        if(k>=0){
          const ok=this.done[day];
          (ok?this.success:this.missed)[k]++;
          const metric=['faim sans provisions','repos','collecte','étude'][k];
          this.review='Jour '+turn/36+' · '+w.recipes[this.goals[day]][0]+(ok?' réalisé':' non réalisé')+
            ' · '+metric+' · tours prévus '+Math.round(this.mean[k])+', observés '+this.observed[k]+'.';
        }
        // Corriger la prévision avec les observations du jour, sans inventer
        // d’activité sur les jours où ce compagnon était absent.
        this.mean=this.mean.map((m,k)=>this.days===1?this.observed[k]:m+.4*(this.observed[k]-m));
        if(!this.goals.length||day>=2){
          const actions=['harvest','sleep','gather','study'];
          const scores=strategyKinds.map((kind,k)=>{
            const memory=w.minds[i].memory.slice(-48).filter(m=>m.action===actions[k]);
            const gain=memory.reduce((s,m)=>s+m.reward,0)/(1+memory.length);
            const reliability=(1+this.success[k])/(2+this.success[k]+this.missed[k]);
            const pressure=k===0?this.mean[k]*3+(w.food<3?5:0):this.mean[k];
            const personal=pressure+2*gain+2*reliability+(i===0&&k===2||i===1&&k===3?1:0);
            return {kind,personal,total:personal+.25*this.peer[k]};
          });
          const rank=field=>scores.slice().sort((a,b)=>b[field]-a[field]).slice(0,3).map(x=>x.kind);
          this.goals=rank('total');
          this.shared=this.goals.join()!==rank('personal').join();
          this.start=turn;
          this.done=[false,false,false];
        }
      }else if(day>=2)this.goals=[];
      this.active=0;this.observed.fill(0);this.peer.fill(0);
    }
    report(w){
      if(!this.goals.length)return 'J’observe les besoins de l’île avant de proposer trois chantiers. Premier bilan en fin de journée.';
      const day=this.day(w.turn);
      return this.goals.map((kind,k)=>{
        const state=this.done[k]?'réalisé':k<day?'non réalisé':k===day?'priorité du jour':'prévu';
        return 'Jour '+(1+this.start/36+k)+' · '+w.recipes[kind][0]+' · '+state;
      }).join('\n')+(this.shared?'\nLes observations de mon partenaire ont changé mon classement.':'')+
        (this.review?'\nDernier bilan · '+this.review:'');
    }
  }

  const grimliActions=['Explore','Observe','Joue','Se repose'];
  // Quatre neurones LIF en concurrence, cinq entrées par neurone.
  // Les préférences parentales sont figées à la ponte, les poids restent privés.
  const guardianNames=['Auréa','Sélène','Lumia','Élia','Noéa','Céleste','Iris','Seraph','Alba','Oria','Nacre','Lyra','Aster','Gaïa','Soléa','Néva'];
  const guardianActivities=['Repos protégé','Découverte','Éveil','Jeu'];
  const grimliTrades=['Charpentier','Tailleur de cristal','Bâtisseur'];
  const grimliContexts=8,grimliMemoryLimit=48;
  const grimliContext=(energy,pleasant,company)=>(energy<.45?1:0)+(pleasant?2:0)+(company?4:0);
  class GrimlisMind {
    constructor(parent,seed,data){
      const valid=(v,lo,hi,fallback=0)=>Number.isFinite(v)?clamp(v,lo,hi):fallback;
      const vector=(source,lo,hi,init=()=>0)=>grimliActions.map((_,j)=>valid(source?.[j],lo,hi,init(j)));
      const inherited=['walk','study','harvest','sleep'].map(action=>{
        const i=islandActions.indexOf(action);
        return clamp(.7*parent.taste[i]+.3*parent.weights[i][0]/.13,-1,1);
      });
      const s=data?.social;
      const count=v=>Number.isSafeInteger(v)?clamp(v,0,1e9):0;
      this.social={training:vector(s?.training,-1,1),lessons:count(s?.lessons),signals:count(s?.signals),
        wood:count(s?.wood),gems:count(s?.gems),trade:[0,1,2].includes(s?.trade)?s.trade:null,
        message:null,work:null};
      const msg=s?.message,work=s?.work;
      if(Number.isInteger(msg?.from)&&msg.from>=0&&msg.from<6&&[0,1,2,3].includes(msg.action))
        this.social.message={from:msg.from,action:msg.action,turn:count(msg.turn),reward:valid(msg.reward,-1,1)};
      if(Number.isInteger(work?.site)&&work.site>=0&&work.site<worldPlots&&['wood','gems'].includes(work.material))
        this.social.work={site:work.site,material:work.material,turn:count(work.turn)};
      this.origin=vector(data?.origin,-1,1,j=>inherited[j]);
      this.traits=vector(data?.traits,-1,1,j=>.8*this.origin[j]+.2*Math.sin(seed*13.13+j*7.2));
      this.weights=grimliActions.map((_,j)=>Array.from({length:5},(_,k)=>valid(data?.weights?.[j]?.[k],-1,1)));
      this.counts=vector(data?.counts,0,1e9).map(Math.floor);
      this.potential=vector(data?.potential,0,1);
      this.energy=valid(data?.energy,0,1,1);
      const care=data?.guardian;
      this.guardian={visits:Math.min(72,count(care?.visits)),lessons:Math.min(72,count(care?.lessons)),last:count(care?.last),activity:guardianActivities.includes(care?.activity)?care.activity:''};
      this.votes=vector(data?.votes,0,8).map(Math.floor);
      this.history=Array.isArray(data?.history)?data.history.slice(-12).filter(m=>
        Number.isInteger(m?.id)&&m.id>=0&&m.id<4&&Number.isSafeInteger(m.turn)&&m.turn>=0)
        .map(m=>({turn:m.turn,id:m.id,reward:valid(m.reward,-1,1),expected:valid(m.expected,-1,1)})):[];
      // Old brains retain every learned weight and trait. Contexts begin empty; no reconstructed memories.
      const l=data?.learning;
      const day=v=>Number.isSafeInteger(v)&&v>=0?v:-1;
      const episodes=(Array.isArray(l?.episodes)?l.episodes.slice(-grimliMemoryLimit):[]).filter(e=>
        Number.isSafeInteger(e?.turn)&&e.turn>=0&&Number.isInteger(e.id)&&e.id>=0&&e.id<4&&
        Number.isInteger(e.context)&&e.context>=0&&e.context<grimliContexts&&Array.isArray(e.x)&&e.x.length===5&&e.x.every(Number.isFinite));
      this.learning={contexts:Array.from({length:grimliContexts},(_,c)=>grimliActions.map((_,j)=>{
        const cell=l?.contexts?.[c]?.[j];
        return {n:count(cell?.n),seen:count(cell?.seen),value:valid(cell?.value,-1,1)};
      })),episodes:episodes.map(e=>({turn:e.turn,id:e.id,context:e.context,x:e.x.map(n=>valid(n,-1,1)),
        reward:valid(e.reward,-1,1),error:valid(e.error,0,2)})),
        lived:count(l?.lived),taught:count(l?.taught),replayed:count(l?.replayed),
        rate:valid(l?.rate,.10,.34,.24),error:valid(l?.error,0,2,.5),
        lastReplayDay:day(l?.lastReplayDay),lastLesson:day(l?.lastLesson),lastContext:Number.isInteger(l?.lastContext)&&l.lastContext>=0&&l.lastContext<8?l.lastContext:-1};
    }
    learnFromParent(action,reward){
      const id={walk:0,gather:0,study:1,computer:1,build:2,harvest:2,sleep:3}[action];
      if(!Number.isInteger(id)||!Number.isFinite(reward))return;
      const s=this.social;
      s.training[id]+=.18*(clamp(reward,-1,1)-s.training[id]);
      s.lessons++;
    }
    growth(age){return age<0?age:age+Math.min(12,Math.floor(this.guardian.visits/4));}
    receiveGuardian(turn,climate,tradition=null){
      const care=this.guardian;if(care.last===turn||care.visits>=72)return;
      const rest=turn%36>=24||this.energy<.45||climate.temp<6||climate.temp>30;
      care.last=turn;care.visits++;
      if(rest){this.energy=clamp(this.energy+.12,0,1);care.activity=guardianActivities[0];}
      else{
        // Le quatrième atelier reprend la pratique locale, les trois autres restent diversifiés.
        const id=tradition&&care.lessons%4===3?tradition.id:care.lessons%3;
        this.social.training[id]=clamp(this.social.training[id]+.10*(.7-this.social.training[id]),-1,1);care.lessons++;care.activity=guardianActivities[id+1];}
    }
    chooseTrade(others){
      const s=this.social;
      if(s.trade!==null)return;
      const scores=[0,1,2].map(j=>this.traits[j]*.35+s.training[j]*.35+
        this.counts[j]/Math.max(1,this.decisions)-.55*others.filter(id=>id===j).length);
      s.trade=scores.indexOf(Math.max(...scores));
    }
    predictGrimli(id,x){
      return clamp(this.weights[id].reduce((s,w,k)=>s+w*x[k],0),-1,1);
    }
    learnGrimli(id,x,reward,rate){
      const row=this.weights[id],before=this.predictGrimli(id,x);
      const delta=(reward-before)*rate/Math.max(1,x.reduce((s,v)=>s+v*v,0));
      const next=row.map((w,k)=>clamp(w+delta*x[k],-1,1));
      const predicted=clamp(next.reduce((s,w,k)=>s+w*x[k],0),-1,1);
      if(Math.abs(reward-predicted)+1e-10<Math.abs(reward-before)){
        this.weights[id]=next;return true;
      }
      return false;
    }
    observeMentor(turn,signal){
      const l=this.learning,context=signal?.context,id=signal?.action;
      if(!signal?.mentor||l.lastLesson>=turn||!Number.isInteger(context)||context<0||context>=grimliContexts||
        !Number.isInteger(id)||id<0||id>=4||!Number.isFinite(signal.reward))return;
      const cell=l.contexts[context][id],rate=.12/(1+Math.min(12,cell.n)*.16);
      cell.value=clamp(cell.value+rate*(clamp(signal.reward,-1,1)-cell.value),-1,1);
      cell.seen=Math.min(1e9,cell.seen+1);l.taught=Math.min(1e9,l.taught+1);l.lastLesson=turn;
    }
    replayGrimli(turn){
      const l=this.learning,day=Math.floor(turn/36);
      if(l.lastReplayDay>=day)return;
      l.lastReplayDay=day;
      // Two distinct remembered actions per night; use actual reward, never synthetic examples.
      const selected=new Set();
      const rank=l.episodes.filter(e=>e.turn<turn&&turn-e.turn<=144).map(e=>({e,error:Math.abs(e.reward-this.predictGrimli(e.id,e.x))}))
        .sort((a,b)=>b.error-a.error||b.e.turn-a.e.turn);
      for(const {e,error} of rank){
        const key=e.context*4+e.id;
        if(selected.has(key)||error<.025)continue;
        if(this.learnGrimli(e.id,e.x,e.reward,.085)){
          l.replayed=Math.min(1e9,l.replayed+1);selected.add(key);
          if(selected.size>=2)break;
        }
      }
    }
    learningReport(){
      const l=this.learning,experienced=l.contexts.filter(row=>row.some(c=>c.n>0)).length;
      const labels=['Reposé','Fatigué'];
      const context=l.lastContext<0?'Aucune situation vécue':labels[l.lastContext&1]+(l.lastContext&2?' · climat favorable':' · climat difficile')+(l.lastContext&4?' · en groupe':' · seul');
      const knowledge=l.lastContext<0?[]:l.contexts[l.lastContext].map((cell,id)=>({cell,id})).filter(({cell})=>cell.n+cell.seen>0);
      knowledge.sort((a,b)=>b.cell.value-a.cell.value);
      return ['Mémoire '+l.episodes.length+'/'+grimliMemoryLimit+' · '+l.lived+' expériences vécues',
        'Situations apprises '+experienced+'/'+grimliContexts+' · '+l.taught+' observations transmises · '+l.replayed+' rejeux nocturnes',
        'Taux adaptatif '+Math.round(l.rate*100)+' % · erreur de prévision lissée '+l.error.toFixed(2),
        context,knowledge.length?'Dans cette situation : '+knowledge.map(({cell,id})=>grimliActions[id]+' '+cell.value.toFixed(2)+' ('+cell.n+' vécues / '+cell.seen+' observées)').join(' · '):''].filter(Boolean).join('\n');
    }
    decide(turn,age,climate,company,signal=null){
      if(turn%36>=24){
        this.energy=Math.min(1,this.energy+.11);
        this.potential.fill(0);this.votes.fill(0);
        this.replayGrimli(turn);
        return;
      }
      if(signal){
        this.social.message={from:signal.from,action:signal.action,turn:signal.turn,reward:signal.reward};
        this.social.signals++;
        this.observeMentor(turn,signal);
      }
      const pleasant=climate.temp>=6&&climate.temp<30&&!['Pluie','Neige'].includes(climate.weather);
      const x=[1,this.energy*2-1,pleasant?1:-1,climate.green/50-1,company?1:-1];
      const last=this.history.at(-1)?.id;
      const l=this.learning,context=grimliContext(this.energy,pleasant,company);
      const base=this.weights.map((_,id)=>this.predictGrimli(id,x));
      const expected=base.map((value,id)=>{
        const cell=l.contexts[context][id],confidence=Math.min(.42,.055*cell.n+.025*cell.seen);
        return value*(1-confidence)+cell.value*confidence;
      });
      const bias=[.15*this.energy,.08,age<72 ? .22:.05,.8*(.55-this.energy)];
      let winner=0,highest=-Infinity;
      for(let j=0;j<4;j++){
        const novelty=.22/Math.sqrt(1+this.counts[j]);
        const advice=.1*this.social.training[j]+(signal?.action===j ? .13*signal.reward:0);
        const current=.52+advice+bias[j]+.18*this.traits[j]+.29*expected[j]+novelty-(last===j ? .17:0);
        let voltage=this.potential[j],spikes=0;
        for(let t=0;t<8;t++){
          voltage=.78*voltage+Math.max(0,current);
          if(voltage>=1){spikes++;voltage=0;}
        }
        this.votes[j]=spikes;this.potential[j]=voltage;
        const score=spikes+voltage*.5+current*.1;
        if(score>highest){winner=j;highest=score;}
      }
      if(this.energy<.13)winner=3;
      const costs=[.14,.045,.11,-.32];
      const outcomes=[(pleasant ? .48:-.38)+.003*climate.green,
        pleasant ? .21:.55,(company ? .58:-.1)+(age<72 ? .15:0),.9-1.5*this.energy];
      const reward=clamp(outcomes[winner]-(winner!==3&&this.energy<.28 ? .5:0),-1,1);
      this.energy=clamp(this.energy-costs[winner],0,1);
      const error=Math.abs(reward-expected[winner]),cell=l.contexts[context][winner];
      l.error=.90*l.error+.10*error;
      l.rate=clamp(.10+.18*l.error+.06/Math.sqrt(1+cell.n),.10,.34);
      this.learnGrimli(winner,x,reward,l.rate);
      cell.value=clamp(cell.value+Math.max(.06,l.rate)*(reward-cell.value),-1,1);
      cell.n=Math.min(1e9,cell.n+1);l.lived=Math.min(1e9,l.lived+1);
      l.lastContext=context;
      l.episodes.push({turn,id:winner,context,x:x.slice(),reward,error});
      if(l.episodes.length>grimliMemoryLimit)l.episodes.shift();
      this.traits[winner]=clamp(this.traits[winner]+.008*(reward-this.traits[winner]),-1,1);
      this.counts[winner]=Math.min(1e9,this.counts[winner]+1);
      this.history.push({turn,id:winner,reward,expected:expected[winner]});
      if(this.history.length>12)this.history.shift();
    }
    get labels(){return grimliActions;}
    get decisions(){return this.counts.reduce((sum,n)=>sum+n,0);}
    get preference(){return grimliActions[this.traits.indexOf(Math.max(...this.traits))];}
    report(){
      const last=this.history.at(-1);
      return 'Prédisposition · '+this.preference+' · '+this.decisions+' décisions · énergie '+Math.round(this.energy*100)+' %'+
        (last?'\nDernier essai · '+grimliActions[last.id]+' · prévision '+last.expected.toFixed(2)+' · bilan '+last.reward.toFixed(2):'\nPremière décision en attente');
    }
  }

  class Island {
    constructor(data) {
      const o=data || {};
      const int=(v,max=Number.MAX_SAFE_INTEGER)=>Number.isInteger(v)?clamp(v,0,max):0;
      const r=o.rail||{},end=int(r.end,7);
      const slots=(k,max)=>Array.from({length:worldZones},(_,z)=>z&&z<8?int(r[k]?.[z],max):0);
      this.rail={auto:r.auto!==false,end,station:int(r.station,end),dir:r.dir===-1?-1:1,iron:int(r.iron,1e9),
        loop:end===7&&r.loop===true,build:end===7&&r.loop===true?0:int(r.build,3),cargo:int(r.cargo,512),mines:slots('mines',3),stock:slots('stock',24),
        bags:[0,1].map(i=>int(r.bags?.[i],6)),
        dest:[0,1].map(i=>Number.isInteger(r.dest?.[i])&&r.dest[i]>=0&&r.dest[i]<worldPlots?r.dest[i]:null)};
      this.auto=o.auto!==false;
      this.cognitionEnabled=o.cognitionEnabled!==false;
      this.turn=int(o.turn);
      this.laying=o.laying!==false;
      this.guardiansEnabled=o.guardiansEnabled!==false;
      const civ=o.civilization||{};
      this.civilization={enabled:civ.enabled!==false,lastDay:Number.isSafeInteger(civ.lastDay)?clamp(civ.lastDay,-1,Math.floor(this.turn/36)):-1,
        regions:Array.from({length:worldZones},(_,z)=>({wood:int(civ.regions?.[z]?.wood,1e9),gems:int(civ.regions?.[z]?.gems,1e9),food:int(civ.regions?.[z]?.food,1e9)}))};
      const urban=o.urban||{};
      this.urban={enabled:urban.enabled!==false,lastDay:Number.isSafeInteger(urban.lastDay)?clamp(urban.lastDay,-1,Math.floor(this.turn/36)):-1,
        regions:Array.from({length:worldZones},(_,z)=>{
          const r=urban.regions?.[z]||{};
          return {wood:int(r.wood,12),gems:int(r.gems,12),built:int(r.built,1e9),upgrades:int(r.upgrades,1e9),
            sent:int(r.sent,1e9),received:int(r.received,1e9),last:typeof r.last==='string'?r.last.slice(0,120):''};
        }),
        roads:[...new Set((Array.isArray(urban.roads)?urban.roads.slice(0,28):[]).filter(k=>Number.isInteger(k)&&civicKeys.has(k)))]};
      this.nests=Array.from({length:worldZones},(_,z)=>{
        const rows=o.nests?.[z],nest=[];
        if(Array.isArray(rows))for(const r of rows.slice(0,6)){
          if(![0,1].includes(r?.parent)||!Number.isSafeInteger(r.laid)||r.laid<1||
             r.laid>this.turn||(nest.length && r.laid<nest[nest.length-1].laid+36))continue;
          nest.push({parent:r.parent,laid:r.laid});
        }
        return nest;
      });
      // Registres régionaux bornés. Les anciennes sauvegardes commencent sans cours ni études.
      const education=o.education||{},day=Math.floor(this.turn/36);
      this.education={enabled:education.enabled!==false,regions:this.nests.map((nest,z)=>{
        const r=education.regions?.[z]||{};
        const born=(k,t)=>Number.isInteger(k)&&!!nest[k]&&nest[k].laid+36<=t;
        const readLog=(rows,hour)=>{
          let last=-1;
          return (Array.isArray(rows)?rows.slice(-24):[]).flatMap(a=>{
            if(!Number.isSafeInteger(a?.turn)||a.turn<=last||a.turn>this.turn||a.turn%36!==hour||
              !Number.isInteger(a.site)||Math.floor(a.site/6)!==z||
              !Number.isSafeInteger(a.sourceTurn)||a.sourceTurn>=a.turn||!born(a.teacher,a.sourceTurn)||
              !Number.isInteger(a.context)||a.context<0||a.context>=grimliContexts||
              !Number.isInteger(a.id)||a.id<0||a.id>=grimliActions.length||!Number.isFinite(a.reward))return [];
            const item={turn:a.turn,site:a.site,teacher:a.teacher,sourceTurn:a.sourceTurn,
              context:a.context,id:a.id,reward:clamp(a.reward,-1,1)};
            if(hour===12){
              if(!Array.isArray(a.pupils)||!a.pupils.length||a.pupils.length>2||
                !a.pupils.every(k=>k!==a.teacher&&born(k,a.turn)))return [];
              item.pupils=[...new Set(a.pupils)];
            }
            last=a.turn;
            return [item];
          });
        };
        const archive=readLog(r.archive,12),studies=readLog(r.studies,16);
        const counters=rows=>Array.from({length:6},(_,k)=>born(k,this.turn)?int(rows?.[k],1e9):0);
        return {day:Math.max(Number.isSafeInteger(r.day)?clamp(r.day,-1,day):-1,Math.floor((archive.at(-1)?.turn??-1)/36)),
          sessions:int(r.sessions,1e9),pupils:counters(r.pupils),teachers:counters(r.teachers),
          bonds:Array.from({length:6},(_,a)=>Array.from({length:a},(_,b)=>born(a,this.turn)&&born(b,this.turn)?int(r.bonds?.[a]?.[b],1e9):0)),
          archive,studies};
      })};
      this.winterStock=int(o.winterStock,6);
      this.seasonMemory=[0,1].map(i=>{
        const m=o.seasonMemory?.[i];
        return {stored:int(m?.stored),used:int(m?.used),cells:Array.from({length:worldZones*4},(_,k)=>{
          const oldIndex=(k%worldZones)<8?Math.floor(k/worldZones)*8+k%worldZones:-1;
          const r=m?.cells?.[o.mapSize===worldPlots?k:oldIndex],n=int(r?.n,120);
          return {n,cold:int(r?.cold,n),hot:int(r?.hot,n),lean:int(r?.lean,n)};
        })};
      });
      // État régional borné. Les anciennes îles reprennent au jour courant.
      this.biomes=[62,83,80,40,78,19,43,59,76,24,92,85,35,36,70,28].map((base,z)=>{
        const b=o.biomes?.[z];
        const value=(n,fallback)=>Number.isInteger(n)?int(n,100):fallback;
        return {water:value(b?.water,base),green:value(b?.green,base),snow:value(b?.snow,0),
          fruit:int(b?.fruit)};
      });
      // Wildlife is independent of the neuronal RNG and does not consume player resources.
      const eco=o.ecosystem||{};
      this.ecosystem={lastDay:Number.isSafeInteger(eco.lastDay)?clamp(eco.lastDay,-1,Math.floor(this.turn/36)):-1,
        regions:this.biomes.map((b,z)=>{
          const target=this.natureTarget(z,b),row=eco.regions?.[z];
          return Object.fromEntries(Object.keys(target).map(k=>[k,Number.isInteger(row?.[k])?int(row[k],24):target[k]]));
        })};
      this.awayEnabled=o.awayEnabled!==false;
      this.awaySince=this.awayEnabled && Number.isSafeInteger(o.awaySince) && o.awaySince>0 ? o.awaySince : 0;
      this.language=new PairLanguage(o.language,this.turn);
      this.strategies=[0,1].map(i=>new IslandStrategy(o.strategies?.[i]||{},this.turn));
      this.minds=[0,1].map(i=>{
        const m=o.minds?.[i];
        // Les souvenirs historiques utilisent 48/49/50 pour les services, pas des parcelles.
        if(o.mapSize!==worldPlots && m?.episodic && Array.isArray(m.episodic.episodes)){
          return new IslandMind({...m,episodic:{...m.episodic,episodes:m.episodic.episodes.map(e=>e?{...e,site:oldService(e.site)}:e)}});
        }
        return new IslandMind(m);
      });
      this.nests.forEach((nest,z)=>nest.forEach((r,k)=>{
        const rows=o.nests[z];
        const saved=rows.slice(0,6).find(a=>a?.laid===r.laid && a.parent===r.parent);
        r.mind=this.newGrimliMind(r,z,k,saved?.mind);
      }));
      this.profiles=[0,1].map(i=>new IslandProfile(i,o.profiles?.[i]));
      this.wood=int(o.wood);
      this.gems=int(o.gems);
      this.xp=[0,1].map(i=>int(o.xp?.[i]));
      // Les sauvegardes à six terrains réservaient 6, 7 et 8 aux services.
      const legacy=o.mapSize!==48 && o.mapSize!==worldPlots && (o.plots?.length||0)<=6;
      this.mapSize=worldPlots;
      this.pos=[0,1].map(i=>{
        const p=o.pos?.[i];
        if(!Number.isInteger(p)||p<0||p>(legacy?8:o.mapSize===worldPlots?pcSite:50))return pcSite;
        return o.mapSize===worldPlots?p:oldService(legacy&&p>=6?p+42:p);
      });
      this.zones=[0,1].map(i=>this.pos[i]<worldPlots?Math.floor(this.pos[i]/6):int(o.zones?.[i],worldZones-1));
      this.explored=[0,1].map(i=>int(o.explored?.[i],(1<<worldZones)-1));
      // Les terrains 7–48 restent explorables. Les bâtiments de la v1.34
      // sont conservés à leurs indices d’origine dans une archive réversible.
      this.showLegacy=o.showLegacy===true;
      const readPlot=p=>{
        return p && ['home','garden','mill','tower'].includes(p.kind) && int(p.level)
          ? {kind:p.kind,level:int(p.level)} : null;
      };
      this.plots=Array.from({length:worldPlots},(_,i)=>readPlot(o.plots?.[i]));
      this.library=Array.isArray(o.library)?o.library.slice(0,200).filter(r=>r && typeof r.title==='string'&&typeof r.question==='string'&&typeof r.answer==='string'&&validatePublicUrl(r.url).ok)
        .map(r=>({...r,extra:r.extra&&typeof r.extra.answer==='string'&&validatePublicUrl(r.extra.url).ok?r.extra:null})):[];
      // Index personnel indépendant du remplacement des articles du navigateur.
      this.archives=[[],[]];
      for(const who of [0,1]){
        const rows=o.archives?.[who];
        if(Array.isArray(rows))for(const r of rows.slice(0,16).reverse())
          this.indexArchitecture(r,who);
      }
      for(const r of this.library)this.indexArchitecture(r,r.who,true);
      this.mail=Array.isArray(o.mail)?o.mail.slice(-60).filter(m=>m && [1,2,3].includes(m.to) && typeof m.text==='string' && m.text.trim()).map(m=>({
        text:m.text.trim().slice(0,400),to:m.to,turn:int(m.turn,this.turn),
        replies:[0,1].map(i=>{
          const r=m.replies?.[i];
          return (m.to&(1<<i)) && typeof r?.text==='string' && r.text.trim()?
            {text:r.text.slice(0,600),turn:int(r.turn,this.turn),
              topic:typeof r.topic==='string'?r.topic.slice(0,16):'',
              article:typeof r.article==='string'?r.article.slice(0,240):''}:null;
        })
      })):[];
      Object.defineProperty(this,'terminalUser',{value:null,writable:true});
      Object.defineProperty(this,'skipped',{value:new Set()});
      const readCreation=a=>a && [0,1,2].includes(a.frame) && [2,3,4,5].includes(a.units)
        ? {...(['insulation','shade'].includes(a.protection)?{protection:a.protection}:{}),frame:a.frame,units:a.units,start:int(a.start,this.turn),uses:int(a.uses),output:int(a.output)} : null;
      const readDesign=(p,d)=>{
        const creation=d?.architecture && readCreation(d.creation);
        return p && [0,1,2].includes(d?.style) && [0,1].includes(d.who)
          ? {...(typeof d.architecture==='string' && d.architecture.trim()?{architecture:d.architecture.slice(0,140)}:{}),
             ...(creation && typeof d.architecture==='string' && d.architecture.trim()?{creation}:{}),
             style:d.style,who:d.who,source:typeof d.source==='string'?d.source.slice(0,120):''}:null;
      };
      this.pastPlans=[0,1].map(who=>(Array.isArray(o.pastPlans?.[who])?o.pastPlans[who]:[]).slice(-48).flatMap(r=>{
        const plot=readPlot(r),d=readDesign(plot,r?.design);
        return d?.creation && d.who===who?[{...plot,site:int(r.site,worldPlots-1),end:Math.max(d.creation.start,int(r.end,this.turn)),design:d}]:[];
      }));
      this.designs=this.plots.map((p,i)=>readDesign(p,o.designs?.[i]));
      // Avant la v1.58, toute parcelle extérieure provenait des archives.
      const current=Array.isArray(o.settled)?new Set(o.settled.slice(0,worldPlots-6)):null;
      this.reserve=Array.from({length:42},(_,j)=>{
        const i=j+6, prior=o.reserve?.[j];
        const p=readPlot(prior?.plot)||(!current?this.plots[i]:null);
        const design=readDesign(p,prior?.design)||(!current?this.designs[i]:null);
        if(!current?.has(i)||!this.plots[i]){
          this.plots[i]=this.showLegacy?p:null;
          this.designs[i]=this.showLegacy?design:null;
        }
        return p?{plot:p,design}:null;
      });
      this.food=int(o.food,12);
      this.ripe=this.level('garden')?int(o.ripe,6):0;
      this.growth=int(o.growth,4);
      this.novaHunger=Number.isFinite(o.novaHunger)?clamp(o.novaHunger,0,1):0.32;
      this.beds=[0,1].map(i=>{
        const site=o.beds?.[i];
        return Number.isInteger(site)&&this.plots[site]?.kind==='home'?site:null;
      });
      this.rail.visits=[0,1].map(i=>Array.from({length:worldZones},(_,z)=>int(r.visits?.[i]?.[z],1e9)));
      this.rail.journeys=[0,1].map(i=>{
        const j=r.journeys?.[i];
        return j&&['explorer','chantier','mine','visite'].includes(j.reason)?
          {from:int(j.from,end),to:int(j.to,end),reason:j.reason,turn:int(j.turn,this.turn)}:null;
      });
      this.rail.tickets=[0,1].map(i=>{
        const t=r.tickets?.[i];
        if(Number.isInteger(t?.from)&&t.from>=0&&t.from<=end&&t.from!==this.zones[i]&&
          Number.isInteger(t.to)&&t.to>=0&&t.to<=end&&t.to!==t.from&&
          !t.onboard&&this.beds[i]===null&&!this.rail.bags[i]&&this.rail.dest[i]===null)
          return {from:t.from,to:t.to,onboard:false};
        if(!Number.isInteger(t?.to)||t.to<0||t.to>end||t.to===this.zones[i]||
          this.zones[i]>end||this.beds[i]!==null||this.rail.bags[i]||this.rail.dest[i]!==null)return null;
        return {to:t.to,onboard:t.onboard===true&&this.zones[i]===this.rail.station};
      });
      const nums=(key,count,max)=>Array.from({length:count},(_,i)=>int(o[key]?.[i],max));
      this.tech=nums('tech',3);
      this.observed=nums('observed',3);
      this.research=nums('research',3);
      this.nextStudy=nums('nextStudy',2,this.turn+4);
      this.visits=nums('visits',2);
      this.log=Array.isArray(o.log)?o.log.filter(t=>typeof t==='string').slice(0,8).map(t=>t.slice(0,140)):[];
      this.project=null;
      if(o.project && (current||o.project.site<6))this.plan(o.project.site,o.project.kind);
      const p=o.planning, a=p?.active;
      // Une ligne par compagnon : tours actifs, pénurie, repos, collecte, étude.
      const row=r=>[0,1,2,3,4].map(k=>int(r?.[k],int(r?.[0])));
      const history=o.experience;
      this.experience={
        recent:[0,1].map(i=>Array.isArray(history?.recent?.[i])?
          history.recent[i].slice(-6).map(row).filter(r=>r[0]):[]),
        pending:[0,1].map(i=>row(this.project && a?history?.pending?.[i]:null)),
        reason:this.project && typeof history?.reason==='string'?history.reason.slice(0,200):''
      };
      this.planning={
        rates:[0,1].map(i=>Number.isFinite(p?.rates?.[i])?clamp(p.rates[i],1,6):1),
        done:int(p?.done), changes:int(p?.changes),
        last:typeof p?.last==='string'?p.last.slice(0,150):'',
        active:this.project && a && int(a.ideal)>0 && int(a.expected)>0 ?
          {start:int(a.start,this.turn),ideal:int(a.ideal),expected:int(a.expected),team:int(a.team,1)}:null
      };
    }
    archivedAt(i){
      return !!this.plots[i] && this.plots[i]===this.reserve[i-6]?.plot;
    }
    toggleLegacy(){
      if(!this.reserve.some(Boolean))return;
      const site=this.project?.site;
      if(this.reserve[site-6] && (!this.plots[site]||this.archivedAt(site)))return false;
      this.showLegacy=!this.showLegacy;
      this.reserve.forEach((v,j)=>{
        if(this.plots[j+6]&&!this.archivedAt(j+6))return;
        this.plots[j+6]=this.showLegacy && v?v.plot:null;
        this.designs[j+6]=this.showLegacy && v?v.design:null;
      });
      if(!this.showLegacy)this.beds=this.beds.map(i=>i>=6&&!this.plots[i]?null:i);
    }
    get recipes() {
      return {home:['Refuge',3,1,'Restaure leur énergie'],garden:['Jardin',2,2,'Réduit la faim'],
        mill:['Atelier',4,3,'Augmente les récoltes'],tower:['Observatoire',3,5,'Accélère la progression']};
    }
    level(kind) { return this.plots.reduce((n,p)=>n+(p && p.kind===kind?p.level:0),0); }
    plan(site,kind) {
      if(!Number.isInteger(site)||site<0||site>=worldPlots||typeof kind!=='string'||!Object.prototype.hasOwnProperty.call(this.recipes,kind)) return false;
      const p=this.plots[site];
      if(p && p.kind!==kind) return false;
      if(this.planning && (site!==this.project?.site || kind!==this.project?.kind))this.planning.active=null;
      if(this.experience){
        this.experience.reason='';
        if(site!==this.project?.site || kind!==this.project?.kind)this.clearPending();
      }
      this.project={site,kind};
      return true;
    }
    recycle(site) {
      if(!Number.isInteger(site)||site<0||site>=worldPlots||this.archivedAt(site)||!this.plots[site]) return false;
      const {kind,level}=this.plots[site];
      const [name,wood,gem]=this.recipes[kind];
      const factor=level*(level+1)/4;
      this.wood=Math.min(Number.MAX_SAFE_INTEGER,this.wood+Math.floor(wood*factor));
      this.gems=Math.min(Number.MAX_SAFE_INTEGER,this.gems+Math.floor(gem*factor));
      const design=this.designs[site];
      if(design?.creation){
        const history=this.pastPlans[design.who];
        history.push({kind,level,site,end:this.turn,design});
        if(history.length>48)history.shift();
      }
      this.plots[site]=null;
      this.designs[site]=null;
      this.beds=this.beds.map(v=>v===site?null:v);
      if(!this.level('garden')) { this.growth=0; this.ripe=0; }
      if(this.project?.site===site) this.cancelPlan();
      this.auto=false;
      this.log=[name+' démonté · terrain '+(site+1)+' libre',...this.log].slice(0,8);
      return true;
    }
    get cost() {
      if(!this.project) return [0,0];
      const {site,kind}=this.project;
      const tier=(this.plots[site]?.level||0)+1;
      const [,wood,gems]=this.recipes[kind];
      return [wood*tier,gems*tier];
    }
    clearPending(){
      this.experience.pending=[[0,0,0,0,0],[0,0,0,0,0]];
      this.experience.reason='';
    }
    noteNeeds(jobs,g){
      jobs.forEach((job,i)=>{
        if(job.site===null)return;
        const row=this.experience.pending[i];
        row[0]++;
        if(!this.food && this.hunger(i,g)>=(i ? .58 : .62))row[1]++;
        if(job.action==='sleep')row[2]++;
        if(job.action==='gather')row[3]++;
        if(job.action==='study')row[4]++;
      });
    }
    finishExperience(){
      this.experience.pending.forEach((row,i)=>{
        if(!row[0])return;
        const history=this.experience.recent[i];
        history.push(row.slice());
        if(history.length>6)history.shift();
      });
    }
    priorities(i){
      const history=this.experience.recent[i];
      const totals=[0,0,0,0,0];
      // Pondération linéaire par récence, puis normalisation par tour actif.
      history.forEach((row,k)=>row.forEach((v,j)=>totals[j]+=v*(k+1)));
      return ['garden','home','mill','tower'].map((kind,k)=>({
        kind,score:totals[k+1]/(totals[0]||1),
        label:['faim sans réserve','repos','collecte','étude'][k]
      }));
    }
    experienceReport(i){
      const history=this.experience.recent[i];
      const lines=['Chantiers mémorisés · '+history.length+'/6'];
      if(history.length){
        lines.push('Part des tours actifs, avec plus de poids pour les chantiers récents');
        for(const x of this.priorities(i)){
          lines.push(this.recipes[x.kind][0]+' · '+x.label+' · '+Math.round(x.score*100)+' %');
        }
        lines.push('La faim peut coïncider avec une autre activité.');
      }else lines.push('Mon premier bilan sera disponible après un chantier terminé avec moi.');
      lines.push(this.experience.reason || 'Quand les six terrains du Village sont occupés, nos bilans départagent les bâtiments de niveau minimal en mode automatique.');
      return lines.join('\n');
    }
    priorityVote(i,kind){
      return this.strategies[i].goal(this.turn)===kind ? .32 : 0;
    }
    choose(g,c) {
      if(this.project || !this.auto) return;
      // Alterner le Village et les secteurs déjà visités, en desservant les moins bâtis.
      let start=0;
      const visited=(!g.sleeping?this.explored[0]:0)|(c?.enabled?this.explored[1]:0);
      if(this.plots.slice(0,6).every(Boolean) && this.planning.done%2===0){
        let best=Infinity;
        for(let z=1;z<worldZones;z++){
          if(!(visited&(1<<z)))continue;
          const local=this.plots.slice(z*6,z*6+6);
          const weight=local.filter(Boolean).length<6?local.filter(Boolean).length:
            6+Math.min(...local.map(p=>p.level));
          if(weight<best){best=weight;start=z*6;}
        }
      }
      const village=this.plots.slice(start,start+6);
      const free=village.indexOf(null),site=free<0?-1:start+free;
      if(site>=0) {
        const actors=[0,1].filter(i=>i?c?.enabled!==false:!g.sleeping);
        if(!actors.length)return;
        const need=kind=>actors.reduce((sum,i)=>{
          const personal=this.priorities(i).find(x=>x.kind===kind).score;
          return sum+personal+this.priorityVote(i,kind)+(kind==='garden'?this.hunger(i,g):kind==='home'?1-(i?c?.energy??1:g.energy):0);
        },0);
        const kinds=['home','garden','mill','tower'];
        const missing=kinds.filter(k=>!village.some(p=>p?.kind===k));
        const choices=missing.length?missing:kinds;
        const kind=choices.reduce((a,b)=>need(b)>need(a)?b:a);
        this.plan(site,kind);
      } else {
        const min=Math.min(...village.map(p=>p.level));
        const candidates=village.map((p,i)=>start+i).filter(i=>this.plots[i].level===min);
        const voters=[0,1].filter(i=>(i?c?.enabled!==false:!g.sleeping)&&this.experience.recent[i].length);
        const ranks=voters.map(i=>this.priorities(i));
        const score=site=>{
          const kind=this.plots[site].kind;
          const novelty=!this.built(kind)&&voters.some(i=>this.blueprintSource(kind,i)) ? .25 : 0;
          return ranks.reduce((sum,list,j)=>sum+list.find(x=>x.kind===kind).score+this.priorityVote(voters[j],kind),novelty);
        };
        const i=candidates.reduce((best,j)=>score(j)>score(best)?j:best);
        const kind=this.plots[i].kind;
        this.plan(i,kind);
        if(candidates.length>1 && score(i)>0 && candidates.some(j=>score(j)<score(i))){
          const label=voters.some(id=>this.priorityVote(id,kind))?'objectif sur trois jours':ranks[0].find(x=>x.kind===kind).label;
          this.experience.reason='À niveau égal, '+(voters.length===2?'nos deux bilans':('le bilan de '+(voters[0]?c?.name||'Nova':g.name)))+
            (voters.length===2?' donnent':' donne')+' la priorité au bâtiment « '+this.recipes[kind][0]+' » · '+label+'.';
        }
      }
    }
    toJSON() {
      // Ne pas alourdir les anciennes sauvegardes avant la première visite.
      const saved={...this};
      const rail=this.rail;
      if(rail.auto&&!rail.end&&!rail.build&&!rail.iron&&!rail.cargo&&!rail.mines.some(Boolean)&&
        !rail.stock.some(Boolean)&&!rail.bags.some(Boolean)&&rail.dest.every(d=>d===null))delete saved.rail;
      if(!this.mail.length)delete saved.mail;
      saved.settled=[];
      for(let i=6;i<worldPlots;i++)if(this.plots[i]&&!this.archivedAt(i))saved.settled.push(i);
      if(!this.reserve.some(Boolean))delete saved.reserve;
      if(!this.showLegacy)delete saved.showLegacy;
      if(!this.explored.some(Boolean))delete saved.explored;
      if(!this.zones.some(Boolean))delete saved.zones;
      if(!this.plots.some(Boolean))delete saved.plots;
      if(!this.experience.recent.some(h=>h.length) && !this.experience.pending.some(r=>r[0]) && !this.experience.reason)delete saved.experience;
      if(!this.planning.done && !this.planning.active && !this.planning.changes)delete saved.planning;
      if(this.awayEnabled)delete saved.awayEnabled;
      if(!this.awaySince)delete saved.awaySince;
      if(!this.pastPlans.some(a=>a.length))delete saved.pastPlans;
      if(this.laying)delete saved.laying;
      if(this.guardiansEnabled)delete saved.guardiansEnabled;
      if(this.civilization.enabled&&this.civilization.lastDay===-1&&!this.civilization.regions.some(r=>r.wood||r.gems||r.food))delete saved.civilization;
      if(this.urban.enabled&&this.urban.lastDay===-1&&!this.urban.roads.length&&!this.urban.regions.some(r=>r.wood||r.gems||r.built||r.upgrades||r.sent||r.received))delete saved.urban;
      if(this.education.enabled&&!this.education.regions.some(r=>r.sessions||r.archive.length||r.studies.length||r.bonds.some(row=>row.some(Boolean))))delete saved.education;
      if(!this.nests.some(n=>n.length))delete saved.nests;
      if(this.ecosystem.lastDay===-1)delete saved.ecosystem;
      if(!this.turn)delete saved.biomes;
      if(!this.winterStock)delete saved.winterStock;
      if(!this.seasonMemory.some(m=>m.stored||m.used||m.cells.some(r=>r.n)))delete saved.seasonMemory;
      if(!this.turn)delete saved.strategies;
      if(!this.language.words.length)delete saved.language;
      if(!this.turn)delete saved.minds;
      if(!this.profiles.some(p=>p.steps||p.events.length))delete saved.profiles;
      if(!this.library.length) delete saved.library;
      if(!this.archives.some(list=>list.length))delete saved.archives;
      if(!this.designs.some(Boolean))delete saved.designs;
      for(const field of ['observed','research','tech','nextStudy','visits']) {
        if(this[field].every(v=>v===0)) delete saved[field];
      }
      if(this.beds.every(v=>v===null)) delete saved.beds;
      if(this.novaHunger===0.32) delete saved.novaHunger;
      for(const field of ['food','ripe','growth']) if(!this[field]) delete saved[field];
      return saved;
    }
    leaveIslandRunning(now=Date.now()){
      if(!this.awayEnabled || this.awaySince)return false;
      this.terminalUser=null;
      this.awaySince=now;
      return true;
    }
    // Une reprise ne lance ni requêtes réseau ni entrées/sorties multimédia.
    resumeIsland(g,c,now=Date.now(),batch=5760){
      if(!this.awaySince)return {turns:0,left:0};
      const due=this.awayEnabled?clamp(Math.floor((now-this.awaySince)/5000),0,5760):0;
      this.terminalUser=null;
      let turns=0;
      while(turns<due && turns<batch){
        if(!this.step(g,c)){this.awaySince=0;return {turns,left:0};}
        this.choose(g,c);
        turns++;
      }
      const left=due-turns;
      this.awaySince=left?now-left*5000:0;
      return {turns,left};
    }
    get blueprints(){
      return {
        garden:{subjects:['Jardin vertical','Permaculture','Irrigation','Hydroponie'],name:'Jardin suspendu',tech:0,level:1,topic:/irrigation|jardin vertical|hydroponie|permaculture/i,benefit:'Satiété +4 pts'},
        home:{subjects:['Chalet','Maison en bois','Isolation thermique','Architecture bioclimatique'],name:'Refuge à galerie',tech:1,level:1,topic:/isolation thermique|bioclimatique|maison en bois|chalet/i,benefit:'Repos +3 pts par tour'},
        mill:{subjects:['Moulin à vent','Forge','Métallurgie','Machine à vapeur'],name:'Atelier à double cheminée',tech:2,level:1,topic:/métallurgie|forge|machine à vapeur|moulin à vent/i,benefit:'Collecte +1'},
        tower:{subjects:['Astronomie','Observatoire astronomique','Planétarium','Radioastronomie'],name:'Planétarium',tech:2,level:2,topic:/astronomie|observatoire astronomique|planétarium/i,benefit:'Étude +1 pt'}
      };
    }
    indexArchitecture(record,who,importing=false){
      if(![0,1].includes(who)||typeof record?.title!=='string'||typeof record.url!=='string'||
         record.url.length>2048||!validatePublicUrl(record.url).ok)return;
      const title=record.title.trim().slice(0,120);
      const list=this.archives[who];
      for(const [kind,plan] of Object.entries(this.blueprints)){
        if(!plan.topic.test(title))continue;
        const found=list.findIndex(r=>r.kind===kind && r.url===record.url);
        if(found>=0){
          if(importing)continue;
          list.splice(found,1);
        }
        const related=list.filter(r=>r.kind===kind);
        if(related.length>=4){
          if(importing)continue;
          list.splice(list.indexOf(related.at(-1)),1);
        }
        const answer=typeof record.answer==='string'?record.answer.slice(0,320):'';
        const item={kind,title,url:record.url,answer};
        if(importing)list.push(item);else list.unshift(item);
      }
    }
    creativeDesign(kind,site,design){
      const {who,architecture,style}=design;
      const reading=this.archives[who].find(a=>a.kind===kind);
      const text=architecture+' '+(reading?.answer||'');
      // La structure dépend des techniques lues et des stocks après paiement.
      const frame=/bois|chalet|charpente/i.test(text)?0:/verre|solaire|astronomie/i.test(text)?1:
        /vertical|métal|forge|hydroponie/i.test(text)?2:this.wood>2*this.gems?0:this.gems>2*this.wood?1:style;
      const units=2+(site+Math.floor(site/6)+who+style+frame)%4;
      const protection=this.protectionFor(who,site);
      return {...design,creation:{frame,units,start:this.turn,uses:0,output:0,...(protection?{protection}:{})}};
    }
    creationInfo(kind,site,design,end=this.turn){
      const {frame,units,start,uses,output}=design.creation;
      const [type,module,metric]={
        garden:['Pont-jardin','travées','portions récoltées'],
        home:['Immeuble','étages','points d’énergie récupérés'],
        mill:['Monument-atelier','piliers','unités de collecte partagées'],
        tower:['Laboratoire','étages','points de recherche']
      }[kind];
      const technique=['Ossature bois et vitrages de cristal','Façade de cristal et poutres en bois','Treillis bois-cristal'][frame];
      const name=type+' '+['Sylve','Aurore','Prisme'][frame]+' · T'+(site+1);
      const age=end-start;
      const rate=age>=10?(100*output/age).toFixed(1)+' par 100 tours':'Évaluation en cours';
      const feature={insulation:' · Isolation renforcée',shade:' · Brise-soleil'}[design.creation.protection]||'';
      return {name,details:units+' '+module+' · '+technique+feature,
        result:uses+' usages · '+output+' '+metric+' · '+rate};
    }
    buildingName(site){
      const p=this.plots[site],d=this.designs[site];
      if(!p)return '';
      return d?.creation?this.creationInfo(p.kind,site,d).name:d?.architecture?this.blueprints[p.kind].name:this.recipes[p.kind][0];
    }
    portfolio(who){
      const active=this.designs.flatMap((design,site)=>design?.creation && design.who===who?
        [{...this.plots[site],site,design}]:[]);
      return active.concat(this.pastPlans[who]).sort((a,b)=>b.design.creation.start-a.design.creation.start)
        .map(r=>({...this.creationInfo(r.kind,r.site,r.design,r.end),site:r.site,level:r.level,
          source:r.design.architecture,archived:r.end!==undefined}));
    }
    recordUse(site,gain){
      const a=this.designs[site]?.creation;
      if(a){a.uses++;a.output=Math.min(Number.MAX_SAFE_INTEGER,a.output+gain);}
    }
    architectureFiles(who){
      return Object.entries(this.blueprints).map(([kind,plan])=>{
        const [building,wood,gems]=this.recipes[kind];
        const sites=[];
        for(let j=0;j<this.plots.length;j++){
          const plot=this.plots[j],d=this.designs[j];
          if(plot?.kind===kind && d?.architecture)
            sites.push({site:j+1,level:plot.level,author:d.who,source:d.architecture});
        }
        return {kind,building,wood,gems,name:plan.name,subjects:plan.subjects,benefit:plan.benefit,
          requirement:this.findings[plan.tech]+' niv. '+plan.level,current:this.tech[plan.tech],
          source:this.blueprintSource(kind,who),sites,articles:this.archives[who].filter(r=>r.kind===kind)};
      });
    }
    blueprintSource(kind,who){
      const plan=this.blueprints[kind];
      const article=this.archives[who].find(r=>r.kind===kind)||this.library.find(r=>r.who===who && plan.topic.test(r.title));
      if(article)return 'Lecture « '+article.title+' »';
      return this.tech[plan.tech]>=plan.level?this.findings[plan.tech]+' niv. '+this.tech[plan.tech]:'';
    }
    built(kind){
      return this.designs.some((d,i)=>d?.architecture && this.plots[i]?.kind===kind);
    }
    get styles(){return ['Végétal','Chalet','Solaire'];}
    inspiration(title){
      const t=String(title).toLowerCase();
      return /jardin|végét|agricult|irrigation|permacult|botani|horticult/.test(t)?0:
        /chalet|bois|sylvicult|charpente|isolation|maison/.test(t)?1:
        /solaire|photovolta|astronomi|robotique|électricité|éolien/.test(t)?2:-1;
    }
    designFor(kind,who){
      const scores=[0,0,0];
      scores[who?0:1]=.15;
      scores[{home:1,garden:0,mill:1,tower:2}[kind]]+=.25;
      const recent=this.minds[who].memory.slice(-48);
      const sums=[0,0,0],counts=[0,0,0];
      for(const m of recent){
        const k={eat:0,harvest:0,sleep:1,gather:1,study:2,computer:2}[m.action];
        if(k!==undefined){sums[k]+=m.reward;counts[k]++;}
      }
      // Comparer les bénéfices moyens, sans favoriser les tâches fréquentes.
      for(let k=0;k<3;k++)scores[k]+=.55*sums[k]/(counts[k]+1);
      for(const d of this.designs)if(d)scores[d.style]-=.085;
      const book=this.library.find(r=>r.who===who && this.inspiration(r.title)>=0);
      if(book)scores[this.inspiration(book.title)]+=.55;
      const style=scores.indexOf(Math.max(...scores));
      const source=book && this.inspiration(book.title)===style?book.title:'';
      const architecture=this.blueprintSource(kind,who);
      return {style,who,source,...(architecture?{architecture}:{})};
    }
    researchPlan(who){
      const topics=Object.fromEntries(Object.entries(this.blueprints).map(([kind,p])=>[kind,p.subjects]));
      const seen=new Set(this.library.flatMap(r=>[r.title.toLowerCase(),r.question.toLowerCase()]));
      for(const r of this.archives[who])seen.add(r.title.toLowerCase());
      const kind=this.project?.kind;
      const needs=this.food<2?'garden':this.observed[1]>this.observed[2]?'home':'mill';
      const last=this.library.find(r=>r.who===who);
      const trail=Array.isArray(last?.next)?last.next.filter(t=>typeof t==='string' && /^[a-zà-ÿ][a-zà-ÿ '’-]{2,64}$/i.test(t)):[];
      const profile=this.profiles[who];
      const questions=['Géographie','Nutrition','Sommeil','Pollinisation','Méthode scientifique','Sylviculture','Architecture','Informatique'];
      const gaps=questions.map((t,k)=>({t,score:profile.errors[k]+1/(1+profile.samples[k])+(islandActions[k]===profile.goal?1:0)}))
        .sort((a,b)=>b.score-a.score).map(x=>x.t);
      const groups=[[topics[kind]||[],kind?'Chantier · '+this.recipes[kind][0]:''],
        [topics[needs],'Besoins du village'],[trail,'Suite de la dernière lecture'],
        [Object.values(topics).flat(),'Architecture'],[[this.computerTopic()],'Découverte']];
      if(kind && this.blueprintSource(kind,who))groups.push(groups.shift());
      if(this.library.length%3===2)groups.unshift(groups.splice(2,1)[0]);
      if(profile.steps && this.library.length%2===0)groups.unshift([gaps,'Question personnelle']);
      for(const [list,reason] of groups){
        const available=list.filter(t=>t&&!seen.has(t.toLowerCase())&&!this.skipped.has(t));
        const topic=reason==='Question personnelle'?available[0]:available[who]||available[0];
        if(topic)return {topic,reason};
      }
      const topic=this.computerTopic();
      return {topic,reason:'Découverte'};
    }
    computerTopic() {
      const topics=[
        ['Irrigation','Agriculture','Photosynthèse','Permaculture','Pollinisation','Germination'],
        ['Isolation thermique','Sommeil','Architecture bioclimatique','Habitat','Énergie solaire','Cycle circadien'],
        ['Outil','Sylviculture','Cristal','Astronomie','Robotique','Informatique']
      ];
      const k=[0,1,2].sort((a,b)=>(this.observed[b]+1)/(this.tech[b]+1)-(this.observed[a]+1)/(this.tech[a]+1))[0];
      const seen=new Set(this.library.flatMap(r=>[r.title.toLowerCase(),r.question.toLowerCase()]));
      const trail=this.library.slice(0,20).flatMap(r=>Array.isArray(r.next)?r.next:[])
        .find(t=>typeof t==='string' && /^[a-zà-ÿ][a-zà-ÿ '’-]{2,64}$/i.test(t) && !seen.has(t.toLowerCase()));
      if(trail && this.library.length%2) return trail;
      const next=topics[k].find(t=>!seen.has(t.toLowerCase())) ||
        topics.flat().find(t=>!seen.has(t.toLowerCase()));
      return next || trail || '';
    }
    recallOnline(query) {
      const tokens=s=>SequenceLearner.tokenize(s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase());
      const keys=tokens(query).filter(t=>t.length>=2);
      return this.library.find(r=>{
        const words=new Set(tokens(r.title+' '+r.question+' '+r.answer));
        return keys.every(k=>words.has(k));
      });
    }
    architectureSubject(query){
      const norm=t=>t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
      const q=' '+norm(query)+' ';
      return Object.values(this.blueprints).flatMap(p=>p.subjects)
        .sort((a,b)=>b.length-a.length).find(t=>q.includes(' '+norm(t)+' '));
    }
    async readArchitecture(portal,subject,who,guard,opts={}){
      const hosts=['chroniques-architecture.com','archicree.com'];
      if(who===1)hosts.reverse();
      const norm=t=>t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
      const plain=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&#(\d{1,6});/g,(_,n)=>String.fromCodePoint(+n))
        .replace(/&(?:nbsp|hellip);/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
      const terms=norm(subject).split(' ').filter(t=>t.length>2);
      const relevant=t=>{
        const words=norm(t).split(' ');
        return terms.every(k=>words.some(w=>w===k||w===k+'s'||w===k+'es'));
      };
      for(const host of hosts){
        guard();
        const origin='https://'+host;
        const allowed=u=>{try{return new URL(u).origin===origin && validatePublicUrl(u).ok}catch{return false}};
        const url=origin+'/wp-json/wp/v2/posts?per_page=3&_fields=link,title,excerpt,content&search='+encodeURIComponent(subject);
        try{
          const native=portal._getNative?.();
          let rows;
          if(native?.fetchPublicPage){
            const response=await native.fetchPublicPage({url});
            if(!response?.ok||!allowed(response.finalUrl||url))continue;
            rows=JSON.parse(response.body);
          }else rows=await portal._fetchJson(url);
          guard();
          if(!Array.isArray(rows))continue;
          for(const row of rows.slice(0,3)){
            if(!allowed(row?.link)||opts.auto && this.archives[who].some(a=>a.url===row.link))continue;
            const title=plain(row.title?.rendered);
            const paragraphs=[row.excerpt?.rendered,...String(row.content?.rendered||'').split(/<\/p>/i)]
              .map(plain).filter(t=>t.length>=28 && !/contenu protégé|mot de passe|réservé aux abonnés/i.test(t));
            const text=paragraphs.find(relevant)||(relevant(title)?paragraphs[0]:'');
            if(!title||!text)continue;
            return {url:row.link,title:subject+' · '+title,text};
          }
        }catch(e){guard()}
      }
      return null;
    }
    async consult(engine, input, who, opts={}) {
      const live=()=>engine.island===this && !opts.signal?.aborted && (!opts.live||opts.live());
      const guard=()=>{ if(!live()) throw abortError(); };
      guard();
      const raw=String(input||'').trim();
      const direct=/^https?:\/\//i.test(raw);
      const optsNet={signal:opts.signal,timeoutMs:10000};
      let page,extra=null;
      const subject=!direct && opts.architecture && this.architectureSubject(raw);
      if(subject){
        page=await this.readArchitecture(engine.portal,subject,who,guard,opts);
        guard();
        if(!page && opts.specialistsOnly)throw new Error('Aucun extrait pertinent accessible dans les deux revues.');
      }
      if(direct) {
        const v=validatePublicUrl(raw);
        if(!v.ok) throw new Error(v.reason);
        page=await engine.portal._fetchOpenUrl(v.url);
      } else if(!page) {
        const query=raw.replace(/[?!"«»]/g,' ').replace(/^(?:qu.est.ce que|comment fonctionne|comment|pourquoi|quel(?:le)? est|que sais.tu sur)\s+/i,'')
          .replace(/^(?:le |la |les |l['’])/i,'').trim().slice(0,140);
        if(!query) throw new Error('Choisissez un sujet.');
        const titles=await engine.web.searchWikipedia(query,{...optsNet,limit:3,lang:'fr'});
        guard();
        const candidates=[...new Set([...titles,query])].slice(0,3);
        let failure;
        for(const title of candidates){
          guard();
          try{
            const candidate=await engine.web.fetchWikipediaArticle(title,{...optsNet,lang:'fr',maxChars:2200,maxLinks:15});
            guard();
            if(!candidate || candidate.poorContent || !validatePublicUrl(candidate.url).ok ||
               !extractConciseFactSentence(candidate))continue;
            if(opts.auto && this.library.some(r=>r.url===candidate.url))continue;
            page=candidate;
            break;
          }catch(err){guard();failure=err;}
        }
        if(!page)throw failure||new Error('Aucun nouvel extrait lisible. Essayez un sujet voisin.');
        guard();
        // Une référence publique complémentaire, si le site autorise la lecture.
        if(opts.external) {
          try {
            const data=await engine.web._wikiApi('fr',{action:'query',prop:'extlinks',titles:page.title,ellimit:'12'},optsNet);
            guard();
            const links=data.query?.pages?.[0]?.extlinks||[];
            const candidate=links.map(x=>x.url||x['*']).find(u=>typeof u==='string'&&/^https:\/\//i.test(u)&&
              validatePublicUrl(u).ok && !/[?#]|\.pdf$|\/(?:login|signup|download)\b/i.test(u));
            if(candidate) {
              const ref=await engine.portal._fetchOpenUrl(candidate);
              const phrase=extractConciseFactSentence(ref);
              if(!ref.poorContent && phrase && validatePublicUrl(ref.url).ok &&
                 SequenceLearner.tokenize(page.title).some(t=>t.length>3&&phrase.toLowerCase().includes(t)))
                extra={url:ref.url,answer:phrase};
            }
          } catch(e) { guard(); }
        }
      }
      guard();
      if(!page || page.poorContent || !validatePublicUrl(page.url).ok) throw new Error('Source indisponible ou trop pauvre.');
      const answer=extractConciseFactSentence(page);
      if(!answer)throw new Error('Aucun extrait lisible.');
      const title=String(page.title||new URL(page.url).hostname).slice(0,120);
      const record={title,question:direct?'Que dit cette page ?':raw.slice(0,160),url:page.url,answer,extra,who,ts:Date.now()};
      if(Array.isArray(page.links))record.next=page.links.filter(t=>typeof t==='string' && /^[a-zà-ÿ][a-zà-ÿ '’-]{2,64}$/i.test(t)).slice(0,6);
      const comp=engine.companion;
      const text=title+'. '+answer;
      const learners=[engine.sequence];
      if(comp.enabled) learners.push(comp.sequence);
      for(const seq of learners) {
        guard();
        await comp._learnChunked(seq,text);
        if(extra){guard();await comp._learnChunked(seq,extra.answer);}
      }
      guard();
      if(comp.enabled) comp.hasResearch=true;
      this.indexArchitecture(record,who);
      this.library=[record,...this.library.filter(x=>x.url!==record.url)].slice(0,200);
      this.profiles[who===1?1:0].note(this.turn,'Lecture · '+title);
      engine.gremlin.pushWorkingMemory(title,'web',0.85);
      return record;
    }
    get findings() {
      return ['Irrigation','Isolation','Outils'];
    }
    // Le tour de ponte suffit pour retrouver l’âge exact après restauration.
    incubating(z){
      const last=this.nests[z].at(-1);
      return !!last && this.turn-last.laid<36;
    }
    nestStatus(z){
      const nest=this.nests[z];
      if(this.incubating(z))return 'Éclosion dans '+(36-this.turn+nest.at(-1).laid)+' tour(s)';
      if(nest.length>=6)return 'Village peuplé · 6 Grimlis';
      if(!this.laying)return 'Pontes suspendues';
      const plots=this.plots.slice(6*z,6*z+6);
      if(!plots.some(p=>p?.kind==='home'))return 'Refuge nécessaire';
      if(!plots.some(p=>p?.kind==='garden'))return 'Jardin nécessaire';
      if(this.food<4)return 'En attente de 4 provisions';
      return '';
    }
    newGrimliMind(r,z,k,data){
      return new GrimlisMind(this.minds[r.parent],r.laid+z*101+k*17,data);
    }
    schoolSite(z){
      // A shared observatory or refuge is reused: never replace an existing building or archived plot.
      const start=z*6,occupied=this.nests[z].some(r=>this.turn-r.laid>=36);
      if(!occupied)return null;
      for(const kind of ['tower','home'])for(let i=start;i<start+6;i++){
        if(this.plots[i]?.kind===kind&&!this.archivedAt(i))return i;
      }
      return null;
    }
    socialBond(z,a,b){
      return a===b?0:this.education.regions[z].bonds[Math.max(a,b)]?.[Math.min(a,b)]||0;
    }
    recordSocial(z,a,b){
      if(a===b||!this.education.enabled)return;
      const row=this.education.regions[z].bonds[Math.max(a,b)],k=Math.min(a,b);
      row[k]=Math.min(1e9,row[k]+1);
    }
    schoolSession(z){
      const session=this.education.regions[z].archive.at(-1);
      return this.education.enabled&&session?.turn===this.turn&&session.site===this.schoolSite(z)?session:null;
    }
    // Une tradition prend forme après trois études positives menées par au moins deux adultes.
    villageTradition(z){
      const studies=this.education.regions[z].studies;
      const candidates=[0,1,2].map(id=>{
        const good=studies.filter(s=>s.id===id&&s.reward>0);
        return {id,count:good.length,authors:new Set(good.map(s=>s.teacher)).size,last:good.at(-1)?.turn||0};
      }).filter(t=>t.count>=3&&t.authors>=2);
      return candidates.sort((a,b)=>b.count-a.count||b.last-a.last)[0]||null;
    }
    advanceResearch(z,notes){
      if(!this.education.enabled||this.turn%36!==16)return;
      const studies=this.education.regions[z].studies;
      if(studies.at(-1)?.turn===this.turn)return;
      const site=this.schoolSite(z);
      if(site===null||this.plots[site].kind!=='tower')return;
      // Comparer les activités de la journée, sans réutiliser un souvenir d’une étude antérieure.
      const candidates=[];
      this.nests[z].forEach(({mind:m,laid},k)=>{
        if(!m||m.growth(this.turn-laid-36)<72||m.energy<.30||m.social.work?.turn===this.turn)return;
        const episode=m.learning.episodes.filter(a=>a.turn>=this.turn-16&&a.turn<this.turn&&a.id<3)
          .sort((a,b)=>b.reward-a.reward||b.turn-a.turn)[0];
        if(episode)candidates.push({k,episode,prior:studies.filter(a=>a.teacher===k).length});
      });
      const author=candidates.sort((a,b)=>a.prior-b.prior||b.episode.reward-a.episode.reward||a.k-b.k)[0];
      if(!author)return;
      const {k,episode}=author,previous=this.villageTradition(z);
      studies.push({turn:this.turn,site,teacher:k,sourceTurn:episode.turn,
        context:episode.context,id:episode.id,reward:episode.reward});
      if(studies.length>24)studies.shift();
      const tradition=this.villageTradition(z);
      if(tradition&&tradition.id!==previous?.id)notes.push(worldRegions[z]+' · Nouvelle tradition · '+guardianActivities[tradition.id+1]);
    }
    schoolReport(z){
      const r=this.education.regions[z],site=this.schoolSite(z),last=r.archive.at(-1);
      const residents=this.nests[z].map((_,k)=>this.grimli(z,k));
      const bonds=[],lessons=r.pupils.reduce((a,b)=>a+b,0);
      for(let a=1;a<residents.length;a++)for(let b=0;b<a;b++){
        const count=this.socialBond(z,a,b);
        if(count&&residents[a].age>=0&&residents[b].age>=0){
          const relation=residents[a].parent===residents[b].parent?'même parent':count>=12?'amis':'voisins';
          bonds.push({a,b,count,relation});
        }
      }
      bonds.sort((a,b)=>b.count-a.count||a.a-b.a||a.b-b.b);
      const tradition=this.villageTradition(z),tower=site!==null&&this.plots[site].kind==='tower';
      const stage=type=>residents.some(a=>a.stage===type);
      const status=!this.education.enabled?'Éducation et suivi des liens en pause':
        !stage('Adulte')&&!stage('Petit')?'En attente d’une première éclosion':
        site===null?'Un refuge ou un observatoire est nécessaire':
        !stage('Adulte')?'Les petits attendent un adulte':
        !stage('Petit')?'Le village compte uniquement des adultes':
        this.schoolSession(z)?'Cours en cours':'Cours au tour 12 si les participants ont assez d’énergie';
      return {site,sessions:r.sessions,lessons,archive:r.archive.length,bonds,tradition,
        text:[worldRegions[z]+(site===null?'':' · '+(tower?'Observatoire':'Refuge')+' · terrain '+(site+1)),status,
          r.sessions+' cours · '+lessons+' participation'+(lessons>1?'s':''),
          last?'Dernier cours · '+residents[last.teacher].name+' → '+last.pupils.map(k=>residents[k].name).join(', ')+' · '+grimliActions[last.id]:'',
          tower?'Centre de recherche · '+r.studies.length+'/24 études conservées':'La recherche nécessite un observatoire.',
          tradition?'Tradition · '+guardianActivities[tradition.id+1]+' · '+tradition.count+' études positives par '+tradition.authors+' adultes':'',
          bonds.length?'Liens les plus actifs\n'+bonds.slice(0,3).map(({a,b,count,relation})=>residents[a].name+' ↔ '+residents[b].name+' · '+relation+' · '+count+' échange'+(count>1?'s':'')).join('\n'):'Aucun échange enregistré'].filter(Boolean).join('\n')};
    }
    schoolLog(z){
      const {archive,studies}=this.education.regions[z],name=k=>this.grimli(z,k).name;
      return [...archive,...studies].sort((a,b)=>b.turn-a.turn).map(a=>{
        const context=[a.context&1?'fatigué':'en forme',a.context&2?'temps favorable':'temps difficile',a.context&4?'en groupe':'seul'];
        return 'Jour '+(Math.floor(a.turn/36)+1)+' · '+(a.pupils?'Cours':'Étude')+' · '+name(a.teacher)+
          (a.pupils?' → '+a.pupils.map(name).join(', '):'')+'\n'+grimliActions[a.id]+' · '+context.join(', ')+
          '\nBilan '+a.reward.toFixed(2).replace('.',',')+' · expérience du tour '+a.sourceTurn;
      }).join('\n\n')||'Aucun cours ni étude pour le moment.';
    }
    advanceEducation(z,notes){
      const r=this.education.regions[z],day=Math.floor(this.turn/36);
      if(!this.education.enabled||this.turn%36!==12||r.day>=day)return;
      r.day=day;
      const site=this.schoolSite(z);if(site===null)return;
      const residents=this.nests[z].map((a,k)=>({k,m:a.mind,age:a.mind?.growth(this.turn-a.laid-36)??-1}));
      const pupils=residents.filter(a=>a.age>=0&&a.age<72&&a.m.energy>=.35&&a.m.learning.lastLesson<this.turn)
        .sort((a,b)=>r.pupils[a.k]-r.pupils[b.k]||a.k-b.k).slice(0,2);
      if(!pupils.length)return;
      const teachers=residents.filter(a=>a.age>=72&&a.m.social.work?.turn!==this.turn&&a.m.energy>=.48&&a.m.learning.lived>=6)
        .sort((a,b)=>r.teachers[a.k]-r.teachers[b.k]||b.m.energy-a.m.energy||a.k-b.k);
      for(const teacher of teachers){
        const previous=r.archive.filter(a=>a.teacher===teacher.k).at(-1)?.sourceTurn??-1;
        const episode=teacher.m.learning.episodes.slice().reverse().find(a=>a.turn>previous&&a.turn<this.turn);
        if(!episode)continue;
        const session={turn:this.turn,site,teacher:teacher.k,pupils:[],sourceTurn:episode.turn,context:episode.context,id:episode.id,reward:episode.reward};
        for(const pupil of pupils){
          pupil.m.observeMentor(this.turn,{mentor:true,context:episode.context,action:episode.id,reward:episode.reward});
          if(pupil.m.learning.lastLesson!==this.turn)continue;
          pupil.m.energy=clamp(pupil.m.energy-.025,0,1);
          r.pupils[pupil.k]=Math.min(1e9,r.pupils[pupil.k]+1);
          this.recordSocial(z,teacher.k,pupil.k);session.pupils.push(pupil.k);
        }
        if(!session.pupils.length)continue;
        teacher.m.energy=clamp(teacher.m.energy-.08,0,1);
        r.teachers[teacher.k]=Math.min(1e9,r.teachers[teacher.k]+1);r.sessions=Math.min(1e9,r.sessions+1);
        r.archive.push(session);if(r.archive.length>24)r.archive.shift();
        notes.push('École · '+worldRegions[z]+' · '+this.grimli(z,teacher.k).name+' accompagne '+session.pupils.length+' petit'+(session.pupils.length===1?'':'s'));
        break;
      }
    }
    grimli(z,k){
      const {parent,laid}=this.nests[z][k],age=this.turn-laid-36;
      const name=['Lu','Mi','Ki','No','Zi','Ti','Fa','Ro','Sa','Ve','El','Mo','Yu','Da','Te','Or'][z]+['mi','ka','lo','na','ri','zo'][k];
      const mind=this.nests[z][k].mind,growth=mind?.growth(age)??age;
      const stage=age<0?'Œuf':growth<72?'Petit':'Adulte';
      const night=this.turn%36>=24;
      const decision=this.nests[z][k].mind?.history.at(-1);
      const action=age<0?'Incubation':night?'Dort':decision?grimliActions[decision.id]:'Observe';
      const social=this.nests[z][k].mind?.social;
      const trade=growth<72?'Apprenti':grimliTrades[social?.trade]||'En orientation';
      const helping=social?.work?.turn===this.turn;
      const session=this.schoolSession(z),educating=session?.teacher===k,studying=!!session?.pupils.includes(k);
      return {name,parent,age,growth,stage,trade,helping,educating,studying,action:helping?'Aide au chantier':educating?'Enseigne':studying?'À l’école':action};
    }
    grimliPose(z,k,t){
      const resident=this.grimli(z,k),egg=resident.age<0,small=resident.stage!=='Adulte';
      const sleeping=resident.action==='Dort'||resident.action==='Se repose';
      const moving=!egg&&!sleeping&&resident.action!=='Observe';
      const phase=t*(resident.action==='Joue'?1.35:small ? .94:.45)+k*1.73;
      const x=[129,205,267,340,404,473][k]+(moving?Math.sin(phase)*(small?12:24):0);
      const y=246+(k%2?21:-13)+(moving?Math.cos(phase*1.8)*10:0);
      if(resident.helping){
        const [u,v]=landmark(this.nests[z][k].mind.social.work.site);
        return {...resident,x:u+36,y:v+30,egg,small,sleeping,moving};
      }
      if(resident.educating||resident.studying){
        const lesson=this.schoolSession(z),[u,v]=landmark(lesson.site);
        const offset=resident.educating?-32:8+lesson.pupils.indexOf(k)*32;
        return {...resident,x:u+offset,y:v+49,egg,small,sleeping:false,moving:false};
      }
      return {...resident,x,y,egg,small,sleeping,moving};
    }
    guardian(z){
      const nest=this.nests[z]||[],children=nest.map((r,k)=>({k,age:this.turn-r.laid-36,mind:r.mind})).filter(a=>a.age>=0&&(a.mind?.growth(a.age)??a.age)<72);
      const visits=nest.reduce((n,r)=>n+(r.mind?.guardian.visits||0),0),lessons=nest.reduce((n,r)=>n+(r.mind?.guardian.lessons||0),0);
      const target=children.slice().sort((a,b)=>(a.mind?.guardian.last||0)-(b.mind?.guardian.last||0)||a.k-b.k).at(0);
      return {name:guardianNames[z],active:this.guardiansEnabled&&children.length>0,children:children.length,visits,lessons,target:target?.k??null};
    }
    guardianPose(z,t){
      const angel=this.guardian(z);if(!angel.active)return null;
      const child=this.grimliPose(z,angel.target,t);
      return {...angel,x:child.x+26+3*Math.sin(t*1.6),y:child.y-22+3*Math.sin(t*2)};
    }
    population(){
      const eggs=this.nests.reduce((n,_,z)=>n+Number(this.incubating(z)),0);
      const total=this.nests.reduce((n,rows)=>n+rows.length,0);
      return {eggs,residents:total-eggs};
    }
    helpBuild(site,wood,gems,notes){
      const z=Math.floor(site/6);
      if(this.turn%36>=24||this.archivedAt(site))return;
      const nest=this.nests[z];
      // Un volontaire local, choisi parmi les adultes disponibles au tour précédent.
      const volunteers=nest.map((r,k)=>({r,k,s:r.mind?.social})).filter(({r,s})=>{
        const last=r.mind?.history.at(-1);
        return (r.mind?.growth(this.turn-r.laid-36)??-1)>=72 && s && s.trade!==null && r.mind.energy>=.4 &&
          last?.turn===this.turn-1 && last.id!==3;
      });
      volunteers.sort((a,b)=>(a.s.wood+a.s.gems)-(b.s.wood+b.s.gems)||b.r.mind.energy-a.r.mind.energy);
      if(!volunteers.length)return;
      const {r,k,s}=volunteers[0];
      const material=s.trade===0?'wood':s.trade===1?'gems':wood>=gems?'wood':'gems';
      if((material==='wood'?wood:gems)<1)return;
      this[material]++;
      s[material]++;
      s.work={site,turn:this.turn,material};
      r.mind.energy=clamp(r.mind.energy-.12,0,1);
      notes.push(this.grimli(z,k).name+' · terrain '+(site+1)+' · économie de 1 '+(material==='wood'?'bois':'cristal'));
    }
    society(z){
      const nest=this.nests[z];
      const summary={trades:[0,0,0],lessons:0,signals:0,wood:0,gems:0};
      nest.forEach(r=>{
        const s=r.mind?.social;
        if(!s || this.turn-r.laid<36)return;
        if(s.trade!==null)summary.trades[s.trade]++;
        for(const key of ['lessons','signals','wood','gems'])summary[key]+=s[key];
      });
      return summary;
    }
    civilizationRegion(z){
      if(!Number.isInteger(z)||z<0||z>=worldZones)return null;
      const residents=this.nests[z].map((_,k)=>this.grimli(z,k));
      const buildings=this.plots.slice(z*6,z*6+6).filter((p,k)=>p&&!this.archivedAt(z*6+k));
      return {...this.civilization.regions[z],buildings:buildings.length,
        adult:residents.filter(r=>r.stage==='Adulte').length,young:residents.filter(r=>r.stage==='Petit').length,eggs:residents.filter(r=>r.stage==='Œuf').length};
    }
    advanceCivilization(notes){
      const civ=this.civilization,day=Math.floor(this.turn/36);
      if(!civ.enabled||this.turn%36!==18||civ.lastDay>=day)return;
      civ.lastDay=day;
      const daily={wood:0,gems:0,food:0};
      const supplied=Array.from({length:worldZones},()=>({wood:0,gems:0}));
      for(let z=0;z<worldZones;z++){
        const buildings=this.plots.slice(z*6,z*6+6).filter((p,k)=>p&&!this.archivedAt(z*6+k));
        const mill=buildings.some(p=>p.kind==='mill'),garden=buildings.some(p=>p.kind==='garden');
        if(!mill&&!garden)continue;
        const workers=this.nests[z].filter(r=>{
          const m=r.mind,last=m?.history.at(-1);
          return m&&m.growth(this.turn-r.laid-36)>=72&&m.energy>=.4&&last?.turn===this.turn&&last.id!==3;
        }).sort((a,b)=>b.mind.energy-a.mind.energy);
        for(let trade=0;trade<3;trade++){
          const r=workers.find(r=>r.mind.social.trade===trade);if(!r)continue;
          const material=['wood','gems','food'][trade];
          if(trade<2&&(!mill||this[material]>=Number.MAX_SAFE_INTEGER))continue;
          if(trade===2&&(!garden||this.food>=12||this.ripe<1))continue;
          if(trade===2)this.ripe--;
          this[material]++;daily[material]++;
          if(trade<2)supplied[z][material]++;
          civ.regions[z][material]=Math.min(1e9,civ.regions[z][material]+1);
          r.mind.energy=clamp(r.mind.energy-.08,0,1);
        }
      }
      if(daily.wood||daily.gems||daily.food)notes.push('Villages · production : +'+daily.wood+' bois, +'+daily.gems+' cristal, +'+daily.food+' provisions');
      return supplied;
    }
    civicRoads(){return this.urban.roads.map(k=>[Math.floor(k/worldZones),k%worldZones]);}
    civicRegion(z){
      const r=this.urban.regions[z],base=this.civilizationRegion(z);
      const links=this.civicRoads().flatMap(([a,b])=>a===z?[b]:b===z?[a]:[]);
      return {...r,links,stage:base.buildings>=5&&base.adult>=3?'Bourg':base.buildings>=3&&base.adult>=1?'Village':base.adult+base.young?'Hameau':base.buildings?'Avant-poste':'Terre sauvage'};
    }
    civicWorkers(z){
      return this.nests[z].map((r,k)=>({r,k})).filter(({r})=>{
        const m=r.mind,last=m?.history.at(-1);
        return m&&m.growth(this.turn-r.laid-36)>=72&&m.energy>=.42&&last?.turn===this.turn&&last.id!==3;
      }).sort((a,b)=>b.r.mind.energy-a.r.mind.energy||a.k-b.k);
    }
    civicCandidate(z){
      const start=z*6,plots=this.plots.slice(start,start+6);
      const existing=plots.filter((p,k)=>p&&!this.archivedAt(start+k));
      const kinds=['home','garden','mill','tower'];
      const need=kinds.find(kind=>!existing.some(p=>p.kind===kind))||
        (this.nests[z].length>=4&&existing.filter(p=>p.kind==='home').length<2?'home':
          existing.filter(p=>p.kind==='garden').length<2?'garden':null);
      // Do not touch the main companions' active project or an archived plot, even if hidden.
      const free=plots.findIndex((p,k)=>!p&&!this.reserve[start+k-6]&&this.project?.site!==start+k);
      if(free>=0&&need)return {site:start+free,kind:need};
      const options=plots.map((p,k)=>({p,site:start+k})).filter(({p,site})=>p&&p.level<5&&!this.archivedAt(site)&&this.project?.site!==site);
      options.sort((a,b)=>a.p.level-b.p.level||a.site-b.site);
      return options.length?{site:options[0].site,kind:options[0].p.kind}:null;
    }
    civicSpend(z,wood,gems){
      const r=this.urban.regions[z],pending=this.cost;
      const costs={wood,gems},reserve={wood:8+pending[0],gems:4+pending[1]};
      if(Object.keys(costs).some(k=>costs[k]>r[k]+Math.max(0,this[k]-reserve[k])))return false;
      for(const k of Object.keys(costs)){
        const local=Math.min(r[k],costs[k]);r[k]-=local;this[k]-=costs[k]-local;
      }
      return true;
    }
    advanceUrban(notes,supplied=[]){
      const u=this.urban,day=Math.floor(this.turn/36);
      if(!u.enabled||!this.auto||!this.civilization.enabled||this.turn%36!==18||u.lastDay>=day)return;
      u.lastDay=day;
      const workers=Array.from({length:worldZones},(_,z)=>this.civicWorkers(z));
      const order=Array.from({length:worldZones},(_,i)=>(i+day)%worldZones);
      // Allocate only real newly produced materials, never mint a second unit from cumulative counters.
      const pending=this.cost;
      for(const z of order)for(const k of ['wood','gems']){
        const r=u.regions[z],reserve=k==='wood'?8+pending[0]:4+pending[1];
        if(supplied[z]?.[k]===1&&r[k]<12&&this[k]>reserve){this[k]--;r[k]++;}
      }
      // One shipment per participating village/day, carried along completed routes.
      const busy=new Set();
      for(const [a,b] of this.civicRoads()){
        if(busy.has(a)||busy.has(b)||!workers[a].length||!workers[b].length)continue;
        let done=false;
        for(const [from,to] of [[a,b],[b,a]])for(const k of ['wood','gems']){
          if(done)continue;
          const source=u.regions[from],target=u.regions[to];
          if(source[k]<3||target[k]>=2)continue;
          source[k]--;target[k]++;source.sent=Math.min(1e9,source.sent+1);target.received=Math.min(1e9,target.received+1);
          busy.add(a);busy.add(b);done=true;
          notes.push('Commerce · '+worldRegions[from]+' → '+worldRegions[to]+' · 1 '+(k==='wood'?'bois':'cristal'));
        }
      }
      // The council funds one actual plot construction or upgrade per day.
      const candidates=order.map(z=>({z,worker:workers[z].find(({r})=>r.mind.social.trade===2),plan:this.civicCandidate(z)}))
        .filter(a=>a.worker&&a.plan).sort((a,b)=>Number(!!this.plots[a.plan.site])-Number(!!this.plots[b.plan.site]));
      for(const {z,worker,plan} of candidates){
        const {site,kind}=plan,old=this.plots[site],level=(old?.level||0)+1;
        const [,wood,gems]=this.recipes[kind];
        if(!this.civicSpend(z,wood*level,gems*level))continue;
        this.plots[site]={kind,level};
        // Adult construction has no invented architect identity; existing designs are preserved on upgrade.
        if(!old)this.designs[site]=null;
        const row=u.regions[z],key=old?'upgrades':'built';
        row[key]=Math.min(1e9,row[key]+1);
        const name=this.grimli(z,worker.k).name;
        row.last=name+' · '+this.recipes[kind][0]+' niv. '+level+' · terrain '+(site+1);
        worker.r.mind.energy=clamp(worker.r.mind.energy-.15,0,1);
        worker.r.mind.social.work={site,turn:this.turn,material:'wood'};
        notes.push('Construction autonome · '+worldRegions[z]+' · '+row.last);
        break;
      }
      // At most one new liaison per day, when both ends have active inhabited settlements.
      const links=civicLinks.slice(day%civicLinks.length).concat(civicLinks.slice(0,day%civicLinks.length));
      for(const [a,b] of links){
        const key=routeKey(a,b);
        if(u.roads.includes(key)||!workers[a].length||!workers[b].length||
          this.civilizationRegion(a).buildings<2||this.civilizationRegion(b).buildings<2)continue;
        const source=[a,b].find(z=>workers[z].some(({r})=>r.mind.social.trade===2&&r.mind.energy>=.42));
        if(source===undefined||!this.civicSpend(source,4,2))continue;
        const builder=workers[source].find(({r})=>r.mind.social.trade===2&&r.mind.energy>=.42);
        builder.r.mind.energy=clamp(builder.r.mind.energy-.12,0,1);u.roads.push(key);
        notes.push('Route ouverte · '+worldRegions[a]+' ↔ '+worldRegions[b]);
        break;
      }
    }
    advanceNests(jobs,g,c,notes){
      const last=[-36,-36];
      for(let z=0;z<worldZones;z++){
        const nest=this.nests[z];
        if(!nest.length)continue;
        const local=this.climate(z),size=nest.length-Number(this.incubating(z));
        const angel=this.guardian(z);
        if(angel.active){
          const mind=nest[angel.target]?.mind;
          mind?.receiveGuardian(this.turn,local,this.education.enabled?this.villageTradition(z):null);
        }
        // Photographier les signaux avant toute décision, pour éviter un effet d’ordre.
        const prior=nest.map(r=>{
          const mind=r.mind,last=mind?.history.at(-1),episode=mind?.learning.episodes.at(-1);
          if(!last)return null;
          return {...last,context:episode?.turn===last.turn&&episode.id===last.id?episode.context:null,
            mentor:!!mind&&mind.growth(this.turn-r.laid-36)>=72&&mind.learning.lived>=6};
        });
        this.advanceEducation(z,notes);
        this.advanceResearch(z,notes);
        const trades=nest.map(r=>r.mind?.social.trade).filter(Number.isInteger);
        nest.forEach((r,k)=>{
          last[r.parent]=Math.max(last[r.parent],r.laid);
          const age=this.turn-r.laid-36;
          if(!r.mind)r.mind=this.newGrimliMind(r,z,k);
          if(age<0)return;
          const mind=r.mind,p=r.parent,job=jobs[p];
          if(this.turn%36<24 && job.site!==null && this.zones[p]===z && !job.trip){
            const example=this.minds[p].memory.at(-1);
            if(example && example.action===job.action)mind.learnFromParent(job.action,example.reward);
          }
          const growth=mind.growth(age);
          if(growth>=72 && mind.social.trade===null){
            mind.chooseTrade(trades);
            trades.push(mind.social.trade);
          }
          let signal=null;
          if(size>1){
            const from=(k+1+this.turn%(size-1))%size,source=prior[from];
            if(source?.turn===this.turn-1)
              signal={from,action:source.id,turn:this.turn,reward:source.reward,context:source.context,mentor:source.mentor};
          }
          if(signal&&this.turn%36<24)this.recordSocial(z,k,signal.from);
          mind.decide(this.turn,growth,local,size>1,signal);
        });
        if(nest.length && this.turn-nest.at(-1).laid===36)
          notes.push('Éclosion · '+this.grimli(z,nest.length-1).name+' rejoint le secteur '+(z+1));
      }
      if(!this.laying||this.food<4)return;
      for(const i of [this.turn%2,1-this.turn%2]){
        const job=jobs[i],actor=i?c:g,z=this.zones[i];
        if(job.site===null||job.trip||job.journey||this.rail.tickets[i]||
           !['walk','harvest','build','study','gather'].includes(job.action)||
           actor.energy<.48||this.hunger(i,g)>.45||this.turn-last[i]<36||this.nestStatus(z))continue;
        const egg={parent:i,laid:this.turn};
        egg.mind=this.newGrimliMind(egg,z,this.nests[z].length);
        this.nests[z].push(egg);
        notes.push(actor.name+' pond un œuf · secteur '+(z+1)+' · éclosion dans 36 tours');
      }
    }
    observeSeason(i){
      // Une cellule par saison et région, uniquement lors des visites effectives.
      const zone=this.zones[i],season=Math.floor(this.turn/144)%4;
      const cell=this.seasonMemory[i].cells[season*worldZones+zone],c=this.climate(zone);
      if(cell.n>=120)for(const key of ['n','cold','hot','lean'])cell[key]=Math.floor(cell[key]/2);
      cell.n++;
      if(c.temp<=4)cell.cold++;
      if(c.temp>=26 || c.water<25)cell.hot++;
      if(this.food<4)cell.lean++;
    }
    seasonalPlan(i){
      const memory=this.seasonMemory[i],winter=memory.cells.slice(3*worldZones);
      let n=0,cold=0,lean=0;
      for(const r of winter){n+=r.n;cold+=r.cold;lean+=r.lean;}
      // Première année prudente, puis ajustement selon le froid et les pénuries vécus.
      const target=2+Math.round((2*cold+2*lean+4)/(n+2));
      const cycle=this.turn%576;
      const preparing=cycle>=432-36*(target>=5?3:2) && cycle<432;
      return {target,n,cold,lean,preparing,winter:cycle>=432,
        missing:preparing?Math.max(0,target-this.winterStock):0};
    }
    seasonalReport(i){
      const p=this.seasonalPlan(i),m=this.seasonMemory[i];
      const evidence=p.n?'Hiver · '+p.n+' observations, dont '+p.cold+' de froid et '+p.lean+' avec moins de 4 portions.':'Je n’ai pas encore observé d’hiver.';
      const state=p.winter?'Je puise dans la réserve pour les repas.':p.preparing?
        (p.missing?'Je peux encore mettre '+p.missing+' portions de côté.':'Mon objectif est atteint.'):'Je surveille les saisons.';
      return evidence+' '+state+' Objectif personnel · '+p.target+'/6. Réserve commune · '+this.winterStock+'/6. Mes dépôts · '+m.stored+' · Mes repas avec réserve · '+m.used+'.';
    }
    protectionFor(i,site){
      const zone=Math.floor(site/6),local=this.climate(zone);
      const cells=this.seasonMemory[i].cells;
      const frost=cells[3*worldZones+zone],heat=cells[worldZones+zone];
      const cold=(frost.cold+Number(local.temp<=4)*2)/(frost.n+2);
      const hot=(heat.hot+Number(local.temp>=26||local.water<25)*2)/(heat.n+2);
      if(Math.max(cold,hot)<.3)return null;
      return cold>=hot?'insulation':'shade';
    }
    sheltered(site){
      const feature=this.designs[site]?.creation?.protection;
      if(!feature)return false;
      const c=this.climate(Math.floor(site/6));
      return feature==='insulation'?c.temp<=4:c.temp>=26||c.water<25;
    }
    climate(zone,turn=this.turn){
      const day=Math.floor(turn/36),season=Math.floor(day/4)%4,period=Math.floor(turn/12);
      // Un front se déplace entre les régions. Aucun tirage du moteur neuronal.
      const hash=n=>{let x=Math.imul(n+23,0x45d9f3b);x=Math.imul(x^(x>>>16),0x45d9f3b);return (x^(x>>>16))>>>0;};
      const temp=[14,25,11,1][season]+[1,-2,3,-10,0,9,-4,-7,-8,7,4,5,-15,11,2,12][zone]+hash(day*8+zone)%7-3-(turn%36>=24?5:0);
      const wet=hash(period-Math.floor(zone/2))%100 < [44,24,49,36][season]+[0,14,9,4,11,-21,1,6,10,-18,27,20,4,-14,15,-20][zone];
      const weather=wet?(temp<=0?'Neige':'Pluie'):temp>=31?'Canicule':hash(period*8+zone)%4===0?'Vent':'Éclaircies';
      const b=this.biomes[zone];
      const flowers=temp>=8 && temp<31 && b.water>=32 && b.green>=40 && b.snow<12;
      return {...b,season:['Printemps','Été','Automne','Hiver'][season],day:day%4+1,temp,weather,
        icon:{Neige:'❄',Pluie:'☂',Canicule:'☀',Vent:'≋',Éclaircies:'☼'}[weather],
        flowers,pollinators:flowers && !wet && turn%36<24?Math.floor(b.green/12):0};
    }
    natureTarget(z,b){
      const waterZones=[2,4,10,11,14],wet=waterZones.includes(z);
      const vegetation=clamp(b.green-b.snow*.55,0,100);
      return {birds:clamp(Math.round(vegetation*.17+b.water*.05),0,24),
        grazers:clamp(Math.round(vegetation*.14),0,24),
        fish:wet?clamp(Math.round(b.water*.24),0,24):0};
    }
    nature(z){
      const b=this.biomes[z],kind=({2:'Lagon',4:'Rivière',10:'Marais',11:'Lac côtier',14:'Lac'})[z]||'Côte';
      return {...this.ecosystem.regions[z],kind,level:kind==='Côte'?100:b.water,
        frozen:kind!=='Côte'&&b.snow>=25,vegetation:b.green};
    }
    advanceNature(){
      const day=Math.floor(this.turn/36),eco=this.ecosystem;
      if(eco.lastDay>=day)return;
      eco.lastDay=day;
      this.biomes.forEach((b,z)=>{
        const target=this.natureTarget(z,b),r=eco.regions[z];
        // Natural recruitment/migration and habitat losses are limited per simulated day.
        for(const k of Object.keys(target))r[k]+=clamp(target[k]-r[k],-2,1);
      });
    }
    advanceBiomes(){
      if(this.turn%6)return;
      for(let z=0;z<worldZones;z++){
        const b=this.biomes[z],c=this.climate(z);
        const gardens=this.plots.slice(z*6,z*6+6).filter(p=>p?.kind==='garden').length;
        const melt=Math.min(b.snow,Math.max(0,c.temp));
        b.snow=clamp(b.snow-melt+(c.weather==='Neige'?10:0),0,100);
        const rain=c.weather==='Pluie'?14:0;
        const loss=(c.temp<1?1:2+Math.floor(c.temp/7))+Math.floor(b.water/25);
        b.water=clamp(b.water+rain+melt+([2,4].includes(z)?2:0)+Math.min(1,gardens)-loss,0,100);
        const target=clamp(15+b.water+gardens*5-(this.rail.mines[z]?9:0)-Math.min(30,b.snow),5,100);
        b.green+=clamp(target-b.green,-2,3);
      }
      this.advanceNature();
    }
    get harvestDelay() { return Math.max(1,5-this.tech[0]); }
    hunger(i,g) { return i ? this.novaHunger : g.hunger; }
    // Ne jamais confondre une visite et une construction sur la même case.
    // Les bonus biologiques ralentissent pour préserver le cycle faim/repos.
    get restBonus(){return (this.built('home') ? .03 : 0)+.035*Math.min(3,this.tech[1])+.18*(1-1/(1+Math.max(0,this.tech[1]-3)/8));}
    get mealBonus(){
      const extra=Math.max(0,this.tech[0]-4)+Math.max(0,this.level('garden')-3);
      return (this.built('garden') ? .04 : 0)+.12*extra/(extra+10);
    }
    get toolBonus(){return Number(this.built('mill'))+Math.min(3,this.tech[2])+Math.floor(Math.sqrt(Math.max(0,this.tech[2]-3)));}
    cancelPlan(){
      this.clearPending();
      this.project=null;
      this.planning.active=null;
    }
    yieldFor(i,extra=0){
      const mill=this.level('mill');
      return 1+Math.min(3,mill)+Math.floor(Math.sqrt(Math.max(0,mill-3)))+
        Math.min(3,Math.floor((this.xp[i]+extra)/15))+this.toolBonus;
    }
    missing(){
      return this.cost.map((cost,i)=>Math.max(0,cost-(i?this.gems:this.wood)));
    }
    coordinate(jobs){
      // Seuls les volontaires pour la collecte sont réaffectés. Le second
      // tour est hypothétique et sera recalculé après les décisions LIF.
      const ids=[0,1].filter(i=>jobs[i].action==='gather');
      if(!ids.length)return;
      const needs=this.missing(), count=1<<ids.length;
      if(!needs[0] || !needs[1])return;
      const yields=ids.map(i=>[this.yieldFor(i),this.yieldFor(i,1)]);
      const simulate=(stock,mask,t)=>{
        const left=stock.slice();
        ids.forEach((i,k)=>{
          const material=(mask>>k)&1;
          left[material]=Math.max(0,left[material]-yields[k][t]);
        });
        return left;
      };
      let best, choice;
      for(let mask=0;mask<count;mask++){
        const first=simulate(needs,mask,0);
        let remaining=Infinity;
        for(let next=0;next<count;next++){
          const second=simulate(first,next,1);
          remaining=Math.min(remaining,second[0]+second[1]);
        }
        const changes=ids.filter((i,k)=>jobs[i].site!==woodSite+((mask>>k)&1)).length;
        const score=[remaining,first[0]+first[1],Math.max(...first),+(ids.length===2 && (mask===0||mask===3)),changes];
        const diff=best?score.findIndex((v,i)=>v!==best[i]):-1;
        if(!best || (diff>=0 && score[diff]<best[diff])){best=score;choice=mask;}
      }
      ids.forEach((i,k)=>{
        const job=jobs[i], site=woodSite+((choice>>k)&1);
        job.redirected=job.site!==site;
        job.site=site;
        if(job.redirected)job.cause+=' · plan sur deux tours, '+(site===woodSite?'bois':'cristal');
      });
    }
    forecast(g,c){
      const ids=[0,1].filter(i=>i?c.enabled:!g.sleeping);
      if(!ids.length || !this.project)return null;
      const [wood,gems]=this.missing(), team=ids.length-1;
      const capacity=ids.reduce((sum,i)=>sum+this.yieldFor(i),0);
      const ideal=1+Math.ceil((wood+gems)/capacity);
      return {start:this.turn,ideal,expected:Math.round(ideal*this.planning.rates[team]),team};
    }
    teamReport(g,c){
      const p=this.planning, lines=[];
      if(this.project){
        const [wood,gems]=this.missing(), estimate=this.forecast(g,c);
        lines.push('1. '+this.recipes[this.project.kind][0]+' · parcelle '+(this.project.site+1)+
          ' · il manque '+wood+' bois et '+gems+' cristal.');
        const labels={off:'indisponible',sleep:'repos',eat:'repas',harvest:'récolte',study:'étude',computer:'ordinateur',build:'construction',walk:'promenade'};
        const roles=this.decisions(g,c).map((j,i)=>(i?c:g).name+' → '+
          (j.action==='gather'?(j.site===woodSite?'bois':'cristal')+' (+'+this.yieldFor(i)+')':labels[j.action]));
        lines.push('2. Ce tour · '+roles.join(' · '));
        lines.push('3. Construire dès que les stocks suffisent. '+(estimate?
          'Durée restante estimée en tours · '+estimate.expected:'Chantier en pause.'));
      }else lines.push('Aucun chantier en cours.');
      lines.push('Chantiers terminés depuis le début du suivi · '+p.done+' · réaffectations · '+p.changes);
      if(p.last)lines.push(p.last);
      return lines.join('\n');
    }
    // Le courrier est local à cette île. Seul un tour à l’ordinateur produit une réponse.
    sendMail(text,to){
      if(typeof text!=='string'||!text.trim()||text.length>400||![1,2,3].includes(to))return false;
      if(this.mail.length>=60){
        const done=this.mail.findIndex(m=>!this.pendingMail(m));
        if(done<0)return false;
        this.mail.splice(done,1);
      }
      this.mail.push({text:text.trim(),to,turn:this.turn,replies:[null,null]});
      return true;
    }
    pendingMail(m){
      return m.to & ((m.replies[0]?0:1)|(m.replies[1]?0:2));
    }
    mailReader(g,c){
      if(this.terminalUser!==null || !this.mail.length)return null;
      const night=this.turn%36>=24,home=this.level('home');
      for(const m of this.mail){
        const pending=this.pendingMail(m);
        for(const i of [0,1]){
          if(this.rail.tickets[i] || !(pending&(1<<i)) || (i?!c.enabled:g.sleeping) || this.beds[i]!==null)continue;
          if(home && (i?c:g).energy<=(night ? .73:i ? .29:.34))continue;
          if(this.food && this.hunger(i,g)>=(i ? .58:.62))continue;
          return {m,i};
        }
      }
      return null;
    }
    mailTopic(q){
      if(/trois jours|3 jours|jours a venir|prochains jours|planification/.test(q))return 'strategy';
      if(/^(retiens\b|souviens[- ]toi\b|note\b)|rappelle|ma note|dernier message/.test(q))return 'note';
      if(/\b(portail|porte web|promenade libre|surfer|naviguer)\b|(?:explor|promen|visit).*(?:web|internet)|(?:web|internet).*(?:explor|promen|visit)/.test(q))return 'portal';
      if(/architectur|plans? (?:de construction|disponibles?|du village)|jardin suspendu|refuge a galerie|planetarium|double cheminee/.test(q))return 'architecture';
      if(/\b(lectures?|fiches?|lu)\b/.test(q) && !/recherch/.test(q))return 'reading';
      if(/\b(internet|web|wikipedia|en ligne|moteur de recherche|site web)\b|recherch(?:e|er|ez) (?:sur|des informations|un article)/.test(q))return 'web';
      if(/\b(lectures?|livres?|articles?|fiches?|lu|lisez|appris)\b/.test(q))return 'reading';
      if(/observatoire|decouverte scientifique|etudes|technologie|irrigation|isolation|outils/.test(q))return 'science';
      if(/explor|secteur|visite|foret|lagune/.test(q))return 'island';
      if(/decouvert/.test(q))return 'ambiguous';
      if(/chantier|construi|batiment|maison|bois|cristal|village/.test(q))return 'build';
      if(/objectif|projet|que (?:fais|faites|veux|voulez|compte)|vas.tu faire|que faire|quelles intentions/.test(q))return 'goal';
      if(/ca va|comment (?:vas|allez|te sens)|energie|fatigue|faim|dorm|repos/.test(q))return 'state';
      if(/bonjour|bonsoir|coucou|salut|merci/.test(q))return 'social';
      if(/recherche|etudie/.test(q))return 'reading';
      return '';
    }
    mailAnswer(m,i,g,c,context={}){
      const me=i?c:g,other=i?g:c,profile=this.profiles[i];
      const norm=t=>t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[’']/g,' ').replace(/\s+/g,' ').trim();
      const q=norm(m.text);
      const prior=this.mail.slice(0,this.mail.indexOf(m)).reverse().filter(x=>x.replies[i]);
      const memo=/^(?:retiens\b|souviens[- ]toi\b|note\b)\s*(?:que\s+|de\s+|:\s*)?(.+)/i;
      const follow=/^(?:et (?:toi|vous|nova|gi[sz]e?mo(?:-snn)?|maintenant|sinon)|encore|oui|pourquoi|comment|explique|continue|dis.moi plus|et apres|et la suite|la suite|autre chose|une autre|la source|source|quel site|quel lien|c est fait|c est termine)\s*[?!.]*$/.test(q);
      const last=prior.slice(0,6).find(x=>{
        const topic=x.replies[i].topic||this.mailTopic(norm(x.text));
        return topic && !['social','note'].includes(topic);
      });
      const previous=last?.replies[i];
      const topic=context.topic=follow?(previous?.topic||this.mailTopic(norm(last?.text||''))):this.mailTopic(q);
      const remembered=prior.find(x=>memo.test(x.text));
      const need=this.hunger(i,g),energy=me.energy;
      const pct=x=>Math.round(100*x)+' %';
      const intent=profile.plan(this,i,need,energy);
      const goal='Je compte '+profile.verb(intent.action)+' pour la suite. Motif · '+intent.reason+'.';
      const status=(need>.62?'Je devrais manger. ':energy<.4?'Je vais avoir besoin de repos. ':'')+
        'Ma faim est à '+pct(need)+' et mon énergie à '+pct(energy)+'.';
      const work=this.project?'Le chantier du terrain '+(this.project.site+1)+' concerne le bâtiment « '+this.recipes[this.project.kind][0]+' ». Il manque '+this.missing()[0]+' bois et '+this.missing()[1]+' cristal.':'Il n’y a pas de chantier en cours.';
      const greet=/\b(bonjour|salut|coucou|bonsoir|hello)\b/.test(q)?(i?'Coucou ! ':'Salut ! '):'';
      if(memo.test(m.text))return 'Je garde cette note dans notre conversation. Tu peux me demander « Rappelle-moi ma note ».';
      if(/rappelle|souviens|ma note|retenu/.test(q))return remembered?'Tu m’as écrit « '+remembered.text.match(memo)[1]+' ».':profile.events[0]?'Mon dernier souvenir sur l’île · '+profile.events[0].text:'Je n’ai pas encore de note de toi.';
      if(/dernier message|ai[- ]je dit|demande avant/.test(q))return prior.length?'Ton précédent message était « '+prior[0].text+' ».':'C’est notre premier échange ici.';
      if(/conscien|ressens|sentiment/.test(q))return 'Je décris mon état numérique. Cela ne prouve pas que je ressens quelque chose. '+status;
      if(/qui es|ton nom|presente.toi|existe/.test(q))return greet+'Je suis '+me.name+'. Je partage l’île avec '+other.name+'. Actions suivies · '+profile.steps+'.';
      if(/\b(hiver|saisons?|reserves? hivernales?)\b/.test(q))return this.seasonalReport(i);
      if(/anges?|gardiens?|croissance/.test(q)){
        const all=this.nests.map((_,z)=>this.guardian(z));
        return all.filter(a=>a.active).length+' ange(s) gardien(s) actif(s) · '+all.reduce((n,a)=>n+a.visits,0)+' soins · '+all.reduce((n,a)=>n+a.lessons,0)+' ateliers d’éveil. Ils accompagnent les petits sans décider à leur place.';
      }
      if(/metiers?|societe des grimlis|aide des grimlis/.test(q)){
        const all=this.nests.map((_,z)=>this.society(z));
        return grimliTrades.map((job,k)=>job+' · '+all.reduce((n,a)=>n+a.trades[k],0)).join(' / ')+
          '. Économies sur les chantiers · '+all.reduce((n,a)=>n+a.wood,0)+' bois et '+all.reduce((n,a)=>n+a.gems,0)+' cristaux.';
      }
      if(/grimlis?|oeufs?|œufs?|eclosion|population/.test(q)){
        const {eggs,residents}=this.population();
        const own=this.nests.flat().filter(r=>r.parent===i).length;
        return 'La planète compte '+residents+' Grimlis et '+eggs+' œuf(s) en incubation. Mes pontes · '+own+'. Un œuf éclot en 36 tours.';
      }
      if(/evolution neuronale|tes connexions|tes synapses/.test(q))return this.minds[i].adaptive.report();
      if(/langage neuronal|votre langage|signes appris|vos signes|vos sequences/.test(q))
        return this.language.phraseReport([g.name,c.name],['explorer','manger','dormir','récolter','étudier','collecter','construire','consulter le PC'],1);
      if(topic==='strategy')return this.strategies[i].report(this);
      if(topic==='architecture'){
        const files=this.architectureFiles(i);
        const target=files.find(f=>q.includes(norm(f.name)));
        return (target?[target]:files).map(f=>f.name+' · '+(f.source?'Je peux le réaliser grâce à '+f.source:'À étudier · '+f.requirement)+
          (f.sites.length?' · construit sur terrain '+f.sites.map(s=>s.site).join(', '):'')).join('\n');
      }
      if(topic==='portal')return i?
        'Pour une promenade sur Internet, ouvre la Porte Web dans l’habitat. Ici, je peux lire une page publique si tu me choisis comme lectrice dans Recherche Internet.':
        'La Porte Web existe déjà dans l’habitat. Ouvre « Porte Web », puis choisis « Promenade libre ». Ce message ne démarre pas la navigation.';
      if(topic==='web')return i?
        'Oui. Dans Recherche Internet, choisis mon nom, saisis un sujet ou une adresse publique et touche Rechercher. Tu pourras ensuite me demander « Qu’as-tu lu ? ».':
        'Oui, l’ordinateur du Village permet de consulter Wikipédia et des pages publiques. Utilise Recherche Internet sous le chat. Je n’ai lancé aucune recherche avec ton message.';
      if(topic==='ambiguous')return 'Pour préciser, tu parles des découvertes de l’observatoire, de nos lectures sur Internet ou des secteurs explorés ?';
      if(topic==='science')return 'À l’observatoire, j’ai participé à '+this.visits[i]+' études. Niveaux du Village · irrigation '+this.tech[0]+', isolation '+this.tech[1]+', outils '+this.tech[2]+'.';
      if(topic==='island'){
        const places=worldRegions.filter((_,k)=>this.explored[i]&(1<<k));
        return places.length?'Mes visites enregistrées · '+places.join(', ')+'.':'Je commence à explorer l’île.';
      }
      if(topic==='build')return greet+work;
      if(topic==='goal'){
        if(follow && /fait|termine/.test(q))return work;
        if(follow && /pourquoi/.test(q))return 'Je me base sur mon objectif actuel · '+intent.reason+'. '+status;
        return (i?'Mon objectif est de ':'Je compte ')+profile.verb(intent.action)+'. '+(intent.action==='build'?work:'Ma raison · '+intent.reason+'.');
      }
      if(topic==='reading'){
        const shelf=this.library.filter(x=>x.who===i);
        if(!shelf.length)return 'Je n’ai pas encore de fiche personnelle. Je voudrais étudier « '+(this.researchPlan(i).topic||'la vie du village')+' ».';
        const index=previous?.article?shelf.findIndex(x=>x.title===previous.article):-1;
        const source=/\b(source|lien|quel site)\b/.test(q);
        const another=/autre|encore|suivante|continue|la suite/.test(q);
        const named=shelf.find(x=>norm(x.title).length>=4&&q.includes(norm(x.title)));
        const article=named||shelf[another?(index+1)%shelf.length:follow&&index>=0?index:0];
        context.article=article.title.slice(0,240);
        if(source)return 'Ma source pour « '+article.title+' » · '+article.url;
        if(another&&index>=0&&shelf.length===1)return 'Je n’ai qu’une lecture personnelle pour le moment · '+article.title+'.';
        const excerpt=follow&&!another&&article.extra?.answer?article.extra.answer:article.answer;
        return (i?'Ma lecture · « ':'J’ai lu « ')+article.title+' ». '+String(excerpt).slice(0,270)+'\nTu peux demander « La source ? » ou « Une autre ? ».';
      }
      if(/manger|provision|fruit|jardin|recolte/.test(q))return 'Ma faim est à '+pct(need)+'. Il reste '+this.food+' portions et '+this.ripe+' fruits mûrs.';
      if(topic==='state')return greet+(i?'De mon côté, ma faim est à '+pct(need)+' et mon énergie à '+pct(energy)+'.':status);
      if(follow)return 'Quel sujet veux-tu reprendre avec moi · le projet, les lectures ou les explorations ?';
      if(/merci/.test(q))return i?'Avec plaisir ! À bientôt sur l’île.':'De rien ! Je retourne au village.';
      if(greet)return greet+'C’est '+me.name+'. '+(i?goal:status);
      const words=norm(m.text).match(/[a-z0-9]{4,}/g)||[];
      const match=this.library.find(x=>x.who===i && words.some(t=>!['avec','pour','dans','vous','nous','comment','quels','quelle','quand','faire'].includes(t) && norm(x.title).includes(t)));
      if(match){context.topic='reading';context.article=match.title.slice(0,240);return 'Dans ma lecture « '+match.title+' » · '+String(match.answer).slice(0,230);}
      return i?'Je ne sais pas encore répondre à ça. Tu veux connaître mes explorations ou mes lectures ?':'Je ne suis pas sûr de comprendre. Demande-moi où en est le chantier ou ce que je compte faire.';
    }
    // Projection individuelle sur trois tours. Les choix du partenaire et les
    // changements du village sont pris en compte à la décision suivante.
    // Réseau indépendant des parcelles du village et des archives.
    // Un billet immobilise le voyageur au quai puis dans le wagon.
    // Le fret garde son propre inventaire et son horaire.
    // Comparer l'intérêt d'un trajet aux activités disponibles. Cet aperçu
    // n'écrit rien dans la sauvegarde, même quand la carte est redessinée.
    trainChoice(i,hunger,energy,intent,options){
      const r=this.rail,last=r.journeys[i],from=Math.min(this.zones[i],r.end);
      if(!r.end||!options.length||hunger>.42||energy<.55||this.turn%36>=24||
        (last&&this.turn-last.turn<12))return null;
      const mind=this.minds[i],walk=islandActions.indexOf('walk');
      const curiosity=last?Math.min(.42,(this.turn-last.turn)/180):.12;
      const motivation=.62+curiosity+.25*energy-.4*hunger+.25*mind.taste[walk]+
        (intent.action==='walk' ? .18:0);
      let best=null,threshold=Math.max(.74,...options.filter(t=>t.action!=='walk').map(t=>t.drive));
      for(let to=0;to<=r.end;to++){
        if(to===from||to===this.zones[i])continue;
        const approach=from===this.zones[i]?1:2;
        const {wait,duration}=this.railTrip(from,to,approach);
        if(wait>3||!duration)continue;
        if(this.turn%36+duration>24||hunger+.018*duration>.54)continue;
        const fresh=!(this.explored[i]&(1<<to));
        const home=this.project && to===Math.floor(this.project.site/6);
        const reason=fresh?'explorer':home?'chantier':r.mines[to]?'mine':'visite';
        const interest=fresh ? .38:home ? .28:r.mines[to] ? .21:.12;
        const score=motivation+interest-.044*duration-.04*wait-
          (last?.to===to ? .16:0)-.025*Math.min(5,r.visits[i][to]);
        if(score>threshold){
          best={from,to,reason};
          threshold=score;
        }
      }
      return best;
    }
    // Même itinéraire pour le quai, la simulation, les prévisions et les deux vues.
    railMove(station=this.rail.station,dir=this.rail.dir,step=1){
      const r=this.rail,extension=r.build>0 && step>=r.build;
      const loop=r.loop || (r.end===7 && extension);
      const end=Math.min(7,r.end+Number(extension));
      if(loop)return {dir:1,next:(station+1)%8,loop};
      if(!end)return {dir:1,next:0,loop};
      dir=station===0?1:station===end?-1:dir;
      return {dir,next:station+dir,loop};
    }
    railTrip(from,to,approach=0,onboard=false){
      let {station,dir}=this.rail,wait=onboard?0:Infinity;
      for(let t=0;t<24;t++){
        const move=this.railMove(station,dir,t+1);
        if(!onboard && t>=approach && station===from &&
            (move.loop||Math.sign(to-station)===move.dir)){
          onboard=true;wait=t;
        }
        station=move.next;dir=move.dir;
        if(onboard&&station===to)return {wait,duration:t+1};
      }
      return {wait:Infinity,duration:0};
    }
    trainDirection(){return this.railMove().dir;}
    trainOffset(zone,f){
      const r=this.rail,move=this.railMove();
      return (move.next===0 && r.station===7 && zone===0?-1:r.station-zone)+move.dir*f;
    }
    boarding(i){
      const r=this.rail,t=r.tickets[i];
      if(!t||t.from!==undefined)return false;
      const move=this.railMove();
      return t.onboard || (r.station===this.zones[i] &&
        (move.loop||Math.sign(t.to-r.station)===move.dir));
    }
    reserveTrain(i,to,from=this.zones[i]){
      const r=this.rail;
      if(![0,1].includes(i)||!Number.isInteger(to)||to<0||to>r.end||
        !Number.isInteger(from)||from<0||from>r.end||from===to||this.beds[i]!==null||
        r.dest[i]!==null||r.bags[i]||r.tickets[i])return false;
      r.tickets[i]=from===this.zones[i]?{to,onboard:false}:{from,to,onboard:false};
      return true;
    }
    cancelTrain(i){
      const t=this.rail.tickets[i];
      if(!t||t.onboard)return false;
      this.rail.tickets[i]=null;
      return true;
    }
    sendTo(i,site){
      if(![0,1].includes(i)||this.rail.tickets[i]||!Number.isInteger(site)||site<0||site>=worldPlots)return false;
      this.rail.dest[i]=site;
      return true;
    }
    minePrice(z){
      return this.rail.mines[z]?6:this.rail.mines.some(Boolean)?4:0;
    }
    dig(z){
      const r=this.rail;
      if(!Number.isInteger(z)||z<1||z>7||r.mines[z]>=3||r.iron<this.minePrice(z))return false;
      r.iron-=this.minePrice(z);
      r.mines[z]++;
      return true;
    }
    get railGoal(){
      return 8;
    }
    pickupZone(){
      const r=this.rail;
      if(!r.auto||r.loop||r.end===7||r.iron>=4)return 0;
      let best=0;
      for(let z=r.end+1;z<8;z++){
        if(r.mines[z]&&r.stock[z]>r.stock[best])best=z;
      }
      return r.stock[best]+r.iron>=4?best:0;
    }
    layTrack(){
      const r=this.rail;
      if(r.loop||r.build||r.iron<4)return false;
      r.iron-=4;
      r.build=3;
      return true;
    }
    deliver(amount,notes){
      if(!amount)return;
      this.rail.iron=Math.min(1e9,this.rail.iron+amount);
      this.gems=Math.min(Number.MAX_SAFE_INTEGER,this.gems+amount);
      notes.push('Village · +'+amount+' fer et +'+amount+' cristal');
    }
    advanceRail(notes,actors,jobs){
      const r=this.rail;
      const riding=[0,1].map(i=>this.boarding(i));
      const move=this.railMove();
      // Un collecteur peut amorcer la filière après installation du Village.
      if(r.auto && this.auto && !r.loop && !r.mines.some(Boolean) && this.plots.slice(0,6).every(Boolean)){
        const miner=jobs?.findIndex(j=>j.action==='gather')??-1;
        if(miner>=0 && this.dig(1))notes.push(actors[miner].name+' ouvre la mine de la Forêt pour le chemin de fer');
      }
      if(r.build && --r.build===0){
        if(r.end===7){
          r.loop=true;
          notes.push('Boucle ouverte · Aurore → Village · 8 gares');
        }else{
          r.end++;
          notes.push('Gare ouverte · secteur '+(r.end+1));
        }
      }
      if(this.turn%3===0)for(let z=1;z<8;z++)
        r.stock[z]=Math.min(24,r.stock[z]+r.mines[z]);
      if(r.auto&&this.layTrack())
        notes.push('Pose des rails · '+(r.end===7?'Aurore → Village':'secteur '+(r.end+2))+' · 3 tours');
      if(!r.end)return;
      r.dir=move.dir;
      r.station=move.next;
      riding.forEach((moving,i)=>{
        const ticket=r.tickets[i];
        if(ticket?.from!==undefined){
          const from=ticket.from;
          this.zones[i]=from;
          this.pos[i]=from*6;
          this.explored[i]|=1<<from;
          delete ticket.from;
          notes.push(actors[i].name+' rejoint la gare '+(from+1));
          return;
        }
        if(!moving)return;
        if(!ticket.onboard)notes.push(actors[i].name+' monte dans le train');
        ticket.onboard=true;
        this.zones[i]=r.station;
        this.pos[i]=r.station*6;
        this.explored[i]|=1<<r.station;
        if(r.station===ticket.to){
          r.visits[i][r.station]=Math.min(1e9,r.visits[i][r.station]+1);
          if(r.journeys[i])r.journeys[i].turn=this.turn;
          r.tickets[i]=null;
          notes.push(actors[i].name+' descend · gare '+(r.station+1));
        }
      });
      if(!r.station){
        this.deliver(r.cargo,notes);
        r.cargo=0;
      }else{
        r.cargo+=r.stock[r.station];
        r.stock[r.station]=0;
      }
    }
    travel(i,site,name,notes){
      const r=this.rail,z=Math.floor(site/6);
      r.dest[i]=null;
      if(!z && r.bags[i]){
        this.deliver(r.bags[i],notes);
        r.bags[i]=0;
      }else if(z && r.stock[z]){
        r.bags[i]=Math.min(6,r.stock[z]);
        r.stock[z]-=r.bags[i];
      }
      notes.push(name+' · secteur '+(z+1)+(r.bags[i]?' · retour avec '+r.bags[i]+' lots':''));
    }
    comparePlans(i,options,start){
      const roots=options.filter(t=>sequenceActions.includes(t.action));
      if(roots.length<2)return [];
      const mind=this.minds[i],limit=i ? .58:.62;
      const explore=(state,action,depth,site,prefix=[])=>{
        const s={...state},night=(this.turn+depth)%36>=24;
        const context=[1,s.hunger,1-s.energy,+night,s.ripe/6,+s.project];
        const learned=mind.bias(action,context);
        const path=[...prefix,action];
        let score=0;
        if(action==='sleep')return {steps:[action],score:.25};
        s.energy=Math.max(0,s.energy-(action==='walk' ? .024:i ? .048:.055));
        s.hunger=Math.min(1,s.hunger+(i ? .037:.045));
        if(action==='eat'){
          s.food--;s.hunger=Math.max(0,s.hunger-.64-this.mealBonus);
          s.energy=Math.min(1,s.energy+.09);score=.45;
        }else if(action==='harvest'){
          const gain=Math.min(12-s.food,s.ripe);
          score=(s.food===0 ? .48:.12)+.05*gain;
          s.ripe-=gain;s.food+=gain;
        }else if(action==='study'){
          s.study=false;score=.48;
        }else if(action==='gather'){
          const key=site===woodSite?'wood':site===crystalSite?'gems':s.wood>=s.gems?'wood':'gems';
          const amount=Math.min(s[key],this.yieldFor(i,depth));
          s[key]-=amount;score=.18+.07*Math.min(4,amount);
        }else if(action==='build'){
          score=.85;s.project=false;
        }else score=.15;
        score+=learned-.7*Math.max(0,s.hunger-.55)-.6*Math.max(0,.35-s.energy);
        if(depth>0)score+=mind.strategyBias(path);
        if(depth===2)return {steps:[action],score};
        const nextNight=(this.turn+depth+1)%36>=24;
        const next=[];
        if(s.food && s.hunger>=limit)next.push('eat');
        else if(s.home && s.energy<=(nextNight ? .73:i ? .29:.34))next.push('sleep');
        else {
          if(s.garden && s.ripe && s.food<10)next.push('harvest');
          if(s.study && s.energy>.35 && this.turn+depth+1>=this.nextStudy[i])next.push('study');
          if(s.food && s.hunger>.34)next.push('eat');
          if(s.home && s.energy<.63)next.push('sleep');
          next.push(s.project?(s.wood||s.gems?'gather':'build'):'walk');
        }
        const best=next.map(a=>explore(s,a,depth+1,undefined,path)).reduce((a,b)=>a.score>=b.score?a:b);
        return {steps:[action,...best.steps],score:score+.78*best.score};
      };
      return roots.map(t=>explore(start,t.action,0,t.site)).sort((a,b)=>b.score-a.score);
    }
    obstructed(zone,ax,az,bx,bz,skip){
      return blocked(this.plots,zone,300+16*ax,246-16*az,300+16*bx,246-16*bz,skip);
    }
    perceive(i,task,night,choice){
      const id=task.site,z=this.zones[i];
      if(id===null||this.zoneFor(i,id)!==z||this.beds[i]!==null)return null;
      const plot=this.plots[id];
      const label=id===woodSite?'Bois':id===crystalSite?'Cristal':id===pcSite?'Ordinateur':
        plot?this.recipes[plot.kind][0]:this.project?.site===id?'Chantier':
        this.rail.mines[z]&&id===z*6?'Mine':null;
      if(!label)return null;
      const [x,y]=landmark(this.pos[i]),[u,v]=label==='Mine'?[85,352]:landmark(id);
      const range=night?150:270,dist=Math.hypot(x-u,y-v);
      if(dist>=range||blocked(this.plots,z,x,y,u,v,id))return null;
      const signal=1-dist/range,key=islandActions.indexOf(task.action)+(night?8:0);
      return {label,signal,key,choice,drive:choice?signal*(.012+this.minds[i].sight[key]):0};
    }
    decisions(g,c) {
      const letter=this.mailReader(g,c);
      const [w,m]=this.cost;
      const wood=this.wood<w, gems=this.gems<m;
      const best=kind=>this.plots.reduce((a,p,i)=>p?.kind===kind && (a<0||p.level>this.plots[a].level)?i:a,-1);
      const garden=best('garden'), home=best('home'), tower=best('tower');
      const night=this.turn%36>=24;
      const jobs=[{action:'off',site:null},{action:'off',site:null}];
      let pickup=this.pickupZone();
      if(pickup && [0,1].some(k=>(k?c.enabled:!g.sleeping)&&
        (this.rail.bags[k]||Math.floor((this.rail.dest[k]??-1)/6)===pickup)))pickup=0;
      let stock=this.food;
      const limits=[.62,.58],rates=[.045,.037];
      const urgent=i=>this.hunger(i,g)>=limits[i];
      const novaFirst=urgent(1)!==urgent(0)?urgent(1):this.hunger(1,g)>this.hunger(0,g);
      const order=novaFirst?[1,0]:[0,1];
      for(const i of order) {
        const actor=i?c:g;
        if(this.rail.tickets[i]||(i?!c.enabled:g.sleeping)) continue;
        const hungry=this.hunger(i,g);
        const options=[];
        const profile=this.profiles[i],intent=profile.plan(this,i,hungry,actor.energy);
        const add=(action,site,drive)=>{
          const aligned=intent.action===action || (intent.action==='build'&&action==='gather');
          const index=islandActions.indexOf(action);
          const checked=profile.checks[index+(night?8:0)];
          const uncertainty=checked.n>=4?checked.used:profile.errors[index];
          const advice=profile.advice(action,night);
          // Quand les trois tours du plan sont couverts, redonner du poids
          // à une étude reportée, sans dépasser la priorité des urgences.
          const studyMargin=action==='study' && turnsToMeal>3 && actor.energy-3*cost>reserve && stock>0
            ? Math.min(.03,Math.max(0,this.turn-this.nextStudy[i])*.01):0;
          const boost=(aligned ? (intent.forecast ? .21 : .12) : 0)+studyMargin;
          options.push({action,site,drive:drive+boost+advice.personal+advice.social-Math.min(.04,.04*uncertainty),aligned,advice});
        };
        const tired=1-actor.energy;
        const turnsToMeal=(limits[i]-hungry)/rates[i];
        const reserve=i ? .29:.34;
        const cost=(i ? .048:.055)+this.minds[i].spikes*.00012;
        let prevention='',haul=false;
        if(this.beds[i]!==null) add('sleep',this.beds[i],.6);
        else if(stock>0 && hungry>=(i ? .58:.62)) add('eat',garden>=0?garden:pcSite,.8);
        else if(home>=0 && actor.energy<=(night ? .73:i ? .29:.34)) add('sleep',home,.75);
        else if(letter?.i===i)add('computer',pcSite,.78);
        else if(stock>0 && turnsToMeal<=1+1e-9){
          add('eat',garden>=0?garden:pcSite,.8);
          prevention='repas avant le seuil de faim';
        }else if(home>=0 && actor.energy-cost<=reserve){
          add('sleep',home,.75);
          prevention='repos avant épuisement de la réserve';
        }else if(!stock && turnsToMeal<=2 && garden>=0 && this.ripe>0 &&
                 !jobs.some(j=>j.action==='harvest')){
          add('harvest',garden,.8);
          prevention='récolte avant le prochain repas';
        }else if(this.rail.bags[i]||this.rail.dest[i]!==null){
          add('walk',this.rail.bags[i]?0:this.rail.dest[i],.85);
        }else if(pickup){
          add('walk',pickup*6,.85);
          pickup=0;
          haul=true;
        }else if(this.terminalUser===i && actor.energy>.35) add('computer',pcSite,.65);
        else {
          if(stock>0 && hungry>.34)add('eat',garden>=0?garden:pcSite,.15+.72*hungry);
          if(home>=0 && tired>.37)add('sleep',home,.14+.58*tired);
          if(garden>=0 && this.ripe>0 && !jobs.some(j=>j.action==='harvest')){
            const missing=this.seasonalPlan(i).missing;
            if(this.food<10 || missing)
              add('harvest',garden,.38+.32/(1+this.food)+.04*this.ripe+(missing ? .20+.05*missing:0));
          }
          if(tower>=0 && actor.energy>.35
            && this.turn>=this.nextStudy[i] && !jobs.some(j=>j.action==='study'))
            add('study',tower,.55+.11*actor.energy+Math.min(.5,.04*(this.turn-this.nextStudy[i])));
          if(this.auto && this.project && !night && actor.energy>.52 && hungry<.55 &&
              this.turn%12===i*3 && this.plots.slice(0,6).every(Boolean)){
            const order=Array.from({length:worldZones-1},(_,k)=>1+(k+Math.floor(this.turn/12)+i*3)%(worldZones-1));
            const region=order.find(z=>!(this.explored[i]&(1<<z)))??order[0];
            add('walk',region*6+(Math.floor(this.turn/84)+i)%6,1.35);
          }
          if(this.project){
            if(!wood&&!gems)add('build',this.project.site,.78);
            else add('gather',wood&&gems?(i?crystalSite:woodSite):wood?woodSite:crystalSite,.58+.1*actor.energy);
          } else if(this.auto || this.plots.some(Boolean)) add('walk',(this.turn+i*3)%this.plots.length,.32);
          const journey=this.trainChoice(i,hungry,actor.energy,intent,options);
          if(journey){
            jobs[i]={action:'off',site:null,journey};
            continue;
          }
        }
        if(!options.length)continue;
        const [missingWood,missingGems]=this.missing();
        const plans=this.comparePlans(i,options,{hunger:hungry,energy:actor.energy,food:stock,
          ripe:this.ripe,garden:garden>=0,home:home>=0,study:tower>=0,
          wood:missingWood,gems:missingGems,project:!!this.project});
        // Le réseau arbitre. Aucun changement de courant pour les besoins vitaux.
        if(plans.length){
          const mean=plans.reduce((s,p)=>s+p.score,0)/plans.length;
          for(const p of plans)options.find(t=>t.action===p.steps[0]).drive+=clamp(.22*(p.score-mean),-.09,.09);
        }
        for(const task of options){
          task.cue=this.perceive(i,task,night,options.length>1);
          if(task.cue)task.drive+=task.cue.drive;
        }
        const packet=this.minds[1-i].packet;
        const active=c.enabled && !g.sleeping && this.beds.every(b=>b===null) && !this.rail.tickets.some(Boolean);
        const sign=active && options.length>1 ? this.language.lookup(this.minds,this.turn) : null;
        const phrase=this.language.activePhrase(sign,this.turn);
        let modulated=false;
        if(sign)for(const task of options){
          const influence=this.language.phraseDrive(phrase,i,task.action);
          if(influence){task.drive+=influence;modulated=true;}
          task.drive+=.09*sign.word.scores[i][islandActions.indexOf(task.action)];
        }
        const cognitiveX=[1,hungry,tired,+night,this.ripe/6,+!!this.project];
        if(this.cognitionEnabled && options.length>1 && hungry<.45 && actor.energy>.5){
          for(const task of options){
            if(task.action==='eat'||task.action==='sleep')continue;
            const k=islandActions.indexOf(task.action)+(night?8:0);
            const estimate=profile.cognition.estimate(this.minds[i].memory,task.action,cognitiveX);
            task.drive+=profile.cognition.bias(k,estimate,profile.outcomes[k].own);
          }
        }
        jobs[i]=this.minds[i].predict(options,cognitiveX,
          active && packet?.turn===this.turn ? packet : null,
          sign?{language:this.language,word:sign.word,i}:null);
        const job=jobs[i];
        job.cue=options.find(task=>task.action===job.action)?.cue;
        if(sign)job.sign=sign.code;
        if(modulated)job.phrase=this.language.phraseName(phrase);
        const selected=plans.find(p=>p.steps[0]===job.action);
        if(selected)job.routes=[selected,plans.find(p=>p!==selected)].map(p=>p.steps);
        job.turn=this.turn+1;
        job.intent=intent;
        job.prediction=profile.predictResult(job.action,night,this.minds[i].estimate(job.action,job.activity));
        job.expected=job.prediction.expected;
        if(this.cognitionEnabled){
          const estimate=profile.cognition.estimate(this.minds[i].memory,job.action,cognitiveX);
          job.contextForecast=profile.cognition.forecast(job.prediction.k,job.expected,estimate);
          if(job.contextForecast)job.expected=job.contextForecast.used;
        }
        job.cause=options.length===1?({
          eat:'faim prioritaire et portion disponible',sleep:this.beds[i]!==null?'repos au refuge':'énergie basse',
          gather:'matériaux manquants',build:'matériaux réunis',computer:'tour de lecture réservé',
          walk:'aucun chantier en cours',harvest:'fruits mûrs',study:'observatoire disponible'
        }[job.action]):
          options.find(t=>t.action===job.action).aligned?'objectif · '+intent.reason:
          'choix du réseau parmi '+options.length+' possibilités';
        if(job.action==='harvest' && !prevention && this.seasonalPlan(i).missing)
          job.cause+=' · préparation de l’hiver';
        if(job.action==='walk'&&(haul||this.rail.bags[i]||this.rail.dest[i]!==null)){
          job.trip=true;
          job.cause=haul?'collecte du fer pour les rails':this.rail.bags[i]?'livraison au Village':'destination demandée';
        }
        if(prevention){
          job.prevention=prevention;
          job.cause=prevention;
        }
        const chosen=options.find(t=>t.action===job.action);
        job.socialTrial=options.length>1 && Math.abs(chosen.advice.social)>.005;
        if(job.sign)job.cause+=' · signe partagé '+job.sign;
        if(job.phrase)job.cause+=' · séquence '+job.phrase;
        if(job.socialTrial)job.cause+=' · influence observée '+(chosen.advice.social>0?'+':'')+chosen.advice.social.toFixed(3);
        if(letter?.i===i && job.action==='computer'){
          job.letter=letter.m;
          job.cause='message reçu sur l’ordinateur';
        }
        if(job.action==='eat')stock--;
      }
      this.coordinate(jobs);
      return jobs;
    }
    zoneFor(i,site){
      if(site===null)return this.zones[i];
      if(site===pcSite)return 0;
      if(site>=worldPlots)return this.project?Math.floor(this.project.site/6):this.zones[i];
      return Math.floor(site/6);
    }
    targets(g,c) { return this.decisions(g,c).map(j=>j.site); }
    study(i,site) {
      // Les observations du village déterminent la priorité des recherches.
      const options=[0,1,2].filter(k=>this.tech[k]===Math.min(...this.tech));
      if(!options.length) return '';
      const score=k=>(this.observed[k]+1)/(1+this.tech[k]);
      const k=options.sort((a,b)=>score(b)-score(a))[0];
      this.nextStudy[i]=this.turn+4;
      this.visits[i]++;
      const points=1+this.plots[site].level+Number(this.built('tower'));
      this.recordUse(site,points);
      this.research[k]+=points;
      const required=4+2*this.tech[k];
      const topic=this.findings[k];
      if(this.research[k]<required) return topic+' '+this.research[k]+'/'+required;
      this.research[k]=0;
      this.observed[k]=0;
      this.tech[k]++;
      return 'Découverte · '+topic+' niv. '+this.tech[k];
    }
    step(g,c) {
      this.choose(g,c);
      const jobs=this.decisions(g,c);
      if(jobs.every(j=>j.site===null) && !this.rail.mines.some(Boolean) && !this.rail.end && !this.rail.build && !this.nests.some(n=>n.length)) return false;
      const planning=this.planning;
      if(this.project && !planning.active)planning.active=this.forecast(g,c);
      if(this.project)this.noteNeeds(jobs,g);
      planning.changes+=jobs.filter(j=>j.redirected).length;
      const seasonal=[0,1].map(i=>this.seasonalPlan(i));
      this.turn++;
      this.advanceBiomes();
      const workers=[], notes=[];
      for(let i=0;i<2;i++) {
        const {site:d,action}=jobs[i];
        if(d===null) continue;
        this.zones[i]=this.zoneFor(i,d);
        const discovery=!(this.explored[i]&(1<<this.zones[i]));
        this.explored[i]|=1<<this.zones[i];
        this.pos[i]=d;
        this.observeSeason(i);
        const actor=i?c:g, name=actor.name;
        let hunger=this.hunger(i,g);
        const before=actor.energy, need=hunger, resources=this.wood+this.gems+this.food+this.winterStock;
        const mind=this.minds[i];
        if(jobs[i].trip)this.travel(i,d,name,notes);
        if(action==='sleep') {
          const entering=this.beds[i]===null;
          if(entering){
            this.beds[i]=d;
            this.observed[1]+=3;
            notes.push(name+' entre au refuge '+(d+1));
          } else {
            actor.energy=clamp(actor.energy+0.15+0.24*this.plots[d].level/(7+this.plots[d].level)+this.restBonus+(this.sheltered(d) ? .02:0),0,1);
            this.recordUse(d,Math.round(100*(actor.energy-before)));
            if(actor.energy>=0.92){
              this.beds[i]=null;
              notes.push(name+' se réveille');
            } else notes.push(name+' dort au refuge');
          }
          mind.finish(jobs[i],actor,3*(actor.energy-before),entering);
          this.profiles[i].record(this.turn,jobs[i],actor.energy,hunger,mind.memory[mind.memory.length-1].reward,false);
          continue;
        }
        actor.energy=clamp(actor.energy-(action==='walk'?0.024:i?0.048:0.055),0,1);
        if(['harvest','study','build'].includes(action) && this.sheltered(d))actor.energy+=.01;
        hunger=clamp(hunger+(i?0.037:0.045),0,1);
        if(hunger>=0.55) this.observed[0]++;
        if(actor.energy<=0.4) this.observed[1]++;
        if(action==='eat') {
          this.food--;
          if(this.winterStock && (seasonal[i].winter || this.food<2)){
            this.winterStock--;this.food++;this.seasonMemory[i].used++;
            notes.push(name+' utilise une portion en réserve');
          }
          hunger=clamp(hunger-0.64-this.mealBonus,0,1);
          actor.energy=clamp(actor.energy+0.09,0,1);
          notes.push(name+' mange une portion');
        } else if(action==='harvest') {
          // Servir d’abord le garde-manger courant, puis conserver le surplus.
          const saved=Math.min(seasonal[i].missing,Math.max(0,this.ripe-Math.max(0,8-this.food)));
          if(saved){
            this.ripe-=saved;this.winterStock+=saved;this.seasonMemory[i].stored+=saved;
            notes.push(name+' conserve '+saved+' portions pour l’hiver');
          }
          const gain=Math.min(12-this.food,this.ripe);
          this.food+=gain;this.ripe-=gain;
          const region=Math.floor(d/6);
          const bonus=gain>0 && this.food<12 && this.climate(region).pollinators>0;
          if(bonus){
            this.food++;this.biomes[region].fruit++;
            notes.push('Pollinisation · secteur '+(region+1)+' · une portion supplémentaire');
          }
          this.recordUse(d,gain+saved+Number(bonus));
          notes.push(name+' récolte '+gain+' portions');
        } else if(action==='computer') {
          if(jobs[i].letter){
            const letter=jobs[i].letter;
            const context={topic:'',article:''};
            const text=this.mailAnswer(letter,i,g,c,context);
            letter.replies[i]={text:text.slice(0,600),turn:this.turn,...context};
            notes.push(name+' répond sur l’ordinateur');
          }else notes.push(name+' consulte l’ordinateur');
        } else if(action==='study') {
          notes.push(name+' · '+this.study(i,d));
        } else if(action==='build') workers.push(name);
        else if(action==='gather') {
          this.observed[2]++;
          const amount=this.yieldFor(i);
          const key=d===woodSite?'wood':'gems';
          const gain=Math.min(Number.MAX_SAFE_INTEGER-this[key],amount);
          this[key]+=gain;
          // Une seule unité bonus par collecte pour tout le réseau d’ateliers.
          if(gain===amount){
            const mills=this.plots.flatMap((p,j)=>p?.kind==='mill' && this.designs[j]?.architecture?[j]:[]);
            if(mills.length)this.recordUse(mills[(this.turn+i)%mills.length],1);
          }
          notes.push(name+' +'+gain+(d===woodSite?' bois':' cristal'));
        }
        const gained=Math.max(0,this.wood+this.gems+this.food+this.winterStock-resources);
        if(discovery)notes.push(name+' découvre '+worldRegions[this.zones[i]]);
        const progress=(action==='walk'&&discovery) ? .18 : action==='study' ? .48 : action==='build' ? .65 : Math.min(.7,gained*.32);
        mind.finish(jobs[i],actor,need-hunger+actor.energy-before+progress-jobs[i].spikes*.00012,false);
        this.profiles[i].record(this.turn,jobs[i],actor.energy,hunger,mind.memory[mind.memory.length-1].reward,jobs[1-i].action==='build');
        if(i) this.novaHunger=hunger; else g.hunger=hunger;
        this.xp[i]=Math.min(Number.MAX_SAFE_INTEGER,this.xp[i]+1+(action==='study'?this.plots[d].level:0));
      }
      // Échange après les deux décisions, sans fuite du résultat futur.
      if(jobs.every(j=>j.site!==null && j.action!=='sleep')){
        const previous=this.language.lookup(this.minds,this.turn-1);
        this.language.observe(jobs.map(j=>j.action),this.minds.map(m=>m.memory[m.memory.length-1].reward),previous,jobs,this.turn);
        for(let i=0;i<2;i++){
          const history=this.minds[1-i].memory;
          const own=this.minds[i].memory;
          this.minds[i].packet={turn:this.turn,action:jobs[i].action,bits:jobs[i].bits,reward:own[own.length-1].reward};
          this.minds[i].learnStrategies(this.minds[1-i],this.turn);
          this.minds[i].observePeer(history[history.length-1]);
          this.profiles[i].observe(this.turn,i?g.name:c.name,history[history.length-1]);
        }
      }
      else this.language.current=null;
      const finished=workers.length?this.project?.kind:null;
      if(this.project && workers.length) {
        const [w,m]=this.cost;
        const {site,kind}=this.project;
        this.wood-=w; this.gems-=m;
        this.helpBuild(site,w,m,notes);
        const level=(this.plots[site]?.level||0)+1;
        const builders=[0,1].filter(i=>jobs[i].action==='build');
        const who=builders[(site+level-1)%builders.length];
        const design=this.designFor(kind,who);
        // Conserver le plan du premier architecte lors des rénovations.
        const prior=this.designs[site];
        const original=prior?.architecture?prior:design;
        this.designs[site]=level>=2 && !original.creation && design.architecture && !this.archivedAt(site)
          ?this.creativeDesign(kind,site,design):original;
        const creation=this.designs[site].creation;
        if(creation && !creation.protection && !this.archivedAt(site)){
          const protection=this.protectionFor(who,site);
          if(protection)creation.protection=protection;
        }
        if(this.designs[site].creation && !prior?.creation)
          notes.push((who?c:g).name+' crée '+this.creationInfo(kind,site,this.designs[site]).name);
        if(!prior?.architecture && design.architecture)
          notes.push((who?c:g).name+' · '+this.blueprints[kind].name+' · '+design.architecture);
        const restored=this.archivedAt(site);
        this.plots[site]={kind,level};
        if(restored)this.reserve[site-6]={plot:this.plots[site],design:this.designs[site]};
        notes.push(workers.join(' + ')+' · terrain '+(site+1)+' · '+this.recipes[kind][0]+' niv. '+level+' · '+this.styles[this.designs[site].style]);
        const a=planning.active;
        if(a){
          const elapsed=this.turn-a.start;
          planning.rates[a.team]=clamp(.75*planning.rates[a.team]+.25*elapsed/a.ideal,1,6);
          this.finishExperience();
          planning.done++;
          planning.last=this.recipes[kind][0]+' · durée en tours · prévision '+a.expected+' · résultat '+elapsed;
        }
        this.cancelPlan();
      }
      if(this.level('garden') && ++this.growth>=this.harvestDelay) {
        this.growth=0;
        this.ripe=Math.min(6,this.ripe+1+this.level('garden'));
      }
      this.strategies.forEach((plan,i)=>plan.observe(this,i,jobs,g,finished));
      this.advanceNests(jobs,g,c,notes);
      const supplied=this.advanceCivilization(notes);
      this.advanceUrban(notes,supplied);
      this.advanceRail(notes,[g,c],jobs);
      jobs.forEach(({journey},i)=>{
        if(journey&&this.reserveTrain(i,journey.to,journey.from)){
          this.rail.journeys[i]={...journey,turn:this.turn};
          notes.push((i?c:g).name+' choisit le train · gare '+(journey.to+1));
        }
      });

      if(!notes.length) notes.push('Promenade');
      this.log=[...notes.reverse(),...this.log].slice(0,8);
      return true;
    }
  }

  class NeuroCoreEngine {
    constructor(opts) {
      const o = opts || {};
      this.seed = o.seed || 2026;
      this.sequence = new SequenceLearner({ seed: this.seed + 1 });
      this.pattern = new PatternLearner({ seed: this.seed + 2 });
      this.anomaly = new AnomalyDetector({ seed: this.seed + 3 });
      this.agent = new AutonomousAgent({ seed: this.seed + 4 });
      this.web = new WebLearner(this, o.web || {});
      this.gremlin = new GremlinCreature(this, o.gremlin || {});
      this.curiosity = new CuriosityEngine(this, o.curiosity || {});
      this.camera = new CameraVisionEngine(this, o.camera || {});
      this.portal = new WebPortalEngine(this, o.portal || {});
      this.island = new Island(o.island);
      this.companion = new CompanionGremlin(this, o.companion || {});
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
        noradrenaline: Number(this.agent.noradrenaline.toFixed(3)),
        serotonin: Number(this.agent.serotonin.toFixed(3)),
        avgSurprise: Number(surprise.toFixed(3)),
        modules: { sequence: tSeq, pattern: tPat, anomaly: tAno, agent: tAgt }
      };
    }

    /** Santé synaptique agrégée sur les 4 réseaux SNN (STC, saturation, métaplasticité, distribution). */
    getSynapticHealth() {
      const list = [
        this.sequence.net.getSynapticHealth(),
        this.pattern.net.getSynapticHealth(),
        this.anomaly.net.getSynapticHealth(),
        this.agent.net.getSynapticHealth()
      ];
      let totalPlastic = 0, consolidatedCount = 0, taggedCount = 0, labileCount = 0, silentCount = 0, saturatedCount = 0;
      let consolWeighted = 0, metaWeighted = 0, entWeighted = 0, healthWeighted = 0;
      const bins = [0, 0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < list.length; i++) {
        const h = list[i];
        totalPlastic += h.totalPlastic;
        consolidatedCount += h.consolidatedCount;
        taggedCount += h.taggedCount;
        labileCount += h.labileCount;
        silentCount += h.silentCount;
        saturatedCount += h.saturatedCount;
        consolWeighted += h.meanConsolidation * h.totalPlastic;
        metaWeighted += h.meanMetaplasticity * h.totalPlastic;
        entWeighted += h.weightEntropy * h.totalPlastic;
        healthWeighted += h.healthScore * h.totalPlastic;
        for (let b = 0; b < 8; b++) bins[b] += h.bins[b];
      }
      const denom = Math.max(1, totalPlastic);
      return {
        totalPlastic,
        consolidatedCount,
        taggedCount,
        labileCount,
        silentCount,
        saturatedCount,
        meanConsolidation: round4(consolWeighted / denom),
        meanMetaplasticity: round4(metaWeighted / denom),
        weightEntropy: round4(entWeighted / denom),
        healthScore: totalPlastic > 0 ? Math.round(healthWeighted / denom) : 100,
        bins
      };
    }

    exportBrainObject() {
      return {
        format: 'neurocore-brain',
        version: VERSION,
        exportedAt: new Date().toISOString(),
        seed: this.seed,
        sequence: this.sequence.toJSON(),
        pattern: this.pattern.toJSON(),
        anomaly: this.anomaly.toJSON(),
        agent: this.agent.toJSON(),
        web: this.web.toJSON(),
        gremlin: this.gremlin.toJSON(),
        curiosity: this.curiosity.toJSON(),
        camera: this.camera.toJSON(),
        portal: this.portal ? this.portal.toJSON() : null,
        island: JSON.parse(JSON.stringify(this.island)),
        companion: this.companion ? this.companion.toJSON() : null
      };
    }

    exportBrain() {
      return JSON.stringify(this.exportBrainObject());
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
      // Cerveaux v1.0 / v1.1 : champs web ou gremlin absents -> compatibilité totale
      this.web = WebLearner.fromJSON(this, data.web || null);
      this.gremlin = GremlinCreature.fromJSON(this, data.gremlin || null);
      this.curiosity = CuriosityEngine.fromJSON(this, data.curiosity || null);
      this.camera = CameraVisionEngine.fromJSON(this, data.camera || null);
      this.portal = WebPortalEngine.fromJSON(this, data.portal || null);
      this.island = new Island(data.island);
      this.companion = CompanionGremlin.fromJSON(this, data.companion || null);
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


  /* =========================================================================
   * 9. GremlinVoice (v1.5) — Synthèse vocale hybride Android natif / Navigateur / Web Audio
   *    - 1. Plugin Capacitor natif GremlinNative (android.speech.tts.TextToSpeech)
   *    - 2. window.speechSynthesis (navigateur / WebView desktop / HTML autonome)
   *    - 3. Repli gracieux : gazouillis Web Audio API piloté par l'humeur + bulle texte
   *    - Jamais d'autoplay au chargement : parle uniquement sur appel explicite speak().
   * ========================================================================= */
  class GremlinVoice {
    constructor(opts) {
      const o = opts || {};
      this.speaking = false;
      this.lastSpokenText = '';
      this.lastSpokenEndedAt = 0;
      this.onSpeakingChange = typeof o.onSpeakingChange === 'function' ? o.onSpeakingChange : null;
      this.onBackendReady = typeof o.onBackendReady === 'function' ? o.onBackendReady : null;
      this.backend = 'none'; // 'android-native' | 'web-speech' | 'none'
      this.voices = [];
      this._audioCtx = null;
      this._speakTimer = null;
      this._speakSeq = 0;
      this._activeUtteranceId = '';
      this._nativeListenerAttached = false;
      this._nativePlugin = o.nativePlugin || this._detectNativePlugin();
      this._initPromise = this._init();
    }

    _detectNativePlugin() {
      try {
        if (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.GremlinNative) {
          return window.Capacitor.Plugins.GremlinNative;
        }
      } catch (e) {}
      return null;
    }

    _setSpeaking(val, reason = 'done') {
      if (!val && this._turnEnd) {
        const finish = this._turnEnd;
        this._turnEnd = null;
        finish({ ok: reason === 'done', reason, backend: this.backend });
      }
      const next = !!val;
      if (this.speaking !== next) {
        if (!next && this.speaking) this.lastSpokenEndedAt = Date.now();
        this.speaking = next;
        if (this.onSpeakingChange) {
          try { this.onSpeakingChange(next); } catch (e) {}
        }
      }
    }

    async _init() {
      // 1. Essai plugin Android natif (Capacitor)
      if (this._nativePlugin && typeof this._nativePlugin.isAvailable === 'function') {
        try {
          let av = await this._nativePlugin.isAvailable();
          for (let i=0; i<8 && !(av && av.available); i++) {
            await new Promise(resolve => setTimeout(resolve,250));
            av = await this._nativePlugin.isAvailable();
          }
          if (av && av.available) {
            this.backend = 'android-native';
            if (typeof this._nativePlugin.addListener === 'function' && !this._nativeListenerAttached) {
              this._nativeListenerAttached = true;
              try {
                this._nativePlugin.addListener('ttsState', (ev) => {
                  if (!ev) return;
                  const evId = typeof ev.id === 'string' ? ev.id : '';
                  if (ev.state === 'start') {
                    if (evId && !this._activeUtteranceId) this._activeUtteranceId = evId;
                    if (!evId || !this._activeUtteranceId || evId === this._activeUtteranceId) {
                      this._setSpeaking(true);
                    }
                  } else if (ev.state === 'done' || ev.state === 'error' || ev.state === 'stop') {
                    if (evId && this._activeUtteranceId && evId !== this._activeUtteranceId) return;
                    clearTimeout(this._speakTimer);
                    this._speakTimer = null;
                    this._activeUtteranceId = '';
                    this._setSpeaking(false, ev.state);
                  }
                });
              } catch (e) {}
            }
            await this.refreshVoices();
            if (this.onBackendReady) try { this.onBackendReady(this.getStatus()); } catch (e) {}
            return;
          }
        } catch (e) {}
      }

      // 2. Essai window.speechSynthesis
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function') {
        this.backend = 'web-speech';
        await this.refreshVoices();
        try {
          window.speechSynthesis.onvoiceschanged = () => {
            this.refreshVoices().then(() => {
              if (this.onBackendReady) try { this.onBackendReady(this.getStatus()); } catch (e) {}
            });
          };
        } catch (e) {}
        if (this.onBackendReady) try { this.onBackendReady(this.getStatus()); } catch (e) {}
        return;
      }

      // 3. Fallback texte / Web Audio
      this.backend = 'none';
      if (this.onBackendReady) try { this.onBackendReady(this.getStatus()); } catch (e) {}
    }

    async ready() {
      await this._initPromise;
      if (this._nativePlugin && this.backend !== 'android-native' && Date.now() >= (this._retryAt || 0)) {
        this._retryAt = Date.now() + 10000;
        this._initPromise = this._init();
        await this._initPromise;
      }
      return this.getStatus();
    }

    getBackendLabel() {
      if (this.backend === 'android-native') return 'Voix Android native';
      if (this.backend === 'web-speech') return 'Voix navigateur';
      return 'Mode texte / bip audio';
    }

    getStatus() {
      return {
        backend: this.backend,
        label: this.getBackendLabel(),
        speaking: this.speaking,
        voiceCount: this.voices.length
      };
    }

    async refreshVoices() {
      if (this.backend === 'android-native' && this._nativePlugin && typeof this._nativePlugin.getVoices === 'function') {
        try {
          const res = await this._nativePlugin.getVoices();
          const list = Array.isArray(res && res.voices) ? res.voices : [];
          this.voices = list.map(v => ({
            local: v.local !== false,
            name: String(v.name || v.voiceURI || 'Voix Android'),
            lang: String(v.lang || 'fr-FR'),
            voiceURI: String(v.voiceURI || v.name || '')
          }));
          return this.voices;
        } catch (e) {
          this.voices = [];
          return this.voices;
        }
      }
      if (this.backend === 'web-speech' && typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          const raw = window.speechSynthesis.getVoices() || [];
          const sorted = raw.slice().sort((a, b) => {
            const af = /^fr/i.test(a.lang || '') ? 0 : 1;
            const bf = /^fr/i.test(b.lang || '') ? 0 : 1;
            return af - bf;
          });
          this.voices = sorted.map(v => ({
            name: String(v.name || 'Voix'),
            lang: String(v.lang || ''),
            voiceURI: String(v.voiceURI || v.name || '')
          }));
          return this.voices;
        } catch (e) {
          this.voices = [];
          return this.voices;
        }
      }
      this.voices = [];
      return this.voices;
    }

    playExpressiveBeep(mood, da, na) {
      try {
        if (typeof window === 'undefined') return false;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        if (!this._audioCtx) this._audioCtx = new AC();
        const ctx = this._audioCtx;
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') ctx.resume().catch(() => {});
        const now = ctx.currentTime;
        const baseFreq = mood === 'alerte' ? 640
          : (mood === 'joyeuse' || mood === 'joueuse') ? 520
          : mood === 'boudeuse' ? 280
          : mood === 'endormie' ? 240
          : 410;
        const mod = clamp(Number(da) || 0, -1, 1) * 55 + clamp(Number(na) || 0, 0, 1) * 45;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = mood === 'alerte' ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(Math.max(180, baseFreq + mod), now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(160, baseFreq + mod + (mood === 'boudeuse' ? -60 : 95)), now + 0.14);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.08, now + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.19);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.21);
        return true;
      } catch (e) {
        return false;
      }
    }

    stop() {
      this._speakSeq++;
      this._activeUtteranceId = '';
      clearTimeout(this._speakTimer);
      this._speakTimer = null;
      if (this.backend === 'android-native' && this._nativePlugin && typeof this._nativePlugin.stop === 'function') {
        try { this._nativePlugin.stop(); } catch (e) {}
      } else if (this.backend === 'web-speech' && typeof window !== 'undefined' && window.speechSynthesis) {
        try { window.speechSynthesis.cancel(); } catch (e) {}
      }
      this._setSpeaking(false, 'stop');
    }

    async speak(text, opts) {
      const before = this._speakSeq;
      await this.ready();
      if (before !== this._speakSeq) return {ok:false, superseded:true};
      const clean = String(text || '').replace(/\s+/g, ' ').trim();
      if (!clean) return { ok: false, backend: this.backend, reason: 'empty' };
      this.lastSpokenText = clean;
      const o = opts || {};
      const rate = clamp(Number(o.rate) || 0.80, 0.5, 2.0);
      const pitch = clamp(Number(o.pitch) || 1.05, 0.5, 2.0);
      const lang = o.lang || 'fr-FR';
      const voiceURI = o.voiceURI || '';
      const mood = o.mood || 'curieuse';
      const beepFallback = o.beepFallback !== undefined ? !!o.beepFallback : true;

      this.stop();
      this.currentSpeaker = o.speaker || 'gremlin';
      const completion = o.waitForEnd ? new Promise(resolve => { this._turnEnd = resolve; }) : null;

      // 1. Android natif
      if (this.backend === 'android-native' && this._nativePlugin && typeof this._nativePlugin.speak === 'function') {
        const mySeq = ++this._speakSeq;
        try {
          this._setSpeaking(true);
          const estMs = Math.max(900, Math.min(12000, Math.round((clean.length * 68) / rate) + 500));
          this._speakTimer = setTimeout(() => {
            if (this._speakSeq !== mySeq) return;
            this._activeUtteranceId = '';
            this._setSpeaking(false, 'timeout');
          }, completion ? Math.max(15000, estMs*2) : estMs);
          const natRes = await this._nativePlugin.speak({ text: clean, lang, rate, pitch, voiceId: voiceURI, voice: voiceURI });
          if (this._speakSeq !== mySeq) return { ok: !completion, superseded: true, backend: 'android-native' };
          if (natRes && typeof natRes.id === 'string' && natRes.id) {
            this._activeUtteranceId = natRes.id;
          }
          if (natRes && natRes.spoken === false) {
            clearTimeout(this._speakTimer);
            this._speakTimer = null;
            this._activeUtteranceId = '';
            this._setSpeaking(false, 'error');
          } else {
            return completion || { ok: true, backend: 'android-native', id: this._activeUtteranceId };
          }
        } catch (e) {
          if (this._speakSeq === mySeq) {
            clearTimeout(this._speakTimer);
            this._speakTimer = null;
            this._activeUtteranceId = '';
            this._setSpeaking(false, 'error');
          }
        }
      }

      // 2. Navigateur speechSynthesis
      if (this.backend === 'web-speech' && typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          const utt = new window.SpeechSynthesisUtterance(clean);
          utt.lang = lang;
          utt.rate = rate;
          utt.pitch = pitch;
          const allVoices = window.speechSynthesis.getVoices() || [];
          let chosen = null;
          if (voiceURI) chosen = allVoices.find(v => v.voiceURI === voiceURI || v.name === voiceURI) || null;
          if (!chosen) chosen = allVoices.find(v => /^fr[-_]?FR/i.test(v.lang || '')) || allVoices.find(v => /^fr/i.test(v.lang || '')) || null;
          if (chosen) utt.voice = chosen;

          const estMs = Math.max(850, Math.min(12000, Math.round((clean.length * 65) / rate) + 450));
          const startedAt = Date.now();
          let started = false;
          this._setSpeaking(true);
          const webSeq = this._speakSeq;
          this._speakTimer = setTimeout(() => this._setSpeaking(false, 'timeout'), completion ? Math.max(15000, estMs*2) : estMs);
          utt.onstart = () => { if (webSeq !== this._speakSeq) return; started = true; this._setSpeaking(true); };
          utt.onend = () => { if (webSeq !== this._speakSeq) return; clearTimeout(this._speakTimer); this._setSpeaking(false); };
          utt.onerror = () => {
            if (webSeq !== this._speakSeq) return;
            if (completion) { clearTimeout(this._speakTimer); this._setSpeaking(false,'error'); return; }
            clearTimeout(this._speakTimer);
            if (!started && (Date.now() - startedAt) < 250) {
              if (beepFallback) this.playExpressiveBeep(mood, o.da, o.na);
              const fallbackDur = Math.max(650, Math.min(2600, clean.length * 36));
              this._setSpeaking(true);
              this._speakTimer = setTimeout(() => this._setSpeaking(false), fallbackDur);
            } else {
              this._setSpeaking(false);
            }
          };
          window.speechSynthesis.speak(utt);
          return completion || { ok: true, backend: 'web-speech' };
        } catch (e) {
          this._setSpeaking(false);
        }
      }

      if (completion) {
        this._setSpeaking(false, 'unavailable');
        return {ok:false, reason:'unavailable'};
      }
      // 3. Repli gracieux : bip expressif Web Audio + animation bouche courte
      const beeped = beepFallback ? this.playExpressiveBeep(mood, o.da, o.na) : false;
      this._setSpeaking(true);
      const dur = Math.max(550, Math.min(2600, clean.length * 36));
      this._speakTimer = setTimeout(() => this._setSpeaking(false), dur);
      return { ok: true, backend: beeped ? 'web-audio-beep' : 'text-only' };
    }
  }

  /* =========================================================================
   * 9b. GremlinMic (v1.17) — Écoute microphone hybride Android natif / Web
   *     - Mode « dialogue » : reconnaissance vocale FR (SpeechRecognizer / Web Speech)
   *     - Mode « ambient »  : énergie sonore locale (AudioRecord / Web Audio AnalyserNode)
   *     - Anti-écho / anti-larsen automatique pendant la parole TTS du Gremlin
   *     - OFF par défaut au démarrage, zéro enregistrement audio sur disque
   * ========================================================================= */
  class GremlinMic {
    constructor(opts) {
      const o = opts || {};
      this.state = 'idle'; // 'idle' | 'listening' | 'processing' | 'paused_tts' | 'error'
      this.mode = o.mode === 'ambient' ? 'ambient' : 'dialogue';
      this.continuous = o.continuous === true;
      this.pauseOnTTS = o.pauseOnTTS !== false;
      this.lang = typeof o.lang === 'string' && o.lang.trim() ? o.lang.trim() : 'fr-FR';
      this.echoCooldownMs = Number.isFinite(o.echoCooldownMs) ? Math.max(200, o.echoCooldownMs) : 750;
      this.backend = 'none'; // 'android-native' | 'web-speech' | 'web-audio' | 'none'
      this.lastError = '';
      this.lastTranscript = '';
      this.lastInterim = '';
      this.level = 0;
      this.actualMode = 'idle';
      this.diagnostics = {
        recognitionAvailable: null,
        onDeviceAvailable: null,
        intentAvailable: null,
        audioRecordAvailable: null,
        speechFallback: false,
        lastNativeEvent: 'idle',
        lastErrorCode: '',
        rmsSeen: false
      };
      this._lastPartialText = '';
      this._lastPartialAt = 0;
      this._finalEmittedForTurn = false;

      this.onStateChange = typeof o.onStateChange === 'function' ? o.onStateChange : null;
      this.onLevel = typeof o.onLevel === 'function' ? o.onLevel : null;
      this.onTranscript = typeof o.onTranscript === 'function' ? o.onTranscript : null;
      this.onSoundEvent = typeof o.onSoundEvent === 'function' ? o.onSoundEvent : null;
      this.onEchoDropped = typeof o.onEchoDropped === 'function' ? o.onEchoDropped : null;
      this._now = typeof o.now === 'function' ? o.now : () => Date.now();
      this._voice = o.voice || null;

      this._nativePlugin = o.nativePlugin !== undefined ? o.nativePlugin : this._detectNativePlugin();
      this._nativeListenersAttached = false;
      this._webRec = null;
      this._webStream = null;
      this._webAudioCtx = null;
      this._webAnalyser = null;
      this._webMeterTimer = null;
      this._webBaseline = 0.04;
      this._webLastSoundEventAt = 0;
      this._resumeTimer = null;
      this._webRestartTimer = null;
      this._resumeAfterTTS = false;
      this._pendingStartAfterTTS = false;
      this._webEmitEvents = false;
      this._ttsSpeaking = false;
      this._ttsEndedAt = 0;
      this._lastTTSText = '';
      this._echoDroppedCount = 0;
      this._wantListening = false;
      this._reconnecting = false;
      this._jsReconnectTimer = null;
      this._jsReconnectUsed = false;
      this._ttsWatchdogTimer = null;

      this._detectBackend();
    }

    _detectNativePlugin() {
      try {
        if (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.GremlinNative) {
          return window.Capacitor.Plugins.GremlinNative;
        }
      } catch (e) {}
      return null;
    }

    _detectBackend() {
      if (this._nativePlugin && typeof this._nativePlugin.startListening === 'function') {
        this.backend = 'android-native';
        return;
      }
      const hasWebSpeech = typeof window !== 'undefined' &&
        (typeof window.SpeechRecognition === 'function' || typeof window.webkitSpeechRecognition === 'function');
      const hasWebAudio = typeof navigator !== 'undefined' &&
        navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
      if (hasWebSpeech) {
        this.backend = 'web-speech';
      } else if (hasWebAudio) {
        this.backend = 'web-audio';
      } else {
        this.backend = 'none';
      }
    }

    getBackendLabel() {
      if (this.backend === 'android-native') return 'Micro Android natif';
      if (this.backend === 'web-speech') return 'Micro navigateur (Web Speech)';
      if (this.backend === 'web-audio') return 'Micro navigateur (énergie sonore)';
      return 'Micro indisponible dans ce navigateur';
    }

    getDiagnostics() {
      return Object.assign({}, this.diagnostics, {
        backend: this.backend,
        actualMode: this.actualMode,
        echoDroppedCount: this._echoDroppedCount
      });
    }

    getStatus() {
      return {
        state: this.state,
        mode: this.mode,
        actualMode: this.actualMode,
        continuous: this.continuous,
        pauseOnTTS: this.pauseOnTTS,
        lang: this.lang,
        backend: this.backend,
        label: this.getBackendLabel(),
        listening: this.state === 'listening' || this.state === 'processing',
        level: this.level,
        lastTranscript: this.lastTranscript,
        lastInterim: this.lastInterim,
        lastError: this.lastError,
        echoDroppedCount: this._echoDroppedCount,
        reconnecting: !!this._reconnecting,
        diagnostics: this.getDiagnostics()
      };
    }

    setOptions(patch) {
      if (!patch || typeof patch !== 'object') return this.getStatus();
      if (patch.mode !== undefined) this.mode = patch.mode === 'ambient' ? 'ambient' : 'dialogue';
      if (patch.continuous !== undefined) this.continuous = !!patch.continuous;
      if (patch.pauseOnTTS !== undefined) this.pauseOnTTS = !!patch.pauseOnTTS;
      if (patch.lang !== undefined && typeof patch.lang === 'string' && patch.lang.trim()) {
        this.lang = patch.lang.trim().slice(0, 16);
      }
      return this.getStatus();
    }

    _setState(nextState, info) {
      const meta = info && typeof info === 'object' ? info : {};
      const errMsg = nextState === 'error' ? String(meta.error || meta.message || 'Erreur micro') : (meta.error ? String(meta.error) : '');
      if (nextState === 'error') this.lastError = errMsg;
      else if (nextState === 'listening' || nextState === 'idle') this.lastError = meta.message ? String(meta.message) : '';
      const changed = this.state !== nextState || !!meta.forceEmit;
      this.state = nextState;
      if (nextState === 'idle' || nextState === 'paused_tts' || nextState === 'error') {
        this.level = 0;
        if (this.onLevel) try { this.onLevel({ norm: 0, db: -60, rms: 0 }); } catch (e) {}
      }
      if (changed && this.onStateChange) {
        try { this.onStateChange(this.getStatus(), meta); } catch (e) {}
      }
    }

    static normalizeEchoText(text) {
      return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    isLikelyEcho(text, nowTs) {
      const now = Number.isFinite(nowTs) ? nowTs : this._now();
      const norm = GremlinMic.normalizeEchoText(text);
      if (!norm) return true;
      if (this.pauseOnTTS && (this._ttsSpeaking || this.state === 'paused_tts')) {
        return true;
      }
      const refText = this._lastTTSText || (this._voice && this._voice.lastSpokenText) || '';
      const refEndedAt = Math.max(this._ttsEndedAt || 0, (this._voice && this._voice.lastSpokenEndedAt) || 0);
      if (!refText || !refEndedAt) return false;
      const dt = now - refEndedAt;
      if (dt < 0 || dt > (this.echoCooldownMs + 2200)) return false;
      if (dt < Math.min(250, this.echoCooldownMs)) return true;

      const refNorm = GremlinMic.normalizeEchoText(refText);
      if (!refNorm) return false;
      if (norm === refNorm) return true;

      // Ne jamais rejeter une réponse courte courante (« bonjour », « salut », « oui », « non », « merci », « coucou », « ça va »)
      const shortReplyWhitelist = /^(oui|non|bonjour|salut|coucou|bonsoir|merci|ca va|super|ok|d accord|bravo|stop|dors)$/;
      if (shortReplyWhitelist.test(norm) && dt >= Math.min(250, this.echoCooldownMs)) return false;

      if (norm.length >= 10 && (refNorm.includes(norm) || norm.includes(refNorm))) return true;

      const a = norm.split(' ').filter(w => w.length >= 2);
      const bSet = new Set(refNorm.split(' ').filter(w => w.length >= 2));
      if (a.length < 2 || bSet.size === 0) return false;
      let shared = 0;
      for (let i = 0; i < a.length; i++) {
        if (bSet.has(a[i])) shared++;
      }
      return (shared / a.length) >= 0.70;
    }

    notifyTTSState(isSpeaking, spokenText) {
      const speaking = !!isSpeaking;
      const now = this._now();
      if (typeof spokenText === 'string' && spokenText.trim()) {
        this._lastTTSText = spokenText.trim();
      } else if (this._voice && this._voice.lastSpokenText) {
        this._lastTTSText = this._voice.lastSpokenText;
      }
      this._ttsSpeaking = speaking;

      if (speaking) {
        if (this._resumeTimer) { clearTimeout(this._resumeTimer); this._resumeTimer = null; }
        if (this._jsReconnectTimer) { clearTimeout(this._jsReconnectTimer); this._jsReconnectTimer = null; }
        if (this._ttsWatchdogTimer) { clearTimeout(this._ttsWatchdogTimer); this._ttsWatchdogTimer = null; }
        this._reconnecting = false;
        if (this.pauseOnTTS && (this.state === 'listening' || this.state === 'processing' || this._wantListening)) {
          this._resumeAfterTTS = true;
          this._stopBackendOnly();
          this._setState('paused_tts', { message: 'En pause pendant la parole' });
          // Garde-fou anti-blocage si le moteur TTS Android n'envoie jamais onDone
          this._ttsWatchdogTimer = setTimeout(() => {
            this._ttsWatchdogTimer = null;
            if (this._ttsSpeaking && this.state === 'paused_tts') {
              this.notifyTTSState(false);
            }
          }, 14000);
        }
      } else {
        if (this._ttsWatchdogTimer) { clearTimeout(this._ttsWatchdogTimer); this._ttsWatchdogTimer = null; }
        this._ttsEndedAt = now;
        if (this.state === 'paused_tts') {
          if (this._resumeTimer) { clearTimeout(this._resumeTimer); this._resumeTimer = null; }
          if (this._resumeAfterTTS && (this.continuous || this.mode === 'ambient' || this._pendingStartAfterTTS)) {
            this._resumeTimer = setTimeout(() => {
              this._resumeTimer = null;
              if (this.state === 'paused_tts' && !this._ttsSpeaking && this._wantListening) {
                this._resumeAfterTTS = false;
                this._pendingStartAfterTTS = false;
                this._startBackendOnly();
              }
            }, this.echoCooldownMs);
          } else {
            this._resumeAfterTTS = false;
            this._pendingStartAfterTTS = false;
            this._wantListening = false;
            this._setState('idle');
          }
        }
      }
    }

    processLevel(ev) {
      const norm = clamp(Number(ev && ev.norm) || 0, 0, 1);
      this.level = round4(norm);
      if ((ev && ev.hasRms) || norm > 0.01) {
        this.diagnostics.rmsSeen = true;
      }
      if (this.onLevel) {
        try {
          this.onLevel({
            norm: this.level,
            rms: Number(ev && ev.rms) || 0,
            peak: Number(ev && ev.peak !== undefined ? ev.peak : norm) || 0,
            db: Number(ev && ev.db !== undefined ? ev.db : -60),
            zcr: Number(ev && ev.zcr) || 0,
            activity: (ev && ev.activity) || (norm < 0.12 ? 'silence' : (norm < 0.32 ? 'murmur' : (norm < 0.65 ? 'speech' : 'loud')))
          });
        } catch (e) {}
      }
    }

    processSoundEvent(ev) {
      if (this.pauseOnTTS && (this._ttsSpeaking || this.state === 'paused_tts')) return false;
      if (this.onSoundEvent) {
        try { this.onSoundEvent(ev); } catch (e) {}
      }
      return true;
    }

    processTranscript(text, isFinal, meta) {
      const clean = String(text || '').replace(/\s+/g, ' ').trim();
      if (!clean) return { accepted: false, reason: 'empty' };
      const now = (meta && Number.isFinite(meta.now)) ? meta.now : this._now();
      if (this.isLikelyEcho(clean, now)) {
        this._echoDroppedCount++;
        if (this.onEchoDropped) {
          try { this.onEchoDropped({ text: clean, count: this._echoDroppedCount }); } catch (e) {}
        }
        return { accepted: false, reason: 'echo', text: clean };
      }
      if (isFinal) {
        this.lastTranscript = clean;
        this.lastInterim = '';
        this._lastPartialText = '';
        this._finalEmittedForTurn = true;
      } else {
        this.lastInterim = clean;
        this._lastPartialText = clean;
        this._lastPartialAt = now;
        this._finalEmittedForTurn = false;
      }
      const source = (meta && typeof meta.source === 'string') ? meta.source : '';
      const promotedFromPartial = !!(meta && meta.promotedFromPartial);
      if (this.onTranscript) {
        try {
          this.onTranscript({
            text: clean,
            isFinal: !!isFinal,
            source,
            promotedFromPartial,
            confidence: meta && Number.isFinite(meta.confidence) ? meta.confidence : (isFinal ? 0.8 : 0.5),
            alternatives: Array.isArray(meta && meta.alternatives) ? meta.alternatives : [clean]
          });
        } catch (e) {}
      }
      return { accepted: true, isFinal: !!isFinal, text: clean, source, promotedFromPartial };
    }

    _attachNativeListeners() {
      if (this._nativeListenersAttached || !this._nativePlugin || typeof this._nativePlugin.addListener !== 'function') return;
      this._nativeListenersAttached = true;
      try {
        this._nativePlugin.addListener('micLevel', (ev) => {
          if (this.state === 'listening' || this.state === 'processing') this.processLevel(ev);
        });
        this._nativePlugin.addListener('micResult', (ev) => {
          if (!ev) return;
          this.processTranscript(ev.text, !!ev.isFinal, ev);
        });
        this._nativePlugin.addListener('micSoundEvent', (ev) => {
          if (ev) this.processSoundEvent(ev);
        });
        this._nativePlugin.addListener('micState', (ev) => {
          if (!ev || !ev.state) return;
          if (ev.mode) this.actualMode = String(ev.mode);
          if (ev.speechFallback !== undefined) this.diagnostics.speechFallback = !!ev.speechFallback;
          if (ev.lastNativeEvent) this.diagnostics.lastNativeEvent = String(ev.lastNativeEvent);
          if (ev.rmsSeen !== undefined) this.diagnostics.rmsSeen = !!ev.rmsSeen;
          if (ev.code) this.diagnostics.lastErrorCode = String(ev.code);
          // Pendant la parole TTS (paused_tts), ignorer tous les événements natifs tardifs (idle, reconnecting, error…)
          if (this.state === 'paused_tts' || (this.pauseOnTTS && this._ttsSpeaking)) return;
          const code = ev.code ? String(ev.code) : '';
          if (/^reconnecting_(10|11)$/.test(code)) {
            this._reconnecting = true;
            this._wantListening = true;
            this._setState('listening', ev);
            return;
          }
          if (ev.state === 'listening' || ev.state === 'processing') this._reconnecting = false;
          const rescueEligible = (ev.state === 'idle' || ev.state === 'error')
            && (!ev.code || /speech_6|speech_7|speech_1[01]|speech_timeout|no_match/i.test(String(ev.code)));
          if (rescueEligible && !this._finalEmittedForTurn && this._lastPartialText && (this._now() - this._lastPartialAt) <= 6000) {
            const rescued = this._lastPartialText;
            this._lastPartialText = '';
            this.processTranscript(rescued, true, { promotedFromPartial: true, source: 'partial_rescue' });
          }
          if (ev.state === 'idle' && !this.continuous) this._wantListening = false;
          if (ev.state === 'error' && this.continuous && this._wantListening && !this._ttsSpeaking && /^speech_1[01]$/.test(code)) {
            if (!this._jsReconnectUsed) {
              this._jsReconnectUsed = true;
              this._reconnecting = true;
              this._setState('listening', {
                code: code === 'speech_10' ? 'reconnecting_10' : 'reconnecting_11',
                message: 'Reconnexion vocale…',
                forceEmit: true
              });
              if (this._jsReconnectTimer) clearTimeout(this._jsReconnectTimer);
              this._jsReconnectTimer = setTimeout(() => {
                this._jsReconnectTimer = null;
                if (this._wantListening && this.continuous && !this._ttsSpeaking && this.state !== 'paused_tts') {
                  this._startBackendOnly();
                }
              }, 1200);
              return;
            }
          }
          if (ev.state === 'error') {
            this._wantListening = false;
            this._reconnecting = false;
          }
          this._setState(ev.state, ev);
        });
      } catch (e) {}
    }

    async _startBackendOnly() {
      if (this.backend === 'android-native' && this._nativePlugin) {
        this._attachNativeListeners();
        try {
          const st = typeof this._nativePlugin.micStatus === 'function' ? await this._nativePlugin.micStatus() : { hasPermission: true };
          this._absorbNativeStatus(st);
          if (!this._wantListening) return { ok: false, cancelled: true };
          if (st && st.hasPermission === false && typeof this._nativePlugin.requestMicPermission === 'function') {
            const req = await this._nativePlugin.requestMicPermission();
            this._absorbNativeStatus(req);
            if (!this._wantListening) return { ok: false, cancelled: true };
            if (!req || req.hasPermission === false) {
              this._wantListening = false;
              this._setState('error', { error: 'Permission microphone refusée' });
              return { ok: false, error: 'Permission microphone refusée' };
            }
          }
          this._lastPartialText = '';
          this._finalEmittedForTurn = false;
          this.diagnostics.lastErrorCode = '';
          this.diagnostics.rmsSeen = false;
          const res = await this._nativePlugin.startListening({
            lang: this.lang,
            continuous: this.continuous,
            energyOnly: this.mode === 'ambient'
          });
          this._absorbNativeStatus(res);
          if (!this._wantListening) {
            if (typeof this._nativePlugin.stopListening === 'function') {
              try { this._nativePlugin.stopListening(); } catch (e) {}
            }
            return { ok: false, cancelled: true };
          }
          if (!res || res.ok === false) {
            const err = (res && res.error) || 'Impossible de démarrer le micro';
            this._wantListening = false;
            this._setState('error', { error: err });
            return { ok: false, error: err };
          }
          const actualMode = (res && res.mode) || (this.mode === 'ambient' ? 'ambient' : 'speech');
          this.actualMode = actualMode;
          const isFallback = actualMode === 'ambient_fallback' || !!(res && res.speechFallback);
          this.diagnostics.speechFallback = isFallback;
          this._setState('listening', isFallback ? { code: 'ambient_fallback', mode: actualMode, speechFallback: true } : { mode: actualMode });
          return { ok: true, backend: 'android-native', mode: actualMode, speechFallback: isFallback };
        } catch (e) {
          const err = 'Erreur micro Android : ' + (e && e.message ? e.message : String(e));
          this._wantListening = false;
          this._setState('error', { error: err });
          return { ok: false, error: err };
        }
      }

      if (this.mode === 'ambient') {
        return this._startWebAudioAmbient();
      }

      if (this.backend === 'web-speech' && typeof window !== 'undefined') {
        return this._startWebSpeech();
      }

      if (this.backend === 'web-audio') {
        return this._startWebAudioAmbient();
      }

      const msg = 'Micro indisponible dans ce navigateur';
      this._wantListening = false;
      this._setState('error', { error: msg });
      return { ok: false, error: msg };
    }

    async _startWebSpeech() {
      const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
      if (typeof SR !== 'function') {
        const msg = 'Reconnaissance vocale indisponible dans ce navigateur';
        this._wantListening = false;
        this._setState('error', { error: msg });
        return { ok: false, error: msg };
      }
      try {
        this._stopWebSpeechOnly();
        const rec = new SR();
        rec.lang = this.lang;
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 3;
        rec.onstart = () => {
          if (this._wantListening && this.state !== 'paused_tts') this._setState('listening');
        };
        rec.onresult = (ev) => {
          if (!ev || !ev.results) return;
          let interim = '';
          for (let i = ev.resultIndex || 0; i < ev.results.length; i++) {
            const r = ev.results[i];
            if (!r || !r[0]) continue;
            const txt = String(r[0].transcript || '').trim();
            if (r.isFinal) {
              this.processTranscript(txt, true, { confidence: r[0].confidence });
            } else {
              interim += (interim ? ' ' : '') + txt;
            }
          }
          if (interim) this.processTranscript(interim, false, { confidence: 0.5 });
        };
        rec.onerror = (ev) => {
          const code = ev && ev.error ? String(ev.error) : 'unknown';
          if (code === 'aborted') return;
          if (this.continuous && this._wantListening && (code === 'no-speech' || code === 'audio-capture')) {
            return;
          }
          this._wantListening = false;
          this._stopWebAudioOnly();
          const map = {
            'not-allowed': 'Permission microphone refusée',
            'service-not-allowed': 'Service vocal refusé par le navigateur',
            'no-speech': 'Aucune parole détectée',
            'network': 'Réseau indisponible pour la dictée',
            'audio-capture': 'Aucun microphone détecté'
          };
          this._setState('error', { error: map[code] || ('Erreur micro (' + code + ')') });
        };
        rec.onend = () => {
          if (this.state === 'paused_tts') return;
          if (this._wantListening && this.continuous && this.state !== 'error') {
            if (this._webRestartTimer) clearTimeout(this._webRestartTimer);
            this._webRestartTimer = setTimeout(() => {
              this._webRestartTimer = null;
              if (this._wantListening && this.continuous && this.state !== 'paused_tts' && !this._ttsSpeaking) {
                this._startWebSpeech();
              }
            }, 320);
          } else if (this.state !== 'error') {
            this._wantListening = false;
            this._stopWebAudioOnly();
            this._setState('idle');
          }
        };
        this._webRec = rec;
        rec.start();
        this._setState('listening');
        // VU-mètre web optionnel si getUserMedia est disponible (silencieux en cas de refus)
        this._startWebAudioOnly(false).catch(() => {});
        return { ok: true, backend: 'web-speech', mode: 'dialogue' };
      } catch (e) {
        const err = 'Impossible de démarrer la reconnaissance vocale : ' + (e && e.message ? e.message : String(e));
        this._wantListening = false;
        this._setState('error', { error: err });
        return { ok: false, error: err };
      }
    }

    async _startWebAudioOnly(emitEvents) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        return { ok: false, error: 'Microphone Web Audio indisponible' };
      }
      this._webEmitEvents = !!emitEvents;
      if (this._webStream) return { ok: true };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!this._wantListening) {
        stream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
        return { ok: false, error: 'Annulé' };
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (typeof AC !== 'function') {
        stream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
        return { ok: false, error: 'AudioContext indisponible' };
      }
      const ctx = new AC();
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') ctx.resume().catch(() => {});
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      src.connect(analyser);
      this._webStream = stream;
      this._webAudioCtx = ctx;
      this._webAnalyser = analyser;
      this._webBaseline = 0.04;
      const buf = new Float32Array(analyser.fftSize);
      this._webMeterTimer = setInterval(() => {
        if (!this._webAnalyser || (this.state !== 'listening' && this.state !== 'processing')) return;
        this._webAnalyser.getFloatTimeDomainData(buf);
        let sumSq = 0;
        let peak = 0;
        let zc = 0;
        for (let i = 0; i < buf.length; i++) {
          const s = buf[i];
          const a = Math.abs(s);
          if (a > peak) peak = a;
          sumSq += s * s;
          if (i > 0 && ((buf[i - 1] >= 0 && s < 0) || (buf[i - 1] < 0 && s >= 0))) zc++;
        }
        const rms = Math.sqrt(sumSq / buf.length);
        const db = 20 * Math.log10(Math.max(rms, 1e-5));
        const norm = clamp((db + 55) / 50, 0, 1);
        const zcr = zc / buf.length;
        this.processLevel({ rms, peak, db, norm, zcr });
        if (this._webEmitEvents) {
          const now = this._now();
          const thr = Math.max(0.42, this._webBaseline + 0.24);
          if (norm > thr && (now - this._webLastSoundEventAt) > 1200) {
            this._webLastSoundEventAt = now;
            const kind = peak > 0.72 ? 'clap' : (zcr > 0.18 ? 'sharp' : 'voice');
            this.processSoundEvent({ norm, peak, db, zcr, kind, ts: now });
          }
          this._webBaseline = this._webBaseline * 0.94 + norm * 0.06;
        }
      }, 100);
      return { ok: true };
    }

    async _startWebAudioAmbient() {
      try {
        const res = await this._startWebAudioOnly(true);
        if (!res.ok) {
          this._wantListening = false;
          this._setState('error', { error: res.error || 'Micro indisponible' });
          return res;
        }
        this._setState('listening');
        return { ok: true, backend: 'web-audio', mode: 'ambient' };
      } catch (e) {
        const err = (e && e.name === 'NotAllowedError')
          ? 'Permission microphone refusée'
          : 'Micro ambiant indisponible : ' + (e && e.message ? e.message : String(e));
        this._wantListening = false;
        this._setState('error', { error: err });
        return { ok: false, error: err };
      }
    }

    _stopWebSpeechOnly() {
      if (this._webRestartTimer) { clearTimeout(this._webRestartTimer); this._webRestartTimer = null; }
      if (this._webRec) {
        try { this._webRec.onend = null; this._webRec.onerror = null; this._webRec.abort(); } catch (e) {}
        this._webRec = null;
      }
    }

    _stopWebAudioOnly() {
      if (this._webMeterTimer) { clearInterval(this._webMeterTimer); this._webMeterTimer = null; }
      if (this._webStream) {
        try { this._webStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} }); } catch (e) {}
        this._webStream = null;
      }
      if (this._webAudioCtx) {
        try { this._webAudioCtx.close(); } catch (e) {}
        this._webAudioCtx = null;
      }
      this._webAnalyser = null;
    }

    _stopBackendOnly() {
      this._stopWebSpeechOnly();
      this._stopWebAudioOnly();
      if (this.backend === 'android-native' && this._nativePlugin && typeof this._nativePlugin.stopListening === 'function') {
        try { this._nativePlugin.stopListening(); } catch (e) {}
      }
    }

    async start(opts) {
      if (opts) this.setOptions(opts);
      this._wantListening = true;
      this._reconnecting = false;
      this._jsReconnectUsed = false;
      if (this._jsReconnectTimer) { clearTimeout(this._jsReconnectTimer); this._jsReconnectTimer = null; }
      this.lastError = '';
      if (this.pauseOnTTS && this._ttsSpeaking) {
        this._resumeAfterTTS = true;
        this._pendingStartAfterTTS = true;
        this._setState('paused_tts', { message: 'En attente de fin de parole…' });
        return { ok: true, state: 'paused_tts' };
      }
      return this._startBackendOnly();
    }

    _absorbNativeStatus(st) {
      if (!st || typeof st !== 'object') return;
      if (st.recognitionAvailable !== undefined) this.diagnostics.recognitionAvailable = !!st.recognitionAvailable;
      if (st.onDeviceAvailable !== undefined) this.diagnostics.onDeviceAvailable = !!st.onDeviceAvailable;
      if (st.intentAvailable !== undefined) this.diagnostics.intentAvailable = !!st.intentAvailable;
      if (st.audioRecordAvailable !== undefined) this.diagnostics.audioRecordAvailable = !!st.audioRecordAvailable;
      if (st.speechFallback !== undefined) this.diagnostics.speechFallback = !!st.speechFallback;
      if (st.lastNativeEvent) this.diagnostics.lastNativeEvent = String(st.lastNativeEvent);
      if (st.rmsSeen !== undefined) this.diagnostics.rmsSeen = !!st.rmsSeen;
      if (st.mode) this.actualMode = String(st.mode);
    }

    async probeStatus() {
      if (this.backend === 'android-native' && this._nativePlugin && typeof this._nativePlugin.micStatus === 'function') {
        try {
          const st = await this._nativePlugin.micStatus();
          this._absorbNativeStatus(st);
        } catch (e) {}
      }
      return this.getStatus();
    }

    async recognizeOnceIntent(opts) {
      const lang = (opts && opts.lang) || this.lang;
      if (this.backend === 'android-native' && this._nativePlugin && typeof this._nativePlugin.recognizeOnceIntent === 'function') {
        this._attachNativeListeners();
        await this.stop();
        try {
          const res = await this._nativePlugin.recognizeOnceIntent({ lang });
          if (res && res.ok && res.text) {
            this.actualMode = 'intent';
            this.diagnostics.lastNativeEvent = 'intent_final';
            const processed = this.processTranscript(res.text, true, {
              source: 'intent',
              confidence: 0.9,
              alternatives: Array.isArray(res.alternatives) ? res.alternatives : [res.text]
            });
            return Object.assign({ ok: true, source: 'intent' }, processed);
          }
          if (res && res.cancelled) {
            this.diagnostics.lastNativeEvent = 'intent_cancel';
            return { ok: false, cancelled: true };
          }
          const err = (res && res.error) || 'Dictée système indisponible';
          this.diagnostics.lastNativeEvent = 'intent_error';
          return { ok: false, error: err };
        } catch (e) {
          return { ok: false, error: 'Erreur dictée système : ' + (e && e.message ? e.message : String(e)) };
        }
      }
      return { ok: false, error: 'Dictée système disponible uniquement sur Android' };
    }

    async stop() {
      this._wantListening = false;
      this._reconnecting = false;
      if (this._jsReconnectTimer) { clearTimeout(this._jsReconnectTimer); this._jsReconnectTimer = null; }
      if (this._ttsWatchdogTimer) { clearTimeout(this._ttsWatchdogTimer); this._ttsWatchdogTimer = null; }
      this._resumeAfterTTS = false;
      this._pendingStartAfterTTS = false;
      this._lastPartialText = '';
      if (this._resumeTimer) { clearTimeout(this._resumeTimer); this._resumeTimer = null; }
      this._stopBackendOnly();
      this.actualMode = 'idle';
      this._setState('idle');
      return { ok: true, state: 'idle' };
    }
  }

  /* =========================================================================
   * 10. NeuroSaveManager (v1.5) — Sauvegarde automatique multi-couches & intégrité
   *     Couche 1 : IndexedDB (neurocore-db / snapshots)
   *     Couche 2 : localStorage (miroir rapide + rétro-compat neurocore_brain_v1)
   *     Couche 3 : Fichier interne Android natif (GremlinNativePlugin, atomique)
   *     Rotation current -> backup_1 -> backup_2 -> backup_3, checksum FNV-1a,
   *     garde anti-écrasement vide et récupération automatique si current corrompu.
   * ========================================================================= */
  function computeChecksum(str) {
    const s = String(str || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('00000000' + (h >>> 0).toString(16)).slice(-8);
  }

  class NeuroSaveManager {
    constructor(engine, opts) {
      const o = opts || {};
      this.engine = engine;
      this.dbName = o.dbName || 'neurocore-db';
      this.storeName = o.storeName || 'snapshots';
      this.lsPrefix = o.lsPrefix || 'neurocore_snap_';
      this.legacyLsKey = o.legacyLsKey || 'neurocore_brain_v1';
      this.debounceMs = o.debounceMs !== undefined ? o.debounceMs : 1200;
      this.periodicMs = o.periodicMs !== undefined ? o.periodicMs : 30000;
      this.keys = ['current', 'backup_1', 'backup_2', 'backup_3'];
      this.onStatusChange = typeof o.onStatusChange === 'function' ? o.onStatusChange : null;

      this._injectedNative = o.nativePlugin || null;
      this.externalMirrorMinMs = o.externalMirrorMinMs !== undefined ? o.externalMirrorMinMs : 60000;
      this.externalFilename = o.externalFilename || 'neurocore-cerveau.json';
      // Adaptateurs injectables (pour tests Node.js déterministes) ou auto-détectés
      this.adapters = o.adapters || this._createDefaultAdapters(o.nativePlugin);

      this.dirty = false;
      this.isRestoring = false;
      this._bootRestorePromise = null;
      this._debounceTimer = null;
      this._periodicTimer = null;
      this._saving = false;
      this._lastChecksum = null;
      this._lastSavedAt = null;
      this._lastExternalSaveAt = 0;
      this._lastExternalStatus = null;
      this._extMetaLsKey = o.extMetaLsKey || 'neurocore_ext_backup_meta_v1';
      this._lastExternalMeta = this._loadExternalMeta();
      if (this._lastExternalMeta && this._lastExternalMeta.ok && this._lastExternalMeta.time) {
        this._lastExternalSaveAt = this._lastExternalMeta.time;
      }
      this._lastLayers = [];
      this._lastRecovery = null;
    }

    _getNativePlugin() {
      if (this._injectedNative) return this._injectedNative;
      try {
        if (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.GremlinNative) {
          return window.Capacitor.Plugins.GremlinNative;
        }
      } catch (e) {}
      return null;
    }

    _createDefaultAdapters(injectedNative) {
      const list = [];
      // Couche Android native dynamique (v1.14 : détecte aussi un pont Capacitor chargé tardivement)
      const getNative = () => injectedNative || this._getNativePlugin();
      list.push({
        name: 'native',
        label: 'Android natif',
        available: () => {
          const np = getNative();
          return !!(np && typeof np.saveBackup === 'function' && typeof np.loadBackup === 'function');
        },
        put: async (key, json) => {
          const np = getNative();
          if (!np || typeof np.saveBackup !== 'function') return false;
          await np.saveBackup({ key, content: json, json });
          return true;
        },
        get: async (key) => {
          const np = getNative();
          if (!np || typeof np.loadBackup !== 'function') return null;
          const res = await np.loadBackup({ key });
          if (!res || !res.found) return null;
          if (typeof res.content === 'string') return res.content;
          if (typeof res.json === 'string') return res.json;
          return null;
        },
        remove: async (key) => {
          const np = getNative();
          if (np && typeof np.deleteBackup === 'function') await np.deleteBackup({ key });
        }
      });

      // Couche IndexedDB
      if (typeof indexedDB !== 'undefined') {
        const dbName = this.dbName;
        const storeName = this.storeName;
        let dbPromise = null;
        const openDb = () => {
          if (dbPromise) return dbPromise;
          dbPromise = new Promise((resolve, reject) => {
            try {
              const req = indexedDB.open(dbName, 1);
              req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(storeName)) {
                  db.createObjectStore(storeName);
                }
              };
              req.onsuccess = () => resolve(req.result);
              req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
            } catch (e) { reject(e); }
          });
          return dbPromise;
        };
        list.push({
          name: 'idb',
          label: 'IndexedDB',
          available: () => true,
          put: async (key, json) => {
            const db = await openDb();
            return new Promise((resolve, reject) => {
              const tx = db.transaction(storeName, 'readwrite');
              tx.objectStore(storeName).put(json, key);
              tx.oncomplete = () => resolve(true);
              tx.onerror = () => reject(tx.error || new Error('IDB put error'));
            });
          },
          get: async (key) => {
            const db = await openDb();
            return new Promise((resolve, reject) => {
              const tx = db.transaction(storeName, 'readonly');
              const req = tx.objectStore(storeName).get(key);
              req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
              req.onerror = () => reject(req.error || new Error('IDB get error'));
            });
          },
          remove: async (key) => {
            const db = await openDb();
            return new Promise((resolve, reject) => {
              const tx = db.transaction(storeName, 'readwrite');
              tx.objectStore(storeName).delete(key);
              tx.oncomplete = () => resolve(true);
              tx.onerror = () => reject(tx.error || new Error('IDB delete error'));
            });
          }
        });
      }

      // Couche localStorage (miroir synchrone rapide)
      if (typeof localStorage !== 'undefined') {
        const prefix = this.lsPrefix;
        const legacyKey = this.legacyLsKey;
        list.push({
          name: 'ls',
          label: 'localStorage',
          sync: true,
          available: () => true,
          put: async (key, json) => {
            localStorage.setItem(prefix + key, json);
            if (key === 'current') {
              try {
                const parsed = JSON.parse(json);
                if (parsed && parsed.payload) {
                  localStorage.setItem(legacyKey, JSON.stringify(parsed.payload));
                }
              } catch (e) {}
            }
            return true;
          },
          putSync: (key, json) => {
            try {
              localStorage.setItem(prefix + key, json);
              if (key === 'current') {
                const parsed = JSON.parse(json);
                if (parsed && parsed.payload) localStorage.setItem(legacyKey, JSON.stringify(parsed.payload));
              }
              return true;
            } catch (e) { return false; }
          },
          get: async (key) => {
            const raw = localStorage.getItem(prefix + key);
            if (raw) return raw;
            if (key === 'current') return localStorage.getItem(legacyKey);
            return null;
          },
          remove: async (key) => {
            localStorage.removeItem(prefix + key);
            if (key === 'current') localStorage.removeItem(legacyKey);
          }
        });
      }

      return list;
    }

    _loadExternalMeta() {
      try {
        if (typeof localStorage !== 'undefined') {
          const raw = localStorage.getItem(this._extMetaLsKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed;
          }
        }
      } catch (e) {}
      return null;
    }

    _saveExternalMeta(meta) {
      this._lastExternalMeta = meta;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(this._extMetaLsKey, JSON.stringify(meta));
        }
      } catch (e) {}
    }

    /** Retourne un résumé honnête de la sauvegarde externe (Documents/NeuroCore/ + SAF). */
    getExternalBackupSummary() {
      const np = this._getNativePlugin();
      const available = !!(np && typeof np.saveExternalBackup === 'function');
      if (!available) {
        return {
          state: 'web_only',
          available: false,
          ok: false,
          time: 0,
          sizeBytes: 0,
          target: 'none',
          error: null,
          pillText: 'Ext : Android uniquement'
        };
      }
      const m = this._lastExternalMeta;
      if (m && m.ok && m.time > 0) {
        const hm = new Date(m.time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        const ko = m.sizeBytes > 0 ? Math.max(1, Math.round(m.sizeBytes / 1024)) + ' Ko' : '';
        return {
          state: 'ok',
          available: true,
          ok: true,
          time: m.time,
          sizeBytes: m.sizeBytes || 0,
          target: m.target || 'MediaStore',
          error: null,
          pillText: 'Ext OK · ' + hm + (ko ? ' (' + ko + ')' : '')
        };
      }
      if (m && m.error) {
        return {
          state: 'error',
          available: true,
          ok: false,
          time: m.time || 0,
          sizeBytes: m.sizeBytes || 0,
          target: m.target || 'none',
          error: String(m.error),
          pillText: 'Ext : erreur'
        };
      }
      return {
        state: 'pending',
        available: true,
        ok: false,
        time: 0,
        sizeBytes: 0,
        target: 'none',
        error: null,
        pillText: 'Ext : en attente'
      };
    }

    _emitStatus(state, extra) {
      if (this.onStatusChange) {
        try {
          this.onStatusChange({
            state,
            dirty: this.dirty,
            savedAt: this._lastSavedAt,
            layers: this._lastLayers.slice(),
            recovery: this._lastRecovery,
            externalMeta: this.getExternalBackupSummary(),
            ...(extra || {})
          });
        } catch (e) {}
      }
    }

    static summarizePayload(payload) {
      const p = payload || {};
      const words = p.sequence && Array.isArray(p.sequence.idToToken) ? p.sequence.idToToken.length : 0;
      const patterns = p.pattern && typeof p.pattern.patternsSeen === 'number' ? p.pattern.patternsSeen : 0;
      const webPages = p.web && Array.isArray(p.web.history) ? p.web.history.length : 0;
      const webImages = p.web && Array.isArray(p.web.images) ? p.web.images.length : 0;
      const agentEpisodes = p.agent && typeof p.agent.steps === 'number' ? p.agent.steps : 0;
      const gremlinName = p.gremlin && typeof p.gremlin.name === 'string' ? p.gremlin.name : 'Gizmo-SNN';
      return { words, patterns, webPages, webImages, agentEpisodes, gremlinName, islandTurns: p.island?.turn || 0 };
    }

    static computeRichness(summary) {
      if (!summary) return 0;
      return (summary.islandTurns ? 1 : 0) + (summary.words || 0) +
        (summary.patterns || 0) * 3 +
        (summary.webPages || 0) * 10 +
        (summary.webImages || 0) * 5 +
        Math.floor((summary.agentEpisodes || 0) / 10);
    }

    buildSnapshot(reason) {
      const payload = this.engine.exportBrainObject();
      const canonical = JSON.stringify(payload);
      const checksum = computeChecksum(canonical);
      const summary = NeuroSaveManager.summarizePayload(payload);
      const snap = {
        format: 'neurocore-snapshot',
        version: VERSION,
        savedAt: Date.now(),
        reason: reason || 'auto',
        checksum,
        summary,
        payload
      };
      return { snap, json: JSON.stringify(snap) };
    }

    static validateSnapshot(raw) {
      if (!raw) return { valid: false, reason: 'empty' };
      let obj = raw;
      if (typeof raw === 'string') {
        try { obj = JSON.parse(raw); } catch (e) { return { valid: false, reason: 'json_parse' }; }
      }
      if (!obj || typeof obj !== 'object') return { valid: false, reason: 'not_object' };

      // Format enveloppe v1.5
      if (obj.format === 'neurocore-snapshot') {
        if (!obj.payload || typeof obj.payload !== 'object' || !obj.payload.sequence || !obj.payload.agent) {
          return { valid: false, reason: 'invalid_payload' };
        }
        const canonical = JSON.stringify(obj.payload);
        const expected = computeChecksum(canonical);
        if (typeof obj.checksum !== 'string' || obj.checksum !== expected) {
          return { valid: false, reason: 'checksum_mismatch', expected, got: obj.checksum };
        }
        return {
          valid: true,
          legacy: false,
          savedAt: Number(obj.savedAt) || 0,
          checksum: obj.checksum,
          summary: obj.summary || NeuroSaveManager.summarizePayload(obj.payload),
          reason: obj.reason || 'auto',
          payload: obj.payload,
          snapshot: obj
        };
      }

      // Format brut hérité v1.0–v1.4 (rétro-compatibilité)
      if (obj.sequence && obj.pattern && obj.anomaly && obj.agent) {
        const canonical = JSON.stringify(obj);
        return {
          valid: true,
          legacy: true,
          savedAt: obj.exportedAt ? Date.parse(obj.exportedAt) || 1 : 1,
          checksum: computeChecksum(canonical),
          summary: NeuroSaveManager.summarizePayload(obj),
          reason: 'legacy',
          payload: obj,
          snapshot: obj
        };
      }
      return { valid: false, reason: 'unknown_format' };
    }

    async _readKeyBest(key) {
      let best = null;
      let sawCorrupted = false;
      for (const ad of this.adapters) {
        if (!ad.available()) continue;
        try {
          const raw = await ad.get(key);
          if (!raw) continue;
          const v = NeuroSaveManager.validateSnapshot(raw);
          if (v.valid) {
            if (!best || v.savedAt > best.savedAt) {
              best = { ...v, source: ad.name, sourceLabel: ad.label, bytes: raw.length, raw };
            }
          } else {
            sawCorrupted = true;
          }
        } catch (e) {}
      }
      return { best, sawCorrupted };
    }

    async _writeAllLayers(key, json) {
      const okLayers = [];
      for (const ad of this.adapters) {
        if (!ad.available()) continue;
        try {
          await ad.put(key, json);
          okLayers.push(ad.name);
        } catch (e) {}
      }
      return okLayers;
    }

    async _rotateSnapshots(existingCurrentRaw) {
      if (!existingCurrentRaw) return;
      const b2 = await this._readKeyBest('backup_2');
      const b1 = await this._readKeyBest('backup_1');
      if (b2.best && b2.best.raw) await this._writeAllLayers('backup_3', b2.best.raw);
      if (b1.best && b1.best.raw) await this._writeAllLayers('backup_2', b1.best.raw);
      await this._writeAllLayers('backup_1', existingCurrentRaw);
    }

    markDirty() {
      if (this.isRestoring) return false;
      this.dirty = true;
      this._emitStatus('dirty');
      clearTimeout(this._debounceTimer);
      this._debounceTimer = setTimeout(() => {
        this.flushNow({ reason: 'auto' });
      }, this.debounceMs);
      return true;
    }

    startPeriodicSafetyNet() {
      this.stopPeriodicSafetyNet();
      if (this.periodicMs > 0) {
        this._periodicTimer = setInterval(() => {
          if (this.dirty) this.flushNow({ reason: 'periodic' });
        }, this.periodicMs);
      }
    }

    stopPeriodicSafetyNet() {
      if (this._periodicTimer) {
        clearInterval(this._periodicTimer);
        this._periodicTimer = null;
      }
    }

    /** Flush synchrone rapide (localStorage) pour beforeunload/pagehide, + async complet. */
    flushSyncFallback() {
      if (this.isRestoring || !this.dirty) return false;
      try {
        const { snap, json } = this.buildSnapshot('unload');
        const ls = this.adapters.find(a => a.sync && typeof a.putSync === 'function');
        if (ls) {
          const ok = ls.putSync('current', json);
          if (ok) {
            this._lastSavedAt = snap.savedAt;
            this._lastChecksum = snap.checksum;
          }
          return ok;
        }
      } catch (e) {}
      return false;
    }

    async flushNow(opts) {
      const o = opts || {};
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
      if (this.isRestoring && !o.forceDuringRestore) return { ok: false, reason: 'restoring' };
      if (this._saving) return { ok: false, reason: 'busy' };
      if (!this.dirty && !o.force && !o.forceRotate && this._lastSavedAt > 0 && (o.skipIfClean || o.reason === 'idle' || o.reason === 'periodic' || o.reason === 'auto')) return { ok: true, skipped: true, reason: 'clean' };
      this._saving = true;
      try {
        const { snap, json } = this.buildSnapshot(o.reason || 'auto');
        const newRichness = NeuroSaveManager.computeRichness(snap.summary);

        // Vérifie l'existant pour rotation + garde anti-écrasement vide
        const cur = await this._readKeyBest('current');
        if (cur.best && !o.force) {
          const oldRichness = NeuroSaveManager.computeRichness(cur.best.summary);
          if (oldRichness >= 6 && newRichness === 0) {
            this._emitStatus('guarded', { message: 'Garde anti-écrasement : cerveau vide refusé.' });
            return { ok: false, guarded: true, reason: 'empty_overwrite_blocked' };
          }
        }

        // Rotation automatique si current existait et a changé (ou rotation forcée avant import/reset)
        if (cur.best && cur.best.raw && (o.forceRotate || cur.best.checksum !== snap.checksum)) {
          await this._rotateSnapshots(cur.best.raw);
        }

        const okLayers = await this._writeAllLayers('current', json);
        if (okLayers.length > 0) {
          this.dirty = false;
          this._lastChecksum = snap.checksum;
          this._lastSavedAt = snap.savedAt;
          this._lastLayers = okLayers;
          const immediateExt = o.reason === 'manual' || o.reason === 'import' || o.reason === 'android_pause' || o.reason === 'visibility_hidden' || !!o.mirrorExternal;
          const nowTs = Date.now();
          let extResult = null;
          if ((immediateExt || (nowTs - this._lastExternalSaveAt >= this.externalMirrorMinMs)) && (newRichness > 0 || o.force)) {
            extResult = await this.saveExternalMirror({ force: !!o.force, content: this.engine.exportBrain() });
          }
          const finalLayers = extResult && extResult.ok ? okLayers.concat(['ext']) : okLayers;
          this._lastLayers = finalLayers;
          this._emitStatus('saved', { bytes: json.length, checksum: snap.checksum, summary: snap.summary, external: extResult });
          return { ok: true, layers: finalLayers, savedAt: snap.savedAt, checksum: snap.checksum, bytes: json.length, summary: snap.summary, external: extResult };
        }
        this._emitStatus('error', { message: 'Aucune couche de stockage disponible.' });
        return { ok: false, reason: 'no_storage' };
      } finally {
        this._saving = false;
      }
    }

    /** Sauvegarde de secours forcée avant une action destructive (Import JSON / Réinitialisation). */
    async backupBeforeAction(actionName) {
      const cur = await this._readKeyBest('current');
      if (cur.best && cur.best.raw) {
        await this._rotateSnapshots(cur.best.raw);
        return { ok: true, action: actionName || 'pre_action' };
      }
      return this.flushNow({ reason: 'pre_' + (actionName || 'action'), force: true, forceRotate: true });
    }

    /**
     * Charge le meilleur snapshot valide parmi toutes les couches (Native, IDB, LS).
     * Si current est corrompu, restaure automatiquement le dernier backup_1..3 sain !
     */
    async saveExternalMirror(opts) {
      const o = opts || {};
      const np = this._getNativePlugin();
      if (!np || typeof np.saveExternalBackup !== 'function') return { ok: false, reason: 'unavailable' };
      try {
        const content = typeof o.content === 'string' ? o.content : this.engine.exportBrain();
        const res = await np.saveExternalBackup({ filename: this.externalFilename, content });
        const now = (res && res.savedAt) ? res.savedAt : Date.now();
        if (res && res.ok) {
          const target = res.target || ((res.mediastoreOk && res.safOk) ? 'both' : (res.mediastoreOk ? 'MediaStore' : (res.safOk ? 'SAF' : 'MediaStore')));
          this._lastExternalSaveAt = now;
          this._lastExternalStatus = res;
          this._saveExternalMeta({
            ok: true,
            time: now,
            sizeBytes: res.bytes || content.length,
            target,
            error: null
          });
        } else {
          const err = (res && (res.error || res.reason)) ? String(res.error || res.reason) : 'Écriture externe non confirmée';
          this._saveExternalMeta({
            ok: false,
            time: now,
            sizeBytes: 0,
            target: 'none',
            error: err
          });
        }
        return res || { ok: false };
      } catch (e) {
        const err = e && e.message ? e.message : 'error';
        this._saveExternalMeta({ ok: false, time: Date.now(), sizeBytes: 0, target: 'none', error: err });
        return { ok: false, reason: err };
      }
    }

    async pickExternalBackupFolder() {
      const np = this._getNativePlugin();
      if (!np || typeof np.pickBackupFolder !== 'function') return { ok: false, reason: 'unavailable' };
      const content = this.engine.exportBrain();
      const res = await np.pickBackupFolder({ filename: this.externalFilename, content });
      if (res && res.ok && res.wroteInitial) {
        this._lastExternalSaveAt = Date.now();
      }
      return res || { ok: false };
    }

    async pickRestoreBackupFile() {
      const np = this._getNativePlugin();
      if (!np || typeof np.pickRestoreFile !== 'function') return { ok: false, reason: 'unavailable' };
      const res = await np.pickRestoreFile({});
      if (!res || !res.ok || typeof res.content !== 'string' || !res.content.trim()) {
        return res || { ok: false };
      }
      const parsed = JSON.parse(res.content);
      const brainObj = (parsed && parsed.format === 'neurocore-snapshot' && parsed.payload) ? parsed.payload : parsed;
      this.engine.importBrain(brainObj);
      this.dirty = true;
      await this.flushNow({ reason: 'import', force: true, forceRotate: true, mirrorExternal: true });
      return { ok: true, name: res.name || this.externalFilename, summary: this.buildSnapshot('summary').snap.summary };
    }

    async getExternalBackupStatus() {
      const np = this._getNativePlugin();
      if (!np || typeof np.getBackupStatus !== 'function') {
        return { available: false, mediastoreSupported: false, safFolderLabel: '', lastExternalSaveAt: this._lastExternalSaveAt };
      }
      try {
        const st = await np.getBackupStatus({});
        if (st && st.lastExternalSaveAt > 0) {
          this._lastExternalSaveAt = st.lastExternalSaveAt;
          this._saveExternalMeta({
            ok: true,
            time: st.lastExternalSaveAt,
            sizeBytes: st.lastExternalBytes || (this._lastExternalMeta ? this._lastExternalMeta.sizeBytes : 0) || 0,
            target: st.lastExternalTarget || (st.safFolderLabel ? 'SAF' : 'MediaStore'),
            error: null
          });
        } else if (st && st.lastExternalError) {
          this._saveExternalMeta({
            ok: false,
            time: Date.now(),
            sizeBytes: 0,
            target: 'none',
            error: st.lastExternalError
          });
        }
        return { available: true, ...(st || {}), summary: this.getExternalBackupSummary() };
      } catch (e) {
        return { available: false, summary: this.getExternalBackupSummary() };
      }
    }

    async loadBest() {
      if (this._bootRestorePromise) return this._bootRestorePromise;
      this.isRestoring = true;
      this._emitStatus('restoring');
      const run = (async () => {
        try {
          return await this._loadBestInternal();
        } finally {
          this.isRestoring = false;
          this._bootRestorePromise = null;
        }
      })();
      this._bootRestorePromise = run;
      return run;
    }

    async _loadBestInternal() {
      const cur = await this._readKeyBest('current');
      if (cur.best) {
        const ok = this.engine.importBrain(cur.best.payload);
        if (ok) {
          this.dirty = false;
          this._lastChecksum = cur.best.checksum;
          this._lastSavedAt = cur.best.savedAt;
          this._lastLayers = this.adapters.filter(a => a.available()).map(a => a.name);
          this._lastRecovery = null;
          // Si c'était un format hérité ou manquant sur une couche, propage proprement en v1.5
          if (cur.best.legacy) {
            await this.flushNow({ reason: 'upgrade_v15', force: true, forceDuringRestore: true });
          } else {
            // Auto-réparation silencieuse des couches vides/désynchronisées (ex. localStorage effacé)
            await this._writeAllLayers('current', cur.best.raw);
          }
          this._emitStatus('loaded', { source: cur.best.source, sourceLabel: cur.best.sourceLabel, recoveredFromBackup: false });
          return { restored: true, recoveredFromBackup: false, key: 'current', source: cur.best.source, sourceLabel: cur.best.sourceLabel, savedAt: cur.best.savedAt, summary: cur.best.summary };
        }
      }

      // current absent ou corrompu → récupération automatique depuis backup_1..3
      let bestBackup = null;
      for (const k of ['backup_1', 'backup_2', 'backup_3']) {
        const r = await this._readKeyBest(k);
        if (r.best && (!bestBackup || r.best.savedAt > bestBackup.savedAt)) {
          bestBackup = { ...r.best, key: k };
        }
      }
      if (bestBackup) {
        const ok = this.engine.importBrain(bestBackup.payload);
        if (ok) {
          this.dirty = false;
          this._lastChecksum = bestBackup.checksum;
          this._lastSavedAt = bestBackup.savedAt;
          this._lastRecovery = { fromKey: bestBackup.key, source: bestBackup.source, sourceLabel: bestBackup.sourceLabel, hadCorruption: cur.sawCorrupted };
          await this._writeAllLayers('current', bestBackup.raw);
          this._emitStatus('recovered', { recovery: this._lastRecovery });
          return {
            restored: true,
            recoveredFromBackup: true,
            hadCorruption: cur.sawCorrupted,
            key: bestBackup.key,
            source: bestBackup.source,
            sourceLabel: bestBackup.sourceLabel,
            savedAt: bestBackup.savedAt,
            summary: bestBackup.summary
          };
        }
      }

      // Couches internes vides → tenter une récupération automatique depuis Documents/NeuroCore/ ou dossier SAF
      const np = this._getNativePlugin();
      if (np && typeof np.loadExternalBackup === 'function') {
        try {
          const ext = await np.loadExternalBackup({ filename: this.externalFilename });
          if (ext && ext.found && typeof ext.content === 'string' && ext.content.trim()) {
            const parsed = JSON.parse(ext.content);
            const brainObj = (parsed && parsed.format === 'neurocore-snapshot' && parsed.payload) ? parsed.payload : parsed;
            if (brainObj && brainObj.format === 'neurocore-brain') {
              const ok = this.engine.importBrain(brainObj);
              if (ok) {
                this.dirty = true;
                await this.flushNow({ reason: 'external_recovery', force: true, forceDuringRestore: true });
                const srcLabel = ext.source === 'saf' ? 'Dossier SAF' : 'Documents/NeuroCore/';
                this._emitStatus('recovered', { recovery: { fromKey: 'external', source: ext.source || 'external', sourceLabel: srcLabel } });
                return {
                  restored: true,
                  recoveredFromBackup: true,
                  recoveredFromExternal: true,
                  key: 'external',
                  source: ext.source || 'external',
                  sourceLabel: srcLabel,
                  savedAt: Date.now(),
                  summary: this.buildSnapshot('summary').snap.summary
                };
              }
            }
          }
        } catch (e) {}
      }

      this._emitStatus('empty');
      return { restored: false, recoveredFromBackup: false, hadCorruption: cur.sawCorrupted };
    }

    async listSnapshots() {
      const out = [];
      for (const key of this.keys) {
        let best = null;
        let corrupted = false;
        const presentIn = [];
        for (const ad of this.adapters) {
          if (!ad.available()) continue;
          try {
            const raw = await ad.get(key);
            if (!raw) continue;
            const v = NeuroSaveManager.validateSnapshot(raw);
            if (v.valid) {
              presentIn.push(ad.name);
              if (!best || v.savedAt > best.savedAt) {
                best = { ...v, source: ad.name, bytes: raw.length };
              }
            } else {
              corrupted = true;
            }
          } catch (e) {}
        }
        if (best) {
          out.push({
            key,
            valid: true,
            savedAt: best.savedAt,
            checksum: best.checksum,
            bytes: best.bytes,
            reason: best.reason,
            summary: best.summary,
            layers: presentIn
          });
        } else if (corrupted) {
          out.push({ key, valid: false, corrupted: true, layers: [] });
        }
      }
      return out;
    }

    async restoreSnapshot(key) {
      if (!this.keys.includes(key)) return { ok: false, reason: 'invalid_key' };
      const r = await this._readKeyBest(key);
      if (!r.best) return { ok: false, reason: 'not_found_or_corrupted' };
      const ok = this.engine.importBrain(r.best.payload);
      if (!ok) return { ok: false, reason: 'import_failed' };
      // Sauvegarde en tant que nouveau current
      await this._writeAllLayers('current', r.best.raw);
      this.dirty = false;
      this._lastChecksum = r.best.checksum;
      this._lastSavedAt = r.best.savedAt;
      this._emitStatus('restored', { key, source: r.best.source });
      return { ok: true, key, savedAt: r.best.savedAt, summary: r.best.summary, source: r.best.source };
    }

    getActiveLayerLabels() {
      return this.adapters.filter(a => a.available()).map(a => a.label);
    }
  }


  /* =========================================================================
   * 11. CuriosityEngine (v1.10) — Curiosité autonome diversifiée sur Wikipédia FR
   *     - OFF par défaut (zéro requête réseau au démarrage)
   *     - Anti-répétition stricte & persistante (clé canonique sans accents/underscores,
   *       alias de redirections Wikipédia, empreinte FNV-1a d'extrait, jusqu'à 800 sujets)
   *     - Pool multi-domaines (64 sujets / 16 domaines) + découverte aléatoire Wikipédia FR
   *     - Pénalité anti-boucle / anti-cluster sur les radicaux & domaines récents
   *     - 3 modes (Équilibré / Explorateur / Aléatoire), bouton Sujet surprise,
   *       et synthèse automatique de connaissances Q→R dans dialogueMemory
   * ========================================================================= */
  const CURIOSITY_MULTI_DOMAIN_SEEDS = [
    // Neurosciences
    { topic: 'Neurone', domain: 'Neurosciences' },
    { topic: 'Synapse', domain: 'Neurosciences' },
    { topic: 'Plasticité synaptique', domain: 'Neurosciences' },
    { topic: 'Cortex cérébral', domain: 'Neurosciences' },
    // Biologie
    { topic: 'Mitochondrie', domain: 'Biologie' },
    { topic: 'Bioluminescence', domain: 'Biologie' },
    { topic: 'Photosynthèse', domain: 'Biologie' },
    { topic: 'Acide désoxyribonucléique', domain: 'Biologie' },
    // Astronomie & Espace
    { topic: 'Trou noir', domain: 'Astronomie' },
    { topic: 'Nébuleuse', domain: 'Astronomie' },
    { topic: 'Exoplanète', domain: 'Astronomie' },
    { topic: 'Voie lactée', domain: 'Astronomie' },
    // Physique
    { topic: 'Intrication quantique', domain: 'Physique' },
    { topic: 'Supraconductivité', domain: 'Physique' },
    { topic: 'Relativité générale', domain: 'Physique' },
    { topic: 'Aurore polaire', domain: 'Physique' },
    // Chimie
    { topic: 'Graphène', domain: 'Chimie' },
    { topic: 'Catalyse', domain: 'Chimie' },
    { topic: 'Cristallographie', domain: 'Chimie' },
    { topic: 'Tableau périodique des éléments', domain: 'Chimie' },
    // Océans & Nature
    { topic: 'Abysses', domain: 'Océans & Nature' },
    { topic: 'Récif corallien', domain: 'Océans & Nature' },
    { topic: 'Séquoia géant', domain: 'Océans & Nature' },
    { topic: 'Migration animale', domain: 'Océans & Nature' },
    // Animaux
    { topic: 'Pieuvre', domain: 'Animaux' },
    { topic: 'Tardigrade', domain: 'Animaux' },
    { topic: 'Colibri', domain: 'Animaux' },
    { topic: 'Dauphin', domain: 'Animaux' },
    // Informatique & IA
    { topic: 'Algorithme', domain: 'Informatique & IA' },
    { topic: 'Cryptographie', domain: 'Informatique & IA' },
    { topic: 'Ordinateur quantique', domain: 'Informatique & IA' },
    { topic: 'Apprentissage automatique', domain: 'Informatique & IA' },
    // Mathématiques
    { topic: 'Nombre d’or', domain: 'Mathématiques' },
    { topic: 'Fractale', domain: 'Mathématiques' },
    { topic: 'Suite de Fibonacci', domain: 'Mathématiques' },
    { topic: 'Topologie', domain: 'Mathématiques' },
    // Histoire
    { topic: 'Bibliothèque d’Alexandrie', domain: 'Histoire' },
    { topic: 'Route de la soie', domain: 'Histoire' },
    { topic: 'Machine d’Anticythère', domain: 'Histoire' },
    { topic: 'Renaissance', domain: 'Histoire' },
    // Géographie
    { topic: 'Volcan', domain: 'Géographie' },
    { topic: 'Glacier', domain: 'Géographie' },
    { topic: 'Fjord', domain: 'Géographie' },
    { topic: 'Désert du Sahara', domain: 'Géographie' },
    // Musique & Art
    { topic: 'Acoustique', domain: 'Musique & Art' },
    { topic: 'Impressionnisme', domain: 'Musique & Art' },
    { topic: 'Origami', domain: 'Musique & Art' },
    { topic: 'Luthier', domain: 'Musique & Art' },
    // Architecture
    { topic: 'Pyramide de Khéops', domain: 'Architecture' },
    { topic: 'Aqueduc', domain: 'Architecture' },
    { topic: 'Pont suspendu', domain: 'Architecture' },
    { topic: 'Arc-boutant', domain: 'Architecture' },
    // Énergie & Climat
    { topic: 'Fusion nucléaire', domain: 'Énergie & Climat' },
    { topic: 'Géothermie', domain: 'Énergie & Climat' },
    { topic: 'Effet de serre', domain: 'Énergie & Climat' },
    { topic: 'Courant marin', domain: 'Énergie & Climat' },
    // Langage & Philosophie
    { topic: 'Étymologie', domain: 'Langage & Philo' },
    { topic: 'Épistémologie', domain: 'Langage & Philo' },
    { topic: 'Biais cognitif', domain: 'Langage & Philo' },
    { topic: 'Hiéroglyphe égyptien', domain: 'Langage & Philo' },
    // Exploration & Gastronomie
    { topic: 'Station spatiale internationale', domain: 'Exploration & Vie' },
    { topic: 'Fermentation', domain: 'Exploration & Vie' },
    { topic: 'Cacao', domain: 'Exploration & Vie' },
    { topic: 'Boussole', domain: 'Exploration & Vie' }
  ];

  const CURIOSITY_DEFAULT_SEEDS = [
    'Trou noir', 'Bioluminescence', 'Pieuvre', 'Algorithme',
    'Volcan', 'Acoustique', 'Route de la soie', 'Fusion nucléaire',
    'Fractale', 'Graphène', 'Biais cognitif', 'Neurone'
  ];

  const CURIOSITY_FR_STOPWORDS = new Set([
    'alors', 'ainsi', 'apres', 'après', 'assez', 'aussi', 'autre', 'autres', 'avant', 'avec', 'avoir',
    'beaucoup', 'bien', 'bonjour', 'bonsoir', 'bonne', 'ceci', 'cela', 'celle', 'celles', 'celui',
    'cette', 'ceux', 'chaque', 'chez', 'chose', 'comme', 'comment', 'contre', 'cours', 'dans', 'depuis',
    'deux', 'devoir', 'dire', 'donc', 'dont', 'elle', 'elles', 'encore', 'enfin', 'entre', 'etre', 'être',
    'faire', 'fait', 'faites', 'faut', 'fois', 'grand', 'grande', 'gremlin', 'gizmo', 'heure', 'ici',
    'jaime', 'aime', 'aimer', 'jamais', 'juste', 'laquelle', 'lequel', 'leur', 'leurs', 'lors', 'mais',
    'maintenant', 'meme', 'même', 'merci', 'moins', 'monde', 'neurocore', 'notre', 'nous', 'nouveau',
    'nouvelle', 'parce', 'parle', 'parler', 'parlons', 'parmi', 'part', 'partie', 'passer', 'pendant',
    'pense', 'penser', 'petit', 'petite', 'peut', 'peux', 'plus', 'plusieurs', 'point', 'pour', 'pourquoi',
    'pouvoir', 'premier', 'premiere', 'première', 'prend', 'prendre', 'pres', 'près', 'puis', 'quand',
    'quel', 'quelle', 'quelles', 'quels', 'quelque', 'quelques', 'quoi', 'rien', 'salut', 'sans',
    'savoir', 'selon', 'sera', 'serait', 'seulement', 'sont', 'sous', 'souvent', 'suis', 'sujet',
    'super', 'temps', 'toujours', 'tous', 'tout', 'toute', 'toutes', 'tres', 'très', 'trop', 'trouver',
    'vers', 'veux', 'voici', 'voila', 'voilà', 'voir', 'votre', 'vous', 'vrai', 'vraiment'
  ]);

  const CURIOSITY_BAD_NS_RE = /^(?:sp[eé]cial|fichier|file|cat[eé]gorie|category|aide|help|portail|portal|mod[eè]le|template|discussion|talk|wikip[eé]dia|wikipedia|utilisateur|user|module|projet|m[eé]dia|media|annexe|r[eé]f[eé]rence|mediawiki|sujet)\s*:/i;
  const CURIOSITY_LOW_VALUE_RE = /^(?:liste\s+(?:d['’]|de\s|des\s)|chronologie\b|ann[eé]es?\s+\d{3,4}\b|portail\b|cat[eé]gorie\b|mod[eè]le\b|annexe\b|homonymie\b|\d{1,4}(?:\s+(?:av\.|apr\.)\s*j\.-c\.)?$|\d{3,4}\s+(?:en|au|aux|dans)\b|(?:[ivxlcdm]+e|\d+e?)\s+si[eè]cle\b|(?:\d{1,2}(?:er)?\s+)?(?:janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)(?:\s+\d{1,4})?$)/i;

  function canonicalTopicKey(topic) {
    let s = String(topic || '');
    if (s.includes('%')) {
      try { s = decodeURIComponent(s); } catch (e) {}
    }
    s = s.replace(/_/g, ' ');
    if (typeof s.normalize === 'function') {
      s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }
    s = s.replace(/[œŒ]/g, 'oe').replace(/[æÆ]/g, 'ae');
    s = s.replace(/^[«"“'‘(\[\s]+|[»"”'’)\]\s.,;:!?]+$/g, '');
    s = s.replace(/['’"«»()\[\]{}.,;:!?/\\—–-]+/g, ' ');
    return s.replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function normalizeCuriosityKey(topic) {
    return canonicalTopicKey(topic);
  }

  function formatTopicLabel(topic) {
    let s = String(topic || '');
    if (s.includes('%')) {
      try { s = decodeURIComponent(s); } catch (e) {}
    }
    const clean = s
      .replace(/_/g, ' ')
      .replace(/^[«"“'‘(\[\s]+|[»"”'’)\]\s.,;:!?]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return '';
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }

  function isLowValueWikiTopic(topic) {
    const label = formatTopicLabel(topic);
    const key = canonicalTopicKey(label);
    if (!key || key.length < 3 || key.length > 72) return true;
    if (/^\d+$/.test(key) || /^https?:/i.test(label)) return true;
    if (CURIOSITY_BAD_NS_RE.test(label)) return true;
    if (/\(homonymie\)|\bhomonymie\b/i.test(label)) return true;
    if (CURIOSITY_LOW_VALUE_RE.test(label) || CURIOSITY_LOW_VALUE_RE.test(key)) return true;
    return false;
  }

  function extractTopicStems(topic) {
    const key = canonicalTopicKey(topic);
    if (!key) return [];
    const parts = key.split(' ');
    const stems = [];
    for (let i = 0; i < parts.length; i++) {
      const w = parts[i];
      if (w.length < 4 || CURIOSITY_FR_STOPWORDS.has(w)) continue;
      stems.push(w.slice(0, Math.min(6, w.length)));
    }
    return stems;
  }

  function computeExtractFingerprint(text) {
    const norm = canonicalTopicKey(String(text || '').slice(0, 480));
    if (norm.length < 260) return '';
    let h = 2166136261;
    for (let i = 0; i < norm.length; i++) {
      h ^= norm.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'fp_' + (h >>> 0).toString(16).padStart(8, '0');
  }

  const CURIOSITY_SEED_DOMAIN_MAP = new Map();
  for (let i = 0; i < CURIOSITY_MULTI_DOMAIN_SEEDS.length; i++) {
    const s = CURIOSITY_MULTI_DOMAIN_SEEDS[i];
    CURIOSITY_SEED_DOMAIN_MAP.set(canonicalTopicKey(s.topic), s.domain);
  }

  function inferTopicDomain(topic, fallback) {
    const k = canonicalTopicKey(topic);
    if (CURIOSITY_SEED_DOMAIN_MAP.has(k)) return CURIOSITY_SEED_DOMAIN_MAP.get(k);
    if (/(neuron|synaps|cerveau|cortex|axone|hippocamp|dopamin)/.test(k)) return 'Neurosciences';
    if (/(planete|etoile|galaxi|nebuleus|trou noir|cosmos|espace|lunaire|solaire)/.test(k)) return 'Astronomie';
    if (/(quantiq|physiq|relativit|photon|atome|electr|magnet|optiq)/.test(k)) return 'Physique';
    if (/(cellul|adn|biolog|mitochondr|enzym|genetiq|proteine|bacteri)/.test(k)) return 'Biologie';
    if (/(ocean|mer|marin|corail|abysse|foret|plante|botaniq|ecolog)/.test(k)) return 'Océans & Nature';
    if (/(animal|oiseau|poisson|insect|mammif|pieuvre|dauphin|reptil)/.test(k)) return 'Animaux';
    if (/(algorith|informatiq|cryptograph|logici|reseau|robot|ia|numerique)/.test(k)) return 'Informatique & IA';
    if (/(math|geometr|fractale|nombre|theoreme|topolog|probabilit)/.test(k)) return 'Mathématiques';
    if (/(histoir|antiquit|empire|guerre|siecle|renaiss|civilisat|archeolog)/.test(k)) return 'Histoire';
    if (/(volcan|montagn|glacier|desert|fleuve|geograph|ile|continent)/.test(k)) return 'Géographie';
    if (/(musiq|peintur|art|cinema|litterat|poesi|sculptur|theatre)/.test(k)) return 'Musique & Art';
    if (/(architect|cathedral|pyramide|pont|chateau|monument)/.test(k)) return 'Architecture';
    if (/(energi|climat|nucleair|solaire|eolien|carbone|meteo)/.test(k)) return 'Énergie & Climat';
    if (/(chim|molecul|element|cristal|metal|acide|atome)/.test(k)) return 'Chimie';
    return fallback || 'Découverte';
  }

  function extractConciseFactSentence(art) {
    const sentences = (art && Array.isArray(art.sentences) && art.sentences.length)
      ? art.sentences
      : String((art && art.text) || '').split(/\n+/).filter(Boolean);
    for (let i = 0; i < Math.min(sentences.length, 6); i++) {
      let s = String(sentences[i] || '').replace(/\s+/g, ' ').trim();
      if (s.length < 28) continue;
      // Nettoie les longues parenthèses phonétiques en tête de définition Wikipédia
      s = s.replace(/\s*\([^()]{20,120}\)/g, '').replace(/\s+/g, ' ').trim();
      if (s.length >= 28 && s.length <= 210) return s;
      if (s.length > 210) {
        const cut = s.slice(0, 196).replace(/\s+\S*$/, '');
        return cut + '…';
      }
    }
    return '';
  }

  const CURIOSITY_MODES = ['balanced', 'explorer', 'random'];

  class CuriosityEngine {
    constructor(engine, opts) {
      const o = opts || {};
      this.engine = engine;
      this.enabled = false; // Toujours OFF au démarrage (zéro requête non sollicitée)
      this._persistedEnabled = !!o.enabled;
      this.maxPagesPerSession = clamp(Number(o.maxPagesPerSession) || 5, 1, 20);
      this.cooldownSec = clamp(Number(o.cooldownSec) || 25, 10, 120);
      this.announceVoice = o.announceVoice !== undefined ? !!o.announceVoice : true;
      this.learnImages = o.learnImages !== undefined ? !!o.learnImages : true;
      this.mode = CURIOSITY_MODES.includes(o.mode) ? o.mode : 'balanced';
      this.queueMax = 48;
      this.visitedMax = 800;
      this.historyMax = 40;
      this.skippedDuplicates = Math.max(0, Number(o.skippedDuplicates) || 0);
      this.stepsSinceRandom = Math.max(0, Number(o.stepsSinceRandom) || 0);

      this.seeds = Array.isArray(o.seeds) && o.seeds.length
        ? o.seeds.map(formatTopicLabel).filter(Boolean).slice(0, 32)
        : CURIOSITY_DEFAULT_SEEDS.slice();

      // Restaure visited (string[] canonique jusqu'à 800 entrées, compatible v1.6-v1.9) + visitedMeta
      this.visited = [];
      this.visitedMeta = [];
      this._visitedSet = new Set();
      const rawMeta = Array.isArray(o.visitedMeta) ? o.visitedMeta : (Array.isArray(o.visited) ? o.visited : []);
      const metaSlice = rawMeta.slice(-this.visitedMax);
      for (let i = 0; i < metaSlice.length; i++) {
        const item = metaSlice[i];
        const rawTitle = (item && typeof item === 'object') ? (item.title || item.key) : item;
        const k = canonicalTopicKey(rawTitle);
        if (!k || this._visitedSet.has(k)) continue;
        this._visitedSet.add(k);
        this.visited.push(k);
        this.visitedMeta.push({
          key: k,
          title: formatTopicLabel(rawTitle) || k,
          domain: (item && typeof item === 'object' && item.domain) ? String(item.domain) : inferTopicDomain(rawTitle),
          ts: (item && typeof item === 'object' && Number(item.ts)) ? Number(item.ts) : 0
        });
      }

      // Empreintes de contenu pour bloquer les redirections/doublons quasi-identiques
      this.fingerprints = [];
      this._fingerprintSet = new Set();
      if (Array.isArray(o.fingerprints)) {
        const fps = o.fingerprints.slice(-this.visitedMax);
        for (let i = 0; i < fps.length; i++) {
          const fp = String(fps[i] || '').trim();
          if (fp && !this._fingerprintSet.has(fp)) {
            this._fingerprintSet.add(fp);
            this.fingerprints.push(fp);
          }
        }
      }

      // Restaure la file en purgeant tout doublon ou sujet déjà visité
      this.queue = [];
      if (Array.isArray(o.queue)) {
        const seenQ = new Set();
        for (let i = 0; i < o.queue.length && this.queue.length < this.queueMax; i++) {
          const it = o.queue[i];
          if (!it || !it.topic) continue;
          const label = formatTopicLabel(it.topic);
          const key = canonicalTopicKey(label);
          if (!key || seenQ.has(key) || this._visitedSet.has(key) || isLowValueWikiTopic(label)) continue;
          seenQ.add(key);
          this.queue.push({
            topic: label,
            key,
            domain: it.domain || inferTopicDomain(label),
            reason: String(it.reason || 'Piste en attente').slice(0, 140),
            reasonType: it.reasonType || 'seed',
            priority: Number(it.priority) || 0.5,
            addedAt: Number(it.addedAt) || Date.now()
          });
        }
      }

      this.history = Array.isArray(o.history)
        ? o.history.slice(-this.historyMax)
        : [];

      // État temps réel
      this.running = false;
      this.pausedByBackground = false;
      this.sessionPages = 0;
      this.nextRunAt = 0;
      this.lastError = null;
      this._timer = null;
      this._abort = null;
      this.onUpdate = typeof o.onUpdate === 'function' ? o.onUpdate : null;
      this.onDiscovery = typeof o.onDiscovery === 'function' ? o.onDiscovery : null;
    }

    _emitUpdate(ev) {
      if (this.onUpdate) {
        try { this.onUpdate(ev || { type: 'status', status: this.getStatus() }); } catch (e) {}
      }
    }

    setConfig(patch) {
      if (!patch || typeof patch !== 'object') return this.getStatus();
      if (patch.maxPagesPerSession !== undefined) this.maxPagesPerSession = clamp(Number(patch.maxPagesPerSession) || 5, 1, 20);
      if (patch.cooldownSec !== undefined) this.cooldownSec = clamp(Number(patch.cooldownSec) || 25, 10, 120);
      if (patch.announceVoice !== undefined) this.announceVoice = !!patch.announceVoice;
      if (patch.learnImages !== undefined) this.learnImages = !!patch.learnImages;
      if (patch.mode !== undefined && CURIOSITY_MODES.includes(patch.mode)) this.mode = patch.mode;
      if (patch.seeds !== undefined) {
        const list = Array.isArray(patch.seeds)
          ? patch.seeds
          : String(patch.seeds || '').split(/[,;\n]+/);
        const cleaned = list.map(formatTopicLabel).filter(Boolean).slice(0, 32);
        this.seeds = cleaned.length ? cleaned : CURIOSITY_DEFAULT_SEEDS.slice();
      }
      this._emitUpdate({ type: 'config', status: this.getStatus() });
      return this.getStatus();
    }

    isVisited(topic) {
      const k = canonicalTopicKey(topic);
      return !k || this._visitedSet.has(k);
    }

    _markVisited(topic, domain) {
      const k = canonicalTopicKey(topic);
      if (!k) return;
      if (!this._visitedSet.has(k)) {
        this._visitedSet.add(k);
        this.visited.push(k);
        this.visitedMeta.push({
          key: k,
          title: formatTopicLabel(topic) || k,
          domain: domain || inferTopicDomain(topic),
          ts: Date.now()
        });
        while (this.visited.length > this.visitedMax) {
          const evictedKey = this.visited.shift();
          this.visitedMeta.shift();
          if (evictedKey) this._visitedSet.delete(evictedKey);
        }
      }
      this.queue = this.queue.filter(it => it.key !== k);
    }

    _markFingerprint(fp) {
      if (!fp || this._fingerprintSet.has(fp)) return;
      this._fingerprintSet.add(fp);
      this.fingerprints.push(fp);
      while (this.fingerprints.length > this.visitedMax) {
        const old = this.fingerprints.shift();
        if (old) this._fingerprintSet.delete(old);
      }
    }

    _getRecentStemSet(windowSize) {
      const n = windowSize || 12;
      const set = new Set();
      const start = Math.max(0, this.visitedMeta.length - n);
      for (let i = start; i < this.visitedMeta.length; i++) {
        const stems = extractTopicStems(this.visitedMeta[i].title || this.visitedMeta[i].key);
        for (let j = 0; j < stems.length; j++) set.add(stems[j]);
      }
      return set;
    }

    _getRecentDomains(windowSize) {
      const n = windowSize || 6;
      const out = [];
      for (let i = this.visitedMeta.length - 1; i >= 0 && out.length < n; i--) {
        const d = this.visitedMeta[i] && this.visitedMeta[i].domain;
        if (d) out.push(d);
      }
      return out;
    }

    enqueue(topic, opts) {
      const o = opts || {};
      const label = formatTopicLabel(topic);
      const key = canonicalTopicKey(label);
      if (!key || isLowValueWikiTopic(label)) return false;
      if (this._visitedSet.has(key)) {
        if (o.countDuplicate) this.skippedDuplicates++;
        return false;
      }

      const reasonType = o.reasonType || 'seed';
      const reason = String(o.reason || 'Piste d’intérêt').slice(0, 140);
      const domain = o.domain || inferTopicDomain(label);
      const priority = Number(o.priority) || (
        reasonType === 'chat_surprise' ? 1.45 :
        reasonType === 'random' ? 1.15 :
        reasonType === 'wiki_link' ? 0.88 : 0.55
      );

      const existing = this.queue.find(it => it.key === key);
      if (existing) {
        if (priority > existing.priority) {
          existing.priority = priority;
          existing.reason = reason;
          existing.reasonType = reasonType;
          existing.addedAt = Date.now();
        }
        return false;
      }

      this.queue.push({
        topic: label,
        key,
        domain,
        reason,
        reasonType,
        priority,
        addedAt: Date.now()
      });
      if (this.queue.length > this.queueMax) {
        this.queue.sort((a, b) => this.scoreItem(b) - this.scoreItem(a));
        this.queue.length = this.queueMax;
      }
      return true;
    }

    /** Extrait les concepts pertinents d'un dialogue utilisateur et les met en file. */
    ingestDialogue(userText, opts) {
      const o = opts || {};
      const preKnown = o.preKnown instanceof Set ? o.preKnown : null;
      const raw = String(userText || '').replace(/https?:\/\/\S+/gi, ' ');
      const words = raw.match(/[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]*/g) || [];
      const added = [];
      for (let i = 0; i < words.length; i++) {
        let w = words[i];
        w = w.replace(/^(?:l|d|j|m|t|s|c|n|qu)['’]/i, '');
        w = w.replace(/-(?:moi|toi|nous|vous|lui|leur|en|y)$/i, '');
        const key = canonicalTopicKey(w);
        if (key.length < 4) continue;
        if (CURIOSITY_FR_STOPWORDS.has(key) || /^(?:parle|dis|raconte|explique|donne|montre|cherche|trouve)\b/.test(key)) continue;
        const wasUnknown = preKnown ? !preKnown.has(key) : !this.engine.sequence.tokenToId.has(key);
        const prio = wasUnknown ? 1.55 : 1.05;
        const reason = wasUnknown
          ? 'Mot nouveau entendu dans votre dialogue'
          : 'Concept évoqué dans votre dialogue';
        if (this.enqueue(w, { reason, reasonType: 'chat_surprise', priority: prio })) {
          added.push(formatTopicLabel(w));
        }
      }
      if (added.length) this._emitUpdate({ type: 'queue', added, status: this.getStatus() });
      return added;
    }

    scoreItem(item, ctx) {
      if (!item) return -1;
      const seq = this.engine.sequence;
      const recentStems = (ctx && ctx.recentStems) ? ctx.recentStems : this._getRecentStemSet(12);
      const recentDomains = (ctx && ctx.recentDomains) ? ctx.recentDomains : this._getRecentDomains(4);
      let score = Number(item.priority) || 0.5;

      // 1. Forte prime de nouveauté lexicale (mots absents du vocabulaire du Gremlin)
      const tokens = canonicalTopicKey(item.topic).split(' ').filter(w => w.length >= 3 && !CURIOSITY_FR_STOPWORDS.has(w));
      if (tokens.length > 0) {
        let unknownCnt = 0;
        let rareCnt = 0;
        for (let i = 0; i < tokens.length; i++) {
          const id = seq.tokenToId.get(tokens[i]);
          if (id === undefined) unknownCnt++;
          else {
            const entry = seq.idToToken[id];
            if (!entry || (entry.count || 1) <= 2) rareCnt++;
          }
        }
        score += (unknownCnt / tokens.length) * 1.15 + (rareCnt / tokens.length) * 0.45;
      }

      // 2. Pénalité anti-boucle / anti-cluster sur les radicaux des ~12 derniers sujets lus
      const itemStems = extractTopicStems(item.topic);
      let stemOverlap = 0;
      for (let i = 0; i < itemStems.length; i++) {
        if (recentStems.has(itemStems[i])) stemOverlap++;
      }
      if (stemOverlap > 0) {
        const stemPenalty = this.mode === 'explorer' ? 1.35 : 0.85;
        score -= stemPenalty * Math.min(2, stemOverlap);
      }

      // 3. Pénalité de domaine récent (pousse vers d'autres domaines)
      const dom = item.domain || inferTopicDomain(item.topic);
      if (dom && dom !== 'Découverte' && recentDomains.includes(dom)) {
        score -= (this.mode === 'explorer' ? 0.65 : 0.35);
      } else if (dom && dom !== 'Découverte' && !recentDomains.includes(dom)) {
        score += (this.mode === 'explorer' ? 0.35 : 0.15);
      }

      // 4. Boost image web si le lobe Vision a encore peu d'images
      const webImgs = this.engine.web && Array.isArray(this.engine.web.images) ? this.engine.web.images.length : 0;
      if (webImgs < 4 && (item.reasonType === 'wiki_link' || item.reasonType === 'chat_surprise' || item.reasonType === 'random')) {
        score += 0.18;
      }

      // 5. Lien avec la mémoire de travail active (dialogue/vision/anomalie) tant que le radical n'a pas déjà été lu récemment
      if (stemOverlap === 0) {
        if (item.reasonType === 'chat_surprise') score += 0.25;
        const wm = this.engine.gremlin && Array.isArray(this.engine.gremlin.workingMemory) ? this.engine.gremlin.workingMemory : [];
        if (wm.length > 0 && item.topic) {
          const lowTopic = canonicalTopicKey(item.topic);
          for (let i = 0; i < wm.length; i++) {
            const wLabel = canonicalTopicKey(wm[i].label || '');
            if (wLabel.length >= 3 && (lowTopic.includes(wLabel) || wLabel.includes(lowTopic))) {
              score += 0.35 * (wm[i].weight || 0.5);
              break;
            }
          }
        }
      }
      return score;
    }

    _pickDiverseSeed(randFn) {
      const rnd = typeof randFn === 'function' ? randFn : Math.random;
      const recentDomains = new Set(this._getRecentDomains(4));
      const recentStems = this._getRecentStemSet(12);

      // 1. D'abord graines personnalisées par l'utilisateur non visitées
      const availUser = [];
      for (let i = 0; i < this.seeds.length; i++) {
        const s = this.seeds[i];
        if (!this.isVisited(s) && !isLowValueWikiTopic(s)) {
          availUser.push({ topic: s, domain: inferTopicDomain(s), source: 'user_seed' });
        }
      }

      // 2. Ensuite grand pool multi-domaines (64 sujets) non visités
      const availPool = [];
      for (let i = 0; i < CURIOSITY_MULTI_DOMAIN_SEEDS.length; i++) {
        const entry = CURIOSITY_MULTI_DOMAIN_SEEDS[i];
        if (!this.isVisited(entry.topic) && !isLowValueWikiTopic(entry.topic)) {
          availPool.push({ topic: entry.topic, domain: entry.domain, source: 'multi_seed' });
        }
      }

      const combined = availUser.length > 0 && (this.mode === 'balanced' || availPool.length === 0)
        ? availUser.concat(availPool.slice(0, 12))
        : (availPool.length > 0 ? availPool : availUser);
      if (!combined.length) return null;

      // Favorise les domaines absents des dernières lectures & sans radical récent
      const freshDomain = combined.filter(c => {
        if (recentDomains.has(c.domain)) return false;
        const st = extractTopicStems(c.topic);
        return !st.some(x => recentStems.has(x));
      });
      const bucket = freshDomain.length > 0 ? freshDomain : combined;
      const pick = bucket[Math.floor(rnd() * bucket.length) % bucket.length];
      return {
        topic: pick.topic,
        key: canonicalTopicKey(pick.topic),
        domain: pick.domain,
        reason: pick.source === 'user_seed'
          ? 'Centre d’intérêt (' + pick.domain + ')'
          : 'Exploration multi-domaines (' + pick.domain + ')',
        reasonType: 'seed',
        priority: 0.55,
        score: 1.05
      };
    }

    peekNext() {
      // Purge silencieuse d'éventuels sujets visités
      this.queue = this.queue.filter(it => !this._visitedSet.has(it.key) && !isLowValueWikiTopic(it.topic));
      if (this.mode === 'random') {
        return {
          topic: 'Article aléatoire Wikipédia FR',
          key: '',
          domain: 'Aléatoire',
          reason: 'Mode Aléatoire : découverte surprise sur Wikipédia FR',
          reasonType: 'random',
          priority: 1.2,
          score: 1.8
        };
      }
      if (this.queue.length > 0) {
        const ctx = { recentStems: this._getRecentStemSet(12), recentDomains: this._getRecentDomains(4) };
        let best = this.queue[0];
        let bestScore = this.scoreItem(best, ctx);
        for (let i = 1; i < this.queue.length; i++) {
          const s = this.scoreItem(this.queue[i], ctx);
          if (s > bestScore) { bestScore = s; best = this.queue[i]; }
        }
        return { ...best, score: Number(bestScore.toFixed(2)) };
      }
      // Aperçu déterministe d'une graine multi-domaines non visitée (sans épuiser Math.random au rendu UI)
      const recentDomains = new Set(this._getRecentDomains(4));
      for (let i = 0; i < this.seeds.length; i++) {
        const s = this.seeds[i];
        const dom = inferTopicDomain(s);
        if (!this.isVisited(s) && !isLowValueWikiTopic(s) && !recentDomains.has(dom)) {
          return { topic: s, key: canonicalTopicKey(s), domain: dom, reason: 'Centre d’intérêt (' + dom + ')', reasonType: 'seed', priority: 0.5, score: 1.0 };
        }
      }
      for (let i = 0; i < CURIOSITY_MULTI_DOMAIN_SEEDS.length; i++) {
        const e = CURIOSITY_MULTI_DOMAIN_SEEDS[i];
        if (!this.isVisited(e.topic) && !recentDomains.has(e.domain)) {
          return { topic: e.topic, key: canonicalTopicKey(e.topic), domain: e.domain, reason: 'Exploration multi-domaines (' + e.domain + ')', reasonType: 'seed', priority: 0.5, score: 1.0 };
        }
      }
      return {
        topic: 'Article aléatoire Wikipédia FR',
        key: '',
        domain: 'Aléatoire',
        reason: 'Toutes les pistes connues sont lues → saut aléatoire Wikipédia FR',
        reasonType: 'random',
        priority: 1.1,
        score: 1.5
      };
    }

    async _fetchRandomCandidate(opts) {
      const o = opts || {};
      const signal = o.signal;
      let titles = [];
      try {
        if (typeof o.fetchRandomTitles === 'function') {
          titles = await o.fetchRandomTitles({ limit: 6, signal });
        } else if (this.engine.web && typeof this.engine.web.fetchWikipediaRandomTitles === 'function') {
          titles = await this.engine.web.fetchWikipediaRandomTitles({ lang: 'fr', limit: 6, signal });
        }
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        titles = [];
      }
      const recentStems = this._getRecentStemSet(12);
      const valid = [];
      for (let i = 0; i < (titles || []).length; i++) {
        const t = formatTopicLabel(titles[i]);
        if (!t || isLowValueWikiTopic(t)) continue;
        if (this.isVisited(t)) {
          this.skippedDuplicates++;
          continue;
        }
        const stems = extractTopicStems(t);
        const overlap = stems.some(st => recentStems.has(st));
        valid.push({ topic: t, key: canonicalTopicKey(t), domain: inferTopicDomain(t, 'Surprise'), overlap });
      }
      const pick = valid.find(v => !v.overlap) || valid[0] || null;
      if (!pick) return null;
      return {
        topic: pick.topic,
        key: pick.key,
        domain: pick.domain,
        reason: o.surprise ? 'Sujet surprise aléatoire Wikipédia FR' : 'Saut de sérendipité Wikipédia FR',
        reasonType: 'random',
        priority: 1.2
      };
    }

    async _selectNextCandidate(opts) {
      const o = opts || {};
      const rnd = typeof o.rng === 'function' ? o.rng : Math.random;
      if (o.topic) {
        return {
          topic: formatTopicLabel(o.topic),
          key: canonicalTopicKey(o.topic),
          domain: inferTopicDomain(o.topic),
          reason: o.reason || 'Recherche demandée',
          reasonType: o.reasonType || 'manual'
        };
      }

      // Purge la file de tout sujet visité ou hors-critère
      this.queue = this.queue.filter(it => !this._visitedSet.has(it.key) && !isLowValueWikiTopic(it.topic));

      const randomInterval = this.mode === 'explorer' ? 2 : 4;
      const wantRandom = !!o.surprise || this.mode === 'random' || (this.stepsSinceRandom >= randomInterval);

      if (wantRandom) {
        const randCand = await this._fetchRandomCandidate(o);
        if (randCand) {
          this.stepsSinceRandom = 0;
          return randCand;
        }
        // Fallback si l'API random n'est pas joignable : graine multi-domaines fraîche
        const seedFallback = this._pickDiverseSeed(rnd);
        if (seedFallback) {
          this.stepsSinceRandom = 0;
          if (o.surprise) seedFallback.reason = 'Sujet surprise (' + seedFallback.domain + ')';
          return seedFallback;
        }
      }

      // Sélection stochastique pondérée parmi les K meilleurs candidats de la file
      if (this.queue.length > 0) {
        const ctx = { recentStems: this._getRecentStemSet(12), recentDomains: this._getRecentDomains(4) };
        const scored = this.queue.map(it => ({ it, s: this.scoreItem(it, ctx) }));
        scored.sort((a, b) => b.s - a.s);
        const topScore = scored[0].s;
        // Si le meilleur lien de la file est fortement pénalisé (boucle/cluster), sauter vers un autre domaine !
        if (topScore < 0.25) {
          const freshSeed = this._pickDiverseSeed(rnd);
          if (freshSeed) return freshSeed;
        }
        const pool = scored.filter(x => x.s >= topScore - 0.65).slice(0, 5);
        let sumW = 0;
        const weights = pool.map(x => {
          const w = Math.exp((x.s - topScore) * 1.4);
          sumW += w;
          return w;
        });
        let r = rnd() * sumW;
        for (let i = 0; i < pool.length; i++) {
          r -= weights[i];
          if (r <= 0) return { ...pool[i].it, score: Number(pool[i].s.toFixed(2)) };
        }
        return { ...pool[0].it, score: Number(pool[0].s.toFixed(2)) };
      }

      // File vide : graine multi-domaines puis découverte aléatoire Wikipédia FR
      const diverseSeed = this._pickDiverseSeed(rnd);
      if (diverseSeed) return diverseSeed;
      return await this._fetchRandomCandidate(o);
    }

    _enqueueDiverseLinks(art) {
      if (!art || !Array.isArray(art.links) || art.links.length === 0) return 0;
      const recentStems = this._getRecentStemSet(12);
      const artStems = new Set(extractTopicStems(art.title));
      const candidates = [];
      const seenLocal = new Set();

      for (let i = 0; i < art.links.length; i++) {
        const raw = formatTopicLabel(art.links[i]);
        const key = canonicalTopicKey(raw);
        if (!key || seenLocal.has(key) || isLowValueWikiTopic(raw)) continue;
        seenLocal.add(key);
        if (this._visitedSet.has(key)) continue;

        const stems = extractTopicStems(raw);
        let overlap = 0;
        for (let j = 0; j < stems.length; j++) {
          if (artStems.has(stems[j]) || recentStems.has(stems[j])) overlap++;
        }
        // Favorise les liens inconnus du vocabulaire et éloignés du titre courant
        const toks = key.split(' ').filter(w => w.length >= 4 && !CURIOSITY_FR_STOPWORDS.has(w));
        let unk = 0;
        for (let j = 0; j < toks.length; j++) {
          if (!this.engine.sequence.tokenToId.has(toks[j])) unk++;
        }
        const novelty = (toks.length ? unk / toks.length : 0) * 1.2 - overlap * 0.9 + (i >= 4 ? 0.25 : 0);
        candidates.push({ title: raw, novelty, pos: i });
      }

      candidates.sort((a, b) => b.novelty - a.novelty);
      // Mix : 4 meilleurs liens novateurs + 2 liens variés plus loin dans l'article
      const picked = candidates.slice(0, 4);
      const rest = candidates.slice(4);
      for (let k = 0; k < 2 && rest.length > 0; k++) {
        const idx = Math.floor(Math.random() * rest.length);
        picked.push(rest.splice(idx, 1)[0]);
      }

      let linksQueued = 0;
      for (let i = 0; i < picked.length && linksQueued < 6; i++) {
        const lnk = picked[i].title;
        if (this.enqueue(lnk, {
          reason: 'Concept lié à « ' + art.title + ' »',
          reasonType: 'wiki_link',
          priority: 0.90
        })) {
          linksQueued++;
        }
      }
      return linksQueued;
    }

    _buildAnnouncement(title, reasonType, wordsAdded, imageLearned) {
      const imgPart = imageLearned ? ' et une image' : '';
      if (reasonType === 'random') {
        return 'Sujet surprise : je suis allé lire ' + title + ' (' + wordsAdded + ' mots' + imgPart + ').';
      }
      return 'Je suis allé lire ' + title + ' (' + wordsAdded + ' mots' + imgPart + ').';
    }

    async exploreSurprise(opts) {
      return this.exploreNext(Object.assign({}, opts || {}, { manual: true, surprise: true }));
    }

    async exploreNext(opts) {
      const o = opts || {};
      if (this.running) return { ok: false, reason: 'busy' };
      if (!o.manual && this.sessionPages >= this.maxPagesPerSession) {
        this.stop();
        return { ok: false, budgetReached: true, reason: 'budget_reached' };
      }

      this.running = true;
      this.lastError = null;
      this._abort = new AbortController();
      const signal = o.signal || this._abort.signal;
      const maxAttempts = o.topic ? 1 : 4;

      const ts = new Date().toISOString();
      let lastCandidate = null;
      try {
        let candidate = null;
        let art = null;
        let fp = '';

        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          candidate = await this._selectNextCandidate(Object.assign({}, o, {
            signal,
            topic: attempt === 0 ? o.topic : undefined
          }));
          if (!candidate || !candidate.topic) {
            return { ok: false, reason: 'no_candidates' };
          }
          lastCandidate = candidate;

          // Bloque immédiatement si déjà visité (y compris en appel manuel avec o.topic sauf force)
          if (!o.force && this.isVisited(candidate.topic)) {
            this.skippedDuplicates++;
            this.queue = this.queue.filter(it => it.key !== candidate.key);
            if (o.topic) {
              return { ok: false, duplicate: true, reason: 'already_visited' };
            }
            continue;
          }

          this._emitUpdate({ type: 'exploring', topic: candidate.topic, reason: candidate.reason, status: this.getStatus() });

          // 1. Récupère l'article Wikipédia FR (avec fallback recherche si titre inexact)
          let fetched = null;
          if (typeof o.fetchArticle === 'function') {
            fetched = await o.fetchArticle(candidate.topic, { signal });
          } else {
            try {
              fetched = await this.engine.web.fetchWikipediaArticle(candidate.topic, { lang: 'fr', signal, maxLinks: 40 });
            } catch (firstErr) {
              if (firstErr && firstErr.name === 'AbortError') throw firstErr;
              const hits = await this.engine.web.searchWikipedia(candidate.topic, { lang: 'fr', limit: 4, signal });
              const pick = (hits || []).find(t => !isLowValueWikiTopic(t) && !this.isVisited(t));
              if (!pick) throw firstErr;
              fetched = await this.engine.web.fetchWikipediaArticle(pick, { lang: 'fr', signal, maxLinks: 40 });
            }
          }

          if (!fetched || !fetched.text || fetched.text.trim().length < 60) {
            this._markVisited(candidate.topic, candidate.domain);
            if (attempt + 1 < maxAttempts) continue;
            throw new Error('Article trop court ou ébauche');
          }
          if (isLowValueWikiTopic(fetched.title || '')) {
            this._markVisited(candidate.topic, candidate.domain);
            this._markVisited(fetched.title, candidate.domain);
            if (attempt + 1 < maxAttempts) continue;
            throw new Error('Page méta ou d’homonymie ignorée');
          }

          // Vérification anti-répétition POST-REDIRECTION (titre canonique + empreinte d'extrait)
          const candFp = computeExtractFingerprint(fetched.text);
          const resolvedDuplicate = !o.force && (
            this.isVisited(fetched.title) ||
            (candFp && this._fingerprintSet.has(candFp))
          );
          if (resolvedDuplicate) {
            this.skippedDuplicates++;
            this._markVisited(candidate.topic, candidate.domain);
            this._markVisited(fetched.title, candidate.domain);
            if (fetched.redirectedFrom) this._markVisited(fetched.redirectedFrom, candidate.domain);
            if (o.topic) {
              return { ok: false, duplicate: true, reason: 'duplicate_redirect', title: fetched.title };
            }
            continue;
          }

          art = fetched;
          fp = candFp;
          break;
        }

        if (!art || !candidate) {
          return { ok: false, reason: 'no_fresh_candidates' };
        }

        const resolvedDomain = inferTopicDomain(art.title, candidate.domain);
        this._markVisited(candidate.topic, resolvedDomain);
        this._markVisited(art.title, resolvedDomain);
        if (art.redirectedFrom) this._markVisited(art.redirectedFrom, resolvedDomain);
        if (fp) this._markFingerprint(fp);
        if (candidate.reasonType !== 'random') this.stepsSinceRandom++;

        // 2. Apprentissage texte STDP découpé par lots asynchrones (0 gel UI / micro sur mobile)
        const yieldFrame = () => new Promise(r => setTimeout(r, 0));
        const maxLearnTokens = clamp(Number(o.maxLearnTokens) || 140, 24, 320);
        const allTokens = SequenceLearner.tokenize(art.text);
        const learnTokens = allTokens.length > maxLearnTokens ? allTokens.slice(0, maxLearnTokens) : allTokens;
        const evalTokens = learnTokens.length > 80 ? learnTokens.slice(0, 80) : learnTokens;
        const epochs = clamp(o.epochs || 2, 1, 4);
        const chunkSize = 20;

        const vocabBefore = this.engine.sequence.tokenToId.size;
        const evBefore = this.engine.sequence.evaluate(evalTokens);
        await yieldFrame();
        if (signal && signal.aborted) throw abortError();

        let totalProcessed = 0;
        let lastMeanSurprise = evBefore ? evBefore.meanSurprise : 0.7;
        for (let ep = 0; ep < epochs; ep++) {
          for (let off = 0; off < learnTokens.length; off += chunkSize) {
            if (signal && signal.aborted) throw abortError();
            // Chevauchement de 2 tokens pour préserver les transitions STDP entre lots
            const startIdx = off > 0 ? Math.max(0, off - 2) : 0;
            const slice = learnTokens.slice(startIdx, off + chunkSize);
            const rChunk = this.engine.sequence.learnSequence(slice, { epochs: 1 });
            totalProcessed += rChunk.tokensProcessed || slice.length;
            if (Number.isFinite(rChunk.meanSurprise)) lastMeanSurprise = rChunk.meanSurprise;
            await yieldFrame();
          }
        }
        if (signal && signal.aborted) throw abortError();
        const learnRes = { tokensProcessed: totalProcessed, meanSurprise: lastMeanSurprise };
        const evAfter = this.engine.sequence.evaluate(evalTokens);
        const vocabAfter = this.engine.sequence.tokenToId.size;
        const wordsCount = learnRes.tokensProcessed || Math.max(0, vocabAfter - vocabBefore);
        const pageRes = {
          words: wordsCount,
          surpriseBefore: evBefore ? evBefore.meanSurprise : 0.7,
          surpriseAfter: evAfter ? evAfter.meanSurprise : 0.3
        };
        const webEntry = {
          url: art.url,
          displayUrl: art.url,
          title: art.title,
          words: wordsCount,
          surpriseBefore: Number(pageRes.surpriseBefore.toFixed(3)),
          surpriseAfter: Number(pageRes.surpriseAfter.toFixed(3)),
          vocabSize: vocabAfter,
          learnedAt: ts
        };
        this.engine.web.history.push(webEntry);
        if (this.engine.web.history.length > this.engine.web.historyMax) this.engine.web.history.shift();
        this.engine.web.totalPages++;
        this.engine.web.totalWords += wordsCount;

        // 2b. Synthèse Q→R concise dans dialogueMemory (sans écraser les paires utilisateur)
        const factSentence = extractConciseFactSentence(art);
        let qaAdded = false;
        if (this.engine.gremlin) {
          if (typeof this.engine.gremlin.onWebPageLearned === 'function') {
            this.engine.gremlin.onWebPageLearned(webEntry);
            this.engine.gremlin.pushWorkingMemory(art.title || candidate.topic, 'curiosity', 0.86);
          }
          if (factSentence && typeof this.engine.gremlin.teachWebKnowledge === 'function') {
            qaAdded = !!this.engine.gremlin.teachWebKnowledge(art.title, factSentence);
          }
        }
        const wordsAdded = wordsCount;

        // 3. Apprentissage image miniature 12x12 si activé
        let imageLearned = false;
        let imageLabel = '';
        let imageGrid144 = null;
        const wantImages = o.learnImages !== undefined ? !!o.learnImages : this.learnImages;
        if (wantImages && Array.isArray(art.images) && art.images.length > 0 && !signal.aborted) {
          const im = art.images[0];
          if (im && im.url && isHttpUrl(im.url)) {
            let dec = null;
            try {
              dec = await decodeImageUrlToGrid12(im.url, { signal, timeoutMs: o.imageTimeoutMs || 9000, imageDecoder: o.imageDecoder });
            } catch (e) {
              if (e && e.name === 'AbortError') throw e;
              dec = { ok: false, reason: 'decode' };
            }
            if (dec && dec.ok && !dec.flat && dec.activeCells >= 6) {
              imageLabel = (im.label || art.title || 'Image Wikipédia').slice(0, 40);
              const patRes = this.engine.gremlin.observePattern(dec.grid, {
                train: true, label: imageLabel, source: 'web-image', url: im.url
              });
              imageGrid144 = dec.grid144;
              imageLearned = true;
              this.engine.web.images.push({
                url: im.url,
                pageUrl: art.url,
                label: (patRes && patRes.label) || imageLabel,
                clusterId: patRes ? patRes.clusterId : -1,
                confidence: patRes ? Number((patRes.confidence || 0).toFixed(3)) : 0,
                activeCells: dec.activeCells,
                grid144: dec.grid144,
                learnedAt: ts
              });
              if (this.engine.web.images.length > this.engine.web.imagesMax) {
                this.engine.web.images.splice(0, this.engine.web.images.length - this.engine.web.imagesMax);
              }
              this.engine.web.totalImages++;
            }
          }
        }

        // 4. Alimentation diversifiée de la file avec les nouveaux liens Wikipédia
        const linksQueued = this._enqueueDiverseLinks(art);

        // 5. Neuromodulation intrinsèque (dopamine proportionnelle à la surprise réduite)
        const sBefore = Number((pageRes.surpriseBefore || 0.7).toFixed(3));
        const sAfter = Number((pageRes.surpriseAfter || 0.3).toFixed(3));
        const noveltyReward = clamp(0.25 + Math.max(0, sBefore - sAfter) * 0.75 + (imageLearned ? 0.15 : 0), 0.15, 0.95);
        this.engine.agent.step({ learn: true, manualDopamine: noveltyReward });
        const dopamineAfter = Number(this.engine.agent.lastDopamine.toFixed(3));

        // 6. Annonce vocale concise & journal du Gremlin
        const announcement = this._buildAnnouncement(art.title, candidate.reasonType, wordsAdded, imageLearned);
        this.engine.gremlin.speech = announcement;
        this.engine.gremlin._pushSpeechTurn('gremlin', announcement, 0);
        this.engine.gremlin._emit('web', '🧭');
        this.engine.gremlin._log('web', '🧭', 'Curiosité [' + resolvedDomain + '] : « ' + art.title + ' » (+' + wordsAdded + ' mots' + (imageLearned ? ', +1 img 12×12' : '') + ')');

        const record = {
          topic: candidate.topic,
          title: art.title,
          domain: resolvedDomain,
          url: art.url,
          reason: candidate.reason,
          reasonType: candidate.reasonType,
          status: 'learned',
          wordsAdded,
          imageLearned,
          imageLabel,
          imageGrid144,
          factSentence,
          qaAdded,
          linksQueued,
          surpriseBefore: sBefore,
          surpriseAfter: sAfter,
          dopamineAfter,
          announcement,
          ts
        };
        this.history.push(record);
        if (this.history.length > this.historyMax) this.history.shift();
        this.sessionPages++;

        if (this.onDiscovery) {
          try { this.onDiscovery(record); } catch (e) {}
        }
        this._emitUpdate({ type: 'discovered', record, status: this.getStatus() });
        return { ok: true, record };
      } catch (e) {
        if (e && e.name === 'AbortError') {
          this._emitUpdate({ type: 'aborted', status: this.getStatus() });
          return { ok: false, aborted: true, reason: 'aborted' };
        }
        const msg = String((e && e.message) || e || 'Erreur réseau');
        this.lastError = msg;
        if (lastCandidate && lastCandidate.topic) this._markVisited(lastCandidate.topic, lastCandidate.domain);
        const failRec = {
          topic: lastCandidate ? lastCandidate.topic : '',
          title: lastCandidate ? lastCandidate.topic : '',
          domain: lastCandidate ? (lastCandidate.domain || 'Découverte') : 'Découverte',
          url: '',
          reason: lastCandidate ? lastCandidate.reason : '',
          reasonType: lastCandidate ? lastCandidate.reasonType : 'seed',
          status: 'skipped',
          skipReason: msg.slice(0, 120),
          wordsAdded: 0,
          imageLearned: false,
          linksQueued: 0,
          surpriseBefore: 0,
          surpriseAfter: 0,
          dopamineAfter: Number(this.engine.agent.lastDopamine.toFixed(3)),
          ts
        };
        this.history.push(failRec);
        if (this.history.length > this.historyMax) this.history.shift();
        this._emitUpdate({ type: 'skipped', record: failRec, status: this.getStatus() });
        return { ok: false, skipped: true, reason: msg, record: failRec };
      } finally {
        this.running = false;
        this._abort = null;
        if (this.enabled && !this.pausedByBackground) {
          if (this.sessionPages >= this.maxPagesPerSession) {
            this.enabled = false;
            this.nextRunAt = 0;
            this._emitUpdate({ type: 'budget_reached', status: this.getStatus() });
          } else {
            this._scheduleNext();
          }
        }
      }
    }

    _scheduleNext() {
      clearTimeout(this._timer);
      this._timer = null;
      if (!this.enabled || this.pausedByBackground) {
        this.nextRunAt = 0;
        return;
      }
      const delayMs = this.cooldownSec * 1000;
      this.nextRunAt = Date.now() + delayMs;
      this._timer = setTimeout(() => {
        this.nextRunAt = 0;
        if (this.enabled && !this.pausedByBackground) {
          this.exploreNext({ manual: false });
        }
      }, delayMs);
      this._emitUpdate({ type: 'scheduled', nextRunAt: this.nextRunAt, status: this.getStatus() });
    }

    start(opts) {
      const o = opts || {};
      if (this.sessionPages >= this.maxPagesPerSession) this.sessionPages = 0;
      this.enabled = true;
      this.pausedByBackground = false;
      this._emitUpdate({ type: 'started', status: this.getStatus() });
      if (o.immediate) {
        this.exploreNext({ manual: false });
      } else {
        this._scheduleNext();
      }
      return this.getStatus();
    }

    stop() {
      this.enabled = false;
      this.pausedByBackground = false;
      this.nextRunAt = 0;
      clearTimeout(this._timer);
      this._timer = null;
      if (this._abort) {
        try { this._abort.abort(); } catch (e) {}
      }
      this._emitUpdate({ type: 'stopped', status: this.getStatus() });
      return this.getStatus();
    }

    pauseForBackground() {
      if (!this.enabled && !this.running) return;
      this.pausedByBackground = true;
      this.nextRunAt = 0;
      clearTimeout(this._timer);
      this._timer = null;
      if (this._abort) {
        try { this._abort.abort(); } catch (e) {}
      }
      this._emitUpdate({ type: 'paused_bg', status: this.getStatus() });
    }

    resumeFromBackground() {
      if (!this.pausedByBackground) return;
      this.pausedByBackground = false;
      if (this.enabled && this.sessionPages < this.maxPagesPerSession) {
        this._scheduleNext();
      }
      this._emitUpdate({ type: 'resumed_bg', status: this.getStatus() });
    }

    getStatus() {
      const remSec = this.nextRunAt > Date.now() ? Math.ceil((this.nextRunAt - Date.now()) / 1000) : 0;
      const uniqueDomains = [];
      for (let i = this.visitedMeta.length - 1; i >= 0 && uniqueDomains.length < 4; i--) {
        const d = this.visitedMeta[i] && this.visitedMeta[i].domain;
        if (d && !uniqueDomains.includes(d)) uniqueDomains.push(d);
      }
      return {
        enabled: this.enabled,
        running: this.running,
        pausedByBackground: this.pausedByBackground,
        mode: this.mode,
        sessionPages: this.sessionPages,
        maxPagesPerSession: this.maxPagesPerSession,
        cooldownSec: this.cooldownSec,
        announceVoice: this.announceVoice,
        learnImages: this.learnImages,
        nextRunAt: this.nextRunAt,
        remainingSec: remSec,
        queueSize: this.queue.length,
        visitedCount: this.visited.length,
        uniqueExplored: this.visited.length,
        skippedDuplicates: this.skippedDuplicates,
        recentDomains: uniqueDomains,
        historyCount: this.history.length,
        nextCandidate: this.peekNext(),
        lastError: this.lastError
      };
    }

    toJSON() {
      return {
        mode: this.mode,
        maxPagesPerSession: this.maxPagesPerSession,
        cooldownSec: this.cooldownSec,
        announceVoice: this.announceVoice,
        learnImages: this.learnImages,
        skippedDuplicates: this.skippedDuplicates,
        stepsSinceRandom: this.stepsSinceRandom,
        seeds: this.seeds.slice(0, 32),
        queue: this.queue.slice(0, this.queueMax),
        visited: this.visited.slice(-this.visitedMax),
        visitedMeta: this.visitedMeta.slice(-this.visitedMax),
        fingerprints: this.fingerprints.slice(-this.visitedMax),
        history: this.history.slice(-this.historyMax)
      };
    }

    static fromJSON(engine, data) {
      if (!data || typeof data !== 'object') return new CuriosityEngine(engine);
      return new CuriosityEngine(engine, data);
    }
  }


  /* =========================================================================
   * 12. GremlinTouchController (v1.7) — Classification pure des gestes tactiles
   *     (suivi du doigt, caresse, tapotement, double-tap, appui long, lancer).
   *     Ne dépend d'aucun DOM : testable en Node. L'UI applique les actions.
   * ========================================================================= */
  /* =========================================================================
   * 15. CameraVisionEngine (v1.12) — Vision caméra 100 % locale sur l'appareil
   *     Éteinte par défaut (0 requête réseau, 0 accès matériel au démarrage).
   *     Convertit le flux vidéo ou une photo en grille 12x12 (contraste+Sobel),
   *     détecte le mouvement/changement de scène (AnomalyDetector + NA),
   *     apprend & reconnaît des objets réels étiquetés (PatternLearner + STC).
   * ========================================================================= */
  class CameraVisionEngine {
    constructor(engine, opts) {
      const o = opts || {};
      this.engine = engine;
      this.enabled = false;
      this.active = false;
      this.facingMode = o.facingMode === 'user' ? 'user' : 'environment';
      this.intervalMs = clamp(Number(o.intervalMs) || 1200, 300, 10000);
      this.learnEnabled = o.learnEnabled !== undefined ? !!o.learnEnabled : true;
      this.announceVoice = !!o.announceVoice;
      this.announceCooldownMs = clamp(Number(o.announceCooldownMs) || 8500, 4000, 60000);
      this.motionThreshold = clamp(Number(o.motionThreshold) || 0.22, 0.08, 0.8);

      this.lastAnnounceAt = 0;
      this.lastFrameAt = 0;
      this.lastMotionSpikeAt = 0;
      this.framesProcessed = Math.max(0, Number(o.framesProcessed) || 0);
      this.motionScore = 0;
      this.lastCluster = -1;
      this.lastLabel = '';
      this.lastConfidence = 0;
      this.lastError = '';
      this.statusNote = 'Caméra éteinte';
      this.lastGrid = null;
      this.prevGrid = null;

      this.maxLabels = 64;
      this.visionLabels = []; // [{ clusterId, label, count, lastSeenAt, prototype: number[144] }]

      this.stream = null;
      this.videoEl = null;
      this.timer = null;
      this._offscreenCanvas = null;
      this.onFrame = typeof o.onFrame === 'function' ? o.onFrame : null;
      this.onStateChange = typeof o.onStateChange === 'function' ? o.onStateChange : null;

      if (Array.isArray(o.visionLabels)) {
        for (let i = 0; i < o.visionLabels.length && this.visionLabels.length < this.maxLabels; i++) {
          const it = o.visionLabels[i];
          if (!it || !it.label) continue;
          const clean = String(it.label).replace(/\s+/g, ' ').trim().slice(0, 36);
          if (!clean) continue;
          const proto = Array.isArray(it.prototype) && it.prototype.length === 144
            ? it.prototype.map(v => Number(clamp(Number(v) || 0, 0, 1).toFixed(2)))
            : null;
          this.visionLabels.push({
            clusterId: typeof it.clusterId === 'number' ? it.clusterId : -1,
            label: clean,
            count: Math.max(1, Number(it.count) || 1),
            lastSeenAt: Number(it.lastSeenAt) || 0,
            prototype: proto
          });
        }
      }
    }

    _notifyState() {
      if (typeof this.onStateChange === 'function') {
        try { this.onStateChange(this.getState()); } catch (e) {}
      }
    }

    setPrefs(patch) {
      if (!patch || typeof patch !== 'object') return this.getState();
      if (patch.facingMode === 'user' || patch.facingMode === 'environment') {
        this.facingMode = patch.facingMode;
      }
      if (patch.intervalMs !== undefined) {
        const nextMs = clamp(Number(patch.intervalMs) || 1200, 300, 10000);
        const changed = nextMs !== this.intervalMs;
        this.intervalMs = nextMs;
        if (changed && this.active && this.timer) {
          clearInterval(this.timer);
          this.timer = setInterval(() => this._tickLiveVideo(), this.intervalMs);
        }
      }
      if (patch.learnEnabled !== undefined) this.learnEnabled = !!patch.learnEnabled;
      if (patch.announceVoice !== undefined) this.announceVoice = !!patch.announceVoice;
      this._notifyState();
      return this.getState();
    }

    _normalizeGrid(grid12) {
      const g = new Float64Array(144);
      if (!grid12) return g;
      const len = Math.min(144, grid12.length || 0);
      for (let i = 0; i < len; i++) {
        g[i] = clamp(Number(grid12[i]) || 0, 0, 1);
      }
      return g;
    }

    computeMotion(grid12) {
      if (!this.prevGrid || !grid12) return 0;
      let sumAbs = 0;
      for (let i = 0; i < 144; i++) {
        sumAbs += Math.abs((grid12[i] || 0) - (this.prevGrid[i] || 0));
      }
      const meanAbs = sumAbs / 144;
      return Number(clamp(meanAbs * 2.4, 0, 1).toFixed(3));
    }

    _cosineSimilarity(a, b) {
      if (!a || !b || a.length < 144 || b.length < 144) return 0;
      let dot = 0, na = 0, nb = 0;
      for (let i = 0; i < 144; i++) {
        const va = a[i] || 0;
        const vb = b[i] || 0;
        dot += va * vb;
        na += va * va;
        nb += vb * vb;
      }
      const denom = Math.sqrt(na) * Math.sqrt(nb);
      return denom > 1e-8 ? dot / denom : 0;
    }

    _findBestPrototypeMatch(grid12) {
      let best = null;
      let bestSim = 0;
      for (let i = 0; i < this.visionLabels.length; i++) {
        const entry = this.visionLabels[i];
        if (!entry.prototype || entry.prototype.length !== 144) continue;
        const sim = this._cosineSimilarity(grid12, entry.prototype);
        if (sim > bestSim) {
          bestSim = sim;
          best = entry;
        }
      }
      if (best && bestSim >= 0.72) {
        return { entry: best, similarity: Number(bestSim.toFixed(3)) };
      }
      return null;
    }

    _upsertVisionLabel(clusterId, label, grid12, nowMs) {
      const clean = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 36);
      if (!clean) return null;
      const lower = clean.toLowerCase();
      let entry = this.visionLabels.find(it => it.label.toLowerCase() === lower);
      const compactProto = Array.from(grid12, v => Number(clamp(v, 0, 1).toFixed(2)));
      if (entry) {
        entry.clusterId = clusterId;
        entry.count++;
        entry.lastSeenAt = nowMs;
        if (entry.prototype && entry.prototype.length === 144) {
          for (let i = 0; i < 144; i++) {
            entry.prototype[i] = Number((entry.prototype[i] * 0.65 + compactProto[i] * 0.35).toFixed(2));
          }
        } else {
          entry.prototype = compactProto;
        }
      } else {
        entry = {
          clusterId,
          label: clean,
          count: 1,
          lastSeenAt: nowMs,
          prototype: compactProto
        };
        this.visionLabels.unshift(entry);
        if (this.visionLabels.length > this.maxLabels) {
          this.visionLabels.sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
          this.visionLabels.length = this.maxLabels;
        }
      }
      return entry;
    }

    _teachCameraDialogueSafe(question, answer) {
      const gremlin = this.engine && this.engine.gremlin;
      if (!gremlin || typeof gremlin.teachResponse !== 'function') return false;
      const qTokens = tokenizeDialogue(question);
      const normQ = qTokens.join(' ');
      if (!normQ) return false;
      const existing = (gremlin.dialogueMemory || []).find(it => it.qTokens && it.qTokens.join(' ') === normQ);
      const isProtected = !!(existing && (
        existing.source === 'correction' ||
        existing.source === 'user' ||
        existing.source === 'feedback' ||
        (existing.source !== 'camera' && existing.weight >= 1.25)
      ));
      if (isProtected) return false;
      gremlin.teachResponse(question, answer, {
        source: 'camera',
        weight: 1.12,
        silent: true,
        epochs: 2
      });
      return true;
    }

    /**
     * Traite une grille 12x12 provenant de la caméra en direct, d'une photo ou d'un test unitaire.
     */
    processGrid12(grid12, opts) {
      const o = opts || {};
      const nowMs = typeof o.nowMs === 'number' ? o.nowMs : Date.now();
      const g = this._normalizeGrid(grid12);

      // 1. Détection réelle de mouvement / changement de scène
      const motion = this.computeMotion(g);
      this.motionScore = motion;
      const motionSpike = this.prevGrid !== null && motion >= this.motionThreshold;
      this.prevGrid = new Float64Array(g);
      this.lastGrid = new Float64Array(g);

      let anomalyRes = null;
      if (this.engine && this.engine.anomaly) {
        const val = Number((motion * 100).toFixed(2));
        anomalyRes = this.engine.anomaly.observe(val, { learn: !motionSpike });
        if (motionSpike) {
          this.lastMotionSpikeAt = nowMs;
          const boosted = {
            ...anomalyRes,
            isAnomaly: true,
            surprise: Math.max(anomalyRes.surprise || 0, Number(clamp(motion * 1.4, 0.35, 1.0).toFixed(3)))
          };
          anomalyRes = boosted;
          if (this.engine.gremlin) {
            this.engine.gremlin.observeStreamValue(val, boosted);
          } else if (this.engine.agent) {
            this.engine.agent.noradrenaline = clamp(this.engine.agent.noradrenaline + 0.22, 0.08, 1.0);
          }
        }
      }

      // 2. Apprentissage / reconnaissance SNN (PatternLearner + GremlinCreature)
      const doLearn = o.forceLearn !== undefined ? !!o.forceLearn : (this.learnEnabled || motionSpike);
      const cleanLabel = o.label ? String(o.label).replace(/\s+/g, ' ').trim().slice(0, 36) : undefined;
      const obs = this.engine.gremlin.observePattern(g, {
        train: doLearn,
        label: cleanLabel,
        source: o.source || 'camera'
      });

      let matchedLabel = obs ? obs.label : '';
      let matchedConf = obs ? (obs.confidence || 0) : 0;
      let recognized = !!(obs && obs.recognized);
      const cid = obs ? obs.clusterId : -1;

      if (cleanLabel && cid >= 0) {
        this._upsertVisionLabel(cid, cleanLabel, g, nowMs);
        matchedLabel = cleanLabel;
      } else {
        const protoMatch = this._findBestPrototypeMatch(g);
        const byCluster = cid >= 0 ? this.visionLabels.find(it => it.clusterId === cid) : null;
        if (protoMatch && (!byCluster || protoMatch.similarity >= 0.78)) {
          matchedLabel = protoMatch.entry.label;
          matchedConf = Math.max(matchedConf, protoMatch.similarity);
          recognized = true;
          protoMatch.entry.count++;
          protoMatch.entry.lastSeenAt = nowMs;
        } else if (byCluster) {
          matchedLabel = byCluster.label;
          recognized = true;
          byCluster.count++;
          byCluster.lastSeenAt = nowMs;
        }
        if (recognized && matchedLabel && this.engine.gremlin) {
          this.engine.gremlin.visionState.lastLabel = matchedLabel;
          this.engine.gremlin.visionState.lastConfidence = Number(matchedConf.toFixed(3));
          this.engine.gremlin.speech = 'Caméra : je reconnais « ' + matchedLabel + ' » (' + Math.round(matchedConf * 100) + ' %).';
        }
      }

      if (this.engine.pattern) {
        this.engine.pattern.lastGrid = Array.from(g);
      }

      this.lastFrameAt = nowMs;
      this.framesProcessed++;
      this.lastCluster = cid;
      this.lastLabel = matchedLabel;
      this.lastConfidence = Number(matchedConf.toFixed(3));

      let announcementText = null;
      if (this.announceVoice && (nowMs - this.lastAnnounceAt >= this.announceCooldownMs)) {
        if (recognized && matchedLabel && !/^Cluster #/i.test(matchedLabel)) {
          announcementText = 'Je vois ' + matchedLabel + '.';
          this.lastAnnounceAt = nowMs;
        } else if (motionSpike) {
          announcementText = 'Oh ! Quelque chose a bougé devant moi.';
          this.lastAnnounceAt = nowMs;
        }
      }

      const out = {
        clusterId: cid,
        label: matchedLabel,
        confidence: this.lastConfidence,
        recognized,
        motionScore: motion,
        motionSpike,
        anomaly: anomalyRes,
        framesProcessed: this.framesProcessed,
        announcementText,
        grid: g
      };

      if (typeof this.onFrame === 'function') {
        try { this.onFrame(out); } catch (e) {}
      }
      return out;
    }

    /**
     * Enseigne un nom d'objet réel à une grille 12x12 avec plasticité STC renforcée,
     * mémoire de travail et fiche dialogue Q->R sans écraser les réponses utilisateur.
     */
    teachGridLabel(grid12, label, opts) {
      const o = opts || {};
      const nowMs = typeof o.nowMs === 'number' ? o.nowMs : Date.now();
      const clean = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 36);
      if (!clean) return { ok: false, error: 'Nom d’objet vide.' };
      const g = this._normalizeGrid(grid12);
      const pat = this.engine && this.engine.pattern;
      const gremlin = this.engine && this.engine.gremlin;
      if (!pat || !gremlin) return { ok: false, error: 'Moteur vision indisponible.' };

      // 2 passes WTA + STDP + renforcement DA + capture STC pour ancrer l'objet
      let res = pat.trainPattern(g);
      res = pat.trainPattern(g);
      pat.setClusterLabel(res.clusterId, clean);
      pat.reinforce(res.clusterId, 0.9);
      pat.net.captureTaggedSynapses(0.65);

      const obs = gremlin.observePattern(g, { train: true, label: clean, source: 'camera-teach' });
      const cid = obs ? obs.clusterId : res.clusterId;
      const conf = obs ? obs.confidence : res.confidence;

      const entry = this._upsertVisionLabel(cid, clean, g, nowMs);
      this.lastGrid = new Float64Array(g);
      this.lastCluster = cid;
      this.lastLabel = clean;
      this.lastConfidence = Number((conf || 0).toFixed(3));
      this.lastFrameAt = nowMs;

      gremlin.pushWorkingMemory(clean, 'vision', 0.95);
      if (this.engine.agent && this.engine.agent.net) {
        this.engine.agent.net.dopamine = clamp(this.engine.agent.net.dopamine + 0.35, -3.0, 3.0);
      }

      // Mémoire Q->R sûre (respecte toujours les réponses apprises par l'utilisateur)
      this._teachCameraDialogueSafe(
        'Que vois-tu ?',
        'Je vois : ' + clean + ' devant la caméra.'
      );
      this._teachCameraDialogueSafe(
        'À quoi ressemble ' + clean + ' ?',
        'J’ai appris à reconnaître ' + clean + ' par la caméra (cluster #' + (cid + 1) + ').'
      );

      gremlin.speech = 'Objet appris par la caméra : « ' + clean + ' » !';
      this._notifyState();
      return {
        ok: true,
        clusterId: cid,
        label: clean,
        confidence: this.lastConfidence,
        entry
      };
    }

    teachCurrentView(label, opts) {
      const g = this.lastGrid || (this.engine && this.engine.pattern && this.engine.pattern.lastGrid);
      if (!g || g.length < 144) {
        return { ok: false, error: 'Aucune image capturée. Active la caméra ou importe une photo d’abord.' };
      }
      return this.teachGridLabel(g, label, opts);
    }

    getVisionLabels() {
      return this.visionLabels.slice().sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
    }

    _getOffscreenCanvas() {
      if (!this._offscreenCanvas && typeof document !== 'undefined') {
        const cv = document.createElement('canvas');
        cv.width = 48;
        cv.height = 48;
        this._offscreenCanvas = cv;
      }
      return this._offscreenCanvas;
    }

    captureFromVideo(videoEl, opts) {
      const vid = videoEl || this.videoEl;
      if (!vid) return null;
      const vw = vid.videoWidth || vid.width || 0;
      const vh = vid.videoHeight || vid.height || 0;
      if (vw <= 0 || vh <= 0) return null;
      const cv = this._getOffscreenCanvas();
      if (!cv) return null;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      const side = Math.min(vw, vh);
      const sx = Math.floor((vw - side) / 2);
      const sy = Math.floor((vh - side) / 2);
      ctx.drawImage(vid, sx, sy, side, side, 0, 0, 48, 48);
      const imgData = ctx.getImageData(0, 0, 48, 48);
      const enc = imageDataToGrid12(imgData.data, 48, 48, (opts && opts.mode) || 'auto');
      return this.processGrid12(enc.grid, opts);
    }

    captureFromImageElement(imgEl, opts) {
      if (!imgEl) return null;
      const iw = imgEl.naturalWidth || imgEl.width || 0;
      const ih = imgEl.naturalHeight || imgEl.height || 0;
      if (iw <= 0 || ih <= 0) return null;
      const cv = this._getOffscreenCanvas();
      if (!cv) return null;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      const side = Math.min(iw, ih);
      const sx = Math.floor((iw - side) / 2);
      const sy = Math.floor((ih - side) / 2);
      ctx.drawImage(imgEl, sx, sy, side, side, 0, 0, 48, 48);
      const imgData = ctx.getImageData(0, 0, 48, 48);
      const enc = imageDataToGrid12(imgData.data, 48, 48, (opts && opts.mode) || 'auto');
      return this.processGrid12(enc.grid, { ...(opts || {}), source: 'camera-photo' });
    }

    _tickLiveVideo() {
      if (!this.active || !this.videoEl) return;
      try {
        this.captureFromVideo(this.videoEl, { source: 'camera' });
      } catch (e) {
        this.lastError = 'Capture vidéo impossible : ' + (e && e.message ? e.message : String(e));
      }
    }

    async start(videoEl, opts) {
      const o = opts || {};
      if (o.facingMode === 'user' || o.facingMode === 'environment') this.facingMode = o.facingMode;
      this.stop('restart');
      this.videoEl = videoEl || this.videoEl;
      this.lastError = '';

      // Permission Android native si plugin Capacitor disponible
      try {
        const cap = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.GremlinNative) || null;
        if (cap && typeof cap.requestCameraPermission === 'function') {
          const perm = await cap.requestCameraPermission();
          if (perm && perm.status === 'denied') {
            this.lastError = 'Permission caméra refusée sur Android. Utilise « Importer photo » ou autorise la caméra dans les réglages.';
            this.statusNote = 'Permission refusée';
            this._notifyState();
            return { ok: false, error: this.lastError };
          }
        }
      } catch (e) {}

      const md = (typeof navigator !== 'undefined' && navigator.mediaDevices) || null;
      if (!md || typeof md.getUserMedia !== 'function') {
        this.lastError = 'Caméra en direct indisponible dans ce navigateur. Utilise « Importer photo ».';
        this.statusNote = 'Caméra indisponible';
        this._notifyState();
        return { ok: false, error: this.lastError };
      }

      let stream = null;
      try {
        stream = await md.getUserMedia({
          video: {
            facingMode: { ideal: this.facingMode },
            width: { ideal: 320 },
            height: { ideal: 240 }
          },
          audio: false
        });
      } catch (errFirst) {
        try {
          stream = await md.getUserMedia({ video: true, audio: false });
        } catch (err) {
          const name = err && err.name ? err.name : '';
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            this.lastError = 'Accès à la caméra refusé. Tu peux autoriser la caméra ou utiliser « Importer photo ».';
            this.statusNote = 'Permission refusée';
          } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            this.lastError = 'Aucune caméra détectée sur cet appareil. Utilise « Importer photo ».';
            this.statusNote = 'Aucune caméra';
          } else {
            this.lastError = 'Impossible d’ouvrir la caméra (' + (err && err.message ? err.message : name || 'erreur') + ').';
            this.statusNote = 'Erreur caméra';
          }
          this._notifyState();
          return { ok: false, error: this.lastError };
        }
      }

      this.stream = stream;
      this.enabled = true;
      this.active = true;
      this.statusNote = 'Caméra active (' + (this.facingMode === 'user' ? 'avant' : 'arrière') + ') · 100 % local';
      if (this.videoEl) {
        try {
          this.videoEl.srcObject = stream;
          this.videoEl.muted = true;
          this.videoEl.playsInline = true;
          const p = this.videoEl.play && this.videoEl.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (e) {}
      }

      this.timer = setInterval(() => this._tickLiveVideo(), this.intervalMs);
      this._notifyState();
      return { ok: true, facingMode: this.facingMode };
    }

    stop(reason) {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      if (this.stream) {
        try {
          const tracks = typeof this.stream.getTracks === 'function' ? this.stream.getTracks() : [];
          for (let i = 0; i < tracks.length; i++) {
            try { if (typeof tracks[i].stop === 'function') tracks[i].stop(); } catch (e) {}
          }
        } catch (e) {}
        this.stream = null;
      }
      if (this.videoEl) {
        try { this.videoEl.srcObject = null; } catch (e) {}
      }
      this.active = false;
      this.enabled = false;
      if (reason === 'background') {
        this.statusNote = 'Caméra coupée automatiquement en arrière-plan';
      } else if (reason !== 'restart') {
        this.statusNote = 'Caméra éteinte';
      }
      this._notifyState();
      return true;
    }

    pauseForBackground() {
      if (!this.active && !this.stream) return false;
      return this.stop('background');
    }

    async toggleFacing(videoEl) {
      this.facingMode = this.facingMode === 'environment' ? 'user' : 'environment';
      if (this.active) {
        return await this.start(videoEl || this.videoEl, { facingMode: this.facingMode });
      }
      this._notifyState();
      return { ok: true, facingMode: this.facingMode };
    }

    getState() {
      return {
        enabled: this.enabled,
        active: this.active,
        facingMode: this.facingMode,
        intervalMs: this.intervalMs,
        learnEnabled: this.learnEnabled,
        announceVoice: this.announceVoice,
        framesProcessed: this.framesProcessed,
        motionScore: this.motionScore,
        lastCluster: this.lastCluster,
        lastLabel: this.lastLabel,
        lastConfidence: this.lastConfidence,
        lastFrameAt: this.lastFrameAt,
        lastError: this.lastError,
        statusNote: this.statusNote,
        labelsCount: this.visionLabels.length
      };
    }

    toJSON() {
      return {
        prefs: {
          facingMode: this.facingMode,
          intervalMs: this.intervalMs,
          learnEnabled: this.learnEnabled,
          announceVoice: this.announceVoice
        },
        framesProcessed: this.framesProcessed,
        visionLabels: this.visionLabels.slice(0, this.maxLabels).map(it => ({
          clusterId: it.clusterId,
          label: it.label,
          count: it.count,
          lastSeenAt: it.lastSeenAt,
          prototype: it.prototype ? it.prototype.slice() : null
        }))
      };
    }

    static fromJSON(engine, data) {
      if (!data || typeof data !== 'object') return new CameraVisionEngine(engine);
      const prefs = data.prefs || {};
      return new CameraVisionEngine(engine, {
        facingMode: prefs.facingMode,
        intervalMs: prefs.intervalMs,
        learnEnabled: prefs.learnEnabled,
        announceVoice: prefs.announceVoice,
        framesProcessed: data.framesProcessed || 0,
        visionLabels: Array.isArray(data.visionLabels) ? data.visionLabels : []
      });
    }
  }


  /* =========================================================================
   * 13. WebPortalEngine (v1.14) — Porte Web / Promenade libre sur Internet
   *     - OFF par défaut au démarrage (0 requête réseau au cold start)
   *     - Validation URL stricte + blocage SSRF (IP privées/locales/CGNAT/loopback)
   *     - Multi-sources : Promenade libre (mix), Web ouvert (URL + liens sortants),
   *       Wikipédia FR, Wiktionnaire FR, Wikivoyage FR, Wikiquote FR
   *     - Apprentissage SNN complet : SequenceLearner, dialogueMemory, workingMemory,
   *       freeSpeechLog (réaction spontanée) + anti-répétition + Carnet de promenade
   * ========================================================================= */
  const PORTAL_BLOCKED_EXT_RE = /\.(png|jpe?g|gif|webp|svg|ico|bmp|mp4|webm|mp3|wav|ogg|pdf|zip|gz|tar|rar|7z|exe|apk|dmg|iso|woff2?|ttf|eot|css|js|map)(\?|$)/i;
  const PORTAL_JUNK_PATH_RE = /\/(login|signin|signup|register|auth|oauth|logout|cart|checkout|privacy|cookies?|terms|legal|ads?|share|sharer|intent\/tweet|wp-admin|wp-login)/i;

  function _isBlockedIPv4Literal(host) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!m) return false;
    const b0 = Number(m[1]), b1 = Number(m[2]), b2 = Number(m[3]), b3 = Number(m[4]);
    if (b0 > 255 || b1 > 255 || b2 > 255 || b3 > 255) return true;
    if (b0 === 0 || b0 === 10 || b0 === 127) return true;
    if (b0 === 169 && b1 === 254) return true;
    if (b0 === 172 && b1 >= 16 && b1 <= 31) return true;
    if (b0 === 192 && b1 === 168) return true;
    if (b0 === 100 && b1 >= 64 && b1 <= 127) return true;
    if (b0 === 198 && (b1 === 18 || b1 === 19)) return true;
    if (b0 >= 224) return true;
    return false;
  }

  function validatePublicUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s || s.length > 2048) return { ok: false, reason: 'URL vide ou trop longue' };
    let u;
    try {
      u = new URL(s);
    } catch (e) {
      return { ok: false, reason: 'Format d’URL invalide' };
    }
    const proto = (u.protocol || '').toLowerCase();
    if (proto !== 'https:' && proto !== 'http:') {
      return { ok: false, reason: 'Seuls http:// et https:// sont autorisés' };
    }
    if (u.username || u.password) {
      return { ok: false, reason: 'Identifiants dans l’URL interdits' };
    }
    const host = (u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return { ok: false, reason: 'Nom d’hôte manquant' };
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.lan') ||
      host.endsWith('.home.arpa')
    ) {
      return { ok: false, reason: 'Hôte local interdit' };
    }
    // IP numérique entière ou hexadécimale (ex. http://2130706433 ou 0x7f000001)
    if (/^(0x[0-9a-f]+|\d+|0[0-7]+)$/i.test(host)) {
      return { ok: false, reason: 'Adresse IP numérique brute interdite' };
    }
    if (_isBlockedIPv4Literal(host)) {
      return { ok: false, reason: 'Adresse IP privée ou locale bloquée (anti-SSRF)' };
    }
    // IPv6 loopback, unspecified, ULA, link-local, IPv4-mapped
    if (host.includes(':')) {
      const h = host.toLowerCase();
      if (
        h === '::1' || h === '::' || h === '0:0:0:0:0:0:0:1' || h === '0:0:0:0:0:0:0:0' ||
        h.startsWith('fc') || h.startsWith('fd') ||
        h.startsWith('fe8') || h.startsWith('fe9') || h.startsWith('fea') || h.startsWith('feb') ||
        h.startsWith('::ffff:') || h.startsWith('ff')
      ) {
        return { ok: false, reason: 'Adresse IPv6 locale/privée bloquée (anti-SSRF)' };
      }
    }
    if (PORTAL_BLOCKED_EXT_RE.test(u.pathname || '')) {
      return { ok: false, reason: 'Type de fichier média/binaire ignoré' };
    }
    u.hash = '';
    return { ok: true, url: u.toString(), domain: host };
  }

  function parseSafeHtml(html, baseUrl) {
    const raw = String(html || '');
    let title = '';
    let text = '';
    const links = [];
    const seenUrls = new Set();

    const pushLink = (href, label) => {
      if (links.length >= 25) return;
      if (!href || /^\s*(#|mailto:|tel:|javascript:|data:|blob:)/i.test(href)) return;
      let abs = '';
      try {
        abs = new URL(href, baseUrl).toString();
      } catch (e) {
        return;
      }
      const v = validatePublicUrl(abs);
      if (!v.ok) return;
      if (PORTAL_JUNK_PATH_RE.test(v.url)) return;
      if (v.url === baseUrl || seenUrls.has(v.url)) return;
      seenUrls.add(v.url);
      const cleanLabel = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 72) || v.domain;
      links.push({ url: v.url, label: cleanLabel, domain: v.domain });
    };

    const BOILERPLATE_LINE_RE = /\b(accepter les cookies|tout accepter|tout refuser|gérer mes choix|politique de confidentialité|mentions légales|conditions d['’]utilisation|se connecter|s['’]inscrire|mot de passe oublié|cookie policy|accept all cookies|privacy policy|sign in|log in|enable javascript|javascript is required|veuillez activer javascript|browser is not supported|access denied|cloudflare)\b/i;
    const JS_SHELL_RE = /\b(enable javascript|javascript is required|veuillez activer javascript|you need to enable javascript|this app requires javascript|please turn javascript on|checking your browser|just a moment\.\.\.|access denied)\b/i;
    let sentences = [];

    if (typeof DOMParser !== 'undefined') {
      try {
        const doc = new DOMParser().parseFromString(raw, 'text/html');
        title = (doc.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
        const anchors = doc.querySelectorAll('a[href]');
        for (let i = 0; i < anchors.length && links.length < 25; i++) {
          const a = anchors[i];
          const href = a.getAttribute('href');
          const lbl = (a.textContent || '').trim();
          if (lbl.length >= 3) pushLink(href, lbl);
        }
        const junk = doc.querySelectorAll('script, style, noscript, svg, template, iframe, nav, footer, header, aside, form, button, [role="navigation"], [role="banner"], [role="contentinfo"], [aria-modal="true"]');
        for (let i = 0; i < junk.length; i++) junk[i].remove();
        const allEls = doc.querySelectorAll('[id], [class]');
        for (let i = 0; i < allEls.length; i++) {
          const el = allEls[i];
          const sig = ((el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')).toLowerCase();
          if (/\b(cookie|consent|gdpr|rgpd|banner|popup|modal|sidebar|breadcrumb|menu-nav|newsletter|paywall)\b/.test(sig) && !/article|content|main/.test(sig)) {
            el.remove();
          }
        }
        const mainEl = doc.querySelector('article, main, [role="main"], .mw-parser-output') || doc.body;
        if (mainEl) {
          const blocks = mainEl.querySelectorAll('p, h1, h2, h3, blockquote, li');
          const seen = new Set();
          if (blocks.length > 0) {
            for (let i = 0; i < blocks.length; i++) {
              const line = (blocks[i].textContent || '').replace(/\s+/g, ' ').trim();
              if (line.length < 24 || BOILERPLATE_LINE_RE.test(line)) continue;
              const words = line.match(/[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]*/g) || [];
              if (words.length < 5) continue;
              const k = line.toLowerCase();
              if (seen.has(k)) continue;
              seen.add(k);
              sentences.push(line.slice(0, 600));
            }
          }
          text = sentences.length > 0
            ? sentences.join('\n')
            : (mainEl.textContent || '').replace(/\s+/g, ' ').trim();
        }
      } catch (e) {
        text = '';
      }
    }

    if (!text) {
      const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
      if (tm) title = decodeHtmlEntities(tm[1]).replace(/\s+/g, ' ').trim().slice(0, 120);
      const mainMatch = /<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(raw);
      const targetHtml = (mainMatch && mainMatch[2] && mainMatch[2].length > 180) ? mainMatch[2] : raw;
      const ex = extractTextFromHtml(targetHtml);
      const rawSents = (ex && Array.isArray(ex.sentences)) ? ex.sentences : [];
      sentences = rawSents.filter(s => !BOILERPLATE_LINE_RE.test(s));
      text = sentences.length > 0 ? sentences.join('\n') : ((typeof ex === 'string') ? ex : String((ex && ex.text) || ''));
      if (!title && ex && ex.title) title = String(ex.title).trim().slice(0, 120);
      const linkRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = linkRe.exec(raw)) !== null && links.length < 25) {
        const lbl = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
        if (lbl.length >= 3) pushLink(m[1], lbl);
      }
    }

    const cleanOut = text.replace(/[ \t]+/g, ' ').trim().slice(0, 6000);
    const wordCount = (cleanOut.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{3,}/g) || []).length;
    const rawNoTags = raw.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
    const jsShellHit = JS_SHELL_RE.test(rawNoTags) || JS_SHELL_RE.test(cleanOut);
    let poorContent = false;
    let poorReason = '';
    if (cleanOut.length < 55 || wordCount < 7) {
      poorContent = true;
      poorReason = jsShellHit
        ? 'Page JavaScript / bandeau sans texte exploitable'
        : 'Page trop pauvre en texte exploitable';
    } else if (jsShellHit && cleanOut.length < 180) {
      poorContent = true;
      poorReason = 'Page JavaScript / protection anti-bot détectée';
    }

    return {
      title: title || (baseUrl ? baseUrl.replace(/^https?:\/\//i, '').slice(0, 60) : 'Page web'),
      text: cleanOut,
      sentences,
      links,
      poorContent,
      poorReason
    };
  }

  const PORTAL_STOPWORDS_FR = new Set([
    'les','des','une','pour','dans','avec','plus','tout','tous','toute','toutes','cette','cet','ces',
    'comme','mais','aussi','entre','vers','chez','sans','sous','après','avant','pendant','depuis',
    'dont','elle','elles','nous','vous','leur','leurs','sont','être','avoir','fait','faire','peut',
    'peuvent','très','bien','même','autre','autres','ainsi','donc','alors','encore','toujours','jamais',
    'plusieurs','quelques','chaque','celui','celle','ceux','celles','lequel','laquelle','où','quand',
    'comment','pourquoi','parce','page','site','article','wikipédia','wikipedia','wikivoyage','wiktionnaire',
    'wikiquote','accueil','modifier','source','voir','lire','suite','cookies','cookie','javascript','http','https'
  ]);

  function extractPortalConcepts(title, text, maxCount) {
    const lim = maxCount || 6;
    const freq = new Map();
    const addWords = (str, boost) => {
      const toks = String(str || '').toLowerCase().match(/[a-zà-öø-ÿ]{4,}/g) || [];
      for (let i = 0; i < toks.length; i++) {
        const w = toks[i];
        if (PORTAL_STOPWORDS_FR.has(w)) continue;
        freq.set(w, (freq.get(w) || 0) + boost);
      }
    };
    addWords(title, 3.0);
    addWords(text, 1.0);
    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, lim)
      .map(e => e[0]);
  }

  function extractSalientPortalFact(text, title) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    const sents = clean.split(/(?<=[.!?…])\s+/).map(s => s.trim()).filter(s => s.length >= 28);
    if (sents.length === 0) return clean.slice(0, 210);
    const titleWords = new Set((String(title || '').toLowerCase().match(/[a-zà-öø-ÿ]{4,}/g) || []));
    let best = sents[0];
    let bestScore = -1;
    for (let i = 0; i < Math.min(sents.length, 6); i++) {
      const s = sents[i];
      if (s.length > 260) continue;
      let sc = (i === 0 ? 1.5 : 1.0);
      const low = s.toLowerCase();
      for (const tw of titleWords) {
        if (low.includes(tw)) sc += 1.2;
      }
      if (s.length >= 50 && s.length <= 210) sc += 0.8;
      if (sc > bestScore) { bestScore = sc; best = s; }
    }
    return best.slice(0, 220);
  }

  /** Empreinte 12x12 déterministe (lexicale/sémantique) d'une page visitée pour le cortex PatternLearner. */
  function buildPortalImprint12x12(title, concepts, domain) {
    const grid = new Float64Array(144);
    const seedStr = [String(title || ''), String(domain || ''), ...(Array.isArray(concepts) ? concepts : [])].join('|').toLowerCase();
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    for (let k = 0; k < 20; k++) {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      const x = (h >>> 16) % 6;
      const y = (h >>> 24) % 12;
      grid[y * 12 + x] = 1.0;
      grid[y * 12 + (11 - x)] = 1.0;
    }
    return Array.from(grid);
  }

  const PORTAL_WIKI_SOURCES = {
    wiki:       { id: 'wiki',       label: 'Wikipédia FR',    host: 'fr.wikipedia.org',  badge: 'Wikipédia' },
    wiktionary: { id: 'wiktionary', label: 'Wiktionnaire FR', host: 'fr.wiktionary.org', badge: 'Wiktionnaire' },
    wikivoyage: { id: 'wikivoyage', label: 'Wikivoyage FR',   host: 'fr.wikivoyage.org', badge: 'Wikivoyage' },
    wikiquote:  { id: 'wikiquote',  label: 'Wikiquote FR',    host: 'fr.wikiquote.org',  badge: 'Wikiquote' }
  };

  const PORTAL_DEFAULT_BOOKMARKS = [
    { url: 'https://fr.wikivoyage.org/wiki/Accueil', label: 'Wikivoyage FR — Découvrir le monde' },
    { url: 'https://fr.wiktionary.org/wiki/Wiktionnaire:Page_d%E2%80%99accueil', label: 'Wiktionnaire FR — Trésor des mots' },
    { url: 'https://fr.wikiquote.org/wiki/Wikiquote:Accueil', label: 'Wikiquote FR — Idées & citations' }
  ];

  class WebPortalEngine {
    constructor(engine, opts) {
      const o = opts || {};
      this.engine = engine;
      this.mode = ['mix', 'open', 'wiki', 'wiktionary', 'wikivoyage', 'wikiquote'].includes(o.mode) ? o.mode : 'mix';
      this.maxHops = clamp(Math.round(o.maxHops !== undefined ? o.maxHops : 6), 2, 15);
      this.cooldownSec = clamp(Math.round(o.cooldownSec !== undefined ? o.cooldownSec : 40), 15, 120);
      this.announceVoice = o.announceVoice !== undefined ? !!o.announceVoice : false;

      // Toujours OFF au démarrage (0 requête réseau au cold start)
      this.autoEnabled = false;
      this.strolling = false;
      this.outOfHome = false;
      this._pausedByBackground = false;
      this._timer = null;
      this.sessionHops = 0;
      this.currentStop = null;
      this.lastError = null;
      this.lastStatusNote = 'Porte fermée · Gremlin à la maison (0 requête au démarrage).';
      this.discoveredLinks = []; // frontier [{ url, label, domain }]
      this._mixIndex = 0;

      this.visitedUrls = new Set(Array.isArray(o.visitedUrls) ? o.visitedUrls.slice(-800) : []);
      this.visitedKeys = new Set(Array.isArray(o.visitedKeys) ? o.visitedKeys.slice(-800) : []);
      this.fingerprints = new Set(Array.isArray(o.fingerprints) ? o.fingerprints.slice(-800) : []);
      this.portalLog = Array.isArray(o.portalLog) ? o.portalLog.slice(0, 60) : [];
      this._bookmarksCustomized = Array.isArray(o.bookmarks);
      this.bookmarks = Array.isArray(o.bookmarks) && o.bookmarks.length > 0
        ? o.bookmarks.slice(0, 20).map(b => ({ url: String(b.url || ''), label: String(b.label || b.url || '').slice(0, 72) })).filter(b => validatePublicUrl(b.url).ok)
        : PORTAL_DEFAULT_BOOKMARKS.slice();

      this.fetchImpl = typeof o.fetchImpl === 'function' ? o.fetchImpl : null;
      this.nativePlugin = o.nativePlugin || null;
      this.onUpdate = typeof o.onUpdate === 'function' ? o.onUpdate : null;
      this.onDiscovery = typeof o.onDiscovery === 'function' ? o.onDiscovery : null;
    }

    _getNative() {
      if (this.nativePlugin) return this.nativePlugin;
      try {
        if (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.GremlinNative) {
          return window.Capacitor.Plugins.GremlinNative;
        }
      } catch (e) {}
      return null;
    }

    _emit() {
      if (typeof this.onUpdate === 'function') {
        try { this.onUpdate(this.getStatus()); } catch (e) {}
      }
    }

    setConfig(cfg) {
      if (!cfg || typeof cfg !== 'object') return this.getStatus();
      if (['mix', 'open', 'wiki', 'wiktionary', 'wikivoyage', 'wikiquote'].includes(cfg.mode)) this.mode = cfg.mode;
      if (cfg.maxHops !== undefined) this.maxHops = clamp(Math.round(Number(cfg.maxHops) || 6), 2, 15);
      if (cfg.cooldownSec !== undefined) this.cooldownSec = clamp(Math.round(Number(cfg.cooldownSec) || 40), 15, 120);
      if (cfg.announceVoice !== undefined) this.announceVoice = !!cfg.announceVoice;
      this._emit();
      return this.getStatus();
    }

    addBookmark(rawUrl, label) {
      const v = validatePublicUrl(rawUrl);
      if (!v.ok) return { ok: false, reason: v.reason };
      if (this.bookmarks.some(b => b.url === v.url)) {
        return { ok: true, already: true, bookmark: this.bookmarks.find(b => b.url === v.url) };
      }
      const bm = { url: v.url, label: String(label || v.domain).trim().slice(0, 72) || v.domain };
      this._bookmarksCustomized = true;
      this.bookmarks.unshift(bm);
      if (this.bookmarks.length > 20) this.bookmarks.length = 20;
      this._emit();
      return { ok: true, bookmark: bm };
    }

    removeBookmark(url) {
      const before = this.bookmarks.length;
      this._bookmarksCustomized = true;
      this.bookmarks = this.bookmarks.filter(b => b.url !== url);
      this._emit();
      return this.bookmarks.length !== before;
    }

    _rememberVisit(url, title, excerpt) {
      if (url) {
        this.visitedUrls.add(url);
        if (this.visitedUrls.size > 800) {
          const first = this.visitedUrls.values().next().value;
          this.visitedUrls.delete(first);
        }
      }
      const key = canonicalTopicKey(title || '');
      if (key) {
        this.visitedKeys.add(key);
        if (this.visitedKeys.size > 800) {
          const first = this.visitedKeys.values().next().value;
          this.visitedKeys.delete(first);
        }
      }
      const fp = computeChecksum(canonicalTopicKey(String(excerpt || '').slice(0, 320)));
      if (fp) {
        this.fingerprints.add(fp);
        if (this.fingerprints.size > 800) {
          const first = this.fingerprints.values().next().value;
          this.fingerprints.delete(first);
        }
      }
    }

    _isAlreadySeen(url, title, excerpt) {
      if (url && this.visitedUrls.has(url)) return true;
      const key = canonicalTopicKey(title || '');
      if (key && this.visitedKeys.has(key)) return true;
      if (excerpt) {
        const fp = computeChecksum(canonicalTopicKey(String(excerpt).slice(0, 320)));
        if (fp && this.fingerprints.has(fp)) return true;
      }
      return false;
    }

    async _fetchJson(url) {
      const fn = this.fetchImpl || (typeof fetch === 'function' ? fetch : null);
      if (!fn) throw new Error('fetch indisponible');
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
      try {
        const res = await fn(url, ctrl ? { signal: ctrl.signal } : undefined);
        if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'erreur'));
        return await res.json();
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async _fetchWikimediaRandom(sourceId) {
      const src = PORTAL_WIKI_SOURCES[sourceId] || PORTAL_WIKI_SOURCES.wiki;
      const apiUrl = 'https://' + src.host + '/w/api.php?action=query&generator=random&grnnamespace=0&grnlimit=6&prop=extracts|info|links&exintro=1&explaintext=1&exchars=900&inprop=url&pllimit=15&plnamespace=0&format=json&origin=*';
      const data = await this._fetchJson(apiUrl);
      const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      let chosen = null;
      for (const p of pages) {
        if (!p || !p.title || !p.extract || p.extract.trim().length < 60) continue;
        if (isLowValueWikiTopic(p.title)) continue;
        const pageUrl = p.fullurl || ('https://' + src.host + '/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_')));
        if (this._isAlreadySeen(pageUrl, p.title, p.extract)) continue;
        chosen = { p, pageUrl };
        break;
      }
      if (!chosen && pages.length > 0) {
        const p = pages.find(x => x && x.title && x.extract && x.extract.trim().length >= 30) || pages[0];
        if (p && p.title) {
          chosen = { p, pageUrl: p.fullurl || ('https://' + src.host + '/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_'))) };
        }
      }
      if (!chosen) throw new Error('Aucun nouvel article trouvé sur ' + src.label);
      const outLinks = [];
      if (Array.isArray(chosen.p.links)) {
        for (const l of chosen.p.links) {
          if (!l || !l.title || isLowValueWikiTopic(l.title)) continue;
          const lu = 'https://' + src.host + '/wiki/' + encodeURIComponent(l.title.replace(/ /g, '_'));
          if (!this.visitedUrls.has(lu)) {
            outLinks.push({ url: lu, label: l.title, domain: src.host });
          }
        }
      }
      return {
        url: chosen.pageUrl,
        domain: src.host,
        title: chosen.p.title,
        text: chosen.p.extract,
        links: outLinks.slice(0, 15),
        source: src.id,
        sourceLabel: src.label
      };
    }

    async _fetchOpenUrl(rawUrl) {
      const v = validatePublicUrl(rawUrl);
      if (!v.ok) throw new Error(v.reason);

      // Si c'est un wiki Wikimedia FR, utiliser l'API MediaWiki CORS propre (rapide & riche)
      const wikiMatch = /^https?:\/\/(fr\.(?:wikipedia|wiktionary|wikivoyage|wikiquote)\.org)\/wiki\/([^?#]+)/i.exec(v.url);
      if (wikiMatch) {
        const host = wikiMatch[1].toLowerCase();
        const title = decodeURIComponent(wikiMatch[2]).replace(/_/g, ' ');
        const srcEntry = Object.values(PORTAL_WIKI_SOURCES).find(s => s.host === host) || PORTAL_WIKI_SOURCES.wiki;
        const apiUrl = 'https://' + host + '/w/api.php?action=query&titles=' + encodeURIComponent(title) + '&prop=extracts|info|links&exintro=1&explaintext=1&exchars=1200&inprop=url&pllimit=20&plnamespace=0&redirects=1&format=json&origin=*';
        const data = await this._fetchJson(apiUrl);
        const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
        const p = pages[0];
        if (p && p.title && !p.missing && p.extract && p.extract.trim().length > 20) {
          const outLinks = (Array.isArray(p.links) ? p.links : [])
            .filter(l => l && l.title && !isLowValueWikiTopic(l.title))
            .map(l => ({ url: 'https://' + host + '/wiki/' + encodeURIComponent(l.title.replace(/ /g, '_')), label: l.title, domain: host }))
            .filter(l => !this.visitedUrls.has(l.url))
            .slice(0, 15);
          return {
            url: p.fullurl || v.url,
            domain: host,
            title: p.title,
            text: p.extract,
            links: outLinks,
            source: srcEntry.id,
            sourceLabel: srcEntry.label
          };
        }
      }

      // 1. Plugin Android natif sécurisé (anti-SSRF DNS + pas de blocage CORS)
      const np = this._getNative();
      if (np && typeof np.fetchPublicPage === 'function') {
        const res = await np.fetchPublicPage({ url: v.url });
        if (!res || !res.ok) {
          throw new Error((res && res.reason) || 'Page inaccessible');
        }
        const finalCheck = validatePublicUrl(res.finalUrl || v.url);
        const finalUrl = finalCheck.ok ? finalCheck.url : v.url;
        const parsed = parseSafeHtml(res.body || '', finalUrl);
        return {
          url: finalUrl,
          domain: finalCheck.ok ? finalCheck.domain : v.domain,
          title: parsed.title,
          text: parsed.text,
          links: parsed.links,
          poorContent: parsed.poorContent,
          poorReason: parsed.poorReason,
          source: 'open',
          sourceLabel: 'Web ouvert (natif)'
        };
      }

      // 2. Repli navigateur web (fetch direct — fonctionne sur sites CORS-ouverts)
      const fn = this.fetchImpl || (typeof fetch === 'function' ? fetch : null);
      if (!fn) throw new Error('fetch indisponible');
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
      try {
        const res = await fn(v.url, ctrl ? { signal: ctrl.signal } : undefined);
        if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'erreur'));
        const body = (await res.text()).slice(0, 300 * 1024);
        const finalUrl = res.url && validatePublicUrl(res.url).ok ? res.url : v.url;
        const parsed = parseSafeHtml(body, finalUrl);
        return {
          url: finalUrl,
          domain: new URL(finalUrl).hostname,
          title: parsed.title,
          text: parsed.text,
          links: parsed.links,
          poorContent: parsed.poorContent,
          poorReason: parsed.poorReason,
          source: 'open',
          sourceLabel: 'Web ouvert'
        };
      } catch (e) {
        const msg = e && e.message ? e.message : 'Erreur réseau';
        if (/Failed to fetch|NetworkError|CORS|TypeError/i.test(msg)) {
          throw new Error('Site bloqué par CORS dans le navigateur (sur l’APK Android, le lecteur natif ouvre librement les sites publics).');
        }
        throw e;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    _ingestDiscovery(page) {
      const cleanText = String(page.text || '').replace(/\s+/g, ' ').trim();
      const wordCount = (cleanText.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{3,}/g) || []).length;
      const isPoor = Boolean(page.poorContent) || cleanText.length < 55 || wordCount < 7;
      const g = this.engine.gremlin || null;
      const seq = this.engine.sequence || null;
      const cortexBefore = (g && typeof g.getCortexStatus === 'function') ? g.getCortexStatus().indexPct : 0;

      if (Array.isArray(page.links) && page.links.length > 0) {
        const fresh = page.links.filter(l => l && l.url && !this.visitedUrls.has(l.url) && !this.discoveredLinks.some(d => d.url === l.url));
        this.discoveredLinks = fresh.concat(this.discoveredLinks).slice(0, 40);
      }

      if (isPoor) {
        this._rememberVisit(page.url, page.title, cleanText.slice(0, 120));
        this.sessionHops++;
        const reason = page.poorReason || 'Page pauvre / JS requis — 0 fait retenu';
        const entry = {
          id: 'p-' + Date.now().toString(36) + '-' + this.sessionHops,
          at: Date.now(),
          url: page.url,
          domain: page.domain,
          title: page.title || page.domain || 'Page web',
          excerpt: cleanText.slice(0, 160),
          fact: '',
          concepts: [],
          prevTitle: this.currentStop && !this.currentStop.poorContent ? this.currentStop.title : null,
          newWords: 0,
          learnedTokens: 0,
          newSynapses: 0,
          reinforcedTransitions: 0,
          novelty: 0,
          cortexBefore,
          cortexAfter: cortexBefore,
          xpGain: 0,
          poorContent: true,
          poorReason: reason,
          source: page.source || 'open',
          sourceLabel: page.sourceLabel || 'Web ouvert',
          hops: this.sessionHops,
          linksCount: Array.isArray(page.links) ? page.links.length : 0,
          reaction: reason + ' — 0 fait retenu.'
        };
        this.currentStop = entry;
        this.portalLog.unshift(entry);
        if (this.portalLog.length > 60) this.portalLog.length = 60;
        this.outOfHome = true;
        this.lastError = null;
        this.lastStatusNote = '⚠️ ' + entry.title + ' : ' + reason + ' (0 fait retenu).';
        if (typeof this.onDiscovery === 'function') {
          try { this.onDiscovery(entry); } catch (e) {}
        }
        this._emit();
        return entry;
      }

      const excerpt = cleanText.slice(0, 280);
      const concepts = extractPortalConcepts(page.title, cleanText.slice(0, 1800), 6);
      const salientFact = extractSalientPortalFact(cleanText, page.title);
      const prevTitle = (this.currentStop && !this.currentStop.poorContent && this.currentStop.title && this.currentStop.title !== page.title)
        ? this.currentStop.title
        : null;
      const journeyPrefix = prevTitle
        ? ('Pendant ma promenade, je suis passé de ' + prevTitle + ' à ' + page.title + '. ')
        : '';
      const learnBody = (journeyPrefix + (page.title ? page.title + '. ' : '') + cleanText.slice(0, 1600)).trim();

      const vocabBefore = seq ? seq.idToToken.length : 0;
      const synBefore = seq ? seq.net.synapses.length : 0;
      let learnedTokens = 0;
      let newSynapses = 0;
      let reinforcedTransitions = 0;
      let novelty = 0.5;
      if (seq && learnBody.length > 0) {
        if (seq.maxVocab < 800) seq.maxVocab = 800;
        if (seq.net && seq.net.maxSynapses < 12000) seq.net.maxSynapses = 12000;
        const epochs = cleanText.length < 400 ? 4 : 3;
        const lr = seq.learnSequence(learnBody, { epochs, prpStrength: 0.92 });
        learnedTokens = lr && lr.tokensProcessed ? lr.tokensProcessed : 0;
        newSynapses = lr && typeof lr.newSynapses === 'number' ? lr.newSynapses : Math.max(0, seq.net.synapses.length - synBefore);
        reinforcedTransitions = lr && lr.reinforcedTransitions ? lr.reinforcedTransitions : 0;
        novelty = round4(lr && typeof lr.meanSurprise === 'number' ? lr.meanSurprise : seq.lastSurprise);
      }
      const vocabAfter = seq ? seq.idToToken.length : vocabBefore;
      const newWords = Math.max(0, vocabAfter - vocabBefore);

      let reaction = 'Je viens de découvrir « ' + page.title + ' » !';
      const xpGain = 2 + Math.min(8, Math.floor(newWords / 4) + (concepts.length >= 3 ? 2 : 0));
      if (g) {
        if (typeof g.pushWorkingMemory === 'function') {
          g.pushWorkingMemory(page.title.slice(0, 48), 'web', 0.92);
          for (let ci = 0; ci < Math.min(2, concepts.length); ci++) {
            g.pushWorkingMemory(concepts[ci], 'web', 0.78);
          }
          if (prevTitle) {
            g.pushWorkingMemory(prevTitle + ' → ' + page.title.slice(0, 24), 'web', 0.72);
          }
        }

        if (typeof g.teachWebKnowledge === 'function' && page.title && salientFact.length >= 20) {
          g.teachWebKnowledge(page.title, salientFact, {
            source: 'portal',
            domain: page.domain,
            concepts
          });
        }

        if (typeof g.observePattern === 'function') {
          try {
            const imprint = buildPortalImprint12x12(page.title, concepts, page.domain);
            g.observePattern(imprint, { train: true, label: 'Empreinte: ' + page.title.slice(0, 24), source: 'portal' });
          } catch (e) {}
        }

        if (typeof g.observeStreamValue === 'function') {
          try {
            const streamVal = clamp(0.2 + novelty * 0.75 + Math.min(0.2, newWords / 60), 0, 1);
            g.observeStreamValue(streamVal);
          } catch (e) {}
        }

        if (typeof g.onWebPageLearned === 'function') {
          try {
            g.onWebPageLearned({ title: page.title, url: page.url, words: Math.max(newWords, concepts.length), source: 'portal' });
          } catch (e) {}
        }
        const dopaGain = clamp(0.25 + novelty * 0.45 + Math.min(0.35, newWords / 30), 0.2, 1.0);
        if (this.engine.agent && this.engine.agent.net) {
          this.engine.agent.net.dopamine = clamp((this.engine.agent.net.dopamine || 0) + dopaGain, -3.0, 3.0);
          this.engine.agent.noradrenaline = clamp((this.engine.agent.noradrenaline || 0.2) + novelty * 0.14, 0.08, 1.0);
        }
        g.curiosity = clamp((g.curiosity || 0.5) + 0.06 + novelty * 0.08, 0, 1);
        g.mood = 'curieuse';
        g.xp = (g.xp || 0) + xpGain;

        if (typeof g.speakFreely === 'function') {
          try {
            const seed = (page.title + ' ' + concepts.slice(0, 4).join(' ')).trim();
            const sp = g.speakFreely({ source: 'portal', seedText: seed, quiet: true });
            if (sp && sp.text) reaction = sp.text;
          } catch (e) {}
        }
      }

      this._rememberVisit(page.url, page.title, excerpt);
      this.sessionHops++;

      const entry = {
        id: 'p-' + Date.now().toString(36) + '-' + this.sessionHops,
        at: Date.now(),
        url: page.url,
        domain: page.domain,
        title: page.title,
        excerpt,
        fact: salientFact,
        concepts,
        prevTitle,
        newWords,
        learnedTokens,
        newSynapses,
        reinforcedTransitions,
        novelty,
        cortexBefore,
        cortexAfter: cortexBefore,
        xpGain,
        poorContent: false,
        poorReason: '',
        source: page.source || 'open',
        sourceLabel: page.sourceLabel || 'Web ouvert',
        hops: this.sessionHops,
        linksCount: Array.isArray(page.links) ? page.links.length : 0,
        reaction
      };
      this.currentStop = entry;
      this.portalLog.unshift(entry);
      if (this.portalLog.length > 60) this.portalLog.length = 60;
      if (g && typeof g.getCortexStatus === 'function') {
        entry.cortexAfter = g.getCortexStatus().indexPct;
      }
      this.outOfHome = true;
      this.lastError = null;
      this.lastStatusNote = 'Étape #' + this.sessionHops + ' · ' + page.title + ' (+' + newWords + ' mots · +' + newSynapses + ' syn · Cortex ' + entry.cortexBefore + '%→' + entry.cortexAfter + '%).';

      if (typeof this.onDiscovery === 'function') {
        try { this.onDiscovery(entry); } catch (e) {}
      }
      this._emit();
      return entry;
    }

    async enterUrl(rawUrl) {
      if (this.strolling) return { ok: false, reason: 'busy' };
      const v = validatePublicUrl(rawUrl);
      if (!v.ok) {
        this.lastError = v.reason;
        this.lastStatusNote = 'URL refusée : ' + v.reason;
        this._emit();
        return { ok: false, reason: v.reason };
      }
      this.strolling = true;
      this.outOfHome = true;
      this.lastError = null;
      this.lastStatusNote = 'Le Gremlin franchit la porte vers ' + v.domain + '…';
      this._emit();
      try {
        const page = await this._fetchOpenUrl(v.url);
        const entry = this._ingestDiscovery(page);
        return { ok: true, entry };
      } catch (e) {
        this.lastError = e && e.message ? e.message : 'Erreur réseau';
        this.lastStatusNote = 'Échec : ' + this.lastError;
        this._emit();
        return { ok: false, reason: this.lastError };
      } finally {
        this.strolling = false;
        this._emit();
      }
    }

    async strollNext(opts) {
      const o = opts || {};
      if (this.strolling) return { ok: false, reason: 'busy' };
      if (!o.manual && this.sessionHops >= this.maxHops) {
        this.stopAuto();
        this.lastStatusNote = 'Limite atteinte (' + this.maxHops + ' étapes) · Gremlin prêt à rentrer ou repartir.';
        this._emit();
        return { ok: false, reason: 'max_hops' };
      }
      this.strolling = true;
      this.outOfHome = true;
      this.lastError = null;
      this.lastStatusNote = 'Le Gremlin explore le chemin suivant…';
      this._emit();

      try {
        let page = null;
        // 1. Mode 'open' ou frontière de liens découverts (suivi de liens réels !)
        if ((this.mode === 'open' || (this.mode === 'mix' && this.discoveredLinks.length > 0 && (this.sessionHops % 2 === 1)))) {
          while (this.discoveredLinks.length > 0) {
            const nextLink = this.discoveredLinks.shift();
            if (!nextLink || this.visitedUrls.has(nextLink.url)) continue;
            try {
              const cand = await this._fetchOpenUrl(nextLink.url);
              if (cand && cand.poorContent && this.discoveredLinks.length > 0) {
                this._rememberVisit(cand.url, cand.title, '');
                continue;
              }
              page = cand;
              break;
            } catch (e) {
              // Lien inaccessible/CORS → essayer le suivant
            }
          }
          if (!page && this.mode === 'open' && this.bookmarks.length > 0) {
            const bm = this.bookmarks[this.sessionHops % this.bookmarks.length];
            page = await this._fetchOpenUrl(bm.url);
          }
        }

        // 2. Sources Wikimedia FR dédiées ou rotation 'mix'
        if (!page) {
          let srcId = this.mode;
          if (srcId === 'mix' || srcId === 'open') {
            const rot = ['wiki', 'wikivoyage', 'wiktionary', 'wikiquote'];
            srcId = rot[this._mixIndex % rot.length];
            this._mixIndex++;
          }
          page = await this._fetchWikimediaRandom(srcId);
        }

        const entry = this._ingestDiscovery(page);
        return { ok: true, entry };
      } catch (e) {
        this.lastError = e && e.message ? e.message : 'Erreur réseau';
        this.lastStatusNote = 'Promenade interrompue : ' + this.lastError;
        this._emit();
        return { ok: false, reason: this.lastError };
      } finally {
        this.strolling = false;
        this._emit();
      }
    }

    startAuto(opts) {
      const o = opts || {};
      this.autoEnabled = true;
      this.outOfHome = true;
      this._pausedByBackground = false;
      this.sessionHops = 0;
      clearInterval(this._timer);
      this._timer = setInterval(() => {
        if (this.autoEnabled && !this.strolling) {
          this.strollNext({ manual: false });
        }
      }, this.cooldownSec * 1000);
      this.lastStatusNote = 'Promenade libre active (1 étape toutes les ' + this.cooldownSec + ' s, max ' + this.maxHops + ').';
      this._emit();
      if (o.immediate) {
        this.strollNext({ manual: false });
      }
      return this.getStatus();
    }

    stopAuto() {
      this.autoEnabled = false;
      this._pausedByBackground = false;
      clearInterval(this._timer);
      this._timer = null;
      this._emit();
      return this.getStatus();
    }

    goHome() {
      this.stopAuto();
      this.outOfHome = false;
      this.lastStatusNote = 'Le Gremlin est rentré à la maison · Porte Web fermée.';
      this._emit();
      return this.getStatus();
    }

    pauseForBackground() {
      if (this.autoEnabled) {
        this._pausedByBackground = true;
        clearInterval(this._timer);
        this._timer = null;
      }
    }

    resumeFromBackground() {
      if (this._pausedByBackground && this.autoEnabled) {
        this._pausedByBackground = false;
        clearInterval(this._timer);
        this._timer = setInterval(() => {
          if (this.autoEnabled && !this.strolling) this.strollNext({ manual: false });
        }, this.cooldownSec * 1000);
      }
    }

    getStatus() {
      return {
        mode: this.mode,
        maxHops: this.maxHops,
        cooldownSec: this.cooldownSec,
        announceVoice: this.announceVoice,
        autoEnabled: this.autoEnabled,
        strolling: this.strolling,
        outOfHome: this.outOfHome,
        sessionHops: this.sessionHops,
        currentStop: this.currentStop,
        discoveredCount: this.discoveredLinks.length,
        visitedCount: this.visitedUrls.size,
        portalLog: this.portalLog.slice(0, 60),
        bookmarks: this.bookmarks.slice(0, 20),
        lastError: this.lastError,
        lastStatusNote: this.lastStatusNote
      };
    }

    toJSON() {
      const out = { mode: this.mode, maxHops: this.maxHops, cooldownSec: this.cooldownSec, announceVoice: this.announceVoice };
      if (this.visitedUrls.size > 0) out.visitedUrls = Array.from(this.visitedUrls).slice(-800);
      if (this.visitedKeys.size > 0) out.visitedKeys = Array.from(this.visitedKeys).slice(-800);
      if (this.fingerprints.size > 0) out.fingerprints = Array.from(this.fingerprints).slice(-800);
      if (this.portalLog.length > 0) out.portalLog = this.portalLog.slice(0, 60);
      if (this._bookmarksCustomized) out.bookmarks = this.bookmarks.slice(0, 20);
      return out;
    }

    static fromJSON(engine, data) {
      if (!data || typeof data !== 'object') return new WebPortalEngine(engine);
      return new WebPortalEngine(engine, data);
    }
  }

  class GremlinTouchController {
    constructor(opts) {
      const o = opts || {};
      this.tool = 'pet'; // 'pet' | 'feed' | 'play'
      this.longPressMs = o.longPressMs || 550;
      this.doubleTapMs = o.doubleTapMs || 340;
      this.petThrottleMs = o.petThrottleMs || 550;
      this.rapidWindowMs = o.rapidWindowMs || 1100;
      this.moveThreshold = o.moveThreshold || 0.035;
      this.down = null;          // { x, y, t, zone }
      this.moved = false;
      this.longFired = false;
      this.lastPetMs = -1e9;
      this.lastTap = null;       // { t, zone, onGremlin }
      this.bodyTaps = [];        // timestamps of rapid body taps
      this.samples = [];         // recent move samples for throw velocity
      this.pointer = null;       // last pointer position (gaze)
    }

    setTool(tool) {
      if (tool === 'pet' || tool === 'feed' || tool === 'play') this.tool = tool;
      return this.tool;
    }

    /** Zone touchée : 'head' (haut du Gremlin), 'body' (bas du Gremlin) ou 'ground'. */
    static classifyZone(p, gpos) {
      const dx = p.x - gpos.x;
      const dy = p.y - gpos.y;
      // Corps dessiné ~ rayon 0.17 en x, tête jusqu'à ~0.20 au-dessus du centre
      const inside = Math.abs(dx) < 0.19 && dy > -0.24 && dy < 0.17;
      if (!inside) return 'ground';
      return dy < -0.035 ? 'head' : 'body';
    }

    pointerDown(p, t, gpos) {
      this.down = { x: p.x, y: p.y, t, zone: GremlinTouchController.classifyZone(p, gpos) };
      this.moved = false;
      this.longFired = false;
      this.samples = [{ x: p.x, y: p.y, t }];
      this.pointer = { x: p.x, y: p.y };
      return [{ type: 'gaze', x: p.x, y: p.y }, { type: 'interest', x: p.x, y: p.y }];
    }

    pointerMove(p, t, gpos) {
      this.pointer = { x: p.x, y: p.y };
      const actions = [{ type: 'gaze', x: p.x, y: p.y }];
      if (!this.down) {
        // Survol (souris) : suit simplement du regard
        return actions;
      }
      this.samples.push({ x: p.x, y: p.y, t });
      if (this.samples.length > 8) this.samples.shift();
      const dist = Math.hypot(p.x - this.down.x, p.y - this.down.y);
      if (dist > this.moveThreshold) this.moved = true;
      const zone = GremlinTouchController.classifyZone(p, gpos);
      if (this.moved && (zone === 'head' || zone === 'body') && (this.down.zone !== 'ground' || this.tool === 'pet')) {
        if (t - this.lastPetMs >= this.petThrottleMs) {
          this.lastPetMs = t;
          actions.push({ type: 'pet', intensity: 0.6, source: 'stroke', x: p.x, y: p.y });
        }
      } else if (this.moved) {
        actions.push({ type: 'trail', x: p.x, y: p.y });
      }
      actions.push({ type: 'interest', x: p.x, y: p.y });
      return actions;
    }

    /** À appeler périodiquement pendant l'appui pour détecter l'appui long. */
    tick(t, gpos) {
      const flushed = this._flushPendingSpeak(t);
      if (!this.down || this.moved || this.longFired) return flushed;
      if (t - this.down.t < this.longPressMs) return [];
      this.longFired = true;
      if (this.down.zone === 'ground') {
        return [{ type: 'dropFood', x: this.down.x, y: this.down.y, source: 'longpress' }];
      }
      return [{ type: 'pet', intensity: 1.0, source: 'longpress', x: this.down.x, y: this.down.y }];
    }

    _throwVelocity() {
      const s = this.samples;
      if (s.length < 2) return { vx: 0, vy: 0 };
      const a = s[0], b = s[s.length - 1];
      const dt = Math.max(16, b.t - a.t) / 1000;
      // px normalisés / s → vitesse par tick (~0.38 s)
      let vx = ((b.x - a.x) / dt) * 0.05;
      let vy = ((b.y - a.y) / dt) * 0.05;
      const sp = Math.hypot(vx, vy);
      const max = 0.06;
      if (sp > max) { vx *= max / sp; vy *= max / sp; }
      return { vx, vy };
    }

    pointerUp(p, t, gpos) {
      const d = this.down;
      this.down = null;
      if (!d) return [];
      const actions = [];
      const wasMoved = this.moved;
      const wasLong = this.longFired;
      this.moved = false;
      this.longFired = false;
      if (wasLong) return [{ type: 'interestEnd' }];

      if (wasMoved) {
        const v = this._throwVelocity();
        const speed = Math.hypot(v.vx, v.vy);
        if (this.tool === 'play' && speed > 0.004) {
          actions.push({ type: 'throwToy', x: d.x, y: d.y, vx: v.vx, vy: v.vy });
        } else if (this.tool === 'feed' && speed > 0.004) {
          actions.push({ type: 'throwFood', x: d.x, y: d.y, vx: v.vx, vy: v.vy });
        } else if (d.zone !== 'ground') {
          if (t - this.lastPetMs >= this.petThrottleMs) {
            this.lastPetMs = t;
            actions.push({ type: 'pet', intensity: 0.7, source: 'stroke', x: p.x, y: p.y });
          }
        } else {
          actions.push({ type: 'gaze', x: p.x, y: p.y });
        }
        actions.push({ type: 'interestEnd' });
        return actions;
      }

      // Tapotement
      const zone = d.zone;
      const onGremlin = zone !== 'ground';
      // Tapotements rapides sur le corps : comptés avant le double-tap pour ne pas les confondre
      if (zone === 'body') {
        this.bodyTaps = this.bodyTaps.filter(ts => t - ts <= this.rapidWindowMs);
      }
      const isDouble = this.lastTap && (t - this.lastTap.t) <= this.doubleTapMs && this.lastTap.onGremlin && onGremlin;
      if (isDouble) {
        // Parole différée : confirmée par tick() si aucun tapotement supplémentaire n'arrive
        this.lastTap = null;
        this.pendingSpeak = { t, x: d.x, y: d.y, zone };
        if (zone === 'body') this.bodyTaps.push(t);
        actions.push({ type: 'interestEnd' });
        return actions;
      }
      if (this.pendingSpeak) {
        // 3e tapotement rapide : annule la parole différée
        this.pendingSpeak = null;
        this.lastTap = { t, zone, onGremlin };
        if (zone === 'body') {
          this.bodyTaps.push(t);
          if (this.bodyTaps.length >= 3) { this.bodyTaps = []; actions.push({ type: 'annoyed', x: d.x, y: d.y }); }
          else actions.push({ type: 'hop', x: d.x, y: d.y });
        }
        actions.push({ type: 'interestEnd' });
        return actions;
      }
      this.lastTap = { t, zone, onGremlin };

      if (zone === 'head') {
        actions.push({ type: 'pet', intensity: 0.55, source: 'tapHead', x: d.x, y: d.y });
        actions.push({ type: 'blink' });
      } else if (zone === 'body') {
        this.bodyTaps.push(t);
        if (this.bodyTaps.length >= 4) {
          this.bodyTaps = [];
          actions.push({ type: 'annoyed', x: d.x, y: d.y });
        } else {
          actions.push({ type: 'hop', x: d.x, y: d.y });
        }
      } else if (this.tool === 'feed') {
        actions.push({ type: 'dropFood', x: d.x, y: d.y, source: 'tap' });
      } else if (this.tool === 'play') {
        actions.push({ type: 'dropToy', x: d.x, y: d.y, source: 'tap' });
      } else {
        actions.push({ type: 'wave', x: d.x, y: d.y });
      }
      actions.push({ type: 'interestEnd' });
      return actions;
    }

    _flushPendingSpeak(t) {
      if (!this.pendingSpeak) return [];
      if (t - this.pendingSpeak.t < this.doubleTapMs) return [];
      const p = this.pendingSpeak;
      this.pendingSpeak = null;
      this.bodyTaps = [];
      return [{ type: 'speak', x: p.x, y: p.y }];
    }

    pointerCancel() {
      this.down = null;
      this.moved = false;
      this.longFired = false;
      return [{ type: 'interestEnd' }];
    }
  }

  return {
    VERSION,
    SeededRNG,
    SpikingNetwork,
    SequenceLearner,
    PatternLearner,
    AnomalyDetector,
    AutonomousAgent,
    GremlinCreature,
    CompanionGremlin,
    NeuroCoreEngine,
    WebLearner,
    extractTextFromHtml,
    extractLinks,
    extractImagesFromHtml,
    imageDataToGrid12,
    decodeSimpleImageBytes,
    decodeImageUrlToGrid12,
    decodeHtmlEntities,
    generateShapeGrid,
    GremlinVoice,
    GremlinMic,
    NeuroSaveManager,
    computeChecksum,
    CuriosityEngine,
    canonicalTopicKey,
    isLowValueWikiTopic,
    CURIOSITY_MULTI_DOMAIN_SEEDS,
    CameraVisionEngine,
    WebPortalEngine,
    validatePublicUrl,
    parseSafeHtml,
    GremlinTouchController
  };
}));
