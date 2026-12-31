'use strict';
// NeuroCore Web v1.75.0 — Dedicated Web Worker for SNN brain ticks & planet simulation.
importScripts('./neurocore.js');

let workerEngine = null;

function gremlinSnapshot(e) {
  const g = e.gremlin;
  const a = e.agent;
  return {
    mood: g.mood,
    energy: g.energy,
    hunger: g.hunger,
    curiosity: g.curiosity,
    pleasure: g.pleasure,
    social: g.social,
    boredom: g.boredom,
    sleeping: g.sleeping,
    autonomous: g.autonomous,
    stepCount: g.stepCount,
    pos: g.pos ? { x: g.pos.x, y: g.pos.y } : null,
    targetPos: g.targetPos ? { x: g.targetPos.x, y: g.targetPos.y } : null,
    lastReaction: g.lastReaction ? { ...g.lastReaction } : null,
    speech: g.speech,
    agent: {
      dopamine: a.dopamine,
      noradrenaline: a.noradrenaline,
      serotonin: a.serotonin,
      stepCount: a.stepCount
    }
  };
}

self.onmessage = function (ev) {
  const msg = ev.data || {};
  const id = msg.id;
  try {
    if (msg.type === 'init') {
      workerEngine = new self.NeuroCore.NeuroCoreEngine();
      if (msg.state) workerEngine.importBrain(msg.state);
      self.postMessage({ id, ok: true, type: 'init', turn: workerEngine.island.turn });
      return;
    }
    if (!workerEngine) {
      self.postMessage({ id, ok: false, error: 'Worker non initialisé.' });
      return;
    }
    if (msg.type === 'syncIsland') {
      if (msg.island) {
        const IslandCtor = workerEngine.island.constructor;
        workerEngine.island = new IslandCtor(msg.island);
      }
      self.postMessage({ id, ok: true, type: 'syncIsland' });
      return;
    }
    if (msg.type === 'gremlinTick') {
      const t0 = performance.now();
      workerEngine.gremlin.tick({ learn: msg.learn !== false });
      const computeMs = performance.now() - t0;
      self.postMessage({
        id,
        ok: true,
        type: 'gremlinTick',
        computeMs,
        snapshot: gremlinSnapshot(workerEngine)
      });
      return;
    }
    if (msg.type === 'islandStep') {
      const t0 = performance.now();
      const w = workerEngine.island;
      if (msg.island) {
        const IslandCtor = w.constructor;
        workerEngine.island = new IslandCtor(msg.island);
      }
      const cur = workerEngine.island;
      cur.terminalUser = msg.terminalUser !== undefined ? msg.terminalUser : null;
      const stepped = !!cur.step(workerEngine.gremlin, workerEngine.companion);
      if (stepped) cur.choose(workerEngine.gremlin, workerEngine.companion);
      cur.terminalUser = null;
      const computeMs = performance.now() - t0;
      self.postMessage({
        id,
        ok: true,
        type: 'islandStep',
        stepped,
        computeMs,
        island: JSON.parse(JSON.stringify(cur))
      });
      return;
    }
    if (msg.type === 'islandResume') {
      const t0 = performance.now();
      if (msg.island) {
        const IslandCtor = workerEngine.island.constructor;
        workerEngine.island = new IslandCtor(msg.island);
      }
      const cur = workerEngine.island;
      const res = cur.resumeIsland(workerEngine.gremlin, workerEngine.companion, msg.at || Date.now(), msg.batch || 100);
      const computeMs = performance.now() - t0;
      self.postMessage({
        id,
        ok: true,
        type: 'islandResume',
        turns: res.turns,
        left: res.left,
        computeMs,
        island: JSON.parse(JSON.stringify(cur))
      });
      return;
    }
    self.postMessage({ id, ok: false, error: 'Commande worker inconnue : ' + msg.type });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};
