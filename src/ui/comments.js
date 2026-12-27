// Notas Workflow Web - lista com data: a seção Comentários da nota e a seção Histórico do candidato
// (history.js). Um título por item, Novo, Alterar e Excluir com Desfazer, e a ordem escolhida, tudo pelo teclado.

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

/**
 * Janela do texto. extra: outros campos depois dele, {els, changed(), fail(erro) -> mostrou o erro?}.
 * save(html) devolve o que foi salvo ou lança um erro. Resolve com ele, ou undefined.
 */
function entryDialog(ctx, { title, html = '', words, hint = '', extra = null, save }) {
  let cancel = null;
  return modal({
    title,
    className: 'janela-anotacao janela-comentario',
    build(close) {
      const errId = nextId('erro');
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const { field, el } = labelledField(ctx, words.field, {
        html, rows: 8, describedBy: errId, more: `${hint}Ctrl+Enter salva; Esc cancela.`,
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
        if (field.empty) { fail(words.empty); return; }
        let saved;
        try { saved = save(field.html); } catch (e) { if (!extra || !extra.fail(e)) fail(e.message); return; }
        close(saved);
      };
      cancel = async () => {
        const typed = field.html !== html && !(field.empty && !html);
        if ((typed || (html && extra && extra.changed())) && !await confirmDialog({ title: words.discard, message: 'O que você escreveu aqui não foi salvo.', confirmLabel: 'Descartar', cancelLabel: 'Continuar escrevendo', danger: true })) return;
        close(undefined);
      };
      const form = h('form', { onsubmit: (e) => { e.preventDefault(); done(); } }, el, err, ...(extra ? extra.els : []),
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

/** Abre a janela de um item novo. Resolve com ele, ou undefined. */
export const newEntry = (ctx, cfg) => entryDialog(ctx, { title: cfg.words.create, words: cfg.words, hint: cfg.hint, extra: cfg.extra && cfg.extra(null), save: (html) => cfg.add(html) });

/** beforeChange: grava antes o que está sendo digitado na nota. onOpen(id): abre a nota de um link. */
export function commentsSection(ctx, noteId, { beforeChange, afterChange, onOpen }) {
  const { store } = ctx;
  return datedSection(ctx, {
    pref: 'commentsNewestFirst', headingId: 'nota-comentarios', newId: 'novo-comentario', className: 'secao-nota comentarios', inDialog: true,
    words: {
      heading: 'Comentários', none: 'Nenhum comentário.', field: 'Comentário', create: 'Novo comentário', empty: 'Escreva o comentário, ou cancele.', discard: 'Descartar o comentário?',
      saved: (n) => `Comentário salvo. ${plural(n)} na nota. Ctrl+Z desfaz`, changed: 'Comentário alterado. Ctrl+Z desfaz', reborn: 'O comentário tinha sido excluído. O texto foi salvo num comentário novo',
      one: 'comentário', the: 'o comentário', It: 'Ele', of: 'Comentário', excluded: 'excluído',
    },
    items: () => (store.getNote(noteId) || {}).comments,
    titleOf: commentTitle,
    add: (html) => store.addComment(noteId, html),
    update: (id, html) => store.updateComment(noteId, id, html),
    remove: (id) => store.removeComment(noteId, id),
    beforeChange, afterChange, onOpen,
  });
}

/** cfg: ver commentsSection. inDialog: fica numa janela, onde o Ctrl+Z da ferramenta não chega; Novo fica fora da seção. */
export function datedSection(ctx, cfg) {
  const { store } = ctx;
  const { words, beforeChange, afterChange = () => {}, onOpen } = cfg;
  let newestFirst = Boolean(ctx.prefs[cfg.pref]);
  let disabled = false;
  let painted = null;
  const heading = h('h2', { id: cfg.headingId, class: 'comentarios-titulo' });
  const newBtn = h('button', { type: 'button', class: 'botao secundario', id: cfg.newId, onclick: () => create() }, words.create);
  const orderBtn = h('button', { type: 'button', class: 'botao secundario', 'aria-pressed': String(newestFirst) }, 'Mais recentes primeiro');
  const orderRow = h('div', { class: 'linha-botoes' }, cfg.inDialog ? null : newBtn, orderBtn);
  const list = h('div', {});
  // Novo comentário fica na linha de botões da nota, ao lado de Nova tarefa (newBtn, para editor.js).
  const section = h('section', { class: cfg.className, 'aria-labelledby': cfg.headingId }, heading, orderRow, list);
  const items = () => cfg.items() || [];
  const shown = () => (newestFirst ? [...items()].reverse() : items());
  const card = (id) => (id ? list.querySelector(`article[data-comentario="${CSS.escape(id)}"]`) : null);

  function article(c) {
    const hid = `comentario-${c.id}`;
    const name = cfg.titleOf(c);
    const art = h('article', { class: 'anotacao comentario', 'aria-labelledby': hid, tabindex: '-1', dataset: { comentario: c.id } },
      h('h3', { id: hid }, name),
      h('div', { class: 'anotacao-texto' }, safeFragment(c.content)),
      c.updatedAt ? h('p', { class: 'cartao-data' }, `Alterado ${formatDateTime(c.updatedAt).replace(/^(\d)/, 'em $1')}`) : null,
      h('div', { class: 'linha-botoes' },
        h('button', { type: 'button', class: 'botao texto', disabled, 'aria-label': `Alterar ${words.one} de ${name}`, dataset: { acao: 'alterar' }, onclick: () => edit(c.id) }, 'Alterar'),
        h('button', { type: 'button', class: 'botao texto perigo', disabled, 'aria-label': `Excluir ${words.one} de ${name}`, dataset: { acao: 'excluir' }, onclick: () => remove(c.id) }, 'Excluir')));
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
    painted = cfg.items();
    const all = shown();
    heading.textContent = `${words.heading} (${all.length})`;
    (cfg.inDialog ? orderRow : orderBtn).hidden = all.length < 2;
    newBtn.disabled = disabled;
    list.replaceChildren(...(all.length ? all.map(article) : [h('p', { class: 'vazio' }, words.none)]));
  }

  async function create() {
    if (disabled) return;
    beforeChange();
    const c = await newEntry(ctx, cfg);
    if (!c) { focusEl(newBtn); return; }
    paint();
    afterChange();
    focusEl(card(c.id) || newBtn);
    announce(words.saved(items().length));
  }
  async function edit(id) {
    beforeChange();
    const cur = items().find((c) => c.id === id);
    if (!cur) { paint(); return; }
    const c = await entryDialog(ctx, { title: `${words.of} de ${cfg.titleOf(cur)}`, html: cur.content, words, hint: cfg.hint, extra: cfg.extra && cfg.extra(cur), save: (html) => (
      // Excluído em outro computador enquanto era alterado aqui: o texto entra como item novo.
      items().some((x) => x.id === id) ? cfg.update(id, html) : cfg.add(html)) });
    if (c && c !== cur) {
      paint();
      afterChange();
      announce(c.id === id ? words.changed : words.reborn);
    }
    const art = card(c ? c.id : id);
    focusEl(art ? art.querySelector('[data-acao="alterar"]') : newBtn);
  }
  async function remove(id) {
    const before = shown().map((c) => c.id);
    const cur = items().find((c) => c.id === id);
    if (!cur) { paint(); return; }
    const ok = await confirmDialog({ title: `Excluir ${words.one}`, danger: true, confirmLabel: 'Excluir', message: `Excluir ${words.the} de ${cfg.titleOf(cur)}? ${words.It} não vai para a Lixeira; Ctrl+Z desfaz enquanto a ferramenta estiver aberta.` });
    if (!ok) { const art = card(id); focusEl(art ? art.querySelector('[data-acao="excluir"]') : newBtn); return; }
    beforeChange();
    cfg.remove(id);
    paint();
    afterChange();
    announce(`${words.of} de ${stampText(cur.at)} ${words.excluded}. Ctrl+Z desfaz`);
    showUndo(ctx, `${words.of} ${words.excluded}.`);
    const now = shown();
    focusEl(now.length ? card(now[Math.min(before.indexOf(id), now.length - 1)].id) : newBtn);
  }
  orderBtn.addEventListener('click', () => {
    newestFirst = !newestFirst;
    orderBtn.setAttribute('aria-pressed', String(newestFirst));
    ctx.savePrefs({ [cfg.pref]: newestFirst });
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
  if (cfg.inDialog) { section.addEventListener('keydown', undoKey); newBtn.addEventListener('keydown', undoKey); }
  paint();
  return {
    section,
    newBtn,
    setDisabled(off) { disabled = off; paint(); },
    /** Mudou por fora ou por Desfazer: redesenha, com o foco no mesmo lugar. */
    refresh() {
      if (cfg.items() === painted) return;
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
