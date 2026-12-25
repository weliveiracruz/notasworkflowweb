// Notas Workflow Web - modelos de nota como arquivos .md na pasta "modelos" (ao lado de
// "notas"), sem DOM.
//
//   modelos/
//     _controle.json     exclusões
//     One-on-one.md      um modelo (o nome do arquivo é o nome do modelo)
//
// Mesmas regras das notas: o arquivo pode ser editado, renomeado, criado ou apagado por fora.

import { textToHtml, htmlToText } from './markup.js';
import { hash, nfc, nameKey, safeName, parseFrontMatter, withTasks } from './vault.js';
import { isValidId, parseIso, splitTasks } from './model.js';
import { headExtras, attachExtras, withExtras, splitControl, joinControl, areaUnknown } from './unknown.js';
import { sanitizeTemplate } from './templates.js';

export const TEMPLATES_DIR = 'modelos';
export const TEMPLATES_CONTROL = '_controle.json';
export const TEMPLATES_BACKUP = '_copia-de-seguranca.json';

const isoOr = (v, fallback) => { const t = parseIso(typeof v === 'string' ? v.trim() : v); return t === null ? fallback : new Date(t).toISOString(); };
const check = (title, body) => hash(['modelo', title, body].join('\u0001'));
const KEYS = new Set(['tipo', 'id', 'titulo', 'criado', 'atualizado']);
const bodyOf = (t) => withTasks(htmlToText(t.content || '').replace(/\r\n?/g, '\n'), t.tasks);
const fits = (base, title) => {
  const want = safeName(title);
  const m = /^(.*) \(\d+\)$/.exec(base);
  return base === want || Boolean(m && m[1] === want);
};

export function templateFile(t) {
  const body = bodyOf(t);
  return withExtras(['---', 'tipo: modelo', `id: ${t.id}`, `titulo: ${JSON.stringify(t.title)}`, `criado: ${t.createdAt}`, `atualizado: ${t.updatedAt}`, `verificacao: ${check(t.title, body)}`, '---', '', body, ''].join('\n'), t);
}

/** Onde cada modelo fica. prev: Map id -> caminho (para não renomear à toa). */
export function buildTemplatesLayout(snap, prev = new Map()) {
  const files = new Map();
  const hashes = new Map();
  const pathById = new Map();
  const taken = new Set();
  const add = (path, text) => { files.set(path, text); hashes.set(path, hash(text)); };
  const place = (t, base) => { taken.add(nameKey(base)); pathById.set(t.id, `${base}.md`); };
  const later = [];
  for (const t of snap.templates || []) {
    const old = nfc(prev.get(t.id) || '').replace(/\.md$/i, '');
    if (old && fits(old, t.title) && !taken.has(nameKey(old))) place(t, old); else later.push(t);
  }
  for (const t of later) {
    const want = safeName(t.title);
    let base = want;
    for (let n = 2; taken.has(nameKey(base)); n += 1) base = `${want} (${n})`;
    place(t, base);
  }
  for (const t of snap.templates || []) add(pathById.get(t.id), templateFile(t));
  add(TEMPLATES_CONTROL, `${JSON.stringify(joinControl({ formato: 'notas-workflow-modelos', versao: 1, excluidas: snap.deleted || [] }, (snap.unknown || {})[TEMPLATES_DIR]), null, 1)}\n`);
  return { files, hashes, dirs: new Set(), pathById };
}

/** Lê os modelos. prev: {templateIds, pathById} da última leitura (para saber o que sumiu). */
export function readTemplates({ files, control = null, prev = null, now = Date.now() }) {
  const nowIso = new Date(now).toISOString();
  const templates = [];
  const pathById = new Map();
  const used = new Set();
  const known = (prev && prev.pathById) || new Map();
  const parsed = files.map((f) => ({ f, path: nfc(f.path), ...parseFrontMatter(f.text) }));
  // Arquivo copiado (mesmo id em dois): fica com o id quem já estava naquele caminho.
  const own = (x) => (isValidId(x.meta.id) && nfc(known.get(x.meta.id) || '') === x.path ? 0 : 1);
  parsed.sort((a, b) => own(a) - own(b) || (a.path < b.path ? -1 : 1));
  for (const { f, path, meta, body, hasMeta } of parsed) {
    const base = path.replace(/\.md$/i, '');
    let id = isValidId(meta.id) && !used.has(meta.id) ? meta.id : `mo-${hash(nameKey(path))}`;
    while (used.has(id)) id = `mo-${hash(id)}`;
    used.add(id);
    const mtimeIso = new Date(Number(f.mtime) || now).toISOString();
    const stored = typeof meta.titulo === 'string' ? meta.titulo : '';
    const split = splitTasks(body);
    const createdAt = isoOr(meta.criado, mtimeIso);
    const t = sanitizeTemplate({
      id,
      title: stored && fits(base, stored) ? stored : base,
      content: split.text ? textToHtml(split.text) : '',
      tasks: split.tasks,
      createdAt,
      updatedAt: isoOr(meta.atualizado, hasMeta ? createdAt : mtimeIso),
    }, nowIso);
    if (!t) continue;
    // Mudado fora da ferramenta: data nova, para valer na mesclagem.
    const other = attachExtras(t, headExtras(f.text, KEYS), meta, templateFile);
    if (hasMeta && (other || (meta.verificacao !== check(t.title, body) && meta.verificacao !== check(t.title, bodyOf(t))))) {
      t.updatedAt = new Date(Math.max((parseIso(t.updatedAt) || 0) + 1, Number(f.mtime) || 0)).toISOString();
    }
    templates.push(t);
    pathById.set(t.id, path);
  }
  const { ctl, unknown } = splitControl(control, ['excluidas']);
  const deleted = Array.isArray(ctl.excluidas) ? [...ctl.excluidas] : [];
  const vanished = [];
  const before = prev && prev.templateIds;
  if (before && before.size) {
    const dead = new Set(deleted.map((t) => t && t.id));
    const gone = [...before].filter((id) => !used.has(id) && !dead.has(id));
    // Quase tudo sumiu de uma vez (pasta ainda sincronizando?): não vira exclusão.
    if (!(gone.length > 20 && gone.length > before.size * 0.5)) {
      for (const id of gone) { vanished.push({ id, kind: 'template' }); deleted.push({ id, kind: 'template', deletedAt: nowIso }); }
    }
  }
  return { data: { templates, deleted, trash: [], unknown: areaUnknown(TEMPLATES_DIR, unknown) }, pathById, vanished };
}

/** Ids que podem ter o arquivo apagado (excluídos ou renomeados). */
export function removableTemplateIds(snap) {
  return new Set([...(snap.deleted || []), ...(snap.templates || [])].map((x) => x.id));
}
