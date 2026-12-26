// Notas Workflow Web - notas como arquivos .md numa pasta (sem DOM).
//
//   notas/
//     _controle.json              ordem das listas, Lixeira e marcas de exclusão
//     Ideias.md                   nota solta
//     Trabalho/                   pasta
//       _pasta.md                 dados da pasta (id, cor, datas)
//       Lembrete.md               nota direto na pasta
//       Projeto X/                caderno da pasta
//         _caderno.md             dados do caderno
//         Reunião de kickoff.md   nota do caderno
//     Leituras/                   caderno fora de pastas
//       _caderno.md
//
// Cada nota é um .md com um cabeçalho (front matter) e o texto na marcação leve do editor.
// O nome do arquivo vem do título; o lugar vem da pasta em que o arquivo está. Quem abre o
// arquivo por fora pode mudar o texto, o status, o nome do arquivo ou trocá-lo de pasta:
// o campo "verificacao" mostra que o arquivo mudou fora da ferramenta, e a nota ganha uma
// data de atualização nova (assim a mesclagem fica com a versão de fora).

import { hash } from './hash.js';
import { attachmentsText, splitAttachments, withAttachments } from './attachments.js';
import { textToHtml, htmlToText } from './markup.js';
import { headExtras, attachExtras, withExtras, bodyExtras, splitControl, joinControl, areaUnknown, versionOf } from './unknown.js';
import { splitComments, withComments, mayHaveComments } from './comments.js';
import { fold } from './search.js';
import {
  LANES, LANE_IDS, DEFAULT_LANE, isValidId, parseIso, cleanText, cleanTags, MAX_TITLE, MAX_NAME,
  MAX_CONTENT, FOLDER_COLORS, NOTEBOOK_COLORS, splitTasks, tasksText, cleanDue, cleanPinned, cleanPrio, prioKnown, prioName,
} from './model.js';

export const VAULT_DIR = 'notas';
export const CONTROL_FILE = '_controle.json';
export const BACKUP_FILE = '_copia-de-seguranca.json';
export const FOLDER_MARKER = '_pasta.md';
export const NOTEBOOK_MARKER = '_caderno.md';
const NO_DATE = '2000-01-01T00:00:00.000Z';
const MAX_BASE = 100;
const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

// ---- utilidades ---------------------------------------------------------------------------

export { hash };
export const nfc = (s) => String(s).normalize('NFC');
/** Chave para comparar nomes como o macOS e o Windows comparam (sem maiúsculas). */
export const nameKey = (s) => nfc(s).toLowerCase();

const RESERVED_WIN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Nome de arquivo ou pasta a partir de um título (sem / : * ? " < > | e afins). */
export function safeName(title, fallback = 'Sem título') {
  // eslint-disable-next-line no-control-regex
  let s = nfc(String(title || '')).replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[._]+/, (m) => '-'.repeat(m.length));
  if (s.length > MAX_BASE) s = s.slice(0, MAX_BASE).trim();
  s = s.replace(/[. ]+$/, '');
  if (!s) s = fallback;
  if (RESERVED_WIN.test(s)) s = `${s}-`;
  return s;
}

/** O nome do arquivo ainda corresponde ao nome guardado (com ou sem " (2)")? */
function nameFits(base, name, fallback) {
  const want = safeName(name, fallback);
  if (nfc(base) === want) return true;
  const m = /^(.*) \((\d+)\)$/.exec(nfc(base));
  return Boolean(m && m[1] === want);
}

function splitPath(p) {
  const i = p.lastIndexOf('/');
  return i === -1 ? ['', p] : [p.slice(0, i), p.slice(i + 1)];
}

export function laneFrom(value) {
  const v = fold(String(value || '')).trim();
  if (!v) return DEFAULT_LANE;
  for (const l of LANES) if (v === l.id || v === fold(l.name)) return l.id;
  if (v === 'a fazer' || v === 'todo') return 'todo';
  if (v === 'concluida' || v === 'feito' || v === 'feita') return 'done';
  return DEFAULT_LANE;
}

/** O status escrito no arquivo é um dos que esta versão conhece? */
export const laneKnown = (value) => laneFrom(value) !== DEFAULT_LANE || [DEFAULT_LANE, fold(LANES[0].name), 'a fazer', 'todo'].includes(fold(String(value)).trim());

const laneLabel = (id) => (LANES.find((l) => l.id === id) || LANES[0]).name;

function isoAfter(stored, mtime) {
  // Data nova para uma mudança feita fora: depois da gravada e, se possível, a do arquivo.
  const s = parseIso(stored) || 0;
  const t = Math.max(s + 1, Number(mtime) || 0);
  return new Date(t).toISOString();
}

function isoOr(value, fallback) {
  const t = parseIso(typeof value === 'string' ? value.trim() : value);
  return t === null ? fallback : new Date(t).toISOString();
}

// ---- cabeçalho (front matter) ---------------------------------------------------------------

const q = (s) => JSON.stringify(String(s));

/** Separa o cabeçalho do texto. Devolve {meta, body, hasMeta}. */
export function parseFrontMatter(text) {
  let t = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const meta = {};
  const tail = (b) => b.replace(/\n$/, '');
  if (!t.startsWith('---\n')) return { meta, body: tail(t), hasMeta: false };
  const end = t.indexOf('\n---', 3);
  if (end === -1) return { meta, body: tail(t), hasMeta: false };
  const after = t.indexOf('\n', end + 4);
  const head = t.slice(4, end);
  t = after === -1 ? '' : t.slice(after + 1);
  let empty = '';
  for (const line of head.split('\n')) {
    const m = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!m) {
      // Lista do YAML em várias linhas: "tags:" e, embaixo, "  - a".
      const li = empty && /^\s*-\s+(.*)$/.exec(line);
      if (li) meta[empty] = [...(meta[empty] || []), li[1].trim().replace(/^(["'])(.*)\1$/, '$2')];
      continue;
    }
    let v = m[2].trim();
    if (v.startsWith('"') || v.startsWith('[')) {
      try {
        v = JSON.parse(v);
      } catch {
        // Lista no jeito do YAML sem aspas: [a, b]
        v = v.startsWith('[') && v.endsWith(']')
          ? v.slice(1, -1).split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
          : v.replace(/^"|"$/g, '');
      }
    } else if (v.startsWith("'") && v.endsWith("'") && v.length > 1) {
      v = v.slice(1, -1).replace(/''/g, "'");
    }
    empty = v === '' ? m[1].toLowerCase() : '';
    meta[m[1].toLowerCase()] = v;
  }
  return { meta, body: tail(t.replace(/^\n/, '')), hasMeta: true };
}

function noteCheck(title, laneId, notebookId, folderId, tags, body, due = null, pinned = null) {
  // Vencimento e posição de fixada só entram quando existem: notas antigas continuam com a mesma verificação.
  return hash([title, laneId, notebookId || '', folderId || '', tags.join(','), body].join('\u0001')
    + (due ? `\u0001${due}` : '') + (pinned ? `\u0001fixada ${pinned}` : ''));
}

function placeCheck(kind, name, color, folderId) {
  return hash([kind, name, color, folderId || ''].join('\u0001'));
}

const bodyCache = new WeakMap();

/** Texto da nota na marcação leve (o mesmo que o editor mostra). */
export function noteBody(note) {
  let b = bodyCache.get(note);
  if (b === undefined) {
    b = withTasks(withAttachments(withComments(htmlToText(note.content || '').replace(/\r\n?/g, '\n'), note.comments), note.attachments), note.tasks);
    bodyCache.set(note, b);
  }
  return b;
}

/** Texto da nota com a seção "## Tarefas" no fim, quando houver tarefas. */
export function withTasks(text, tasks) {
  const t = tasksText(tasks);
  if (!t) return text;
  const base = text.replace(/\n+$/, '');
  return base ? `${base}\n\n${t}` : t;
}

const NOTE_KEYS = new Set(['id', 'titulo', 'status', 'criada', 'atualizada', 'concluida', 'alterada_por', 'tags', 'vence_em', 'fixada', 'prioridade']);
const NOTE_ENUMS = { prioridade: ['prio', prioKnown], status: ['laneId', laneKnown], vence_em: ['dueDate', (v) => cleanDue(v) !== null], fixada: ['pinned', (v) => cleanPinned(v) !== null] };
const PLACE_KEYS = new Set(['tipo', 'id', 'nome', 'cor', 'criada', 'atualizada']);
const PLACE_ENUMS = { cor: ['color', (v) => COLOR_RE.test(v)] };
const PLACE_TEXT = /^Dados d[ao] (?:pasta|caderno) “.*Notas Workflow/;

const fileCache = new WeakMap();
const fileHashCache = new WeakMap();

/** Hash do .md da nota (guardado por nota: gravar 10 mil notas sem refazer todos). */
export function noteFileHash(note) {
  let h = fileHashCache.get(note);
  if (h === undefined) { h = hash(noteFile(note)); fileHashCache.set(note, h); }
  return h;
}

/** Conteúdo completo do .md de uma nota. */
export function noteFile(note) {
  let f = fileCache.get(note);
  if (f !== undefined) return f;
  const body = noteBody(note);
  const tags = note.tags || [];
  const lines = [
    '---',
    `id: ${note.id}`,
    `titulo: ${q(note.title || '')}`,
    `status: ${laneLabel(note.laneId)}`,
    `criada: ${note.createdAt}`,
    `atualizada: ${note.updatedAt}`,
  ];
  if (note.laneId === 'done' && note.completedAt) lines.push(`concluida: ${note.completedAt}`);
  if (note.updatedBy) lines.push(`alterada_por: ${q(note.updatedBy)}`);
  if (tags.length) lines.push(`tags: ${JSON.stringify(tags)}`);
  if (note.dueDate) lines.push(`vence_em: ${note.dueDate}`);
  if (note.pinned) lines.push(`fixada: ${note.pinned}`);
  if (note.prio) lines.push(`prioridade: ${prioName(note.prio)}`); // fora de "verificacao": ver NOTE_ADDED em unknown.js
  lines.push(`verificacao: ${noteCheck(note.title || '', note.laneId, note.notebookId, note.folderId, tags, body, note.dueDate, note.pinned)}`, '---', '');
  f = withExtras(`${lines.join('\n')}\n${body}\n`, note);
  fileCache.set(note, f);
  return f;
}

/** Conteúdo do _pasta.md ou _caderno.md. */
export function placeFile(kind, item) {
  const x = item.extras || {};
  const label = kind === 'folder' ? 'pasta' : 'caderno';
  const lines = [
    '---',
    `tipo: ${label}`,
    `id: ${item.id}`,
    `nome: ${q(item.name)}`,
    `cor: ${q(item.color)}`,
    `criada: ${item.createdAt}`,
    `atualizada: ${item.updatedAt}`,
    `verificacao: ${placeCheck(kind, item.name, item.color, kind === 'notebook' ? item.folderId : null)}`,
    '---',
    '',
    `Dados ${kind === 'folder' ? 'da pasta' : 'do caderno'} “${item.name}” para o Notas Workflow. Não apague este arquivo:`
      + ` para mudar o nome, renomeie ${kind === 'folder' ? 'a pasta' : 'a pasta do caderno'} ou use a ferramenta.`,
    '',
    ...[x.before, x.after].filter(Boolean).flatMap((t) => [t, '']),
  ];
  return withExtras(lines.join('\n'), item);
}

// ---- leitura da pasta -------------------------------------------------------------------------

/**
 * Monta os dados a partir dos arquivos lidos.
 * files: [{path, mtime, text}] (caminhos relativos à pasta notas, com "/"), dirs: [caminho].
 * prev: {noteIds:Set, notebookIds:Set, folderIds:Set, pathById:Map} da última leitura ou
 * gravação (para saber o que foi apagado por fora). now: ms.
 * Devolve {data (formato do .json), pathById, vanished}.
 */
/** Versão do que parseNoteText entende (muda quando a marcação ganha algo novo). */
const PARSED = 5;

/** O que só depende do texto do arquivo: guardado no cache (f.parsed) para não refazer. */
function parseNoteText(f) {
  // Leitura guardada por uma versão que ainda não conhecia anexos e links: lê de novo só esses arquivos.
  const old = f.parsed && typeof f.parsed === 'object' && f.parsed.meta && Array.isArray(f.parsed.tasks) ? f.parsed : null;
  if (old && old.v === PARSED) return old;
  const { meta, body, hasMeta } = parseFrontMatter(f.text);
  const extras = headExtras(f.text, NOTE_KEYS, NOTE_ENUMS);
  // O texto já convertido por uma versão anterior serve, se ela já conhecia links, anexos e comentários ou não há nenhum.
  if (old && (old.v >= 4 || !mayHaveComments(body)) && (old.v >= 2 || !/\]\((?:nota:|(?:\.\.\/)*anexos\/)/.test(f.text))) {
    f.parsed = { v: PARSED, meta, body, hasMeta, content: old.content, tasks: old.tasks, ...(old.attachments ? { attachments: old.attachments } : {}), ...(old.comments ? { comments: old.comments } : {}), written: old.written, ...(extras ? { extras } : {}) };
    return f.parsed;
  }
  // A seção final "## Tarefas" vira a lista de tarefas; o resto é o conteúdo.
  const split = splitTasks(body);
  const files = splitAttachments(split.text);
  const notes = splitComments(files.text);
  const content = notes.text ? textToHtml(notes.text).slice(0, MAX_CONTENT) : '';
  const written = withTasks(withAttachments(withComments(htmlToText(content), notes.comments), files.attachments), split.tasks);
  // Na maioria dos arquivos gravados pela ferramenta o texto volta igual: não guarda de novo.
  f.parsed = { v: PARSED, meta, body, hasMeta, content, tasks: split.tasks, ...(files.attachments.length ? { attachments: files.attachments } : {}), ...(notes.comments.length ? { comments: notes.comments } : {}), written: written === body ? null : written, ...(extras ? { extras } : {}) };
  return f.parsed;
}

export function readVault({ files, dirs = [], control = null, prev = null, now = Date.now() }) {
  const byPath = new Map(files.map((f) => [nfc(f.path), f]));
  const allDirs = new Set(dirs.map(nfc));
  for (const f of byPath.keys()) {
    const parts = f.split('/');
    for (let i = 1; i < parts.length; i += 1) allDirs.add(parts.slice(0, i).join('/'));
  }
  const hasChildDir = new Set();
  for (const d of allDirs) { const [parent] = splitPath(d); if (parent) hasChildDir.add(parent); }
  const sortedDirs = [...allDirs].sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : 1));

  const usedIds = new Set();
  const takeId = (wanted, path, prefix) => {
    if (isValidId(wanted) && !usedIds.has(wanted)) { usedIds.add(wanted); return wanted; }
    let id = `${prefix}-${hash(nameKey(path))}`;
    while (usedIds.has(id)) id = `${prefix}-${hash(id)}`;
    usedIds.add(id);
    return id;
  };
  // Ids repetidos (arquivo copiado): fica com o id quem já estava naquele caminho.
  const claimFirst = new Map();
  if (prev && prev.pathById) for (const [id, p] of prev.pathById) claimFirst.set(nfc(p), id);
  const preferred = [...byPath.keys()].filter((p) => claimFirst.has(p));
  for (const p of preferred) {
    const id = claimFirst.get(p);
    const f = byPath.get(p);
    const { meta } = /\.md$/i.test(p) && !p.endsWith(FOLDER_MARKER) && !p.endsWith(NOTEBOOK_MARKER) ? parseNoteText(f) : parseFrontMatter(f.text);
    if (meta.id === id && isValidId(id)) usedIds.add(`__reservado__${id}`);
  }
  const reserved = (id, path) => usedIds.has(`__reservado__${id}`) && claimFirst.get(path) !== id;

  const folders = [];
  const notebooks = [];
  const dirInfo = new Map(); // caminho -> {kind:'folder'|'notebook', id, folderId}
  const pathById = new Map();
  for (const d of sortedDirs) {
    const [parent, base] = splitPath(d);
    const depth = d.split('/').length;
    const parentInfo = parent ? dirInfo.get(parent) : null;
    if (depth > 1 && (!parentInfo || parentInfo.kind === 'notebook')) {
      // Pastas dentro de cadernos: as notas ficam no caderno de cima.
      if (parentInfo) dirInfo.set(d, parentInfo);
      continue;
    }
    if (depth > 2) continue;
    const fMarker = byPath.get(`${d}/${FOLDER_MARKER}`);
    const nMarker = byPath.get(`${d}/${NOTEBOOK_MARKER}`);
    let kind;
    if (depth === 2) kind = 'notebook';
    else if (fMarker) kind = 'folder';
    else if (nMarker) kind = 'notebook';
    else kind = hasChildDir.has(d) ? 'folder' : 'notebook';
    const marker = kind === 'folder' ? fMarker : nMarker;
    const parsed = marker ? parseFrontMatter(marker.text) : { meta: {}, body: '', hasMeta: false };
    const meta = parsed.meta;
    let wanted = meta.id;
    if (reserved(wanted, marker ? nfc(marker.path) : d)) wanted = null;
    const id = takeId(wanted, d, kind === 'folder' ? 'p' : 'c');
    const name = cleanText(nameFits(base, meta.nome || '', 'Sem nome') && meta.nome ? meta.nome : base, MAX_NAME) || 'Sem nome';
    const palette = kind === 'folder' ? FOLDER_COLORS : NOTEBOOK_COLORS;
    const color = typeof meta.cor === 'string' && COLOR_RE.test(meta.cor) ? meta.cor : palette[0];
    const folderId = kind === 'notebook' && parentInfo && parentInfo.kind === 'folder' ? parentInfo.id : null;
    const created = isoOr(meta.criada, NO_DATE);
    let updated = isoOr(meta.atualizada, created);
    const item = { id, name, color, createdAt: created, updatedAt: updated };
    const found = marker ? { ...headExtras(marker.text, PLACE_KEYS, PLACE_ENUMS), ...bodyExtras(parsed.body, PLACE_TEXT) } : {};
    const other = attachExtras(item, found, meta, (x) => placeFile(kind, x));
    if (marker && (other || meta.verificacao !== placeCheck(kind, name, color, folderId))) { updated = isoAfter(updated, marker.mtime); item.updatedAt = updated; }
    if (kind === 'folder') folders.push(item); else notebooks.push({ ...item, folderId });
    dirInfo.set(d, { kind, id, folderId });
    pathById.set(id, d);
  }

  const notes = [];
  const markerNames = new Set([FOLDER_MARKER, NOTEBOOK_MARKER]);
  const notePaths = [...byPath.keys()].filter((p) => {
    const [, base] = splitPath(p);
    return /\.md$/i.test(base) && !markerNames.has(base);
  }).sort((a, b) => (claimFirst.has(b) ? 1 : 0) - (claimFirst.has(a) ? 1 : 0) || (a < b ? -1 : 1));
  for (const p of notePaths) {
    const f = byPath.get(p);
    const [dir, file] = splitPath(p);
    const base = file.replace(/\.md$/i, '');
    const info = dir ? dirInfo.get(dir) : null;
    const notebookId = info && info.kind === 'notebook' ? info.id : null;
    const folderId = info && info.kind === 'folder' ? info.id : null;
    const parsed = parseNoteText(f);
    const { meta, body, hasMeta } = parsed;
    let wanted = meta.id;
    if (reserved(wanted, p)) wanted = null;
    const id = takeId(wanted, p, 'md');
    const storedTitle = typeof meta.titulo === 'string' ? meta.titulo : null;
    const title = cleanText(storedTitle !== null && nameFits(base, storedTitle, 'Sem título') ? storedTitle : base, MAX_TITLE);
    const laneId = laneFrom(meta.status);
    const tags = cleanTags(meta.tags);
    const dueDate = cleanDue(meta.vence_em); // data inválida no arquivo é ignorada
    const prio = cleanPrio(meta.prioridade); // valor não reconhecido fica guardado em extras
    const pinned = cleanPinned(meta.fixada); // "fixada: 2" (posição na Home); inválida é ignorada
    const mtimeIso = new Date(Number(f.mtime) || now).toISOString();
    const created = isoOr(meta.criada, hasMeta ? NO_DATE : mtimeIso);
    let updated = isoOr(meta.atualizada, hasMeta ? created : mtimeIso);
    const { content, tasks } = parsed;
    // O que este arquivo diz agora (do jeito que a ferramenta gravaria).
    const writtenBody = parsed.written === null ? body : parsed.written;
    // A verificação só depende do texto e do lugar do arquivo: guardada junto (cache).
    const where = `${title}\u0001${notebookId || ''}\u0001${folderId || ''}\u0001${dueDate || ''}\u0001${pinned || ''}`;
    let edited = parsed.editedAt === where ? parsed.edited : undefined;
    if (edited === undefined) {
      edited = Boolean(hasMeta && meta.verificacao !== noteCheck(title, laneId, notebookId, folderId, tags, body, dueDate, pinned)
        && meta.verificacao !== noteCheck(title, laneId, notebookId, folderId, tags, writtenBody, dueDate, pinned));
      parsed.editedAt = where;
      parsed.edited = edited;
    }
    const item = {
      id, title, content, tags, tasks, dueDate, pinned, laneId, notebookId, folderId, createdAt: created, updatedAt: updated, completedAt: null, updatedBy: '', ...(prio ? { prio } : {}),
    };
    if (parsed.extras || meta.verificacao_extras) edited = attachExtras(item, parsed.extras, meta, noteFile) || edited;
    if (edited) updated = isoAfter(updated, f.mtime);
    const completedAt = laneId === 'done' ? isoOr(meta.concluida, updated) : null;
    notes.push({
      id, title, content, tags, tasks, dueDate, pinned, laneId: LANE_IDS.includes(laneId) ? laneId : DEFAULT_LANE,
      notebookId, folderId, createdAt: created, updatedAt: updated, completedAt,
      updatedBy: cleanText(typeof meta.alterada_por === 'string' ? meta.alterada_por : '', MAX_NAME),
      ...(parsed.attachments ? { attachments: parsed.attachments } : {}),
      ...(parsed.comments ? { comments: parsed.comments } : {}),
      ...(prio ? { prio } : {}),
      ...(item.extras ? { extras: item.extras } : {}),
    });
    pathById.set(id, p);
  }

  // Ordem das listas, Lixeira e marcas de exclusão.
  const { ctl, unknown } = splitControl(control, ['app', 'ordenadaEm', 'ordem', 'excluidas', 'lixeira'], { app: ['name', 'version', 'device'], ordenadaEm: ['folders', 'notebooks', 'notes'], ordem: ['pastas', 'cadernos', 'notas'] });
  const order = ctl.ordem && typeof ctl.ordem === 'object' ? ctl.ordem : {};
  const sortBy = (list, ids) => {
    if (!Array.isArray(ids) || !ids.length) return list;
    const pos = new Map(ids.map((id, i) => [id, i]));
    return list.map((x, i) => [x, pos.has(x.id) ? pos.get(x.id) : ids.length + i]).sort((a, b) => a[1] - b[1]).map(([x]) => x);
  };
  const deleted = Array.isArray(ctl.excluidas) ? [...ctl.excluidas] : [];
  const trash = Array.isArray(ctl.lixeira) ? ctl.lixeira : [];

  // Apagado por fora (no Finder ou no Explorer): vira marca de exclusão, para não voltar.
  const vanished = [];
  if (prev) {
    const nowIso = new Date(now).toISOString();
    const dead = new Set(deleted.map((t) => t && t.id));
    for (const [kind, set, list] of [['note', prev.noteIds, notes], ['notebook', prev.notebookIds, notebooks], ['folder', prev.folderIds, folders]]) {
      if (!set || !set.size) continue;
      const present = new Set(list.map((x) => x.id));
      const gone = [...set].filter((id) => !present.has(id) && !dead.has(id));
      // Muita coisa sumindo de uma vez (pasta ainda sincronizando?): não apaga nada.
      if (gone.length > 20 && gone.length > set.size * 0.5) continue;
      for (const id of gone) { vanished.push({ id, kind }); deleted.push({ id, kind, deletedAt: nowIso }); }
    }
  }

  let savedAt = 0;
  for (const f of files) savedAt = Math.max(savedAt, Number(f.mtime) || 0);
  const data = {
    format: 'notas-workflow',
    version: 1,
    app: ctl.app && typeof ctl.app === 'object' ? ctl.app : {},
    savedAt: savedAt ? new Date(savedAt).toISOString() : undefined,
    orderedAt: ctl.ordenadaEm && typeof ctl.ordenadaEm === 'object' ? ctl.ordenadaEm : {},
    folders: sortBy(folders, order.pastas),
    notebooks: sortBy(notebooks, order.cadernos),
    notes: sortBy(notes, order.notas),
    deleted,
    trash,
    unknown: areaUnknown(VAULT_DIR, unknown),
  };
  return { data, pathById, vanished };
}

// ---- arquivos a gravar --------------------------------------------------------------------------

/**
 * Onde cada coisa fica e o que vai em cada arquivo. snap: dados (store.snapshot()).
 * prevPathById: Map id -> caminho atual (para não renomear à toa).
 * Devolve {files: Map caminho -> texto, dirs: Set, pathById: Map}.
 */
export function buildLayout(snap, prevPathById = new Map()) {
  const files = new Map();
  const hashes = new Map();
  const dirs = new Set();
  const pathById = new Map();
  const taken = new Map(); // pasta -> Set de nomes (chave sem maiúsculas)
  const takenIn = (dir) => { let s = taken.get(dir); if (!s) { s = new Set(); taken.set(dir, s); } return s; };
  const reservedKeys = new Set([nameKey(CONTROL_FILE), nameKey(BACKUP_FILE), nameKey(FOLDER_MARKER), nameKey(NOTEBOOK_MARKER)]);

  /** items: [{id, name, dir, ext}] na mesma lista; reaproveita o nome atual quando ainda serve. */
  const place = (items, fallback) => {
    const out = new Map();
    const later = [];
    for (const it of items) {
      const prevPath = prevPathById.get(it.id);
      if (prevPath) {
        const [pdir, pfile] = splitPath(nfc(prevPath));
        const base = it.ext ? pfile.replace(/\.md$/i, '') : pfile;
        const key = nameKey(base + it.ext);
        if (pdir === it.dir && (!it.ext || /\.md$/i.test(pfile)) && nameFits(base, it.name, fallback)
          && !takenIn(it.dir).has(key) && !reservedKeys.has(key)) {
          takenIn(it.dir).add(key);
          out.set(it.id, it.dir ? `${it.dir}/${base}${it.ext}` : `${base}${it.ext}`);
          continue;
        }
      }
      later.push(it);
    }
    for (const it of later) {
      const want = safeName(it.name, fallback);
      let base = want;
      let n = 2;
      while (takenIn(it.dir).has(nameKey(base + it.ext)) || reservedKeys.has(nameKey(base + it.ext))) { base = `${want} (${n})`; n += 1; }
      takenIn(it.dir).add(nameKey(base + it.ext));
      out.set(it.id, it.dir ? `${it.dir}/${base}${it.ext}` : `${base}${it.ext}`);
    }
    return out;
  };

  // Pastas e cadernos fora de pastas dividem a raiz; cadernos de uma pasta ficam dentro dela.
  const folderIds = new Set(snap.folders.map((f) => f.id));
  const rootPlaces = [
    ...snap.folders.map((f) => ({ id: f.id, name: f.name, dir: '', ext: '' })),
    ...snap.notebooks.filter((nb) => !nb.folderId || !folderIds.has(nb.folderId)).map((nb) => ({ id: nb.id, name: nb.name, dir: '', ext: '' })),
  ];
  for (const [id, p] of place(rootPlaces, 'Sem nome')) pathById.set(id, p);
  const inner = new Map();
  for (const nb of snap.notebooks) {
    if (!nb.folderId || !folderIds.has(nb.folderId)) continue;
    const dir = pathById.get(nb.folderId);
    if (!inner.has(dir)) inner.set(dir, []);
    inner.get(dir).push({ id: nb.id, name: nb.name, dir, ext: '' });
  }
  for (const list of inner.values()) for (const [id, p] of place(list, 'Sem nome')) pathById.set(id, p);

  for (const f of snap.folders) {
    const d = pathById.get(f.id);
    dirs.add(d);
    files.set(`${d}/${FOLDER_MARKER}`, placeFile('folder', f));
  }
  for (const nb of snap.notebooks) {
    const d = pathById.get(nb.id);
    dirs.add(d);
    files.set(`${d}/${NOTEBOOK_MARKER}`, placeFile('notebook', nb));
  }

  const notesByDir = new Map();
  for (const n of snap.notes) {
    const dir = (n.notebookId && pathById.get(n.notebookId)) || (n.folderId && pathById.get(n.folderId)) || '';
    if (!notesByDir.has(dir)) notesByDir.set(dir, []);
    notesByDir.get(dir).push({ id: n.id, name: n.title, dir, ext: '.md', note: n });
  }
  const noteById = new Map(snap.notes.map((n) => [n.id, n]));
  for (const list of notesByDir.values()) {
    for (const [id, p] of place(list, 'Sem título')) {
      pathById.set(id, p);
      const note = noteById.get(id);
      if (note.attachments && note.attachments.length) {
        // Os links dos anexos saem da pasta notas: "../" para cada nível do arquivo, para abrirem em outros editores.
        const up = '../'.repeat(p.split('/').length);
        files.set(p, noteFile(note).replace(attachmentsText(note.attachments), () => attachmentsText(note.attachments, up)));
        continue;
      }
      files.set(p, noteFile(note));
      hashes.set(p, noteFileHash(note));
    }
  }

  const control = {
    formato: 'notas-workflow-md',
    versao: versionOf({ notes: snap.notes, trash: snap.trash }),
    app: snap.app || {},
    ordenadaEm: snap.orderedAt || {},
    ordem: { pastas: snap.folders.map((x) => x.id), cadernos: snap.notebooks.map((x) => x.id), notas: snap.notes.map((x) => x.id) },
    excluidas: snap.deleted || [],
    lixeira: snap.trash || [],
  };
  // Sem o nome do computador: senão o arquivo mudaria só por gravar em outra máquina.
  control.app = { name: control.app.name || 'notas-workflow-web', version: control.app.version || '' };
  files.set(CONTROL_FILE, `${JSON.stringify(joinControl(control, (snap.unknown || {})[VAULT_DIR]), null, 1)}\n`);
  for (const [p, text] of files) if (!hashes.has(p)) hashes.set(p, hash(text));
  return { files, hashes, dirs, pathById };
}

/** Ids que podem ter o arquivo apagado (estão na Lixeira, têm marca de exclusão ou mudaram de lugar). */
export function removableIds(snap) {
  const ids = new Set((snap.deleted || []).map((t) => t.id));
  for (const e of snap.trash || []) {
    if (e && e.item) ids.add(e.item.id);
    for (const c of (e && e.children) || []) if (c && c.id) ids.add(c.id);
  }
  for (const n of snap.notes) ids.add(n.id);
  for (const n of snap.notebooks) ids.add(n.id);
  for (const n of snap.folders) ids.add(n.id);
  return ids;
}
