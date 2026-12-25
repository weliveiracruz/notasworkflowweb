// Aniversário das pessoas (ANI-xx): leitura da data, lembrete, lista do mês e o campo no _pessoa.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanBirthday, birthdayLong, birthdayIn, birthdayReminders, birthdaysOfMonth, reminderKey, reminderLead, pruneDismissed } from '../../src/core/birthdays.js';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { sanitizeData } from '../../src/core/model.js';
import { Serializer } from '../../src/app/persistence.js';
import { extrasHash, hoist, unknownValue } from '../../src/core/unknown.js';
import { open, base, futureDisk, diffOf, keepsHead } from './pasta-futura.mjs';

const P = (name, birthday, more = {}) => ({ id: `id-${name}`, name, birthday, archivedAt: null, ...more });
const who = (list) => list.map((r) => `${r.person.name}:${r.left}`);
const FILE = 'pessoas/Ana/_pessoa.md';

test('ANI-01 formatos aceitos, com ou sem ano; o ano nunca fica', () => {
  for (const v of ['10/03', '10/3', '10-03', '10.3', ' 10 / 03 ', '10 de março', '10 de Marco', '10 mar', '10/03/1990', '10-3-90', '10 de março de 1990']) assert.equal(cleanBirthday(v), '10/03', v);
  assert.equal(cleanBirthday('1º de janeiro'), '01/01');
  assert.equal(cleanBirthday('29/02'), '29/02');
  assert.equal(birthdayLong('10/3'), '10 de março');
  assert.equal(birthdayLong('01/05'), '1º de maio');
});

test('ANI-02 datas recusadas', () => {
  for (const v of ['31/02', '30/02', '00/05', '10/13', '10/00', '32/01', '31/04', 'abc', '10', '10/', '10 de nada', '1990-03-10', '10/03/1', '', null, undefined, {}]) assert.equal(cleanBirthday(v), '', String(v));
  assert.equal(birthdayLong('31/02'), '');
});

test('ANI-03 véspera comum, na virada do mês e do ano; o próprio dia; e nada antes nem depois', () => {
  const ana = [P('Ana', '11/03')]; // quinta-feira em 2027
  assert.deepEqual(who(birthdayReminders(ana, '2027-03-09')), []);
  assert.deepEqual(who(birthdayReminders(ana, '2027-03-10')), ['Ana:1']);
  assert.deepEqual(who(birthdayReminders(ana, '2027-03-11')), ['Ana:0']);
  assert.deepEqual(who(birthdayReminders(ana, '2027-03-12')), []);
  assert.deepEqual(who(birthdayReminders([P('Abr', '01/04')], '2027-03-31')), ['Abr:1']);
  assert.deepEqual(who(birthdayReminders([P('Jan', '01/01')], '2026-12-31')), ['Jan:1']);
  assert.equal(birthdayReminders([P('Jan', '01/01')], '2026-12-31')[0].day, '2027-01-01');
});

test('ANI-04 domingo e segunda-feira: aparece desde a sexta-feira; sábado, na véspera', () => {
  // 2027-03-13 sábado, 14 domingo, 15 segunda, 16 terça.
  const all = [P('Sab', '13/03'), P('Dom', '14/03'), P('Seg', '15/03'), P('Ter', '16/03')];
  assert.deepEqual(who(birthdayReminders(all, '2027-03-11')), []);
  assert.deepEqual(who(birthdayReminders(all, '2027-03-12')), ['Sab:1', 'Dom:2', 'Seg:3']);
  assert.deepEqual(who(birthdayReminders(all, '2027-03-14')), ['Dom:0', 'Seg:1']);
  assert.deepEqual(who(birthdayReminders(all, '2027-03-15')), ['Seg:0', 'Ter:1']);
  assert.deepEqual(birthdayReminders(all, '2027-03-12').map(reminderLead), ['Amanhã, 13 de março, é aniversário de ', 'Domingo, 14 de março, é aniversário de ', 'Segunda-feira, 15 de março, é aniversário de ']);
  assert.equal(reminderLead(birthdayReminders(all, '2027-03-13')[0]), 'Hoje, 13 de março, é aniversário de ');
});

test('ANI-05 29 de fevereiro: em ano comum vale 28/02', () => {
  assert.equal(birthdayIn('29/02', 2028), '2028-02-29');
  assert.equal(birthdayIn('29/02', 2027), '2027-02-28');
  assert.equal(birthdayIn('29/02', 2100), '2100-02-28');
  assert.equal(birthdayIn('29/02', 2000), '2000-02-29');
  assert.deepEqual(who(birthdayReminders([P('Bia', '29/02')], '2027-02-27')), ['Bia:1']);
  assert.deepEqual(who(birthdayReminders([P('Bia', '29/02')], '2028-02-28')), ['Bia:1']);
  assert.equal(birthdaysOfMonth([P('Bia', '29/02')], '2027-02-10')[0].date, '28/02');
});

test('ANI-06 descartar vale para a pessoa e o ano; mudar a data traz outro lembrete', () => {
  const two = [P('Ana', '11/03'), P('Bia', '11/03')];
  const [a] = birthdayReminders(two, '2027-03-10');
  const gone = [reminderKey(a)];
  assert.deepEqual(who(birthdayReminders(two, '2027-03-10', gone)), ['Bia:1']);
  assert.deepEqual(who(birthdayReminders(two, '2027-03-11', gone)), ['Bia:0'], 'descartado na véspera não volta no dia');
  assert.deepEqual(who(birthdayReminders(two, '2028-03-10', gone)), ['Ana:1', 'Bia:1'], 'no ano seguinte volta');
  assert.deepEqual(who(birthdayReminders([P('Ana', '12/03')], '2027-03-11', gone)), ['Ana:1']);
  assert.deepEqual(pruneDismissed([...gone, 'x|2020-01-01', 5, null], '2027-03-10'), gone);
  assert.deepEqual(pruneDismissed('lixo', '2027-03-10'), []);
});

test('ANI-07 só pessoas ativas, de todos os tipos, no lembrete e na lista do mês', () => {
  const all = [P('Zeca', '20/03', { kind: 'mentor' }), P('Ana', '05/03'), P('Bia', '20/03'), P('Arq', '20/03', { archivedAt: '2027-01-01T00:00:00.000Z' }), P('Abr', '20/04'), P('Sem')];
  const list = birthdaysOfMonth(all, '2027-03-20');
  assert.deepEqual(list.map((x) => [x.person.name, x.date, x.today]), [['Ana', '05/03', false], ['Bia', '20/03', true], ['Zeca', '20/03', true]]);
  assert.deepEqual(who(birthdayReminders(all, '2027-03-19')), ['Bia:1', 'Zeca:1']);
  assert.deepEqual(birthdaysOfMonth(all, '2027-07-01'), []);
});

test('ANI-08 cadastrar, alterar e tirar; data inválida não grava nada', () => {
  const s = new NotesStore();
  const { person } = s.createPerson({ name: 'Ana', birthday: '10 de março de 1990' });
  assert.equal(person.birthday, '10/03');
  s.updatePerson(person.id, { papel: 'QA' });
  assert.equal(s.getPerson(person.id).birthday, '10/03');
  assert.throws(() => s.updatePerson(person.id, { name: 'Outra', birthday: '31/02' }), (e) => e instanceof StoreError && /dia e um mês que existam/.test(e.message));
  assert.equal(s.getPerson(person.id).name, 'Ana');
  assert.throws(() => s.createPerson({ name: 'Bia', birthday: 'x' }), StoreError);
  assert.equal(s.people.length, 1);
  s.updatePerson(person.id, { birthday: ' ' });
  assert.equal('birthday' in s.getPerson(person.id), false);
});

test('ANI-09 no _pessoa.md: ida e volta, e quem não tem data continua com o arquivo igual', async () => {
  const { disk, ids } = await base();
  const before = disk.dump();
  let s = await open(disk);
  assert.equal((await s.save()).written, 0);
  s.store.updatePerson(ids.person, { birthday: '10/03' });
  await s.save();
  assert.deepEqual(diffOf(before, disk.dump()), [FILE, 'pessoas/_controle.json']);
  assert.match(disk.text(FILE), /^empresa: ""\naniversario: 10\/03\ncadernos: /m);
  assert.equal(JSON.parse(disk.text('pessoas/_controle.json')).versao, 2);
  assert.equal(JSON.parse(disk.text('notas/_controle.json')).versao, 1);
  s = await open(disk);
  assert.equal(s.store.getPerson(ids.person).birthday, '10/03');
  assert.equal(s.store.getPerson(ids.person).extras, undefined);
  assert.equal((await s.save()).written, 0);
  s.store.updatePerson(ids.person, { birthday: '' });
  await s.save();
  assert.doesNotMatch(disk.text(FILE), /aniversario|verificacao_extras/);
  assert.equal((await (await open(disk)).save()).written, 0);
});

test('ANI-10 a versão anterior confere o campo sem conhecê-lo, e o que ela regravar volta certo', async () => {
  const { disk, ids } = await base();
  let s = await open(disk);
  s.store.updatePerson(ids.person, { birthday: '10/03' });
  await s.save();
  // Como a versão de 25/12/2026 vê: uma linha desconhecida, com a verificação batendo.
  assert.match(disk.text(FILE), new RegExp(`^verificacao_extras: ${extrasHash({ head: ['aniversario: 10/03'] })}$`, 'm'));
  // E como ela regrava, ao mudar o papel: a linha vai para antes da verificação.
  const at = s.store.getPerson(ids.person).updatedAt;
  disk.edit(FILE, (t) => t.replace('aniversario: 10/03\n', '').replace(/^verificacao: /m, 'aniversario: 10/03\nverificacao: '));
  s = await open(disk);
  assert.equal(s.store.getPerson(ids.person).birthday, '10/03');
  assert.equal(s.store.getPerson(ids.person).updatedAt, at, 'não conta como editado por fora');
  assert.equal((await s.save()).written, 0);
});

test('ANI-11 junto com campos de uma versão ainda mais nova, nada se perde', async () => {
  const { disk, ids, F } = await futureDisk();
  let s = await open(disk);
  s.store.updatePerson(ids.person, { birthday: '1/5' });
  await s.save();
  keepsHead(disk.text(F.person));
  assert.match(disk.text(F.person), /^aniversario: 01\/05$/m);
  assert.match(disk.text(F.person), /^tipo_pessoa: fornecedor$/m);
  assert.match(disk.text(F.person), /## Metas/);
  s = await open(disk);
  assert.equal(s.store.getPerson(ids.person).birthday, '01/05');
  assert.equal((await s.save()).written, 0);
  assert.equal(JSON.parse(disk.text('pessoas/_controle.json')).versao, 3, 'o formato não diminui');
});

test('ANI-12 escrita por fora: válida entra; inválida fica no arquivo e aparece como não reconhecida', async () => {
  const { disk, ids } = await base();
  disk.edit(FILE, (t) => t.replace('cadernos:', 'aniversario: "10/3"\ncadernos:'));
  let s = await open(disk);
  assert.equal(s.store.getPerson(ids.person).birthday, '10/03');
  await s.save();
  assert.match(disk.text(FILE), /^aniversario: 10\/03$/m);
  disk.edit(FILE, (t) => t.replace('aniversario: 10/03', 'aniversario: 31/02'));
  s = await open(disk);
  const p = s.store.getPerson(ids.person);
  assert.equal(p.birthday, undefined);
  assert.equal(unknownValue(p, 'birthday'), '31/02');
  s.store.updatePerson(ids.person, { papel: 'QA', birthday: '' });
  await s.save();
  assert.match(disk.text(FILE), /^aniversario: 31\/02$/m);
  assert.equal((await (await open(disk)).save()).written, 0);
  s.store.updatePerson(ids.person, { birthday: '28/02' });
  s.store.updatePerson(ids.person, { birthday: '' });
  await s.save();
  assert.doesNotMatch(disk.text(FILE), /aniversario/, 'depois de escolher e tirar, o texto antigo não volta');
});

test('ANI-13 JSON: só navegador guarda; exportar notas não leva; o que a versão anterior guardou volta', () => {
  const s = new NotesStore();
  s.createPerson({ name: 'Ana', birthday: '10/03' });
  const snap = s.snapshot();
  assert.equal(snap.version, 2);
  const back = sanitizeData(JSON.parse(new Serializer().serialize(snap)));
  assert.equal(back.people[0].birthday, '10/03');
  assert.equal(new NotesStore().snapshot().version, 1);
  assert.equal(sanitizeData({ people: [{ id: 'a', name: 'A', birthday: '31/02' }] }).people[0].birthday, undefined);
  assert.deepEqual(hoist('people', { id: 'a', name: 'A', extras: { json: { birthday: '10/03' } } }).birthday, '10/03');
});

test('ANI-14 mil pessoas: lembrete e lista do mês em menos de 50 ms', () => {
  const people = Array.from({ length: 1000 }, (_, i) => P(`P${i}`, `${String((i % 28) + 1).padStart(2, '0')}/${String((i % 12) + 1).padStart(2, '0')}`));
  const t = performance.now();
  const n = birthdayReminders(people, '2027-03-10').length + birthdaysOfMonth(people, '2027-03-10').length;
  assert.ok(n > 0);
  assert.ok(performance.now() - t < 50);
});
