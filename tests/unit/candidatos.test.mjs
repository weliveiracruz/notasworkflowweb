// Candidatos (CAN-*): etapas, contratar, busca, repetidos, arquivos e mesclagem.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotesStore } from '../../src/core/store.js';
import { emptyData, sanitizeData } from '../../src/core/model.js';
import { merge } from '../../src/core/merge.js';
import { listCandidates, isEmail, STAGES, cleanStage } from '../../src/core/candidates.js';
import { buildCandidatesLayout, readCandidates, candidateFile } from '../../src/core/candidate-vault.js';
import { VaultSet } from '../../src/storage/vault-storage.js';

const mk = (data = emptyData()) => new NotesStore(data, { device: 'Mac' });
const filesOf = (b, mtime = Date.now()) => [...b.files].filter(([p]) => p.endsWith('.md')).map(([path, text]) => ({ path, text, mtime }));

test('CAN-01 só o nome basta; e-mail conferido; repetido por e-mail ou telefone, com ou sem DDD', () => {
  const s = mk();
  assert.throws(() => s.createCandidate({ name: ' ' }), /Digite o nome/);
  const a = s.createCandidate({ name: 'Ana', phone: '(11) 98888-1234', email: 'Ana@x.com' });
  assert.equal(a.stage, 'contact');
  assert.equal(a.phone, '(11) 98888-1234');
  assert.ok(isEmail('ana@empresa.com.br') && !isEmail('ana@') && !isEmail('ana empresa.com') && !isEmail('a@b..c'));
  assert.equal(s.sameContact({ email: 'ANA@X.COM' }).by, 'e-mail');
  assert.equal(s.sameContact({ phone: '988881234' }).by, 'telefone');
  assert.equal(s.sameContact({ phone: '1234' }), null);
  assert.equal(s.sameContact({ email: 'ana@x.com' }, a.id), null);
});

test('CAN-02 lista: sem contratados e reprovados no início; final do telefone; filtros', () => {
  const s = mk();
  s.createCandidate({ name: 'Zé', phone: '11 97777-4321', stage: 'rejected' });
  s.createCandidate({ name: 'Ação Júnior', phone: '11 98888-1234', email: 'aj@x.com', profile: 'QA', level: 'Pleno', stage: 'waiting' });
  s.createCandidate({ name: 'Bia', stage: 'offer' });
  const names = (f) => listCandidates(s.candidates, f).map((c) => c.name);
  assert.deepEqual(names({}), ['Ação Júnior', 'Bia']);
  assert.deepEqual(names({ stage: 'all' }), ['Ação Júnior', 'Bia', 'Zé']);
  assert.deepEqual(names({ q: '1234' }), ['Ação Júnior']);
  assert.deepEqual(names({ q: '8-12 34' }), ['Ação Júnior']);
  assert.deepEqual(names({ q: 'acao' }), ['Ação Júnior']);
  assert.deepEqual(names({ q: 'aj@' }), ['Ação Júnior']);
  assert.deepEqual(names({ profile: 'qa', level: 'pleno' }), ['Ação Júnior']);
  assert.deepEqual(names({ stage: 'rejected' }), ['Zé']);
});

test('CAN-03 Contratado cria a pessoa no Time uma vez só; Desfazer volta tudo; sair depois não apaga', () => {
  const s = mk();
  const c = s.createCandidate({ name: 'Ana', level: 'Pleno', profile: 'QA', stage: 'offer' });
  const r = s.setCandidateStage(c.id, 'hired');
  assert.equal(r.created, true);
  const p = s.getPerson(r.person.id);
  assert.deepEqual([p.name, p.kind, p.nivel, p.papel, p.cargo, p.archivedAt], ['Ana', 'team', 'Pleno', '', 'QA', null]);
  assert.equal(s.candidateOfPerson(p.id).id, c.id);
  s.undo();
  assert.equal(s.people.length, 0);
  assert.deepEqual([s.getCandidate(c.id).stage, s.getCandidate(c.id).personId, s.getCandidate(c.id).stageAt], ['offer', null, c.stageAt]);
  s.setCandidateStage(c.id, 'hired');
  const out = s.setCandidateStage(c.id, 'contact');
  assert.equal(out.left.name, 'Ana');
  assert.equal(s.people.length, 1);
  assert.equal(s.setCandidateStage(c.id, 'hired').created, false);
  assert.equal(s.people.length, 1);
});

test('CAN-04 mesmo nome no Time: usa a pessoa (e reativa a arquivada); Desfazer arquiva de novo; anotação já escrita não se perde', () => {
  const s = mk();
  const p = s.createPerson({ name: 'ana' }).person;
  s.archivePerson(p.id);
  const c = s.createCandidate({ name: 'Ana' });
  assert.equal(s.teamNamesake('ANA').id, p.id);
  s.setCandidateStage(c.id, 'hired', { usePersonId: p.id });
  assert.equal(s.people.length, 1);
  assert.equal(s.getPerson(p.id).archivedAt, null);
  s.undo();
  assert.ok(s.getPerson(p.id).archivedAt);
  const d = s.createCandidate({ name: 'Bia' });
  const { person } = s.setCandidateStage(d.id, 'hired');
  s.createAnnotation(person.id, { content: '<p>1º dia</p>' });
  s.undo();
  assert.ok(s.getPerson(person.id), 'com anotação, a pessoa fica');
  assert.equal(s.getCandidate(d.id).stage, 'contact');
});

test('CAN-05 excluir: Lixeira com volta, ou de vez sem deixar nada', () => {
  const s = mk();
  const c = s.createCandidate({ name: 'Ana', notes: '<p>boa</p>' });
  s.deleteCandidate(c.id);
  assert.equal(s.trashEntries()[0].kind, 'candidate');
  const again = mk(sanitizeData(JSON.parse(JSON.stringify(s.snapshot()))));
  again.restoreFromTrash(c.id);
  assert.equal(again.getCandidate(c.id).notes, '<p>boa</p>');
  s.undo();
  s.deleteCandidate(c.id, { forever: true });
  assert.equal(s.trashEntries().length, 0);
  assert.doesNotMatch(JSON.stringify(s.snapshot()), /Ana|boa/);
});

test('CAN-06 arquivos: ida e volta, edição por fora, renomear, nome repetido, perfis', () => {
  const s = mk();
  const a = s.createCandidate({ name: 'Ana', phone: '11 9', email: 'a@x.com', notes: '<h2>Entrevista</h2><p>boa</p>', stage: 'waiting' });
  s.createCandidate({ name: 'Ana' }); s.createProfile('QA'); s.createProfile('qa');
  const b = buildCandidatesLayout(s.data);
  assert.deepEqual([...b.files.keys()].sort(), ['Ana (2).md', 'Ana.md', '_controle.json', '_perfis.md']);
  const d = readCandidates({ files: filesOf(b) }).data;
  assert.deepEqual(d.candidates.sort((x, y) => (x.id < y.id ? -1 : 1)), [...s.candidates].sort((x, y) => (x.id < y.id ? -1 : 1)));
  assert.deepEqual(d.candidateProfiles, s.candidateProfiles);
  const mtime = Date.now() + 5000;
  const text = candidateFile(a).replace('etapa: aguardando-entrevista', 'etapa: Aprovado em entrevista');
  const [e] = readCandidates({ files: [{ path: 'Ana Souza.md', text, mtime }] }).data.candidates;
  assert.deepEqual([e.name, e.stage, e.updatedAt], ['Ana Souza', 'approved', new Date(mtime).toISOString()]);
  const [n] = readCandidates({ files: [{ path: 'Novo.md', text: 'só texto', mtime }] }).data.candidates;
  assert.deepEqual([n.name, n.stage, n.notes], ['Novo', 'contact', '<p>só texto</p>']);
  const gone = readCandidates({ files: filesOf(b).filter((f) => f.path !== 'Ana.md'), prev: { candidateIds: new Set(s.candidates.map((c) => c.id)), pathById: b.pathById } });
  assert.deepEqual(gone.vanished, [{ id: a.id, kind: 'candidate' }]);
  assert.deepEqual(STAGES.map(([id, n2, f]) => [cleanStage(n2), cleanStage(f)].every((x) => x === id)), STAGES.map(() => true));
});

test('CAN-07 dois computadores: a mudança mais nova vale; anotações diferentes viram uma cópia', () => {
  const s = mk();
  const c = s.createCandidate({ name: 'Ana', notes: '<p>base</p>' });
  const base = s.stamps();
  const copy = (ms) => { const x = mk(sanitizeData(JSON.parse(JSON.stringify(s.data)))); x.clock = () => Date.now() + ms; return x; };
  const a = copy(1000); const b = copy(2000);
  a.updateCandidate(c.id, { notes: '<p>do Mac</p>' }); b.updateCandidate(c.id, { notes: '<p>do Windows</p>' });
  const m = merge(a.data, b.data, { base, device: 'Mac' });
  assert.deepEqual(m.data.candidates.map((x) => [x.name, x.notes]), [['Ana', '<p>do Windows</p>'], ['Ana (versão de Mac)', '<p>do Mac</p>']]);
});

test('CAN-08 candidatos ficam só na pasta candidatos/', () => {
  const s = mk();
  s.createCandidate({ name: 'Sigilo' });
  s.deleteCandidate(s.createCandidate({ name: 'Fora' }).id);
  const set = Object.create(VaultSet.prototype);
  const { notesSnap, peopleSnap, projectsSnap, templatesSnap, candidatesSnap } = set.split(s.snapshot());
  assert.doesNotMatch(JSON.stringify([notesSnap, peopleSnap, projectsSnap, templatesSnap]), /Sigilo|Fora/);
  assert.equal(candidatesSnap.trash.length, 1);
});

test('CAN-09 cargo: vale o de Pessoas sem contar acento e maiúscula; nome fora de Cargos fica e aparece no filtro', () => {
  const s = mk();
  s.createCargo({ name: 'Análise', newChildren: ['Pleno'] }); s.createProfile('Perfil antigo');
  s.createCandidate({ name: 'Ana', profile: 'analise' });
  s.createCandidate({ name: 'Bia', profile: 'QA' });
  s.createCandidate({ name: 'Cris' });
  assert.deepEqual(s.candidateCargo('ANALISE'), { name: 'Análise', known: true });
  assert.deepEqual(s.candidateCargo('QA'), { name: 'QA', known: false });
  assert.deepEqual(s.candidateCargo(''), { name: '', known: false });
  assert.deepEqual(s.candidateCargoNames(), ['Análise', 'QA']);
  assert.deepEqual(listCandidates(s.candidates, { profile: 'Análise' }).map((c) => c.name), ['Ana']);
  assert.deepEqual(listCandidates(s.candidates, { profile: 'QA' }).map((c) => c.name), ['Bia']);
});

test('CAN-10 contratar leva o cargo com o nome de Cargos; usar pessoa que já existe não muda o cadastro dela', () => {
  const s = mk();
  s.createCargo({ name: 'Análise' });
  const a = s.createCandidate({ name: 'Ana', profile: 'analise', level: 'Pleno' });
  const p = s.setCandidateStage(a.id, 'hired').person;
  assert.deepEqual([p.cargo, p.nivel, p.papel], ['Análise', 'Pleno', '']);
  s.undo();
  assert.equal(s.people.length, 0);
  const old = s.createPerson({ name: 'Ana', cargo: 'Gestor', papel: 'Líder' }).person;
  s.setCandidateStage(a.id, 'hired', { usePersonId: old.id });
  assert.deepEqual([s.getPerson(old.id).cargo, s.getPerson(old.id).papel], ['Gestor', 'Líder']);
});

test('CAN-11 renomear o cargo muda nas pessoas e nos candidatos; excluir e desfazer não mexe em nenhum', () => {
  const s = mk();
  const { item } = s.createCargo({ name: 'Eng' });
  s.createPerson({ name: 'Zé', cargo: 'Eng' });
  const a = s.createCandidate({ name: 'Ana', profile: 'eng' });
  const b = s.createCandidate({ name: 'Bia', profile: 'QA' });
  s.updateCargo(item.id, { name: 'Engenheiro' });
  assert.equal(s.getCandidate(a.id).profile, 'Engenheiro');
  assert.equal(s.getCandidate(b.id), b, 'quem não tem o cargo nem muda de data');
  assert.equal(s.people[0].cargo, 'Engenheiro');
  s.deleteCargo(item.id);
  assert.deepEqual([s.getCandidate(a.id).profile, s.candidateCargo('Engenheiro').known], ['Engenheiro', false]);
  s.undo();
  assert.equal(s.candidateCargo('Engenheiro').known, true);
});

test('CAN-12 cargo renomeado num computador e o candidato alterado no outro: nada do candidato se perde', () => {
  const s = mk();
  const { item } = s.createCargo({ name: 'Eng' });
  const c = s.createCandidate({ name: 'Ana', profile: 'Eng', notes: '<p>base</p>' });
  const base = s.stamps();
  const copy = (ms) => { const x = mk(sanitizeData(JSON.parse(JSON.stringify(s.data)))); x.clock = () => Date.now() + ms; return x; };
  const a = copy(1000); const b = copy(2000);
  a.updateCargo(item.id, { name: 'Engenheiro' });
  b.updateCandidate(c.id, { phone: '11 98888-1234', notes: '<p>nova</p>' });
  const m = merge(a.data, b.data, { base }).data;
  const all = m.candidates.filter((x) => x.name.startsWith('Ana'));
  assert.ok(all.some((x) => x.notes === '<p>nova</p>' && x.phone === '11 98888-1234'));
  assert.equal(m.cargos[0].name, 'Engenheiro');
  // O nome antigo continua escrito e visível, para ser trocado.
  const st = mk(m);
  assert.ok(st.candidateCargoNames().includes('Engenheiro'));
});
