// Notas Workflow Web - onde o .json é lido e gravado (decisão D-01).
//  fs:     File System Access API (Chrome, Edge): a pasta da ferramenta escolhida uma vez.
//  server: servidor local (servidor.mjs), qualquer navegador.
//  local:  só o IndexedDB do navegador (emergência), com exportar e importar.
// Interface comum: load() -> {text, stamp}|null, stat() -> stamp, save(text) -> stamp,
// backup(), loadBackup() -> text|null, markCorrupt() -> nome.

export const DATA_FILE = 'notas-workflow-web.json';
export const BACKUP_FILE = `${DATA_FILE}.bak`;

// ---- IndexedDB (lembrar a pasta e guardar a cópia de segurança do navegador) ------------

const DB_NAME = 'notas-workflow-web';
const STORE = 'kv';

let dbPromise = null;
let dbInstance = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => { dbInstance = req.result; resolve(req.result); };
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

/** Começa a gravação na hora (sem esperar), para quando a aba está fechando. */
export function idbPutNow(entries) {
  if (!dbInstance) return false;
  try {
    const tx = dbInstance.transaction(STORE, 'readwrite');
    const os = tx.objectStore(STORE);
    for (const [k, v] of entries) os.put(v, k);
    if (typeof tx.commit === 'function') tx.commit();
    return true;
  } catch {
    return false;
  }
}

export async function idbGet(key) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const r = tx.objectStore(STORE).get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } catch {
    return undefined;
  }
}

export async function idbSet(key, value) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function idbDelete(key) {
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch { /* sem IndexedDB */ }
}

function stampName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// ---- modo A: pasta escolhida no navegador -----------------------------------------------

export class FsAccessStorage {
  constructor(dir) {
    this.kind = 'fs';
    this.dir = dir;
    this.label = dir.name;
  }

  static supported() {
    return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
  }

  static async remembered() {
    if (!FsAccessStorage.supported()) return null;
    const dir = await idbGet('dirHandle');
    return dir || null;
  }

  static async permission(dir, request = false) {
    const opts = { mode: 'readwrite' };
    let state = await dir.queryPermission(opts);
    if (state !== 'granted' && request) state = await dir.requestPermission(opts);
    return state;
  }

  static async pick() {
    const dir = await window.showDirectoryPicker({ id: 'notas-workflow-web', mode: 'readwrite' });
    await idbSet('dirHandle', dir);
    return dir;
  }

  async file(name, create = false) {
    try {
      return await this.dir.getFileHandle(name, { create });
    } catch {
      return null;
    }
  }

  async stat() {
    const h = await this.file(DATA_FILE);
    if (!h) return { exists: false, mtime: 0, size: 0 };
    const f = await h.getFile();
    return { exists: true, mtime: f.lastModified, size: f.size };
  }

  async load() {
    const h = await this.file(DATA_FILE);
    if (!h) return null;
    const f = await h.getFile();
    if (f.size > 200 * 1024 * 1024) throw Object.assign(new Error('grande'), { code: 'too-big' });
    return { text: await f.text(), stamp: { exists: true, mtime: f.lastModified, size: f.size } };
  }

  async writeText(name, data) {
    const h = await this.file(name, true);
    const w = await h.createWritable();
    await w.write(data); // texto ou Blob
    await w.close(); // o arquivo só é trocado aqui: gravação atômica
  }

  async save(text) {
    await this.writeText(DATA_FILE, text);
    return this.stat();
  }

  async backup() {
    const cur = await this.load().catch(() => null);
    if (cur) await this.writeText(BACKUP_FILE, cur.text);
  }

  async loadBackup() {
    const h = await this.file(BACKUP_FILE);
    if (!h) return null;
    return (await h.getFile()).text();
  }

  async markCorrupt() {
    const name = `notas-workflow-web.corrupt-${stampName()}.json`;
    const h = await this.file(DATA_FILE);
    if (!h) return name;
    if (typeof h.move === 'function') {
      try { await h.move(name); return name; } catch { /* copia abaixo */ }
    }
    // Copia em partes, sem ler o arquivo inteiro na memória.
    const src = await h.getFile();
    const dst = await (await this.file(name, true)).createWritable();
    await src.stream().pipeTo(dst);
    return name;
  }
}

// ---- modo B: servidor local -------------------------------------------------------------

export class ServerStorage {
  constructor(token) {
    this.kind = 'server';
    this.token = token;
    this.label = 'servidor local';
  }

  static token() {
    if (typeof document === 'undefined' || !/^https?:$/.test(location.protocol)) return '';
    const meta = document.querySelector('meta[name="nww-token"]');
    return meta ? meta.content : '';
  }

  async req(path, opts = {}) {
    return fetch(path, { ...opts, headers: { 'X-NWW-Token': this.token, ...(opts.headers || {}) }, cache: 'no-store' });
  }

  async stat() {
    const r = await this.req('/api/stat');
    if (!r.ok) throw new Error(`stat ${r.status}`);
    return r.json();
  }

  async load() {
    const r = await this.req('/api/dados');
    if (r.status === 404) return null;
    if (r.status === 413) throw Object.assign(new Error('grande'), { code: 'too-big' });
    if (!r.ok) throw new Error(`load ${r.status}`);
    return { text: await r.text(), stamp: { exists: true, mtime: Number(r.headers.get('X-Mtime')), size: Number(r.headers.get('X-Size')) } };
  }

  async save(text) {
    const r = await this.req('/api/dados', { method: 'PUT', body: text, headers: { 'Content-Type': 'application/json' } });
    if (!r.ok) throw new Error(`save ${r.status}`);
    return r.json();
  }

  async backup() {
    await this.req('/api/backup', { method: 'POST' });
  }

  async loadBackup() {
    const r = await this.req('/api/backup');
    return r.ok ? r.text() : null;
  }

  async markCorrupt() {
    const r = await this.req('/api/corrompido', { method: 'POST' });
    return r.ok ? (await r.json()).name : '';
  }
}

// ---- modo C: só o navegador -------------------------------------------------------------

export class LocalStorageOnly {
  constructor() {
    this.kind = 'local';
    this.label = 'este navegador';
  }

  async stat() {
    const s = await idbGet('localStamp');
    return s || { exists: false, mtime: 0, size: 0 };
  }

  async load() {
    const text = await idbGet('localData');
    if (typeof text !== 'string') return null;
    return { text, stamp: await this.stat() };
  }

  async save(text) {
    const stamp = { exists: true, mtime: Date.now(), size: text.length };
    const ok = (await idbSet('localData', text)) && (await idbSet('localStamp', stamp));
    if (!ok) throw new Error('idb');
    return stamp;
  }

  async backup() {
    const cur = await idbGet('localData');
    if (typeof cur === 'string') await idbSet('localBackup', cur);
  }

  async loadBackup() {
    const t = await idbGet('localBackup');
    return typeof t === 'string' ? t : null;
  }

  async markCorrupt() {
    const cur = await idbGet('localData');
    const name = `corrupt-${stampName()}`;
    if (typeof cur === 'string') await idbSet(name, cur);
    return name;
  }
}

/** Baixa um arquivo (exportar). */
export function downloadText(name, text, type = 'application/json') {
  downloadBlob(name, new Blob([text], { type }));
}

export function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
