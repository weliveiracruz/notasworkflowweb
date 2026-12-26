// Notas Workflow Web - fala com os Workers da busca. O índice é dividido em partes (uma por
// Worker, pelo id da nota) montadas em paralelo; a busca pergunta a todas e junta os melhores.
// Sem Worker, busca na própria página.

import { SearchIndex } from '../core/search.js';

function slim(n) {
  const s = { id: n.id, title: n.title, content: n.content, updatedAt: n.updatedAt, laneId: n.laneId, notebookId: n.notebookId, folderId: n.folderId };
  if (n.tasks && n.tasks.length) s.tasks = n.tasks; // o texto das tarefas entra na busca
  if (n.comments && n.comments.length) s.comments = n.comments.map((c) => ({ content: c.content })); // e o dos comentários
  return s;
}

function shardOf(id, n) {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h) % n;
}

function better(a, b) {
  return b.score - a.score || b.titleHits - a.titleHits || (b.updated || 0) - (a.updated || 0);
}

export class SearchClient {
  constructor(store, workerCode) {
    this.store = store;
    this.seq = 0;
    this.waiting = new Map();
    this.ready = false;
    this.local = null;
    this.workers = [];
    try {
      if (!workerCode || typeof Worker === 'undefined') throw new Error('sem worker');
      const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
      const n = store.notes.length > 20000 && cores >= 6 ? 2 : 1;
      const url = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
      for (let k = 0; k < n; k += 1) {
        const w = new Worker(url);
        w.onmessage = (e) => this.onMessage(k, e.data);
        w.onerror = () => this.fallback();
        this.workers.push(w);
      }
    } catch {
      this.fallback();
    }
    store.on((c) => this.onChange(c));
    this.rebuild();
  }

  get worker() {
    return this.workers.length ? this.workers[0] : null;
  }

  fallback() {
    for (const w of this.workers) { try { w.terminate(); } catch { /* já parado */ } }
    this.workers = [];
    this.local = new SearchIndex();
    this.local.build(this.store.notes);
    this.ready = true;
    for (const [, w] of this.waiting) w.resolve(this.runLocal(w.msg));
    this.waiting.clear();
  }

  rebuild() {
    this.ready = false;
    if (!this.workers.length) { this.local.build(this.store.notes); this.ready = true; return; }
    const n = this.workers.length;
    const parts = Array.from({ length: n }, () => []);
    for (const note of this.store.notes) parts[n === 1 ? 0 : shardOf(note.id, n)].push(slim(note));
    this.built = new Set();
    this.buildMs = 0;
    this.workers.forEach((w, k) => w.postMessage({ type: 'build', notes: parts[k] }));
  }

  onChange(c) {
    if (!c) return;
    if (c.type === 'loaded' || !c.ids) { this.rebuild(); return; }
    const n = this.workers.length;
    const set = Array.from({ length: Math.max(n, 1) }, () => []);
    const removed = Array.from({ length: Math.max(n, 1) }, () => []);
    for (const id of c.ids) {
      const k = n > 1 ? shardOf(id, n) : 0;
      const note = this.store.getNote(id);
      if (note) set[k].push(slim(note)); else removed[k].push(id);
    }
    if (n) {
      this.workers.forEach((w, k) => {
        if (set[k].length) w.postMessage({ type: 'set', notes: set[k] });
        if (removed[k].length) w.postMessage({ type: 'remove', ids: removed[k] });
      });
    } else {
      set[0].forEach((x) => this.local.set(x));
      removed[0].forEach((id) => this.local.remove(id));
    }
  }

  onMessage(k, msg) {
    if (msg.type === 'built') {
      this.built.add(k);
      this.buildMs = Math.max(this.buildMs, msg.ms);
      if (this.built.size === this.workers.length) { this.ready = true; this.lastBuildMs = this.buildMs; }
      return;
    }
    if (msg.type !== 'result') return;
    const w = this.waiting.get(msg.id);
    if (!w) return;
    w.parts.push(msg);
    if (w.parts.length < this.workers.length) return;
    this.waiting.delete(msg.id);
    this.inFlight = null;
    if (this.queued) { const next = this.queued; this.queued = null; this.send(next); }
    const results = w.parts.flatMap((p) => p.results).sort(better).slice(0, w.msg.limit || 100);
    w.resolve({
      results, ms: Math.max(...w.parts.map((p) => p.ms)), stale: msg.id !== this.seq, partial: w.parts.some((p) => p.partial),
    });
  }

  send(msg) {
    this.inFlight = msg.id;
    for (const w of this.workers) w.postMessage(msg);
  }

  runLocal(msg) {
    const t = performance.now();
    const opts = { limit: msg.limit };
    if (msg.lanes) opts.lanes = new Set(msg.lanes);
    if (msg.places) opts.places = new Set(msg.places);
    const results = this.local.search(msg.q, opts);
    return { results, ms: performance.now() - t, stale: msg.id !== this.seq };
  }

  /** Busca; resultados de consultas antigas voltam com stale: true. Enquanto uma consulta
   * está nos Workers, só a última digitada espera a vez (as do meio são descartadas). */
  query(q, { lanes = null, places = null, limit = 100 } = {}) {
    this.seq += 1;
    const msg = { type: 'query', id: this.seq, q, lanes, places, limit };
    if (!this.workers.length) return Promise.resolve(this.runLocal(msg));
    return new Promise((resolve) => {
      this.waiting.set(msg.id, { resolve, msg, parts: [] });
      if (this.inFlight) {
        if (this.queued) {
          const old = this.waiting.get(this.queued.id);
          if (old) { this.waiting.delete(this.queued.id); old.resolve({ results: [], ms: 0, stale: true }); }
        }
        this.queued = msg;
      } else this.send(msg);
    });
  }
}
