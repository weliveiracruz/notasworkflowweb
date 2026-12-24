// Notas Workflow Web - lista de linhas curtas com o mesmo teclado das tarefas da nota: o campo de
// incluir continua aberto para várias seguidas; F2 altera, Delete exclui, Ctrl+Shift+Setas muda a
// ordem e Ctrl+Z (o de toda a ferramenta) desfaz. Usada em Próxima conversa e em O que se espera de cada nível.

import { h, nextId, focusEl } from './dom.js';
import { MAX_TASK } from '../core/model.js';
import { announce, announceError } from './announce.js';
import { menuButton } from './dialogs.js';
import { showUndo } from './actions.js';

/**
 * cfg: {label, one, One, newLabel, fem, items(), add(texto), rename(i, texto), remove(i), move(i, passo),
 * toggle(i, marcado) (opcional: com caixas de marcar), note(item), added(texto), changed()}.
 */
export function lineList(ctx, cfg) {
  const list = h('ul', { class: 'lista-tarefas', 'aria-label': cfg.label });
  const newBtn = h('button', { type: 'button', class: 'botao secundario' }, cfg.newLabel);
  const end = cfg.fem ? 'a' : 'o';
  let adding = false;
  let editing = -1;
  const changed = () => { if (cfg.changed) cfg.changed(); };

  function render(focus = null) {
    const items = cfg.items();
    if (editing >= items.length) editing = -1;
    list.replaceChildren(...items.map(row));
    if (adding) list.append(newRow());
    list.hidden = !items.length && !adding;
    if (focus === 'novo') { const f = list.querySelector('.tarefa-nova input'); if (f) f.focus(); }
    else if (typeof focus === 'number') focusEl((editing === focus ? list.querySelector('.tarefa-edicao input') : target(Math.min(focus, items.length - 1))) || newBtn);
  }
  /** Onde fica o foco de cada linha: a caixa de marcar ou o botão de ações. */
  function target(i) {
    const li = list.querySelector(`li[data-i="${i}"]`);
    return li ? li.querySelector('input[type="checkbox"], button') : null;
  }

  function row(t, i) {
    const id = nextId('linha');
    if (editing === i) {
      const input = h('input', { type: 'text', id, value: t.text, maxlength: MAX_TASK, autocomplete: 'off', lang: 'pt-BR', spellcheck: 'true' });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); saveEdit(i, input.value); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editing = -1; render(i); announce('Edição cancelada'); }
      });
      input.addEventListener('blur', () => { if (editing === i && input.isConnected) saveEdit(i, input.value, false); });
      return h('li', { class: 'tarefa tarefa-edicao', dataset: { i: String(i) } }, h('label', { for: id }, `Alterar ${cfg.one} ${i + 1}`), input);
    }
    const extra = cfg.note ? cfg.note(t) : '';
    const noteId = extra ? nextId('dica') : null;
    let main;
    if (cfg.toggle) {
      const box = h('input', { type: 'checkbox', id, checked: t.done, 'aria-describedby': noteId || undefined });
      box.addEventListener('change', () => { act(() => cfg.toggle(i, box.checked)); render(i); changed(); });
      main = h('div', { class: 'opcao' }, box, h('label', { for: id }, t.text));
    } else main = h('span', { class: 'linha-texto' }, t.text);
    const li = h('li', { class: `tarefa${t.done ? ' tarefa-feita' : ''}`, dataset: { i: String(i) } }, main,
      extra ? h('span', { id: noteId, class: 'tarefa-nota' }, extra) : null,
      menuButton({
        label: '', ariaLabel: `Ações d${end} ${cfg.one} ${t.text}`, className: 'botao icone-so pequeno', iconName: 'more',
        items: () => [
          { label: 'Alterar…', action: () => startEdit(i) },
          { label: 'Subir uma posição', disabled: i === 0, action: () => move(i, -1) },
          { label: 'Descer uma posição', disabled: i === cfg.items().length - 1, action: () => move(i, 1) },
          { label: 'Excluir', action: () => remove(i) },
        ],
      }));
    li.addEventListener('keydown', (e) => onKey(e, i));
    return li;
  }

  function newRow() {
    const id = nextId('linha');
    const input = h('input', { type: 'text', id, maxlength: MAX_TASK, autocomplete: 'off', lang: 'pt-BR', spellcheck: 'true' });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) { closeNew(); return; }
        if (!act(() => cfg.add(text))) return;
        announce(`${cfg.One} incluíd${end}: ${text}`);
        render('novo');
        changed();
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeNew(); }
    });
    return h('li', { class: 'tarefa tarefa-nova' }, h('label', { for: id }, cfg.newLabel), input,
      h('p', { class: 'dica' }, `Enter inclui e abre outr${end}; Enter com o campo vazio ou Esc fecha.`));
  }
  function closeNew() { adding = false; render(); newBtn.focus(); }
  function act(fn) { try { fn(); return true; } catch (e) { announceError(e.message); return false; } }

  function onKey(e, i) {
    if (e.target.closest('[role="menu"]')) return;
    if (e.key === 'F2') { e.preventDefault(); startEdit(i); }
    else if (e.key === 'Delete') { e.preventDefault(); remove(i); }
    else if (e.ctrlKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); move(i, e.key === 'ArrowUp' ? -1 : 1); }
  }
  function startEdit(i) {
    editing = i;
    render(i);
    const input = list.querySelector('.tarefa-edicao input');
    if (input) input.select();
  }
  function saveEdit(i, value, refocus = true) {
    editing = -1;
    const text = value.trim();
    const before = (cfg.items()[i] || {}).text;
    if (!text) announceError(`O texto não pode ficar vazio. O anterior foi mantido.`);
    else if (text !== before && act(() => cfg.rename(i, text))) announce(`Alterad${end} para ${text}`);
    render(refocus ? i : null);
    changed();
  }
  function remove(i) {
    const t = cfg.items()[i];
    if (!t || !act(() => cfg.remove(i))) return;
    announce(`${cfg.One} excluíd${end}: ${t.text}. Ctrl+Z desfaz`);
    showUndo(ctx, `${cfg.One} excluíd${end}: ${t.text}.`);
    const n = cfg.items().length;
    render(n ? Math.min(i, n - 1) : null);
    changed();
    if (!n) newBtn.focus();
  }
  function move(i, step) {
    const to = cfg.move(i, step);
    if (to === -1) { announce(step < 0 ? `Já é ${end} primeir${end}` : `Já é ${end} últim${end}`); return; }
    announce(`Posição ${to + 1} de ${cfg.items().length}`);
    render(to);
  }

  newBtn.addEventListener('click', () => { adding = true; render('novo'); });
  render();
  return {
    list,
    newBtn,
    target,
    /** Mudou por fora: redesenha com o foco no lugar; não mexe enquanto se digita uma linha. */
    refresh() {
      const a = document.activeElement;
      const inside = a && list.contains(a);
      if (inside && a.closest('.tarefa-nova, .tarefa-edicao')) return;
      const li = inside ? a.closest('li[data-i]') : null;
      render(li ? Number(li.dataset.i) : null);
    },
  };
}
