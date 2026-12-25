// Pessoas: cadastro, cadernos vinculados, anotações, mesclagem e arquivos em pessoas/.
import { randomPort } from './porta.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { Persistence } from '../../src/app/persistence.js';
import { VaultSet } from '../../src/storage/vault-storage.js';
import { merge } from '../../src/core/merge.js';
import { sanitizeData } from '../../src/core/model.js';
import { listPeople, sortAnnotations, todayLocal, dayLong, fieldValues, NO_SQUAD } from '../../src/core/people.js';
import { parseFrontMatter } from '../../src/core/vault.js';
import { textToHtml } from '../../src/core/markup.js';

let t0 = Date.parse('2026-12-15T12:00:00Z');
const store = () => new NotesStore(undefined, { device: 'Mac', clock: () => { t0 += 1000; return t0; } });

test('PES-01 cadastrar só com o nome; nome obrigatório; nome repetido salva e avisa; ordem alfabética', () => {
  const s = store();
  assert.throws(() => s.createPerson({ name: '   ', cargo: 'QA' }), (e) => e instanceof StoreError && e.message === 'Digite o nome da pessoa');
  const b = s.createPerson({ name: 'Bruno Lima' });
  assert.equal(b.duplicate, false);
  s.createPerson({ name: 'ana souza', cargo: 'Engenheira de software', nivel: '3', papel: 'Referência técnica', squad: 'CX Analytics' });
  const dup = s.createPerson({ name: 'Ana Souza' });
  assert.equal(dup.duplicate, true);
  // Nomes iguais sem considerar maiúsculas ficam juntos; a ordem entre eles segue o cadastro.
  assert.deepEqual(listPeople(s.people).map((p) => p.name.toLowerCase()), ['ana souza', 'ana souza', 'bruno lima']);
  assert.deepEqual(fieldValues(s.people, 'squad'), ['CX Analytics']);
  assert.deepEqual(listPeople(s.people, { squad: NO_SQUAD }).map((p) => p.name), ['Ana Souza', 'Bruno Lima']);
});

test('PES-02 alterar o cadastro mantém anotações e cadernos; arquivar e reativar; desfazer', () => {
  const s = store();
  const nb = s.createNotebook('1:1 Ana');
  const { person } = s.createPerson({ name: 'Ana' });
  s.linkNotebooks(person.id, [nb.id]);
  const a = s.createAnnotation(person.id, { content: textToHtml('primeira conversa') });
  s.updatePerson(person.id, { name: 'Ana Souza', cargo: 'Engenheira', nivel: 'Sênior', papel: 'QA', squad: 'Pesquisa' });
  const p = s.getPerson(person.id);
  assert.equal(p.name, 'Ana Souza');
  assert.deepEqual(s.linkedNotebooks(p.id).map((x) => x.id), [nb.id]);
  assert.deepEqual(s.annotationsOf(p.id).map((x) => x.id), [a.id]);
  assert.throws(() => s.updatePerson(person.id, { name: '' }));
  s.archivePerson(person.id);
  assert.equal(listPeople(s.people).length, 0);
  const arch = listPeople(s.people, { show: 'archived' });
  assert.equal(arch.length, 1);
  assert.equal(s.annotationsOf(person.id).length, 1);
  assert.equal(s.linkedNotebooks(person.id).length, 1);
  assert.equal(s.undo().label, 'Ana Souza reativada');
  assert.equal(listPeople(s.people).length, 1);
});

test('PES-03 cadernos: vincular três de uma vez; o mesmo caderno em duas pessoas; desvincular de uma; renomear, mover, excluir e restaurar', () => {
  const s = store();
  const f = s.createFolder('1:1');
  const nbs = ['A', 'B', 'C'].map((n) => s.createNotebook(n, f.id));
  const note = s.createNote({ title: 'pauta', notebookId: nbs[0].id });
  const ana = s.createPerson({ name: 'Ana' }).person;
  const bia = s.createPerson({ name: 'Bia' }).person;
  assert.equal(s.linkNotebooks(ana.id, nbs.map((n) => n.id)).added, 3);
  assert.deepEqual(s.linkedNotebooks(ana.id).map((n) => n.name), ['A', 'B', 'C']);
  assert.equal(s.getNote(note.id).notebookId, nbs[0].id, 'as notas continuam no mesmo lugar');
  s.linkNotebooks(bia.id, [nbs[0].id]);
  assert.deepEqual(s.peopleOfNotebook(nbs[0].id).map((p) => p.name), ['Ana', 'Bia']);
  s.unlinkNotebook(ana.id, nbs[0].id);
  assert.deepEqual(s.linkedNotebooks(ana.id).map((n) => n.name), ['B', 'C']);
  assert.deepEqual(s.linkedNotebooks(bia.id).map((n) => n.name), ['A']);
  assert.ok(s.getNotebook(nbs[0].id), 'desvincular não exclui o caderno');
  s.undo();
  assert.deepEqual(s.linkedNotebooks(ana.id).map((n) => n.name), ['A', 'B', 'C']);
  s.renameNotebook(nbs[1].id, 'B2');
  s.moveNotebook(nbs[1].id, null);
  assert.deepEqual(s.linkedNotebooks(ana.id).map((n) => n.name), ['A', 'B2', 'C']);
  s.deleteNotebook(nbs[2].id);
  assert.deepEqual(s.linkedNotebooks(ana.id).map((n) => n.name), ['A', 'B2']);
  s.restoreFromTrash(nbs[2].id);
  assert.deepEqual(s.linkedNotebooks(ana.id).map((n) => n.name), ['A', 'B2', 'C']);
  // Marcar e desmarcar na janela de vínculo
  assert.deepEqual(s.setLinkedNotebooks(ana.id, [nbs[1].id]), { added: 0, removed: 2 });
  assert.deepEqual(s.linkedNotebooks(ana.id).map((n) => n.name), ['B2']);
});

test('PES-04 anotações: data de hoje, só da pessoa, ordem pela data e pela hora de criação, trocar a data, excluir e restaurar', () => {
  const s = store();
  const ana = s.createPerson({ name: 'Ana' }).person;
  const bia = s.createPerson({ name: 'Bia' }).person;
  const hoje = s.createAnnotation(ana.id, { content: '<p>x</p>' });
  assert.equal(hoje.date, todayLocal(t0));
  assert.equal(s.annotationsOf(bia.id).length, 0);
  s.deleteAnnotation(hoje.id);
  const a10 = s.createAnnotation(ana.id, { date: '2026-12-10', content: '<p>10</p>' });
  const a01 = s.createAnnotation(ana.id, { date: '2026-12-01', content: '<p>01</p>' });
  const a15 = s.createAnnotation(ana.id, { date: '2026-12-15', content: '<p>15</p>' });
  assert.deepEqual(s.annotationsOf(ana.id).map((a) => a.date), ['2026-12-01', '2026-12-10', '2026-12-15']);
  assert.deepEqual(s.annotationsOf(ana.id, true).map((a) => a.date), ['2026-12-15', '2026-12-10', '2026-12-01']);
  // Mesmo dia: vale a hora em que foi criada.
  const tarde = s.createAnnotation(ana.id, { date: '2026-12-10', content: '<p>10b</p>' });
  assert.deepEqual(s.annotationsOf(ana.id).map((a) => a.id), [a01.id, a10.id, tarde.id, a15.id]);
  s.updateAnnotation(a01.id, { date: '2026-12-20' });
  assert.deepEqual(s.annotationsOf(ana.id).map((a) => a.id), [a10.id, tarde.id, a15.id, a01.id]);
  s.updateAnnotation(a01.id, { date: 'não é data' });
  assert.equal(s.getAnnotation(a01.id).date, '2026-12-20');
  s.deleteAnnotation(a15.id);
  assert.equal(s.annotationsOf(ana.id).length, 3);
  assert.ok(s.trashEntries().some((e) => e.kind === 'annotation' && e.item.id === a15.id));
  s.restoreFromTrash(a15.id);
  assert.equal(s.annotationsOf(ana.id).length, 4);
  assert.equal(dayLong('2026-12-15'), '15 de dezembro de 2026');
  assert.deepEqual(sortAnnotations([]), []);
});

test('PES-05 mesclagem: fica a versão mais recente; anotação mudada nos dois lados vira cópia', () => {
  const s = store();
  const ana = s.createPerson({ name: 'Ana' }).person;
  const a = s.createAnnotation(ana.id, { content: '<p>base</p>' });
  const base = s.stamps();
  const local = structuredClone(s.snapshot());
  const remote = structuredClone(s.snapshot());
  local.annotations[0] = { ...local.annotations[0], content: '<p>daqui</p>', updatedAt: '2026-12-16T10:00:00.000Z' };
  remote.annotations[0] = { ...remote.annotations[0], content: '<p>de lá</p>', updatedAt: '2026-12-16T11:00:00.000Z' };
  remote.people[0] = { ...remote.people[0], cargo: 'Gerente', updatedAt: '2026-12-16T11:00:00.000Z' };
  const r = merge(sanitizeData(local), sanitizeData(remote), { base, device: 'Mac', remoteDevice: 'Windows' });
  assert.equal(r.data.people[0].cargo, 'Gerente');
  assert.equal(r.data.annotations.length, 2);
  assert.ok(r.data.annotations.some((x) => x.id === a.id && x.content === '<p>de lá</p>'));
  assert.ok(r.data.annotations.some((x) => x.id !== a.id && /daqui/.test(x.content) && /versão de Mac/.test(x.content)));
});

// ---- arquivos em pessoas/, pelo servidor local de verdade ------------------------------------

const PORT = randomPort(5300, 300);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DIR = path.join(os.tmpdir(), `nww-pessoas-${process.pid}`);
let server;
let token;

async function session() {
  const storage = VaultSet.server(token, ORIGIN, 'teste');
  const s = new NotesStore(undefined, { device: 'Mac' });
  const p = new Persistence(s, storage, {}, { intervalMs: 1e9 });
  const info = await p.open();
  return { storage, s, p, info };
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

test('PES-06 pessoas/ só nasce no primeiro cadastro; nada de pessoas em notas/; abrir de novo traz tudo', async () => {
  const a = await session();
  a.s.createNote({ title: 'Nota comum' });
  await a.p.save({ force: true });
  assert.equal(existsSync(path.join(DIR, 'pessoas')), false);
  const nb = a.s.createNotebook('1:1 Ana');
  const ana = a.s.createPerson({ name: 'Ana Souza', cargo: 'Engenheira', squad: 'CX' }).person;
  a.s.linkNotebooks(ana.id, [nb.id]);
  a.s.createAnnotation(ana.id, { date: '2026-12-10', content: textToHtml('Conversa sobre **carreira**') });
  a.s.createAnnotation(ana.id, { date: '2026-12-01', content: textToHtml('Primeira 1:1') });
  await a.p.save({ force: true });
  const files = walk(path.join(DIR, 'pessoas'));
  assert.ok(files.includes('_controle.json'));
  assert.ok(files.includes('Ana Souza/_pessoa.md'));
  assert.equal(files.filter((f) => /^Ana Souza\/2026-12-\d\d [A-Za-z0-9]+\.md$/.test(f)).length, 2);
  const notas = walk(path.join(DIR, 'notas'));
  assert.ok(!notas.some((f) => /Ana Souza|2026-12-/.test(f)), 'nenhuma anotação em notas/');
  assert.ok(!readFileSync(path.join(DIR, 'notas', '_controle.json'), 'utf8').includes('Conversa'));
  const { meta } = parseFrontMatter(readFileSync(path.join(DIR, 'pessoas', 'Ana Souza', '_pessoa.md'), 'utf8'));
  assert.equal(meta.nome, 'Ana Souza');
  assert.deepEqual(meta.cadernos, [nb.id]);
  const b = await session();
  assert.equal(b.s.people.length, 1);
  assert.equal(b.s.getPerson(ana.id).cargo, 'Engenheira');
  assert.deepEqual(b.s.linkedNotebooks(ana.id).map((x) => x.name), ['1:1 Ana']);
  assert.deepEqual(b.s.annotationsOf(ana.id).map((x) => x.date), ['2026-12-01', '2026-12-10']);
  assert.equal(b.s.notes.length, 1);
});

test('PES-07 anotação editada, criada e apagada por fora; pessoa renomeada no Finder; arquivar e excluir', async () => {
  const a = await session();
  const ana = a.s.people[0];
  const dir = path.join(DIR, 'pessoas', 'Ana Souza');
  const f = readdirSync(dir).find((x) => x.startsWith('2026-12-01'));
  writeFileSync(path.join(dir, f), readFileSync(path.join(dir, f), 'utf8').replace('Primeira 1:1', 'Primeira 1:1 (editada no TextEdit)'));
  const later = new Date(Date.now() + 5000);
  utimesSync(path.join(dir, f), later, later);
  writeFileSync(path.join(dir, '2026-11-20 conversa antiga.md'), 'Anotação escrita fora.\n');
  rmSync(path.join(dir, readdirSync(dir).find((x) => x.startsWith('2026-12-10'))));
  assert.ok(await a.p.checkExternal());
  const list = a.s.annotationsOf(ana.id);
  assert.deepEqual(list.map((x) => x.date), ['2026-11-20', '2026-12-01']);
  assert.match(list[1].content, /editada no TextEdit/);
  await a.p.save({ force: true });
  assert.ok(!readdirSync(dir).some((x) => x.startsWith('2026-12-10')), 'apagada por fora não volta');
  // Pasta da pessoa renomeada no Finder
  const { renameSync } = await import('node:fs');
  renameSync(dir, path.join(DIR, 'pessoas', 'Ana S'));
  assert.ok(await a.p.checkExternal());
  assert.equal(a.s.getPerson(ana.id).name, 'Ana S');
  assert.equal(a.s.annotationsOf(ana.id).length, 2);
  a.s.archivePerson(ana.id);
  a.s.deleteAnnotation(a.s.annotationsOf(ana.id)[0].id);
  await a.p.save({ force: true });
  const b = await session();
  assert.ok(b.s.getPerson(ana.id).archivedAt);
  assert.equal(b.s.annotationsOf(ana.id).length, 1);
  assert.ok(b.s.trashEntries().some((e) => e.kind === 'annotation'));
  assert.ok(!readFileSync(path.join(DIR, 'notas', '_controle.json'), 'utf8').includes('annotation'), 'Lixeira das anotações fica em pessoas/');
});

test('PES-08 servidor: pessoas/ com as mesmas validações (sem .., sem ocultos, só .md, um nível)', async () => {
  for (const bad of ['../fora.md', 'Ana/../../x.md', '.oculto/a.md', 'Ana/sub/a.md', 'solta.md', '_squads2.md', '_papeis.txt', 'Ana/a.txt']) {
    const r = await fetch(`${ORIGIN}/api/vault/gravar`, { method: 'POST', headers: { 'X-NWW-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ area: 'pessoas', gravar: [{ caminho: bad, texto: 'x' }] }) });
    assert.equal(r.status, 400, bad);
  }
  const r = await fetch(`${ORIGIN}/api/vault/lista?area=../etc`, { headers: { 'X-NWW-Token': token } });
  assert.equal(r.status, 400);
  // Na raiz de pessoas/, só o controle e os quatro arquivos de cadastro.
  for (const ok of ['_squads.md', '_papeis.md', '_cargos.md', '_niveis.md']) {
    const w = await fetch(`${ORIGIN}/api/vault/gravar`, { method: 'POST', headers: { 'X-NWW-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ area: 'pessoas', gravar: [{ caminho: ok, texto: '# x\n' }] }) });
    assert.equal(w.status, 200, ok);
  }
});

test('PES-AR mover a anotação para outra pessoa: some da primeira, aparece na segunda, arquivo na pasta certa, Desfazer não é necessário', async () => {
  const s = store();
  const ana = s.createPerson({ name: 'Ana Souza' }).person;
  const bia = s.createPerson({ name: 'Bia Reis' }).person;
  const a = s.createAnnotation(ana.id, { date: '2026-12-20', content: textToHtml('pedir feedback') });
  const seen = [];
  s.on((c) => seen.push(c));
  const moved = s.updateAnnotation(a.id, { personId: bia.id });
  assert.equal(moved.id, a.id); // a mesma anotação, sem cópia
  assert.equal(s.annotationsOf(ana.id).length, 0);
  assert.deepEqual(s.annotationsOf(bia.id).map((x) => x.id), [a.id]);
  assert.equal(seen.at(-1).personId, bia.id);
  assert.equal(seen.at(-1).fromPersonId, ana.id);
  // Mesma pessoa: nada muda. Pessoa que não existe: erro, nada muda.
  assert.equal(s.updateAnnotation(a.id, { personId: bia.id }), moved);
  assert.throws(() => s.updateAnnotation(a.id, { personId: 'nao-existe' }), /Pessoa não encontrada/);
  assert.equal(s.getAnnotation(a.id).personId, bia.id);
  // Gravação: o arquivo da anotação fica na pasta da Bia, não na da Ana.
  const { buildPeopleLayout } = await import('../../src/core/people-vault.js');
  const files = [...buildPeopleLayout(s.data).files.keys()].filter((f) => !f.endsWith('_pessoa.md') && !f.startsWith('_'));
  assert.equal(files.length, 1);
  assert.match(files[0], /^Bia Reis\//);
});

test('PES-TP tipo de pessoa: Time por padrão, alterar, filtrar, .md só quando não é Time; arquivos antigos não mudam', async () => {
  const { buildPeopleLayout, readPeople } = await import('../../src/core/people-vault.js');
  const { hash } = await import('../../src/core/vault.js');
  const s = store();
  const ana = s.createPerson({ name: 'Ana', squad: 'Core' }).person;
  const bia = s.createPerson({ name: 'Bia', kind: 'mentor' }).person;
  const caio = s.createPerson({ name: 'Caio', kind: 'qualquer coisa' }).person;
  assert.deepEqual([ana.kind, bia.kind, caio.kind], ['team', 'mentor', 'team']);
  assert.equal(s.updatePerson(caio.id, { kind: 'partner' }).person.kind, 'partner');
  assert.equal(s.updatePerson(caio.id, { cargo: 'PM' }).person.kind, 'partner', 'alterar outro campo mantém o tipo');
  s.archivePerson(bia.id);
  s.reactivatePerson(bia.id);
  const names = (o) => listPeople(s.people, o).map((p) => p.name);
  assert.deepEqual(names({ kind: 'mentor' }), ['Bia']);
  assert.deepEqual(names({ kind: 'team', squad: 'core' }), ['Ana']);
  assert.deepEqual(names({ kind: 'mentee' }), []);
  assert.deepEqual(names({}), ['Ana', 'Bia', 'Caio']);
  const lay = buildPeopleLayout(s.data);
  const file = (n) => lay.files.get(`${n}/_pessoa.md`);
  assert.ok(!/tipo_pessoa/.test(file('Ana')), 'Time não escreve nada: o arquivo é igual ao de antes');
  assert.equal(parseFrontMatter(file('Ana')).meta.verificacao, hash(['pessoa', 'Ana', '', '', '', 'Core', '', ''].join('\u0001')));
  assert.equal(parseFrontMatter(file('Bia')).meta.tipo_pessoa, 'mentor');
  const files = ['Ana', 'Bia', 'Caio'].map((n) => ({ path: `${n}/_pessoa.md`, text: file(n), mtime: Date.parse('2027-01-01') }));
  const back = readPeople({ files }).data.people;
  assert.deepEqual(back.map((p) => p.kind), ['team', 'mentor', 'partner']);
  assert.deepEqual(back.map((p) => p.updatedAt), ['Ana', 'Bia', 'Caio'].map((n) => s.people.find((p) => p.name === n).updatedAt), 'ninguém parece mudado por fora');
  // Mudado num editor de texto, pelo nome da tela e sem acento ou maiúscula certos.
  files[0].text = file('Ana').replace('nome: "Ana"', 'nome: "Ana"\ntipo_pessoa: PARES E PARCEIROS');
  const ed = readPeople({ files }).data.people[0];
  assert.equal(ed.kind, 'partner');
  assert.ok(ed.updatedAt > ana.updatedAt);
});
