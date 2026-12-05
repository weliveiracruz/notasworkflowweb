// Testes de unidade: exportação, zip e atalhos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/core/model.js';
import { NotesStore } from '../../src/core/store.js';
import { blocksOf, toMarkdown, toHtml, toDocx, collect, safeName, buildExport } from '../../src/core/exporter.js';
import { zipEntries, zipText, makeZip, crc32 } from '../../src/core/zip.js';
import { textToHtml } from '../../src/core/markup.js';

function sample() {
  const s = new NotesStore(M.emptyData());
  const f = s.createFolder('Projetos');
  const nb = s.createNotebook('Site', f.id);
  s.createNote({ title: 'Direto', folderId: f.id, content: textToHtml('texto') });
  s.createNote({ title: 'Planejar', laneId: 'done', notebookId: nb.id, content: textToHtml('## Tarefas\n- **um**\n- dois\n1. a\n> citação\n---\n<script>x</script>') });
  s.createNote({ title: 'Começar', notebookId: nb.id });
  return { s, f, nb };
}

test('UNI-30 blocos do HTML da nota', () => {
  const b = blocksOf(textToHtml('## T\n- **a** b\n1. c\n> q\n---\n```\nx < y\n```'));
  assert.deepEqual(b.map((x) => x.type), ['h', 'li', 'li', 'quote', 'hr', 'code']);
  assert.equal(b[1].runs[0].b, true);
  assert.equal(b[2].ordered, true);
  assert.equal(b[5].text, 'x < y');
});

test('UNI-31 Markdown e HTML: títulos um nível abaixo, ordem dos status, texto escapado', () => {
  const { s, f } = sample();
  const doc = collect(s, { kind: 'folder', id: f.id });
  assert.deepEqual(doc.groups.map((g) => g.heading), ['Notas direto na pasta', 'Site']);
  assert.deepEqual(doc.groups[1].notes.map((n) => n.title), ['Começar', 'Planejar']);
  const md = toMarkdown(s, doc);
  assert.ok(md.startsWith('# Pasta Projetos'));
  assert.ok(md.includes('### Planejar'));
  assert.ok(md.includes('#### Tarefas'));
  const html = toHtml(s, doc);
  assert.ok(html.includes('<html lang="pt-BR">'));
  assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));
  assert.ok(!/<script>/i.test(html));
  assert.ok(html.includes("default-src 'none'"));
});

test('UNI-32 Word: zip válido com estilos de título, idioma e título do documento', async () => {
  const { s, nb } = sample();
  const bytes = toDocx(s, collect(s, { kind: 'notebook', id: nb.id }));
  const z = zipEntries(bytes);
  for (const n of ['[Content_Types].xml', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'docProps/core.xml']) assert.ok(z.has(n), n);
  const doc = await zipText(z, 'word/document.xml');
  assert.ok(doc.includes('w:val="Heading1"'));
  assert.ok(doc.includes('Planejar'));
  assert.ok((await zipText(z, 'docProps/core.xml')).includes('<dc:language>pt-BR</dc:language>'));
});

test('UNI-33 um arquivo por nota: zip com pasta, subpasta por caderno e nomes sem repetição', () => {
  const { s, f } = sample();
  s.createNote({ title: 'Direto', folderId: f.id });
  const out = buildExport(s, { kind: 'folder', id: f.id }, 'md', 'perNote');
  const names = [...zipEntries(out.data).keys()];
  assert.ok(names.includes('Projetos/Direto.md'));
  assert.ok(names.includes('Projetos/Direto (2).md'));
  assert.ok(names.includes('Projetos/Site/Planejar.md'));
  assert.equal(out.count, 4);
});

test('UNI-34 nomes de arquivo seguros', () => {
  assert.equal(safeName('a/b\\c:d*e?"<>|'), 'a b c d e');
  assert.equal(safeName('CON'), 'CON_');
  assert.equal(safeName('x'.repeat(200)).length, 80);
  assert.equal(safeName('...'), 'Sem título');
});

test('UNI-35 zip: ida e volta e CRC', async () => {
  const z = makeZip([{ name: 'á.txt', data: 'olá' }]);
  const e = zipEntries(z);
  assert.equal(await zipText(e, 'á.txt'), 'olá');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});
