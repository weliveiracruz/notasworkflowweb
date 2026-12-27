// Notas Workflow Web - comentários das notas (sem DOM): o que aconteceu com a nota, com data, separado
// do que ela é. No .md ficam depois do conteúdo, na seção "## Comentários", um subtítulo por comentário:
//
//   ### 2026-12-18 14:30 — Mac <!-- id: k3x9; alterado: 2026-12-19T12:00:00.000Z -->
//
// O texto usa a marcação das notas. Títulos escritos dentro de um comentário começam no nível 4,
// para nunca se confundirem com o começo de outro comentário nem com outra seção da nota.
//
// O histórico dos candidatos (candidates.js) usa as mesmas funções, com outro título: é o parâmetro kind.

import { newId, isValidId, parseIso, cleanText, contentWithTasks, MAX_CONTENT, MAX_NAME, PEOPLE_HOOKS } from './model.js';
import { textToHtml, htmlToText, escapeHtml } from './markup.js';
import { hash } from './hash.js';
import { cleanMeta, metaParts } from './unknown.js';

/**
 * Tipo de lista com data dentro de um .md. key: propriedade do item; title, re: a seção; other: aviso da
 * outra versão, na mesclagem; own: dados do comentário do subtítulo; read, write, clean: os que só este tipo tem.
 */
export const COMMENTS = {
  key: 'comments', title: '## Comentários', re: /^##\s+Coment[áa]rios\s*$/m, other: '(outra versão deste comentário)',
  own: () => false, read: () => ({}), write: () => [], clean: () => ({}),
};
const HEAD_RE = /^###\s+(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?:\s+[—–-]\s+(.*?))?\s*(?:<!--((?:(?!-->).)*)-->)?\s*$/;
const META_KEYS = new Set(['id', 'alterado']);
const FENCE_RE = /^\s*```\s*$/;
/** Há uma seção de comentários neste texto? (teste rápido, antes de separar de verdade) */
export const mayHaveComments = (text, kind = COMMENTS) => text.includes('\n###') && kind.re.test(text);

const pad = (n) => String(n).padStart(2, '0');
/** "2026-12-18 14:30", na hora deste computador. */
export function stampOf(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function okStamp(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(typeof v === 'string' ? v : '');
  if (!m) return false;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d));
  return y > 0 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d && h < 24 && mi < 60;
}
/** "18/12/2026 às 14:30" */
export const stampText = (at) => `${at.slice(8, 10)}/${at.slice(5, 7)}/${at.slice(0, 4)} às ${at.slice(11)}`;
/** Título do comentário: "18/12/2026 às 14:30, Mac". */
export const commentTitle = (c) => (c.device ? `${stampText(c.at)}, ${c.device}` : stampText(c.at));

// O nome do computador vai num título do arquivo: sem o que tem sentido na marcação.
const cleanDevice = (v) => cleanText(String(v || '').replace(/[<>`*~[\]\\|]/g, ' ').replace(/\s+/g, ' ').trim(), MAX_NAME);

/** Títulos 1 e 2 viram 4, e 3 vira 5 (abaixo do título do comentário), menos dentro de um bloco de código. */
export function lowerHeadings(md) {
  if (!/^#{1,3}\s/m.test(md)) return md;
  let code = false;
  return md.split('\n').map((l) => {
    if (FENCE_RE.test(l)) { code = !code; return l; }
    const m = code ? null : /^(#{1,3})(\s.*)$/.exec(l);
    return m ? `${m[1].length === 3 ? '#####' : '####'}${m[2]}` : l;
  }).join('\n');
}
const trimBlank = (md) => md.replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '');
const bodyText = (html) => trimBlank(lowerHeadings(htmlToText(html || '').replace(/\r\n?/g, '\n')));
/** O conteúdo como fica guardado (e como volta do arquivo). */
export const cleanContent = (html) => textToHtml(bodyText(html));

const orderOf = (list) => list.map((c, i) => [c, i]).sort((a, b) => (a[0].at < b[0].at ? -1 : a[0].at > b[0].at ? 1 : a[1] - b[1])).map(([c]) => c);

/** [{id, at, device, content, updatedAt?, meta?}] válidos, do mais antigo ao mais recente, sem id repetido. */
export function cleanComments(raw, kind = COMMENTS) {
  const out = [];
  const seen = new Set();
  for (const c of Array.isArray(raw) ? raw : []) {
    if (!c || typeof c !== 'object' || !okStamp(c.at) || typeof c.content !== 'string') continue;
    const device = cleanDevice(c.device);
    let id = isValidId(c.id) ? c.id : `m-${hash([c.at, device, c.content].join('\u0001'))}`;
    // Copiado e colado no arquivo: o segundo ganha outro id, sempre o mesmo.
    for (let n = 2; seen.has(id); n += 1) id = `m-${hash([id, c.at, c.content, n].join('\u0001'))}`;
    seen.add(id);
    const t = parseIso(c.updatedAt);
    const meta = cleanMeta(c.meta);
    out.push({ id, at: c.at, device, content: c.content, ...kind.clean(c), ...(t === null ? {} : { updatedAt: new Date(t).toISOString() }), ...(meta.length ? { meta } : {}) });
  }
  return orderOf(out);
}

/** A seção no .md. */
export function commentsText(list, kind = COMMENTS) {
  if (!list || !list.length) return '';
  return [kind.title, ...list.map((c) => {
    const more = [`id: ${c.id}`, ...kind.write(c), ...(c.updatedAt ? [`alterado: ${c.updatedAt}`] : []), ...(c.meta || [])].join('; ');
    const body = bodyText(c.content);
    return `### ${c.at}${c.device ? ` — ${c.device}` : ''} <!-- ${more} -->${body ? `\n\n${body}` : ''}`;
  })].join('\n\n');
}

/** Texto da nota com a seção Comentários depois do conteúdo (antes dos Anexos e das Tarefas). */
export function withComments(text, list, kind = COMMENTS) {
  const t = commentsText(list, kind);
  if (!t) return text;
  const base = text.replace(/\n+$/, '');
  return base ? `${base}\n\n${t}` : t;
}

/**
 * Separa a seção Comentários do texto da nota. Só vale quando o que vem logo depois de "## Comentários"
 * é um subtítulo com data e hora: um título com esse nome escrito no texto continua sendo texto.
 * A seção vai até o primeiro título de nível 1 ou 2 depois do último comentário; o que vier depois volta para o conteúdo.
 */
export function splitComments(text, kind = COMMENTS) {
  const none = { text, comments: [] };
  if (!text || !mayHaveComments(text, kind)) return none;
  const lines = text.split('\n');
  const code = [];
  let inside = false;
  lines.forEach((l, i) => { if (FENCE_RE.test(l)) { code[i] = true; inside = !inside; } else code[i] = inside; });
  const headAt = (i) => {
    const m = code[i] ? null : HEAD_RE.exec(lines[i]);
    return m && okStamp(`${m[1]} ${m[2]}`) ? m : null;
  };
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    if (code[at] || !kind.re.test(lines[at])) continue;
    let i = at + 1;
    while (i < lines.length && !lines[i].trim()) i += 1;
    if (i >= lines.length || !headAt(i)) continue;
    // Um título 2 entre dois comentários, escrito à mão, é texto do comentário: o fim só vem depois do último.
    let last = i;
    for (let k = i; k < lines.length; k += 1) if (headAt(k)) last = k;
    const items = [];
    let body = [];
    const close = () => { if (items.length) items[items.length - 1].content = textToHtml(trimBlank(lowerHeadings(body.join('\n')))); body = []; };
    for (; i < lines.length; i += 1) {
      const m = headAt(i);
      if (m) {
        close();
        const more = m[4] || '';
        const id = /(?:^|;)\s*id:\s*([\w-]+)/.exec(more);
        const edited = /(?:^|;)\s*alterado:\s*([^\s;]+)/.exec(more);
        items.push({ id: id ? id[1] : '', at: `${m[1]} ${m[2]}`, device: m[3] || '', updatedAt: edited ? edited[1] : '', ...kind.read(more), meta: metaParts(more, META_KEYS).filter((p) => !kind.own(p)) });
      } else if (i > last && !code[i] && /^#{1,2}\s/.test(lines[i])) break;
      else body.push(lines[i]);
    }
    close();
    const before = lines.slice(0, at).join('\n').replace(/\n+$/, '');
    const after = lines.slice(i).join('\n');
    return { text: [before, after].filter(Boolean).join('\n\n'), comments: cleanComments(items, kind) };
  }
  return none;
}

/** Conteúdo, tarefas e comentários num HTML só: exportação. */
export function contentWithComments(note) {
  const base = contentWithTasks(note);
  const list = (note && note.comments) || [];
  if (!list.length) return base;
  return `${base}<h2>Comentários</h2>${list.map((c) => `<h3>${escapeHtml(commentTitle(c))}</h3>${c.content}`).join('')}`;
}
/** Só o texto dos comentários, para a busca. */
export const commentsHtml = (note) => (!note || !note.comments ? '' : note.comments.map((c) => `<p></p>${c.content}`).join(''));

/**
 * A mesma nota mudada nos dois computadores: ficam os comentários dos dois, um a um. O mesmo comentário
 * alterado: vale a última alteração, e, se os dois lados o alteraram, a outra versão fica junto.
 */
export function mergeComments(winner, loser, kind = COMMENTS) {
  const a = winner[kind.key] || [];
  const b = loser[kind.key] || [];
  if (!b.length) return winner;
  const mine = new Map(a.map((c) => [c.id, c]));
  const swap = new Map();
  const extra = [];
  const time = (c) => parseIso(c.updatedAt) || 0;
  for (const c of b) {
    const w = mine.get(c.id);
    if (!w) { extra.push(c); continue; }
    if (w.content === c.content && w.at === c.at) continue;
    const newer = time(c) > time(w) ? c : w;
    const older = newer === c ? w : c;
    if (newer === c) swap.set(c.id, c);
    // Só um lado alterou: a outra é a versão de antes. Os dois (ou nenhum diz quando): guarda as duas.
    if (time(newer) && !time(older)) continue;
    const id = `m-${hash([older.id, older.updatedAt || '', older.content].join('\u0001'))}`;
    if (!mine.has(id) && !b.some((x) => x.id === id)) extra.push({ ...older, id, content: `${older.content}<p><em>${kind.other}</em></p>` });
  }
  if (!extra.length && !swap.size) return winner;
  return { ...winner, [kind.key]: cleanComments([...a.map((c) => swap.get(c.id) || c), ...extra], kind) };
}

/** O texto a guardar, ou um erro: vazio ou acima do limite. Nunca corta: quem escreveu decide o que tirar. */
export function checkedContent(html, StoreError, { empty, name }) {
  const text = bodyText(html);
  if (!text.trim()) throw new StoreError(empty);
  const n = (v) => v.toLocaleString('pt-BR');
  if (text.length > MAX_CONTENT) throw new StoreError(`${name} tem ${n(text.length)} caracteres, e o máximo é ${n(MAX_CONTENT)}. Nada foi salvo.`);
  return cleanContent(html);
}

export function installComments(Store, StoreError) {
  const P = Store.prototype;
  const listOf = (store, id) => { const n = store.getNote(id); if (!n) throw new StoreError('Esta nota foi excluída.'); return n.comments || []; };
  const textOf = (html) => checkedContent(html, StoreError, { empty: 'Escreva o comentário.', name: 'O comentário' });
  P.addComment = function addComment(noteId, html) {
    const list = listOf(this, noteId);
    const c = { id: newId(), at: stampOf(this.clock()), device: this.device, content: textOf(html) };
    const next = this.updateNote(noteId, { comments: [...list, c] });
    this.pushUndo('Comentário removido', () => this.updateNote(noteId, { comments: listOf(this, noteId).filter((x) => x.id !== c.id) }));
    return next.comments.find((x) => x.id === c.id);
  };
  P.updateComment = function updateComment(noteId, id, html) {
    const cur = listOf(this, noteId).find((c) => c.id === id);
    if (!cur) throw new StoreError('Este comentário foi excluído.');
    const content = textOf(html);
    if (content === cur.content) return cur;
    const set = (c) => this.updateNote(noteId, { comments: listOf(this, noteId).map((x) => (x.id === id ? c(x) : x)) });
    const next = set((x) => ({ ...x, content, updatedAt: this.now() }));
    // Desfazer também é uma alteração: assim o texto de antes vale nos outros computadores.
    this.pushUndo('Comentário voltou ao texto de antes', () => set((x) => ({ ...x, content: cur.content, updatedAt: this.now() })));
    return next.comments.find((x) => x.id === id);
  };
  P.removeComment = function removeComment(noteId, id) {
    const list = listOf(this, noteId);
    const cur = list.find((c) => c.id === id);
    if (!cur) return null;
    this.updateNote(noteId, { comments: list.filter((c) => c.id !== id) });
    // De volta ao mesmo lugar: dois comentários do mesmo minuto ficam na ordem em que foram escritos.
    const i = list.indexOf(cur);
    this.pushUndo(`Comentário de ${stampText(cur.at)} de volta`, () => {
      const now = listOf(this, noteId).filter((c) => c.id !== id);
      now.splice(Math.min(i, now.length), 0, cur);
      this.updateNote(noteId, { comments: now });
    });
    return cur;
  };
}

PEOPLE_HOOKS.comments = cleanComments;
