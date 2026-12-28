// Notas Workflow Web - Pessoas (sem DOM): cadastro de cada pessoa do time, cadernos vinculados
// e anotações com data. Princípio: sempre permissivo. Só o nome da pessoa e o texto da
// anotação são obrigatórios; nome repetido, campo vazio ou data antiga nunca bloqueiam.

import { newId, nowIso, cleanText, isValidId, parseIso, MAX_NAME, MAX_CONTENT, PEOPLE_HOOKS } from './model.js';
import { fold } from './search.js';
import { settleExtras } from './unknown.js';
import { cleanBirthday } from './birthdays.js';
import { cleanGrowth, hasGrowth, cleanNextLevel } from './expectations.js';
import { cleanAgenda, openTopics } from './agenda.js';
import { cleanType } from './annotation-types.js';

export const PERSON_FIELDS = ['cargo', 'nivel', 'papel', 'squad', 'empresa'];
export const PERSON_FIELD_NAMES = { name: 'Nome', cargo: 'Cargo', nivel: 'Nível', papel: 'Papel', squad: 'Squad', empresa: 'Empresa' };
/** Tipo de pessoa: a relação dela com quem usa a ferramenta. [id, nome na tela, palavra no .md]. */
export const PERSON_KINDS = [
  ['team', 'Time', 'time'],
  ['partner', 'Pares e parceiros', 'parceiro'],
  ['mentor', 'Mentor', 'mentor'],
  ['mentee', 'Mentorado', 'mentorado'],
];
export const DEFAULT_PERSON_KIND = 'team';
export const personKindName = (id) => (PERSON_KINDS.find(([k]) => k === id) || PERSON_KINDS[0])[1];
export const personKindKnown = (v) => { const t = fold(String(v || '')).trim(); return PERSON_KINDS.some((names) => names.some((n) => fold(n) === t)); };
export const personKindToFile = (id) => (PERSON_KINDS.find(([k]) => k === id) || PERSON_KINDS[0])[2];
/** Id, nome ou palavra do arquivo (sem diferenciar maiúsculas e acentos); o resto vira Time. */
export function cleanPersonKind(v) {
  const t = typeof v === 'string' ? fold(v).trim() : '';
  const hit = t && PERSON_KINDS.find((names) => names.some((n) => fold(n) === t));
  return hit ? hit[0] : DEFAULT_PERSON_KIND;
}

export const NO_SQUAD = '__sem-squad__';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Dia de hoje no fuso do computador: "2026-12-15" (sem hora, para não mudar de dia). */
export function todayLocal(now = Date.now()) {
  const d = new Date(now);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function isDay(value) {
  if (typeof value !== 'string' || !DAY_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "15 de dezembro de 2026". */
export function dayLong(day) {
  if (!isDay(day)) return day || '';
  const [y, m, d] = day.split('-').map(Number);
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
}

/** "15/12/2026". */
export function dayShort(day) {
  if (!isDay(day)) return day || '';
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

const field = (v) => cleanText(typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v), MAX_NAME);

export function makePerson({ name, kind = DEFAULT_PERSON_KIND, cargo = '', nivel = '', papel = '', squad = '', empresa = '', birthday = '', notebookIds = [], now }) {
  const stamp = nowIso(now);
  return {
    id: newId(),
    name: field(name),
    kind: cleanPersonKind(kind),
    cargo: field(cargo),
    nivel: field(nivel),
    papel: field(papel),
    squad: field(squad),
    empresa: field(empresa),
    ...(cleanBirthday(birthday) ? { birthday: cleanBirthday(birthday) } : {}),
    notebookIds: [...new Set(notebookIds.filter(isValidId))],
    archivedAt: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export function makeAnnotation({ personId, date, content = '', type = '', now, device = '' }) {
  const stamp = nowIso(now);
  return {
    id: newId(),
    personId,
    date: isDay(date) ? date : todayLocal(now),
    ...(cleanType(type) ? { type: cleanType(type) } : {}),
    content: typeof content === 'string' ? content.slice(0, MAX_CONTENT) : '',
    createdAt: stamp,
    updatedAt: stamp,
    updatedBy: cleanText(device, MAX_NAME),
  };
}

const isoOr = (v, fallback) => { const t = parseIso(v); return t === null ? fallback : new Date(t).toISOString(); };

export function sanitizePerson(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const name = field(raw.name);
  if (!name) return null;
  const created = isoOr(raw.createdAt, now);
  return {
    id: raw.id,
    name,
    kind: cleanPersonKind(raw.kind),
    cargo: field(raw.cargo),
    nivel: field(raw.nivel),
    papel: field(raw.papel),
    squad: field(raw.squad),
    empresa: field(raw.empresa),
    ...(cleanBirthday(raw.birthday) ? { birthday: cleanBirthday(raw.birthday) } : {}),
    notebookIds: Array.isArray(raw.notebookIds) ? [...new Set(raw.notebookIds.filter(isValidId))] : [],
    archivedAt: raw.archivedAt ? isoOr(raw.archivedAt, null) : null,
    ...(cleanAgenda(raw.agenda).length ? { agenda: cleanAgenda(raw.agenda) } : {}),
    ...(cleanNextLevel(raw.nextLevel) ? { nextLevel: cleanNextLevel(raw.nextLevel) } : {}),
    ...(hasGrowth(cleanGrowth(raw.growth)) ? { growth: cleanGrowth(raw.growth) } : {}),
    createdAt: created,
    updatedAt: isoOr(raw.updatedAt, created),
  };
}

export function sanitizeAnnotation(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id) || !isValidId(raw.personId)) return null;
  const created = isoOr(raw.createdAt, now);
  return {
    id: raw.id,
    personId: raw.personId,
    date: isDay(raw.date) ? raw.date : created.slice(0, 10),
    ...(cleanType(raw.type) ? { type: cleanType(raw.type) } : {}),
    content: typeof raw.content === 'string' ? raw.content.slice(0, MAX_CONTENT) : '',
    createdAt: created,
    updatedAt: isoOr(raw.updatedAt, created),
    updatedBy: cleanText(raw.updatedBy, MAX_NAME),
  };
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/** Pessoas em ordem alfabética, com os filtros Mostrar (active|archived|all), Tipo e Squad. */
export function listPeople(people, { show = 'active', squad = '', kind = '' } = {}) {
  return people
    .filter((p) => (show === 'all' ? true : show === 'archived' ? Boolean(p.archivedAt) : !p.archivedAt && (show !== 'topics' || openTopics(p) > 0)))
    .filter((p) => !kind || cleanPersonKind(p.kind) === kind)
    .filter((p) => (!squad ? true : squad === NO_SQUAD ? !p.squad : fold(p.squad) === fold(squad)))
    .sort((a, b) => collator.compare(a.name, b.name) || String(a.createdAt).localeCompare(String(b.createdAt)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Valores já usados num campo (para sugerir), sem repetir variações de maiúsculas e acentos. */
export function fieldValues(people, key) {
  const seen = new Map();
  for (const p of people) {
    const v = p[key];
    if (v && !seen.has(fold(v))) seen.set(fold(v), v);
  }
  return [...seen.values()].sort((a, b) => collator.compare(a, b));
}

/** Anotações de uma pessoa pela data; no mesmo dia, pela hora em que foram criadas. */
export function sortAnnotations(list, newestFirst = false) {
  const out = [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
    || (parseIso(a.createdAt) || 0) - (parseIso(b.createdAt) || 0) || (a.id < b.id ? -1 : 1));
  return newestFirst ? out.reverse() : out;
}

export const BIRTHDAY_ERROR = 'Digite um dia e um mês que existam, por exemplo 10/03';

export class PeopleError extends Error {}

/** Operações de Pessoas, acrescentadas ao NotesStore (mesmos dados, mesmo salvamento). */
export function installPeople(Store, StoreError) {
  const P = Store.prototype;

  P.reindexPeople = function reindexPeople() {
    if (!Array.isArray(this.data.people)) this.data.people = [];
    if (!Array.isArray(this.data.annotations)) this.data.annotations = [];
    this.personById = new Map(this.data.people.map((p) => [p.id, p]));
    this.annotationById = new Map(this.data.annotations.map((a) => [a.id, a]));
  };

  Object.defineProperty(P, 'people', { get() { return this.data.people || []; } });
  Object.defineProperty(P, 'annotations', { get() { return this.data.annotations || []; } });

  P.getPerson = function getPerson(id) { return (this.personById && this.personById.get(id)) || null; };
  P.getAnnotation = function getAnnotation(id) { return (this.annotationById && this.annotationById.get(id)) || null; };

  /** Outra pessoa com o mesmo nome (sem diferenciar maiúsculas e acentos)? */
  P.duplicateName = function duplicateName(name, exceptId = null) {
    const key = fold(String(name || '')).trim();
    return this.people.some((p) => p.id !== exceptId && fold(p.name).trim() === key);
  };

  P.createPerson = function createPerson(fields) {
    const name = field(fields.name);
    if (!name) throw new StoreError('Digite o nome da pessoa');
    const duplicate = this.duplicateName(name);
    if (String(fields.birthday || '').trim() && !cleanBirthday(fields.birthday)) throw new StoreError(BIRTHDAY_ERROR);
    const person = makePerson({ ...fields, name, now: this.clock() });
    this.data.people.push(person);
    this.personById.set(person.id, person);
    this.emit({ type: 'people-changed', ids: [person.id] });
    if (person.empresa && this.ensureChildren) this.ensureChildren('companies', [person.empresa]);
    return { person, duplicate };
  };

  P.replacePerson = function replacePerson(next) {
    const i = this.data.people.findIndex((p) => p.id === next.id);
    this.data.people[i] = next;
    this.personById.set(next.id, next);
    this.emit({ type: 'people-changed', ids: [next.id] });
    return next;
  };

  P.updatePerson = function updatePerson(id, fields) {
    const cur = this.getPerson(id);
    if (!cur) throw new StoreError('Pessoa não encontrada.');
    const next = { ...cur };
    if ('name' in fields) {
      const name = field(fields.name);
      if (!name) throw new StoreError('Digite o nome da pessoa');
      next.name = name;
    }
    for (const k of PERSON_FIELDS) if (k in fields) next[k] = field(fields[k]);
    if ('kind' in fields) next.kind = cleanPersonKind(fields.kind);
    if ('birthday' in fields) {
      const b = cleanBirthday(fields.birthday);
      if (!b && String(fields.birthday || '').trim()) throw new StoreError(BIRTHDAY_ERROR);
      if (b) next.birthday = b; else delete next.birthday;
    }
    Object.assign(next, { extras: settleExtras(cur, next).extras });
    if (!next.extras) delete next.extras;
    next.updatedAt = this.now();
    // Empresa nova entra na lista de empresas (a mesma de nome igual é reaproveitada).
    if (next.empresa && this.ensureChildren) this.ensureChildren('companies', [next.empresa]);
    const duplicate = this.duplicateName(next.name, id);
    return { person: this.replacePerson(next), duplicate };
  };

  P.archivePerson = function archivePerson(id) {
    const cur = this.getPerson(id);
    if (!cur) throw new StoreError('Pessoa não encontrada.');
    const person = this.replacePerson({ ...cur, archivedAt: this.now(), updatedAt: this.now() });
    this.pushUndo(`${cur.name} reativada`, () => this.reactivatePerson(id));
    return person;
  };

  P.reactivatePerson = function reactivatePerson(id) {
    const cur = this.getPerson(id);
    if (!cur) throw new StoreError('Pessoa não encontrada.');
    return this.replacePerson({ ...cur, archivedAt: null, updatedAt: this.now() });
  };

  // ---- cadernos vinculados ----------------------------------------------------------------

  /** Cadernos vinculados que ainda existem (um caderno na Lixeira some e volta ao restaurar). */
  P.linkedNotebooks = function linkedNotebooks(personId) {
    const p = this.getPerson(personId);
    if (!p) return [];
    return p.notebookIds.map((id) => this.getNotebook(id)).filter(Boolean);
  };

  P.linkNotebooks = function linkNotebooks(personId, notebookIds) {
    const p = this.getPerson(personId);
    if (!p) throw new StoreError('Pessoa não encontrada.');
    const add = notebookIds.filter((id) => this.getNotebook(id) && !p.notebookIds.includes(id));
    if (!add.length) return { added: 0 };
    this.replacePerson({ ...p, notebookIds: [...p.notebookIds, ...add], updatedAt: this.now() });
    return { added: add.length };
  };

  /** Deixa vinculados exatamente estes cadernos (os que não existem mais continuam guardados). */
  P.setLinkedNotebooks = function setLinkedNotebooks(personId, notebookIds) {
    const p = this.getPerson(personId);
    if (!p) throw new StoreError('Pessoa não encontrada.');
    const live = new Set(this.notebooks.map((nb) => nb.id));
    const keepGone = p.notebookIds.filter((id) => !live.has(id));
    const next = [...new Set([...notebookIds.filter((id) => live.has(id)), ...keepGone])];
    const before = p.notebookIds.filter((id) => live.has(id));
    const added = next.filter((id) => live.has(id) && !before.includes(id)).length;
    const removed = before.filter((id) => !next.includes(id)).length;
    if (added || removed) this.replacePerson({ ...p, notebookIds: next, updatedAt: this.now() });
    return { added, removed };
  };

  P.unlinkNotebook = function unlinkNotebook(personId, notebookId) {
    const p = this.getPerson(personId);
    if (!p) throw new StoreError('Pessoa não encontrada.');
    const pos = p.notebookIds.indexOf(notebookId);
    if (pos === -1) return false;
    this.replacePerson({ ...p, notebookIds: p.notebookIds.filter((id) => id !== notebookId), updatedAt: this.now() });
    const nb = this.getNotebook(notebookId);
    this.pushUndo(`Caderno ${nb ? nb.name : ''} vinculado de novo`, () => {
      const cur = this.getPerson(personId);
      if (cur && !cur.notebookIds.includes(notebookId)) {
        const ids = [...cur.notebookIds];
        ids.splice(Math.min(pos, ids.length), 0, notebookId);
        this.replacePerson({ ...cur, notebookIds: ids, updatedAt: this.now() });
      }
    });
    return true;
  };

  /** Pessoas que têm este caderno vinculado. */
  P.peopleOfNotebook = function peopleOfNotebook(notebookId) {
    return listPeople(this.people, { show: 'all' }).filter((p) => p.notebookIds.includes(notebookId));
  };

  // ---- anotações ----------------------------------------------------------------------------

  P.annotationsOf = function annotationsOf(personId, newestFirst = false) {
    return sortAnnotations(this.annotations.filter((a) => a.personId === personId), newestFirst);
  };

  P.createAnnotation = function createAnnotation(personId, { date, content = '', type = '' } = {}) {
    if (!this.getPerson(personId)) throw new StoreError('Pessoa não encontrada.');
    const a = makeAnnotation({ personId, date, content, type, now: this.clock(), device: this.device });
    this.data.annotations.push(a);
    this.annotationById.set(a.id, a);
    this.emit({ type: 'annotations-changed', ids: [a.id], personId });
    return a;
  };

  P.updateAnnotation = function updateAnnotation(id, patch) {
    const cur = this.getAnnotation(id);
    if (!cur) throw new StoreError('Esta anotação foi excluída.');
    const next = { ...cur };
    if ('content' in patch) next.content = String(patch.content || '').slice(0, MAX_CONTENT);
    if ('date' in patch && isDay(patch.date)) next.date = patch.date;
    // Mover para outra pessoa (a janela Nova anotação de qualquer tela permite trocar a pessoa).
    if ('personId' in patch && patch.personId !== cur.personId) {
      if (!this.getPerson(patch.personId)) throw new StoreError('Pessoa não encontrada.');
      next.personId = patch.personId;
    }
    if ('type' in patch) next.type = cleanType(patch.type);
    if (next.content === cur.content && next.date === cur.date && next.personId === cur.personId && (next.type || '') === (cur.type || '')) return cur;
    return this.putAnnotation(next);
  };

  /** Grava a versão nova de uma anotação (sem tipo, o campo nem existe). quiet: sem avisar as telas. */
  P.putAnnotation = function putAnnotation(value, { quiet = false } = {}) {
    const cur = this.getAnnotation(value.id);
    const next = { ...value };
    if (!next.type) delete next.type;
    next.updatedAt = this.now();
    next.updatedBy = cleanText(this.device, MAX_NAME);
    const i = this.data.annotations.indexOf(cur);
    this.data.annotations[i] = next;
    this.annotationById.set(next.id, next);
    if (!quiet) this.emit({ type: 'annotations-changed', ids: [next.id], personId: next.personId, ...(next.personId !== cur.personId ? { fromPersonId: cur.personId } : {}) });
    return next;
  };

  P.deleteAnnotation = function deleteAnnotation(id) {
    const a = this.getAnnotation(id);
    if (!a) throw new StoreError('Esta anotação foi excluída.');
    this.data.annotations = this.data.annotations.filter((x) => x.id !== id);
    this.annotationById.delete(id);
    const deletedAt = this.now();
    this.data.trash.push({ kind: 'annotation', item: a, children: [], deletedAt });
    this.data.deleted.push({ id, kind: 'annotation', deletedAt });
    this.emit({ type: 'annotations-changed', ids: [id], personId: a.personId });
    const person = this.getPerson(a.personId);
    this.pushUndo(`Anotação restaurada${person ? `: ${person.name}` : ''}`, () => this.restoreFromTrash(id));
    return a;
  };

}

PEOPLE_HOOKS.sanitizePerson = sanitizePerson;
PEOPLE_HOOKS.sanitizeAnnotation = sanitizeAnnotation;
