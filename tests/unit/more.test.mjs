// Testes de unidade: caminhos do store, do modelo, da busca e do zip ainda não cobertos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/core/model.js';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { SearchIndex, fold, searchText } from '../../src/core/search.js';
import { zipEntries, zipText } from '../../src/core/zip.js';
import { applyPartial, merge } from '../../src/core/merge.js';
import { htmlToText } from '../../src/core/markup.js';

const T0 = Date.parse('2026-12-05T12:00:00.000Z');

test('UNI-40 store: lugares, rótulos, contagens e operações de caderno e pasta', () => {
  let t = T0;
  const s = new NotesStore(M.emptyData(), { clock: () => t, device: 'Mac' });
  const f = s.createFolder('Projetos');
  const nb = s.createNotebook('Site', f.id);
  const solto = s.createNotebook('Casa');
  const a = s.createNote({ title: 'A', notebookId: nb.id });
  const b = s.createNote({ title: 'B', folderId: f.id });
  const c = s.createNote({ title: 'C', notebookId: 'nao-existe' });
  assert.equal(s.placeOf(a), 'caderno Site (pasta Projetos)');
  assert.equal(s.placeOf(b), 'pasta Projetos');
  assert.equal(s.placeOf(c), '');
  assert.equal(s.placeLabel({ notebookId: solto.id }), 'Caderno Casa');
  assert.equal(s.placeLabel({ notebookId: nb.id }), 'Caderno Site (pasta Projetos)');
  assert.equal(s.placeLabel({ folderId: f.id }), 'Pasta Projetos');
  assert.equal(s.placeLabel({}), 'Nota solta');
  assert.deepEqual(s.notebookContents(nb.id), { notes: 1 });
  assert.deepEqual(s.laneCounts(), { todo: 3, inprogress: 0, blocked: 0, done: 0 });
  assert.deepEqual(s.laneCounts({ kind: 'folder', id: f.id }), { todo: 2, inprogress: 0, blocked: 0, done: 0 });
  t += 1000;
  assert.equal(s.setLane(a.id, 'done').laneId, 'done');
  assert.equal(s.undo().label, 'Status voltou para Backlog');
  s.moveNote(c.id, { notebookId: solto.id });
  assert.equal(s.getNote(c.id).notebookId, solto.id);
  assert.equal(s.undo().label, 'Nota voltou ao local anterior');
  assert.equal(s.getNote(c.id).notebookId, null);
  s.renameFolder(f.id, 'Projetos 2026');
  assert.equal(s.getFolder(f.id).name, 'Projetos 2026');
  assert.throws(() => s.renameFolder(f.id, ' '), StoreError);
  assert.throws(() => s.renameFolder('x', 'y'), StoreError);
  assert.throws(() => s.renameNotebook('x', 'y'), StoreError);
  assert.throws(() => s.renameNotebook(nb.id, ''), StoreError);
  assert.equal(s.moveNotebook(nb.id, f.id).folderId, f.id, 'mesma pasta: nada muda');
  assert.throws(() => s.moveNotebook('x', null), StoreError);
  assert.deepEqual(s.deleteNotebook(nb.id), { notes: 1 });
  assert.throws(() => s.deleteNotebook(nb.id), StoreError);
  assert.throws(() => s.deleteFolder('x'), StoreError);
  assert.equal(s.emptyTrash(), 1);
  assert.throws(() => s.restoreFromTrash(nb.id), StoreError);
  assert.throws(() => s.reorderPlace('folder', 'x', 1), StoreError);
  assert.throws(() => s.reorderNote('x', 1, []), StoreError);
  assert.throws(() => s.shiftLane('x', 1), StoreError);
  assert.throws(() => s.setLane('x', 'done'), StoreError);
  assert.throws(() => s.moveNote('x', {}), StoreError);
  assert.throws(() => s.deleteNote('x'), StoreError);
  assert.equal(s.undo() === null || typeof s.undo() === 'object', true);
  const snap = s.snapshot();
  assert.equal(snap.format, 'notas-workflow');
  assert.equal(snap.app.name, 'notas-workflow-web');
  assert.ok(s.stamps().has(b.id));
});

test('UNI-41 desfazer que falha devolve a mensagem do erro', () => {
  const s = new NotesStore(M.emptyData(), { clock: () => T0 });
  const n = s.createNote({ title: 'X' });
  s.shiftLane(n.id, 1);
  s.deleteNote(n.id);
  s.emptyTrash();
  s.undo(); // desfaz a exclusão: o item já saiu da Lixeira
  const r = s.undo();
  assert.equal(r.failed, true);
  assert.match(r.label, /excluída/);
  assert.equal(new NotesStore().undo(), null);
});

test('UNI-42 desfazer em pilha limitada a 50 e restauração de caderno sem a pasta', () => {
  const s = new NotesStore(M.emptyData(), { clock: () => T0 });
  const n = s.createNote({ title: 'X' });
  for (let i = 0; i < 60; i += 1) s.shiftLane(n.id, i % 2 ? -1 : 1);
  assert.equal(s.undoStack.length, 50);
  const f = s.createFolder('F');
  const nb = s.createNotebook('N', f.id);
  s.createNote({ title: 'no caderno', notebookId: nb.id });
  s.deleteNotebook(nb.id);
  s.deleteFolder(f.id);
  s.restoreFromTrash(nb.id); // a pasta continua na Lixeira: o caderno volta sem pasta
  assert.equal(s.getNotebook(nb.id).folderId, null);
  assert.equal(s.notes.find((x) => x.title === 'no caderno').notebookId, nb.id);
});

test('UNI-43 modelo: tags, marcas, Lixeira, ordem e ids', () => {
  assert.deepEqual(M.cleanTags('a, A ,b,,'), ['a', 'b']);
  assert.deepEqual(M.cleanTags(5), []);
  assert.equal(M.cleanTags(Array.from({ length: 40 }, (_, i) => `t${i}`)).length, 30);
  const d = M.sanitizeData({
    notes: [], folders: [], notebooks: [],
    deleted: [{ id: 'a', kind: 'estranho', deletedAt: 'ontem' }, { id: '../x' }, null],
    trash: [{ kind: 'note', item: { id: 'n1', title: 'x' }, deletedAt: '2026-01-01T00:00:00.000Z' }, { item: { id: 'bad id' } }, { kind: 'x', item: { id: 'n2' }, children: 'não' }],
    orderedAt: { notes: '2026-01-01T00:00:00.000Z', folders: 'lixo' },
  }, '2026-12-05T00:00:00.000Z');
  assert.deepEqual(d.deleted, [{ id: 'a', kind: 'note', deletedAt: '2026-12-05T00:00:00.000Z' }]);
  assert.equal(d.trash.length, 2);
  assert.equal(d.trash[1].kind, 'note');
  assert.deepEqual(d.trash[1].children, []);
  assert.deepEqual(d.orderedAt, { notes: '2026-01-01T00:00:00.000Z' });
  assert.equal(M.laneName('xx'), 'Backlog');
  assert.equal(M.laneIndex('xx'), 0);
  assert.equal(M.parseIso('2026-01-01T00:00:00+03:00'), Date.parse('2026-01-01T00:00:00+03:00'));
  assert.equal(M.parseIso('2026-13-45T00:00:00.000Z'), null);
  const nb = M.makeNotebook({ name: 'x' });
  assert.equal(nb.folderId, null);
  const f = M.makeFolder({ name: 'y', now: T0 });
  assert.equal(f.createdAt, new Date(T0).toISOString());
  const saved = globalThis.crypto.randomUUID;
  try {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true });
    assert.match(M.newId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  } finally {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: saved, configurable: true });
  }
  assert.deepEqual(M.filterNotes([{ id: 'x' }], [], null).map((n) => n.id), ['x']);
});

test('UNI-44 busca: filtros por local, remoção, compactação e prefixos depois de pronta', () => {
  const idx = new SearchIndex();
  const notes = Array.from({ length: 30 }, (_, i) => ({
    id: `n${i}`, title: `tarefa ${i}`, content: `<p>texto comum ${i % 3 ? 'azul' : 'verde'}</p>`,
    updatedAt: new Date(T0 + i * 1000).toISOString(), laneId: i % 2 ? 'done' : 'todo',
    notebookId: i < 10 ? 'nb1' : null, folderId: i >= 10 && i < 20 ? 'f1' : null,
  }));
  idx.build(notes);
  assert.equal(idx.search('verde', { places: new Set(['nb1']) }).length, 4);
  assert.equal(idx.search('azul', { places: new Set(['loose']) }).length, 7);
  assert.equal(idx.search('azul', { places: new Set(['f1']), lanes: new Set(['done']) }).length, 4); // 11, 13, 17 e 19
  idx.remove('n0');
  idx.remove('nada');
  assert.equal(idx.search('verde').some((r) => r.id === 'n0'), false);
  // muitas edições: a compactação mantém só os documentos vivos
  for (let k = 0; k < 6; k += 1) for (const n of notes.slice(1)) idx.set({ ...n, content: `<p>versão ${k} ${n.id}</p>`, updatedAt: new Date(T0 + 1e6 + k).toISOString() });
  idx.compact();
  assert.equal(idx.dead, 0);
  assert.equal(idx.docs.length, 29);
  assert.deepEqual(idx.search('n5').map((r) => r.id), ['n5']);
  assert.ok(idx.search('v').length > 0, 'prefixo de uma letra depois da compactação');
  // nota nova depois de pronta entra nas listas de prefixo
  idx.set({ id: 'novo', title: 'xilofone', content: '', updatedAt: new Date(T0).toISOString(), laneId: 'todo' });
  assert.deepEqual(idx.search('x').map((r) => r.id), ['novo']);
  assert.deepEqual(idx.search('xi').map((r) => r.id), ['novo']);
  // só a data e o status mudaram: o documento é trocado no lugar
  idx.set({ id: 'novo', title: 'xilofone', content: '', updatedAt: new Date(T0 + 5).toISOString(), laneId: 'done' });
  assert.equal(idx.search('xilo', { lanes: new Set(['done']) }).length, 1);
  assert.equal(idx.entries.size, idx.size);
});

test('UNI-45 busca: texto de outros alfabetos e HTML com script', () => {
  assert.equal(fold('ÀÇÉÎÕÜ'), 'aceiou');
  assert.equal(fold('Ελληνικά'), 'ελληνικα');
  assert.equal(searchText('<p>a</p><script>x()</script><style>p{}</style>b &amp; c'), ' a   b & c');
  assert.equal(searchText(''), '');
});

test('UNI-46 zip comprimido (como o Word grava) e zip danificado', async () => {
  const data = new TextEncoder().encode('conteúdo comprimido '.repeat(50));
  const comp = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const name = new TextEncoder().encode('a.txt');
  const lh = new DataView(new ArrayBuffer(30));
  lh.setUint32(0, 0x04034b50, true); lh.setUint16(8, 8, true); lh.setUint32(18, comp.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
  const ch = new DataView(new ArrayBuffer(46));
  ch.setUint32(0, 0x02014b50, true); ch.setUint16(10, 8, true); ch.setUint32(20, comp.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, 0, true);
  const end = new DataView(new ArrayBuffer(22));
  const centralOff = 30 + name.length + comp.length;
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, 46 + name.length, true); end.setUint32(16, centralOff, true);
  const zip = new Uint8Array([...new Uint8Array(lh.buffer), ...name, ...comp, ...new Uint8Array(ch.buffer), ...name, ...new Uint8Array(end.buffer)]);
  const e = zipEntries(zip);
  assert.equal(await zipText(e, 'a.txt'), 'conteúdo comprimido '.repeat(50));
  assert.equal(await zipText(e, 'nao.txt'), null);
  assert.throws(() => zipEntries(new Uint8Array(100)), /zip/);
});

test('UNI-47 mesclagem parcial: versão local mais nova vence e vira cópia a remota; pasta excluída solta notas', () => {
  const N = (id, title, at, extra = {}) => ({ id, title, content: '', tags: [], laneId: 'todo', notebookId: null, folderId: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: at, completedAt: null, updatedBy: '', ...extra });
  const local = { ...M.emptyData(), folders: [{ id: 'f', name: 'F', color: '#FF9500', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }], notes: [N('a', 'A', '2026-01-05T00:00:00.000Z', { content: '<p>local</p>' }), N('b', 'B', '2026-01-01T00:00:00.000Z', { folderId: 'f' })] };
  const base = new Map([['a', '2026-01-01T00:00:00.000Z']]);
  const partial = { folders: [], notebooks: [], trash: [], orderedAt: {}, notes: [N('a', 'A', '2026-01-03T00:00:00.000Z', { content: '<p>remoto</p>' })], deleted: [{ id: 'f', kind: 'folder', deletedAt: '2026-01-04T00:00:00.000Z' }] };
  const JAN = Date.parse('2026-01-10T00:00:00.000Z');
  const r = applyPartial(local, partial, { base, remoteDevice: 'Windows', now: JAN });
  assert.equal(r.conflicts[0].winner, 'local');
  assert.equal(r.data.notes.find((n) => n.id === 'a').content, '<p>local</p>');
  assert.ok(r.data.notes.some((n) => n.title === 'A (versão de Windows)'));
  assert.equal(r.data.folders.length, 0);
  assert.equal(r.data.notes.find((n) => n.id === 'b').folderId, null);
  assert.equal(r.removed, true);
  // mesclagem completa com o mesmo cenário de pasta excluída
  const m = merge({ ...M.emptyData(), notebooks: [{ id: 'nb', name: 'x', folderId: 'f', color: '#007AFF', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] }, { ...M.emptyData(), deleted: [] }, { now: JAN });
  assert.equal(m.data.notebooks[0].folderId, null);
});

test('UNI-48 HTML de páginas comuns: div, títulos, código e entidades', () => {
  assert.equal(htmlToText('<div>um</div><div>dois</div>'), 'um\ndois');
  assert.equal(htmlToText('<pre>linha 1\nlinha 2</pre>'), '```\nlinha 1\nlinha 2\n```');
  assert.equal(htmlToText('<p>&#x41;&#66;&nbsp;&copy;&naoexiste;</p>'), 'AB ©&naoexiste;');
  assert.equal(htmlToText('<table><tr><td><p>a</p><p>b</p></td><td>c</td></tr></table>'), '| a<br>b | c |\n| --- | --- |');
});

test('UNI-49 atalhos: Ctrl+Shift+F e Ctrl+Shift+B por padrão, migração dos antigos e combinações do navegador recusadas', async () => {
  const { DEFAULT_SHORTCUTS, migrateShortcuts } = await import('../../src/ui/prefs.js');
  const { parseCombo } = await import('../../src/ui/shortcuts.js');
  assert.equal(DEFAULT_SHORTCUTS.newNote, 'Ctrl+Shift+KeyF');
  assert.equal(DEFAULT_SHORTCUTS.search, 'Ctrl+Shift+KeyB');
  // Quem estava com os padrões antigos passa para os novos
  const m = migrateShortcuts({ newNote: 'Alt+Shift+KeyN', search: 'Alt+Shift+KeyB' });
  assert.equal(m.newNote, 'Ctrl+Shift+KeyF');
  assert.equal(m.search, 'Ctrl+Shift+KeyB');
  // Quem escolheu outro atalho fica com o seu
  assert.equal(migrateShortcuts({ newNote: 'Alt+Shift+KeyJ' }).newNote, 'Alt+Shift+KeyJ');
  // Se o atalho novo já é de outra ação, o antigo fica
  const clash = migrateShortcuts({ newNote: 'Alt+Shift+KeyN', home: 'Ctrl+Shift+KeyF' });
  assert.equal(clash.newNote, 'Alt+Shift+KeyN');
  // Sem nada gravado, valem os padrões
  assert.deepEqual(migrateShortcuts({}), DEFAULT_SHORTCUTS);
  // Combinações do navegador
  for (const t of ['Ctrl+Shift+N', 'Ctrl+Shift+T', 'Ctrl+Shift+W', 'Ctrl+Shift+P', 'Ctrl+N']) assert.ok(parseCombo(t).error, t);
  assert.deepEqual(parseCombo('Ctrl+Shift+F'), { combo: 'Ctrl+Shift+KeyF' });
  assert.deepEqual(parseCombo('control+shift+b'), { combo: 'Ctrl+Shift+KeyB' });
});

test('UNI-50 planilha de importação: modelo legível, linhas do Excel viram notas sem perder texto', async () => {
  const P = await import('../../src/core/planilha.js');
  const { htmlToText } = await import('../../src/core/markup.js');
  const { makeZip } = await import('../../src/core/zip.js');
  // O modelo gerado é lido de volta: aba Notas com as cinco colunas
  const model = P.buildTemplateXlsx({ folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'n1', name: 'Site', folderId: 'f1' }] });
  assert.deepEqual((await P.readXlsxRows(model)).rows, [P.TEMPLATE_COLUMNS]);
  // Planilha montada à mão como o Excel grava: textos compartilhados, texto rico, células puladas, número e quebra de linha
  const sst = '<sst><si><t>Título</t></si><si><t>Status</t></si><si><t>Pasta</t></si><si><t>Caderno</t></si><si><t>Conteúdo</t></si><si><t>Responsável</t></si>'
    + '<si><r><t>Revisar </t></r><r><rPr><b/></rPr><t>relatório</t></r></si><si><t>em andamento</t></si><si><t>Projetos</t></si><si><t>Site</t></si>'
    + '<si><t xml:space="preserve">Linha 1&#10;---&#10;## não é título&#10;a &lt; b &amp; c_x000D_</t></si><si><t>Ana</t></si><si><t>Talvez</t></si></sst>';
  const sheet = '<worksheet><sheetData>'
    + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c><c r="F1" t="s"><v>5</v></c></row>'
    + '<row r="2"><c r="A2" t="s"><v>6</v></c><c r="B2" t="s"><v>7</v></c><c r="C2" t="s"><v>8</v></c><c r="D2" t="s"><v>9</v></c><c r="E2" t="s"><v>10</v></c><c r="F2" t="s"><v>11</v></c></row>'
    + '<row r="4"><c r="A4" t="inlineStr"><is><t>Outra</t></is></c><c r="B4" t="s"><v>12</v></c><c r="C4"><v>2026</v></c></row>'
    + '<row r="5"><c r="E5" t="inlineStr"><is><t>Sem título aqui&#10;segunda linha</t></is></c></row>'
    + '</sheetData></worksheet>';
  const wb = '<workbook xmlns:r="r"><sheets><sheet name="Notas" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const rels = '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';
  const stored = makeZip([{ name: 'xl/workbook.xml', data: wb }, { name: 'xl/_rels/workbook.xml.rels', data: rels }, { name: 'xl/sharedStrings.xml', data: sst }, { name: 'xl/worksheets/sheet1.xml', data: sheet }]);
  const { rows } = await P.readXlsxRows(stored);
  assert.equal(rows[1][0], 'Revisar relatório');
  // &#10; é quebra de linha; _x000D_ (retorno de carro, como o Excel grava) vira quebra de linha
  assert.equal(rows[1][4], 'Linha 1\n---\n## não é título\na < b & c\n');
  assert.deepEqual(rows[2], []);
  const existing = { folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'n1', name: 'Site', folderId: 'f1' }] };
  const { incoming, report } = P.rowsToImport(rows, existing, { now: Date.parse('2026-12-05T12:00:00Z'), device: 'PC' });
  assert.equal(incoming.notes.length, 3);
  const [a, b, c] = incoming.notes;
  // Pasta e caderno existentes são usados; o texto volta exatamente igual, sem virar formatação
  assert.equal(a.title, 'Revisar relatório');
  assert.equal(a.laneId, 'inprogress');
  assert.equal(a.notebookId, 'n1');
  assert.equal(htmlToText(a.content), `${rows[1][4]}\nResponsável: Ana`);
  assert.ok(!/<hr>|<h2>/.test(a.content));
  // Status desconhecido: Backlog, com o texto guardado; pasta "2026" criada
  assert.equal(b.laneId, 'todo');
  assert.match(htmlToText(b.content), /Status na planilha: Talvez/);
  assert.equal(incoming.folders.length, 1);
  assert.equal(incoming.folders[0].name, '2026');
  assert.equal(b.folderId, incoming.folders[0].id);
  // Linha sem título: a primeira linha do conteúdo vira o título; nada se perde
  assert.equal(c.title, 'Sem título aqui');
  assert.equal(htmlToText(c.content), 'Sem título aqui\nsegunda linha');
  assert.equal(report.unknownStatus, 1);
  assert.equal(report.titleFromContent, 1);
  assert.deepEqual(report.extraColumns, ['Responsável']);
  assert.match(P.importSummary(report), /^Importadas 3 notas, com 1 pasta nova\. Atenção: .*a coluna Responsável foi guardada/);
});

test('UNI-51 importação: cadernos por pasta, título longo guardado inteiro, .json em lista e cabeçalhos em outros nomes', async () => {
  const P = await import('../../src/core/planilha.js');
  const { htmlToText } = await import('../../src/core/markup.js');
  const long = 'x'.repeat(250);
  const rows = [
    ['titulo', 'situação', 'Pasta', 'Caderno', 'descrição'],
    ['A', 'feito', 'Nova', 'Cad', ''],
    ['B', 'BLOQUEADO', 'nova', 'cad', ''], // mesma pasta e caderno (sem diferenciar maiúsculas)
    ['C', '', '', 'Cad', ''], // caderno sem pasta: usa o "Cad" que já foi criado
    [long, 'Backlog', 'Outra', 'Cad', 'corpo'], // mesmo nome de caderno, outra pasta: caderno novo
  ];
  const { incoming, report } = P.rowsToImport(rows, { folders: [], notebooks: [] });
  assert.deepEqual(incoming.folders.map((f) => f.name), ['Nova', 'Outra']);
  assert.deepEqual(incoming.notebooks.map((n) => n.name), ['Cad', 'Cad']);
  const [a, b, c, d] = incoming.notes;
  assert.equal(a.laneId, 'done');
  assert.ok(a.completedAt);
  assert.equal(b.laneId, 'blocked');
  assert.equal(a.notebookId, b.notebookId);
  assert.equal(c.notebookId, a.notebookId);
  assert.notEqual(d.notebookId, a.notebookId);
  assert.equal(d.title.length, 200);
  assert.equal(htmlToText(d.content), `Título completo: ${long}\ncorpo`);
  assert.equal(report.longTitles, 1);
  // .json: lista de objetos
  const json = P.rowsFromJson([{ Título: 'J1', Status: 'Concluído', Pasta: 'P' }, { Título: 'J2', Conteúdo: 'texto', Extra: 7 }]);
  const r2 = P.rowsToImport(json, { folders: [], notebooks: [] });
  assert.deepEqual(r2.incoming.notes.map((n) => n.title), ['J1', 'J2']);
  assert.equal(htmlToText(r2.incoming.notes[1].content), 'texto\nExtra: 7');
  // Sem coluna Título: erro claro
  assert.throws(() => P.rowsToImport([['Qualquer'], ['x']], { folders: [], notebooks: [] }), /coluna Título/);
  assert.equal(P.rowsFromJson({ nada: 1 }), null);
});

test('UNI-52 planilha gravada por outro programa (openpyxl: zip comprimido e textos compartilhados) é lida inteira', async () => {
  const P = await import('../../src/core/planilha.js');
  const { htmlToText } = await import('../../src/core/markup.js');
  const { readFileSync } = await import('node:fs');
  const { rows } = await P.readXlsxRows(readFileSync(new URL('../fixtures/preenchida-openpyxl.xlsx', import.meta.url)));
  assert.deepEqual(rows[0], ['Título', 'Status', 'Pasta', 'Caderno', 'Conteúdo', 'Responsável']);
  assert.equal(rows[1][4], 'Linha 1\nLinha 2\n---\n## não é título');
  const { incoming } = P.rowsToImport(rows, { folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'n1', name: 'Site', folderId: 'f1' }] });
  assert.equal(incoming.notes.length, 7);
  assert.equal(htmlToText(incoming.notes[0].content), 'Linha 1\nLinha 2\n---\n## não é título\nResponsável: Wellington');
  assert.equal(incoming.notes[0].notebookId, 'n1');
});

test('UNI-HC-01 filtro com vários cadernos: só as notas desses cadernos, nenhuma solta nem de pasta', () => {
  const notes = [
    { id: 'a', notebookId: 'nb1' }, { id: 'b', notebookId: 'nb2' }, { id: 'c', notebookId: 'nb3' },
    { id: 'd', folderId: 'f1' }, { id: 'e' },
  ];
  const nbs = [{ id: 'nb1', folderId: 'f1' }, { id: 'nb2', folderId: null }, { id: 'nb3', folderId: null }];
  assert.deepEqual(M.filterNotes(notes, nbs, { kind: 'notebooks', id: null, ids: ['nb1', 'nb3'] }).map((n) => n.id), ['a', 'c']);
  assert.deepEqual(M.filterNotes(notes, nbs, { kind: 'notebooks', id: null, ids: [] }).map((n) => n.id), []);
  assert.deepEqual(M.filterNotes(notes, nbs, { kind: 'notebooks', id: null }).map((n) => n.id), []);
});

test('UNI-OR-01 ordem das notas: manual, alteradas recentemente, mais novas e mais antigas', () => {
  const notes = [
    { id: 'a', createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-10T10:00:00.000Z' },
    { id: 'b', createdAt: '2026-12-03T10:00:00.000Z', updatedAt: '2026-12-04T10:00:00.000Z' },
    { id: 'c', createdAt: '2026-12-02T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z' },
    { id: 'd', createdAt: '2026-12-02T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z' },
  ];
  const ids = (sort) => M.sortNotes(notes, sort).map((n) => n.id);
  assert.equal(M.sortNotes(notes, 'manual'), notes);
  assert.deepEqual(ids('updated'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids('newest'), ['b', 'c', 'd', 'a']); // empate c/d: ordem manual
  assert.deepEqual(ids('oldest'), ['a', 'c', 'd', 'b']);
  assert.deepEqual(ids('qualquer'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(notes.map((n) => n.id), ['a', 'b', 'c', 'd']); // não muda a lista original
  assert.equal(M.sortName('newest'), 'Mais novas primeiro');
  assert.equal(M.sortName('x'), 'Ordem manual');
});

test('UNI-AV-01 avisos somem em 20 segundos por padrão', async () => {
  const N = await import('../../src/ui/notices.js');
  assert.equal(N.NOTICE_SECONDS, 20);
  delete globalThis.__nwwAvisoMs;
  assert.equal(N.noticeMs(), 20000);
  globalThis.__nwwAvisoMs = 500;
  assert.equal(N.noticeMs(), 500);
  globalThis.__nwwAvisoMs = -1;
  assert.equal(N.noticeMs(), 20000);
  delete globalThis.__nwwAvisoMs;
});

test('UNI-TF-01 tarefas no .md: seção final "## Tarefas" lida e gravada; no meio do texto continua texto', async () => {
  const V = await import('../../src/core/vault.js');
  const { textToHtml } = await import('../../src/core/markup.js');
  // Ida e volta pelo arquivo.
  const note = { ...M.makeNote({ title: 'Relatório', now: Date.parse('2026-12-19T10:00:00Z') }), content: textToHtml('Texto da nota'), tasks: [{ text: 'Levantar números', done: true }, { text: 'Revisar com a squad', done: false }] };
  const file = V.noteFile(note);
  assert.match(file, /Texto da nota\n\n## Tarefas\n- \[x\] Levantar números\n- \[ \] Revisar com a squad\n$/);
  const read = V.readVault({ files: [{ path: 'Relatório.md', text: file, mtime: 1 }] }).data.notes[0];
  assert.deepEqual(read.tasks, note.tasks);
  assert.equal(read.content, note.content);
  assert.equal(read.updatedAt, note.updatedAt); // verificação confere: não conta como edição por fora
  // Arquivo antigo, sem tarefas: nada muda.
  const plain = V.noteFile({ ...note, tasks: [] });
  assert.ok(!plain.includes('## Tarefas'));
  // "## Tarefas" no meio do texto, ou com linha que não é tarefa: continua texto.
  assert.deepEqual(M.splitTasks('## Tarefas\n- [ ] a\n\n## Depois\ntexto').tasks, []);
  assert.deepEqual(M.splitTasks('Intro\n## Tarefas\n- [ ] a\nlinha solta').tasks, []);
  assert.deepEqual(M.splitTasks('Intro\n## Tarefas\n').tasks, []);
  const s = M.splitTasks('Intro\n\n## Tarefas\n- [X] Feita\n* [ ] Aberta com acentuação\n\n');
  assert.equal(s.text, 'Intro');
  assert.deepEqual(s.tasks, [{ text: 'Feita', done: true }, { text: 'Aberta com acentuação', done: false }]);
  // Só tarefas, sem texto.
  assert.deepEqual(M.splitTasks('## Tarefas\n- [ ] só').text, '');
  // Limites.
  assert.equal(M.cleanTasks(Array.from({ length: 250 }, (_, i) => ({ text: `t${i}` }))).length, M.MAX_TASKS);
  assert.equal(M.cleanTasks([{ text: 'x'.repeat(400) }])[0].text.length, M.MAX_TASK);
  assert.deepEqual(M.cleanTasks([{ text: '  ' }, null, { text: 'ok', done: 'sim' }]), [{ text: 'ok', done: false }]);
  assert.equal(M.taskProgressText({ tasks: [{ text: 'a', done: true }, { text: 'b', done: false }] }), '1 de 2 tarefas');
  assert.equal(M.taskProgressText({ tasks: [] }), '');
  assert.match(M.contentWithTasks({ content: '<p>x</p>', tasks: [{ text: '<b>a</b>', done: true }] }), /☑ &lt;b&gt;a&lt;\/b&gt;/);
});

test('UNI-TF-02 store: incluir, marcar, renomear, excluir, mover e concluir com tarefas; regras do Concluído', () => {
  let t = Date.parse('2026-12-19T10:00:00Z');
  const s = new NotesStore(M.emptyData(), { clock: () => (t += 1000), device: 'Mac' });
  const n = s.createNote({ title: 'Relatório' });
  s.addTask(n.id, 'Levantar');
  s.addTask(n.id, 'Revisar');
  s.addTask(n.id, 'Enviar');
  assert.throws(() => s.addTask(n.id, '   '), StoreError);
  s.toggleTask(n.id, 0, true);
  assert.equal(M.taskProgressText(s.getNote(n.id)), '1 de 3 tarefas');
  s.renameTask(n.id, 1, 'Revisar com a squad');
  assert.equal(s.moveTask(n.id, 2, -1), 1);
  assert.equal(s.moveTask(n.id, 0, -1), -1);
  assert.deepEqual(s.getNote(n.id).tasks.map((x) => x.text), ['Levantar', 'Enviar', 'Revisar com a squad']);
  s.deleteTask(n.id, 1);
  assert.equal(s.getNote(n.id).tasks.length, 2);
  s.undo();
  assert.deepEqual(s.getNote(n.id).tasks.map((x) => x.text), ['Levantar', 'Enviar', 'Revisar com a squad']);
  // Concluir com tarefas: tudo marcado e status Concluído num passo; Desfazer volta os dois.
  s.completeTasksAndSetLane(n.id, 'done');
  assert.equal(s.getNote(n.id).laneId, 'done');
  assert.ok(s.getNote(n.id).tasks.every((x) => x.done));
  // Nota em Concluído: não desmarca, e a tarefa nova já entra marcada.
  assert.throws(() => s.toggleTask(n.id, 0, false), /Para desmarcar uma tarefa, mova a nota para outro status/);
  s.addTask(n.id, 'Mais uma');
  assert.deepEqual(s.getNote(n.id).tasks.at(-1), { text: 'Mais uma', done: true });
  s.undo(); // tira a tarefa incluída
  s.undo(); // volta o status e reabre as tarefas
  assert.equal(s.getNote(n.id).laneId, 'todo');
  assert.deepEqual(s.getNote(n.id).tasks.map((x) => x.done), [true, false, false]);
  // Fora do Concluído, desmarca normalmente.
  s.toggleTask(n.id, 0, false);
  assert.equal(M.openTasks(s.getNote(n.id)).length, 3);
});

test('UNI-TF-03 tarefas mudadas nos dois computadores são juntadas; a busca encontra o texto da tarefa', async () => {
  const { mergeTasks } = await import('../../src/core/merge.js');
  const winner = { tasks: [{ text: 'A', done: true }, { text: 'B', done: false }] };
  const loser = { tasks: [{ text: 'a', done: false }, { text: 'C', done: false }] };
  assert.deepEqual(mergeTasks(winner, loser), [{ text: 'A', done: true }, { text: 'B', done: false }, { text: 'C', done: false }]);
  assert.equal(mergeTasks(winner, { tasks: [] }), winner.tasks);
  // merge(): a mesma nota mudada nos dois lados desde a base.
  const base = new Map([['n1', '2026-12-19T10:00:00.000Z']]);
  const mk = (upd, tasks) => ({ ...M.emptyData(), notes: [{ id: 'n1', title: 'T', content: '', tags: [], tasks, laneId: 'todo', notebookId: null, folderId: null, createdAt: '2026-12-19T09:00:00.000Z', updatedAt: upd, completedAt: null, updatedBy: '' }] });
  const local = mk('2026-12-19T10:05:00.000Z', [{ text: 'A', done: true }]);
  const remote = mk('2026-12-19T10:06:00.000Z', [{ text: 'A', done: false }, { text: 'Nova do outro', done: false }]);
  const out = merge(local, remote, { base, now: Date.parse('2026-12-19T10:10:00Z') });
  const merged = (out.data || out).notes.find((n) => n.id === 'n1');
  assert.deepEqual(merged.tasks.map((x) => x.text), ['A', 'Nova do outro']);
  // Busca.
  const idx = new SearchIndex();
  idx.set({ id: 'n2', title: 'Sem pista', content: '<p>nada</p>', tasks: [{ text: 'Enviar ao diretor', done: false }], laneId: 'todo', notebookId: null, folderId: null, updatedAt: '2026-12-19T10:00:00.000Z' });
  assert.deepEqual(idx.search('diretor').map((r) => r.id), ['n2']);
});

test('UNI-VC-01 situação do vencimento: atrasada, hoje, amanhã, próximos 7 dias e depois; viradas e horário de verão', () => {
  const n = (dueDate, laneId = 'todo') => ({ dueDate, laneId });
  assert.deepEqual(M.dueState(n('2026-12-18'), '2026-12-19'), { kind: 'overdue', days: 1 });
  assert.deepEqual(M.dueState(n('2026-12-19'), '2026-12-19'), { kind: 'today', days: 0 });
  assert.deepEqual(M.dueState(n('2026-12-20'), '2026-12-19'), { kind: 'tomorrow', days: 1 });
  assert.deepEqual(M.dueState(n('2026-12-26'), '2026-12-19'), { kind: 'week', days: 7 });
  assert.deepEqual(M.dueState(n('2026-12-27'), '2026-12-19'), { kind: 'later', days: 8 });
  // Virada de mês e de ano.
  assert.deepEqual(M.dueState(n('2027-01-01'), '2026-12-31'), { kind: 'tomorrow', days: 1 });
  assert.deepEqual(M.dueState(n('2026-11-30'), '2026-12-01'), { kind: 'overdue', days: 1 });
  assert.deepEqual(M.dueState(n('2028-03-01'), '2028-02-28'), { kind: 'week', days: 2 }); // ano bissexto
  // Horário de verão (mudança de hora não muda a conta de dias).
  assert.equal(M.daysBetween('2026-03-07', '2026-03-09'), 2);
  assert.equal(M.daysBetween('2026-10-31', '2026-11-02'), 2);
  // Textos sempre escritos.
  assert.equal(M.dueText(n('2026-12-16'), '2026-12-19'), 'Atrasada há 3 dias (venceu em 16/12/2026)');
  assert.equal(M.dueText(n('2026-12-18'), '2026-12-19'), 'Atrasada há 1 dia (venceu em 18/12/2026)');
  assert.equal(M.dueText(n('2026-12-19'), '2026-12-19'), 'Vence hoje (19/12/2026)');
  assert.equal(M.dueText(n('2026-12-20'), '2026-12-19'), 'Vence amanhã (20/12/2026)');
  assert.equal(M.dueText(n('2026-12-24'), '2026-12-19'), 'Vence em 5 dias (24/12/2026)');
  assert.equal(M.dueText(n('2027-02-10'), '2026-12-19'), 'Vence em 10/02/2027');
  assert.equal(M.dueText(n(null), '2026-12-19'), '');
  // Datas válidas e inválidas.
  assert.equal(M.cleanDue('2026-12-22'), '2026-12-22');
  for (const bad of ['2026-02-30', '22/12/2026', '2026-13-01', '', null, 20261222, '1800-01-01']) assert.equal(M.cleanDue(bad), null, String(bad));
  assert.match(M.todayKey(Date.parse('2026-12-19T15:00:00Z')), /^2026-12-19$/);
});

test('UNI-VC-02 nota concluída não conta como atrasada nem a vencer', () => {
  const done = { dueDate: '2026-12-10', laneId: 'done' };
  assert.equal(M.dueState(done, '2026-12-19'), null);
  assert.equal(M.isDueSoon(done, '2026-12-19'), false);
  assert.equal(M.dueText(done, '2026-12-19'), 'Vencimento: 10/12/2026');
  assert.equal(M.isDueSoon({ dueDate: '2026-12-10', laneId: 'blocked' }, '2026-12-19'), true);
  assert.equal(M.isDueSoon({ dueDate: '2026-12-27', laneId: 'todo' }, '2026-12-19'), false);
});

test('UNI-VC-03 .md grava e lê vence_em; data inválida é ignorada; notas sem data não mudam', async () => {
  const V = await import('../../src/core/vault.js');
  const base = M.makeNote({ title: 'Prazo', now: Date.parse('2026-12-19T10:00:00Z') });
  const withDue = { ...base, dueDate: '2026-12-22' };
  const file = V.noteFile(withDue);
  assert.match(file, /\nvence_em: 2026-12-22\n/);
  const back = V.readVault({ files: [{ path: 'Prazo.md', text: file, mtime: 1 }] }).data.notes[0];
  assert.equal(back.dueDate, '2026-12-22');
  assert.equal(back.updatedAt, withDue.updatedAt); // a verificação confere
  // Sem data: o arquivo é igual ao de antes da funcionalidade (sem a linha e com a mesma verificação).
  assert.ok(!V.noteFile(base).includes('vence_em'));
  // Data inválida escrita por fora: ignorada.
  const bad = V.readVault({ files: [{ path: 'Prazo.md', text: file.replace('2026-12-22', '2026-02-31'), mtime: 2 }] }).data.notes[0];
  assert.equal(bad.dueDate, null);
  // Store: definir, remover e desfazer.
  let t = Date.parse('2026-12-19T10:00:00Z');
  const s = new NotesStore(M.emptyData(), { clock: () => (t += 1000), device: 'Mac' });
  const n = s.createNote({ title: 'X' });
  s.setDue(n.id, '2026-12-24');
  assert.equal(s.getNote(n.id).dueDate, '2026-12-24');
  assert.throws(() => s.setDue(n.id, '2026-02-30'), StoreError);
  s.setDue(n.id, null);
  assert.equal(s.getNote(n.id).dueDate, null);
  s.undo();
  assert.equal(s.getNote(n.id).dueDate, '2026-12-24');
});

test('UNI-VC-04 ordem "Vencimento mais próximo": sem data no fim; empate na ordem manual', () => {
  const notes = [
    { id: 'a', dueDate: null }, { id: 'b', dueDate: '2026-12-25' }, { id: 'c', dueDate: '2026-12-20' },
    { id: 'd', dueDate: '2026-12-25' }, { id: 'e', dueDate: null },
  ];
  assert.deepEqual(M.sortNotes(notes, 'due').map((n) => n.id), ['c', 'b', 'd', 'a', 'e']);
  assert.equal(M.sortName('due'), 'Vencimento mais próximo');
});

test('UNI-FX-01 posição de fixada no .md: ida e volta; valor inválido ignorado; sem fixada nada muda', async () => {
  const V = await import('../../src/core/vault.js');
  const base = M.makeNote({ title: 'Contatos', now: Date.parse('2026-12-19T10:00:00Z') });
  const file = V.noteFile({ ...base, pinned: 3 });
  assert.match(file, /\nfixada: 3\n/);
  const back = V.readVault({ files: [{ path: 'Contatos.md', text: file, mtime: 1 }] }).data.notes[0];
  assert.equal(back.pinned, 3);
  assert.equal(back.updatedAt, base.updatedAt); // verificação confere
  assert.ok(!V.noteFile(base).includes('fixada'));
  for (const bad of ['sim', '0', '-1', '2.5']) {
    const n = V.readVault({ files: [{ path: 'Contatos.md', text: file.replace('fixada: 3', `fixada: ${bad}`), mtime: 2 }] }).data.notes[0];
    assert.equal(n.pinned, null, bad);
  }
  assert.equal(M.cleanPinned('7'), 7);
  assert.equal(M.cleanPinned(true), null);
  assert.deepEqual(M.pinnedNotes([{ id: 'a', pinned: 2 }, { id: 'b', pinned: null }, { id: 'c', pinned: 1 }, { id: 'd', pinned: 2 }]).map((n) => n.id), ['c', 'a', 'd']);
  assert.deepEqual(M.filterNotes([{ id: 'a', pinned: 2 }, { id: 'b' }, { id: 'c', pinned: 1 }], [], { kind: 'pinned' }).map((n) => n.id), ['c', 'a']);
});

test('UNI-FX-02 fixar, desafixar, limite de 10, mudar a ordem e Desfazer', () => {
  let t = Date.parse('2026-12-19T10:00:00Z');
  const s = new NotesStore(M.emptyData(), { clock: () => (t += 1000), device: 'Mac' });
  const ids = Array.from({ length: 11 }, (_, i) => s.createNote({ title: `N${i + 1}` }).id);
  for (const id of ids.slice(0, 10)) s.pin(id);
  assert.deepEqual(s.pinnedNotes().map((n) => n.title), ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N10']);
  assert.throws(() => s.pin(ids[10]), /Já há 10 notas fixadas, o máximo/);
  assert.equal(s.movePinned(ids[2], -1), 2);
  assert.deepEqual(s.pinnedNotes().slice(0, 3).map((n) => n.title), ['N1', 'N3', 'N2']);
  assert.equal(s.movePinned(ids[0], -1), -1);
  s.unpin(ids[0]);
  assert.equal(s.pinnedNotes().length, 9);
  s.undo();
  assert.equal(s.pinnedNotes()[0].title, 'N1');
  s.unpin(ids[5]);
  s.pin(ids[10]); // depois de desafixar, cabe outra; entra no fim
  assert.equal(s.pinnedNotes().at(-1).title, 'N11');
});

test('UNI-AR atalho Nova anotação: Ctrl+Shift+O por padrão, aceito, sem repetir outro; quem já usa Ctrl+Shift+O fica com o seu', async () => {
  const { DEFAULT_SHORTCUTS, migrateShortcuts } = await import('../../src/ui/prefs.js');
  const { parseCombo, SHORTCUT_ACTIONS } = await import('../../src/ui/shortcuts.js');
  assert.equal(DEFAULT_SHORTCUTS.newAnnotation, 'Ctrl+Shift+KeyO');
  assert.ok(SHORTCUT_ACTIONS.some(([a, t]) => a === 'newAnnotation' && t === 'Nova anotação para uma pessoa'));
  assert.deepEqual(parseCombo('Ctrl+Shift+O'), { combo: 'Ctrl+Shift+KeyO' });
  const all = Object.values(DEFAULT_SHORTCUTS).filter(Boolean); // o Assunto para uma pessoa vem sem atalho
  assert.equal(new Set(all).size, all.length); // nenhum padrão repetido
  for (const c of all) assert.ok(!parseCombo(c.replace(/Key|Digit/, '')).error, c);
  // Quem já escolheu Ctrl+Shift+O para outra ação continua com ela; a anotação fica sem atalho.
  const m = migrateShortcuts({ home: 'Ctrl+Shift+KeyO' });
  assert.equal(m.home, 'Ctrl+Shift+KeyO');
  assert.equal(m.newAnnotation, '');
  assert.equal(migrateShortcuts({}).newAnnotation, 'Ctrl+Shift+KeyO');
});

test('UNI-VEN cor e texto do vencimento: limites da regra, virada de mês, de ano e 29 de fevereiro', () => {
  const at = (due, today, laneId = 'todo') => { const n = { dueDate: due, laneId }; return [M.dueLevel(n, today), M.dueStatus(n, today)]; };
  const T = '2026-12-27';
  assert.deepEqual(at('2026-11-27', T), ['late', 'Atrasada há 30 dias']);
  assert.deepEqual(at('2026-12-26', T), ['late', 'Atrasada há 1 dia']);
  assert.deepEqual(at(T, T), ['soon', 'Vence hoje']);
  assert.deepEqual(at('2026-12-28', T), ['soon', 'Vence amanhã']);
  assert.deepEqual(at('2027-01-01', T), ['soon', 'Vence em 5 dias'], 'vira o ano');
  assert.deepEqual(at('2027-01-02', T), ['ok', 'Vence em 6 dias']);
  assert.deepEqual(at('2027-01-03', T), ['ok', 'Vence em 7 dias']);
  assert.deepEqual(at('2028-02-29', '2028-02-28'), ['soon', 'Vence amanhã']);
  assert.deepEqual(at('2028-03-01', '2028-02-24'), ['ok', 'Vence em 6 dias'], 'fevereiro com 29 dias');
  assert.deepEqual(at('2027-03-01', '2027-02-24'), ['soon', 'Vence em 5 dias']);
  assert.deepEqual(at('2026-12-01', T, 'done'), [null, '']);
  assert.deepEqual(at(null, T), [null, '']);
});
