// Notas Workflow Web - utilitários de DOM. Nunca usa innerHTML com dados da pessoa:
// todo texto entra por textContent.

/** h('button', {class: 'x', onclick: fn, 'aria-label': '...'}, 'texto', filho) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected' || k === 'required' || k === 'open') {
      el[k] = Boolean(v);
    } else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  if (tag === 'form') el.noValidate = true; // validação própria, acessível (WCAG 3.3.1)
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

let uid = 0;
export function nextId(prefix = 'id') {
  uid += 1;
  return `${prefix}-${uid}`;
}

/** Texto com trechos destacados em <mark>: marks = [[início, fim], …]. */
export function highlighted(text, marks) {
  const frag = document.createDocumentFragment();
  let pos = 0;
  for (const [s, e] of marks) {
    if (s > pos) frag.append(text.slice(pos, s));
    frag.append(h('mark', {}, text.slice(s, e)));
    pos = e;
  }
  if (pos < text.length) frag.append(text.slice(pos));
  return frag;
}

/** Elemento <time> com a data ISO e o texto. */
export function timeEl(iso, text) {
  return h('time', { datetime: iso }, text);
}

export function isMac() {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

export function focusEl(el, { preventScroll = false } = {}) {
  if (!el) return;
  if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll });
}

/** Ícone decorativo (SVG inline, aria-hidden). */
export function icon(name) {
  const paths = {
    plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
    search: 'M10 4a6 6 0 0 1 4.8 9.6l4.3 4.3-1.4 1.4-4.3-4.3A6 6 0 1 1 10 4zm0 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    backlog: 'M5 6h14v2H5zm0 5h14v2H5zm0 5h9v2H5z',
    inprogress: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm0 2v7l5 3 1-1.7-4-2.4V5z',
    blocked: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM7.8 6.4l9.8 9.8A7 7 0 0 0 7.8 6.4zm-1.4 1.4a7 7 0 0 0 9.8 9.8z',
    done: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm4.3 5.3L10.5 14l-2.8-2.8-1.4 1.4 4.2 4.2 7.2-7.1z',
    more: 'M6 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
    back: 'M14.7 5.3 8 12l6.7 6.7 1.4-1.4L10.8 12l5.3-5.3z',
    check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
    warn: 'M12 2 1 21h22zm0 5 1 8h-2zm-1 10h2v2h-2z',
    folder: 'M3 5h7l2 2h9v12H3z',
    notebook: 'M5 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5zm2 2v14h10V5z',
    note: 'M6 2h9l5 5v15H6zm8 1.5V8h4.5z',
  };
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'icone');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', paths[name] || paths.note);
  svg.append(p);
  return svg;
}
