// Editor que mostra a formatação (EDT-*): ida e volta entre o documento e a marcação.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { textToHtml, htmlToText } from '../../src/core/markup.js';
import { docFromHtml, htmlFromDoc, schema } from '../../src/core/richdoc.js';

const round = (md) => { const doc = docFromHtml(textToHtml(md)); doc.check(); return htmlToText(htmlFromDoc(doc)); };
const same = (md) => assert.equal(round(md), htmlToText(textToHtml(md)), md);

test('EDT-01 ida e volta de cada formatação, combinações e tabelas', () => {
  for (const md of [
    '', 'a', 'a\n', '\na', 'a\n\n\nb', '# 1\n## 2\n###### 6', '**n** *i* ~~t~~ `c`', '***x***', '*a **b** c*', '**a *b* c**', '~~**a** b~~', '**a `b` c**',
    '- a\n- **b**\n- ', '3. a\n4. b', '- a\n1. b', '> a\n> \n> b', '---', '```\n<b> & x\n\n  y\n```', '```\n```',
    '| A | B |\n| --- | --- |\n| 1 | a \\| b |\n| linha<br>dois | **x** |', '| A |\n| --- |', '  - recuado\n    texto', '2 * 3 * 4 e a*b*c', '** x ** e **', '<script>alert(1)</script> &amp; é',
    '[Ata](nota:a1) e **[B](nota:b2)**', '[Ata *x* y](nota:a1)', 'a\n\n| A |\n| --- |\n\n- x', '#sem espaço\n1.x', '\t tab',
  ]) same(md);
});

test('EDT-02 abrir e não mexer não muda nada: textos sorteados e os documentos do projeto', () => {
  const bits = ['texto ', '**', '*', '~~', '`', ' ', 'ção', '\n', '\n\n', '- ', '1. ', '> ', '## ', '| a | b |\n| --- | --- |\n| c | d |\n', '---\n', '```\n', '[x](nota:n1)', '[', ']', '(', '|', '\\', '&lt;', '<br>', '10. '];
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 4000; k += 1) same(Array.from({ length: 1 + rnd(14) }, () => bits[rnd(bits.length)]).join(''));
  for (const f of ['CHANGELOG.md', 'README.md', ...readdirSync('docs').filter((x) => x.endsWith('.md')).map((x) => `docs/${x}`)]) same(readFileSync(f, 'utf8'));
});

test('EDT-03 espaços na ponta da marca saem dela; marca só com espaço some', () => {
  const { paragraph, doc } = schema.nodes;
  const b = [schema.marks.strong.create()];
  const d = doc.create(null, [paragraph.create(null, [schema.text('a'), schema.text(' forte ', b), schema.text('b'), schema.text('  ', b), schema.text('c')])]);
  assert.equal(htmlToText(htmlFromDoc(d)), 'a **forte** b  c');
});

test('EDT-04 1 MB: montar e gerar de novo depois de mudar um parágrafo', () => {
  const md = 'Um parágrafo comum de uma nota grande, com **negrito** e acentos. '.repeat(3).concat('\n').repeat(5200);
  const d = docFromHtml(textToHtml(md));
  htmlFromDoc(d);
  const t = performance.now();
  const e = d.replace(5, 6, d.slice(1, 2));
  htmlFromDoc(e);
  assert.ok(performance.now() - t < 60, `${performance.now() - t} ms`);
});
