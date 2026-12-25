// Notas Workflow Web - notas como arquivos .md na pasta "notas" (dentro da pasta da ferramenta).
// Mesma interface dos outros armazenamentos (stat, load, backup, loadBackup, markCorrupt),
// com saveSnapshot(snap) no lugar de save(texto): só os arquivos que mudaram são gravados.
//  - FsVaultBackend: pasta escolhida no Chrome e no Edge (File System Access API).
//  - ServerVaultBackend: servidor local (servidor.mjs), qualquer navegador.

import { dataVersions } from '../core/unknown.js';
import {
  VAULT_DIR, CONTROL_FILE, BACKUP_FILE, readVault, buildLayout, removableIds, hash, nfc,
  FOLDER_MARKER, NOTEBOOK_MARKER,
} from '../core/vault.js';
import {
  PEOPLE_DIR, PEOPLE_CONTROL, PEOPLE_BACKUP, PERSON_MARKER, readPeople, buildPeopleLayout, removablePeopleIds,
} from '../core/people-vault.js';
import { EXPECTATIONS_FILE } from '../core/expectations.js';
import { TYPES_FILE } from '../core/annotation-types.js';
import { CATALOG_FILE_NAMES } from '../core/catalog-files.js';
import {
  PROJECTS_DIR, PROJECTS_CONTROL, PROJECTS_BACKUP, PROJECT_MARKER, PROJECT_ROOT_FILES, readProjects, buildProjectsLayout, removableProjectIds,
} from '../core/project-vault.js';
import {
  TEMPLATES_DIR, TEMPLATES_CONTROL, TEMPLATES_BACKUP, readTemplates, buildTemplatesLayout, removableTemplateIds,
} from '../core/template-vault.js';
import {
  CANDIDATES_DIR, CANDIDATES_CONTROL, CANDIDATES_BACKUP, PROFILES_FILE, readCandidates, buildCandidatesLayout, removableCandidateIds,
} from '../core/candidate-vault.js';

export const LEGACY_FILE = 'notas-workflow-web.json';
const TOO_BIG = Symbol('grande');
const MAX_LEGACY = 200 * 1024 * 1024;
const MAX_FILE = 16 * 1024 * 1024;

/** Arquivos que fazem parte das notas (o resto da pasta é ignorado). */
export function isVaultFile(path) {
  const parts = path.split('/');
  if (parts.some((p) => !p || p.startsWith('.') || p.startsWith('~$'))) return false;
  const name = parts[parts.length - 1];
  if (parts.length === 1 && (name === CONTROL_FILE)) return true;
  if (name === BACKUP_FILE) return false;
  // "_algo" na raiz é de uma versão mais nova (a ferramenta nunca começa um nome assim): não vira nota.
  if (parts[0].startsWith('_')) return false;
  return /\.md$/i.test(name);
}

const PEOPLE_LISTS = new Set([...CATALOG_FILE_NAMES, TYPES_FILE, EXPECTATIONS_FILE]);

/** Arquivos da área Pessoas: só .md dentro da pasta de cada pessoa e o _controle.json. */
export function isPeopleFile(path) {
  const parts = path.split('/');
  if (parts.some((p) => !p || p.startsWith('.') || p.startsWith('~$'))) return false;
  if (parts.length === 1) return parts[0] === PEOPLE_CONTROL || PEOPLE_LISTS.has(parts[0]);
  return parts.length === 2 && /\.md$/i.test(parts[1]);
}

/** Arquivos da área Projetos: .md dentro da pasta de cada projeto, as listas e o controle. */
export function isProjectFile(path) {
  const parts = path.split('/');
  if (parts.some((p) => !p || p.startsWith('.') || p.startsWith('~$'))) return false;
  if (parts.length === 1) return PROJECT_ROOT_FILES.has(parts[0]);
  return parts.length === 2 && /\.md$/i.test(parts[1]);
}

/** Arquivos da área Modelos: um .md por modelo, sem subpastas, e o controle. */
export function isTemplateFile(path) {
  if (path.includes('/') || path.startsWith('.') || path.startsWith('~$')) return false;
  if (path.startsWith('_')) return path === TEMPLATES_CONTROL || path === PROFILES_FILE;
  return /\.md$/i.test(path);
}

/** O que muda entre a pasta notas e a pasta pessoas. */
export const NOTES_FORMAT = {
  dir: VAULT_DIR,
  control: CONTROL_FILE,
  backup: BACKUP_FILE,
  legacy: true,
  isFile: isVaultFile,
  read: readVault,
  build: buildLayout,
  removable: removableIds,
  always: (name, p) => name === FOLDER_MARKER || name === NOTEBOOK_MARKER || p === CONTROL_FILE,
  prevOf: (data) => ({
    noteIds: new Set(data.notes.map((x) => x.id)),
    notebookIds: new Set(data.notebooks.map((x) => x.id)),
    folderIds: new Set(data.folders.map((x) => x.id)),
  }),
};

export const PEOPLE_FORMAT = {
  dir: PEOPLE_DIR,
  control: PEOPLE_CONTROL,
  backup: PEOPLE_BACKUP,
  legacy: false,
  isFile: isPeopleFile,
  read: readPeople,
  build: buildPeopleLayout,
  removable: removablePeopleIds,
  always: (name, p) => name === PERSON_MARKER || p === PEOPLE_CONTROL || p === EXPECTATIONS_FILE,
  prevOf: (data) => ({
    personIds: new Set((data.people || []).map((x) => x.id)),
    annotationIds: new Set((data.annotations || []).map((x) => x.id)),
    expectations: new Set((data.expectations || []).map((x) => x.id)),
    types: new Set((data.annotationTypes || []).map((x) => x.id)),
    catalogs: Object.fromEntries(['squads', 'roles', 'cargos', 'levels', 'companies'].map((k) => [k, new Set((data[k] || []).map((x) => x.id))])),
  }),
};

export const PROJECTS_FORMAT = {
  dir: PROJECTS_DIR,
  control: PROJECTS_CONTROL,
  backup: PROJECTS_BACKUP,
  legacy: false,
  isFile: isProjectFile,
  read: readProjects,
  build: buildProjectsLayout,
  removable: removableProjectIds,
  always: (name, p) => name === PROJECT_MARKER || p === PROJECTS_CONTROL,
  prevOf: (data) => ({
    projectIds: new Set((data.projects || []).map((x) => x.id)),
    noteIds: new Set((data.projectNotes || []).map((x) => x.id)),
    releases: new Set((data.releases || []).map((x) => x.id)),
    sprints: new Set((data.sprints || []).map((x) => x.id)),
    types: new Set((data.projectNoteTypes || []).map((x) => x.id)),
  }),
};

export const TEMPLATES_FORMAT = {
  dir: TEMPLATES_DIR,
  control: TEMPLATES_CONTROL,
  backup: TEMPLATES_BACKUP,
  legacy: false,
  isFile: isTemplateFile,
  read: readTemplates,
  build: buildTemplatesLayout,
  removable: removableTemplateIds,
  always: (name, p) => p === TEMPLATES_CONTROL,
  prevOf: (data) => ({ templateIds: new Set((data.templates || []).map((x) => x.id)) }),
};

export const CANDIDATES_FORMAT = {
  dir: CANDIDATES_DIR,
  control: CANDIDATES_CONTROL,
  backup: CANDIDATES_BACKUP,
  legacy: false,
  isFile: isTemplateFile, // o mesmo desenho: .md na raiz e o controle
  read: readCandidates,
  build: buildCandidatesLayout,
  removable: removableCandidateIds,
  always: (name, p) => p === CANDIDATES_CONTROL || p === PROFILES_FILE,
  prevOf: (data) => ({ candidateIds: new Set((data.candidates || []).map((x) => x.id)), profileIds: new Set((data.candidateProfiles || []).map((x) => x.id)) }),
};

function signature(files) {
  const lines = files.map((f) => `${f.path}\t${f.mtime}\t${f.size}`).sort();
  return { exists: true, mtime: hash(lines.join('\n')), size: files.length };
}

const STAMP_RE = /\batualizad[oa]: \d{4}-\d{2}-\d{2}T[\d:.]+Z/g;
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== '').map((k) => [k, sorted(v[k])])) : v);
/** O mesmo controle, sem ligar para a ordem das chaves, os espaços e a versão da ferramenta que gravou. */
function sameControl(a, b) {
  const read = (t) => { const { app, ...c } = JSON.parse(t); void app; return JSON.stringify(sorted(c)); };
  try { return read(a) === read(b); } catch { return false; }
}

const splitPath = (p) => { const i = p.lastIndexOf('/'); return i === -1 ? ['', p] : [p.slice(0, i), p.slice(i + 1)]; };

export class VaultStorage {
  constructor(backend, { kind, label, format = NOTES_FORMAT }) {
    this.backend = backend;
    this.format = format;
    this.kind = kind;
    this.label = label;
    this.vault = true;
    this.records = new Map(); // caminho -> {mtime, size, h}: o que está no disco
    this.texts = new Map(); // caminho -> {mtime, size, text}: arquivos já lidos
    this.pathById = new Map();
    this.prev = null; // ids que estavam no disco (para saber o que foi apagado por fora)
    this.knownDirs = new Set();
    this.lastData = null;
    this.asRead = null; // {data, pathById} da última leitura, para saber o que não mudou desde ela
    this.written = new Set(); // caminhos gravados depois dessa leitura
    this.cache = null; // FileCache, se houver
  }

  /** Lista atual da pasta, como o disco está depois da última leitura ou gravação. */
  cacheList() {
    return { files: [...this.records].map(([path, r]) => ({ path, mtime: r.mtime, size: r.size })), dirs: [...this.knownDirs] };
  }

  /** Abre pelo cache do navegador, sem tocar na pasta. null se não houver cache desta pasta. */
  async loadCached() {
    if (!this.cache) return null;
    const t0 = performance.now();
    const c = await this.cache.load(this.format.dir);
    if (!c) return null;
    const t1 = performance.now();
    this.texts = c.texts;
    const r = this.parse(c.files, c.dirs);
    return { ...r, cached: true, timing: { cacheMs: t1 - t0, parseMs: performance.now() - t1 } };
  }

  async listVault() {
    const list = await this.backend.list();
    const files = list.files.map((f) => ({ ...f, path: nfc(f.path) })).filter((f) => this.format.isFile(f.path));
    const dirs = list.dirs.map(nfc).filter((d) => !d.startsWith('_') && !d.split('/').some((p) => p.startsWith('.')));
    return { files, dirs };
  }

  async stat() {
    const { files } = await this.listVault();
    return signature(files);
  }

  async load() {
    const { files, dirs } = await this.listVault();
    if (!files.length && !dirs.length) {
      if (!this.format.legacy) { this.records = new Map(); this.prev = null; return null; }
      // Primeiro uso desta versão: as notas do .json antigo viram arquivos .md.
      const legacy = await this.backend.readLegacy();
      if (legacy === null) return null;
      if (legacy === TOO_BIG) {
        this.legacyTooBig = true;
        throw Object.assign(new Error('grande'), { code: 'too-big' });
      }
      let raw = null;
      try { raw = JSON.parse(legacy); } catch { raw = null; }
      if (!raw || typeof raw !== 'object') {
        // .json antigo danificado: tenta a cópia; sem ela, para (nada é gravado por cima).
        const bak = await this.backend.readLegacy(true);
        try { raw = bak && bak !== TOO_BIG ? JSON.parse(bak) : null; } catch { raw = null; }
        if (!raw || typeof raw !== 'object') throw Object.assign(new Error('legado'), { code: 'legacy-corrupt' });
      }
      this.records = new Map();
      this.prev = null;
      this.lastData = raw;
      this.asRead = null;
      return { data: raw, stamp: signature([]), migrated: true };
    }
    const need = files.filter((f) => {
      const c = this.texts.get(f.path);
      return f.size <= MAX_FILE && (!c || c.mtime !== f.mtime || c.size !== f.size);
    }).map((f) => f.path);
    const read = need.length ? await this.backend.readMany(need) : new Map();
    const put = [];
    for (const f of files) {
      if (!read.has(f.path)) continue;
      const v = { mtime: f.mtime, size: f.size, text: read.get(f.path) };
      this.texts.set(f.path, v);
      put.push([f.path, v]);
    }
    const present = new Set(files.map((f) => f.path));
    const del = [];
    for (const p of [...this.texts.keys()]) if (!present.has(p)) { this.texts.delete(p); del.push(p); }
    const out = this.parse(files, dirs);
    if (this.cache) this.cache.update(this.format.dir, { put, del, ...this.cacheList() });
    return out;
  }

  /** Monta as notas a partir dos textos já lidos (da pasta ou do cache). */
  parse(files, dirs) {
    let control = null;
    const mdFiles = [];
    for (const f of files) {
      const c = this.texts.get(f.path);
      if (!c) continue;
      if (f.path === this.format.control) {
        try { control = JSON.parse(c.text); } catch { control = null; }
      } else mdFiles.push({ path: f.path, mtime: f.mtime, text: c.text, parsed: c.p, cached: c });
    }
    const prev = this.prev ? { ...this.prev, pathById: this.pathById } : { pathById: this.pathById };
    const r = this.format.read({ files: mdFiles, dirs, control, prev, now: Date.now() });
    // O resultado de cada arquivo fica com o texto (na memória e no cache do navegador).
    for (const f of mdFiles) if (f.parsed && f.cached.p !== f.parsed) f.cached.p = f.parsed;
    this.records = new Map();
    for (const f of files) {
      const c = this.texts.get(f.path);
      if (c) this.records.set(f.path, { mtime: f.mtime, size: f.size, h: hash(c.text) });
    }
    this.pathById = r.pathById;
    this.knownDirs = new Set(dirs);
    this.remember(r.data);
    this.lastData = r.data;
    this.asRead = { data: r.data, pathById: r.pathById };
    this.written = new Set();
    return { data: r.data, stamp: signature(files), vanished: r.vanished };
  }

  remember(data) {
    this.prev = this.format.prevOf(data);
  }

  /**
   * Arquivo que a ferramenta escreveria diferente, mas cujo item ninguém mudou desde a leitura: fica
   * como está no disco (pode ser de uma versão mais nova). Um arquivo mudado por fora ganhou data
   * nova ao ser lido: esse é gravado, para valer nos outros computadores.
   */
  untouched(p, text, h) {
    const c = this.texts.get(p);
    if (!c || !this.asRead || this.written.has(p)) return false;
    if (p === this.format.control) return sameControl(c.text, text);
    if (!this.asRead.hashes) this.asRead.hashes = this.format.build(this.asRead.data, this.asRead.pathById).hashes;
    if (this.asRead.hashes.get(p) !== h) return false;
    return (text.match(STAMP_RE) || []).every((s) => c.text.includes(s));
  }

  /** Grava só o que mudou: notas novas ou alteradas, renomeadas, movidas e excluídas. */
  async saveSnapshot(snap) {
    const layout = this.format.build(snap, this.pathById);
    const idByPath = new Map();
    for (const [id, p] of this.pathById) idByPath.set(p, id);
    const allowed = this.format.removable(snap);
    const write = [];
    for (const [p, text] of layout.files) {
      const rec = this.records.get(p);
      const h = layout.hashes.get(p);
      if (!rec || (rec.h !== h && !this.untouched(p, text, h))) write.push({ path: p, text });
    }
    const remove = [];
    for (const p of this.records.keys()) {
      if (layout.files.has(p)) continue;
      const [, name] = splitPath(p);
      const id = idByPath.get(p);
      // Um arquivo de nota só é apagado se a nota foi excluída ou mudou de lugar aqui.
      if (this.format.always(name, p) || (id && allowed.has(id))) remove.push(p);
    }
    const removed = new Set(remove);
    const keepDirs = new Set(layout.dirs);
    for (const p of [...layout.files.keys(), ...[...this.records.keys()].filter((x) => !removed.has(x))]) {
      const parts = p.split('/');
      for (let i = 1; i < parts.length; i += 1) keepDirs.add(parts.slice(0, i).join('/'));
    }
    const removeDirs = [...this.knownDirs].filter((d) => !keepDirs.has(d)).sort((a, b) => b.split('/').length - a.split('/').length);
    const stats = (write.length || remove.length || removeDirs.length)
      ? await this.backend.apply({ write, remove, removeDirs })
      : new Map();
    for (const p of remove) { this.records.delete(p); this.texts.delete(p); }
    for (const p of [...remove, ...write.map((w) => w.path)]) this.written.add(p);
    for (const w of write) {
      const s = stats.get(w.path);
      if (!s) continue;
      this.records.set(w.path, { mtime: s.mtime, size: s.size, h: layout.hashes.get(w.path) });
      this.texts.set(w.path, { mtime: s.mtime, size: s.size, text: w.text });
    }
    const pathById = new Map(layout.pathById);
    for (const [id, p] of this.pathById) if (!pathById.has(id) && this.records.has(p)) pathById.set(id, p);
    this.pathById = pathById;
    this.knownDirs = new Set([...keepDirs, ...removeDirs.filter((d) => stats.keptDirs && stats.keptDirs.has(d))]);
    this.remember(snap);
    this.lastData = snap;
    this.lastWrite = { written: write.length, removed: remove.length };
    if (this.cache && (write.length || remove.length || removeDirs.length)) {
      const put = write.filter((w) => this.texts.has(w.path)).map((w) => [w.path, this.texts.get(w.path)]);
      this.cache.update(this.format.dir, { put, del: remove, ...this.cacheList() });
    }
    return signature([...this.records].map(([path, r]) => ({ path, mtime: r.mtime, size: r.size })));
  }

  async backup() {
    if (this.lastData) await this.backend.writeBackup(JSON.stringify(this.lastData));
  }

  async loadBackup() {
    return this.backend.readBackup();
  }

  async markCorrupt() {
    // O .json antigo grande demais fica como está, com o mesmo nome.
    return this.legacyTooBig ? LEGACY_FILE : '';
  }
}

// ---- pasta escolhida no navegador ---------------------------------------------------------

export class FsVaultBackend {
  constructor(toolDir, format = NOTES_FORMAT) {
    this.toolDir = toolDir;
    this.format = format;
    this.root = null;
    this.handles = new Map();
  }

  async vaultDir(create = true) {
    if (!this.root) {
      try { this.root = await this.toolDir.getDirectoryHandle(this.format.dir, { create }); } catch { return null; }
    }
    return this.root;
  }

  async list() {
    const root = await this.vaultDir(false);
    const files = [];
    const dirs = [];
    this.handles = new Map();
    if (!root) return { files, dirs };
    const pending = [];
    const walk = async (dir, prefix, depth) => {
      for await (const [name, handle] of dir.entries()) {
        if (name.startsWith('.') || name.startsWith('~$')) continue;
        const p = prefix ? `${prefix}/${name}` : name;
        if (handle.kind === 'directory') {
          if (depth < 6) { dirs.push(p); await walk(handle, p, depth + 1); }
        } else if (this.format.isFile(nfc(p))) {
          this.handles.set(nfc(p), handle);
          pending.push(handle.getFile().then((f) => files.push({ path: p, mtime: f.lastModified, size: f.size })));
          if (pending.length >= 64) { await Promise.all(pending); pending.length = 0; }
        }
      }
    };
    await walk(root, '', 1);
    await Promise.all(pending);
    return { files, dirs };
  }

  async dirOf(path, create) {
    let dir = await this.vaultDir(create);
    const parts = path.split('/');
    for (let i = 0; i < parts.length - 1; i += 1) dir = await dir.getDirectoryHandle(parts[i], { create });
    return [dir, parts[parts.length - 1]];
  }

  async dirHandle(path) {
    let dir = await this.vaultDir(false);
    for (const part of path.split('/')) dir = await dir.getDirectoryHandle(part);
    return dir;
  }

  async readMany(paths) {
    const out = new Map();
    const one = async (p) => {
      try {
        let h = this.handles.get(p);
        if (!h) { const [dir, name] = await this.dirOf(p, false); h = await dir.getFileHandle(name); }
        out.set(p, await (await h.getFile()).text());
      } catch { /* sumiu no meio da leitura */ }
    };
    for (let i = 0; i < paths.length; i += 32) await Promise.all(paths.slice(i, i + 32).map(one));
    return out;
  }

  async apply({ write, remove, removeDirs }) {
    const stats = new Map();
    for (const p of remove) {
      try { const [dir, name] = await this.dirOf(p, false); await dir.removeEntry(name); } catch { /* já não existe */ }
    }
    const one = async ({ path, text }) => {
      const [dir, name] = await this.dirOf(path, true);
      const h = await dir.getFileHandle(name, { create: true });
      const w = await h.createWritable();
      await w.write(text);
      await w.close();
      const f = await h.getFile();
      stats.set(path, { mtime: f.lastModified, size: f.size });
    };
    for (let i = 0; i < write.length; i += 16) await Promise.all(write.slice(i, i + 16).map(one));
    stats.keptDirs = new Set();
    for (const d of removeDirs) {
      try {
        const [parentPath, name] = splitPath(d);
        const parent = parentPath ? await this.dirHandle(parentPath) : await this.vaultDir(false);
        const handle = await parent.getDirectoryHandle(name);
        let onlyHidden = true;
        for await (const [n] of handle.entries()) if (!n.startsWith('.')) { onlyHidden = false; break; }
        if (onlyHidden) await parent.removeEntry(name, { recursive: true }); else stats.keptDirs.add(d);
      } catch { /* já não existe */ }
    }
    return stats;
  }

  async readLegacy(backup = false) {
    try {
      const h = await this.toolDir.getFileHandle(backup ? `${LEGACY_FILE}.bak` : LEGACY_FILE);
      const f = await h.getFile();
      return f.size > MAX_LEGACY ? TOO_BIG : await f.text();
    } catch {
      return null;
    }
  }

  async writeBackup(text) {
    const dir = await this.vaultDir(true);
    const h = await dir.getFileHandle(this.format.backup, { create: true });
    const w = await h.createWritable();
    await w.write(text);
    await w.close();
  }

  async readBackup() {
    try {
      const dir = await this.vaultDir(false);
      return await (await (await dir.getFileHandle(this.format.backup)).getFile()).text();
    } catch {
      return null;
    }
  }
}

// ---- servidor local -----------------------------------------------------------------------

export class ServerVaultBackend {
  constructor(token, origin = '', format = NOTES_FORMAT) {
    this.token = token;
    this.origin = origin;
    this.area = format.dir;
  }

  async req(path, opts = {}) {
    const r = await fetch(this.origin + path, { ...opts, headers: { 'X-NWW-Token': this.token, ...(opts.headers || {}) }, cache: 'no-store' });
    return r;
  }

  async json(path, body) {
    const r = await this.req(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    if (!r.ok) throw new Error(`${path} ${r.status}`);
    return r.json();
  }

  async list() {
    return this.json(`/api/vault/lista?area=${this.area}`);
  }

  /** Identificação da pasta de dados do servidor (null em servidores antigos). */
  async folderId() {
    try { const r = await this.json('/api/vault/pasta'); return typeof r.id === 'string' && r.id ? r.id : null; } catch { return null; }
  }

  async readMany(paths) {
    const out = new Map();
    for (let i = 0; i < paths.length; i += 500) {
      const r = await this.json('/api/vault/ler', { area: this.area, caminhos: paths.slice(i, i + 500) });
      for (const [p, t] of Object.entries(r.textos)) out.set(p, t);
    }
    return out;
  }

  async apply({ write, remove, removeDirs }) {
    const stats = new Map();
    stats.keptDirs = new Set();
    // Em lotes, para não montar um pedido gigante na primeira gravação.
    let batch = [];
    let size = 0;
    const flush = async (last) => {
      const r = await this.json('/api/vault/gravar', { area: this.area, gravar: batch, apagar: last ? remove : [], apagarPastas: last ? removeDirs : [] });
      for (const [p, s] of Object.entries(r.arquivos)) stats.set(p, s);
      for (const d of r.pastasMantidas || []) stats.keptDirs.add(d);
      batch = [];
      size = 0;
    };
    // Apagar antes de gravar (no macOS "Ideia.md" e "ideia.md" são o mesmo arquivo).
    if (remove.length) { await this.json('/api/vault/gravar', { area: this.area, gravar: [], apagar: remove, apagarPastas: [] }); remove = []; }
    for (const w of write) {
      batch.push({ caminho: w.path, texto: w.text });
      size += w.text.length;
      if (size > 8 * 1024 * 1024) await flush(false);
    }
    await flush(true);
    return stats;
  }

  async readLegacy(backup = false) {
    const r = await this.req(backup ? '/api/backup' : '/api/dados');
    if (r.status === 413) return TOO_BIG;
    return r.ok ? r.text() : null;
  }

  async writeBackup(text) {
    await this.req(`/api/vault/copia?area=${this.area}`, { method: 'PUT', body: text, headers: { 'Content-Type': 'application/json' } });
  }

  async readBackup() {
    const r = await this.req(`/api/vault/copia?area=${this.area}`);
    return r.ok ? r.text() : null;
  }
}

// ---- as duas pastas juntas: notas/ e pessoas/ ---------------------------------------------

const PEOPLE_KINDS = new Set(['person', 'annotation', 'squad', 'role', 'cargo', 'level', 'company', 'annotationType', 'expectation']);
const CANDIDATE_KINDS = new Set(['candidate', 'candidateProfile']);
const PROJECT_KINDS = new Set(['project', 'projectNote', 'release', 'sprint', 'projectNoteType']);
const PROJECT_LISTS = ['projects', 'projectNotes', 'releases', 'sprints', 'projectNoteTypes'];
const CATALOGS = ['squads', 'roles', 'cargos', 'levels', 'companies', 'annotationTypes', 'expectations'];
const join = (...parts) => {
  const list = parts.filter(Boolean);
  return { exists: true, mtime: hash(list.map((s) => s.mtime).join('|')), size: list.reduce((n, s) => n + s.size, 0) };
};
const onlyNotes = (k) => !PEOPLE_KINDS.has(k) && !PROJECT_KINDS.has(k) && !CANDIDATE_KINDS.has(k) && k !== 'template';

/**
 * Notas (notas/) e Pessoas (pessoas/) com a mesma interface de um armazenamento só. Pessoas e
 * anotações, as marcas de exclusão delas e as anotações na Lixeira ficam só em pessoas/.
 */
export class VaultSet {
  constructor({ kind, label, notesBackend, peopleBackend, projectsBackend, templatesBackend, candidatesBackend }) {
    this.kind = kind;
    this.label = label;
    this.vault = true;
    this.notes = new VaultStorage(notesBackend, { kind, label, format: NOTES_FORMAT });
    this.people = new VaultStorage(peopleBackend, { kind, label, format: PEOPLE_FORMAT });
    this.projects = projectsBackend ? new VaultStorage(projectsBackend, { kind, label, format: PROJECTS_FORMAT }) : null;
    this.templates = templatesBackend ? new VaultStorage(templatesBackend, { kind, label, format: TEMPLATES_FORMAT }) : null;
    this.candidates = candidatesBackend ? new VaultStorage(candidatesBackend, { kind, label, format: CANDIDATES_FORMAT }) : null;
  }

  static fs(dir, label) {
    return new VaultSet({
      kind: 'fs', label, notesBackend: new FsVaultBackend(dir, NOTES_FORMAT), peopleBackend: new FsVaultBackend(dir, PEOPLE_FORMAT), projectsBackend: new FsVaultBackend(dir, PROJECTS_FORMAT), templatesBackend: new FsVaultBackend(dir, TEMPLATES_FORMAT), candidatesBackend: new FsVaultBackend(dir, CANDIDATES_FORMAT),
    });
  }

  static server(token, origin = '', label = 'servidor local') {
    return new VaultSet({
      kind: 'server', label, notesBackend: new ServerVaultBackend(token, origin, NOTES_FORMAT), peopleBackend: new ServerVaultBackend(token, origin, PEOPLE_FORMAT), projectsBackend: new ServerVaultBackend(token, origin, PROJECTS_FORMAT), templatesBackend: new ServerVaultBackend(token, origin, TEMPLATES_FORMAT), candidatesBackend: new ServerVaultBackend(token, origin, CANDIDATES_FORMAT),
    });
  }

  get lastWrite() {
    const a = this.notes.lastWrite || { written: 0, removed: 0 };
    const b = this.people.lastWrite || { written: 0, removed: 0 };
    const c = (this.projects && this.projects.lastWrite) || { written: 0, removed: 0 };
    const d = (this.templates && this.templates.lastWrite) || { written: 0, removed: 0 };
    const e = (this.candidates && this.candidates.lastWrite) || { written: 0, removed: 0 };
    return { written: a.written + b.written + c.written + d.written + e.written, removed: a.removed + b.removed + c.removed + d.removed + e.removed, people: b, projects: c, templates: d, candidates: e };
  }

  async stat() {
    return join(...await Promise.all([this.notes, this.people, this.projects, this.templates, this.candidates].map((v) => (v ? v.stat() : null))));
  }

  /** Liga o cache do navegador desta pasta (FileCache), se der para saber com certeza qual é a pasta. */
  async attachCache(FileCacheClass) {
    try {
      if (this.kind === 'fs') {
        const dir = this.notes.backend.toolDir;
        if (dir) this.useCache(new FileCacheClass(`fs:${this.label}`, dir));
      } else if (this.kind === 'server') {
        const id = await this.notes.backend.folderId();
        if (id) this.useCache(new FileCacheClass(`server:${id}`, id));
      }
    } catch { /* sem cache */ }
    return this;
  }

  /** Liga o cache do navegador às duas pastas (notas/ e pessoas/). */
  useCache(cache) {
    this.cache = cache;
    this.notes.cache = cache;
    this.people.cache = cache;
    if (this.projects) this.projects.cache = cache;
    if (this.templates) this.templates.cache = cache;
    if (this.candidates) this.candidates.cache = cache;
  }

  /** Abre pelo cache do navegador (sem ler a pasta). null se não houver cache desta pasta. */
  async loadCached() {
    if (!this.cache) return null;
    const n = await this.notes.loadCached();
    if (!n) return null;
    const p = await this.people.loadCached();
    const j = this.projects ? await this.projects.loadCached() : null;
    const m = this.templates ? await this.templates.loadCached() : null;
    const c = this.candidates ? await this.candidates.loadCached() : null;
    return this.combine(n, p, j, m, c, { cached: true, timing: n.timing });
  }

  async load() {
    const n = await this.notes.load();
    if (!n) return null;
    const p = await this.people.load();
    const j = this.projects ? await this.projects.load() : null;
    const m = this.templates ? await this.templates.load() : null;
    const c = this.candidates ? await this.candidates.load() : null;
    return this.combine(n, p, j, m, c);
  }

  combine(n, p, j = null, m = null, c = null, extra = {}) {
    const pd = p ? p.data : { people: [], annotations: [], deleted: [], trash: [] };
    const jd = j ? j.data : { deleted: [], trash: [] };
    const md = m ? m.data : { templates: [], deleted: [] };
    const cd = c ? c.data : { candidates: [], candidateProfiles: [], deleted: [], trash: [] };
    const data = {
      ...n.data,
      templates: md.templates,
      candidates: cd.candidates,
      candidateProfiles: cd.candidateProfiles,
      people: pd.people,
      annotations: pd.annotations,
      ...Object.fromEntries(CATALOGS.map((k) => [k, pd[k] || []])),
      ...Object.fromEntries(PROJECT_LISTS.map((k) => [k, jd[k] || []])),
      deleted: [...(n.data.deleted || []), ...pd.deleted, ...(jd.deleted || []), ...md.deleted, ...cd.deleted],
      trash: [...(n.data.trash || []), ...pd.trash, ...(jd.trash || []), ...cd.trash],
    };
    data.unknown = Object.assign({}, ...[n, p, j, m, c].map((r) => (r && r.data.unknown) || {}));
    data.version = dataVersions({ unknown: data.unknown }).version;
    return {
      data,
      stamp: join(n.stamp, p ? p.stamp : signature([]), this.projects ? (j ? j.stamp : signature([])) : null, this.templates ? (m ? m.stamp : signature([])) : null, this.candidates ? (c ? c.stamp : signature([])) : null),
      migrated: n.migrated,
      vanished: [...(n.vanished || []), ...((p && p.vanished) || []), ...((j && j.vanished) || []), ...((m && m.vanished) || []), ...((c && c.vanished) || [])],
      ...extra,
    };
  }

  split(snap) {
    const deleted = snap.deleted || [];
    const trash = snap.trash || [];
    const notesSnap = { ...snap, deleted: deleted.filter((t) => onlyNotes(t.kind)), trash: trash.filter((e) => onlyNotes(e.kind)) };
    delete notesSnap.people;
    delete notesSnap.annotations;
    for (const k of CATALOGS) delete notesSnap[k];
    for (const k of PROJECT_LISTS) delete notesSnap[k];
    delete notesSnap.templates;
    delete notesSnap.candidates;
    delete notesSnap.candidateProfiles;
    const peopleSnap = {
      people: snap.people || [],
      annotations: snap.annotations || [],
      ...Object.fromEntries(CATALOGS.map((k) => [k, snap[k] || []])),
      unknown: snap.unknown,
      deleted: deleted.filter((t) => PEOPLE_KINDS.has(t.kind)),
      trash: trash.filter((e) => PEOPLE_KINDS.has(e.kind)),
    };
    const projectsSnap = {
      ...Object.fromEntries(PROJECT_LISTS.map((k) => [k, snap[k] || []])),
      unknown: snap.unknown,
      deleted: deleted.filter((t) => PROJECT_KINDS.has(t.kind)),
      trash: trash.filter((e) => PROJECT_KINDS.has(e.kind)),
    };
    const templatesSnap = { templates: snap.templates || [], unknown: snap.unknown, deleted: deleted.filter((t) => t.kind === 'template') };
    const candidatesSnap = {
      candidates: snap.candidates || [],
      candidateProfiles: snap.candidateProfiles || [],
      unknown: snap.unknown,
      deleted: deleted.filter((t) => CANDIDATE_KINDS.has(t.kind)),
      trash: trash.filter((e) => CANDIDATE_KINDS.has(e.kind)),
    };
    return { notesSnap, peopleSnap, projectsSnap, templatesSnap, candidatesSnap };
  }

  async saveSnapshot(snap) {
    const { notesSnap, peopleSnap, projectsSnap, templatesSnap, candidatesSnap } = this.split(snap);
    const a = await this.notes.saveSnapshot(notesSnap);
    // As pastas pessoas/, projetos/, modelos/ e candidatos/ só nascem no primeiro cadastro.
    const any = peopleSnap.people.length || peopleSnap.annotations.length || CATALOGS.some((k) => peopleSnap[k].length) || this.people.records.size;
    const b = any ? await this.people.saveSnapshot(peopleSnap) : signature([]);
    let c = null;
    if (this.projects) {
      const anyProject = PROJECT_LISTS.some((k) => projectsSnap[k].length) || this.projects.records.size;
      c = anyProject ? await this.projects.saveSnapshot(projectsSnap) : signature([]);
    }
    let d = null;
    if (this.templates) d = templatesSnap.templates.length || this.templates.records.size ? await this.templates.saveSnapshot(templatesSnap) : signature([]);
    let e = null;
    if (this.candidates) e = candidatesSnap.candidates.length || candidatesSnap.candidateProfiles.length || this.candidates.records.size ? await this.candidates.saveSnapshot(candidatesSnap) : signature([]);
    return join(a, b, c, d, e);
  }

  async backup() {
    await this.notes.backup();
    if (this.people.records.size) await this.people.backup();
    if (this.projects && this.projects.records.size) await this.projects.backup();
    if (this.templates && this.templates.records.size) await this.templates.backup();
    if (this.candidates && this.candidates.records.size) await this.candidates.backup();
  }

  loadBackup() {
    return this.notes.loadBackup();
  }

  markCorrupt() {
    return this.notes.markCorrupt();
  }
}
