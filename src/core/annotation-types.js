// Notas Workflow Web - tipos das anotações de Pessoas (Elogio, Feedback, Combinado…) e de
// Projetos (Decisão, Risco…), em duas listas separadas. Sem DOM. O tipo fica escrito na
// anotação pelo nome; a lista serve para escolher, filtrar, renomear e excluir.
//
// Os tipos prontos existem sem estar gravados: a lista só vai para o arquivo (_tipos.md) quando
// a pessoa cria, renomeia ou exclui um tipo. Um tipo pronto excluído fica na lista como oculto,
// para não voltar sozinho.

import { lineTail, attachLine } from './unknown.js';
import { newId, cleanText, isValidId, isoOr, MAX_NAME, PEOPLE_HOOKS } from './model.js';
import { hash } from './vault.js';
import { fold, searchText, terms, excerpt } from './search.js';

export const NO_TYPE = '__sem-tipo__';
export const TYPES_FILE = '_tipos.md';
export const TYPE_AREAS = {
  people: {
    list: 'annotationTypes', kind: 'annotationType', prefix: 'ta', notes: 'annotations', changed: 'annotations-changed', put: 'putAnnotation',
    defaults: [['ta-elogio', 'Elogio'], ['ta-feedback', 'Feedback'], ['ta-combinado', 'Combinado']], of: 'das pessoas',
  },
  projects: {
    list: 'projectNoteTypes', kind: 'projectNoteType', prefix: 'tp', notes: 'projectNotes', changed: 'project-notes-changed', put: 'putProjectNote',
    defaults: [['tp-decisao', 'Decisão'], ['tp-risco', 'Risco']], of: 'dos projetos',
  },
};
export const TYPE_LISTS = Object.values(TYPE_AREAS).map((a) => [a.list, a.kind]);

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const key = (s) => fold(String(s || '')).trim().replace(/\s+/g, ' ');
export const cleanType = (v) => cleanText(typeof v === 'string' ? v : '', MAX_NAME);
export const sameType = (a, b) => key(a) === key(b);

export function sanitizeType(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const name = cleanType(raw.name);
  if (!name) return null;
  return { id: raw.id, name, createdAt: isoOr(raw.createdAt, now), updatedAt: isoOr(raw.updatedAt, now), ...(raw.hidden ? { hidden: true } : {}) };
}

/** Os tipos à escolha: os gravados mais os prontos que ainda não foram gravados. */
export function typesOf(list, area) {
  const have = new Set((list || []).map((t) => t.id));
  const ready = TYPE_AREAS[area].defaults.filter(([id]) => !have.has(id)).map(([id, name]) => ({ id, name }));
  return [...ready, ...(list || []).filter((t) => !t.hidden)];
}

// ---- filtro, busca e contagem ----------------------------------------------------------------

/** Anotações por tipo ('' = todos, NO_TYPE = sem tipo) e período (dias, incluídos). */
export function filterAnnotations(list, { type = '', from = '', to = '' } = {}) {
  const want = type && type !== NO_TYPE ? key(type) : '';
  return list.filter((a) => (!type ? true : type === NO_TYPE ? !a.type : Boolean(a.type) && key(a.type) === want)
    && (!from || a.date >= from) && (!to || a.date <= to));
}

const textCache = new WeakMap();
function textOf(a) {
  let t = textCache.get(a);
  if (!t) { const plain = searchText(a.content).replace(/\s+/g, ' ').trim(); t = { plain, folded: fold(plain) }; textCache.set(a, t); }
  return t;
}

/** Anotações com todos os termos (partes de palavras; frase exata entre aspas), na ordem recebida. */
export function searchAnnotations(list, query, nameOf = null) {
  const wanted = terms(query);
  if (!wanted.length) return [];
  const names = new Map();
  const name = (a) => { if (!nameOf) return ''; let n = names.get(a.personId); if (n === undefined) { n = fold(nameOf(a)); names.set(a.personId, n); } return n; };
  // A frase é comparada só pelas palavras, para vírgula ou ponto no meio não atrapalhar.
  const flat = (s) => ` ${(s.match(/[a-z0-9\u00aa-\uffff]+/g) || []).join(' ')} `;
  return list.filter((a) => {
    const text = textOf(a).folded;
    return wanted.every((t) => (t.includes(' ') ? flat(text).includes(t) || flat(name(a)).includes(t) : text.includes(t) || name(a).includes(t)));
  });
}

export const annotationExcerpt = (a, query) => excerpt(textOf(a).plain, query);

/** Quantas de cada tipo no ano: [[nome, n]], na ordem da lista; os tipos fora dela, no fim. */
export function yearCounts(list, year, types) {
  const counts = new Map();
  for (const a of list) {
    if (!a.type || !a.date.startsWith(`${year}-`)) continue;
    const k = key(a.type);
    const c = counts.get(k);
    if (c) c[1] += 1; else counts.set(k, [a.type, 1]);
  }
  const out = [];
  for (const t of types) { const c = counts.get(key(t.name)); if (c) { out.push([t.name, c[1]]); counts.delete(key(t.name)); } }
  return [...out, ...[...counts.values()].sort((a, b) => collator.compare(a[0], b[0]))];
}

/** "elogio" -> "elogios" quando a regra é segura; null para nomes compostos ou incertos. */
export function pluralType(name) {
  const w = String(name).trim().toLocaleLowerCase('pt-BR');
  if (/\s|-/.test(w)) return null;
  if (/ão$/.test(w)) return w.replace(/ão$/, 'ões');
  if (/[aeiouáéíóúâêôã]$/.test(w) || /[bcdfgkpt]$/.test(w)) return `${w}s`;
  if (/m$/.test(w)) return w.replace(/m$/, 'ns');
  return null;
}

/** "7 elogios", "1 combinado", "Um a um: 3". */
export function typeCount(name, n) {
  const many = pluralType(name);
  if (!many) return `${name}: ${n}`;
  return `${n} ${n === 1 ? name.trim().toLocaleLowerCase('pt-BR') : many}`;
}

// ---- arquivo _tipos.md -------------------------------------------------------------------------

const lineName = (s) => cleanType(String(s).replace(/<!--|-->/g, ' '));
const check = (name) => hash(['tipo-anotacao', name].join('\u0001'));

/** Texto do _tipos.md, ou null quando nada foi mudado na lista (o arquivo não é criado). */
export function typesFile(area, list) {
  if (!list || !list.length) return null;
  const A = TYPE_AREAS[area];
  const have = new Set(list.map((t) => t.id));
  const old = '2000-01-01T00:00:00.000Z';
  const all = [...A.defaults.filter(([id]) => !have.has(id)).map(([id, name]) => ({ id, name, createdAt: old, updatedAt: old })), ...list];
  const lines = ['# Tipos de anotação', '', `<!-- Notas Workflow: cada "- " é um tipo para as anotações ${A.of}. Pode editar aqui; o comentário no fim de cada linha identifica o item. -->`, ''];
  for (const t of all.filter((x) => !x.hidden)) lines.push(`- ${lineName(t.name)} <!-- id: ${t.id}; atualizado: ${t.updatedAt}; criado: ${t.createdAt}; verificacao: ${check(t.name)}${lineTail(t)} -->`);
  for (const t of all.filter((x) => x.hidden)) lines.push(`<!-- excluido: ${t.id}; atualizado: ${t.updatedAt} -->`);
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

/** Lê o _tipos.md. f: {text, mtime} ou nada. prev: Set de ids da última leitura. */
export function readTypesFile(area, f, { prev = null, now = Date.now() } = {}) {
  if (!f) return { list: [], deleted: [], present: false };
  const A = TYPE_AREAS[area];
  const fileTime = new Date(Number(f.mtime) || now).toISOString();
  const list = [];
  const names = new Set();
  const ids = new Set();
  const gone = new Map();
  for (const raw of String(f.text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const m = /<!--([\s\S]*?)-->\s*$/.exec(line);
    const meta = {};
    if (m) for (const part of m[1].split(';')) { const i = part.indexOf(':'); if (i > 0) meta[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
    if (!/^[-*+]\s+/.test(line)) { if (meta.excluido) gone.set(meta.excluido, isoOr(meta.atualizado, fileTime)); continue; }
    const name = lineName((m ? line.slice(0, m.index) : line).replace(/^[-*+]\s+/, ''));
    if (!name || names.has(key(name))) continue;
    names.add(key(name));
    let id = isValidId(meta.id) && !ids.has(meta.id) ? meta.id : `${A.prefix}-${hash(key(name))}`;
    while (ids.has(id)) id = `${A.prefix}-${hash(id)}`;
    ids.add(id);
    let updatedAt = isoOr(meta.atualizado, fileTime);
    // Linha nova ou mudada fora da ferramenta: data nova, para valer na mesclagem.
    const item = { id, name };
    const other = m ? attachLine(item, m[1], meta) : false;
    if (!m) updatedAt = fileTime;
    else if (other || meta.verificacao !== check(name)) updatedAt = new Date(Math.max(Date.parse(updatedAt) + 1, Number(f.mtime) || 0)).toISOString();
    list.push({ ...item, createdAt: isoOr(meta.criado, updatedAt), updatedAt });
  }
  // Tipo pronto que não está no arquivo: foi excluído (aqui ou num editor de texto).
  for (const [id, name] of A.defaults) if (!ids.has(id)) { const at = gone.get(id) || fileTime; list.push({ id, name, createdAt: at, updatedAt: at, hidden: true }); }
  const here = new Set(list.map((t) => t.id));
  const missing = prev ? [...prev].filter((id) => !here.has(id)) : [];
  const deleted = missing.length > 20 && missing.length > prev.size * 0.5 ? [] : missing.map((id) => ({ id, kind: A.kind, deletedAt: new Date(now).toISOString() }));
  return { list, deleted, present: true };
}

// ---- operações -----------------------------------------------------------------------------------

export function installAnnotationTypes(Store, StoreError) {
  const P = Store.prototype;
  const emit = (store, A) => store.emit({ type: 'annotation-types-changed', kind: A.kind, ids: [], lanes: [] });

  P.annotationTypes = function annotationTypes(area) { return typesOf(this.data[TYPE_AREAS[area].list], area); };
  P.typeByName = function typeByName(area, name, exceptId = null) {
    return this.annotationTypes(area).find((t) => t.id !== exceptId && sameType(t.name, name)) || null;
  };
  /** Nomes para as listas: os cadastrados e, depois, os escritos em anotações e fora da lista. */
  P.typeNames = function typeNames(area) {
    const names = this.annotationTypes(area).map((t) => t.name);
    const seen = new Set(names.map(key));
    for (const a of this.data[TYPE_AREAS[area].notes] || []) if (a.type && !seen.has(key(a.type))) { seen.add(key(a.type)); names.push(a.type); }
    return names;
  };
  P.typeUses = function typeUses(area, name) {
    return (this.data[TYPE_AREAS[area].notes] || []).filter((a) => a.type && sameType(a.type, name));
  };

  /** Passa os tipos prontos para a lista gravada, na primeira mudança. */
  function materialize(store, area) {
    const A = TYPE_AREAS[area];
    if (!Array.isArray(store.data[A.list])) store.data[A.list] = [];
    const list = store.data[A.list];
    const have = new Set(list.map((t) => t.id));
    const now = store.now();
    store.data[A.list] = [...A.defaults.filter(([id]) => !have.has(id)).map(([id, name]) => ({ id, name, createdAt: now, updatedAt: now })), ...list];
    return store.data[A.list];
  }
  const swap = (store, area, next) => {
    const list = store.data[TYPE_AREAS[area].list];
    list[list.findIndex((t) => t.id === next.id)] = next;
    emit(store, TYPE_AREAS[area]);
  };

  P.createType = function createType(area, name) {
    const clean = cleanType(name);
    if (!clean) throw new StoreError('Digite o nome do tipo');
    const existing = this.typeByName(area, clean);
    if (existing) return { item: existing, existing: true };
    const A = TYPE_AREAS[area];
    const list = materialize(this, area);
    const now = this.now();
    // Um tipo pronto que tinha sido excluído volta com o mesmo nome.
    const hidden = list.find((t) => t.hidden && sameType(t.name, clean));
    const item = hidden ? { id: hidden.id, name: clean, createdAt: hidden.createdAt, updatedAt: now } : { id: newId(), name: clean, createdAt: now, updatedAt: now };
    if (hidden) list[list.indexOf(hidden)] = item; else list.push(item);
    emit(this, A);
    return { item, existing: false };
  };

  /** Renomeia e leva o nome novo para as anotações que usam o tipo. */
  P.renameType = function renameType(area, id, name) {
    const cur = this.annotationTypes(area).find((t) => t.id === id);
    if (!cur) throw new StoreError('Este tipo foi excluído.');
    const clean = cleanType(name);
    if (!clean) throw new StoreError('Digite o nome do tipo');
    const other = this.typeByName(area, clean, id);
    if (other) throw new StoreError(`Já existe o tipo ${other.name}`);
    const uses = this.typeUses(area, cur.name).filter((a) => a.type !== clean);
    const list = materialize(this, area);
    swap(this, area, { ...list.find((t) => t.id === id), name: clean, updatedAt: this.now() });
    for (const a of uses) this[TYPE_AREAS[area].put]({ ...a, type: clean }, { quiet: true });
    if (uses.length) this.emit({ type: TYPE_AREAS[area].changed, ids: uses.map((a) => a.id) });
    return { item: this.annotationTypes(area).find((t) => t.id === id), count: uses.length };
  };

  /** Tira da lista; as anotações continuam com o tipo escrito. */
  P.deleteType = function deleteType(area, id) {
    const A = TYPE_AREAS[area];
    const cur = this.annotationTypes(area).find((t) => t.id === id);
    if (!cur) throw new StoreError('Este tipo foi excluído.');
    const list = materialize(this, area);
    const ready = A.defaults.some(([d]) => d === id);
    const pos = list.findIndex((t) => t.id === id);
    const before = list[pos];
    if (ready) swap(this, area, { ...before, hidden: true, updatedAt: this.now() });
    else {
      list.splice(pos, 1);
      this.data.deleted.push({ id, kind: A.kind, deletedAt: this.now() });
      emit(this, A);
    }
    this.pushUndo(`Tipo ${cur.name} de volta`, () => {
      this.data.deleted = this.data.deleted.filter((t) => t.id !== id);
      const now = { id, name: before.name, createdAt: before.createdAt, updatedAt: this.now() };
      const l = materialize(this, area);
      const i = l.findIndex((t) => t.id === id);
      if (i === -1) l.splice(Math.min(pos, l.length), 0, now); else l[i] = now;
      emit(this, A);
    });
    return cur;
  };

  /** Muda (ou tira) o tipo de uma anotação, com Desfazer. */
  P.setAnnotationType = function setAnnotationType(area, id, type) {
    const A = TYPE_AREAS[area];
    const cur = area === 'people' ? this.getAnnotation(id) : this.getProjectNote(id);
    if (!cur) throw new StoreError('Esta anotação foi excluída.');
    const before = cur.type || '';
    const clean = cleanType(type);
    if (before === clean) return cur;
    const next = this[A.put]({ ...cur, type: clean });
    this.pushUndo(before ? `Tipo voltou para ${before}` : 'Anotação sem tipo de novo', () => {
      const a = area === 'people' ? this.getAnnotation(id) : this.getProjectNote(id);
      if (a) this[A.put]({ ...a, type: before });
    });
    return next;
  };
}

PEOPLE_HOOKS.sanitizeType = sanitizeType;
