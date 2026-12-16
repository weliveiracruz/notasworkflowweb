// Notas Workflow Web - tela da nota (seção 7 da especificação).
// O salvamento automático nunca mexe nestes campos: o texto vai para o store por conta
// própria (300 ms depois de parar de digitar, ou antes de cada gravação) e o arquivo é
// gravado pelo relógio de 5 s da Persistence, que não toca no DOM.

import { h, nextId, icon } from '../dom.js';
import { LANES, MAX_TITLE, laneName } from '../../core/model.js';
import {
  textToHtml, htmlToText, applyFormat, activeFormats, FORMATS, FORMAT_NAMES, isRichHtml, pasteHtmlToText, tsvToTable,
} from '../../core/markup.js';
import { updatedLabel, formatDateTime, formatFullDateTime } from '../../core/dates.js';
import { announce, announceError } from '../announce.js';
import { placeDialog, menuButton } from '../dialogs.js';
import { deleteNoteFlow } from '../actions.js';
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

  const contentId = nextId('campo');
  const helpId = nextId('ajuda');
  const textarea = h('textarea', {
    // Sem aria-describedby: ao receber o foco, o leitor de tela fala só o nome do campo, "Conteúdo".
    id: contentId, class: 'campo-conteudo', spellcheck: spell, lang: prefs.spellLang, rows: '14',
  });
  textarea.value = htmlToText(note.content);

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
    onclick: () => format(kind, { refocus: true }),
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
  const status = h('p', { class: 'situacao', id: 'situacao-salvamento' });
  const backBtn = h('button', { type: 'button', class: 'botao primario' }, 'Fechar');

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
    if (pendingText !== null) patch.content = textToHtml(pendingText);
    if (pendingTitle !== null) patch.title = pendingTitle;
    pendingText = null;
    pendingTitle = null;
    try {
      store.updateNote(noteId, patch);
      paintUpdated();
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
    for (const el of [titleInput, laneSelect, textarea, placeBtn, insertBtn, ...fmtButtons]) el.disabled = true;
    paintStatus();
    announceError('Esta nota foi excluída.');
  }

  textarea.addEventListener('input', () => { pendingText = textarea.value; scheduleCommit(); syncPressed(); });
  titleInput.addEventListener('input', () => {
    pendingTitle = titleInput.value;
    const t = titleInput.value.trim() || 'Sem título';
    h1.textContent = t;
    document.title = `${t} — Notas Workflow`;
    scheduleCommit();
  });
  laneSelect.addEventListener('change', () => {
    commit();
    store.updateNote(noteId, { laneId: laneSelect.value });
    paintUpdated();
    announce(`Status atualizado para ${laneName(laneSelect.value)}`);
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
  function syncPressed() {
    const act = activeFormats(textarea.value, textarea.selectionStart);
    for (const b of fmtButtons) if (b.dataset.kind !== 'divider') b.setAttribute('aria-pressed', String(act.has(b.dataset.kind)));
  }
  function format(kind, { refocus }) {
    if (deleted) return;
    const r = applyFormat(textarea.value, textarea.selectionStart, textarea.selectionEnd, kind);
    textarea.focus();
    // setRangeText mantém o desfazer do navegador em mais casos que trocar o value inteiro.
    textarea.setSelectionRange(0, textarea.value.length);
    textarea.setRangeText(r.text, 0, textarea.value.length, 'preserve');
    textarea.setSelectionRange(r.start, r.end);
    pendingText = textarea.value;
    scheduleCommit();
    syncPressed();
    announce(r.applied ? FORMAT_NAMES[kind] : `${FORMAT_NAMES[kind]} removido`);
    if (!refocus) textarea.focus();
  }
  textarea.addEventListener('keyup', syncPressed);
  textarea.addEventListener('click', syncPressed);
  textarea.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && !e.shiftKey && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); format('bold', {}); }
    if (mod && !e.altKey && !e.shiftKey && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); format('italic', {}); }
  });

  // Colar com formatação: tabelas, listas, títulos e negrito do Word, Excel, páginas e e-mails
  // viram a marcação do editor. Ctrl+Shift+V (Cmd+Shift+V) cola só o texto, como no Word.
  let plainPaste = false;
  textarea.addEventListener('keydown', (e) => {
    plainPaste = Boolean((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'v' || e.key === 'V'));
  });
  textarea.addEventListener('paste', (e) => {
    const plain = plainPaste;
    plainPaste = false;
    if (plain || !e.clipboardData) return;
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    let out = isRichHtml(html) ? pasteHtmlToText(html) : tsvToTable(text);
    if (!out || !out.trim()) return;
    e.preventDefault();
    const before = textarea.value.slice(0, textarea.selectionStart);
    const after = textarea.value.slice(textarea.selectionEnd);
    const block = /^(\||#{1,6} |[-*] |\d{1,9}\. |> |```|---)/.test(out);
    // Tabela, lista e título precisam começar e (a tabela) terminar numa linha própria.
    if (block && before && !before.endsWith('\n')) out = `\n${out}`;
    if (/\|\s*$/.test(out) && after && !after.startsWith('\n')) out = `${out}\n`;
    textarea.focus();
    // insertText mantém o Desfazer (Ctrl+Z) do navegador.
    let done = false;
    const beforeValue = textarea.value;
    try { done = document.execCommand && document.execCommand('insertText', false, out); } catch { done = false; }
    // Alguns navegadores dizem que inseriram e não inserem: confere pelo valor do campo.
    if (done && textarea.value === beforeValue) done = false;
    if (!done) {
      textarea.setRangeText(out, textarea.selectionStart, textarea.selectionEnd, 'end');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const tables = out.split('\n').reduce((acc, l, i, all) => {
      if (/^\| ?---/.test(l) && i > 0) acc.push({ cols: (l.match(/---/g) || []).length, rows: 1 + all.slice(i + 1).findIndex((x) => !/^\|/.test(x)) });
      return acc;
    }, []);
    if (tables.length === 1) {
      const t = tables[0];
      const rows = t.rows > 0 ? t.rows : out.split('\n').filter((l) => /^\|/.test(l)).length - 1;
      announce(`Tabela colada: ${rows} ${rows === 1 ? 'linha' : 'linhas'} e ${t.cols} ${t.cols === 1 ? 'coluna' : 'colunas'}, contando o cabeçalho.`);
    } else if (tables.length > 1) announce(`Colado com formatação: ${tables.length} tabelas.`);
    else announce('Colado com formatação.');
  });

  previewBtn.addEventListener('click', () => {
    const on = preview.hidden;
    commit();
    preview.hidden = !on;
    previewBtn.setAttribute('aria-pressed', String(on));
    if (on) {
      const cur = store.getNote(noteId);
      preview.replaceChildren(h('h2', {}, 'Visualização'), safeFragment(cur ? cur.content : '', { headingShift: 1 }));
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
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const before = textarea.value.slice(0, start);
      const lead = before && !before.endsWith('\n') ? '\n' : '';
      const after = textarea.value.slice(end);
      const trail = after && !after.startsWith('\n') ? '\n' : '';
      const room = 1024 * 1024 - (textarea.value.length - (end - start));
      if (room <= 0) { announceError('A nota está cheia (até 1 MB): nada foi inserido.'); return; }
      let text = doc.text;
      let cut = false;
      if (text.length + lead.length + trail.length > room) { text = text.slice(0, Math.max(0, room - lead.length - trail.length)); cut = true; }
      textarea.focus();
      textarea.setRangeText(lead + text + trail, start, end, 'end');
      pendingText = textarea.value;
      scheduleCommit();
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

  const actions = menuButton({
    label: 'Mais ações',
    items: () => [
      { label: 'Exportar esta nota…', action: () => { commit(); ctx.exportNote(noteId); } },
      { label: 'Excluir esta nota…', action: async () => { commit(); const n = store.getNote(noteId); if (n && await deleteNoteFlow(ctx, n)) ctx.backFromNote(noteId, { deleted: true, original }); } },
    ],
  });

  const form = h('form', { class: 'formulario-nota', onsubmit: (e) => e.preventDefault() },
    h('div', { class: 'campo' }, h('label', { for: titleId }, 'Título'), titleInput),
    h('div', { class: 'grade-2' },
      h('div', { class: 'campo' }, h('span', { class: 'rotulo', id: `${placeBtnId}-r` }, 'Local'), h('div', { class: 'linha' }, placeValue, placeBtn)),
      h('div', { class: 'campo' }, h('label', { for: laneId }, 'Status'), laneSelect)),
    toolbar,
    h('div', { class: 'campo' },
      h('label', { for: contentId }, 'Conteúdo'),
      textarea,
      h('p', { id: helpId, class: 'dica' }, 'Marcação: ## título, - lista, 1. lista numerada, > citação, **negrito**, *itálico*, | tabela |. Colar do Word ou do Excel mantém tabelas e listas; Ctrl+Shift+V cola só o texto. Ctrl+S salva agora.')),
    h('div', { class: 'linha-botoes' }, previewBtn, insertBtn, insertInput, actions),
    preview,
    status,
    h('div', { class: 'linha-botoes' }, backBtn));

  main.replaceChildren(h('div', { class: 'nota' }, h1, meta, form));
  paintStatus();

  return {
    title: note.title || 'Sem título',
    noteId,
    initialFocus: params.get('foco') === 'conteudo' ? textarea : null,
    flush: commit,
    hasPending: () => pendingText !== null || pendingTitle !== null,
    leave,
    onStatus: paintStatus,
    update(change) {
      if (!change) return;
      const cur = store.getNote(noteId);
      if (!cur) { if (!deleted) markDeleted(); return; }
      if (change.type === 'external' || change.type === 'loaded') {
        // Mudança de outro computador: atualiza os campos que não estão sendo editados.
        if (pendingText === null && document.activeElement !== textarea) {
          const v = htmlToText(cur.content);
          if (v !== textarea.value) textarea.value = v;
        }
        if (pendingTitle === null && document.activeElement !== titleInput && cur.title !== titleInput.value) {
          titleInput.value = cur.title;
          h1.textContent = cur.title || 'Sem título';
        }
        if (laneSelect.value !== cur.laneId) laneSelect.value = cur.laneId;
        placeValue.textContent = store.placeLabel(cur);
      }
      if (change.type === 'places-changed') placeValue.textContent = store.placeLabel(cur);
      paintUpdated();
    },
  };
}
