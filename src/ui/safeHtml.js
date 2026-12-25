// Notas Workflow Web - mostra o HTML de uma nota sem executar nada: o HTML é analisado
// e reconstruído com createElement, só com as marcas do editor e sem atributos (RS-06).

import { tokenize } from '../core/markup.js';
import { linkTarget } from '../core/links.js';

const ALLOWED = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'hr', 'pre', 'code', 'strong', 'b', 'em', 'i', 's', 'strike', 'del', 'br', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'a']);
const VOID = new Set(['hr', 'br']);
const SKIP = new Set(['script', 'style', 'template', 'head', 'title', 'iframe', 'object', 'noscript', 'svg', 'math', 'textarea']);

/** Fragmento DOM seguro. headingShift: soma aos níveis de título (nota dentro de uma página). */
export function safeFragment(html, { headingShift = 0 } = {}) {
  const frag = document.createDocumentFragment();
  const stack = [frag];
  let skip = 0;
  const top = () => stack[stack.length - 1];
  for (const tok of tokenize(html || '')) {
    if (tok.type === 'raw') continue;
    if (tok.type === 'text') { if (!skip) top().append(tok.text); continue; }
    let name = tok.name;
    if (SKIP.has(name)) { if (tok.type === 'start' && !tok.selfClosing) skip += 1; else if (tok.type === 'end') skip = Math.max(0, skip - 1); continue; }
    if (skip || !ALLOWED.has(name)) continue;
    if (/^h[1-6]$/.test(name)) name = `h${Math.min(6, Number(name[1]) + headingShift)}`;
    if (tok.type === 'start') {
      const target = name === 'a' ? linkTarget(tok.attrs.href) : null;
      if (name === 'a' && !target) continue; // link de fora: fica só o texto
      const el = document.createElement(name);
      if (target) { el.setAttribute('href', `#/nota/${target}`); el.dataset.linkNota = target; }
      if (name === 'ol' && tok.attrs.start && /^\d{1,9}$/.test(tok.attrs.start)) el.setAttribute('start', tok.attrs.start);
      if (name === 'th') el.setAttribute('scope', 'col');
      top().append(el);
      if (!VOID.has(name) && !tok.selfClosing) stack.push(el);
    } else {
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].localName === name) { stack.length = i; break; }
      }
    }
  }
  return frag;
}
