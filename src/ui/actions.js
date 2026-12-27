// Notas Workflow Web - ações sobre notas usadas pelo board, pela lista e pela busca,
// com os mesmos anúncios do NotasWorkflowNVDA e o foco sempre num lugar certo (RA-06).

import { h, icon, nextId } from './dom.js';
import { laneName, LANE_IDS, NOTE_SORTS, sortName, neighbourLane, MAX_TITLE, openTasks, taskProgress, dueText, dueStatus, dueLevel, dueLabel, MAX_PINNED, prioName } from '../core/model.js';
import { announce, announceError } from './announce.js';
import { confirmDialog, promptDialog, placeDialog, menuButton, openTasksDialog, dueDialog } from './dialogs.js';
import { attachmentCount } from './attachments.js';
import { mailNoteFlow, copyNoteFlow } from './share.js';
import { autoDismiss } from './notices.js';
import { formatFullDateTime } from '../core/dates.js';

const LANE_ICON = { todo: 'backlog', inprogress: 'inprogress', blocked: 'blocked', done: 'done' };

export function laneBadge(laneId) {
  return h('span', { class: `etiqueta etiqueta-${laneId}` }, icon(LANE_ICON[laneId]), laneName(laneId));
}

/** Aviso "Desfazer": não recebe o foco; some depois de 20 s (espera se o foco ou o mouse
 *  estiver nele); Ctrl+Z continua valendo. extra: {label, action}, outro botão antes do Desfazer. */
let toastCancel = null;
export function showUndo(ctx, message, extra = null) {
  const region = document.getElementById('avisos');
  if (!region) return;
  if (toastCancel) toastCancel();
  const btn = h('button', {
    type: 'button',
    class: 'botao texto',
    onclick: () => { region.replaceChildren(); ctx.undo(); },
  }, 'Desfazer');
  const toast = h('div', { class: 'aviso-desfazer' }, h('span', {}, message),
    extra ? h('button', { type: 'button', class: 'botao texto', onclick: () => { region.replaceChildren(); extra.action(); } }, extra.label) : null, btn);
  region.replaceChildren(toast);
  toastCancel = autoDismiss(toast);
}

export async function deleteNoteFlow(ctx, note, { focusNext } = {}) {
  const ok = await confirmDialog({
    title: 'Excluir nota',
    message: `Excluir a nota ${note.title || 'Sem título'}? Ela fica 30 dias na Lixeira.`,
    confirmLabel: 'Excluir',
    danger: true,
  });
  if (!ok) return false;
  if (focusNext) ctx.pendingFocus = focusNext;
  ctx.store.deleteNote(note.id);
  announce(`Nota excluída: ${note.title || 'Sem título'}`);
  showUndo(ctx, `Nota excluída: ${note.title || 'Sem título'}.`);
  return true;
}

/** Antes de mover para Concluído: com tarefas abertas, pergunta. Resolve com 'move',
 *  'complete' (concluir as tarefas junto) ou null (cancelado). */
export async function checkOpenTasks(ctx, note, laneId) {
  if (laneId !== 'done') return 'move';
  const open = openTasks(ctx.store.getNote(note.id) || note);
  if (!open.length) return 'move';
  const answer = await openTasksDialog(note, open);
  if (answer !== 'complete') { announce('Movimentação cancelada. A nota continua no mesmo status'); return null; }
  return 'complete';
}

/** Move a nota para o status (ou conclui as tarefas e move), com anúncio e Desfazer. */
function applyLane(ctx, note, laneId, how) {
  ctx.pendingFocus = { noteId: note.id };
  const next = how === 'complete' ? ctx.store.completeTasksAndSetLane(note.id, laneId) : ctx.store.setLane(note.id, laneId);
  const msg = how === 'complete'
    ? `Tarefas concluídas e status atualizado para ${laneName(laneId)}`
    : `Status atualizado para ${laneName(laneId)}`;
  announce(msg);
  showUndo(ctx, `${msg}.`);
  return next;
}

export async function shiftLaneFlow(ctx, note, step) {
  const lane = neighbourLane(note.laneId, step);
  if (!lane) {
    announce(step < 0 ? 'Já está no primeiro status' : 'Já está no último status');
    return null;
  }
  const how = await checkOpenTasks(ctx, note, lane);
  if (!how) return null;
  return applyLane(ctx, note, lane, how);
}

/** Menu Ações: leva a nota direto para qualquer status (o atual fica desativado). */
export async function setLaneFlow(ctx, note, laneId) {
  if (note.laneId === laneId) { announce(`Já está em ${laneName(laneId)}`); return null; }
  const how = await checkOpenTasks(ctx, note, laneId);
  if (!how) return null;
  return applyLane(ctx, note, laneId, how);
}

export function reorderFlow(ctx, note, step, visibleIds, { recent = false } = {}) {
  if (recent) {
    // recent: true nas Notas recentes; um texto quando a raia está numa ordem automática.
    announce(typeof recent === 'string' ? recent : 'Notas recentes ficam na ordem da última alteração; aqui a ordem não pode ser mudada');
    return;
  }
  ctx.pendingFocus = { noteId: note.id };
  const r = ctx.store.reorderNote(note.id, step, visibleIds);
  if (r.edge) {
    ctx.pendingFocus = null;
    announce(r.edge === 'top' ? 'Já está no topo da coluna' : 'Já está no fim da coluna');
    return;
  }
  announce(`Posição ${r.position} de ${r.total}`);
}

export async function moveFlow(ctx, note) {
  const place = await placeDialog(ctx.store, { title: `Mover ${note.title || 'Sem título'} para`, current: note });
  if (!place) return;
  ctx.pendingFocus = { noteId: note.id };
  ctx.store.moveNote(note.id, place);
  announce(`Agora em: ${ctx.store.placeLabel(place)}`);
}

/** Trata as teclas de uma nota num cartão ou item. Devolve true se tratou. */
export function noteKeys(ctx, e, note, { visibleIds, recent = false, neighbours }) {
  const mod = e.ctrlKey || e.metaKey;
  if (e.altKey && e.shiftKey && !mod && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    e.preventDefault();
    shiftLaneFlow(ctx, note, e.key === 'ArrowRight' ? 1 : -1);
    return true;
  }
  if (mod && e.shiftKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    reorderFlow(ctx, note, e.key === 'ArrowUp' ? -1 : 1, visibleIds(), { recent });
    return true;
  }
  if (e.key === 'Delete' && !mod && !e.altKey && !e.shiftKey) {
    e.preventDefault();
    const n = neighbours ? neighbours() : null;
    deleteNoteFlow(ctx, note, { focusNext: n });
    return true;
  }
  return false;
}

/** Link do título de uma nota, com as teclas de status, ordem e exclusão. */
export function noteLink(ctx, note, { visibleIds, recent = false, neighbours, from, onKey } = {}) {
  return h('a', {
    href: `#/nota/${encodeURIComponent(note.id)}`,
    id: nextId('nota'),
    class: 'cartao-titulo',
    dataset: { noteId: note.id },
    onclick: (e) => { e.preventDefault(); ctx.openNote(note.id, { from }); },
    onkeydown: (e) => {
      const cur = ctx.store.getNote(note.id) || note;
      if (onKey && onKey(e, cur)) return;
      noteKeys(ctx, e, cur, { visibleIds: visibleIds || (() => [note.id]), recent, neighbours });
    },
  }, note.title || 'Sem título');
}

/** Botão de três pontos com o menu Ações da nota. */
export function noteMenu(ctx, note, { visibleIds, recent = false, neighbours, from, extraItems } = {}) {
  return menuButton({
    label: '',
    iconName: 'more',
    ariaLabel: `Ações da nota ${note.title || 'Sem título'}`,
    className: 'botao icone-so',
    items: () => {
      const cur = ctx.store.getNote(note.id);
      if (!cur) return [];
      return [
        { label: 'Abrir', action: () => ctx.openNote(cur.id, { from }) },
        ...(extraItems ? extraItems(cur) : []),
        // Qualquer status de uma vez; o atual aparece desativado, com "(status atual)".
        ...LANE_IDS.map((laneId) => (laneId === cur.laneId
          ? { label: `Mover para ${laneName(laneId)} (status atual)`, disabled: true, action: () => {} }
          : { label: `Mover para ${laneName(laneId)}`, action: () => setLaneFlow(ctx, cur, laneId) })),
        !recent && visibleIds && { label: 'Subir uma posição', action: () => reorderFlow(ctx, cur, -1, visibleIds()) },
        !recent && visibleIds && { label: 'Descer uma posição', action: () => reorderFlow(ctx, cur, 1, visibleIds()) },
        { label: 'Mover para caderno ou pasta…', action: () => moveFlow(ctx, cur) },
        { label: cur.pinned ? 'Desafixar da Home' : 'Fixar na Home', action: () => pinFlow(ctx, cur) },
        { label: 'Salvar como modelo…', action: () => saveTemplateFlow(ctx, cur) },
        { label: 'Enviar por e-mail…', action: () => mailNoteFlow(ctx.store.getNote(cur.id) || cur) },
        { label: 'Copiar como texto formatado', action: () => copyNoteFlow(ctx.store.getNote(cur.id) || cur) },
        { label: 'Excluir…', action: () => deleteNoteFlow(ctx, cur, { focusNext: neighbours ? neighbours() : null }) },
      ];
    },
  });
}

/** Linha de uma nota numa tabela: Título (cabeçalho da linha), Prioridade, Tarefas, Vencimento, Status, Local, Alterada em, Ações. */
export function noteRow(ctx, note, opts = {}) {
  const place = ctx.store.placeOf(note);
  const { done, total } = taskProgress(note);
  return h('tr', { class: `linha-nota linha-${note.laneId}`, dataset: { noteId: note.id } },
    h('th', { scope: 'row', class: 'col-titulo' }, noteLink(ctx, note, opts),
      attachmentCount(note) ? h('span', { class: 'cartao-tarefas' }, ` ${attachmentCount(note)}`) : null,
      // Na busca: a palavra está nos comentários, não no texto da nota.
      opts.inComment ? h('span', { class: 'cartao-tarefas' }, ' Em comentário') : null,
      note.pinned ? h('span', { class: 'cartao-fixada' }, ' ', icon('pin'), ' Fixada na Home') : null),
    // Sem prioridade, sem tarefas ou sem data: um traço.
    h('td', { class: 'col-prioridade' }, note.prio ? prioLine(note) : '—'),
    h('td', { class: 'col-tarefas' }, total ? `${done} de ${total}` : '—'),
    h('td', { class: 'col-vencimento' }, note.dueDate ? dueLine(note) : '—'),
    h('td', { class: 'col-status' }, laneBadge(note.laneId)),
    h('td', { class: 'col-local' }, h('span', { class: 'cartao-local' }, place ? place.charAt(0).toUpperCase() + place.slice(1) : 'Nota solta')),
    h('td', { class: 'col-data' }, note.updatedAt ? h('time', { datetime: note.updatedAt }, formatFullDateTime(note.updatedAt)) : ''),
    h('td', { class: 'col-acoes' }, noteMenu(ctx, note, opts)));
}

/** Tabela de notas, uma linha por nota. rows: elementos <tr> (de noteRow). */
export function noteTable({ labelledBy, label, rows, className = '' }) {
  const tbody = h('tbody', {}, ...rows);
  const table = h('table', { class: `tabela-notas ${className}`, 'aria-labelledby': labelledBy, 'aria-label': labelledBy ? undefined : label },
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col', class: 'col-titulo' }, 'Título'),
      h('th', { scope: 'col', class: 'col-prioridade' }, 'Prioridade'),
      h('th', { scope: 'col', class: 'col-tarefas' }, 'Tarefas'),
      h('th', { scope: 'col', class: 'col-vencimento' }, 'Vencimento'),
      h('th', { scope: 'col', class: 'col-status' }, 'Status'),
      h('th', { scope: 'col', class: 'col-local' }, 'Local'),
      h('th', { scope: 'col', class: 'col-data' }, 'Alterada em'),
      h('th', { scope: 'col', class: 'col-acoes' }, 'Ações'))),
    tbody);
  return h('div', { class: 'tabela-rolagem' }, table);
}

export function focusNoteCard(container, noteId) {
  const link = container.querySelector(`a[data-note-id="${CSS.escape(noteId)}"]`);
  if (link) {
    link.focus();
    link.scrollIntoView({ block: 'nearest' });
    return true;
  }
  return false;
}

export function reportError(err) {
  announceError(err && err.message ? err.message : 'Algo deu errado.');
}

/** Campo "Ordem" das raias (Home e Notas): ordem manual ou automática, lembrada nas preferências. */
export function sortControl(ctx, onChange) {
  const id = nextId('ordem');
  const current = ctx.prefs.noteSort || 'manual';
  const sel = h('select', { id, class: 'campo-ordem' },
    ...NOTE_SORTS.map((s) => h('option', { value: s.id, selected: s.id === current }, s.name)));
  sel.addEventListener('change', () => {
    ctx.savePrefs({ noteSort: sel.value });
    onChange();
    announce(`Ordem: ${sortName(sel.value)}`);
  });
  return h('div', { class: 'ordem' }, h('label', { for: id }, 'Ordem'), sel);
}

/** Numa ordem automática, Ctrl+Shift+Setas e Subir/Descer não mudam a posição: devolve o aviso. */
export function fixedOrderMessage(ctx) {
  const s = ctx.prefs.noteSort;
  return s && s !== 'manual' ? `As notas estão em ${sortName(s)}. Para mudar a posição, escolha Ordem manual` : false;
}

const DUE_ICON = { ok: 'done', soon: 'inprogress', late: 'warn' };
/** Vencimento nas tabelas e na nota: a situação numa etiqueta (verde, amarela ou vermelha) e a data embaixo.
 *  O texto diz tudo; a cor e o ícone só reforçam. Concluída: só a data. */
export function dueLine(note) {
  const level = dueLevel(note);
  return h('span', { class: 'cartao-vencimento', dataset: { vencimentoDe: note.id } },
    level ? h('span', { class: `etiqueta prazo-${level}` }, icon(DUE_ICON[level]), dueStatus(note)) : null,
    level ? h('span', { class: 'virgula-oculta' }, ', ') : null,
    h('span', { class: 'prazo-data' }, dueLabel(note.dueDate)));
}
/** Virada do dia: refaz os vencimentos que estão na tela, cada um no seu lugar, sem mexer no foco. */
export function repaintDues(store) {
  for (const el of document.querySelectorAll('[data-vencimento-de]')) {
    const note = store.getNote(el.dataset.vencimentoDe);
    if (note && note.dueDate) el.replaceWith(dueLine(note));
  }
}

/** Mais ações > Vence em…: define, muda ou remove a data, com anúncio e Desfazer. */
export async function editDueFlow(ctx, note) {
  const answer = await dueDialog(note);
  if (answer === undefined) return null;
  const next = ctx.store.setDue(note.id, answer);
  const msg = answer ? `Vencimento definido para ${dueLabel(answer)}. ${dueText(next)}` : 'Data de vencimento removida';
  announce(msg);
  showUndo(ctx, answer ? `Vencimento definido para ${dueLabel(answer)}.` : 'Data de vencimento removida.');
  return next;
}

/** Define a prioridade sem abrir a nota, com anúncio e Desfazer. */
export function priorityFlow(ctx, note, prio) {
  const name = prioName(prio);
  if ((note.prio || null) === prio) { announce(prio ? `Já está em prioridade ${name}` : 'Já está sem prioridade'); return; }
  ctx.pendingFocus = { noteId: note.id };
  ctx.store.setPriority(note.id, prio);
  const msg = prio ? `Prioridade ${name}` : name;
  announce(msg);
  showUndo(ctx, `${msg}.`);
}

const PRIO_ICON = { urgent: 'prioUrgent', high: 'prioHigh', medium: 'prioMedium', low: 'prioLow' };
/** "Alta", por escrito, com a seta só de reforço (o cabeçalho da coluna já diz Prioridade). */
export const prioLine = (note) => h('span', { class: `cartao-prioridade prioridade-${note.prio}` }, icon(PRIO_ICON[note.prio]), prioName(note.prio));

/** Fixar na Home ou desafixar, com anúncio e Desfazer. */
export function pinFlow(ctx, note) {
  try {
    if (note.pinned) {
      ctx.store.unpin(note.id);
      announce(`Desafixada da Home: ${note.title}`);
      showUndo(ctx, `Desafixada da Home: ${note.title}.`);
    } else {
      ctx.store.pin(note.id);
      const n = ctx.store.pinnedNotes().length;
      announce(`Fixada na Home: ${note.title}. ${n} de ${MAX_PINNED} fixadas`);
      showUndo(ctx, `Fixada na Home: ${note.title}.`);
    }
    return true;
  } catch (err) {
    announceError(err.message);
    return false;
  }
}

/** Salvar como modelo…: pede o nome (vem o título da nota). Nome já usado: pergunta se substitui. */
export async function saveTemplateFlow(ctx, note) {
  const { store } = ctx;
  if (!note.content && !(note.tasks || []).length) {
    announceError('A nota está vazia. Escreva o conteúdo antes de salvar como modelo.');
    return null;
  }
  let name = note.title;
  for (;;) {
    name = await promptDialog({ title: 'Salvar como modelo', label: 'Nome do modelo', value: name, okLabel: 'Salvar', max: MAX_TITLE });
    if (!name) return null;
    const same = store.templateByName(name);
    if (same) {
      const ok = await confirmDialog({ title: 'Substituir modelo', message: `Já existe o modelo ${same.title}. Substituir o conteúdo dele pelo desta nota?`, confirmLabel: 'Substituir' });
      if (!ok) continue;
    }
    try {
      const t = store.saveAsTemplate(note.id, { name, replaceId: same ? same.id : null });
      const msg = same ? `Modelo ${t.title} substituído` : `Modelo ${t.title} salvo`;
      announce(msg);
      showUndo(ctx, `${msg}.`);
      return t;
    } catch (e) {
      announceError(e.message);
      return null;
    }
  }
}
