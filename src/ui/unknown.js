// Notas Workflow Web - na tela, o que a pasta tem e esta versão não conhece: o texto ao lado de um
// campo com valor não reconhecido e o aviso de pasta de uma versão mais nova.

import { h, icon, nextId } from './dom.js';
import { announce } from './announce.js';
import { unknownValue } from '../core/unknown.js';

const text = (v) => `Valor desta pasta não reconhecido: ${v}`;

/** Dica ligada ao campo, que some quando outro valor é escolhido. null quando não há o que dizer. */
export function unknownHint(item, key, control) {
  const v = unknownValue(item, key);
  if (!v) return null;
  const id = nextId('dica');
  const el = h('p', { id, class: 'dica valor-desconhecido' }, text(v));
  const before = control.getAttribute('aria-describedby');
  control.setAttribute('aria-describedby', before ? `${before} ${id}` : id);
  control.addEventListener('change', () => { el.hidden = true; if (before) control.setAttribute('aria-describedby', before); else control.removeAttribute('aria-describedby'); }, { once: true });
  return el;
}

/** O mesmo, para uma ficha: o nome do valor mostrado e, embaixo, o que está escrito na pasta. */
export function withUnknown(item, key, shown) {
  const v = unknownValue(item, key);
  return v ? [shown, h('span', { class: 'dica valor-desconhecido' }, text(v))] : [shown];
}

export const NEWER_TEXT = 'Esta pasta tem dados de uma versão mais nova do Notas Workflow. Eles estão guardados, mas não aparecem aqui. Atualize o index.html.';
export const LOCKED_TEXT = 'Esta pasta foi mudada por uma versão mais nova do Notas Workflow, de um jeito que esta não sabe gravar. Ela abriu só para leitura: nada pode ser mudado aqui. Atualize o index.html.';

/** Aviso no topo, que fica até ser fechado. O foco não sai do lugar. */
export function versionNotice(locked) {
  const box = document.getElementById('avisos-topo');
  if (!box) return;
  const old = box.querySelector('.aviso-versao');
  if (old) old.remove();
  const msg = locked ? LOCKED_TEXT : NEWER_TEXT;
  const el = h('div', { class: 'aviso aviso-alerta aviso-versao', role: 'note' }, icon('warn'), h('div', {},
    h('p', {}, msg),
    h('button', { type: 'button', class: 'botao secundario pequeno', onclick: () => {
      el.remove();
      const h1 = document.querySelector('#conteudo h1');
      if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus(); }
      announce('Aviso fechado');
    } }, 'Fechar aviso')));
  box.append(el);
  announce(msg);
}
