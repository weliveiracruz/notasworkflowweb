// Notas Workflow Web - operações sobre notas, cadernos e pastas (sem DOM).
// Mesmas regras do store.py do NotasWorkflowNVDA 1.13.0, com Lixeira e marcas de exclusão.

import {
  emptyData, makeNote, makeFolder, makeNotebook, nowIso, cleanText, LANE_IDS, MAX_TITLE, MAX_NAME,
  MAX_CONTENT, NOTEBOOK_COLORS, FOLDER_COLORS, neighbourLane, laneName, filterNotes, TRASH_DAYS, parseIso, APP_VERSION, cleanTasks, MAX_TASK, MAX_TASKS, cleanDue, cleanPinned, pinnedNotes, MAX_PINNED, cleanPrio, prioName,
} from './model.js';
import { settleExtras, versionOf } from './unknown.js';
import { installPeople } from './people.js';
import { installProjects } from './projects.js';
import { installTemplates } from './templates.js';
import { installAttachments, cleanAttachments } from './attachments.js';
import { installComments, cleanComments } from './comments.js';
import { installCandidates } from './candidates.js';
import { installExpectations } from './expectations.js';
import { installAgenda } from './agenda.js';
import { installAnnotationTypes } from './annotation-types.js';
import { installCatalogs, CATALOG_KEYS } from './catalogs.js';

export class StoreError extends Error {}

/** Os métodos que mudam os dados (para o modo só leitura). */
const CHANGES = /^(?:(?:create|update|shift|add|toggle|rename|delete|move|complete|unpin|set|reorder|remove|restore|empty|link|unlink|archive|reactivate|save|close|copy)[A-Z]\w*|pin|unpin|undo)$/;

export class NotesStore {
  constructor(data = emptyData(), { device = '', clock = () => Date.now() } = {}) {
    this.device = device;
    this.clock = clock;
    this.listeners = new Set();
    this.undoStack = [];
    this.load(data);
  }

  load(data) {
    this.data = data;
    if (!this.data.orderedAt) this.data.orderedAt = {};
    if (!this.data.deleted) this.data.deleted = [];
    if (!this.data.trash) this.data.trash = [];
    if (!this.data.people) this.data.people = [];
    if (!this.data.annotations) this.data.annotations = [];
    for (const k of CATALOG_KEYS) if (!this.data[k]) this.data[k] = [];
    for (const k of ['projects', 'projectNotes', 'releases', 'sprints', 'templates', 'annotationTypes', 'projectNoteTypes', 'expectations', 'candidates', 'candidateProfiles']) if (!this.data[k]) this.data[k] = [];
    this.reindex();
    this.version = (this.version || 0) + 1;
  }

  reindex() {
    this.noteById = new Map(this.data.notes.map((n) => [n.id, n]));
    this.notebookById = new Map(this.data.notebooks.map((n) => [n.id, n]));
    this.folderById = new Map(this.data.folders.map((f) => [f.id, f]));
    this.reindexPeople();
    this.reindexProjects();
  }

  now() {
    return nowIso(this.clock());
  }

  /**
   * Só leitura: a pasta é de uma versão mais nova, num formato que esta não sabe gravar. As ações que
   * mudam alguma coisa avisam (onTry) e param; a nota aberta devolve o que já estava.
   */
  lock(message, onTry = () => {}) {
    if (this.locked) return;
    this.locked = message;
    const P = NotesStore.prototype;
    for (const name of Object.getOwnPropertyNames(P)) {
      if (!CHANGES.test(name) || typeof Object.getOwnPropertyDescriptor(P, name).value !== 'function') continue;
      this[name] = (id) => { onTry(message); if (name === 'updateNote') return this.getNote(id); throw new StoreError(message); };
    }
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(change) {
    this.version += 1;
    for (const fn of this.listeners) fn(change);
  }

  // ---- leitura --------------------------------------------------------------------------

  get notes() { return this.data.notes; }
  get notebooks() { return this.data.notebooks; }
  get folders() { return this.data.folders; }

  getNote(id) { return this.noteById.get(id) || null; }
  getNotebook(id) { return this.notebookById.get(id) || null; }
  getFolder(id) { return this.folderById.get(id) || null; }

  notebooksIn(folderId) {
    return this.data.notebooks.filter((nb) => (nb.folderId || null) === (folderId || null));
  }

  filtered(filter) {
    return filterNotes(this.data.notes, this.data.notebooks, filter);
  }

  /** "caderno Trabalho (pasta Projetos)", "pasta Projetos" ou "" para nota solta. */
  placeOf(note) {
    if (note.notebookId) {
      const nb = this.getNotebook(note.notebookId);
      if (!nb) return '';
      const f = nb.folderId ? this.getFolder(nb.folderId) : null;
      return f ? `caderno ${nb.name} (pasta ${f.name})` : `caderno ${nb.name}`;
    }
    if (note.folderId) {
      const f = this.getFolder(note.folderId);
      return f ? `pasta ${f.name}` : '';
    }
    return '';
  }

  placeLabel(place) {
    if (place.notebookId) {
      const nb = this.getNotebook(place.notebookId);
      if (!nb) return 'Nota solta';
      const f = nb.folderId ? this.getFolder(nb.folderId) : null;
      return f ? `Caderno ${nb.name} (pasta ${f.name})` : `Caderno ${nb.name}`;
    }
    if (place.folderId) {
      const f = this.getFolder(place.folderId);
      return f ? `Pasta ${f.name}` : 'Nota solta';
    }
    return 'Nota solta';
  }

  folderContents(folderId) {
    const nbs = this.notebooksIn(folderId);
    const nbIds = new Set(nbs.map((n) => n.id));
    const notes = this.data.notes.filter((n) => n.folderId === folderId || nbIds.has(n.notebookId));
    return { notebooks: nbs.length, notes: notes.length };
  }

  notebookContents(notebookId) {
    return { notes: this.data.notes.filter((n) => n.notebookId === notebookId).length };
  }

  laneCounts(filter) {
    const counts = Object.fromEntries(LANE_IDS.map((l) => [l, 0]));
    for (const n of filter ? this.filtered(filter) : this.data.notes) counts[n.laneId] += 1;
    return counts;
  }

  // ---- notas ----------------------------------------------------------------------------

  createNote({ title, laneId = 'todo', notebookId = null, folderId = null, content = '', tasks = [] }) {
    const t = cleanText(title, MAX_TITLE);
    if (!t) throw new StoreError('O título não pode ficar vazio.');
    const place = this.validPlace({ notebookId, folderId });
    // Nota criada em Concluído não fica com tarefa aberta.
    const list = laneId === 'done' ? tasks.map((x) => ({ ...x, done: true })) : tasks;
    const note = makeNote({ title: t, laneId, ...place, content, tasks: list, now: this.clock(), device: this.device });
    this.data.notes.push(note);
    this.noteById.set(note.id, note);
    this.emit({ type: 'note-created', ids: [note.id], lanes: [note.laneId] });
    return note;
  }

  validPlace({ notebookId = null, folderId = null }) {
    if (notebookId && this.notebookById.has(notebookId)) return { notebookId, folderId: null };
    if (folderId && this.folderById.has(folderId)) return { notebookId: null, folderId };
    return { notebookId: null, folderId: null };
  }

  replaceNote(next) {
    const i = this.data.notes.findIndex((n) => n.id === next.id);
    if (i === -1) throw new StoreError('Esta nota foi excluída.');
    this.data.notes[i] = next;
    this.noteById.set(next.id, next);
  }

  /** Muda campos da nota. updatedAt só muda quando algo muda de fato. */
  updateNote(id, patch, { silent = false } = {}) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const next = { ...note };
    let changed = false;
    if ('title' in patch) {
      const t = cleanText(patch.title, MAX_TITLE);
      if (t !== note.title) { next.title = t; changed = true; }
    }
    if ('content' in patch && typeof patch.content === 'string') {
      const c = patch.content.slice(0, MAX_CONTENT);
      if (c !== note.content) { next.content = c; changed = true; }
    }
    if ('pinned' in patch) {
      const v = cleanPinned(patch.pinned);
      if (v !== (note.pinned || null)) { next.pinned = v; changed = true; }
    }
    if ('dueDate' in patch) {
      const d = cleanDue(patch.dueDate);
      if (d !== (note.dueDate || null)) { next.dueDate = d; changed = true; }
    }
    if ('tasks' in patch) {
      const t = cleanTasks(patch.tasks);
      if (JSON.stringify(t) !== JSON.stringify(note.tasks || [])) { next.tasks = t; changed = true; }
    }
    if ('attachments' in patch) {
      const list = cleanAttachments(patch.attachments);
      if (JSON.stringify(list) !== JSON.stringify(note.attachments || [])) { if (list.length) next.attachments = list; else delete next.attachments; changed = true; }
    }
    if ('prio' in patch) {
      const v = cleanPrio(patch.prio);
      if (v !== (note.prio || null)) { if (v) next.prio = v; else delete next.prio; changed = true; }
    }
    if ('comments' in patch) {
      const list = cleanComments(patch.comments);
      if (JSON.stringify(list) !== JSON.stringify(note.comments || [])) { if (list.length) next.comments = list; else delete next.comments; changed = true; }
    }
    if ('laneId' in patch && LANE_IDS.includes(patch.laneId) && patch.laneId !== note.laneId) {
      next.laneId = patch.laneId;
      next.completedAt = patch.laneId === 'done' ? this.now() : null;
      changed = true;
    }
    if ('notebookId' in patch || 'folderId' in patch) {
      const place = this.validPlace({ notebookId: patch.notebookId, folderId: patch.folderId });
      if (place.notebookId !== note.notebookId || place.folderId !== note.folderId) {
        Object.assign(next, place);
        changed = true;
      }
    }
    if (!changed) return note;
    next.updatedAt = this.now();
    next.updatedBy = this.device;
    next.extras = settleExtras(note, next).extras;
    if (!next.extras) delete next.extras;
    this.replaceNote(next);
    if (!silent) {
      this.emit({ type: 'note-updated', ids: [id], lanes: [...new Set([note.laneId, next.laneId])], fields: Object.keys(patch) });
    }
    return next;
  }

  /** Define a prioridade (null ou 'none': sem prioridade), com Desfazer. */
  setPriority(id, prio) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const before = note.prio || null;
    const next = this.updateNote(id, { prio });
    if (next !== note) this.pushUndo(`Prioridade: ${prioName(before)}`, () => this.updateNote(id, { prio: before }));
    return next;
  }

  /** Status seguinte (+1) ou anterior (-1). Devolve a nota ou null nas pontas. */
  shiftLane(id, step) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const lane = neighbourLane(note.laneId, step);
    if (!lane) return null;
    const before = note.laneId;
    const next = this.updateNote(id, { laneId: lane });
    this.pushUndo(`Status voltou para ${laneName(before)}`, () => this.updateNote(id, { laneId: before }));
    return next;
  }

  // ---- tarefas dentro da nota --------------------------------------------------------------

  tasksOf(id) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    return note.tasks || [];
  }

  /** Nova tarefa no fim. Nota em Concluído: a tarefa já entra marcada (nunca fica aberta). */
  addTask(id, text) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const t = cleanText(text, MAX_TASK);
    if (!t) throw new StoreError('A tarefa não pode ficar vazia.');
    const tasks = note.tasks || [];
    if (tasks.length >= MAX_TASKS) throw new StoreError(`A nota já tem ${MAX_TASKS} tarefas, o máximo.`);
    const next = this.updateNote(id, { tasks: [...tasks, { text: t, done: note.laneId === 'done' }] });
    this.pushUndo('Tarefa removida', () => this.updateNote(id, { tasks }));
    return next;
  }

  /** Marca (done = true) ou desmarca. Nota em Concluído: não desmarca. */
  toggleTask(id, index, done) {
    const tasks = this.tasksOf(id);
    if (!tasks[index]) throw new StoreError('Esta tarefa não existe mais.');
    if (!done && this.getNote(id).laneId === 'done') {
      throw new StoreError('A nota está em Concluído. Para desmarcar uma tarefa, mova a nota para outro status.');
    }
    if (tasks[index].done === done) return this.getNote(id);
    return this.updateNote(id, { tasks: tasks.map((t, i) => (i === index ? { ...t, done } : t)) });
  }

  renameTask(id, index, text) {
    const tasks = this.tasksOf(id);
    if (!tasks[index]) throw new StoreError('Esta tarefa não existe mais.');
    const t = cleanText(text, MAX_TASK);
    if (!t) throw new StoreError('A tarefa não pode ficar vazia.');
    return this.updateNote(id, { tasks: tasks.map((x, i) => (i === index ? { ...x, text: t } : x)) });
  }

  deleteTask(id, index) {
    const tasks = this.tasksOf(id);
    if (!tasks[index]) throw new StoreError('Esta tarefa não existe mais.');
    const next = this.updateNote(id, { tasks: tasks.filter((_, i) => i !== index) });
    this.pushUndo(`Tarefa ${tasks[index].text} voltou`, () => this.updateNote(id, { tasks }));
    return next;
  }

  /** Muda a posição da tarefa (step -1 ou +1). Devolve a nova posição, ou -1 na ponta. */
  moveTask(id, index, step) {
    const tasks = this.tasksOf(id);
    const to = index + step;
    if (!tasks[index] || to < 0 || to >= tasks.length) return -1;
    const list = tasks.slice();
    const [t] = list.splice(index, 1);
    list.splice(to, 0, t);
    this.updateNote(id, { tasks: list });
    return to;
  }

  /** Conclui todas as tarefas e leva a nota ao status, num só passo (um só Desfazer). */
  completeTasksAndSetLane(id, laneId) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const before = { laneId: note.laneId, tasks: note.tasks || [] };
    const next = this.updateNote(id, { tasks: before.tasks.map((t) => ({ ...t, done: true })), laneId });
    this.pushUndo(`Status voltou para ${laneName(before.laneId)} e as tarefas foram reabertas`, () => this.updateNote(id, before));
    return next;
  }

  // ---- notas fixadas na Home -------------------------------------------------------------

  pinnedNotes() {
    return pinnedNotes(this.data.notes);
  }

  /** Fixa no fim da lista de fixadas (no máximo 10), com Desfazer. */
  pin(id) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    if (note.pinned) return note;
    const list = this.pinnedNotes();
    if (list.length >= MAX_PINNED) throw new StoreError(`Já há ${MAX_PINNED} notas fixadas, o máximo. Desafixe uma antes de fixar outra.`);
    const pos = list.length ? list[list.length - 1].pinned + 1 : 1;
    const next = this.updateNote(id, { pinned: pos });
    this.pushUndo(`Nota ${note.title} desafixada`, () => this.updateNote(id, { pinned: null }));
    return next;
  }

  unpin(id) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    if (!note.pinned) return note;
    const before = note.pinned;
    const next = this.updateNote(id, { pinned: null });
    this.pushUndo(`Nota ${note.title} fixada de novo`, () => this.updateNote(id, { pinned: before }));
    return next;
  }

  /** Troca a posição com a vizinha (step -1 ou +1). Devolve a nova posição (1 em diante) ou -1 na ponta. */
  movePinned(id, step) {
    const list = this.pinnedNotes();
    const i = list.findIndex((n) => n.id === id);
    const j = i + step;
    if (i === -1 || j < 0 || j >= list.length) return -1;
    const a = list[i];
    const b = list[j];
    // Posições distintas mesmo se o arquivo trouxe duas iguais.
    const pa = a.pinned === b.pinned ? b.pinned + (step > 0 ? 1 : -1) : b.pinned;
    this.updateNote(a.id, { pinned: Math.max(1, pa) });
    this.updateNote(b.id, { pinned: a.pinned });
    return j + 1;
  }

  /** Data de vencimento ("AAAA-MM-DD") ou null para remover, com Desfazer. */
  setDue(id, date) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const d = date ? cleanDue(date) : null;
    if (date && !d) throw new StoreError('Data inválida. Use o formato dia, mês e ano.');
    const before = note.dueDate || null;
    if (before === d) return note;
    const next = this.updateNote(id, { dueDate: d });
    this.pushUndo(before ? 'Data de vencimento voltou' : 'Data de vencimento removida', () => this.updateNote(id, { dueDate: before }));
    return next;
  }

  setLane(id, laneId) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const before = note.laneId;
    const next = this.updateNote(id, { laneId });
    if (before !== laneId) this.pushUndo(`Status voltou para ${laneName(before)}`, () => this.updateNote(id, { laneId: before }));
    return next;
  }

  moveNote(id, place) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const before = { notebookId: note.notebookId, folderId: note.folderId };
    const next = this.updateNote(id, place);
    this.pushUndo('Nota voltou ao local anterior', () => this.updateNote(id, before));
    return next;
  }

  /** Sobe (-1) ou desce (+1) a nota uma posição na raia, entre as notas visíveis
   * (visibleIds: ids mostrados na raia, na ordem). Devolve {position, total} ou {edge}. */
  reorderNote(id, step, visibleIds) {
    const pos = visibleIds.indexOf(id);
    if (pos === -1) throw new StoreError('Nota não encontrada.');
    const target = pos + step;
    if (target < 0) return { edge: 'top' };
    if (target >= visibleIds.length) return { edge: 'bottom' };
    const otherId = visibleIds[target];
    const notes = this.data.notes;
    const a = notes.findIndex((n) => n.id === id);
    const b = notes.findIndex((n) => n.id === otherId);
    [notes[a], notes[b]] = [notes[b], notes[a]];
    this.data.orderedAt.notes = this.now();
    const note = this.getNote(id);
    this.emit({ type: 'note-reordered', ids: [id, otherId], lanes: [note.laneId] });
    return { position: target + 1, total: visibleIds.length };
  }

  deleteNote(id) {
    const note = this.getNote(id);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const index = this.data.notes.indexOf(note);
    this.data.notes.splice(index, 1);
    this.noteById.delete(id);
    const deletedAt = this.now();
    this.data.trash.push({ kind: 'note', item: note, children: [], deletedAt });
    this.data.deleted.push({ id, kind: 'note', deletedAt });
    this.emit({ type: 'note-deleted', ids: [id], lanes: [note.laneId] });
    this.pushUndo(`Nota restaurada: ${note.title}`, () => this.restoreFromTrash(id));
    return note;
  }

  // ---- cadernos e pastas ----------------------------------------------------------------

  nextColor(list, colors) {
    return colors[list.length % colors.length];
  }

  createFolder(name) {
    const n = cleanText(name, MAX_NAME);
    if (!n) throw new StoreError('O nome não pode ficar vazio.');
    const f = makeFolder({ name: n, color: this.nextColor(this.data.folders, FOLDER_COLORS), now: this.clock() });
    this.data.folders.push(f);
    this.folderById.set(f.id, f);
    this.emit({ type: 'places-changed', ids: [f.id] });
    return f;
  }

  createNotebook(name, folderId = null) {
    const n = cleanText(name, MAX_NAME);
    if (!n) throw new StoreError('O nome não pode ficar vazio.');
    const nb = makeNotebook({
      name: n,
      folderId: folderId && this.folderById.has(folderId) ? folderId : null,
      color: this.nextColor(this.data.notebooks, NOTEBOOK_COLORS),
      now: this.clock(),
    });
    this.data.notebooks.push(nb);
    this.notebookById.set(nb.id, nb);
    this.emit({ type: 'places-changed', ids: [nb.id] });
    return nb;
  }

  replacePlace(key, next) {
    const list = this.data[key];
    const i = list.findIndex((x) => x.id === next.id);
    list[i] = next;
    (key === 'folders' ? this.folderById : this.notebookById).set(next.id, next);
  }

  renameFolder(id, name) {
    const f = this.getFolder(id);
    const n = cleanText(name, MAX_NAME);
    if (!f) throw new StoreError('Pasta não encontrada.');
    if (!n) throw new StoreError('O nome não pode ficar vazio.');
    this.replacePlace('folders', { ...f, name: n, updatedAt: this.now() });
    this.emit({ type: 'places-changed', ids: [id] });
  }

  renameNotebook(id, name) {
    const nb = this.getNotebook(id);
    const n = cleanText(name, MAX_NAME);
    if (!nb) throw new StoreError('Caderno não encontrado.');
    if (!n) throw new StoreError('O nome não pode ficar vazio.');
    this.replacePlace('notebooks', { ...nb, name: n, updatedAt: this.now() });
    this.emit({ type: 'places-changed', ids: [id] });
  }

  moveNotebook(id, folderId) {
    const nb = this.getNotebook(id);
    if (!nb) throw new StoreError('Caderno não encontrado.');
    const target = folderId && this.folderById.has(folderId) ? folderId : null;
    if (target === nb.folderId) return nb;
    const next = { ...nb, folderId: target, updatedAt: this.now() };
    this.replacePlace('notebooks', next);
    this.emit({ type: 'places-changed', ids: [id] });
    return next;
  }

  /** Exclui o caderno e as notas dele (1.12.0), guardando tudo na Lixeira. */
  deleteNotebook(id) {
    const nb = this.getNotebook(id);
    if (!nb) throw new StoreError('Caderno não encontrado.');
    const notes = this.data.notes.filter((n) => n.notebookId === id);
    const deletedAt = this.now();
    this.removeAll(notes.map((n) => n.id), [id], [], deletedAt);
    this.data.trash.push({ kind: 'notebook', item: nb, children: notes, deletedAt });
    this.emit({ type: 'places-changed', ids: [id, ...notes.map((n) => n.id)], lanes: LANE_IDS });
    this.pushUndo(`Caderno restaurado: ${nb.name}`, () => this.restoreFromTrash(id));
    return { notes: notes.length };
  }

  /** Exclui a pasta, os cadernos dela, as notas desses cadernos e as notas direto na pasta. */
  deleteFolder(id) {
    const f = this.getFolder(id);
    if (!f) throw new StoreError('Pasta não encontrada.');
    const nbs = this.notebooksIn(id);
    const nbIds = new Set(nbs.map((n) => n.id));
    const notes = this.data.notes.filter((n) => n.folderId === id || nbIds.has(n.notebookId));
    const deletedAt = this.now();
    this.removeAll(notes.map((n) => n.id), [...nbIds], [id], deletedAt);
    this.data.trash.push({ kind: 'folder', item: f, children: [...nbs, ...notes], deletedAt });
    this.emit({ type: 'places-changed', ids: [id, ...nbIds, ...notes.map((n) => n.id)], lanes: LANE_IDS });
    this.pushUndo(`Pasta restaurada: ${f.name}`, () => this.restoreFromTrash(id));
    return { notebooks: nbs.length, notes: notes.length };
  }

  removeAll(noteIds, notebookIds, folderIds, deletedAt) {
    const n = new Set(noteIds);
    const nb = new Set(notebookIds);
    const f = new Set(folderIds);
    this.data.notes = this.data.notes.filter((x) => !n.has(x.id));
    this.data.notebooks = this.data.notebooks.filter((x) => !nb.has(x.id));
    this.data.folders = this.data.folders.filter((x) => !f.has(x.id));
    for (const id of n) this.data.deleted.push({ id, kind: 'note', deletedAt });
    for (const id of nb) this.data.deleted.push({ id, kind: 'notebook', deletedAt });
    for (const id of f) this.data.deleted.push({ id, kind: 'folder', deletedAt });
    this.reindex();
  }

  /** Pasta entre as pastas, ou caderno entre os cadernos da mesma pasta (RF-36). */
  reorderPlace(kind, id, step) {
    const key = kind === 'folder' ? 'folders' : 'notebooks';
    const list = this.data[key];
    const item = list.find((x) => x.id === id);
    if (!item) throw new StoreError('Item não encontrado.');
    const group = kind === 'folder' ? list : list.filter((x) => (x.folderId || null) === (item.folderId || null));
    const pos = group.indexOf(item);
    const target = pos + step;
    if (target < 0) return { edge: 'top' };
    if (target >= group.length) return { edge: 'bottom' };
    const other = group[target];
    const a = list.indexOf(item);
    const b = list.indexOf(other);
    [list[a], list[b]] = [list[b], list[a]];
    this.data.orderedAt[key] = this.now();
    this.emit({ type: 'places-changed', ids: [id, other.id], reorder: true });
    return { position: target + 1, total: group.length };
  }

  // ---- Lixeira --------------------------------------------------------------------------

  trashEntries() {
    return [...this.data.trash].sort((a, b) => (parseIso(b.deletedAt) || 0) - (parseIso(a.deletedAt) || 0));
  }

  restoreFromTrash(itemId) {
    const i = this.data.trash.findIndex((e) => e.item.id === itemId);
    if (i === -1) throw new StoreError('Este item não está mais na Lixeira.');
    const entry = this.data.trash[i];
    this.data.trash.splice(i, 1);
    const stamp = this.now();
    const revive = (x) => ({ ...x, updatedAt: stamp });
    const restored = [];
    const all = [entry.item, ...entry.children];
    for (const x of all) {
      const kind = x === entry.item ? entry.kind : ('laneId' in x ? 'note' : ('folderId' in x ? 'notebook' : 'folder'));
      const key = { note: 'notes', notebook: 'notebooks', folder: 'folders', annotation: 'annotations', person: 'people', projectNote: 'projectNotes', candidate: 'candidates' }[kind] || 'notes';
      if (this.data[key].some((y) => y.id === x.id)) continue;
      this.data[key].push(revive(x));
      restored.push(x.id);
    }
    const ids = new Set(restored);
    this.data.deleted = this.data.deleted.filter((t) => !ids.has(t.id));
    this.reindex();
    // Referências que apontam para lugares que não voltaram viram soltas.
    this.data.notes = this.data.notes.map((n) => {
      if (n.notebookId && !this.notebookById.has(n.notebookId)) return { ...n, notebookId: null };
      if (n.folderId && !this.folderById.has(n.folderId)) return { ...n, folderId: null };
      return n;
    });
    this.data.notebooks = this.data.notebooks.map((nb) => (nb.folderId && !this.folderById.has(nb.folderId) ? { ...nb, folderId: null } : nb));
    this.reindex();
    const type = entry.kind === 'annotation' ? 'annotations-changed' : entry.kind === 'projectNote' ? 'project-notes-changed' : entry.kind === 'candidate' ? 'candidates-changed' : 'restored';
    this.emit({ type, ids: restored, lanes: LANE_IDS, personId: entry.kind === 'annotation' ? entry.item.personId : undefined, projectId: entry.kind === 'projectNote' ? entry.item.projectId : undefined });
    return { item: entry.item, count: restored.length };
  }

  emptyTrash() {
    const count = this.data.trash.length;
    this.data.trash = [];
    this.emit({ type: 'trash-emptied', ids: [] });
    return count;
  }

  purgeTrash() {
    const limit = this.clock() - TRASH_DAYS * 86400000;
    const before = this.data.trash.length;
    this.data.trash = this.data.trash.filter((e) => (parseIso(e.deletedAt) || 0) >= limit);
    return before - this.data.trash.length;
  }

  // ---- desfazer -------------------------------------------------------------------------

  pushUndo(label, fn) {
    this.undoStack.push({ label, fn });
    if (this.undoStack.length > 50) this.undoStack.shift();
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  undo() {
    const op = this.undoStack.pop();
    if (!op) return null;
    try {
      op.fn();
    } catch (e) {
      return { label: e.message, failed: true };
    }
    return { label: op.label };
  }

  // ---- arquivo --------------------------------------------------------------------------

  /** Dados prontos para gravar. */
  snapshot() {
    return {
      format: 'notas-workflow',
      version: Math.max(this.data.version || 1, versionOf(this.data)),
      app: { name: 'notas-workflow-web', version: APP_VERSION },
      ...(this.data.unknown ? { unknown: this.data.unknown } : {}),
      savedAt: this.now(),
      folders: this.data.folders,
      notebooks: this.data.notebooks,
      notes: this.data.notes,
      people: this.data.people,
      annotations: this.data.annotations,
      squads: this.data.squads || [],
      roles: this.data.roles || [],
      cargos: this.data.cargos || [],
      levels: this.data.levels || [],
      companies: this.data.companies || [],
      projects: this.data.projects || [],
      projectNotes: this.data.projectNotes || [],
      releases: this.data.releases || [],
      sprints: this.data.sprints || [],
      templates: this.data.templates || [],
      annotationTypes: this.data.annotationTypes || [],
      projectNoteTypes: this.data.projectNoteTypes || [],
      expectations: this.data.expectations || [],
      candidates: this.data.candidates || [],
      candidateProfiles: this.data.candidateProfiles || [],
      deleted: this.data.deleted,
      trash: this.data.trash,
      orderedAt: this.data.orderedAt,
    };
  }

  /** Mapa id -> updatedAt (base da próxima mesclagem). */
  stamps() {
    const m = new Map(this.data.notes.map((n) => [n.id, n.updatedAt]));
    for (const a of this.data.annotations) m.set(a.id, a.updatedAt);
    for (const p of this.data.people) m.set(p.id, p.updatedAt);
    for (const c of this.data.candidates || []) m.set(c.id, c.updatedAt);
    for (const a of this.data.projectNotes || []) m.set(a.id, a.updatedAt);
    for (const p of this.data.projects || []) m.set(p.id, p.updatedAt);
    for (const t of this.data.templates || []) m.set(t.id, t.updatedAt);
    return m;
  }
}

installPeople(NotesStore, StoreError);
installCatalogs(NotesStore, StoreError);
installProjects(NotesStore, StoreError);
installTemplates(NotesStore, StoreError);
installAnnotationTypes(NotesStore, StoreError);
installAgenda(NotesStore, StoreError);
installExpectations(NotesStore, StoreError);
installCandidates(NotesStore, StoreError);
installAttachments(NotesStore, StoreError);
installComments(NotesStore, StoreError);
