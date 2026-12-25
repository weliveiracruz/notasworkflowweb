// Notas Workflow Web - Notas: as pastas e cadernos numa árvore (o antigo Organizar) e, logo
// abaixo, as notas por status, em raias que abrem e fecham (cada raia é uma tabela com uma
// linha por nota). Enter num item da árvore mostra as notas dele nas raias; na árvore, F2
// renomeia, Delete exclui e Ctrl+Shift+Seta muda a ordem.

import { OTHER_AREAS } from '../../core/model.js';
import { h, icon, nextId } from '../dom.js';
import { LANES, byLane, sortNotes } from '../../core/model.js';
import { Tree } from '../tree.js';
import { noteRow, noteTable, focusNoteCard, showUndo, sortControl, fixedOrderMessage } from '../actions.js';
import {
  filterLabel, filterKey, cleanFilter, promptDialog, confirmDialog, folderDialog, handlePlaceReorder,
} from '../dialogs.js';
import { announce } from '../announce.js';

const PAGE = 200;
const LANE_ICON = { todo: 'backlog', inprogress: 'inprogress', blocked: 'blocked', done: 'done' };
const count = (n) => `${n} ${n === 1 ? 'nota' : 'notas'}`;

export function renderNotes(ctx, main, params) {
  const { store } = ctx;
  const shown = Object.fromEntries(LANES.map((l) => [l.id, PAGE]));
  if (params.get('status')) ctx.savePrefs({ openLanes: { ...ctx.prefs.openLanes, [params.get('status')]: true } });
  const filter = () => ctx.prefs.filter;
  const label = h('p', { class: 'resumo', id: 'notas-rotulo', 'aria-live': 'off' });
  const wrap = h('div', { class: 'raias' });
  const sections = {};
  const treeHeadingId = nextId('rot');

  // ---- árvore de pastas e cadernos ---------------------------------------------------------

  const isCurrent = (f) => filterKey(filter()) === filterKey(f);
  const desc = (f, text) => (isCurrent(f) ? `${text}, mostrando` : text);

  function notebookNode(nb) {
    const f = { kind: 'notebook', id: nb.id };
    return {
      id: `nb:${nb.id}`, icon: 'notebook', label: `Caderno ${nb.name}`, filter: f, current: isCurrent(f),
      description: desc(f, count(store.notes.filter((n) => n.notebookId === nb.id).length)),
      kind: 'notebook', ref: nb.id, reorder: { kind: 'notebook', id: nb.id },
    };
  }

  function nodes() {
    const special = [
      ['all', 'Todas as notas', { kind: 'all', id: null }],
      ['loose', 'Notas soltas', { kind: 'loose', id: null }],
      ['recent', 'Notas recentes', { kind: 'recent', id: null }],
      ['pinned', 'Notas fixadas', { kind: 'pinned', id: null }],
    ].map(([id, text, f]) => ({ id, label: text, filter: f, current: isCurrent(f), description: desc(f, count(store.filtered(f).length)) }));
    const out = [...special];
    for (const folder of store.folders) {
      const f = { kind: 'folder', id: folder.id };
      const c = store.folderContents(folder.id);
      const nbs = store.notebooksIn(folder.id);
      out.push({
        id: `f:${folder.id}`, icon: 'folder', label: `Pasta ${folder.name}`, filter: f, current: isCurrent(f),
        description: desc(f, `${c.notebooks} ${c.notebooks === 1 ? 'caderno' : 'cadernos'}, ${count(c.notes)}`),
        kind: 'folder', ref: folder.id, reorder: { kind: 'folder', id: folder.id },
        hasChildren: nbs.length > 0, children: () => store.notebooksIn(folder.id).map(notebookNode),
      });
    }
    for (const nb of store.notebooksIn(null)) out.push(notebookNode(nb));
    return out;
  }

  const tree = new Tree({
    labelledBy: treeHeadingId,
    onSelect: () => syncButtons(),
    // O que fica aberto na árvore é lembrado entre as visitas.
    onToggle: () => ctx.savePrefs({ notesTreeOpen: [...tree.expanded] }),
    onActivate: (node) => show(node),
    onKey: (e, node) => {
      if (handlePlaceReorder(ctx, e, node, tree, rebuild)) return true;
      if (e.key === 'F2') { rename(node); return true; }
      if (e.key === 'Delete') { remove(node); return true; }
      return false;
    },
  });
  for (const id of ctx.prefs.notesTreeOpen || []) tree.expanded.add(id);

  /** Enter (ou clique) num item: as raias passam a mostrar as notas dele. */
  function show(node) {
    if (!node || !node.filter) return;
    ctx.savePrefs({ filter: node.filter });
    const active = tree.activeId;
    tree.setNodes(nodes(), { activeId: active });
    tree.setActive(active, { select: false });
    renderAll();
    announce(`Mostrando: ${filterLabel(store, node.filter)}, ${count(store.filtered(node.filter).length)}`);
  }

  function rebuild() {
    const active = tree.byId.has(tree.activeId) ? tree.activeId : filterKey(filter());
    tree.setNodes(nodes(), { activeId: active });
    syncButtons();
  }

  const renameBtn = h('button', { type: 'button', class: 'botao secundario', onclick: () => rename(tree.active) }, 'Renomear…');
  const moveBtn = h('button', { type: 'button', class: 'botao secundario', onclick: () => move(tree.active) }, 'Mover para…');
  const deleteBtn = h('button', { type: 'button', class: 'botao perigo', onclick: () => remove(tree.active) }, 'Excluir…');

  function syncButtons() {
    const n = tree.active;
    const editable = Boolean(n && n.kind);
    renameBtn.disabled = !editable;
    deleteBtn.disabled = !editable;
    moveBtn.disabled = !(n && n.kind === 'notebook');
  }

  async function rename(node) {
    if (!node || !node.kind) return;
    const isFolder = node.kind === 'folder';
    const cur = isFolder ? store.getFolder(node.ref) : store.getNotebook(node.ref);
    const v = await promptDialog({ title: isFolder ? 'Renomear pasta' : 'Renomear caderno', label: 'Nome', value: cur.name });
    if (!v) { tree.focus(); return; }
    if (isFolder) store.renameFolder(node.ref, v); else store.renameNotebook(node.ref, v);
    announce(`Renomeado para ${v}`);
    rebuild();
    tree.reveal(node.id);
    renderAll();
  }

  async function move(node) {
    if (!node || node.kind !== 'notebook') return;
    const nb = store.getNotebook(node.ref);
    const r = await folderDialog(store, { title: `Mover o caderno ${nb.name} para`, current: nb.folderId });
    if (!r) { tree.focus(); return; }
    store.moveNotebook(nb.id, r.folderId);
    rebuild();
    tree.reveal(node.id);
    renderAll();
    announce(`Agora em: ${r.folderId ? `Pasta ${store.getFolder(r.folderId).name}` : 'Sem pasta'}`);
  }

  async function remove(node) {
    if (!node || !node.kind) return;
    const vis = tree.visible();
    const i = vis.findIndex((n) => n.id === node.id);
    const neighbour = vis[i + 1] || vis[i - 1];
    if (node.kind === 'folder') {
      const f = store.getFolder(node.ref);
      const c = store.folderContents(f.id);
      const ok = await confirmDialog({
        title: 'Excluir pasta', danger: true, confirmLabel: 'Excluir',
        message: `Excluir a pasta ${f.name} e tudo o que está nela: ${c.notebooks} ${c.notebooks === 1 ? 'caderno' : 'cadernos'} e ${count(c.notes)}? Tudo fica 30 dias na Lixeira.`,
      });
      if (!ok) { tree.focus(); return; }
      store.deleteFolder(f.id);
      announce(`Pasta ${f.name} excluída`);
      showUndo(ctx, `Pasta ${f.name} excluída.`);
    } else {
      const nb = store.getNotebook(node.ref);
      const c = store.notebookContents(nb.id);
      const ok = await confirmDialog({
        title: 'Excluir caderno', danger: true, confirmLabel: 'Excluir',
        message: `Excluir o caderno ${nb.name} e ${count(c.notes)}? Tudo fica 30 dias na Lixeira.`,
      });
      if (!ok) { tree.focus(); return; }
      store.deleteNotebook(nb.id);
      announce(`Caderno ${nb.name} excluído`);
      showUndo(ctx, `Caderno ${nb.name} excluído.`);
    }
    // O que estava sendo mostrado sumiu: volta para Todas as notas.
    if (filterKey(filter()) === node.id) ctx.savePrefs({ filter: { kind: 'all', id: null } });
    rebuild();
    if (neighbour && tree.byId.has(neighbour.id)) tree.setActive(neighbour.id); else tree.focus();
    renderAll();
  }

  // ---- pessoas vinculadas ao caderno mostrado ------------------------------------------------

  const peopleArea = h('div', { class: 'pessoas-do-caderno' });
  function renderPeople() {
    const f = filter();
    const people = f && f.kind === 'notebook' && store.peopleOfNotebook ? store.peopleOfNotebook(f.id) : [];
    if (!people.length) { peopleArea.replaceChildren(); return; }
    peopleArea.replaceChildren(h('h2', {}, 'Pessoas vinculadas'),
      h('ul', { class: 'lista-simples' }, ...people.map((p) => h('li', {},
        h('a', { href: `#/pessoas/${encodeURIComponent(p.id)}` }, p.name), p.archivedAt ? ' (arquivada)' : ''))));
  }

  // ---- raias de status ---------------------------------------------------------------------

  function laneNotes(laneId) {
    return sortNotes(byLane(store.filtered(filter()))[laneId], ctx.prefs.noteSort || 'manual');
  }

  async function renameNote(note) {
    const v = await promptDialog({ title: 'Renomear nota', label: 'Título', value: note.title, max: 200 });
    if (!v) { focusNoteCard(wrap, note.id); return; }
    ctx.pendingFocus = { noteId: note.id };
    store.updateNote(note.id, { title: v });
    announce(`Renomeado para ${v}`);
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
    }, icon(LANE_ICON[laneId]), h('span', { class: 'raia-nome' }, `${lane.name}, ${count(all.length)}`), h('span', { class: 'seta', 'aria-hidden': 'true' }, icon(open ? 'up' : 'down')));
    const section = h('section', { class: `raia raia-${laneId}`, 'aria-labelledby': btnId }, h('h2', { class: 'raia-titulo' }, toggle));
    const body = h('div', { id: listId, hidden: !open });
    if (open) {
      if (!all.length) body.append(h('p', { class: 'vazio' }, `Nenhuma nota em ${lane.name}`));
      const rows = all.slice(0, shown[laneId]).map((n, i) => noteRow(ctx, n, {
        visibleIds: ids,
        recent: filter().kind === 'recent' || (filter().kind === 'pinned' && 'As notas fixadas ficam na ordem da seção Fixadas da Home. Mude a posição por lá') || fixedOrderMessage(ctx),
        neighbours: () => { const cur = ids(); const nx = cur[i + 1] || cur[i - 1]; return nx ? { noteId: nx } : { selector: `#${btnId}` }; },
        from: 'notas',
        // F2 renomeia a nota, como fazia a tabela do antigo Organizar.
        onKey: (e, cur) => { if (e.key !== 'F2') return false; e.preventDefault(); renameNote(cur); return true; },
        extraItems: (cur) => [{ label: 'Renomear…', action: () => renameNote(cur) }],
      }));
      if (all.length) body.append(noteTable({ label: `${lane.name}: ${count(all.length)}`, rows }));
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

  function paintLabel() {
    label.textContent = `Mostrando: ${filterLabel(store, filter())} (${count(store.filtered(filter()).length)})`;
  }

  function renderAll() {
    paintLabel();
    renderPeople();
    for (const l of LANES) renderLane(l.id);
  }

  const modelsLink = h('a', { href: '#/notas/modelos' });
  const paintModels = () => { modelsLink.textContent = `Modelos de nota (${store.templates.length})`; };
  paintModels();

  main.replaceChildren(
    h('h1', { tabindex: '-1' }, 'Notas'),
    h('p', {}, modelsLink),
    h('section', { class: 'pastas-e-cadernos', 'aria-labelledby': treeHeadingId },
      h('h2', { id: treeHeadingId }, 'Pastas e cadernos'),
      h('p', { class: 'dica' }, 'Enter mostra as notas do item nas raias abaixo. Seta para a direita abre a pasta. F2 renomeia, Delete exclui, Ctrl+Shift+Seta para cima ou para baixo muda a ordem.'),
      tree.el,
      h('div', { class: 'linha-botoes' }, renameBtn, moveBtn, deleteBtn)),
    h('div', { class: 'linha-raias' }, label, sortControl(ctx, () => renderAll())),
    peopleArea,
    wrap,
  );
  rebuild();
  tree.reveal(filterKey(filter()), { focus: false });
  renderAll();

  const focusTree = params.get('foco') === 'pastas';

  return {
    title: 'Notas',
    // Alt+Shift+O (e o endereço antigo #/organizar): o foco vai direto para a árvore.
    initialFocus: focusTree ? tree.items.get(tree.activeId) || null : null,
    focusTree() { tree.focus(); },
    // O botão Criar do cabeçalho cria no item da árvore (ou no que está sendo mostrado).
    createPlace: () => {
      const n = tree.active;
      if (n && n.kind === 'folder') return { folderId: n.ref };
      if (n && n.kind === 'notebook') return { notebookId: n.ref };
      const f = filter();
      if (f.kind === 'notebook') return { notebookId: f.id };
      if (f.kind === 'folder') return { folderId: f.id };
      return {};
    },
    afterCreate(id) {
      rebuild();
      if (id.startsWith('nb:')) {
        const nb = store.getNotebook(id.slice(3));
        if (nb && nb.folderId) { const parent = tree.byId.get(`f:${nb.folderId}`); if (parent) tree.toggle(parent, true); }
      }
      tree.reveal(id);
      renderAll();
    },
    update(change) {
      paintModels();
      if (change && OTHER_AREAS.has(change.type)) return;
      if (!change || !change.lanes || change.type === 'places-changed' || change.type === 'external' || change.type === 'loaded') {
        // Pasta ou caderno mostrado que sumiu (excluído em outro computador): volta para Todas.
        const f = filter();
        if ((f.kind === 'folder' && !store.getFolder(f.id)) || (f.kind === 'notebook' && !store.getNotebook(f.id))) ctx.savePrefs({ filter: { kind: 'all', id: null } });
        const clean = cleanFilter(store, filter());
        if (clean !== filter()) ctx.savePrefs({ filter: clean });
        const hadFocus = tree.el.contains(document.activeElement);
        rebuild();
        if (hadFocus) tree.focus();
        renderAll();
        return;
      }
      paintLabel();
      // Contagens da árvore mudam quando notas mudam de lugar; o foco fica onde estava.
      const hadFocus = tree.el.contains(document.activeElement);
      rebuild();
      if (hadFocus) tree.focus();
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

/** Usado pelo atalho Alt+Shift+O: leva à árvore de pastas e cadernos da tela Notas. */
export function focusNotesTree(ctx) {
  if (ctx.view && ctx.view.focusTree && ctx.route && ctx.route.name === 'notas') { ctx.view.focusTree(); return true; }
  return false;
}
