// Tabelas na marcação, colar do Word/Excel e exportar com tabelas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { textToHtml, htmlToText, plainText, pasteHtmlToText, tsvToTable, isRichHtml, splitRow } from '../../src/core/markup.js';
import { NotesStore } from '../../src/core/store.js';
import { buildExport, blocksOf } from '../../src/core/exporter.js';
import { zipEntries, zipText } from '../../src/core/zip.js';
import { noteFile, parseFrontMatter } from '../../src/core/vault.js';

const TABLE = '| Produto | Valor |\n| --- | --- |\n| Cartão **ouro** | 1.200 |\n| A \\| B | linha 1<br>linha 2 |';

test('TAB-01 marcação de tabela -> HTML com cabeçalho -> marcação igual', () => {
  const html = textToHtml(`Antes\n${TABLE}\nDepois`);
  assert.equal(html, '<p>Antes</p><table><thead><tr><th>Produto</th><th>Valor</th></tr></thead><tbody><tr><td>Cartão <strong>ouro</strong></td><td>1.200</td></tr><tr><td>A | B</td><td>linha 1<br>linha 2</td></tr></tbody></table><p>Depois</p>');
  assert.equal(htmlToText(html), `Antes\n${TABLE}\nDepois`);
  assert.equal(plainText(html), 'Antes\nProduto Valor\nCartão ouro 1.200\nA | B linha 1 linha 2\nDepois');
});

test('TAB-02 sem a linha | --- | não é tabela (texto antigo com | continua parágrafo)', () => {
  assert.equal(textToHtml('a | b'), '<p>a | b</p>');
  assert.equal(textToHtml('| a | b |'), '<p>| a | b |</p>');
  assert.deepEqual(splitRow('| x | | z |'), ['x', '', 'z']);
  // Linhas com menos células são completadas.
  assert.equal(textToHtml('| a | b |\n| --- | --- |\n| 1 |'), '<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td></td></tr></tbody></table>');
});

test('TAB-03 colar do Excel (HTML e texto com tabulação)', () => {
  const xl = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style>.xl65{mso-number-format:"0"}</style></head><body><table border=0><col width=87><!--StartFragment--><tr height=20><td height=20 class=xl65>Mês</td><td>Valor</td></tr><tr><td>Jan</td><td align=right>1.200,50</td></tr><tr><td colspan=2>Total geral</td></tr><!--EndFragment--></table></body></html>';
  assert.ok(isRichHtml(xl));
  assert.equal(pasteHtmlToText(xl), '| Mês | Valor |\n| --- | --- |\n| Jan | 1.200,50 |\n| Total geral |  |');
  assert.equal(tsvToTable('Mês\tValor\r\nJan\t1.200\r\n'), '| Mês | Valor |\n| --- | --- |\n| Jan | 1.200 |');
  assert.equal(tsvToTable('só texto\nsem tabulação'), null);
  assert.equal(pasteHtmlToText('<table><tr><td>uma célula</td></tr></table>'), 'uma célula');
});

test('TAB-04 colar do Word: tabela com parágrafos nas células, listas, negrito e parágrafos vazios', () => {
  const word = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body>
<p class=MsoNormal><b>Relatório mensal</b><o:p></o:p></p>
<p class=MsoListParagraphCxSpFirst style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span><![endif]>primeiro ponto<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·<span>&nbsp;</span></span>segundo ponto</p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<table class=MsoTableGrid border=1><tr><td width=200><p class=MsoNormal><b>Equipe</b></p></td><td><p class=MsoNormal><b>Meta</b></p></td></tr>
<tr><td><p class=MsoNormal>Squad A<o:p></o:p></p><p class=MsoNormal>(remota)</p></td><td><p class=MsoNormal>95%</p></td></tr></table>
<p class=MsoListParagraph style='mso-list:l1 level1 lfo2'><span style='mso-list:Ignore'>1.<span>&nbsp;</span></span>numerado</p>
</body></html>`;
  assert.equal(pasteHtmlToText(word), '**Relatório mensal**\n- primeiro ponto\n- segundo ponto\n\n| **Equipe** | **Meta** |\n| --- | --- |\n| Squad A<br>(remota) | 95% |\n1. numerado');
});

test('TAB-05 tabela vai igual para o arquivo .md da nota e volta', () => {
  const note = { id: 'n1', title: 'T', content: textToHtml(TABLE), tags: [], laneId: 'todo', notebookId: null, folderId: null, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', updatedBy: '' };
  const { body } = parseFrontMatter(noteFile(note));
  assert.equal(body, TABLE);
  assert.equal(textToHtml(body), note.content);
});

test('TAB-06 exportar: Markdown, HTML (th scope=col) e Word (w:tbl com cabeçalho)', async () => {
  const s = new NotesStore();
  const n = s.createNote({ title: 'Metas', content: textToHtml(`Intro\n${TABLE}\nFim`) });
  const blocks = blocksOf(n.content);
  const t = blocks.find((b) => b.type === 'table');
  assert.equal(t.rows.length, 3);
  assert.equal(t.rows[0].length, 2);
  const md = buildExport(s, { kind: 'note', id: n.id }, 'md').data;
  assert.match(md, /\| Produto \| Valor \|\n\| --- \| --- \|\n\| Cartão \*\*ouro\*\* \| 1\.200 \|\n\| A \\\| B \| linha 1<br>linha 2 \|/);
  const html = buildExport(s, { kind: 'note', id: n.id }, 'html').data;
  assert.match(html, /<thead><tr><th scope="col">Produto<\/th><th scope="col">Valor<\/th><\/tr><\/thead>/);
  assert.match(html, /<td>Cartão <strong>ouro<\/strong><\/td>/);
  assert.match(html, /<td>linha 1<br>linha 2<\/td>/);
  const docx = buildExport(s, { kind: 'note', id: n.id }, 'docx').data;
  const xml = await zipText(zipEntries(docx), 'word/document.xml');
  assert.match(xml, /<w:tbl>.*<w:tblHeader\/>.*Produto.*<\/w:tbl>/s);
  assert.equal((xml.match(/<w:tr>/g) || []).length, 3);
  assert.equal((xml.match(/<w:tc>/g) || []).length, 6);
});
