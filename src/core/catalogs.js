// Notas Workflow Web - cadastros de Pessoas: squads (com os papéis de cada um) e cargos (com os
// níveis de cada um). Papéis e níveis são listas compartilhadas: um papel criado num squad
// pode ser escolhido em outro, e um nível criado num cargo pode ser escolhido em outro.
// Sem DOM. Os campos da pessoa (Squad, Papel, Cargo, Nível) continuam texto livre; estes
// cadastros só alimentam as sugestões.

import { newId, cleanText, isValidId, isoOr, MAX_NAME, PEOPLE_HOOKS } from './model.js';

/** [lista nos dados, tipo na marca de exclusão] */
export const CATALOG_KINDS = [['squads', 'squad'], ['roles', 'role'], ['cargos', 'cargo'], ['levels', 'level'], ['companies', 'company']];
export const CATALOG_KEYS = CATALOG_KINDS.map(([k]) => k);
export const CATALOG_TYPES = new Set(CATALOG_KINDS.map(([, t]) => t));

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const field = (v) => cleanText(v, MAX_NAME);
const sameName = (a, b) => collator.compare(String(a).trim(), String(b).trim()) === 0;

function sanitizeItem(raw, now, listKey) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const name = field(raw.name);
  if (!name) return null;
  const out = { id: raw.id, name, createdAt: isoOr(raw.createdAt, now), updatedAt: isoOr(raw.updatedAt, now) };
  if (listKey) out[listKey] = Array.isArray(raw[listKey]) ? [...new Set(raw[listKey].filter(isValidId))] : [];
  return out;
}

export const sanitizeSquad = (raw, now) => sanitizeItem(raw, now, 'roleIds');
export const sanitizeRole = (raw, now) => sanitizeItem(raw, now, null);
export const sanitizeCargo = (raw, now) => sanitizeItem(raw, now, 'levelIds');
export const sanitizeLevel = (raw, now) => sanitizeItem(raw, now, null);
export const sanitizeCompany = (raw, now) => sanitizeItem(raw, now, null);
export const CATALOG_SANITIZE = { squads: sanitizeSquad, roles: sanitizeRole, cargos: sanitizeCargo, levels: sanitizeLevel, companies: sanitizeCompany };

/** Em ordem alfabética (números em ordem numérica: Nível 2 antes de Nível 10). */
export const byName = (list) => [...list].sort((a, b) => collator.compare(a.name, b.name));

// Squad: papéis (roles). Cargo: níveis (levels).
const SPEC = {
  squad: { list: 'squads', child: 'roles', childKind: 'role', link: 'roleIds', personField: 'squad', what: 'squad', whatChild: 'papel', mustName: 'Digite o nome do squad', mustChild: 'Digite o nome do papel', gone: 'Este squad foi excluído.' },
  cargo: { list: 'cargos', child: 'levels', childKind: 'level', link: 'levelIds', personField: 'cargo', what: 'cargo', whatChild: 'nível', mustName: 'Digite o nome do cargo', mustChild: 'Digite o nome do nível', gone: 'Este cargo foi excluído.' },
};

export const NO_COMPANY = 'Sem empresa';

/**
 * Quantas pessoas de cada empresa: [[empresa, quantas]], da maior para a menor (empate em
 * ordem alfabética), com "Sem empresa" por último. Junta a mesma empresa escrita de jeitos
 * diferentes (maiúsculas, acentos), com o nome mais usado.
 */
export function companyCounts(people) {
  const groups = new Map();
  let none = 0;
  for (const p of people) {
    const name = (p.empresa || '').trim();
    if (!name) { none += 1; continue; }
    const k = name.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!groups.has(k)) groups.set(k, { n: 0, names: new Map() });
    const g = groups.get(k);
    g.n += 1;
    g.names.set(name, (g.names.get(name) || 0) + 1);
  }
  const out = [...groups.values()].map((g) => [[...g.names].sort((a, b) => b[1] - a[1])[0][0], g.n]);
  out.sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0]));
  if (none) out.push([NO_COMPANY, none]);
  return out;
}

/** "Itaú 3, Accenture 2, Sem empresa 1" */
export const companyText = (counts) => counts.map(([n, c]) => `${n} ${c}`).join(', ');

export function installCatalogs(Store, StoreError) {
  const P = Store.prototype;

  P.catalog = function catalog(key) {
    if (!Array.isArray(this.data[key])) this.data[key] = [];
    return this.data[key];
  };
  for (const key of CATALOG_KEYS) {
    Object.defineProperty(P, key, { configurable: true, get() { return this.catalog(key); } });
  }
  P.catalogItem = function catalogItem(key, id) {
    return this.catalog(key).find((x) => x.id === id) || null;
  };
  P.catalogByName = function catalogByName(key, name, exceptId = null) {
    return this.catalog(key).find((x) => x.id !== exceptId && sameName(x.name, name)) || null;
  };

  /** Papéis ou níveis pelos nomes: reaproveita o que já existe com o mesmo nome, cria o resto. */
  P.ensureChildren = function ensureChildren(childKey, names) {
    const ids = [];
    const created = [];
    for (const raw of names) {
      const name = field(raw);
      if (!name) continue;
      let item = this.catalogByName(childKey, name);
      if (!item) {
        const now = this.now();
        item = { id: newId(), name, createdAt: now, updatedAt: now };
        this.catalog(childKey).push(item);
        created.push(item);
      }
      if (!ids.includes(item.id)) ids.push(item.id);
    }
    return { ids, created };
  };

  function save(kind, { id = null, name, childIds = [], newChildren = [] }) {
    const s = SPEC[kind];
    const clean = field(name);
    if (!clean) throw new StoreError(s.mustName);
    const cur = id ? this.catalogItem(s.list, id) : null;
    if (id && !cur) throw new StoreError(s.gone);
    // Os escolhidos primeiro, na ordem em que vieram; depois os novos (ou os já existentes de mesmo nome).
    const keep = childIds.filter((cid) => this.catalogItem(s.child, cid));
    const { ids: fromNames, created } = this.ensureChildren(s.child, newChildren);
    const all = [...new Set([...keep, ...fromNames])];
    const duplicate = Boolean(this.catalogByName(s.list, clean, id));
    const now = this.now();
    let item;
    let moved = [];
    if (cur) {
      item = { ...cur, name: clean, [s.link]: all, updatedAt: now };
      const list = this.catalog(s.list);
      list[list.indexOf(cur)] = item;
      // Renomeado: as pessoas com o nome antigo passam para o novo.
      if (clean !== cur.name) moved = this.renameInPeople(s.personField, cur.name, clean);
      if (clean !== cur.name && kind === 'cargo' && this.renameCargoInCandidates) this.renameCargoInCandidates(cur.name, clean);
      // Squad renomeado: os projetos dele também passam para o nome novo.
      if (clean !== cur.name && kind === 'squad' && this.renameSquadInProjects) this.renameSquadInProjects(cur.name, clean);
    } else {
      item = { id: newId(), name: clean, [s.link]: all, createdAt: now, updatedAt: now };
      this.catalog(s.list).push(item);
    }
    this.emit({ type: 'catalogs-changed', kind, ids: [item.id] });
    if (moved.length) this.emit({ type: 'people-changed', ids: moved });
    return { item, duplicate, created, people: moved.length };
  }

  function remove(kind, id) {
    const s = SPEC[kind];
    const cur = this.catalogItem(s.list, id);
    if (!cur) throw new StoreError(s.gone);
    this.data[s.list] = this.catalog(s.list).filter((x) => x.id !== id);
    const deletedAt = this.now();
    this.data.deleted.push({ id, kind, deletedAt });
    this.emit({ type: 'catalogs-changed', kind, ids: [id] });
    this.pushUndo(`${s.what === 'squad' ? 'Squad' : 'Cargo'} ${cur.name} de volta`, () => {
      // Volta com data nova, para valer sobre a marca de exclusão nos outros computadores.
      this.data.deleted = this.data.deleted.filter((t) => t.id !== id);
      this.catalog(s.list).push({ ...cur, updatedAt: this.now() });
      this.emit({ type: 'catalogs-changed', kind, ids: [id] });
    });
    return cur;
  }

  // ---- empresas ------------------------------------------------------------------------
  /** Nova empresa. Com o mesmo nome de uma existente, não cria outra: devolve a existente. */
  P.createCompany = function createCompany({ name }) {
    const clean = field(name);
    if (!clean) throw new StoreError('Digite o nome da empresa');
    const existing = this.catalogByName('companies', clean);
    if (existing) return { item: existing, existing: true };
    const now = this.now();
    const item = { id: newId(), name: clean, createdAt: now, updatedAt: now };
    this.catalog('companies').push(item);
    this.emit({ type: 'catalogs-changed', kind: 'company', ids: [item.id] });
    return { item, existing: false };
  };

  /** Renomeia a empresa e as pessoas dela (pelo nome antigo), para a contagem continuar certa. */
  P.updateCompany = function updateCompany(id, { name }) {
    const cur = this.catalogItem('companies', id);
    if (!cur) throw new StoreError('Esta empresa foi excluída.');
    const clean = field(name);
    if (!clean) throw new StoreError('Digite o nome da empresa');
    const other = this.catalogByName('companies', clean, id);
    if (other) throw new StoreError(`Já existe a empresa ${other.name}`);
    const now = this.now();
    const item = { ...cur, name: clean, updatedAt: now };
    const list = this.catalog('companies');
    list[list.indexOf(cur)] = item;
    const moved = clean !== cur.name ? this.renameInPeople('empresa', cur.name, clean) : [];
    this.emit({ type: 'catalogs-changed', kind: 'company', ids: [id] });
    if (moved.length) this.emit({ type: 'people-changed', ids: moved });
    return { item, people: moved.length };
  };

  P.deleteCompany = function deleteCompany(id) {
    const cur = this.catalogItem('companies', id);
    if (!cur) throw new StoreError('Esta empresa foi excluída.');
    this.data.companies = this.catalog('companies').filter((x) => x.id !== id);
    this.data.deleted.push({ id, kind: 'company', deletedAt: this.now() });
    this.emit({ type: 'catalogs-changed', kind: 'company', ids: [id] });
    this.pushUndo(`Empresa ${cur.name} de volta`, () => {
      this.data.deleted = this.data.deleted.filter((t) => t.id !== id);
      this.catalog('companies').push({ ...cur, updatedAt: this.now() });
      this.emit({ type: 'catalogs-changed', kind: 'company', ids: [id] });
    });
    return cur;
  };

  /** Squads das pessoas ativas desta empresa: [[squad, quantas]]. */
  P.squadsOfCompany = function squadsOfCompany(name) {
    const m = new Map();
    for (const p of this.data.people || []) {
      if (p.archivedAt || !p.empresa || !sameName(p.empresa, name)) continue;
      const sq = p.squad || 'Sem squad';
      m.set(sq, (m.get(sq) || 0) + 1);
    }
    return [...m].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0]));
  };

  /** Troca o texto de um campo da pessoa (squad, cargo, empresa) do nome antigo para o novo. */
  P.renameInPeople = function renameInPeople(personField, oldName, newName) {
    const now = this.now();
    const moved = [];
    for (let i = 0; i < this.data.people.length; i += 1) {
      const p = this.data.people[i];
      if (p[personField] && sameName(p[personField], oldName) && p[personField] !== newName) {
        const next = { ...p, [personField]: newName, updatedAt: now };
        this.data.people[i] = next;
        if (this.personById) this.personById.set(next.id, next);
        moved.push(next.id);
      }
    }
    return moved;
  };

  P.createSquad = function createSquad(fields) { return save.call(this, 'squad', fields); };
  P.updateSquad = function updateSquad(id, fields) { return save.call(this, 'squad', { ...fields, id }); };
  P.deleteSquad = function deleteSquad(id) { return remove.call(this, 'squad', id); };
  P.createCargo = function createCargo(fields) { return save.call(this, 'cargo', fields); };
  P.updateCargo = function updateCargo(id, fields) { return save.call(this, 'cargo', { ...fields, id }); };
  P.deleteCargo = function deleteCargo(id) { return remove.call(this, 'cargo', id); };

  /** Papéis de um squad (ou níveis de um cargo), na ordem do cadastro. */
  P.childrenOf = function childrenOf(kind, id) {
    const s = SPEC[kind];
    const item = this.catalogItem(s.list, id);
    return item ? item[s.link].map((cid) => this.catalogItem(s.child, cid)).filter(Boolean) : [];
  };

  /** Squads que usam o papel / cargos que usam o nível (para mostrar onde já foi usado). */
  P.usedIn = function usedIn(kind, childId) {
    const s = SPEC[kind];
    return byName(this.catalog(s.list).filter((x) => x[s.link].includes(childId)));
  };

  /** Pessoas ativas com este squad ou cargo (pelo texto do campo, sem diferenciar maiúsculas). */
  P.peopleWith = function peopleWith(field_, name) {
    return (this.data.people || []).filter((p) => !p.archivedAt && p[field_] && sameName(p[field_], name));
  };

  /**
   * Sugestões para os campos da pessoa. squad/cargo: o texto digitado no campo. Papel: os papéis
   * do squad digitado (todos, se o squad não for cadastrado). Nível: os níveis do cargo.
   * Os valores já usados em outras pessoas entram também, depois.
   */
  P.suggestionsFor = function suggestionsFor(key, { squad = '', cargo = '' } = {}) {
    const used = (k) => [...new Set((this.data.people || []).map((p) => p[k]).filter(Boolean))];
    const names = (list) => list.map((x) => x.name);
    let base;
    if (key === 'squad') base = names(byName(this.squads));
    else if (key === 'empresa') base = names(byName(this.companies));
    else if (key === 'cargo') base = names(byName(this.cargos));
    else if (key === 'papel') {
      const sq = squad && this.catalogByName('squads', squad);
      base = sq ? names(this.childrenOf('squad', sq.id)) : names(byName(this.roles));
      if (sq) return base; // squad cadastrado: só os papéis dele
    } else if (key === 'nivel') {
      const cg = cargo && this.catalogByName('cargos', cargo);
      base = cg ? names(this.childrenOf('cargo', cg.id)) : names(byName(this.levels));
      if (cg) return base;
    } else base = [];
    const seen = new Set(base.map((n) => n.toLocaleLowerCase('pt-BR')));
    return [...base, ...used(key).filter((n) => !seen.has(n.toLocaleLowerCase('pt-BR'))).sort((a, b) => collator.compare(a, b))];
  };
}

PEOPLE_HOOKS.catalogs = CATALOG_SANITIZE;
