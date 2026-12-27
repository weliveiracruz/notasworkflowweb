// Notas Workflow Web - modelo de dados (sem DOM).
// Formato "notas-workflow" versão 1, o mesmo do complemento NotasWorkflowNVDA,
// com campos a mais que o complemento ignora (completedAt, updatedBy, deleted, trash).

import { cleanUnknown, dataVersions, hoist, keepExtras, splitControl, trashItem, DELETED_KINDS, TRASH_KINDS } from './unknown.js';

export const FORMAT = 'notas-workflow';
export const FORMAT_VERSION = 4;
/** O que um arquivo JSON tem além das listas. */
const SRC_KEYS = new Set(['app', 'savedAt', 'journal', 'unknown']);
export const APP_NAME = 'notas-workflow-web';
export const APP_VERSION = '2.0.0';

export const LANES = Object.freeze([
  { id: 'todo', name: 'Backlog', color: '#007AFF' },
  { id: 'inprogress', name: 'Em andamento', color: '#FF9500' },
  { id: 'blocked', name: 'Bloqueado', color: '#FF2D55' },
  { id: 'done', name: 'Concluído', color: '#34C759' },
]);
export const LANE_IDS = LANES.map((l) => l.id);
export const DEFAULT_LANE = 'todo';

export const NOTEBOOK_COLORS = ['#007AFF', '#34C759', '#FF9500', '#FF2D55', '#AF52DE', '#5856D6'];
export const FOLDER_COLORS = ['#FF9500', '#5856D6', '#34C759', '#FF2D55', '#007AFF', '#AF52DE'];

export const MAX_TITLE = 200;
export const MAX_NAME = 100;
export const MAX_TAG = 50;
export const MAX_TAGS = 30;
export const MAX_CONTENT = 1024 * 1024;
export const MAX_TASKS = 200; // tarefas por nota
export const MAX_TASK = 300; // caracteres por tarefa
export const MAX_ID = 64;
export const RECENT_COUNT = 10;

/** Ordens de apresentação das notas nas raias: a manual (Ctrl+Shift+Setas) e três automáticas. */
export const NOTE_SORTS = [
  { id: 'manual', name: 'Ordem manual' },
  { id: 'updated', name: 'Alteradas recentemente' },
  { id: 'newest', name: 'Mais novas primeiro' },
  { id: 'oldest', name: 'Mais antigas primeiro' },
  { id: 'due', name: 'Vencimento mais próximo' },
  { id: 'priority', name: 'Prioridade (mais alta primeiro)' },
];

/** Prioridade das notas, da mais baixa à mais alta. Sem prioridade: a nota não tem o campo prio. */
export const PRIORITIES = [
  { id: 'low', name: 'Baixa' },
  { id: 'medium', name: 'Média' },
  { id: 'high', name: 'Alta' },
  { id: 'urgent', name: 'Urgente' },
];
export const NO_PRIORITY = 'none';
export const NO_PRIORITY_NAME = 'Sem prioridade';
const PRIO_RANK = new Map(PRIORITIES.map((p, i) => [p.id, i + 1]));
export const prioRank = (note) => PRIO_RANK.get(note && note.prio) || 0;
export const prioName = (id) => (PRIORITIES.find((p) => p.id === id) || { name: NO_PRIORITY_NAME }).name;
const plainWord = (v) => String(v).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** 'high' a partir de 'high', 'Alta' ou 'alta'; null quando não reconhece. */
export function cleanPrio(v) {
  if (typeof v !== 'string' || !v.trim()) return null;
  const t = plainWord(v);
  const p = PRIORITIES.find((x) => x.id === t || plainWord(x.name) === t);
  return p ? p.id : null;
}
/** Valor de "prioridade:" que esta versão entende (inclusive "Sem prioridade", escrito à mão). */
export const prioKnown = (v) => cleanPrio(v) !== null || plainWord(v || '') === plainWord(NO_PRIORITY_NAME);

export function sortName(sort) {
  return (NOTE_SORTS.find((s) => s.id === sort) || NOTE_SORTS[0]).name;
}
export const DONE_WINDOW_DAYS = 15;
export const TRASH_DAYS = 30;
export const TOMBSTONE_DAYS = 90;
export const MAX_FILE_BYTES = 200 * 1024 * 1024;

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

export function laneName(laneId) {
  const lane = LANES.find((l) => l.id === laneId);
  return lane ? lane.name : LANES[0].name;
}

export function newId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function isValidId(value) {
  return typeof value === 'string' && ID_RE.test(value);
}

export function nowIso(now) {
  return (now instanceof Date ? now : new Date(now === undefined ? Date.now() : now)).toISOString();
}

export function parseIso(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

const CANON_RE = /^\d{4}-[01]\d-[0-3]\dT[0-2]\d:[0-5]\d:[0-5]\d\.\d{3}Z$/;

export function isoOr(value, fallback) {
  // Já no formato do toISOString(): usa como está (rápido com 100 mil notas).
  if (typeof value === 'string' && CANON_RE.test(value)) return value;
  const t = parseIso(value);
  return t === null ? fallback : new Date(t).toISOString();
}

export function cleanText(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(CONTROL_RE, '').replace(/[\r\n\t]/g, ' ').trim().slice(0, limit);
}

export function cleanTags(tags) {
  if (typeof tags === 'string') tags = tags.split(',');
  if (!Array.isArray(tags)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of tags) {
    const tag = cleanText(raw, MAX_TAG);
    const key = tag.toLocaleLowerCase('pt-BR');
    if (tag && !seen.has(key)) {
      seen.add(key);
      out.push(tag);
    }
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

// ---- notas fixadas na Home ---------------------------------------------------------------------

export const MAX_PINNED = 10;

/** Posição da nota fixada (inteiro de 1 em diante) ou null quando não está fixada. */
export function cleanPinned(v) {
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return Number.isInteger(n) && n >= 1 && n <= 999999 ? n : null;
}

/** Notas fixadas, na ordem de posição (empate: ordem da lista). */
export function pinnedNotes(notes) {
  return notes.map((n, i) => [n, i]).filter(([n]) => n.pinned).sort((a, b) => a[0].pinned - b[0].pinned || a[1] - b[1]).map(([n]) => n);
}

// ---- vencimento (só a data, sem hora: não sofre com fuso nem horário de verão) ----------------

const DUE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const DUE_SOON_DAYS = 7;

/** "AAAA-MM-DD" válido, ou null. */
export function cleanDue(v) {
  if (typeof v !== 'string') return null;
  const m = DUE_RE.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || y < 1900 || y > 2999) return null;
  return v.trim();
}

/** Data de hoje no computador, "AAAA-MM-DD". */
export function todayKey(now = Date.now()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Dias de a até b (datas "AAAA-MM-DD"), contados em UTC: horário de verão não muda a conta. */
export function daysBetween(a, b) {
  const t = (k) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/** "22/12/2026". */
export function dueLabel(due) {
  const [y, m, d] = due.split('-');
  return `${d}/${m}/${y}`;
}

/** Situação do vencimento: null (sem data ou nota concluída) ou { kind, days }.
 *  kind: overdue (atrasada), today, tomorrow, week (até 7 dias) ou later. */
export function dueState(note, today = todayKey()) {
  if (!note || !note.dueDate || note.laneId === 'done') return null;
  const days = daysBetween(today, note.dueDate);
  if (days < 0) return { kind: 'overdue', days: -days };
  if (days === 0) return { kind: 'today', days: 0 };
  if (days === 1) return { kind: 'tomorrow', days: 1 };
  if (days <= DUE_SOON_DAYS) return { kind: 'week', days };
  return { kind: 'later', days };
}

/** Atrasada ou vencendo nos próximos 7 dias (concluídas ficam de fora). */
export function isDueSoon(note, today = todayKey()) {
  const s = dueState(note, today);
  return Boolean(s && s.kind !== 'later');
}

/** A partir de quantos dias o vencimento fica verde; de hoje até a véspera disso, amarelo. */
export const DUE_OK_DAYS = 6;
/** Cor do vencimento: 'late' (vermelho), 'soon' (amarelo) ou 'ok' (verde); null sem data ou concluída. */
export function dueLevel(note, today = todayKey()) {
  const s = dueState(note, today);
  if (!s) return null;
  if (s.kind === 'overdue') return 'late';
  return s.days >= DUE_OK_DAYS ? 'ok' : 'soon';
}
/** Situação do vencimento sem a data: "Vence em 10 dias"; "" sem data ou concluída. */
export function dueStatus(note, today = todayKey()) {
  const s = dueState(note, today);
  if (!s) return '';
  if (s.kind === 'overdue') return `Atrasada há ${s.days} ${s.days === 1 ? 'dia' : 'dias'}`;
  if (s.kind === 'today') return 'Vence hoje';
  return s.kind === 'tomorrow' ? 'Vence amanhã' : `Vence em ${s.days} dias`;
}

/** Texto do vencimento, sempre escrito (nunca só cor). "" sem data. */
export function dueText(note, today = todayKey()) {
  if (!note || !note.dueDate) return '';
  const date = dueLabel(note.dueDate);
  const s = dueState(note, today);
  if (!s) return `Vencimento: ${date}`;
  if (s.kind === 'overdue') return `Atrasada há ${s.days} ${s.days === 1 ? 'dia' : 'dias'} (venceu em ${date})`;
  if (s.kind === 'today') return `Vence hoje (${date})`;
  if (s.kind === 'tomorrow') return `Vence amanhã (${date})`;
  if (s.kind === 'week') return `Vence em ${s.days} dias (${date})`;
  return `Vence em ${date}`;
}

/** Tarefas da nota: [{ text, done }], sem vazias, com os limites. */
export function cleanTasks(tasks) {
  if (!Array.isArray(tasks)) return [];
  const out = [];
  for (const t of tasks) {
    if (!t || typeof t !== 'object') continue;
    const text = cleanText(t.text, MAX_TASK);
    if (!text) continue;
    out.push({ text, done: t.done === true });
    if (out.length >= MAX_TASKS) break;
  }
  return out;
}

export function taskProgress(note) {
  const tasks = (note && note.tasks) || [];
  return { done: tasks.filter((t) => t.done).length, total: tasks.length };
}

export function openTasks(note) {
  return ((note && note.tasks) || []).filter((t) => !t.done);
}

/** "2 de 5 tarefas" (ou "" sem tarefas). */
export function taskProgressText(note) {
  const { done, total } = taskProgress(note);
  if (!total) return '';
  return `${done} de ${total} ${total === 1 ? 'tarefa' : 'tarefas'}`;
}

const TASK_LINE = /^[-*] \[( |x|X)\] (.*)$/;

/** Separa a seção final "## Tarefas" (só linhas "- [ ]" e "- [x]") do resto do texto.
 *  Um "## Tarefas" no meio do texto, ou com outras linhas, continua sendo texto. */
export function splitTasks(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  let h = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (/^##\s+Tarefas\s*$/.test(lines[i])) { h = i; break; }
  }
  if (h === -1) return { text: src, tasks: [] };
  const tasks = [];
  for (const line of lines.slice(h + 1)) {
    if (!line.trim()) continue;
    const m = TASK_LINE.exec(line.trim());
    if (!m) return { text: src, tasks: [] };
    tasks.push({ text: m[2], done: m[1] !== ' ' });
  }
  if (!tasks.length) return { text: src, tasks: [] };
  return { text: lines.slice(0, h).join('\n').replace(/\n+$/, ''), tasks: cleanTasks(tasks) };
}

const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Conteúdo da nota com as tarefas no fim (☐ aberta, ☑ concluída): busca e exportação. */
export function contentWithTasks(note) {
  const content = (note && note.content) || '';
  const tasks = (note && note.tasks) || [];
  if (!tasks.length) return content;
  return `${content}<h2>Tarefas</h2><ul>${tasks.map((t) => `<li>${t.done ? '☑' : '☐'} ${escHtml(t.text)}</li>`).join('')}</ul>`;
}

/** Texto da seção de tarefas no .md. */
export function tasksText(tasks) {
  if (!tasks || !tasks.length) return '';
  return ['## Tarefas', ...tasks.map((t) => `- [${t.done ? 'x' : ' '}] ${t.text}`)].join('\n');
}

export function laneIndex(laneId) {
  const i = LANE_IDS.indexOf(laneId);
  return i === -1 ? 0 : i;
}

export function neighbourLane(laneId, step) {
  const i = laneIndex(laneId) + step;
  return i >= 0 && i < LANE_IDS.length ? LANE_IDS[i] : null;
}

export function makeNote({ title, laneId = DEFAULT_LANE, notebookId = null, folderId = null, content = '', tasks = [], now, device = '' } = {}) {
  const stamp = nowIso(now);
  const lane = LANE_IDS.includes(laneId) ? laneId : DEFAULT_LANE;
  return {
    id: newId(),
    title: cleanText(title, MAX_TITLE),
    content: typeof content === 'string' ? content.slice(0, MAX_CONTENT) : '',
    tags: [],
    tasks: cleanTasks(tasks),
    dueDate: null,
    pinned: null,
    laneId: lane,
    notebookId: notebookId || null,
    folderId: notebookId ? null : folderId || null,
    createdAt: stamp,
    updatedAt: stamp,
    completedAt: lane === 'done' ? stamp : null,
    updatedBy: cleanText(device, MAX_NAME),
  };
}

export function makeFolder({ name, color, now }) {
  const stamp = nowIso(now);
  return { id: newId(), name: cleanText(name, MAX_NAME), color: color || FOLDER_COLORS[0], createdAt: stamp, updatedAt: stamp };
}

export function makeNotebook({ name, folderId = null, color, now }) {
  const stamp = nowIso(now);
  return { id: newId(), name: cleanText(name, MAX_NAME), color: color || NOTEBOOK_COLORS[0], folderId: folderId || null, createdAt: stamp, updatedAt: stamp };
}

/** Funções de Pessoas (people.js) registradas aqui, para o modelo não depender delas. */
export const PEOPLE_HOOKS = {};

/** Mudanças que não aparecem na Home nem em Notas (não vale redesenhar as raias por elas). */
export const OTHER_AREAS = new Set(['templates-changed', 'annotation-types-changed', 'expectations-changed', 'candidates-changed']);

export function emptyData() {
  return { format: FORMAT, version: 1, folders: [], notebooks: [], notes: [], people: [], annotations: [], squads: [], roles: [], cargos: [], levels: [], companies: [], projects: [], projectNotes: [], annotationTypes: [], projectNoteTypes: [], expectations: [], candidates: [], candidateProfiles: [], releases: [], sprints: [], templates: [], deleted: [], trash: [], orderedAt: {} };
}

function sanitizeFolder(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const name = cleanText(raw.name, MAX_NAME);
  if (!name) return null;
  const created = isoOr(raw.createdAt, now);
  return {
    id: raw.id,
    name,
    color: typeof raw.color === 'string' && COLOR_RE.test(raw.color) ? raw.color : FOLDER_COLORS[0],
    createdAt: created,
    updatedAt: isoOr(raw.updatedAt, created),
  };
}

function sanitizeNotebook(raw, now, folderIds) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const name = cleanText(raw.name, MAX_NAME);
  if (!name) return null;
  const created = isoOr(raw.createdAt, now);
  return {
    id: raw.id,
    name,
    color: typeof raw.color === 'string' && COLOR_RE.test(raw.color) ? raw.color : NOTEBOOK_COLORS[0],
    folderId: folderIds.has(raw.folderId) ? raw.folderId : null,
    createdAt: created,
    updatedAt: isoOr(raw.updatedAt, created),
  };
}

export function sanitizeNote(raw, now, notebookIds, folderIds) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  let content = raw.content;
  if (typeof content !== 'string' || content.length > MAX_CONTENT) content = '';
  const lane = LANE_IDS.includes(raw.laneId) ? raw.laneId : DEFAULT_LANE;
  const created = isoOr(raw.createdAt, now);
  const updated = isoOr(raw.updatedAt, created);
  const notebookId = notebookIds.has(raw.notebookId) ? raw.notebookId : null;
  const folderId = !notebookId && folderIds.has(raw.folderId) ? raw.folderId : null;
  let completedAt = null;
  if (lane === 'done') completedAt = isoOr(raw.completedAt, updated);
  return {
    id: raw.id,
    title: cleanText(raw.title, MAX_TITLE),
    content,
    tags: cleanTags(raw.tags),
    tasks: cleanTasks(raw.tasks),
    dueDate: cleanDue(raw.dueDate),
    pinned: cleanPinned(raw.pinned),
    laneId: lane,
    notebookId,
    folderId,
    createdAt: created,
    updatedAt: updated,
    completedAt,
    updatedBy: cleanText(raw.updatedBy, MAX_NAME),
    ...(PEOPLE_HOOKS.attachments && Array.isArray(raw.attachments) && PEOPLE_HOOKS.attachments(raw.attachments).length ? { attachments: PEOPLE_HOOKS.attachments(raw.attachments) } : {}),
    ...(cleanPrio(raw.prio) ? { prio: cleanPrio(raw.prio) } : {}),
    ...(PEOPLE_HOOKS.comments && Array.isArray(raw.comments) && PEOPLE_HOOKS.comments(raw.comments).length ? { comments: PEOPLE_HOOKS.comments(raw.comments) } : {}),
  };
}

function sanitizeTombstone(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const kind = DELETED_KINDS.includes(raw.kind) ? raw.kind : 'note';
  return { id: raw.id, kind, deletedAt: isoOr(raw.deletedAt, now) };
}

/** Dados válidos a partir de qualquer coisa lida (arquivo, importação). Aceita o formato
 * completo, o do web original e só uma lista de notas. */
export function sanitizeData(raw, now = nowIso()) {
  let src = raw;
  if (Array.isArray(raw)) src = { notes: raw };
  if (!src || typeof src !== 'object') throw new Error('invalid');
  const hasAny = Array.isArray(src.notes) || Array.isArray(src.notebooks) || Array.isArray(src.folders) || Array.isArray(src.people);
  if (!hasAny) throw new Error('invalid');
  const out = emptyData();
  // Dados de uma versão mais nova: o que esta não conhece fica guardado (unknown.js).
  const unknown = cleanUnknown(src.unknown);
  if (unknown) out.unknown = unknown;
  if (src.format === FORMAT) out.version = dataVersions({ version: src.version, unknown }).version;
  const newer = out.version > FORMAT_VERSION;
  const keep = (list, fn) => (raw, ...rest) => { const r = hoist(list, raw); return keepExtras(list, r, fn(r, ...rest), newer); };
  if (newer) {
    const more = Object.fromEntries(Object.entries(src).filter(([k]) => !(k in out) && !SRC_KEYS.has(k)));
    if (Object.keys(more).length) out.unknown = { ...out.unknown, dados: { keys: { ...(((out.unknown || {}).dados || {}).keys), ...more } } };
  }
  const jsonKeys = out.unknown && out.unknown.dados && out.unknown.dados.keys;
  if (jsonKeys && !newer) src = { ...jsonKeys, ...src };
  const seen = new Set();
  for (const f of Array.isArray(src.folders) ? src.folders : []) {
    const v = keep('folders', sanitizeFolder)(f, now);
    if (v && !seen.has(v.id)) { seen.add(v.id); out.folders.push(v); }
  }
  const folderIds = new Set(out.folders.map((f) => f.id));
  for (const nb of Array.isArray(src.notebooks) ? src.notebooks : []) {
    const v = keep('notebooks', sanitizeNotebook)(nb, now, folderIds);
    if (v && !seen.has(v.id)) { seen.add(v.id); out.notebooks.push(v); }
  }
  const notebookIds = new Set(out.notebooks.map((n) => n.id));
  const keepNote = keep('notes', sanitizeNote);
  for (const n of Array.isArray(src.notes) ? src.notes : []) {
    const v = keepNote(n, now, notebookIds, folderIds);
    if (v && !seen.has(v.id)) { seen.add(v.id); out.notes.push(v); }
  }
  // Pessoas e anotações (área Pessoas).
  for (const raw of Array.isArray(src.people) ? src.people : []) {
    const v = PEOPLE_HOOKS.sanitizePerson ? keep('people', PEOPLE_HOOKS.sanitizePerson)(raw, now) : null;
    if (v && !seen.has(v.id)) { seen.add(v.id); out.people.push(v); }
  }
  for (const raw of Array.isArray(src.annotations) ? src.annotations : []) {
    const v = PEOPLE_HOOKS.sanitizeAnnotation ? keep('annotations', PEOPLE_HOOKS.sanitizeAnnotation)(raw, now) : null;
    if (v && !seen.has(v.id)) { seen.add(v.id); out.annotations.push(v); }
  }
  // Cadastros de Pessoas: squads, papéis, cargos e níveis (catalogs.js).
  for (const key of ['squads', 'roles', 'cargos', 'levels', 'companies']) {
    const fn = PEOPLE_HOOKS.catalogs && PEOPLE_HOOKS.catalogs[key];
    for (const raw of Array.isArray(src[key]) && fn ? src[key] : []) {
      const v = keep(key, fn)(raw, now);
      if (v && !seen.has(v.id)) { seen.add(v.id); out[key].push(v); }
    }
  }
  // Projetos, anotações de projeto, releases e sprints (projects.js); modelos de nota (templates.js).
  for (const [key, fn] of [['projects', 'sanitizeProject'], ['projectNotes', 'sanitizeProjectNote'], ['releases', 'sanitizeMilestone'], ['sprints', 'sanitizeMilestone'], ['templates', 'sanitizeTemplate'], ['annotationTypes', 'sanitizeType'], ['projectNoteTypes', 'sanitizeType'], ['expectations', 'sanitizeExpectation'], ['candidates', 'sanitizeCandidate'], ['candidateProfiles', 'sanitizeProfile']]) {
    if (!out[key]) out[key] = [];
    for (const raw of Array.isArray(src[key]) && PEOPLE_HOOKS[fn] ? src[key] : []) {
      const v = keep(key, PEOPLE_HOOKS[fn])(raw, now);
      if (v && !seen.has(v.id)) { seen.add(v.id); out[key].push(v); }
    }
  }
  // Marcas e itens da Lixeira de um tipo que só a versão mais nova conhece: guardados como estão.
  const lists = { excluidas: src.deleted, lixeira: src.trash };
  const { ctl, unknown: odd } = newer ? splitControl(lists, ['excluidas', 'lixeira']) : { ctl: lists, unknown: null };
  if (odd) out.unknown = { ...out.unknown, dados: { ...((out.unknown || {}).dados), ...odd } };
  for (const t of Array.isArray(ctl.excluidas) ? ctl.excluidas : []) {
    const v = sanitizeTombstone(t, now);
    if (v) out.deleted.push(v);
  }
  out.orderedAt = {};
  if (src.orderedAt && typeof src.orderedAt === 'object') {
    for (const k of ['folders', 'notebooks', 'notes']) {
      if (parseIso(src.orderedAt[k]) !== null) out.orderedAt[k] = src.orderedAt[k];
    }
  }
  for (const entry of Array.isArray(ctl.lixeira) ? ctl.lixeira : []) {
    if (!entry || typeof entry !== 'object' || !entry.item || !isValidId(entry.item.id)) continue;
    const kind = TRASH_KINDS.includes(entry.kind) ? entry.kind : 'note';
    const child = (x) => (x && typeof x === 'object' ? trashItem('laneId' in x ? 'note' : 'folderId' in x ? 'notebook' : 'folder', x) : x);
    const children = Array.isArray(entry.children) ? entry.children : [];
    out.trash.push({
      ...(newer ? entry : {}),
      kind,
      item: newer ? trashItem(kind, entry.item) : entry.item,
      children: newer ? children.map(child) : children,
      deletedAt: isoOr(entry.deletedAt, now),
    });
  }
  return out;
}

export function updatedKey(note) {
  return parseIso(note.updatedAt) || 0;
}

/** Notas mostradas por um filtro: {kind: all|loose|recent|pinned|notebook|folder, id} ou
 *  {kind: 'notebooks', ids: [...]} para vários cadernos de uma vez. */
export function filterNotes(notes, notebooks, filter) {
  // Prioridade junta com o lugar: "Caderno X, prioridade Alta".
  if (filter && filter.prio) {
    const list = filterNotes(notes, notebooks, { ...filter, prio: undefined });
    return list.filter((n) => (filter.prio === NO_PRIORITY ? !n.prio : n.prio === filter.prio));
  }
  const kind = filter ? filter.kind : 'all';
  const id = filter ? filter.id : null;
  if (kind === 'loose') return notes.filter((n) => !n.notebookId && !n.folderId);
  if (kind === 'pinned') return pinnedNotes(notes);
  if (kind === 'recent') {
    return [...notes].sort((a, b) => updatedKey(b) - updatedKey(a)).slice(0, RECENT_COUNT);
  }
  if (kind === 'notebook') return notes.filter((n) => n.notebookId === id);
  if (kind === 'notebooks') {
    const ids = new Set(filter.ids || []);
    return notes.filter((n) => n.notebookId && ids.has(n.notebookId));
  }
  if (kind === 'folder') {
    const inFolder = new Set(notebooks.filter((nb) => nb.folderId === id).map((nb) => nb.id));
    return notes.filter((n) => n.folderId === id || inFolder.has(n.notebookId));
  }
  return notes; // só leitura: sem copiar 100 mil notas a cada desenho
}

/** Notas numa ordem automática (cópia); na ordem manual, a própria lista. Empate: ordem manual. */
export function sortNotes(notes, sort) {
  if (!sort || sort === 'manual' || !NOTE_SORTS.some((s) => s.id === sort)) return notes;
  if (sort === 'due') {
    // Vencimento mais próximo primeiro; sem data no fim; empate na ordem manual.
    const k = (n) => (n.dueDate ? n.dueDate : '9999-99-99');
    return notes.map((n, i) => [n, k(n), i]).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[2] - b[2])).map(([n]) => n);
  }
  if (sort === 'priority') return notes.map((n, i) => [n, prioRank(n), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(([n]) => n);
  const key = sort === 'updated' ? (n) => parseIso(n.updatedAt) || 0 : (n) => parseIso(n.createdAt) || 0;
  const dir = sort === 'oldest' ? 1 : -1;
  return notes.map((n, i) => [n, key(n), i]).sort((a, b) => (a[1] - b[1]) * dir || a[2] - b[2]).map(([n]) => n);
}

export function byLane(notes) {
  const out = {};
  for (const id of LANE_IDS) out[id] = [];
  for (const n of notes) (out[n.laneId] || out[DEFAULT_LANE]).push(n);
  return out;
}

/** Concluídas na janela (padrão 15 dias), da mais recente para a mais antiga. */
const doneAt = new WeakMap();

function doneStamp(n) {
  let t = doneAt.get(n);
  if (t === undefined) { t = parseIso(n.completedAt) || parseIso(n.updatedAt) || 0; doneAt.set(n, t); }
  return t;
}

export function recentlyDone(notes, now = Date.now(), days = DONE_WINDOW_DAYS) {
  const limit = now - days * 86400000;
  const out = [];
  for (const n of notes) if (n.laneId === 'done') { const t = doneStamp(n); if (t >= limit) out.push([n, t]); }
  return out.sort((a, b) => b[1] - a[1]).map(([n]) => n);
}
