// Notas Workflow Web - tela Tipos de anotação (#/pessoas/tipos e #/projetos/tipos): a lista de
// tipos de Pessoas ou de Projetos, com Novo tipo, Alterar (F2) e Excluir.

import { h, icon, focusEl } from '../dom.js';
import { announce, announceError } from '../announce.js';
import { confirmDialog, promptDialog } from '../dialogs.js';
import { showUndo } from '../actions.js';
import { newTypeFlow } from '../annotations.js';
import { focusAfterDialog, focusKey, refocus } from './people.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const AREA = {
  people: { route: '#/pessoas', back: 'Pessoas', of: 'das pessoas' },
  projects: { route: '#/projetos', back: 'Projetos', of: 'dos projetos' },
};

export function renderAnnotationTypes(ctx, main, area) {
  const { store } = ctx;
  const A = AREA[area];
  const newBtn = h('button', { type: 'button', class: 'botao primario', id: 'novo-tipo' }, icon('plus'), ' Novo tipo');
  const box = h('div', { class: 'area-pessoas' });
  const rowBtn = (id) => box.querySelector(`button[data-edit="${CSS.escape(id)}"]`);

  function paint() {
    const list = store.annotationTypes(area);
    if (!list.length) { box.replaceChildren(h('p', { class: 'vazio' }, 'Nenhum tipo cadastrado. Use Novo tipo.')); return; }
    box.replaceChildren(h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela' },
      h('caption', {}, `Tipos de anotação, ${list.length}`),
      h('thead', {}, h('tr', {}, ...['Nome', 'Anotações', 'Ações'].map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
      h('tbody', {}, ...list.map((t) => {
        const tr = h('tr', { dataset: { itemId: t.id } }, h('th', { scope: 'row' }, t.name), h('td', {}, String(store.typeUses(area, t.name).length)),
          h('td', { class: 'col-acoes' },
            h('button', { type: 'button', class: 'botao texto', 'aria-label': `Alterar tipo ${t.name}`, dataset: { edit: t.id }, onclick: () => rename(t) }, 'Alterar'), ' ',
            h('button', { type: 'button', class: 'botao texto perigo', 'aria-label': `Excluir tipo ${t.name}`, onclick: () => remove(t) }, 'Excluir')));
        tr.addEventListener('keydown', (e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (e.key === 'F2') { e.preventDefault(); rename(t); }
          if (e.key === 'Delete') { e.preventDefault(); remove(t); }
        });
        return tr;
      })))));
  }

  async function rename(t) {
    let value = t.name;
    for (;;) {
      value = await promptDialog({ title: `Alterar tipo ${t.name}`, label: 'Nome do tipo', value, okLabel: 'Salvar' });
      if (!value) return;
      try {
        const r = store.renameType(area, t.id, value);
        announce(`Tipo ${r.item.name} salvo${r.count ? `; ${plural(r.count, 'anotação atualizada', 'anotações atualizadas')}` : ''}`);
        paint();
        focusAfterDialog(() => rowBtn(t.id) || newBtn);
        return;
      } catch (e) { announceError(e.message); }
    }
  }
  async function remove(t) {
    const n = store.typeUses(area, t.name).length;
    const ok = await confirmDialog({
      title: 'Excluir tipo', danger: true, confirmLabel: 'Excluir',
      message: `Excluir o tipo ${t.name}?${n ? ` ${plural(n, 'anotação continua', 'anotações continuam')} com o tipo “${t.name}” escrito.` : ' Nenhuma anotação usa este tipo.'}`,
    });
    if (!ok) return;
    const i = store.annotationTypes(area).findIndex((x) => x.id === t.id);
    store.deleteType(area, t.id);
    announce(`Tipo ${t.name} excluído`);
    showUndo(ctx, `Tipo ${t.name} excluído.`);
    paint();
    const rest = store.annotationTypes(area);
    focusAfterDialog(() => (rest.length ? rowBtn(rest[Math.min(i, rest.length - 1)].id) : newBtn));
  }
  newBtn.addEventListener('click', async () => {
    const name = await newTypeFlow(ctx, area);
    if (!name) { focusEl(newBtn); return; }
    paint();
    focusAfterDialog(() => { const t = store.typeByName(area, name); return (t && rowBtn(t.id)) || newBtn; });
  });

  main.replaceChildren(
    h('p', { class: 'voltar' }, h('a', { href: A.route }, A.back)),
    h('h1', { tabindex: '-1' }, 'Tipos de anotação'),
    h('p', { class: 'dica' }, `Os tipos aparecem no campo Tipo das anotações ${A.of}. Renomear muda o nome também nas anotações; excluir deixa o tipo escrito nelas.`),
    h('div', { class: 'linha-botoes' }, newBtn),
    box);
  paint();
  return { title: 'Tipos de anotação', update() { const key = focusKey(main); paint(); refocus(main, key); } };
}
