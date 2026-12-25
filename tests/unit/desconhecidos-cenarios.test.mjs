// Situações de uso com dados que a versão não conhece (DES-15 em diante): pasta da versão oficial,
// dois computadores, textos sorteados, lugares que mudam e o que acontece quando algo dá errado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { NotesStore } from '../../src/core/store.js';
import { Persistence, Serializer } from '../../src/app/persistence.js';
import { sanitizeData } from '../../src/core/model.js';
import { importInto } from '../../src/core/merge.js';
import { diffLoad } from '../../src/storage/vault-client.js';
import { readVault, buildLayout } from '../../src/core/vault.js';
import { unknownValue, extrasHash } from '../../src/core/unknown.js';
import { Disk, open, base, futureDisk, diffOf, keepsHead, HEAD } from './pasta-futura.mjs';

const official = () => {
  const root = path.resolve('tests/fixtures/pasta-oficial');
  const disk = new Disk();
  for (const p of readdirSync(root, { recursive: true })) if (statSync(path.join(root, p)).isFile()) disk.put(p.split(path.sep).join('/').normalize('NFC'), readFileSync(path.join(root, p), 'utf8'));
  return disk;
};

/** Um computador: a ferramenta aberta nesta pasta, com o salvamento e a mesclagem de verdade. */
async function computer(disk, device, at) {
  let t = Date.parse(at);
  const clock = () => { t += 1000; return t; };
  const store = new NotesStore(undefined, { device, clock });
  const said = [];
  const p = new Persistence(store, disk.set(), { onNewer: (x) => said.push(x) }, { now: clock });
  await p.open();
  const done = () => { p.stop(); clearTimeout(p.cacheTimer); };
  return { store, p, said, done, save: async () => { const ok = await p.save({ force: true }); clearTimeout(p.cacheTimer); return ok; } };
}

test('DES-15 pasta gravada pela versão oficial de 25/12/2026: nada é regravado, nada aparece como desconhecido', async () => {
  const disk = official();
  const before = disk.dump();
  assert.ok(Object.keys(before).length > 20);
  const s = await open(disk);
  const d = s.store.data;
  assert.deepEqual(['notes', 'people', 'annotations', 'projects', 'projectNotes', 'templates', 'candidates', 'expectations', 'trash'].map((k) => d[k].length), [2, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.equal(d.unknown, undefined);
  for (const list of Object.values(d).filter(Array.isArray)) for (const x of list) assert.equal(x.extras, undefined, JSON.stringify(x).slice(0, 80));
  const w = await s.save();
  assert.deepEqual([w.written, w.removed], [0, 0]);
  assert.deepEqual(disk.dump(), before);
});

test('DES-16 pasta da versão oficial: mudar uma nota grava só ela', async () => {
  const disk = official();
  const before = disk.dump();
  const s = await open(disk);
  s.store.updateNote(s.store.notes.find((n) => n.title === 'Ata').id, { title: 'Ata', content: '<p>novo</p>' });
  await s.save();
  assert.deepEqual(diffOf(before, disk.dump()), ['notas/Trabalho/Projeto X/Ata.md']);
});

test('DES-17 dois computadores na mesma pasta: um muda a nota, o outro a pessoa, e nada desconhecido se perde', async () => {
  const { disk, ids, F } = await futureDisk();
  const a = await computer(disk, 'Mac', '2026-12-26T10:00:00Z');
  const b = await computer(disk, 'Banco', '2026-12-26T10:00:30Z');
  a.store.updateNote(ids.note, { content: '<p>do Mac</p>' });
  assert.ok(await a.save());
  b.store.updatePerson(ids.person, { papel: 'QA' });
  assert.ok(await b.save());
  await a.p.checkExternal();
  assert.equal(a.store.getPerson(ids.person).papel, 'QA');
  assert.match(b.store.getNote(ids.note).content, /do Mac/);
  a.store.updateNote(ids.note, { title: 'Ata do Mac' });
  assert.ok(await a.save());
  keepsHead(disk.text(F.note.replace('Ata.md', 'Ata do Mac.md')));
  keepsHead(disk.text(F.person));
  assert.match(disk.text(F.person), /^papel: "QA"$/m);
  assert.match(disk.text(F.person), /## Metas/);
  assert.equal(JSON.parse(disk.text('notas/_controle.json')).versao, 3);
  a.done(); b.done();
});

test('DES-18 a versão nova muda um campo novo enquanto a antiga está aberta: a antiga pega o valor atual', async () => {
  const { disk, ids, F } = await futureDisk();
  const old = await computer(disk, 'Banco', '2026-12-26T10:00:00Z');
  // A versão nova troca o campo e grava data e verificação.
  const head = ['cliente: "Seguros"', ...HEAD.slice(1)];
  disk.edit(F.note, (t) => t.replace(HEAD[0], head[0]).replace(/^atualizada: .*$/m, 'atualizada: 2026-12-26T10:05:00.000Z').replace(/^verificacao_extras: .*$/m, `verificacao_extras: ${extrasHash({ head })}`));
  await old.p.checkExternal();
  old.store.toggleTopic(ids.person, 0, true);
  old.store.updateNote(ids.note, { tasks: [{ text: 'ligar', done: true }] });
  assert.ok(await old.save());
  assert.match(disk.text(F.note), /^cliente: "Seguros"$/m);
  assert.match(disk.text(F.note), /- \[x\] ligar/);
  assert.doesNotMatch(disk.text(F.note), /Black/);
  old.done();
});

test('DES-19 a mesma nota mudada nos dois lados ao mesmo tempo: ficam o texto mais novo, a cópia e os campos dos dois', async () => {
  const { disk, ids } = await base();
  const a = await computer(disk, 'Mac', '2026-12-26T10:00:00Z');
  a.store.updateNote(ids.target, { content: '<p>texto do Mac</p>' });
  disk.edit('notas/Decisão.md', (t) => t.replace('alvo', 'texto de fora').replace(/^atualizada: .*$/m, 'atualizada: 2026-12-26T11:00:00.000Z').replace('verificacao:', 'cliente: Cartões\nverificacao:'));
  assert.ok(await a.save());
  const all = Object.entries(disk.dump()).filter(([p]) => /Decisão/.test(p));
  assert.equal(all.length, 2);
  const main = all.find(([p]) => p === 'notas/Decisão.md')[1];
  const copy = all.find(([p]) => p !== 'notas/Decisão.md')[1];
  assert.match(main, /^cliente: Cartões$/m);
  assert.match(main, /texto de fora/);
  assert.match(copy, /texto do Mac/);
  a.done();
});

test('DES-20 aviso de versão mais nova: uma vez só, também quando a pasta muda com a ferramenta aberta', async () => {
  const { disk, ids } = await base();
  const a = await computer(disk, 'Mac', '2026-12-26T10:00:00Z');
  assert.deepEqual(a.said, []);
  disk.edit('pessoas/_controle.json', (t) => JSON.stringify({ ...JSON.parse(t), versao: 2 }));
  await a.p.checkExternal();
  assert.deepEqual(a.said, [{ readOnly: false }]);
  a.store.updatePerson(ids.person, { papel: 'QA' });
  await a.save();
  await a.p.checkExternal();
  assert.equal(a.said.length, 1);
  assert.equal(JSON.parse(disk.text('pessoas/_controle.json')).versao, 2, 'o número não volta para trás');
  assert.equal(JSON.parse(disk.text('notas/_controle.json')).versao, 1);
  a.done();
});

test('DES-21 a pasta passa a exigir uma versão mais nova com a ferramenta aberta: para de gravar na hora', async () => {
  const { disk, ids } = await base();
  const a = await computer(disk, 'Mac', '2026-12-26T10:00:00Z');
  a.store.updateNote(ids.note, { content: '<p>antes</p>' });
  disk.edit('projetos/_controle.json', (t) => JSON.stringify({ ...JSON.parse(t), versao: 4, versao_minima: 4 }));
  const before = disk.dump();
  assert.ok(await a.save());
  assert.equal(a.p.readOnly, true);
  assert.deepEqual(a.said, [{ readOnly: true }]);
  a.store.updateNote(ids.note, { content: '<p>depois</p>' });
  assert.equal(a.p.dirty, false);
  assert.ok(await a.save());
  assert.deepEqual(disk.dump(), before);
  a.done();
});

test('DES-22 textos sorteados: 400 cabeçalhos com lixo de todo tipo voltam iguais depois de editar', async () => {
  let seed = 20261225;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const words = ['x', 'cor', 'dono', 'Cliente', 'a-b', '_z', 'n1'];
  const vals = ['', '1', '"a: b"', "'it''s'", '[1, 2]', '{"a": [1]}', 'https://x.com/?a=1#b', '🎉 emoji', 'ação é, ñ', '<b>oi</b>', '-- traço', '$& $1 \\n', '   espaços   ', 'a\tb', 'null', '|'];
  const lines = ['# comentário', '#', 'sem dois pontos', 'chave com espaço: 1', '...', '"id": 5', '- item solto?'];
  const { disk, ids } = await base();
  const clean = disk.text('notas/Decisão.md');
  for (let i = 0; i < 400; i += 1) {
    const head = [];
    for (let k = 0, n = 1 + rnd(5); k < n; k += 1) {
      if (rnd(4) === 0) { head.push(lines[rnd(lines.length - 1)]); continue; }
      let b = `${words[rnd(words.length)]}${rnd(50)}: ${vals[rnd(vals.length)]}`;
      for (let j = rnd(3); j > 0; j -= 1) b += `\n${['  - ', '\t', '    k: '][rnd(3)]}${vals[1 + rnd(vals.length - 1)]}`;
      head.push(b);
    }
    disk.put('notas/Decisão.md', clean.replace('verificacao:', () => `${head.join('\n')}\nverificacao:`));
    const s = await open(disk);
    s.store.updateNote(ids.target, { content: `<p>${i}</p>` });
    await s.save();
    const t = disk.text('notas/Decisão.md');
    assert.ok(t.includes(`\n${head.join('\n')}\nverificacao: `), `caso ${i}\n${head.join('\n')}\n=>\n${t}`);
    assert.equal((await (await open(disk)).save()).written, 0, `caso ${i}, de novo`);
  }
});

test('DES-23 variações de escrita que a ferramenta já entende não são tratadas como desconhecidas', async () => {
  const { disk, ids, } = await base();
  for (const [v, lane] of [['em andamento', 'inprogress'], ['CONCLUIDO', 'done'], ['feito', 'done'], ['"Bloqueado"', 'blocked'], ['a fazer', 'todo'], ['Backlog', 'todo'], ['', 'todo']]) {
    const d = disk.copy();
    d.edit('notas/Decisão.md', (t) => t.replace(/^status: .*$/m, `status: ${v} `));
    const n = (await open(d)).store.getNote(ids.target);
    assert.equal(n.laneId, lane, v);
    assert.equal(n.extras, undefined, v);
  }
  const d = disk.copy();
  d.edit('projetos/Portal/_projeto.md', (t) => t.replace(/^prioridade: .*$/m, 'prioridade: ALTA').replace(/^esforco: .*$/m, 'esforco: ""'));
  d.edit('pessoas/Ana/_pessoa.md', (t) => t.replace('cargo:', 'tipo_pessoa: Mentor\ncargo:'));
  d.edit('candidatos/Bia.md', (t) => t.replace(/^etapa: .*$/m, 'etapa: Aprovado em entrevista'));
  const { store } = await open(d);
  assert.equal(store.getProject(ids.project).priority, 'high');
  assert.equal(store.getPerson(ids.person).kind, 'mentor');
  assert.equal(store.data.candidates[0].stage, 'approved');
  for (const x of [store.getProject(ids.project), store.getPerson(ids.person), store.data.candidates[0]]) assert.equal(x.extras, undefined);
});

test('DES-24 arquivo com BOM, fim de linha do Windows e campo repetido', async () => {
  const { disk, ids } = await base();
  disk.edit('notas/Decisão.md', (t) => `\ufeff${t.replace('verificacao:', 'cliente: A\ncliente: B\nverificacao:').replace(/\n/g, '\r\n')}`);
  const s = await open(disk);
  assert.deepEqual(s.store.getNote(ids.target).extras.head, ['cliente: A', 'cliente: B']);
  s.store.updateNote(ids.target, { content: '<p>x</p>' });
  await s.save();
  assert.match(disk.text('notas/Decisão.md'), /\ncliente: A\ncliente: B\nverificacao: /);
});

test('DES-25 campo muito grande não é cortado', async () => {
  const { disk, ids } = await base();
  const big = `dados: ${'á1'.repeat(150000)}`;
  disk.edit('notas/Decisão.md', (t) => t.replace('verificacao:', `${big}\nverificacao:`));
  const s = await open(disk);
  s.store.updateNote(ids.target, { title: 'Outro título' });
  await s.save();
  assert.ok(disk.text('notas/Outro título.md').includes(`\n${big}\n`));
});

test('DES-26 excluir a pasta inteira e restaurar: pasta, caderno e notas voltam com tudo', async () => {
  const { disk, ids, F } = await futureDisk();
  let s = await open(disk);
  s.store.deleteFolder(s.store.folders[0].id);
  await s.save();
  for (const p of [F.folder, F.notebook, F.note]) assert.ok(!disk.files.has(p), p);
  s = await open(disk);
  const entry = s.store.trashEntries()[0];
  s.store.restoreFromTrash(entry.item.id);
  await s.save();
  for (const p of [F.folder, F.notebook, F.note]) keepsHead(disk.text(p));
  assert.match(disk.text(F.folder), /Texto da pasta\./);
  assert.ok(s.store.getNote(ids.note));
});

test('DES-27 mudar o nome de squad, cargo e tipo leva a mudança a quem usa, sem perder os campos deles', async () => {
  const { disk, F } = await futureDisk();
  const s = await open(disk);
  const { store } = s;
  store.updateSquad(store.catalogByName('squads', 'CX').id, { name: 'CX Raios', childIds: store.catalogByName('squads', 'CX').roleIds });
  store.updateCargo(store.catalogByName('cargos', 'Engenheiro').id, { name: 'Engenheira', childIds: store.catalogByName('cargos', 'Engenheiro').levelIds });
  store.renameType('people', store.typeByName('people', 'Elogio').id, 'Reconhecimento');
  await s.save();
  assert.match(disk.text(F.person), /^squad: "CX Raios"$/m);
  assert.match(disk.text(F.person), /^cargo: "Engenheira"$/m);
  keepsHead(disk.text(F.person));
  assert.match(disk.text(F.annotation), /^tipo_anotacao: "Reconhecimento"$/m);
  keepsHead(disk.text(F.annotation));
  for (const p of ['pessoas/_squads.md', 'pessoas/_cargos.md']) assert.match(disk.text(p), /; cor: azul; dono: Ana; verificacao_extras/, p);
});

test('DES-28 arquivar, reativar, vincular caderno e mudar status mantêm campos e valores', async () => {
  const { disk, ids, F } = await futureDisk();
  const s = await open(disk);
  const { store } = s;
  const nb = store.notebooks[0].id;
  store.archivePerson(ids.person);
  store.reactivatePerson(ids.person);
  store.setLinkedNotebooks(ids.person, [nb]);
  store.archiveProject(ids.project);
  store.reactivateProject(ids.project);
  store.setProjectNotebooks(ids.project, [nb]);
  store.setProjectLane(ids.project, 'done');
  store.updateNote(ids.note, { laneId: 'done', dueDate: '2027-01-10', pinned: 1 });
  await s.save();
  keepsHead(disk.text(F.person));
  assert.match(disk.text(F.person), /^tipo_pessoa: fornecedor$/m);
  keepsHead(disk.text(F.project));
  assert.match(disk.text(F.project), /^status: Concluído$[\s\S]*^prioridade: urgentissima$/m);
  assert.match(disk.text(F.note), /^vence_em: 2027-01-10$/m);
  keepsHead(disk.text(F.note));
});

test('DES-29 o que é criado a partir de um item não herda os campos desconhecidos dele', async () => {
  const { disk, ids } = await futureDisk();
  const s = await open(disk);
  s.store.saveAsTemplate(ids.note, { name: 'Modelo novo' });
  const { person } = s.store.setCandidateStage(s.store.data.candidates[0].id, 'hired');
  s.store.createNote({ title: 'Nota nova' });
  await s.save();
  for (const p of ['modelos/Modelo novo.md', `pessoas/${person.name}/_pessoa.md`, 'notas/Nota nova.md']) assert.doesNotMatch(disk.text(p), /cliente|verificacao_extras/, p);
  // Substituir um modelo que já existe muda o conteúdo dele, não os campos.
  const t = s.store.templateByName('Ata padrão');
  s.store.saveAsTemplate(ids.target, { name: 'Ata padrão', replaceId: t.id });
  s.store.renameTemplate(t.id, 'Ata geral');
  await s.save();
  keepsHead(disk.text('modelos/Ata geral.md'));
});

test('DES-30 exportar e importar em outra pasta: os campos das notas e dos modelos vão junto', async () => {
  const { disk, ids } = await futureDisk();
  const { store } = await open(disk);
  const text = new Serializer().serialize(store.snapshot());
  const other = await open(new Disk());
  const { data } = importInto(other.store.data, sanitizeData(JSON.parse(text)));
  other.store.load(data);
  assert.deepEqual(other.store.getNote(ids.note).extras.head, HEAD);
  assert.deepEqual(other.store.data.templates[0].extras.head, HEAD);
  assert.equal(unknownValue(other.store.getNote(ids.target), 'laneId'), 'Em revisão');
});

test('DES-31 controle danificado ou com tipos trocados não derruba a abertura nem apaga campos', async () => {
  for (const bad of ['{quebrado', '[]', '"x"', 'null', '{"versao":"nove","versao_minima":-1,"excluidas":{},"lixeira":"x","ordem":[1],"app":5}']) {
    const { disk, ids, F } = await futureDisk();
    disk.put('notas/_controle.json', bad);
    const s = await open(disk);
    assert.equal(s.store.notes.length, 2, bad);
    s.store.updateNote(ids.note, { content: '<p>x</p>' });
    await s.save();
    keepsHead(disk.text(F.note));
    assert.equal(typeof JSON.parse(disk.text('notas/_controle.json')).versao, 'number', bad);
  }
});

test('DES-32 abrir pelo cache do navegador: uma leitura guardada pela versão anterior ganha os campos', async () => {
  const { disk, ids, F } = await futureDisk();
  const text = disk.text(F.note);
  const rel = F.note.slice('notas/'.length);
  const f = { path: rel, mtime: 1, text };
  readVault({ files: [f] });
  const { extras, ...old } = f.parsed;
  assert.ok(extras);
  const again = { path: rel, mtime: 1, text, parsed: { ...old, v: 2 } };
  const { data } = readVault({ files: [again] });
  assert.deepEqual(data.notes.find((n) => n.id === ids.note).extras.head, HEAD);
  assert.equal(again.parsed.content, old.content);
  // A conferência da pasta percebe quando só um campo desconhecido mudou.
  const n = data.notes[0];
  const changed = { ...n, extras: { head: ['cliente: outro'] } };
  assert.deepEqual(diffLoad(new Map([[n.id, n]]), { data: { notes: [changed] } }).changed, [changed]);
  assert.deepEqual(diffLoad(new Map([[n.id, n]]), { data: { notes: [{ ...n }] } }).changed, []);
});

test('DES-33 falha ao gravar no meio: tentar de novo grava, com os campos', async () => {
  const { disk, ids, F } = await futureDisk();
  const s = await open(disk);
  const { backend } = s.storage.notes;
  const apply = backend.apply;
  s.store.updateNote(ids.note, { content: '<p>depois da falha</p>' });
  backend.apply = async () => { throw new Error('sem permissão'); };
  await assert.rejects(s.save());
  backend.apply = apply;
  await s.save();
  assert.match(disk.text(F.note), /depois da falha/);
  keepsHead(disk.text(F.note));
});

test('DES-34 mudar e voltar ao que era: o arquivo termina com o conteúdo certo', async () => {
  const { disk, ids, F } = await futureDisk();
  const s = await open(disk);
  const before = s.store.getNote(ids.note);
  s.store.updateNote(ids.note, { content: '<p>meio</p>' });
  await s.save();
  assert.match(disk.text(F.note), /meio/);
  // O mesmo objeto de antes volta (como no Desfazer): tem que ser gravado de novo.
  s.store.replaceNote(before);
  await s.save();
  assert.doesNotMatch(disk.text(F.note), /meio/);
  assert.match(disk.text(F.note), /## Pauta/);
  keepsHead(disk.text(F.note));
});

test('DES-35 arquivo editado por fora continua ganhando data nova, com e sem campos desconhecidos', async () => {
  const { disk, ids, F } = await futureDisk();
  const first = (await open(disk)).store.getNote(ids.note).updatedAt;
  disk.edit(F.note, (t) => t.replace('## Pauta', '## Pauta nova'));
  const s = await open(disk);
  assert.ok(s.store.getNote(ids.note).updatedAt > first);
  assert.equal((await s.save()).written, 1);
  keepsHead(disk.text(F.note));
  assert.equal((await (await open(disk)).save()).written, 0);
});

test('DES-36 arquivos novos por fora e arquivos apagados por fora continuam funcionando', async () => {
  const { disk, ids, F } = await futureDisk();
  const a = await computer(disk, 'Mac', '2026-12-26T10:00:00Z');
  disk.put('notas/Criada fora.md', 'texto simples');
  disk.files.delete(F.note);
  await a.p.checkExternal();
  assert.ok(a.store.notes.some((n) => n.title === 'Criada fora'));
  assert.equal(a.store.getNote(ids.note), null);
  assert.ok(await a.save());
  const c = JSON.parse(disk.text('notas/_controle.json'));
  assert.ok(c.excluidas.some((t) => t.id === ids.note && t.kind === 'note'), 'a exclusão feita por fora é gravada');
  assert.ok(c.excluidas.some((t) => t.kind === 'coisaNova'));
  a.done();
});

test('DES-37 10 mil notas com campos desconhecidos: ler e montar em menos de 4 s, e mudar uma grava uma', async () => {
  const at = '2026-12-20T10:00:00.000Z';
  const notes = Array.from({ length: 10000 }, (_, i) => ({ id: `n${i}`, title: `Nota ${i}`, content: `<p>texto ${i}</p>`, tags: [], tasks: [], dueDate: null, pinned: null, laneId: 'todo', notebookId: null, folderId: null, createdAt: at, updatedAt: at, completedAt: null, updatedBy: '', extras: { head: [`cliente: ${i}`] } }));
  const disk = new Disk();
  for (const [p, t] of buildLayout({ folders: [], notebooks: [], notes }).files) disk.put(`notas/${p}`, t);
  const t0 = performance.now();
  const s = await open(disk);
  s.store.updateNote('n5000', { content: '<p>mudei</p>' });
  const w = await s.save();
  const ms = performance.now() - t0;
  assert.equal(w.written, 1);
  assert.match(disk.text('notas/Nota 5000.md'), /^cliente: 5000$/m);
  assert.ok(ms < 4000, `${Math.round(ms)} ms`);
});
