'use strict';
// NeuroCore Web v1.75.0 — Serverless read-only planet visit links (#visite=...) & .json visit files.
(function (root) {
  const KIND_TO_CODE = { home: 1, garden: 2, mill: 3, tower: 4 };
  const CODE_TO_KIND = { 1: 'home', 2: 'garden', 3: 'mill', 4: 'tower' };
  const MAX_RECOMMENDED_URL = 3500;

  function toBase64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(str) {
    const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function compressBytes(bytes) {
    if (typeof CompressionStream !== 'function') return { prefix: 'j1.', bytes };
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return { prefix: 'z1.', bytes: new Uint8Array(buf) };
  }

  async function decompressBytes(prefix, bytes) {
    if (prefix === 'j1.') return bytes;
    if (prefix !== 'z1.' || typeof DecompressionStream !== 'function') {
      throw new Error('Format de lien de visite non pris en charge par ce navigateur.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  function sanitizeLabel(str, fallback) {
    const clean = String(str || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 32);
    return clean || fallback;
  }

  // Strictly public planet & visual state — NO brain weights, NO chat/web/mail/library/private data.
  function buildSnapshot(engine, ownerLabel) {
    const w = engine.island;
    const g = engine.gremlin || {};
    const c = engine.companion || {};
    const plots = [];
    for (let i = 0; i < w.mapSize; i++) {
      const p = w.plots[i];
      if (p && KIND_TO_CODE[p.kind]) plots.push([i, KIND_TO_CODE[p.kind], p.level || 1]);
    }
    const biomes = (w.biomes || []).slice(0, 16).map((b) => [b.water || 0, b.green || 0, b.snow || 0, b.fruit || 0]);
    const nests = (w.nests || []).slice(0, 16).map((nest) =>
      Array.isArray(nest) ? nest.slice(0, 6).map((r) => [r.parent ? 1 : 0, r.laid || 1, r.mind?.guardian?.visits || 0, r.mind?.guardian?.lessons || 0]) : []
    );
    const pop = typeof w.population === 'function' ? w.population() : { residents: 0, eggs: 0 };
    return {
      format: 'neurocore-visit',
      v: 2,
      owner: sanitizeLabel(ownerLabel, sanitizeLabel(g.name, 'Planète Nova')),
      gizmo: {
        name: sanitizeLabel(g.name, 'Gizemo'),
        mood: String(g.mood || 'curieux').slice(0, 20)
      },
      nova: {
        name: sanitizeLabel(c.name, 'Nova'),
        enabled: c.enabled !== false,
        mood: String(c.mood || 'joueuse').slice(0, 20)
      },
      stats: {
        turn: w.turn || 0,
        residents: pop.residents || 0,
        eggs: pop.eggs || 0,
        wood: w.wood || 0,
        gems: w.gems || 0
      },
      island: {
        t: w.turn || 0,
        wd: w.wood || 0,
        gm: w.gems || 0,
        xp: [w.xp?.[0] || 0, w.xp?.[1] || 0],
        pos: [w.pos?.[0] ?? 98, w.pos?.[1] ?? 98],
        z: [w.zones?.[0] || 0, w.zones?.[1] || 0],
        ex: [w.explored?.[0] || 0, w.explored?.[1] || 0],
        ws: w.winterStock || 0,
        pl: plots,
        pr: w.project && KIND_TO_CODE[w.project.kind] ? [w.project.site, KIND_TO_CODE[w.project.kind]] : null,
        rl: [
          w.rail?.end || 0,
          w.rail?.station || 0,
          w.rail?.dir === -1 ? -1 : 1,
          w.rail?.loop ? 1 : 0,
          w.rail?.build || 0,
          w.rail?.iron || 0,
          (w.rail?.mines || []).slice(0, 8),
          (w.rail?.stock || []).slice(0, 8)
        ],
        bm: biomes,
        fauna: w.ecosystem?.regions.map(r=>[r.birds,r.grazers,r.fish]),
        roads:w.urban?.roads.slice(0,28),
        ns: nests, ag: w.guardiansEnabled!==false
      }
    };
  }

  function snapshotToIslandData(snap) {
    if (!snap || snap.format !== 'neurocore-visit' || ![1,2].includes(snap.v) || !snap.island) {
      throw new Error('Instantané de visite invalide.');
    }
    const d = snap.island;
    const size=snap.v===2?96:48, zones=size/6;
    const plots = Array.from({ length: size }, () => null);
    if (Array.isArray(d.pl)) {
      for (const item of d.pl) {
        if (!Array.isArray(item) || item.length < 3) continue;
        const [idx, code, level] = item;
        if (Number.isInteger(idx) && idx >= 0 && idx < size && CODE_TO_KIND[code]) {
          plots[idx] = { kind: CODE_TO_KIND[code], level: Math.max(1, Number(level) || 1) };
        }
      }
    }
    const biomes = Array.from({ length: zones }, (_, i) => {
      const b = d.bm?.[i];
      return Array.isArray(b) ? { water: b[0] || 0, green: b[1] || 0, snow: b[2] || 0, fruit: b[3] || 0 } : undefined;
    });
    const nests = Array.from({ length: zones }, (_, i) => {
      const arr = d.ns?.[i];
      return Array.isArray(arr) ? arr.slice(0, 6).map((r) => ({ parent: r[0] ? 1 : 0, laid: Math.max(1, Number(r[1]) || 1), mind:{guardian:{visits:r[2],lessons:r[3]}} })) : [];
    });
    const rl = Array.isArray(d.rl) ? d.rl : [];
    return {
      mapSize: size,
      turn: Math.max(0, Number(d.t) || 0),
      wood: Math.max(0, Number(d.wd) || 0),
      gems: Math.max(0, Number(d.gm) || 0),
      xp: Array.isArray(d.xp) ? d.xp : [0, 0],
      pos: Array.isArray(d.pos) ? d.pos : [size+2, size+2],
      zones: Array.isArray(d.z) ? d.z : [0, 0],
      explored: Array.isArray(d.ex) ? d.ex : [0, 0],
      winterStock: Math.max(0, Number(d.ws) || 0),
      plots,
      settled: plots.flatMap((p,i)=>p&&i>=6?[i]:[]),
      project: Array.isArray(d.pr) && CODE_TO_KIND[d.pr[1]] ? { site: d.pr[0], kind: CODE_TO_KIND[d.pr[1]] } : null,
      rail: {
        auto: false,
        end: rl[0] || 0,
        station: rl[1] || 0,
        dir: rl[2] === -1 ? -1 : 1,
        loop: !!rl[3],
        build: rl[4] || 0,
        iron: rl[5] || 0,
        mines: Array.isArray(rl[6]) ? rl[6] : [],
        stock: Array.isArray(rl[7]) ? rl[7] : []
      },
      biomes,
      ecosystem: Array.isArray(d.fauna)?{lastDay:Math.floor(Math.max(0,Number(d.t)||0)/36),regions:d.fauna.slice(0,zones).map(r=>Array.isArray(r)?{birds:r[0],grazers:r[1],fish:r[2]}:{})}:undefined,
      urban:{enabled:false,roads:Array.isArray(d.roads)?d.roads.slice(0,28):[]},
      nests,
      guardiansEnabled: d.ag!==false,
      auto: false,
      awayEnabled: false,
      awaySince: 0
    };
  }

  async function encodeSnapshot(snap) {
    const json = JSON.stringify(snap);
    const raw = new TextEncoder().encode(json);
    const { prefix, bytes } = await compressBytes(raw);
    return prefix + toBase64Url(bytes);
  }

  async function decodeToken(token) {
    const clean = String(token || '').trim();
    const prefix = clean.slice(0, 3);
    if (prefix !== 'z1.' && prefix !== 'j1.') throw new Error('Lien de visite invalide.');
    const compressed = fromBase64Url(clean.slice(3));
    const raw = await decompressBytes(prefix, compressed);
    const snap = JSON.parse(new TextDecoder().decode(raw));
    if (!snap || snap.format !== 'neurocore-visit' || ![1,2].includes(snap.v)) {
      throw new Error('Contenu de visite invalide.');
    }
    return snap;
  }

  function extractHashToken(hashStr) {
    const h = String(hashStr !== undefined ? hashStr : (root.location ? root.location.hash : ''));
    const m = h.match(/(?:^#|&)visite=([A-Za-z0-9._-]+)/);
    return m ? m[1] : '';
  }

  async function createVisitUrl(engine, ownerLabel) {
    const snap = buildSnapshot(engine, ownerLabel);
    const token = await encodeSnapshot(snap);
    const base = root.location ? (root.location.origin + root.location.pathname) : '';
    const url = base + '#visite=' + token;
    return {
      url,
      token,
      snapshot: snap,
      length: url.length,
      tooLong: url.length > MAX_RECOMMENDED_URL
    };
  }

  root.NeuroCoreVisit = {
    MAX_RECOMMENDED_URL,
    buildSnapshot,
    snapshotToIslandData,
    encodeSnapshot,
    decodeToken,
    extractHashToken,
    createVisitUrl
  };
})(typeof window === 'object' ? window : globalThis);
