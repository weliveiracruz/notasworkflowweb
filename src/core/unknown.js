// Notas Workflow Web - o que esta versão não conhece nos arquivos (sem DOM). Uma versão mais nova,
// ou a própria pessoa num editor de texto, pode escrever campos, valores, seções e linhas que não
// existem aqui. Nada disso é interpretado: fica guardado como texto e volta igual ao arquivo.
//
//   item.extras (só existe quando há algo)
//     head     linhas do cabeçalho com campos desconhecidos, como estavam
//     values   valores desconhecidos de campos conhecidos: {f: campo, k: propriedade, raw, as}
//     before, after   texto do corpo do _pessoa.md, _pasta.md ou _caderno.md além do padrão
//     meta     dados desconhecidos no comentário do fim da linha (nas listas)
//     kids     comentários nas linhas de papéis e níveis dentro de um squad ou cargo
//     json     propriedades desconhecidas de um item guardado em JSON (Lixeira, só navegador)
//   data.unknown[pasta]   o que é do arquivo inteiro: chaves do controle, marcas e linhas soltas
//
// Regra para campos novos: a fórmula de "verificacao" está congelada. Um campo criado daqui para a
// frente não entra nela: entra em "verificacao_extras" (extrasHash, sobre o texto das linhas), que
// qualquer versão consegue conferir sem entender o campo. E DATA_VERSION sobe.

import { hash } from './hash.js';

/** Formato dos dados que esta versão entende (o "versao" do _controle.json). */
export const DATA_VERSION = 6;

/**
 * Campos criados depois que a fórmula de "verificacao" foi congelada (25/12/2026): conhecidos aqui,
 * mas conferidos pelo texto da linha, em verificacao_extras, como as versões anteriores os veem.
 */
const ADDED = new Set(['aniversario', 'proximo_nivel']);
// Nas notas, prioridade é nova; nos projetos, o campo de mesmo nome sempre esteve na verificacao.
const NOTE_ADDED = new Set(['prioridade']);
const addedIn = (note) => (note ? NOTE_ADDED : ADDED);
const isNote = (item) => Boolean(item && Array.isArray(item.tags));
const fieldOf = (line) => { const m = FIELD_RE.exec(line); return m ? m[1].toLowerCase() : ''; };

const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);
const isObj = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const FIELD_RE = /^([A-Za-z_][\w-]*)\s*:(.*)$/;
const COMMON = new Set(['verificacao', 'verificacao_extras', 'outros_dados']);

/** Só o que tem a forma certa e não estraga o arquivo (um "---" fecharia o cabeçalho). */
export function cleanExtras(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  const head = strings(raw.head).map((s) => s.replace(/\r\n?/g, '\n')).filter((s) => !/^---/m.test(s));
  if (head.length) out.head = head;
  const values = (Array.isArray(raw.values) ? raw.values : []).filter((v) => isObj(v) && [v.f, v.k, v.raw].every((x) => typeof x === 'string' && x && !/[\r\n]/.test(x)) && FIELD_RE.test(`${v.f}:`))
    .map((v) => ({ f: v.f, k: v.k, raw: v.raw, as: typeof v.as === 'string' ? v.as : null }));
  if (values.length) out.values = values;
  for (const k of ['before', 'after']) if (typeof raw[k] === 'string' && raw[k].trim()) out[k] = raw[k];
  const meta = cleanMeta(raw.meta);
  if (meta.length) out.meta = meta;
  if (isObj(raw.kids)) {
    const kids = Object.entries(raw.kids).filter(([, v]) => typeof v === 'string' && /^<!--(?:(?!-->)[^\r\n])*-->$/.test(v));
    if (kids.length) out.kids = Object.fromEntries(kids);
  }
  if (isObj(raw.json) && Object.keys(raw.json).length) out.json = raw.json;
  return Object.keys(out).length ? out : null;
}

export const cleanMeta = (v) => strings(v).map((s) => s.trim()).filter((s) => s && !/[;\r\n]|<!--|-->/.test(s));

// ---- cabeçalho ---------------------------------------------------------------------------------

/**
 * O que o cabeçalho tem de desconhecido, ou null. known: Set dos campos do tipo de arquivo.
 * enums: {campo: [propriedade, (valor) => reconhece?]}, para os valores.
 */
export function headExtras(text, known, enums = {}) {
  const t = String(text || '').replace(/^\ufeff/, '');
  if (!/^---\r?\n/.test(t)) return null;
  const src = t.includes('\r') ? t.replace(/\r\n?/g, '\n') : t;
  const end = src.indexOf('\n---', 3);
  if (end === -1) return null;
  const added = addedIn(!known.has('tipo')); // só o arquivo de nota não tem o campo tipo
  const head = [];
  const all = []; // o que conta em verificacao_extras, na ordem do arquivo
  const values = [];
  let json = null;
  let open = false; // a linha anterior é de um campo desconhecido: as recuadas são dele
  for (const line of src.slice(4, end).split('\n')) {
    const m = FIELD_RE.exec(line);
    if (!m) {
      if (!line.trim()) continue;
      if (/^\s|^-\s/.test(line)) { if (open) { head[head.length - 1] += `\n${line}`; all[all.length - 1] += `\n${line}`; } continue; }
      head.push(line);
      all.push(line);
      open = false;
      continue;
    }
    const key = m[1].toLowerCase();
    open = !known.has(key) && !COMMON.has(key);
    if (open) { head.push(line); all.push(line); continue; }
    if (added.has(key)) all.push(line);
    if (key === 'outros_dados') { try { const v = JSON.parse(m[2]); if (isObj(v)) json = v; } catch { /* escrito errado à mão */ } }
    const e = enums[key];
    if (!e) continue;
    const raw = m[2].trim();
    const plain = raw.replace(/^(["'])(.*)\1$/, '$2').trim();
    if (plain && !e[1](plain)) values.push({ f: key, k: e[0], raw });
  }
  if (!all.length && !values.length && !json) return null;
  return { ...(head.length ? { head } : {}), ...(values.length ? { values } : {}), ...(json ? { json } : {}), ...(all.length !== head.length ? { all } : {}) };
}

/** Verificação do que é desconhecido: só o texto, sem entender os campos. */
export function extrasHash(x, note = false) {
  const added = addedIn(note);
  // O texto do corpo conta inteiro: a seção conhecida no meio dele pode aparecer e sumir.
  const body = [x.before, x.after].filter(Boolean).join('\n\n');
  const parts = [
    ...(x.values || []).filter((v) => !added.has(v.f)).map((v) => `${v.f}: ${v.raw}`).sort(), ...(x.head || []),
    ...(x.json ? [JSON.stringify(x.json)] : []), ...(body ? [`corpo\u0002${body}`] : []),
  ];
  return parts.length ? hash(parts.join('\u0001')) : '';
}

const lineValue = (lines, f) => { const l = lines.find((x) => x.startsWith(`${f}:`)); return l === undefined ? null : l.slice(f.length + 1).trim(); };
const headLines = (text) => text.slice(4, text.indexOf('\n---', 3)).split('\n');

/**
 * Guarda no item o que foi achado no arquivo (found, de headExtras, mais before e after).
 * file: (item) => texto que a ferramenta escreveria. Devolve true se isso mudou fora da ferramenta.
 */
export function attachExtras(item, found, meta, file) {
  const x = cleanExtras(found);
  const said = typeof meta.verificacao_extras === 'string' ? meta.verificacao_extras : '';
  const now = extrasHash({ ...x, head: (found && found.all) || (x && x.head) }, isNote(item));
  if (!x) return said !== now;
  if (x.values) {
    // O que a ferramenta escreveria no lugar: enquanto o campo continuar assim, vale o texto original.
    const lines = headLines(file({ ...item }));
    x.values = x.values.map((v) => ({ ...v, as: lineValue(lines, v.f) }));
  }
  item.extras = x;
  return said !== now;
}

/** O arquivo com o que era desconhecido de volta no cabeçalho, antes da verificação. */
export function withExtras(text, item) {
  const x = item.extras || {};
  const added = addedIn(isNote(item));
  const end = text.indexOf('\n---', 3);
  const lines = headLines(text);
  if (!(x.head || x.values || x.json || x.before || x.after) && !lines.some((l) => added.has(fieldOf(l)))) return text;
  const add = [];
  const values = [];
  for (const v of x.values || []) {
    const i = lines.findIndex((l) => l.startsWith(`${v.f}:`));
    const now = i === -1 ? null : lines[i].slice(v.f.length + 1).trim();
    if (now !== v.as) continue; // outro valor foi escolhido aqui
    if (i === -1) add.push(`${v.f}: ${v.raw}`); else lines[i] = `${v.f}: ${v.raw}`;
    values.push(v);
  }
  add.push(...(x.head || []));
  if (x.json) add.push(`outros_dados: ${JSON.stringify(x.json)}`);
  const at = lines.findIndex((l) => l.startsWith('verificacao:'));
  lines.splice(at, 0, ...add);
  const h = extrasHash({ ...x, values, head: [...lines.filter((l) => added.has(fieldOf(l))), ...(x.head || [])] }, isNote(item));
  if (h) lines.splice(at + add.length + 1, 0, `verificacao_extras: ${h}`);
  return `---\n${lines.join('\n')}${text.slice(end)}`;
}

/** Valor original de um campo que esta versão não reconhece, para a tela ('' quando não há). */
export function unknownValue(item, key) {
  const v = item && item.extras && (item.extras.values || []).find((x) => x.k === key);
  if (v) return v.raw.replace(/^(["'])(.*)\1$/, '$2');
  const j = item && item.extras && item.extras.json;
  return j && typeof j[key] === 'string' ? j[key] : '';
}

/** Depois de mudar o item: um campo que recebeu outro valor deixa de guardar o original. */
export function settleExtras(prev, next) {
  const x = next.extras;
  if (!x || !(x.values || x.json)) return next;
  const changed = (k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]);
  const values = (x.values || []).filter((v) => !changed(v.k));
  const json = x.json ? Object.fromEntries(Object.entries(x.json).filter(([k]) => !changed(k))) : undefined;
  if (values.length === (x.values || []).length && (!json || Object.keys(json).length === Object.keys(x.json).length)) return next;
  const clean = cleanExtras({ ...x, values, json });
  const out = { ...next };
  if (clean) out.extras = clean; else delete out.extras;
  return out;
}

const blockKey = (s) => { const m = FIELD_RE.exec(s.split('\n')[0]); return m ? m[1].toLowerCase() : s; };

/** O mesmo item mudado nos dois computadores: ficam os campos desconhecidos dos dois. */
export function mergeExtras(winner, loser) {
  const a = winner.extras || {};
  const b = loser.extras;
  if (!b) return winner;
  const head = new Set((a.head || []).map(blockKey));
  const meta = new Set((a.meta || []).map(blockKey));
  const x = cleanExtras({
    ...a,
    head: [...(a.head || []), ...(b.head || []).filter((s) => !head.has(blockKey(s)))],
    meta: [...(a.meta || []), ...(b.meta || []).filter((s) => !meta.has(blockKey(s)))],
    before: a.before || b.before, after: a.after || b.after, kids: { ...b.kids, ...a.kids }, json: { ...b.json, ...a.json },
  });
  return x && JSON.stringify(x) !== JSON.stringify(winner.extras) ? { ...winner, extras: x } : winner;
}

// ---- corpo dos cadastros (_pessoa.md, _pasta.md, _caderno.md) ------------------------------------

/**
 * O texto além do padrão. standard: reconhece a frase da ferramenta. section: título de uma seção
 * conhecida (com os itens "- "), que não entra. Devolve {before, after} do que sobra em volta dela.
 */
export function bodyExtras(body, standard, section = null) {
  const parts = { before: [], after: [] };
  let where = 'before';
  let inside = false;
  let said = false;
  for (const line of String(body || '').replace(/\r\n?/g, '\n').split('\n')) {
    if (!said && standard.test(line)) { said = true; continue; }
    if (section && where === 'before' && section.test(line.trim())) { inside = true; where = 'after'; continue; }
    if (inside) {
      if (/^#{1,6}\s/.test(line.trim())) inside = false;
      else if (!line.trim() || /^[-*+]\s+/.test(line.trim())) { if (parts.after.length) parts.after.push(line); continue; }
    }
    parts[where].push(line);
  }
  const text = (l) => l.join('\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd();
  if (where === 'before') return text(parts.before) ? { after: text(parts.before) } : {};
  const before = text(parts.before);
  const after = text(parts.after);
  return { ...(before ? { before } : {}), ...(after ? { after } : {}) };
}

// ---- listas: "- Nome <!-- id: …; atualizado: …; criado: …; verificacao: … -->" ---------------------

const LINE_KEYS = new Set(['id', 'atualizado', 'criado', 'verificacao', 'verificacao_extras']);

/** Partes do comentário que não são conhecidas ("cor: azul"). */
export function metaParts(comment, known = LINE_KEYS) {
  return cleanMeta(String(comment || '').split(';')).filter((p) => { const i = p.indexOf(':'); return !(i > 0 && known.has(p.slice(0, i).trim())); });
}

const lineHash = (x) => hash([...(x.meta || []), ...Object.entries(x.kids || {}).flat()].join('\u0001'));

/** O fim do comentário da linha, com o que era desconhecido ('' quando não há nada). */
export function lineTail(item) {
  const x = item.extras;
  if (!x || !(x.meta || x.kids)) return '';
  return `${(x.meta || []).map((p) => `; ${p}`).join('')}; verificacao_extras: ${lineHash(x)}`;
}

/** Guarda no item da lista o que o comentário tem de desconhecido. true: mudou fora da ferramenta. */
export function attachLine(item, comment, fields, kids = null) {
  const x = cleanExtras({ meta: metaParts(comment), kids });
  if (!x) return Boolean(fields.verificacao_extras);
  item.extras = x;
  return fields.verificacao_extras !== lineHash(x);
}

const lineId = (line) => { const m = /<!--\s*id:\s*([\w-]+)[^>]*-->\s*$/.exec(line); return m ? m[1] : ''; };

/**
 * Linhas de uma lista que esta versão não entende: [{after: id do item de cima, lines}]. levels: até
 * que nível de título a lista usa (1 nas simples, 2 em squads e cargos, 3 nas expectativas).
 */
export function foreignLines(text, levels = 1) {
  const out = [];
  let after = '';
  let title = false;
  let blanks = 0;
  let open = null;
  for (const raw of String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) { blanks += 1; continue; }
    const h = /^(#{1,6})\s/.exec(line);
    const known = /^[-*+]\s+/.test(line) || /^<!--\s*(?:Notas Workflow:|excluido:)/.test(line)
      || (h && (h[1].length === 1 ? !title : h[1].length <= levels));
    if (known) {
      if (h && h[1].length === 1) title = true;
      const id = lineId(line);
      if (id) after = id;
      // Título com id (cargo e nível, nas expectativas): o que há a mais no comentário dele.
      if (h && levels === 3 && id) { const parts = metaParts(/<!--([\s\S]*?)-->\s*$/.exec(line)[1]); if (parts.length) out.push({ after: id, on: parts }); }
      open = null;
    } else {
      if (!open) { open = { after, lines: [] }; out.push(open); }
      open.lines.push(...Array(blanks).fill(''), raw.trimEnd());
    }
    blanks = 0;
  }
  return out;
}

/** Devolve ao texto da lista as linhas de foreignLines, embaixo do mesmo item (ou no fim). */
export function withForeign(text, list) {
  if (!text || !Array.isArray(list) || !list.length) return text;
  const lines = text.replace(/\n+$/, '').split('\n');
  for (const f of list) {
    const at = f.after ? lines.findIndex((l) => lineId(l) === f.after) : -1;
    if (f.on) { if (at !== -1 && /^#/.test(lines[at])) lines[at] = lines[at].replace(/\s*-->\s*$/, `; ${f.on.join('; ')} -->`); continue; }
    let i;
    if (at !== -1) {
      i = at + 1;
      while (i < lines.length && /^[-*+]\s/.test(lines[i]) && !lineId(lines[i])) i += 1; // os filhos do squad ou cargo
      if (/^#/.test(lines[at]) && i === at + 1 && lines[i] === '') i += 1;
    } else if (!f.after) {
      i = Math.max(1, lines.findIndex((l) => l.startsWith('<!-- Notas Workflow:')) + 1);
    } else i = lines.length;
    const next = lines[i];
    lines.splice(i, 0, ...f.lines, ...(next && /^#/.test(next) ? [''] : []));
  }
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

// ---- _controle.json -----------------------------------------------------------------------------

export const DELETED_KINDS = ['note', 'notebook', 'folder', 'person', 'annotation', 'squad', 'role', 'cargo', 'level', 'company', 'project', 'projectNote', 'release', 'sprint', 'template', 'annotationType', 'projectNoteType', 'expectation', 'candidate', 'candidateProfile'];
export const TRASH_KINDS = ['note', 'notebook', 'folder', 'annotation', 'projectNote', 'candidate'];
const foreignKind = (list) => (t) => isObj(t) && typeof t.kind === 'string' && t.kind !== '' && !list.includes(t.kind);
const intOr = (v, d) => (Number.isInteger(v) && v > 0 ? v : d);
const rest = (o, known) => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([k]) => !known.includes(k)));

/**
 * Separa do controle o que esta versão não entende. sub: {chave: [subchaves conhecidas]}.
 * Devolve {ctl (só o que ela entende), unknown (ou null)}.
 */
export function splitControl(control, known, sub = {}) {
  if (!isObj(control)) return { ctl: {}, unknown: null };
  const ctl = { ...control };
  const u = {};
  const keys = rest(control, ['formato', 'versao', 'versao_minima', ...known]);
  if (Object.keys(keys).length) u.keys = keys;
  for (const [k, list] of Object.entries(sub)) { const r = rest(control[k], list); if (Object.keys(r).length) u.sub = { ...u.sub, [k]: r }; }
  for (const [k, name, kinds] of [['excluidas', 'deleted', DELETED_KINDS], ['lixeira', 'trash', TRASH_KINDS]]) {
    if (!Array.isArray(control[k])) continue;
    const odd = control[k].filter(foreignKind(kinds));
    if (odd.length) { u[name] = odd; ctl[k] = control[k].filter((t) => !odd.includes(t)); }
  }
  if (intOr(control.versao, 1) > 1) u.versao = control.versao;
  if (intOr(control.versao_minima, 1) > DATA_VERSION) u.minimo = control.versao_minima;
  return { ctl, unknown: Object.keys(u).length ? u : null };
}

/** O controle a gravar, com o que era desconhecido de volta. */
export function joinControl(control, u) {
  if (!u) return control;
  const out = { ...control };
  if (u.versao) out.versao = Math.max(out.versao, u.versao);
  if (u.minimo) out.versao_minima = u.minimo;
  for (const [k, v] of Object.entries(u.sub || {})) out[k] = { ...v, ...out[k] };
  if (u.deleted) out.excluidas = [...(out.excluidas || []), ...u.deleted];
  if (u.trash) out.lixeira = [...(out.lixeira || []), ...u.trash];
  return { ...out, ...rest(u.keys, Object.keys(out)) };
}

/** O que uma pasta tem de desconhecido, para data.unknown (ou nada). */
export function areaUnknown(dir, unknown, lines = {}) {
  const l = Object.fromEntries(Object.entries(lines).filter(([, v]) => v.length));
  const u = { ...(unknown || {}), ...(Object.keys(l).length ? { lines: l } : {}) };
  return Object.keys(u).length ? { [dir]: u } : {};
}

/** data.unknown vindo de um JSON: só objetos, por pasta. */
export function cleanUnknown(raw) {
  const out = {};
  for (const [dir, u] of Object.entries(isObj(raw) ? raw : {})) if (isObj(u) && Object.keys(u).length) out[dir] = u;
  return Object.keys(out).length ? out : null;
}

const commented = (n) => Boolean(n && n.comments && n.comments.length);
const ranked = (n) => Boolean(n && n.prio);
const anyNote = (data, test) => (data.notes || []).some(test) || (data.trash || []).some((e) => e && (test(e.item) || (e.children || []).some(test)));
const told = (c) => Boolean(c && c.history && c.history.length);
const anyCandidate = (data) => (data.candidates || []).some(told) || (data.trash || []).some((e) => e && e.kind === 'candidate' && told(e.item));
/** O formato que estes dados pedem: 6 com algum próximo nível escolhido, 5 com algum histórico de candidato, 4 com alguma prioridade em nota, 3 com algum comentário, 2 com algum aniversário; senão 1, e os arquivos não mudam. */
export const versionOf = (data) => ((data.people || []).some((p) => p.nextLevel) ? 6 : anyCandidate(data) ? 5 : anyNote(data, ranked) ? 4 : anyNote(data, commented) ? 3
  : (data.people || []).some((p) => p.birthday) ? 2 : 1);

/** O maior formato e o mínimo exigido que as pastas dizem ter. */
export function dataVersions(data) {
  const all = Object.values(data.unknown || {});
  return { version: Math.max(intOr(data.version, 1), ...all.map((u) => intOr(u.versao, 1))), minimum: Math.max(1, ...all.map((u) => intOr(u.minimo, 1))) };
}

// ---- itens em JSON (Lixeira, exportação e Usar só este navegador) ---------------------------------

const BASE_KEYS = ['id', 'createdAt', 'updatedAt', 'extras'];
const ITEM_KEYS = {
  folders: ['name', 'color'],
  notebooks: ['name', 'color', 'folderId'],
  notes: ['title', 'content', 'tags', 'tasks', 'dueDate', 'pinned', 'laneId', 'notebookId', 'folderId', 'completedAt', 'updatedBy', 'attachments', 'comments', 'prio'],
  people: ['name', 'kind', 'cargo', 'nivel', 'papel', 'squad', 'empresa', 'notebookIds', 'archivedAt', 'agenda', 'growth', 'birthday', 'nextLevel'],
  annotations: ['personId', 'date', 'type', 'content', 'updatedBy'],
  projects: ['title', 'description', 'laneId', 'priority', 'effort', 'impact', 'release', 'sprint', 'squads', 'notebookIds', 'archivedAt', 'doneAt'],
  projectNotes: ['projectId', 'date', 'type', 'content', 'updatedBy'],
  templates: ['title', 'content', 'tasks'],
  candidates: ['name', 'phone', 'email', 'profile', 'level', 'stage', 'stageAt', 'notes', 'personId', 'updatedBy', 'history'],
  expectations: ['cargoId', 'levelId', 'text', 'order'],
  squads: ['name', 'roleIds'], cargos: ['name', 'levelIds'], roles: ['name'], levels: ['name'], companies: ['name'],
  releases: ['name'], sprints: ['name'], candidateProfiles: ['name'], annotationTypes: ['name', 'hidden'], projectNoteTypes: ['name', 'hidden'],
};
const JSON_ENUMS = ['laneId', 'priority', 'effort', 'impact', 'kind', 'stage'];
const LIST_OF = { note: 'notes', notebook: 'notebooks', folder: 'folders', annotation: 'annotations', projectNote: 'projectNotes', candidate: 'candidates' };

/** Uma propriedade que uma versão antiga guardou em extras.json e que esta já conhece volta ao lugar. */
export function hoist(list, raw) {
  const j = isObj(raw) && isObj(raw.extras) && isObj(raw.extras.json) ? raw.extras.json : null;
  if (!j) return raw;
  const keys = Object.keys(j).filter((k) => (ITEM_KEYS[list] || []).includes(k) && !JSON_ENUMS.includes(k));
  if (!keys.length) return raw;
  return { ...raw, ...Object.fromEntries(keys.map((k) => [k, j[k]])), extras: { ...raw.extras, json: rest(j, keys) } };
}

/** clean com o que raw tinha de desconhecido. newer: os dados vieram de uma versão mais nova. */
export function keepExtras(list, raw, clean, newer = false) {
  if (!clean || (!raw.extras && !newer)) return clean;
  const json = { ...(isObj(raw.extras) && isObj(raw.extras.json) ? raw.extras.json : {}) };
  if (newer) {
    Object.assign(json, rest(raw, [...BASE_KEYS, ...ITEM_KEYS[list]]));
    for (const k of JSON_ENUMS) if (ITEM_KEYS[list].includes(k) && typeof raw[k] === 'string' && raw[k] && raw[k] !== clean[k]) json[k] = raw[k];
  }
  const x = cleanExtras({ ...raw.extras, json });
  return x ? { ...clean, extras: x } : clean;
}

/** Item da Lixeira de uma versão mais nova: as propriedades a mais ficam em extras.json. */
export function trashItem(kind, raw) {
  const list = LIST_OF[kind];
  if (!list || !isObj(raw)) return raw;
  const more = rest(raw, [...BASE_KEYS, ...ITEM_KEYS[list]]);
  if (!Object.keys(more).length) return raw;
  const known = Object.fromEntries(Object.entries(raw).filter(([k]) => !(k in more)));
  return { ...known, extras: { ...raw.extras, json: { ...(raw.extras && raw.extras.json), ...more } } };
}
