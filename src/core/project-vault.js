// Notas Workflow Web - Projetos como arquivos .md na pasta "projetos" (ao lado de "notas" e
// "pessoas", sem DOM).
//
//   projetos/
//     _controle.json              exclusões e Lixeira das anotações de projeto
//     _releases.md _sprints.md    as listas de releases e de sprints ("- Nome", uma por linha)
//     Portal do cliente/          uma pasta por projeto
//       _projeto.md               cadastro (status, prioridade, esforço, impacto, release,
//                                 sprint, squads, cadernos…) e, no corpo, a descrição
//       2026-12-15 a1b2c3.md      uma anotação (data do dia escolhido + começo do id)
//
// Mesmas regras de notas e pessoas: o campo "verificacao" mostra que o arquivo mudou fora da
// ferramenta (a data de atualização avança e a mesclagem fica com a versão de fora); renomear a
// pasta muda o título; arquivo apagado por fora vira marca de exclusão.

import { textToHtml, htmlToText } from './markup.js';
import { hash, nfc, nameKey, safeName, parseFrontMatter, laneFrom, laneKnown } from './vault.js';
import { isValidId, parseIso, MAX_CONTENT, MAX_NAME, cleanText, LANES } from './model.js';
import { isDay } from './people.js';
import { headExtras, attachExtras, withExtras, splitControl, joinControl, areaUnknown, foreignLines, withForeign, lineTail, attachLine } from './unknown.js';
import { typesFile, readTypesFile, TYPES_FILE } from './annotation-types.js';
import { sanitizeProject, sanitizeProjectNote, cleanLevel, levelToFile } from './projects.js';

export const PROJECTS_DIR = 'projetos';
export const PROJECTS_CONTROL = '_controle.json';
export const PROJECTS_BACKUP = '_copia-de-seguranca.json';
export const PROJECT_MARKER = '_projeto.md';
export const MILESTONE_FILES = { releases: '_releases.md', sprints: '_sprints.md' };
export const PROJECT_ROOT_FILES = new Set([PROJECTS_CONTROL, ...Object.values(MILESTONE_FILES), TYPES_FILE]);
const NO_DATE = '2000-01-01T00:00:00.000Z';

const q = (s) => JSON.stringify(String(s || ''));
const split = (p) => { const i = p.lastIndexOf('/'); return i === -1 ? ['', p] : [p.slice(0, i), p.slice(i + 1)]; };
const isoOr = (v, fallback) => { const t = parseIso(typeof v === 'string' ? v.trim() : v); return t === null ? fallback : new Date(t).toISOString(); };
const isoAfter = (stored, mtime) => new Date(Math.max((parseIso(stored) || 0) + 1, Number(mtime) || 0)).toISOString();
const laneLabel = (id) => (LANES.find((l) => l.id === id) || LANES[0]).name;
const fold = (s) => String(s).trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');

const PROJECT_KEYS = new Set(['tipo', 'id', 'titulo', 'status', 'prioridade', 'esforco', 'impacto', 'release', 'sprint', 'squads', 'cadernos', 'arquivado', 'concluido', 'criado', 'atualizado']);
const levelKnown = (v) => cleanLevel(v) !== null;
const PROJECT_ENUMS = { status: ['laneId', laneKnown], prioridade: ['priority', levelKnown], esforco: ['effort', levelKnown], impacto: ['impact', levelKnown] };
const NOTE_KEYS = new Set(['tipo', 'id', 'projeto', 'data', 'tipo_anotacao', 'criada', 'atualizada', 'alterada_por']);
const NOTE_ENUMS = { data: ['date', isDay] };

function projectCheck(p, body) {
  return hash(['projeto', p.title, p.laneId, p.priority, p.effort, p.impact, p.release, p.sprint, p.squads.join(','), p.notebookIds.join(','), p.archivedAt || '', body].join('\u0001'));
}

function noteCheck(a, body) {
  return hash(['anotacao-projeto', a.projectId, a.date, body, ...(a.type ? [`tipo ${a.type}`] : [])].join('\u0001'));
}

const fileCache = new WeakMap();
const bodyCache = new WeakMap();
const textOf = (x, key) => { let b = bodyCache.get(x); if (b === undefined) { b = htmlToText(x[key] || '').replace(/\r\n?/g, '\n'); bodyCache.set(x, b); } return b; };

export function projectFile(p) {
  let f = fileCache.get(p);
  if (f !== undefined) return f;
  const body = textOf(p, 'description');
  f = withExtras([
    '---',
    'tipo: projeto',
    `id: ${p.id}`,
    `titulo: ${q(p.title)}`,
    `status: ${laneLabel(p.laneId)}`,
    `prioridade: ${levelToFile('priority', p.priority)}`,
    `esforco: ${levelToFile('effort', p.effort)}`,
    `impacto: ${levelToFile('impact', p.impact)}`,
    `release: ${q(p.release)}`,
    `sprint: ${q(p.sprint)}`,
    `squads: ${JSON.stringify(p.squads)}`,
    `cadernos: ${JSON.stringify(p.notebookIds)}`,
    `arquivado: ${p.archivedAt || '""'}`,
    `concluido: ${p.doneAt || '""'}`,
    `criado: ${p.createdAt}`,
    `atualizado: ${p.updatedAt}`,
    `verificacao: ${projectCheck(p, body)}`,
    '---',
    '',
    body,
  ].join('\n').replace(/\n*$/, '\n'), p);
  fileCache.set(p, f);
  return f;
}

export function projectNoteFile(a) {
  let f = fileCache.get(a);
  if (f !== undefined) return f;
  const body = textOf(a, 'content');
  const lines = ['---', 'tipo: anotacao-projeto', `id: ${a.id}`, `projeto: ${a.projectId}`, `data: ${a.date}`, ...(a.type ? [`tipo_anotacao: ${q(a.type)}`] : []), `criada: ${a.createdAt}`, `atualizada: ${a.updatedAt}`];
  if (a.updatedBy) lines.push(`alterada_por: ${q(a.updatedBy)}`);
  lines.push(`verificacao: ${noteCheck(a, body)}`, '---', '');
  f = withExtras(`${lines.join('\n')}\n${body}\n`, a);
  fileCache.set(a, f);
  return f;
}

export function projectNoteName(a) {
  const short = String(a.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'nota';
  return `${a.date} ${short}.md`;
}

// ---- releases e sprints: "- Nome <!-- id; atualizado; criado; verificacao -->" --------------

const TITLES = { releases: ['Releases', 'release', 're'], sprints: ['Sprints', 'sprint', 'sp'] };
const lineName = (s) => cleanText(String(s).replace(/<!--|-->/g, ' '), MAX_NAME);
const itemCheck = (key, name) => hash([key, name].join('\u0001'));

export function milestoneFile(key, list) {
  const [title, one] = TITLES[key];
  const lines = [`# ${title}`, '', `<!-- Notas Workflow: cada "- " é uma ${one}, para o campo ${title.slice(0, -1)} dos projetos. Pode editar aqui; o comentário no fim de cada linha identifica o item. -->`, ''];
  for (const x of list) lines.push(`- ${lineName(x.name)} <!-- id: ${x.id}; atualizado: ${x.updatedAt}; criado: ${x.createdAt}; verificacao: ${itemCheck(key, x.name)}${lineTail(x)} -->`);
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

function readMilestones(key, f, used, now) {
  const out = [];
  const seen = new Set();
  for (const raw of String(f.text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!/^[-*+]\s+/.test(line)) continue;
    const rest = line.replace(/^[-*+]\s+/, '');
    const m = /<!--([\s\S]*?)-->\s*$/.exec(rest);
    const fields = {};
    if (m) for (const part of m[1].split(';')) { const i = part.indexOf(':'); if (i > 0) fields[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
    const name = lineName(m ? rest.slice(0, m.index) : rest);
    if (!name || seen.has(fold(name))) continue;
    seen.add(fold(name));
    let id = isValidId(fields.id) && !used.has(fields.id) ? fields.id : `${TITLES[key][2]}-${hash(fold(name))}`;
    while (used.has(id)) id = `${TITLES[key][2]}-${hash(id)}`;
    used.add(id);
    const fileTime = new Date(Number(f.mtime) || now).toISOString();
    let updatedAt = isoOr(fields.atualizado, fileTime);
    const item = { id, name };
    const other = m ? attachLine(item, m[1], fields) : false;
    if (!m) updatedAt = fileTime;
    else if (other || fields.verificacao !== itemCheck(key, name)) updatedAt = isoAfter(updatedAt, f.mtime);
    out.push({ ...item, createdAt: isoOr(fields.criado, updatedAt), updatedAt });
  }
  return out;
}

/** Onde cada projeto e anotação fica. prev: Map id -> caminho (para não renomear à toa). */
export function buildProjectsLayout(snap, prev = new Map()) {
  const files = new Map();
  const dirs = new Set();
  const pathById = new Map();
  const taken = new Set([...PROJECT_ROOT_FILES, PROJECTS_BACKUP].map(nameKey));
  const fits = (base, name) => {
    const want = safeName(name, 'Sem título');
    if (nfc(base) === want) return true;
    const m = /^(.*) \((\d+)\)$/.exec(nfc(base));
    return Boolean(m && m[1] === want);
  };
  const later = [];
  for (const p of snap.projects || []) {
    const old = prev.get(p.id);
    if (old && !old.includes('/') && fits(old, p.title) && !taken.has(nameKey(old))) {
      taken.add(nameKey(old));
      pathById.set(p.id, nfc(old));
    } else later.push(p);
  }
  for (const p of later) {
    const want = safeName(p.title, 'Sem título');
    let base = want;
    for (let n = 2; taken.has(nameKey(base)); n += 1) base = `${want} (${n})`;
    taken.add(nameKey(base));
    pathById.set(p.id, base);
  }
  const hashes = new Map();
  const add = (path, text) => { files.set(path, text); hashes.set(path, hash(text)); };
  for (const p of snap.projects || []) {
    const dir = pathById.get(p.id);
    dirs.add(dir);
    add(`${dir}/${PROJECT_MARKER}`, projectFile(p));
  }
  for (const a of snap.projectNotes || []) {
    const dir = pathById.get(a.projectId);
    if (!dir) continue;
    const old = prev.get(a.id);
    let path = `${dir}/${projectNoteName(a)}`;
    if (old && split(old)[0] === dir && split(old)[1].startsWith(a.date)) path = old;
    while (files.has(path)) path = path.replace(/\.md$/, '-.md');
    pathById.set(a.id, path);
    add(path, projectNoteFile(a));
  }
  const unknown = (snap.unknown || {})[PROJECTS_DIR] || {};
  const own = (name, text) => withForeign(text, (unknown.lines || {})[name]);
  for (const [key, name] of Object.entries(MILESTONE_FILES)) add(name, own(name, milestoneFile(key, snap[key] || [])));
  const types = typesFile('projects', snap.projectNoteTypes);
  if (types) add(TYPES_FILE, own(TYPES_FILE, types));
  const control = joinControl({ formato: 'notas-workflow-projetos', versao: 1, excluidas: snap.deleted || [], lixeira: snap.trash || [] }, unknown);
  add(PROJECTS_CONTROL, `${JSON.stringify(control, null, 1)}\n`);
  return { files, hashes, dirs, pathById };
}

/**
 * Lê projetos, anotações, releases e sprints. files: [{path, mtime, text}] relativos à pasta
 * projetos. prev: {projectIds, noteIds, releases, sprints} da última leitura (o que sumiu).
 */
export function readProjects({ files, dirs = [], control = null, prev = null, now = Date.now() }) {
  const byPath = new Map(files.map((f) => [nfc(f.path), f]));
  const nowIso = new Date(now).toISOString();
  const projects = [];
  const projectNotes = [];
  const pathById = new Map();
  const used = new Set();
  const projectDirs = new Set(dirs.map(nfc).filter((d) => !d.includes('/')));
  for (const p of byPath.keys()) if (p.includes('/')) projectDirs.add(p.split('/')[0]);
  const dirProject = new Map();
  const takeId = (want, path, prefix) => {
    if (isValidId(want) && !used.has(want)) { used.add(want); return want; }
    let id = `${prefix}-${hash(nameKey(path))}`;
    while (used.has(id)) id = `${prefix}-${hash(id)}`;
    used.add(id);
    return id;
  };
  for (const dir of [...projectDirs].sort()) {
    const marker = byPath.get(`${dir}/${PROJECT_MARKER}`);
    const { meta, body } = marker ? parseFrontMatter(marker.text) : { meta: {}, body: '' };
    const id = takeId(meta.id, dir, 'pj');
    const stored = typeof meta.titulo === 'string' ? meta.titulo : '';
    const want = stored ? safeName(stored, 'Sem título') : '';
    const fits = stored && (want === dir || new RegExp(`^${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(\\d+\\)$`).test(dir));
    const text = String(body || '').replace(/^\n+/, '').replace(/\n+$/, '');
    const raw = {
      id,
      title: fits ? stored : dir,
      description: text ? textToHtml(text).slice(0, MAX_CONTENT) : '',
      laneId: laneFrom(meta.status),
      priority: cleanLevel(meta.prioridade),
      effort: cleanLevel(meta.esforco),
      impact: cleanLevel(meta.impacto),
      release: typeof meta.release === 'string' ? meta.release : '',
      sprint: typeof meta.sprint === 'string' ? meta.sprint : '',
      squads: Array.isArray(meta.squads) ? meta.squads : typeof meta.squads === 'string' && meta.squads ? [meta.squads] : [],
      notebookIds: Array.isArray(meta.cadernos) ? meta.cadernos : [],
      archivedAt: meta.arquivado || null,
      doneAt: meta.concluido || null,
      createdAt: isoOr(meta.criado, NO_DATE),
      updatedAt: isoOr(meta.atualizado, isoOr(meta.criado, NO_DATE)),
    };
    const project = sanitizeProject(raw, nowIso);
    if (!project) continue;
    if (project.laneId === 'done' && !project.doneAt) project.doneAt = project.updatedAt;
    const written = htmlToText(project.description);
    const other = attachExtras(project, marker ? headExtras(marker.text, PROJECT_KEYS, PROJECT_ENUMS) : null, meta, projectFile);
    if (marker && (other || (meta.verificacao !== projectCheck(project, text) && meta.verificacao !== projectCheck(project, written)))) project.updatedAt = isoAfter(project.updatedAt, marker.mtime);
    projects.push(project);
    dirProject.set(dir, project.id);
    pathById.set(project.id, dir);
  }
  const notePaths = [...byPath.keys()].filter((p) => p.includes('/') && /\.md$/i.test(p) && split(p)[1] !== PROJECT_MARKER).sort();
  for (const path of notePaths) {
    const f = byPath.get(path);
    const projectId = dirProject.get(path.split('/')[0]);
    if (!projectId) continue;
    const { meta, body, hasMeta } = parseFrontMatter(f.text);
    const id = takeId(meta.id, path, 'ap');
    const fileDay = /^(\d{4}-\d{2}-\d{2})/.exec(split(path)[1]);
    const mtimeIso = new Date(Number(f.mtime) || now).toISOString();
    const date = isDay(meta.data) ? meta.data : fileDay && isDay(fileDay[1]) ? fileDay[1] : mtimeIso.slice(0, 10);
    const a = sanitizeProjectNote({
      id,
      projectId,
      date,
      type: meta.tipo_anotacao,
      content: body ? textToHtml(body).slice(0, MAX_CONTENT) : '',
      createdAt: isoOr(meta.criada, hasMeta ? NO_DATE : mtimeIso),
      updatedAt: isoOr(meta.atualizada, hasMeta ? isoOr(meta.criada, NO_DATE) : mtimeIso),
      updatedBy: typeof meta.alterada_por === 'string' ? meta.alterada_por : '',
    }, nowIso);
    if (!a) continue;
    const other = attachExtras(a, headExtras(f.text, NOTE_KEYS, NOTE_ENUMS), meta, projectNoteFile);
    if (hasMeta && (other || (meta.verificacao !== noteCheck(a, body) && meta.verificacao !== noteCheck(a, htmlToText(a.content))))) a.updatedAt = isoAfter(a.updatedAt, f.mtime);
    projectNotes.push(a);
    pathById.set(a.id, path);
  }
  const lists = {};
  const present = new Set();
  for (const [key, name] of Object.entries(MILESTONE_FILES)) {
    const f = byPath.get(name);
    lists[key] = f ? readMilestones(key, f, used, now) : [];
    if (f) present.add(key);
  }
  const { ctl, unknown } = splitControl(control, ['excluidas', 'lixeira']);
  const lines = {};
  for (const [p, f] of byPath) if (!p.includes('/')) lines[p] = foreignLines(f.text);
  const deleted = Array.isArray(ctl.excluidas) ? [...ctl.excluidas] : [];
  const trash = Array.isArray(ctl.lixeira) ? ctl.lixeira : [];
  const vanished = [];
  if (prev) {
    const dead = new Set(deleted.map((t) => t && t.id));
    const sets = [['projectNote', prev.noteIds, projectNotes], ['project', prev.projectIds, projects]];
    for (const key of present) sets.push([TITLES[key][1], prev[key], lists[key]]);
    for (const [kind, set, list] of sets) {
      if (!set || !set.size) continue;
      const here = new Set(list.map((x) => x.id));
      const gone = [...set].filter((x) => !here.has(x) && !dead.has(x));
      // Quase tudo sumiu de uma vez (pasta ainda sincronizando?): não vira exclusão.
      if (gone.length > 20 && gone.length > set.size * 0.5) continue;
      for (const x of gone) { vanished.push({ id: x, kind }); deleted.push({ id: x, kind, deletedAt: nowIso }); }
    }
  }
  const types = readTypesFile('projects', byPath.get(TYPES_FILE), { prev: prev && prev.types ? prev.types : null, now });
  const dead = new Set(deleted.map((t) => t && t.id));
  for (const t of types.deleted) if (!dead.has(t.id)) { deleted.push(t); vanished.push({ id: t.id, kind: t.kind }); }
  return { data: { projects, projectNotes, ...lists, projectNoteTypes: types.list, deleted, trash, unknown: areaUnknown(PROJECTS_DIR, unknown, lines) }, pathById, vanished };
}

/** Ids que podem ter o arquivo apagado (excluídos, na Lixeira ou que mudaram de lugar). */
export function removableProjectIds(snap) {
  const ids = new Set((snap.deleted || []).map((t) => t.id));
  for (const e of snap.trash || []) if (e && e.item) ids.add(e.item.id);
  for (const x of [...(snap.projects || []), ...(snap.projectNotes || [])]) ids.add(x.id);
  return ids;
}
