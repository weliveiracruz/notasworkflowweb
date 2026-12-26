// Comentários das notas (COM-xx): a seção no .md, a mesclagem um a um, a busca e as versões anteriores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitComments, withComments, commentsText, cleanComments, commentTitle, lowerHeadings, mergeComments, stampOf } from '../../src/core/comments.js';
import { NotesStore, StoreError } from '../../src/core/store.js';
import { sanitizeData, splitTasks } from '../../src/core/model.js';
import { splitAttachments, withAttachments } from '../../src/core/attachments.js';
import { textToHtml, htmlToText } from '../../src/core/markup.js';
import { merge, applyPartial, applyRefresh } from '../../src/core/merge.js';
import { SearchIndex } from '../../src/core/search.js';
import { versionOf } from '../../src/core/unknown.js';
import { noteBody, withTasks } from '../../src/core/vault.js';
import { noteKey } from '../../src/storage/vault-client.js';
import { toMarkdown, toHtml, collect } from '../../src/core/exporter.js';
import { noteForMail } from '../../src/ui/share.js';
import { Serializer } from '../../src/app/persistence.js';
import { open, base, futureDisk, diffOf, keepsHead } from './pasta-futura.mjs';

const C = (id, at, text, more = {}) => ({ id, at, device: 'Mac', content: textToHtml(text), ...more });
const round = (text) => { const s = splitComments(text); return withComments(htmlToText(textToHtml(s.text)), s.comments); };
const texts = (n) => (n.comments || []).map((c) => htmlToText(c.content));

test('COM-01 a seção no arquivo: legível, depois do conteúdo e antes de Anexos e Tarefas', async () => {
  const { disk, ids } = await base();
  const s = await open(disk);
  s.store.addComment(ids.note, textToHtml('Falei com o **fornecedor**.\n\n- prazo\n- custo'));
  await s.save();
  const text = disk.text(disk.find(/Ata\.md$/));
  assert.match(text, /\n## Comentários\n\n### \d{4}-\d\d-\d\d \d\d:\d\d — antigo <!-- id: [\w-]+ -->\n\nFalei com o \*\*fornecedor\*\*\.\n\n- prazo\n- custo\n\n## Anexos\n/);
  assert.ok(text.indexOf('## Pauta') < text.indexOf('## Comentários') && text.indexOf('## Anexos') < text.indexOf('## Tarefas'));
  assert.equal(JSON.parse(disk.text('notas/_controle.json')).versao, 3);
  assert.equal(JSON.parse(disk.text('pessoas/_controle.json')).versao, 1);
});

test('COM-02 ler e gravar de novo não muda nenhum byte, nem quem alterou nem quando', async () => {
  const { disk, ids } = await base();
  const s = await open(disk);
  const c = s.store.addComment(ids.note, textToHtml('um\n\n## Título meu\n\n```\n## Comentários\n### 2026-01-01 10:00 — x\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |'));
  s.store.updateComment(ids.note, c.id, `${c.content}<p>fim</p>`);
  await s.save();
  const before = disk.dump();
  const note = s.store.getNote(ids.note);
  const s2 = await open(disk);
  assert.deepEqual(s2.store.getNote(ids.note).comments, note.comments);
  assert.equal(s2.store.getNote(ids.note).updatedAt, note.updatedAt);
  assert.equal(s2.store.getNote(ids.note).content, note.content);
  await s2.save();
  assert.deepEqual(diffOf(before, disk.dump()), []);
});

test('COM-03 pasta sem comentários continua igual, no formato 1, depois de abrir e gravar', async () => {
  const { disk } = await base();
  const before = disk.dump();
  const s = await open(disk);
  assert.equal(versionOf(s.store.data), 1);
  await s.save();
  assert.deepEqual(diffOf(before, disk.dump()), []);
  assert.doesNotMatch(Object.values(before).join('\n'), /Comentários/);
});

test('COM-04 "## Comentários" escrito no texto da nota continua sendo texto', () => {
  for (const t of ['a\n\n## Comentários\n\nnada de data', 'a\n\n## Comentários', '## Comentários\n\n### Reunião\n\nx', '## Comentários\n\n### 2026-13-40 10:00 — Mac\n\nx', '## Comentários\n\n### 2026-12-18 25:00\n\nx',
    '```\n## Comentários\n\n### 2026-12-18 14:30 — Mac\n```', '### 2026-12-18 14:30 — Mac\n\nx', '## Comentários do cliente\n\n### 2026-12-18 14:30\n\nx']) {
    assert.deepEqual(splitComments(t), { text: t, comments: [] }, t);
  }
});

test('COM-05 uma seção "## Comentários" do texto e a de verdade convivem', () => {
  const own = 'a\n\n## Comentários\n\nmeu texto';
  const text = withComments(own, [C('c1', '2026-12-18 14:30', 'oi')]);
  const s = splitComments(text);
  assert.equal(s.text, own);
  assert.equal(s.comments.length, 1);
  assert.equal(round(text), text);
});

test('COM-06 escrito à mão em outro editor: sem id, sem computador, com outros traços', () => {
  const s = splitComments('texto\n\n## Comentários\n### 2026-12-18 14:30 - Celular\nfui lá\n\n### 2026-12-17 09:05\nantes\n### 2026-12-19 08:00 — Mac\n');
  assert.deepEqual(s.comments.map((c) => [c.at, c.device, htmlToText(c.content)]), [['2026-12-17 09:05', '', 'antes'], ['2026-12-18 14:30', 'Celular', 'fui lá'], ['2026-12-19 08:00', 'Mac', '']]);
  assert.equal(new Set(s.comments.map((c) => c.id)).size, 3);
  assert.deepEqual(splitComments('texto\n\n## Comentários\n### 2026-12-18 14:30 - Celular\nfui lá\n').comments[0].id, s.comments[1].id, 'o mesmo id a cada leitura');
  assert.equal(commentTitle(s.comments[0]), '17/12/2026 às 09:05');
  assert.equal(commentTitle(s.comments[1]), '18/12/2026 às 14:30, Celular');
});

test('COM-07 texto escrito depois da seção, com outro título, volta para o conteúdo', () => {
  const s = splitComments('a\n\n## Comentários\n\n### 2026-12-18 14:30 — Mac <!-- id: c1 -->\n\noi\n\n## Conclusão\n\nfeito');
  assert.equal(s.text, 'a\n\n## Conclusão\n\nfeito');
  assert.equal(htmlToText(s.comments[0].content), 'oi');
  // Título 2 no meio de um comentário, com outro comentário depois: fica no comentário, e nenhum vai parar no conteúdo.
  const m = splitComments('a\n\n## Comentários\n\n### 2026-12-18 14:30 — Mac\n\n## Decisão\n\nsim\n\n### 2026-12-19 09:00 — Mac\n\ndois');
  assert.equal(m.text, 'a');
  assert.deepEqual(m.comments.map((c) => htmlToText(c.content)), ['#### Decisão\n\nsim', 'dois']);
});

test('COM-08 nada escrito num comentário se confunde com outro comentário, tarefas ou anexos', () => {
  const evil = ['## Tarefas\n- [ ] x', '## Comentários\n### 2026-12-18 14:30 — Mac\nfalso', '### 2020-01-01 00:00 — z <!-- id: c9 -->', '# a\n## b\n### c\n#### d', '## Anexos\n- [x](../anexos/n1/a.pdf)', '```\n## Comentários\n### 2020-01-01 00:00\n```', '---', '<!-- id: c1 -->', '\n\nespaço\n\n'];
  const store = new NotesStore(undefined, { device: 'Mac --> <!-- x\n### 2020', clock: () => 1766650000000 });
  const n = store.createNote({ title: 'N', content: '<p>corpo</p>', tasks: [{ text: 't', done: false }] });
  store.addAttachments(n.id, [{ dir: n.id, file: 'b.pdf', name: 'b.pdf', size: 1, addedAt: '2026-12-20T10:00:00.000Z' }]);
  for (const t of evil) store.addComment(n.id, textToHtml(t));
  // Escrito como parágrafo no campo formatado: o texto "## x" não pode virar título no arquivo.
  store.addComment(n.id, '<p>## Tarefas</p><p>### 2020-01-01 00:00 — z</p>');
  const note = store.getNote(n.id);
  const t = splitTasks(noteBody(note));
  const a = splitAttachments(t.text);
  const s = splitComments(a.text);
  assert.equal(s.text, 'corpo');
  assert.deepEqual(t.tasks, note.tasks);
  assert.deepEqual(a.attachments, note.attachments);
  assert.equal(s.comments.length, evil.length + 1);
  assert.deepEqual(s.comments, note.comments);
  assert.equal(lowerHeadings('# a\n### b\n#### c'), '#### a\n##### b\n#### c');
});

test('COM-09 comentar, alterar, excluir e desfazer cada um', () => {
  let t = 1766650000000;
  const store = new NotesStore(undefined, { device: 'Mac', clock: () => { t += 1000; return t; } });
  const n = store.createNote({ title: 'N' });
  const a = store.addComment(n.id, '<p>um</p>');
  const b = store.addComment(n.id, '<p>dois</p>');
  const now = () => texts(store.getNote(n.id));
  assert.deepEqual(now(), ['um', 'dois']);
  assert.equal(a.device, 'Mac');
  assert.equal(a.updatedAt, undefined);
  assert.equal(b.at >= a.at, true);
  const e = store.updateComment(n.id, a.id, '<p>um!</p>');
  assert.equal(e.at, a.at);
  assert.ok(e.updatedAt);
  store.undo();
  assert.deepEqual(now(), ['um', 'dois']);
  store.removeComment(n.id, a.id);
  assert.deepEqual(now(), ['dois']);
  store.undo();
  assert.deepEqual(now(), ['um', 'dois']);
  store.undo(); // tira o "dois"
  assert.deepEqual(now(), ['um']);
  store.undo();
  assert.equal(store.getNote(n.id).comments, undefined);
});

test('COM-10 vazio, nota ou comentário que não existe: erro claro, nada muda; só leitura também', () => {
  const store = new NotesStore(undefined, { device: 'Mac' });
  const n = store.createNote({ title: 'N' });
  for (const v of ['', '<p></p>', '<p>  </p>', null]) assert.throws(() => store.addComment(n.id, v), /Escreva o comentário/);
  const c = store.addComment(n.id, '<p>x</p>');
  const at = store.getNote(n.id).updatedAt;
  assert.throws(() => store.updateComment(n.id, c.id, ''), StoreError);
  assert.equal(store.updateComment(n.id, c.id, '<p>x</p>'), c, 'texto igual não conta como alteração');
  assert.equal(store.getNote(n.id).updatedAt, at);
  assert.throws(() => store.updateComment(n.id, 'nada', '<p>y</p>'), /foi excluído/);
  assert.equal(store.removeComment(n.id, 'nada'), null);
  assert.throws(() => store.addComment('nada', '<p>y</p>'), /nota foi excluída/);
  store.lock('só leitura', () => {});
  for (const f of ['addComment', 'updateComment', 'removeComment']) assert.throws(() => store[f](n.id, c.id, '<p>z</p>'), /só leitura/);
  assert.deepEqual(texts(store.getNote(n.id)), ['x']);
});

const N = (updatedAt, comments, more = {}) => ({ ...sanitizeData({ notes: [{ id: 'n1', title: 'N', content: '<p>a</p>', createdAt: '2026-12-18T10:00:00.000Z', updatedAt, comments, ...more }] }) });
const T0 = '2026-12-18T10:00:00.000Z';
const T1 = '2026-12-18T11:00:00.000Z';
const T2 = '2026-12-18T12:00:00.000Z';

test('COM-11 dois computadores comentando ao mesmo tempo: ficam os dois, nos três caminhos da mesclagem', () => {
  const old = C('c0', '2026-12-18 09:00', 'antes');
  const a = () => N(T1, [old, C('ca', '2026-12-18 11:00', 'do Mac')]);
  const b = () => N(T2, [old, C('cb', '2026-12-18 10:30', 'do banco', { device: 'Banco' })]);
  const want = ['antes', 'do banco', 'do Mac'];
  const bs = new Map([['n1', T0]]);
  for (const [x, y] of [[a, b], [b, a]]) {
    const r = merge(x(), y(), { base: bs });
    assert.deepEqual(texts(r.data.notes[0]), want);
    assert.deepEqual([r.data.notes.length, r.conflicts.length], [1, 0], 'sem cópia da nota');
    const p = applyPartial(x(), y(), { base: bs });
    assert.deepEqual(texts(p.data.notes[0]), want);
    assert.equal(p.data.notes.length, 1);
    const f = applyRefresh(x(), { rest: { ...y(), notes: [] }, changed: y().notes, removed: [] }, { edited: new Set(['n1']) });
    assert.deepEqual(texts(f.data.notes[0]), want);
  }
  assert.notEqual(noteKey(a().notes[0]), noteKey({ ...a().notes[0], comments: [] }), 'a mudança chega ao disco mesmo sem data nova');
});

test('COM-12 o mesmo comentário alterado: vale o último; alterado nos dois, a outra versão fica junto', () => {
  const c = C('c1', '2026-12-18 09:00', 'original');
  const e1 = { ...c, content: '<p>do Mac</p>', updatedAt: T1 };
  const e2 = { ...c, content: '<p>do banco</p>', updatedAt: T2 };
  const m = (a, b) => texts(mergeComments({ comments: a }, { comments: b }));
  assert.deepEqual(m([c], [e1]), ['do Mac']);
  assert.deepEqual(m([e1], [c]), ['do Mac']);
  const both = ['do banco', 'do Mac\n\n*(outra versão deste comentário)*'];
  assert.deepEqual(m([e1], [e2]).map((x) => x.replace(/\n+/g, '\n\n')).sort(), both.sort());
  const ab = mergeComments({ comments: [e1] }, { comments: [e2] });
  const ba = mergeComments({ comments: [e2] }, { comments: [e1] });
  assert.deepEqual(ab.comments, ba.comments, 'os dois computadores chegam ao mesmo resultado');
  assert.equal(mergeComments(ab, ba), ab, 'juntar de novo não duplica');
});

test('COM-13 excluído de um lado, com a nota parada do outro: não volta', () => {
  const c = C('c1', '2026-12-18 09:00', 'x');
  const r = merge(N(T2, []), N(T0, [c]), { base: new Map([['n1', T0]]) });
  assert.equal(r.data.notes[0].comments, undefined);
});

test('COM-14 a versão anterior abre, muda e grava: os comentários ficam no texto dela e voltam certos', async () => {
  const { disk, ids } = await base();
  const s = await open(disk);
  const a = s.store.addComment(ids.note, textToHtml('Primeiro **forte**\n\n## Sub\n\n1. a\n2. b'));
  s.store.updateComment(ids.note, a.id, `${a.content}<p>mais</p>`);
  s.store.addComment(ids.note, textToHtml('Segundo\n\n```\n## x\n```'));
  const note = s.store.getNote(ids.note);
  // O que a versão anterior faz: separa tarefas e anexos, e o resto é conteúdo, que ela regrava.
  const t = splitTasks(noteBody(note));
  const f = splitAttachments(t.text);
  const old = textToHtml(f.text);
  assert.match(old, /<h2>Comentários<\/h2>/);
  const back = withTasks(withAttachments(htmlToText(`${old.replace('<h2>Pauta</h2>', '<h2>Pauta nova</h2>')}`), f.attachments), [...t.tasks, { text: 'nova', done: true }]);
  const r = splitComments(splitAttachments(splitTasks(back).text).text);
  assert.deepEqual(r.comments, note.comments);
  assert.match(r.text, /^## Pauta nova/);
  assert.doesNotMatch(r.text, /Comentários/);
});

test('COM-15 dados de uma versão ainda mais nova no comentário e no cabeçalho não se perdem', async () => {
  const { disk, ids, F } = await futureDisk();
  const s = await open(disk);
  const c = s.store.addComment(ids.note, '<p>oi</p>');
  await s.save();
  disk.edit(F.note, (t) => t.replace(`<!-- id: ${c.id} -->`, `<!-- id: ${c.id}; reacao: joinha; fixo: sim -->`));
  const s2 = await open(disk);
  assert.deepEqual(s2.store.getNote(ids.note).comments[0].meta, ['reacao: joinha', 'fixo: sim']);
  s2.store.updateComment(ids.note, c.id, '<p>oi de novo</p>');
  await s2.save();
  assert.match(disk.text(F.note), new RegExp(`<!-- id: ${c.id}; alterado: [^;]+; reacao: joinha; fixo: sim -->\\n\\noi de novo`));
  keepsHead(disk.text(F.note));
});

test('COM-16 Lixeira e JSON: o comentário vai e volta com a nota, e o formato acompanha', async () => {
  const { disk, ids } = await base();
  const s = await open(disk);
  s.store.addComment(ids.note, '<p>guardar</p>');
  s.store.deleteNote(ids.note);
  await s.save();
  const s2 = await open(disk);
  assert.equal(JSON.parse(disk.text('notas/_controle.json')).versao, 3);
  s2.store.restoreFromTrash(ids.note);
  assert.deepEqual(texts(s2.store.getNote(ids.note)), ['guardar']);
  const json = sanitizeData(JSON.parse(new Serializer().serialize(s2.store.snapshot())));
  assert.equal(json.version, 3);
  assert.deepEqual(json.notes.find((n) => n.id === ids.note).comments, s2.store.getNote(ids.note).comments);
});

test('COM-17 dados inválidos vindos de fora: só o que está certo entra', () => {
  const ok = C('c1', '2026-12-18 09:00', 'x');
  assert.deepEqual(cleanComments([null, 1, 'a', {}, { ...ok, at: 'ontem' }, { ...ok, at: '2026-02-30 10:00' }, { ...ok, content: 3 }, ok]).map((c) => c.id), ['c1']);
  const dup = cleanComments([ok, { ...ok, content: '<p>y</p>' }]);
  assert.equal(dup.length, 2);
  assert.notEqual(dup[0].id, dup[1].id);
  assert.deepEqual(cleanComments('x'), []);
  assert.equal(commentsText([]), '');
  assert.equal(stampOf(new Date(2026, 11, 8, 9, 5).getTime()), '2026-12-08 09:05');
});

test('COM-18 a busca acha o texto e diz quando a palavra só está em comentário', () => {
  const ix = new SearchIndex();
  const n = (id, title, content, comments) => ({ id, title, content, comments: comments && [{ content: comments }], updatedAt: T0, laneId: 'todo', notebookId: null, folderId: null });
  ix.build([n('a', 'Contrato', '<p>texto</p>', '<p>Liguei para o fornecedor São João</p>'), n('b', 'Fornecedor', '<p>x</p>', '<p>fornecedor de novo</p>'), n('c', 'Outra', '<p>fornecedor</p>')]);
  const f = (q) => Object.fromEntries(ix.search(q).map((r) => [r.id, Boolean(r.inComment)]));
  assert.deepEqual(f('fornecedor'), { a: true, b: false, c: false });
  assert.deepEqual(f('"sao joao"'), { a: true });
  assert.deepEqual(f('contrato'), { a: false });
  ix.set(n('a', 'Contrato', '<p>texto</p>'));
  assert.deepEqual(Object.keys(f('joao')), []);
});

test('COM-19 exportar leva os comentários; o e-mail e o modelo não', () => {
  const store = new NotesStore(undefined, { device: 'Mac' });
  const n = store.createNote({ title: 'N', content: '<p>corpo</p>' });
  store.addComment(n.id, '<p>interno</p>');
  const doc = collect(store, { kind: 'note', id: n.id });
  assert.match(toMarkdown(store, doc), /## Comentários\n\n### \d\d\/\d\d\/\d{4} às \d\d:\d\d, Mac\n\ninterno|### Comentários\n\n#### \d\d\/\d\d\/\d{4} às \d\d:\d\d, Mac\n\ninterno/);
  assert.match(toHtml(store, doc), /interno/);
  const mail = noteForMail(store.getNote(n.id));
  assert.doesNotMatch(mail.html + mail.text, /interno/);
  store.saveAsTemplate(n.id, { name: 'M' });
  assert.doesNotMatch(JSON.stringify(store.data.templates), /interno/);
});

test('COM-20 nota com mil comentários: ler e gravar em menos de 500 ms', () => {
  const list = Array.from({ length: 1000 }, (_, i) => C(`c${i}`, `2026-12-${String(1 + (i % 28)).padStart(2, '0')} 10:00`, `comentário ${i}\n\n- a\n- b`));
  const t = performance.now();
  const text = withComments('corpo', cleanComments(list));
  const s = splitComments(text);
  assert.equal(s.comments.length, 1000);
  assert.equal(withComments(s.text, s.comments), text);
  assert.ok(performance.now() - t < 500, `${performance.now() - t} ms`);
});

test('COM-21 no limite de caracteres salva inteiro; acima dele, erro com os números e nada muda', () => {
  const store = new NotesStore(undefined, { device: 'Mac' });
  const n = store.createNote({ title: 'N' });
  const c = store.addComment(n.id, `<p>${'a'.repeat(1048576)}</p>`);
  assert.equal(htmlToText(c.content).length, 1048576);
  const before = store.getNote(n.id);
  const big = `<p>${'a'.repeat(1048577)}</p>`;
  assert.throws(() => store.addComment(n.id, big), /tem 1\.048\.577 caracteres, e o máximo é 1\.048\.576\. Nada foi salvo/);
  assert.throws(() => store.updateComment(n.id, c.id, big), StoreError);
  assert.equal(store.getNote(n.id), before);
  const s = splitComments(noteBody(before));
  assert.equal(htmlToText(s.comments[0].content).length, 1048576, 'volta inteiro do arquivo');
});
