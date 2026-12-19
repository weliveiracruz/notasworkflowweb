// Notas Workflow Web - tarefas dentro da nota (seção Tarefas, abaixo do Conteúdo).
// Cada tarefa é uma caixa de marcar com o texto como rótulo. Com o foco na caixa:
// F2 edita, Delete exclui (com Desfazer) e Ctrl+Shift+Seta para cima/baixo muda a ordem.
// Nova tarefa só pelo botão da nota (sem atalho). Nota em Concluído: não desmarca, e o botão
// Nova tarefa fica desativado (aria-disabled: continua no Tab e diz por que está desativado).

import { h, nextId } from './dom.js';
import { taskProgress, MAX_TASK } from '../core/model.js';
import { announce, announceError } from './announce.js';
import { menuButton } from './dialogs.js';
import { showUndo } from './actions.js';

const DONE_RULE_UNCHECK = 'A nota está em Concluído. Para desmarcar uma tarefa, mova a nota para outro status.';
const DONE_RULE_ADD = 'Nova tarefa está desativada porque a nota está em Concluído. Para incluir uma tarefa, mova a nota para outro status.';

export function tasksSection(ctx, noteId, { beforeChange = () => {} } = {}) {
  const { store } = ctx;
  const headingId = nextId('tarefas');
  const heading = h('h3', { id: headingId, class: 'tarefas-titulo' });
  const list = h('ul', { class: 'lista-tarefas', 'aria-labelledby': headingId });
  const section = h('section', { class: 'tarefas', 'aria-labelledby': headingId }, heading, list);
  const newBtnHelpId = nextId('dica');
  // Descrição do botão desativado (aria-describedby aceita elemento oculto).
  const newBtnHelp = h('span', { id: newBtnHelpId, hidden: true }, 'Desativado: a nota está em Concluído.');
  const newBtn = h('button', { type: 'button', class: 'botao secundario' }, 'Nova tarefa');
  const help = newBtnHelp;
  let adding = false; // campo "Nova tarefa" aberto
  let editing = -1; // tarefa em edição (F2)

  const note = () => store.getNote(noteId);
  const tasks = () => (note() && note().tasks) || [];
  const isDone = () => Boolean(note() && note().laneId === 'done');

  function paintHeading() {
    const { done, total } = taskProgress(note());
    heading.textContent = total ? `Tarefas, ${done} de ${total} ${total === 1 ? 'concluída' : 'concluídas'}` : 'Tarefas';
  }

  function boxAt(i) {
    return list.querySelector(`input[type="checkbox"][data-i="${i}"]`);
  }

  /** Redesenha a lista. focus: índice da tarefa, 'novo' (campo Nova tarefa) ou null. */
  function render(focus = null) {
    paintNewBtn();
    const items = tasks();
    section.hidden = !items.length && !adding;
    paintHeading();
    list.replaceChildren(...items.map((t, i) => taskItem(t, i)));
    if (adding) list.append(newItem());
    if (focus === 'novo') { const f = list.querySelector('.tarefa-nova input'); if (f) f.focus(); }
    else if (typeof focus === 'number') {
      const target = editing === focus ? list.querySelector('.tarefa-edicao input') : boxAt(Math.min(focus, items.length - 1));
      if (target) target.focus();
      else newBtn.focus();
    }
  }

  function taskItem(t, i) {
    const id = nextId('tarefa');
    if (editing === i) {
      const input = h('input', { type: 'text', id, value: t.text, maxlength: MAX_TASK, autocomplete: 'off', lang: 'pt-BR', spellcheck: 'true' });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); saveEdit(i, input.value); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editing = -1; render(i); announce('Edição cancelada'); }
      });
      input.addEventListener('blur', () => { if (editing === i && input.isConnected) saveEdit(i, input.value, false); });
      return h('li', { class: 'tarefa tarefa-edicao' }, h('label', { for: id }, `Editar tarefa ${i + 1}`), input);
    }
    const box = h('input', { type: 'checkbox', id, checked: t.done, dataset: { i: String(i) } });
    box.addEventListener('change', () => toggle(i, box));
    box.addEventListener('keydown', (e) => onKey(e, i));
    const actions = menuButton({
      label: '',
      ariaLabel: `Ações da tarefa ${t.text}`,
      className: 'botao icone-so pequeno',
      iconName: 'more',
      items: () => [
        { label: 'Editar…', action: () => startEdit(i) },
        { label: 'Subir uma posição', disabled: i === 0, action: () => move(i, -1) },
        { label: 'Descer uma posição', disabled: i === tasks().length - 1, action: () => move(i, 1) },
        { label: 'Excluir', action: () => remove(i) },
      ],
    });
    return h('li', { class: `tarefa${t.done ? ' tarefa-feita' : ''}` },
      h('div', { class: 'opcao' }, box, h('label', { for: id }, t.text)), actions);
  }

  function newItem() {
    const id = nextId('tarefa');
    const input = h('input', { type: 'text', id, maxlength: MAX_TASK, autocomplete: 'off', lang: 'pt-BR', spellcheck: 'true' });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) { closeNew(); return; }
        try {
          beforeChange();
          store.addTask(noteId, text);
          announce(`Tarefa incluída: ${text}`);
          render('novo'); // abre outro campo vazio para a próxima
        } catch (err) { announceError(err.message); }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeNew();
      }
    });
    return h('li', { class: 'tarefa tarefa-nova' }, h('label', { for: id }, 'Nova tarefa'), input,
      h('p', { class: 'dica' }, 'Enter inclui e abre outra; Enter com o campo vazio ou Esc fecha.'));
  }

  function closeNew() {
    adding = false;
    render();
    newBtn.focus();
  }

  function toggle(i, box) {
    const t = tasks()[i];
    if (!t) return;
    if (!box.checked && isDone()) {
      box.checked = true;
      announceError(DONE_RULE_UNCHECK);
      return;
    }
    try {
      beforeChange();
      store.toggleTask(noteId, i, box.checked);
      const open = tasks().filter((x) => !x.done).length;
      announce(box.checked ? (open ? `Concluída: ${t.text}` : `Concluída: ${t.text}. Todas as tarefas concluídas`) : `Reaberta: ${t.text}`);
      render(i);
    } catch (err) {
      box.checked = t.done;
      announceError(err.message);
    }
  }

  function onKey(e, i) {
    // Dentro da nota (janela), o aviso Desfazer fica atrás: Ctrl+Z na tarefa desfaz aqui mesmo.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      const r = store.undo();
      if (r) { if (r.failed) announceError(r.label); else announce(r.label); } else announce('Nada para desfazer');
      render(Math.min(i, Math.max(0, tasks().length - 1)));
      return;
    }
    if (e.key === 'F2') { e.preventDefault(); startEdit(i); }
    else if (e.key === 'Delete') { e.preventDefault(); remove(i); }
    else if (e.ctrlKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      e.stopPropagation();
      move(i, e.key === 'ArrowUp' ? -1 : 1);
    }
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
    try {
      if (text && text !== (tasks()[i] || {}).text) {
        beforeChange();
        store.renameTask(noteId, i, text);
        announce(`Tarefa renomeada para ${text}`);
      } else if (!text) announceError('A tarefa não pode ficar vazia. O texto anterior foi mantido.');
    } catch (err) { announceError(err.message); }
    render(refocus ? i : null);
  }

  function remove(i) {
    const t = tasks()[i];
    if (!t) return;
    beforeChange();
    store.deleteTask(noteId, i);
    announce(`Tarefa excluída: ${t.text}. Ctrl+Z desfaz`);
    showUndo(ctx, `Tarefa excluída: ${t.text}.`);
    render(tasks().length ? Math.min(i, tasks().length - 1) : null);
    if (!tasks().length) newBtn.focus();
  }

  function move(i, step) {
    beforeChange();
    const to = store.moveTask(noteId, i, step);
    if (to === -1) { announce(step < 0 ? 'Já é a primeira tarefa' : 'Já é a última tarefa'); return; }
    announce(`Posição ${to + 1} de ${tasks().length}`);
    render(to);
  }

  /** Nota em Concluído: botão desativado (o texto oculto entra no nome só nesse caso). */
  function paintNewBtn() {
    const off = isDone();
    if (off) { newBtn.setAttribute('aria-disabled', 'true'); newBtn.setAttribute('aria-describedby', newBtnHelpId); }
    else { newBtn.removeAttribute('aria-disabled'); newBtn.removeAttribute('aria-describedby'); }
    if (off && adding) { adding = false; }
  }

  newBtn.addEventListener('click', () => {
    if (isDone()) { announceError(DONE_RULE_ADD); return; }
    adding = true;
    render('novo');
  });

  render();
  return {
    section,
    newBtn,
    help,
    /** Mudou por fora (outro computador, status): redesenha sem perder o foco. */
    refresh() {
      const active = document.activeElement;
      if (active && section.contains(active) && (active.closest('.tarefa-nova') || active.closest('.tarefa-edicao')) && !isDone()) { paintHeading(); paintNewBtn(); return; }
      const i = active && active.dataset && active.dataset.i !== undefined && section.contains(active) ? Number(active.dataset.i) : null;
      render(i);
    },
    setDisabled(off) {
      newBtn.disabled = off;
      for (const el of section.querySelectorAll('input, button')) el.disabled = off;
    },
  };
}
