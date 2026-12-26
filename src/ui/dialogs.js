// Notas Workflow Web - janelas modais (elemento <dialog> nativo) e menus de ações.
// Toda janela devolve o foco ao elemento que a abriu, na mesma posição do cursor.

import { h, nextId, icon, releaseFields, wrapTab } from './dom.js';
import { Tree } from './tree.js';
import { LANES, MAX_TITLE, MAX_NAME, cleanDue, PRIORITIES, NO_PRIORITY, NO_PRIORITY_NAME, prioName } from '../core/model.js';
import { sortTemplates } from '../core/templates.js';
import { announce, announceError } from './announce.js';

let openCount = 0;
let confirmOpen = 0;

export function isModalOpen() {
  return openCount > 0;
}

export function isConfirmOpen() {
  return confirmOpen > 0;
}

function rememberFocus() {
  const el = document.activeElement;
  const sel = el && 'selectionStart' in el ? { start: el.selectionStart, end: el.selectionEnd } : null;
  return () => {
    if (el && el.isConnected) {
      el.focus({ preventScroll: true });
      if (sel && typeof el.setSelectionRange === 'function') {
        try { el.setSelectionRange(sel.start, sel.end); } catch { /* campo sem seleção */ }
      }
    }
  };
}

/** Abre uma janela. build(close) devolve {body, initialFocus}. Resolve com o valor de close(v). */
export function modal({ title, build, className = '', isConfirm = false, onCancel = null }) {
  return new Promise((resolve) => {
    const restore = rememberFocus();
    const titleId = nextId('dlg-titulo');
    const dlg = h('dialog', { class: `janela ${className}`, 'aria-labelledby': titleId });
    let done = false;
    const close = (value) => {
      if (done) return;
      done = true;
      openCount -= 1;
      if (isConfirm) confirmOpen -= 1;
      dlg.close();
      releaseFields(dlg);
      dlg.remove();
      restore();
      resolve(value);
    };
    // onCancel (Esc) pode fazer outra coisa que fechar sem valor; a anotação salva e fecha.
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (onCancel) onCancel(); else close(undefined); });
    dlg.addEventListener('keydown', (e) => wrapTab(e, dlg));
    const { body, initialFocus } = build(close);
    dlg.append(h('h2', { id: titleId, class: 'janela-titulo' }, title), body);
    document.body.append(dlg);
    openCount += 1;
    if (isConfirm) confirmOpen += 1;
    dlg.showModal();
    const first = typeof initialFocus === 'function' ? initialFocus() : initialFocus;
    if (first) first.focus();
  });
}

function buttons(...list) {
  return h('div', { class: 'janela-botoes' }, ...list);
}

/** Pergunta Sim/Não com Não como padrão (RS-09). */
export function confirmDialog({ title, message, confirmLabel = 'Sim', cancelLabel = 'Não', danger = false }) {
  return modal({
    title,
    isConfirm: true,
    build(close) {
      const no = h('button', { type: 'button', class: 'botao secundario', onclick: () => close(false) }, cancelLabel);
      const yes = h('button', { type: 'button', class: `botao ${danger ? 'perigo' : 'primario'}`, onclick: () => close(true) }, confirmLabel);
      const msgId = nextId('msg');
      const body = h('div', {}, h('p', { id: msgId }, message), buttons(no, yes));
      setTimeout(() => body.closest('dialog') && body.closest('dialog').setAttribute('aria-describedby', msgId));
      return { body, initialFocus: no };
    },
  });
}

/** Pede um texto (nome de pasta, caderno, título). Resolve com o texto ou undefined. */
export function promptDialog({ title, label, value = '', okLabel = 'OK', max = MAX_NAME, spellcheck = true }) {
  return modal({
    title,
    build(close) {
      const id = nextId('campo');
      const errId = nextId('erro');
      const input = h('input', { id, type: 'text', value, maxlength: max, spellcheck: spellcheck ? 'true' : 'false', lang: 'pt-BR', autocomplete: 'off', 'aria-describedby': errId, required: true });
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const form = h('form', {
        method: 'dialog',
        onsubmit: (e) => {
          e.preventDefault();
          const v = input.value.trim();
          if (!v) {
            err.hidden = false;
            err.replaceChildren(icon('warn'), ' O nome não pode ficar vazio.');
            input.setAttribute('aria-invalid', 'true');
            input.focus();
            announceError('O nome não pode ficar vazio.');
            return;
          }
          close(v);
        },
      },
      h('label', { for: id }, label), input, err,
      buttons(
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        h('button', { type: 'submit', class: 'botao primario' }, okLabel),
      ));
      return { body: form, initialFocus: () => { input.select(); return input; } };
    },
  });
}

// ---- árvores de lugares ---------------------------------------------------------------

/** Nós da árvore Local: Nota solta, pastas (com seus cadernos) e cadernos sem pasta. */
export function placeNodes(store, { includeLoose = true, foldersOnly = false } = {}) {
  const nodes = [];
  if (includeLoose) nodes.push({ id: 'loose', label: foldersOnly ? 'Sem pasta' : 'Nota solta (sem caderno nem pasta)', place: { notebookId: null, folderId: null } });
  for (const f of store.folders) {
    const nbs = store.notebooksIn(f.id);
    const node = {
      id: `f:${f.id}`,
      icon: 'folder',
      label: `Pasta ${f.name}`,
      description: `${nbs.length} ${nbs.length === 1 ? 'caderno' : 'cadernos'}`,
      place: { notebookId: null, folderId: f.id },
    };
    if (!foldersOnly) node.children = nbs.map((nb) => ({ id: `nb:${nb.id}`, icon: 'notebook', label: `Caderno ${nb.name}`, place: { notebookId: nb.id, folderId: null } }));
    nodes.push(node);
  }
  if (!foldersOnly) {
    for (const nb of store.notebooksIn(null)) nodes.push({ id: `nb:${nb.id}`, icon: 'notebook', label: `Caderno ${nb.name}`, place: { notebookId: nb.id, folderId: null } });
  }
  return nodes;
}

export function placeKey(place) {
  if (!place) return 'loose';
  if (place.notebookId) return `nb:${place.notebookId}`;
  if (place.folderId) return `f:${place.folderId}`;
  return 'loose';
}

/** Árvore Local (Nova nota, nota, Mover para). */
export function locationTree(store, { labelledBy, current, onActivate, onSelect }) {
  const tree = new Tree({ labelledBy, onActivate, onSelect, className: 'arvore-local' });
  tree.setNodes(placeNodes(store), { activeId: placeKey(current) });
  tree.reveal(placeKey(current), { focus: false });
  tree.refresh = (place) => {
    tree.setNodes(placeNodes(store), { activeId: placeKey(place) });
    tree.reveal(placeKey(place), { focus: false });
  };
  return tree;
}

/** "Mover … para": resolve com o lugar escolhido ou undefined. */
export function placeDialog(store, { title, current }) {
  return modal({
    title,
    build(close) {
      const labelId = nextId('rot');
      let chosen = current;
      const tree = locationTree(store, {
        labelledBy: labelId,
        current,
        onSelect: (n) => { chosen = n.place; },
        onActivate: (n) => close(n.place),
      });
      const body = h('div', {},
        h('p', { id: labelId, class: 'rotulo' }, 'Local'),
        tree.el,
        buttons(
          h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
          h('button', { type: 'button', class: 'botao primario', onclick: () => close(chosen) }, 'OK'),
        ));
      return { body, initialFocus: () => { tree.focus(); return null; } };
    },
  });
}

/** Mover caderno: Sem pasta ou uma pasta. */
export function folderDialog(store, { title, current }) {
  return modal({
    title,
    build(close) {
      const labelId = nextId('rot');
      let chosen = current || null;
      const tree = new Tree({
        labelledBy: labelId,
        onSelect: (n) => { chosen = n.place.folderId; },
        onActivate: (n) => close({ folderId: n.place.folderId }),
      });
      tree.setNodes(placeNodes(store, { foldersOnly: true }), { activeId: current ? `f:${current}` : 'loose' });
      const body = h('div', {},
        h('p', { id: labelId, class: 'rotulo' }, 'Pasta'),
        tree.el,
        buttons(
          h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
          h('button', { type: 'button', class: 'botao primario', onclick: () => close({ folderId: chosen }) }, 'OK'),
        ));
      return { body, initialFocus: () => { tree.focus(); return null; } };
    },
  });
}

// ---- Novo caderno e Nova nota ---------------------------------------------------------

export async function newFolderFlow(ctx) {
  const name = await promptDialog({ title: 'Nova pasta', label: 'Nome da pasta' });
  if (!name) return null;
  const f = ctx.store.createFolder(name);
  announce(`Pasta ${f.name} criada`);
  return f;
}

export function newNotebookDialog(ctx, { folderId = null } = {}) {
  const { store } = ctx;
  return modal({
    title: 'Novo caderno',
    build(close) {
      const nameId = nextId('campo');
      const folderSel = nextId('campo');
      const errId = nextId('erro');
      const name = h('input', { id: nameId, type: 'text', maxlength: MAX_NAME, spellcheck: 'true', lang: 'pt-BR', autocomplete: 'off', required: true, 'aria-describedby': errId });
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const select = h('select', { id: folderSel });
      const fill = (selected) => {
        select.replaceChildren(h('option', { value: '' }, 'Nenhuma pasta'), ...store.folders.map((f) => h('option', { value: f.id, selected: f.id === selected }, f.name)));
        select.value = selected || '';
      };
      fill(folderId);
      const create = h('button', { type: 'submit', class: 'botao primario' }, 'Criar');
      const form = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          const v = name.value.trim();
          if (!v) {
            err.hidden = false;
            err.replaceChildren(icon('warn'), ' O nome não pode ficar vazio.');
            name.setAttribute('aria-invalid', 'true');
            name.focus();
            announceError('O nome não pode ficar vazio.');
            return;
          }
          const nb = store.createNotebook(v, select.value || null);
          announce(`Caderno ${nb.name} criado`);
          close(nb);
        },
      },
      h('div', { class: 'campo' }, h('label', { for: nameId }, 'Nome'), name, err),
      h('div', { class: 'campo' }, h('label', { for: folderSel }, 'Pasta'), select),
      h('button', {
        type: 'button',
        class: 'botao secundario',
        onclick: async () => {
          const f = await newFolderFlow(ctx);
          if (f) { fill(f.id); select.focus(); }
        },
      }, 'Nova pasta…'),
      buttons(h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'), create));
      return { body: form, initialFocus: name };
    },
  });
}

/** Nova nota: Título, Usar modelo, Local, Novo caderno…, Nova pasta…, Status. Resolve com a nota criada. */
export function newNoteDialog(ctx, { title = '', laneId, place, useTemplate = true } = {}) {
  const { store, prefs } = ctx;
  const startPlace = place || prefs.lastPlace || { notebookId: null, folderId: null };
  const startLane = laneId || prefs.lastLane || 'todo';
  return modal({
    title: 'Nova nota',
    className: 'janela-larga',
    build(close) {
      const titleId = nextId('campo');
      const errId = nextId('erro');
      const placeLabel = nextId('rot');
      const laneSelId = nextId('campo');
      let chosen = store.validPlace(startPlace);
      const input = h('input', {
        id: titleId, type: 'text', value: title, maxlength: MAX_TITLE, required: true, autocomplete: 'off',
        spellcheck: prefs.spellcheck ? 'true' : 'false', lang: prefs.spellLang, 'aria-describedby': errId,
      });
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const lane = h('select', { id: laneSelId }, ...LANES.map((l) => h('option', { value: l.id, selected: l.id === startLane }, l.name)));
      // Usar modelo: a nota já nasce com o conteúdo e as tarefas do modelo. Com o título vazio (ou
      // preenchido por outro modelo), ele recebe o nome do modelo; o que foi digitado fica.
      const models = useTemplate ? sortTemplates(store.templates) : [];
      const modelId = nextId('campo');
      const modelHint = nextId('dica');
      let filled = null;
      const modelSelect = models.length ? h('select', { id: modelId, 'aria-describedby': modelHint },
        h('option', { value: '' }, 'Nenhum (nota em branco)'),
        ...models.map((t) => h('option', { value: t.id }, t.title))) : null;
      if (modelSelect) modelSelect.addEventListener('change', () => {
        const t = store.getTemplate(modelSelect.value);
        if (input.value.trim() && input.value !== filled) return;
        filled = t ? t.title : '';
        input.value = filled;
        if (t) announce(`Título preenchido: ${t.title}`);
      });
      const submit = () => {
        const v = input.value.trim();
        if (!v) {
          err.hidden = false;
          err.replaceChildren(icon('warn'), ' Digite um título para a nota.');
          input.setAttribute('aria-invalid', 'true');
          input.focus();
          announceError('Digite um título para a nota.');
          return;
        }
        const model = modelSelect && modelSelect.value ? store.getTemplate(modelSelect.value) : null;
        const note = store.createNote({ title: v, laneId: lane.value, ...chosen, ...(model ? { content: model.content, tasks: model.tasks } : {}) });
        ctx.savePrefs({ lastLane: lane.value, lastPlace: chosen });
        close(note);
      };
      const tree = locationTree(store, {
        labelledBy: placeLabel,
        current: chosen,
        onSelect: (n) => { chosen = n.place; },
        onActivate: (n) => { chosen = n.place; submit(); },
      });
      const form = h('form', { onsubmit: (e) => { e.preventDefault(); submit(); } },
        h('div', { class: 'campo' }, h('label', { for: titleId }, 'Título'), input, err),
        modelSelect ? h('div', { class: 'campo' }, h('label', { for: modelId }, 'Usar modelo'), modelSelect,
          h('p', { id: modelHint, class: 'dica' }, 'A nota já nasce com o texto e as tarefas do modelo.')) : null,
        h('div', { class: 'campo' }, h('p', { id: placeLabel, class: 'rotulo' }, 'Local'), tree.el),
        h('div', { class: 'linha-botoes' },
          h('button', {
            type: 'button',
            class: 'botao secundario',
            onclick: async () => {
              const folderId = chosen.folderId || (chosen.notebookId && store.getNotebook(chosen.notebookId) ? store.getNotebook(chosen.notebookId).folderId : null);
              const nb = await newNotebookDialog(ctx, { folderId });
              if (nb) { chosen = { notebookId: nb.id, folderId: null }; tree.refresh(chosen); tree.focus(); }
            },
          }, 'Novo caderno…'),
          h('button', {
            type: 'button',
            class: 'botao secundario',
            onclick: async () => {
              const f = await newFolderFlow(ctx);
              if (f) { chosen = { notebookId: null, folderId: f.id }; tree.refresh(chosen); tree.focus(); }
            },
          }, 'Nova pasta…')),
        h('div', { class: 'campo' }, h('label', { for: laneSelId }, 'Status'), lane),
        buttons(
          h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
          h('button', { type: 'submit', class: 'botao primario' }, 'Criar'),
        ));
      return { body: form, initialFocus: input };
    },
  });
}

// ---- filtro Mostrar -------------------------------------------------------------------

export function filterNodes(store) {
  const nodes = [
    { id: 'all', label: 'Todas as notas', filter: { kind: 'all', id: null } },
    { id: 'loose', label: 'Notas soltas', filter: { kind: 'loose', id: null } },
    { id: 'recent', label: 'Notas recentes', filter: { kind: 'recent', id: null } },
    { id: 'pinned', label: 'Notas fixadas', filter: { kind: 'pinned', id: null } },
  ];
  for (const f of store.folders) {
    nodes.push({
      id: `f:${f.id}`,
      icon: 'folder',
      label: `Pasta: ${f.name}`,
      filter: { kind: 'folder', id: f.id },
      reorder: { kind: 'folder', id: f.id },
      children: store.notebooksIn(f.id).map((nb) => ({ id: `nb:${nb.id}`, icon: 'notebook', label: `Caderno: ${nb.name}`, filter: { kind: 'notebook', id: nb.id }, reorder: { kind: 'notebook', id: nb.id } })),
    });
  }
  for (const nb of store.notebooksIn(null)) nodes.push({ id: `nb:${nb.id}`, icon: 'notebook', label: `Caderno: ${nb.name}`, filter: { kind: 'notebook', id: nb.id }, reorder: { kind: 'notebook', id: nb.id } });
  return nodes;
}

export function filterKey(filter) {
  if (!filter || filter.kind === 'all') return 'all';
  if (filter.kind === 'folder') return `f:${filter.id}`;
  if (filter.kind === 'notebook') return `nb:${filter.id}`;
  if (filter.kind === 'notebooks') return `nbs:${(filter.ids || []).join(',')}`;
  return filter.kind;
}

/** Junta nomes em português: "A", "A e B", "A, B e C". */
function joinNames(names) {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

/** Filtro com vários cadernos: só os que ainda existem; nenhum vira Todas as notas, um vira Caderno. */
export function cleanFilter(store, filter) {
  if (!filter || filter.kind !== 'notebooks') return filter;
  const more = filter.prio ? { prio: filter.prio } : {};
  const ids = (filter.ids || []).filter((id) => store.getNotebook(id));
  if (!ids.length) return { kind: 'all', id: null, ...more };
  if (ids.length === 1) return { kind: 'notebook', id: ids[0], ...more };
  return ids.length === filter.ids.length ? filter : { kind: 'notebooks', id: null, ids, ...more };
}

export function filterLabel(store, filter) {
  const place = placeFilterLabel(store, filter);
  if (!filter || !filter.prio) return place;
  return `${place}, ${filter.prio === NO_PRIORITY ? 'sem prioridade' : `prioridade ${prioName(filter.prio)}`}`;
}
function placeFilterLabel(store, filter) {
  if (!filter || filter.kind === 'all') return 'Todas as notas';
  if (filter.kind === 'loose') return 'Notas soltas';
  if (filter.kind === 'recent') return 'Notas recentes';
  if (filter.kind === 'pinned') return 'Notas fixadas';
  if (filter.kind === 'folder') { const f = store.getFolder(filter.id); return f ? `Pasta: ${f.name}` : 'Todas as notas'; }
  if (filter.kind === 'notebook') { const nb = store.getNotebook(filter.id); return nb ? `Caderno: ${nb.name}` : 'Todas as notas'; }
  if (filter.kind === 'notebooks') {
    const names = (filter.ids || []).map((id) => store.getNotebook(id)).filter(Boolean).map((nb) => nb.name);
    if (!names.length) return 'Todas as notas';
    if (names.length === 1) return `Caderno: ${names[0]}`;
    if (names.length <= 4) return `Cadernos: ${joinNames(names)}`;
    return `${names.length} cadernos: ${names.slice(0, 3).join(', ')} e mais ${names.length - 3}`;
  }
  return 'Todas as notas';
}

/** Ctrl+Shift+Setas numa árvore de lugares (RF-10). Devolve true se tratou a tecla. */
export function handlePlaceReorder(ctx, e, node, tree, rebuild) {
  const mod = e.ctrlKey || e.metaKey;
  if (!(mod && e.shiftKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))) return false;
  if (!node.reorder) { announce('Aqui só pastas e cadernos mudam de ordem'); return true; }
  const r = ctx.store.reorderPlace(node.reorder.kind, node.reorder.id, e.key === 'ArrowUp' ? -1 : 1);
  if (r.edge) { announce(r.edge === 'top' ? 'Já está no topo da lista' : 'Já está no fim da lista'); return true; }
  rebuild();
  tree.reveal(node.id);
  announce(`Posição ${r.position} de ${r.total}`);
  return true;
}

export function filterDialog(ctx, current) {
  const { store } = ctx;
  return modal({
    title: 'Mostrar',
    className: 'janela-larga',
    build(close) {
      const labelId = nextId('rot');
      const prioId = nextId('campo');
      const prio = h('select', { id: prioId }, h('option', { value: '' }, 'Todas'), ...[...PRIORITIES].reverse().map((p) => h('option', { value: p.id }, p.name)), h('option', { value: NO_PRIORITY }, NO_PRIORITY_NAME));
      prio.value = (current && current.prio) || '';
      const done = (f) => close(f && prio.value ? { ...f, prio: prio.value } : f);
      // Vários cadernos de uma vez: caixas agrupadas por pasta (deixe de fora os que não importam agora).
      const marked = new Set(current && current.kind === 'notebooks' ? current.ids : current && current.kind === 'notebook' ? [current.id] : []);
      const severalId = nextId('rot');
      const errorId = nextId('erro');
      const error = h('p', { id: errorId, class: 'erro-campo', hidden: true });
      const countText = () => `Mostrar os cadernos marcados (${marked.size})`;
      const showMarked = h('button', { type: 'button', class: 'botao secundario' }, countText());
      const boxes = [];
      const groups = [
        ...store.folders.map((f) => [`Pasta ${f.name}`, store.notebooksIn(f.id)]),
        ['Cadernos sem pasta', store.notebooksIn(null)],
      ].filter(([, list]) => list.length);
      const sync = () => {
        showMarked.textContent = countText();
        if (marked.size) { error.hidden = true; for (const b of boxes) b.removeAttribute('aria-invalid'); }
      };
      const groupEls = groups.map(([legend, list]) => h('fieldset', { class: 'grupo-cadernos' },
        h('legend', {}, legend),
        ...list.map((nb) => {
          const id = nextId('caderno');
          const box = h('input', { type: 'checkbox', id, checked: marked.has(nb.id), dataset: { notebookId: nb.id } });
          box.addEventListener('change', () => { if (box.checked) marked.add(nb.id); else marked.delete(nb.id); sync(); });
          boxes.push(box);
          return h('div', { class: 'caixa' }, box, h('label', { for: id }, nb.name));
        })));
      const setAll = (on) => {
        for (const b of boxes) { b.checked = on; if (on) marked.add(b.dataset.notebookId); else marked.delete(b.dataset.notebookId); }
        sync();
        announce(on ? `${boxes.length} ${boxes.length === 1 ? 'caderno marcado' : 'cadernos marcados'}` : 'Nenhum caderno marcado');
      };
      showMarked.addEventListener('click', () => {
        // Na ordem dos cadernos na ferramenta, não na ordem em que foram marcados.
        const ids = boxes.map((b) => b.dataset.notebookId).filter((id) => marked.has(id));
        if (!ids.length) {
          error.replaceChildren(icon('warn'), 'Marque pelo menos um caderno.');
          error.hidden = false;
          if (boxes[0]) { boxes[0].setAttribute('aria-invalid', 'true'); boxes[0].setAttribute('aria-describedby', errorId); boxes[0].focus(); }
          announce('Marque pelo menos um caderno.');
          return;
        }
        done(ids.length === 1 ? { kind: 'notebook', id: ids[0] } : { kind: 'notebooks', id: null, ids });
      });
      const several = boxes.length || groups.length ? h('section', { class: 'varios-cadernos', 'aria-labelledby': severalId },
        h('h3', { id: severalId }, 'Vários cadernos'),
        h('p', { class: 'dica' }, 'Marque os cadernos que quer ver juntos e deixe de fora os que não importam agora.'),
        ...groupEls,
        error,
        h('div', { class: 'linha-botoes' },
          h('button', { type: 'button', class: 'botao texto', onclick: () => setAll(true) }, 'Marcar todos'),
          h('button', { type: 'button', class: 'botao texto', onclick: () => setAll(false) }, 'Desmarcar todos'),
          showMarked)) : null;
      const tree = new Tree({
        labelledBy: labelId,
        onActivate: (n) => done(n.filter),
        onKey: (e, n) => handlePlaceReorder(ctx, e, n, tree, () => tree.setNodes(filterNodes(store))),
      });
      tree.setNodes(filterNodes(store), { activeId: filterKey(current) });
      tree.reveal(filterKey(current), { focus: false });
      const body = h('div', {},
        h('p', { id: labelId, class: 'rotulo' }, 'Mostrar quais notas'),
        tree.el,
        h('p', { class: 'dica' }, 'Enter escolhe. Ctrl+Shift+Seta para cima ou para baixo muda a ordem de pastas e cadernos.'),
        h('div', { class: 'campo' }, h('label', { for: prioId }, 'Prioridade'), prio),
        several,
        buttons(
          h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
          h('button', { type: 'button', class: 'botao primario', onclick: () => done(tree.active && tree.active.filter) }, 'Mostrar'),
        ));
      return { body, initialFocus: () => { tree.focus(); return null; } };
    },
  });
}

// ---- menu de ações (botão + menu) -------------------------------------------------------

/** Botão que abre um menu (role=menu). items: [{label, action, disabled}] ou () => items. */
export function menuButton({ label, ariaLabel, items, className = 'botao secundario', iconName }) {
  const menuId = nextId('menu');
  const btnId = nextId('btn');
  const btn = h('button', {
    type: 'button', id: btnId, class: className, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': menuId, 'aria-label': ariaLabel,
  }, iconName ? icon(iconName) : null, label);
  const menu = h('ul', { role: 'menu', id: menuId, class: 'menu', 'aria-labelledby': btnId, hidden: true });
  const wrap = h('div', { class: 'menu-envoltorio' }, btn, menu);
  let current = [];
  // Dentro de uma tabela com rolagem, o menu sairia cortado: ali ele abre fixo na tela,
  // abaixo do botão (ou acima, se não couber), e acompanha a rolagem.
  const inScroller = () => Boolean(wrap.closest('.tabela-rolagem'));
  const place = () => {
    if (menu.hidden || !inScroller()) return;
    const r = btn.getBoundingClientRect();
    const gap = 4;
    const below = window.innerHeight - r.bottom - gap * 2;
    const above = r.top - gap * 2;
    const height = menu.scrollHeight;
    menu.classList.add('menu-fixo');
    menu.style.setProperty('right', `${Math.max(gap, window.innerWidth - r.right)}px`);
    menu.style.setProperty('left', 'auto');
    if (height <= below || below >= above) {
      menu.style.setProperty('top', `${r.bottom + gap}px`);
      menu.style.setProperty('bottom', 'auto');
      menu.style.setProperty('max-height', `${Math.max(120, below)}px`);
    } else {
      menu.style.setProperty('bottom', `${window.innerHeight - r.top + gap}px`);
      menu.style.setProperty('top', 'auto');
      menu.style.setProperty('max-height', `${Math.max(120, above)}px`);
    }
  };
  const onScroll = () => place();
  const closeMenu = (refocus = true) => {
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll);
    if (refocus) btn.focus();
  };
  const outside = (e) => { if (!wrap.contains(e.target)) closeMenu(false); };
  const openMenu = (focusLast = false) => {
    current = (typeof items === 'function' ? items() : items).filter(Boolean);
    menu.replaceChildren(...current.map((it, i) => h('li', {
      role: 'menuitem', tabindex: '-1', 'aria-disabled': it.disabled ? 'true' : undefined, dataset: { i: String(i) },
      onclick: () => activate(i),
    }, it.label)));
    menu.hidden = false;
    place();
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
    if (inScroller()) { window.addEventListener('scroll', onScroll, true); window.addEventListener('resize', onScroll); }
    const all = [...menu.querySelectorAll('[role="menuitem"]')];
    (focusLast ? all[all.length - 1] : all[0]).focus({ preventScroll: true });
  };
  const activate = (i) => {
    const it = current[i];
    if (!it || it.disabled) return;
    closeMenu(true);
    setTimeout(() => it.action(), 0);
  };
  btn.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openMenu(e.key === 'ArrowUp'); }
  });
  menu.addEventListener('keydown', (e) => {
    const all = [...menu.querySelectorAll('[role="menuitem"]')];
    const i = all.indexOf(document.activeElement);
    let handled = true;
    if (e.key === 'ArrowDown') all[(i + 1) % all.length].focus();
    else if (e.key === 'ArrowUp') all[(i - 1 + all.length) % all.length].focus();
    else if (e.key === 'Home') all[0].focus();
    else if (e.key === 'End') all[all.length - 1].focus();
    else if (e.key === 'Escape') closeMenu(true);
    else if (e.key === 'Tab') { closeMenu(false); handled = false; }
    else if (e.key === 'Enter' || e.key === ' ') activate(i);
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  });
  return wrap;
}

/** Mover para Concluído com tarefas abertas: 'complete' (concluir tarefas e mover) ou undefined (cancelar). */
export function openTasksDialog(note, open) {
  return modal({
    title: 'Concluir a nota com tarefas abertas?',
    isConfirm: true,
    build(close) {
      const msgId = nextId('msg');
      const n = open.length;
      const no = h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar');
      const yes = h('button', { type: 'button', class: 'botao primario', onclick: () => close('complete') }, 'Concluir as tarefas e mover');
      const body = h('div', {},
        h('p', { id: msgId }, `A nota ${note.title || 'Sem título'} tem ${n} ${n === 1 ? 'tarefa aberta' : 'tarefas abertas'}:`),
        h('ul', { class: 'lista-tarefas-abertas' }, ...open.slice(0, 20).map((t) => h('li', {}, t.text)),
          n > 20 ? h('li', {}, `e mais ${n - 20}`) : null),
        h('p', {}, 'Concluir marca todas as tarefas e move a nota para Concluído. Ctrl+Z desfaz os dois.'),
        buttons(no, yes));
      setTimeout(() => body.closest('dialog') && body.closest('dialog').setAttribute('aria-describedby', msgId));
      return { body, initialFocus: no };
    },
  });
}

/** Janela "Vence em": data de vencimento da nota. Resolve com "AAAA-MM-DD", null (remover) ou undefined (cancelar). */
export function dueDialog(note) {
  return modal({
    title: 'Vence em',
    build(close) {
      const id = nextId('campo');
      const errId = nextId('erro');
      const hintId = nextId('dica');
      const input = h('input', { id, type: 'date', value: note.dueDate || '', required: true, 'aria-describedby': `${hintId} ${errId}` });
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const fail = (msg) => {
        err.hidden = false;
        err.replaceChildren(icon('warn'), ` ${msg}`);
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        announceError(msg);
      };
      const form = h('form', {
        method: 'dialog',
        onsubmit: (e) => {
          e.preventDefault();
          const v = cleanDue(input.value);
          if (!v) { fail(input.value ? 'Data inválida. Use dia, mês e ano.' : 'Escolha a data de vencimento.'); return; }
          close(v);
        },
      },
      h('label', { for: id }, `Data de vencimento da nota ${note.title || 'Sem título'}`), input,
      h('p', { id: hintId, class: 'dica' }, 'Só a data, sem hora. Notas em Concluído não contam como atrasadas.'),
      err,
      buttons(
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        note.dueDate ? h('button', { type: 'button', class: 'botao perigo', onclick: () => close(null) }, 'Remover data') : null,
        h('button', { type: 'submit', class: 'botao primario' }, 'Salvar'),
      ));
      return { body: form, initialFocus: input };
    },
  });
}
