// Notas Workflow Web - planilha de importação de projetos (sem DOM, sem dependências).
// Mesmo jeito da importação de notas (planilha.js):
// - buildProjectsTemplateXlsx: modelo .xlsx com a aba Projetos (tabela do Excel com listas de
//   opções), Instruções e Listas (squads, releases, sprints e cadernos que já existem).
// - rowsToProjects: linhas -> projetos novos, sem perder texto da planilha.
// - projectsImportSummary: a frase mostrada e anunciada depois da importação.
// Regras decididas em 22/12/2026: squad que não está cadastrado em Pessoas > Squads não é
// vinculado (o nome fica guardado na descrição); título repetido entra como outro projeto
// (o resumo conta, para você resolver); vários squads ou cadernos separados por ponto e vírgula.

import {
  makeFolder, makeNotebook, cleanText, newId, nowIso, MAX_TITLE, MAX_NAME, MAX_CONTENT,
  FOLDER_COLORS, NOTEBOOK_COLORS, LANES,
} from './model.js';
import { makeProject, PRIORITY_NAMES, SIZE_NAMES, cleanLevel } from './projects.js';
import { htmlToText } from './markup.js';
import {
  statusFromText, literalHtml, normText as norm, sheetXml, buildWorkbook, listValidation,
} from './planilha.js';

export const PROJECT_COLUMNS = ['Título', 'Descrição', 'Status', 'Prioridade', 'Esforço', 'Impacto', 'Release', 'Sprint', 'Squads', 'Cadernos'];
export const MAX_PROJECT_ROWS = 20000;
export const PROJECTS_TEMPLATE_NAME = 'modelo-importacao-projetos.xlsx';

const FIELD_ALIASES = {
  title: ['titulo', 'title', 'nome', 'projeto', 'ideia', 'nome do projeto', 'ideia ou projeto'],
  description: ['descricao', 'description', 'conteudo', 'detalhes', 'texto', 'observacoes', 'observacao'],
  status: ['status', 'situacao', 'estado', 'raia'],
  priority: ['prioridade', 'priority'],
  effort: ['esforco', 'effort'],
  impact: ['impacto', 'impact'],
  release: ['release', 'releases', 'versao'],
  sprint: ['sprint', 'sprints'],
  squads: ['squads', 'squad', 'times', 'time'],
  notebooks: ['cadernos', 'caderno', 'notebooks', 'notebook'],
  archived: ['arquivado', 'arquivada', 'arquivados', 'archived'],
};

const LEVEL_FIELDS = [['priority', 'Prioridade', PRIORITY_NAMES], ['effort', 'Esforço', SIZE_NAMES], ['impact', 'Impacto', SIZE_NAMES]];

function mapHeader(row) {
  const fields = {};
  const extras = [];
  row.forEach((cell, i) => {
    const k = norm(cell);
    if (!k) return;
    const f = Object.keys(FIELD_ALIASES).find((x) => FIELD_ALIASES[x].includes(k));
    if (f && fields[f] === undefined) fields[f] = i;
    else extras.push(i);
  });
  return fields.title === undefined && fields.description === undefined ? null : { fields, extras };
}

/** "a; b ;; c" -> ["a", "b", "c"]. */
export const splitList = (text) => String(text || '').split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);

/**
 * existing: {projects, squads, releases, sprints, folders, notebooks} atuais.
 * Devolve {incoming: {folders, notebooks, projects, releases, sprints}, report}.
 */
export function rowsToProjects(rows, existing, { now = Date.now() } = {}) {
  const report = {
    projects: 0, folders: 0, notebooks: 0, releases: 0, sprints: 0,
    unknownStatus: 0, unknownLevels: 0, unknownSquads: [], squadRows: 0, duplicates: 0,
    longTitles: 0, titleFromContent: 0, extraColumns: [], longNames: 0, cut: 0, firstLine: 0, archived: 0,
  };
  if (rows.length > MAX_PROJECT_ROWS + 30) throw new Error(`A planilha tem mais de ${MAX_PROJECT_ROWS.toLocaleString('pt-BR')} linhas. Divida em arquivos menores.`);
  let headerAt = -1;
  let map = null;
  for (let i = 0; i < Math.min(rows.length, 30); i += 1) {
    map = mapHeader(rows[i] || []);
    if (map) { headerAt = i; break; }
  }
  if (!map) throw new Error(`A planilha não tem a coluna Título. Use o modelo de projetos: a primeira linha deve ter ${PROJECT_COLUMNS.join(', ')}.`);
  const header = rows[headerAt];
  report.extraColumns = map.extras.map((i) => String(header[i]).trim());
  report.firstLine = headerAt + 2;

  const stamp = nowIso(now);
  const folders = [];
  const notebooks = [];
  const projects = [];
  const releases = [];
  const sprints = [];
  const allFolders = [...(existing.folders || [])];
  const allNotebooks = [...(existing.notebooks || [])];
  const folderByKey = new Map();
  for (const f of allFolders) if (!folderByKey.has(norm(f.name))) folderByKey.set(norm(f.name), f);
  const nbKey = (folderId, name) => `${folderId || ''}|${norm(name)}`;
  const nbByKey = new Map();
  for (const nb of allNotebooks) if (!nbByKey.has(nbKey(nb.folderId, nb.name))) nbByKey.set(nbKey(nb.folderId, nb.name), nb);
  const squadByKey = new Map((existing.squads || []).map((s) => [norm(s.name), s.name]));
  const unknownSquads = new Map();
  const milestone = { releases: new Set((existing.releases || []).map((x) => norm(x.name))), sprints: new Set((existing.sprints || []).map((x) => norm(x.name))) };
  const newMilestones = { releases, sprints };
  const titles = new Set((existing.projects || []).map((p) => norm(p.title)));

  const placeName = (raw) => {
    const full = String(raw || '').replace(/\s+/g, ' ').trim();
    if (full.length > MAX_NAME) report.longNames += 1;
    return cleanText(full, MAX_NAME);
  };
  const folderFor = (name) => {
    let f = folderByKey.get(norm(name));
    if (!f) {
      f = makeFolder({ name, color: FOLDER_COLORS[allFolders.length % FOLDER_COLORS.length], now });
      allFolders.push(f);
      folders.push(f);
      folderByKey.set(norm(name), f);
    }
    return f;
  };
  /** "Caderno" ou "Pasta / Caderno": o que já existe, ou um novo (como na importação de notas). */
  const notebookFor = (raw) => {
    const slash = raw.lastIndexOf('/');
    const folderName = slash > 0 ? placeName(raw.slice(0, slash)) : '';
    const name = placeName(slash > 0 ? raw.slice(slash + 1) : raw);
    if (!name) return null;
    const folder = folderName ? folderFor(folderName) : null;
    let nb = nbByKey.get(nbKey(folder ? folder.id : null, name));
    if (!nb && !folder) nb = allNotebooks.find((x) => norm(x.name) === norm(name)) || null;
    if (!nb) {
      nb = makeNotebook({ name, folderId: folder ? folder.id : null, color: NOTEBOOK_COLORS[allNotebooks.length % NOTEBOOK_COLORS.length], now });
      allNotebooks.push(nb);
      notebooks.push(nb);
      nbByKey.set(nbKey(nb.folderId, name), nb);
    }
    return nb;
  };
  const ensure = (key, raw) => {
    const name = placeName(raw);
    if (name && !milestone[key].has(norm(name))) {
      milestone[key].add(norm(name));
      newMilestones[key].push({ id: newId(), name, createdAt: stamp, updatedAt: stamp });
    }
    return name;
  };

  const cell = (row, f) => (map.fields[f] === undefined ? '' : String(row[map.fields[f]] || ''));
  for (let r = headerAt + 1; r < rows.length; r += 1) {
    const row = rows[r] || [];
    if (!row.some((c) => String(c || '').trim())) continue;
    if (projects.length >= MAX_PROJECT_ROWS) throw new Error(`A planilha tem mais de ${MAX_PROJECT_ROWS.toLocaleString('pt-BR')} projetos. Divida em arquivos menores.`);
    const titleRaw = cell(row, 'title');
    const descRaw = cell(row, 'description');
    const parts = [];
    const titleLine = titleRaw.replace(/\s+/g, ' ').trim();
    let title = cleanText(titleLine, MAX_TITLE);
    if (titleLine.length > MAX_TITLE || /\n/.test(titleRaw.trim())) {
      parts.push(`Título completo: ${titleRaw.trim()}`);
      report.longTitles += 1;
    }
    if (!title) {
      const first = descRaw.split('\n').map((l) => l.trim()).find(Boolean) || '';
      title = cleanText(first, MAX_TITLE) || `Linha ${r + 1}`;
      report.titleFromContent += 1;
    }
    if (descRaw.trim()) parts.push(descRaw.replace(/^\n+|\s+$/g, ''));

    const statusRaw = cell(row, 'status');
    const st = statusFromText(statusRaw);
    if (!st.known) { parts.push(`Status na planilha: ${statusRaw.trim()}`); report.unknownStatus += 1; }

    const levels = {};
    let levelOff = false;
    for (const [f, label] of LEVEL_FIELDS) {
      const raw = cell(row, f).trim();
      const lv = raw ? cleanLevel(raw) : 'medium';
      levels[f] = lv || 'medium';
      if (!lv) { parts.push(`${label} na planilha: ${raw}`); levelOff = true; }
    }
    if (levelOff) report.unknownLevels += 1;

    const squads = [];
    const missing = [];
    for (const name of splitList(cell(row, 'squads'))) {
      const found = squadByKey.get(norm(name));
      if (found) squads.push(found);
      else { missing.push(name); if (!unknownSquads.has(norm(name))) unknownSquads.set(norm(name), name); }
    }
    if (missing.length) {
      parts.push(`${missing.length === 1 ? 'Squad na planilha, não cadastrado' : 'Squads na planilha, não cadastrados'} em Pessoas > Squads: ${missing.join('; ')}`);
      report.squadRows += 1;
    }

    const notebookIds = [];
    for (const raw of splitList(cell(row, 'notebooks'))) {
      const nb = notebookFor(raw);
      if (nb && !notebookIds.includes(nb.id)) notebookIds.push(nb.id);
    }

    const archivedRaw = norm(cell(row, 'archived'));
    const archived = ['sim', 's', 'x', 'yes', 'true', 'arquivado', 'arquivada'].includes(archivedRaw);
    if (archivedRaw && !archived && !['nao', 'n', 'no', 'false'].includes(archivedRaw)) parts.push(`Arquivado na planilha: ${cell(row, 'archived').trim()}`);

    for (const i of map.extras) {
      const v = String(row[i] || '');
      if (v.trim()) parts.push(`${String(header[i]).trim()}: ${v}`);
    }
    let html = literalHtml(parts.join('\n'));
    if (html.length > MAX_CONTENT) { html = html.slice(0, html.lastIndexOf('<p>', MAX_CONTENT)); report.cut += 1; }

    if (titles.has(norm(title))) report.duplicates += 1;
    titles.add(norm(title));
    const project = makeProject({
      title,
      description: html,
      laneId: st.laneId,
      ...levels,
      release: ensure('releases', cell(row, 'release')),
      sprint: ensure('sprints', cell(row, 'sprint')),
      squads,
      notebookIds,
      now: now + projects.length,
    });
    if (archived) { project.archivedAt = project.updatedAt; report.archived += 1; }
    projects.push(project);
  }
  report.projects = projects.length;
  report.folders = folders.length;
  report.notebooks = notebooks.length;
  report.releases = releases.length;
  report.sprints = sprints.length;
  report.unknownSquads = [...unknownSquads.values()];
  return { incoming: { folders, notebooks, notes: [], projects, releases, sprints }, report };
}

/** Frase para anunciar e mostrar depois da importação. */
export function projectsImportSummary(report) {
  const n = (v, um, varios) => `${v.toLocaleString('pt-BR')} ${v === 1 ? um : varios}`;
  let text = `Importados ${n(report.projects, 'projeto', 'projetos')}`;
  const created = [];
  if (report.releases) created.push(n(report.releases, 'release nova', 'releases novas'));
  if (report.sprints) created.push(n(report.sprints, 'sprint nova', 'sprints novas'));
  if (report.notebooks) created.push(n(report.notebooks, 'caderno novo', 'cadernos novos'));
  if (report.folders) created.push(n(report.folders, 'pasta nova', 'pastas novas'));
  if (created.length) text += `, com ${created.slice(0, -1).join(', ')}${created.length > 1 ? ' e ' : ''}${created[created.length - 1]}`;
  if (report.archived) text += ` (${n(report.archived, 'arquivado', 'arquivados')})`;
  text += '.';
  const notes = [];
  if (report.duplicates) notes.push(`${n(report.duplicates, 'projeto tem', 'projetos têm')} o mesmo título de outro: ${report.duplicates === 1 ? 'ele entrou' : 'eles entraram'} como ${report.duplicates === 1 ? 'outro projeto' : 'outros projetos'}; confira em Projetos e resolva os repetidos`);
  if (report.unknownSquads.length) {
    const names = report.unknownSquads.slice(0, 5).join(', ') + (report.unknownSquads.length > 5 ? ` e mais ${report.unknownSquads.length - 5}` : '');
    const one = report.unknownSquads.length === 1;
    notes.push(`${one ? 'o squad' : 'os squads'} ${names} não ${one ? 'está cadastrado' : 'estão cadastrados'} em Pessoas > Squads e não ${one ? 'foi vinculado' : 'foram vinculados'} aos projetos (o nome ficou guardado na descrição)`);
  }
  if (report.unknownStatus) notes.push(`${n(report.unknownStatus, 'linha tinha', 'linhas tinham')} um status desconhecido: ${report.unknownStatus === 1 ? 'o projeto ficou' : 'os projetos ficaram'} em Backlog, com o texto do status na descrição`);
  if (report.unknownLevels) notes.push(`${n(report.unknownLevels, 'linha tinha', 'linhas tinham')} prioridade, esforço ou impacto desconhecido: ficou Média (ou Médio), com o texto na descrição`);
  if (report.longTitles) notes.push(`${n(report.longTitles, 'título não coube', 'títulos não couberam')} em 200 caracteres ou numa linha: o título completo está na descrição`);
  if (report.titleFromContent) notes.push(`${n(report.titleFromContent, 'linha sem título recebeu', 'linhas sem título receberam')} a primeira linha da descrição como título`);
  if (report.extraColumns.length === 1) notes.push(`a coluna ${report.extraColumns[0]} foi guardada na descrição de cada projeto`);
  else if (report.extraColumns.length) notes.push(`as colunas ${report.extraColumns.join(', ')} foram guardadas na descrição de cada projeto`);
  if (report.longNames) notes.push(`${n(report.longNames, 'nome passou', 'nomes passaram')} de 100 caracteres e ${report.longNames === 1 ? 'foi cortado' : 'foram cortados'}`);
  if (report.cut) notes.push(`${n(report.cut, 'descrição passou', 'descrições passaram')} de 1 MB e ${report.cut === 1 ? 'teve' : 'tiveram'} o fim cortado`);
  if (notes.length) text += ` Atenção: ${notes.join('; ')}.`;
  return text;
}

// ---- modelo .xlsx -----------------------------------------------------------------------

/** places: {squads, releases, sprints, folders, notebooks} atuais, para a aba Listas. */
export function buildProjectsTemplateXlsx({ squads = [], releases = [], sprints = [], folders = [], notebooks = [] } = {}) {
  const H = (text) => ({ text, style: 1 });
  const lanes = LANES.map((l) => l.name);
  const pri = ['Alta', 'Média', 'Baixa'];
  const size = ['Alto', 'Médio', 'Baixo'];
  const last = MAX_PROJECT_ROWS + 1;
  const validation = `<dataValidations count="4">${[
    listValidation(`C2:C${last}`, 'Status', lanes, `${lanes.slice(0, -1).join(', ')} ou ${lanes[lanes.length - 1]}. Vazio vale Backlog.`),
    listValidation(`D2:D${last}`, 'Prioridade', pri, 'Alta, Média ou Baixa. Vazio vale Média.'),
    listValidation(`E2:E${last}`, 'Esforço', size, 'Alto, Médio ou Baixo. Vazio vale Médio.'),
    listValidation(`F2:F${last}`, 'Impacto', size, 'Alto, Médio ou Baixo. Vazio vale Médio.'),
  ].join('')}</dataValidations>`;
  const main = sheetXml([PROJECT_COLUMNS.map(H)], {
    widths: [40, 60, 18, 14, 14, 14, 18, 18, 30, 36],
    styles: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0],
    frozen: true,
    tablePart: true,
    validation,
  });
  const instr = [
    [H('Como preencher a aba Projetos')],
    ['Cada linha da aba Projetos vira uma ideia ou projeto. Não mude os nomes das colunas da primeira linha.'],
    ['Título: obrigatório, até 200 caracteres. Se ficar vazio, a primeira linha da Descrição vira o título. Um título maior fica completo na descrição.'],
    ['Descrição: o texto do projeto. Pode ter várias linhas (Alt+Enter no Excel). O texto é guardado exatamente como está, sem virar formatação.'],
    ['Status: Backlog, Em andamento, Bloqueado ou Concluído (há uma lista na célula). Vazio vale Backlog. Outro texto vai para Backlog e fica guardado na descrição.'],
    ['Prioridade: Alta, Média ou Baixa. Esforço e Impacto: Alto, Médio ou Baixo. Vazio vale Média (ou Médio). Outro texto fica Média (ou Médio) e é guardado na descrição.'],
    ['Release e Sprint: o nome. Se ainda não estiver na lista de Releases ou de Sprints, é incluído nela.'],
    ['Squads: um ou mais squads cadastrados em Pessoas > Squads, separados por ponto e vírgula (por exemplo: CX Analytics; Pesquisa Core). Um squad que não está cadastrado não é vinculado: o campo fica em branco e o nome é guardado na descrição.'],
    ['Cadernos: um ou mais, separados por ponto e vírgula. Para dizer a pasta, escreva Pasta / Caderno. O caderno que já existe é usado; se não existir, é criado.'],
    ['Um título igual ao de um projeto que já existe (ou repetido na planilha) entra como outro projeto, e o resumo avisa, para você resolver depois em Projetos.'],
    ['Arquivado (opcional, vem na planilha de Exportar projetos): Sim deixa o projeto arquivado; vazio ou Não, ativo.'],
    ['Colunas a mais que você incluir também são guardadas: o nome da coluna e o valor entram no fim da descrição de cada projeto.'],
    ['Linhas vazias são ignoradas. Depois de preencher, salve como .xlsx e use Configurações > Importar projetos (Excel).'],
    ['A aba Listas mostra os squads, releases, sprints e cadernos que já existem, para copiar os nomes certos.'],
  ];
  const instrSheet = sheetXml(instr, { widths: [120], styles: [2] });
  const folderName = new Map(folders.map((f) => [f.id, f.name]));
  const cols = [
    squads.map((s) => s.name),
    releases.map((x) => x.name),
    sprints.map((x) => x.name),
    notebooks.map((nb) => (nb.folderId && folderName.has(nb.folderId) ? `${folderName.get(nb.folderId)} / ${nb.name}` : nb.name)),
  ].map((c) => c.sort((a, b) => a.localeCompare(b, 'pt-BR')));
  const height = Math.max(1, ...cols.map((c) => c.length));
  const listRows = [[H('Squads'), H('Releases'), H('Sprints'), H('Cadernos')]];
  for (let i = 0; i < height; i += 1) listRows.push(cols.map((c, k) => c[i] || (i === 0 ? ['(nenhum squad cadastrado)', '(nenhuma release)', '(nenhuma sprint)', '(nenhum caderno)'][k] : '')));
  const listSheet = sheetXml(listRows, { widths: [36, 24, 24, 48], frozen: true });
  return buildWorkbook([
    { name: 'Projetos', xml: main, table: { name: 'Projetos', columns: PROJECT_COLUMNS } },
    { name: 'Instruções', xml: instrSheet },
    { name: 'Listas', xml: listSheet },
  ]);
}

// ---- exportar projetos -------------------------------------------------------------------

/** As colunas da exportação: as do modelo de importação e Arquivado, para voltar pela importação. */
export const EXPORT_COLUMNS = [...PROJECT_COLUMNS, 'Arquivado'];
/** O Excel guarda no máximo 32.767 caracteres por célula. */
export const MAX_CELL = 32767;
export const exportFileName = (now = Date.now()) => {
  const d = new Date(now);
  const p = (v) => String(v).padStart(2, '0');
  return `projetos-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.xlsx`;
};

/**
 * Planilha com todos os projetos (ativos, concluídos e arquivados), nas mesmas colunas do modelo
 * de importação, mais a aba Anotações. data: {projects, projectNotes, folders, notebooks}.
 * Devolve {bytes, report: {projects, archived, notes, cut}}.
 */
export function buildProjectsExportXlsx({ projects = [], projectNotes = [], folders = [], notebooks = [] } = {}) {
  const H = (text) => ({ text, style: 1 });
  const folderName = new Map(folders.map((f) => [f.id, f.name]));
  const nbName = new Map(notebooks.map((nb) => [nb.id, nb.folderId && folderName.has(nb.folderId) ? `${folderName.get(nb.folderId)} / ${nb.name}` : nb.name]));
  const laneName = new Map(LANES.map((l) => [l.id, l.name]));
  const report = { projects: 0, archived: 0, notes: 0, cut: 0 };
  const fit = (text) => {
    if (text.length <= MAX_CELL) return text;
    report.cut += 1;
    return text.slice(0, MAX_CELL);
  };
  const list = [...projects].sort((a, b) => (a.archivedAt ? 1 : 0) - (b.archivedAt ? 1 : 0) || a.title.localeCompare(b.title, 'pt-BR'));
  const rows = [EXPORT_COLUMNS.map(H)];
  for (const p of list) {
    rows.push([
      p.title,
      fit(htmlToText(p.description || '')),
      laneName.get(p.laneId) || 'Backlog',
      PRIORITY_NAMES[p.priority] || 'Média',
      SIZE_NAMES[p.effort] || 'Médio',
      SIZE_NAMES[p.impact] || 'Médio',
      p.release || '',
      p.sprint || '',
      (p.squads || []).join('; '),
      (p.notebookIds || []).map((id) => nbName.get(id)).filter(Boolean).join('; '),
      p.archivedAt ? 'Sim' : '',
    ]);
    if (p.archivedAt) report.archived += 1;
  }
  report.projects = list.length;
  const last = Math.max(2, list.length + 1) + 1000;
  const validation = `<dataValidations count="4">${[
    listValidation(`C2:C${last}`, 'Status', LANES.map((l) => l.name), 'Backlog, Em andamento, Bloqueado ou Concluído.'),
    listValidation(`D2:D${last}`, 'Prioridade', ['Alta', 'Média', 'Baixa'], 'Alta, Média ou Baixa.'),
    listValidation(`E2:E${last}`, 'Esforço', ['Alto', 'Médio', 'Baixo'], 'Alto, Médio ou Baixo.'),
    listValidation(`F2:F${last}`, 'Impacto', ['Alto', 'Médio', 'Baixo'], 'Alto, Médio ou Baixo.'),
  ].join('')}</dataValidations>`;
  const main = sheetXml(rows, { widths: [40, 60, 18, 14, 14, 14, 18, 18, 30, 36, 12], styles: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0], frozen: true, tablePart: true, validation });
  const byId = new Map(projects.map((p) => [p.id, p]));
  const order = new Map(list.map((p, i) => [p.id, i]));
  const notes = projectNotes.filter((n) => byId.has(n.projectId))
    .sort((a, b) => order.get(a.projectId) - order.get(b.projectId) || String(a.date).localeCompare(String(b.date)));
  const noteRows = [[H('Projeto'), H('Data'), H('Anotação')]];
  for (const n of notes) {
    const [y, m, d] = String(n.date || '').split('-');
    noteRows.push([byId.get(n.projectId).title, y && m && d ? `${d}/${m}/${y}` : '', fit(htmlToText(n.content || ''))]);
  }
  report.notes = notes.length;
  const notesSheet = sheetXml(noteRows, { widths: [40, 14, 90], styles: [0, 0, 2], frozen: true });
  const bytes = buildWorkbook([
    { name: 'Projetos', xml: main, table: { name: 'Projetos', columns: EXPORT_COLUMNS, rows: list.length } },
    { name: 'Anotações', xml: notesSheet },
  ]);
  return { bytes, report };
}

/** Frase anunciada depois de exportar. */
export function projectsExportSummary(report, fileName) {
  const n = (v, um, varios) => `${v.toLocaleString('pt-BR')} ${v === 1 ? um : varios}`;
  let text = `Exportados ${n(report.projects, 'projeto', 'projetos')}`;
  if (report.archived) text += ` (${n(report.archived, 'arquivado', 'arquivados')})`;
  text += ` e ${n(report.notes, 'anotação', 'anotações')}: ${fileName}.`;
  if (report.cut) text += ` Atenção: ${n(report.cut, 'texto passou', 'textos passaram')} de 32.767 caracteres, o limite de uma célula do Excel, e ${report.cut === 1 ? 'teve' : 'tiveram'} o fim cortado na planilha (na ferramenta, nada muda).`;
  return text;
}
