// Notas Workflow Web - marcação leve <-> HTML do formato (TipTap), sem DOM.
// Mesmas regras do markup.py do NotasWorkflowNVDA.

const HEADING_RE = /^(#{1,6}) (.*)$/;
const BULLET_RE = /^[-*] (.*)$/;
const ORDERED_RE = /^(\d{1,9})\. (.*)$/;
const QUOTE_RE = /^> ?(.*)$/;
const RULE_RE = /^-{3,}$/;
const FENCE = '```';

const CODE_SPAN_RE = /`([^`]+)`/g;
const BOLD_RE = /\*\*(?=\S)(.+?)(?<=\S)\*\*/g;
const STRIKE_RE = /~~(?=\S)(.+?)(?<=\S)~~/g;
// * só marca itálico no começo e no fim de palavras: 2*3*4 continua igual.
const ITALIC_RE = /(?<![\p{L}\p{N}_*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\p{L}\p{N}_*])/gu;

export function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeAttr(text) {
  return escapeHtml(text).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function emphasis(text) {
  return escapeHtml(text)
    .replace(BOLD_RE, '<strong>$1</strong>')
    .replace(STRIKE_RE, '<s>$1</s>')
    .replace(ITALIC_RE, '<em>$1</em>');
}

function inline(text) {
  let out = '';
  let pos = 0;
  for (const m of text.matchAll(CODE_SPAN_RE)) {
    out += emphasis(text.slice(pos, m.index));
    out += `<code>${escapeHtml(m[1])}</code>`;
    pos = m.index + m[0].length;
  }
  return out + emphasis(text.slice(pos));
}

/** Marcação leve (o que o editor mostra) -> HTML (o que é gravado). */
export function textToHtml(text) {
  if (!text) return '';
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === FENCE) {
      const code = [];
      i += 1;
      while (i < lines.length && lines[i].trim() !== FENCE) code.push(lines[i++]);
      i += 1;
      out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (RULE_RE.test(line.trim())) { out.push('<hr>'); i += 1; continue; }
    let m = HEADING_RE.exec(line);
    if (m) {
      const level = m[1].length;
      out.push(`<h${level}>${inline(m[2])}</h${level}>`);
      i += 1;
      continue;
    }
    if (BULLET_RE.test(line)) {
      const items = [];
      while (i < lines.length && BULLET_RE.test(lines[i])) {
        items.push(`<li><p>${inline(BULLET_RE.exec(lines[i])[1])}</p></li>`);
        i += 1;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    m = ORDERED_RE.exec(line);
    if (m) {
      const start = parseInt(m[1], 10);
      const items = [];
      while (i < lines.length && ORDERED_RE.test(lines[i])) {
        items.push(`<li><p>${inline(ORDERED_RE.exec(lines[i])[2])}</p></li>`);
        i += 1;
      }
      out.push(`<ol${start !== 1 ? ` start="${start}"` : ''}>${items.join('')}</ol>`);
      continue;
    }
    if (QUOTE_RE.test(line)) {
      const paras = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        const body = QUOTE_RE.exec(lines[i])[1];
        paras.push(body ? `<p>${inline(body)}</p>` : '<p></p>');
        i += 1;
      }
      out.push(`<blockquote>${paras.join('')}</blockquote>`);
      continue;
    }
    out.push(line ? `<p>${inline(line)}</p>` : '<p></p>');
    i += 1;
  }
  return out.join('');
}

// ---- HTML -> tokens (analisador mínimo, nunca executa nada) -----------------------------

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', copy: '©', reg: '®', deg: '°', middot: '·', bull: '•', ordm: 'º', ordf: 'ª', euro: '€', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[A-Za-z]{2,8});/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) || code === 0) return '';
      return String.fromCodePoint(code);
    }
    const v = NAMED[body.toLowerCase()];
    return v === undefined ? whole : v;
  });
}

const TOKEN_RE = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[^>]*>|<(\/?)([A-Za-z][A-Za-z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'template', 'noscript', 'iframe', 'object', 'xmp']);

/** Lista de {type:'start'|'end'|'text', name, attrs, text}. */
export function tokenize(html) {
  const tokens = [];
  let pos = 0;
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(html))) {
    if (m.index > pos) tokens.push({ type: 'text', text: decodeEntities(html.slice(pos, m.index)) });
    pos = m.index + m[0].length;
    if (!m[2]) continue; // comentário, doctype, instrução
    const name = m[2].toLowerCase();
    if (m[1]) { tokens.push({ type: 'end', name }); continue; }
    const attrs = {};
    const ATTR_RE = /([A-Za-z_:][A-Za-z0-9_:.-]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g;
    let a;
    const body = m[3].replace(/\/\s*$/, '');
    while ((a = ATTR_RE.exec(body))) {
      let v = a[2] || '';
      if (v[0] === '"' || v[0] === "'") v = v.slice(1, -1);
      attrs[a[1].toLowerCase()] = decodeEntities(v);
    }
    tokens.push({ type: 'start', name, attrs, selfClosing: /\/\s*$/.test(m[3]) });
    if (RAW_TEXT.has(name)) {
      const close = new RegExp(`</${name}\\s*>`, 'ig');
      close.lastIndex = pos;
      const c = close.exec(html);
      const endAt = c ? c.index : html.length;
      tokens.push({ type: 'raw', name, text: html.slice(pos, endAt) });
      tokens.push({ type: 'end', name });
      pos = c ? c.index + c[0].length : html.length;
      TOKEN_RE.lastIndex = pos;
    }
  }
  if (pos < html.length) tokens.push({ type: 'text', text: decodeEntities(html.slice(pos)) });
  return tokens;
}

const MARKS = { strong: '**', b: '**', em: '*', i: '*', s: '~~', strike: '~~', del: '~~' };
const SKIP = new Set(['script', 'style', 'template', 'head', 'title', 'iframe', 'object', 'noscript', 'svg', 'math', 'textarea']);
const BLOCKS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'address', 'figure', 'figcaption', 'dd', 'dt']);

function convert(content, plain) {
  if (!content) return '';
  if (!content.includes('<')) return decodeEntities(content).replace(/\r\n/g, '\n');
  const lines = [];
  let buf = [];
  let prefix = '';
  const lists = [];
  let quote = 0;
  let pre = false;
  let skip = 0;
  let cells = null;
  const q = () => (plain ? '' : '> '.repeat(quote));
  const emit = () => { lines.push(q() + prefix + buf.join('')); buf = []; prefix = ''; };
  const flush = () => { if (buf.length) emit(); };
  const mark = (t) => { if (!plain) buf.push(t); };
  const emitRaw = (t) => lines.push(q() + t);
  const isHeading = (n) => /^h[1-6]$/.test(n);

  for (const tok of tokenize(content)) {
    if (tok.type === 'raw') {
      if (!skip && !SKIP.has(tok.name)) buf.push(decodeEntities(tok.text));
      continue;
    }
    if (tok.type === 'text') {
      if (skip) continue;
      if (pre) {
        const parts = tok.text.replace(/\r\n/g, '\n').split('\n');
        parts.forEach((part, n) => { if (n) emit(); buf.push(part); });
      } else {
        buf.push(tok.text.replace(/[\r\n\t]/g, ' '));
      }
      continue;
    }
    const tag = tok.name;
    if (tok.type === 'start') {
      if (BLOCKS.has(tag) && cells !== null) { if (buf.length && buf[buf.length - 1] !== ' | ') buf.push(' '); continue; }
      if (SKIP.has(tag)) { if (!tok.selfClosing) skip += 1; continue; }
      if (skip) continue;
      if (BLOCKS.has(tag)) flush();
      else if (isHeading(tag)) { flush(); mark(`${'#'.repeat(Number(tag[1]))} `); }
      else if (tag === 'ul' || tag === 'ol') {
        flush();
        let start = 1;
        const s = tok.attrs.start;
        if (s && /^\d{1,9}$/.test(s)) start = parseInt(s, 10);
        lists.push([tag, start - 1]);
      } else if (tag === 'li') {
        flush();
        if (lists.length && !plain) {
          const ctx = lists[lists.length - 1];
          const indent = '  '.repeat(lists.length - 1);
          if (ctx[0] === 'ol') { ctx[1] += 1; prefix = `${indent}${ctx[1]}. `; } else prefix = `${indent}- `;
        }
      } else if (tag === 'blockquote') { flush(); quote += 1; }
      else if (tag === 'pre') { flush(); if (!plain) emitRaw(FENCE); pre = true; }
      else if (tag === 'hr') { flush(); if (!plain) emitRaw('---'); }
      else if (tag === 'br') emit();
      else if (tag === 'tr') { flush(); cells = 0; }
      else if (tag === 'td' || tag === 'th') { if (cells) buf.push(' | '); cells = (cells || 0) + 1; }
      else if (MARKS[tag]) mark(MARKS[tag]);
      else if (tag === 'code' && !pre) mark('`');
      continue;
    }
    // end
    if (SKIP.has(tag)) { skip = Math.max(0, skip - 1); continue; }
    if (skip) continue;
    if (BLOCKS.has(tag) || isHeading(tag)) { if (cells === null) emit(); }
    else if (tag === 'tr') { flush(); cells = null; }
    else if (tag === 'li') { if (buf.length || prefix) emit(); }
    else if (tag === 'ul' || tag === 'ol') { flush(); lists.pop(); }
    else if (tag === 'blockquote') { flush(); quote = Math.max(0, quote - 1); }
    else if (tag === 'pre') { flush(); if (!plain) emitRaw(FENCE); pre = false; }
    else if (MARKS[tag]) mark(MARKS[tag]);
    else if (tag === 'code' && !pre) mark('`');
  }
  flush();
  return lines.join('\n');
}

/** HTML gravado -> marcação leve (mostrada no editor). */
export function htmlToText(content) {
  return convert(content, false);
}

/** Só as palavras da nota, sem marcação (busca, trechos). */
export function plainText(content) {
  return convert(content, true);
}

// ---- formatação do editor ------------------------------------------------------------

export const INLINE_MARKS = { bold: '**', italic: '*', strike: '~~', code: '`' };
export const LINE_PREFIXES = { heading2: '## ', heading3: '### ', bullet: '- ', ordered: '1. ', quote: '> ' };
const LINE_PREFIX_RE = { heading2: /^## /, heading3: /^### /, bullet: /^[-*] /, ordered: /^\d{1,9}\. /, quote: /^> ?/ };
const ANY_HEADING_RE = /^#{1,6} /;
export const FORMATS = ['bold', 'italic', 'strike', 'code', 'heading2', 'heading3', 'bullet', 'ordered', 'quote', 'divider'];
export const FORMAT_NAMES = {
  bold: 'Negrito', italic: 'Itálico', strike: 'Tachado', code: 'Código', heading2: 'Título 2', heading3: 'Título 3',
  bullet: 'Lista com marcadores', ordered: 'Lista numerada', quote: 'Citação', divider: 'Divisor',
};

/** Aplica (ou remove) um formato na seleção [start, end).
 * Devolve {text, start, end, applied}. */
export function applyFormat(text, start, end, kind) {
  const len = text.length;
  let s = Math.max(0, Math.min(start, len));
  let e = Math.max(0, Math.min(end, len));
  if (s > e) [s, e] = [e, s];
  if (INLINE_MARKS[kind]) return inlineFormat(text, s, e, INLINE_MARKS[kind]);
  if (LINE_PREFIXES[kind]) return lineFormat(text, s, e, kind);
  if (kind === 'divider') {
    const before = s === 0 || text[s - 1] === '\n' ? '' : '\n';
    const after = e < len && text[e] === '\n' ? '' : '\n';
    const ins = `${before}---${after}`;
    const pos = s + ins.length;
    return { text: text.slice(0, s) + ins + text.slice(e), start: pos, end: pos, applied: true };
  }
  throw new Error(`formato desconhecido: ${kind}`);
}

function inlineFormat(text, s, e, mark) {
  const size = mark.length;
  if (s === e) {
    return { text: text.slice(0, s) + mark + mark + text.slice(e), start: s + size, end: s + size, applied: true };
  }
  const sel = text.slice(s, e);
  if (sel.length > 2 * size && sel.startsWith(mark) && sel.endsWith(mark)) {
    const inner = sel.slice(size, -size);
    return { text: text.slice(0, s) + inner + text.slice(e), start: s, end: s + inner.length, applied: false };
  }
  if (text.slice(Math.max(0, s - size), s) === mark && text.slice(e, e + size) === mark) {
    return { text: text.slice(0, s - size) + sel + text.slice(e + size), start: s - size, end: e - size, applied: false };
  }
  return { text: text.slice(0, s) + mark + sel + mark + text.slice(e), start: s + size, end: e + size, applied: true };
}

function lineFormat(text, s, e, kind) {
  const lineStart = text.lastIndexOf('\n', s - 1) + 1;
  let lineEnd = text.indexOf('\n', e);
  if (lineEnd === -1) lineEnd = text.length;
  const lines = text.slice(lineStart, lineEnd).split('\n');
  const pattern = LINE_PREFIX_RE[kind];
  const remove = lines.every((l) => pattern.test(l));
  const out = lines.map((line, n) => {
    if (remove) return line.replace(pattern, '');
    let l = line;
    if (kind.startsWith('heading')) l = l.replace(ANY_HEADING_RE, '');
    else if (pattern.test(l)) l = l.replace(pattern, '');
    const prefix = kind === 'ordered' ? `${n + 1}. ` : LINE_PREFIXES[kind];
    return prefix + l;
  });
  const segment = out.join('\n');
  const newText = text.slice(0, lineStart) + segment + text.slice(lineEnd);
  if (s === e) {
    const pos = lineStart + out[0].length;
    return { text: newText, start: pos, end: pos, applied: !remove };
  }
  return { text: newText, start: lineStart, end: lineStart + segment.length, applied: !remove };
}

/** Formatos ativos na posição do cursor (para aria-pressed da barra). */
export function activeFormats(text, pos) {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  let lineEnd = text.indexOf('\n', pos);
  if (lineEnd === -1) lineEnd = text.length;
  const line = text.slice(lineStart, lineEnd);
  const out = new Set();
  for (const k of ['heading2', 'heading3', 'bullet', 'ordered', 'quote']) if (LINE_PREFIX_RE[k].test(line)) out.add(k);
  const col = pos - lineStart;
  const inside = (mark) => {
    const before = line.slice(0, col);
    const after = line.slice(col);
    const cb = before.split(mark).length - 1;
    return cb % 2 === 1 && after.includes(mark);
  };
  if (inside('**')) out.add('bold');
  if (inside('~~')) out.add('strike');
  if (inside('`')) out.add('code');
  const single = line.replace(/\*\*/g, '');
  const scol = line.slice(0, col).replace(/\*\*/g, '').length;
  const sb = single.slice(0, scol).split('*').length - 1;
  if (sb % 2 === 1 && single.slice(scol).includes('*')) out.add('italic');
  return out;
}
