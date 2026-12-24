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
