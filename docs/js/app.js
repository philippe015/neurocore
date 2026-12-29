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
    "v1.70.2": "Windows : reconnaissance des voix SAPI et OneCore, Gizemo masculin et Nova féminine en priorité, secours vocal et synthèse audio vérifiée.",
    "v1.70.1": "Windows : sélection automatique des voix masculines de Gizemo et féminines de Nova, priorité au français.",
    "v1.70.0": "Société des Grimlis : échanges entre voisins, apprentissage parental, choix d’un métier et participation aux chantiers.",
    "v1.69.0": "Héritage neuronal : chaque Grimli hérite de préférences et apprend avec son propre réseau de décision.",
    "v1.68.0": "Naissance des Grimlis : ponte autonome dans les régions équipées, incubation de 36 tours et croissance des petits.",
    "v1.67.0": "Train planétaire : prolongement des rails au-delà des mines et fermeture de la boucle entre Aurore et le Village.",
    "v1.66.0": "Évolution neuronale : spécialisation des connexions selon les besoins, les ressources et les chantiers, avec carte de jour et de nuit.",
    "v1.65.0": "Langage neuronal évolutif : associations entre deux signes successifs et ajustement des réponses selon leurs résultats.",
    "v1.64.0": "Adaptation cognitive : apprentissage des saisons, réserve commune et bâtiments adaptés au climat local.",
    "v1.63.0": "Planète vivante : quatre saisons, météo régionale, végétation, neige et pollinisation dans les huit régions.",
    "v1.62.0": "Architecture créative : ponts-jardins, immeubles, monuments-ateliers et laboratoires. Les plans et leurs résultats sont consultables sur leur ordinateur.",
    "v1.61.0": "Planification sur trois jours : les compagnons proposent des priorités selon les besoins et comparent leurs prévisions aux résultats.",
    "v1.60.0": "Du globe au sol, survolez un terrain en 3D, réglez la hauteur et tournez autour du bâtiment avant de remonter en orbite.",
    "v1.59.1": "Le globe prend en charge le zoom à deux doigts de 100 à 400 %.",
    "v1.59.0": "Planète Nova réunit les huit cartes sur un globe tactile.",
    "v1.58.0": "Les huit régions sont constructibles, avec six terrains chacune.",
    "v1.57.0": "Les compagnons peuvent consulter des revues d’architecture en ligne.",
    "v1.56.0": "L’ordinateur rassemble les références personnelles de Gizmo et Nova et seize sujets d’étude.",
    "v1.55.0": "Quatre plans d’architecture relient les études de l’observatoire aux bâtiments du village.",
    "v1.54.0": "Gizmo et Nova apprennent à utiliser les repères de l’île. La distance, la nuit et les bâtiments qui masquent leur cible influencent leurs choix. Suivez leur regard en 3D et observez le signal associé à chaque décision.",
    "v1.53.1": "Regardez l’île à travers les yeux de Gizmo ou de Nova. Suivez leurs déplacements, montez à bord du train avec eux et consultez leurs décisions sans les diriger.",
    "v1.52.0": "Pour un même signe, GIZEMO et Nova peuvent choisir différemment selon leur faim, leur fatigue et le moment de la journée. Chacun mesure si ces indices améliorent ses prévisions.",
    "v1.51.0": "Les compagnons créent des signes pour leurs gestes répétés et apprennent de leurs résultats communs. Le réseau visuel mémorise des motifs pour reconnaître des variantes bruitées.",
    "v1.50.0": "GIZEMO et Nova échangent leurs décisions, leurs impulsions et le résultat obtenu. Chaque compagnon apprend à pondérer les signaux reçus selon ses propres résultats.",
    "v1.49.0": "GIZEMO et Nova choisissent eux-mêmes leur destination. Touchez une gare pour voir qui part, où et pourquoi. Les billets déjà réservés restent valables.",
    "v1.48.0": "Les gares apparaissent sur les cartes reliées. Les voyageurs peuvent rejoindre leur quai à pied.",
    "v1.47.0": "Le train transporte les deux compagnons et le fret. Chaque voyageur descend à sa destination.",
    "v1.46.1": "Un compagnon rapporte du minerai à pied pour lancer la construction automatique des rails jusqu’aux mines.",
    "v1.46.0": "Les expéditions, les mines et le train de fret relient les huit cartes. Les compagnons évaluent leurs stratégies.",
    "v1.45.0": "GIZEMO et Nova anticipent la faim et la fatigue pour mieux répartir les repas, le repos et les études.",
    "v1.44.0": "Chaque compagnon mémorise jusqu’à 64 stratégies et partage celles qui réussissent régulièrement.",
    "v1.43.0": "Avant de choisir une activité, les compagnons comparent plusieurs suites de trois actions au maximum.",
    "v1.42.0": "Après plusieurs erreurs, les compagnons réduisent le poids de leurs prévisions.",
    "v1.41.0": "Les compagnons évaluent les résultats de leurs actions deux et trois tours plus tard.",
    "v1.40.0": "Chaque compagnon garde jusqu’à 16 expériences marquantes et vérifie les conseils de son partenaire.",
    "v1.39.0": "Au refuge, chaque compagnon revoit ses erreurs de prévision et ajuste ses connexions actives.",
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
    "v1.28.0": "Chaque compagnon garde une histoire personnelle et suit ses propres objectifs. Interrogez-le sur ses choix dans « Mon histoire et mes objectifs ».",
    "v1.29.0": "GIZEMO et Nova anticipent la faim et la fatigue sur trois tours. Ils observent aussi les résultats de leur compagnon et distinguent le jour de la nuit.",
    "v1.30.0": "GIZEMO et Nova comparent les collectes possibles sur deux tours. Après chaque chantier, ils ajustent leurs estimations de durée séparément pour le travail en solo et en duo.",
    "v1.31.0": "Chaque compagnon garde un bilan de ses six derniers chantiers. Une fois les six terrains occupés, ces bilans aident à départager les bâtiments de même niveau à améliorer.",
    "v1.32.0": "GIZEMO et Nova distinguent leurs propres actions de celles de leur compagnon. Ils utilisent les effets mesurés des repas et du repos pour choisir leurs objectifs. Ce modèle de soi ne démontre pas une conscience subjective.",
    "v1.33.0": "GIZEMO et Nova comparent les prévisions du réseau neuronal à leurs expériences personnelles. Ils ajustent le poids des deux sources selon leurs erreurs de jour et de nuit.",
    "v1.34.0": "La carte passe à huit secteurs de six terrains. On peut balayer le paysage et retrouver chaque compagnon grâce aux boutons de localisation.",
    "v1.35.0": "Les constructions sont réservées au Village. Les bâtiments déjà présents dans les sept autres secteurs sont archivés et peuvent être réactivés sous la carte.",
    "v1.36.0": "Dans l’habitat, les constructions du Village apparaissent derrière GIZEMO et Nova. Touchez le paysage pour passer de l’ouest à l’est, même en plein écran. Le décor classique reste disponible.",
    "v1.38.0": "GIZEMO et Nova suivent chacun le fil de la discussion. Demandez la source d’une lecture, passez à la suivante ou précisez si vous voulez explorer l’île ou le Web.",
    "v1.37.0": "Le Chat de l’île arrive sur l’ordinateur du Village. Écrivez à GIZEMO, à Nova ou aux deux. Chacun répond à son tour selon ses besoins, ses projets et ses lectures.",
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

document.addEventListener('DOMContentLoaded', () => {
  const stock=document.getElementById('teamStock');
  if(!stock || !window.NeuroCore)return;
  const demo=new NeuroCore.NeuroCoreEngine({seed:1300});
  const w=demo.island, g=demo.gremlin, c=demo.companion;
  w.auto=false;
  w.plan(0,'tower');
  w.xp[0]=45;
  function preview(){
    [w.wood,w.gems]=stock.value.split(',').map(Number);
    const roles=w.decisions(g,c).map((job,i)=>{
      const task=job.action==='build'?'construit l’observatoire':job.site===48?'collecte du bois':'collecte du cristal';
      return (i?'Nova':'GIZEMO')+' '+task+'.';
    });
    const turns=w.forecast(g,c).expected;
    document.getElementById('teamRoles').textContent=roles.join('\n')+'\nDurée estimée · '+turns+(turns===1?' tour':' tours');
  }
  stock.addEventListener('change',preview);
  preview();

  // Le même tour vu par deux agents. Lire une réponse ne rejoue pas le tour.
  const scene=new w.constructor({auto:false,food:1,gems:5,novaHunger:.1});
  const first={name:'GIZEMO',hunger:.98,energy:.75,sleeping:false};
  const second={name:'Nova',energy:.9,enabled:true};
  scene.plan(0,'tower');
  scene.step(first,second);
  const who=document.getElementById('selfWho'), ask=document.getElementById('selfAsk');
  function report(){
    const i=who.selectedIndex;
    document.getElementById('selfResult').textContent=scene.profiles[i].selfReport(scene,i,first,second,ask.selectedIndex===1);
  }
  who.addEventListener('change',report);
  ask.addEventListener('change',report);
  report();

  // La démonstration a son propre état en mémoire, sans accès aux sauvegardes.
  const byId=id=>document.getElementById(id);
  const thread=byId('chatThread'),input=byId('chatMessage'),target=byId('chatWho');
  let island, gizemo, nova;
  function bubble(kind,from,text){
    const row=document.createElement('p'),name=document.createElement('strong');
    row.className=kind;name.textContent=from;
    row.append(name,document.createTextNode(text));
    thread.append(row);
  }
  function send(text){
    if(!text.trim()||!island.sendMail(text,Number(target.value)))return;
    const message=island.mail.at(-1);
    bubble('personal','Vous → '+target.selectedOptions[0].textContent,message.text);
    for(let t=0;t<8 && island.pendingMail(message);t++)island.step(gizemo,nova);
    message.replies.map((r,i)=>({r,i})).filter(x=>x.r).sort((a,b)=>a.r.turn-b.r.turn)
      .forEach(({r,i})=>bubble(i?'violet':'green',(i?'Nova':'GIZEMO')+' · tour '+r.turn,r.text));
    while(thread.childElementCount>100)thread.firstElementChild.remove();
    thread.scrollTop=thread.scrollHeight;
    input.value='';
  }
  function restart(){
    thread.replaceChildren();target.value='3';
    island=new w.constructor({auto:true,food:4,explored:[11,21],novaHunger:.19});
    gizemo={name:'GIZEMO',energy:.82,hunger:.43,sleeping:false};
    nova={name:'Nova',energy:.94,enabled:true};
    island.plan(0,'tower');
    island.library=[
      [0,'Neurones LIF','Une impulsion est émise quand le potentiel atteint le seuil.','cerveau'],
      [1,'Chat de l’île','Chaque compagnon consulte ses messages sur l’ordinateur du Village.','chat'],
      [0,'Historique de NeuroCore','La version 1.37 a introduit le chat de l’île.','evolution'],
      [1,'Installation sur Android','NeuroCore fonctionne à partir d’Android 6.0.','telecharger']
    ].map(([who,title,answer,id])=>({who,title,answer,question:title,url:'https://philippe015.github.io/neurocore/#'+id}));
    send('Qu’as-tu lu ?');
    thread.scrollTop=0;
  }
  byId('relances').onclick=e=>{
    if(e.target.tagName==='BUTTON'){input.value=e.target.textContent;input.focus();}
  };
  byId('chatForm').onsubmit=e=>{e.preventDefault();send(input.value);};
  byId('chatReset').onclick=restart;
  restart();
});

function openVisionDemo(){
  if(location.hash==='#vision151')document.getElementById('vision151').open=true;
}
window.addEventListener('hashchange',openVisionDemo);
document.querySelector('a[href="#vision151"]').addEventListener('click',()=>{
  document.getElementById('vision151').open=true;
});
openVisionDemo();
