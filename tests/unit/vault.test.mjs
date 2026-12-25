// Notas em arquivos .md: servidor local de verdade, pasta de verdade, mudanças feitas por fora.
import { randomPort } from './porta.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { promises as fs, existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotesStore } from '../../src/core/store.js';
import { Persistence } from '../../src/app/persistence.js';
import { VaultStorage, ServerVaultBackend } from '../../src/storage/vault-storage.js';
import { parseFrontMatter, safeName, readVault, buildLayout } from '../../src/core/vault.js';
import { SearchIndex } from '../../src/core/search.js';
import { textToHtml } from '../../src/core/markup.js';

const ROOT = path.resolve('dist');
const PORT = randomPort(4900, 380);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DIR = path.join(os.tmpdir(), `nww-vault-${process.pid}`);
const VAULT = path.join(DIR, 'notas');
let server;
let token;

const iso = (d) => new Date(d).toISOString();
const now = Date.now();
const legacy = {
  format: 'notas-workflow', version: 1, savedAt: iso(now - 1000),
  folders: [{ id: 'f1', name: 'Trabalho', color: '#FF9500', createdAt: iso(now - 9e7), updatedAt: iso(now - 9e7) }],
  notebooks: [
    { id: 'nb1', name: 'Projeto X', folderId: 'f1', color: '#007AFF', createdAt: iso(now - 9e7), updatedAt: iso(now - 9e7) },
    { id: 'nb2', name: 'Leituras', folderId: null, color: '#34C759', createdAt: iso(now - 9e7), updatedAt: iso(now - 9e7) },
    { id: 'nb3', name: 'Vazio', folderId: null, color: '#34C759', createdAt: iso(now - 9e7), updatedAt: iso(now - 9e7) },
  ],
  notes: [
    { id: 'n1', title: 'Reunião de kickoff', content: textToHtml('Pauta:\n- escopo\n- **prazo**'), tags: [], laneId: 'inprogress', notebookId: 'nb1', folderId: null, createdAt: iso(now - 8e7), updatedAt: iso(now - 8e7), completedAt: null, updatedBy: '' },
    { id: 'n2', title: 'Ideias: soltas / várias', content: textToHtml('texto da ideia'), tags: [], laneId: 'todo', notebookId: null, folderId: null, createdAt: iso(now - 7e7), updatedAt: iso(now - 7e7), completedAt: null, updatedBy: '' },
    { id: 'n3', title: 'Lembrete', content: '', tags: [], laneId: 'done', notebookId: null, folderId: 'f1', createdAt: iso(now - 6e7), updatedAt: iso(now - 6e7), completedAt: iso(now - 6e7), updatedBy: '' },
    { id: 'n4', title: 'Livro', content: textToHtml('capítulo 1'), tags: [], laneId: 'todo', notebookId: 'nb2', folderId: null, createdAt: iso(now - 5e7), updatedAt: iso(now - 5e7), completedAt: null, updatedBy: '' },
    { id: 'n5', title: 'Ideia', content: textToHtml('outra'), tags: [], laneId: 'todo', notebookId: null, folderId: null, createdAt: iso(now - 4e7), updatedAt: iso(now - 4e7), completedAt: null, updatedBy: '' },
    { id: 'n6', title: 'ideia', content: textToHtml('mesmo nome, outra caixa'), tags: [], laneId: 'todo', notebookId: null, folderId: null, createdAt: iso(now - 3e7), updatedAt: iso(now - 3e7), completedAt: null, updatedBy: '' },
  ],
  deleted: [], trash: [],
};

async function session() {
  const storage = new VaultStorage(new ServerVaultBackend(token, ORIGIN), { kind: 'server', label: 'teste' });
  const store = new NotesStore(undefined, { device: 'Teste' });
  const p = new Persistence(store, storage, {}, { intervalMs: 1e9 });
  const info = await p.open();
  return { storage, store, p, info };
}

const read = (rel) => readFileSync(path.join(VAULT, rel), 'utf8');
const touchLater = (abs) => { const t = new Date(Date.now() + 5000); utimesSync(abs, t, t); };
async function listMd() {
  const out = [];
  const walk = async (d, r) => {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const rel = r ? `${r}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(path.join(d, e.name), rel); else out.push(rel);
    }
  };
  await walk(VAULT, '');
  return out.sort();
}

test.before(async () => {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  writeFileSync(path.join(DIR, 'notas-workflow-web.json'), JSON.stringify(legacy));
  server = spawn(process.execPath, [path.join(ROOT, 'servidor.mjs'), '--porta', String(PORT), '--nao-abrir'], { env: { ...process.env, NWW_DATA_DIR: DIR }, stdio: 'pipe' });
  for (let i = 0; i < 300; i += 1) {
    try {
      const html = await (await fetch(`${ORIGIN}/`)).text();
      token = /name="nww-token" content="([^"]+)"/.exec(html)[1];
      break;
    } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  assert.ok(token, 'servidor no ar');
});

test.after(() => { server.kill(); rmSync(DIR, { recursive: true, force: true }); });

test('VAU-01 o .json antigo vira arquivos .md (pastas, cadernos, notas soltas, nomes repetidos)', async () => {
  const s = await session();
  assert.equal(s.info.migrated, true);
  assert.equal(s.store.notes.length, 6);
  assert.ok(await s.p.save({ force: true }));
  const files = await listMd();
  assert.deepEqual(files, [
    'Ideia.md', 'Ideias- soltas - várias.md', 'Leituras/Livro.md', 'Leituras/_caderno.md',
    'Trabalho/Lembrete.md', 'Trabalho/Projeto X/Reunião de kickoff.md', 'Trabalho/Projeto X/_caderno.md',
    'Trabalho/_pasta.md', 'Vazio/_caderno.md', '_controle.json', '_copia-de-seguranca.json', 'ideia (2).md',
  ].sort());
  const { meta, body } = parseFrontMatter(read('Trabalho/Projeto X/Reunião de kickoff.md'));
  assert.equal(meta.id, 'n1');
  assert.equal(meta.titulo, 'Reunião de kickoff');
  assert.equal(meta.status, 'Em andamento');
  assert.equal(body, 'Pauta:\n- escopo\n- **prazo**');
  assert.ok(existsSync(path.join(DIR, 'notas-workflow-web.json')), 'o .json antigo fica onde estava');
});

test('VAU-02 abrir de novo dá exatamente as mesmas notas, sem regravar nada', async () => {
  const s = await session();
  assert.equal(s.info.migrated, false);
  const pick = (n) => ({ tasks: [], dueDate: null, pinned: null, ...n }); // notas sem tarefas ganham tasks: []
  for (const n of legacy.notes) assert.deepEqual(pick(s.store.getNote(n.id)), pick(n), n.title);
  assert.deepEqual(s.store.notebooks.map((x) => x.id), ['nb1', 'nb2', 'nb3']);
  assert.equal(s.store.getNotebook('nb1').folderId, 'f1');
  s.p.dirty = true;
  await s.p.save({ force: true });
  assert.deepEqual(s.storage.lastWrite, { written: 0, removed: 0 });
});

test('VAU-03 texto editado por fora aparece na ferramenta e na busca, com data nova', async () => {
  const s = await session();
  const before = s.store.getNote('n1').updatedAt;
  const f = path.join(VAULT, 'Trabalho/Projeto X/Reunião de kickoff.md');
  writeFileSync(f, read('Trabalho/Projeto X/Reunião de kickoff.md').replace('- escopo', '- escopo\n- orçamento aprovado'));
  touchLater(f);
  assert.ok(await s.p.checkExternal());
  const n = s.store.getNote('n1');
  assert.match(n.content, /orçamento aprovado/);
  assert.ok(n.updatedAt > before);
  const idx = new SearchIndex();
  idx.build(s.store.notes);
  assert.deepEqual(idx.search('orcamento aprov').map((r) => r.id), ['n1']);
  // Ao gravar, a verificação é refeita: abrir de novo não muda mais a data.
  await s.p.save({ force: true });
  const again = await session();
  assert.equal(again.store.getNote('n1').updatedAt, n.updatedAt);
});

test('VAU-04 status trocado no cabeçalho, arquivo renomeado e arquivo movido de pasta', async () => {
  const s = await session();
  const f4 = path.join(VAULT, 'Leituras/Livro.md');
  writeFileSync(f4, read('Leituras/Livro.md').replace('status: Backlog', 'status: Concluído'));
  touchLater(f4);
  renameSync(path.join(VAULT, 'Ideia.md'), path.join(VAULT, 'Ideia renomeada.md'));
  renameSync(path.join(VAULT, 'Ideias- soltas - várias.md'), path.join(VAULT, 'Trabalho/Projeto X/Ideias- soltas - várias.md'));
  assert.ok(await s.p.checkExternal());
  assert.equal(s.store.getNote('n4').laneId, 'done');
  assert.equal(s.store.getNote('n5').title, 'Ideia renomeada');
  assert.equal(s.store.getNote('n2').notebookId, 'nb1');
  assert.equal(s.store.getNote('n2').title, 'Ideias: soltas / várias', 'o título original continua');
  await s.p.save({ force: true });
  const files = await listMd();
  assert.ok(files.includes('Ideia renomeada.md'));
  assert.ok(files.includes('Trabalho/Projeto X/Ideias- soltas - várias.md'));
  assert.ok(!files.includes('Ideia.md'));
});

test('VAU-05 arquivo novo criado por fora vira nota; arquivo apagado por fora some e não volta', async () => {
  const s = await session();
  writeFileSync(path.join(VAULT, 'Leituras/Anotação rápida.md'), 'Escrevi isto no TextEdit.\n');
  rmSync(path.join(VAULT, 'ideia (2).md'));
  assert.ok(await s.p.checkExternal());
  const nova = s.store.notes.find((n) => n.title === 'Anotação rápida');
  assert.ok(nova, 'nota nova');
  assert.equal(nova.notebookId, 'nb2');
  assert.equal(nova.laneId, 'todo');
  assert.equal(s.store.getNote('n6'), null);
  await s.p.save({ force: true });
  const files = await listMd();
  assert.ok(!files.includes('ideia (2).md'), 'não foi recriado');
  const { meta, body } = parseFrontMatter(read('Leituras/Anotação rápida.md'));
  assert.equal(meta.id, nova.id);
  assert.equal(body, 'Escrevi isto no TextEdit.');
  const again = await session();
  assert.equal(again.store.getNote('n6'), null);
  assert.ok(again.store.getNote(nova.id));
});

test('VAU-06 na ferramenta: renomear, mover, renomear caderno, excluir nota e excluir caderno', async () => {
  const s = await session();
  s.store.updateNote('n4', { title: 'Livro: capítulo 2' });
  s.store.moveNote('n3', { notebookId: 'nb2' });
  s.store.renameNotebook('nb1', 'Projeto Y');
  s.store.deleteNote('n5');
  s.store.deleteNotebook('nb3');
  await s.p.save({ force: true });
  const files = await listMd();
  assert.ok(files.includes('Leituras/Livro- capítulo 2.md'));
  assert.ok(!files.includes('Leituras/Livro.md'));
  assert.ok(files.includes('Leituras/Lembrete.md'));
  assert.ok(files.includes('Trabalho/Projeto Y/Reunião de kickoff.md'));
  assert.ok(!files.some((f) => f.startsWith('Trabalho/Projeto X')));
  assert.ok(!existsSync(path.join(VAULT, 'Trabalho/Projeto X')), 'pasta antiga apagada');
  assert.ok(!files.includes('Ideia renomeada.md'));
  assert.ok(!existsSync(path.join(VAULT, 'Vazio')));
  const ctl = JSON.parse(read('_controle.json'));
  assert.ok(ctl.lixeira.some((e) => e.item.id === 'n5'));
  const again = await session();
  assert.equal(again.store.getNote('n4').title, 'Livro: capítulo 2');
  assert.equal(again.store.getNote('n3').notebookId, 'nb2');
  assert.equal(again.store.getNotebook('nb1').name, 'Projeto Y');
  assert.ok(again.store.trashEntries().some((e) => e.item.id === 'n5'));
  again.store.restoreFromTrash('n5');
  await again.p.save({ force: true });
  assert.ok((await listMd()).includes('Ideia renomeada.md'));
});

test('VAU-07 pasta renomeada no Finder: muda o nome da pasta, as notas continuam iguais', async () => {
  const s = await session();
  const before = s.store.getNote('n1').updatedAt;
  renameSync(path.join(VAULT, 'Trabalho'), path.join(VAULT, 'Trabalho 2026'));
  assert.ok(await s.p.checkExternal());
  assert.equal(s.store.getFolder('f1').name, 'Trabalho 2026');
  assert.equal(s.store.getNotebook('nb1').folderId, 'f1');
  assert.equal(s.store.getNote('n1').updatedAt, before);
  await s.p.save({ force: true });
  assert.ok((await listMd()).includes('Trabalho 2026/Projeto Y/Reunião de kickoff.md'));
  assert.ok(!existsSync(path.join(VAULT, 'Trabalho')));
});

test('VAU-08 mudança aqui e por fora na mesma nota: fica a mais nova e a outra vira "versão de"', async () => {
  const s = await session();
  s.store.updateNote('n1', { content: textToHtml('versão da ferramenta') });
  const f = path.join(VAULT, 'Trabalho 2026/Projeto Y/Reunião de kickoff.md');
  writeFileSync(f, read('Trabalho 2026/Projeto Y/Reunião de kickoff.md').replace(/---\n\n[\s\S]*$/, '---\n\nversão de fora\n'));
  touchLater(f);
  await s.p.save({ force: true });
  const titles = s.store.notes.map((n) => n.title);
  assert.ok(titles.some((t) => /versão de/.test(t)), titles.join(' | '));
  assert.ok(s.store.notes.some((n) => /versão de fora/.test(n.content)));
  assert.ok(s.store.notes.some((n) => /versão da ferramenta/.test(n.content)));
});

test('VAU-09 nomes de arquivo seguros e caminhos fora da pasta recusados pelo servidor', async () => {
  assert.equal(safeName('a/b:c*d?"e"<f>|g'), 'a-b-c-d--e--f--g');
  assert.equal(safeName('.oculto'), '-oculto');
  assert.equal(safeName('_controle'), '-controle');
  assert.equal(safeName('CON'), 'CON-');
  assert.equal(safeName('   '), 'Sem título');
  for (const bad of ['../fora.md', '/etc/passwd.md', 'a/../../b.md', '.oculto.md', 'x.txt']) {
    const r = await fetch(`${ORIGIN}/api/vault/gravar`, { method: 'POST', headers: { 'X-NWW-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ gravar: [{ caminho: bad, texto: 'x' }] }) });
    assert.equal(r.status, 400, bad);
  }
  const r = await fetch(`${ORIGIN}/api/vault/lista`);
  assert.equal(r.status, 403, 'sem token');
});

test('VAU-10 muitos arquivos sumindo de uma vez (pasta sincronizando) não apaga as notas', () => {
  const notes = Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, title: `n${i}`, content: '', tags: [], laneId: 'todo', notebookId: null, folderId: null, createdAt: iso(now), updatedAt: iso(now), completedAt: null, updatedBy: '' }));
  const lay = buildLayout({ folders: [], notebooks: [], notes, deleted: [], trash: [] });
  const files = [...lay.files].filter(([p]) => p.endsWith('.md')).slice(0, 5).map(([p, text]) => ({ path: p, text, mtime: now }));
  const r = readVault({ files, prev: { noteIds: new Set(notes.map((n) => n.id)), pathById: lay.pathById } });
  assert.equal(r.vanished.length, 0);
  assert.equal(r.data.deleted.length, 0);
});
