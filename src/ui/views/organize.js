// Notas Workflow Web - Organizar: pastas e cadernos numa árvore (RF-14); as notas do item
// escolhido ficam numa tabela logo abaixo, uma linha por nota.

import { h, nextId } from '../dom.js';
import { Tree } from '../tree.js';
import { announce } from '../announce.js';
import {
  promptDialog, confirmDialog, folderDialog, handlePlaceReorder,
} from '../dialogs.js';
import { showUndo, noteRow, noteTable, focusNoteCard } from '../actions.js';

const PAGE = 200;

export function renderOrganize(ctx, main) {
  const { store } = ctx;
  const labelId = nextId('rot');
  const notesHeadingId = nextId('rot');
  let shown = PAGE;
  let shownKey = null;

  const notesOfFolder = (id) => {
    const nbs = new Set(store.notebooksIn(id).map((nb) => nb.id));
    return store.notes.filter((n) => n.folderId === id || (n.notebookId && nbs.has(n.notebookId)));
  };
  const notesOfNoFolder = () => {
    const nbs = new Set(store.notebooksIn(null).map((nb) => nb.id));
    return store.notes.filter((n) => n.notebookId && nbs.has(n.notebookId));
  };
  const looseNotes = () => store.notes.filter((n) => !n.notebookId && !n.folderId);
  const count = (n) => `${n} ${n === 1 ? 'nota' : 'notas'}`;

  function notebookNode(nb) {
    const notes = store.notes.filter((n) => n.notebookId === nb.id);
    return {
      id: `nb:${nb.id}`, icon: 'notebook', label: `Caderno ${nb.name}`, description: count(notes.length),
      kind: 'notebook', ref: nb.id, reorder: { kind: 'notebook', id: nb.id },
      title: `Notas do caderno ${nb.name}`, notes: () => store.notes.filter((n) => n.notebookId === nb.id),
    };
  }
  function nodes() {
    const out = [];
    for (const f of store.folders) {
      const nbs = store.notebooksIn(f.id);
      const c = store.folderContents(f.id);
      out.push({
        id: `f:${f.id}`, icon: 'folder', label: `Pasta ${f.name}`,
        description: `${c.notebooks} ${c.notebooks === 1 ? 'caderno' : 'cadernos'}, ${count(c.notes)}`,
        kind: 'folder', ref: f.id, reorder: { kind: 'folder', id: f.id }, hasChildren: nbs.length > 0,
        children: () => store.notebooksIn(f.id).map(notebookNode),
        title: `Notas da pasta ${f.name}`, notes: () => notesOfFolder(f.id),
      });
    }
    const loose = store.notebooksIn(null);
    out.push({
      id: 'nofolder', label: 'Sem pasta', description: `${loose.length} ${loose.length === 1 ? 'caderno' : 'cadernos'}`, hasChildren: loose.length > 0,
      children: () => store.notebooksIn(null).map(notebookNode),
      title: 'Notas dos cadernos sem pasta', notes: notesOfNoFolder,
    });
    out.push({ id: 'loose', label: 'Notas soltas', description: count(looseNotes().length), title: 'Notas soltas', notes: looseNotes });
    return out;
  }

  // ---- tabela das notas do item escolhido na árvore ----
  const notesHeading = h('h2', { id: notesHeadingId, tabindex: '-1' });
  const notesArea = h('div', { class: 'notas-do-local' });
  // CV-06: o caderno escolhido mostra as pessoas vinculadas a ele, com link para cada uma.
  const peopleArea = h('div', { class: 'pessoas-do-caderno' });
  function renderPeopleOf(node) {
    const people = node && node.kind === 'notebook' ? store.peopleOfNotebook(node.ref) : [];
    if (!people.length) { peopleArea.replaceChildren(); return; }
    peopleArea.replaceChildren(h('h3', {}, 'Pessoas vinculadas'),
      h('ul', { class: 'lista-simples' }, ...people.map((p) => h('li', {},
        h('a', { href: `#/pessoas/${encodeURIComponent(p.id)}` }, p.name), p.archivedAt ? ' (arquivada)' : ''))));
  }

  function renderNotes() {
    const node = tree.active;
    const key = node ? node.id : null;
    if (key !== shownKey) { shown = PAGE; shownKey = key; }
    renderPeopleOf(node);
    if (!node || !node.notes) { notesHeading.textContent = 'Notas'; notesArea.replaceChildren(); return; }
    const all = node.notes();
    notesHeading.textContent = `${node.title}: ${count(all.length)}`;
    if (!all.length) { notesArea.replaceChildren(h('p', { class: 'vazio' }, 'Nenhuma nota aqui.')); return; }
    const list = all.slice(0, shown);
    const ids = () => node.notes().slice(0, shown).map((n) => n.id);
    const rows = list.map((n, i) => noteRow(ctx, n, {
      from: 'organizar',
      visibleIds: ids,
      neighbours: () => { const cur = ids(); const k = cur.indexOf(n.id); const nx = cur[k + 1] || cur[k - 1]; return nx ? { noteId: nx } : { selector: `#${notesHeadingId}` }; },
      onKey: (e, cur) => { if (e.key !== 'F2') return false; e.preventDefault(); renameNote(cur); return true; },
      extraItems: (cur) => [{ label: 'Renomear…', action: () => renameNote(cur) }],
    }));
    const parts = [noteTable({ labelledBy: notesHeadingId, rows })];
    if (all.length > list.length) {
      const rest = all.length - list.length;
      parts.push(h('button', {
        type: 'button', class: 'botao texto mostrar-mais',
        onclick: () => { const firstNew = all[shown]; shown += PAGE; renderNotes(); if (firstNew) focusNoteCard(notesArea, firstNew.id); },
      }, `Mostrar mais ${Math.min(PAGE, rest)} notas (${rest} ainda não mostradas)`));
    }
    notesArea.replaceChildren(...parts);
  }

  async function renameNote(note) {
    const v = await promptDialog({ title: 'Renomear nota', label: 'Título', value: note.title, max: 200 });
    if (!v) { focusNoteCard(notesArea, note.id); return; }
    ctx.pendingFocus = { noteId: note.id };
    store.updateNote(note.id, { title: v });
    announce(`Renomeado para ${v}`);
  }

  const tree = new Tree({
    labelledBy: labelId,
    onSelect: () => { syncButtons(); renderNotes(); },
    onActivate: (node) => {
      // Enter abre e fecha o ramo; num item sem ramo, leva o foco à primeira nota da tabela.
      if (tree.hasChildren(node)) { tree.toggle(node); return; }
      const first = notesArea.querySelector('a.cartao-titulo');
      if (first) first.focus();
    },
    onKey: (e, node) => {
      if (handlePlaceReorder(ctx, e, node, tree, rebuild)) return true;
      if (e.key === 'F2') { rename(node); return true; }
      if (e.key === 'Delete') { remove(node); return true; }
      return false;
    },
  });

  function rebuild() {
    tree.setNodes(nodes());
    syncButtons();
    renderNotes();
  }

  const renameBtn = h('button', { type: 'button', class: 'botao secundario', onclick: () => rename(tree.active) }, 'Renomear…');
  const moveBtn = h('button', { type: 'button', class: 'botao secundario', onclick: () => move(tree.active) }, 'Mover para…');
  const deleteBtn = h('button', { type: 'button', class: 'botao perigo', onclick: () => remove(tree.active) }, 'Excluir…');

  function syncButtons() {
    const n = tree.active;
    const editable = n && n.kind;
    renameBtn.disabled = !editable;
    deleteBtn.disabled = !editable;
    moveBtn.disabled = !(n && n.kind === 'notebook');
  }

  function selectedPlace() {
    const n = tree.active;
    if (!n) return {};
    if (n.kind === 'folder') return { folderId: n.ref };
    if (n.kind === 'notebook') return { notebookId: n.ref };
    return {};
  }

  async function rename(node) {
    if (!node) return;
    if (node.kind === 'folder') {
      const v = await promptDialog({ title: 'Renomear pasta', label: 'Nome', value: store.getFolder(node.ref).name });
      if (!v) return;
      store.renameFolder(node.ref, v);
      announce(`Renomeado para ${v}`);
    } else if (node.kind === 'notebook') {
      const v = await promptDialog({ title: 'Renomear caderno', label: 'Nome', value: store.getNotebook(node.ref).name });
      if (!v) return;
      store.renameNotebook(node.ref, v);
      announce(`Renomeado para ${v}`);
    } else return;
    rebuild();
    tree.reveal(node.id);
  }

  async function move(node) {
    if (!node) return;
    if (node.kind === 'notebook') {
      const nb = store.getNotebook(node.ref);
      const r = await folderDialog(store, { title: `Mover o caderno ${nb.name} para`, current: nb.folderId });
      if (!r) return;
      store.moveNotebook(nb.id, r.folderId);
      rebuild();
      tree.reveal(node.id);
      announce(`Agora em: ${r.folderId ? `Pasta ${store.getFolder(r.folderId).name}` : 'Sem pasta'}`);
    }
  }

  async function remove(node) {
    if (!node) return;
    const vis = tree.visible();
    const i = vis.findIndex((n) => n.id === node.id);
    const neighbour = vis[i + 1] || vis[i - 1];
    if (node.kind === 'folder') {
      const f = store.getFolder(node.ref);
      const c = store.folderContents(f.id);
      const ok = await confirmDialog({
        title: 'Excluir pasta', danger: true, confirmLabel: 'Excluir',
        message: `Excluir a pasta ${f.name} e tudo o que está nela: ${c.notebooks} ${c.notebooks === 1 ? 'caderno' : 'cadernos'} e ${c.notes} ${c.notes === 1 ? 'nota' : 'notas'}? Tudo fica 30 dias na Lixeira.`,
      });
      if (!ok) return;
      store.deleteFolder(f.id);
      announce(`Pasta ${f.name} excluída`);
      showUndo(ctx, `Pasta ${f.name} excluída.`);
    } else if (node.kind === 'notebook') {
      const nb = store.getNotebook(node.ref);
      const c = store.notebookContents(nb.id);
      const ok = await confirmDialog({
        title: 'Excluir caderno', danger: true, confirmLabel: 'Excluir',
        message: `Excluir o caderno ${nb.name} e ${c.notes} ${c.notes === 1 ? 'nota' : 'notas'}? Tudo fica 30 dias na Lixeira.`,
      });
      if (!ok) return;
      store.deleteNotebook(nb.id);
      announce(`Caderno ${nb.name} excluído`);
      showUndo(ctx, `Caderno ${nb.name} excluído.`);
    } else return;
    rebuild();
    if (neighbour && tree.byId.has(neighbour.id)) tree.setActive(neighbour.id); else tree.focus();
  }

  main.replaceChildren(
    h('h1', { tabindex: '-1' }, 'Organizar'),
    h('p', { class: 'dica' }, 'Na árvore: Enter abre o ramo ou leva às notas, F2 renomeia, Delete exclui, Ctrl+Shift+Seta para cima ou para baixo muda a ordem. As notas do item escolhido ficam na tabela abaixo da árvore; nela, F2 renomeia a nota e Delete a exclui.'),
    h('div', { class: 'linha-botoes' }, renameBtn, moveBtn, deleteBtn),
    h('h2', { id: labelId }, 'Pastas e cadernos'),
    tree.el,
    notesHeading,
    peopleArea,
    notesArea,
  );
  rebuild();

  return {
    title: 'Organizar',
    // O botão Criar do cabeçalho cria no item escolhido na árvore e mostra o que foi criado.
    createPlace: () => selectedPlace(),
    afterCreate(id) {
      rebuild();
      // Caderno novo dentro de uma pasta fechada: abre a pasta antes de mostrar o caderno.
      if (id.startsWith('nb:')) {
        const nb = store.getNotebook(id.slice(3));
        const parent = tree.byId.get(nb && nb.folderId ? `f:${nb.folderId}` : 'nofolder');
        if (parent) tree.toggle(parent, true);
      }
      tree.reveal(id);
      renderNotes();
    },
    update() {
      const active = tree.activeId;
      tree.setNodes(nodes(), { activeId: active });
      syncButtons();
      renderNotes();
    },
    focusNote(id) {
      if (focusNoteCard(notesArea, id)) return true;
      const note = store.getNote(id);
      if (!note) return false;
      const target = note.notebookId ? `nb:${note.notebookId}` : note.folderId ? `f:${note.folderId}` : 'loose';
      if (note.notebookId) {
        const nb = store.getNotebook(note.notebookId);
        const parent = tree.byId.get(nb && nb.folderId ? `f:${nb.folderId}` : 'nofolder');
        if (parent) tree.toggle(parent, true);
      }
      tree.reveal(target, { focus: false });
      tree.setActive(target, { focus: false });
      const idx = tree.active && tree.active.notes ? tree.active.notes().findIndex((n) => n.id === id) : -1;
      if (idx >= shown) { shown = Math.ceil((idx + 1) / PAGE) * PAGE; renderNotes(); }
      return focusNoteCard(notesArea, id);
    },
  };
}
