// Notas Workflow Web - os arquivos dos anexos: pasta anexos/ ao lado de notas/ (navegador com a
// pasta escolhida ou servidor local) ou o IndexedDB (Usar só este navegador). A página nunca mostra
// nem executa um anexo: ele é só baixado.

import { idbGet, idbSet, idbDelete } from './adapters.js';
import { ATTACHMENTS_DIR, attachmentKey, sweepable } from '../core/attachments.js';

/** Pasta escolhida no Chrome ou no Edge. */
export class FsAttachments {
  constructor(toolDir) { this.toolDir = toolDir; }
  async dir(name, create = false) {
    try {
      const root = await this.toolDir.getDirectoryHandle(ATTACHMENTS_DIR, { create });
      return name ? await root.getDirectoryHandle(name, { create }) : root;
    } catch (e) { if (create) throw e; return null; }
  }
  async files(name) {
    const d = await this.dir(name);
    const out = [];
    if (d) for await (const [file, h] of d.entries()) if (h.kind === 'file' && !file.startsWith('.')) { const f = await h.getFile(); out.push({ dir: name, file: file.normalize('NFC'), size: f.size, mtime: f.lastModified }); }
    return out;
  }
  async dirs() {
    const root = await this.dir('');
    const out = [];
    if (root) for await (const [name, h] of root.entries()) if (h.kind === 'directory' && !name.startsWith('.')) out.push(name);
    return out;
  }
  async write(name, file, blob) {
    const h = await (await this.dir(name, true)).getFileHandle(file, { create: true });
    const w = await h.createWritable();
    await w.write(blob);
    await w.close();
  }
  async read(name, file) {
    try { return await (await (await this.dir(name)).getFileHandle(file)).getFile(); } catch { return null; }
  }
  async remove(name, file) {
    const d = await this.dir(name);
    if (!d) return;
    try { await d.removeEntry(file); } catch { /* já não existe */ }
    // Sem recursive: só sai se ficou vazia.
    try { await (await this.dir('')).removeEntry(name); } catch { /* ainda tem arquivos */ }
  }
}

/** Servidor local. */
export class ServerAttachments {
  constructor(token, origin = '') { this.token = token; this.origin = origin; }
  async call(path, opts = {}) {
    return fetch(`${this.origin}/api/anexos/${path}`, { ...opts, cache: 'no-store', headers: { 'X-NWW-Token': this.token } });
  }
  async json(path) { const r = await this.call(path); if (!r.ok) throw new Error(`anexos ${r.status}`); return r.json(); }
  q(dir, file) { return `arquivo?nota=${encodeURIComponent(dir)}&nome=${encodeURIComponent(file)}`; }
  files(dir) { return this.json(`lista?nota=${encodeURIComponent(dir)}`); }
  dirs() { return this.json('pastas'); }
  async write(dir, file, blob) { const r = await this.call(this.q(dir, file), { method: 'PUT', body: blob }); if (!r.ok) throw new Error(`anexos ${r.status}`); }
  async read(dir, file) { const r = await this.call(this.q(dir, file)); return r.ok ? r.blob() : null; }
  async remove(dir, file) { await this.call(this.q(dir, file), { method: 'DELETE' }); }
}

/** Só neste navegador: os arquivos ficam no IndexedDB. */
export class LocalAttachments {
  async index() { return (await idbGet('anexos')) || {}; }
  async files(dir) { const ix = await this.index(); return Object.values(ix).filter((f) => f.dir === dir); }
  async dirs() { return [...new Set(Object.values(await this.index()).map((f) => f.dir))]; }
  async write(dir, file, blob) {
    const key = `${dir}/${file}`;
    if (!await idbSet(`anexo:${key}`, blob)) throw new Error('sem espaço');
    await idbSet('anexos', { ...(await this.index()), [key]: { dir, file, size: blob.size, mtime: Date.now() } });
  }
  async read(dir, file) { return (await idbGet(`anexo:${dir}/${file}`)) || null; }
  async remove(dir, file) {
    const key = `${dir}/${file}`;
    const ix = await this.index();
    delete ix[key];
    await idbSet('anexos', ix);
    await idbDelete(`anexo:${key}`);
  }
}

/** Chaves dos anexos da lista cujo arquivo não está na pasta. */
export async function missingFiles(store, list) {
  const have = new Set();
  for (const dir of new Set(list.map((a) => a.dir))) for (const f of await store.files(dir)) have.add(attachmentKey(f));
  return new Set(list.map(attachmentKey).filter((k) => !have.has(k)));
}

/** Apaga o que já pode ser apagado (ver sweepable). Devolve quantos. */
export async function sweepAttachments(store, data) {
  const files = [];
  for (const dir of await store.dirs()) files.push(...await store.files(dir));
  const out = sweepable(data, files);
  for (const f of out) await store.remove(f.dir, f.file);
  return out.length;
}
