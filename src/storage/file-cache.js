// Notas Workflow Web - cache dos arquivos .md no navegador (IndexedDB), para abrir rápido.
// Guarda o texto de cada arquivo com a data e o tamanho que ele tinha no disco (e o resultado
// de interpretá-lo), mais a lista da pasta. Ao abrir, a ferramenta monta as notas daqui na
// hora e depois confere a pasta, lendo só os arquivos com data ou tamanho diferentes. Cada
// gravação atualiza só os blocos dos arquivos gravados. Funciona no Worker e na página; sem
// IndexedDB, não faz nada.
//
// Os arquivos ficam em 256 blocos por pasta: o IndexedDB é lento com 100 mil registros
// pequenos (3,5 s para ler 50 mil) e rápido com poucos registros grandes.
//
// O cache é de uma pasta só: na pasta escolhida no navegador, confere com isSameEntry que é a
// mesma pasta; no servidor local, com a identificação da pasta que o servidor informa.

const DB = 'nww-cache-arquivos';
const BLOCKS = 'blocos';
const LISTS = 'listas';
const BUCKETS = 256;

/** Bloco fixo de cada caminho (o mesmo em todas as aberturas). */
export function bucketOf(path) {
  let h = 2166136261;
  for (let i = 0; i < path.length; i += 1) { h ^= path.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % BUCKETS;
}

function req(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

function done(tx) {
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
}

const entry = (v) => (v.p ? { mtime: v.mtime, size: v.size, text: v.text, p: v.p } : { mtime: v.mtime, size: v.size, text: v.text });

export class FileCache {
  /** scope: texto que identifica a pasta ('fs:NotasWorkflowWeb', 'server:<id>'). identity:
   * a pasta (FileSystemDirectoryHandle) ou o id informado pelo servidor. */
  constructor(scope, identity) {
    this.scope = scope;
    this.identity = identity;
    this.db = null;
    this.queue = Promise.resolve();
    this.broken = false;
  }

  async open() {
    if (this.db || this.broken) return this.db;
    if (typeof indexedDB === 'undefined') { this.broken = true; return null; }
    try {
      this.db = await new Promise((resolve, reject) => {
        const r = indexedDB.open(DB, 2);
        r.onupgradeneeded = () => {
          const db = r.result;
          for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name);
          db.createObjectStore(BLOCKS);
          db.createObjectStore(LISTS);
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.onblocked = () => reject(new Error('bloqueado'));
      });
    } catch {
      this.broken = true;
      this.db = null;
    }
    return this.db;
  }

  async sameFolder(saved) {
    if (this.identity && typeof this.identity === 'object' && typeof this.identity.isSameEntry === 'function') {
      try { return Boolean(saved && saved.isSameEntry && await this.identity.isSameEntry(saved)); } catch { return false; }
    }
    return saved === this.identity;
  }

  range(area) {
    return IDBKeyRange.bound([this.scope, area, 0], [this.scope, area, BUCKETS]);
  }

  /** {files: [{path, mtime, size}], dirs, texts: Map(caminho -> {mtime, size, text, p?})} ou null. */
  async load(area) {
    const db = await this.open();
    if (!db) return null;
    try {
      const tx = db.transaction([LISTS, BLOCKS], 'readonly');
      const listReq = req(tx.objectStore(LISTS).get([this.scope, area]));
      const blocksReq = req(tx.objectStore(BLOCKS).getAll(this.range(area)));
      const [list, blocks] = await Promise.all([listReq, blocksReq]);
      if (!list || !(await this.sameFolder(list.identity))) return null;
      const texts = new Map();
      for (const b of blocks) for (const p of Object.keys(b)) texts.set(p, b[p]);
      // Lista e textos precisam concordar: um arquivo da lista sem texto invalida o cache.
      for (const f of list.files) {
        const t = texts.get(f.path);
        if (!t || t.mtime !== f.mtime || t.size !== f.size) return null;
      }
      return { files: list.files, dirs: list.dirs, texts };
    } catch {
      return null;
    }
  }

  /** Atualiza o cache: put [[caminho, {mtime, size, text, p?}]], del [caminhos], a lista atual. */
  update(area, { put = [], del = [], files, dirs }) {
    this.queue = this.queue.then(async () => {
      const db = await this.open();
      if (!db) return;
      try {
        // Só os blocos com arquivos mudados são lidos e regravados.
        const touched = new Map(); // bloco -> [[caminho, valor ou null]]
        const add = (p, v) => { const k = bucketOf(p); if (!touched.has(k)) touched.set(k, []); touched.get(k).push([p, v]); };
        for (const p of del) add(p, null);
        for (const [p, v] of put) add(p, entry(v));
        const tx = db.transaction([BLOCKS, LISTS], 'readwrite');
        const blocks = tx.objectStore(BLOCKS);
        for (const [k, changes] of touched) {
          const key = [this.scope, area, k];
          const g = blocks.get(key);
          g.onsuccess = () => {
            const block = g.result || {};
            for (const [p, v] of changes) { if (v) block[p] = v; else delete block[p]; }
            blocks.put(block, key);
          };
        }
        tx.objectStore(LISTS).put({ identity: this.identity, files, dirs, at: Date.now() }, [this.scope, area]);
        await done(tx);
      } catch {
        // Cheio ou indisponível: apaga a lista, para nunca abrir um cache pela metade.
        try { const tx = db.transaction(LISTS, 'readwrite'); tx.objectStore(LISTS).delete([this.scope, area]); await done(tx); } catch { /* sem cache */ }
      }
    });
    return this.queue;
  }

  /** Esquece o cache desta pasta (e os textos). */
  clear(area) {
    this.queue = this.queue.then(async () => {
      const db = await this.open();
      if (!db) return;
      try {
        const tx = db.transaction([BLOCKS, LISTS], 'readwrite');
        tx.objectStore(BLOCKS).delete(this.range(area));
        tx.objectStore(LISTS).delete([this.scope, area]);
        await done(tx);
      } catch { /* sem cache */ }
    });
    return this.queue;
  }

  flush() {
    return this.queue;
  }
}
