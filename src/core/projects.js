// Notas Workflow Web - Projetos (sem DOM): ideias e projetos com status (os mesmos das notas),
// prioridade, esforço, impacto, release, sprint, squads e cadernos vinculados, mais um
// histórico de anotações com data. Ideia e projeto são a mesma coisa: nasce em Backlog.
// Releases e sprints são listas cadastradas na própria área Projetos.

import { settleExtras } from './unknown.js';
import { cleanType } from './annotation-types.js';
import {
  newId, nowIso, cleanText, isValidId, parseIso, isoOr, MAX_NAME, MAX_TITLE, MAX_CONTENT, LANES, LANE_IDS, DEFAULT_LANE, PEOPLE_HOOKS,
} from './model.js';
import { fold } from './search.js';
import { isDay, todayLocal, sortAnnotations } from './people.js';

export const LEVELS = ['high', 'medium', 'low'];
export const PRIORITY_NAMES = { high: 'Alta', medium: 'Média', low: 'Baixa' };
export const SIZE_NAMES = { high: 'Alto', medium: 'Médio', low: 'Baixo' };
export const PROJECT_FIELD_NAMES = { priority: 'Prioridade', effort: 'Esforço', impact: 'Impacto' };
// No .md: "alta", "media", "baixa" (prioridade) e "alto", "medio", "baixo" (esforço, impacto).
const TO_FILE = { priority: { high: 'alta', medium: 'media', low: 'baixa' }, size: { high: 'alto', medium: 'medio', low: 'baixo' } };
export const NO_SQUAD = '__sem-squad__';
export const MAX_SQUADS = 50;
const RANK = { high: 0, medium: 1, low: 2 };

export const levelName = (field, v) => (field === 'priority' ? PRIORITY_NAMES : SIZE_NAMES)[v] || '';

/** "alta"/"Alta"/"high" → "high"; o resto → null (o arquivo pode ter qualquer coisa). */
export function cleanLevel(v) {
  if (typeof v !== 'string') return null;
  const k = fold(v).trim();
  if (LEVELS.includes(k)) return k;
  for (const map of Object.values(TO_FILE)) for (const [id, word] of Object.entries(map)) if (k === word) return id;
  return null;
}
export const levelToFile = (field, v) => (field === 'priority' ? TO_FILE.priority : TO_FILE.size)[v] || '';

const field = (v) => cleanText(typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v), MAX_NAME);

/** Squads sem repetir (maiúsculas e acentos não contam), na ordem em que vieram. */
export function cleanSquads(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const name = field(raw);
    if (!name || seen.has(fold(name))) continue;
    seen.add(fold(name));
    out.push(name);
    if (out.length >= MAX_SQUADS) break;
  }
  return out;
}

export function makeProject({ title, description = '', laneId = DEFAULT_LANE, priority = 'medium', effort = 'medium', impact = 'medium', release = '', sprint = '', squads = [], notebookIds = [], now }) {
  const stamp = nowIso(now);
  const lane = LANE_IDS.includes(laneId) ? laneId : DEFAULT_LANE;
  return {
    id: newId(),
    title: cleanText(title, MAX_TITLE),
    description: typeof description === 'string' ? description.slice(0, MAX_CONTENT) : '',
    laneId: lane,
    priority: cleanLevel(priority) || 'medium',
    effort: cleanLevel(effort) || 'medium',
    impact: cleanLevel(impact) || 'medium',
    release: field(release),
    sprint: field(sprint),
    squads: cleanSquads(squads),
    notebookIds: [...new Set((notebookIds || []).filter(isValidId))],
    archivedAt: null,
    doneAt: lane === 'done' ? stamp : null,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export function sanitizeProject(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const title = cleanText(raw.title, MAX_TITLE);
  if (!title) return null;
  const created = isoOr(raw.createdAt, now);
  const lane = LANE_IDS.includes(raw.laneId) ? raw.laneId : DEFAULT_LANE;
  return {
    id: raw.id,
    title,
    description: typeof raw.description === 'string' ? raw.description.slice(0, MAX_CONTENT) : '',
    laneId: lane,
    priority: cleanLevel(raw.priority) || 'medium',
    effort: cleanLevel(raw.effort) || 'medium',
    impact: cleanLevel(raw.impact) || 'medium',
    release: field(raw.release),
    sprint: field(raw.sprint),
    squads: cleanSquads(raw.squads),
    notebookIds: Array.isArray(raw.notebookIds) ? [...new Set(raw.notebookIds.filter(isValidId))] : [],
    archivedAt: raw.archivedAt ? isoOr(raw.archivedAt, null) : null,
    doneAt: lane === 'done' && raw.doneAt ? isoOr(raw.doneAt, null) : null,
    createdAt: created,
    updatedAt: isoOr(raw.updatedAt, created),
  };
}

export function makeProjectNote({ projectId, date, content = '', type = '', now, device = '' }) {
  const stamp = nowIso(now);
  return {
    id: newId(),
    projectId,
    date: isDay(date) ? date : todayLocal(now),
    ...(cleanType(type) ? { type: cleanType(type) } : {}),
    content: typeof content === 'string' ? content.slice(0, MAX_CONTENT) : '',
    createdAt: stamp,
    updatedAt: stamp,
    updatedBy: cleanText(device, MAX_NAME),
  };
}

export function sanitizeProjectNote(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id) || !isValidId(raw.projectId)) return null;
  const created = isoOr(raw.createdAt, now);
  return {
    id: raw.id,
    projectId: raw.projectId,
    date: isDay(raw.date) ? raw.date : created.slice(0, 10),
    ...(cleanType(raw.type) ? { type: cleanType(raw.type) } : {}),
    content: typeof raw.content === 'string' ? raw.content.slice(0, MAX_CONTENT) : '',
    createdAt: created,
    updatedAt: isoOr(raw.updatedAt, created),
    updatedBy: cleanText(raw.updatedBy, MAX_NAME),
  };
}

/** Release ou sprint: só nome e datas. */
export function sanitizeMilestone(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const name = field(raw.name);
  if (!name) return null;
  return { id: raw.id, name, createdAt: isoOr(raw.createdAt, now), updatedAt: isoOr(raw.updatedAt, now) };
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const same = (a, b) => collator.compare(String(a).trim(), String(b).trim()) === 0;
export const SHOW_OPTIONS = { active: 'Ativos', done: 'Concluídos', archived: 'Arquivados', all: 'Todos' };

/**
 * Projetos com os filtros da tela, em ordem de prioridade (alta primeiro) e, na mesma
 * prioridade, por título. show: active (não arquivados e não concluídos) | done | archived | all.
 */
export function listProjects(projects, { show = 'active', lane = '', squad = '', priority = '', release = '', sprint = '', q = '' } = {}) {
  const text = fold(String(q || '')).trim();
  return projects
    .filter((p) => (show === 'all' ? true : show === 'archived' ? Boolean(p.archivedAt) : show === 'done' ? !p.archivedAt && p.laneId === 'done' : !p.archivedAt && p.laneId !== 'done'))
    .filter((p) => !lane || p.laneId === lane)
    .filter((p) => (!squad ? true : squad === NO_SQUAD ? !p.squads.length : p.squads.some((s) => same(s, squad))))
    .filter((p) => !priority || p.priority === priority)
    .filter((p) => (!release ? true : release === NO_SQUAD ? !p.release : same(p.release, release)))
    .filter((p) => (!sprint ? true : sprint === NO_SQUAD ? !p.sprint : same(p.sprint, sprint)))
    .filter((p) => !text || fold(p.title).includes(text))
    .sort((a, b) => RANK[a.priority] - RANK[b.priority] || collator.compare(a.title, b.title) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Quantos em cada status (para os cartões), na ordem das raias. */
export function laneCounts(list) {
  return LANES.map((l) => [l.id, l.name, list.filter((p) => p.laneId === l.id).length]);
}

/** Operações de Projetos, acrescentadas ao NotesStore (mesmos dados, mesmo salvamento). */
export function installProjects(Store, StoreError) {
  const P = Store.prototype;

  P.reindexProjects = function reindexProjects() {
    for (const k of ['projects', 'projectNotes', 'releases', 'sprints']) if (!Array.isArray(this.data[k])) this.data[k] = [];
    this.projectById = new Map(this.data.projects.map((p) => [p.id, p]));
    this.projectNoteById = new Map(this.data.projectNotes.map((a) => [a.id, a]));
  };

  for (const k of ['projects', 'projectNotes', 'releases', 'sprints']) {
    Object.defineProperty(P, k, { configurable: true, get() { return this.data[k] || []; } });
  }
  P.getProject = function getProject(id) { return (this.projectById && this.projectById.get(id)) || null; };
  P.getProjectNote = function getProjectNote(id) { return (this.projectNoteById && this.projectNoteById.get(id)) || null; };

  P.duplicateProject = function duplicateProject(title, exceptId = null) {
    const key = fold(String(title || '')).trim();
    return this.projects.some((p) => p.id !== exceptId && fold(p.title).trim() === key);
  };

  function put(store, next) {
    const i = store.data.projects.findIndex((p) => p.id === next.id);
    if (i === -1) store.data.projects.push(next); else store.data.projects[i] = next;
    store.projectById.set(next.id, next);
    store.emit({ type: 'projects-changed', ids: [next.id] });
    return next;
  }

  /** Release e sprint digitadas que não estão nas listas entram nelas (como as empresas). */
  function ensureMilestones(store, p) {
    if (p.release) store.ensureMilestone('releases', p.release);
    if (p.sprint) store.ensureMilestone('sprints', p.sprint);
  }

  P.createProject = function createProject(fields) {
    const title = cleanText(fields.title, MAX_TITLE);
    if (!title) throw new StoreError('Digite o título da ideia ou projeto');
    const duplicate = this.duplicateProject(title);
    const project = makeProject({ ...fields, title, now: this.clock() });
    project.notebookIds = project.notebookIds.filter((id) => this.getNotebook(id));
    put(this, project);
    ensureMilestones(this, project);
    this.pushUndo(`Projeto ${project.title} removido`, () => {
      this.data.projects = this.data.projects.filter((p) => p.id !== project.id);
      this.projectById.delete(project.id);
      this.data.deleted.push({ id: project.id, kind: 'project', deletedAt: this.now() });
      this.emit({ type: 'projects-changed', ids: [project.id] });
    });
    return { project, duplicate };
  };

  P.updateProject = function updateProject(id, fields) {
    const cur = this.getProject(id);
    if (!cur) throw new StoreError('Projeto não encontrado.');
    const next = { ...cur };
    if ('title' in fields) {
      const title = cleanText(fields.title, MAX_TITLE);
      if (!title) throw new StoreError('Digite o título da ideia ou projeto');
      next.title = title;
    }
    if ('description' in fields) next.description = String(fields.description || '').slice(0, MAX_CONTENT);
    for (const k of ['priority', 'effort', 'impact']) if (k in fields && cleanLevel(fields[k])) next[k] = cleanLevel(fields[k]);
    for (const k of ['release', 'sprint']) if (k in fields) next[k] = field(fields[k]);
    if ('squads' in fields) next.squads = cleanSquads(fields.squads);
    if ('laneId' in fields && LANE_IDS.includes(fields.laneId) && fields.laneId !== cur.laneId) {
      next.laneId = fields.laneId;
      next.doneAt = fields.laneId === 'done' ? this.now() : null;
    }
    const changed = Object.keys(next).some((k) => JSON.stringify(next[k]) !== JSON.stringify(cur[k]));
    if (!changed) return { project: cur, duplicate: false };
    next.updatedAt = this.now();
    Object.assign(next, { extras: settleExtras(cur, next).extras });
    if (!next.extras) delete next.extras;
    put(this, next);
    ensureMilestones(this, next);
    this.pushUndo(`Alteração desfeita: ${cur.title}`, () => put(this, { ...cur, updatedAt: this.now() }));
    return { project: next, duplicate: this.duplicateProject(next.title, id) };
  };

  P.setProjectLane = function setProjectLane(id, laneId) {
    return this.updateProject(id, { laneId }).project;
  };

  P.archiveProject = function archiveProject(id) {
    const cur = this.getProject(id);
    if (!cur) throw new StoreError('Projeto não encontrado.');
    const project = put(this, { ...cur, archivedAt: this.now(), updatedAt: this.now() });
    this.pushUndo(`Projeto ${cur.title} reativado`, () => this.reactivateProject(id));
    return project;
  };

  P.reactivateProject = function reactivateProject(id) {
    const cur = this.getProject(id);
    if (!cur) throw new StoreError('Projeto não encontrado.');
    return put(this, { ...cur, archivedAt: null, updatedAt: this.now() });
  };

  // ---- cadernos e squads ------------------------------------------------------------------

  P.projectNotebooks = function projectNotebooks(id) {
    const p = this.getProject(id);
    return p ? p.notebookIds.map((nb) => this.getNotebook(nb)).filter(Boolean) : [];
  };

  /** Deixa vinculados exatamente estes cadernos (os que não existem mais continuam guardados). */
  P.setProjectNotebooks = function setProjectNotebooks(id, notebookIds) {
    const p = this.getProject(id);
    if (!p) throw new StoreError('Projeto não encontrado.');
    const live = new Set(this.notebooks.map((nb) => nb.id));
    const keepGone = p.notebookIds.filter((x) => !live.has(x));
    const next = [...new Set([...notebookIds.filter((x) => live.has(x)), ...keepGone])];
    const before = p.notebookIds.filter((x) => live.has(x));
    const added = next.filter((x) => live.has(x) && !before.includes(x)).length;
    const removed = before.filter((x) => !next.includes(x)).length;
    if (added || removed) put(this, { ...p, notebookIds: next, updatedAt: this.now() });
    return { added, removed };
  };

  P.unlinkProjectNotebook = function unlinkProjectNotebook(id, notebookId) {
    const p = this.getProject(id);
    if (!p) throw new StoreError('Projeto não encontrado.');
    if (!p.notebookIds.includes(notebookId)) return false;
    put(this, { ...p, notebookIds: p.notebookIds.filter((x) => x !== notebookId), updatedAt: this.now() });
    const nb = this.getNotebook(notebookId);
    this.pushUndo(`Caderno ${nb ? nb.name : ''} vinculado de novo`, () => {
      const c = this.getProject(id);
      if (c && !c.notebookIds.includes(notebookId)) put(this, { ...c, notebookIds: [...c.notebookIds, notebookId], updatedAt: this.now() });
    });
    return true;
  };

  /** Notas dos cadernos vinculados, por status. */
  P.projectNotesByLane = function projectNotesByLane(id) {
    const ids = new Set(this.projectNotebooks(id).map((nb) => nb.id));
    const notes = this.notes.filter((n) => n.notebookId && ids.has(n.notebookId));
    return LANES.map((l) => [l, notes.filter((n) => n.laneId === l.id)]);
  };

  /** Projetos (não arquivados) de um squad, pelo nome. */
  P.projectsOfSquad = function projectsOfSquad(name) {
    return listProjects(this.projects, { show: 'all', squad: name }).filter((p) => !p.archivedAt);
  };

  /** Troca o nome de um squad nos projetos (squad renomeado em Pessoas > Squads). */
  P.renameSquadInProjects = function renameSquadInProjects(oldName, newName) {
    const moved = [];
    for (const p of [...this.projects]) {
      if (!p.squads.some((s) => same(s, oldName))) continue;
      const squads = cleanSquads(p.squads.map((s) => (same(s, oldName) ? newName : s)));
      put(this, { ...p, squads, updatedAt: this.now() });
      moved.push(p.id);
    }
    return moved;
  };

  /** Projetos que têm este caderno vinculado. */
  P.projectsOfNotebook = function projectsOfNotebook(notebookId) {
    return this.projects.filter((p) => !p.archivedAt && p.notebookIds.includes(notebookId));
  };

  // ---- releases e sprints -----------------------------------------------------------------

  const WHAT = { releases: { one: 'release', field: 'release', Name: 'Release', kind: 'release' }, sprints: { one: 'sprint', field: 'sprint', Name: 'Sprint', kind: 'sprint' } };

  P.milestoneByName = function milestoneByName(key, name, exceptId = null) {
    return this.data[key].find((x) => x.id !== exceptId && same(x.name, name)) || null;
  };

  P.ensureMilestone = function ensureMilestone(key, name) {
    const clean = field(name);
    if (!clean || this.milestoneByName(key, clean)) return null;
    const now = this.now();
    const item = { id: newId(), name: clean, createdAt: now, updatedAt: now };
    this.data[key].push(item);
    this.emit({ type: 'milestones-changed', kind: WHAT[key].kind, ids: [item.id] });
    return item;
  };

  P.createMilestone = function createMilestone(key, { name }) {
    const w = WHAT[key];
    const clean = field(name);
    if (!clean) throw new StoreError(`Digite o nome da ${w.one}`);
    const existing = this.milestoneByName(key, clean);
    if (existing) return { item: existing, existing: true };
    const item = this.ensureMilestone(key, clean);
    this.pushUndo(`${w.Name} ${item.name} removida`, () => this.deleteMilestone(key, item.id, { undo: false }));
    return { item, existing: false };
  };

  /** Renomeia e leva o nome novo para os projetos que usavam o antigo. */
  P.updateMilestone = function updateMilestone(key, id, { name }) {
    const w = WHAT[key];
    const cur = this.data[key].find((x) => x.id === id);
    if (!cur) throw new StoreError(`Esta ${w.one} foi excluída.`);
    const clean = field(name);
    if (!clean) throw new StoreError(`Digite o nome da ${w.one}`);
    const other = this.milestoneByName(key, clean, id);
    if (other) throw new StoreError(`Já existe a ${w.one} ${other.name}`);
    const item = { ...cur, name: clean, updatedAt: this.now() };
    this.data[key][this.data[key].indexOf(cur)] = item;
    const moved = [];
    if (clean !== cur.name) {
      for (const p of [...this.projects]) {
        if (p[w.field] && same(p[w.field], cur.name)) { put(this, { ...p, [w.field]: clean, updatedAt: this.now() }); moved.push(p.id); }
      }
    }
    this.emit({ type: 'milestones-changed', kind: w.kind, ids: [id] });
    return { item, projects: moved.length };
  };

  /** Exclui da lista; os projetos ficam com o texto (como uma empresa excluída nas pessoas). */
  P.deleteMilestone = function deleteMilestone(key, id, { undo = true } = {}) {
    const w = WHAT[key];
    const cur = this.data[key].find((x) => x.id === id);
    if (!cur) throw new StoreError(`Esta ${w.one} foi excluída.`);
    this.data[key] = this.data[key].filter((x) => x.id !== id);
    this.data.deleted.push({ id, kind: w.kind, deletedAt: this.now() });
    this.emit({ type: 'milestones-changed', kind: w.kind, ids: [id] });
    if (undo) {
      this.pushUndo(`${w.Name} ${cur.name} de volta`, () => {
        this.data.deleted = this.data.deleted.filter((t) => t.id !== id);
        this.data[key].push({ ...cur, updatedAt: this.now() });
        this.emit({ type: 'milestones-changed', kind: w.kind, ids: [id] });
      });
    }
    return cur;
  };

  /** Projetos com esta release (ou sprint), pelo nome. */
  P.projectsWith = function projectsWith(key, name) {
    const f = WHAT[key].field;
    return this.projects.filter((p) => !p.archivedAt && p[f] && same(p[f], name));
  };

  /** Sugestões: a lista cadastrada e, depois, valores usados em projetos que não estão nela. */
  P.milestoneNames = function milestoneNames(key) {
    const names = this.data[key].map((x) => x.name).sort((a, b) => collator.compare(a, b));
    const seen = new Set(names.map((n) => fold(n)));
    const extra = [...new Set(this.projects.map((p) => p[WHAT[key].field]).filter((v) => v && !seen.has(fold(v))))].sort((a, b) => collator.compare(a, b));
    return [...names, ...extra];
  };

  // ---- anotações do projeto ---------------------------------------------------------------

  P.projectNotesOf = function projectNotesOf(projectId, newestFirst = false) {
    return sortAnnotations(this.projectNotes.filter((a) => a.projectId === projectId), newestFirst);
  };

  P.createProjectNote = function createProjectNote(projectId, { date, content = '', type = '' } = {}) {
    if (!this.getProject(projectId)) throw new StoreError('Projeto não encontrado.');
    const a = makeProjectNote({ projectId, date, content, type, now: this.clock(), device: this.device });
    this.data.projectNotes.push(a);
    this.projectNoteById.set(a.id, a);
    this.emit({ type: 'project-notes-changed', ids: [a.id], projectId });
    return a;
  };

  P.updateProjectNote = function updateProjectNote(id, patch) {
    const cur = this.getProjectNote(id);
    if (!cur) throw new StoreError('Esta anotação foi excluída.');
    const next = { ...cur };
    if ('content' in patch) next.content = String(patch.content || '').slice(0, MAX_CONTENT);
    if ('date' in patch && isDay(patch.date)) next.date = patch.date;
    if ('type' in patch) next.type = cleanType(patch.type);
    if (next.content === cur.content && next.date === cur.date && (next.type || '') === (cur.type || '')) return cur;
    return this.putProjectNote(next);
  };

  P.putProjectNote = function putProjectNote(value, { quiet = false } = {}) {
    const cur = this.getProjectNote(value.id);
    const next = { ...value };
    if (!next.type) delete next.type;
    next.updatedAt = this.now();
    next.updatedBy = cleanText(this.device, MAX_NAME);
    this.data.projectNotes[this.data.projectNotes.indexOf(cur)] = next;
    this.projectNoteById.set(next.id, next);
    if (!quiet) this.emit({ type: 'project-notes-changed', ids: [next.id], projectId: next.projectId });
    return next;
  };

  P.deleteProjectNote = function deleteProjectNote(id) {
    const a = this.getProjectNote(id);
    if (!a) throw new StoreError('Esta anotação foi excluída.');
    this.data.projectNotes = this.data.projectNotes.filter((x) => x.id !== id);
    this.projectNoteById.delete(id);
    const deletedAt = this.now();
    this.data.trash.push({ kind: 'projectNote', item: a, children: [], deletedAt });
    this.data.deleted.push({ id, kind: 'projectNote', deletedAt });
    this.emit({ type: 'project-notes-changed', ids: [id], projectId: a.projectId });
    const p = this.getProject(a.projectId);
    this.pushUndo(`Anotação restaurada${p ? `: ${p.title}` : ''}`, () => this.restoreFromTrash(id));
    return a;
  };
}

PEOPLE_HOOKS.sanitizeProject = sanitizeProject;
PEOPLE_HOOKS.sanitizeProjectNote = sanitizeProjectNote;
PEOPLE_HOOKS.sanitizeMilestone = sanitizeMilestone;
