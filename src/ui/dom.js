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

/** Avisa os campos de texto formatado de dentro que a tela vai sair (eles param de ouvir o documento). */
export function releaseFields(root) {
  for (const el of root.querySelectorAll('.campo-formatado')) el.dispatchEvent(new CustomEvent('fechar'));
}

export function isMac() {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

export function focusEl(el, { preventScroll = false } = {}) {
  if (!el) return;
  if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(el.tagName)) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll });
}

const STOPS = 'button, [href], input:not([type="hidden"]), select, textarea, [contenteditable="true"], [tabindex="0"]';
/** Mantém o Tab dentro da janela (sem fugir para a barra do navegador): do último volta ao primeiro. */
export function wrapTab(e, dlg) {
  if (e.key !== 'Tab') return;
  const items = [...dlg.querySelectorAll(STOPS)].filter((el) => !el.disabled && el.getAttribute('tabindex') !== '-1' && !el.closest('[role="menu"]') && !el.closest('[hidden]') && el.getClientRects().length);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/** Ícones de contorno, 24 × 24, traço de 2 px, uma cor (docs/LAYOUT-ITAU.md, seção 6).
 *  Desenhos próprios no estilo dos ícones do Itaú; o nome do ícone oficial está ao lado. */
const ICONS = {
  home: 'M4 11 12 4l8 7M6 9.5V20h4.5v-5h3v5H18V9.5', // home_outline
  note: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5', // documento_outline
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0', // usuario_outline
  trash: 'M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5', // excluir_outline
  settings: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7.5 7.5 0 0 1-2 1.2L14.8 21h-3.6l-.3-2.4a7.5 7.5 0 0 1-2-1.2l-1.9.7-2-3.4 1.6-1.2a7.6 7.6 0 0 1 0-3L5 9.3l2-3.4 1.9.7a7.5 7.5 0 0 1 2-1.2L11.2 3h3.6l.3 2.4a7.5 7.5 0 0 1 2 1.2l1.9-.7 2 3.4-1.6 1.2a7.6 7.6 0 0 1 0 3z', // configuracao_outline
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.2 15.2 20 20', // busca_outline
  plus: 'M12 5v14M5 12h14', // mais
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6M12 17h.01', // ajuda_outline
  filter: 'M4 5h16l-6 7.5V19l-4-2v-4.5z', // filtro_outline
  backlog: 'M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM10 8h4M10 12h4', // comprovante_outline
  inprogress: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2', // relogio_outline
  blocked: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2.5', // cadeado_outline
  done: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.2l2.8 2.8L16 9.6', // confirmacao_outline
  check: 'M5 12.5 9.5 17 19 7.5', // check
  warn: 'M12 3.5 2.5 20h19zM12 10v4.5M12 17.2h.01', // aviso_outline
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', // editar_outline
  close: 'M6 6l12 12M18 6 6 18', // fechar
  back: 'M15 5l-7 7 7 7', // seta_esquerda
  next: 'M9 5l7 7-7 7', // seta_direita
  down: 'M5 9l7 7 7-7', // seta_baixo
  up: 'M5 15l7-7 7 7', // seta_cima
  prioUrgent: 'M5 12l7-7 7 7M5 19l7-7 7 7', // prioridade: duas setas para cima
  prioHigh: 'M12 20V5M6 11l6-6 6 6', // prioridade: seta para cima
  prioMedium: 'M4 12h15M13 6l6 6-6 6', // prioridade: seta para o lado
  prioLow: 'M12 4v15M6 13l6 6 6-6', // prioridade: seta para baixo
  sort: 'M8 4v16M4.5 7.5 8 4l3.5 3.5M16 20V4M12.5 16.5 16 20l3.5-3.5', // ordenar_outline
  upload: 'M12 16V4M7.5 8.5 12 4l4.5 4.5M4 15v5h16v-5', // upload_outline
  download: 'M12 4v12M7.5 11.5 12 16l4.5-4.5M4 15v5h16v-5', // download_outline
  calendar: 'M4 6h16v14H4zM4 10h16M8 3.5v4M16 3.5v4', // calendario_outline
  folder: 'M3 6.5h6.5l2 2H21V19H3z', // sem nome no Itaú
  pin: 'M9 3h6l-1 6 3.5 3.5v1.5h-11v-1.5L10 9zM12 14v7', // fixar (sem nome confirmado no Itaú)
  notebook: 'M6 3h12v18H6zM9.5 3v18M12.5 8h3', // sem nome no Itaú
  more: { fill: 'M6 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zm6 0a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zm6 0a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z' },
};

/** Ícone decorativo (SVG inline, aria-hidden). Contorno por padrão; { fill } para preenchido. */
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'icone');
  const def = ICONS[name] || ICONS.note;
  const p = document.createElementNS(NS, 'path');
  if (typeof def === 'string') {
    p.setAttribute('d', def);
  } else {
    p.setAttribute('d', def.fill);
    p.setAttribute('class', 'icone-cheio');
  }
  svg.append(p);
  return svg;
}
