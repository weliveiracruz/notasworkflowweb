// Notas Workflow Web - tela Modelos (#/notas/modelos): os modelos de nota, com Renomear (F2) e
// Excluir. O modelo nasce de uma nota (Mais ações > Salvar como modelo…) e é usado em Nova nota.

import { h, focusEl } from '../dom.js';
import { announce, announceError } from '../announce.js';
import { confirmDialog, promptDialog } from '../dialogs.js';
import { showUndo } from '../actions.js';
import { MAX_TITLE } from '../../core/model.js';
import { sortTemplates } from '../../core/templates.js';
import { htmlToText } from '../../core/markup.js';
import { formatFullDateTime } from '../../core/dates.js';

/** Os títulos do conteúdo ("## Combinados"), para reconhecer o modelo sem abrir. */
function sectionsOf(t) {
  return htmlToText(t.content).split('\n').map((l) => /^#{1,6}\s+(.+)$/.exec(l.trim())).filter(Boolean).map((m) => m[1].replace(/\*+/g, ''));
}

export function renderTemplates(ctx, main) {
  const { store } = ctx;
  const area = h('div', { class: 'area-pessoas' });
  const h1 = h('h1', { tabindex: '-1' }, 'Modelos de nota');
  const button = (id, act) => area.querySelector(`tr[data-item-id="${CSS.escape(id)}"] button[data-acao="${act}"]`);

  async function rename(t) {
    let value = t.title;
    for (;;) {
      value = await promptDialog({ title: `Renomear modelo ${t.title}`, label: 'Nome', value, max: MAX_TITLE });
      if (!value) break;
      try {
        const next = store.renameTemplate(t.id, value);
        announce(`Renomeado para ${next.title}`);
        break;
      } catch (e) { announceError(e.message); }
    }
    focusEl(button(t.id, 'renomear') || h1);
  }

  async function remove(t) {
    const ok = await confirmDialog({
      title: 'Excluir modelo', danger: true, confirmLabel: 'Excluir',
      message: `Excluir o modelo ${t.title}? As notas criadas com ele continuam como estão.`,
    });
    if (!ok) { focusEl(button(t.id, 'excluir') || h1); return; }
    const ids = sortTemplates(store.templates).map((x) => x.id);
    const i = ids.indexOf(t.id);
    const near = ids[i + 1] || ids[i - 1];
    try { store.deleteTemplate(t.id); } catch (e) { announceError(e.message); return; }
    announce(`Modelo ${t.title} excluído`);
    showUndo(ctx, `Modelo ${t.title} excluído.`);
    focusEl((near && button(near, 'renomear')) || h1);
  }

  function paint() {
    const list = sortTemplates(store.templates);
    if (!list.length) { area.replaceChildren(h('p', { class: 'vazio' }, 'Ainda não há modelos.')); return; }
    area.replaceChildren(h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-pessoas' },
      h('caption', {}, `Modelos, ${list.length}`),
      h('thead', {}, h('tr', {}, ...['Nome', 'Seções', 'Tarefas', 'Alterado em', 'Ações'].map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
      h('tbody', {}, ...list.map((t) => {
        const tr = h('tr', { dataset: { itemId: t.id } },
          h('th', { scope: 'row' }, t.title),
          h('td', {}, sectionsOf(t).join(', ') || '—'),
          h('td', {}, String(t.tasks.length)),
          h('td', {}, h('time', { datetime: t.updatedAt }, formatFullDateTime(t.updatedAt))),
          h('td', { class: 'col-acoes' },
            h('button', { type: 'button', class: 'botao texto', dataset: { acao: 'renomear' }, 'aria-label': `Renomear ${t.title}`, onclick: () => rename(t) }, 'Renomear'), ' ',
            h('button', { type: 'button', class: 'botao texto perigo', dataset: { acao: 'excluir' }, 'aria-label': `Excluir ${t.title}`, onclick: () => remove(t) }, 'Excluir')));
        tr.addEventListener('keydown', (e) => {
          if (e.key === 'F2' && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); rename(t); }
        });
        return tr;
      })))));
  }

  main.replaceChildren(
    h('p', { class: 'voltar' }, h('a', { href: '#/notas' }, 'Notas')),
    h1,
    h('p', { class: 'dica' }, 'Para criar um modelo, abra uma nota pronta e use Mais ações, Salvar como modelo. Para usar, escolha o modelo no campo Usar modelo da janela Nova nota. Para mudar o conteúdo, salve outra nota com o mesmo nome de modelo.'),
    area);
  paint();
  return {
    title: 'Modelos de nota',
    update(change) {
      if (change && !['templates-changed', 'external', 'loaded'].includes(change.type)) return;
      const a = document.activeElement;
      const row = a && area.contains(a) ? a.closest('tr') : null;
      paint();
      if (row) focusEl(button(row.dataset.itemId, a.dataset.acao) || h1, { preventScroll: true });
    },
  };
}
