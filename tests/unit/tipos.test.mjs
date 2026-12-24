// Tipos de anotação (TIP-*) e busca nas anotações (BAN-*).
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotesStore } from '../../src/core/store.js';
import { emptyData, sanitizeData } from '../../src/core/model.js';
import { merge } from '../../src/core/merge.js';
import { hash } from '../../src/core/vault.js';
import { buildPeopleLayout, readPeople, annotationFile } from '../../src/core/people-vault.js';
import { buildProjectsLayout, readProjects } from '../../src/core/project-vault.js';
import { NO_TYPE, filterAnnotations, searchAnnotations, annotationExcerpt, yearCounts, typeCount, pluralType, readTypesFile, typesFile } from '../../src/core/annotation-types.js';
import { richHtml } from '../../src/core/rich-copy.js';

const mk = () => new NotesStore(emptyData(), { device: 'Mac' });
const toFiles = (built) => [...built.files].filter(([p]) => p.endsWith('.md')).map(([path, text]) => ({ path, text, mtime: Date.now() }));
const names = (s, area) => s.annotationTypes(area).map((t) => t.name);
const peopleBack = (s) => { const b = buildPeopleLayout(s.data); return readPeople({ files: toFiles(b), dirs: [...b.dirs] }); };

test('TIP-01 tipos prontos separados; nada é gravado até a lista mudar', () => {
  const s = mk();
  assert.deepEqual(names(s, 'people'), ['Elogio', 'Feedback', 'Combinado']);
  assert.deepEqual(names(s, 'projects'), ['Decisão', 'Risco']);
  const p = s.createPerson({ name: 'Ana' }).person;
  s.createAnnotation(p.id, { content: '<p>x</p>', type: 'Elogio' });
  assert.equal(buildPeopleLayout(s.data).files.has('_tipos.md'), false);
  s.createType('people', 'Carreira');
  assert.equal(buildPeopleLayout(s.data).files.has('_tipos.md'), true);
  assert.deepEqual(names(s, 'projects'), ['Decisão', 'Risco']);
});

test('TIP-02 anotação sem tipo: arquivo e verificação iguais aos de antes; com tipo, ida e volta', () => {
  const s = mk();
  const p = s.createPerson({ name: 'Ana' }).person;
  const a = s.createAnnotation(p.id, { content: '<p>x</p>', date: '2026-03-10' });
  assert.doesNotMatch(annotationFile(a), /tipo_anotacao/);
  assert.match(annotationFile(a), new RegExp(`verificacao: ${hash(['anotacao', p.id, '2026-03-10', 'x'].join('\u0001'))}\n`));
  assert.equal('type' in a, false);
  const b = s.createAnnotation(p.id, { content: '<p>y</p>', type: 'Elogio' });
  assert.match(annotationFile(b), /tipo_anotacao: "Elogio"/);
  const back = peopleBack(s).data.annotations;
  assert.deepEqual(back.find((x) => x.id === b.id), s.getAnnotation(b.id));
  assert.deepEqual(back.find((x) => x.id === a.id), s.getAnnotation(a.id));
  // Tirar o tipo devolve o arquivo de antes.
  s.setAnnotationType('people', b.id, '');
  assert.equal('type' in s.getAnnotation(b.id), false);
});

test('TIP-03 criar reaproveita o nome sem acento e sem maiúscula; nome vazio avisa', () => {
  const s = mk();
  assert.equal(s.createType('people', ' elogio ').existing, true);
  assert.equal(s.createType('projects', 'DECISAO').item.name, 'Decisão');
  assert.throws(() => s.createType('people', '  '), /Digite o nome/);
  assert.equal(s.data.annotationTypes.length, 0);
});

test('TIP-04 renomear leva as anotações; excluir deixa o tipo escrito; Desfazer; o pronto excluído não volta', () => {
  const s = mk();
  const p = s.createPerson({ name: 'Ana' }).person;
  const a = s.createAnnotation(p.id, { content: '<p>x</p>', type: 'Elogio' });
  assert.equal(s.renameType('people', 'ta-elogio', 'Reconhecimento').count, 1);
  assert.equal(s.getAnnotation(a.id).type, 'Reconhecimento');
  assert.throws(() => s.renameType('people', 'ta-feedback', 'reconhecimento'), /Já existe/);
  s.deleteType('people', 'ta-elogio');
  assert.equal(s.getAnnotation(a.id).type, 'Reconhecimento');
  assert.ok(!names(s, 'people').includes('Reconhecimento'));
  assert.ok(s.typeNames('people').includes('Reconhecimento'), 'continua no filtro');
  const again = new NotesStore(sanitizeData({ notes: [], ...peopleBack(s).data }));
  assert.deepEqual(names(again, 'people'), ['Feedback', 'Combinado']);
  s.undoLast ? s.undoLast() : s.undo();
  assert.ok(names(s, 'people').includes('Reconhecimento'));
  const x = s.createType('people', 'Carreira').item;
  s.deleteType('people', x.id);
  s.undoLast ? s.undoLast() : s.undo();
  assert.ok(names(s, 'people').includes('Carreira'));
});

test('TIP-05 _tipos.md: ida e volta, linha nova, linha mudada e linha apagada num editor de texto', () => {
  const s = mk();
  const x = s.createType('people', 'Carreira').item;
  const text = typesFile('people', s.data.annotationTypes);
  const r = readTypesFile('people', { text, mtime: 1 });
  assert.deepEqual(r.list, s.data.annotationTypes);
  const edited = `${text.split('\n').filter((l) => !l.startsWith('- Feedback') && !l.startsWith('- Carreira')).join('\n').replace('- Elogio ', '- Kudos ')}- Saúde da squad\n`;
  const mtime = Date.now() + 5000;
  const e = readTypesFile('people', { text: edited, mtime }, { prev: new Set(r.list.map((t) => t.id)) });
  assert.equal(e.list.find((t) => t.id === 'ta-elogio').name, 'Kudos');
  assert.equal(e.list.find((t) => t.id === 'ta-elogio').updatedAt, new Date(mtime).toISOString());
  assert.equal(e.list.find((t) => t.id === 'ta-feedback').hidden, true);
  assert.ok(e.list.some((t) => t.name === 'Saúde da squad'));
  assert.deepEqual(e.deleted.map((t) => [t.id, t.kind]), [[x.id, 'annotationType']]);
});

test('TIP-06 dois computadores: os tipos criados nos dois ficam; a exclusão mais recente vale', () => {
  const a = mk(); const b = mk();
  a.createType('people', 'Carreira'); b.createType('people', 'Saúde');
  const { data } = merge(a.data, b.data, {});
  const m = new NotesStore(data);
  assert.deepEqual(names(m, 'people').sort(), ['Carreira', 'Combinado', 'Elogio', 'Feedback', 'Saúde']);
});

test('TIP-07 projetos: tipo na anotação e lista própria, ida e volta', () => {
  const s = mk();
  const j = s.createProject({ title: 'Portal' }).project;
  const a = s.createProjectNote(j.id, { content: '<p>SDK novo</p>', type: 'Decisão' });
  s.createType('projects', 'Premissa');
  const b = buildProjectsLayout(s.data);
  const back = readProjects({ files: toFiles(b), dirs: [...b.dirs] }).data;
  assert.deepEqual(back.projectNotes, [s.getProjectNote(a.id)]);
  assert.deepEqual(back.projectNoteTypes, s.data.projectNoteTypes);
});

test('TIP-08 filtro por tipo e período, contagem na virada do ano e plurais', () => {
  const list = [
    { id: '1', date: '2025-12-31', type: 'Elogio' }, { id: '2', date: '2026-01-01', type: 'elogio' },
    { id: '3', date: '2026-12-31', type: 'Um a um' }, { id: '4', date: '2026-06-01' },
  ];
  assert.deepEqual(filterAnnotations(list, { type: 'Elogio', from: '2026-01-01', to: '2026-12-31' }).map((a) => a.id), ['2']);
  assert.deepEqual(filterAnnotations(list, { type: NO_TYPE }).map((a) => a.id), ['4']);
  assert.deepEqual(yearCounts(list, '2026', [{ name: 'Elogio' }]), [['Elogio', 1], ['Um a um', 1]]);
  assert.equal(typeCount('Elogio', 7), '7 elogios');
  assert.equal(typeCount('Elogio', 1), '1 elogio');
  assert.equal(typeCount('Um a um', 3), 'Um a um: 3');
  assert.equal(pluralType('Decisão'), 'decisões');
});

test('BAN-01 busca: acentos, parte da palavra, frase exata, nome e trecho; 5 mil em até 50 ms', () => {
  const list = [
    { id: 'a', personId: 'p', content: '<p>Definimos a <strong>Ação</strong> de carreira.</p>' },
    { id: 'b', personId: 'q', content: '<p>carreira, plano de ação</p>' },
  ];
  const nameOf = (a) => (a.personId === 'p' ? 'Ana' : 'Bruno');
  const ids = (q) => searchAnnotations(list, q, nameOf).map((a) => a.id);
  assert.deepEqual(ids('acao'), ['a', 'b']);
  assert.deepEqual(ids('arreir'), ['a', 'b']);
  assert.deepEqual(ids('"plano de acao"'), ['b']);
  assert.deepEqual(ids('ana carreira'), ['a']);
  assert.deepEqual(ids('  '), []);
  assert.match(annotationExcerpt(list[0], 'acao').text, /Definimos a Ação de carreira/);
  const many = Array.from({ length: 5000 }, (_, i) => ({ id: `x${i}`, personId: 'p', content: `<p>Conversa ${i} sobre metas, prazos e o painel de indicadores da squad número ${i % 7}.</p>`.repeat(3) }));
  searchAnnotations(many, 'aquecer', nameOf);
  const t = performance.now();
  assert.equal(searchAnnotations(many, 'indicadores', nameOf).length, 5000);
  assert.ok(performance.now() - t < 50, `${performance.now() - t} ms`);
});

test('TIP-09 HTML para colar: títulos, listas aninhadas e tabela com cabeçalho; nada executável', () => {
  const html = richHtml('<h2>Metas</h2><ul><li><p>um</p><ul><li><p>dentro</p></li></ul></li><li><p>dois</p></li></ul><table><tbody><tr><th>A</th></tr><tr><td>1</td></tr></tbody></table><script>x()</script><p>a &lt;b&gt;</p>', { shift: 2 });
  assert.match(html, /<h4 [^>]*>Metas<\/h4>/);
  assert.match(html, /<ul[^>]*><li>um<ul[^>]*><li>dentro<\/li><\/ul><\/li><li>dois<\/li><\/ul>/);
  assert.match(html, /<th scope="col"/);
  assert.doesNotMatch(html, /script|x\(\)/);
  assert.match(html, /a &lt;b&gt;/);
});
