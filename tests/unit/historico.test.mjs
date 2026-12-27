// Histórico do candidato (HIS-xx): etapa do momento, data mudada, o .md, a mesclagem e a versão anterior.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotesStore } from '../../src/core/store.js';
import { emptyData, sanitizeData } from '../../src/core/model.js';
import { merge, applyRefresh } from '../../src/core/merge.js';
import { historyTitle, mergeHistory, stageAtTime } from '../../src/core/candidates.js';
import { candidateFile, readCandidates } from '../../src/core/candidate-vault.js';
import { splitComments } from '../../src/core/comments.js';
import { textToHtml, htmlToText } from '../../src/core/markup.js';
import { versionOf } from '../../src/core/unknown.js';
import { SearchIndex } from '../../src/core/search.js';
import { mailHref } from '../../src/ui/views/candidates.js';
import { open, base, diffOf } from './pasta-futura.mjs';

/** Um store com relógio na mão: go(dia, hora) muda a hora. */
function mk(data = emptyData()) {
  let t = new Date(2026, 11, 20, 10, 0).getTime();
  const s = new NotesStore(data, { device: 'Mac', clock: () => t });
  return { s, go: (d, h, m = 0) => { t = new Date(2026, 11, d, h, m).getTime(); } };
}
const list = (c) => (c.history || []).map((e) => [e.at, e.stage || '', htmlToText(e.content)]);
const read = (text, prev) => readCandidates({ files: [{ path: 'Bia.md', text, mtime: Date.now() }], ...(prev || {}) }).data.candidates[0];

test('HIS-01 nova anotação: hora de agora e a etapa do momento, que não muda quando o candidato muda de etapa', () => {
  const { s, go } = mk();
  const c = s.createCandidate({ name: 'Ana', stage: 'waiting' });
  go(21, 14, 30);
  const e = s.addHistory(c.id, '<p>Falei com o RH</p>');
  assert.deepEqual([e.at, e.stage, historyTitle(e)], ['2026-12-21 14:30', 'waiting', '21/12/2026 às 14:30, Aguardando entrevista']);
  go(22, 9);
  s.setCandidateStage(c.id, 'approved');
  assert.deepEqual(list(s.getCandidate(c.id)), [
    ['2026-12-21 14:30', 'waiting', 'Falei com o RH'],
    ['2026-12-22 09:00', 'approved', 'Mudou de Aguardando entrevista para Aprovado em entrevista.'],
  ]);
});

test('HIS-02 alterar guarda a data e a etapa; excluir volta ao mesmo lugar; desfazer cada um, até não sobrar nada', () => {
  const { s, go } = mk();
  const c = s.createCandidate({ name: 'Ana' });
  const before = JSON.stringify({ ...s.getCandidate(c.id), updatedAt: '' });
  const a = s.addHistory(c.id, '<p>um</p>');
  const b = s.addHistory(c.id, '<p>dois</p>');
  go(23, 8);
  const e = s.updateHistory(c.id, a.id, '<p>um mudado</p>');
  assert.deepEqual([e.at, e.stage, Boolean(e.updatedAt)], [a.at, 'contact', true]);
  assert.equal(s.updateHistory(c.id, a.id, '<p>um mudado</p>'), e, 'igual não conta como alteração');
  s.removeHistory(c.id, a.id);
  assert.deepEqual(list(s.getCandidate(c.id)).map((x) => x[2]), ['dois']);
  s.undo();
  assert.deepEqual(list(s.getCandidate(c.id)).map((x) => x[2]), ['um mudado', 'dois']);
  s.undo();
  assert.deepEqual(list(s.getCandidate(c.id)).map((x) => x[2]), ['um', 'dois']);
  s.undo();
  s.undo();
  assert.equal(JSON.stringify({ ...s.getCandidate(c.id), updatedAt: '' }), before);
  assert.equal(s.removeHistory(c.id, b.id), null);
});

test('HIS-03 data mudada: entra na ordem, com a etapa em que ele estava; depois de agora ou inválida dá erro', () => {
  const { s, go } = mk();
  const c = s.createCandidate({ name: 'Ana', stage: 'contact' });
  go(22, 9);
  s.setCandidateStage(c.id, 'waiting');
  go(24, 9);
  s.setCandidateStage(c.id, 'offer');
  go(25, 9);
  const e = s.addHistory(c.id, '<p>entrevista</p>', { at: '2026-12-23 15:00' });
  assert.equal(e.stage, 'waiting');
  assert.deepEqual(s.getCandidate(c.id).history.map((x) => x.at), ['2026-12-22 09:00', '2026-12-23 15:00', '2026-12-24 09:00']);
  assert.equal(stageAtTime(s.getCandidate(c.id), '2026-12-21 10:00'), '', 'sem registro, não inventa');
  assert.equal(s.updateHistory(c.id, e.id, '<p>entrevista</p>', { at: '2026-12-24 15:00' }).stage, 'waiting', 'a etapa fica');
  for (const at of ['2026-12-25 09:01', '2026-02-30 10:00', ' ', '2026-12-25 ']) assert.throws(() => s.addHistory(c.id, '<p>x</p>', { at }), (x) => x.field === 'at');
  assert.equal(s.getCandidate(c.id).history.length, 3);
});

test('HIS-04 mudança de etapa registrada sozinha; Desfazer tira só ela e guarda o que foi escrito depois', () => {
  const { s } = mk();
  const c = s.createCandidate({ name: 'Ana', stage: 'offer' });
  const r = s.setCandidateStage(c.id, 'hired');
  assert.match(list(s.getCandidate(c.id))[0][2], /Mudou de Proposta para Contratado/);
  assert.equal(s.annotations.length, 0, 'nada passa para as anotações da pessoa');
  s.undo();
  assert.equal('history' in s.getCandidate(c.id), false);
  assert.equal(s.getPerson(r.person.id), null);
  assert.equal(s.setCandidateStage(c.id, 'offer').candidate.history, undefined, 'a mesma etapa não registra nada');
});

test('HIS-05 no .md: seção legível depois da entrevista; ler e gravar não muda nenhum byte', async () => {
  const { disk } = await base();
  const s = await open(disk);
  const id = s.store.candidates[0].id;
  s.store.updateCandidate(id, { notes: textToHtml('Conhece **testes**.\n\n## Pontos\n\n- um') });
  const e = s.store.addHistory(id, textToHtml('Ligou.\n\n## Título meu\n\n- a\n- b'));
  s.store.updateHistory(id, e.id, `${e.content}<p>fim</p>`);
  s.store.setCandidateStage(id, 'waiting');
  await s.save();
  const text = disk.text('candidatos/Bia.md');
  assert.match(text, /\nConhece \*\*testes\*\*\.\n\n## Pontos\n\n- um\n\n## Histórico\n\n### \d{4}-\d\d-\d\d \d\d:\d\d — antigo <!-- id: [\w-]+; etapa: guardar-contato; alterado: \S+ -->\n\nLigou\.\n\n#### Título meu\n/);
  assert.match(text, /; etapa: aguardando-entrevista -->\n\nMudou de Guardar contato para Aguardando entrevista\.\n$/);
  assert.equal(JSON.parse(disk.text('candidatos/_controle.json')).versao, 5);
  for (const a of ['notas', 'pessoas', 'projetos']) assert.equal(JSON.parse(disk.text(`${a}/_controle.json`)).versao, 1);
  const before = disk.dump();
  const s2 = await open(disk);
  assert.deepEqual(s2.store.getCandidate(id), s.store.getCandidate(id));
  await s2.save();
  assert.deepEqual(diffOf(before, disk.dump()), []);
});

test('HIS-06 candidato sem histórico: o arquivo e o formato da pasta continuam iguais', async () => {
  const { disk } = await base();
  const before = disk.dump();
  const s = await open(disk);
  await s.save();
  assert.deepEqual(diffOf(before, disk.dump()), []);
  assert.equal(versionOf(s.store.data), 1);
  assert.equal(JSON.parse(disk.text('candidatos/_controle.json')).versao, 1);
});

test('HIS-07 "Histórico" escrito na entrevista continua texto; escrito à mão com data vira anotação', () => {
  const head = '---\ntipo: candidato\nid: c1\nnome: "Bia"\n---\n\n';
  const own = read(`${head}## Histórico\n\nTrabalhou no banco X.\n\n### 2020\n\nQA\n`);
  assert.equal(own.history, undefined);
  assert.match(own.notes, /<h2>Histórico<\/h2>/);
  const both = read(`${head}## Histórico\n\nTrabalhou no banco X.\n\n## Historico\n\n### 2026-12-20 10:00\n\nà mão\n\n### 2026-12-21 11:00 - Banco <!-- etapa: proposta -->\n\noutra\n`);
  assert.match(both.notes, /banco X/);
  assert.deepEqual(list(both), [['2026-12-20 10:00', '', 'à mão'], ['2026-12-21 11:00', 'offer', 'outra']]);
  assert.deepEqual(read(candidateFile(both)).history, both.history);
  // "## Comentários" não vale num candidato.
  assert.equal(read(`${head}## Comentários\n\n### 2026-12-20 10:00\n\nx\n`).history, undefined);
});

test('HIS-08 dois computadores: ficam as anotações dos dois, sem repetir na cópia da entrevista; na abertura também', () => {
  const T = (h) => `2026-12-20T1${h}:00:00.000Z`;
  const E = (id, at, text) => ({ id, at, device: 'x', content: `<p>${text}</p>` });
  const D = (updatedAt, history, notes = '') => sanitizeData({ notes: [], candidates: [{ id: 'c1', name: 'Ana', createdAt: T(0), updatedAt, notes, history }] });
  const old = E('h0', '2026-12-20 09:00', 'antes');
  const a = () => D(T(1), [old, E('ha', '2026-12-20 11:00', 'do Mac')], '<p>entrevista A</p>');
  const b = () => D(T(2), [old, E('hb', '2026-12-20 10:30', 'do banco')], '<p>entrevista B</p>');
  const want = ['antes', 'do banco', 'do Mac'];
  for (const [x, y] of [[a, b], [b, a]]) {
    const { data } = merge(x(), y(), { base: new Map([['c1', T(0)]]) });
    assert.deepEqual(list(data.candidates.find((c) => c.id === 'c1')).map((e) => e[2]), want);
    const copy = data.candidates.find((c) => c.id !== 'c1');
    assert.match(copy.name, /versão de/);
    assert.equal(copy.history, undefined);
    const mine = x();
    applyRefresh(mine, { rest: y(), changed: [], removed: [] }, { edited: new Set(['c1']) });
    assert.deepEqual(list(mine.candidates[0]).map((e) => e[2]), want);
  }
  // Só um lado mudou: a exclusão dele vale.
  const r = merge(D(T(2), []), D(T(0), [old]), { base: new Map([['c1', T(0)]]) });
  assert.equal(r.data.candidates[0].history, undefined);
  const w = mergeHistory({ history: [{ ...old, content: '<p>x</p>', updatedAt: T(1) }] }, { history: [{ ...old, content: '<p>y</p>', updatedAt: T(2) }] });
  assert.equal(w.history.length, 2);
  assert.ok(w.history.some((e) => /outra versão desta anotação/.test(e.content)));
});

test('HIS-09 a versão anterior abre, muda e grava: nada se perde, e o histórico volta certo', async () => {
  const { disk } = await base();
  const s = await open(disk);
  const id = s.store.candidates[0].id;
  s.store.updateCandidate(id, { notes: '<p>entrevista</p>' });
  s.store.addHistory(id, textToHtml('Primeira **forte**\n\n1. a\n2. b\n\n```\n## x\n```'));
  s.store.setCandidateStage(id, 'offer');
  const c = s.store.getCandidate(id);
  // O que ela faz: o texto inteiro é a entrevista, regravada por ela.
  const { history, ...plain } = c;
  const body = candidateFile(c).split('\n---\n')[1];
  const old = { ...plain, notes: textToHtml(body.trim()) };
  assert.match(old.notes, /<h2>Histórico<\/h2>/);
  const verif = (t) => /^verificacao: (.*)$/m.exec(t)[1];
  assert.equal(verif(candidateFile(old)), verif(candidateFile(c)), 'ela confere o arquivo e não o toma por editado');
  const back = read(candidateFile({ ...old, notes: old.notes.replace('entrevista', 'entrevista nova') }));
  assert.deepEqual(back.history, history);
  assert.equal(htmlToText(back.notes).trim(), 'entrevista nova');
});

test('HIS-10 dados de uma versão mais nova na anotação, e uma etapa que esta não conhece, ficam guardados', () => {
  const { s } = mk();
  const c = s.createCandidate({ name: 'Bia' });
  const e = s.addHistory(c.id, '<p>oi</p>');
  const text = candidateFile(s.getCandidate(c.id)).replace('etapa: guardar-contato -->', 'etapa: teste-pratico; humor: bom -->');
  const r = read(text);
  assert.deepEqual([r.history[0].stage, r.history[0].meta], [undefined, ['etapa: teste-pratico', 'humor: bom']]);
  assert.equal(historyTitle(r.history[0]), '20/12/2026 às 10:00');
  assert.match(candidateFile(r), new RegExp(`<!-- id: ${e.id}; etapa: teste-pratico; humor: bom -->`));
});

test('HIS-11 Lixeira, restaurar, JSON e excluir de vez: o histórico acompanha o candidato', async () => {
  const { disk } = await base();
  const s = await open(disk);
  const id = s.store.candidates[0].id;
  s.store.addHistory(id, '<p>segredo guardado</p>');
  s.store.deleteCandidate(id);
  await s.save();
  assert.equal(JSON.parse(disk.text('candidatos/_controle.json')).versao, 5);
  const s2 = await open(disk);
  s2.store.restoreFromTrash(id);
  assert.deepEqual(list(s2.store.getCandidate(id)).map((e) => e[2]), ['segredo guardado']);
  const json = sanitizeData(JSON.parse(JSON.stringify(s2.store.snapshot())));
  assert.deepEqual(json.candidates[0].history, s2.store.getCandidate(id).history);
  assert.equal(json.version, 5);
  s2.store.deleteCandidate(id, { forever: true });
  assert.doesNotMatch(JSON.stringify(s2.store.snapshot()), /segredo guardado/);
  await s2.save();
  assert.doesNotMatch(Object.values(disk.dump()).join('\n'), /segredo guardado/);
});

test('HIS-12 fora da busca; erros claros; só leitura não muda nada', () => {
  const { s } = mk();
  s.createNote({ title: 'Nota', content: '<p>x</p>' });
  const c = s.createCandidate({ name: 'Ana' });
  const e = s.addHistory(c.id, '<p>palavrarara</p>');
  const idx = new SearchIndex();
  idx.build(s.notes);
  assert.equal(idx.search('palavrarara').length, 0);
  assert.throws(() => s.addHistory(c.id, '<p> </p>'), /Escreva a anotação/);
  assert.throws(() => s.addHistory('nada', '<p>x</p>'), /candidato foi excluído/);
  assert.throws(() => s.updateHistory(c.id, 'nada', '<p>x</p>'), /anotação foi excluída/);
  s.lock('só leitura', () => {});
  for (const f of ['addHistory', 'updateHistory', 'removeHistory']) assert.throws(() => s[f](c.id, e.id, '<p>z</p>'), /só leitura/);
  assert.deepEqual(list(s.getCandidate(c.id)).map((x) => x[2]), ['palavrarara']);
});

test('HIS-13 dados inválidos vindos de fora: só o que está certo entra', () => {
  const d = sanitizeData({ notes: [], candidates: [{ id: 'c1', name: 'Ana', history: [null, 3, { at: 'ontem', content: 'x' }, { at: '2026-12-20 10:00' }, { id: 'e1', at: '2026-12-20 10:00', stage: 'inventada', content: '<p>ok</p>' }] }, { id: 'c2', name: 'Bia', history: 'x' }] });
  assert.deepEqual(d.candidates[0].history, [{ id: 'e1', at: '2026-12-20 10:00', device: '', content: '<p>ok</p>' }]);
  assert.equal('history' in d.candidates[1], false);
  assert.deepEqual(splitComments('## Histórico\n\n### 2026-12-20 10:00\n\nx').comments, [], 'nas notas, Histórico é texto');
});

test('EMC-01 endereço do e-mail: só o destinatário, codificado; nada vira cópia, assunto ou texto', () => {
  assert.equal(mailHref('ana@x.com'), 'mailto:ana@x.com');
  assert.equal(mailHref(' ana+vaga@x.com '), 'mailto:ana%2Bvaga@x.com');
  for (const v of ['ana?cc=eu@x.com', 'ana&bcc=eu@x.com', 'joão@x.com', "o'neil%41@x.com", 'a#b@x.com']) {
    const u = new URL(mailHref(v));
    assert.deepEqual([u.search, u.hash, decodeURIComponent(u.pathname)], ['', '', v]);
  }
});
