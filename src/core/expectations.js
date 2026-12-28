// Notas Workflow Web - o que se espera de cada nível. Sem DOM. As expectativas são do cargo com o
// nível (o mesmo nível em dois cargos pode pedir coisas diferentes) e ficam em
// pessoas/_expectativas.md. A situação de cada pessoa e os exemplos ficam na própria pessoa
// (person.growth), pelo id da expectativa: reescrever o texto não apaga o que foi marcado.

import { newId, cleanText, isValidId, isoOr, MAX_TASK, PEOPLE_HOOKS } from './model.js';
import { hash } from './vault.js';
import { fold } from './search.js';
import { lineTail, attachLine, settleExtras, cleanExtras } from './unknown.js';

export const EXPECTATIONS_FILE = '_expectativas.md';
const MAX_PER_LEVEL = 200;
/** Situação de uma expectativa: [id, nome na tela, palavra no arquivo]. */
export const GROWTH_STATES = [['', 'Ainda não avaliado', ''], ['doing', 'Em desenvolvimento', 'desenvolvendo'], ['ok', 'Atende', 'atende']];
export const growthName = (id) => (GROWTH_STATES.find(([k]) => k === (id || '')) || GROWTH_STATES[0])[1];
const cleanState = (v) => (GROWTH_STATES.find(([k, , f]) => k && (k === v || f === v)) || [''])[0];

const text = (v) => cleanText(String(v || '').replace(/<!--|-->/g, ' '), MAX_TASK);
const same = (a, b) => fold(String(a || '')).trim() === fold(String(b || '')).trim();
const byOrder = (a, b) => a.order - b.order || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);

/** Depois de SR a carreira se divide, e o próximo nível é escolhido em cada pessoa: [id, nome na tela e no .md]. */
export const NEXT_LEVELS = [['coord', 'Coordenador'], ['spec', 'Spec']];
export const nextLevelName = (id) => (NEXT_LEVELS.find(([k]) => k === id) || ['', ''])[1];
/** Id ou nome (sem diferenciar maiúsculas e acentos); o resto vira '' (nada escolhido). */
export const cleanNextLevel = (v) => (typeof v === 'string' && v.trim() ? (NEXT_LEVELS.find((names) => names.some((n) => same(n, v))) || [''])[0] : '');
/** SR, Sr., Sênior ou Senior: o nível em que o próximo é escolhido. */
export const isSeniorLevel = (name) => /^(sr\.?|senior)$/.test(fold(String(name || '')).trim());

export function sanitizeExpectation(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id) || !isValidId(raw.cargoId) || !isValidId(raw.levelId)) return null;
  const t = text(raw.text);
  if (!t) return null;
  return { id: raw.id, cargoId: raw.cargoId, levelId: raw.levelId, text: t, order: Number.isFinite(raw.order) ? raw.order : 0, createdAt: isoOr(raw.createdAt, now), updatedAt: isoOr(raw.updatedAt, now) };
}

// ---- situações e exemplos da pessoa -----------------------------------------------------------

/** {idDaExpectativa: {state, examples: [idDaAnotação]}}, só o que foi marcado. */
export function cleanGrowth(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, g] of Object.entries(raw)) {
    if (!isValidId(id) || !g || typeof g !== 'object') continue;
    const state = cleanState(g.state);
    const examples = Array.isArray(g.examples) ? [...new Set(g.examples.filter(isValidId))] : [];
    // Situação que esta versão não conhece: fica escrita como veio até outra ser escolhida.
    const raw = state ? '' : cleanText(typeof g.raw === 'string' && g.raw ? g.raw : typeof g.state === 'string' ? g.state : '', 100);
    if (state || examples.length || raw) out[id] = { state, examples, ...(raw ? { raw } : {}) };
  }
  return out;
}
export const hasGrowth = (g) => Boolean(g && Object.keys(g).length);
const rows = (g) => Object.keys(g).sort().map((id) => [id, (GROWTH_STATES.find(([k]) => k === g[id].state) || [])[2] || g[id].raw || '', ...g[id].examples]);
/** Linha do cabeçalho do _pessoa.md: [["id", "atende", "anotação", …], …]. */
export const growthToFile = (g) => JSON.stringify(rows(g));
export const growthFromFile = (v) => (Array.isArray(v) ? cleanGrowth(Object.fromEntries(v.filter(Array.isArray).map(([id, state, ...examples]) => [String(id), { state, examples }]))) : {});
export const growthCheck = (g) => (hasGrowth(g) ? [`expectativas ${growthToFile(g)}`] : []);

/** Pessoa mudada nos dois computadores: o que só existe do outro lado também fica. */
export function mergeGrowth(winner, loser) {
  if (!hasGrowth(loser.growth)) return winner;
  const out = { ...(winner.growth || {}) };
  let changed = false;
  for (const [id, g] of Object.entries(loser.growth)) if (!out[id]) { out[id] = g; changed = true; }
  return changed ? { ...winner, growth: out } : winner;
}

// ---- _expectativas.md -------------------------------------------------------------------------

const check = (t, i) => hash(['expectativa', t, i].join('\u0001'));

/** Texto do arquivo, ou null quando não há nenhuma expectativa (o arquivo não é criado). */
export function expectationsFile(snap) {
  const list = snap.expectations || [];
  if (!list.length) return null;
  const cargos = new Map((snap.cargos || []).map((c) => [c.id, c]));
  const levels = new Map((snap.levels || []).map((l) => [l.id, l]));
  const lines = ['# O que se espera de cada nível', '', '<!-- Notas Workflow: "## " é um cargo, "### " é um nível dele e cada "- " é uma expectativa. Pode editar aqui; o comentário no fim de cada linha identifica o item. -->', ''];
  const cargoIds = [...(snap.cargos || []).map((c) => c.id), ...new Set(list.map((e) => e.cargoId).filter((id) => !cargos.has(id)))];
  for (const cid of cargoIds) {
    const mine = list.filter((e) => e.cargoId === cid);
    if (!mine.length) continue;
    const cargo = cargos.get(cid);
    lines.push(`## ${cargo ? cargo.name : 'Cargo excluído'} <!-- id: ${cid} -->`, '');
    const order = cargo ? cargo.levelIds : [];
    for (const lid of [...order, ...new Set(mine.map((e) => e.levelId).filter((id) => !order.includes(id)))]) {
      const here = mine.filter((e) => e.levelId === lid).sort(byOrder);
      if (!here.length) continue;
      const level = levels.get(lid);
      lines.push(`### ${level ? level.name : 'Nível excluído'} <!-- id: ${lid} -->`, '');
      here.forEach((e, i) => lines.push(`- ${e.text} <!-- id: ${e.id}; atualizado: ${e.updatedAt}; criado: ${e.createdAt}; verificacao: ${check(e.text, i)}${lineTail(e)} -->`));
      lines.push('');
    }
  }
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

/** Lê o arquivo. cargos e levels: as listas já lidas (para títulos escritos por fora, sem id). */
export function readExpectationsFile(f, { cargos = [], levels = [], prev = null, now = Date.now() } = {}) {
  if (!f) return { list: [], deleted: [] };
  const fileTime = new Date(Number(f.mtime) || now).toISOString();
  const list = [];
  const ids = new Set();
  let cargoId = null;
  let levelId = null;
  let i = 0;
  const split = (s) => {
    const m = /<!--([\s\S]*?)-->\s*$/.exec(s);
    const meta = {};
    if (m) for (const part of m[1].split(';')) { const k = part.indexOf(':'); if (k > 0) meta[part.slice(0, k).trim()] = part.slice(k + 1).trim(); }
    return { name: text(m ? s.slice(0, m.index) : s), meta, has: Boolean(m), comment: m ? m[1] : '' };
  };
  const find = (p, all) => (isValidId(p.meta.id) ? p.meta.id : (all.find((x) => same(x.name, p.name)) || {}).id || null);
  for (const raw of String(f.text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (/^##\s+/.test(line)) { cargoId = find(split(line.replace(/^##\s+/, '')), cargos); levelId = null; continue; }
    if (/^###\s+/.test(line)) { levelId = find(split(line.replace(/^###\s+/, '')), levels); i = list.filter((e) => e.cargoId === cargoId && e.levelId === levelId).length; continue; }
    if (!/^[-*+]\s+/.test(line) || !cargoId || !levelId) continue;
    const p = split(line.replace(/^[-*+]\s+/, ''));
    if (!p.name) continue;
    let id = isValidId(p.meta.id) && !ids.has(p.meta.id) ? p.meta.id : `ex-${hash(`${cargoId}|${levelId}|${fold(p.name)}`)}`;
    while (ids.has(id)) id = `ex-${hash(id)}`;
    ids.add(id);
    let updatedAt = isoOr(p.meta.atualizado, fileTime);
    const item = { id };
    const other = attachLine(item, p.comment, p.meta);
    if (!p.has) updatedAt = fileTime;
    else if (other || p.meta.verificacao !== check(p.name, i)) updatedAt = new Date(Math.max(Date.parse(updatedAt) + 1, Number(f.mtime) || 0)).toISOString();
    list.push({ ...item, cargoId, levelId, text: p.name, order: i, createdAt: isoOr(p.meta.criado, updatedAt), updatedAt });
    i += 1;
  }
  const gone = prev ? [...prev].filter((id) => !ids.has(id)) : [];
  const deleted = gone.length > 20 && gone.length > prev.size * 0.5 ? [] : gone.map((id) => ({ id, kind: 'expectation', deletedAt: new Date(now).toISOString() }));
  return { list, deleted };
}

// ---- operações -----------------------------------------------------------------------------------

export function installExpectations(Store, StoreError) {
  const P = Store.prototype;
  Object.defineProperty(P, 'expectations', { configurable: true, get() { if (!Array.isArray(this.data.expectations)) this.data.expectations = []; return this.data.expectations; } });
  const emit = (store, ids = []) => store.emit({ type: 'expectations-changed', ids, lanes: [] });
  const swap = (store, next) => { store.data.expectations = store.expectations.map((e) => (e.id === next.id ? next : e)); };

  P.expectationsOf = function expectationsOf(cargoId, levelId) {
    return this.expectations.filter((e) => e.cargoId === cargoId && e.levelId === levelId).sort(byOrder);
  };
  P.addExpectation = function addExpectation(cargoId, levelId, value) {
    const t = text(value);
    if (!t) throw new StoreError('Digite a expectativa.');
    const list = this.expectationsOf(cargoId, levelId);
    if (list.length >= MAX_PER_LEVEL) throw new StoreError(`Cada nível pode ter até ${MAX_PER_LEVEL} expectativas.`);
    const now = this.now();
    const e = { id: newId(), cargoId, levelId, text: t, order: list.length ? list[list.length - 1].order + 1 : 0, createdAt: now, updatedAt: now };
    this.expectations.push(e);
    emit(this, [e.id]);
    this.pushUndo(`Expectativa removida: ${t}`, () => drop(this, e.id));
    return e;
  };
  function drop(store, id) {
    store.data.expectations = store.expectations.filter((e) => e.id !== id);
    store.data.deleted.push({ id, kind: 'expectation', deletedAt: store.now() });
    emit(store, [id]);
  }
  function back(store, items) {
    const ids = new Set(items.map((e) => e.id));
    store.data.deleted = store.data.deleted.filter((t) => !ids.has(t.id));
    store.data.expectations = [...store.expectations.filter((e) => !ids.has(e.id)), ...items.map((e) => ({ ...e, updatedAt: store.now() }))];
    emit(store, [...ids]);
  }
  P.renameExpectation = function renameExpectation(id, value) {
    const cur = this.expectations.find((e) => e.id === id);
    const t = text(value);
    if (!cur) throw new StoreError('Esta expectativa foi excluída.');
    if (!t) throw new StoreError('A expectativa não pode ficar vazia.');
    if (t === cur.text) return cur;
    const next = { ...cur, text: t, updatedAt: this.now() };
    swap(this, next);
    emit(this, [id]);
    this.pushUndo(`Expectativa voltou para ${cur.text}`, () => back(this, [cur]));
    return next;
  };
  P.deleteExpectation = function deleteExpectation(id) {
    const cur = this.expectations.find((e) => e.id === id);
    if (!cur) return null;
    drop(this, id);
    this.pushUndo(`Expectativa ${cur.text} voltou`, () => back(this, [cur]));
    return cur;
  };
  P.moveExpectation = function moveExpectation(id, step) {
    const cur = this.expectations.find((e) => e.id === id);
    if (!cur) return -1;
    const list = this.expectationsOf(cur.cargoId, cur.levelId);
    const i = list.indexOf(cur);
    const to = i + step;
    if (to < 0 || to >= list.length) return -1;
    const next = [...list];
    next.splice(to, 0, next.splice(i, 1)[0]);
    const now = this.now();
    // Numera de novo; só muda de data quem mudou de lugar.
    const changed = new Map(next.map((e, k) => [e.id, e.order === k ? e : { ...e, order: k, updatedAt: now }]));
    this.data.expectations = this.expectations.map((e) => changed.get(e.id) || e);
    emit(this, [id]);
    this.pushUndo('Ordem das expectativas voltou', () => back(this, list));
    return to;
  };
  /** Copia as expectativas de outro cargo para os níveis que os dois têm; pula textos repetidos. */
  P.copyExpectations = function copyExpectations(fromId, toId) {
    const to = this.catalogItem('cargos', toId);
    if (!to) throw new StoreError('Este cargo foi excluído.');
    const added = [];
    let skipped = 0;
    const now = this.now();
    for (const e of this.expectations.filter((x) => x.cargoId === fromId).sort(byOrder)) {
      if (!to.levelIds.includes(e.levelId)) { skipped += 1; continue; }
      const here = this.expectationsOf(toId, e.levelId);
      if (here.some((x) => same(x.text, e.text))) continue;
      const n = { ...e, id: newId(), cargoId: toId, order: here.length ? here[here.length - 1].order + 1 : 0, createdAt: now, updatedAt: now };
      this.expectations.push(n);
      added.push(n);
    }
    if (added.length) {
      emit(this, added.map((e) => e.id));
      this.pushUndo('Cópia das expectativas desfeita', () => { for (const e of added) drop(this, e.id); });
    }
    return { added: added.length, skipped };
  };

  /**
   * De que cargo vêm as expectativas do nível escolhido depois de SR: do próprio cargo, se ele tiver
   * esse nível; senão, do cargo de gestão (o chamado Gestor ou, na falta, o que tem Coordenador).
   */
  P.nextLevelTarget = function nextLevelTarget(cargo, choice) {
    const levelIn = (c, id) => { const l = c && c.levelIds.map((x) => this.catalogItem('levels', x)).find((x) => x && same(x.name, nextLevelName(id))); return l ? { cargo: c, level: l } : null; };
    return levelIn(cargo, choice) || levelIn(this.catalogByName('cargos', 'gestor'), choice)
      || levelIn(this.cargos.find((c) => levelIn(c, 'coord')), choice);
  };

  /** Cargo, nível atual, próximo nível e níveis anteriores com algo marcado, para a página da pessoa. */
  P.growthOf = function growthOf(personId) {
    const p = this.getPerson(personId);
    if (!p) return null;
    const cargo = p.cargo ? this.catalogByName('cargos', p.cargo) : null;
    const levels = cargo ? cargo.levelIds.map((id) => this.catalogItem('levels', id)).filter(Boolean) : [];
    const at = p.nivel ? levels.findIndex((l) => same(l.name, p.nivel)) : -1;
    const growth = p.growth || {};
    const part = (c, level) => ({ cargo: c, level, items: this.expectationsOf(c.id, level.id).map((e) => ({ ...e, state: '', examples: [], ...(growth[e.id] || {}) })) });
    const current = at === -1 ? null : part(cargo, levels[at]);
    const choosing = isSeniorLevel(p.nivel);
    const choice = choosing ? p.nextLevel || '' : '';
    const target = choice ? this.nextLevelTarget(cargo, choice) : null;
    const next = choosing ? (target && part(target.cargo, target.level)) : at === -1 || at === levels.length - 1 ? null : part(cargo, levels[at + 1]);
    const shown = new Set([...(current ? current.items : []), ...(next ? next.items : [])].map((e) => e.id));
    // O que já foi marcado em outros níveis (ou em outro cargo) continua guardado e à vista.
    const groups = new Map();
    for (const e of this.expectations) {
      if (shown.has(e.id) || !growth[e.id]) continue;
      const c = this.catalogItem('cargos', e.cargoId);
      const l = this.catalogItem('levels', e.levelId);
      if (c && l) groups.set(`${c.id}|${l.id}`, [c, l]);
    }
    const past = [...groups.values()].map(([c, l]) => { const g = part(c, l); return { ...g, items: g.items.filter((e) => growth[e.id]) }; });
    return { person: p, cargo, current, next, last: !choosing && at !== -1 && at === levels.length - 1, choosing, choice, past };
  };

  function putGrowth(store, personId, id, value) {
    const p = store.getPerson(personId);
    if (!p) throw new StoreError('Pessoa não encontrada.');
    const growth = cleanGrowth({ ...(p.growth || {}), [id]: value });
    const next = { ...p, updatedAt: store.now() };
    if (hasGrowth(growth)) next.growth = growth; else delete next.growth;
    return store.replacePerson(next);
  }
  const growthNow = (store, personId, id) => ((store.getPerson(personId) || {}).growth || {})[id] || { state: '', examples: [] };
  P.setGrowthState = function setGrowthState(personId, id, state) {
    const before = growthNow(this, personId, id);
    if ((before.state || '') === state) return;
    putGrowth(this, personId, id, { ...before, state, raw: '' });
    this.pushUndo(`Situação voltou para ${growthName(before.state)}`, () => putGrowth(this, personId, id, { ...growthNow(this, personId, id), state: before.state, raw: before.raw }));
  };
  /** raw: o valor não reconhecido que estava no arquivo, para o Desfazer. */
  function putNextLevel(store, personId, choice, raw = null) {
    const p = store.getPerson(personId);
    if (!p) throw new StoreError('Pessoa não encontrada.');
    const next = { ...p, updatedAt: store.now() };
    if (choice) next.nextLevel = choice; else delete next.nextLevel;
    const out = settleExtras(p, next);
    if (raw) out.extras = cleanExtras({ ...out.extras, values: [...((out.extras || {}).values || []), raw] });
    return store.replacePerson(out);
  }
  /** O próximo nível de quem está em SR ('' limpa). Não muda o Cargo nem o Nível da pessoa. */
  P.setNextLevel = function setNextLevel(personId, value) {
    const p = this.getPerson(personId);
    if (!p) throw new StoreError('Pessoa não encontrada.');
    const choice = cleanNextLevel(value);
    const before = p.nextLevel || '';
    if (before === choice) return p;
    const raw = ((p.extras || {}).values || []).find((v) => v.k === 'nextLevel') || null;
    const out = putNextLevel(this, personId, choice);
    this.pushUndo(before ? `Próximo nível voltou para ${nextLevelName(before)}` : 'Próximo nível voltou para a escolher', () => putNextLevel(this, personId, before, raw));
    return out;
  };
  P.setGrowthExamples = function setGrowthExamples(personId, id, examples) {
    const before = growthNow(this, personId, id);
    putGrowth(this, personId, id, { ...before, examples });
    this.pushUndo('Exemplos voltaram', () => putGrowth(this, personId, id, { ...growthNow(this, personId, id), examples: before.examples }));
  };
}

PEOPLE_HOOKS.sanitizeExpectation = sanitizeExpectation;
