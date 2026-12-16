// Notas Workflow Web - lado da página do armazenamento em .md: a mesma interface do
// VaultStorage (stat, load, saveSnapshot, backup, loadBackup, markCorrupt), com o trabalho
// feito num Web Worker. Sem Worker (ou se ele falhar ao começar), faz tudo na própria página.

import { VaultStorage, FsVaultBackend, ServerVaultBackend } from './vault-storage.js';

/** O que identifica a versão de uma nota: se nada disto mudou, o Worker já tem a nota. */
export function noteKey(n) {
  return `${n.updatedAt}|${n.laneId}|${n.notebookId || ''}|${n.folderId || ''}|${n.title}|${(n.content || '').length}|${(n.tags || []).join(',')}|${n.completedAt || ''}|${n.updatedBy || ''}`;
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
      await this.send({ op: 'init', kind, label, dir, token, origin });
      this.inWorker = true;
    } catch {
      this.useLocal();
    }
  }

  /** Sem Worker: o mesmo armazenamento, na página. */
  useLocal() {
    if (this.worker) { try { this.worker.terminate(); } catch { /* já parado */ } }
    this.worker = null;
    this.inWorker = false;
    const backend = this.kind === 'fs' ? new FsVaultBackend(this.opts.dir) : new ServerVaultBackend(this.opts.token, this.opts.origin || '');
    this.local = new VaultStorage(backend, { kind: this.kind, label: this.label });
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

  async load() {
    await this.ready;
    if (this.local) return this.local.load();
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
