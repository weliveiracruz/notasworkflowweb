// Notas Workflow Web - Home: o que está pendente, uma raia embaixo da outra, cada uma
// numa tabela com uma linha por nota (seção 5 da especificação).

import { h, icon } from '../dom.js';
import { LANES, byLane, recentlyDone, DONE_WINDOW_DAYS, sortNotes, isDueSoon, todayKey, DUE_SOON_DAYS } from '../../core/model.js';

import { noteRow, noteTable, focusNoteCard, sortControl, fixedOrderMessage } from '../actions.js';
import { filterDialog, filterLabel, cleanFilter } from '../dialogs.js';
import { announce } from '../announce.js';

const PAGE = 50;
const LANE_ICON = { todo: 'backlog', inprogress: 'inprogress', blocked: 'blocked', done: 'done' };

/** Filtro, colunas e concluídas calculados numa passada só (rápido com 100 mil notas). */
export function boardData(store, filter, sort = 'manual') {
  const notes = store.filtered(filter);
  const lanes = byLane(notes);
  let done = recentlyDone(lanes.done);
  if (sort !== 'manual') {
    for (const id of ['todo', 'inprogress', 'blocked']) lanes[id] = sortNotes(lanes[id], sort);
    done = sortNotes(done, sort);
  }
  // Atrasadas e vencendo nos próximos 7 dias (concluídas ficam de fora), do vencimento mais antigo ao mais novo.
  const today = todayKey();
  const dueSoon = sortNotes(notes.filter((n) => n.dueDate && isDueSoon(n, today)), 'due');
  return { notes, lanes, done, allDone: lanes.done.length, dueSoon };
}

export function summaryText(store, filter, data = boardData(store, filter)) {
  const { lanes, done } = data;
  return `Backlog ${lanes.todo.length}, Em andamento ${lanes.inprogress.length}, Bloqueado ${lanes.blocked.length}, Concluído nos últimos ${DONE_WINDOW_DAYS} dias ${done.length}`;
}

export function renderHome(ctx, main) {
  const { store } = ctx;
  const shown = { todo: PAGE, inprogress: PAGE, blocked: PAGE, done: PAGE };
  // O texto do resumo continua no HTML para o leitor de tela; na tela aparecem os cartões (seção 7.2).
  const summary = h('p', { class: 'resumo visualmente-oculto', id: 'resumo-status' });
  const summaryCards = h('ul', { class: 'cartoes-resumo', 'aria-label': 'Resumo das raias' });
  const cardParts = {};
  for (const l of LANES) {
    const name = h('span', { class: 'cartao-resumo-nome' });
    const qty = h('span', { class: 'cartao-resumo-qtd' });
    const btn = h('button', {
      type: 'button', class: `cartao-resumo cartao-resumo-${l.id}`,
      onclick: () => { const t = document.getElementById(`coluna-${l.id}`); if (t) { t.scrollIntoView({ block: 'start' }); t.focus(); } },
    }, icon(LANE_ICON[l.id]), name, qty);
    cardParts[l.id] = { name, qty, btn };
    summaryCards.append(h('li', {}, btn));
  }
  // Quinto cartão: notas atrasadas e que vencem nos próximos 7 dias.
  const DUE_TITLE = `Atrasadas e próximos ${DUE_SOON_DAYS} dias`;
  const dueQty = h('span', { class: 'cartao-resumo-qtd' });
  const dueCard = h('button', {
    type: 'button', class: 'cartao-resumo cartao-resumo-vencimento',
    onclick: () => {
      const t = document.getElementById('vencimentos');
      if (t && !dueArea.hidden) { t.scrollIntoView({ block: 'start' }); t.focus(); }
      else announce(`Nenhuma nota atrasada ou a vencer nos próximos ${DUE_SOON_DAYS} dias`);
    },
  }, icon('calendar'), h('span', { class: 'cartao-resumo-nome' }, DUE_TITLE, h('span', { class: 'virgula-oculta' }, ',')), dueQty);
  summaryCards.append(h('li', {}, dueCard));
  const dueArea = h('section', { class: 'coluna coluna-vencimentos', 'aria-labelledby': 'vencimentos', hidden: true });
  const filterBtn = h('button', { type: 'button', class: 'botao secundario', 'aria-describedby': 'filtro-atual' }, 'Mostrar…');
  const filterNow = h('span', { id: 'filtro-atual', class: 'filtro-atual' });
  const board = h('div', { class: 'board' });
  const columns = {};
  // Linhas reaproveitadas: só a nota que mudou (objeto novo) ganha uma linha nova.
  const cards = new Map();

  const filter = () => ctx.prefs.filter;
  let data = null;
  const fresh = () => { data = boardData(store, filter(), ctx.prefs.noteSort || 'manual'); return data; };

  function columnNotes(laneId) {
    if (!data) fresh();
    return laneId === 'done' ? data.done : data.lanes[laneId];
  }

  function renderColumn(laneId) {
    const lane = LANES.find((l) => l.id === laneId);
    const all = columnNotes(laneId);
    const list = all.slice(0, shown[laneId]);
    const headingId = `coluna-${laneId}`;
    const title = laneId === 'done' ? `Concluído (${DONE_WINDOW_DAYS} dias)` : lane.name;
    const count = `${all.length} ${all.length === 1 ? 'nota' : 'notas'}`;
    const ids = () => { fresh(); return columnNotes(laneId).slice(0, shown[laneId]).map((n) => n.id); };
    const neighboursOf = (id) => () => {
      const cur = ids();
      const i = cur.indexOf(id);
      const next = cur[i + 1] || cur[i - 1];
      return next ? { noteId: next } : { selector: `#${headingId}` };
    };
    const section = h('section', { class: `coluna coluna-${laneId}`, 'aria-labelledby': headingId },
      h('h2', { id: headingId, class: 'coluna-titulo', tabindex: '-1' }, icon(LANE_ICON[laneId]), h('span', {}, title, h('span', { class: 'contagem' }, `, ${count}`))));
    if (!all.length) {
      section.append(h('p', { class: 'vazio' }, laneId === 'done' ? `Nenhuma nota concluída nos últimos ${DONE_WINDOW_DAYS} dias` : `Nenhuma nota em ${lane.name}`));
    } else {
      const recent = laneId === 'done' || filter().kind === 'recent' || fixedOrderMessage(ctx);
      const key = (n) => `${laneId}:${n.id}`;
      const rows = [];
      for (const n of list) {
        const c = cards.get(key(n));
        if (c && c.note === n && c.recent === recent) { rows.push(c.tr); continue; }
        const tr = noteRow(ctx, n, { visibleIds: ids, recent, neighbours: neighboursOf(n.id), from: 'home' });
        cards.set(key(n), { note: n, tr, recent });
        rows.push(tr);
      }
      section.append(noteTable({ labelledBy: headingId, rows }));
      if (all.length > list.length) {
        const rest = all.length - list.length;
        section.append(h('button', {
          type: 'button',
          class: 'botao texto mostrar-mais',
          onclick: () => {
            const firstNew = all[shown[laneId]];
            shown[laneId] += PAGE;
            renderColumn(laneId);
            if (firstNew) focusNoteCard(columns[laneId], firstNew.id);
          },
        }, `Mostrar mais ${Math.min(PAGE, rest)} (${rest} ${rest === 1 ? 'restante' : 'restantes'})`));
      }
    }
    if (laneId === 'done') {
      const total = data.allDone;
      section.append(h('p', {}, h('a', { href: '#/notas?status=done', class: 'link-seta' }, `Ver todas as concluídas (${total})`, icon('next'))));
    }
    if (columns[laneId]) columns[laneId].replaceWith(section); else board.append(section);
    columns[laneId] = section;
    if (cards.size > 2000) for (const [k, c] of cards) if (!c.tr.isConnected) cards.delete(k);
  }

  /** Notas que a Home mostra: Backlog, Em andamento, Bloqueado e concluídas nos últimos dias. */
  const shownCount = () => {
    if (!data) fresh();
    return data.lanes.todo.length + data.lanes.inprogress.length + data.lanes.blocked.length + data.done.length;
  };

  /** Cartões de resumo: nome do status e quantidade, sem anúncio extra. */
  function paintCards() {
    if (!data) fresh();
    for (const l of LANES) {
      const n = columnNotes(l.id).length;
      const p = cardParts[l.id];
      // Nome acessível "Backlog, 3 notas": a vírgula fica só para o leitor de tela.
      p.name.replaceChildren(l.id === 'done' ? `Concluído (${DONE_WINDOW_DAYS} dias)` : l.name, h('span', { class: 'virgula-oculta' }, ','));
      p.qty.textContent = `${n} ${n === 1 ? 'nota' : 'notas'}`;
    }
  }

  function paintSummary() {
    summary.textContent = summaryText(store, filter(), data);
    paintCards();
    paintDue();
  }

  /** Lista "Atrasadas e próximos 7 dias", acima das raias; some quando não há nenhuma. */
  function paintDue() {
    const list = data.dueSoon;
    const n = list.length;
    const count = `${n} ${n === 1 ? 'nota' : 'notas'}`;
    dueQty.textContent = count;
    dueArea.hidden = !n;
    if (!n) { dueArea.replaceChildren(); return; }
    const shownList = list.slice(0, PAGE);
    const ids = () => shownList.map((x) => x.id);
    const rows = shownList.map((x) => noteRow(ctx, x, {
      visibleIds: ids, recent: 'Esta lista fica na ordem do vencimento. Para mudar a posição, use a raia do status',
      neighbours: () => ({ selector: '#vencimentos' }), from: 'home',
    }));
    dueArea.replaceChildren(...[
      h('h2', { id: 'vencimentos', class: 'coluna-titulo', tabindex: '-1' }, icon('calendar'), h('span', {}, DUE_TITLE, h('span', { class: 'contagem' }, `, ${count}`))),
      noteTable({ labelledBy: 'vencimentos', rows }),
      n > shownList.length ? h('p', { class: 'dica' }, `Mostrando as ${shownList.length} primeiras. Use a Ordem "Vencimento mais próximo" nas raias para ver todas.`) : null,
    ].filter(Boolean));
  }

  function renderAll() {
    // Cadernos marcados que foram excluídos saem do filtro.
    const clean = cleanFilter(store, ctx.prefs.filter);
    if (clean !== ctx.prefs.filter) ctx.savePrefs({ filter: clean });
    fresh();
    paintSummary();
    filterNow.textContent = `Mostrando: ${filterLabel(store, filter())}`;
    for (const l of LANES) renderColumn(l.id);
  }

  filterBtn.addEventListener('click', async () => {
    const f = await filterDialog(ctx, filter());
    if (!f) return;
    ctx.savePrefs({ filter: f });
    renderAll();
    if (ctx.paintCount) ctx.paintCount();
    announce(`Mostrando: ${filterLabel(store, f)}. ${summaryText(store, f)}`);
  });

  main.replaceChildren(
    h('div', { class: 'cabecalho-tela' },
      h('h1', { tabindex: '-1' }, 'Home'),
      h('div', { class: 'filtro' }, filterNow, filterBtn, sortControl(ctx, () => { cards.clear(); renderAll(); }))),
    summary,
    summaryCards,
    dueArea,
    board,
  );
  renderAll();

  return {
    title: 'Home',
    count: shownCount,
    update(change) {
      if (change && change.type === 'places-changed') cards.clear(); // locais mudaram de nome
      if (change && change.type === 'external') {
        // Mudanças de outro computador: uma coluna por tarefa, sem travar a tela.
        fresh();
        paintSummary();
        filterNow.textContent = `Mostrando: ${filterLabel(store, filter())}`;
        const lanes = LANES.map((l) => l.id);
        const next = () => { const l = lanes.shift(); if (!l) return; renderColumn(l); if (lanes.length) setTimeout(next, 0); };
        setTimeout(next, 0);
        return;
      }
      if (!change || change.type === 'places-changed' || change.type === 'external' || change.type === 'restored' || change.type === 'loaded') { renderAll(); return; }
      const lanes = new Set(change.lanes && change.lanes.length ? change.lanes : LANES.map((l) => l.id));
      fresh();
      paintSummary();
      if (change.type === 'note-updated') lanes.add('done');
      for (const l of lanes) renderColumn(l);
    },
    focusNote(id) { return focusNoteCard(board, id); },
  };
}
