// Notas Workflow Web - importar arquivos .md (sem DOM). Aceita:
//  1. Notas da pasta "notas" desta ferramenta (com cabeçalho: id, status, datas): a nota volta
//     com o mesmo id; se ela já existe aqui, fica a versão alterada por último.
//  2. Arquivos de "Exportar como documento" em Markdown: uma nota por arquivo ou um caderno
//     ou pasta inteira num arquivo só (cada nota vira uma nota de novo, com status e local).
//  3. Qualquer .md: o título é o "# Título" da primeira linha ou o nome do arquivo.
// Subpastas viram pastas e cadernos com as mesmas regras da pasta "notas"; pastas e cadernos
// que já existem com o mesmo nome são reaproveitados.

import { readVault, parseFrontMatter, laneFrom, nfc, hash, FOLDER_MARKER, NOTEBOOK_MARKER } from './vault.js';
import { fold } from './search.js';
import { textToHtml } from './markup.js';
import {
  newId, cleanText, cleanTags, isValidId, parseIso, MAX_TITLE, MAX_NAME, MAX_CONTENT, FOLDER_COLORS, NOTEBOOK_COLORS, DEFAULT_LANE,
} from './model.js';

export const MD_RE = /\.(md|markdown)$/i;
export const MD_BATCH = 5000;
export const MAX_MD_FILE = 16 * 1024 * 1024;

const STATUS_LINE = /^\*Status: (.+?)\*\s*$/;
const META_LINE = /^\*(.+?)\*\s*$/;

/** "05/12/2026 às 14:07" -> ISO (hora local), ou null. */
function parseBrDate(text) {
  const m = /(\d{2})\/(\d{2})\/(\d{4}) às (\d{2}):(\d{2})/.exec(text || '');
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Tira um nível de título por nível da nota (a exportação somou o nível da nota). */
function unshiftHeadings(lines, level) {
  return lines.map((l) => {
    const m = /^(#{1,6}) (.*)$/.exec(l);
    if (!m) return l;
    return `${'#'.repeat(Math.min(6, Math.max(1, m[1].length - level)))} ${m[2]}`;
  });
}

/** A exportação põe uma linha em branco depois de cada parágrafo e "  " nas quebras de linha:
 * volta para a marcação do editor (fora dos blocos de código). */
function compactExport(lines) {
  const out = [];
  let code = false;
  for (const l of lines) {
    if (l.trim() === '```') code = !code;
    if (!code && !l.trim()) continue;
    out.push(code ? l : l.replace(/ {2}$/, ''));
  }
  return out;
}

function trimBlank(lines) {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a].trim()) a += 1;
  while (b > a && !lines[b - 1].trim()) b -= 1;
  return lines.slice(a, b);
}

/** Linhas de metadados logo depois do título: status, local e datas. */
function readMeta(lines, from) {
  let i = from;
  while (i < lines.length && !lines[i].trim()) i += 1;
  const meta = {};
  if (i >= lines.length || !STATUS_LINE.test(lines[i])) return null;
  while (i < lines.length && META_LINE.test(lines[i])) {
    const t = META_LINE.exec(lines[i])[1];
    let m;
    if ((m = /^Status: (.+)$/.exec(t))) meta.status = m[1];
    else if ((m = /^Local: (.+)$/.exec(t))) meta.local = m[1];
    else if (/^Criada /.test(t)) {
      const [c, u] = t.split(';');
      meta.created = parseBrDate(c);
      meta.updated = parseBrDate(u);
    }
    i += 1;
  }
  meta.end = i;
  return meta;
}

/** "Caderno X (pasta Y)", "Caderno X", "Pasta Y" ou "Nota solta". */
function parseLocal(text) {
  let m = /^Caderno (.+) \(pasta (.+)\)$/.exec(text || '');
  if (m) return { notebook: m[1], folder: m[2] };
  m = /^Caderno (.+)$/.exec(text || '');
  if (m) return { notebook: m[1], folder: null };
  m = /^Pasta (.+)$/.exec(text || '');
  if (m) return { notebook: null, folder: m[1] };
  return null;
}

/**
 * Um arquivo sem cabeçalho vira uma ou mais notas: [{title, body, status, created, updated,
 * place: {notebook, folder, direct}|null}].
 */
export function parseMarkdownDocument(text, fileTitle) {
  const lines = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  let first = 0;
  while (first < lines.length && !lines[first].trim()) first += 1;
  const h1 = first < lines.length ? /^# (.+?)\s*$/.exec(lines[first]) : null;
  // Uma nota exportada: "# Título" e logo depois "*Status: …*".
  if (h1) {
    const meta = readMeta(lines, first + 1);
    if (meta) {
      return [{
        title: h1[1], body: compactExport(unshiftHeadings(lines.slice(meta.end), 1)).join('\n'), status: meta.status,
        created: meta.created, updated: meta.updated, place: meta.local ? parseLocal(meta.local) : null,
      }];
    }
    // Um caderno ou uma pasta exportados num arquivo só.
    const doc = /^(Caderno|Pasta) (.+)$/.exec(h1[1]);
    const starts = [];
    for (let i = first + 1; i < lines.length; i += 1) {
      const m = /^(#{2,3}) (.+?)\s*$/.exec(lines[i]);
      if (m && readMeta(lines, i + 1)) starts.push({ i, level: m[1].length, title: m[2] });
    }
    if (doc && starts.length) {
      const isFolder = doc[1] === 'Pasta';
      const out = [];
      let group = null;
      let idx = first + 1;
      const groupAt = (upTo) => {
        for (let i = idx; i < upTo; i += 1) {
          const g = /^## (.+?)\s*$/.exec(lines[i]);
          if (g && isFolder) group = g[1];
        }
      };
      starts.forEach((s, k) => {
        groupAt(s.i);
        const meta = readMeta(lines, s.i + 1);
        let end = k + 1 < starts.length ? starts[k + 1].i : lines.length;
        // Um "## Caderno" entre duas notas da pasta fecha a nota anterior.
        if (isFolder) for (let i = meta.end; i < end; i += 1) if (/^## /.test(lines[i])) { end = i; break; }
        idx = end;
        const place = isFolder
          ? (group && group !== 'Notas direto na pasta' ? { notebook: group, folder: doc[2] } : { notebook: null, folder: doc[2] })
          : { notebook: doc[2], folder: null, keepFolder: true };
        out.push({
          title: s.title, body: compactExport(unshiftHeadings(lines.slice(meta.end, end), s.level)).join('\n'),
          status: meta.status, created: meta.created, updated: meta.updated, place,
        });
      });
      return out;
    }
    // Qualquer .md com "# Título" na primeira linha.
    return [{ title: h1[1], body: trimBlank(lines.slice(first + 1)).join('\n'), place: null }];
  }
  return [{ title: fileTitle, body: trimBlank(lines).join('\n'), place: null }];
}

/**
 * files: [{path, text, mtime}] com caminhos relativos ("Trabalho/Projeto X/nota.md").
 * data: dados atuais (store.data). Devolve {incoming, report}: incoming vai para importInto.
 */
export function importMarkdown(files, data, { now = Date.now(), device = '', dirs = [] } = {}) {
  const stamp = new Date(now).toISOString();
  const report = { files: 0, notes: 0, updated: 0, skipped: 0, duplicates: 0, folders: 0, notebooks: 0 };
  const md = files
    .map((f) => ({ ...f, path: nfc(f.path).split('/').filter(Boolean).join('/') }))
    .filter((f) => MD_RE.test(f.path) && !f.path.split('/').some((p) => p.startsWith('.')))
    .map((f) => ({ ...f, path: f.path.replace(/\.markdown$/i, '.md') }));
  const markers = new Set([FOLDER_MARKER, NOTEBOOK_MARKER]);
  report.files = md.filter((f) => !markers.has(f.path.split('/').pop())).length;
  // dirs: todas as pastas da importação (num lote só chega parte dos arquivos, mas uma pasta
  // com subpastas continua sendo pasta e não caderno).
  const r = readVault({ files: md.map((f) => ({ path: f.path, text: f.text, mtime: f.mtime || now })), dirs: dirs.map(nfc), now });

  // ---- pastas e cadernos: os que já existem (pelo id ou pelo nome) são reaproveitados ------
  const newFolders = [];
  const newNotebooks = [];
  const folderByKey = new Map(data.folders.map((f) => [fold(f.name).trim(), f.id]));
  const liveFolder = new Set(data.folders.map((f) => f.id));
  const liveNotebook = new Set(data.notebooks.map((n) => n.id));
  const nbKey = (folderId, name) => `${folderId || ''}|${fold(name).trim()}`;
  const notebookByKey = new Map(data.notebooks.map((n) => [nbKey(n.folderId, n.name), n.id]));
  const folderId = (name, color, srcId) => {
    if (srcId && liveFolder.has(srcId)) return srcId;
    const key = fold(name).trim();
    if (folderByKey.has(key)) return folderByKey.get(key);
    const f = { id: newId(), name: cleanText(name, MAX_NAME) || 'Sem nome', color: color || FOLDER_COLORS[0], createdAt: stamp, updatedAt: stamp };
    newFolders.push(f);
    folderByKey.set(key, f.id);
    return f.id;
  };
  const notebookId = (name, inFolder, color, srcId) => {
    if (srcId && liveNotebook.has(srcId)) return srcId;
    const key = nbKey(inFolder, name);
    if (notebookByKey.has(key)) return notebookByKey.get(key);
    const nb = { id: newId(), name: cleanText(name, MAX_NAME) || 'Sem nome', color: color || NOTEBOOK_COLORS[0], folderId: inFolder || null, createdAt: stamp, updatedAt: stamp };
    newNotebooks.push(nb);
    notebookByKey.set(key, nb.id);
    return nb.id;
  };
  const placeId = new Map();
  for (const f of r.data.folders) placeId.set(f.id, folderId(f.name, f.color, f.id));
  for (const nb of r.data.notebooks) placeId.set(nb.id, notebookId(nb.name, nb.folderId ? placeId.get(nb.folderId) : null, nb.color, nb.id));

  // ---- notas ---------------------------------------------------------------------------------
  const liveNote = new Map(data.notes.map((n) => [n.id, n]));
  const gone = new Set((data.deleted || []).map((t) => t.id));
  for (const e of data.trash || []) { if (e && e.item) gone.add(e.item.id); for (const c of e.children || []) if (c) gone.add(c.id); }
  const dupKey = (n) => `${fold(n.title)}|${hash(n.content || '')}|${(n.content || '').length}|${n.notebookId || ''}|${n.folderId || ''}`;
  const seen = new Set(data.notes.map(dupKey));
  const takenIds = new Set();
  const out = [];
  const byPath = new Map(md.map((f) => [f.path, f]));

  const add = (note, keepId) => {
    const key = dupKey(note);
    if (keepId && isValidId(note.id) && !gone.has(note.id) && !takenIds.has(note.id)) {
      const cur = liveNote.get(note.id);
      if (cur) {
        if ((parseIso(note.updatedAt) || 0) > (parseIso(cur.updatedAt) || 0)) { out.push(note); report.updated += 1; } else report.skipped += 1;
        takenIds.add(note.id);
        return;
      }
      takenIds.add(note.id);
    } else {
      note.id = newId();
    }
    if (seen.has(key)) { report.duplicates += 1; return; }
    seen.add(key);
    out.push(note);
    report.notes += 1;
  };

  for (const n of r.data.notes) {
    const path = r.pathById.get(n.id);
    const file = byPath.get(path);
    const { meta, hasMeta } = parseFrontMatter(file ? file.text : '');
    const dirNotebook = n.notebookId ? placeId.get(n.notebookId) : null;
    const dirFolder = n.folderId ? placeId.get(n.folderId) : null;
    if (hasMeta && (meta.id || meta.titulo !== undefined || meta.status !== undefined)) {
      // Nota desta ferramenta (ou com cabeçalho): o que está no cabeçalho vale.
      add({ ...n, id: meta.id ? n.id : null, notebookId: dirNotebook, folderId: dirNotebook ? null : dirFolder }, Boolean(meta.id));
      continue;
    }
    const base = (path || '').split('/').pop().replace(/\.md$/i, '');
    const mtimeIso = new Date(Number(file && file.mtime) || now).toISOString();
    const body = hasMeta ? parseFrontMatter(file.text).body : (file ? file.text : '');
    const dirFolderOfNotebook = dirNotebook ? (data.notebooks.concat(newNotebooks).find((x) => x.id === dirNotebook) || {}).folderId || null : null;
    for (const part of parseMarkdownDocument(body, base)) {
      let nb = dirNotebook;
      let fd = dirNotebook ? null : dirFolder;
      if (part.place && (part.place.keepFolder || (!dirNotebook && !dirFolder))) {
        const parentFolder = part.place.keepFolder ? (dirFolder || dirFolderOfNotebook) : null;
        const fId = part.place.folder ? folderId(part.place.folder) : parentFolder;
        if (part.place.notebook) { nb = notebookId(part.place.notebook, fId); fd = null; } else { nb = null; fd = fId; }
      }
      const laneId = part.status ? laneFrom(part.status) : (hasMeta ? laneFrom(meta.status) : DEFAULT_LANE);
      const created = part.created || mtimeIso;
      const updated = part.updated || part.created || mtimeIso;
      add({
        id: null,
        title: cleanText(part.title, MAX_TITLE) || 'Sem título',
        content: part.body ? textToHtml(part.body).slice(0, MAX_CONTENT) : '',
        tags: hasMeta ? cleanTags(meta.tags) : [],
        laneId,
        notebookId: nb || null,
        folderId: nb ? null : fd || null,
        createdAt: created,
        updatedAt: updated,
        completedAt: laneId === 'done' ? updated : null,
        updatedBy: cleanText(device, MAX_NAME),
      }, false);
    }
  }

  report.folders = newFolders.length;
  report.notebooks = newNotebooks.length;
  return {
    incoming: { folders: newFolders, notebooks: newNotebooks, notes: out, deleted: [], trash: [], orderedAt: {} },
    report,
  };
}

/** Soma os resumos dos lotes. */
export function addReports(a, b) {
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = (out[k] || 0) + b[k];
  return out;
}

/** Todas as pastas dos caminhos (para importar em lotes). */
export function dirsOf(paths) {
  const out = new Set();
  for (const p of paths) {
    const parts = nfc(p).split('/').filter(Boolean);
    for (let i = 1; i < parts.length; i += 1) out.add(parts.slice(0, i).join('/'));
  }
  return [...out];
}

/** "Importado de 12 arquivos: 15 notas novas, 2 atualizadas…". */
export function importMarkdownSummary(report) {
  const parts = [];
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  parts.push(n(report.notes, 'nota nova', 'notas novas'));
  if (report.updated) parts.push(n(report.updated, 'nota atualizada', 'notas atualizadas'));
  if (report.skipped) parts.push(`${n(report.skipped, 'nota já estava', 'notas já estavam')} com a versão mais nova`);
  if (report.duplicates) parts.push(`${n(report.duplicates, 'nota repetida ignorada', 'notas repetidas ignoradas')}`);
  if (report.notebooks) parts.push(n(report.notebooks, 'caderno criado', 'cadernos criados'));
  if (report.folders) parts.push(n(report.folders, 'pasta criada', 'pastas criadas'));
  return `Importado de ${n(report.files, 'arquivo', 'arquivos')}: ${parts.join(', ')}.`;
}
