// Notas Workflow Web - tela da nota (seção 7 da especificação).
// O salvamento automático nunca mexe nestes campos: o texto vai para o store por conta
// própria (300 ms depois de parar de digitar, ou antes de cada gravação) e o arquivo é
// gravado pelo relógio de 5 s da Persistence, que não toca no DOM.

import { unknownHint } from '../unknown.js';
import { unknownValue } from '../../core/unknown.js';
import { h, nextId, icon } from '../dom.js';
import { LANES, MAX_TITLE, laneName, PRIORITIES, NO_PRIORITY_NAME, prioName } from '../../core/model.js';
import { FORMATS, FORMAT_NAMES } from '../../core/markup.js';
import { contentField } from '../contentField.js';
import { linksSection, linkedNote } from '../links.js';
import { updatedLabel, formatDateTime, formatFullDateTime } from '../../core/dates.js';
import { announce, announceError } from '../announce.js';
import { placeDialog, menuButton } from '../dialogs.js';
import { deleteNoteFlow, checkOpenTasks, showUndo, editDueFlow, dueLine, pinFlow, saveTemplateFlow } from '../actions.js';
import { mailNoteFlow, copyNoteFlow } from '../share.js';
import { attachmentsSection } from '../attachments.js';
import { tasksSection } from '../tasks.js';
import { commentsSection } from '../comments.js';
import { safeFragment } from '../safeHtml.js';

const SHORTCUT_LABEL = { bold: 'Ctrl+B', italic: 'Ctrl+I' };

export function renderEditor(ctx, main, params, noteId) {
  const { store, prefs } = ctx;
  let note = store.getNote(noteId);
  if (!note) {
    const close = h('button', { type: 'button', class: 'botao primario', onclick: () => ctx.navigate(ctx.baseHash || '#/') }, 'Fechar');
    main.replaceChildren(h('h2', { tabindex: '-1', id: 'nota-titulo', class: 'janela-titulo' }, 'Nota não encontrada'), h('p', {}, 'Esta nota foi excluída ou não existe.'), h('div', { class: 'janela-botoes' }, close));
    return { title: 'Nota não encontrada', initialFocus: close };
  }
  const original = { laneId: note.laneId, notebookId: note.notebookId, folderId: note.folderId };
  let pendingText = null;
  let pendingTitle = null;
  let commitTimer = null;
  let deleted = false;
  const spell = prefs.spellcheck ? 'true' : 'false';

  // A nota fica numa janela modal: o título é o nome da janela (aria-labelledby="nota-titulo").
  const h1 = h('h2', { tabindex: '-1', id: 'nota-titulo', class: 'nota-titulo janela-titulo' }, note.title || 'Sem título');
  const updated = h('time', { datetime: note.updatedAt, id: 'nota-atualizada' }, updatedLabel(note.updatedAt));
  const meta = h('p', { class: 'nota-meta' }, updated, ` · Criada em ${formatDateTime(note.createdAt).replace(/^(hoje|ontem) às/, '$1 às')}`, note.updatedBy ? ` · em ${note.updatedBy}` : '');

  const titleId = nextId('campo');
  const titleInput = h('input', { id: titleId, type: 'text', value: note.title, maxlength: MAX_TITLE, autocomplete: 'off', spellcheck: spell, lang: prefs.spellLang, class: 'campo-titulo' });

  const placeBtnId = nextId('btn');
  const placeBtn = h('button', { type: 'button', id: placeBtnId, class: 'botao secundario', 'aria-describedby': `${placeBtnId}-v` }, 'Local…');
  const placeValue = h('span', { id: `${placeBtnId}-v`, class: 'valor' }, store.placeLabel(note));

  const laneId = nextId('campo');
  const laneSelect = h('select', { id: laneId }, ...LANES.map((l) => h('option', { value: l.id, selected: l.id === note.laneId }, l.name)));

  const prioId = nextId('campo');
  const prioSelect = h('select', { id: prioId }, h('option', { value: '' }, NO_PRIORITY_NAME), ...PRIORITIES.map((p) => h('option', { value: p.id }, p.name)));
  prioSelect.value = note.prio || '';
  prioSelect.addEventListener('change', () => {
    commit();
    store.setPriority(noteId, prioSelect.value || null);
    paintUpdated();
    announce(prioSelect.value ? `Prioridade ${prioName(prioSelect.value)}` : NO_PRIORITY_NAME);
  });

  const contentId = nextId('campo');
  const contentLabel = h('label', { for: contentId, id: `${contentId}-r` }, 'Conteúdo');
  const field = contentField(ctx, {
    id: contentId, labelledBy: contentLabel.id, html: note.content, rows: 14,
    onInput: () => { pendingText = true; scheduleCommit(); },
    onSelect: () => syncPressed(),
    onOpenLink: (id) => openLinked(id),
    onMode: () => { previewBtn.hidden = field.rich; if (field.rich && !preview.hidden) previewBtn.click(); },
  });
  // Rótulo de um campo que não é input: o clique leva o foco para ele.
  contentLabel.addEventListener('click', () => field.focus());

  // Barra de formatação (role=toolbar, setas entre os botões).
  const toolbar = h('div', { role: 'toolbar', 'aria-label': 'Formatação', 'aria-controls': contentId, class: 'barra-formatacao' });
  const fmtButtons = FORMATS.map((kind, i) => h('button', {
    type: 'button',
    class: `botao-formato formato-${kind}`,
    tabindex: i === 0 ? '0' : '-1',
    'aria-pressed': kind === 'divider' ? undefined : 'false',
    'aria-keyshortcuts': SHORTCUT_LABEL[kind] ? SHORTCUT_LABEL[kind].replace('Ctrl', 'Control') : undefined,
    title: SHORTCUT_LABEL[kind] ? `${FORMAT_NAMES[kind]} (${SHORTCUT_LABEL[kind]})` : FORMAT_NAMES[kind],
    dataset: { kind },
    onmousedown: (e) => e.preventDefault(),
    onclick: () => format(kind),
  }, FORMAT_NAMES[kind]));
  toolbar.append(...fmtButtons);
  toolbar.addEventListener('keydown', (e) => {
    const i = fmtButtons.indexOf(document.activeElement);
    if (i === -1) return;
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % fmtButtons.length;
    else if (e.key === 'ArrowLeft') n = (i - 1 + fmtButtons.length) % fmtButtons.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = fmtButtons.length - 1;
    if (n === -1) return;
    e.preventDefault();
    fmtButtons[i].tabindex = -1;
    fmtButtons.forEach((b, k) => b.setAttribute('tabindex', k === n ? '0' : '-1'));
    fmtButtons[n].focus();
  });

  const previewBtn = h('button', { type: 'button', class: 'botao secundario', 'aria-pressed': 'false', 'aria-controls': 'nota-visualizacao' }, 'Visualizar');
  const preview = h('section', { id: 'nota-visualizacao', class: 'visualizacao', hidden: true, 'aria-label': 'Visualização formatada' });
  const insertInput = h('input', { type: 'file', hidden: true, accept: '.docx,.pptx,.txt,.md,.html,.htm,.eml' });
  const insertBtn = h('button', { type: 'button', class: 'botao secundario' }, 'Inserir documento…');
  const linkBtn = h('button', { type: 'button', class: 'botao secundario' }, 'Linkar nota…');
  const status = h('p', { class: 'situacao', id: 'situacao-salvamento' });
  // Tarefas: seção abaixo do Conteúdo e botão Nova tarefa entre Inserir documento… e Mais ações.
  const tasks = tasksSection(ctx, noteId, { beforeChange: () => commit() });
  const attachments = attachmentsSection(ctx, noteId, { beforeChange: () => commit(), fallback: () => actions.querySelector('button') });
  const backBtn = h('button', { type: 'button', class: 'botao primario' }, 'Fechar');
  const openLinked = (id) => { commit(); ctx.openLinkedNote(noteId, id); };
  const links = linksSection(ctx, noteId, { field, open: openLinked, commit: () => commit(), fallback: () => linkBtn });
  const comments = commentsSection(ctx, noteId, { beforeChange: () => commit(), afterChange: () => paintUpdated(), onOpen: openLinked });
  linkBtn.addEventListener('click', () => links.pick());

  // ---- situação do salvamento (sem anúncio, sem foco) ----------------------------------
  function statusText(s = ctx.persistence.state) {
    if (deleted) return 'Esta nota foi excluída.';
    if (s === 'error') return 'Não salva (tentando de novo)';
    if (s === 'dirty' || pendingText !== null || pendingTitle !== null) return 'Alterações não salvas…';
    if (ctx.persistence.lastSavedAt) return `Salva em ${formatFullDateTime(new Date(ctx.persistence.lastSavedAt).toISOString())}`;
    return 'Salva';
  }
  function paintStatus() {
    status.replaceChildren(icon(ctx.persistence.state === 'error' ? 'warn' : 'check'), ` Situação do salvamento: ${statusText()}`);
  }

  function paintUpdated() {
    const cur = store.getNote(noteId);
    if (!cur) return;
    updated.setAttribute('datetime', cur.updatedAt);
    updated.textContent = updatedLabel(cur.updatedAt);
  }

  // ---- texto -> store ------------------------------------------------------------------
  function commit() {
    clearTimeout(commitTimer);
    commitTimer = null;
    if (deleted || (pendingText === null && pendingTitle === null)) return;
    const patch = {};
    if (pendingText !== null) patch.content = field.html;
    if (pendingTitle !== null) patch.title = pendingTitle;
    pendingText = null;
    pendingTitle = null;
    try {
      store.updateNote(noteId, patch);
      paintUpdated();
      links.refresh();
    } catch (e) {
      markDeleted();
    }
  }
  function scheduleCommit() {
    clearTimeout(commitTimer);
    commitTimer = setTimeout(commit, 300);
    paintStatus();
  }

  function markDeleted() {
    deleted = true;
    for (const el of [titleInput, laneSelect, prioSelect, placeBtn, insertBtn, linkBtn, ...fmtButtons]) el.disabled = true;
    field.setDisabled(true);
    tasks.setDisabled(true);
    comments.setDisabled(true);
    paintStatus();
    announceError('Esta nota foi excluída.');
  }

  titleInput.addEventListener('input', () => {
    pendingTitle = titleInput.value;
    const t = titleInput.value.trim() || 'Sem título';
    h1.textContent = t;
    document.title = `${t} — Notas Workflow`;
    scheduleCommit();
  });
  laneSelect.addEventListener('change', async () => {
    commit();
    const cur = store.getNote(noteId);
    const target = laneSelect.value;
    // Concluído com tarefas abertas: pergunta antes (Cancelar volta o campo para o status anterior).
    const how = await checkOpenTasks(ctx, cur, target);
    if (!how) { laneSelect.value = cur.laneId; laneSelect.focus(); return; }
    if (how === 'complete') {
      store.completeTasksAndSetLane(noteId, target);
      const msg = `Tarefas concluídas e status atualizado para ${laneName(target)}`;
      announce(msg);
      showUndo(ctx, `${msg}.`);
    } else {
      store.updateNote(noteId, { laneId: target });
      announce(`Status atualizado para ${laneName(target)}`);
    }
    paintUpdated();
    tasks.refresh();
    laneSelect.focus();
  });
  placeBtn.addEventListener('click', async () => {
    commit();
    const cur = store.getNote(noteId);
    const place = await placeDialog(store, { title: `Mover ${cur.title || 'Sem título'} para`, current: cur });
    if (!place) return;
    store.updateNote(noteId, place);
    placeValue.textContent = store.placeLabel(place);
    paintUpdated();
    announce(`Agora em: ${store.placeLabel(place)}`);
  });

  // ---- formatação ----------------------------------------------------------------------
  let pressedTimer = null;
  function syncPressed() {
    // Junta as mudanças seguidas (digitar, segurar a seta): a barra é só um reflexo do cursor.
    if (pressedTimer) return;
    pressedTimer = requestAnimationFrame(() => {
      pressedTimer = null;
      const act = field.active();
      for (const b of fmtButtons) if (b.dataset.kind !== 'divider') b.setAttribute('aria-pressed', String(act.has(b.dataset.kind)));
    });
  }
  function format(kind) { if (!deleted) field.format(kind); }

  previewBtn.addEventListener('click', () => {
    const on = preview.hidden;
    commit();
    preview.hidden = !on;
    previewBtn.setAttribute('aria-pressed', String(on));
    if (on) {
      const cur = store.getNote(noteId);
      preview.replaceChildren(h('h2', {}, 'Visualização'), safeFragment(cur ? cur.content : '', { headingShift: 1 }));
      for (const a of preview.querySelectorAll('a[data-link-nota]')) {
        const l = linkedNote(store, a.dataset.linkNota);
        if (!l.note) a.replaceWith(...a.childNodes, ` ${l.gone}`);
        else a.addEventListener('click', (e) => { e.preventDefault(); openLinked(a.dataset.linkNota); });
      }
    }
  });

  insertBtn.addEventListener('click', () => insertInput.click());
  insertInput.addEventListener('change', async () => {
    const file = insertInput.files && insertInput.files[0];
    insertInput.value = '';
    if (!file) return;
    announce('Lendo o documento…');
    try {
      const doc = await ctx.readDocument(file);
      const room = 1024 * 1024 - field.text.length;
      if (room <= 0) { announceError('A nota está cheia (até 1 MB): nada foi inserido.'); return; }
      let text = doc.text;
      let cut = false;
      if (text.length + 2 > room) { text = text.slice(0, Math.max(0, room - 2)); cut = true; }
      field.insert(text);
      announce(`Texto de ${file.name} inserido${cut ? '. O texto era longo demais: só a primeira parte foi usada (uma nota guarda até 1 MB).' : ''}`);
    } catch (e) {
      announceError(e.message || `Não foi possível ler ${file.name}.`);
    }
  });

  // ---- sair ------------------------------------------------------------------------------
  async function leave() {
    commit();
    await ctx.persistence.save();
    const cur = store.getNote(noteId);
    const moved = cur && (cur.laneId !== original.laneId || cur.notebookId !== original.notebookId || cur.folderId !== original.folderId);
    ctx.backFromNote(noteId, { moved, original });
  }
  backBtn.addEventListener('click', leave);

  // Vencimento: seção depois das Tarefas, só quando a nota tem data.
  const dueHeadingId = nextId('vencimento');
  const dueBody = h('p', { class: 'vencimento-texto' });
  const dueEdit = h('button', { type: 'button', class: 'botao secundario pequeno' }, 'Alterar data…');
  const dueRemove = h('button', { type: 'button', class: 'botao perigo pequeno' }, 'Remover data');
  const dueSection = h('section', { class: 'vencimento', 'aria-labelledby': dueHeadingId },
    h('h3', { id: dueHeadingId }, 'Vencimento'), dueBody, h('div', { class: 'linha-botoes' }, dueEdit, dueRemove));
  function paintDue() {
    const n = store.getNote(noteId);
    dueSection.hidden = !(n && n.dueDate);
    if (n && n.dueDate) dueBody.replaceChildren(dueLine(n));
  }
  async function editDue(focusAfter) {
    commit();
    const n = store.getNote(noteId);
    if (!n) return;
    await editDueFlow(ctx, n);
    paintDue();
    paintUpdated();
    const target = typeof focusAfter === 'function' ? focusAfter() : focusAfter;
    if (target && !target.hidden && target.isConnected) target.focus();
  }
  dueEdit.addEventListener('click', () => editDue(() => (dueSection.hidden ? actions.querySelector('button') : dueEdit)));
  dueRemove.addEventListener('click', () => {
    commit();
    store.setDue(noteId, null);
    announce('Data de vencimento removida. Ctrl+Z desfaz');
    paintDue();
    paintUpdated();
    const b = actions.querySelector('button');
    if (b) b.focus();
  });
  dueSection.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      const r = store.undo();
      announce(r ? r.label : 'Nada para desfazer');
      paintDue();
    }
  });

  const actions = menuButton({
    label: 'Mais ações',
    items: () => [
      { label: 'Vence em…', action: () => editDue(() => (dueSection.hidden ? actions.querySelector('button') : dueEdit)) },
      { label: store.getNote(noteId) && store.getNote(noteId).pinned ? 'Desafixar da Home' : 'Fixar na Home', action: () => { commit(); const n = store.getNote(noteId); if (n) pinFlow(ctx, n); paintUpdated(); } },
      { label: 'Linkar nota…', action: () => links.pick() },
      { label: 'Anexar arquivo…', action: () => attachments.pick() },
      { label: 'Salvar como modelo…', action: () => { commit(); const n = store.getNote(noteId); if (n) saveTemplateFlow(ctx, n); } },
      { label: 'Enviar por e-mail…', action: () => { commit(); const n = store.getNote(noteId); if (n) mailNoteFlow(n); } },
      { label: 'Copiar como texto formatado', action: () => { commit(); const n = store.getNote(noteId); if (n) copyNoteFlow(n); } },
      { label: 'Exportar esta nota…', action: () => { commit(); ctx.exportNote(noteId); } },
      { label: 'Excluir esta nota…', action: async () => { commit(); const n = store.getNote(noteId); if (n && await deleteNoteFlow(ctx, n)) ctx.backFromNote(noteId, { deleted: true, original }); } },
    ],
  });

  const form = h('form', { class: 'formulario-nota', onsubmit: (e) => e.preventDefault() },
    h('div', { class: 'campo' }, h('label', { for: titleId }, 'Título'), titleInput),
    h('div', { class: 'grade-2' },
      h('div', { class: 'campo' }, h('span', { class: 'rotulo', id: `${placeBtnId}-r` }, 'Local'), h('div', { class: 'linha' }, placeValue, placeBtn)),
      h('div', { class: 'campo' }, h('label', { for: laneId }, 'Status'), laneSelect, unknownHint(note, 'laneId', laneSelect)),
      h('div', { class: 'campo' }, h('label', { for: prioId }, 'Prioridade'), prioSelect, unknownHint(note, 'prio', prioSelect))),
    unknownValue(note, 'dueDate') ? h('p', { class: 'dica valor-desconhecido' }, `Vencimento desta pasta não reconhecido: ${unknownValue(note, 'dueDate')}`) : null,
    toolbar,
    h('div', { class: 'campo' },
      contentLabel,
      field.el,
      field.tools,
      field.hint),
    links.section,
    tasks.section,
    attachments.section,
    attachments.input,
    dueSection,
    h('div', { class: 'linha-botoes' }, previewBtn, insertBtn, linkBtn, insertInput, tasks.newBtn, comments.newBtn, actions),
    preview,
    comments.section,
    status,
    h('div', { class: 'linha-botoes' }, backBtn));

  main.replaceChildren(h('div', { class: 'nota' }, h1, meta, form));
  previewBtn.hidden = field.rich;
  paintDue();
  paintStatus();

  return {
    title: note.title || 'Sem título',
    noteId,
    initialFocus: params.get('foco') === 'conteudo' ? field : null,
    flush: commit,
    dispose: () => field.destroy(),
    hasPending: () => pendingText !== null || pendingTitle !== null,
    leave,
    onStatus: paintStatus,
    update(change) {
      if (!change) return;
      const cur = store.getNote(noteId);
      if (!cur) { if (!deleted) markDeleted(); return; }
      if (change.type === 'external' || change.type === 'loaded') {
        // Mudança de outro computador: atualiza os campos que não estão sendo editados.
        if (pendingText === null && !field.el.contains(document.activeElement) && cur.content !== field.html) field.set(cur.content);
        if (pendingTitle === null && document.activeElement !== titleInput && cur.title !== titleInput.value) {
          titleInput.value = cur.title;
          h1.textContent = cur.title || 'Sem título';
        }
        if (laneSelect.value !== cur.laneId) laneSelect.value = cur.laneId;
        placeValue.textContent = store.placeLabel(cur);
      }
      if (change.type === 'places-changed') placeValue.textContent = store.placeLabel(cur);
      // Tarefas mudadas por fora, por Desfazer ou pelo status: redesenha sem perder o foco.
      if (change.type === 'external' || change.type === 'loaded' || change.type === 'undo' || (change.ids && change.ids.includes(noteId))) {
        if (laneSelect.value !== cur.laneId && document.activeElement !== laneSelect) laneSelect.value = cur.laneId;
        if (prioSelect.value !== (cur.prio || '')) prioSelect.value = cur.prio || '';
        tasks.refresh();
        attachments.refresh();
        comments.refresh();
        paintDue();
      }
      links.refresh(); // outra nota pode ter mudado de título, ido para a Lixeira ou citado esta
      paintUpdated();
    },
  };
}
