// Abrir rápido: cache dos arquivos .md no navegador e conferência da pasta depois de abrir.
// O cache de verdade (IndexedDB) é testado no navegador (FUN-CACHE); aqui, um cache em memória
// com a mesma interface, contra o servidor local de verdade.
import { randomPort } from './porta.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotesStore } from '../../src/core/store.js';
import { Persistence } from '../../src/app/persistence.js';
import { VaultSet } from '../../src/storage/vault-storage.js';
import { FileCache } from '../../src/storage/file-cache.js';
import { applyRefresh } from '../../src/core/merge.js';
import { diffLoad } from '../../src/storage/vault-client.js';
import { textToHtml } from '../../src/core/markup.js';

const iso = (ms) => new Date(ms).toISOString();
const T = Date.parse('2026-12-16T10:00:00Z');
const note = (id, title, at, extra = {}) => ({ id, title, content: `<p>${title}</p>`, tags: [], laneId: 'todo', notebookId: null, folderId: null, createdAt: iso(T), updatedAt: iso(at), completedAt: null, updatedBy: '', ...extra });
const base = (notes) => ({ format: 'notas-workflow', version: 1, folders: [], notebooks: [], notes, people: [], annotations: [], deleted: [], trash: [], orderedAt: {} });

test('CAC-01 aplicar o que a pasta tem de diferente: a pasta vale, menos o que mudou aqui desde a abertura', () => {
  const cached = base([note('a', 'A', T), note('b', 'B', T), note('c', 'C', T), note('d', 'D', T), note('e', 'E', T)]);
  const local = structuredClone(cached);
  // Aqui, desde a abertura: "b" editada (mais nova que a pasta), "d" editada, "e" excluída.
  local.notes[1] = note('b', 'B aqui', T + 5000);
  local.notes[3] = note('d', 'D aqui', T + 1000);
  local.notes = local.notes.filter((n) => n.id !== 'e');
  const edited = new Set(['b', 'd', 'e']);
  // Na pasta: "a" mudou por fora, "b" também mudou (mais velha), "c" apagada, "d" apagada,
  // "e" mudou, "f" nova.
  const disk = base([note('a', 'A pasta', T + 2000), note('b', 'B pasta', T + 3000), note('e', 'E pasta', T + 2500), note('f', 'F nova', T + 2000)]);
  const prev = new Map(cached.notes.map((n) => [n.id, n]));
  const res = diffLoad(prev, { data: disk, stamp: { exists: true, mtime: 1, size: 4 } });
  assert.deepEqual(res.changed.map((n) => n.id), ['a', 'b', 'e', 'f']);
  assert.deepEqual(res.removed.sort(), ['c', 'd']);
  const { data, conflicts, changed } = applyRefresh(local, res, { edited, device: 'Mac', now: T + 9000 });
  assert.equal(changed, true);
  const byTitle = data.notes.map((n) => n.title).sort();
  // a: da pasta. b: a daqui (mais nova) e a da pasta como cópia. c: apagada. d: mudada aqui, fica.
  // e: excluída aqui, não volta. f: nova.
  assert.deepEqual(byTitle, ['A pasta', 'B aqui', 'B pasta (versão de outro computador)', 'D aqui', 'F nova']);
  assert.deepEqual(conflicts.map((c) => c.id), ['b']);
});

test('CAC-02 conferência: pastas, cadernos e pessoas da pasta; ordem da pasta só se ninguém reordenou aqui', () => {
  const cached = base([note('a', 'A', T), note('b', 'B', T)]);
  const local = structuredClone(cached);
  const disk = base([note('b', 'B', T), note('a', 'A', T)]);
  disk.notebooks = [{ id: 'nb1', name: 'Novo por fora', folderId: null, color: '#000', createdAt: iso(T), updatedAt: iso(T + 10) }];
  disk.people = [{ id: 'p1', name: 'Ana', cargo: '', nivel: '', papel: '', squad: '', notebookIds: [], archivedAt: null, createdAt: iso(T), updatedAt: iso(T) }];
  disk.orderedAt = { notes: iso(T + 50) };
  const res = diffLoad(new Map(cached.notes.map((n) => [n.id, n])), { data: disk, stamp: {} });
  res.orderedAtNotes = disk.orderedAt.notes;
  res.cachedOrderedAt = '';
  const out = applyRefresh(structuredClone(local), res, {});
  assert.deepEqual(out.data.notes.map((n) => n.id), ['b', 'a']);
  assert.deepEqual(out.data.notebooks.map((n) => n.name), ['Novo por fora']);
  assert.deepEqual(out.data.people.map((p) => p.name), ['Ana']);
  // Reordenado aqui depois da abertura: a ordem daqui fica.
  const mine = structuredClone(local);
  mine.orderedAt = { notes: iso(T + 99) };
  res.cachedOrderedAt = '';
  assert.deepEqual(applyRefresh(mine, res, {}).data.notes.map((n) => n.id), ['a', 'b']);
});

test('CAC-03 o cache é de uma pasta só: outra pasta com o mesmo nome não usa o cache', async () => {
  const dirA = { name: 'NotasWorkflowWeb', isSameEntry: async (o) => o === dirA };
  const dirB = { name: 'NotasWorkflowWeb', isSameEntry: async (o) => o === dirB };
  const c = new FileCache('fs:NotasWorkflowWeb', dirB);
  assert.equal(await c.sameFolder(dirA), false);
  assert.equal(await c.sameFolder(dirB), true);
  assert.equal(await c.sameFolder(undefined), false);
  const s = new FileCache('server:abc', 'abc');
  assert.equal(await s.sameFolder('abc'), true);
  assert.equal(await s.sameFolder('outra'), false);
  // Sem IndexedDB (Node): não quebra, só não tem cache.
  assert.equal(await c.load('notas'), null);
  await c.update('notas', { put: [], del: [], files: [], dirs: [] });
});

// ---- com o servidor local de verdade e um cache em memória ----------------------------------

class MemCache {
  constructor() { this.lists = new Map(); this.texts = new Map(); this.loads = 0; }
  async load(area) {
    this.loads += 1;
    const list = this.lists.get(area);
    if (!list) return null;
    const texts = new Map();
    for (const f of list.files) {
      const t = this.texts.get(`${area}\u0000${f.path}`);
      if (!t || t.mtime !== f.mtime || t.size !== f.size) return null;
      texts.set(f.path, { ...t });
    }
    return { files: list.files.map((f) => ({ ...f })), dirs: [...list.dirs], texts };
  }
  update(area, { put = [], del = [], files, dirs }) {
    for (const p of del) this.texts.delete(`${area}\u0000${p}`);
    for (const [p, v] of put) this.texts.set(`${area}\u0000${p}`, { mtime: v.mtime, size: v.size, text: v.text });
    this.lists.set(area, { files: files.map((f) => ({ ...f })), dirs: [...dirs] });
    return Promise.resolve();
  }
  flush() { return Promise.resolve(); }
}

const PORT = randomPort(5600, 300);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DIR = path.join(os.tmpdir(), `nww-cache-${process.pid}`);
let server;
let token;

/** Uma "abertura" da ferramenta: armazenamento novo, mesmo cache. Conta os arquivos lidos. */
async function session(cache) {
  const storage = VaultSet.server(token, ORIGIN, 'teste');
  storage.useCache(cache);
  const reads = { count: 0 };
  for (const v of [storage.notes, storage.people]) {
    const orig = v.backend.readMany.bind(v.backend);
    v.backend.readMany = (paths) => { reads.count += paths.length; return orig(paths); };
  }
  // Conferir a pasta = ler de novo, só o que mudou, e devolver as diferenças (como o Worker).
  let disk = new Map();
  storage.refresh = async () => {
    const r = await storage.load();
    const { diffLoad: diff } = await import('../../src/storage/vault-client.js');
    const res = diff(disk, r);
    disk = new Map(r.data.notes.map((n) => [n.id, n]));
    return res;
  };
  const origCached = storage.loadCached.bind(storage);
  storage.loadCached = async () => { const r = await origCached(); if (r) disk = new Map(r.data.notes.map((n) => [n.id, n])); return r; };
  const s = new NotesStore(undefined, { device: 'Mac' });
  const p = new Persistence(s, storage, {}, { intervalMs: 1e9 });
  const info = await p.open();
  return { storage, s, p, info, reads };
}
const walk = (d, r = '') => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), `${r}${e.name}/`) : [`${r}${e.name}`])) : []);

test.before(async () => {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  server = spawn(process.execPath, [path.resolve('dist/servidor.mjs'), '--porta', String(PORT), '--nao-abrir'], { env: { ...process.env, NWW_DATA_DIR: DIR }, stdio: 'pipe' });
  for (let i = 0; i < 300 && !token; i += 1) {
    try { token = /name="nww-token" content="([^"]+)"/.exec(await (await fetch(`${ORIGIN}/`)).text())[1]; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
});
test.after(() => { server.kill(); if (!process.env.KEEP) rmSync(DIR, { recursive: true, force: true }); });

test('CAC-04 segunda abertura pelo cache não lê nenhum arquivo; a conferência lê só os que mudaram por fora', async () => {
  const cache = new MemCache();
  const a = await session(cache);
  assert.equal(a.info.cached, false);
  const ids = [];
  for (let i = 0; i < 30; i += 1) ids.push(a.s.createNote({ title: `Nota ${i}`, content: textToHtml(`texto ${i}`) }).id);
  const ana = a.s.createPerson({ name: 'Ana Souza' }).person;
  a.s.createAnnotation(ana.id, { date: '2026-12-10', content: textToHtml('Conversa') });
  await a.p.save({ force: true });
  await cache.flush();

  // Abre de novo: tudo vem do cache.
  const b = await session(cache);
  assert.equal(b.info.cached, true);
  assert.equal(b.reads.count, 0, 'nenhum arquivo lido para abrir');
  assert.equal(b.s.notes.length, 30);
  assert.equal(b.s.people.length, 1);
  assert.equal(b.s.annotations.length, 1);

  // Conferência sem nada mudado: não lê arquivo nenhum e não muda nada.
  assert.equal(await b.p.refresh(), false);
  assert.equal(b.reads.count, 0);

  // Com a ferramenta fechada: uma nota editada, uma apagada e uma criada por fora.
  const files = walk(path.join(DIR, 'notas')).filter((f) => f.endsWith('.md'));
  const f3 = files.find((f) => readFileSync(path.join(DIR, 'notas', f), 'utf8').includes('texto 3'));
  const f4 = files.find((f) => readFileSync(path.join(DIR, 'notas', f), 'utf8').includes('texto 4'));
  writeFileSync(path.join(DIR, 'notas', f3), readFileSync(path.join(DIR, 'notas', f3), 'utf8').replace('texto 3', 'texto 3 mudado por fora'));
  unlinkSync(path.join(DIR, 'notas', f4));
  writeFileSync(path.join(DIR, 'notas', 'Criada por fora.md'), 'Escrita no Bloco de Notas\n');

  const c = await session(cache);
  assert.equal(c.info.cached, true);
  assert.equal(c.reads.count, 0);
  // Antes de conferir, a tela mostra o cache (30 notas, a 3 antiga).
  assert.equal(c.s.notes.length, 30);
  const events = [];
  c.s.on((e) => events.push(e.type));
  assert.equal(await c.p.refresh(), true);
  assert.ok(c.reads.count >= 2 && c.reads.count <= 4, `leu ${c.reads.count} arquivos (só os mudados)`);
  assert.ok(events.includes('external'));
  const titles = c.s.notes.map((n) => n.title);
  assert.equal(c.s.notes.length, 30); // -1 apagada, +1 criada
  assert.ok(titles.includes('Criada por fora'));
  assert.ok(!titles.includes('Nota 4'));
  assert.ok(c.s.notes.find((n) => n.title === 'Nota 3').content.includes('mudado por fora'));
});

test('CAC-05 gravar logo depois de abrir pelo cache espera a conferência: nada mudado por fora é perdido', async () => {
  const cache = new MemCache();
  const a = await session(cache);
  for (const n of [...a.s.notes]) a.s.deleteNote(n.id);
  a.s.purgeTrash && a.s.purgeTrash();
  const x = a.s.createNote({ title: 'Mudada por fora', content: textToHtml('original') });
  const y = a.s.createNote({ title: 'Editada aqui', content: textToHtml('original') });
  await a.p.save({ force: true });
  await cache.flush();
  void x; void y;
  const file = walk(path.join(DIR, 'notas')).find((f) => f.endsWith('Mudada por fora.md'));
  writeFileSync(path.join(DIR, 'notas', file), readFileSync(path.join(DIR, 'notas', file), 'utf8').replace('original', 'mudada no outro computador'));

  const b = await session(cache);
  assert.equal(b.info.cached, true);
  // Edita logo e grava antes de qualquer conferência.
  const mine = b.s.notes.find((n) => n.title === 'Editada aqui');
  b.s.updateNote(mine.id, { content: textToHtml('editada logo ao abrir') });
  assert.equal(await b.p.save({ force: true }), true);
  const text = (t) => readFileSync(path.join(DIR, 'notas', walk(path.join(DIR, 'notas')).find((f) => f.endsWith(`${t}.md`))), 'utf8');
  assert.match(text('Mudada por fora'), /mudada no outro computador/);
  assert.match(text('Editada aqui'), /editada logo ao abrir/);
  assert.ok(b.s.notes.find((n) => n.title === 'Mudada por fora').content.includes('mudada no outro computador'));
});
