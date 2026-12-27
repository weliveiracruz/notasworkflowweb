// Notas Workflow Web - candidatos como arquivos .md na pasta "candidatos" (ao lado de "notas" e
// "pessoas"), sem DOM. Separada de pessoas para poder ser apagada à parte.
//
//   candidatos/
//     _controle.json     exclusões e Lixeira
//     _perfis.md         a lista de perfis ("- Nome", um por linha)
//     Ana Souza.md       um candidato: os campos no cabeçalho, as anotações da entrevista no texto e,
//                        depois delas, a seção "## Histórico" (só quando há alguma anotação nele)
//
// Mesmas regras das notas: o arquivo pode ser editado, renomeado, criado ou apagado por fora.

import { textToHtml, htmlToText } from './markup.js';
import { hash, nfc, nameKey, safeName, parseFrontMatter } from './vault.js';
import { isValidId, isoOr, cleanText, MAX_NAME } from './model.js';
import { fold } from './search.js';
import { headExtras, attachExtras, withExtras, splitControl, joinControl, areaUnknown, foreignLines, withForeign, lineTail, attachLine, versionOf } from './unknown.js';
import { splitComments, withComments } from './comments.js';
import { sanitizeCandidate, stageToFile, stageKnown, HISTORY } from './candidates.js';

export const CANDIDATES_DIR = 'candidatos';
export const CANDIDATES_CONTROL = '_controle.json';
export const CANDIDATES_BACKUP = '_copia-de-seguranca.json';
export const PROFILES_FILE = '_perfis.md';

const q = (s) => JSON.stringify(String(s || ''));
const iso = (v, fallback) => isoOr(typeof v === 'string' ? v.trim() : v, fallback);
const later = (stored, mtime) => new Date(Math.max((Date.parse(stored) || 0) + 1, Number(mtime) || 0)).toISOString();
const bodyOf = (c) => withComments(htmlToText(c.notes || '').replace(/\r\n?/g, '\n'), c.history, HISTORY);
const check = (c, body) => hash(['candidato', c.name, c.phone, c.email, c.profile, c.level, c.stage, c.personId || '', body].join('\u0001'));
const fits = (base, name) => { const want = safeName(name, 'Sem nome'); const m = /^(.*) \(\d+\)$/.exec(base); return base === want || Boolean(m && m[1] === want); };

const KEYS = new Set(['tipo', 'id', 'nome', 'telefone', 'email', 'perfil', 'nivel', 'etapa', 'etapa_desde', 'pessoa', 'criado', 'atualizado', 'alterado_por']);
const ENUMS = { etapa: ['stage', stageKnown] };

export function candidateFile(c) {
  const body = bodyOf(c);
  return withExtras(['---', 'tipo: candidato', `id: ${c.id}`, `nome: ${q(c.name)}`, `telefone: ${q(c.phone)}`, `email: ${q(c.email)}`, `perfil: ${q(c.profile)}`, `nivel: ${q(c.level)}`,
    `etapa: ${stageToFile(c.stage)}`, `etapa_desde: ${c.stageAt}`, ...(c.personId ? [`pessoa: ${c.personId}`] : []),
    `criado: ${c.createdAt}`, `atualizado: ${c.updatedAt}`, ...(c.updatedBy ? [`alterado_por: ${q(c.updatedBy)}`] : []), `verificacao: ${check(c, body)}`, '---', '', body, ''].join('\n'), c);
}

const lineName = (s) => cleanText(String(s).replace(/<!--|-->/g, ' '), MAX_NAME);
const profileCheck = (name) => hash(['perfil', name].join('\u0001'));
function profilesFile(list) {
  const lines = ['# Perfis', '', '<!-- Notas Workflow: cada "- " é um perfil, para o campo Perfil dos candidatos. Pode editar aqui; o comentário no fim de cada linha identifica o item. -->', ''];
  for (const p of list) lines.push(`- ${lineName(p.name)} <!-- id: ${p.id}; atualizado: ${p.updatedAt}; criado: ${p.createdAt}; verificacao: ${profileCheck(p.name)}${lineTail(p)} -->`);
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}
function readProfiles(f, now) {
  const fileTime = new Date(Number(f.mtime) || now).toISOString();
  const out = [];
  const seen = new Set();
  const ids = new Set();
  for (const raw of String(f.text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!/^[-*+]\s+/.test(line)) continue;
    const m = /<!--([\s\S]*?)-->\s*$/.exec(line);
    const meta = {};
    if (m) for (const part of m[1].split(';')) { const i = part.indexOf(':'); if (i > 0) meta[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
    const name = lineName((m ? line.slice(0, m.index) : line).replace(/^[-*+]\s+/, ''));
    if (!name || seen.has(fold(name))) continue;
    seen.add(fold(name));
    let id = isValidId(meta.id) && !ids.has(meta.id) ? meta.id : `cp-${hash(fold(name))}`;
    while (ids.has(id)) id = `cp-${hash(id)}`;
    ids.add(id);
    let updatedAt = iso(meta.atualizado, fileTime);
    const item = { id, name };
    const other = m ? attachLine(item, m[1], meta) : false;
    if (m && (other || meta.verificacao !== profileCheck(name))) updatedAt = later(updatedAt, f.mtime);
    out.push({ ...item, createdAt: iso(meta.criado, updatedAt), updatedAt });
  }
  return out;
}

/** Onde cada candidato fica. prev: Map id -> caminho (para não renomear à toa). */
export function buildCandidatesLayout(snap, prev = new Map()) {
  const files = new Map();
  const hashes = new Map();
  const pathById = new Map();
  const taken = new Set([PROFILES_FILE, CANDIDATES_CONTROL, CANDIDATES_BACKUP].map((n) => nameKey(n.replace(/\.md$/, ''))));
  const add = (path, text) => { files.set(path, text); hashes.set(path, hash(text)); };
  const place = (c, base) => { taken.add(nameKey(base)); pathById.set(c.id, `${base}.md`); };
  const rest = [];
  for (const c of snap.candidates || []) {
    const old = nfc(prev.get(c.id) || '').replace(/\.md$/i, '');
    if (old && fits(old, c.name) && !taken.has(nameKey(old))) place(c, old); else rest.push(c);
  }
  for (const c of rest) {
    const want = safeName(c.name, 'Sem nome');
    let base = want;
    for (let n = 2; taken.has(nameKey(base)); n += 1) base = `${want} (${n})`;
    place(c, base);
  }
  for (const c of snap.candidates || []) add(pathById.get(c.id), candidateFile(c));
  const unknown = (snap.unknown || {})[CANDIDATES_DIR] || {};
  add(PROFILES_FILE, withForeign(profilesFile(snap.candidateProfiles || []), (unknown.lines || {})[PROFILES_FILE]));
  add(CANDIDATES_CONTROL, `${JSON.stringify(joinControl({ formato: 'notas-workflow-candidatos', versao: versionOf({ candidates: snap.candidates, trash: snap.trash }), excluidas: snap.deleted || [], lixeira: snap.trash || [] }, unknown), null, 1)}\n`);
  return { files, hashes, dirs: new Set(), pathById };
}

/** Lê os candidatos. prev: {candidateIds, profileIds, pathById} da última leitura (o que sumiu). */
export function readCandidates({ files, control = null, prev = null, now = Date.now() }) {
  const nowIso = new Date(now).toISOString();
  const candidates = [];
  const pathById = new Map();
  const used = new Set();
  const known = (prev && prev.pathById) || new Map();
  const all = files.map((f) => ({ f, path: nfc(f.path) }));
  const listFile = all.find((x) => x.path === PROFILES_FILE);
  const parsed = all.filter((x) => x !== listFile).map((x) => ({ ...x, ...parseFrontMatter(x.f.text) }));
  const own = (x) => (isValidId(x.meta.id) && nfc(known.get(x.meta.id) || '') === x.path ? 0 : 1);
  parsed.sort((a, b) => own(a) - own(b) || (a.path < b.path ? -1 : 1));
  for (const { f, path, meta, body, hasMeta } of parsed) {
    const base = path.replace(/\.md$/i, '');
    let id = isValidId(meta.id) && !used.has(meta.id) ? meta.id : `cd-${hash(nameKey(path))}`;
    while (used.has(id)) id = `cd-${hash(id)}`;
    used.add(id);
    const mtimeIso = new Date(Number(f.mtime) || now).toISOString();
    const str = (v) => (typeof v === 'string' ? v : '');
    const stored = str(meta.nome);
    const createdAt = iso(meta.criado, mtimeIso);
    const parts = splitComments(body, HISTORY);
    const c = sanitizeCandidate({
      id, name: stored && fits(base, stored) ? stored : base, phone: str(meta.telefone), email: str(meta.email), profile: str(meta.perfil), level: str(meta.nivel),
      stage: meta.etapa, stageAt: iso(meta.etapa_desde, createdAt), personId: meta.pessoa, notes: parts.text ? textToHtml(parts.text) : '', history: parts.comments, createdAt,
      updatedAt: iso(meta.atualizado, hasMeta ? createdAt : mtimeIso), updatedBy: str(meta.alterado_por),
    }, nowIso);
    if (!c) continue;
    const other = attachExtras(c, headExtras(f.text, KEYS, ENUMS), meta, candidateFile);
    if (hasMeta && (other || (meta.verificacao !== check(c, body) && meta.verificacao !== check(c, bodyOf(c))))) c.updatedAt = later(c.updatedAt, f.mtime);
    candidates.push(c);
    pathById.set(c.id, path);
  }
  const candidateProfiles = listFile ? readProfiles(listFile.f, now) : [];
  const { ctl, unknown } = splitControl(control, ['excluidas', 'lixeira']);
  const deleted = Array.isArray(ctl.excluidas) ? [...ctl.excluidas] : [];
  const trash = Array.isArray(ctl.lixeira) ? ctl.lixeira : [];
  const vanished = [];
  const dead = new Set(deleted.map((t) => t && t.id));
  const lost = (before, here, kind) => {
    if (!before || !before.size) return;
    const gone = [...before].filter((id) => !here.has(id) && !dead.has(id));
    // Quase tudo sumiu de uma vez (pasta ainda sincronizando?): não vira exclusão.
    if (gone.length > 20 && gone.length > before.size * 0.5) return;
    for (const id of gone) { vanished.push({ id, kind }); deleted.push({ id, kind, deletedAt: nowIso }); }
  };
  if (prev) {
    lost(prev.candidateIds, used, 'candidate');
    if (listFile) lost(prev.profileIds, new Set(candidateProfiles.map((p) => p.id)), 'candidateProfile');
  }
  return { data: { candidates, candidateProfiles, deleted, trash, unknown: areaUnknown(CANDIDATES_DIR, unknown, listFile ? { [PROFILES_FILE]: foreignLines(listFile.f.text) } : {}) }, pathById, vanished };
}

/** Ids que podem ter o arquivo apagado (excluídos, na Lixeira ou renomeados). */
export function removableCandidateIds(snap) {
  return new Set([...(snap.deleted || []), ...(snap.trash || []).map((e) => e.item), ...(snap.candidates || [])].filter(Boolean).map((x) => x.id));
}
