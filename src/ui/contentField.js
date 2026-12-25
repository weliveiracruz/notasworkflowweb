// Notas Workflow Web - o campo de conteúdo das notas, anotações e descrições, em dois jeitos: o que
// mostra a formatação enquanto se escreve e o de sempre, com a marcação à mostra (botão Editar
// marcação, lembrado neste computador). Quem usa não precisa saber qual está ligado.

import { h, nextId } from './dom.js';
import { menuButton } from './dialogs.js';
import { announce } from './announce.js';
import { attachRichPaste } from './richText.js';
import { RichEditor } from './richEditor.js';
import { textToHtml, htmlToText, applyFormat, activeFormats, FORMAT_NAMES } from '../core/markup.js';
import { noteLinkMd } from '../core/links.js';

const HINT = {
  rich: '## e espaço vira título, - e espaço vira lista, **texto** vira negrito. Numa tabela, Tab vai para a próxima célula. Colar do Word ou do Excel mantém tabelas e listas; Ctrl+Shift+V cola só o texto.',
  markup: 'Marcação: ## título, - lista, 1. lista numerada, > citação, **negrito**, *itálico*, | tabela |. Colar do Word ou do Excel mantém tabelas e listas; Ctrl+Shift+V cola só o texto.',
};

/**
 * opts: {id, labelledBy, describedBy (ids; nas anotações a dica também é falada), more (fim da dica), html, rows, maxlength, onInput, onSelect, onOpenLink(id), onMode}.
 * Devolve o campo: html (igual ao de entrada enquanto ninguém mexeu), text, format, insert…
 */
export function contentField(ctx, { id, labelledBy, html = '', rows = 14, maxlength, describedBy, more = '', onInput = () => {}, onSelect = () => {}, onOpenLink = null, onMode = () => {} }) {
  const box = h('div', { class: 'conteudo-envoltorio' });
  const hint = h('p', { class: 'dica', id: nextId('dica') });
  let rich = null;
  let area = null;
  let original = html;
  let touched = false;
  let disabled = false;
  const isRich = () => ctx.prefs.contentFormatted !== false;

  function make(value) {
    original = value;
    touched = false;
    if (rich) { rich.destroy(); rich = null; }
    area = null;
    hint.textContent = `${HINT[isRich() ? 'rich' : 'markup']}${more ? ` ${more}` : ''}`;
    if (isRich()) {
      rich = new RichEditor({ html: value, id, labelledBy, describedBy: describedBy && `${hint.id} ${describedBy}`.trim(), spellcheck: ctx.prefs.spellcheck, lang: ctx.prefs.spellLang, rows, onInput: () => { touched = true; onInput(); }, onSelect, onOpenLink });
      rich.setDisabled(disabled);
      box.replaceChildren(rich.dom);
      return;
    }
    // Sem aria-describedby: ao receber o foco, o leitor de tela fala só o nome do campo.
    area = h('textarea', { id, 'aria-labelledby': labelledBy, 'aria-describedby': describedBy ? `${hint.id} ${describedBy}`.trim() : undefined, class: 'campo-conteudo', rows: String(rows), maxlength, spellcheck: ctx.prefs.spellcheck ? 'true' : 'false', lang: ctx.prefs.spellLang });
    area.value = htmlToText(value);
    area.disabled = disabled;
    attachRichPaste(area);
    area.addEventListener('input', () => { touched = true; onInput(); onSelect(); });
    area.addEventListener('keyup', onSelect);
    area.addEventListener('click', onSelect);
    area.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === 'b' || k === 'i') { e.preventDefault(); api.format(k === 'b' ? 'bold' : 'italic'); }
    });
    box.replaceChildren(area);
  }

  const table = menuButton({ label: 'Tabela', className: 'botao secundario pequeno', items: () => rich.tableItems() });
  const modeBtn = h('button', { type: 'button', class: 'botao secundario pequeno', onclick: () => {
    const value = api.html;
    const wasTouched = touched;
    ctx.savePrefs({ contentFormatted: !isRich() });
    make(value);
    touched = wasTouched;
    paintTools();
    onMode();
    onSelect();
    announce(isRich() ? 'O campo mostra a formatação' : 'O campo mostra a marcação');
    modeBtn.focus();
  } }, 'Editar marcação');
  const tools = h('div', { class: 'conteudo-ferramentas' }, table, modeBtn);
  function paintTools() { table.hidden = !isRich(); modeBtn.setAttribute('aria-pressed', String(!isRich())); }

  const api = {
    el: box,
    hint,
    tools,
    get rich() { return Boolean(rich); },
    get control() { return rich ? rich.view.dom : area; },
    get html() { return !touched ? original : rich ? rich.html === rich.original ? original : rich.html : textToHtml(area.value); },
    get text() { return rich ? htmlToText(api.html) : area.value; },
    get empty() { return !api.text.trim(); },
    /** Troca o conteúdo (veio de outro computador), sem contar como edição. */
    set(value) { if (rich) { original = value; touched = false; rich.setHtml(value); } else { original = value; touched = false; const v = htmlToText(value); if (area.value !== v) area.value = v; } },
    focus() { if (rich) rich.focus(); else area.focus(); },
    setDisabled(off) { disabled = off; if (rich) rich.setDisabled(off); else area.disabled = off; for (const b of tools.querySelectorAll('button')) b.disabled = off; },
    active() { return rich ? rich.active() : activeFormats(area.value, area.selectionStart); },
    format(kind) {
      if (rich) { rich.format(kind); return; }
      const r = applyFormat(area.value, area.selectionStart, area.selectionEnd, kind);
      area.focus();
      // setRangeText mantém o desfazer do navegador em mais casos que trocar o value inteiro.
      area.setSelectionRange(0, area.value.length);
      area.setRangeText(r.text, 0, area.value.length, 'preserve');
      area.setSelectionRange(r.start, r.end);
      touched = true;
      onInput();
      onSelect();
      announce(r.applied ? FORMAT_NAMES[kind] : `${FORMAT_NAMES[kind]} removido`);
    },
    selected() { return rich ? rich.selectedText() : area.value.slice(area.selectionStart, area.selectionEnd); },
    /** Marcação no lugar do cursor, em linha própria. */
    insert(md) {
      if (rich) { rich.focus(); rich.insert(md); return; }
      const start = area.selectionStart;
      const before = area.value.slice(0, start);
      const after = area.value.slice(area.selectionEnd);
      area.focus();
      area.setRangeText(`${before && !before.endsWith('\n') ? '\n' : ''}${md}${after && !after.startsWith('\n') ? '\n' : ''}`, start, area.selectionEnd, 'end');
      touched = true;
      onInput();
    },
    insertLink(noteId, title) {
      if (rich) { rich.focus(); rich.insertLink(noteId, title); return; }
      const sel = api.selected();
      area.focus();
      area.setRangeText(noteLinkMd(noteId, sel.trim() || title), area.selectionStart, area.selectionEnd, 'end');
      touched = true;
      onInput();
    },
    destroy() { if (rich) rich.destroy(); },
  };
  make(html);
  paintTools();
  return api;
}

/** O campo já com rótulo, botões e dica, para as janelas de anotação e descrição. */
export function labelledField(ctx, label, opts) {
  const id = nextId('campo');
  const name = h('label', { for: id, id: `${id}-r` }, label);
  const field = contentField(ctx, { id, labelledBy: name.id, ...opts });
  name.addEventListener('click', () => field.focus());
  return { field, el: h('div', { class: 'campo' }, name, field.hint, field.el, field.tools) };
}
