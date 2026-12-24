// Notas Workflow Web - HTML para colar no Word, no Outlook e no Teams: marcas de verdade (títulos,
// listas e tabelas) com o estilo escrito em cada uma, porque o Outlook ignora folhas de estilo.

import { escapeHtml } from './markup.js';
import { blocksOf } from './exporter.js';

const FONT = 'font-family:Calibri,Arial,sans-serif;color:#000000';
const SIZE = { 1: 20, 2: 16, 3: 14, 4: 12, 5: 11, 6: 11 };
const cellStyle = `${FONT};font-size:11pt;border:1px solid #767676;padding:4px 8px;vertical-align:top;text-align:left`;

function runs(list) {
  return list.map((r) => {
    let t = escapeHtml(r.text).replace(/\n/g, '<br>');
    if (r.code) return `<code style="font-family:Consolas,monospace">${t}</code>`;
    if (r.b) t = `<strong>${t}</strong>`;
    if (r.i) t = `<em>${t}</em>`;
    if (r.s) t = `<s>${t}</s>`;
    return t;
  }).join('');
}

export const richHeading = (level, text) => `<h${level} style="${FONT};font-size:${SIZE[level]}pt;font-weight:bold;margin:12pt 0 4pt">${escapeHtml(text)}</h${level}>`;
export const richPara = (text) => `<p style="${FONT};font-size:11pt;margin:0 0 8pt">${escapeHtml(text)}</p>`;
export const richList = (items) => `<ul style="${FONT};font-size:11pt;margin:0 0 8pt">${items.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`;

/** Conteúdo de uma nota ou anotação. shift: soma aos níveis dos títulos. */
export function richHtml(content, { shift = 0 } = {}) {
  const out = [];
  const lists = []; // listas abertas: uma dentro da outra, como no texto
  const tag = (l) => (l.ordered ? 'ol' : 'ul');
  const closeTo = (n) => { while (lists.length > n) out.push(`</li></${tag(lists.pop())}>`); };
  for (const b of blocksOf(content)) {
    if (b.type === 'li') {
      const depth = Math.min(b.depth, lists.length);
      closeTo(depth + 1);
      if (lists.length === depth + 1 && lists[depth].ordered !== b.ordered) closeTo(depth);
      if (lists.length === depth + 1) out.push('</li>');
      else {
        lists.push({ ordered: b.ordered });
        out.push(`<${b.ordered ? 'ol' : 'ul'}${b.ordered && b.number !== 1 ? ` start="${b.number}"` : ''} style="${FONT};font-size:11pt;margin:0 0 8pt">`);
      }
      out.push(`<li>${runs(b.runs)}`);
      continue;
    }
    closeTo(0);
    if (b.type === 'table') {
      const [head, ...body] = b.rows;
      out.push(`<table style="border-collapse:collapse;margin:0 0 8pt" border="1" cellspacing="0" cellpadding="4"><thead><tr>${head.map((c) => `<th scope="col" style="${cellStyle};background:#F2F2F2;font-weight:bold">${runs(c.runs)}</th>`).join('')}</tr></thead>${
        body.length ? `<tbody>${body.map((r) => `<tr>${r.map((c) => `<td style="${cellStyle}">${runs(c.runs)}</td>`).join('')}</tr>`).join('')}</tbody>` : ''}</table>`);
    } else if (b.type === 'h') { const l = Math.min(6, b.level + shift); out.push(`<h${l} style="${FONT};font-size:${SIZE[l]}pt;font-weight:bold;margin:12pt 0 4pt">${runs(b.runs)}</h${l}>`); }
    else if (b.type === 'quote') out.push(`<blockquote style="${FONT};font-size:11pt;margin:0 0 8pt 12pt;padding-left:8pt;border-left:3px solid #767676">${runs(b.runs)}</blockquote>`);
    else if (b.type === 'hr') out.push('<hr>');
    else if (b.type === 'code') out.push(`<pre style="font-family:Consolas,monospace;font-size:10pt;margin:0 0 8pt">${escapeHtml(b.text)}</pre>`);
    else if (b.runs.some((r) => r.text.trim())) out.push(`<p style="${FONT};font-size:11pt;margin:0 0 8pt">${runs(b.runs)}</p>`);
  }
  closeTo(0);
  return out.join('');
}
