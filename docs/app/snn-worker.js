'use strict';
// NeuroCore Web v1.75.0 — Dedicated Web Worker for SNN brain ticks & planet simulation.
importScripts('./neurocore.js', './web-plasticity.js');

let workerEngine = null;
let lastAgent = null, lastAgentSignature = '';

self.onmessage = function (ev) {
  const msg = ev.data || {};
  const id = msg.id;
  try {
    if (msg.type === 'init') {
      lastAgent = null; lastAgentSignature = '';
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
    if (msg.type === 'agentStep') {
      const t0 = performance.now();
      const signature=JSON.stringify(msg.agent);
      const agent = lastAgent && signature===lastAgentSignature ? lastAgent : self.NeuroCore.AutonomousAgent.fromJSON(msg.agent);
      const result = agent.step({ learn: msg.learn !== false });
      const data=agent.toJSON();
      lastAgent=agent; lastAgentSignature=JSON.stringify(data);
      self.postMessage({ id, ok: true, type: 'agentStep', result,
        agent:data, raster:agent.net.rasterHistory, lastSpikes:agent.net.lastSpikes, computeMs:performance.now()-t0 });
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
