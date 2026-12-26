// Prioridade das notas (PRI-xx): valores, ordem, filtro, o campo no .md e as versões anteriores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPrio, prioKnown, prioName, sortNotes, filterNotes, sanitizeData, NO_PRIORITY, NOTE_SORTS } from '../../src/core/model.js';
import { NotesStore } from '../../src/core/store.js';
import { versionOf, extrasHash, unknownValue, hoist } from '../../src/core/unknown.js';
import { noteKey } from '../../src/storage/vault-client.js';
import { merge } from '../../src/core/merge.js';
import { cleanFilter, filterLabel } from '../../src/ui/dialogs.js';
import { open, base, futureDisk, diffOf, keepsHead } from './pasta-futura.mjs';

const mk = () => new NotesStore(undefined, { device: 'Mac' });

test('PRI-01 valores: nome, acento e maiúscula; o resto não vale', () => {
  assert.deepEqual(['Baixa', 'média', 'MEDIA', ' Alta ', 'urgente', 'high'].map(cleanPrio), ['low', 'medium', 'medium', 'high', 'urgent', 'high']);
  for (const v of ['', 'crítica', '1', null, undefined, 3, {}, 'Sem prioridade']) assert.equal(cleanPrio(v), null, String(v));
  assert.equal(prioKnown('sem prioridade'), true);
  assert.equal(prioKnown('crítica'), false);
  assert.equal(prioName('urgent'), 'Urgente');
  assert.equal(prioName(null), 'Sem prioridade');
});

test('PRI-02 ordem: mais alta primeiro, sem prioridade no fim, empate na ordem manual', () => {
  const n = [['a'], ['b', 'low'], ['c', 'urgent'], ['d', 'high'], ['e', 'urgent'], ['f', 'medium'], ['g']].map(([id, prio]) => ({ id, prio }));
  assert.deepEqual(sortNotes(n, 'priority').map((x) => x.id), ['c', 'e', 'd', 'f', 'b', 'a', 'g']);
  assert.equal(sortNotes(n, 'manual'), n);
  assert.ok(NOTE_SORTS.some((s) => s.name === 'Prioridade (mais alta primeiro)'));
});

test('PRI-03 filtro: sozinho, com o lugar, sem prioridade, e o rótulo por escrito', () => {
  const s = mk();
  const nb = s.createNotebook('X');
  const a = s.createNote({ title: 'a', notebookId: nb.id });
  const b = s.createNote({ title: 'b' });
  s.createNote({ title: 'c', notebookId: nb.id });
  s.setPriority(a.id, 'high');
  s.setPriority(b.id, 'high');
  const f = (x) => filterNotes(s.data.notes, s.data.notebooks, x).map((n) => n.title).sort();
  assert.deepEqual(f({ kind: 'all', prio: 'high' }), ['a', 'b']);
  assert.deepEqual(f({ kind: 'notebook', id: nb.id, prio: 'high' }), ['a']);
  assert.deepEqual(f({ kind: 'notebook', id: nb.id, prio: NO_PRIORITY }), ['c']);
  assert.deepEqual(f({ kind: 'all', prio: 'urgent' }), []);
  assert.equal(filterLabel(s, { kind: 'notebook', id: nb.id, prio: 'high' }), 'Caderno: X, prioridade Alta');
  assert.equal(filterLabel(s, { kind: 'all', prio: NO_PRIORITY }), 'Todas as notas, sem prioridade');
  assert.deepEqual(cleanFilter(s, { kind: 'notebooks', ids: [nb.id, 'sumiu'], prio: 'high' }), { kind: 'notebook', id: nb.id, prio: 'high' });
});

test('PRI-04 definir, trocar, tirar e desfazer; igual não muda nada', () => {
  const s = mk();
  const n = s.createNote({ title: 'a' });
  const p = () => s.getNote(n.id).prio;
  s.setPriority(n.id, 'high');
  s.setPriority(n.id, 'urgent');
  const same = s.getNote(n.id);
  assert.equal(s.setPriority(n.id, 'urgent'), same);
  s.setPriority(n.id, null);
  assert.equal('prio' in s.getNote(n.id), false);
  s.undo(); assert.equal(p(), 'urgent');
  s.undo(); assert.equal(p(), 'high');
  s.undo(); assert.equal(p(), undefined);
  assert.throws(() => s.setPriority('nada', 'low'), /excluída/);
  s.lock('só leitura', () => {});
  assert.throws(() => s.setPriority(n.id, 'low'), /só leitura/);
});

test('PRI-05 no .md: "prioridade: Alta", ida e volta sem mudar nada; as outras notas e áreas ficam iguais', async () => {
  const { disk, ids } = await base();
  const before = disk.dump();
  const s = await open(disk);
  assert.equal(versionOf(s.store.data), 1);
  s.store.setPriority(ids.note, 'high');
  await s.save();
  const file = disk.find(/Ata\.md$/);
  assert.match(disk.text(file), /^prioridade: Alta\nverificacao: \w+\nverificacao_extras: \w+$/m);
  assert.deepEqual(diffOf(before, disk.dump()), [file, 'notas/_controle.json'].sort());
  assert.equal(JSON.parse(disk.text('notas/_controle.json')).versao, 4);
  const saved = disk.dump();
  const s2 = await open(disk);
  assert.deepEqual([s2.store.getNote(ids.note).prio, s2.store.getNote(ids.note).updatedAt, s2.store.getNote(ids.note).extras], ['high', s.store.getNote(ids.note).updatedAt, undefined]);
  await s2.save();
  assert.deepEqual(diffOf(saved, disk.dump()), []);
});

test('PRI-06 a versão anterior confere o arquivo sem conhecer o campo, e o que ela guarda volta certo', async () => {
  const { disk, ids } = await base();
  const s = await open(disk);
  s.store.setPriority(ids.note, 'urgent');
  await s.save();
  const t = disk.text(disk.find(/Ata\.md$/));
  // Para ela é uma linha desconhecida: a mesma conta, sobre o texto.
  assert.equal(/^verificacao_extras: (\w+)$/m.exec(t)[1], extrasHash({ head: ['prioridade: Urgente'] }));
  // Lixeira ou JSON guardado por ela: volta de extras.json.
  assert.equal(hoist('notes', { id: 'x', extras: { json: { prio: 'high' } } }).prio, 'high');
  const d = sanitizeData({ format: 'notas-workflow', version: 4, notes: [{ id: 'x', title: 'x', content: '', extras: { json: { prio: 'high' } } }] });
  assert.equal(d.notes[0].prio, 'high');
});

test('PRI-07 a prioridade dos projetos continua na verificação de sempre', async () => {
  const { disk, ids } = await base();
  const s = await open(disk);
  s.store.updateProject(ids.project, { priority: 'high' });
  await s.save();
  const t = disk.text('projetos/Portal/_projeto.md');
  assert.match(t, /^prioridade: alta$/m);
  assert.doesNotMatch(t, /verificacao_extras/);
  assert.equal(JSON.parse(disk.text('projetos/_controle.json')).versao, 1);
});

test('PRI-08 escrita por fora: válida entra; não reconhecida vira Sem prioridade, fica no arquivo e aparece na nota', async () => {
  const { disk, ids } = await base();
  const file = disk.find(/Ata\.md$/);
  disk.edit(file, (t) => t.replace(/^verificacao:/m, 'prioridade: média\nverificacao:'));
  let s = await open(disk);
  assert.equal(s.store.getNote(ids.note).prio, 'medium');
  await s.save();
  disk.edit(file, (t) => t.replace(/^prioridade: .*$/m, 'prioridade: crítica'));
  s = await open(disk);
  const n = s.store.getNote(ids.note);
  assert.equal(n.prio, undefined);
  assert.equal(unknownValue(n, 'prio'), 'crítica');
  s.store.updateNote(ids.note, { title: 'Ata' , content: '<p>mudou</p>' });
  await s.save();
  assert.match(disk.text(file), /^prioridade: crítica$/m);
  s.store.setPriority(ids.note, 'low');
  await s.save();
  assert.match(disk.text(file), /^prioridade: Baixa$/m);
  assert.doesNotMatch(disk.text(file), /crítica/);
});

test('PRI-09 junto com comentários e campos de uma versão ainda mais nova, nada se perde', async () => {
  const { disk, ids, F } = await futureDisk();
  const s = await open(disk);
  s.store.setPriority(ids.note, 'high');
  s.store.addComment(ids.note, '<p>oi</p>');
  await s.save();
  keepsHead(disk.text(F.note));
  const saved = disk.dump();
  const s2 = await open(disk);
  assert.equal(s2.store.getNote(ids.note).prio, 'high');
  assert.equal(s2.store.getNote(ids.note).comments.length, 1);
  await s2.save();
  assert.deepEqual(diffOf(saved, disk.dump()), []);
});

test('PRI-10 Lixeira, mesclagem e aviso ao Worker', async () => {
  const s = mk();
  const n = s.createNote({ title: 'a' });
  assert.notEqual(noteKey(n), noteKey({ ...n, prio: 'high' }));
  s.setPriority(n.id, 'high');
  s.deleteNote(n.id);
  assert.equal(versionOf(s.data), 4);
  s.restoreFromTrash(n.id);
  assert.equal(s.getNote(n.id).prio, 'high');
  const at = (t, more) => sanitizeData({ notes: [{ id: 'n', title: 'n', content: '', createdAt: '2026-12-18T10:00:00.000Z', updatedAt: `2026-12-18T${t}:00:00.000Z`, ...more }] });
  const r = merge(at(11, {}), at(12, { prio: 'low' }), { base: new Map([['n', '2026-12-18T10:00:00.000Z']]) });
  assert.deepEqual([r.data.notes.length, r.data.notes[0].prio], [1, 'low']);
});
