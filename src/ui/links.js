// Notas Workflow Web - links entre notas: a janela Linkar nota (busca), a seção Notas linkadas e a
// seção Citada em, na nota aberta.

import { h, nextId, focusEl } from './dom.js';
import { announce, announceError } from './announce.js';
import { modal } from './dialogs.js';
import { laneBadge } from './actions.js';
import { laneName, parseIso } from '../core/model.js';
import { linksOf, citedBy, unlink } from '../core/links.js';
import { textToHtml } from '../core/markup.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const RESULTS = 20;

/** Título de uma nota citada e onde ela está: viva, na Lixeira ou excluída. */
export function linkedNote(store, id) {
  const note = store.getNote(id);
  if (note) return { note, title: note.title || 'Sem título', gone: '' };
  const inTrash = store.data.trash.find((e) => e.item.id === id || (e.children || []).some((c) => c.id === id));
  const item = inTrash && (inTrash.item.id === id ? inTrash.item : inTrash.children.find((c) => c.id === id));
  return { note: null, title: item ? item.title || 'Sem título' : 'Nota', gone: item ? '(na Lixeira)' : '(excluída)' };
}

/** Janela de busca. Resolve com a nota escolhida, ou undefined. */
export function pickNoteDialog(ctx, { title = 'Linkar nota', exceptId = null } = {}) {
  const { store } = ctx;
  return modal({
    title,
    className: 'janela-larga',
    build(close) {
      const id = nextId('campo');
      const listId = nextId('lista');
      const input = h('input', { id, type: 'search', autocomplete: 'off', lang: 'pt-BR', 'aria-controls': listId });
      const info = h('p', { class: 'dica' });
      const list = h('ul', { id: listId, class: 'lista-notas-busca', 'aria-label': 'Notas encontradas' });
      let timer = null;
      let seq = 0;
      const show = (notes, text) => {
        info.textContent = text;
        list.replaceChildren(...notes.map((n) => {
          const place = store.placeOf(n) || 'nota solta';
          return h('li', {}, h('button', { type: 'button', class: 'botao texto', dataset: { nota: n.id }, onclick: () => close(n) }, h('span', { class: 'nota-achada' }, n.title || 'Sem título'), h('span', { class: 'tarefa-nota' }, `, ${laneName(n.laneId)}, ${place}`)));
        }));
      };
      async function run(talk) {
        const q = input.value.trim();
        seq += 1;
        const mine = seq;
        if (!q) {
          const recent = store.notes.filter((n) => n.id !== exceptId).sort((a, b) => (parseIso(b.updatedAt) || 0) - (parseIso(a.updatedAt) || 0)).slice(0, 10);
          show(recent, recent.length ? 'Alteradas por último:' : 'Ainda não há outra nota.');
          return;
        }
        const r = await ctx.search.query(q, {});
        if (mine !== seq || !list.isConnected || r.stale) return;
        const found = r.results.map((x) => store.getNote(x.id)).filter((n) => n && n.id !== exceptId);
        show(found.slice(0, RESULTS), found.length ? `${plural(found.length, 'nota encontrada', 'notas encontradas')}${found.length > RESULTS ? `, mostrando as ${RESULTS} mais relevantes` : ''}` : `Nenhuma nota encontrada para “${q}”.`);
        if (talk) { clearTimeout(timer); timer = setTimeout(() => { if (list.isConnected) announce(found.length ? plural(found.length, 'nota encontrada', 'notas encontradas') : 'Nenhuma nota encontrada'); }, 500); }
      }
      const move = (step) => {
        const all = [...list.querySelectorAll('button')];
        const i = all.indexOf(document.activeElement) + step;
        if (i < 0) input.focus(); else if (all[i]) all[i].focus();
      };
      input.addEventListener('input', () => run(true));
      const body = h('div', { onkeydown: (e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || (e.target !== input && !list.contains(e.target))) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
        if (e.key === 'ArrowUp' && e.target !== input) { e.preventDefault(); move(-1); }
        if (e.key === 'Enter' && e.target === input) { e.preventDefault(); move(1); }
      } },
      h('div', { class: 'campo' }, h('label', { for: id }, 'Buscar nota'), input), info, list,
      h('div', { class: 'janela-botoes' }, h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar')));
      run(false);
      return { body, initialFocus: input };
    },
  });
}

export function linksSection(ctx, noteId, { field, open, commit, fallback }) {
  const { store } = ctx;
  const out = h('ul', { class: 'lista-tarefas', 'aria-labelledby': 'nota-links' });
  const outSec = h('section', { class: 'secao-nota', 'aria-labelledby': 'nota-links' }, h('h3', { id: 'nota-links' }, 'Notas linkadas'), out);
  const back = h('ul', { class: 'lista-tarefas', 'aria-labelledby': 'nota-citada' });
  const backSec = h('section', { class: 'secao-nota', 'aria-labelledby': 'nota-citada' }, h('h3', { id: 'nota-citada' }, 'Citada em'), back);
  const section = h('div', {}, outSec, backSec);
  let last = null;

  const link = (id, title, kind) => h('a', { href: `#/nota/${encodeURIComponent(id)}`, dataset: { ligada: id, lado: kind }, onclick: (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return; e.preventDefault(); open(id); } }, title);

  function paint() {
    const note = store.getNote(noteId);
    const ids = note ? linksOf(note) : [];
    const from = note ? citedBy(store.notes, noteId) : [];
    // Só redesenha quando algo que aparece mudou: digitar não mexe nestas listas.
    const sign = JSON.stringify([ids.map((id) => { const l = linkedNote(store, id); return [id, l.title, l.gone, l.note && l.note.laneId]; }), from.map((n) => [n.id, n.title, n.laneId])]);
    if (sign === last) return;
    last = sign;
    outSec.hidden = !ids.length;
    out.replaceChildren(...ids.map((id) => {
      const l = linkedNote(store, id);
      return h('li', { class: 'tarefa', dataset: { link: id } },
        h('span', { class: 'linha-texto' }, l.note ? link(id, l.title, 'saida') : `${l.title} ${l.gone}`, l.note ? [' ', laneBadge(l.note.laneId)] : null),
        h('button', { type: 'button', class: 'botao texto pequeno', 'aria-label': `Remover link para ${l.title}`, onclick: () => remove(id, l.title) }, 'Remover link'));
    }));
    backSec.hidden = !from.length;
    back.replaceChildren(...from.map((n) => h('li', { class: 'tarefa' }, h('span', { class: 'linha-texto' }, link(n.id, n.title || 'Sem título', 'volta'), ' ', laneBadge(n.laneId)))));
  }

  function remove(id, title) {
    commit();
    const ids = linksOf(store.getNote(noteId));
    const i = ids.indexOf(id);
    const before = store.getNote(noteId).content;
    const next = textToHtml(unlink(field.text, id));
    store.updateNote(noteId, { content: next });
    field.set(next);
    store.pushUndo(`Link para ${title} de volta`, () => { store.updateNote(noteId, { content: before }); if (field.el.isConnected) field.set(before); });
    paint();
    announce(`Link para ${title} removido. O texto continua na nota`);
    const rest = [...out.querySelectorAll('button')];
    focusEl(outSec.hidden || !rest.length ? fallback() : rest[Math.min(i, rest.length - 1)]);
  }

  async function pick() {
    commit();
    const n = await pickNoteDialog(ctx, { exceptId: noteId });
    if (!n) { field.focus(); return; }
    if (!store.getNote(n.id)) { announceError('Esta nota foi excluída.'); return; }
    field.insertLink(n.id, n.title || 'Sem título');
    commit();
    paint();
    announce(`Link para ${n.title || 'Sem título'} inserido`);
  }
  paint();
  return { section, pick, refresh: paint };
}
