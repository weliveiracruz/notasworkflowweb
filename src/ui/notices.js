// Notas Workflow Web - avisos na tela (alertas do topo e Desfazer) somem sozinhos depois de 20 s.
// Enquanto o foco ou o ponteiro estiver no aviso, ele espera (WCAG 2.2.1): ninguém perde
// o botão Desfazer no meio do caminho. O texto também é anunciado, então nada se perde.

import { h, icon } from './dom.js';

export const NOTICE_SECONDS = 20;

/** Tempo dos avisos em ms; os testes podem encurtar com window.__nwwAvisoMs. */
export function noticeMs() {
  const t = typeof globalThis !== 'undefined' ? Number(globalThis.__nwwAvisoMs) : NaN;
  return t > 0 ? t : NOTICE_SECONDS * 1000;
}

/** Remove el depois do tempo dos avisos, esperando foco e ponteiro saírem. Devolve o cancelamento. */
export function autoDismiss(el, { ms = noticeMs(), onGone } = {}) {
  let timer = null;
  const busy = () => el.contains(document.activeElement) || el.matches(':hover');
  const tryRemove = () => {
    if (!el.isConnected) return;
    if (busy()) { timer = setTimeout(tryRemove, 2000); return; }
    el.remove();
    if (onGone) onGone();
  };
  timer = setTimeout(tryRemove, ms);
  return () => clearTimeout(timer);
}

/** Alerta no topo da página (abaixo do cabeçalho), que some em 20 s. */
export function showNotice(text, container = document.getElementById('avisos-topo')) {
  if (!container) return null;
  const el = h('div', { class: 'aviso aviso-alerta', role: 'note' }, icon('warn'), h('p', {}, text));
  container.append(el);
  autoDismiss(el);
  return el;
}
