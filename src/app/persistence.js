// Notas Workflow Web - salvamento automático e sincronização com o arquivo.
// Um relógio fixo grava a cada N segundos (padrão 5) se houver mudança; nunca toca no DOM
// do editor. Antes de gravar, confere se o arquivo mudou em outro computador e mescla.

import { sanitizeData, parseIso } from '../core/model.js';
import { merge, applyPartial, applyRefresh } from '../core/merge.js';
import { dataVersions, DATA_VERSION } from '../core/unknown.js';
import { idbGet, idbSet, idbPutNow } from '../storage/adapters.js';

const BACKUP_EVERY = 10 * 60 * 1000;
const POLL_EVERY = 15 * 1000;

/** As outras listas (pessoas, anotações, projetos, modelos…), só as que têm algo. Quem monta o
 *  snap decide o que entra: exportar dados não manda pessoas nem projetos. */
const BASE = new Set(['folders', 'notebooks', 'notes', 'deleted', 'trash']);
const extraLists = (snap) => Object.keys(snap).filter((k) => !BASE.has(k) && Array.isArray(snap[k]) && snap[k].length);
const extrasPart = (snap) => extraLists(snap).map((k) => `,${JSON.stringify(k)}:${JSON.stringify(snap[k])}`).join('') + (snap.unknown && Object.keys(snap.unknown).length ? `,"unknown":${JSON.stringify(snap.unknown)}` : '');

/** Serializa as notas reaproveitando o texto das que não mudaram (rápido com 100 mil). */
export class Serializer {
  constructor() {
    this.cache = new WeakMap();
    this.byteCache = new WeakMap();
    this.encoder = new TextEncoder();
  }

  item(x) {
    let s = this.cache.get(x);
    if (s === undefined) {
      s = JSON.stringify(x);
      this.cache.set(x, s);
    }
    return s;
  }

  list(arr) {
    const parts = new Array(arr.length);
    for (let i = 0; i < arr.length; i += 1) parts[i] = this.item(arr[i]);
    return `[${parts.join(',')}]`;
  }

  /** Bytes de cada nota (UTF-8), guardados para montar o arquivo sem texto gigante na tela. */
  bytes(x) {
    let b = this.byteCache.get(x);
    if (b === undefined) {
      b = this.encoder.encode(this.item(x));
      this.byteCache.set(x, b);
    }
    return b;
  }

  /** O arquivo como Blob: o navegador copia os pedaços sem montar um texto de 60 MB. */
  blob(snap) {
    const parts = [`{"format":${JSON.stringify(snap.format)},"version":${snap.version},"app":${JSON.stringify(snap.app)},`
      + `"savedAt":${JSON.stringify(snap.savedAt)},"orderedAt":${JSON.stringify(snap.orderedAt || {})},`
      + `"folders":${this.list(snap.folders)},"notebooks":${this.list(snap.notebooks)},"notes":\n[`];
    const notes = snap.notes;
    for (let i = 0; i < notes.length; i += 1) {
      if (i) parts.push(',');
      parts.push(this.bytes(notes[i]));
    }
    parts.push(`],"deleted":${JSON.stringify(snap.deleted)},"trash":${JSON.stringify(snap.trash)}${extrasPart(snap)}}`);
    return new Blob(parts, { type: 'application/json' });
  }

  /** Igual a blob(), mas em blocos de 1.000 notas reaproveitados entre gravações e montados
   * aos poucos, cedendo a vez à tela (nenhuma tarefa longa, mesmo com 100 mil notas). */
  async blobAsync(snap) {
    const SIZE = 1000;
    const notes = snap.notes;
    const count = Math.ceil(notes.length / SIZE);
    if (!this.chunks) this.chunks = [];
    this.chunks.length = count;
    let sliceStart = performance.now();
    const yieldIfNeeded = async () => {
      if (performance.now() - sliceStart > 8) {
        await new Promise((r) => setTimeout(r, 0));
        sliceStart = performance.now();
      }
    };
    for (let k = 0; k < count; k += 1) {
      const from = k * SIZE;
      const to = Math.min(notes.length, from + SIZE);
      const c = this.chunks[k];
      let valid = c && c.from === from && c.items.length === to - from;
      if (valid) for (let i = from; i < to; i += 1) if (c.items[i - from] !== notes[i]) { valid = false; break; }
      if (valid) continue;
      const parts = [];
      const items = notes.slice(from, to);
      for (let i = 0; i < items.length; i += 1) {
        if (i || k) parts.push(',');
        parts.push(this.bytes(items[i]));
        if ((i & 63) === 0) await yieldIfNeeded();
      }
      this.chunks[k] = { from, items, blob: new Blob(parts) };
      await yieldIfNeeded();
    }
    const head = `{"format":${JSON.stringify(snap.format)},"version":${snap.version},"app":${JSON.stringify(snap.app)},`
      + `"savedAt":${JSON.stringify(snap.savedAt)},"orderedAt":${JSON.stringify(snap.orderedAt || {})},`
      + `"folders":${this.list(snap.folders)},"notebooks":${this.list(snap.notebooks)},"notes":\n[`;
    const tail = `],"deleted":${JSON.stringify(snap.deleted)},"trash":${JSON.stringify(snap.trash)}${extrasPart(snap)}}`;
    return new Blob([head, ...this.chunks.map((c) => c.blob), tail], { type: 'application/json' });
  }

  serialize(snap) {
    return `{"format":${JSON.stringify(snap.format)},"version":${snap.version},"app":${JSON.stringify(snap.app)},`
      + `"savedAt":${JSON.stringify(snap.savedAt)},"orderedAt":${JSON.stringify(snap.orderedAt || {})},`
      + `"folders":${this.list(snap.folders)},"notebooks":${this.list(snap.notebooks)},`
      + `"notes":\n${this.list(snap.notes)},"deleted":${JSON.stringify(snap.deleted)},"trash":${JSON.stringify(snap.trash)}${extrasPart(snap)}}`;
  }
}

export class Persistence {
  /**
   * store: NotesStore. storage: adaptador. hooks: {onStatus(state), onExternal(info),
   * onConflict(list), onError(err), isEditing(id) -> bool}.
   */
  constructor(store, storage, hooks = {}, { intervalMs = 5000, now = () => Date.now() } = {}) {
    this.store = store;
    this.storage = storage;
    this.hooks = hooks;
    this.intervalMs = intervalMs;
    this.now = now;
    this.serializer = new Serializer();
    this.dirty = false;
    this.saving = null;
    this.lastStamp = null;
    this.base = new Map();
    this.lastSavedAt = null;
    this.lastBackup = 0;
    this.failures = 0;
    this.state = 'saved';
    this.timer = null;
    this.pollTimer = null;
    this.journal = new Set();
    this.unsub = store.on((change) => this.markDirty(change));
  }

  /** A pasta tem dados de uma versão mais nova? readOnly: num formato que esta não sabe gravar. */
  checkVersions() {
    const v = dataVersions(this.store.data);
    const newer = v.version > DATA_VERSION || v.minimum > DATA_VERSION;
    if (v.minimum > DATA_VERSION) this.readOnly = true;
    if (newer && (!this.toldNewer || (this.readOnly && !this.toldLocked)) && this.hooks.onNewer) {
      this.toldNewer = true;
      this.toldLocked = Boolean(this.readOnly);
      this.hooks.onNewer({ readOnly: Boolean(this.readOnly) });
    }
    return newer;
  }

  setStatus(state, extra = {}) {
    this.state = state;
    if (this.hooks.onStatus) this.hooks.onStatus({ state, lastSavedAt: this.lastSavedAt, ...extra });
  }

  markDirty(change) {
    if (change && change.fromFile) return;
    if (this.readOnly) return;
    this.dirty = true;
    if (change && change.ids) for (const id of change.ids) this.journal.add(id);
    if (this.state !== 'error') this.setStatus('dirty');
    // Cópia de emergência no navegador, sem esperar o relógio (queda do navegador).
    clearTimeout(this.cacheTimer);
    // Sem arquivo (só o navegador), gravar no IndexedDB é barato: grava logo.
    this.cacheTimer = setTimeout(() => (this.storage.kind === 'local' ? this.save() : this.cacheLocal()), 400);
  }

  /** A aba está fechando: guarda no navegador já, sem esperar nada. */
  emergencyCache() {
    if (this.hooks.beforeSave) this.hooks.beforeSave();
    if (this.readOnly || (!this.dirty && !this.saving)) return;
    if (this.storage.kind === 'local') {
      const text = this.serializer.serialize(this.store.snapshot());
      idbPutNow([['localData', text], ['localStamp', { exists: true, mtime: Date.now(), size: text.length }]]);
    } else {
      idbPutNow([['pendingCache', { text: JSON.stringify(this.journalEntry()), at: this.now(), storage: this.storage.kind }]]);
    }
  }

  /** Diário do que ainda não está no arquivo: só as notas alteradas, os lugares e as marcas
   * de exclusão (pequeno, mesmo com 100 mil notas). */
  journalEntry() {
    const notes = [];
    for (const id of this.journal) { const n = this.store.getNote(id); if (n) notes.push(n); }
    const d = this.store.data;
    return {
      format: 'notas-workflow', version: 1, savedAt: new Date(this.now()).toISOString(),
      folders: d.folders, notebooks: d.notebooks, notes,
      // As outras listas inteiras: são pequenas, e a mesclagem fica com a versão mais nova de cada item.
      ...Object.fromEntries(extraLists(d).map((k) => [k, d[k]])),
      deleted: d.deleted, trash: [], orderedAt: {}, journal: true,
    };
  }

  async cacheLocal() {
    if (this.storage.kind === 'local') return;
    await idbSet('pendingCache', { text: JSON.stringify(this.journalEntry()), at: this.now(), storage: this.storage.kind });
  }

  /** Primeira leitura: arquivo + cópia do navegador ainda não gravada, se houver. Com os .md,
   * abre pelo cache do navegador quando houver (na hora) e confere a pasta depois (refresh). */
  async open({ useCache = true } = {}) {
    let loaded = null;
    let notice = null;
    this.fromCache = false;
    const tOpen = performance.now();
    this.openTiming = {};
    if (useCache && typeof this.storage.loadCached === 'function') {
      try { loaded = await this.storage.loadCached(); } catch { loaded = null; }
      if (loaded) { this.fromCache = true; this.openTiming = { ...(loaded.timing || {}), loadedMs: performance.now() - tOpen }; }
    }
    try {
      if (!loaded) loaded = await this.storage.load();
    } catch (e) {
      if (e.code !== 'too-big') throw e;
      // Grande demais: o arquivo é guardado com outro nome (nunca apagado) e a cópia é usada.
      const name = await this.storage.markCorrupt().catch(() => '');
      notice = { kind: 'too-big', name };
      const bak = await this.storage.loadBackup().catch(() => null);
      if (bak && bak.length < 200 * 1024 * 1024) {
        try { this.store.load(sanitizeData(JSON.parse(bak))); this.base = this.store.stamps(); } catch { /* cópia inválida */ }
      }
    }
    let data = null;
    let fileSavedAt = 0;
    if (loaded) {
      try {
        const raw = loaded.data || JSON.parse(loaded.text);
        data = sanitizeData(raw);
        this.lastStamp = loaded.stamp;
        // "Salvo em …" começa com a data gravada no arquivo, até a primeira gravação desta aba.
        fileSavedAt = parseIso(raw.savedAt) || 0;
        this.lastSavedAt = fileSavedAt || null;
      } catch {
        const name = await this.storage.markCorrupt();
        notice = { kind: 'corrupt', name };
        const bak = await this.storage.loadBackup();
        if (bak) {
          try { data = sanitizeData(JSON.parse(bak)); } catch { data = null; }
        }
      }
    }
    if (data) {
      this.store.load(data);
      this.base = this.store.stamps();
    }
    this.openTiming.storeMs = performance.now() - tOpen;
    // Recuperação: o navegador fechou antes de gravar?
    const pending = await idbGet('pendingCache');
    let recovered = false;
    if (pending && pending.text && pending.storage === this.storage.kind) {
      try {
        const raw = JSON.parse(pending.text);
        const cached = sanitizeData(raw);
        const savedAt = parseIso(raw.savedAt) || 0;
        if (savedAt > fileSavedAt) {
          // O diário só traz as notas alteradas: as outras continuam como estão no arquivo.
          const { data: merged } = merge(this.store.data, cached, { base: null, device: this.store.device, now: this.now() });
          this.store.load(merged);
          recovered = true;
          this.dirty = true;
          // Recuperadas valem como mudadas aqui (a conferência da pasta não passa por cima delas).
          for (const n of cached.notes) this.journal.add(n.id);
        }
      } catch { /* cópia inválida: ignora */ }
    }
    this.checkVersions();
    this.store.purgeTrash();
    if (!loaded && !notice) this.dirty = true; // primeiro uso: cria o arquivo
    if (loaded && loaded.migrated) this.dirty = true; // .json antigo: grava os arquivos .md
    this.orderedAtAtOpen = (this.store.data.orderedAt && this.store.data.orderedAt.notes) || '';
    return { notice, recovered, created: !loaded, migrated: Boolean(loaded && loaded.migrated), cached: this.fromCache };
  }

  /**
   * Abriu pelo cache: confere a pasta em segundo plano (lendo só os arquivos com data ou tamanho
   * diferentes) e aplica só as diferenças. Enquanto isso, nada é gravado nem mesclado.
   */
  refresh() {
    if (!this.fromCache || this.refreshing) return this.refreshing || Promise.resolve(false);
    this.fromCache = false;
    this.refreshing = (async () => {
      const t0 = performance.now();
      const res = await this.storage.refresh();
      if (!res || res.gone) return false;
      res.orderedAtNotes = (res.rest.orderedAt && res.rest.orderedAt.notes) || '';
      res.cachedOrderedAt = this.orderedAtAtOpen;
      const out = this.applyRefresh(res);
      this.lastRefreshMs = performance.now() - t0;
      return out;
    })().catch(() => false).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  applyRefresh(res) {
    const before = this.store.data.notes.length;
    const { conflicts, changed, touched } = applyRefresh(this.store.data, res, {
      edited: this.journal, device: this.store.device, now: this.now(),
    });
    this.lastStamp = res.stamp;
    if (changed) {
      this.store.reindex();
      this.store.version += 1;
    }
    // A base passa a ser a pasta: notas não mudadas aqui ficam iguais ao disco.
    for (const n of this.store.data.notes) if (!this.journal.has(n.id)) this.base.set(n.id, n.updatedAt);
    for (const a of this.store.data.annotations || []) this.base.set(a.id, a.updatedAt);
    this.checkVersions();
    // Algo a gravar: cópias de conflito, ou notas mudadas aqui, ou a contagem não bate com a pasta.
    if (conflicts.length || this.store.data.notes.length !== res.count) this.dirty = true;
    this.lastRefreshConflicts = conflicts.length;
    if (changed) {
      this.store.emit({ type: 'external', fromFile: true, ids: touched, lanes: [], conflicts, refresh: true, removedCount: Math.max(0, before - this.store.data.notes.length) });
      if (conflicts.length && this.hooks.onExternal) this.hooks.onExternal({ conflicts });
    }
    return changed;
  }

  /** Prepara o texto de cada nota aos poucos, para a primeira gravação não travar a tela. */
  warmUp() {
    if (this.storage.saveSnapshot) return;
    const notes = this.store.notes;
    let i = 0;
    const step = (deadline) => {
      const until = performance.now() + 8;
      while (i < notes.length && (deadline && deadline.timeRemaining ? deadline.timeRemaining() > 1 : performance.now() < until)) {
        this.serializer.bytes(notes[i]);
        i += 1;
      }
      if (i < notes.length) schedule();
    };
    const schedule = () => (typeof requestIdleCallback === 'function' ? requestIdleCallback(step, { timeout: 200 }) : setTimeout(step, 0));
    schedule();
  }

  start() {
    this.stop();
    this.timer = setInterval(() => { this.tick(); }, this.intervalMs);
    this.pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') this.checkExternal();
    }, POLL_EVERY);
  }

  stop() {
    clearInterval(this.timer);
    clearInterval(this.pollTimer);
    this.timer = null;
    this.pollTimer = null;
  }

  setInterval(ms) {
    this.intervalMs = ms;
    if (this.timer) this.start();
  }

  async tick() {
    if (this.hooks.beforeSave) this.hooks.beforeSave();
    if (this.dirty) await this.save();
  }

  /** Confere se o arquivo mudou fora daqui e, se mudou, mescla. */
  async checkExternal() {
    if (this.saving || this.refreshing || this.fromCache || this.storage.kind === 'local') return false;
    let s;
    try { s = await this.storage.stat(); } catch { return false; }
    if (!this.lastStamp || !s.exists) return false;
    if (s.mtime === this.lastStamp.mtime && s.size === this.lastStamp.size) return false;
    return this.mergeFromFile();
  }

  async mergeFromFile() {
    if (this.hooks.syncDiff && this.storage.kind !== 'local') {
      const t0 = performance.now();
      // Lista id -> data montada em partes, cedendo a vez à tela.
      const notes = this.store.data.notes;
      const parts = [];
      for (let i = 0; i < notes.length; i += 5000) {
        const end = Math.min(notes.length, i + 5000);
        let chunk = '';
        for (let k = i; k < end; k += 1) chunk += `${notes[k].id}\t${notes[k].updatedAt}\n`;
        parts.push(chunk);
        if (end < notes.length) await new Promise((r) => setTimeout(r, 0));
      }
      const stamps = parts.join('');
      this.lastSyncTiming = { stampsMs: performance.now() - t0 };
      const res = await this.hooks.syncDiff({
        stamps,
        localOrderedAt: (this.store.data.orderedAt && this.store.data.orderedAt.notes) || '',
      });
      if (res && res.ok) {
        const t1 = performance.now();
        const out = this.applyDiff(res);
        Object.assign(this.lastSyncTiming, res.timing || {}, { applyMs: performance.now() - t1, totalMs: performance.now() - t0 });
        return out;
      }
      if (res && res.unsupported === false) return false;
    }
    return this.mergeWhole();
  }

  /** Aplica só o que difere (veio do Worker). */
  applyDiff(res) {
    const localHasMore = this.dirty;
    const { conflicts, changedFromRemote, touched, touchedNotes, removed, reordered } = applyPartial(this.store.data, res.partial, {
      base: this.base, device: this.store.device, remoteDevice: res.remoteDevice, now: this.now(),
      order: res.order, orderedAtNotes: res.orderedAtNotes,
    });
    this.lastStamp = res.stamp;
    if (removed || reordered) {
      this.store.reindex();
    } else {
      // Só as notas tocadas: nada de refazer os mapas de 100 mil.
      for (const n of touchedNotes) this.store.noteById.set(n.id, n);
      this.store.notebookById = new Map(this.store.data.notebooks.map((x) => [x.id, x]));
      this.store.folderById = new Map(this.store.data.folders.map((x) => [x.id, x]));
    }
    this.checkVersions();
    for (const n of res.partial.notes) this.base.set(n.id, n.updatedAt);
    if (changedFromRemote || conflicts.length) this.store.version += 1;
    this.dirty = localHasMore || conflicts.length > 0 || this.store.data.notes.length !== res.remoteCount;
    if (changedFromRemote || conflicts.length) {
      // Só as notas que mudaram vão para o índice de busca (nada de reconstruir 100 mil).
      this.store.emit({ type: 'external', fromFile: true, ids: touched, lanes: [], conflicts });
      if (this.hooks.onExternal) this.hooks.onExternal({ conflicts });
    }
    return true;
  }

  async mergeWhole() {
    const loaded = await this.storage.load();
    if (!loaded) return false;
    let remote;
    let remoteDevice = '';
    try {
      const raw = loaded.data || JSON.parse(loaded.text);
      remote = sanitizeData(raw);
      remoteDevice = raw.app && raw.app.device ? String(raw.app.device).slice(0, 100) : '';
    } catch {
      return false; // arquivo no meio de uma sincronização: tenta de novo depois
    }
    const { data, conflicts, changedFromRemote } = merge(this.store.data, remote, {
      base: this.base, device: this.store.device, remoteDevice, now: this.now(),
    });
    this.lastStamp = loaded.stamp;
    const localHasMore = this.dirty;
    this.store.load(data);
    this.checkVersions();
    this.base = this.store.stamps();
    // Depois de mesclar, o arquivo precisa receber o que só existia aqui.
    this.dirty = localHasMore || conflicts.length > 0 || data.notes.length !== remote.notes.length;
    if (changedFromRemote || conflicts.length) {
      this.store.emit({ type: 'external', fromFile: true, ids: [], lanes: [], conflicts });
      if (this.hooks.onExternal) this.hooks.onExternal({ conflicts });
    }
    return true;
  }

  /** Grava agora (Ctrl+S, sair da nota, fechar a aba). */
  async save({ force = false } = {}) {
    if (this.hooks.beforeSave) this.hooks.beforeSave();
    // Abriu pelo cache: grava só depois de conferir a pasta (para não gravar por cima de
    // mudanças feitas por fora enquanto a ferramenta estava fechada).
    if (this.fromCache) this.refresh();
    if (this.refreshing) await this.refreshing;
    if (this.readOnly) { this.dirty = false; return true; }
    if (this.saving) {
      await this.saving;
      if (!this.dirty && !force) return true;
    }
    this.saving = this.doSave();
    try {
      return await this.saving;
    } finally {
      this.saving = null;
    }
  }

  async doSave() {
    try {
      if (this.storage.kind !== 'local' && this.lastStamp) {
        const s = await this.storage.stat();
        if (s.exists && (s.mtime !== this.lastStamp.mtime || s.size !== this.lastStamp.size)) {
          await this.mergeFromFile();
          // Uma versão mais nova acabou de mudar o formato da pasta: nada mais é gravado daqui.
          if (this.readOnly) { this.dirty = false; this.setStatus('saved'); return true; }
        }
      }
      if (this.now() - this.lastBackup > BACKUP_EVERY) {
        await this.storage.backup().catch(() => {});
        this.lastBackup = this.now();
      }
      const snap = this.store.snapshot();
      snap.app = { ...snap.app, device: this.store.device };
      // O que mudar enquanto o arquivo é montado fica para a próxima gravação.
      this.dirty = false;
      const journalAtSave = new Set(this.journal);
      const versionAtSave = this.store.version;
      if (this.storage.saveSnapshot) {
        // Notas em arquivos .md: só os arquivos que mudaram são gravados.
        this.lastStamp = await this.storage.saveSnapshot(snap);
      } else {
        const body = this.storage.kind === 'local' ? this.serializer.serialize(snap) : await this.serializer.blobAsync(snap);
        this.lastStamp = await this.storage.save(body);
      }
      for (const id of journalAtSave) {
        const n = this.store.getNote(id);
        if (n) this.base.set(id, n.updatedAt); else this.base.delete(id);
      }
      this.lastSavedAt = this.now();
      if (this.store.version !== versionAtSave) this.dirty = true;
      for (const id of journalAtSave) this.journal.delete(id);
      const recovered = this.state === 'error';
      this.failures = 0;
      this.setStatus(this.dirty ? 'dirty' : 'saved', { recovered });
      if (!this.dirty) idbSet('pendingCache', null);
      return true;
    } catch (err) {
      this.dirty = true;
      this.failures += 1;
      this.setStatus('error', { error: err, first: this.failures === 1 });
      return false;
    }
  }
}
