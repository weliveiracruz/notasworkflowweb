// Notas Workflow Web - Histórico do candidato na tela: a lista com data de comments.js, com a etapa no
// título e a data e a hora que podem ser mudadas na janela.

import { h, icon, nextId } from './dom.js';
import { announceError } from './announce.js';
import { datedSection, newEntry } from './comments.js';
import { stampOf } from '../core/comments.js';
import { historyOf, historyTitle } from '../core/candidates.js';

export const historyCount = (n) => `${n} ${n === 1 ? 'anotação' : 'anotações'} no histórico`;

/** Data e Hora. Sem mexer nelas, vale a hora em que se salva (nova) ou a que já estava. */
function whenFields(entry) {
  const errId = nextId('erro');
  const start = entry ? entry.at : stampOf(Date.now());
  const input = (type, value) => h('input', { id: nextId('campo'), type, value, required: true, 'aria-describedby': errId });
  const date = input('date', start.slice(0, 10));
  const time = input('time', start.slice(11));
  const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
  const clear = () => { err.hidden = true; for (const el of [date, time]) el.removeAttribute('aria-invalid'); };
  for (const el of [date, time]) el.addEventListener('input', clear);
  const field = (label, el) => h('div', { class: 'campo' }, h('label', { for: el.id }, label), el);
  const changed = () => `${date.value} ${time.value.slice(0, 5)}` !== start;
  return {
    els: [h('div', { class: 'filtros-busca filtros-linha' }, field('Data', date), field('Hora', time)), err],
    changed,
    at: () => (changed() ? `${date.value} ${time.value.slice(0, 5)}` : null),
    fail(e) {
      if (e.field !== 'at') return false;
      err.hidden = false;
      err.replaceChildren(icon('warn'), ` ${e.message}`);
      for (const el of [date, time]) el.setAttribute('aria-invalid', 'true');
      (date.value ? (time.value ? date : time) : date).focus();
      announceError(e.message);
      return true;
    },
  };
}

function config(ctx, id, more = {}) {
  const { store } = ctx;
  let when = null;
  return {
    pref: 'historyNewestFirst', headingId: 'candidato-historico', newId: 'nova-anotacao-historico', className: 'cartao-secao',
    hint: 'Escreva só o que tem relação com a vaga. ',
    words: {
      heading: 'Histórico', none: 'Nenhuma anotação no histórico.', field: 'Anotação', create: 'Nova anotação', empty: 'Escreva a anotação, ou cancele.', discard: 'Descartar a anotação?',
      saved: (n) => `Anotação salva. ${historyCount(n)}. Ctrl+Z desfaz`, changed: 'Anotação alterada. Ctrl+Z desfaz', reborn: 'A anotação tinha sido excluída. O texto foi salvo numa anotação nova',
      one: 'anotação', the: 'a anotação', It: 'Ela', of: 'Anotação', excluded: 'excluída',
    },
    items: () => (store.getCandidate(id) || {}).history,
    titleOf: historyTitle,
    extra: (entry) => { when = whenFields(entry); return when; },
    add: (html) => store.addHistory(id, html, { at: when.at() }),
    update: (entryId, html) => store.updateHistory(id, entryId, html, { at: when.at() }),
    remove: (entryId) => store.removeHistory(id, entryId),
    ...more,
  };
}

export const historySection = (ctx, id, more) => datedSection(ctx, config(ctx, id, more));

/** Nova anotação sem abrir a página do candidato. Resolve com o anúncio, ou undefined se cancelou. */
export async function quickHistory(ctx, c) {
  const cfg = config(ctx, c.id);
  cfg.words.create = `Nova anotação: ${c.name}`;
  return await newEntry(ctx, cfg) ? cfg.words.saved(historyOf(ctx.store.getCandidate(c.id)).length) : undefined;
}
