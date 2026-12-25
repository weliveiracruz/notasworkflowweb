// Squads (com papéis) e cargos (com níveis): reaproveitar papéis e níveis entre squads e cargos,
// excluir com Desfazer, sugestões no cadastro da pessoa, mesclagem e arquivos em pessoas/.
import { randomPort } from './porta.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { Persistence } from '../../src/app/persistence.js';
import { VaultSet } from '../../src/storage/vault-storage.js';
import { merge } from '../../src/core/merge.js';
import { sanitizeData } from '../../src/core/model.js';
import { companyCounts, companyText } from '../../src/core/catalogs.js';
import { personFile, readPeople } from '../../src/core/people-vault.js';

const store = () => new NotesStore(undefined, { device: 'Mac' });
const names = (list) => list.map((x) => x.name);

test('SQ-01 squad com papéis novos; outro squad reaproveita papel existente (mesmo nome, sem duplicar)', () => {
  const s = store();
  const { item: cx } = s.createSquad({ name: 'CX Analytics', newChildren: ['Tech Lead', 'Desenvolvedor', 'QA'] });
  assert.deepEqual(names(s.childrenOf('squad', cx.id)), ['Tech Lead', 'Desenvolvedor', 'QA']);
  assert.equal(s.roles.length, 3);
  const tl = s.roles.find((r) => r.name === 'Tech Lead');
  // Escolhe o existente e cria outro; "qa" com outra caixa reaproveita "QA".
  const { item: core, created } = s.createSquad({ name: 'Pesquisa Core', childIds: [tl.id], newChildren: ['Designer', 'qa'] });
  assert.deepEqual(names(s.childrenOf('squad', core.id)), ['Tech Lead', 'Designer', 'QA']);
  assert.deepEqual(names(created), ['Designer']);
  assert.equal(s.roles.length, 4, 'nenhum papel duplicado');
  assert.deepEqual(names(s.usedIn('squad', tl.id)), ['CX Analytics', 'Pesquisa Core']);
  assert.throws(() => s.createSquad({ name: '  ' }), (e) => e instanceof StoreError && /nome do squad/.test(e.message));
  assert.equal(s.createSquad({ name: 'cx analytics' }).duplicate, true);
});

test('SQ-02 cargo com níveis em ordem; outro cargo reaproveita níveis; alterar e excluir com Desfazer', () => {
  const s = store();
  const { item: eng } = s.createCargo({ name: 'Engenheiro de software', newChildren: ['Júnior', 'Pleno', 'Sênior', 'Especialista'] });
  assert.deepEqual(names(s.childrenOf('cargo', eng.id)), ['Júnior', 'Pleno', 'Sênior', 'Especialista']);
  const ids = Object.fromEntries(s.levels.map((l) => [l.name, l.id]));
  const { item: an } = s.createCargo({ name: 'Analista', childIds: [ids['Júnior'], ids['Pleno'], ids['Sênior']] });
  assert.deepEqual(names(s.childrenOf('cargo', an.id)), ['Júnior', 'Pleno', 'Sênior']);
  assert.equal(s.levels.length, 4);
  s.updateCargo(an.id, { name: 'Analista de dados', childIds: [ids['Pleno'], ids['Sênior']], newChildren: ['Principal'] });
  assert.deepEqual(names(s.childrenOf('cargo', an.id)), ['Pleno', 'Sênior', 'Principal']);
  assert.equal(s.catalogItem('cargos', an.id).name, 'Analista de dados');
  s.deleteCargo(an.id);
  assert.equal(s.cargos.length, 1);
  assert.ok(s.data.deleted.some((t) => t.id === an.id && t.kind === 'cargo'));
  s.undo();
  assert.equal(s.cargos.length, 2);
  assert.ok(!s.data.deleted.some((t) => t.id === an.id));
});

test('SQ-03 sugestões da pessoa: papéis do squad e níveis do cargo; sem cadastro, os usados no time', () => {
  const s = store();
  s.createSquad({ name: 'CX Analytics', newChildren: ['Tech Lead', 'QA'] });
  s.createSquad({ name: 'Pesquisa SDK', newChildren: ['Designer'] });
  s.createCargo({ name: 'Engenheiro', newChildren: ['Júnior', 'Pleno', 'Sênior'] });
  s.createPerson({ name: 'Ana', squad: 'Squad antigo', papel: 'Agilista', cargo: 'Gerente', nivel: '3' });
  assert.deepEqual(s.suggestionsFor('squad'), ['CX Analytics', 'Pesquisa SDK', 'Squad antigo']);
  assert.deepEqual(s.suggestionsFor('papel', { squad: 'cx analytics' }), ['Tech Lead', 'QA']);
  assert.deepEqual(s.suggestionsFor('papel', { squad: '' }), ['Designer', 'QA', 'Tech Lead', 'Agilista']);
  assert.deepEqual(s.suggestionsFor('nivel', { cargo: 'Engenheiro' }), ['Júnior', 'Pleno', 'Sênior']);
  assert.deepEqual(s.suggestionsFor('cargo'), ['Engenheiro', 'Gerente']);
  assert.equal(s.peopleWith('squad', 'squad ANTIGO').length, 1);
});

test('SQ-04 mesclagem entre computadores: cadastros pela data; exclusão vale; dados inválidos descartados', () => {
  const a = store();
  const { item: sq } = a.createSquad({ name: 'CX', newChildren: ['QA'] });
  const b = store();
  b.load(sanitizeData(structuredClone(a.snapshot())));
  b.updateSquad(sq.id, { name: 'CX Analytics', childIds: b.squads[0].roleIds, newChildren: ['Tech Lead'] });
  b.squads[0].updatedAt = new Date(Date.parse(b.squads[0].updatedAt) + 1000).toISOString(); // depois da de A
  const { item: cg } = a.createCargo({ name: 'Engenheiro', newChildren: ['Pleno'] });
  const { data } = merge(a.snapshot(), b.snapshot(), {});
  assert.deepEqual(names(data.squads), ['CX Analytics']);
  assert.deepEqual(names(data.cargos), ['Engenheiro']);
  assert.deepEqual(names(data.roles).sort(), ['QA', 'Tech Lead']);
  a.load(data);
  a.deleteCargo(cg.id);
  const { data: d2 } = merge(b.snapshot(), a.snapshot(), {});
  assert.equal(d2.cargos.length, 0, 'excluído num computador some no outro');
  const clean = sanitizeData({ notes: [], squads: [{ id: 'x' }, { id: 'abcdefgh1234', name: ' Ok ', roleIds: ['naovalido!!', 'abcdefgh9999'] }] });
  assert.deepEqual(clean.squads.map((q) => [q.name, q.roleIds]), [['Ok', ['abcdefgh9999']]]);
});

// ---- arquivos, com o servidor local de verdade --------------------------------------------

const PORT = randomPort(5900, 300);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DIR = path.join(os.tmpdir(), `nww-squads-${process.pid}`);
let server;
let token;

async function session() {
  const s = store();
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

test('SQ-05 um .md para cada lista (squads, papéis, cargos, níveis), nada em notas/; voltam ao abrir de novo', async () => {
  const a = await session();
  a.s.createNote({ title: 'Nota comum' });
  await a.p.save({ force: true });
  assert.ok(!existsSync(path.join(DIR, 'pessoas')), 'sem cadastro, sem pasta pessoas/');
  a.s.createSquad({ name: 'CX Analytics', newChildren: ['Tech Lead', 'QA'] });
  a.s.createCargo({ name: 'Engenheiro', newChildren: ['Júnior', 'Pleno'] });
  await a.p.save({ force: true });
  const md = (f) => readFileSync(path.join(DIR, 'pessoas', f), 'utf8');
  // Legível: título, um "## " por squad ou cargo, um "- " por papel ou nível.
  const visible = (f) => md(f).split('\n').filter((l) => /^(#|-)/.test(l)).map((l) => l.replace(/\s*<!--.*-->$/, ''));
  assert.deepEqual(visible('_squads.md'), ['# Squads', '## CX Analytics', '- Tech Lead', '- QA']);
  assert.deepEqual(visible('_papeis.md'), ['# Papéis', '- Tech Lead', '- QA']);
  assert.deepEqual(visible('_cargos.md'), ['# Cargos', '## Engenheiro', '- Júnior', '- Pleno']);
  assert.deepEqual(visible('_niveis.md'), ['# Níveis', '- Júnior', '- Pleno']);
  assert.match(md('_squads.md'), /## CX Analytics <!-- id: [\w-]+; atualizado: /);
  assert.ok(!readFileSync(path.join(DIR, 'pessoas', '_controle.json'), 'utf8').includes('CX Analytics'));
  assert.ok(!readFileSync(path.join(DIR, 'notas', '_controle.json'), 'utf8').includes('CX Analytics'));
  const b = await session();
  assert.deepEqual(names(b.s.childrenOf('squad', b.s.squads[0].id)), ['Tech Lead', 'QA']);
  b.s.deleteSquad(b.s.squads[0].id);
  await b.p.save({ force: true });
  const c = await session();
  assert.equal(c.s.squads.length, 0);
  assert.equal(c.s.roles.length, 2, 'os papéis continuam, para outros squads');
});

test('SQ-06 editar os .md num editor: linha nova, squad renomeado, nível apagado, papel citado e ausente da lista', async () => {
  const a = await session();
  const md = (f) => path.join(DIR, 'pessoas', f);
  const later = () => { const t = new Date(Date.now() + 5000); for (const f of ['_squads.md', '_papeis.md', '_cargos.md', '_niveis.md']) utimesSync(md(f), t, t); };
  const cg = a.s.createCargo({ name: 'Analista', newChildren: ['I', 'II', 'III'] }).item;
  const cx = a.s.createSquad({ name: 'CX Analytics', childIds: a.s.roles.map((r) => r.id) }).item;
  await a.p.save({ force: true });
  // Papel novo à mão em _papeis.md; squad renomeado e com papel novo (que não está na lista).
  writeFileSync(md('_papeis.md'), `${readFileSync(md('_papeis.md'), 'utf8')}- Agilista\n`);
  writeFileSync(md('_squads.md'), readFileSync(md('_squads.md'), 'utf8').replace('## CX Analytics', '## CX Analytics e Dados').replace('- QA', '- QA\n- Designer'));
  // Nível II apagado da lista e do cargo.
  writeFileSync(md('_niveis.md'), readFileSync(md('_niveis.md'), 'utf8').split('\n').filter((l) => !/^- II </.test(l)).join('\n'));
  writeFileSync(md('_cargos.md'), readFileSync(md('_cargos.md'), 'utf8').split('\n').filter((l) => l !== '- II').join('\n'));
  later();
  assert.ok(await a.p.checkExternal());
  const sq = a.s.catalogItem('squads', cx.id);
  assert.equal(sq.name, 'CX Analytics e Dados', 'mesmo id, nome novo');
  assert.deepEqual(names(a.s.childrenOf('squad', cx.id)), ['Tech Lead', 'QA', 'Designer']);
  assert.ok(a.s.roles.some((r) => r.name === 'Agilista'));
  assert.deepEqual(names(a.s.childrenOf('cargo', cg.id)), ['I', 'III']);
  assert.ok(!a.s.levels.some((l) => l.name === 'II'), 'nível apagado por fora');
  await a.p.save({ force: true });
  // Volta a gravar com comentário em todas as linhas, e o nível apagado não volta.
  assert.match(readFileSync(md('_papeis.md'), 'utf8'), /- Designer <!-- id: /);
  assert.ok(!/^- II /m.test(readFileSync(md('_niveis.md'), 'utf8')));
  const b = await session();
  assert.deepEqual(names(b.s.childrenOf('squad', cx.id)), ['Tech Lead', 'QA', 'Designer']);
});

test('SQ-07 empresa: lista sem duplicar, contagem por empresa, e pessoa gravada antes do campo não conta como mudada', () => {
  const s = store();
  s.createPerson({ name: 'Ana', squad: 'CX', empresa: 'Itaú' });
  s.createPerson({ name: 'Bruno', squad: 'CX', empresa: 'itau' });
  s.createPerson({ name: 'Carla', squad: 'CX', empresa: 'Accenture' });
  s.createPerson({ name: 'Davi', squad: 'CX' });
  assert.deepEqual(names(s.companies), ['Itaú', 'Accenture']);
  const bruno = s.people.find((p) => p.name === 'Bruno');
  s.updatePerson(bruno.id, { empresa: 'Stefanini' });
  assert.deepEqual(names(s.companies), ['Itaú', 'Accenture', 'Stefanini']);
  const counts = companyCounts(s.people);
  assert.deepEqual(counts, [['Accenture', 1], ['Itaú', 1], ['Stefanini', 1], ['Sem empresa', 1]]);
  assert.equal(companyText(companyCounts([{ empresa: 'Itaú' }, { empresa: 'itau' }, { empresa: 'Itaú' }, { empresa: 'X' }])), 'Itaú 3, X 1');
  // Arquivo _pessoa.md de antes do campo Empresa: mesma verificação, data não muda.
  const old = { ...s.people[3], empresa: '' };
  const text = personFile(old).replace(/^empresa: .*\n/m, '');
  const r = readPeople({ files: [{ path: 'Davi/_pessoa.md', mtime: Date.now() + 99999, text }], dirs: ['Davi'] });
  assert.equal(r.data.people[0].updatedAt, old.updatedAt);
  assert.equal(r.data.people[0].empresa, '');
});

test('SQ-08 empresas: criar sem duplicar, renomear leva as pessoas, nome de outra empresa recusado, excluir e Desfazer', () => {
  const s = store();
  const { item: it } = s.createCompany({ name: 'Itaú' });
  assert.equal(s.createCompany({ name: ' ITAU ' }).existing, true);
  assert.throws(() => s.createCompany({ name: '' }), /nome da empresa/);
  s.createCompany({ name: 'Accenture' });
  s.createPerson({ name: 'Ana', empresa: 'itau', squad: 'CX' });
  s.createPerson({ name: 'Bia', empresa: 'Accenture', squad: 'CX' });
  s.createPerson({ name: 'Caio', empresa: 'Itaú', squad: 'Core' });
  assert.deepEqual(s.squadsOfCompany('Itaú'), [['Core', 1], ['CX', 1]]); // empate: ordem alfabética
  assert.throws(() => s.updateCompany(it.id, { name: 'accenture' }), /Já existe a empresa Accenture/);
  const r = s.updateCompany(it.id, { name: 'Itaú Unibanco' });
  assert.equal(r.people, 2);
  assert.deepEqual(s.people.map((p) => p.empresa).sort(), ['Accenture', 'Itaú Unibanco', 'Itaú Unibanco']);
  s.deleteCompany(it.id);
  assert.deepEqual(names(s.companies), ['Accenture']);
  assert.equal(s.people.filter((p) => p.empresa === 'Itaú Unibanco').length, 2, 'excluir não mexe nas pessoas');
  s.undo();
  assert.deepEqual(names(s.companies).sort(), ['Accenture', 'Itaú Unibanco']);
});

test('SQ-09 renomear squad ou cargo muda também nas pessoas (sem diferenciar maiúsculas), e só nelas', () => {
  const s = store();
  const sq = s.createSquad({ name: 'CX', newChildren: ['QA'] }).item;
  const cg = s.createCargo({ name: 'Eng', newChildren: ['I'] }).item;
  s.createPerson({ name: 'Ana', squad: 'cx', cargo: 'Eng' });
  s.createPerson({ name: 'Bia', squad: 'Core', cargo: 'eng' });
  s.createPerson({ name: 'Caio', squad: 'CX' });
  const bia = s.people.find((p) => p.name === 'Bia');
  bia.updatedAt = '2020-01-01T00:00:00.000Z'; // data antiga, para conferir que muda
  const before = bia.updatedAt;
  assert.equal(s.updateSquad(sq.id, { name: 'CX Analytics', childIds: sq.roleIds }).people, 2);
  assert.equal(s.updateCargo(cg.id, { name: 'Engenheiro', childIds: cg.levelIds }).people, 2);
  assert.deepEqual(s.people.map((p) => [p.name, p.squad, p.cargo]), [['Ana', 'CX Analytics', 'Engenheiro'], ['Bia', 'Core', 'Engenheiro'], ['Caio', 'CX Analytics', '']]);
  assert.notEqual(s.people.find((p) => p.name === 'Bia').updatedAt, before, 'data nova: vale na mesclagem');
  // Salvar sem mudar o nome não mexe em ninguém.
  assert.equal(s.updateSquad(sq.id, { name: 'CX Analytics', childIds: sq.roleIds }).people, 0);
});
