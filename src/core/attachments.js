// Notas Workflow Web - anexos das notas (sem DOM). O arquivo fica em anexos/<id da nota>/, ao lado
// da pasta notas; a nota guarda a lista e, no .md, a seção "## Anexos" tem um link por arquivo.
// Renomear muda só o nome mostrado: o arquivo continua com o nome dele, e o link nunca quebra.

import { isValidId, parseIso, PEOPLE_HOOKS } from './model.js';
import { safeName, nameKey } from './vault.js';
import { cleanMeta, metaParts } from './unknown.js';

export const ATTACHMENTS_DIR = 'anexos';
export const ATTACHMENTS_TITLE = '## Anexos';
export const MAX_ATTACHMENT = 50 * 1024 * 1024;
export const BIG_ATTACHMENT = 10 * 1024 * 1024;
const MAX_FILE_NAME = 120;
/** Programas e scripts nunca entram (o servidor local confere de novo). */
export const BLOCKED_EXT = new Set('exe bat cmd com msi msp msu msix appx scr pif js jse mjs vbs vbe ws wsf wsh wsc ps1 psm1 psd1 hta jar jnlp lnk url scf reg cpl inf ins isp dll sys drv ocx gadget msc application sh bash zsh command app dmg pkg deb rpm apk scpt scptd workflow action py pyw rb pl php'.split(' '));

export const extOf = (name) => { const m = /\.([^.]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
export const isBlocked = (name) => BLOCKED_EXT.has(extOf(String(name || '').replace(/[.\s]+$/, '')));
export const attachmentKey = (a) => `${a.dir}/${a.file}`;

const clean = (v) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
const okFile = (v) => typeof v === 'string' && v && v.length <= 255 && !/[\\/\u0000-\u001f]/.test(v) && !v.startsWith('.') && v !== '..' && !isBlocked(v);

/** [{dir, file, name, size, addedAt}] válidos, sem repetir arquivo. */
export function cleanAttachments(raw) {
  const out = [];
  const seen = new Set();
  for (const a of Array.isArray(raw) ? raw : []) {
    if (!a || typeof a !== 'object' || !isValidId(a.dir) || !okFile(a.file)) continue;
    const key = attachmentKey(a);
    if (seen.has(key)) continue;
    seen.add(key);
    const t = parseIso(a.addedAt);
    out.push({ dir: a.dir, file: a.file, name: clean(a.name) || a.file, size: Number.isFinite(a.size) && a.size >= 0 ? Math.floor(a.size) : 0, addedAt: t === null ? '' : new Date(t).toISOString(), ...(cleanMeta(a.meta).length ? { meta: cleanMeta(a.meta) } : {}) });
    if (out.length >= 200) break;
  }
  return out;
}

const enc = (s) => encodeURIComponent(s).replace(/[()'*!~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const dec = (s) => { try { return decodeURIComponent(s); } catch { return ''; } };

/** A seção no .md. prefix: "../" repetido até a pasta de cima de notas (a mesma nota em outro lugar muda só isto). */
export function attachmentsText(list, prefix = '') {
  if (!list || !list.length) return '';
  return [ATTACHMENTS_TITLE, '', ...list.map((a) => `- [${a.name.replace(/[\\[\]]/g, '\\$&')}](${prefix}${ATTACHMENTS_DIR}/${enc(a.dir)}/${enc(a.file)}) <!-- tamanho: ${a.size}${a.addedAt ? `; anexado: ${a.addedAt}` : ''}${(a.meta || []).map((p) => `; ${p}`).join('')} -->`)].join('\n');
}

const META_KEYS = new Set(['tamanho', 'anexado']);
const LINE_RE = /^[-*] \[((?:\\.|[^\]\\])*)\]\((?:\.{1,2}\/)*anexos\/([^/()\s]+)\/([^/()\s]+)\)\s*(?:<!--([\s\S]*?)-->)?\s*$/;

/** Separa a seção Anexos do texto da nota. Um "## Anexos" escrito à mão, sem os links, fica no texto. */
export function splitAttachments(text) {
  const none = { text, attachments: [] };
  if (!text || !text.includes(`${ATTACHMENTS_DIR}/`)) return none;
  const lines = text.split('\n');
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    if (lines[at].trim() !== ATTACHMENTS_TITLE) continue;
    const items = [];
    let i = at + 1;
    for (; i < lines.length; i += 1) {
      if (!lines[i].trim()) continue;
      const m = LINE_RE.exec(lines[i].trim());
      if (!m) break;
      const meta = m[4] || '';
      const size = /tamanho:\s*(\d+)/.exec(meta);
      const added = /anexado:\s*(\S+)/.exec(meta);
      items.push({ dir: dec(m[2]), file: dec(m[3]), name: m[1].replace(/\\(.)/g, '$1'), size: size ? Number(size[1]) : 0, addedAt: added ? added[1].replace(/;$/, '') : '', meta: metaParts(meta, META_KEYS) });
    }
    const attachments = cleanAttachments(items);
    if (!attachments.length) return none;
    const before = lines.slice(0, at).join('\n').replace(/\n+$/, '');
    const after = lines.slice(i).join('\n');
    return { text: [before, after].filter(Boolean).join('\n\n'), attachments };
  }
  return none;
}

/** Texto da nota com a seção Anexos no fim (antes das Tarefas). */
export function withAttachments(text, list) {
  const t = attachmentsText(list);
  if (!t) return text;
  const base = text.replace(/\n+$/, '');
  return base ? `${base}\n\n${t}` : t;
}

/** Nome de arquivo livre na pasta da nota: "Ata.pdf", depois "Ata (2).pdf". */
export function freeFileName(name, taken) {
  const ext = extOf(name);
  const raw = ext ? name.slice(0, -(ext.length + 1)) : name;
  const base = safeName(raw, 'Arquivo').slice(0, MAX_FILE_NAME).trim();
  const tail = ext ? `.${name.slice(-ext.length)}` : '';
  const used = new Set([...taken].map((n) => nameKey(n)));
  let out = `${base}${tail}`;
  for (let n = 2; used.has(nameKey(out)); n += 1) out = `${base} (${n})${tail}`;
  return out;
}

/** Nome novo digitado: mantém a terminação do arquivo, para ele continuar abrindo no programa certo. */
export function renamedTo(a, value) {
  const v = clean(value);
  const ext = extOf(a.file);
  return !v || !ext || extOf(v) === ext ? v : `${v}.${a.file.slice(-ext.length)}`;
}

/** "340 bytes", "12 KB", "3,4 MB". */
export function sizeText(n) {
  if (n < 1024) return `${n} ${n === 1 ? 'byte' : 'bytes'}`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}
const KINDS = { pdf: 'PDF', doc: 'Word', docx: 'Word', xls: 'Excel', xlsx: 'Excel', csv: 'Planilha CSV', ppt: 'PowerPoint', pptx: 'PowerPoint', txt: 'Texto', md: 'Texto Markdown', png: 'Imagem PNG', jpg: 'Imagem JPG', jpeg: 'Imagem JPG', gif: 'Imagem GIF', zip: 'Zip', msg: 'E-mail', eml: 'E-mail', mp4: 'Vídeo', mp3: 'Áudio' };
export const kindText = (name) => KINDS[extOf(name)] || (extOf(name) ? `Arquivo ${extOf(name).toUpperCase()}` : 'Arquivo');

/** A mesma nota mudada nos dois computadores: ficam os anexos dos dois. */
export function mergeAttachments(winner, loser) {
  const have = new Set((winner.attachments || []).map(attachmentKey));
  const extra = (loser.attachments || []).filter((a) => !have.has(attachmentKey(a)));
  return extra.length ? { ...winner, attachments: cleanAttachments([...(winner.attachments || []), ...extra]) } : winner;
}

/**
 * Arquivos da pasta anexos que já podem ser apagados. files: [{dir, file, mtime}]. Só com certeza:
 * a nota foi excluída e saiu da Lixeira, ou a nota existe, não usa mais o arquivo e ele tem mais
 * de 30 dias. Pasta de nota desconhecida (ainda sincronizando) nunca é mexida.
 */
export function sweepable(data, files, now = Date.now()) {
  const used = new Set();
  const live = new Set();
  const trashed = new Set();
  const add = (n) => { for (const a of (n && n.attachments) || []) used.add(attachmentKey(a)); };
  for (const n of data.notes) { live.add(n.id); add(n); }
  for (const e of data.trash) for (const x of [e.item, ...(e.children || [])]) { if (x) trashed.add(x.id); add(x); }
  const gone = new Set(data.deleted.filter((t) => t.kind === 'note').map((t) => t.id));
  return files.filter((f) => {
    if (used.has(attachmentKey(f)) || trashed.has(f.dir)) return false;
    if (live.has(f.dir)) return Number(f.mtime) > 0 && now - f.mtime > 30 * 86400000;
    return gone.has(f.dir);
  });
}

export function installAttachments(Store, StoreError) {
  const P = Store.prototype;
  const listOf = (store, id) => { const n = store.getNote(id); if (!n) throw new StoreError('Esta nota foi excluída.'); return n.attachments || []; };
  P.addAttachments = function addAttachments(id, items) {
    const before = listOf(this, id);
    const next = this.updateNote(id, { attachments: [...before, ...items] });
    this.pushUndo(`${items.length === 1 ? 'Anexo removido' : 'Anexos removidos'}`, () => {
      const drop = new Set(items.map(attachmentKey));
      this.updateNote(id, { attachments: listOf(this, id).filter((a) => !drop.has(attachmentKey(a))) });
    });
    return next;
  };
  P.renameAttachment = function renameAttachment(id, key, value) {
    const list = listOf(this, id);
    const cur = list.find((a) => attachmentKey(a) === key);
    if (!cur) throw new StoreError('Este anexo foi removido.');
    const name = renamedTo(cur, value);
    if (!name) throw new StoreError('O nome não pode ficar vazio.');
    if (name === cur.name) return cur;
    const set = (v) => this.updateNote(id, { attachments: listOf(this, id).map((a) => (attachmentKey(a) === key ? { ...a, name: v } : a)) });
    set(name);
    this.pushUndo(`Anexo voltou para ${cur.name}`, () => set(cur.name));
    return { ...cur, name };
  };
  /** Tira da nota; o arquivo fica guardado por 30 dias, para o Desfazer e o outro computador. */
  P.removeAttachment = function removeAttachment(id, key) {
    const list = listOf(this, id);
    const i = list.findIndex((a) => attachmentKey(a) === key);
    if (i === -1) return null;
    this.updateNote(id, { attachments: list.filter((_, k) => k !== i) });
    this.pushUndo(`Anexo ${list[i].name} de volta`, () => {
      const now = [...listOf(this, id)];
      now.splice(Math.min(i, now.length), 0, list[i]);
      this.updateNote(id, { attachments: now });
    });
    return list[i];
  };
}

PEOPLE_HOOKS.attachments = cleanAttachments;
