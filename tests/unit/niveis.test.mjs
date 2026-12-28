// O que se espera de cada nível (NIV-*).
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotesStore } from '../../src/core/store.js';
import { emptyData, sanitizeData } from '../../src/core/model.js';
import { merge } from '../../src/core/merge.js';
import { hash } from '../../src/core/vault.js';
import { personFile, buildPeopleLayout, readPeople } from '../../src/core/people-vault.js';
import { expectationsFile, readExpectationsFile } from '../../src/core/expectations.js';

function setup() {
  const s = new NotesStore(emptyData(), { device: 'Mac' });
  const eng = s.createCargo({ name: 'Engenheiro', newChildren: ['Júnior', 'Pleno', 'Sênior'] }).item;
  const [jr, pl, sr] = eng.levelIds;
  const des = s.createCargo({ name: 'Designer', childIds: [pl, sr] }).item;
  const p = s.createPerson({ name: 'Ana', cargo: 'engenheiro', nivel: 'pleno' }).person;
  return { s, eng, des, jr, pl, sr, id: p.id };
}
const back = (s, prev = null) => { const b = buildPeopleLayout(s.data); return readPeople({ files: [...b.files].filter(([p]) => p.endsWith('.md')).map(([path, text]) => ({ path, text, mtime: Date.now() })), dirs: [...b.dirs], prev }).data; };
const texts = (part) => part.items.map((e) => e.text);

test('NIV-01 sem expectativas nem situações, nada muda nos arquivos', () => {
  const { s, id } = setup();
  assert.equal(buildPeopleLayout(s.data).files.has('_expectativas.md'), false);
  assert.doesNotMatch(personFile(s.getPerson(id)), /expectativas/);
  assert.match(personFile(s.getPerson(id)), new RegExp(`verificacao: ${hash(['pessoa', 'Ana', 'engenheiro', 'pleno', '', '', '', ''].join('\u0001'))}\n`));
});

test('NIV-02 o mesmo nível em dois cargos; nível atual e próximo pela ordem do cargo; último nível', () => {
  const { s, eng, des, pl, sr, id } = setup();
  s.addExpectation(eng.id, pl, 'Resolve sozinho'); s.addExpectation(eng.id, sr, 'Puxa decisões'); s.addExpectation(des.id, pl, 'Pesquisa');
  let g = s.growthOf(id);
  assert.deepEqual([g.current.level.name, texts(g.current), g.next.level.name, texts(g.next)], ['Pleno', ['Resolve sozinho'], 'Sênior', ['Puxa decisões']]);
  s.updatePerson(id, { cargo: 'Designer' });
  g = s.growthOf(id);
  assert.deepEqual(texts(g.current), ['Pesquisa']);
  s.updatePerson(id, { nivel: 'Sênior' });
  assert.equal(s.growthOf(id).next, null);
  assert.deepEqual([s.growthOf(id).last, s.growthOf(id).choosing], [false, true], 'em Sênior o próximo é escolhido (PNI)');
  s.updatePerson(id, { nivel: '' });
  assert.equal(s.growthOf(id).current, null);
});

test('NIV-03 ida e volta nos arquivos, com situações, exemplos e ordem', () => {
  const { s, eng, pl, sr, id } = setup();
  const a = s.addExpectation(eng.id, pl, 'A'); s.addExpectation(eng.id, pl, 'B'); const c = s.addExpectation(eng.id, sr, 'C');
  s.moveExpectation(a.id, 1);
  const ann = s.createAnnotation(id, { content: '<p>x</p>' });
  s.setGrowthState(id, a.id, 'ok'); s.setGrowthExamples(id, a.id, [ann.id]); s.setGrowthState(id, c.id, 'doing');
  const d = back(s);
  const again = new NotesStore(sanitizeData({ notes: [], ...d }));
  assert.deepEqual(again.expectationsOf(eng.id, pl).map((e) => e.text), ['B', 'A']);
  assert.deepEqual(again.getPerson(id), s.getPerson(id));
  assert.deepEqual(d.expectations.map((e) => e.updatedAt).sort(), s.expectations.map((e) => e.updatedAt).sort(), 'ler não muda datas');
  assert.match(personFile(s.getPerson(id)), new RegExp(`"${a.id}","atende","${ann.id}"`));
});

test('NIV-04 mudar de nível guarda o que foi marcado; reescrever e renomear não perdem nada', () => {
  const { s, eng, pl, sr, id } = setup();
  const a = s.addExpectation(eng.id, pl, 'A'); const b = s.addExpectation(eng.id, sr, 'B');
  s.setGrowthState(id, a.id, 'ok'); s.setGrowthState(id, b.id, 'doing');
  s.updatePerson(id, { nivel: 'Sênior' });
  let g = s.growthOf(id);
  assert.equal(g.current.items[0].state, 'doing');
  assert.deepEqual(g.past.map((x) => [x.level.name, x.items[0].state]), [['Pleno', 'ok']]);
  s.renameExpectation(b.id, 'B reescrita');
  s.updateCargo(eng.id, { name: 'Engenheiro de software', childIds: eng.levelIds });
  g = s.growthOf(id);
  assert.deepEqual([g.current.items[0].text, g.current.items[0].state], ['B reescrita', 'doing']);
});

test('NIV-05 edição por fora: linha nova, mudada, apagada, trocada de lugar e cargo novo sem id', () => {
  const { s, eng, pl } = setup();
  for (const t of ['A', 'B', 'C']) s.addExpectation(eng.id, pl, t);
  const text = expectationsFile(s.data);
  const line = (t) => text.split('\n').find((l) => l.startsWith(`- ${t} `));
  const edited = ['# x', '## engenheiro', '### PLENO', line('B'), line('A').replace('- A', '- A mudada'), '- Nova', '## Designer', '### Sênior', '- Outra'].join('\n');
  const mtime = Date.now() + 5000;
  const prev = new Set(s.expectations.map((e) => e.id));
  const r = readExpectationsFile({ text: edited, mtime }, { cargos: s.cargos, levels: s.levels, prev });
  assert.deepEqual(r.list.map((e) => e.text), ['B', 'A mudada', 'Nova', 'Outra']);
  assert.ok(r.list.every((e) => e.updatedAt === new Date(mtime).toISOString()));
  assert.deepEqual(r.deleted.map((t) => t.kind), ['expectation']);
  assert.equal(r.list[1].id, s.expectations[0].id);
});

test('NIV-06 copiar de outro cargo, sem repetir; Desfazer de cada ação', () => {
  const { s, eng, des, jr, pl } = setup();
  s.addExpectation(eng.id, jr, 'Só do júnior'); s.addExpectation(eng.id, pl, 'A'); s.addExpectation(eng.id, pl, 'B'); s.addExpectation(des.id, pl, 'a');
  assert.deepEqual(s.copyExpectations(eng.id, des.id), { added: 1, skipped: 1 });
  assert.deepEqual(s.expectationsOf(des.id, pl).map((e) => e.text), ['a', 'B']);
  s.undo();
  assert.deepEqual(s.expectationsOf(des.id, pl).map((e) => e.text), ['a']);
  const [a] = s.expectationsOf(eng.id, pl);
  s.deleteExpectation(a.id); s.undo();
  assert.deepEqual(s.expectationsOf(eng.id, pl).map((e) => e.text), ['A', 'B']);
  s.moveExpectation(a.id, 1); s.undo();
  assert.deepEqual(s.expectationsOf(eng.id, pl).map((e) => e.text), ['A', 'B']);
  assert.equal(s.data.deleted.some((t) => t.id === a.id), false);
});

test('NIV-07 dois computadores marcam expectativas diferentes na mesma pessoa: as duas ficam', () => {
  const { s, eng, pl, id } = setup();
  const a = s.addExpectation(eng.id, pl, 'A'); const b = s.addExpectation(eng.id, pl, 'B');
  const base = s.stamps();
  const copy = (ms) => { const x = new NotesStore(sanitizeData(JSON.parse(JSON.stringify(s.data)))); x.clock = () => Date.now() + ms; return x; };
  const x = copy(1000); const y = copy(2000);
  x.setGrowthState(id, a.id, 'ok'); y.setGrowthState(id, b.id, 'doing');
  const g = merge(x.data, y.data, { base }).data.people[0].growth;
  assert.deepEqual([g[a.id].state, g[b.id].state], ['ok', 'doing']);
});
