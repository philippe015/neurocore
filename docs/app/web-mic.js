'use strict';
// NeuroCore Web v1.75.0 — Web Speech API microphone for talking to Gizemo & Nova.
// Mic is OFF by default and only starts on explicit user tap.
(function (root) {
  const ERROR_FR = {
    'not-allowed': 'Permission micro refusée. Autorise le microphone dans les réglages du navigateur.',
    'service-not-allowed': 'Service de reconnaissance vocale refusé par le navigateur ou l’appareil.',
    'no-speech': 'Aucune voix détectée. Parle plus près du micro.',
    'audio-capture': 'Aucun microphone détecté sur cet appareil.',
    'network': 'Service de reconnaissance vocale inaccessible (vérifie ta connexion).',
    'aborted': 'Écoute interrompue.'
  };

  function getSpeechRecognition() {
    return root.SpeechRecognition || root.webkitSpeechRecognition || null;
  }

  function isIOS() {
    const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
    return /iPhone|iPad|iPod/i.test(ua);
  }

  root.NeuroCoreWebMic = {
    isSupported: () => typeof getSpeechRecognition() === 'function',
    mount({ onFinal, isTTSSpeaking }) {
      const $ = (id) => document.getElementById(id);
      const btn = $('webMicPtt');
      const target = $('webMicTarget');
      const chkCont = $('webMicContinuous');
      const chkPause = $('webMicPauseTTS');
      const badge = $('webMicBadge');
      const transcript = $('webMicTranscript');
      const replyEl = $('webMicReply');
      const hint = $('webMicHint');
      if (!btn || !badge || !transcript) return null;

      const SR = getSpeechRecognition();
      let rec = null;
      let wantListening = false;
      let active = false;
      let pausedByTTS = false;
      let restartTimer = null;

      function setBadge(text, state) {
        badge.textContent = text;
        badge.dataset.state = state || 'idle';
      }

      function updateBtn() {
        const on = wantListening || active;
        btn.setAttribute('aria-pressed', String(on));
        btn.textContent = on ? '⏹️ Arrêter le micro' : '🎙️ Parler au micro';
      }

      if (!SR) {
        btn.disabled = true;
        setBadge('Micro Web : indisponible', 'unsupported');
        transcript.textContent = 'Reconnaissance vocale Web Speech non prise en charge par ce navigateur (ex. Firefox ou mode sans API SpeechRecognition).';
        if (hint) {
          hint.textContent = isIOS()
            ? 'Sur iPhone/Safari : certaines versions limitent Web Speech API. Utilise la saisie texte ou la dictée du clavier iOS.'
            : 'Sur Chrome, Edge ou Safari récent, la reconnaissance vocale Web Speech (fr-FR) est prise en charge.';
        }
        return { stop() {}, notifyTTS() {}, supported: false };
      }

      setBadge('Micro : inactif', 'idle');
      if (hint && isIOS()) {
        hint.textContent = 'Sur iPhone/Safari : la reconnaissance vocale nécessite un appui direct ; le mode continu peut être limité par iOS.';
      }

      function clearRestart() {
        if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
      }

      function stopRecognition() {
        clearRestart();
        wantListening = false;
        pausedByTTS = false;
        active = false;
        if (rec) {
          try { rec.onend = null; rec.onerror = null; rec.onresult = null; rec.abort(); } catch {}
          rec = null;
        }
        setBadge('Micro : inactif', 'idle');
        updateBtn();
      }

      function startRecognition() {
        if (root.__neurocoreVisitMode) {
          transcript.textContent = 'Mode visite en lecture seule : le micro est désactivé.';
          return;
        }
        if (chkPause && chkPause.checked && typeof isTTSSpeaking === 'function' && isTTSSpeaking()) {
          pausedByTTS = true;
          setBadge('Micro : pause pendant la parole', 'paused_tts');
          updateBtn();
          return;
        }
        try {
          const instance = new SR();
          instance.lang = 'fr-FR';
          instance.interimResults = true;
          instance.maxAlternatives = 1;
          instance.continuous = !!(chkCont && chkCont.checked && !isIOS());

          instance.onstart = () => {
            active = true;
            pausedByTTS = false;
            setBadge('Micro : écoute…', 'listening');
            updateBtn();
          };

          instance.onresult = (ev) => {
            let interim = '';
            let finalText = '';
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
              const r = ev.results[i];
              const t = r && r[0] ? String(r[0].transcript || '') : '';
              if (r.isFinal) finalText += t;
              else interim += t;
            }
            if (interim.trim()) {
              transcript.textContent = 'Écoute : « ' + interim.trim() + '… »';
            }
            const clean = finalText.trim();
            if (clean) {
              transcript.textContent = 'Entendu : « ' + clean + ' »';
              const who = target ? target.value : 'gizmo';
              const out = typeof onFinal === 'function' ? onFinal(clean, who) : null;
              if (out && out.reply && replyEl) {
                replyEl.textContent = (out.speakerName || (who === 'nova' ? 'Nova' : 'Gizemo')) + ' : « ' + out.reply + ' »';
                replyEl.hidden = false;
              }
            }
          };

          instance.onerror = (ev) => {
            const code = ev && ev.error ? ev.error : 'unknown';
            if (code === 'aborted' && pausedByTTS) return;
            const msg = ERROR_FR[code] || ('Erreur micro (' + code + ').');
            transcript.textContent = msg;
            if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
              wantListening = false;
              active = false;
              setBadge('Micro : erreur', 'error');
              updateBtn();
            } else {
              setBadge('Micro : ' + (code === 'no-speech' ? 'silence' : 'erreur'), 'error');
            }
          };

          instance.onend = () => {
            active = false;
            rec = null;
            if (pausedByTTS) {
              setBadge('Micro : pause pendant la parole', 'paused_tts');
              updateBtn();
              return;
            }
            if (wantListening && chkCont && chkCont.checked) {
              clearRestart();
              restartTimer = setTimeout(() => {
                restartTimer = null;
                if (wantListening && !pausedByTTS) startRecognition();
              }, 450);
              return;
            }
            wantListening = false;
            setBadge('Micro : inactif', 'idle');
            updateBtn();
          };

          rec = instance;
          instance.start();
        } catch (err) {
          wantListening = false;
          active = false;
          setBadge('Micro : erreur', 'error');
          transcript.textContent = 'Impossible de démarrer le micro : ' + (err && err.message ? err.message : String(err));
          updateBtn();
        }
      }

      btn.addEventListener('click', () => {
        if (wantListening || active) {
          stopRecognition();
        } else {
          wantListening = true;
          transcript.textContent = 'Parle maintenant…';
          startRecognition();
        }
      });

      function notifyTTS(speaking) {
        if (!wantListening || !(chkPause && chkPause.checked)) return;
        if (speaking) {
          pausedByTTS = true;
          clearRestart();
          if (rec) {
            try { rec.abort(); } catch {}
            rec = null;
          }
          active = false;
          setBadge('Micro : pause pendant la parole', 'paused_tts');
          updateBtn();
        } else if (pausedByTTS) {
          pausedByTTS = false;
          clearRestart();
          restartTimer = setTimeout(() => {
            restartTimer = null;
            if (wantListening && !(typeof isTTSSpeaking === 'function' && isTTSSpeaking())) {
              startRecognition();
            }
          }, 450);
        }
      }

      return { stop: stopRecognition, notifyTTS, supported: true };
    }
  };
})(typeof window === 'object' ? window : globalThis);
