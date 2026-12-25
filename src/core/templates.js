// Notas Workflow Web - modelos de nota (sem DOM). Um modelo guarda o nome, o conteúdo e as
// tarefas (sempre abertas) de uma nota, para criar outras já com as mesmas seções. A nota criada
// é uma cópia: mudar ou excluir o modelo não mexe nas notas que vieram dele.

import { newId, cleanText, isValidId, isoOr, cleanTasks, MAX_TITLE, MAX_CONTENT, PEOPLE_HOOKS } from './model.js';

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const openTasksOf = (tasks) => cleanTasks(tasks).map((t) => ({ ...t, done: false }));

export function sanitizeTemplate(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const title = cleanText(raw.title, MAX_TITLE);
  if (!title) return null;
  const createdAt = isoOr(raw.createdAt, now);
  return {
    id: raw.id,
    title,
    content: typeof raw.content === 'string' ? raw.content.slice(0, MAX_CONTENT) : '',
    tasks: openTasksOf(raw.tasks),
    createdAt,
    updatedAt: isoOr(raw.updatedAt, createdAt),
  };
}

/** Em ordem alfabética, sem mexer na lista original. */
export const sortTemplates = (list) => [...(list || [])].sort((a, b) => collator.compare(a.title, b.title));

export function installTemplates(Store, StoreError) {
  const P = Store.prototype;
  Object.defineProperty(P, 'templates', { configurable: true, get() { return this.data.templates || (this.data.templates = []); } });

  P.getTemplate = function getTemplate(id) {
    return this.templates.find((t) => t.id === id) || null;
  };

  P.templateByName = function templateByName(name, exceptId = null) {
    const n = cleanText(name, MAX_TITLE);
    return this.templates.find((t) => t.id !== exceptId && collator.compare(t.title, n) === 0) || null;
  };

  function put(store, next) {
    const i = store.templates.findIndex((t) => t.id === next.id);
    if (i === -1) store.templates.push(next); else store.templates[i] = next;
    store.emit({ type: 'templates-changed', ids: [next.id], lanes: [] });
    return next;
  }

  function drop(store, id) {
    store.data.templates = store.templates.filter((t) => t.id !== id);
    store.data.deleted.push({ id, kind: 'template', deletedAt: store.now() });
    store.emit({ type: 'templates-changed', ids: [id], lanes: [] });
  }

  /** Salva a nota como modelo. Com replaceId, o modelo existente recebe o conteúdo da nota. */
  P.saveAsTemplate = function saveAsTemplate(noteId, { name, replaceId = null }) {
    const note = this.getNote(noteId);
    if (!note) throw new StoreError('Esta nota foi excluída.');
    const title = cleanText(name, MAX_TITLE);
    if (!title) throw new StoreError('O nome não pode ficar vazio.');
    const tasks = openTasksOf(note.tasks);
    if (!note.content && !tasks.length) throw new StoreError('A nota está vazia. Escreva o conteúdo antes de salvar como modelo.');
    const same = this.templateByName(title, replaceId);
    if (same) throw new StoreError(`Já existe o modelo ${same.title}.`);
    const before = replaceId ? this.getTemplate(replaceId) : null;
    const now = this.now();
    const next = put(this, { id: before ? before.id : newId(), title, content: note.content, tasks, createdAt: before ? before.createdAt : now, updatedAt: now });
    if (before) this.pushUndo(`Modelo ${before.title} voltou ao que era`, () => put(this, { ...before, updatedAt: this.now() }));
    else this.pushUndo(`Modelo ${title} removido`, () => drop(this, next.id));
    return next;
  };

  P.renameTemplate = function renameTemplate(id, name) {
    const cur = this.getTemplate(id);
    if (!cur) throw new StoreError('Este modelo foi excluído.');
    const title = cleanText(name, MAX_TITLE);
    if (!title) throw new StoreError('O nome não pode ficar vazio.');
    const same = this.templateByName(title, id);
    if (same) throw new StoreError(`Já existe o modelo ${same.title}.`);
    return title === cur.title ? cur : put(this, { ...cur, title, updatedAt: this.now() });
  };

  P.deleteTemplate = function deleteTemplate(id) {
    const cur = this.getTemplate(id);
    if (!cur) throw new StoreError('Este modelo foi excluído.');
    drop(this, id);
    this.pushUndo(`Modelo ${cur.title} de volta`, () => {
      // Data nova, para valer sobre a marca de exclusão nos outros computadores.
      this.data.deleted = this.data.deleted.filter((t) => t.id !== id);
      put(this, { ...cur, updatedAt: this.now() });
    });
    return cur;
  };
}

PEOPLE_HOOKS.sanitizeTemplate = sanitizeTemplate;
