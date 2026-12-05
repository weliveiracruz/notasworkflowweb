// Notas Workflow Web - anúncios para leitores de tela (WCAG 4.1.3), sem mover o foco.
// Uma região polite (status) e uma assertive (só erros). O texto é trocado num quadro
// seguinte para que a mesma frase repetida seja lida de novo.

let politeEl = null;
let alertEl = null;
const log = [];

export function initAnnouncer(polite, alert) {
  politeEl = polite;
  alertEl = alert;
}

function put(el, text) {
  if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 60);
}

export function announce(text) {
  log.push({ kind: 'polite', text, at: Date.now() });
  if (log.length > 200) log.shift();
  put(politeEl, text);
}

export function announceError(text) {
  log.push({ kind: 'alert', text, at: Date.now() });
  if (log.length > 200) log.shift();
  put(alertEl, text);
}

/** Para os testes: o que foi anunciado. */
export function announcements() {
  return log.slice();
}

if (typeof window !== 'undefined') window.__nwwAnnouncements = announcements;
