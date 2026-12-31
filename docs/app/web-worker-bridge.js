'use strict';
// NeuroCore Web v1.75.0 — Web Worker bridge with automatic main-thread fallback.
(function (root) {
  let worker = null;
  let seq = 0;
  let generation = 0;
  const pending = new Map();
  let busyGremlin = false;
  let busyIsland = false;
  let islandDirty = false;
  let applySum = 0;
  let applyCount = 0;

  const stats = {
    active: false,
    initializing: false,
    enabled: true,
    fallbackReason: '',
    ticksOffloaded: 0,
    islandStepsOffloaded: 0,
    resumeBatchesOffloaded: 0,
    fallbackTicks: 0,
    fallbackIslandSteps: 0,
    lastWorkerMs: 0,
    lastApplyMs: 0,
    avgApplyMs: 0,
    maxApplyMs: 0
  };
  root.__neurocoreWorker = stats;

  function recordApply(ms) {
    stats.lastApplyMs = Number(ms.toFixed(2));
    applySum += ms;
    applyCount += 1;
    stats.avgApplyMs = Number((applySum / applyCount).toFixed(2));
    if (ms > stats.maxApplyMs) stats.maxApplyMs = Number(ms.toFixed(2));
  }

  function call(type, payload, timeoutMs = 15000) {
    if (!worker || (!stats.active && type !== 'init')) return Promise.reject(new Error('Worker inactif'));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Délai Web Worker dépassé'));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        worker.postMessage({ id, type, ...payload });
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });
  }

  function teardown(reason) {
    generation++;
    stats.active = false;
    stats.initializing = false;
    if (reason) stats.fallbackReason = reason;
    if (worker) {
      try { worker.terminate(); } catch {}
      worker = null;
    }
    for (const [, p] of pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason || 'Worker arrêté'));
    }
    pending.clear();
    busyGremlin = false;
    busyIsland = false;
  }

  function applyIslandData(engine, data) {
    if (!engine || !engine.island || !data) return;
    const IslandCtor = engine.island.constructor;
    engine.island = new IslandCtor(data);
  }

  function preferredEnabled() {
    try {
      const qs = new URLSearchParams(root.location ? root.location.search : '');
      if (qs.get('noworker') === '1') return false;
    } catch {}
    try {
      if (localStorage.getItem('ncWebWorker175') === '0') return false;
    } catch {}
    return true;
  }

  const bridge = {
    stats,
    isActive() { return stats.active; },
    markIslandDirty() { islandDirty = true; },
    async init(engine, opts = {}) {
      const want = opts.forceEnable !== undefined ? !!opts.forceEnable : preferredEnabled();
      stats.enabled = want;
      if (!want) {
        teardown('Désactivé par l’utilisateur ou ?noworker=1');
        return { active: false, reason: stats.fallbackReason };
      }
      if (typeof root.Worker !== 'function') {
        teardown('Web Worker non pris en charge par ce navigateur');
        return { active: false, reason: stats.fallbackReason };
      }
      teardown('');
      const attempt=generation;
      stats.initializing=true;
      stats.fallbackReason='';
      try {
        worker = new root.Worker('./snn-worker.js');
        const current=worker;
        worker.onmessage = (ev) => {
          if (generation!==attempt || worker!==current) return;
          const msg = ev.data || {};
          const entry = pending.get(msg.id);
          if (!entry) return;
          clearTimeout(entry.timer);
          pending.delete(msg.id);
          if (msg.ok) entry.resolve(msg);
          else entry.reject(new Error(msg.error || 'Erreur Web Worker'));
        };
        worker.onerror = (err) => {
          if (generation!==attempt || worker!==current) return;
          teardown('Erreur Web Worker : ' + (err && err.message ? err.message : 'repli thread principal'));
          if (typeof opts.onChange === 'function') opts.onChange(stats);
        };
        await call('init', { state: engine.exportBrainObject() }, 30000);
        if (generation!==attempt || worker!==current || !stats.enabled) return {active:false,stale:true};
        stats.initializing=false;
        stats.active = true;
        stats.fallbackReason = '';
        islandDirty = false;
        if (typeof opts.onChange === 'function') opts.onChange(stats);
        return { active: true, reason: '' };
      } catch (err) {
        if (generation!==attempt) return {active:false,stale:true};
        teardown('Repli thread principal (' + (err && err.message ? err.message : 'init') + ')');
        if (typeof opts.onChange === 'function') opts.onChange(stats);
        return { active: false, reason: stats.fallbackReason };
      }
    },
    async setEnabled(enabled, engine, onChange) {
      try { localStorage.setItem('ncWebWorker175', enabled ? '1' : '0'); } catch {}
      if (!enabled) {
        stats.enabled = false;
        teardown('Mode thread principal sélectionné');
        if (typeof onChange === 'function') onChange(stats);
        return { active: false };
      }
      return bridge.init(engine, { forceEnable: true, onChange });
    },
    async syncAll(engine) {
      if (!stats.active || !engine) return;
      try {
        await call('init', { state: engine.exportBrainObject() }, 15000);
        islandDirty = false;
      } catch {
        islandDirty = true;
      }
    },
    async stepGremlin(engine, { learn = true } = {}) {
      if (!engine || !engine.gremlin) return { ran: false, worker: false };
      if (busyGremlin) return { ran: false, worker: true, skipped: true };
      const fallback = () => {
        const t0 = performance.now();
        engine.gremlin.tick({ learn });
        recordApply(performance.now()-t0);
        stats.fallbackTicks++;
        return { ran:true, worker:false };
      };
      if (!stats.active || engine.gremlin.sleeping || !engine.gremlin.autonomous) return fallback();
      busyGremlin = true;
      const attempt=generation;
      const agent = engine.agent, gremlin = engine.gremlin;
      const before = agent.toJSON();
      const signature = JSON.stringify(before);
      try {
        const res = await call('agentStep', { agent:before, learn }, 8000);
        // A concurrent import/reset or local action must not be overwritten.
        if (generation!==attempt || engine.agent !== agent || engine.gremlin !== gremlin) return {ran:false,worker:false,skipped:true};
        if (gremlin.sleeping || !gremlin.autonomous || !stats.active || JSON.stringify(agent.toJSON()) !== signature) return fallback();
        const t0 = performance.now();
        const updated = root.NeuroCore.AutonomousAgent.fromJSON(res.agent);
        updated.net.rasterHistory = [...agent.net.rasterHistory.filter(r=>r.tick<(res.raster[0]?.tick??Infinity)),...res.raster].slice(-updated.net.rasterWindow);
        updated.net.lastSpikes = res.lastSpikes;
        engine.agent = updated;
        const step = updated.step;
        let used = false;
        // Gremlin.tick retains all creature, food, toy, sleep and vigilance logic.
        // Only the initial autonomous SNN decision is already computed.
        updated.step = function(opts) {
          if (!used) { used=true; return res.result; }
          return step.call(this,opts);
        };
        try { gremlin.tick({learn}); } finally { delete updated.step; }
        recordApply(performance.now()-t0);
        stats.lastWorkerMs=Number((res.computeMs||0).toFixed(2));
        stats.ticksOffloaded++;
        return {ran:true,worker:true,computeMs:res.computeMs};
      } catch {
        if (generation!==attempt || engine.agent!==agent || engine.gremlin!==gremlin) return {ran:false,worker:false,skipped:true};
        return fallback();
      } finally { if(generation===attempt) busyGremlin=false; }
    },
    async stepIsland(engine, { terminalUser = null } = {}) {
      if (!engine || !engine.island) return { stepped: false, worker: false };
      if (!stats.active) {
        const t0 = performance.now();
        const w = engine.island;
        w.terminalUser = terminalUser;
        const stepped = !!w.step(engine.gremlin, engine.companion);
        if (stepped) w.choose(engine.gremlin, engine.companion);
        w.terminalUser = null;
        recordApply(performance.now() - t0);
        stats.fallbackIslandSteps += 1;
        return { stepped, worker: false };
      }
      if (busyIsland) return { stepped: false, worker: true, skipped: true };
      busyIsland = true;
      try {
        const payload = { terminalUser };
        if (islandDirty) {
          payload.island = JSON.parse(JSON.stringify(engine.island));
          islandDirty = false;
        }
        const res = await call('islandStep', payload, 12000);
        const t0 = performance.now();
        applyIslandData(engine, res.island);
        recordApply(performance.now() - t0);
        stats.lastWorkerMs = Number((res.computeMs || 0).toFixed(2));
        stats.islandStepsOffloaded += 1;
        return { stepped: !!res.stepped, worker: true, computeMs: res.computeMs };
      } catch {
        const t0 = performance.now();
        const w = engine.island;
        w.terminalUser = terminalUser;
        const stepped = !!w.step(engine.gremlin, engine.companion);
        if (stepped) w.choose(engine.gremlin, engine.companion);
        w.terminalUser = null;
        recordApply(performance.now() - t0);
        stats.fallbackIslandSteps += 1;
        return { stepped, worker: false };
      } finally {
        busyIsland = false;
      }
    },
    async resumeIsland(engine, at, batch = 100) {
      if (!engine || !engine.island) return { turns: 0, left: 0, worker: false };
      if (!stats.active) {
        const res = engine.island.resumeIsland(engine.gremlin, engine.companion, at, batch);
        return { turns: res.turns, left: res.left, worker: false };
      }
      try {
        const res = await call('islandResume', {
          island: JSON.parse(JSON.stringify(engine.island)),
          at,
          batch
        }, 20000);
        const t0 = performance.now();
        applyIslandData(engine, res.island);
        recordApply(performance.now() - t0);
        islandDirty = false;
        stats.lastWorkerMs = Number((res.computeMs || 0).toFixed(2));
        stats.resumeBatchesOffloaded += 1;
        return { turns: res.turns, left: res.left, worker: true };
      } catch {
        const res = engine.island.resumeIsland(engine.gremlin, engine.companion, at, batch);
        return { turns: res.turns, left: res.left, worker: false };
      }
    }
  };

  root.NeuroCoreWorkerBridge = bridge;
})(typeof window === 'object' ? window : globalThis);
