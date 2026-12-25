// O que esta versão não conhece nos arquivos fica guardado: campos, valores, seções, linhas, chaves
// do controle e arquivos escritos por uma versão mais nova (inventada aqui) ou à mão.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { sanitizeData } from '../../src/core/model.js';
import { Persistence, Serializer } from '../../src/app/persistence.js';
import { open, base, futureDisk, diffOf, keepsHead } from './pasta-futura.mjs';
import { merge, importInto } from '../../src/core/merge.js';
import { parseFrontMatter } from '../../src/core/vault.js';
import {
  headExtras, cleanExtras, foreignLines, withForeign, bodyExtras, unknownValue, splitControl, joinControl, mergeExtras, dataVersions, hoist, keepExtras,
} from '../../src/core/unknown.js';

test('DES-01 pasta sem nada desconhecido: arquivos idênticos e nada é regravado', async () => {
  const { disk } = await base();
  const all = Object.values(disk.dump()).join('\n');
  assert.doesNotMatch(all, /verificacao_extras|outros_dados|versao_minima/);
  const s = await open(disk);
  assert.equal(s.store.data.unknown, undefined);
  assert.equal(s.store.data.version, 1);
  assert.deepEqual([s.store.notes, s.store.people].flat().filter((x) => x.extras), []);
  const before = disk.dump();
  const w = await s.save();
  assert.deepEqual([w.written, w.removed], [0, 0]);
  assert.deepEqual(disk.dump(), before);
});

test('DES-02 abrir e gravar uma pasta da versão mais nova não muda nenhum byte', async () => {
  const { disk } = await futureDisk();
  const before = disk.dump();
  const s = await open(disk);
  assert.equal(s.store.notes.length, 2, 'arquivos com sublinhado não viram notas');
  assert.equal(s.store.data.templates.length, 1);
  assert.equal(s.store.data.candidates.length, 1);
  assert.equal(s.store.folders.length, 1);
  assert.deepEqual(dataVersions(s.store.data), { version: 3, minimum: 1 });
  const w = await s.save();
  assert.deepEqual(diffOf(before, disk.dump()), []);
  assert.deepEqual([w.written, w.removed], [0, 0]);
});

test('DES-03 mudar um item guarda o que ele tem de desconhecido e não toca nos outros', async () => {
  const { disk, ids, F } = await futureDisk();
  const cases = [
    [F.note, (st) => st.updateNote(ids.note, { content: '<p>novo</p>' }), [F.note]],
    [F.target, (st) => st.updateNote(ids.target, { content: '<p>novo</p>' }), [F.target]],
    [F.person, (st) => st.updatePerson(ids.person, { papel: 'Dev' }), [F.person]],
    [F.annotation, (st) => st.updateAnnotation(st.data.annotations[0].id, { content: '<p>novo</p>' }), [F.annotation]],
    [F.project, (st) => st.updateProject(ids.project, { description: '<p>novo</p>', priority: 'medium' }), [F.project]],
    [F.projectNote, (st) => st.updateProjectNote(st.data.projectNotes[0].id, { content: '<p>novo</p>' }), [F.projectNote]],
    [F.candidate, (st) => st.updateCandidate(st.data.candidates[0].id, { phone: '11 99999-0000' }), [F.candidate]],
  ];
  for (const [path, act, want] of cases) {
    const d = disk.copy();
    const before = d.dump();
    const s = await open(d);
    act(s.store);
    await s.save();
    assert.deepEqual(diffOf(before, d.dump()), want, path);
    keepsHead(d.text(path));
    // Gravado por esta versão, continua conferindo: abrir de novo não muda nada.
    const again = d.dump();
    await (await open(d)).save();
    assert.deepEqual(diffOf(again, d.dump()), [], `${path}, de novo`);
    const vals = [...before[path].matchAll(/^(status|vence_em|tipo_pessoa|prioridade|impacto|etapa): .*$/gm)].map((m) => m[0]);
    for (const v of vals) assert.ok(d.text(path).includes(`\n${v}\n`), `${path}: ${v}`);
  }
});

test('DES-04 seção e texto do cadastro da pessoa e da pasta', async () => {
  const { disk, ids, F } = await futureDisk();
  const s = await open(disk);
  s.store.toggleTopic(ids.person, 0, true);
  s.store.addTopic(ids.person, 'Outro assunto', '2026-12-25');
  s.store.renameFolder(s.store.folders[0].id, 'Trabalho novo');
  await s.save();
  const p = disk.text(F.person);
  assert.match(p, /## Próxima conversa\n\n- \[x\] Férias.*\n- \[ \] Outro assunto.*\n\n## Metas\n\n- certificação\n\nTexto livre\.\n/);
  const f = disk.text('notas/Trabalho novo/_pasta.md');
  keepsHead(f);
  assert.match(f, /Texto da pasta\.\n/);
  keepsHead(disk.text('notas/Trabalho novo/Projeto X/Ata.md'));
  keepsHead(disk.text('notas/Trabalho novo/Projeto X/_caderno.md'));
  // Sem assuntos, a seção some e o resto fica.
  const s2 = await open(disk);
  s2.store.deleteTopic(ids.person, 1);
  s2.store.deleteTopic(ids.person, 0);
  await s2.save();
  assert.doesNotMatch(disk.text(F.person), /Próxima conversa/);
  assert.match(disk.text(F.person), /uma por arquivo\.\n\n## Metas\n\n- certificação/);
  assert.equal((await (await open(disk)).save()).written, 0);
});

test('DES-05 listas: dados no comentário e linhas soltas continuam com o item', async () => {
  const { disk } = await futureDisk();
  const s = await open(disk);
  const { store } = s;
  store.updateSquad(store.catalogByName('squads', 'CX').id, { name: 'CX Raios', childIds: [store.catalogByName('roles', 'Dev').id], newChildren: ['QA'] });
  store.renameType('people', store.typeByName('people', 'Conquista').id, 'Vitória');
  store.updateMilestone('releases', store.data.releases[0].id, { name: 'R1.1' });
  store.renameExpectation(store.expectations[0].id, 'Entrega com autonomia');
  store.createProfile('Designer');
  store.createProfile('SRE');
  await s.save();
  const line = (p, name) => disk.text(p).split('\n').find((l) => l.includes(` ${name} <!--`));
  for (const [p, name] of [['pessoas/_squads.md', 'CX Raios'], ['pessoas/_tipos.md', 'Vitória'], ['projetos/_releases.md', 'R1.1'], ['pessoas/_expectativas.md', 'Entrega com autonomia'], ['candidatos/_perfis.md', 'QA']]) {
    assert.match(line(p, name), /; cor: azul; dono: Ana; verificacao_extras: \w+ -->$/, p);
  }
  assert.match(disk.text('pessoas/_squads.md'), /\n- Dev\n- QA\n\n### Observação do squad\nlinha solta\n/);
  assert.match(disk.text('pessoas/_tipos.md'), /-->\n+prefácio\n/);
  assert.match(disk.text('pessoas/_tipos.md'), /- Vitória .*\n\n## Grupo novo\n\ntexto do grupo\n/);
  assert.match(disk.text('pessoas/_expectativas.md'), /^## Engenheiro <!-- id: [\w-]+; trilha: técnica -->$/m);
  const again = disk.dump();
  await (await open(disk)).save();
  assert.deepEqual(diffOf(again, disk.dump()), []);
  // O item de cima saiu: a linha solta vai para o fim, não some.
  const s2 = await open(disk);
  s2.store.deleteType('people', s2.store.typeByName('people', 'Vitória').id);
  await s2.save();
  assert.match(disk.text('pessoas/_tipos.md'), /## Grupo novo\n\ntexto do grupo\n$/);
});

test('DES-06 controle: chaves, marcas e Lixeira de tipos desconhecidos', async () => {
  const { disk, ids } = await futureDisk();
  const s = await open(disk);
  assert.equal(s.store.trashEntries().length, 0, 'não aparece na Lixeira desta versão');
  s.store.deleteNote(ids.target);
  s.store.createNote({ title: 'Mais uma' });
  await s.save();
  const c = JSON.parse(disk.text('notas/_controle.json'));
  assert.equal(c.versao, 3);
  assert.deepEqual(c.regras, [{ se: 'x' }]);
  assert.deepEqual(c.ordem.quadros, ['q1']);
  assert.deepEqual(c.excluidas.map((t) => t.kind).sort(), ['coisaNova', 'note']);
  assert.deepEqual(c.lixeira.map((t) => t.kind).sort(), ['coisaNova', 'note']);
  assert.deepEqual(c.lixeira.find((t) => t.kind === 'coisaNova').item, { id: 'z2', x: 1 });
  assert.ok(disk.files.has('notas/_novidade.md') && disk.files.has('notas/_quadros/Q1.md') && disk.files.has('modelos/_novidade.md') && disk.files.has('lembretes/a.md'));
});

test('DES-07 Lixeira, restaurar, desfazer, mover e renomear mantêm os campos', async () => {
  const { disk, ids, F } = await futureDisk();
  let s = await open(disk);
  s.store.deleteNote(ids.note);
  s.store.deleteAnnotation(s.store.data.annotations[0].id);
  s.store.deleteCandidate(s.store.data.candidates[0].id);
  await s.save();
  assert.ok(!disk.files.has(F.note));
  s = await open(disk);
  for (const e of s.store.trashEntries()) s.store.restoreFromTrash(e.item.id);
  await s.save();
  keepsHead(disk.text(F.note));
  keepsHead(disk.text(F.annotation));
  keepsHead(disk.text(F.candidate));
  assert.match(disk.text(F.candidate), /^etapa: teste-pratico$/m);
  s = await open(disk);
  s.store.updateNote(ids.note, { title: 'Ata final', notebookId: null, folderId: null });
  s.store.updatePerson(ids.person, { name: 'Ana Maria' });
  s.store.updateProject(ids.project, { title: 'Portal novo' });
  s.store.archivePerson(ids.person);
  s.store.undo();
  await s.save();
  keepsHead(disk.text('notas/Ata final.md'));
  keepsHead(disk.text('pessoas/Ana Maria/_pessoa.md'));
  keepsHead(disk.text(F.annotation.replace('/Ana/', '/Ana Maria/')));
  keepsHead(disk.text('projetos/Portal novo/_projeto.md'));
  assert.match(disk.text('projetos/Portal novo/_projeto.md'), /^prioridade: urgentissima$/m);
});

test('DES-08 valor desconhecido: a tela sabe qual é, e ele só sai quando outro é escolhido', async () => {
  const { disk, ids, F } = await futureDisk();
  const s = await open(disk);
  const { store } = s;
  assert.equal(unknownValue(store.getNote(ids.target), 'laneId'), 'Em revisão');
  assert.equal(unknownValue(store.getNote(ids.target), 'dueDate'), 'trimestre-1');
  assert.equal(unknownValue(store.getProject(ids.project), 'impact'), 'enorme');
  assert.equal(unknownValue(store.getPerson(ids.person), 'kind'), 'fornecedor');
  assert.equal(unknownValue(store.getNote(ids.note), 'laneId'), '');
  assert.equal(unknownValue(null, 'laneId'), '');
  store.updateNote(ids.target, { laneId: 'inprogress' });
  store.updateNote(ids.target, { laneId: 'todo' });
  store.updateProject(ids.project, { priority: 'high' });
  store.updatePerson(ids.person, { kind: 'mentor' });
  store.setCandidateStage(store.data.candidates[0].id, 'offer');
  await s.save();
  assert.match(disk.text(F.target), /^status: Backlog$/m, 'voltar ao padrão é uma escolha');
  assert.match(disk.text(F.target), /^vence_em: trimestre-1$/m);
  assert.match(disk.text(F.project), /^prioridade: alta$/m);
  assert.match(disk.text(F.project), /^impacto: "enorme"$/m);
  assert.match(disk.text(F.person), /^tipo_pessoa: mentor$/m);
  assert.doesNotMatch(disk.text(F.person), /fornecedor/);
  assert.match(disk.text(F.candidate), /^etapa: proposta$/m);
  keepsHead(disk.text(F.project));
  store.undo();
  await s.save();
  assert.match(disk.text(F.candidate), /^etapa: teste-pratico$/m, 'desfazer traz de volta');
});

test('DES-09 campo escrito à mão: fica, e o arquivo ganha data e verificação uma vez só', async () => {
  const { disk, ids } = await base();
  disk.edit('notas/Decisão.md', (t) => t.replace('verificacao:', 'cliente: Cartões\nverificacao:').replace(/\n/g, '\r\n'));
  disk.edit('pessoas/_papeis.md', (t) => t.replace(/^(- Dev .*) -->$/m, '$1; cor: verde -->'));
  const s = await open(disk);
  assert.deepEqual(s.store.getNote(ids.target).extras, { head: ['cliente: Cartões'] });
  assert.equal((await s.save()).written, 2);
  assert.match(disk.text('notas/Decisão.md'), /^cliente: Cartões\nverificacao: \w+\nverificacao_extras: \w+$/m);
  assert.match(disk.text('pessoas/_papeis.md'), /; cor: verde; verificacao_extras/);
  assert.equal((await (await open(disk)).save()).written, 0);
  // Apagado à mão: também conta como mudança de fora.
  disk.edit('notas/Decisão.md', (t) => t.replace('cliente: Cartões\n', ''));
  const s2 = await open(disk);
  const old = s.store.getNote(ids.target).updatedAt;
  assert.ok(s2.store.getNote(ids.target).updatedAt > old);
  assert.equal(s2.store.getNote(ids.target).extras, undefined);
  await s2.save();
  assert.doesNotMatch(disk.text('notas/Decisão.md'), /extras|cliente/);
});

test('DES-10 dois computadores mudam o mesmo item: ficam os campos dos dois', async () => {
  const mk = (extras, updatedAt, more = {}) => sanitizeData({ format: 'notas-workflow', notes: [{ id: 'n1', title: 'A', content: '<p>x</p>', laneId: 'todo', createdAt: '2026-12-01T00:00:00.000Z', updatedAt, extras, ...more }] });
  const base0 = new Map([['n1', '2026-12-01T00:00:00.000Z']]);
  const a = mk({ head: ['cliente: A', 'cor: azul'] }, '2026-12-02T00:00:00.000Z');
  const b = mk({ head: ['cliente: B', 'dono: Bia'], json: { x: 1 } }, '2026-12-03T00:00:00.000Z');
  b.unknown = { notas: { versao: 3 } };
  const { data } = merge(a, b, { base: base0, now: Date.parse('2026-12-04T00:00:00.000Z') });
  assert.deepEqual(data.notes[0].extras, { head: ['cliente: B', 'dono: Bia', 'cor: azul'], json: { x: 1 } });
  assert.deepEqual(data.unknown, { notas: { versao: 3 } });
  // Textos diferentes: a cópia "versão de" é a do outro lado, com os campos dela.
  const c = mk({ head: ['cor: azul'] }, '2026-12-03T00:00:00.000Z', { content: '<p>meu</p>', tasks: [{ text: 'minha', done: false }] });
  const d = mk({ head: ['dono: Bia'] }, '2026-12-02T00:00:00.000Z', { content: '<p>dele</p>', tasks: [{ text: 'dele', done: false }] });
  const r = merge(c, d, { base: base0, now: Date.parse('2026-12-04T00:00:00.000Z') });
  const copy = r.data.notes.find((n) => n.id !== 'n1');
  assert.equal(copy.content, '<p>dele</p>');
  assert.deepEqual(copy.extras, { head: ['dono: Bia'] });
  assert.deepEqual(r.data.notes.find((n) => n.id === 'n1').extras.head, ['cor: azul', 'dono: Bia']);
  assert.equal(mergeExtras(a.notes[0], { id: 'n1' }), a.notes[0]);
  // Importar não apaga o que já está guardado aqui.
  const imp = importInto({ ...a, unknown: { notas: { keys: { k: 1 } } } }, { ...b, unknown: { notas: { keys: { k: 2 } }, modelos: { versao: 3 } } }).data.unknown;
  assert.deepEqual(imp, { notas: { keys: { k: 1 } }, modelos: { versao: 3 } });
});

test('DES-11 JSON de uma versão mais nova (exportação e só navegador): ida e volta', () => {
  const raw = {
    format: 'notas-workflow', version: 3, quadros: [{ id: 'q' }],
    notes: [{ id: 'n1', title: 'A', content: '', laneId: 'review', cliente: 'X', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }],
    deleted: [{ id: 'z', kind: 'coisaNova', deletedAt: '2026-12-01T00:00:00.000Z' }],
    trash: [{ kind: 'folder', por: 'Ana', item: { id: 'f', name: 'F', icone: 'x' }, children: [{ id: 'n2', title: 'B', laneId: 'todo', cliente: 'Y' }, null], deletedAt: '2026-12-01T00:00:00.000Z' }],
  };
  const d = sanitizeData(raw);
  assert.equal(d.version, 3);
  assert.deepEqual(d.notes[0].extras.json, { cliente: 'X', laneId: 'review' });
  assert.equal(unknownValue(d.notes[0], 'laneId'), 'review');
  assert.deepEqual(d.unknown.dados.keys, { quadros: [{ id: 'q' }] });
  assert.equal(d.unknown.dados.deleted[0].kind, 'coisaNova');
  assert.equal(d.trash[0].por, 'Ana');
  assert.deepEqual(d.trash[0].item.extras.json, { icone: 'x' });
  assert.deepEqual(d.trash[0].children[0].extras.json, { cliente: 'Y' });
  const snap = JSON.parse(JSON.stringify(new NotesStore(d).snapshot()));
  assert.equal(snap.version, 3);
  assert.deepEqual(sanitizeData(snap).notes, d.notes, 'gravar e ler de novo dá o mesmo');
  // Um JSON comum, com restos quaisquer, continua sendo limpo como antes.
  assert.equal(sanitizeData({ ...raw, version: 1 }).notes[0].extras, undefined);
  // A versão que já conhece a propriedade traz de volta para o lugar.
  assert.deepEqual(hoist('notes', { id: 'n', extras: { json: { attachments: [1], y: 2 } } }), { id: 'n', attachments: [1], extras: { json: { y: 2 } } });
  assert.deepEqual(keepExtras('notes', { id: 'n' }, { id: 'n' }), { id: 'n' });
});

test('DES-12 texto hostil ou quebrado não estraga o arquivo', () => {
  assert.equal(cleanExtras('x'), null);
  assert.equal(cleanExtras({ head: ['a: 1\n---\nb: 2', 5], values: [{ f: 'x', k: 'y', raw: 'a\nb' }, null], meta: ['a: 1 --> <script>', 'b; c'], kids: { Dev: '<script>' }, json: [] }), null);
  assert.deepEqual(headExtras('---\nid: a\nx: <img src=x onerror=alert(1)>\n---\n', new Set(['id'])), { head: ['x: <img src=x onerror=alert(1)>'] });
  assert.equal(headExtras('sem cabeçalho', new Set()), null);
  assert.equal(headExtras('---\nx: 1', new Set()), null);
  assert.deepEqual(headExtras('---\noutros_dados: {"a":1}\nx: 1\nx: 2\n\n---\n', new Set()), { head: ['x: 1', 'x: 2'], json: { a: 1 } });
  assert.equal(headExtras('---\noutros_dados: {quebrado\n---\n', new Set()), null);
  assert.deepEqual(parseFrontMatter('---\ntags:\n  - "a b"\n  - c\nid: x\n---\n').meta, { tags: ['a b', 'c'], id: 'x' });
  assert.deepEqual(bodyExtras('Frase.\n', /^Frase/), {});
  assert.deepEqual(bodyExtras('antes\n## Próxima conversa\n- a\nsolta\n', /^Frase/, /^## Próxima conversa$/), { before: 'antes', after: 'solta' });
  assert.equal(withForeign('# L\n', []), '# L\n');
  assert.deepEqual(foreignLines(''), []);
  assert.deepEqual(splitControl(null, []), { ctl: {}, unknown: null });
  assert.deepEqual(joinControl({ a: 1 }, { keys: { a: 2, b: 3 }, minimo: 9 }), { a: 1, versao_minima: 9, b: 3 });
});

test('DES-13 só leitura: as ações param e a nota aberta não se perde', async () => {
  const { disk, ids } = await base();
  disk.edit('notas/_controle.json', (t) => JSON.stringify({ ...JSON.parse(t), versao: 5, versao_minima: 5 }));
  const s = await open(disk);
  assert.equal(dataVersions(s.store.data).minimum, 5);
  const said = [];
  s.store.lock('só leitura', (m) => said.push(m));
  s.store.lock('de novo');
  const note = s.store.getNote(ids.note);
  assert.equal(s.store.updateNote(ids.note, { title: 'x' }), note);
  assert.throws(() => s.store.createNote({ title: 'x' }), StoreError);
  assert.throws(() => s.store.deletePerson ? s.store.deletePerson(ids.person) : s.store.archivePerson(ids.person), StoreError);
  assert.throws(() => s.store.undo(), StoreError);
  assert.equal(said.length, 4);
  assert.equal(s.store.pinnedNotes().length, 0, 'ler continua funcionando');
  assert.ok(s.store.snapshot());
});

test('DES-14 situações, assuntos e anexos com dados a mais; diário e JSON completo', async () => {
  const { disk, ids } = await base();
  const F = { note: disk.find(/Ata\.md$/), person: 'pessoas/Ana/_pessoa.md' };
  let s = await open(disk);
  const exp = s.store.expectations[0].id;
  disk.edit(F.note, (t) => t.replace(/(anexado: [^ ]+) -->/, '$1; origem: e-mail -->'));
  disk.edit(F.person, (t) => t.replace(/(desde: 2026-12-20) -->/, '$1; prioridade: alta -->').replace('arquivada:', `expectativas: [["${exp}","superou"]]\narquivada:`));
  s = await open(disk);
  assert.equal(s.store.getPerson(ids.person).growth[exp].raw, 'superou');
  assert.equal(s.store.growthOf(ids.person).current.items[0].state, '');
  s.store.renameAttachment(ids.note, `${ids.note}/plano.xlsx`, 'Plano 2027');
  s.store.toggleTopic(ids.person, 0, true);
  s.store.renameTopic(ids.person, 0, 'Férias de julho');
  await s.save();
  assert.match(disk.text(F.note), /\[Plano 2027\.xlsx\].*; origem: e-mail -->/);
  assert.match(disk.text(F.person), /- \[x\] Férias de julho <!-- desde: 2026-12-20; prioridade: alta -->/);
  assert.match(disk.text(F.person), /"superou"/);
  s.store.setGrowthState(ids.person, exp, 'ok');
  await s.save();
  assert.match(disk.text(F.person), /"atende"/);
  s.store.undo();
  await s.save();
  assert.match(disk.text(F.person), /"superou"/);
  assert.equal((await (await open(disk)).save()).written, 0);

  const f = await futureDisk();
  const { store } = await open(f.disk);
  const text = new Serializer().serialize(store.snapshot());
  const back = sanitizeData(JSON.parse(text));
  assert.equal(back.version, 3);
  assert.deepEqual(back.unknown, JSON.parse(JSON.stringify(store.data.unknown)));
  assert.deepEqual(back.notes.find((n) => n.id === f.ids.note).extras, store.getNote(f.ids.note).extras);
  const p = new Persistence(store, { kind: 'teste' });
  p.journal.add(f.ids.note);
  assert.deepEqual(sanitizeData(p.journalEntry()).notes[0].extras, store.getNote(f.ids.note).extras);
  clearTimeout(p.cacheTimer);
});
