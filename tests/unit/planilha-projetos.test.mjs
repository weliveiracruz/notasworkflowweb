// Testes de unidade da importação de projetos por planilha (PIM-xx): modelo .xlsx, leitura de
// uma planilha gravada por outro programa, regras de cada coluna, resumo e gravação.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NotesStore } from '../../src/core/store.js';
import { importInto } from '../../src/core/merge.js';
import { readXlsxRows } from '../../src/core/planilha.js';
import { zipEntries, zipText } from '../../src/core/zip.js';
import { htmlToText } from '../../src/core/markup.js';
import { buildProjectsLayout } from '../../src/core/project-vault.js';
import {
  PROJECT_COLUMNS, buildProjectsTemplateXlsx, rowsToProjects, projectsImportSummary, splitList, MAX_PROJECT_ROWS,
} from '../../src/core/planilha-projetos.js';

const H = PROJECT_COLUMNS;
const empty = { projects: [], squads: [], releases: [], sprints: [], folders: [], notebooks: [] };
const row = (o) => H.map((c) => o[c] || '');

test('PIM-01 modelo: aba Projetos como tabela do Excel com listas de opções, Instruções e Listas com o que já existe', async () => {
  const bytes = buildProjectsTemplateXlsx({
    squads: [{ name: 'Pesquisa Core' }, { name: 'CX Analytics' }], releases: [{ name: '2027.1' }], sprints: [],
    folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'n1', name: 'Site', folderId: 'f1' }, { id: 'n2', name: 'Solto', folderId: null }],
  });
  const e = zipEntries(bytes);
  const wb = await zipText(e, 'xl/workbook.xml');
  assert.deepEqual([...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]), ['Projetos', 'Instruções', 'Listas']);
  const table = await zipText(e, 'xl/tables/table1.xml');
  assert.match(table, /ref="A1:J2"/);
  assert.equal([...table.matchAll(/<tableColumn /g)].length, 10);
  const sheet = await zipText(e, 'xl/worksheets/sheet1.xml');
  assert.match(sheet, /<dataValidations count="4">/);
  assert.match(sheet, /sqref="C2:C20001"><formula1>"Backlog,Em andamento,Bloqueado,Concluído"/);
  assert.match(sheet, /sqref="D2:D20001"><formula1>"Alta,Média,Baixa"/);
  assert.match(sheet, /sqref="F2:F20001"><formula1>"Alto,Médio,Baixo"/);
  assert.match(sheet, /state="frozen"/);
  assert.deepEqual((await readXlsxRows(bytes, { sheet: 'projetos' })).rows[0], H);
  const lists = (await readXlsxRows(bytes, { sheet: 'listas' })).rows;
  assert.deepEqual(lists[0], ['Squads', 'Releases', 'Sprints', 'Cadernos']);
  assert.deepEqual(lists[1], ['CX Analytics', '2027.1', '(nenhuma sprint)', 'Projetos / Site']);
  assert.deepEqual(lists[2], ['Pesquisa Core', '', '', 'Solto']);
  const instr = (await readXlsxRows(bytes, { sheet: 'instrucoes' })).rows.flat().join('\n');
  assert.match(instr, /ponto e vírgula/);
  assert.match(instr, /não é vinculado/);
  assert.match(instr, /entra como outro projeto/);
});

test('PIM-02 planilha gravada por outro programa (openpyxl): acha a aba Projetos e importa sem perder texto', async () => {
  const { rows, sheet } = await readXlsxRows(readFileSync(new URL('../fixtures/projetos-openpyxl.xlsx', import.meta.url)), { sheet: 'projetos' });
  assert.equal(sheet, 'Projetos', 'a aba Projetos é escolhida mesmo não sendo a primeira');
  const existing = {
    ...empty,
    projects: [{ title: 'Painel de indicadores' }],
    squads: [{ name: 'CX Analytics' }, { name: 'Pesquisa Core' }],
    releases: [{ name: '2027.1' }],
    folders: [{ id: 'f1', name: 'Projetos' }],
    notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }],
  };
  const { incoming, report } = rowsToProjects(rows, existing, { now: Date.parse('2026-12-22T12:00:00Z') });
  assert.equal(incoming.projects.length, 4, 'a linha vazia é ignorada');
  const [portal, painel, repetido, semTitulo] = incoming.projects;
  assert.equal(portal.title, 'Portal do cliente');
  assert.equal(portal.laneId, 'inprogress');
  assert.deepEqual([portal.priority, portal.effort, portal.impact], ['high', 'low', 'high']);
  assert.deepEqual([portal.release, portal.sprint], ['2027.1', 'Sprint 12']);
  assert.deepEqual(portal.squads, ['CX Analytics', 'Pesquisa Core']);
  assert.deepEqual(portal.notebookIds, ['nb1'], '"Pasta / Caderno" usa o caderno que já existe');
  assert.equal(htmlToText(portal.description), 'Medir NPS no app\nSegunda linha\nResponsável: Ana');
  // Squad não cadastrado: não é vinculado; o nome fica na descrição
  assert.equal(painel.laneId, 'done');
  assert.ok(painel.doneAt);
  assert.deepEqual(painel.squads, ['CX Analytics']);
  assert.match(htmlToText(painel.description), /Squad na planilha, não cadastrado em Pessoas > Squads: Squad Fantasma/);
  assert.deepEqual([painel.priority, painel.effort, painel.impact], ['low', 'medium', 'low']);
  // Status e prioridade desconhecidos: Backlog e Média, com o texto guardado
  assert.equal(repetido.laneId, 'todo');
  assert.equal(repetido.priority, 'medium');
  assert.match(htmlToText(repetido.description), /Status na planilha: Talvez\nPrioridade na planilha: Urgente/);
  assert.equal(semTitulo.title, 'Sem título');
  // Criados: a sprint e o caderno solto; a release já existia (maiúsculas não contam)
  assert.deepEqual(incoming.releases.map((x) => x.name), []);
  assert.deepEqual(incoming.sprints.map((x) => x.name), ['Sprint 12']);
  assert.deepEqual(incoming.notebooks.map((x) => [x.name, x.folderId]), [['Ideias soltas', null]]);
  assert.equal(incoming.folders.length, 0);
  assert.equal(report.duplicates, 2, 'Painel já existia e Portal se repete na planilha');
  assert.deepEqual(report.unknownSquads, ['Squad Fantasma']);
  assert.equal(report.unknownStatus, 1);
  assert.equal(report.unknownLevels, 1);
  assert.equal(report.titleFromContent, 1);
  assert.deepEqual(report.extraColumns, ['Responsável']);
});

test('PIM-03 regras: ponto e vírgula, pasta nova, nomes sem acento, colunas fora de ordem, título longo e erros', () => {
  assert.deepEqual(splitList(' a ;;  b  c ; '), ['a', 'b c']);
  const rows = [
    ['squad', 'TITULO', 'cadernos', 'prioridade', 'release'],
    ['Inexistente; Outro', 'X'.repeat(250), 'Nova pasta / Caderno A; Caderno B; nova pasta / caderno a', 'ALTA', 'R9'],
    ['', 'Linha dois', 'Caderno B', '', 'r9'],
  ];
  const { incoming, report } = rowsToProjects(rows, empty);
  const [a, b] = incoming.projects;
  assert.equal(a.title.length, 200);
  assert.match(htmlToText(a.description), /^Título completo: X{250}\nSquads na planilha, não cadastrados em Pessoas > Squads: Inexistente; Outro$/);
  assert.deepEqual(a.squads, []);
  assert.equal(a.priority, 'high');
  assert.equal(incoming.folders.length, 1);
  assert.deepEqual(incoming.notebooks.map((n) => n.name), ['Caderno A', 'Caderno B'], 'o mesmo caderno citado duas vezes é criado uma vez');
  assert.equal(a.notebookIds.length, 2);
  assert.deepEqual(b.notebookIds, [incoming.notebooks[1].id]);
  assert.deepEqual(incoming.releases.map((x) => x.name), ['R9'], 'release repetida (maiúsculas) entra uma vez');
  assert.equal(report.longTitles, 1);
  assert.deepEqual(report.unknownSquads, ['Inexistente', 'Outro']);
  assert.throws(() => rowsToProjects([['Nome da coluna errada'], ['x']], empty), /não tem a coluna Título/);
  const many = [H, ...Array.from({ length: MAX_PROJECT_ROWS + 1 }, (_, i) => row({ Título: `P${i}` }))];
  assert.throws(() => rowsToProjects(many, empty), /mais de 20\.000/);
});

test('PIM-04 resumo: frase com o que foi criado e cada aviso', () => {
  const base = { projects: 1, folders: 0, notebooks: 0, releases: 0, sprints: 0, unknownStatus: 0, unknownLevels: 0, unknownSquads: [], squadRows: 0, duplicates: 0, longTitles: 0, titleFromContent: 0, extraColumns: [], longNames: 0, cut: 0 };
  assert.equal(projectsImportSummary(base), 'Importados 1 projeto.');
  const s = projectsImportSummary({ ...base, projects: 1200, releases: 2, sprints: 1, notebooks: 3, duplicates: 2, unknownSquads: ['A', 'B'], extraColumns: ['Responsável'] });
  assert.match(s, /^Importados 1\.200 projetos, com 2 releases novas, 1 sprint nova e 3 cadernos novos\. Atenção: /);
  assert.match(s, /2 projetos têm o mesmo título de outro: eles entraram como outros projetos; confira em Projetos e resolva os repetidos/);
  assert.match(s, /os squads A, B não estão cadastrados em Pessoas > Squads e não foram vinculados aos projetos/);
  assert.match(s, /a coluna Responsável foi guardada na descrição de cada projeto\.$/);
});

test('PIM-05 projetos importados entram na ferramenta, aparecem nas listas e são gravados em projetos/', () => {
  const s = new NotesStore(undefined, { device: 'Mac' });
  const nb = s.createNotebook('Site');
  const rows = [H, row({ Título: 'Importado', Status: 'Bloqueado', Release: 'R1', Sprint: 'S1', Cadernos: 'Site; Novo' }), row({ Título: 'Importado' })];
  const { incoming } = rowsToProjects(rows, { projects: s.data.projects, squads: s.data.squads, releases: s.data.releases, sprints: s.data.sprints, folders: s.folders, notebooks: s.notebooks });
  s.load(importInto(s.data, incoming).data);
  assert.equal(s.projects.length, 2, 'o título repetido entra como outro projeto');
  assert.deepEqual(s.data.releases.map((x) => x.name), ['R1']);
  assert.deepEqual(s.data.sprints.map((x) => x.name), ['S1']);
  assert.equal(s.notebooks.length, 2);
  const p = s.projects.find((x) => x.laneId === 'blocked');
  assert.equal(s.projectNotebooks(p.id)[0].id, nb.id);
  const lay = buildProjectsLayout(s.snapshot());
  const names = [...lay.files.keys()];
  assert.equal(names.filter((n) => n.endsWith('/_projeto.md')).length, 2, 'cada projeto tem sua pasta, mesmo com o mesmo título');
  assert.ok(names.includes('_releases.md') && names.includes('_sprints.md'));
});

// ---- exportar projetos ----------------------------------------------------------------------
import { buildProjectsExportXlsx, projectsExportSummary, exportFileName, EXPORT_COLUMNS, MAX_CELL } from '../../src/core/planilha-projetos.js';
import { literalHtml } from '../../src/core/planilha.js';

function exportStore() {
  const s = new NotesStore(undefined, { device: 'Mac' });
  const f = s.createFolder('Projetos');
  const nb = s.createNotebook('Site', f.id);
  const solto = s.createNotebook('Ideias');
  return { s, nb, solto };
}

test('PEX-01 exportar: todos os projetos nas colunas do modelo e Arquivado, com a aba Anotações', async () => {
  const { s, nb, solto } = exportStore();
  const a = s.createProject({ title: 'Portal do cliente', description: literalHtml('Medir NPS\nsegunda linha'), laneId: 'inprogress', priority: 'high', effort: 'low', impact: 'high', release: '2027.1', sprint: 'Sprint 12', squads: ['CX Analytics', 'Pesquisa Core'], notebookIds: [nb.id, solto.id] }).project;
  const b = s.createProject({ title: 'Antigo', laneId: 'done' }).project;
  s.archiveProject(b.id);
  s.createProject({ title: 'Agenda' });
  s.createProjectNote(a.id, { date: '2026-12-20', content: literalHtml('Reunião com o time') });
  s.createProjectNote(a.id, { date: '2026-12-10', content: literalHtml('Primeira conversa') });
  const { bytes, report } = buildProjectsExportXlsx({ projects: s.data.projects, projectNotes: s.data.projectNotes, folders: s.folders, notebooks: s.notebooks });
  assert.deepEqual(report, { projects: 3, archived: 1, notes: 2, cut: 0 });
  const e = zipEntries(bytes);
  const wb = await zipText(e, 'xl/workbook.xml');
  assert.deepEqual([...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]), ['Projetos', 'Anotações']);
  assert.match(await zipText(e, 'xl/tables/table1.xml'), /ref="A1:K4"/);
  assert.match(await zipText(e, 'xl/worksheets/sheet1.xml'), /<dataValidations count="4">/);
  const { rows } = await readXlsxRows(bytes, { sheet: 'projetos' });
  assert.deepEqual(rows[0], EXPORT_COLUMNS);
  const site = 'Projetos / Site';
  assert.deepEqual(rows.slice(1), [
    ['Agenda', '', 'Backlog', 'Média', 'Médio', 'Médio', '', '', '', '', ''],
    ['Portal do cliente', 'Medir NPS\nsegunda linha', 'Em andamento', 'Alta', 'Baixo', 'Alto', '2027.1', 'Sprint 12', 'CX Analytics; Pesquisa Core', `${site}; Ideias`, ''],
    ['Antigo', '', 'Concluído', 'Média', 'Médio', 'Médio', '', '', '', '', 'Sim'],
  ], 'ativos em ordem alfabética, arquivados no fim');
  const notes = (await readXlsxRows(bytes, { sheet: 'anotacoes' })).rows;
  assert.deepEqual(notes, [['Projeto', 'Data', 'Anotação'], ['Portal do cliente', '10/12/2026', 'Primeira conversa'], ['Portal do cliente', '20/12/2026', 'Reunião com o time']]);
  assert.equal(projectsExportSummary(report, 'projetos-2026-12-29.xlsx'), 'Exportados 3 projetos (1 arquivado) e 2 anotações: projetos-2026-12-29.xlsx.');
  assert.equal(exportFileName(new Date(2026, 11, 29, 21, 5).getTime()), 'projetos-2026-12-29.xlsx');
});

test('PEX-02 ida e volta: a planilha exportada volta pela importação com os mesmos campos', async () => {
  const { s, nb } = exportStore();
  s.createProject({ title: 'Ida e volta', description: literalHtml('Linha 1\n  recuo\n\nfim'), laneId: 'blocked', priority: 'low', effort: 'high', impact: 'low', release: 'R1', sprint: 'S2', squads: ['CX Analytics'], notebookIds: [nb.id] }).project;
  const arq = s.createProject({ title: 'Guardado', laneId: 'todo' }).project;
  s.archiveProject(arq.id);
  const { bytes } = buildProjectsExportXlsx({ projects: s.data.projects, projectNotes: [], folders: s.folders, notebooks: s.notebooks });
  const { rows } = await readXlsxRows(bytes, { sheet: 'projetos' });
  const { incoming, report } = rowsToProjects(rows, { projects: [], squads: [{ name: 'CX Analytics' }], releases: s.data.releases, sprints: s.data.sprints, folders: s.folders, notebooks: s.notebooks });
  const pick = (p) => [p.title, htmlToText(p.description), p.laneId, p.priority, p.effort, p.impact, p.release, p.sprint, p.squads, p.notebookIds, Boolean(p.archivedAt)];
  const before = s.data.projects.map(pick).sort((x, y) => x[0].localeCompare(y[0]));
  const after = incoming.projects.map(pick).sort((x, y) => x[0].localeCompare(y[0]));
  assert.deepEqual(after, before);
  assert.deepEqual(report.extraColumns, [], 'Arquivado é uma coluna conhecida da importação');
  assert.equal(report.archived, 1);
  assert.equal(incoming.notebooks.length, 0, 'o caderno já existe e é reaproveitado');
});

test('PEX-03 texto maior que uma célula do Excel é cortado na planilha, com aviso', async () => {
  const long = 'a'.repeat(MAX_CELL + 10);
  const p = { id: '11111111-1111-4111-8111-111111111111', title: 'Grande', description: `<p>${long}</p>`, laneId: 'todo', priority: 'medium', effort: 'medium', impact: 'medium', release: '', sprint: '', squads: [], notebookIds: [], archivedAt: null };
  const { bytes, report } = buildProjectsExportXlsx({ projects: [p] });
  assert.equal(report.cut, 1);
  const { rows } = await readXlsxRows(bytes, { sheet: 'projetos' });
  assert.equal(rows[1][1].length, MAX_CELL);
  assert.match(projectsExportSummary(report, 'x.xlsx'), /Atenção: 1 texto passou de 32\.767 caracteres, o limite de uma célula do Excel, e teve o fim cortado na planilha \(na ferramenta, nada muda\)\.$/);
  assert.match(await zipText(zipEntries(buildProjectsExportXlsx({ projects: [] }).bytes), 'xl/tables/table1.xml'), /ref="A1:K2"/);
});

test('PEX-04 importação entende a coluna Arquivado (Sim, Não e outro texto)', () => {
  const rows = [['Título', 'Arquivado'], ['A', 'Sim'], ['B', 'não'], ['C', ''], ['D', 'talvez'], ['E', 'x']];
  const { incoming, report } = rowsToProjects(rows, empty);
  assert.deepEqual(incoming.projects.map((p) => Boolean(p.archivedAt)), [true, false, false, false, true]);
  assert.equal(htmlToText(incoming.projects[3].description), 'Arquivado na planilha: talvez');
  assert.equal(report.archived, 2);
  assert.match(projectsImportSummary(report), /^Importados 5 projetos \(2 arquivados\)\./);
});
