// Links entre notas (LNK-*).
import test from 'node:test';
import assert from 'node:assert/strict';
import { textToHtml, htmlToText, plainText } from '../../src/core/markup.js';
import { linksOf, citedBy, unlink, noteLinkMd, linkTarget } from '../../src/core/links.js';
import { NotesStore } from '../../src/core/store.js';
import { emptyData } from '../../src/core/model.js';
import { toMarkdown, toHtml, collect } from '../../src/core/exporter.js';
import { richHtml } from '../../src/core/rich-copy.js';

test('LNK-01 ida e volta do link, sozinho, em negrito, lista, tabela, com colchetes e & no título', () => {
  for (const md of [
    'Ver [Reunião de kickoff](nota:abc-123) hoje', '**[Ata](nota:a1)** e *[B](nota:b2)*', '- [Ata](nota:a1)\n- fim', '## [Ata](nota:a1)',
    '| A | B |\n| --- | --- |\n| [Ata](nota:a1) | 2 |', '[Ata \\[v2\\] & <b>](nota:a1)', '[a](nota:x)[b](nota:y)', '[com **força**](nota:a1)', '`[x](nota:a1)`',
  ]) assert.equal(htmlToText(textToHtml(md)), md, md);
  assert.equal(textToHtml('[Ata](nota:a1)'), '<p><a href="nota:a1">Ata</a></p>');
  assert.equal(plainText('<p><a href="nota:a1">Ata</a> x</p>'), 'Ata x');
  assert.equal(textToHtml(noteLinkMd('a1', 'Ata [v2]')), '<p><a href="nota:a1">Ata [v2]</a></p>');
});

test('LNK-02 endereços de fora e hostis nunca viram link', () => {
  for (const md of ['[x](https://x.com)', '[x](javascript:alert(1))', '[x](nota:a b)', '[x](nota:"onclick=1)', '[x](NOTA:a1)', '[](nota:a1)']) assert.doesNotMatch(textToHtml(md), /<a/, md);
  assert.equal(linkTarget('nota:a1"onx'), null);
  assert.equal(htmlToText('<p><a href="javascript:alert(1)">x</a></p>'), 'x');
  assert.deepEqual(linksOf({ content: '<p>"nota: texto <a href="nota:&quot;">x</a></p>' }), []);
});

test('LNK-03 citadas, citada em, remover o link deixa o texto; renomear não quebra; exportar leva só o texto', () => {
  const s = new NotesStore(emptyData());
  const a = s.createNote({ title: 'Decisão' }); const b = s.createNote({ title: 'Ata', content: textToHtml(`Vi a ${noteLinkMd('zz', 'Outra')} e a ${noteLinkMd(a.id, 'Decisão')} e de novo ${noteLinkMd(a.id, 'ela')}`) });
  assert.deepEqual(linksOf(b), ['zz', a.id]);
  assert.deepEqual(citedBy(s.notes, a.id).map((n) => n.title), ['Ata']);
  s.updateNote(a.id, { title: 'Decisão final' });
  assert.deepEqual(citedBy(s.notes, a.id).length, 1);
  const doc = collect(s, { kind: 'note', id: b.id });
  assert.doesNotMatch(toMarkdown(s, doc) + toHtml(s, doc) + richHtml(b.content), /nota:/);
  assert.match(toMarkdown(s, doc), /Vi a Outra e a Decisão e de novo ela/);
  s.updateNote(b.id, { content: textToHtml(unlink(htmlToText(b.content), a.id)) });
  assert.equal(htmlToText(s.getNote(b.id).content), 'Vi a [Outra](nota:zz) e a Decisão e de novo ela');
  s.deleteNote(b.id);
  assert.equal(citedBy(s.notes, 'zz').length, 0);
});

test('LNK-04 citada em com 50 mil notas: até 50 ms', () => {
  const notes = Array.from({ length: 50000 }, (_, i) => ({ id: `n${i}`, content: `<p>${'texto comum da nota. '.repeat(20)}${i % 100 ? '' : '<a href="nota:alvo">x</a>'}</p>` }));
  citedBy(notes, 'alvo');
  const t = performance.now();
  assert.equal(citedBy(notes, 'alvo').length, 500);
  assert.ok(performance.now() - t < 50, `${performance.now() - t} ms`);
});
