'use strict';
// NeuroCore Web v1.75.0 — Optional in-browser WebGPU LLM via @mlc-ai/web-llm (opt-in only).
// ZERO network requests until the user explicitly activates and downloads a model.
(function (root) {
  const CDN_URL = 'https://esm.run/@mlc-ai/web-llm@0.2.79';
  const MODELS = [
    { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 · 0.5B (~390 Mo · conseillé mobile)', sizeMb: 390 },
    { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 · 1B (~880 Mo · équilibré)', sizeMb: 880 },
    { id: 'SmolLM2-1.7B-Instruct-q4f16_1-MLC', label: 'SmolLM2 · 1.7B (~1 050 Mo · détaillé)', sizeMb: 1050 }
  ];

  let engine = null;
  let loadedModelId = '';
  let loading = false;
  let loadAborted = false;
  let generating = false;

  const trim = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

  async function checkWebGPU() {
    if (typeof navigator === 'undefined' || !navigator.gpu || typeof navigator.gpu.requestAdapter !== 'function') {
      return {
        supported: false,
        reason: 'WebGPU n’est pas disponible sur ce navigateur ou cet appareil (ex. ancien iPhone/Safari ou GPU désactivé). Le cerveau SNN et le serveur local 127.0.0.1 restent disponibles.'
      };
    }
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) {
        return {
          supported: false,
          reason: 'Aucun adaptateur WebGPU utilisable n’a été détecté sur cet appareil. Le cerveau SNN et le serveur local 127.0.0.1 restent disponibles.'
        };
      }
      return { supported: true, reason: '' };
    } catch {
      return {
        supported: false,
        reason: 'WebGPU est bloqué ou indisponible dans ce navigateur. Le cerveau SNN et le serveur local 127.0.0.1 restent disponibles.'
      };
    }
  }

  async function loadModel(modelId, { onProgress } = {}) {
    if (loading) throw new Error('Téléchargement déjà en cours.');
    const gpu = await checkWebGPU();
    if (!gpu.supported) throw new Error(gpu.reason);
    const chosen = MODELS.find((m) => m.id === modelId) || MODELS[0];
    loading = true;
    loadAborted = false;
    try {
      if (engine) {
        try { await engine.unload(); } catch {}
        engine = null;
        loadedModelId = '';
      }
      if (typeof onProgress === 'function') {
        onProgress({ progress: 0.02, text: 'Chargement du moteur WebLLM (version figée 0.2.79)…' });
      }
      // Dynamic ESM import only after explicit user opt-in.
      const webllm = await import(CDN_URL);
      if (loadAborted) throw new Error('Téléchargement annulé.');
      const mlcEngine = await webllm.CreateMLCEngine(chosen.id, {
        initProgressCallback: (report) => {
          if (typeof onProgress === 'function') {
            onProgress({
              progress: typeof report?.progress === 'number' ? report.progress : 0,
              text: report?.text || 'Téléchargement du modèle…'
            });
          }
        }
      });
      if (loadAborted) {
        try { await mlcEngine.unload(); } catch {}
        throw new Error('Téléchargement annulé.');
      }
      engine = mlcEngine;
      loadedModelId = chosen.id;
      return { ok: true, model: chosen.id };
    } finally {
      loading = false;
    }
  }

  async function chat(input) {
    if (!engine || !loadedModelId) throw new Error('Aucun modèle navigateur chargé. Active et télécharge un modèle d’abord.');
    if (generating) throw new Error('Une génération est déjà en cours.');
    const prompt = trim(input?.prompt, 1200);
    if (!prompt || !['gizmo', 'nova'].includes(input?.speaker)) {
      throw new Error('Compagnon ou message invalide.');
    }
    const who = input.speaker === 'nova' ? 'Nova' : 'Gizmo';
    const personality = input.speaker === 'nova'
      ? 'curieuse, créative et chaleureuse'
      : 'observateur, pragmatique et bienveillant';
    const tokens = [64, 128, 256].includes(input.tokens) ? input.tokens : 128;
    const limited = {};
    for (const k of ['turn', 'residents', 'eggs', 'wood', 'gems']) {
      if (Number.isFinite(input.context?.[k])) limited[k] = Math.max(0, Math.round(input.context[k]));
    }
    const system = 'Tu incarnes ' + who + ', compagnon fictif NeuroCore, ' + personality +
      '. Réponds en français, de façon concise. Tu es une IA de dialogue exécutée dans le navigateur, pas une conscience réelle. ' +
      'Ne prétends pas avoir réalisé une action dans la simulation.' +
      (Object.keys(limited).length ? ' État actuel : ' + JSON.stringify(limited) : '');
    const history = Array.isArray(input.history)
      ? input.history.slice(-6)
          .filter((v) => ['user', 'assistant'].includes(v?.role))
          .map((v) => ({ role: v.role, content: trim(v.content, 800) }))
          .filter((v) => v.content)
      : [];

    generating = true;
    const start = Date.now();
    try {
      const res = await engine.chat.completions.create({
        messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: prompt }],
        max_tokens: tokens,
        temperature: 0.6
      });
      const reply = trim(res?.choices?.[0]?.message?.content, 6000);
      if (!reply) throw new Error('Aucun texte retourné par le modèle.');
      return {
        reply,
        ms: Date.now() - start,
        model: loadedModelId,
        limited: res?.choices?.[0]?.finish_reason === 'length'
      };
    } finally {
      generating = false;
    }
  }

  async function cancel() {
    if (loading) loadAborted = true;
    if (generating && engine && typeof engine.interruptGenerate === 'function') {
      try { engine.interruptGenerate(); } catch {}
    }
    return { ok: true };
  }

  async function deleteModelCache() {
    await cancel();
    if (engine) {
      try { await engine.unload(); } catch {}
      engine = null;
      loadedModelId = '';
    }
    let removedCaches = 0;
    if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
      const keys = await caches.keys();
      for (const k of keys) {
        if (k.startsWith('neurocore-web-')) continue;
        if (/webllm|mlc|tvmjs|wasm/i.test(k)) {
          await caches.delete(k);
          removedCaches += 1;
        }
      }
    }
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
      try {
        const dbs = await indexedDB.databases();
        for (const db of dbs) {
          if (db?.name && /webllm|mlc|tvmjs/i.test(db.name)) {
            indexedDB.deleteDatabase(db.name);
            removedCaches += 1;
          }
        }
      } catch {}
    }
    return { ok: true, removedCaches };
  }

  root.neurocoreBrowserAI = {
    CDN_URL,
    MODELS,
    checkWebGPU,
    loadModel,
    chat,
    cancel,
    deleteModelCache,
    isLoaded: () => !!(engine && loadedModelId),
    getLoadedModel: () => loadedModelId
  };
})(typeof window === 'object' ? window : globalThis);
