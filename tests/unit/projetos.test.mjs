// Testes de unidade de Projetos (PRJ-xx): modelo, filtros, releases e sprints, gravação em
// projetos/ (pelo servidor local), edição por fora e mesclagem entre computadores.
import { randomPort } from './porta.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, utimesSync, renameSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { Persistence } from '../../src/app/persistence.js';
import { VaultSet } from '../../src/storage/vault-storage.js';
import { merge } from '../../src/core/merge.js';
import { sanitizeData } from '../../src/core/model.js';
import { listProjects, laneCounts, cleanLevel, NO_SQUAD } from '../../src/core/projects.js';
import { buildProjectsLayout, readProjects } from '../../src/core/project-vault.js';
import { parseFrontMatter } from '../../src/core/vault.js';
import { textToHtml } from '../../src/core/markup.js';

let t0 = Date.parse('2026-12-21T12:00:00Z');
const store = (device = 'Mac') => new NotesStore(undefined, { device, clock: () => { t0 += 1000; return t0; } });
const files = (layout) => [...layout.files].map(([p, text]) => ({ path: p, text, mtime: 1 }));

test('PRJ-01 .md do projeto: ida e volta com todos os campos e vários squads; inválidos ignorados; sem verificação errada', () => {
  const s = store();
  const nb = s.createNotebook('Portal');
  const { project } = s.createProject({
    title: 'Portal do cliente', description: textToHtml('## Objetivo\n\nMedir **NPS** no app.'), laneId: 'inprogress',
    priority: 'high', effort: 'low', impact: 'high', release: '2027.1', sprint: 'Sprint 12', squads: ['CX Analytics', 'Pesquisa Core', 'cx analytics'], notebookIds: [nb.id],
  });
  assert.deepEqual(project.squads, ['CX Analytics', 'Pesquisa Core'], 'squad repetido (maiúsculas) não entra duas vezes');
  const lay = buildProjectsLayout(s.snapshot());
  const text = lay.files.get('Portal do cliente/_projeto.md');
  const { meta, body } = parseFrontMatter(text);
  assert.equal(meta.status, 'Em andamento');
  assert.equal(meta.prioridade, 'alta');
  assert.equal(meta.esforco, 'baixo');
  assert.equal(meta.impacto, 'alto');
  assert.deepEqual(meta.squads, ['CX Analytics', 'Pesquisa Core']);
  assert.deepEqual(meta.cadernos, [nb.id]);
  assert.match(body, /## Objetivo/);
  assert.ok(lay.files.has('_releases.md') && lay.files.has('_sprints.md'));
  const back = readProjects({ files: files(lay), dirs: [...lay.dirs] }).data;
  const p = back.projects[0];
  for (const k of ['id', 'title', 'laneId', 'priority', 'effort', 'impact', 'release', 'sprint', 'updatedAt']) assert.deepEqual(p[k], project[k], k);
  assert.deepEqual(p.squads, project.squads);
  assert.match(p.description, /<strong>NPS<\/strong>/);
  // Release e sprint digitadas entraram nas listas.
  assert.deepEqual(back.releases.map((x) => x.name), ['2027.1']);
  assert.deepEqual(back.sprints.map((x) => x.name), ['Sprint 12']);
  // Valores inválidos no arquivo: ficam os padrões, nada quebra.
  const bad = text.replace('prioridade: alta', 'prioridade: urgente').replace('esforco: baixo', 'esforco: 7').replace('status: Em andamento', 'status: talvez');
  const r = readProjects({ files: [{ path: 'Portal do cliente/_projeto.md', text: bad, mtime: 2 }], dirs: ['Portal do cliente'] }).data.projects[0];
  assert.deepEqual([r.priority, r.effort, r.impact, r.laneId], ['medium', 'medium', 'high', 'todo']);
  assert.equal(cleanLevel('Média'), 'medium');
  assert.equal(cleanLevel('ALTO'), 'high');
  assert.equal(cleanLevel('x'), null);
  // Título obrigatório.
  assert.throws(() => s.createProject({ title: '  ' }), (e) => e instanceof StoreError && /Digite o título/.test(e.message));
  // Só o título: padrões.
  const only = s.createProject({ title: 'Ideia solta' }).project;
  assert.deepEqual([only.laneId, only.priority, only.effort, only.impact, only.release, only.squads.length], ['todo', 'medium', 'medium', 'medium', '', 0]);
});

test('PRJ-02 filtros (status, squad, prioridade, release, sprint, título) e ordem pela prioridade; cartões por status', () => {
  const s = store();
  const mk = (title, f = {}) => s.createProject({ title, ...f }).project;
  mk('Zeta baixa', { priority: 'low', squads: ['CX RAIOS'] });
  mk('Alfa média', { priority: 'medium', release: '2027.1', sprint: 'Sprint 1' });
  mk('Beta alta', { priority: 'high', squads: ['CX Analytics', 'CX RAIOS'], release: '2027.1', laneId: 'inprogress' });
  mk('Gama alta', { priority: 'high', laneId: 'blocked', sprint: 'Sprint 2' });
  const done = mk('Delta concluída', { priority: 'high', laneId: 'done' });
  const arch = mk('Ômega arquivada');
  s.archiveProject(arch.id);
  const t = (o) => listProjects(s.projects, o).map((p) => p.title);
  assert.deepEqual(t({}), ['Beta alta', 'Gama alta', 'Alfa média', 'Zeta baixa'], 'ativos: sem concluídos e arquivados, alta primeiro e por título');
  assert.deepEqual(t({ show: 'done' }), ['Delta concluída']);
  assert.deepEqual(t({ show: 'archived' }), ['Ômega arquivada']);
  assert.equal(t({ show: 'all' }).length, 6);
  assert.deepEqual(t({ lane: 'blocked' }), ['Gama alta']);
  assert.deepEqual(t({ squad: 'cx raios' }), ['Beta alta', 'Zeta baixa'], 'squad sem diferenciar maiúsculas; projeto com dois squads aparece em cada um');
  assert.deepEqual(t({ squad: NO_SQUAD }), ['Gama alta', 'Alfa média']);
  assert.deepEqual(t({ priority: 'high' }), ['Beta alta', 'Gama alta']);
  assert.deepEqual(t({ release: '2027.1' }), ['Beta alta', 'Alfa média']);
  assert.deepEqual(t({ release: NO_SQUAD }), ['Gama alta', 'Zeta baixa']);
  assert.deepEqual(t({ sprint: 'sprint 2' }), ['Gama alta']);
  assert.deepEqual(t({ q: 'alf' }), ['Alfa média']);
  assert.deepEqual(t({ q: 'omega', show: 'all' }), ['Ômega arquivada'], 'busca sem acento');
  assert.deepEqual(t({ priority: 'high', squad: 'CX Analytics', release: '2027.1' }), ['Beta alta'], 'filtros combinados');
  assert.deepEqual(laneCounts(listProjects(s.projects, { show: 'all' })).map(([, n, c]) => `${n} ${c}`), ['Backlog 3', 'Em andamento 1', 'Bloqueado 1', 'Concluído 1']);
  // Mudar status; concluir marca a data e sair de Concluído limpa.
  const g = s.projects.find((p) => p.title === 'Gama alta');
  s.setProjectLane(g.id, 'done');
  assert.ok(s.getProject(g.id).doneAt);
  s.setProjectLane(g.id, 'inprogress');
  assert.equal(s.getProject(g.id).doneAt, null);
  assert.equal(s.undo().label, 'Alteração desfeita: Gama alta');
  assert.equal(s.getProject(g.id).laneId, 'done');
  // Desfazer o arquivar.
  s.archiveProject(done.id);
  assert.equal(s.undo().label, 'Projeto Delta concluída reativado');
  assert.equal(s.getProject(done.id).archivedAt, null);
});

test('PRJ-03 releases e sprints: criar, repetido não duplica, renomear leva aos projetos, excluir com Desfazer; squad renomeado muda nos projetos', () => {
  const s = store();
  const r = s.createMilestone('releases', { name: '2027.1' }).item;
  assert.equal(s.createMilestone('releases', { name: ' 2027.1 ' }).existing, true);
  assert.throws(() => s.createMilestone('sprints', { name: '' }), /Digite o nome da sprint/);
  const p = s.createProject({ title: 'Portal', release: '2027.1', squads: ['CX Analytics'] }).project;
  const q = s.createProject({ title: 'App', release: '2027.2' }).project;
  assert.deepEqual(s.releases.map((x) => x.name), ['2027.1', '2027.2'], 'release digitada no projeto entra na lista');
  assert.equal(s.updateMilestone('releases', r.id, { name: 'Release de março' }).projects, 1);
  assert.equal(s.getProject(p.id).release, 'Release de março');
  assert.equal(s.getProject(q.id).release, '2027.2');
  assert.throws(() => s.updateMilestone('releases', r.id, { name: '2027.2' }), /Já existe a release 2027.2/);
  assert.deepEqual(s.projectsWith('releases', 'release de março').map((x) => x.id), [p.id]);
  s.deleteMilestone('releases', r.id);
  assert.equal(s.releases.length, 1);
  assert.equal(s.getProject(p.id).release, 'Release de março', 'o projeto fica com o texto');
  assert.ok(s.data.deleted.some((t) => t.id === r.id && t.kind === 'release'));
  assert.equal(s.undo().label, 'Release Release de março de volta');
  assert.equal(s.releases.length, 2);
  assert.deepEqual(s.milestoneNames('releases'), ['2027.2', 'Release de março']);
  // Squad renomeado em Pessoas > Squads: projetos acompanham.
  const sq = s.createSquad({ name: 'CX Analytics' }).item;
  s.updateSquad(sq.id, { name: 'CX Dados' });
  assert.deepEqual(s.getProject(p.id).squads, ['CX Dados']);
  assert.deepEqual(s.projectsOfSquad('cx dados').map((x) => x.id), [p.id]);
  // Gravação das listas e leitura de volta (linha nova escrita à mão vira item).
  const lay = buildProjectsLayout(s.snapshot());
  const txt = lay.files.get('_sprints.md') + '- Sprint escrita no editor\n';
  const back = readProjects({ files: [{ path: '_releases.md', text: lay.files.get('_releases.md'), mtime: 1 }, { path: '_sprints.md', text: txt, mtime: 1 }] }).data;
  assert.deepEqual(back.releases.map((x) => x.name), ['2027.2', 'Release de março']);
  assert.deepEqual(back.sprints.map((x) => x.name), ['Sprint escrita no editor']);
});

test('PRJ-04 mesclagem entre computadores: fica a versão mais recente; projeto mudado nos dois lados vira cópia; exclusões viajam; anotações e cadernos', () => {
  const a = store('Mac');
  const nb = a.createNotebook('Portal');
  const p = a.createProject({ title: 'Portal', notebookIds: [nb.id] }).project;
  const n1 = a.createProjectNote(p.id, { date: '2026-12-20', content: textToHtml('Kickoff') });
  const base = a.stamps();
  const b = store('Windows');
  b.load(sanitizeData(JSON.parse(JSON.stringify(a.snapshot()))));
  // Só um lado muda: fica a versão dele.
  b.updateProject(p.id, { priority: 'high' });
  let m = merge(a.snapshot(), b.snapshot(), { base }).data;
  assert.equal(m.projects.find((x) => x.id === p.id).priority, 'high');
  // Os dois lados mudam o título: a versão que perde vira cópia.
  a.updateProject(p.id, { title: 'Portal do cliente' });
  b.updateProject(p.id, { title: 'Portal do app' });
  const r = merge(a.snapshot(), b.snapshot(), { base, device: 'Mac', remoteDevice: 'Windows' });
  assert.equal(r.conflicts.length, 1);
  assert.ok(r.data.projects.some((x) => / \(versão de /.test(x.title)));
  // Anotação nova de um lado e excluída do outro.
  b.createProjectNote(p.id, { content: textToHtml('Decisão: usar o SDK') });
  a.deleteProjectNote(n1.id);
  m = merge(a.snapshot(), b.snapshot(), { base }).data;
  assert.ok(!m.projectNotes.some((x) => x.id === n1.id), 'excluída não volta');
  assert.ok(m.projectNotes.some((x) => /SDK/.test(x.content)));
  // Projeto: cadernos vinculados e notas deles por status.
  a.createNote({ title: 'Levantar métricas', notebookId: nb.id, laneId: 'inprogress' });
  a.createNote({ title: 'Fora do projeto' });
  const lanes = a.projectNotesByLane(p.id);
  assert.deepEqual(lanes.map(([l, list]) => `${l.name} ${list.map((x) => x.title).join(',')}`), ['Backlog ', 'Em andamento Levantar métricas', 'Bloqueado ', 'Concluído ']);
  a.unlinkProjectNotebook(p.id, nb.id);
  assert.equal(a.projectNotebooks(p.id).length, 0);
  a.undo();
  assert.equal(a.projectNotebooks(p.id).length, 1);
  assert.equal(a.setProjectNotebooks(p.id, []).removed, 1);
  // Lixeira: a anotação excluída volta pelo Restaurar.
  assert.equal(a.projectNotesOf(p.id).length, 0);
  a.restoreFromTrash(n1.id);
  assert.equal(a.projectNotesOf(p.id).length, 1);
});

// ---- pelo servidor local: a pasta projetos/ --------------------------------------------------

const PORT = randomPort(6200, 300);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DIR = path.join(os.tmpdir(), `nww-projetos-${process.pid}`);
let server;
let token;

async function session() {
  const storage = VaultSet.server(token, ORIGIN, 'teste');
  const s = new NotesStore(undefined, { device: 'Mac' });
  const p = new Persistence(s, storage, {}, { intervalMs: 1e9 });
  await p.open();
  return { storage, s, p };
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

test('PRJ-05 projetos/ só nasce no primeiro projeto; nada de projetos em notas/ ou pessoas/; abrir de novo traz tudo', async () => {
  const a = await session();
  a.s.createNote({ title: 'Nota comum' });
  a.s.createPerson({ name: 'Ana' });
  await a.p.save({ force: true });
  assert.equal(existsSync(path.join(DIR, 'projetos')), false);
  const nb = a.s.createNotebook('Portal');
  const p = a.s.createProject({ title: 'Portal do cliente', release: '2027.1', sprint: 'Sprint 12', squads: ['CX Analytics', 'Pesquisa Core'], notebookIds: [nb.id], priority: 'high' }).project;
  a.s.createProjectNote(p.id, { date: '2026-12-20', content: textToHtml('Kickoff com o time') });
  await a.p.save({ force: true });
  const list = walk(path.join(DIR, 'projetos'));
  for (const f of ['_controle.json', '_releases.md', '_sprints.md', 'Portal do cliente/_projeto.md']) assert.ok(list.includes(f), f);
  assert.ok(list.some((f) => /^Portal do cliente\/2026-12-20 [A-Za-z0-9]+\.md$/.test(f)));
  assert.ok(!walk(path.join(DIR, 'notas')).some((f) => /Portal do cliente|_releases/.test(f)));
  assert.ok(!walk(path.join(DIR, 'pessoas')).some((f) => /Portal|_releases|_sprints/.test(f)));
  const b = await session();
  const q = b.s.getProject(p.id);
  assert.deepEqual([q.title, q.priority, q.release, q.sprint], ['Portal do cliente', 'high', '2027.1', 'Sprint 12']);
  assert.deepEqual(q.squads, ['CX Analytics', 'Pesquisa Core']);
  assert.deepEqual(b.s.projectNotebooks(p.id).map((x) => x.name), ['Portal']);
  assert.equal(b.s.projectNotesOf(p.id).length, 1);
  assert.equal(b.s.people.length, 1);
});

test('PRJ-06 editado por fora: status e squads no .md, anotação nova, pasta renomeada, release apagada da lista', async () => {
  const a = await session();
  const p = a.s.projects[0];
  const dir = path.join(DIR, 'projetos', 'Portal do cliente');
  const f = path.join(dir, '_projeto.md');
  writeFileSync(f, readFileSync(f, 'utf8').replace('status: Backlog', 'status: Bloqueado').replace('["CX Analytics","Pesquisa Core"]', '["CX RAIOS"]'));
  const later = new Date(Date.now() + 5000);
  utimesSync(f, later, later);
  writeFileSync(path.join(dir, '2026-12-21 escrita fora.md'), 'Reunião com o fornecedor.\n');
  const rel = path.join(DIR, 'projetos', '_releases.md');
  writeFileSync(rel, readFileSync(rel, 'utf8').split('\n').filter((l) => !l.includes('2027.1')).join('\n'));
  utimesSync(rel, later, later);
  assert.ok(await a.p.checkExternal());
  const q = a.s.getProject(p.id);
  assert.equal(q.laneId, 'blocked');
  assert.deepEqual(q.squads, ['CX RAIOS']);
  assert.equal(a.s.projectNotesOf(p.id).length, 2);
  assert.equal(a.s.releases.length, 0, 'linha apagada por fora vira exclusão');
  assert.equal(q.release, '2027.1', 'o projeto fica com o texto');
  await a.p.save({ force: true }); // a ferramenta grava sozinha depois de uma mudança de fora
  renameSync(dir, path.join(DIR, 'projetos', 'Portal'));
  assert.ok(await a.p.checkExternal());
  assert.equal(a.s.getProject(p.id).title, 'Portal');
  assert.equal(a.s.projectNotesOf(p.id).length, 2);
});

test('PRJ-07 servidor: projetos/ com as mesmas validações (sem .., sem ocultos, só .md, um nível; na raiz só controle e listas)', async () => {
  for (const bad of ['../fora.md', 'P/../../x.md', '.oculto/a.md', 'P/sub/a.md', 'solto.md', '_squads.md', 'P/a.txt']) {
    const r = await fetch(`${ORIGIN}/api/vault/gravar`, { method: 'POST', headers: { 'X-NWW-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ area: 'projetos', gravar: [{ caminho: bad, texto: 'x' }] }) });
    assert.equal(r.status, 400, bad);
  }
  for (const ok of ['_releases.md', '_sprints.md', 'Novo/_projeto.md']) {
    const w = await fetch(`${ORIGIN}/api/vault/gravar`, { method: 'POST', headers: { 'X-NWW-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ area: 'projetos', gravar: [{ caminho: ok, texto: '# x\n' }] }) });
    assert.equal(w.status, 200, ok);
  }
});
