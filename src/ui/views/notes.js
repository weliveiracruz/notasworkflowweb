// Notas Workflow Web - Notas: todas as notas por status, com raias que abrem e fecham;
// cada raia é uma tabela com uma linha por nota.

import { h, icon } from '../dom.js';
import { LANES, byLane } from '../../core/model.js';
import { noteRow, noteTable, focusNoteCard } from '../actions.js';
import { filterDialog, filterLabel } from '../dialogs.js';
import { announce } from '../announce.js';

const PAGE = 200;
const LANE_ICON = { todo: 'backlog', inprogress: 'inprogress', blocked: 'blocked', done: 'done' };

export function renderNotes(ctx, main, params) {
  const { store } = ctx;
  const shown = Object.fromEntries(LANES.map((l) => [l.id, PAGE]));
  if (params.get('status')) ctx.savePrefs({ openLanes: { ...ctx.prefs.openLanes, [params.get('status')]: true } });
  const filter = () => ctx.prefs.filter;
  const label = h('p', { class: 'resumo', id: 'notas-rotulo' });
  const filterBtn = h('button', { type: 'button', class: 'botao secundario' }, 'Mostrar…');
  const wrap = h('div', { class: 'raias' });
  const sections = {};

  function laneNotes(laneId) {
    return byLane(store.filtered(filter()))[laneId];
  }

  function renderLane(laneId) {
    const lane = LANES.find((l) => l.id === laneId);
    const all = laneNotes(laneId);
    const open = Boolean(ctx.prefs.openLanes[laneId]);
    const btnId = `raia-${laneId}`;
    const listId = `raia-lista-${laneId}`;
    const ids = () => laneNotes(laneId).slice(0, shown[laneId]).map((n) => n.id);
    const toggle = h('button', {
      type: 'button', id: btnId, class: 'raia-botao', 'aria-expanded': String(open), 'aria-controls': listId,
      onclick: () => {
        ctx.savePrefs({ openLanes: { ...ctx.prefs.openLanes, [laneId]: !open } });
        renderLane(laneId);
        document.getElementById(btnId).focus();
      },
    }, h('span', { class: 'seta', 'aria-hidden': 'true' }, open ? '▾' : '▸'), icon(LANE_ICON[laneId]), `${lane.name}, ${all.length} ${all.length === 1 ? 'nota' : 'notas'}`);
    const section = h('section', { class: `raia raia-${laneId}`, 'aria-labelledby': btnId }, h('h2', { class: 'raia-titulo' }, toggle));
    const body = h('div', { id: listId, hidden: !open });
    if (open) {
      if (!all.length) body.append(h('p', { class: 'vazio' }, `Nenhuma nota em ${lane.name}`));
      const rows = all.slice(0, shown[laneId]).map((n, i) => noteRow(ctx, n, {
        visibleIds: ids,
        recent: filter().kind === 'recent',
        neighbours: () => { const cur = ids(); const nx = cur[i + 1] || cur[i - 1]; return nx ? { noteId: nx } : { selector: `#${btnId}` }; },
        from: 'notas',
      }));
      if (all.length) body.append(noteTable({ label: `${lane.name}: ${all.length} ${all.length === 1 ? 'nota' : 'notas'}`, rows }));
      if (all.length > shown[laneId]) {
        const rest = all.length - shown[laneId];
        body.append(h('button', {
          type: 'button', class: 'botao texto mostrar-mais',
          onclick: () => {
            const firstNew = all[shown[laneId]];
            shown[laneId] += PAGE;
            renderLane(laneId);
            focusNoteCard(sections[laneId], firstNew.id);
          },
        }, `Mostrar mais ${Math.min(PAGE, rest)} notas (${rest} ainda não mostradas)`));
      }
    }
    section.append(body);
    if (sections[laneId]) sections[laneId].replaceWith(section); else wrap.append(section);
    sections[laneId] = section;
  }

  function renderAll() {
    const total = store.filtered(filter()).length;
    label.textContent = `Notas: ${filterLabel(store, filter())} (${total})`;
    for (const l of LANES) renderLane(l.id);
  }

  filterBtn.addEventListener('click', async () => {
    const f = await filterDialog(ctx, filter());
    if (!f) return;
    ctx.savePrefs({ filter: f });
    renderAll();
    announce(`Mostrando: ${filterLabel(store, f)}, ${store.filtered(f).length} notas`);
  });

  main.replaceChildren(
    h('div', { class: 'cabecalho-tela' }, h('h1', { tabindex: '-1' }, 'Notas'), h('div', { class: 'filtro' }, filterBtn)),
    label,
    wrap,
  );
  renderAll();

  return {
    title: 'Notas',
    update(change) {
      if (!change || !change.lanes || change.type === 'places-changed' || change.type === 'external' || change.type === 'loaded') { renderAll(); return; }
      label.textContent = `Notas: ${filterLabel(store, filter())} (${store.filtered(filter()).length})`;
      for (const l of new Set(change.lanes)) renderLane(l);
    },
    focusNote(id) {
      const note = store.getNote(id);
      if (!note) return false;
      if (!ctx.prefs.openLanes[note.laneId]) {
        ctx.savePrefs({ openLanes: { ...ctx.prefs.openLanes, [note.laneId]: true } });
      }
      const idx = laneNotes(note.laneId).findIndex((n) => n.id === id);
      if (idx >= shown[note.laneId]) shown[note.laneId] = Math.ceil((idx + 1) / PAGE) * PAGE;
      renderLane(note.laneId);
      return focusNoteCard(wrap, id);
    },
  };
}
