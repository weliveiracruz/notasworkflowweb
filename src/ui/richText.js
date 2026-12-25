// Notas Workflow Web - campo de texto com a marcação leve: colar com formatação (tabelas, listas,
// títulos e negrito do Word, Excel, páginas e e-mails) e Ctrl+B / Ctrl+I. Usado pelo editor
// das notas e pelas anotações de Pessoas. Ctrl+Shift+V (Cmd+Shift+V) cola só o texto.

import { isRichHtml, pasteHtmlToText, tsvToTable, applyFormat, FORMAT_NAMES } from '../core/markup.js';
import { announce } from './announce.js';

export function attachRichPaste(textarea) {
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
    announce(describePaste(out));
  });
}

/** O que foi colado, em marcação: "Tabela colada: 4 linhas e 3 colunas…". */
export function describePaste(out) {
  const tables = out.split('\n').reduce((acc, l, i, all) => {
    if (/^\| ?---/.test(l) && i > 0) acc.push({ cols: (l.match(/---/g) || []).length, rows: 1 + all.slice(i + 1).findIndex((x) => !/^\|/.test(x)) });
    return acc;
  }, []);
  if (tables.length === 1) {
    const t = tables[0];
    const rows = t.rows > 0 ? t.rows : out.split('\n').filter((l) => /^\|/.test(l)).length - 1;
    return `Tabela colada: ${rows} ${rows === 1 ? 'linha' : 'linhas'} e ${t.cols} ${t.cols === 1 ? 'coluna' : 'colunas'}, contando o cabeçalho.`;
  }
  return tables.length > 1 ? `Colado com formatação: ${tables.length} tabelas.` : 'Colado com formatação.';
}

/** Ctrl+B e Ctrl+I (Cmd no Mac) no campo; onChange depois de aplicar. */
export function attachFormatKeys(textarea, onChange) {
  textarea.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || e.altKey || e.shiftKey) return;
    const kind = e.key === 'b' || e.key === 'B' ? 'bold' : e.key === 'i' || e.key === 'I' ? 'italic' : null;
    if (!kind) return;
    e.preventDefault();
    const r = applyFormat(textarea.value, textarea.selectionStart, textarea.selectionEnd, kind);
    textarea.setSelectionRange(0, textarea.value.length);
    textarea.setRangeText(r.text, 0, textarea.value.length, 'preserve');
    textarea.setSelectionRange(r.start, r.end);
    announce(r.applied ? FORMAT_NAMES[kind] : `${FORMAT_NAMES[kind]} removido`);
    if (onChange) onChange();
  });
}
