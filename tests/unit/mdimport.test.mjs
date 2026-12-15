// Importar arquivos .md: notas da pasta notas, arquivos de "Exportar como documento" e .md de outros programas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotesStore } from '../../src/core/store.js';
import { buildExport } from '../../src/core/exporter.js';
import { buildLayout } from '../../src/core/vault.js';
import { importMarkdown, parseMarkdownDocument, importMarkdownSummary } from '../../src/core/mdimport.js';
import { importInto } from '../../src/core/merge.js';
import { textToHtml, htmlToText } from '../../src/core/markup.js';
import { zipEntries, zipText } from '../../src/core/zip.js';

function sample() {
  const s = new NotesStore(undefined, { device: 'Mac', clock: () => Date.parse('2026-12-01T10:00:00Z') });
  const f = s.createFolder('Trabalho');
  const nb = s.createNotebook('Projeto X', f.id);
  const solto = s.createNotebook('Leituras');
  const a = s.createNote({ title: 'Reunião de kickoff', notebookId: nb.id, content: textToHtml('Pauta:\n- escopo\n- **prazo**\n\n## Decisões\nseguir') });
  s.setLane(a.id, 'inprogress');
  s.createNote({ title: 'Lembrete', folderId: f.id, content: textToHtml('ligar') });
  s.createNote({ title: 'Livro', notebookId: solto.id, content: textToHtml('capítulo 1') });
  s.createNote({ title: 'Ideia solta', content: textToHtml('texto *itálico*') });
  return { s, f, nb, solto };
}

// A exportação não guarda parágrafos vazios: compara sem as linhas em branco.
const text = (html) => htmlToText(html).split('\n').filter((l) => l.trim()).join('\n');

const apply = (store, files) => {
  const { incoming, report } = importMarkdown(files, store.data, { now: Date.parse('2026-12-12T10:00:00Z'), device: 'Mac' });
  store.load(importInto(store.data, incoming).data);
  return report;
};

test('MDI-01 notas da pasta notas voltam com o mesmo id, status, local e texto, em outra instalação', () => {
  const { s } = sample();
  const lay = buildLayout(s.snapshot());
  const files = [...lay.files].filter(([p]) => p.endsWith('.md')).map(([path, text]) => ({ path, text, mtime: 0 }));
  const empty = new NotesStore();
  const report = apply(empty, files);
  assert.equal(report.notes, 4);
  assert.equal(report.notebooks, 2);
  assert.equal(report.folders, 1);
  for (const n of s.notes) {
    const m = empty.getNote(n.id);
    assert.ok(m, n.title);
    assert.equal(m.title, n.title);
    assert.equal(m.content, n.content);
    assert.equal(m.laneId, n.laneId);
    assert.equal(empty.placeLabel(m), s.placeLabel(n));
  }
  // De novo: nada muda, nada duplica.
  const again = apply(empty, files);
  assert.equal(again.notes, 0);
  assert.equal(again.skipped, 4);
  assert.equal(empty.notes.length, 4);
});

test('MDI-02 cópia antiga não passa por cima da versão nova; cópia mais nova atualiza', () => {
  const { s } = sample();
  const old = [...buildLayout(s.snapshot()).files].filter(([p]) => p.endsWith('.md')).map(([path, text]) => ({ path, text }));
  const id = s.notes.find((n) => n.title === 'Livro').id;
  s.clock = () => Date.parse('2026-12-05T10:00:00Z');
  s.updateNote(id, { content: textToHtml('capítulo 2') });
  const r1 = apply(s, old);
  assert.equal(r1.skipped, 4);
  assert.match(htmlToText(s.getNote(id).content), /capítulo 2/);
  const other = new NotesStore(structuredClone(s.snapshot()));
  other.clock = () => Date.parse('2026-12-08T10:00:00Z');
  other.updateNote(id, { content: textToHtml('capítulo 3') });
  const newer = [...buildLayout(other.snapshot()).files].filter(([p]) => p.endsWith('.md')).map(([path, text]) => ({ path, text }));
  const r2 = apply(s, newer);
  assert.equal(r2.updated, 1);
  assert.match(htmlToText(s.getNote(id).content), /capítulo 3/);
});

test('MDI-03 nota excluída aqui e importada de novo volta como nota nova', () => {
  const { s } = sample();
  const files = [...buildLayout(s.snapshot()).files].filter(([p]) => p.endsWith('.md')).map(([path, text]) => ({ path, text }));
  const id = s.notes.find((n) => n.title === 'Ideia solta').id;
  s.deleteNote(id);
  const r = apply(s, files);
  assert.equal(r.notes, 1);
  const back = s.notes.find((n) => n.title === 'Ideia solta');
  assert.ok(back);
  assert.notEqual(back.id, id);
});

test('MDI-04 Exportar como documento (uma nota por arquivo): título, status, local e texto voltam', () => {
  const { s } = sample();
  const n = s.notes.find((x) => x.title === 'Reunião de kickoff');
  const exp = buildExport(s, { kind: 'note', id: n.id }, 'md');
  const empty = new NotesStore();
  apply(empty, [{ path: exp.name, text: exp.data, mtime: 0 }]);
  const m = empty.notes[0];
  assert.equal(m.title, 'Reunião de kickoff');
  assert.equal(m.laneId, 'inprogress');
  assert.equal(empty.placeLabel(m), 'Caderno Projeto X (pasta Trabalho)');
  assert.equal(text(m.content), text(n.content));
});

test('MDI-05 caderno e pasta exportados num arquivo só viram uma nota por nota, nos lugares certos', () => {
  const { s, f, solto } = sample();
  const nbDoc = buildExport(s, { kind: 'notebook', id: solto.id }, 'md');
  const fDoc = buildExport(s, { kind: 'folder', id: f.id }, 'md');
  const empty = new NotesStore();
  const r = apply(empty, [{ path: nbDoc.name, text: nbDoc.data }, { path: fDoc.name, text: fDoc.data }]);
  assert.equal(r.notes, 3);
  const by = (t) => empty.notes.find((n) => n.title === t);
  assert.equal(empty.placeLabel(by('Livro')), 'Caderno Leituras');
  assert.equal(empty.placeLabel(by('Lembrete')), 'Pasta Trabalho');
  assert.equal(empty.placeLabel(by('Reunião de kickoff')), 'Caderno Projeto X (pasta Trabalho)');
  assert.equal(by('Reunião de kickoff').laneId, 'inprogress');
  assert.equal(text(by('Reunião de kickoff').content), text(s.notes.find((n) => n.title === 'Reunião de kickoff').content));
  assert.equal(htmlToText(by('Lembrete').content), 'ligar');
});

test('MDI-06 .zip de Exportar como documento (um arquivo por nota): pastas viram pasta e caderno', async () => {
  const { s, f } = sample();
  const exp = buildExport(s, { kind: 'folder', id: f.id }, 'md', 'perNote');
  const entries = zipEntries(exp.data);
  const files = [];
  for (const name of entries.keys()) files.push({ path: name, text: await zipText(entries, name) });
  const empty = new NotesStore();
  apply(empty, files);
  const by = (t) => empty.notes.find((n) => n.title === t);
  assert.equal(empty.placeLabel(by('Reunião de kickoff')), 'Caderno Projeto X (pasta Trabalho)');
  assert.equal(empty.placeLabel(by('Lembrete')), 'Pasta Trabalho');
});

test('MDI-07 .md de outros programas: título do "# Título" ou do nome do arquivo; pastas existentes reaproveitadas', () => {
  const { s, nb } = sample();
  const before = { folders: s.folders.length, notebooks: s.notebooks.length };
  const r = apply(s, [
    { path: 'Trabalho/Projeto X/Ata.md', text: '# Ata da reunião\n\n- item um\n- item dois\n', mtime: Date.parse('2026-11-01T12:00:00Z') },
    { path: 'Obsidian/Diário.md', text: '---\ntags: [diario, pessoal]\n---\nHoje foi um bom dia.\n' },
    { path: 'Rascunho.markdown', text: 'só texto' },
    { path: '.obsidian/config.md', text: 'oculto' },
  ]);
  assert.equal(r.files, 3);
  assert.equal(r.notes, 3);
  assert.equal(s.folders.length, before.folders, 'pasta Trabalho reaproveitada');
  assert.equal(s.notebooks.length, before.notebooks + 1, 'só o caderno Obsidian é novo');
  const ata = s.notes.find((n) => n.title === 'Ata da reunião');
  assert.equal(ata.notebookId, nb.id);
  assert.equal(htmlToText(ata.content), '- item um\n- item dois');
  assert.equal(ata.updatedAt, '2026-11-01T12:00:00.000Z');
  const d = s.notes.find((n) => n.title === 'Diário');
  assert.deepEqual(d.tags, ['diario', 'pessoal']);
  assert.equal(htmlToText(d.content), 'Hoje foi um bom dia.');
  assert.ok(s.notes.find((n) => n.title === 'Rascunho' && !n.notebookId && !n.folderId));
  const again = apply(s, [{ path: 'Rascunho.markdown', text: 'só texto' }]);
  assert.equal(again.duplicates, 1);
  assert.match(importMarkdownSummary(r), /^Importado de 3 arquivos: 3 notas novas, 1 caderno criado\.$/);
});

test('MDI-08 documento sem nada especial vira uma nota com todo o texto', () => {
  const parts = parseMarkdownDocument('\n\nPrimeira linha\n\n## Seção\ntexto\n', 'Arquivo');
  assert.equal(parts.length, 1);
  assert.equal(parts[0].title, 'Arquivo');
  assert.equal(parts[0].body, 'Primeira linha\n\n## Seção\ntexto');
});

test('MDI-09 em lotes dá o mesmo resultado que de uma vez (pasta com subpastas continua pasta)', async () => {
  const { dirsOf, addReports } = await import('../../src/core/mdimport.js');
  const files = [];
  for (let i = 0; i < 30; i += 1) files.push({ path: `Trabalho/Caderno ${i % 3}/nota ${i}.md`, text: `texto ${i}` });
  for (let i = 0; i < 10; i += 1) files.push({ path: `Trabalho/direta ${i}.md`, text: `direta ${i}` });
  files.push({ path: 'Solta.md', text: 'solta' });
  const once = new NotesStore();
  const r1 = apply(once, files);
  const batched = new NotesStore();
  const dirs = dirsOf(files.map((f) => f.path));
  // Os arquivos diretos da pasta chegam primeiro, num lote sem as subpastas.
  const order = [...files.slice(30), ...files.slice(0, 30)];
  let rep = null;
  for (let i = 0; i < order.length; i += 7) {
    const { incoming, report } = importMarkdown(order.slice(i, i + 7), batched.data, { dirs });
    batched.load(importInto(batched.data, incoming).data);
    rep = rep ? addReports(rep, report) : report;
  }
  assert.deepEqual(rep, r1);
  const label = (st) => st.notes.map((n) => `${n.title}=${st.placeLabel(n)}`).sort();
  assert.deepEqual(label(batched), label(once));
  assert.equal(batched.folders.length, 1);
  assert.equal(batched.notebooks.length, 3);
});
