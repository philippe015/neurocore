(() => {
  const building=document.getElementById('nova-building');
  const level=document.getElementById('nova-level');
  const result=document.getElementById('nova-result');
  function showCost(){
    const n=level.valueAsNumber;
    if(n<1 || !Number.isSafeInteger(n)){
      result.textContent='Choisissez un niveau entier à partir de 1.';
      return;
    }
    const [wood,crystal]={home:[3,1],garden:[2,2],mill:[4,3],tower:[3,5]}[building.value];
    const cost=unit=>(BigInt(n)*BigInt(unit)).toLocaleString('fr-FR');
    result.textContent=cost(wood)+' bois · '+cost(crystal)+' cristal';
  }
  building.addEventListener('change',showCost);
  level.addEventListener('input',showCost);
  showCost();
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const menuBtn = document.querySelector(".menu-btn");
  const mobileNav = document.querySelector(".mobile-nav");
  if (menuBtn && mobileNav) {
    menuBtn.addEventListener("click", () => {
      const open = mobileNav.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", String(open));
      menuBtn.setAttribute("aria-label", open ? "Fermer le menu" : "Ouvrir le menu");
    });
    mobileNav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        mobileNav.classList.remove("open");
        menuBtn.setAttribute("aria-expanded", "false");
      });
    });
  }

  const shots = [];
  const shotIndexBySrc = new Map();
  document.querySelectorAll("[data-shot]").forEach((btn) => {
    const src = btn.getAttribute("data-shot");
    if (!src || shotIndexBySrc.has(src)) return;
    shotIndexBySrc.set(src, shots.length);
    shots.push({
      src,
      alt: btn.getAttribute("data-alt") || "",
      caption: btn.getAttribute("data-caption") || "",
    });
  });

  const dialog = document.querySelector(".lightbox");
  const dialogImg = dialog?.querySelector("img");
  const dialogCaption = dialog?.querySelector("[data-lightbox-caption]");
  let shotIndex = 0;

  function renderShot(index) {
    if (!dialog || !dialogImg || !dialogCaption || !shots.length) return;
    shotIndex = (index + shots.length) % shots.length;
    const shot = shots[shotIndex];
    dialogImg.src = shot.src;
    dialogImg.alt = shot.alt;
    dialogCaption.textContent = shot.caption;
  }

  document.querySelectorAll("[data-shot]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const src = btn.getAttribute("data-shot") || "";
      renderShot(shotIndexBySrc.get(src) || 0);
      dialog?.showModal();
    });
  });

  dialog?.querySelector("[data-close]")?.addEventListener("click", () => dialog.close());
  dialog?.querySelector("[data-prev]")?.addEventListener("click", () => renderShot(shotIndex - 1));
  dialog?.querySelector("[data-next]")?.addEventListener("click", () => renderShot(shotIndex + 1));
  dialog?.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  document.addEventListener("keydown", (event) => {
    if (!dialog?.open) return;
    if (event.key === "ArrowRight") renderShot(shotIndex + 1);
    if (event.key === "ArrowLeft") renderShot(shotIndex - 1);
  });

  const versions = {
    "v1.0–v1.5":
      "Moteur SNN réel, apprentissage web, Gremlin R-STDP, vision web 12×12, parole et sauvegarde automatique.",
    "v1.6–v1.8":
      "Curiosité autonome Wikipédia FR, plein écran tactile et optimisations neuronales.",
    "v1.9": "Dialogue rapide et habitat vivant.",
    "v1.10": "Curiosité diversifiée anti-répétition : 16 domaines, 64 graines.",
    "v1.11": "Synapses STC, triplet STDP et BCM.",
    "v1.12": "Vision caméra locale 12×12, encodée sur l’appareil.",
    "v1.13": "Parole libre autonome SNN, avec modes Guidé, Libre et Créatif SNN pur.",
    "v1.14":
      "Signature APK fixe, sauvegarde externe Documents/NeuroCore/ et SAF, sérialisation STC sans perte, Porte Web.",
    "v1.15.0":
      "Vocabulaire 240 → 800, apprentissage multi-modules en promenade Porte Web, bilan d’apprentissage, rappel chat « Lui demander », encodage HTTP/meta Android.",
    "v1.16–v1.17": "Le dialogue au micro arrive sur Android. La dictée système et la reprise de l’écoute après la parole complètent le mode ambiant.",
    "v1.18.0": "Nova rejoint l’habitat avec sa propre mémoire et son réseau de neurones. Elle échange avec le Gremlin lorsque son ennui augmente.",
    "v1.19.0": "Nova apparaît aux côtés du Gremlin dans les deux modes d’affichage. Le journal personnel conserve jusqu’à 120 souvenirs datés.",
    "v1.19.1": "Les deux compagnons prennent la parole à tour de rôle. Chacun possède ses propres réglages de voix, de hauteur et de débit.",
    "v1.19.2": "GIZEMO parle plus lentement par défaut. Le bouton « Rétablir les débits et hauteurs » conserve les voix sélectionnées.",
    "v1.20.0": "GIZEMO et Nova récoltent du bois et du cristal, construisent sur six terrains et améliorent leurs bâtiments jusqu’au niveau 3. La progression de l’île est sauvegardée avec le cerveau.",
    "v1.21.0": "Le jardin nourrit les deux compagnons. Ils dorment au refuge et étudient à l’observatoire pour améliorer le village.",
    "v1.22.0": "L’ordinateur de l’île permet de consulter des sources en ligne et de conserver jusqu’à 200 fiches. Le journal passe à 500 notes.",
    "v1.23.0": "GIZEMO et Nova ont chacun huit neurones LIF pour départager les actions possibles. Leurs expériences modifient leurs choix et un souvenir est renforcé à chaque endormissement au refuge.",
    "v1.23.1": "Les boutons Plein écran et Réduire permettent de changer de vue sans fermer le village.",
    "v1.24.0": "Chaque compagnon conserve 512 souvenirs. Au retour, l’île peut rattraper jusqu’à huit heures d’absence.",
    "v1.25.0": "Les bâtiments et les recherches dépassent le niveau 3. Les réserves de bois et de cristal peuvent dépasser 99 unités. Les projets automatiques privilégient les bâtiments les moins avancés.",
    "v1.26.0": "Chaque compagnon dispose de 32 neurones LIF sur l’île. Les 24 neurones de contexte tiennent compte de la faim, de la fatigue et du cycle jour-nuit.",
    "v1.27.0": "GIZEMO et Nova proposent des recherches sur leur ordinateur. Leurs lectures et leurs expériences influencent le style des constructions. Touchez un bâtiment pour découvrir qui a choisi son apparence.",
  };

  const timelineNav = document.querySelector(".timeline-nav");
  const timelineTitle = document.querySelector("[data-timeline-title]");
  const timelineText = document.querySelector("[data-timeline-text]");

  function centerTimelineChip(button, smooth) {
    if (!timelineNav || !button) return;
    const left = button.offsetLeft - (timelineNav.clientWidth - button.offsetWidth) / 2;
    timelineNav.scrollTo({
      left: Math.max(0, left),
      behavior: smooth && !reduceMotion ? "smooth" : "auto",
    });
  }

  if (timelineNav && timelineTitle && timelineText) {
    timelineNav.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => {
        timelineNav.querySelectorAll("button").forEach((item) => {
          item.setAttribute("aria-selected", "false");
        });
        button.setAttribute("aria-selected", "true");
        const key = button.dataset.version;
        timelineTitle.textContent = key;
        timelineText.textContent = versions[key] || "";
        centerTimelineChip(button, true);
      });
    });
    centerTimelineChip(timelineNav.querySelector('[aria-selected="true"]'), false);
  }

  const canvas = document.querySelector("#neural-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const nodes = [];
  const pulses = [];
  let width = 0;
  let height = 0;
  let raf = 0;
  let pointer = { x: -999, y: -999, active: false };

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, Math.floor(rect.width));
    height = Math.max(1, Math.floor(rect.height));
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed();
    draw(true);
  }

  function seed() {
    nodes.length = 0;
    const count = width < 520 ? 28 : 46;
    for (let i = 0; i < count; i += 1) {
      nodes.push({
        x: 24 + Math.random() * (width - 48),
        y: 24 + Math.random() * (height - 88),
        r: 2.2 + Math.random() * 2.4,
        phase: Math.random() * Math.PI * 2,
        glow: 0,
      });
    }
  }

  function neighbors(index) {
    return nodes
      .map((node, i) => ({ i, d: Math.hypot(node.x - nodes[index].x, node.y - nodes[index].y) }))
      .filter((item) => item.i !== index && item.d < 118)
      .sort((a, b) => a.d - b.d)
      .slice(0, 4)
      .map((item) => item.i);
  }

  function spike(index, depth = 0) {
    const node = nodes[index];
    if (!node) return;
    node.glow = 1;
    if (depth > 2) return;
    neighbors(index).forEach((next) => {
      pulses.push({ from: index, to: next, t: 0, depth });
    });
  }

  function nearest(x, y) {
    let best = 0;
    let bestD = Infinity;
    nodes.forEach((node, i) => {
      const d = Math.hypot(node.x - x, node.y - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  function draw(staticFrame) {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "rgba(8, 12, 20, 0.2)";
    ctx.fillRect(0, 0, width, height);

    nodes.forEach((node, i) => {
      neighbors(i).forEach((j) => {
        if (j < i) return;
        const other = nodes[j];
        ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(node.x, node.y);
        ctx.lineTo(other.x, other.y);
        ctx.stroke();
      });
    });

    if (!staticFrame) {
      for (let i = pulses.length - 1; i >= 0; i -= 1) {
        const pulse = pulses[i];
        pulse.t += 0.045;
        const a = nodes[pulse.from];
        const b = nodes[pulse.to];
        const x = a.x + (b.x - a.x) * pulse.t;
        const y = a.y + (b.y - a.y) * pulse.t;
        ctx.fillStyle = pulse.depth ? "rgba(192, 132, 252, 0.95)" : "rgba(56, 189, 248, 0.95)";
        ctx.beginPath();
        ctx.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx.fill();
        if (pulse.t >= 1) {
          nodes[pulse.to].glow = Math.max(nodes[pulse.to].glow, 0.85);
          if (pulse.depth < 2 && Math.random() > 0.45) spike(pulse.to, pulse.depth + 1);
          pulses.splice(i, 1);
        }
      }
    }

    nodes.forEach((node) => {
      const pulse = staticFrame ? 0.35 : 0.35 + Math.sin(node.phase) * 0.12;
      const glow = Math.max(pulse, node.glow);
      ctx.beginPath();
      ctx.fillStyle = `rgba(56, 189, 248, ${0.18 + glow * 0.35})`;
      ctx.arc(node.x, node.y, node.r + 7 * glow, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = glow > 0.6 ? "#c084fc" : "#e0f2fe";
      ctx.arc(node.x, node.y, node.r, 0, Math.PI * 2);
      ctx.fill();
      if (!staticFrame) {
        node.phase += 0.03;
        node.glow *= 0.94;
      }
    });
  }

  function loop() {
    if (!reduceMotion && Math.random() > 0.975) spike(Math.floor(Math.random() * nodes.length));
    if (pointer.active) {
      const i = nearest(pointer.x, pointer.y);
      if (Math.hypot(nodes[i].x - pointer.x, nodes[i].y - pointer.y) < 28) {
        nodes[i].glow = 1;
      }
    }
    draw(false);
    raf = requestAnimationFrame(loop);
  }

  function localPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const src = event.touches ? event.touches[0] : event;
    return { x: src.clientX - rect.left, y: src.clientY - rect.top };
  }

  canvas.addEventListener("pointermove", (event) => {
    pointer = { ...localPoint(event), active: true };
    if (reduceMotion) {
      const i = nearest(pointer.x, pointer.y);
      nodes.forEach((node) => {
        node.glow = 0;
      });
      nodes[i].glow = 1;
      draw(true);
    }
  });
  canvas.addEventListener("pointerleave", () => {
    pointer.active = false;
    if (reduceMotion) draw(true);
  });
  canvas.addEventListener("pointerdown", (event) => {
    const point = localPoint(event);
    spike(nearest(point.x, point.y));
    if (reduceMotion) draw(true);
  });

  window.addEventListener("resize", resize);
  resize();
  if (reduceMotion) {
    draw(true);
  } else {
    loop();
  }

  window.addEventListener("beforeunload", () => cancelAnimationFrame(raf));
})();

(function () {
  var badge = document.getElementById("visit-counter");
  if (!badge) return;

  var SESSION_KEY = "neurocore-visit-counted";
  var BASE = "https://abacus.jasoncameron.dev";
  var NS = "philippe015-neurocore";
  var KEY = "visits";
  var TIMEOUT_MS = 5000;

  function formatVisits(n) {
    var formatted = new Intl.NumberFormat("fr-FR").format(n);
    return formatted + (n === 1 ? " visite" : " visites");
  }

  function showCount(n) {
    badge.dataset.state = "ok";
    badge.textContent = formatVisits(n);
  }

  function showUnavailable() {
    badge.dataset.state = "unavailable";
    badge.textContent = "Compteur indisponible";
  }

  function alreadyCounted() {
    try {
      return sessionStorage.getItem(SESSION_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function markCounted() {
    try {
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch (e) {}
  }

  function request(path) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
    return fetch(BASE + path, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error("counter http " + res.status);
      return res.json();
    }).then(function (data) {
      var n = data && data.value;
      if (typeof n !== "number" || !isFinite(n) || n < 0) throw new Error("counter value");
      return n;
    }).catch(function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  var seen = alreadyCounted();
  var path = (seen ? "/get/" : "/hit/") + NS + "/" + KEY;
  request(path).then(function (n) {
    if (!seen) markCounted();
    showCount(n);
  }).catch(function () {
    showUnavailable();
  });
})();

(() => {
  const button = document.getElementById('island-switch');
  const view = document.getElementById('island-view');
  if (!button || !view) return;
  let night = false;
  button.hidden = false;
  button.addEventListener('click', () => {
    night = !night;
    view.src = night ? 'images/ile-nuit.png' : 'images/ile-jour.png';
    view.alt = 'GIZEMO et Nova dans le village ' + (night ? 'de nuit sous la lune' : 'de jour entre les pins et les cristaux');
    button.textContent = night ? 'Voir le jour' : 'Voir la nuit';
  });
})();
