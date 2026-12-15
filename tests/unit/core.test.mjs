// Testes de unidade do núcleo (node:test). IDs UNI-xx no docs/SDD-TESTES.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/core/model.js';
import { textToHtml, htmlToText, plainText, applyFormat, activeFormats, tokenize } from '../../src/core/markup.js';
import { SearchIndex, fold, terms, excerpt } from '../../src/core/search.js';
import { merge, importInto } from '../../src/core/merge.js';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { formatDate, updatedLabel } from '../../src/core/dates.js';

const T0 = Date.parse('2026-12-05T12:00:00.000Z');
function clockFrom(start = T0) {
  let t = start;
  const c = () => t;
  c.advance = (ms) => { t += ms; };
  return c;
}

// ---- modelo ---------------------------------------------------------------------------
test('UNI-01 status com os IDs do complemento e os nomes pedidos', () => {
  assert.deepEqual(M.LANE_IDS, ['todo', 'inprogress', 'blocked', 'done']);
  assert.deepEqual(M.LANES.map((l) => l.name), ['Backlog', 'Em andamento', 'Bloqueado', 'Concluído']);
  assert.equal(M.neighbourLane('todo', -1), null);
  assert.equal(M.neighbourLane('todo', 1), 'inprogress');
  assert.equal(M.neighbourLane('done', 1), null);
});

test('UNI-02 makeNote: padrões, título limpo e limitado, UUID', () => {
  const n = M.makeNote({ title: '  a\nb\u0001 ' + 'x'.repeat(300), now: T0 });
  assert.equal(n.laneId, 'todo');
  assert.equal(n.title.length, 200);
  assert.ok(!n.title.includes('\n'));
  assert.equal(n.createdAt, n.updatedAt);
  assert.ok(M.isValidId(n.id));
  assert.equal(n.completedAt, null);
  const d = M.makeNote({ title: 'x', laneId: 'done', now: T0 });
  assert.equal(d.completedAt, new Date(T0).toISOString());
  assert.equal(M.makeNote({ title: 'x', laneId: 'nada' }).laneId, 'todo');
});

test('UNI-03 sanitizeData: aceita formato completo, só lista e corrige o inválido', () => {
  const raw = {
    folders: [{ id: 'f1', name: 'Projetos', color: 'red' }, { id: '../x', name: 'mal' }],
    notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }, { id: 'nb2', name: '', folderId: 'f1' }, { id: 'nb3', name: 'B', folderId: 'zz' }],
    notes: [
      { id: 'n1', title: 'A', content: '<p>x</p>', laneId: 'inprogress', notebookId: 'nb1', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'n2', title: 'B', laneId: 'xx', notebookId: 'nope', folderId: 'f1' },
      { id: 'n1', title: 'duplicada' },
      { id: 'n3', title: 'C', content: 5, laneId: 'done', updatedAt: '2026-02-01T00:00:00.000Z' },
      'lixo',
    ],
  };
  const d = M.sanitizeData(raw, '2026-12-05T00:00:00.000Z');
  assert.equal(d.folders.length, 1);
  assert.equal(d.folders[0].color, M.FOLDER_COLORS[0]);
  assert.deepEqual(d.notebooks.map((n) => n.id), ['nb1', 'nb3']);
  assert.equal(d.notebooks[1].folderId, null);
  assert.deepEqual(d.notes.map((n) => n.id), ['n1', 'n2', 'n3']);
  assert.equal(d.notes[1].laneId, 'todo');
  assert.equal(d.notes[1].notebookId, null);
  assert.equal(d.notes[1].folderId, 'f1');
  assert.equal(d.notes[2].content, '');
  assert.equal(d.notes[2].completedAt, '2026-02-01T00:00:00.000Z');
  assert.equal(M.sanitizeData([{ id: 'a', title: 'x' }]).notes.length, 1);
  assert.throws(() => M.sanitizeData({ foo: 1 }));
  assert.throws(() => M.sanitizeData(null));
});

test('UNI-04 filtros: todas, soltas, recentes, caderno e pasta (com cadernos dela)', () => {
  const s = new NotesStore(M.emptyData(), { clock: clockFrom() });
  const f = s.createFolder('P');
  const nb = s.createNotebook('C', f.id);
  const nb2 = s.createNotebook('D');
  const a = s.createNote({ title: 'a' });
  const b = s.createNote({ title: 'b', notebookId: nb.id });
  const c = s.createNote({ title: 'c', folderId: f.id });
  const d = s.createNote({ title: 'd', notebookId: nb2.id });
  assert.deepEqual(s.filtered({ kind: 'loose' }).map((n) => n.id), [a.id]);
  assert.deepEqual(s.filtered({ kind: 'folder', id: f.id }).map((n) => n.id), [b.id, c.id]);
  assert.deepEqual(s.filtered({ kind: 'notebook', id: nb2.id }).map((n) => n.id), [d.id]);
  assert.equal(s.filtered({ kind: 'all' }).length, 4);
});

test('UNI-05 concluídas nos últimos 15 dias', () => {
  const now = T0;
  const mk = (days, lane = 'done') => ({ id: `n${days}`, laneId: lane, updatedAt: new Date(now - days * 86400000).toISOString(), completedAt: new Date(now - days * 86400000).toISOString() });
  const notes = [mk(14), mk(15), mk(16), mk(1, 'todo'), mk(0)];
  assert.deepEqual(M.recentlyDone(notes, now).map((n) => n.id), ['n0', 'n14', 'n15']);
});

// ---- marcação -------------------------------------------------------------------------
test('UNI-06 marcação -> HTML do TipTap e volta sem perda', () => {
  const text = [
    '## Reunião', '### Sub', '- revisar o **orçamento**', '- marcar *demo*', '1. um', '2. dois',
    '> citação', '---', 'texto com ~~tachado~~ e `código`', '', '```', 'a < b', '```', '2*3*4',
  ].join('\n');
  const html = textToHtml(text);
  assert.ok(html.includes('<h2>Reunião</h2>'));
  assert.ok(html.includes('<ul><li><p>revisar o <strong>orçamento</strong></p></li><li><p>marcar <em>demo</em></p></li></ul>'));
  assert.ok(html.includes('<ol><li><p>um</p></li><li><p>dois</p></li></ol>'));
  assert.ok(html.includes('<pre><code>a &lt; b</code></pre>'));
  assert.ok(html.includes('<p>2*3*4</p>'));
  assert.equal(htmlToText(html), text);
});

test('UNI-07 HTML hostil: script e style descartados, texto escapado', () => {
  assert.equal(textToHtml('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  const t = htmlToText('<p>oi<script>alert(1)</script><style>p{}</style><img src=x onerror=alert(1)> fim</p>');
  assert.equal(t, 'oi fim');
  assert.equal(plainText('<b>Olá</b> &amp; <i>mundo</i>&#33;'), 'Olá & mundo!');
  assert.doesNotThrow(() => htmlToText('<p><b>quebrado <i>'.repeat(50)));
});

test('UNI-08 HTML do web: <b>, <i>, <br>, listas aninhadas, ol start, tabela', () => {
  assert.equal(htmlToText('<p><b>a</b><br>c</p>'), '**a**\nc');
  assert.equal(htmlToText('<ol start="3"><li><p>x</p></li><li><p>y</p></li></ol>'), '3. x\n4. y');
  assert.equal(htmlToText('<table><tr><td>a</td><td>b</td></tr></table>'), '| a | b |\n| --- | --- |');
  assert.equal(htmlToText('<ul><li>a<ul><li>b</li></ul></li></ul>'), '- a\n  - b');
  assert.equal(htmlToText('texto puro &amp; simples'), 'texto puro & simples');
});

test('UNI-09 formatação: envolve, desfaz, linhas, divisor', () => {
  let r = applyFormat('abc', 0, 3, 'bold');
  assert.deepEqual(r, { text: '**abc**', start: 2, end: 5, applied: true });
  r = applyFormat(r.text, r.start, r.end, 'bold');
  assert.deepEqual(r, { text: 'abc', start: 0, end: 3, applied: false });
  r = applyFormat('abc', 1, 1, 'italic');
  assert.equal(r.text, 'a**bc');
  assert.equal(r.start, 2);
  r = applyFormat('a\nb\nc', 0, 5, 'ordered');
  assert.equal(r.text, '1. a\n2. b\n3. c');
  r = applyFormat(r.text, 0, r.text.length, 'ordered');
  assert.equal(r.text, 'a\nb\nc');
  r = applyFormat('### x', 2, 2, 'heading2');
  assert.equal(r.text, '## x');
  r = applyFormat('ab', 1, 1, 'divider');
  assert.equal(r.text, 'a\n---\nb');
  assert.ok(activeFormats('- **neg**', 5).has('bold'));
  assert.ok(activeFormats('- **neg**', 5).has('bullet'));
  assert.throws(() => applyFormat('a', 0, 0, 'nada'));
});

test('UNI-10 tokenizador não se perde com comentários e atributos', () => {
  const t = tokenize('<!-- x --><p class="a>b">t</p>');
  assert.deepEqual(t.map((x) => x.type), ['start', 'text', 'end']);
  assert.equal(t[0].attrs.class, 'a>b');
});

// ---- busca ----------------------------------------------------------------------------
test('UNI-11 normalização sem acentos e maiúsculas; frase entre aspas', () => {
  assert.equal(fold('AÇÃO Órgão'), 'acao orgao');
  assert.deepEqual(terms('Plano "de AÇÃO"  plano'), ['plano', 'de acao']);
  assert.deepEqual(terms('   '), []);
});

test('UNI-12 busca: relevância, desempate pelo título e pela data, prefixo, limite', () => {
  const idx = new SearchIndex();
  const notes = [
    { id: 'a', title: 'Relatório mensal', content: '<p>números</p>', updatedAt: '2026-01-01T00:00:00.000Z', laneId: 'todo' },
    { id: 'b', title: 'Outra', content: '<p>relatório e ação</p>', updatedAt: '2026-03-01T00:00:00.000Z', laneId: 'done' },
    { id: 'c', title: 'Nada', content: '<p>nada aqui</p>', updatedAt: '2026-03-01T00:00:00.000Z', laneId: 'todo' },
    { id: 'd', title: 'Ação', content: '<p>relat</p>', updatedAt: '2026-02-01T00:00:00.000Z', laneId: 'todo' },
  ];
  idx.build(notes);
  const r = idx.search('relat acao');
  assert.deepEqual(r.map((x) => x.id), ['d', 'b', 'a']);
  assert.equal(r[0].score, 1);
  assert.equal(r[2].score, 0.5);
  assert.deepEqual(idx.search('"e acao"').map((x) => x.id), ['b']);
  assert.deepEqual(idx.search('relat', { lanes: new Set(['done']) }).map((x) => x.id), ['b']);
  assert.equal(idx.search('').length, 0);
  assert.equal(idx.search('<p>').length, 0, 'marcação não é buscada');
  const many = new SearchIndex();
  many.build(Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, title: `nota ${i}`, content: '', updatedAt: new Date(T0 + i * 1000).toISOString() })));
  const top = many.search('nota');
  assert.equal(top.length, 100);
  assert.equal(top[0].id, 'n299');
  assert.equal(top[99].id, 'n200');
});

test('UNI-13 trecho de até 120 caracteres com as palavras marcadas', () => {
  const plain = `${'x '.repeat(100)}encontrei a AÇÃO aqui ${'y '.repeat(100)}`;
  const e = excerpt(plain, 'acao');
  assert.ok(e.text.startsWith('…') && e.text.endsWith('…'));
  assert.ok(e.text.length <= 122);
  const [s, f] = e.marks[0];
  assert.equal(e.text.slice(s, f), 'AÇÃO');
});

test('UNI-14 índice só refaz a nota que mudou', () => {
  const idx = new SearchIndex();
  idx.build([{ id: 'a', title: 'x', content: '<p>um</p>', updatedAt: '2026-01-01T00:00:00.000Z' }]);
  const before = idx.entries.get('a');
  idx.set({ id: 'a', title: 'x', content: '<p>um</p>', updatedAt: '2026-01-01T00:00:00.000Z' });
  assert.equal(idx.entries.get('a'), before);
  idx.set({ id: 'a', title: 'x', content: '<p>dois</p>', updatedAt: '2026-01-02T00:00:00.000Z' });
  assert.deepEqual(idx.search('dois').map((r) => r.id), ['a']);
  idx.remove('a');
  assert.equal(idx.size, 0);
});

// ---- store ----------------------------------------------------------------------------
test('UNI-15 criar e editar: updatedAt só muda quando algo muda; completedAt', () => {
  const clock = clockFrom();
  const s = new NotesStore(M.emptyData(), { clock, device: 'PC' });
  const events = [];
  s.on((e) => events.push(e.type));
  assert.throws(() => s.createNote({ title: '  ' }), StoreError);
  const n = s.createNote({ title: 'A' });
  clock.advance(1000);
  assert.equal(s.updateNote(n.id, { title: 'A' }), s.getNote(n.id));
  assert.equal(s.getNote(n.id).updatedAt, n.updatedAt);
  s.updateNote(n.id, { content: '<p>x</p>' });
  assert.notEqual(s.getNote(n.id).updatedAt, n.updatedAt);
  assert.equal(s.getNote(n.id).updatedBy, 'PC');
  s.updateNote(n.id, { laneId: 'done' });
  assert.ok(s.getNote(n.id).completedAt);
  s.updateNote(n.id, { laneId: 'todo' });
  assert.equal(s.getNote(n.id).completedAt, null);
  assert.deepEqual(events, ['note-created', 'note-updated', 'note-updated', 'note-updated']);
});

test('UNI-16 mudar status com Alt+Shift+Setas e desfazer', () => {
  const s = new NotesStore(M.emptyData(), { clock: clockFrom() });
  const n = s.createNote({ title: 'A' });
  assert.equal(s.shiftLane(n.id, -1), null);
  assert.equal(s.shiftLane(n.id, 1).laneId, 'inprogress');
  assert.equal(s.shiftLane(n.id, 1).laneId, 'blocked');
  assert.equal(s.undo().label, 'Status voltou para Em andamento');
  assert.equal(s.getNote(n.id).laneId, 'inprogress');
});

test('UNI-17 ordem na raia entre as notas visíveis; updatedAt não muda', () => {
  const s = new NotesStore(M.emptyData(), { clock: clockFrom() });
  const a = s.createNote({ title: 'a' });
  const b = s.createNote({ title: 'b' });
  const c = s.createNote({ title: 'c' });
  const vis = [a.id, b.id, c.id];
  assert.deepEqual(s.reorderNote(a.id, -1, vis), { edge: 'top' });
  assert.deepEqual(s.reorderNote(c.id, -1, vis), { position: 2, total: 3 });
  assert.deepEqual(s.notes.map((n) => n.title), ['a', 'c', 'b']);
  assert.equal(s.getNote(c.id).updatedAt, c.updatedAt);
  assert.ok(s.data.orderedAt.notes);
});

test('UNI-18 pastas e cadernos: cores em rodízio, renomear, mover, ordem só dentro da pasta', () => {
  const s = new NotesStore(M.emptyData(), { clock: clockFrom() });
  const f1 = s.createFolder('F1');
  const f2 = s.createFolder('F2');
  assert.notEqual(f1.color, f2.color);
  assert.throws(() => s.createFolder(''), StoreError);
  const a = s.createNotebook('A', f1.id);
  const b = s.createNotebook('B', f1.id);
  const c = s.createNotebook('C');
  assert.deepEqual(s.reorderPlace('notebook', b.id, -1), { position: 1, total: 2 });
  assert.deepEqual(s.notebooksIn(f1.id).map((x) => x.name), ['B', 'A']);
  assert.deepEqual(s.reorderPlace('notebook', c.id, -1), { edge: 'top' });
  assert.deepEqual(s.reorderPlace('folder', f2.id, -1), { position: 1, total: 2 });
  s.renameNotebook(a.id, 'Novo');
  assert.equal(s.getNotebook(a.id).name, 'Novo');
  s.moveNotebook(a.id, f2.id);
  assert.equal(s.getNotebook(a.id).folderId, f2.id);
});

test('UNI-19 excluir pasta exclui o que está dentro e a Lixeira restaura', () => {
  const s = new NotesStore(M.emptyData(), { clock: clockFrom() });
  const f = s.createFolder('P');
  const nb = s.createNotebook('C', f.id);
  s.createNote({ title: 'a', notebookId: nb.id });
  s.createNote({ title: 'b', folderId: f.id });
  const keep = s.createNote({ title: 'fora' });
  assert.deepEqual(s.folderContents(f.id), { notebooks: 1, notes: 2 });
  assert.deepEqual(s.deleteFolder(f.id), { notebooks: 1, notes: 2 });
  assert.deepEqual(s.notes.map((n) => n.id), [keep.id]);
  assert.equal(s.notebooks.length, 0);
  assert.equal(s.data.deleted.length, 4);
  const r = s.restoreFromTrash(f.id);
  assert.equal(r.count, 4);
  assert.equal(s.notes.length, 3);
  assert.equal(s.getNotebook(nb.id).folderId, f.id);
  assert.equal(s.data.deleted.length, 0);
});

test('UNI-20 excluir nota: Lixeira, marca e desfazer', () => {
  const s = new NotesStore(M.emptyData(), { clock: clockFrom() });
  const n = s.createNote({ title: 'a' });
  s.deleteNote(n.id);
  assert.equal(s.getNote(n.id), null);
  assert.equal(s.trashEntries().length, 1);
  assert.ok(s.undo().label.startsWith('Nota restaurada'));
  assert.ok(s.getNote(n.id));
  assert.throws(() => s.updateNote('x', { title: 'y' }), StoreError);
});

test('UNI-21 Lixeira apaga itens com mais de 30 dias', () => {
  const clock = clockFrom();
  const s = new NotesStore(M.emptyData(), { clock });
  s.deleteNote(s.createNote({ title: 'a' }).id);
  clock.advance(31 * 86400000);
  assert.equal(s.purgeTrash(), 1);
});

// ---- mesclagem ------------------------------------------------------------------------
function dataWith(notes, extra = {}) {
  return { ...M.emptyData(), notes, ...extra };
}
const N = (id, title, at, extra = {}) => ({ id, title, content: '', tags: [], laneId: 'todo', notebookId: null, folderId: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: at, completedAt: null, updatedBy: '', ...extra });

test('UNI-22 mesclagem: fica a versão mais recente e as notas dos dois lados', () => {
  const local = dataWith([N('a', 'A local', '2026-01-02T00:00:00.000Z'), N('b', 'B', '2026-01-01T00:00:00.000Z')]);
  const remote = dataWith([N('a', 'A remoto', '2026-01-03T00:00:00.000Z'), N('c', 'C', '2026-01-01T00:00:00.000Z')]);
  const { data, conflicts, changedFromRemote } = merge(local, remote, { now: T0 });
  assert.deepEqual(data.notes.map((n) => `${n.id}:${n.title}`).sort(), ['a:A remoto', 'b:B', 'c:C']);
  assert.equal(conflicts.length, 0);
  assert.ok(changedFromRemote);
});

test('UNI-23 mesclagem: exclusão num computador não volta pelo outro', () => {
  const local = dataWith([N('b', 'B', '2026-01-01T00:00:00.000Z')], { deleted: [{ id: 'a', kind: 'note', deletedAt: '2026-01-05T00:00:00.000Z' }] });
  const remote = dataWith([N('a', 'A', '2026-01-02T00:00:00.000Z'), N('b', 'B', '2026-01-01T00:00:00.000Z')]);
  const JAN10 = Date.parse('2026-01-10T00:00:00.000Z');
  const { data } = merge(local, remote, { now: JAN10 });
  assert.deepEqual(data.notes.map((n) => n.id), ['b']);
  // marcas com mais de 90 dias são apagadas
  assert.equal(merge(local, remote, { now: T0 }).data.deleted.length, 0);
  // editada depois da exclusão, a nota volta
  const remote2 = dataWith([N('a', 'A', '2026-01-09T00:00:00.000Z')]);
  assert.deepEqual(merge(local, remote2, { now: JAN10 }).data.notes.map((n) => n.id).sort(), ['a', 'b']);
});

test('UNI-24 mesclagem: mesma nota mudada nos dois lados vira cópia, nada se perde', () => {
  const base = new Map([['a', '2026-01-01T00:00:00.000Z']]);
  const local = dataWith([N('a', 'A', '2026-01-02T00:00:00.000Z', { content: '<p>local</p>' })]);
  const remote = dataWith([N('a', 'A', '2026-01-03T00:00:00.000Z', { content: '<p>remoto</p>', updatedBy: 'Notebook' })]);
  const { data, conflicts } = merge(local, remote, { base, device: 'Mac', now: T0 });
  assert.equal(conflicts.length, 1);
  assert.equal(data.notes.length, 2);
  const copy = data.notes.find((n) => n.id !== 'a');
  assert.equal(copy.content, '<p>local</p>');
  assert.equal(copy.title, 'A (versão de Mac)');
  assert.equal(data.notes.find((n) => n.id === 'a').content, '<p>remoto</p>');
});

test('UNI-25 mesclagem: ordem do lado que mudou por último; referências órfãs viram soltas', () => {
  const local = dataWith([N('a', 'A', '2026-01-01T00:00:00.000Z'), N('b', 'B', '2026-01-01T00:00:00.000Z')], { orderedAt: { notes: '2026-01-05T00:00:00.000Z' } });
  const remote = dataWith([N('b', 'B', '2026-01-01T00:00:00.000Z'), N('a', 'A', '2026-01-01T00:00:00.000Z', { notebookId: 'sumiu' })], { orderedAt: { notes: '2026-01-02T00:00:00.000Z' } });
  const { data } = merge(local, remote, { now: T0 });
  assert.deepEqual(data.notes.map((n) => n.id), ['a', 'b']);
  assert.equal(data.notes[0].notebookId, null);
});

test('UNI-26 importar junta por ID e conta os novos', () => {
  const local = dataWith([N('a', 'A', '2026-01-01T00:00:00.000Z')]);
  const inc = dataWith([N('a', 'A2', '2026-01-02T00:00:00.000Z'), N('z', 'Z', '2026-01-01T00:00:00.000Z')]);
  const { data, counts } = importInto(local, inc, T0);
  assert.equal(counts.notes, 1);
  assert.equal(data.notes.find((n) => n.id === 'a').title, 'A2');
});

// ---- datas ----------------------------------------------------------------------------
test('UNI-27 datas: formato brasileiro, hoje e ontem', () => {
  const now = new Date(2026, 11, 5, 15, 0).getTime();
  const today = new Date(2026, 11, 5, 14, 7).toISOString();
  const yesterday = new Date(2026, 11, 4, 9, 15).toISOString();
  const older = new Date(2026, 10, 1, 8, 5).toISOString();
  assert.equal(updatedLabel(today, now), 'Atualizada hoje às 14:07');
  assert.equal(updatedLabel(yesterday, now), 'Atualizada ontem às 09:15');
  assert.equal(updatedLabel(older, now), 'Atualizada em 01/11/2026 às 08:05');
  assert.equal(formatDate('nada'), '');
});

test('UNI-28 mesclagem parcial (Worker): só as notas diferentes, conflito, exclusão e ordem', async () => {
  const { applyPartial } = await import('../../src/core/merge.js');
  const local = dataWith([N('a', 'A', '2026-01-02T00:00:00.000Z', { content: '<p>local</p>' }), N('b', 'B', '2026-01-01T00:00:00.000Z'), N('c', 'C', '2026-01-01T00:00:00.000Z')]);
  const base = new Map([['a', '2026-01-01T00:00:00.000Z'], ['b', '2026-01-01T00:00:00.000Z'], ['c', '2026-01-01T00:00:00.000Z']]);
  const partial = {
    folders: [], notebooks: [], trash: [], orderedAt: {},
    notes: [N('a', 'A', '2026-01-03T00:00:00.000Z', { content: '<p>remoto</p>' }), N('d', 'D nova', '2026-01-03T00:00:00.000Z')],
    deleted: [{ id: 'c', kind: 'note', deletedAt: '2026-01-04T00:00:00.000Z' }],
  };
  const JAN = Date.parse('2026-01-10T00:00:00.000Z');
  const { data, conflicts, changedFromRemote } = applyPartial(local, partial, { base, device: 'Mac', now: JAN, order: ['d', 'b', 'a'], orderedAtNotes: '2026-01-05T00:00:00.000Z' });
  assert.ok(changedFromRemote);
  assert.equal(conflicts.length, 1);
  assert.equal(data.notes.find((n) => n.id === 'a').content, '<p>remoto</p>');
  assert.ok(data.notes.some((n) => n.title === 'A (versão de Mac)' && n.content === '<p>local</p>'));
  assert.ok(!data.notes.some((n) => n.id === 'c'));
  assert.deepEqual(data.notes.slice(0, 3).map((n) => n.id), ['d', 'b', 'a']);
  // nada diferente: nada muda
  const same = applyPartial(dataWith([N('x', 'X', '2026-01-01T00:00:00.000Z')]), { folders: [], notebooks: [], trash: [], orderedAt: {}, notes: [], deleted: [] }, { now: JAN });
  assert.equal(same.changedFromRemote, false);
});
