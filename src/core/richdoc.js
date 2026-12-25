// Notas Workflow Web - o documento do editor que mostra a formatação (ProseMirror), sem DOM. O
// esquema tem só o que a marcação guarda; o que ela não conhece continua como texto. O HTML
// gerado é o mesmo que textToHtml gera: abrir e não mexer nunca muda a nota.

import { Schema, Fragment } from 'prosemirror-model';
import { tokenize, escapeHtml } from './markup.js';
import { linkTarget } from './links.js';

const cellAttrs = { colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null } };
export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    heading: { group: 'block', content: 'inline*', defining: true, attrs: { level: { default: 2 } }, toDOM: (n) => [`h${n.attrs.level}`, 0] },
    bullet_list: { group: 'block', content: 'list_item+', toDOM: () => ['ul', 0] },
    ordered_list: { group: 'block', content: 'list_item+', attrs: { order: { default: 1 } }, toDOM: (n) => (n.attrs.order === 1 ? ['ol', 0] : ['ol', { start: n.attrs.order }, 0]) },
    list_item: { content: 'paragraph', defining: true, toDOM: () => ['li', 0] },
    blockquote: { group: 'block', content: 'paragraph+', defining: true, toDOM: () => ['blockquote', 0] },
    code_block: { group: 'block', content: 'text*', marks: '', code: true, defining: true, toDOM: () => ['pre', ['code', 0]] },
    horizontal_rule: { group: 'block', toDOM: () => ['hr'] },
    table: { group: 'block', content: 'table_row+', tableRole: 'table', isolating: true, toDOM: () => ['table', ['tbody', 0]] },
    table_row: { content: '(table_cell | table_header)+', tableRole: 'row', toDOM: () => ['tr', 0] },
    table_cell: { content: 'inline*', attrs: cellAttrs, tableRole: 'cell', isolating: true, toDOM: () => ['td', 0] },
    table_header: { content: 'inline*', attrs: cellAttrs, tableRole: 'header_cell', isolating: true, toDOM: () => ['th', { scope: 'col' }, 0] },
    hard_break: { inline: true, group: 'inline', selectable: false, toDOM: () => ['br'] },
    text: { group: 'inline' },
  },
  marks: {
    link: { attrs: { id: {} }, inclusive: false, toDOM: (m) => ['a', { href: `nota:${m.attrs.id}` }, 0] },
    strong: { toDOM: () => ['strong', 0] },
    s: { toDOM: () => ['s', 0] },
    em: { toDOM: () => ['em', 0] },
    code: { excludes: '_', inclusive: false, toDOM: () => ['code', 0] },
  },
});

const cache = new WeakMap(); // HTML de cada bloco, refeito só quando ele muda: digitar numa nota enorme continua leve

/** Os tokens de volta para o HTML de onde vieram. */
const source = (toks) => toks.map((t) => (t.type === 'text' ? escapeHtml(t.text) : t.type === 'end' ? `</${t.name}>`
  : t.name === 'a' && linkTarget(t.attrs.href) ? `<a href="${t.attrs.href}">` : t.name === 'ol' && t.attrs.start ? `<ol start="${escapeHtml(t.attrs.start)}">` : `<${t.name}>`)).join('');

const MARK_OF = { strong: 'strong', b: 'strong', em: 'em', i: 'em', s: 's', del: 's', strike: 's', code: 'code' };
const N = schema.nodes;

/** HTML de textToHtml -> documento. */
export function docFromHtml(html) {
  const toks = tokenize(html || '').filter((t) => t.type !== 'raw');
  let i = 0;
  const inline = (end, plain = false) => {
    const out = [];
    const on = new Map();
    for (; i < toks.length; i += 1) {
      const t = toks[i];
      if (t.type === 'end' && t.name === end) { i += 1; break; }
      if (t.type === 'text') { if (t.text) out.push(schema.text(t.text, plain ? [] : [...on.values()].reduce((set, m) => m.addToSet(set), []))); continue; }
      if (plain) continue;
      if (t.name === 'br' && t.type === 'start') { out.push(N.hard_break.create()); continue; }
      const name = t.name === 'a' ? 'link' : MARK_OF[t.name];
      if (!name) continue;
      if (t.type === 'end') { on.delete(name); continue; }
      if (name !== 'link') on.set(name, schema.marks[name].create());
      else { const id = linkTarget(t.attrs.href); if (id) on.set('link', schema.marks.link.create({ id })); }
    }
    return out;
  };
  const paras = (end) => {
    const out = [];
    while (i < toks.length) {
      const t = toks[i];
      if (t.type === 'end' && t.name === end) { i += 1; break; }
      if (t.type === 'start' && t.name === 'p') { i += 1; out.push(N.paragraph.create(null, inline('p'))); } else i += 1;
    }
    return out.length ? out : [N.paragraph.create()];
  };
  const blocks = [];
  while (i < toks.length) {
    const t = toks[i];
    if (t.type === 'text') { if (t.text.trim()) { blocks.push(...t.text.split('\n').map((l) => N.paragraph.create(null, l ? [schema.text(l)] : []))); } i += 1; continue; }
    if (t.type !== 'start') { i += 1; continue; }
    const from = i;
    const count = blocks.length;
    i += 1;
    const h = /^h([1-6])$/.exec(t.name);
    if (t.name === 'p') blocks.push(N.paragraph.create(null, inline('p')));
    else if (h) blocks.push(N.heading.create({ level: Number(h[1]) }, inline(t.name)));
    else if (t.name === 'ul' || t.name === 'ol') {
      const items = [];
      while (i < toks.length && !(toks[i].type === 'end' && toks[i].name === t.name)) {
        if (toks[i].type === 'start' && toks[i].name === 'li') { i += 1; items.push(N.list_item.create(null, paras('li')[0])); } else i += 1;
      }
      i += 1;
      if (items.length) blocks.push(t.name === 'ul' ? N.bullet_list.create(null, items) : N.ordered_list.create({ order: /^\d+$/.test(t.attrs.start || '') ? Number(t.attrs.start) : 1 }, items));
    } else if (t.name === 'blockquote') blocks.push(N.blockquote.create(null, paras('blockquote')));
    else if (t.name === 'pre') {
      const text = inline('pre', true).map((n) => n.text).join('');
      blocks.push(N.code_block.create(null, text ? [schema.text(text)] : []));
    } else if (t.name === 'hr') blocks.push(N.horizontal_rule.create());
    else if (t.name === 'table') {
      const rows = [];
      while (i < toks.length && !(toks[i].type === 'end' && toks[i].name === 'table')) {
        const c = toks[i];
        i += 1;
        if (c.type !== 'start') continue;
        if (c.name === 'tr') rows.push([]);
        else if (c.name === 'th' || c.name === 'td') { if (!rows.length) rows.push([]); rows[rows.length - 1].push(inline(c.name)); }
      }
      i += 1;
      const cols = Math.max(1, ...rows.map((r) => r.length));
      if (rows.length) blocks.push(tableNode(rows.map((r) => Array.from({ length: cols }, (_, k) => r[k] || []))));
    }
    // Bloco que ninguém mexeu sai exatamente como entrou, até na ordem das marcas.
    if (blocks.length === count + 1) cache.set(blocks[count], source(toks.slice(from, i)));
  }
  return N.doc.create(null, blocks.length ? blocks : [N.paragraph.create()]);
}

/** Tabela a partir das células (listas de nós em linha); a primeira linha é o cabeçalho. */
export function tableNode(rows) {
  return N.table.create(null, rows.map((r, i) => N.table_row.create(null, r.map((c) => (i ? N.table_cell : N.table_header).create(null, c)))));
}

const TAG = { strong: 'strong', s: 's', em: 'em', code: 'code' };
const ORDER = ['link', 'strong', 's', 'em', 'code'];

/** Texto em linha -> HTML: a marca que dura mais fica por fora, e os espaços da ponta saem dela
 *  (a marcação não reconhece "**negrito **"). */
function inlineHtml(list) {
  let out = '';
  for (let i = 0; i < list.length;) {
    const n = list[i];
    if (!n.marks.length) { out += n.type === N.hard_break ? '<br>' : escapeHtml(n.text); i += 1; continue; }
    let best = null;
    let end = i;
    for (const m of [...n.marks].sort((a, b) => ORDER.indexOf(a.type.name) - ORDER.indexOf(b.type.name))) {
      let j = i;
      while (j < list.length && m.isInSet(list[j].marks)) j += 1;
      if (j > end) { best = m; end = j; }
    }
    const run = list.slice(i, end).map((x) => x.mark(best.removeFromSet(x.marks)));
    i = end;
    if (best.type.name === 'code') { out += `<code>${escapeHtml(run.map((x) => x.text || '').join(''))}</code>`; continue; }
    const inner = inlineHtml(run);
    if (best.type.name === 'link') { out += `<a href="nota:${best.attrs.id}">${inner}</a>`; continue; }
    const m = /^((?:\s|<br>)*)([\s\S]*?)((?:\s|<br>)*)$/.exec(inner);
    out += m[2] ? `${m[1]}<${TAG[best.type.name]}>${m[2]}</${TAG[best.type.name]}>${m[3]}` : inner;
  }
  return out;
}
const kids = (n) => { const a = []; n.forEach((c) => a.push(c)); return a; };

function blockHtml(n) {
  let s = cache.get(n);
  if (s !== undefined) return s;
  switch (n.type) {
    case N.paragraph: s = `<p>${inlineHtml(kids(n))}</p>`; break;
    case N.heading: s = `<h${n.attrs.level}>${inlineHtml(kids(n))}</h${n.attrs.level}>`; break;
    case N.bullet_list: s = `<ul>${kids(n).map(blockHtml).join('')}</ul>`; break;
    case N.ordered_list: s = `<ol${n.attrs.order !== 1 ? ` start="${n.attrs.order}"` : ''}>${kids(n).map(blockHtml).join('')}</ol>`; break;
    case N.list_item: s = `<li>${kids(n).map(blockHtml).join('')}</li>`; break;
    case N.blockquote: s = `<blockquote>${kids(n).map(blockHtml).join('')}</blockquote>`; break;
    case N.code_block: s = `<pre><code>${escapeHtml(n.textContent)}</code></pre>`; break;
    case N.horizontal_rule: s = '<hr>'; break;
    case N.table: {
      const [head, ...body] = kids(n).map((r) => kids(r).map((c) => inlineHtml(kids(c))));
      const row = (r, tag) => `<tr>${r.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
      s = `<table><thead>${row(head, 'th')}</thead>${body.length ? `<tbody>${body.map((r) => row(r, 'td')).join('')}</tbody>` : ''}</table>`;
      break;
    }
    default: s = '';
  }
  cache.set(n, s);
  return s;
}

/** Documento -> HTML da nota. */
export function htmlFromDoc(doc) {
  if (doc.childCount === 1 && doc.firstChild.type === N.paragraph && !doc.firstChild.childCount) return '';
  return htmlFromFragment(doc.content);
}
export function htmlFromFragment(fragment) {
  const out = [];
  Fragment.from(fragment).forEach((n) => out.push(n.isInline ? `<p>${inlineHtml([n])}</p>` : blockHtml(n)));
  return out.join('');
}
