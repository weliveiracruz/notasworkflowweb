// Próxima conversa (AGE-*): assuntos do one-on-one na pessoa e no _pessoa.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotesStore } from '../../src/core/store.js';
import { emptyData, sanitizeData } from '../../src/core/model.js';
import { merge } from '../../src/core/merge.js';
import { hash } from '../../src/core/vault.js';
import { listPeople } from '../../src/core/people.js';
import { personFile, buildPeopleLayout, readPeople } from '../../src/core/people-vault.js';
import { parseAgenda, agendaText } from '../../src/core/agenda.js';

const mk = (data = emptyData()) => new NotesStore(data, { device: 'Mac' });
const DAY = '2026-03-10';
const setup = () => { const s = mk(); const p = s.createPerson({ name: 'João' }).person; return { s, id: p.id, list: () => (s.getPerson(p.id).agenda || []).map((t) => `${t.done ? 'x' : '-'}${t.text}`) }; };
const roundTrip = (s) => { const b = buildPeopleLayout(s.data); return readPeople({ files: [...b.files].filter(([p]) => p.endsWith('.md')).map(([path, text]) => ({ path, text, mtime: Date.now() })), dirs: [...b.dirs] }).data; };

test('AGE-01 sem assuntos, o _pessoa.md é igual ao de antes (sem seção e com a mesma verificação)', () => {
  const { s, id } = setup();
  const p = s.getPerson(id);
  const f = personFile(p);
  assert.doesNotMatch(f, /Próxima conversa/);
  assert.ok(f.endsWith('uma por arquivo.\n'));
  assert.match(f, new RegExp(`verificacao: ${hash(['pessoa', 'João', '', '', '', '', '', ''].join('\u0001'))}\n`));
  s.addTopic(id, 'Férias', DAY); s.deleteTopic(id, 0);
  assert.equal('agenda' in s.getPerson(id), false);
});

test('AGE-02 ida e volta, edição por fora e linha nova sem data', () => {
  const { s, id } = setup();
  s.addTopic(id, 'Certificação', DAY); s.addTopic(id, 'Férias', DAY); s.toggleTopic(id, 1, true);
  const text = personFile(s.getPerson(id));
  assert.match(text, /## Próxima conversa\n\n- \[ \] Certificação <!-- desde: 2026-03-10 -->\n- \[x\] Férias/);
  assert.deepEqual(roundTrip(s).people[0], s.getPerson(id));
  const edited = `${text.replace('- [ ] Certificação', '- [x] Certificação')}- [ ] Escrito por fora\n`;
  const mtime = Date.now() + 9000;
  const back = readPeople({ files: [{ path: 'João/_pessoa.md', text: edited, mtime }], dirs: ['João'] }).data.people[0];
  assert.deepEqual(back.agenda.map((t) => [t.text, t.done]), [['Certificação', true], ['Férias', true], ['Escrito por fora', false]]);
  assert.equal(back.agenda[2].since, new Date(mtime).toISOString().slice(0, 10));
  assert.equal(back.updatedAt, new Date(mtime).toISOString());
  assert.deepEqual(parseAgenda('## Outra coisa\n- [ ] não'), []);
  assert.equal(agendaText([]), '');
});

test('AGE-03 encerrar: marcados saem, os outros ficam na ordem e contam o adiamento; Desfazer volta tudo', () => {
  const { s, id, list } = setup();
  for (const t of ['A', 'B', 'C']) s.addTopic(id, t, DAY);
  s.toggleTopic(id, 1, true);
  const r = s.closeTalk(id, { date: DAY, content: '<p>ok</p>' });
  assert.equal(r.left, 2);
  assert.deepEqual(list(), ['-A', '-C']);
  s.addTopic(id, 'D', DAY); s.toggleTopic(id, 2, true); s.closeTalk(id, { date: DAY, content: '<p>2</p>' });
  assert.deepEqual(s.getPerson(id).agenda.map((t) => t.later), [2, 2]);
  assert.equal(s.annotationsOf(id).length, 2);
  s.undo();
  assert.deepEqual(list(), ['-A', '-C', 'xD']);
  assert.equal(s.annotationsOf(id).length, 1);
  assert.deepEqual(roundTrip(s).people[0].agenda, s.getPerson(id).agenda);
});

test('AGE-04 alterar, mover, excluir e desfazer; limites', () => {
  const { s, id, list } = setup();
  for (const t of ['A', 'B', 'C']) s.addTopic(id, t, DAY);
  assert.equal(s.moveTopic(id, 0, -1), -1);
  assert.equal(s.moveTopic(id, 0, 1), 1);
  assert.deepEqual(list(), ['-B', '-A', '-C']);
  s.undo(); s.renameTopic(id, 0, 'A2'); s.deleteTopic(id, 1);
  assert.deepEqual(list(), ['-A2', '-C']);
  s.undo(); s.undo();
  assert.deepEqual(list(), ['-A', '-B', '-C']);
  assert.throws(() => s.addTopic(id, ' ', DAY), /Digite o assunto/);
  assert.throws(() => s.renameTopic(id, 0, ''), /vazio/);
});

test('AGE-05 dois computadores incluem na mesma pessoa: os dois ficam; excluída não volta', () => {
  const { s, id } = setup();
  s.addTopic(id, 'Base', DAY);
  const copy = () => mk(sanitizeData(JSON.parse(JSON.stringify(s.data))));
  const a = copy(); const b = copy(); const base = s.stamps();
  a.clock = () => Date.now() + 1000; b.clock = () => Date.now() + 2000;
  a.addTopic(id, 'Do Mac', DAY); b.addTopic(id, 'Do Windows', DAY);
  const m = merge(a.data, b.data, { base });
  assert.deepEqual(m.data.people[0].agenda.map((t) => t.text), ['Base', 'Do Windows', 'Do Mac']);
  assert.equal(m.conflicts.length, 0);
  assert.equal(m.data.people.length, 1);
});

test('AGE-06 filtro Com assuntos pendentes: só ativas com assunto aberto', () => {
  const { s, id } = setup();
  s.createPerson({ name: 'Sem nada' });
  const z = s.createPerson({ name: 'Zé' }).person; s.addTopic(z.id, 'x', DAY); s.archivePerson(z.id);
  assert.equal(listPeople(s.people, { show: 'topics' }).length, 0);
  s.addTopic(id, 'A', DAY);
  assert.deepEqual(listPeople(s.people, { show: 'topics' }).map((p) => p.name), ['João']);
  s.toggleTopic(id, 0, true);
  assert.equal(listPeople(s.people, { show: 'topics' }).length, 0);
  assert.deepEqual(s.getPerson(z.id).agenda.length, 1);
});
