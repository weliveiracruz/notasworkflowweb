// Notas Workflow Web - Lixeira: itens excluídos restauráveis por 30 dias (RF-26).

import { dayLong } from '../../core/people.js';
import { h } from '../dom.js';
import { formatDateTime } from '../../core/dates.js';
import { TRASH_DAYS, parseIso } from '../../core/model.js';
import { announce } from '../announce.js';
import { confirmDialog } from '../dialogs.js';

const KIND = { note: 'Nota', notebook: 'Caderno', folder: 'Pasta', annotation: 'Anotação', projectNote: 'Anotação de projeto', candidate: 'Candidato' };

// Anotação na Lixeira: "Ana Souza, 15 de dezembro de 2026".
function annotationName(store, a) {
  const p = store.getPerson(a.personId);
  return `${p ? p.name : 'Pessoa excluída'}, ${dayLong(a.date)}`;
}

export function renderTrash(ctx, main) {
  const { store } = ctx;
  const list = h('ul', { class: 'lista-lixeira', 'aria-labelledby': 'lixeira-titulo' });
  const info = h('p', { class: 'resumo' });
  const emptyBtn = h('button', { type: 'button', class: 'botao perigo' }, 'Esvaziar a Lixeira…');

  function render(focusIndex = null) {
    const entries = store.trashEntries();
    info.textContent = entries.length
      ? `${entries.length} ${entries.length === 1 ? 'item' : 'itens'}. Cada item fica ${TRASH_DAYS} dias na Lixeira e depois é apagado.`
      : 'A Lixeira está vazia.';
    emptyBtn.disabled = !entries.length;
    list.replaceChildren(...entries.map((e, i) => {
      const name = e.kind === 'annotation' ? annotationName(store, e.item) : e.kind === 'projectNote' ? `${(store.getProject(e.item.projectId) || { title: 'Projeto excluído' }).title}, ${dayLong(e.item.date)}` : e.item.title || e.item.name || 'Sem título';
      const days = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - (parseIso(e.deletedAt) || 0)) / 86400000));
      const extra = e.children.length ? `, com ${e.children.length} ${e.children.length === 1 ? 'item' : 'itens'} dentro` : '';
      return h('li', { class: 'item-lixeira' },
        h('div', {},
          h('p', { class: 'item-nome' }, `${KIND[e.kind]}: ${name}${extra}`),
          h('p', { class: 'cartao-data' }, `Excluído ${formatDateTime(e.deletedAt).replace(/^(\d)/, 'em $1')} · apagado em ${days} ${days === 1 ? 'dia' : 'dias'}`)),
        h('button', {
          type: 'button',
          class: 'botao secundario',
          'aria-label': `Restaurar ${KIND[e.kind].toLowerCase()} ${name}`,
          onclick: () => {
            const r = store.restoreFromTrash(e.item.id);
            announce(`${KIND[e.kind]} ${e.kind === 'notebook' || e.kind === 'candidate' ? 'restaurado' : 'restaurada'}: ${name}${r.count > 1 ? `, ${r.count} itens` : ''}`);
            render(i);
          },
        }, 'Restaurar'));
    }));
    if (focusIndex !== null) {
      const btns = list.querySelectorAll('button');
      const target = btns[Math.min(focusIndex, btns.length - 1)];
      if (target) target.focus(); else document.getElementById('lixeira-titulo').focus();
    }
  }

  emptyBtn.addEventListener('click', async () => {
    const n = store.trashEntries().length;
    const ok = await confirmDialog({ title: 'Esvaziar a Lixeira', danger: true, confirmLabel: 'Esvaziar', message: `Apagar para sempre ${n} ${n === 1 ? 'item' : 'itens'} da Lixeira? Isso não pode ser desfeito.` });
    if (!ok) return;
    store.emptyTrash();
    ctx.sweepAttachments(); // os anexos das notas apagadas vão junto
    announce('Lixeira esvaziada');
    render();
    document.getElementById('lixeira-titulo').focus();
  });

  main.replaceChildren(h('h1', { tabindex: '-1', id: 'lixeira-titulo' }, 'Lixeira'), info, h('div', { class: 'linha-botoes' }, emptyBtn), list);
  render();
  return { title: 'Lixeira', update: () => render() };
}
