// Notas Workflow Web - resultados da busca (seção 8). O campo fica no cabeçalho; esta tela
// mostra os resultados sem tirar o foco dele, numa tabela com uma linha por nota.

import { h } from '../dom.js';
import { LANES, laneName } from '../../core/model.js';
import { noteRow, noteTable, focusNoteCard } from '../actions.js';
import { announce } from '../announce.js';

export function renderSearch(ctx, main, params) {
  const { store } = ctx;
  let query = params.get('q') || '';
  let announceTimer = null;
  let focusAfter = null;
  const statusSel = h('select', { id: 'busca-status' }, h('option', { value: '' }, 'Todos'), ...LANES.map((l) => h('option', { value: l.id }, l.name)));
  const placeSel = h('select', { id: 'busca-local' });
  function fillPlaces() {
    const cur = placeSel.value;
    placeSel.replaceChildren(
      h('option', { value: '' }, 'Todos os locais'),
      h('option', { value: 'loose' }, 'Notas soltas'),
      ...store.folders.map((f) => h('option', { value: `f:${f.id}` }, `Pasta ${f.name}`)),
      ...store.notebooks.map((nb) => h('option', { value: `nb:${nb.id}` }, `Caderno ${nb.name}`)),
    );
    placeSel.value = cur;
  }
  fillPlaces();
  const heading = h('h1', { tabindex: '-1', id: 'resultados-titulo' }, 'Resultados');
  const info = h('p', { class: 'resumo', id: 'resultados-info' });
  const list = h('div', { class: 'resultados' });

  function placesFilter() {
    const v = placeSel.value;
    if (!v) return null;
    if (v === 'loose') return ['loose'];
    if (v.startsWith('f:')) {
      const id = v.slice(2);
      return [id, ...store.notebooksIn(id).map((nb) => nb.id)];
    }
    return [v.slice(3)];
  }

  async function run({ announceCount = true } = {}) {
    const q = query.trim();
    if (!q) {
      heading.textContent = 'Resultados';
      info.textContent = 'Digite no campo Buscar notas, no topo da página.';
      list.replaceChildren();
      return;
    }
    const t0 = performance.now();
    const res = await ctx.search.query(q, { lanes: statusSel.value ? [statusSel.value] : null, places: placesFilter() });
    if (res.stale) return;
    const tq = performance.now();
    const found = res.results.filter((r) => store.getNote(r.id));
    const total = found.length;
    heading.textContent = `Resultados: ${total} ${total === 1 ? 'nota' : 'notas'}`;
    info.textContent = (res.partial ? 'Preparando a busca… os resultados podem mudar em alguns segundos. ' : '')
      + (total ? `Busca por “${q}”${total === 100 ? ' (mostrando as 100 mais relevantes)' : ''}.` : `Nenhuma nota encontrada para “${q}”.`);
    if (res.partial) { clearTimeout(this && this.partialTimer); setTimeout(() => run({ announceCount: false }), 1500); }
    list.replaceChildren(...(total ? [noteTable({ labelledBy: 'resultados-titulo', rows: found.map((r, i) => resultRow(r, i, found)) })] : []));
    window.__nwwLastSearch = { q, ms: performance.now() - t0, queryMs: tq - t0, renderMs: performance.now() - tq, workerMs: res.ms, count: total };
    if (focusAfter) {
      const id = focusAfter;
      focusAfter = null;
      if (!focusNoteCard(list, id)) heading.focus();
    }
    if (announceCount) {
      clearTimeout(announceTimer);
      announceTimer = setTimeout(() => announce(total ? `${total} ${total === 1 ? 'nota encontrada' : 'notas encontradas'}` : 'Nenhuma nota encontrada'), 500);
    }
  }

  function resultRow(r, i, found) {
    const note = store.getNote(r.id);
    const tr = noteRow(ctx, note, {
      from: 'busca',
      recent: true,
      inComment: Boolean(r.inComment),
      visibleIds: () => found.filter((x) => store.getNote(x.id) && store.getNote(x.id).laneId === note.laneId).map((x) => x.id),
      neighbours: () => { const nx = found[i + 1] || found[i - 1]; return nx ? { noteId: nx.id } : { selector: '#resultados-titulo' }; },
      // Seta para cima e para baixo passam de um resultado a outro; acima do primeiro, volta ao campo de busca.
      onKey: (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return false;
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
        const links = [...list.querySelectorAll('a.cartao-titulo')];
        const k = links.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1);
        if (k >= 0 && k < links.length) { e.preventDefault(); links[k].focus(); } else if (k < 0) { e.preventDefault(); ctx.focusSearchInput(); }
        return true;
      },
    });
    tr.classList.add('resultado');
    return tr;
  }

  statusSel.addEventListener('change', () => run());
  placeSel.addEventListener('change', () => run());

  main.replaceChildren(
    heading,
    h('div', { class: 'filtros-busca' },
      h('div', { class: 'campo' }, h('label', { for: 'busca-status' }, 'Status'), statusSel),
      h('div', { class: 'campo' }, h('label', { for: 'busca-local' }, 'Local'), placeSel)),
    info,
    list,
  );
  run({ announceCount: Boolean(query) });

  return {
    title: 'Buscar',
    keepFocus: true,
    setQuery(q) { query = q; run(); },
    focusFirst() { const a = list.querySelector('a.cartao-titulo'); if (a) { a.focus(); return true; } return false; },
    focusNote(id) {
      if (focusNoteCard(list, id)) return true;
      focusAfter = id; // os resultados ainda estão chegando do Worker
      return true;
    },
    update(change) {
      if (change && change.type === 'places-changed') fillPlaces();
      run({ announceCount: false });
    },
  };
}

export { laneName };
