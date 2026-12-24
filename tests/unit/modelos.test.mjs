// Testes de unidade de Modelos de nota (MOD-xx): salvar, substituir, renomear, excluir, usar,
// gravação em modelos/ (pelo servidor local), edição por fora e mesclagem entre computadores.
import { randomPort } from './porta.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, utimesSync, renameSync, copyFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { Persistence, Serializer } from '../../src/app/persistence.js';
import { VaultSet, isTemplateFile } from '../../src/storage/vault-storage.js';
import { merge, importInto } from '../../src/core/merge.js';
import { sanitizeData, emptyData } from '../../src/core/model.js';
import { sortTemplates, sanitizeTemplate } from '../../src/core/templates.js';
import { buildTemplatesLayout, readTemplates } from '../../src/core/template-vault.js';
import { textToHtml } from '../../src/core/markup.js';

let t0 = Date.parse('2026-12-21T12:00:00Z');
const store = (device = 'Mac') => new NotesStore(undefined, { device, clock: () => { t0 += 1000; return t0; } });
const fails = (fn, re) => assert.throws(fn, (e) => e instanceof StoreError && re.test(e.message));
const BODY = '## Como a pessoa está\n\n## Combinados\n\n- item';

function withModel(s = store()) {
  const n = s.createNote({ title: 'One-on-one', content: textToHtml(BODY), tasks: [{ text: 'Ler o anterior', done: true }] });
  return { s, n, t: s.saveAsTemplate(n.id, { name: 'One-on-one' }) };
}

test('MOD-01 salvar como modelo guarda conteúdo e tarefas abertas; a nota criada é uma cópia', () => {
  const { s, n, t } = withModel();
  assert.deepEqual(t.tasks, [{ text: 'Ler o anterior', done: false }]);
  assert.equal(s.getNote(n.id).tasks[0].done, true, 'a nota de origem não muda');
  const c = s.createNote({ title: 'One-on-one Ana', content: t.content, tasks: t.tasks });
  s.toggleTask(c.id, 0, true);
  s.updateNote(c.id, { content: '<p>outra coisa</p>' });
  assert.equal(s.getTemplate(t.id).tasks[0].done, false);
  assert.equal(s.getTemplate(t.id).content, n.content);
  assert.equal(s.createNote({ title: 'Feita', laneId: 'done', tasks: t.tasks }).tasks[0].done, true, 'em Concluído, nenhuma tarefa aberta');
  assert.equal(s.notes.length, 3, 'o modelo não é uma nota');
});

test('MOD-02 validações: nota vazia, sem nome, nome repetido; substituir, renomear, excluir e desfazer', () => {
  const { s, n, t } = withModel();
  fails(() => s.saveAsTemplate(s.createNote({ title: 'Vazia' }).id, { name: 'X' }), /vazia/);
  fails(() => s.saveAsTemplate('nao-existe', { name: 'X' }), /excluída/);
  fails(() => s.saveAsTemplate(n.id, { name: ' ' }), /vazio/);
  fails(() => s.saveAsTemplate(n.id, { name: 'ONE-ON-ONE' }), /Já existe o modelo One-on-one/);
  const other = s.createNote({ title: 'Novo', content: '<p>novo</p>' });
  const r = s.saveAsTemplate(other.id, { name: 'One-on-one', replaceId: t.id });
  assert.deepEqual([r.id, r.createdAt, r.content, s.templates.length], [t.id, t.createdAt, '<p>novo</p>', 1]);
  s.undo();
  assert.equal(s.getTemplate(t.id).content, t.content);
  const u = s.saveAsTemplate(other.id, { name: 'Incidente' });
  assert.deepEqual(sortTemplates(s.templates).map((x) => x.title), ['Incidente', 'One-on-one']);
  fails(() => s.renameTemplate(u.id, 'one-on-one'), /Já existe/);
  fails(() => s.renameTemplate(u.id, ''), /vazio/);
  fails(() => s.renameTemplate('x', 'y'), /excluído/);
  assert.equal(s.renameTemplate(u.id, 'Incidente'), u);
  assert.equal(s.renameTemplate(u.id, 'incidente').title, 'incidente', 'só a caixa muda');
  s.deleteTemplate(u.id);
  fails(() => s.deleteTemplate(u.id), /excluído/);
  assert.ok(s.data.deleted.some((x) => x.id === u.id && x.kind === 'template'));
  s.undo();
  assert.ok(s.getTemplate(u.id));
  assert.ok(!s.data.deleted.some((x) => x.id === u.id));
  const v = s.saveAsTemplate(other.id, { name: 'Terceiro' });
  s.undo();
  assert.equal(s.getTemplate(v.id), null);
});

test('MOD-03 .md do modelo: ida e volta, nomes que viram o mesmo arquivo, arquivo novo, copiado e hostil', () => {
  const { s, t } = withModel();
  const n = s.createNote({ title: 'x', content: '<p>x</p>' });
  s.saveAsTemplate(n.id, { name: 'A/B' });
  s.saveAsTemplate(n.id, { name: 'A:B' });
  const lay = buildTemplatesLayout(s.snapshot());
  assert.deepEqual([...lay.files.keys()], ['One-on-one.md', 'A-B.md', 'A-B (2).md', '_controle.json']);
  const files = [...lay.files].filter(([p]) => p.endsWith('.md')).map(([p, text]) => ({ path: p, text, mtime: 1 }));
  const back = readTemplates({ files }).data.templates;
  assert.deepEqual(back.find((x) => x.id === t.id), t);
  assert.deepEqual(back.map((x) => x.title).sort(), ['A/B', 'A:B', 'One-on-one']);
  // Sem cabeçalho: o nome do arquivo é o nome do modelo. Copiado: id novo, e o original fica com o dele.
  const pathById = new Map([[t.id, 'One-on-one.md']]);
  const r = readTemplates({
    files: [{ path: 'Cópia.md', text: files[0].text, mtime: 5 }, files[0], { path: 'Reunião.md', text: '## Pauta\n', mtime: 5 }],
    prev: { pathById, templateIds: new Set([t.id, 'sumiu']) },
  });
  assert.equal(r.pathById.get(t.id), 'One-on-one.md');
  assert.deepEqual(r.data.templates.map((x) => x.title).sort(), ['Cópia', 'One-on-one', 'Reunião']);
  assert.deepEqual(r.vanished, [{ id: 'sumiu', kind: 'template' }]);
  const many = new Set(Array.from({ length: 30 }, (_, i) => `m${i}`));
  assert.equal(readTemplates({ files: [], prev: { templateIds: many } }).vanished.length, 0, 'pasta ainda sincronizando não apaga tudo');
  assert.equal(sanitizeTemplate({ id: 'a b', title: 'x' }, ''), null);
  assert.equal(sanitizeTemplate({ id: 'a', title: '' }, ''), null);
  assert.deepEqual(['a.md', '_controle.json', 'p/a.md', '.a.md', 'a.txt'].map(isTemplateFile), [true, true, false, false, false]);
});

test('MOD-04 dois computadores: vale o mais novo; os dois mudaram, a outra versão fica; excluído não volta', () => {
  const { s: a, t } = withModel();
  const b = store('PC');
  b.load(sanitizeData(JSON.parse(JSON.stringify(a.snapshot()))));
  const base = a.stamps();
  const nb = b.createNote({ title: 'n', content: '<p>do PC</p>' });
  b.saveAsTemplate(nb.id, { name: 'One-on-one', replaceId: t.id });
  let m = merge(a.snapshot(), b.snapshot(), { base }).data;
  assert.equal(m.templates[0].content, '<p>do PC</p>');
  const na = a.createNote({ title: 'n', content: '<p>do Mac</p>' });
  a.saveAsTemplate(na.id, { name: 'One-on-one', replaceId: t.id });
  m = merge(a.snapshot(), b.snapshot(), { base, device: 'Mac', remoteDevice: 'PC' }).data;
  assert.deepEqual(m.templates.map((x) => x.title).sort(), ['One-on-one', 'One-on-one (versão de PC)']);
  a.deleteTemplate(t.id);
  assert.equal(merge(a.snapshot(), b.snapshot(), { base }).data.templates.some((x) => x.id === t.id), false);
});

test('MOD-05 exportar e importar dados levam os modelos; sem modelos, o arquivo é o de sempre', () => {
  const { s, t } = withModel();
  const text = new Serializer().serialize(s.snapshot());
  const { data } = importInto(emptyData(), sanitizeData(JSON.parse(text)));
  assert.deepEqual(data.templates, [t]);
  assert.ok(!('templates' in JSON.parse(new Serializer().serialize(store().snapshot()))));
});

// ---- pelo servidor local: a pasta modelos/ ---------------------------------------------------

const PORT = randomPort(6600, 300);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DIR = path.join(os.tmpdir(), `nww-modelos-${process.pid}`);
const M = path.join(DIR, 'modelos');
let server;
let token;

async function session() {
  const s = new NotesStore(undefined, { device: 'Mac' });
  const p = new Persistence(s, VaultSet.server(token, ORIGIN, 'teste'), {}, { intervalMs: 1e9 });
  await p.open();
  return { s, p };
}

test.before(async () => {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  server = spawn(process.execPath, [path.resolve('dist/servidor.mjs'), '--porta', String(PORT), '--nao-abrir'], { env: { ...process.env, NWW_DATA_DIR: DIR }, stdio: 'pipe' });
  for (let i = 0; i < 300 && !token; i += 1) {
    try { token = /name="nww-token" content="([^"]+)"/.exec(await (await fetch(`${ORIGIN}/`)).text())[1]; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
});
test.after(() => { server.kill(); rmSync(DIR, { recursive: true, force: true }); });

test('MOD-06 modelos/ só nasce no primeiro modelo; gravar, abrir de novo, editar e renomear por fora, excluir', async () => {
  const a = await session();
  const n = a.s.createNote({ title: 'One-on-one', content: textToHtml(BODY) });
  await a.p.save({ force: true });
  assert.equal(existsSync(M), false);
  const t = a.s.saveAsTemplate(n.id, { name: 'One-on-one' });
  await a.p.save({ force: true });
  assert.deepEqual(readdirSync(M).sort(), ['One-on-one.md', '_controle.json']);
  assert.ok(!/tipo: modelo/.test(readFileSync(path.join(DIR, 'notas', 'One-on-one.md'), 'utf8')));
  const b = await session();
  assert.deepEqual(b.s.templates, [t]);
  // Editado e criado num editor de texto.
  const f = path.join(M, 'One-on-one.md');
  writeFileSync(f, readFileSync(f, 'utf8').replace('## Combinados', '## Próximos passos'));
  const later = new Date(Date.now() + 5000);
  utimesSync(f, later, later);
  writeFileSync(path.join(M, 'Incidente.md'), '## Impacto\n\n## Tarefas\n- [x] Avisar\n');
  assert.ok(await a.p.checkExternal());
  assert.match(a.s.getTemplate(t.id).content, /Próximos passos/);
  assert.deepEqual(a.s.templateByName('Incidente').tasks, [{ text: 'Avisar', done: false }]);
  await a.p.save({ force: true });
  renameSync(f, path.join(M, 'Conversa.md'));
  assert.ok(await a.p.checkExternal());
  assert.equal(a.s.getTemplate(t.id).title, 'Conversa');
  await a.p.save({ force: true });
  a.s.renameTemplate(t.id, '1 a 1');
  a.s.deleteTemplate(a.s.templateByName('Incidente').id);
  await a.p.save({ force: true });
  assert.deepEqual(readdirSync(M).filter((x) => x.endsWith('.md')), ['1 a 1.md']);
  copyFileSync(path.join(M, '1 a 1.md'), path.join(M, 'Cópia.md'));
  rmSync(path.join(M, '1 a 1.md'));
  assert.ok(await a.p.checkExternal());
  assert.deepEqual(a.s.templates.map((x) => x.title), ['Cópia']);
});

test('MOD-07 servidor: em modelos/ só .md e o controle, na raiz', async () => {
  const post = (caminho) => fetch(`${ORIGIN}/api/vault/gravar`, { method: 'POST', headers: { 'X-NWW-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ area: 'modelos', gravar: [{ caminho, texto: 'x' }] }) });
  for (const bad of ['../fora.md', 'P/a.md', '.oculto.md', 'a.txt']) assert.equal((await post(bad)).status, 400, bad);
  assert.equal((await post('Bom.md')).status, 200);
});
