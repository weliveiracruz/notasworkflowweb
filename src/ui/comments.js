// Notas Workflow Web - seção Comentários da nota: um título por comentário (data, hora e computador),
// Novo comentário, Alterar e Excluir com Desfazer, e a ordem escolhida, tudo pelo teclado.

import { h, icon, focusEl, nextId } from './dom.js';
import { announce, announceError } from './announce.js';
import { modal, confirmDialog } from './dialogs.js';
import { showUndo } from './actions.js';
import { labelledField } from './contentField.js';
import { safeFragment } from './safeHtml.js';
import { linkedNote } from './links.js';
import { formatDateTime } from '../core/dates.js';
import { commentTitle, stampText } from '../core/comments.js';

const plural = (n) => `${n} ${n === 1 ? 'comentário' : 'comentários'}`;

/** Janela do comentário. save(html) devolve o que foi salvo ou lança um erro. Resolve com ele, ou undefined. */
function commentDialog(ctx, { title, html = '', save }) {
  let cancel = null;
  return modal({
    title,
    className: 'janela-anotacao janela-comentario',
    build(close) {
      const errId = nextId('erro');
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const { field, el } = labelledField(ctx, 'Comentário', {
        html, rows: 8, describedBy: errId, more: 'Ctrl+Enter salva; Esc cancela.',
        onInput: () => { err.hidden = true; field.control.removeAttribute('aria-invalid'); },
      });
      const fail = (msg) => {
        err.hidden = false;
        err.replaceChildren(icon('warn'), ` ${msg}`);
        field.control.setAttribute('aria-invalid', 'true');
        field.focus();
        announceError(msg);
      };
      const done = () => {
        if (field.empty) { fail('Escreva o comentário, ou cancele.'); return; }
        let saved;
        try { saved = save(field.html); } catch (e) { fail(e.message); return; }
        close(saved);
      };
      cancel = async () => {
        if (field.html !== html && !(field.empty && !html) && !await confirmDialog({ title: 'Descartar o comentário?', message: 'O que você escreveu aqui não foi salvo.', confirmLabel: 'Descartar', cancelLabel: 'Continuar escrevendo', danger: true })) return;
        close(undefined);
      };
      const form = h('form', { onsubmit: (e) => { e.preventDefault(); done(); } }, el, err,
        h('div', { class: 'janela-botoes' },
          h('button', { type: 'button', class: 'botao secundario', onclick: () => cancel() }, 'Cancelar'),
          h('button', { type: 'submit', class: 'botao primario' }, 'Salvar')));
      // Antes do campo: nele, Ctrl+Enter teria outro sentido.
      form.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
        e.preventDefault();
        e.stopPropagation();
        done();
      }, true);
      return { body: form, initialFocus: field };
    },
    onCancel: () => { if (cancel) cancel(); },
  });
}

/** beforeChange: grava antes o que está sendo digitado na nota. onOpen(id): abre a nota de um link. */
export function commentsSection(ctx, noteId, { beforeChange, afterChange = () => {}, onOpen }) {
  const { store } = ctx;
  let newestFirst = Boolean(ctx.prefs.commentsNewestFirst);
  let disabled = false;
  let painted = null;
  const heading = h('h2', { id: 'nota-comentarios', class: 'comentarios-titulo' });
  const newBtn = h('button', { type: 'button', class: 'botao secundario', id: 'novo-comentario', onclick: () => create() }, 'Novo comentário');
  const orderBtn = h('button', { type: 'button', class: 'botao secundario', 'aria-pressed': String(newestFirst) }, 'Mais recentes primeiro');
  const orderRow = h('div', { class: 'linha-botoes' }, orderBtn);
  const list = h('div', {});
  // Novo comentário fica na linha de botões da nota, ao lado de Nova tarefa (newBtn, para editor.js).
  const section = h('section', { class: 'secao-nota comentarios', 'aria-labelledby': 'nota-comentarios' }, heading, orderRow, list);
  const items = () => (store.getNote(noteId) || {}).comments || [];
  const shown = () => (newestFirst ? [...items()].reverse() : items());
  const card = (id) => (id ? list.querySelector(`article[data-comentario="${CSS.escape(id)}"]`) : null);

  function article(c) {
    const hid = `comentario-${c.id}`;
    const name = commentTitle(c);
    const art = h('article', { class: 'anotacao comentario', 'aria-labelledby': hid, tabindex: '-1', dataset: { comentario: c.id } },
      h('h3', { id: hid }, name),
      h('div', { class: 'anotacao-texto' }, safeFragment(c.content)),
      c.updatedAt ? h('p', { class: 'cartao-data' }, `Alterado ${formatDateTime(c.updatedAt).replace(/^(\d)/, 'em $1')}`) : null,
      h('div', { class: 'linha-botoes' },
        h('button', { type: 'button', class: 'botao texto', disabled, 'aria-label': `Alterar comentário de ${name}`, dataset: { acao: 'alterar' }, onclick: () => edit(c.id) }, 'Alterar'),
        h('button', { type: 'button', class: 'botao texto perigo', disabled, 'aria-label': `Excluir comentário de ${name}`, dataset: { acao: 'excluir' }, onclick: () => remove(c.id) }, 'Excluir')));
    for (const a of art.querySelectorAll('a[data-link-nota]')) {
      const l = linkedNote(store, a.dataset.linkNota);
      if (!l.note) a.replaceWith(...a.childNodes, ` ${l.gone}`);
      else a.addEventListener('click', (e) => { e.preventDefault(); onOpen(a.dataset.linkNota); });
    }
    art.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' && !e.altKey && !e.ctrlKey && !e.metaKey && !disabled) { e.preventDefault(); remove(c.id); }
    });
    return art;
  }
  function paint() {
    painted = (store.getNote(noteId) || {}).comments;
    const all = shown();
    heading.textContent = `Comentários (${all.length})`;
    orderRow.hidden = all.length < 2;
    newBtn.disabled = disabled;
    list.replaceChildren(...(all.length ? all.map(article) : [h('p', { class: 'vazio' }, 'Nenhum comentário.')]));
  }

  async function create() {
    if (disabled) return;
    beforeChange();
    const c = await commentDialog(ctx, { title: 'Novo comentário', save: (html) => store.addComment(noteId, html) });
    if (!c) { focusEl(newBtn); return; }
    paint();
    afterChange();
    focusEl(card(c.id) || newBtn);
    announce(`Comentário salvo. ${plural(items().length)} na nota. Ctrl+Z desfaz`);
  }
  async function edit(id) {
    beforeChange();
    const cur = items().find((c) => c.id === id);
    if (!cur) { paint(); return; }
    const c = await commentDialog(ctx, { title: `Comentário de ${commentTitle(cur)}`, html: cur.content, save: (html) => (
      // Excluído em outro computador enquanto era alterado aqui: o texto entra como comentário novo.
      items().some((x) => x.id === id) ? store.updateComment(noteId, id, html) : store.addComment(noteId, html)) });
    if (c && c !== cur) {
      paint();
      afterChange();
      announce(c.id === id ? 'Comentário alterado. Ctrl+Z desfaz' : 'O comentário tinha sido excluído. O texto foi salvo num comentário novo');
    }
    const art = card(c ? c.id : id);
    focusEl(art ? art.querySelector('[data-acao="alterar"]') : newBtn);
  }
  async function remove(id) {
    const before = shown().map((c) => c.id);
    const cur = items().find((c) => c.id === id);
    if (!cur) { paint(); return; }
    const ok = await confirmDialog({ title: 'Excluir comentário', danger: true, confirmLabel: 'Excluir', message: `Excluir o comentário de ${commentTitle(cur)}? Ele não vai para a Lixeira; Ctrl+Z desfaz enquanto a ferramenta estiver aberta.` });
    if (!ok) { const art = card(id); focusEl(art ? art.querySelector('[data-acao="excluir"]') : newBtn); return; }
    beforeChange();
    store.removeComment(noteId, id);
    paint();
    afterChange();
    announce(`Comentário de ${stampText(cur.at)} excluído. Ctrl+Z desfaz`);
    showUndo(ctx, 'Comentário excluído.');
    const now = shown();
    focusEl(now.length ? card(now[Math.min(before.indexOf(id), now.length - 1)].id) : newBtn);
  }
  orderBtn.addEventListener('click', () => {
    newestFirst = !newestFirst;
    orderBtn.setAttribute('aria-pressed', String(newestFirst));
    ctx.savePrefs({ commentsNewestFirst: newestFirst });
    paint();
    announce(newestFirst ? 'Mais recentes primeiro' : 'Mais antigos primeiro');
  });
  const undoKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      const r = store.undo();
      announce(r ? r.label : 'Nada para desfazer');
      paint();
      afterChange();
      if (!section.contains(document.activeElement)) focusEl(newBtn);
    }
  };
  section.addEventListener('keydown', undoKey);
  newBtn.addEventListener('keydown', undoKey);
  paint();
  return {
    section,
    newBtn,
    setDisabled(off) { disabled = off; paint(); },
    /** Mudou por fora ou por Desfazer: redesenha, com o foco no mesmo lugar. */
    refresh() {
      if ((store.getNote(noteId) || {}).comments === painted) return;
      const a = document.activeElement;
      const art = a && list.contains(a) ? a.closest('article') : null;
      const at = art ? [art.dataset.comentario, a.dataset.acao] : null;
      paint();
      if (!at) return;
      const now = card(at[0]);
      focusEl(now ? (at[1] && now.querySelector(`[data-acao="${at[1]}"]`)) || now : newBtn);
    },
  };
}
