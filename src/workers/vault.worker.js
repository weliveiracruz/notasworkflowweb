// Notas Workflow Web - os arquivos .md num processo separado (Web Worker): listar a pasta,
// conferir o que mudou por fora, montar os .md, comparar e gravar acontecem aqui, longe da
// tela. A página manda, a cada gravação, só as notas que mudaram e a ordem das listas.
import { VaultSet } from '../storage/vault-storage.js';
import { noteKey, diffLoad } from '../storage/vault-client.js';
import { FileCache } from '../storage/file-cache.js';

let storage = null;
const notes = new Map(); // id -> nota, como a página mandou (ou como foi lida da pasta)

function remember(list) {
  notes.clear();
  for (const n of Array.isArray(list) ? list : []) if (n && typeof n === 'object' && n.id) notes.set(n.id, n);
}

function keysOf(list) {
  const out = [];
  for (const n of Array.isArray(list) ? list : []) if (n && typeof n === 'object' && n.id) out.push([n.id, noteKey(n)]);
  return out;
}

const ops = {
  async init(m) {
    storage = m.kind === 'fs' ? VaultSet.fs(m.dir, m.label) : VaultSet.server(m.token, m.origin, m.label);
    if (m.cache) await storage.attachCache(FileCache);
    return true;
  },
  async loadCached() {
    const r = await storage.loadCached();
    if (!r) return { result: null, keys: [] };
    remember(r.data && r.data.notes);
    return { result: r, keys: keysOf(r.data && r.data.notes) };
  },
  async refresh() {
    const r = await storage.load();
    if (!r) return { gone: true };
    const res = diffLoad(notes, r);
    remember(r.data && r.data.notes);
    return res;
  },
  stat: () => storage.stat(),
  async load() {
    const r = await storage.load();
    if (!r) return { result: null, keys: [] };
    remember(r.data && r.data.notes);
    return { result: r, keys: keysOf(r.data && r.data.notes) };
  },
  async save(m) {
    for (const n of m.changed) notes.set(n.id, n);
    const list = [];
    for (const id of m.ids) {
      const n = notes.get(id);
      if (!n) return { needFull: true }; // a página manda todas de novo
      list.push(n);
    }
    // Notas que saíram da lista (excluídas ou mescladas) saem daqui também.
    if (notes.size !== list.length) { const keep = new Set(m.ids); for (const id of [...notes.keys()]) if (!keep.has(id)) notes.delete(id); }
    const snap = { ...m.rest, notes: list };
    const stamp = await storage.saveSnapshot(snap);
    return { stamp, lastWrite: storage.lastWrite };
  },
  flushCache: () => (storage.cache ? storage.cache.flush().then(() => true) : false),
  backup: () => storage.backup(),
  loadBackup: () => storage.loadBackup(),
  markCorrupt: () => storage.markCorrupt(),
};

// Uma operação de cada vez, na ordem em que chegaram.
let queue = Promise.resolve();
self.onmessage = (ev) => {
  const m = ev.data;
  queue = queue.then(async () => {
    const t = performance.now();
    try {
      const value = await ops[m.op](m);
      self.postMessage({ id: m.id, ok: true, value, ms: performance.now() - t });
    } catch (e) {
      self.postMessage({ id: m.id, ok: false, error: String((e && e.message) || e), code: e && e.code });
    }
  });
};
