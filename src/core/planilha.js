// Notas Workflow Web - planilha de importação de notas (sem dependências).
// - buildTemplateXlsx: gera o modelo .xlsx (aba Notas como tabela do Excel, Instruções e
//   Pastas e cadernos que já existem).
// - readXlsxRows: lê as linhas da aba Notas (ou da primeira aba) de um .xlsx.
// - rowsFromJson: aceita uma lista de objetos {Título, Status, Pasta, Caderno, Conteúdo}.
// - rowsToImport: transforma as linhas em pastas, cadernos e notas novas, sem perder texto.

import { makeZip, zipEntries, zipText } from './zip.js';
import {
  makeNote, makeFolder, makeNotebook, cleanText, MAX_TITLE, MAX_NAME, MAX_CONTENT,
  FOLDER_COLORS, NOTEBOOK_COLORS, LANES,
} from './model.js';
import { escapeHtml } from './markup.js';
import { fold } from './search.js';

export const TEMPLATE_COLUMNS = ['Título', 'Status', 'Pasta', 'Caderno', 'Conteúdo'];
export const MAX_ROWS = 200000;

// ---- XML --------------------------------------------------------------------------------

const xmlEsc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // Caracteres de controle não cabem em XML (o Excel usaria _x0001_); aqui eles são tirados.
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function decodeXml(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    // Escapes do próprio Excel para caracteres especiais: _x000D_ etc.
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** Texto de um <si> ou <is>: junta todos os <t>, sem a leitura fonética (<rPh>). */
function richText(xml) {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  const re = /<t(?:\s[^>]*)?\/>|<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(clean))) out += m[1] ? decodeXml(m[1]) : '';
  return out;
}

const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? decodeXml(m[1]) : null;
};

function colIndex(ref) {
  const m = /^([A-Z]+)/.exec(ref || '');
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function colName(i) {
  let s = '';
  let n = i + 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

// ---- leitura do .xlsx -------------------------------------------------------------------

/** Lê as linhas (matriz de textos) da aba "Notas", ou da primeira aba. */
export async function readXlsxRows(buf, { sheet = 'notas' } = {}) {
  let entries;
  try {
    entries = zipEntries(buf);
  } catch {
    throw new Error('Este arquivo não é uma planilha do Excel (.xlsx). Se ela estiver no formato antigo (.xls), abra no Excel e salve como .xlsx.');
  }
  const workbook = await zipText(entries, 'xl/workbook.xml');
  if (!workbook) throw new Error('Este arquivo não é uma planilha do Excel (.xlsx).');
  const rels = (await zipText(entries, 'xl/_rels/workbook.xml.rels')) || '';
  const targets = new Map();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id');
    let target = attr(m[0], 'Target') || '';
    target = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    targets.set(id, target.replace(/\/\.\//g, '/'));
  }
  const sheets = [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: attr(m[0], 'name') || '', rid: attr(m[0], 'r:id') }));
  if (!sheets.length) throw new Error('A planilha não tem nenhuma aba.');
  const chosen = sheets.find((s) => fold(s.name).trim() === sheet) || sheets[0];
  const sheetXml = await zipText(entries, targets.get(chosen.rid) || 'xl/worksheets/sheet1.xml');
  if (!sheetXml) throw new Error('Não foi possível ler a aba da planilha.');
  const sstXml = (await zipText(entries, 'xl/sharedStrings.xml')) || '';
  const shared = [...sstXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => (m[1] ? richText(m[1]) : ''));

  const rows = [];
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g;
  let rm;
  let nextRow = 0;
  while ((rm = rowRe.exec(sheetXml))) {
    const r = rm[1] ? Number(attr(rm[1], 'r')) - 1 : nextRow;
    const rowIndex = Number.isFinite(r) && r >= 0 ? r : nextRow;
    nextRow = rowIndex + 1;
    if (rows.length > MAX_ROWS) throw new Error(`A planilha tem mais de ${MAX_ROWS.toLocaleString('pt-BR')} linhas. Divida em arquivos menores.`);
    const cells = [];
    let nextCol = 0;
    const cellRe = /<c\b([^>]*?)\/>|<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cm;
    const body = rm[2] || '';
    while ((cm = cellRe.exec(body))) {
      const head = cm[1] !== undefined ? cm[1] : cm[2];
      const inner = cm[3] || '';
      const ref = attr(head, 'r');
      const col = ref ? colIndex(ref) : nextCol;
      nextCol = col + 1;
      const t = attr(head, 't');
      let value = '';
      if (t === 'inlineStr') {
        const is = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner);
        value = is ? richText(is[1]) : '';
      } else {
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        const raw = v ? decodeXml(v[1]) : '';
        if (t === 's') value = shared[Number(raw)] || '';
        else if (t === 'b') value = raw === '1' ? 'VERDADEIRO' : raw === '0' ? 'FALSO' : raw;
        else value = raw;
      }
      cells[col] = value.replace(/\r\n?/g, '\n');
    }
    rows[rowIndex] = Array.from(cells, (c) => c || '');
  }
  return { sheet: chosen.name, rows: Array.from(rows, (r) => r || []) };
}

// ---- .json ------------------------------------------------------------------------------

/** Lista de objetos -> matriz com cabeçalho. Aceita [..] ou {notas: [..]} ou {linhas: [..]}. */
export function rowsFromJson(value) {
  const list = Array.isArray(value) ? value : value && (value.notas || value.linhas || value.rows);
  if (!Array.isArray(list)) return null;
  const headers = [];
  const seen = new Map();
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    for (const k of Object.keys(item)) if (!seen.has(k)) { seen.set(k, headers.length); headers.push(k); }
  }
  if (!headers.length) return null;
  const rows = [headers];
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = new Array(headers.length).fill('');
    for (const [k, v] of Object.entries(item)) {
      row[seen.get(k)] = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    }
    rows.push(row);
  }
  return rows;
}

// ---- linhas -> notas --------------------------------------------------------------------

const norm = (s) => fold(String(s || '')).replace(/\s+/g, ' ').replace(/\s*\*$/, '').replace(/\s*\(obrigat[oó]rio\)$/, '').trim();

const FIELD_ALIASES = {
  title: ['titulo', 'title', 'nome', 'nome da nota', 'nota', 'assunto'],
  status: ['status', 'raia', 'situacao', 'lane', 'laneid', 'estado'],
  folder: ['pasta', 'folder'],
  notebook: ['caderno', 'notebook'],
  content: ['conteudo', 'content', 'texto', 'descricao', 'corpo', 'detalhes', 'observacoes', 'observacao'],
};

const STATUS_ALIASES = {
  todo: ['backlog', 'a fazer', 'afazer', 'todo', 'to do', 'pendente', 'novo', 'nova', 'aberto', 'aberta'],
  inprogress: ['em andamento', 'andamento', 'fazendo', 'inprogress', 'in progress', 'doing', 'em progresso', 'em execucao'],
  blocked: ['bloqueado', 'bloqueada', 'blocked', 'impedido', 'impedida', 'aguardando'],
  done: ['concluido', 'concluida', 'feito', 'feita', 'done', 'finalizado', 'finalizada', 'pronto', 'pronta', 'encerrado', 'encerrada'],
};

export function statusFromText(text) {
  const k = norm(text);
  if (!k) return { laneId: 'todo', known: true };
  for (const [lane, names] of Object.entries(STATUS_ALIASES)) if (names.includes(k)) return { laneId: lane, known: true };
  const byName = LANES.find((l) => norm(l.name) === k);
  if (byName) return { laneId: byName.id, known: true };
  return { laneId: 'todo', known: false };
}

/** Cabeçalho -> {fields: {title: i, ...}, extras: [i, ...]} ou null se não houver Título. */
function mapHeader(row) {
  const fields = {};
  const extras = [];
  row.forEach((cell, i) => {
    const k = norm(cell);
    if (!k) return;
    const field = Object.keys(FIELD_ALIASES).find((f) => FIELD_ALIASES[f].includes(k));
    if (field && fields[field] === undefined) fields[field] = i;
    else extras.push(i);
  });
  return fields.title === undefined && fields.content === undefined ? null : { fields, extras };
}

/** Texto -> HTML com um parágrafo por linha, sem interpretar marcação: o texto volta igual. */
export function literalHtml(text) {
  if (!text) return '';
  return String(text).replace(/\r\n?/g, '\n').split('\n').map((l) => `<p>${escapeHtml(l)}</p>`).join('');
}

/**
 * Transforma as linhas em dados novos para juntar às notas: pastas e cadernos que faltam e
 * uma nota por linha. existing: {folders, notebooks} atuais (para usar os que já existem).
 * Devolve {incoming, report}.
 */
export function rowsToImport(rows, existing, { now = Date.now(), device = '' } = {}) {
  const report = { notes: 0, folders: 0, notebooks: 0, skipped: 0, titleFromContent: 0, longTitles: 0, unknownStatus: 0, extraColumns: [], longNames: 0, cut: 0, firstLine: 0 };
  let headerAt = -1;
  let map = null;
  for (let i = 0; i < Math.min(rows.length, 30); i += 1) {
    map = mapHeader(rows[i] || []);
    if (map) { headerAt = i; break; }
  }
  if (!map) throw new Error('A planilha não tem a coluna Título. Use o modelo para importação: a primeira linha deve ter Título, Status, Pasta, Caderno e Conteúdo.');
  const header = rows[headerAt];
  report.extraColumns = map.extras.map((i) => String(header[i]).trim());
  report.firstLine = headerAt + 2;

  const folders = [];
  const notebooks = [];
  const notes = [];
  const allFolders = [...existing.folders];
  const allNotebooks = [...existing.notebooks];
  const folderByKey = new Map();
  for (const f of allFolders) if (!folderByKey.has(norm(f.name))) folderByKey.set(norm(f.name), f);
  const nbKey = (folderId, name) => `${folderId || ''}|${norm(name)}`;
  const nbByKey = new Map();
  for (const nb of allNotebooks) if (!nbByKey.has(nbKey(nb.folderId, nb.name))) nbByKey.set(nbKey(nb.folderId, nb.name), nb);

  const placeName = (raw) => {
    const full = String(raw || '').replace(/\s+/g, ' ').trim();
    if (full.length > MAX_NAME) report.longNames += 1;
    return cleanText(full, MAX_NAME);
  };
  const folderFor = (raw) => {
    const name = placeName(raw);
    if (!name) return null;
    let f = folderByKey.get(norm(name));
    if (!f) {
      f = makeFolder({ name, color: FOLDER_COLORS[allFolders.length % FOLDER_COLORS.length], now });
      allFolders.push(f);
      folders.push(f);
      folderByKey.set(norm(name), f);
    }
    return f;
  };
  const notebookFor = (raw, folder) => {
    const name = placeName(raw);
    if (!name) return null;
    let nb = nbByKey.get(nbKey(folder ? folder.id : null, name));
    if (!nb && !folder) {
      // Caderno sem pasta na linha: usa um caderno com esse nome em qualquer pasta, se houver.
      nb = allNotebooks.find((x) => norm(x.name) === norm(name)) || null;
    }
    if (!nb) {
      nb = makeNotebook({ name, folderId: folder ? folder.id : null, color: NOTEBOOK_COLORS[allNotebooks.length % NOTEBOOK_COLORS.length], now });
      allNotebooks.push(nb);
      notebooks.push(nb);
      nbByKey.set(nbKey(nb.folderId, name), nb);
    }
    return nb;
  };

  const cell = (row, field) => (map.fields[field] === undefined ? '' : String(row[map.fields[field]] || ''));
  for (let r = headerAt + 1; r < rows.length; r += 1) {
    const row = rows[r] || [];
    if (!row.some((c) => String(c || '').trim())) continue; // linha vazia
    const titleRaw = cell(row, 'title');
    const contentRaw = cell(row, 'content');
    const statusRaw = cell(row, 'status');
    const parts = [];
    // Título: uma linha, até 200 caracteres; se não couber, o título completo vai para o conteúdo.
    const titleLine = titleRaw.replace(/\s+/g, ' ').trim();
    let title = cleanText(titleLine, MAX_TITLE);
    if (titleLine.length > MAX_TITLE || /\n/.test(titleRaw.trim())) {
      parts.push(`Título completo: ${titleRaw.trim()}`);
      report.longTitles += 1;
    }
    if (!title) {
      const first = contentRaw.split('\n').map((l) => l.trim()).find(Boolean)
        || map.extras.map((i) => String(row[i] || '').trim()).find(Boolean) || '';
      title = cleanText(first, MAX_TITLE) || `Linha ${r + 1}`;
      report.titleFromContent += 1;
    }
    if (contentRaw) parts.push(contentRaw);
    const st = statusFromText(statusRaw);
    if (!st.known) {
      parts.push(`Status na planilha: ${statusRaw.trim()}`);
      report.unknownStatus += 1;
    }
    for (const i of map.extras) {
      const v = String(row[i] || '');
      if (v.trim()) parts.push(`${String(header[i]).trim()}: ${v}`);
    }
    let html = literalHtml(parts.join('\n'));
    if (html.length > MAX_CONTENT) { html = html.slice(0, html.lastIndexOf('<p>', MAX_CONTENT)); report.cut += 1; }
    const folder = folderFor(cell(row, 'folder'));
    const notebook = notebookFor(cell(row, 'notebook'), folder);
    const note = makeNote({
      title,
      laneId: st.laneId,
      notebookId: notebook ? notebook.id : null,
      folderId: notebook ? null : folder ? folder.id : null,
      content: html,
      now: now + notes.length, // mantém a ordem das linhas em "Recentes"
      device,
    });
    notes.push(note);
  }
  report.notes = notes.length;
  report.folders = folders.length;
  report.notebooks = notebooks.length;
  return { incoming: { format: 'notas-workflow', version: 1, folders, notebooks, notes, deleted: [], trash: [] }, report };
}

/** Frase para anunciar e mostrar depois da importação. */
export function importSummary(report) {
  const n = (v, um, varios) => `${v.toLocaleString('pt-BR')} ${v === 1 ? um : varios}`;
  const parts = [`Importadas ${n(report.notes, 'nota', 'notas')}`];
  const created = [];
  if (report.folders) created.push(n(report.folders, 'pasta nova', 'pastas novas'));
  if (report.notebooks) created.push(n(report.notebooks, 'caderno novo', 'cadernos novos'));
  if (created.length) parts.push(`com ${created.join(' e ')}`);
  let text = `${parts.join(', ')}.`;
  const notes = [];
  if (report.unknownStatus) notes.push(`${n(report.unknownStatus, 'linha tinha', 'linhas tinham')} um status desconhecido: ${report.unknownStatus === 1 ? 'a nota ficou' : 'as notas ficaram'} em Backlog, com o texto do status no conteúdo`);
  if (report.longTitles) notes.push(`${n(report.longTitles, 'título não coube', 'títulos não couberam')} em 200 caracteres ou numa linha: o título completo está no conteúdo`);
  if (report.titleFromContent) notes.push(`${n(report.titleFromContent, 'linha sem título recebeu', 'linhas sem título receberam')} a primeira linha do conteúdo como título`);
  if (report.extraColumns.length === 1) notes.push(`a coluna ${report.extraColumns[0]} foi guardada no conteúdo de cada nota`);
  else if (report.extraColumns.length) notes.push(`as colunas ${report.extraColumns.join(', ')} foram guardadas no conteúdo de cada nota`);
  if (report.longNames) notes.push(`${n(report.longNames, 'nome de pasta ou caderno passou', 'nomes de pasta ou caderno passaram')} de 100 caracteres e ${report.longNames === 1 ? 'foi cortado' : 'foram cortados'}`);
  if (report.cut) notes.push(`${n(report.cut, 'nota passou', 'notas passaram')} de 1 MB e ${report.cut === 1 ? 'teve' : 'tiveram'} o fim cortado`);
  if (notes.length) text += ` Atenção: ${notes.join('; ')}.`;
  return text;
}

// ---- modelo .xlsx -----------------------------------------------------------------------

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function cellXml(ref, text, style = 0) {
  const v = xmlEsc(text);
  const space = /^\s|\s$|\n/.test(text) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t${space}>${v}</t></is></c>`;
}

function sheetXml(rows, { widths = [], frozen = false, validation = '', tablePart = false, styles = [] } = {}) {
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${styles[i] ? ` style="${styles[i]}"` : ''}/>`).join('')}</cols>` : '';
  const view = frozen
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  const data = rows.map((row, r) => `<row r="${r + 1}">${row.map((c, i) => (c === null || c === undefined ? '' : cellXml(`${colName(i)}${r + 1}`, typeof c === 'object' ? c.text : String(c), typeof c === 'object' ? c.style : 0))).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet ${NS}>${view}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${data}</sheetData>${validation}${tablePart ? '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>' : ''}</worksheet>`;
}

/** Gera o modelo de importação. places: {folders, notebooks} atuais, para a aba de consulta. */
export function buildTemplateXlsx({ folders = [], notebooks = [] } = {}) {
  const H = (text) => ({ text, style: 1 });
  const notas = sheetXml([TEMPLATE_COLUMNS.map(H)], {
    widths: [40, 18, 26, 26, 80],
    styles: [0, 0, 0, 0, 2],
    frozen: true,
    tablePart: true,
    validation: `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="Status" error="Escolha Backlog, Em andamento, Bloqueado ou Concluído. Vazio vale Backlog." promptTitle="Status" prompt="Backlog, Em andamento, Bloqueado ou Concluído. Vazio vale Backlog." sqref="B2:B200000"><formula1>"${LANES.map((l) => l.name).join(',')}"</formula1></dataValidation></dataValidations>`,
  });
  const instr = [
    [H('Como preencher a aba Notas')],
    ['Cada linha da aba Notas vira uma nota. Não mude os nomes das colunas da primeira linha.'],
    ['Título: obrigatório, até 200 caracteres. Se ficar vazio, a primeira linha do Conteúdo vira o título. Um título maior fica completo no conteúdo da nota.'],
    ['Status: Backlog, Em andamento, Bloqueado ou Concluído (há uma lista na célula). Vazio vale Backlog. Outro texto vai para Backlog e fica guardado no conteúdo.'],
    ['Pasta: nome de uma pasta. Se ela não existir, é criada. Deixe vazio para uma nota sem pasta.'],
    ['Caderno: nome de um caderno. Com Pasta preenchida, o caderno fica dentro dessa pasta (é criado se não existir). Sem Pasta, usa um caderno com esse nome ou cria um caderno sem pasta.'],
    ['Pasta sem Caderno: a nota fica direto na pasta. Sem Pasta e sem Caderno: a nota fica solta.'],
    ['Conteúdo: o texto da nota. Pode ter várias linhas (Alt+Enter no Excel). O texto é guardado exatamente como está, sem virar formatação.'],
    ['Colunas a mais que você incluir também são guardadas: o nome da coluna e o valor entram no fim do conteúdo de cada nota.'],
    ['Linhas vazias são ignoradas. Depois de preencher, salve como .xlsx e use Configurações > Importar notas (Excel ou .json).'],
    ['A aba Pastas e cadernos mostra os que já existem, para copiar os nomes certos.'],
  ];
  const instrSheet = sheetXml(instr, { widths: [120], styles: [2] });
  const placeRows = [[H('Pasta'), H('Caderno')]];
  const folderName = new Map(folders.map((f) => [f.id, f.name]));
  for (const f of folders) {
    const nbs = notebooks.filter((nb) => nb.folderId === f.id);
    if (!nbs.length) placeRows.push([f.name, '']);
    for (const nb of nbs) placeRows.push([f.name, nb.name]);
  }
  for (const nb of notebooks.filter((x) => !x.folderId || !folderName.has(x.folderId))) placeRows.push(['', nb.name]);
  if (placeRows.length === 1) placeRows.push(['(ainda não há pastas nem cadernos)', '']);
  const placesSheet = sheetXml(placeRows, { widths: [40, 40], frozen: true });

  return buildWorkbook([
    { name: 'Notas', xml: notas, table: { name: 'Notas', columns: TEMPLATE_COLUMNS } },
    { name: 'Instruções', xml: instrSheet },
    { name: 'Pastas e cadernos', xml: placesSheet },
  ]);
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** Lista de validação do Excel (uma lista de opções na célula) para uma coluna inteira. */
export function listValidation(sqref, title, options, help) {
  return `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="${xmlEsc(title)}" error="${xmlEsc(help)}" promptTitle="${xmlEsc(title)}" prompt="${xmlEsc(help)}" sqref="${sqref}"><formula1>"${xmlEsc(options.join(','))}"</formula1></dataValidation>`;
}

export { sheetXml, colName, norm as normText };

/**
 * Monta o .xlsx. sheets: [{name, xml, table?: {name, columns}}]. Só a primeira aba pode ter
 * tabela do Excel (a aba que se preenche).
 */
export function buildWorkbook(sheets) {
  const t = sheets[0].table;
  const lastCol = colName(t.columns.length - 1);
  const last = Math.max(2, (t.rows || 0) + 1);
  const table = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="${xmlEsc(t.name)}" displayName="${xmlEsc(t.name)}" ref="A1:${lastCol}${last}" totalsRowShown="0"><autoFilter ref="A1:${lastCol}${last}"/><tableColumns count="${t.columns.length}">${t.columns.map((c, i) => `<tableColumn id="${i + 1}" name="${xmlEsc(c)}"/>`).join('')}</tableColumns><tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook ${NS}><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((sh, i) => `<sheet name="${xmlEsc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`;
  const sheetRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/table" Target="../tables/table1.xml"/></Relationships>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const WS = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${WS}"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>`;
  return makeZip([
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
    { name: 'xl/styles.xml', data: STYLES_XML },
    ...sheets.map((sh, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sh.xml })),
    { name: 'xl/worksheets/_rels/sheet1.xml.rels', data: sheetRels },
    { name: 'xl/tables/table1.xml', data: table },
  ]);
}
