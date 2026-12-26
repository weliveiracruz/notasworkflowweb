// Notas Workflow Web - lado da página do armazenamento em .md: a mesma interface do
// VaultStorage (stat, load, saveSnapshot, backup, loadBackup, markCorrupt), com o trabalho
// feito num Web Worker. Sem Worker (ou se ele falhar ao começar), faz tudo na própria página.

import { VaultSet } from './vault-storage.js';
import { FileCache } from './file-cache.js';

// Juntados na mesclagem sem mudar a data da nota: também contam.
const small = (list) => (list && list.length ? JSON.stringify(list) : '');

/** O que identifica a versão de uma nota: se nada disto mudou, o Worker já tem a nota. */
export function noteKey(n) {
  return `${n.updatedAt}|${n.laneId}|${n.notebookId || ''}|${n.folderId || ''}|${n.title}|${(n.content || '').length}|${(n.tags || []).join(',')}|${n.completedAt || ''}|${n.updatedBy || ''}|${small(n.tasks)}|${small(n.attachments)}|${small(n.comments)}|${n.prio || ''}|${n.extras ? small([n.extras]) : ''}`;
}

/**
 * Diferença entre o que a página tem (prev: id -> nota, como estava no disco) e a pasta lida
 * agora (r, de load()): só as notas novas ou mudadas, os ids que sumiram, a ordem e o resto
 * (pastas, cadernos, pessoas, anotações, Lixeira, marcas), que são listas pequenas.
 */
export function diffLoad(prev, r) {
  const d = r.data;
  const changed = [];
  const keys = [];
  const order = [];
  const seen = new Set();
  for (const n of Array.isArray(d.notes) ? d.notes : []) {
    if (!n || typeof n !== 'object' || !n.id) continue;
    order.push(n.id);
    seen.add(n.id);
    const k = noteKey(n);
    const old = prev.get(n.id);
    if (!old || noteKey(old) !== k) { changed.push(n); keys.push([n.id, k]); }
  }
  const removed = [];
  for (const id of prev.keys()) if (!seen.has(id)) removed.push(id);
  const { notes, ...rest } = d;
  void notes;
  return { changed, keys, removed, order, count: order.length, rest, stamp: r.stamp, vanished: r.vanished || [] };
}

export class VaultWorkerClient {
  /**
   * opts: {kind: 'fs'|'server', label, dir (fs), token (server), origin (server), code (texto do Worker)}
   */
  constructor(opts) {
    this.kind = opts.kind;
    this.label = opts.label;
    this.vault = true;
    this.opts = opts;
    this.local = null;
    this.seq = 0;
    this.waiting = new Map();
    this.known = new Map(); // id -> noteKey do que o Worker tem
    this.seen = new WeakSet(); // objetos de nota já conferidos (a store troca o objeto ao mudar)
    this.lastWorkerMs = 0;
    this.ready = this.start();
  }

  async start() {
    try {
      if (!this.opts.code || typeof Worker === 'undefined') throw new Error('sem worker');
      const url = URL.createObjectURL(new Blob([this.opts.code], { type: 'text/javascript' }));
      this.worker = new Worker(url);
      this.worker.onmessage = (e) => this.onMessage(e.data);
      this.worker.onerror = (e) => { e.preventDefault(); this.fail(new Error('worker')); };
      const { kind, label, dir, token } = this.opts;
      const origin = this.opts.origin || (typeof location !== 'undefined' ? location.origin : '');
      await this.send({ op: 'init', kind, label, dir, token, origin, cache: this.opts.cache !== false });
      this.inWorker = true;
    } catch {
      await this.useLocal();
    }
  }

  /** Sem Worker: o mesmo armazenamento, na página. */
  async useLocal() {
    if (this.worker) { try { this.worker.terminate(); } catch { /* já parado */ } }
    this.worker = null;
    this.inWorker = false;
    this.local = this.kind === 'fs' ? VaultSet.fs(this.opts.dir, this.label) : VaultSet.server(this.opts.token, this.opts.origin || '', this.label);
    this.localDisk = new Map(); // id -> nota como está no disco (para conferir a pasta)
    if (this.opts.cache !== false) await this.local.attachCache(FileCache);
  }

  fail(err) {
    for (const [, w] of this.waiting) w.reject(err);
    this.waiting.clear();
  }

  onMessage(m) {
    const w = this.waiting.get(m.id);
    if (!w) return;
    this.waiting.delete(m.id);
    this.lastWorkerMs = m.ms || 0;
    if (m.ok) w.resolve(m.value);
    else w.reject(Object.assign(new Error(m.error), { code: m.code }));
  }

  send(msg) {
    this.seq += 1;
    const id = this.seq;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ ...msg, id });
    });
  }

  async call(op, msg = {}) {
    await this.ready;
    if (this.local) return this.local[op](msg.snap);
    return this.send({ op, ...msg });
  }

  get lastWrite() {
    return this.local ? this.local.lastWrite : this.workerLastWrite;
  }

  stat() {
    return this.call('stat');
  }

  /** Abre pelo cache do navegador, sem ler a pasta. null se não houver cache desta pasta. */
  async loadCached() {
    await this.ready;
    if (this.local) {
      const r = await this.local.loadCached();
      if (r) this.localDisk = new Map(r.data.notes.map((n) => [n.id, n]));
      return r;
    }
    const { result, keys } = await this.send({ op: 'loadCached' });
    if (!result) return null;
    this.known = new Map(keys);
    this.seen = new WeakSet();
    return result;
  }

  /** Confere a pasta depois de abrir pelo cache: devolve só as diferenças (diffLoad). */
  async refresh() {
    await this.ready;
    let res;
    if (this.local) {
      const r = await this.local.load();
      if (!r) return { gone: true };
      res = diffLoad(this.localDisk, r);
      this.localDisk = new Map(r.data.notes.map((n) => [n.id, n]));
    } else {
      res = await this.send({ op: 'refresh' });
      if (res.gone) return res;
    }
    // O Worker agora tem a versão do disco destas notas.
    for (const [id, k] of res.keys) this.known.set(id, k);
    for (const id of res.removed) this.known.delete(id);
    return res;
  }

  async load() {
    await this.ready;
    if (this.local) {
      const r = await this.local.load();
      if (r) this.localDisk = new Map(r.data.notes.map((n) => [n.id, n]));
      return r;
    }
    const { result, keys } = await this.send({ op: 'load' });
    this.known = new Map(keys);
    this.seen = new WeakSet();
    return result;
  }

  /** Grava: manda ao Worker só as notas que mudaram desde a última vez e a ordem de todas. */
  async saveSnapshot(snap) {
    await this.ready;
    if (this.local) return this.local.saveSnapshot(snap);
    const changed = [];
    const checked = [];
    const ids = new Array(snap.notes.length);
    for (let i = 0; i < snap.notes.length; i += 1) {
      const n = snap.notes[i];
      ids[i] = n.id;
      if (this.seen.has(n)) continue;
      const k = noteKey(n);
      if (this.known.get(n.id) !== k) changed.push(n);
      checked.push([n, k]);
    }
    const { notes, ...rest } = snap;
    void notes;
    let r = await this.send({ op: 'save', changed, ids, rest });
    if (r.needFull) r = await this.send({ op: 'save', changed: snap.notes, ids, rest });
    // Só depois de gravado: se falhar, as mesmas notas vão de novo na próxima tentativa.
    for (const [n, k] of checked) { this.seen.add(n); this.known.set(n.id, k); }
    if (this.known.size > ids.length) { const keep = new Set(ids); for (const id of [...this.known.keys()]) if (!keep.has(id)) this.known.delete(id); }
    this.workerLastWrite = r.lastWrite;
    return r.stamp;
  }

  /** Espera o cache do navegador terminar de gravar (testes e fechar a aba). */
  async flushCache() {
    await this.ready;
    if (this.local) return this.local.cache ? this.local.cache.flush().then(() => true) : false;
    return this.send({ op: 'flushCache' });
  }

  backup() {
    return this.ready.then(() => (this.local ? this.local.backup() : this.send({ op: 'backup' })));
  }

  loadBackup() {
    return this.ready.then(() => (this.local ? this.local.loadBackup() : this.send({ op: 'loadBackup' })));
  }

  markCorrupt() {
    return this.ready.then(() => (this.local ? this.local.markCorrupt() : this.send({ op: 'markCorrupt' })));
  }
}
