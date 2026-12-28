// Próximo nível de quem está em SR (PNI-xx): a escolha, de onde vêm as expectativas, o .md e a versão anterior.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { emptyData, sanitizeData } from '../../src/core/model.js';
import { merge } from '../../src/core/merge.js';
import { isSeniorLevel, cleanNextLevel } from '../../src/core/expectations.js';
import { extrasHash, unknownValue, versionOf } from '../../src/core/unknown.js';
import { Serializer } from '../../src/app/persistence.js';
import { open, base, futureDisk, keepsHead, diffOf } from './pasta-futura.mjs';

function setup() {
  const s = new NotesStore(emptyData(), { device: 'Mac' });
  const net = s.createCargo({ name: 'back .net', newChildren: ['JR', 'PL', 'SR', 'Spec'] }).item;
  const ios = s.createCargo({ name: 'IOS', newChildren: ['JR', 'PL', 'SR'] }).item;
  const ges = s.createCargo({ name: 'gestor', newChildren: ['Spec', 'Coordenador', 'Gerente'] }).item;
  const lv = Object.fromEntries(s.levels.map((l) => [l.name, l.id]));
  s.addExpectation(net.id, lv.Spec, 'Spec .net'); s.addExpectation(ges.id, lv.Spec, 'Spec gestor'); s.addExpectation(ges.id, lv.Coordenador, 'Cuida do time');
  const who = (cargo, nivel) => s.createPerson({ name: `${cargo} ${nivel}`, cargo, nivel }).person.id;
  return { s, net, ios, ges, lv, who };
}
const next = (g) => (g.next ? [g.next.cargo.name, g.next.level.name, g.next.items.map((e) => e.text).join()] : null);

test('PNI-01 em SR nada vem escolhido, com ou sem Spec no cargo; os outros níveis seguem a ordem do cargo', () => {
  const { s, who } = setup();
  for (const c of ['back .net', 'IOS']) {
    const g = s.growthOf(who(c, 'SR'));
    assert.deepEqual([g.choosing, g.choice, g.next, g.last, g.current.level.name], [true, '', null, false, 'SR']);
  }
  const of = (c, n) => { const g = s.growthOf(who(c, n)); return [g.choosing, g.next && g.next.level.name, g.last]; };
  assert.deepEqual(of('back .net', 'JR'), [false, 'PL', false]);
  assert.deepEqual(of('back .net', 'PL'), [false, 'SR', false]);
  assert.deepEqual(of('back .net', 'Spec'), [false, null, true]);
  assert.deepEqual(of('gestor', 'Coordenador'), [false, 'Gerente', false]);
  // Cargo que não está cadastrado: a escolha continua possível.
  const id = who('Android', 'SR');
  s.setNextLevel(id, 'coord');
  assert.deepEqual([s.growthOf(id).current, next(s.growthOf(id))], [null, ['gestor', 'Coordenador', 'Cuida do time']]);
});

test('PNI-02 nomes aceitos para SR e para a escolha', () => {
  for (const n of ['SR', 'sr', 'Sr.', ' Sênior ', 'Senior', 'SÊNIOR']) assert.equal(isSeniorLevel(n), true, n);
  for (const n of ['', null, 'PL', 'Spec', 'SR II', 'Senioridade', 'JR']) assert.equal(isSeniorLevel(n), false, String(n));
  assert.deepEqual(['Coordenador', 'coordenador', 'coord', 'SPEC', 'Gerente', '', null, 5].map(cleanNextLevel), ['coord', 'coord', 'coord', 'spec', '', '', '', '']);
});

test('PNI-03 de onde vêm as expectativas: o próprio cargo, depois o de gestão; sem cadastro, a escolha fica', () => {
  const { s, ges, lv, who } = setup();
  const net = who('back .net', 'SR'); const ios = who('IOS', 'SR');
  for (const id of [net, ios]) s.setNextLevel(id, 'coord');
  assert.deepEqual(next(s.growthOf(net)), ['gestor', 'Coordenador', 'Cuida do time']);
  for (const id of [net, ios]) s.setNextLevel(id, 'spec');
  assert.deepEqual(next(s.growthOf(net)), ['back .net', 'Spec', 'Spec .net']);
  assert.deepEqual(next(s.growthOf(ios)), ['gestor', 'Spec', 'Spec gestor']);
  // O cargo de gestão com outro nome é achado pelo nível Coordenador.
  s.updateCargo(ges.id, { name: 'Liderança', childIds: ges.levelIds });
  assert.deepEqual(next(s.growthOf(ios)), ['Liderança', 'Spec', 'Spec gestor']);
  // Sem ele, IOS não pega o Spec de back .net, que é de outra carreira.
  s.deleteCargo(ges.id);
  const g = s.growthOf(ios);
  assert.deepEqual([g.choice, g.next, g.last], ['spec', null, false]);
  assert.ok(lv.Spec);
});

test('PNI-04 trocar guarda o que foi marcado em Outros níveis; limpar e desfazer, um passo por vez', () => {
  const { s, who } = setup();
  const id = who('back .net', 'SR');
  s.setNextLevel(id, 'spec');
  s.setGrowthState(id, s.growthOf(id).next.items[0].id, 'ok');
  s.setNextLevel(id, 'coord');
  let g = s.growthOf(id);
  assert.deepEqual(g.past.map((x) => [x.level.name, x.items[0].state]), [['Spec', 'ok']]);
  s.setNextLevel(id, '');
  assert.equal('nextLevel' in s.getPerson(id), false);
  assert.equal(s.setNextLevel(id, ''), s.getPerson(id), 'a mesma escolha não grava de novo');
  s.undo(); assert.equal(s.growthOf(id).choice, 'coord');
  s.undo(); g = s.growthOf(id);
  assert.deepEqual([g.choice, g.next.items[0].state, g.past.length], ['spec', 'ok', 0]);
  s.undo(); assert.equal(s.growthOf(id).next.items[0].state, '');
  s.undo(); assert.equal(s.growthOf(id).choice, '');
  assert.throws(() => s.setNextLevel('nao-existe', 'spec'), StoreError);
});

test('PNI-05 sair de SR guarda a escolha, sem efeito; ao voltar, ela reaparece; o cadastro não muda', () => {
  const { s, who } = setup();
  const id = who('back .net', 'SR');
  s.setNextLevel(id, 'coord');
  assert.deepEqual([s.getPerson(id).cargo, s.getPerson(id).nivel], ['back .net', 'SR']);
  s.updatePerson(id, { nivel: 'PL' });
  assert.deepEqual([s.growthOf(id).choosing, s.growthOf(id).next.level.name, s.getPerson(id).nextLevel], [false, 'SR', 'coord']);
  s.updatePerson(id, { nivel: 'Sênior' });
  assert.equal(s.growthOf(id).choice, 'coord');
});

const personOf = async () => ({ ...(await base()), file: 'pessoas/Ana/_pessoa.md' });

test('PNI-06 no _pessoa.md: ida e volta; sem escolha, nenhum byte muda; o formato só sobe com a escolha', async () => {
  const { disk, ids, file } = await personOf();
  const before = disk.dump();
  let s = await open(disk);
  assert.equal((await s.save()).written, 0);
  s.store.setNextLevel(ids.person, 'coord');
  await s.save();
  assert.deepEqual(diffOf(before, disk.dump()), [file, 'pessoas/_controle.json']);
  assert.match(disk.text(file), /^proximo_nivel: Coordenador$/m);
  assert.equal(JSON.parse(disk.text('pessoas/_controle.json')).versao, 6);
  assert.equal(JSON.parse(disk.text('notas/_controle.json')).versao, 1);
  s = await open(disk);
  assert.deepEqual([s.store.getPerson(ids.person).nextLevel, s.store.getPerson(ids.person).extras], ['coord', undefined]);
  assert.equal((await s.save()).written, 0);
  assert.equal(versionOf({ people: [{ nextLevel: '' }] }), 1);
});

test('PNI-07 a versão anterior confere a linha sem conhecê-la, e o que ela regravar volta certo', async () => {
  const { disk, ids, file } = await personOf();
  let s = await open(disk);
  s.store.updatePerson(ids.person, { birthday: '10/03' });
  s.store.setNextLevel(ids.person, 'spec');
  await s.save();
  assert.match(disk.text(file), new RegExp(`^verificacao_extras: ${extrasHash({ head: ['aniversario: 10/03', 'proximo_nivel: Spec'] })}$`, 'm'));
  const at = s.store.getPerson(ids.person).updatedAt;
  // Como ela regrava: a linha desconhecida vai para antes da verificação.
  disk.edit(file, (t) => t.replace('proximo_nivel: Spec\n', '').replace(/^verificacao: /m, 'proximo_nivel: Spec\nverificacao: '));
  s = await open(disk);
  assert.deepEqual([s.store.getPerson(ids.person).nextLevel, s.store.getPerson(ids.person).updatedAt], ['spec', at]);
  assert.equal((await s.save()).written, 0);
});

test('PNI-08 valor não reconhecido fica no arquivo até haver uma escolha, e o Desfazer o traz de volta', async () => {
  const { disk, ids, file } = await personOf();
  disk.edit(file, (t) => t.replace('cadernos:', 'proximo_nivel: Gerente\ncadernos:'));
  let s = await open(disk);
  const p = s.store.getPerson(ids.person);
  assert.deepEqual([p.nextLevel, unknownValue(p, 'nextLevel')], [undefined, 'Gerente']);
  s.store.updatePerson(ids.person, { papel: 'QA' });
  await s.save();
  assert.match(disk.text(file), /^proximo_nivel: Gerente$/m);
  s.store.setNextLevel(ids.person, 'spec');
  await s.save();
  assert.match(disk.text(file), /^proximo_nivel: Spec$/m);
  assert.doesNotMatch(disk.text(file), /Gerente/);
  s.store.undo();
  await s.save();
  assert.match(disk.text(file), /^proximo_nivel: Gerente$/m);
  s = await open(disk);
  assert.equal(unknownValue(s.store.getPerson(ids.person), 'nextLevel'), 'Gerente');
  assert.equal((await s.save()).written, 0);
});

test('PNI-09 dois computadores: vale a alteração mais recente; junto de campos mais novos, nada se perde', async () => {
  const { s, who } = setup();
  const id = who('IOS', 'SR');
  const a = structuredClone(s.data); const b = structuredClone(s.data);
  const set = (d, v, at) => { d.people = d.people.map((p) => (p.id === id ? { ...p, nextLevel: v, updatedAt: at } : p)); };
  set(a, 'coord', '2027-01-01T10:00:00.000Z'); set(b, 'spec', '2027-01-01T11:00:00.000Z');
  for (const [x, y] of [[a, b], [b, a]]) assert.equal(merge(x, y, {}).data.people.find((p) => p.id === id).nextLevel, 'spec');
  const { disk, ids, F } = await futureDisk();
  const f = await open(disk);
  f.store.setNextLevel(ids.person, 'coord');
  await f.save();
  keepsHead(disk.text(F.person));
  assert.match(disk.text(F.person), /^proximo_nivel: Coordenador$/m);
  assert.equal(JSON.parse(disk.text('pessoas/_controle.json')).versao, 9, 'o formato não diminui');
});

test('PNI-10 só neste navegador guarda a escolha, inclusive a que a versão anterior guardou; só leitura não muda nada', () => {
  const { s, who } = setup();
  const id = who('IOS', 'SR');
  s.setNextLevel(id, 'spec');
  const snap = s.snapshot();
  assert.equal(snap.version, 6);
  const back = sanitizeData(JSON.parse(new Serializer().serialize(snap)));
  assert.equal(back.people[0].nextLevel, 'spec');
  const { nextLevel, ...old } = back.people[0];
  const again = sanitizeData({ ...back, people: [{ ...old, extras: { json: { nextLevel } } }] });
  assert.deepEqual([again.people[0].nextLevel, again.people[0].extras], ['spec', undefined]);
  s.lock('só leitura');
  assert.throws(() => s.setNextLevel(id, 'coord'), StoreError);
  assert.equal(s.getPerson(id).nextLevel, 'spec');
});
