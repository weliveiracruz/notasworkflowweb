// Notas Workflow Web - Candidatos (sem DOM): contatos e impressões de entrevista, com etapa,
// cargo e nível. O cargo é o de Pessoas > Cargos; nos dados e no .md o campo continua com o nome antigo
// (profile, "perfil:"), para nenhum arquivo mudar e as versões anteriores continuarem lendo. Ficam separados do time (pasta candidatos/) e fora da busca, da Home, das
// contagens e da exportação. Ao virar Contratado, a pessoa é criada em Pessoas, tipo Time.

import { newId, cleanText, isValidId, isoOr, MAX_NAME, MAX_CONTENT, PEOPLE_HOOKS } from './model.js';
import { fold } from './search.js';
import { escapeHtml } from './markup.js';
import { settleExtras, unknownValue } from './unknown.js';
import { cleanComments, checkedContent, mergeComments, stampOf, stampText, okStamp } from './comments.js';

/** Etapas: [id, nome na tela, palavra no .md]. */
export const STAGES = [
  ['contact', 'Guardar contato', 'guardar-contato'],
  ['waiting', 'Aguardando entrevista', 'aguardando-entrevista'],
  ['approved', 'Aprovado em entrevista', 'aprovado-em-entrevista'],
  ['offer', 'Proposta', 'proposta'],
  ['hired', 'Contratado', 'contratado'],
  ['rejected', 'Reprovado em entrevista', 'reprovado-em-entrevista'],
];
export const stageName = (id) => (STAGES.find(([k]) => k === id) || STAGES[0])[1];
export const stageToFile = (id) => (STAGES.find(([k]) => k === id) || STAGES[0])[2];
function findStage(v) {
  const t = fold(String(v || '')).trim().replace(/[\s_]+/g, '-');
  return STAGES.find(([k, name, file]) => k === t || file === t || fold(name).replace(/\s+/g, '-') === t);
}
export const stageKnown = (v) => Boolean(findStage(v));
export const cleanStage = (v) => (findStage(v) || ['contact'])[0];
export const NO_VALUE = '__sem-valor__';

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const field = (v) => cleanText(typeof v === 'string' ? v : '', MAX_NAME);
const same = (a, b) => fold(String(a || '')).trim() === fold(String(b || '')).trim();
export const digits = (v) => String(v || '').replace(/\D/g, '');
export const isEmail = (v) => /^[^\s@<>()",;:]+@[^\s@<>()",;:.]+(\.[^\s@<>()",;:.]+)+$/.test(String(v || '').trim());
export const byCandidate = (a, b) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);

/**
 * O histórico: anotações com data e a etapa daquele momento, numa seção do .md do candidato, com as mesmas
 * regras dos comentários das notas. A etapa vai no comentário do subtítulo; uma não reconhecida fica em meta.
 */
const stageIn = (more) => { const m = /(?:^|;)\s*etapa:\s*([^;]+)/.exec(more); return m && stageKnown(m[1]) ? { stage: cleanStage(m[1]) } : {}; };
export const HISTORY = {
  key: 'history', title: '## Histórico', re: /^##\s+Hist[óo]rico\s*$/m, other: '(outra versão desta anotação)',
  own: (part) => Boolean(stageIn(part).stage), read: stageIn,
  write: (c) => (c.stage ? [`etapa: ${stageToFile(c.stage)}`] : []),
  clean: (c) => (stageKnown(c.stage) ? { stage: cleanStage(c.stage) } : {}),
};
export const historyOf = (c) => (c && c.history) || [];
/** "27/12/2026 às 14:30, Aguardando entrevista" */
export const historyTitle = (e) => (e.stage ? `${stampText(e.at)}, ${stageName(e.stage)}` : stampText(e.at));
export const mergeHistory = (winner, loser) => mergeComments(winner, loser, HISTORY);
function withHistory(c, list) {
  const { history, ...rest } = c;
  const clean = cleanComments(list, HISTORY);
  return clean.length ? { ...rest, history: clean } : rest;
}
/** A etapa em que o candidato estava nessa hora, ou '' se não dá para saber. */
export function stageAtTime(c, at) {
  if (stampOf(Date.parse(c.stageAt)) <= at) return unknownValue(c, 'stage') ? '' : c.stage;
  return (historyOf(c).filter((e) => e.at <= at && e.stage).pop() || { stage: '' }).stage;
}

export function sanitizeCandidate(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const name = field(raw.name);
  if (!name) return null;
  const createdAt = isoOr(raw.createdAt, now);
  const history = cleanComments(raw.history, HISTORY);
  return {
    id: raw.id,
    name,
    phone: field(raw.phone),
    email: field(raw.email),
    profile: field(raw.profile),
    level: field(raw.level),
    stage: cleanStage(raw.stage),
    stageAt: isoOr(raw.stageAt, createdAt),
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, MAX_CONTENT) : '',
    personId: isValidId(raw.personId) ? raw.personId : null,
    createdAt,
    updatedAt: isoOr(raw.updatedAt, createdAt),
    updatedBy: cleanText(raw.updatedBy, MAX_NAME),
    ...(history.length ? { history } : {}),
  };
}
export function sanitizeProfile(raw, now) {
  if (!raw || typeof raw !== 'object' || !isValidId(raw.id)) return null;
  const name = field(raw.name);
  return name ? { id: raw.id, name, createdAt: isoOr(raw.createdAt, now), updatedAt: isoOr(raw.updatedAt, now) } : null;
}

/**
 * Candidatos em ordem alfabética. stage: '' (em andamento: sem contratados e reprovados), 'all' ou
 * uma etapa. q: nome, e-mail ou telefone (com ou sem traço e espaço).
 */
export function listCandidates(list, { stage = '', profile = '', level = '', q = '' } = {}) {
  const text = fold(q).trim();
  const num = /^[\d\s().+-]+$/.test(q) ? digits(q) : '';
  const pick = (v, want) => !want || (want === NO_VALUE ? !v : same(v, want));
  return list
    .filter((c) => (stage === 'all' ? true : stage ? c.stage === stage : c.stage !== 'hired' && c.stage !== 'rejected'))
    .filter((c) => pick(c.profile, profile) && pick(c.level, level))
    .filter((c) => !text || fold(c.name).includes(text) || fold(c.email).includes(text) || (num && digits(c.phone).includes(num)))
    .sort(byCandidate);
}

const samePhone = (a, b) => {
  const x = digits(a);
  const y = digits(b);
  if (x.length < 8 || y.length < 8) return false;
  return x.endsWith(y) || y.endsWith(x); // com ou sem DDD e código do país
};

export function installCandidates(Store, StoreError) {
  const P = Store.prototype;
  for (const k of ['candidates', 'candidateProfiles']) Object.defineProperty(P, k, { configurable: true, get() { if (!Array.isArray(this.data[k])) this.data[k] = []; return this.data[k]; } });
  const emit = (store, ids) => store.emit({ type: 'candidates-changed', ids, lanes: [] });

  P.getCandidate = function getCandidate(id) { return this.candidates.find((c) => c.id === id) || null; };
  P.candidateOfPerson = function candidateOfPerson(personId) { return this.candidates.find((c) => c.personId === personId) || null; };

  function put(store, next) {
    const v = { ...next, updatedAt: store.now(), updatedBy: cleanText(store.device, MAX_NAME) };
    const i = store.candidates.findIndex((c) => c.id === v.id);
    if (i === -1) store.candidates.push(v); else store.candidates[i] = v;
    emit(store, [v.id]);
    return v;
  }
  function drop(store, id) {
    store.data.candidates = store.candidates.filter((c) => c.id !== id);
    store.data.deleted.push({ id, kind: 'candidate', deletedAt: store.now() });
  }

  // ---- perfis ------------------------------------------------------------------------------
  P.createProfile = function createProfile(name) {
    const clean = field(name);
    if (!clean) throw new StoreError('Digite o nome do perfil');
    const existing = this.candidateProfiles.find((p) => same(p.name, clean));
    if (existing) return { item: existing, existing: true };
    const now = this.now();
    const item = { id: newId(), name: clean, createdAt: now, updatedAt: now };
    this.candidateProfiles.push(item);
    emit(this, []);
    return { item, existing: false };
  };
  // ---- cargo ------------------------------------------------------------------------------
  /** O cargo do candidato: {name, known}. known: está em Pessoas > Cargos (sem contar acento e maiúscula). */
  P.candidateCargo = function candidateCargo(value) {
    const cargo = value ? this.catalogByName('cargos', value) : null;
    return { name: cargo ? cargo.name : value || '', known: Boolean(cargo) };
  };
  /** Para o filtro: os cargos cadastrados e, depois, os escritos nos candidatos que não estão em Cargos. */
  P.candidateCargoNames = function candidateCargoNames() {
    const odd = new Map();
    for (const c of this.candidates) if (c.profile && !this.candidateCargo(c.profile).known) odd.set(fold(c.profile), c.profile);
    return [...this.cargos.map((c) => c.name).sort(collator.compare), ...[...odd.values()].sort(collator.compare)];
  };
  /** Cargo renomeado em Pessoas: os candidatos dele acompanham. */
  P.renameCargoInCandidates = function renameCargoInCandidates(oldName, newName) {
    const moved = this.candidates.filter((c) => c.profile && same(c.profile, oldName) && c.profile !== newName);
    for (const c of moved) put(this, { ...c, profile: newName });
    return moved.length;
  };

  /** Lista de perfis de antes de o cargo tomar o lugar deles: só continua guardada em _perfis.md. */
  P.profileNames = function profileNames() {
    const seen = new Map();
    for (const v of [...this.candidateProfiles.map((p) => p.name), ...this.candidates.map((c) => c.profile)]) if (v && !seen.has(fold(v))) seen.set(fold(v), v);
    return [...seen.values()].sort(collator.compare);
  };
  P.candidateLevels = function candidateLevels() {
    const seen = new Map();
    for (const v of [...(this.data.levels || []).map((l) => l.name), ...this.candidates.map((c) => c.level)]) if (v && !seen.has(fold(v))) seen.set(fold(v), v);
    return [...seen.values()];
  };

  // ---- candidatos --------------------------------------------------------------------------
  /** Outro candidato com o mesmo e-mail ou telefone, ou null. */
  P.sameContact = function sameContact({ email = '', phone = '' }, exceptId = null) {
    const c = this.candidates.find((x) => x.id !== exceptId && ((email.trim() && same(x.email, email)) || samePhone(x.phone, phone)));
    return c ? { candidate: c, by: email.trim() && same(c.email, email) ? 'e-mail' : 'telefone' } : null;
  };

  P.createCandidate = function createCandidate(fields) {
    if (!field(fields.name)) throw new StoreError('Digite o nome do candidato');
    const now = this.now();
    // Contratado cria a pessoa: passa por setCandidateStage.
    const c = sanitizeCandidate({ ...fields, id: newId(), stage: fields.stage === 'hired' ? 'contact' : fields.stage, stageAt: now, createdAt: now, updatedAt: now }, now);
    const saved = put(this, c);
    this.pushUndo(`Candidato ${saved.name} removido`, () => { drop(this, saved.id); emit(this, [saved.id]); });
    return saved;
  };

  P.updateCandidate = function updateCandidate(id, fields) {
    const cur = this.getCandidate(id);
    if (!cur) throw new StoreError('Este candidato foi excluído.');
    const next = { ...cur };
    if ('name' in fields) { next.name = field(fields.name); if (!next.name) throw new StoreError('Digite o nome do candidato'); }
    for (const k of ['phone', 'email', 'profile', 'level']) if (k in fields) next[k] = field(fields[k]);
    if ('notes' in fields) next.notes = String(fields.notes || '').slice(0, MAX_CONTENT);
    if (['name', 'phone', 'email', 'profile', 'level', 'notes'].every((k) => next[k] === cur[k])) return cur;
    return put(this, next);
  };

  /** Pessoas com o mesmo nome no Time (a ativa primeiro), para perguntar antes de contratar. */
  P.teamNamesake = function teamNamesake(name) {
    const list = this.people.filter((p) => (p.kind || 'team') === 'team' && same(p.name, name));
    return list.find((p) => !p.archivedAt) || list[0] || null;
  };

  /**
   * Muda a etapa, com Desfazer. Contratado: cria a pessoa no Time uma vez só (ou usa usePersonId).
   * Devolve {candidate, person, created, left}; left: a pessoa que continua no Time ao sair de Contratado.
   */
  P.setCandidateStage = function setCandidateStage(id, stage, { usePersonId = null } = {}) {
    const cur = this.getCandidate(id);
    if (!cur) throw new StoreError('Este candidato foi excluído.');
    if (cur.stage === stage) return { candidate: cur, person: null, created: false, left: null };
    let person = null;
    let created = false;
    let reactivated = null;
    if (stage === 'hired') {
      person = (usePersonId && this.getPerson(usePersonId)) || (cur.personId && this.getPerson(cur.personId)) || null;
      if (!person) {
        person = this.createPerson({ name: cur.name, kind: 'team', nivel: cur.level, cargo: this.candidateCargo(cur.profile).name }).person;
        created = true;
      } else if (person.archivedAt) { reactivated = person; person = this.reactivatePerson(person.id); }
    }
    // O histórico registra a mudança; Desfazer a tira.
    const from = unknownValue(cur, 'stage') || stageName(cur.stage);
    const entry = { id: newId(), at: stampOf(this.clock()), device: this.device, stage, content: `<p>${escapeHtml(`Mudou de ${from} para ${stageName(stage)}.`)}</p>` };
    const candidate = put(this, withHistory(settleExtras(cur, { ...cur, stage, stageAt: this.now(), personId: person ? person.id : cur.personId }), [...historyOf(cur), entry]));
    this.pushUndo(`${cur.name}: ${stageName(cur.stage)}`, () => {
      const now = this.getCandidate(id);
      if (now) put(this, withHistory({ ...now, stage: cur.stage, stageAt: cur.stageAt, personId: cur.personId, ...(cur.extras ? { extras: cur.extras } : {}) }, historyOf(now).filter((e) => e.id !== entry.id)));
      if (reactivated && this.getPerson(reactivated.id)) this.archivePersonQuiet(reactivated);
      // A pessoa criada agora sai do Time; se já ganhou anotações ou assuntos, fica, para nada se perder.
      const p = created ? this.getPerson(person.id) : null;
      if (p && !this.annotations.some((a) => a.personId === p.id) && !(p.agenda || []).length) {
        this.data.people = this.data.people.filter((x) => x.id !== p.id);
        this.personById.delete(p.id);
        this.data.deleted.push({ id: p.id, kind: 'person', deletedAt: this.now() });
        this.emit({ type: 'people-changed', ids: [p.id] });
      }
    });
    return { candidate, person, created, left: cur.stage === 'hired' && cur.personId ? this.getPerson(cur.personId) : null };
  };
  P.archivePersonQuiet = function archivePersonQuiet(before) {
    const p = this.getPerson(before.id);
    return this.replacePerson({ ...p, archivedAt: before.archivedAt, updatedAt: this.now() });
  };

  // ---- histórico ---------------------------------------------------------------------------
  const must = (store, id) => { const c = store.getCandidate(id); if (!c) throw new StoreError('Este candidato foi excluído.'); return c; };
  const textOf = (html) => checkedContent(html, StoreError, { empty: 'Escreva a anotação.', name: 'A anotação' });
  const timeOf = (store, at) => {
    const bad = (msg) => { const e = new StoreError(msg); e.field = 'at'; throw e; };
    if (!okStamp(at)) bad('Digite a data e a hora. Exemplo: 27/12/2026 e 14:30.');
    if (at > stampOf(store.clock())) bad('A data e a hora não podem ser depois de agora.');
    return at;
  };
  /** Nova anotação no histórico. at: "2026-12-27 14:30"; sem ele, agora. */
  P.addHistory = function addHistory(id, html, { at = null } = {}) {
    const cur = must(this, id);
    const content = textOf(html);
    const when = at === null ? stampOf(this.clock()) : timeOf(this, at);
    const e = { id: newId(), at: when, device: this.device, stage: stageAtTime(cur, when), content };
    const next = put(this, withHistory(cur, [...historyOf(cur), e]));
    this.pushUndo('Anotação removida do histórico', () => { const c = this.getCandidate(id); if (c) put(this, withHistory(c, historyOf(c).filter((x) => x.id !== e.id))); });
    return next.history.find((x) => x.id === e.id);
  };
  /** Muda o texto e, se vier at, a data. A etapa continua a do momento em que foi escrita. */
  P.updateHistory = function updateHistory(id, entryId, html, { at = null } = {}) {
    const cur = historyOf(must(this, id)).find((e) => e.id === entryId);
    if (!cur) throw new StoreError('Esta anotação foi excluída.');
    const content = textOf(html);
    const when = at === null || at === cur.at ? cur.at : timeOf(this, at);
    if (content === cur.content && when === cur.at) return cur;
    const set = (patch) => { const c = this.getCandidate(id); return c ? put(this, withHistory(c, historyOf(c).map((e) => (e.id === entryId ? { ...e, ...patch, updatedAt: this.now() } : e)))) : null; };
    const next = set({ content, at: when });
    this.pushUndo('Anotação voltou ao que era antes', () => set({ content: cur.content, at: cur.at }));
    return next.history.find((e) => e.id === entryId);
  };
  P.removeHistory = function removeHistory(id, entryId) {
    const c = must(this, id);
    const list = historyOf(c);
    const i = list.findIndex((e) => e.id === entryId);
    if (i === -1) return null;
    put(this, withHistory(c, list.filter((e) => e.id !== entryId)));
    this.pushUndo(`Anotação de ${stampText(list[i].at)} de volta`, () => {
      const now = this.getCandidate(id);
      if (!now) return;
      const l = historyOf(now).filter((e) => e.id !== entryId);
      l.splice(Math.min(i, l.length), 0, list[i]);
      put(this, withHistory(now, l));
    });
    return list[i];
  };

  /** Exclui para a Lixeira (30 dias) ou de vez (forever: sem Lixeira e sem Desfazer). */
  P.deleteCandidate = function deleteCandidate(id, { forever = false } = {}) {
    const cur = this.getCandidate(id);
    if (!cur) throw new StoreError('Este candidato foi excluído.');
    drop(this, id);
    if (!forever) {
      this.data.trash.push({ kind: 'candidate', item: cur, children: [], deletedAt: this.now() });
      this.pushUndo(`Candidato restaurado: ${cur.name}`, () => this.restoreFromTrash(id));
    }
    emit(this, [id]);
    return cur;
  };
}

PEOPLE_HOOKS.sanitizeCandidate = sanitizeCandidate;
PEOPLE_HOOKS.sanitizeProfile = sanitizeProfile;
