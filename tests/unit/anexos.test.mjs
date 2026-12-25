// Anexos das notas (ANX-*).
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotesStore } from '../../src/core/store.js';
import { emptyData, sanitizeData } from '../../src/core/model.js';
import { merge } from '../../src/core/merge.js';
import { buildLayout, readVault, noteFile } from '../../src/core/vault.js';
import { splitAttachments, freeFileName, isBlocked, renamedTo, sizeText, sweepable, cleanAttachments, attachmentKey } from '../../src/core/attachments.js';

const mk = (d = emptyData()) => new NotesStore(d, { device: 'Mac' });
const AT = '2026-12-24T10:00:00.000Z';
const att = (dir, file, name = file) => ({ dir, file, name, size: 1234, addedAt: AT });
const filesOf = (b, mtime = 1) => [...b.files].filter(([p]) => p.endsWith('.md')).map(([path, text]) => ({ path, text, mtime }));

test('ANX-01 nota sem anexos: .md igual ao de antes; com anexos, ida e volta e link relativo certo em cada nível', () => {
  const s = mk();
  const f = s.createFolder('Pasta'); const nb = s.createNotebook('Caderno', f.id);
  const a = s.createNote({ title: 'Solta', content: '<p>x</p>', tasks: [{ text: 't', done: false }] });
  const b = s.createNote({ title: 'Funda', notebookId: nb.id });
  assert.doesNotMatch(noteFile(a), /Anexos/);
  s.addAttachments(a.id, [att(a.id, 'Ata (final) ção.pdf', 'Ata [v2].pdf')]);
  s.addAttachments(b.id, [att(b.id, 'x.png')]);
  const l = buildLayout(s.data);
  assert.match(l.files.get('Solta.md'), /\n## Anexos\n\n- \[Ata \\\[v2\\\]\.pdf\]\(\.\.\/anexos\/[\w-]+\/Ata%20%28final%29%20%C3%A7%C3%A3o\.pdf\) <!-- tamanho: 1234; anexado: 2026-12-24T10:00:00\.000Z -->\n\n## Tarefas/);
  assert.match(l.files.get('Pasta/Caderno/Funda.md'), /\]\(\.\.\/\.\.\/\.\.\/anexos\//);
  const back = readVault({ files: filesOf(l), dirs: [...l.dirs] }).data;
  const norm = (n) => ({ ...n });
  for (const n of [a, b]) assert.deepEqual(norm(back.notes.find((x) => x.id === n.id)), norm(s.getNote(n.id)));
  // Gravar de novo o que foi lido dá exatamente o mesmo arquivo.
  assert.equal(buildLayout(sanitizeData(back), l.pathById).files.get('Solta.md'), l.files.get('Solta.md'));
});

test('ANX-02 um "## Anexos" escrito à mão fica no texto; caminhos com .. e tipos recusados são ignorados', () => {
  const hand = 'Oi\n\n## Anexos\n\n- [site](https://x.com/anexos/a)\n';
  assert.equal(splitAttachments(hand).text, hand);
  assert.deepEqual(splitAttachments('## Anexos\n\n- [x](../anexos/n1/..%2F..%2Fsegredo.txt)').attachments, []);
  assert.deepEqual(splitAttachments('## Anexos\n\n- [x](../anexos/n1/virus.exe)').attachments, []);
  const r = splitAttachments('A\n\n## Anexos\n\n- [x.pdf](anexos/n1/x.pdf)\n\ndepois');
  assert.equal(r.text, 'A\n\ndepois');
  assert.equal(r.attachments.length, 1);
  assert.deepEqual(cleanAttachments([{ dir: 'n1', file: '.oculto' }, { dir: '../x', file: 'a.pdf' }, { dir: 'n1', file: 'a/b.pdf' }]), []);
});

test('ANX-03 nomes repetidos, tipos recusados, renomear mantém a terminação, tamanhos', () => {
  assert.equal(freeFileName('Ata.pdf', new Set(['ata.PDF'])), 'Ata (2).pdf');
  assert.equal(freeFileName('Ata.pdf', new Set(['Ata.pdf', 'Ata (2).pdf'])), 'Ata (3).pdf');
  assert.equal(freeFileName('a/b:c.png', new Set()), 'a-b-c.png');
  for (const n of ['a.exe', 'A.BAT', 'x.js', 'x.ps1', 'x.exe. ', 'x.lnk']) assert.ok(isBlocked(n), n);
  for (const n of ['a.pdf', 'exe', 'a.docx', 'a.html']) assert.ok(!isBlocked(n), n);
  assert.equal(renamedTo({ file: 'x.PDF' }, 'Ata final'), 'Ata final.PDF');
  assert.equal(renamedTo({ file: 'x.pdf' }, 'Ata.pdf'), 'Ata.pdf');
  assert.deepEqual([sizeText(1), sizeText(2048), sizeText(3565158)], ['1 byte', '2 KB', '3,4 MB']);
});

test('ANX-04 anexar, renomear, remover e desfazer; o arquivo gravado não muda de nome', () => {
  const s = mk();
  const n = s.createNote({ title: 'N' });
  s.addAttachments(n.id, [att(n.id, 'a.pdf'), att(n.id, 'b.pdf')]);
  const names = () => (s.getNote(n.id).attachments || []).map((a) => a.name);
  const r = s.renameAttachment(n.id, `${n.id}/a.pdf`, 'Contrato');
  assert.deepEqual([r.name, r.file], ['Contrato.pdf', 'a.pdf']);
  s.removeAttachment(n.id, `${n.id}/a.pdf`);
  assert.deepEqual(names(), ['b.pdf']);
  s.undo(); assert.deepEqual(names(), ['Contrato.pdf', 'b.pdf']);
  s.undo(); assert.deepEqual(names(), ['a.pdf', 'b.pdf']);
  s.undo(); assert.equal('attachments' in s.getNote(n.id), false);
});

test('ANX-05 dois computadores anexam na mesma nota: ficam os dois; a cópia de conflito continua apontando para os arquivos', () => {
  const s = mk();
  const n = s.createNote({ title: 'N', content: '<p>a</p>' });
  const base = s.stamps();
  const copy = (ms) => { const x = mk(sanitizeData(JSON.parse(JSON.stringify(s.data)))); x.clock = () => Date.now() + ms; return x; };
  const a = copy(1000); const b = copy(2000);
  a.addAttachments(n.id, [att(n.id, 'a.pdf')]); a.updateNote(n.id, { content: '<p>mac</p>' });
  b.addAttachments(n.id, [att(n.id, 'b.pdf')]);
  const { data } = merge(a.data, b.data, { base, device: 'Mac' });
  assert.deepEqual(data.notes.find((x) => x.id === n.id).attachments.map(attachmentKey), [`${n.id}/b.pdf`, `${n.id}/a.pdf`]);
  const dup = data.notes.find((x) => x.id !== n.id);
  assert.deepEqual(dup.attachments.map(attachmentKey), [`${n.id}/a.pdf`]);
});

test('ANX-06 limpeza: só apaga com certeza', () => {
  const s = mk();
  const live = s.createNote({ title: 'viva' }); const bin = s.createNote({ title: 'lixeira' }); const dead = s.createNote({ title: 'morta' });
  s.addAttachments(live.id, [att(live.id, 'usa.pdf')]); s.addAttachments(bin.id, [att(bin.id, 'b.pdf')]); s.addAttachments(dead.id, [att(dead.id, 'm.pdf')]);
  s.deleteNote(bin.id); s.deleteNote(dead.id);
  s.data.trash = s.data.trash.filter((e) => e.item.id !== dead.id);
  const now = Date.now(); const old = now - 40 * 86400000;
  const f = (dir, file, mtime = old) => ({ dir, file, mtime });
  const out = sweepable(s.data, [f(live.id, 'usa.pdf'), f(live.id, 'solto-velho.pdf'), f(live.id, 'solto-novo.pdf', now), f(bin.id, 'b.pdf'), f(dead.id, 'm.pdf', now), f('desconhecida', 'x.pdf')], now);
  assert.deepEqual(out.map((x) => x.file), ['solto-velho.pdf', 'm.pdf']);
});
