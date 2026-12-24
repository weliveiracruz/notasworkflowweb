// Notas Workflow Web - Próxima conversa: a seção na página da pessoa (assuntos com caixa de marcar
// e Encerrar conversa) e a janela Assunto para uma pessoa, aberta de qualquer tela.

import { h, nextId, icon, focusEl } from './dom.js';
import { announce, announceError } from './announce.js';
import { modal } from './dialogs.js';
import { showUndo } from './actions.js';
import { lineList } from './line-list.js';
import { MAX_TASK } from '../core/model.js';
import { listPeople, todayLocal, dayLong } from '../core/people.js';
import { annotationDialog } from './views/people.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "desde 10 de março; adiado 2 vezes" (o ano só aparece quando não é o atual). */
function sinceText(t) {
  const day = t.since ? dayLong(t.since).replace(` de ${todayLocal().slice(0, 4)}`, '') : '';
  return [day ? `desde ${day}` : '', t.later >= 2 ? `adiado ${t.later} vezes` : ''].filter(Boolean).join('; ');
}

export function agendaSection(ctx, personId, { onClosed }) {
  const { store } = ctx;
  const headingId = 'pessoa-proxima-conversa';
  const heading = h('h2', { id: headingId });
  const empty = h('p', { class: 'vazio' }, 'Nada anotado para a próxima conversa.');
  const closeBtn = h('button', { type: 'button', class: 'botao primario', id: 'encerrar-conversa' }, 'Encerrar conversa');
  const items = () => { const p = store.getPerson(personId); return (p && p.agenda) || []; };
  const lines = lineList(ctx, {
    label: 'Assuntos para a próxima conversa', one: 'assunto', One: 'Assunto', newLabel: 'Novo assunto', items,
    note: sinceText,
    add: (text) => store.addTopic(personId, text, todayLocal()),
    rename: (i, text) => store.renameTopic(personId, i, text),
    remove: (i) => store.deleteTopic(personId, i),
    move: (i, step) => store.moveTopic(personId, i, step),
    toggle: (i, on) => {
      store.toggleTopic(personId, i, on);
      const left = items().filter((t) => !t.done).length;
      announce(`${on ? 'Conversado' : 'Ainda não conversado'}. ${left ? `${left === 1 ? 'Falta' : 'Faltam'} ${plural(left, 'assunto', 'assuntos')}` : 'Não falta nenhum assunto'}`);
    },
    changed: paint,
  });
  const section = h('section', { class: 'cartao-secao', 'aria-labelledby': headingId }, heading, empty, lines.list, h('div', { class: 'linha-botoes' }, lines.newBtn, closeBtn));

  function paint() {
    const list = items();
    heading.textContent = `Próxima conversa (${list.length})`;
    empty.hidden = list.length > 0 || !lines.list.hidden;
    closeBtn.hidden = !list.some((t) => t.done);
  }
  closeBtn.addEventListener('click', async () => {
    const person = store.getPerson(personId);
    const talked = items().filter((t) => t.done);
    if (!person || !talked.length) return;
    let left = 0;
    const saved = await annotationDialog(ctx, person, null, {
      draft: {
        title: `Encerrar conversa com ${person.name}`,
        text: `## Assuntos conversados\n\n${talked.map((t) => `- ${t.text}`).join('\n')}\n\n`,
        save: (fields) => { const r = store.closeTalk(personId, fields); left = r.left; return r.annotation; },
      },
    });
    if (!saved) { announce('A conversa continua aberta. Nada mudou'); focusEl(closeBtn); return; }
    lines.refresh();
    paint();
    const rest = left ? `${plural(left, 'assunto ficou', 'assuntos ficaram')} para a próxima.` : 'Nenhum assunto ficou para a próxima.';
    announce(`Conversa registrada. ${rest}`);
    showUndo(ctx, `Conversa registrada. ${rest}`);
    onClosed(saved);
  });
  paint();
  return { section, refresh() { section.hidden = !store.getPerson(personId); lines.refresh(); paint(); } };
}

/** Escolhe a pessoa, digita uma linha e Enter. Resolve com o id da pessoa, ou undefined. */
export function topicDialog(ctx, { preset = null } = {}) {
  const { store } = ctx;
  return modal({
    title: 'Assunto para uma pessoa',
    className: 'janela-assunto',
    build(close) {
      const whoId = nextId('campo');
      const textId = nextId('campo');
      const errId = nextId('erro');
      const people = listPeople(store.people);
      const who = h('select', { id: whoId, required: true, 'aria-describedby': errId }, h('option', { value: '' }, people.length ? 'Escolha a pessoa' : 'Nenhuma pessoa cadastrada'),
        ...people.map((p) => h('option', { value: p.id }, p.squad ? `${p.name} (${p.squad})` : p.name)));
      who.value = people.some((p) => p.id === preset) ? preset : '';
      const text = h('input', { id: textId, type: 'text', maxlength: MAX_TASK, autocomplete: 'off', lang: 'pt-BR', spellcheck: 'true', required: true, 'aria-describedby': errId });
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const fail = (el, msg) => {
        err.hidden = false;
        err.replaceChildren(icon('warn'), ` ${msg}`);
        for (const x of [who, text]) if (x === el) x.setAttribute('aria-invalid', 'true'); else x.removeAttribute('aria-invalid');
        el.focus();
        announceError(msg);
      };
      const form = h('form', { onsubmit: (e) => {
        e.preventDefault();
        if (!who.value) { fail(who, 'Escolha a pessoa.'); return; }
        if (!text.value.trim()) { fail(text, 'Digite o assunto.'); return; }
        try {
          store.addTopic(who.value, text.value, todayLocal());
          announce(`Assunto incluído para ${store.getPerson(who.value).name}`);
          close(who.value);
        } catch (ex) { fail(text, ex.message); }
      } },
      h('div', { class: 'campo' }, h('label', { for: whoId }, 'Pessoa (obrigatório)'), who),
      h('div', { class: 'campo' }, h('label', { for: textId }, 'Assunto (obrigatório)'), text, err),
      h('div', { class: 'janela-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        h('button', { type: 'submit', class: 'botao primario' }, 'Incluir')));
      return { body: form, initialFocus: who.value ? text : who };
    },
  });
}
