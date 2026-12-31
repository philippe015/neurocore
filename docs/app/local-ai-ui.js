'use strict';
window.NeuroCoreLocalAIUI = {
  mount({ context, speak }) {
    const $ = (id) => document.getElementById(id);
    const serverApi = window.neurocoreLocalAI;
    const browserApi = window.neurocoreBrowserAI;
    const status = $('localAIStatus');
    const modeSel = $('localAIMode');
    const serverBox = $('localAIServerBox');
    const browserBox = $('browserAIBox');
    const port = $('localAIPort');
    const model = $('localAIModel');
    const speaker = $('localAISpeaker');
    const prompt = $('localAIPrompt');
    const log = $('localAILog');

    const bModel = $('browserAIModel');
    const bLoad = $('browserAILoad');
    const bCancel = $('browserAICancelLoad');
    const bDelete = $('browserAIDelete');
    const bProgress = $('browserAIProgress');
    const bProgressText = $('browserAIProgressText');
    const bGpuHint = $('browserAIGpuHint');

    const history = { gizmo: [], nova: [] };
    let busy = false;
    let connectedPort = null;
    let gpuChecked = false;
    let gpuSupported = false;

    try {
      const saved = localStorage.getItem('ncLocalAIPort');
      if (saved && /^\d{4,5}$/.test(saved)) port.value = saved;
    } catch {}

    if (bModel && browserApi && Array.isArray(browserApi.MODELS)) {
      bModel.replaceChildren(...browserApi.MODELS.map((m) => new Option(m.label, m.id)));
    }

    function currentMode() {
      return modeSel ? modeSel.value : 'server';
    }

    function setStatus(text) {
      status.textContent = text;
    }

    function isReadyToSend() {
      if (currentMode() === 'browser') {
        return !!(browserApi && browserApi.isLoaded());
      }
      return !!model.value && connectedPort === port.value;
    }

    function state() {
      const isBrowser = currentMode() === 'browser';
      if (serverBox) { serverBox.hidden = isBrowser; serverBox.style.display = isBrowser ? 'none' : ''; }
      if (browserBox) { browserBox.hidden = !isBrowser; browserBox.style.display = isBrowser ? '' : 'none'; }
      $('localAIConnect').disabled = busy;
      $('localAISend').disabled = busy || !isReadyToSend();
      $('localAICancel').disabled = !busy;
      $('localAIClear').disabled = busy;
      port.disabled = model.disabled = speaker.disabled = busy;
      if (modeSel) modeSel.disabled = busy;
      if (bModel) bModel.disabled = busy;
      if (bLoad) bLoad.disabled = busy || (gpuChecked && !gpuSupported);
      if (bCancel) bCancel.disabled = !busy;
      if (bDelete) bDelete.disabled = busy;
    }

    async function inspectWebGPU() {
      if (!browserApi || !bGpuHint) return;
      const res = await browserApi.checkWebGPU();
      gpuChecked = true;
      gpuSupported = !!res.supported;
      if (gpuSupported) {
        const chosen = browserApi.MODELS.find((m) => m.id === (bModel ? bModel.value : '')) || browserApi.MODELS[0];
        bGpuHint.textContent = 'WebGPU détecté. Aucun téléchargement tant que tu ne cliques pas sur « Activer et télécharger » (environ ' + chosen.sizeMb + ' Mo, mis en cache sur cet appareil).';
      } else {
        bGpuHint.textContent = res.reason;
      }
      state();
    }

    function render() {
      log.replaceChildren();
      for (const item of history[speaker.value]) {
        const line = document.createElement('div');
        line.style.cssText = 'padding:8px 10px;border-radius:8px;margin:4px 0;background:' + (item.role === 'user' ? 'rgba(56,189,248,.12)' : 'rgba(139,247,216,.10)');
        const label = document.createElement('strong');
        const tag = currentMode() === 'browser' ? 'IA WebGPU' : 'IA locale';
        label.textContent = item.role === 'user' ? 'Toi' : (speaker.value === 'nova' ? 'Nova · ' : 'Gizmo · ') + tag;
        const text = document.createElement('div');
        text.textContent = item.content;
        text.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px';
        line.append(label, text);
        log.append(line);
      }
      log.scrollTop = log.scrollHeight;
    }

    async function connect() {
      if (busy) return;
      busy = true;
      connectedPort = null;
      model.replaceChildren(new Option('Recherche…', ''));
      state();
      setStatus('Recherche des modèles sur 127.0.0.1:' + port.value + '…');
      try {
        const r = await serverApi.models({ port: port.value });
        model.replaceChildren(...r.models.map((name) => new Option(name, name)));
        connectedPort = port.value;
        try { localStorage.setItem('ncLocalAIPort', port.value); } catch {}
        setStatus('Connecté · ' + r.models.length + ' modèle(s).');
      } catch (e) {
        model.replaceChildren(new Option('Non connecté', ''));
        setStatus(e.message.replace(/^.*Error: /, '') + ' Le cerveau neuronal reste disponible.');
      } finally {
        busy = false;
        state();
      }
    }

    async function loadBrowserModel() {
      if (busy || !browserApi) return;
      busy = true;
      if (bProgress) { bProgress.hidden = false; bProgress.value = 0; }
      if (bProgressText) bProgressText.textContent = 'Vérification de WebGPU…';
      state();
      try {
        const modelId = bModel ? bModel.value : browserApi.MODELS[0].id;
        setStatus('Téléchargement du modèle dans le navigateur…');
        const r = await browserApi.loadModel(modelId, {
          onProgress: ({ progress, text }) => {
            if (bProgress) bProgress.value = Math.max(0, Math.min(100, Math.round((progress || 0) * 100)));
            if (bProgressText) bProgressText.textContent = text || '';
          }
        });
        if (bProgress) bProgress.value = 100;
        if (bProgressText) bProgressText.textContent = 'Modèle prêt : ' + r.model;
        setStatus('IA navigateur prête (' + r.model + ') · 100 % locale sur WebGPU.');
      } catch (e) {
        if (bProgressText) bProgressText.textContent = '';
        if (bProgress) bProgress.hidden = true;
        setStatus(e.message.replace(/^.*Error: /, '') + ' Le cerveau neuronal reste disponible.');
      } finally {
        busy = false;
        state();
      }
    }

    async function deleteBrowserModel() {
      if (busy || !browserApi) return;
      busy = true;
      state();
      try {
        const r = await browserApi.deleteModelCache();
        if (bProgress) { bProgress.hidden = true; bProgress.value = 0; }
        if (bProgressText) bProgressText.textContent = '';
        setStatus('Modèle navigateur déchargé et cache supprimé (' + r.removedCaches + ' entrée(s)).');
      } catch (e) {
        setStatus('Impossible de vider le cache : ' + e.message);
      } finally {
        busy = false;
        state();
      }
    }

    async function send() {
      const q = prompt.value.trim();
      const who = speaker.value;
      if (!q || busy || !isReadyToSend()) return;
      const prior = history[who].slice(-6);
      history[who].push({ role: 'user', content: q });
      prompt.value = '';
      render();
      busy = true;
      state();
      setStatus('Réflexion de ' + (who === 'nova' ? 'Nova' : 'Gizmo') + '… (le délai dépend du modèle)');
      try {
        const payload = {
          speaker: who,
          prompt: q,
          history: prior,
          tokens: Number($('localAITokens').value),
          context: $('localAIContext').checked ? context() : null
        };
        const r = currentMode() === 'browser'
          ? await browserApi.chat(payload)
          : await serverApi.chat({ ...payload, port: port.value, model: model.value });
        history[who].push({ role: 'assistant', content: r.reply });
        history[who] = history[who].slice(-40);
        render();
        setStatus('Réponse en ' + (r.ms / 1000).toFixed(1) + ' s' + (r.limited ? ' · limite de jetons atteinte.' : '.'));
        if ($('localAIVoice').checked) Promise.resolve(speak(who, r.reply)).catch(() => {});
      } catch (e) {
        history[who].pop();
        prompt.value = q;
        render();
        setStatus(e.message.replace(/^.*Error: /, '') + ' Le mode neuronal continue de fonctionner.');
      } finally {
        busy = false;
        state();
      }
    }

    port.addEventListener('input', () => {
      connectedPort = null;
      model.replaceChildren(new Option('Non connecté', ''));
      setStatus('Port modifié · teste la connexion.');
      state();
    });
    if (modeSel) {
      modeSel.addEventListener('change', () => {
        if (currentMode() === 'browser') {
          inspectWebGPU();
          setStatus('Mode IA intégrée (WebGPU) : aucun téléchargement avant ton accord.');
        } else {
          setStatus('Mode serveur local 127.0.0.1. Ollama : port 11434.');
        }
        render();
        state();
      });
    }
    if (bModel) {
      bModel.addEventListener('change', () => {
        if (gpuChecked && gpuSupported && browserApi && bGpuHint) {
          const chosen = browserApi.MODELS.find((m) => m.id === bModel.value) || browserApi.MODELS[0];
          bGpuHint.textContent = 'WebGPU détecté. Téléchargement estimé : ~' + chosen.sizeMb + ' Mo (uniquement après clic sur « Activer et télécharger »).';
        }
      });
    }
    speaker.addEventListener('change', render);
    model.addEventListener('change', state);
    $('localAIConnect').onclick = connect;
    $('localAISend').onclick = send;
    $('localAICancel').onclick = () => {
      if (currentMode() === 'browser' && browserApi) browserApi.cancel().catch(() => {});
      else serverApi.cancel().catch(() => {});
    };
    if (bLoad) bLoad.onclick = loadBrowserModel;
    if (bCancel) bCancel.onclick = () => browserApi && browserApi.cancel().catch(() => {});
    if (bDelete) bDelete.onclick = deleteBrowserModel;
    $('localAIClear').onclick = () => {
      history[speaker.value] = [];
      render();
      setStatus('Historique de dialogue effacé (session uniquement).');
    };
    prompt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    });
    const panel = $('localAIPanel');
    if (panel) {
      panel.addEventListener('toggle', () => {
        if (panel.open && currentMode() === 'browser' && !gpuChecked) inspectWebGPU();
      });
    }
    render();
    state();
  }
};
