// Notas Workflow Web - Pessoas: a lista do time (#/pessoas) e a tela de cada pessoa
// (#/pessoas/<id>) com Cadastro, Cadernos vinculados e Anotações. Sempre permissivo: só o nome
// e o texto da anotação são obrigatórios; nome repetido salva e avisa.

import { unknownHint, withUnknown } from '../unknown.js';
import { cleanBirthday, birthdayLong } from '../../core/birthdays.js';
import { unknownValue } from '../../core/unknown.js';
import { h, nextId, icon, focusEl, highlighted } from '../dom.js';
import { announce, announceError } from '../announce.js';
import { modal, confirmDialog, newNotebookDialog } from '../dialogs.js';
import { showUndo } from '../actions.js';
import { labelledField } from '../contentField.js';
import { renderCatalog, catalogDialog, savedMessage } from './catalogs.js';
import { searchAnnotations, annotationExcerpt } from '../../core/annotation-types.js';
import { terms, MAX_RESULTS } from '../../core/search.js';
import { openTopics } from '../../core/agenda.js';
import { renderCandidates, candidateHref } from './candidates.js';
import { renderExpectations, growthSection } from './expectations.js';
import { agendaSection } from '../agenda.js';
import { typeField, annotationHistory, annotationTitle } from '../annotations.js';
import { renderAnnotationTypes } from './annotation-types.js';
import { companyCounts, companyText } from '../../core/catalogs.js';
import { textToHtml } from '../../core/markup.js';
import { MAX_NAME, MAX_CONTENT } from '../../core/model.js';
import {
  listPeople, sortAnnotations, fieldValues, PERSON_FIELDS, PERSON_FIELD_NAMES, NO_SQUAD, todayLocal, dayLong, isDay,
  PERSON_KINDS, DEFAULT_PERSON_KIND, personKindName, BIRTHDAY_ERROR,
} from '../../core/people.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const SHOW_LABEL = { active: 'Pessoas ativas', archived: 'Pessoas arquivadas', all: 'Todas as pessoas', topics: 'Pessoas com assuntos pendentes' };

// ---- janela do cadastro (Nova pessoa e Alterar) ------------------------------------------------

/** Resolve com a pessoa salva, ou undefined se cancelou. */
export function personDialog(ctx, person = null, { kind = DEFAULT_PERSON_KIND } = {}) {
  const { store } = ctx;
  return modal({
    title: person ? `Alterar ${person.name}` : 'Nova pessoa',
    className: 'janela-pessoa',
    build(close) {
      const inputs = {};
      const lists = {};
      const errId = nextId('erro');
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const fields = ['name', ...PERSON_FIELDS].map((key) => {
        const id = nextId('campo');
        const listId = key === 'name' ? null : nextId('sugestoes');
        const input = h('input', {
          id, type: 'text', maxlength: MAX_NAME, autocomplete: 'off', spellcheck: key === 'nivel' ? 'false' : 'true', lang: 'pt-BR',
          value: person ? person[key] || '' : '', list: listId || undefined,
          'aria-describedby': key === 'name' ? errId : undefined, required: key === 'name' ? true : undefined,
        });
        inputs[key] = input;
        const label = h('label', { for: id }, PERSON_FIELD_NAMES[key], key === 'name' ? ' (obrigatório)' : '');
        const parts = [label, input];
        if (key === 'name') parts.push(err);
        // Sugere os squads e cargos cadastrados (o Papel, os papéis do squad; o Nível, os
        // níveis do cargo) e os valores já usados no time. Dá para digitar outro valor.
        if (listId) { const dl = h('datalist', { id: listId }); lists[key] = dl; parts.push(dl); }
        if (key === 'nivel') parts.push(h('p', { class: 'dica' }, 'Número ou nome, por exemplo 3 ou Sênior.'));
        return h('div', { class: 'campo' }, ...parts);
      });
      // Tipo de pessoa, logo depois do Nome: Time, Pares e parceiros, Mentor ou Mentorado.
      const kindId = nextId('campo');
      const current = person ? person.kind || DEFAULT_PERSON_KIND : kind;
      const kindSel = h('select', { id: kindId }, ...PERSON_KINDS.map(([id, name]) => h('option', { value: id, selected: id === current }, name)));
      fields.splice(1, 0, h('div', { class: 'campo' }, h('label', { for: kindId }, 'Tipo de pessoa'), kindSel, unknownHint(person, 'kind', kindSel)));
      // Aniversário: só dia e mês; o ano, se vier, não é guardado.
      const bdayId = nextId('campo');
      const bdayHint = nextId('dica');
      const bdayErrId = nextId('erro');
      const bdayErr = h('p', { id: bdayErrId, class: 'erro-campo', hidden: true });
      const bday = h('input', { id: bdayId, type: 'text', maxlength: 40, autocomplete: 'off', spellcheck: 'false', value: (person && person.birthday) || '', 'aria-describedby': `${bdayHint} ${bdayErrId}` });
      fields.push(h('div', { class: 'campo' }, h('label', { for: bdayId }, 'Aniversário (dia e mês)'), bday,
        h('p', { id: bdayHint, class: 'dica' }, 'Por exemplo, 10/03. O ano não é guardado.'), unknownHint(person, 'birthday', bday), bdayErr));
      const fill = (key) => {
        const values = store.suggestionsFor(key, { squad: inputs.squad.value, cargo: inputs.cargo.value });
        lists[key].replaceChildren(...values.map((v) => h('option', { value: v })));
      };
      for (const key of PERSON_FIELDS) fill(key);
      inputs.squad.addEventListener('input', () => fill('papel'));
      inputs.cargo.addEventListener('input', () => fill('nivel'));
      const form = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          const values = {};
          for (const [k, el] of Object.entries(inputs)) values[k] = el.value;
          values.kind = kindSel.value;
          if (!values.name.trim()) {
            err.hidden = false;
            err.replaceChildren(icon('warn'), ' Digite o nome da pessoa');
            inputs.name.setAttribute('aria-invalid', 'true');
            inputs.name.focus();
            announceError('Digite o nome da pessoa');
            return;
          }
          values.birthday = bday.value;
          const badDate = bday.value.trim() && !cleanBirthday(bday.value);
          bdayErr.hidden = !badDate;
          if (badDate) {
            bdayErr.replaceChildren(icon('warn'), ` ${BIRTHDAY_ERROR}`);
            bday.setAttribute('aria-invalid', 'true');
            bday.focus();
            announceError(BIRTHDAY_ERROR);
            return;
          }
          const r = person ? store.updatePerson(person.id, values) : store.createPerson(values);
          if (r.duplicate) announceError('Já existe outra pessoa com este nome');
          close(r.person);
        },
      },
      ...fields,
      h('div', { class: 'janela-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        h('button', { type: 'submit', class: 'botao primario' }, 'Salvar')));
      return { body: form, initialFocus: () => { inputs.name.select(); return inputs.name; } };
    },
  });
}

// ---- janela "Vincular cadernos" -----------------------------------------------------------

function linkDialog(ctx, person) {
  return linkNotebooksDialog(ctx, {
    title: `Vincular cadernos a ${person.name}`,
    ids: ctx.store.getPerson(person.id).notebookIds,
    save: (ids) => ctx.store.setLinkedNotebooks(person.id, ids),
  });
}

/** Janela de cadernos com caixas de marcar (pessoa ou projeto). save(ids) → {added, removed}. */
export function linkNotebooksDialog(ctx, { title, ids, save }) {
  const { store } = ctx;
  return modal({
    title,
    className: 'janela-vincular',
    build(close) {
      const checked = new Set(ids);
      const area = h('div', { class: 'grupos-cadernos' });
      let focusId = null;
      function paint() {
        const groups = [
          ...store.folders.map((f) => [`Pasta ${f.name}`, store.notebooksIn(f.id)]),
          ['Cadernos sem pasta', store.notebooksIn(null)],
        ].filter(([, list]) => list.length);
        if (!groups.length) { area.replaceChildren(h('p', { class: 'vazio' }, 'Ainda não há cadernos. Use Novo caderno.')); return; }
        area.replaceChildren(...groups.map(([legend, list]) => h('fieldset', { class: 'grupo-cadernos' },
          h('legend', {}, legend),
          ...list.map((nb) => {
            const id = nextId('caderno');
            const box = h('input', { type: 'checkbox', id, checked: checked.has(nb.id), dataset: { notebookId: nb.id } });
            box.addEventListener('change', () => { if (box.checked) checked.add(nb.id); else checked.delete(nb.id); });
            return h('div', { class: 'caixa' }, box, h('label', { for: id }, nb.name));
          }))));
        if (focusId) { const el = area.querySelector(`input[data-notebook-id="${CSS.escape(focusId)}"]`); focusId = null; if (el) el.focus(); }
      }
      paint();
      const first = () => area.querySelector('input') || newBtn;
      const newBtn = h('button', {
        type: 'button', class: 'botao secundario',
        onclick: async () => {
          const nb = await newNotebookDialog(ctx);
          if (!nb) return;
          checked.add(nb.id); // o caderno criado já vem marcado
          focusId = nb.id;
          paint();
        },
      }, 'Novo caderno…');
      const form = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          const r = save([...checked]);
          const parts = [];
          if (r.added) parts.push(`${plural(r.added, 'caderno vinculado', 'cadernos vinculados')}`);
          if (r.removed) parts.push(`${plural(r.removed, 'caderno desvinculado', 'cadernos desvinculados')}`);
          announce(parts.length ? parts.join(', ') : 'Nenhuma mudança nos cadernos');
          close(r);
        },
      },
      h('p', { class: 'dica' }, 'Marque um ou mais cadernos. O vínculo é só uma referência: o caderno e as notas continuam onde estão.'),
      area,
      h('div', { class: 'linha-botoes' }, newBtn),
      h('div', { class: 'janela-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        h('button', { type: 'submit', class: 'botao primario' }, 'Salvar')));
      return { body: form, initialFocus: first };
    },
  });
}

// ---- editor de anotação -------------------------------------------------------------------

/**
 * Abre a anotação (ou uma nova, criada só quando houver texto). Esc salva e fecha.
 * person null: janela Nova anotação de qualquer tela, com o campo Pessoa (combobox) no topo;
 * draft {title, text, save}: já começa com um texto e só salva no botão Salvar (Encerrar conversa).
 * preset escolhe a pessoa de antemão (na tela dela). Trocar a pessoa depois de salvo move a anotação.
 */
export function annotationDialog(ctx, person, annotation = null, { onChange, preset = null, draft = null } = {}) {
  const { store } = ctx;
  const choose = !person;
  let current = annotation;
  let cancelHook = null;
  let stop = null;
  return modal({
    title: draft ? draft.title : choose ? 'Nova anotação' : (annotation ? `Anotação de ${person.name}` : `Nova anotação: ${person.name}`),
    className: 'janela-anotacao',
    build(close) {
      const dateId = nextId('campo');
      const errId = nextId('erro');
      const whoId = nextId('campo');
      const whoErrId = nextId('erro');
      const whoHintId = nextId('dica');
      const dateInput = h('input', { id: dateId, type: 'date', value: current ? current.date : todayLocal(), required: true });
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const status = h('p', { class: 'situacao' });
      const start = draft ? textToHtml(draft.text) : current ? current.content : '';
      const { field: text, el: textBox } = labelledField(ctx, 'Texto', {
        html: start, rows: 12, maxlength: MAX_CONTENT, describedBy: errId, more: draft ? 'Salvar registra a conversa; Esc cancela.' : 'Salva sozinho; Esc salva e fecha.',
        onInput: () => { err.hidden = true; text.control.removeAttribute('aria-invalid'); schedule(); },
        onOpenLink: (id) => { done(); if (ctx.store.getNote(id)) ctx.openNote(id); },
      });
      const kind = typeField(ctx, 'people', current ? current.type : '', () => commit());

      // Campo Pessoa: só na janela aberta de qualquer tela.
      const who = choose ? h('select', { id: whoId, required: true, 'aria-describedby': `${whoHintId} ${whoErrId}` }) : null;
      const whoErr = h('p', { id: whoErrId, class: 'erro-campo', hidden: true });
      const label = (p) => (p.squad ? `${p.name} (${p.squad})` : p.name);
      function fillPeople() {
        const keep = who.value || preset || '';
        const list = listPeople(store.people);
        // Uma pessoa arquivada que já recebeu esta anotação continua na lista até a troca.
        const mine = current && !list.some((p) => p.id === current.personId) ? store.getPerson(current.personId) : null;
        who.replaceChildren(h('option', { value: '' }, list.length ? 'Escolha a pessoa' : 'Nenhuma pessoa cadastrada'),
          ...[...list, ...(mine ? [mine] : [])].map((p) => h('option', { value: p.id }, label(p))));
        who.value = [...who.options].some((o) => o.value === keep) ? keep : '';
      }
      const personId = () => (choose ? who.value : person.id);
      const failWho = (msg) => {
        whoErr.hidden = false;
        whoErr.replaceChildren(icon('warn'), ` ${msg}`);
        who.setAttribute('aria-invalid', 'true');
        who.focus();
        announceError(msg);
      };
      let timer = null;
      const paintStatus = (text, ok = true) => status.replaceChildren(icon(ok ? 'check' : 'warn'), ` ${text}`);
      function commit() {
        clearTimeout(timer);
        timer = null;
        if (draft) return; // só no botão Salvar
        const date = isDay(dateInput.value) ? dateInput.value : null;
        if (!current) {
          if (text.empty) return; // sem texto, a anotação não é criada
          if (!personId()) { paintStatus('Escolha a pessoa para salvar', false); return; }
          current = store.createAnnotation(personId(), { date: date || todayLocal(), content: text.html, type: kind.value });
          if (onChange) onChange(current);
        } else {
          const before = current;
          current = store.updateAnnotation(current.id, { content: text.html, type: kind.value, ...(date ? { date } : {}) });
          if (onChange && current !== before) onChange(current);
        }
        paintStatus('Salva automaticamente');
      }
      const schedule = () => { if (draft) return; clearTimeout(timer); timer = setTimeout(commit, 300); paintStatus('Alterações não salvas…'); };
      dateInput.addEventListener('change', () => {
        if (!isDay(dateInput.value)) return;
        // Trocar a data reposiciona a anotação na lista, sem tirar o foco daqui.
        commit();
        if (current) announce(`Data: ${dayLong(dateInput.value)}`);
      });
      if (choose) {
        fillPeople();
        who.addEventListener('change', () => {
          whoErr.hidden = true;
          who.removeAttribute('aria-invalid');
          if (!who.value) return;
          const p = store.getPerson(who.value);
          if (current && current.personId !== who.value) {
            current = store.updateAnnotation(current.id, { personId: who.value });
            if (onChange) onChange(current);
            announce(`Anotação movida para ${p.name}`);
          } else commit();
        });
        // Lista viva: pessoa cadastrada (aqui, em outra aba ou em outro computador) aparece; arquivada some.
        stop = store.on((c) => { if (!c || !/^annotations/.test(c.type)) fillPeople(); });
      }
      const done = () => {
        if (draft) {
          if (text.empty) {
            err.hidden = false;
            err.replaceChildren(icon('warn'), ' Escreva o texto da anotação, ou cancele.');
            text.control.setAttribute('aria-invalid', 'true');
            text.focus();
            announceError('Escreva o texto da anotação, ou cancele.');
            return;
          }
          close(draft.save({ date: isDay(dateInput.value) ? dateInput.value : todayLocal(), content: text.html, type: kind.value }));
          return;
        }
        if (choose && !who.value && !text.empty) {
          clearTimeout(timer);
          failWho('Escolha a pessoa para salvar a anotação, ou apague o texto para fechar sem salvar.');
          return;
        }
        commit();
        if (stop) stop();
        if (choose && current) announce(`Anotação salva para ${store.getPerson(current.personId).name}`);
        close(current);
      };
      // Esc (cancel) também salva e fecha.
      const form = h('form', { onsubmit: (e) => { e.preventDefault(); done(); } },
        choose ? h('div', { class: 'campo' },
          h('label', { for: whoId }, 'Pessoa (obrigatório)'),
          h('p', { id: whoHintId, class: 'dica' }, 'Digite a primeira letra do nome para pular até ela.'),
          who, whoErr) : null,
        h('div', { class: 'campo' }, h('label', { for: dateId }, 'Data'), dateInput),
        kind.field,
        textBox, err,
        status,
        h('div', { class: 'janela-botoes' }, draft ? h('button', { type: 'button', class: 'botao secundario', onclick: () => cancelHook() }, 'Cancelar') : null,
          h('button', { type: 'submit', class: 'botao primario' }, draft ? 'Salvar' : 'Fechar')));
      cancelHook = draft ? async () => {
        if (text.html !== start && !await confirmDialog({ title: 'Descartar a anotação?', message: 'O que você escreveu aqui não foi salvo. Os assuntos continuam na lista.', confirmLabel: 'Descartar', cancelLabel: 'Continuar escrevendo', danger: true })) return;
        close(undefined);
      } : done;
      return { body: form, initialFocus: choose && !who.value ? who : text };
    },
    onCancel: () => { if (cancelHook) cancelHook(); },
  });
}

// ---- tela -------------------------------------------------------------------------------------

/**
 * Foco depois de fechar uma janela. O Safari devolve o foco ao elemento de antes da janela um
 * pouco depois; se ele foi redesenhado enquanto a janela estava aberta, o foco cairia no corpo
 * da página. Põe o foco agora e o devolve se ele cair no corpo logo em seguida.
 */
export function focusAfterDialog(find) {
  const put = () => { const el = find(); if (el) focusEl(el); return el; };
  if (!put()) return;
  const fix = () => { const a = document.activeElement; if (!a || a === document.body || !a.isConnected) put(); };
  setTimeout(fix, 0);
  setTimeout(fix, 60);
  requestAnimationFrame(() => requestAnimationFrame(fix));
}

/** Antes de redesenhar: como achar de novo o controle que estava com o foco. */
export function focusKey(root) {
  const a = document.activeElement;
  if (!a || a === document.body || !root.contains(a)) return null;
  const row = a.closest('[data-person-id], [data-annotation-id], [data-project-id], [data-candidate-id]');
  return {
    id: a.id || null,
    label: a.getAttribute('aria-label') || null,
    text: a.textContent,
    tag: a.tagName,
    row: row ? row.dataset.personId || row.dataset.annotationId || row.dataset.projectId || row.dataset.candidateId : null,
  };
}

/** Depois de redesenhar: devolve o foco ao mesmo controle (ou à mesma linha), sem rolar a tela. */
export function refocus(root, key) {
  if (!key || (document.activeElement && root.contains(document.activeElement) && document.activeElement !== document.body)) return;
  const all = [...root.querySelectorAll('a, button, input, select, textarea, [contenteditable="true"], [tabindex]')];
  const el = (key.id && root.querySelector(`#${CSS.escape(key.id)}`))
    || (key.label && all.find((x) => x.getAttribute('aria-label') === key.label))
    || all.find((x) => x.tagName === key.tag && x.textContent === key.text && !x.getAttribute('aria-label'))
    || (key.row && root.querySelector(`[data-person-id="${CSS.escape(key.row)}"] a, [data-annotation-id="${CSS.escape(key.row)}"] button, [data-project-id="${CSS.escape(key.row)}"] a, [data-candidate-id="${CSS.escape(key.row)}"] a`));
  if (el) focusEl(el, { preventScroll: true });
}

export function renderPeople(ctx, main, params, arg) {
  if (arg === 'squads') return renderCatalog(ctx, main, 'squad');
  if (arg === 'cargos') return renderCatalog(ctx, main, 'cargo');
  if (arg === 'empresas') return renderCatalog(ctx, main, 'company');
  if (arg === 'candidatos') return renderCandidates(ctx, main, params);
  if (arg === 'expectativas') return renderExpectations(ctx, main, params.get('cargo'));
  if (arg === 'tipos') return renderAnnotationTypes(ctx, main, 'people');
  if (arg) return renderPerson(ctx, main, arg);
  const { store } = ctx;
  const state = { show: params.get('mostrar') || 'active', squad: params.get('squad') || '', kind: params.get('tipo') };
  const headingId = 'pessoas-titulo';
  const showId = nextId('campo');
  const squadId = nextId('campo');
  const showSel = h('select', { id: showId },
    h('option', { value: 'active' }, 'Ativas'), h('option', { value: 'archived' }, 'Arquivadas'), h('option', { value: 'all' }, 'Todas'), h('option', { value: 'topics' }, 'Com assuntos pendentes'));
  showSel.value = ['active', 'archived', 'all', 'topics'].includes(state.show) ? state.show : 'active';
  const kindId = nextId('campo');
  const kindSel = h('select', { id: kindId }, h('option', { value: '' }, 'Todos'), ...PERSON_KINDS.map(([id, name]) => h('option', { value: id }, name)));
  // Abre sempre em Time; os outros tipos aparecem ao escolher aqui.
  kindSel.value = state.kind === 'todos' ? '' : PERSON_KINDS.some(([id]) => id === state.kind) ? state.kind : DEFAULT_PERSON_KIND;
  const squadSel = h('select', { id: squadId });
  const filters = () => ({ show: showSel.value, squad: squadSel.value, kind: kindSel.value });
  const newBtn = h('button', { type: 'button', class: 'botao primario', id: 'nova-pessoa' }, icon('plus'), ' Nova pessoa');
  const candidatesBtn = h('button', { type: 'button', class: 'botao secundario', id: 'abrir-candidatos', onclick: () => ctx.navigate('#/pessoas/candidatos') }, 'Candidatos');
  const area = h('div', { class: 'area-pessoas' });
  const summary = h('p', { class: 'resumo-squad', id: 'resumo-squad', hidden: true });

  function fillSquads() {
    const cur = squadSel.value || state.squad;
    squadSel.replaceChildren(h('option', { value: '' }, 'Todas'),
      // Os squads cadastrados (mesmo sem ninguém ainda) e os escritos nas pessoas.
      ...fieldValues([...store.squads.map((s) => ({ squad: s.name })), ...store.people], 'squad').map((s) => h('option', { value: s }, s)),
      h('option', { value: NO_SQUAD }, 'Sem squad'));
    squadSel.value = cur;
    if (squadSel.value !== cur) squadSel.value = '';
  }

  /** Com um tipo ou squad escolhido: quantas pessoas (e, no squad, de quais empresas) a tabela mostra. */
  function squadSummary(list) {
    if (!squadSel.value && !kindSel.value) return '';
    const squad = squadSel.value === NO_SQUAD ? 'Sem squad' : squadSel.value;
    const who = [kindSel.value ? personKindName(kindSel.value) : '', squad].filter(Boolean).join(', ');
    const n = list.length;
    if (!n) return `${who}: nenhuma pessoa.`;
    return `${who}: ${n} ${n === 1 ? 'pessoa' : 'pessoas'}.${squad ? ` Empresas: ${companyText(companyCounts(list))}.` : ''}`;
  }

  // Buscar nas anotações: com texto, a tabela mostra as anotações das pessoas dos filtros.
  const qId = nextId('campo');
  const qInput = h('input', { id: qId, type: 'search', autocomplete: 'off', lang: 'pt-BR' });
  let found = null;
  function searchNow() {
    const people = new Map(listPeople(store.people, filters()).map((p) => [p.id, p]));
    const pool = sortAnnotations(store.annotations.filter((a) => people.has(a.personId)), true);
    const list = searchAnnotations(pool, qInput.value, (a) => people.get(a.personId).name);
    return { list, people, who: new Set(list.map((a) => a.personId)).size };
  }
  const foundText = () => (found.list.length
    ? `${plural(found.list.length, 'anotação encontrada', 'anotações encontradas')}, de ${plural(found.who, 'pessoa', 'pessoas')}`
    : 'Nenhuma anotação encontrada com estes filtros');
  const openBtn = (annId) => area.querySelector(`button[data-annotation-id="${CSS.escape(annId)}"]`);
  function paintFound() {
    found = searchNow();
    summary.hidden = false;
    const extra = found.list.length - MAX_RESULTS;
    summary.textContent = `${foundText()}.${extra > 0 ? ` Mostrando as ${MAX_RESULTS} mais recentes; ${extra} ficaram de fora.` : ''}`;
    if (!found.list.length) { area.replaceChildren(); return; }
    area.replaceChildren(h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-anotacoes' },
      h('caption', {}, `Anotações encontradas, ${found.list.length}`),
      h('thead', {}, h('tr', {}, ...['Pessoa', 'Data', 'Trecho', 'Ações'].map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
      h('tbody', {}, ...found.list.slice(0, MAX_RESULTS).map((a) => {
        const p = found.people.get(a.personId);
        const ex = annotationExcerpt(a, qInput.value);
        return h('tr', { dataset: { annotationId: a.id } }, h('th', { scope: 'row' }, p.name), h('td', {}, annotationTitle(a)), h('td', {}, highlighted(ex.text, ex.marks)),
          h('td', { class: 'col-acoes' }, h('button', { type: 'button', class: 'botao texto', dataset: { annotationId: a.id }, 'aria-label': `Abrir anotação de ${p.name}, ${annotationTitle(a)}`, onclick: () => openFound(a, p) }, 'Abrir')));
      })))));
  }
  async function openFound(a, p) {
    const order = found.list.map((x) => x.id);
    await annotationDialog(ctx, p, store.getAnnotation(a.id));
    paint();
    focusAfterDialog(() => openBtn(a.id) || (found && found.list.length ? openBtn(found.list[Math.min(order.indexOf(a.id), found.list.length - 1, MAX_RESULTS - 1)].id) : qInput));
  }
  function clearSearch() {
    qInput.value = '';
    paint();
    focusEl(qInput);
    announce(`Busca limpa. ${plural(listPeople(store.people, filters()).length, 'pessoa', 'pessoas')} na lista`);
  }
  let qTimer = null;
  qInput.addEventListener('input', () => {
    paint();
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { if (qInput.isConnected) announce(found ? foundText() : 'Busca limpa'); }, 500);
  });
  qInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { const b = found && area.querySelector('button[data-annotation-id]'); if (b) { e.preventDefault(); b.focus(); } }
    if (e.key === 'Escape' && qInput.value) { e.preventDefault(); e.stopPropagation(); clearTimeout(qTimer); clearSearch(); }
  });
  area.addEventListener('keydown', (e) => {
    if (!found || e.altKey || e.ctrlKey || e.metaKey) return;
    const all = [...area.querySelectorAll('button[data-annotation-id]')];
    const i = all.indexOf(document.activeElement);
    if (i === -1) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); (all[i + 1] || all[i]).focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (all[i - 1] || qInput).focus(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clearSearch(); }
  });

  function paint(focus = null) {
    fillSquads();
    if (terms(qInput.value).length) { paintFound(); return; }
    found = null;
    const list = listPeople(store.people, filters());
    summary.textContent = squadSummary(list);
    summary.hidden = !summary.textContent;
    if (!list.length) {
      area.replaceChildren(h('p', { class: 'vazio' }, store.people.length ? 'Nenhuma pessoa com estes filtros.' : 'Nenhuma pessoa cadastrada. Use Nova pessoa.'));
    } else {
      const rows = list.map((p) => {
        const count = store.linkedNotebooks(p.id).length;
        const link = h('a', { href: `#/pessoas/${encodeURIComponent(p.id)}`, class: 'pessoa-nome', dataset: { personId: p.id } }, p.name);
        const edit = h('button', { type: 'button', class: 'botao texto', 'aria-label': `Alterar ${p.name}`, onclick: () => edit_(p) }, 'Alterar');
        const toggle = p.archivedAt
          ? h('button', { type: 'button', class: 'botao texto', 'aria-label': `Reativar ${p.name}`, onclick: () => reactivate(p) }, 'Reativar')
          : h('button', { type: 'button', class: 'botao texto', 'aria-label': `Arquivar ${p.name}`, onclick: () => archive(p) }, 'Arquivar');
        const tr = h('tr', { dataset: { personId: p.id } },
          h('th', { scope: 'row' }, link, p.archivedAt ? h('span', { class: 'etiqueta-pessoa' }, ' arquivada') : '', openTopics(p) ? h('span', { class: 'cartao-tarefas' }, `${plural(openTopics(p), 'assunto', 'assuntos')} para a próxima conversa`) : ''),
          h('td', {}, personKindName(p.kind)), h('td', {}, p.cargo), h('td', {}, p.nivel), h('td', {}, p.papel), h('td', {}, p.squad), h('td', {}, p.empresa),
          h('td', { class: 'col-data' }, p.birthday || (unknownValue(p, 'birthday') ? `não reconhecido: ${unknownValue(p, 'birthday')}` : '—')),
          h('td', {}, String(count)),
          h('td', { class: 'col-acoes' }, edit, ' ', toggle));
        tr.addEventListener('keydown', (e) => {
          if (e.key === 'F2' && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); edit_(p); }
        });
        return tr;
      });
      const caption = `${SHOW_LABEL[showSel.value]}, ${list.length}`;
      area.replaceChildren(h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-pessoas' },
        h('caption', {}, caption),
        h('thead', {}, h('tr', {}, ...['Nome', 'Tipo', 'Cargo', 'Nível', 'Papel', 'Squad', 'Empresa', 'Aniversário', 'Cadernos', 'Ações'].map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
        h('tbody', {}, ...rows))));
    }
    if (focus) {
      const el = typeof focus === 'string' ? area.querySelector(`a[data-person-id="${CSS.escape(focus)}"]`) : null;
      focusEl(el || (focus === 'new' ? newBtn : el) || newBtn);
    }
  }

  const linkOf = (id) => area.querySelector(`a[data-person-id="${CSS.escape(id)}"]`);

  async function edit_(p) {
    const i = listPeople(store.people, filters()).findIndex((x) => x.id === p.id);
    const saved = await personDialog(ctx, store.getPerson(p.id));
    if (!saved) return;
    // Mudou de tipo ou de squad e saiu do filtro: avisa, e o foco vai para quem ficou no lugar.
    const rest = listPeople(store.people, filters());
    const gone = !rest.some((x) => x.id === saved.id);
    announce(gone ? `${saved.name} salva. Não aparece com os filtros atuais` : `${saved.name} salva`);
    paint();
    const near = gone ? rest[Math.min(Math.max(i, 0), rest.length - 1)] : saved;
    focusAfterDialog(() => (near && linkOf(near.id)) || newBtn);
  }
  function archive(p) {
    // Sem pergunta: arquivar não apaga nada e pode ser desfeito.
    const visible = listPeople(store.people, filters()).map((x) => x.id);
    const i = visible.indexOf(p.id);
    store.archivePerson(p.id);
    announce(`${p.name} arquivada`);
    showUndo(ctx, `${p.name} arquivada.`);
    const after = listPeople(store.people, filters()).map((x) => x.id);
    const next = after.includes(p.id) ? p.id : after[Math.min(i, after.length - 1)];
    paint(next || 'new');
  }
  function reactivate(p) {
    store.reactivatePerson(p.id);
    announce(`${p.name} reativada`);
    const after = listPeople(store.people, filters()).map((x) => x.id);
    paint(after.includes(p.id) ? p.id : after[0] || 'new');
  }

  newBtn.addEventListener('click', async () => {
    // Com um tipo no filtro, a pessoa nova já vem com ele escolhido.
    const saved = await personDialog(ctx, null, { kind: kindSel.value || undefined });
    if (!saved) return;
    announce(`${saved.name} cadastrada`);
    // Para a pessoa nova aparecer, mostra as ativas do tipo dela se algum filtro a escondesse.
    if (!listPeople(store.people, filters()).some((x) => x.id === saved.id)) { showSel.value = 'active'; squadSel.value = ''; kindSel.value = saved.kind; }
    paint();
    focusAfterDialog(() => linkOf(saved.id));
  });
  showSel.addEventListener('change', () => { paint(); if (found) announce(foundText()); });
  squadSel.addEventListener('change', () => {
    paint();
    // Escolheu um squad: diz na hora quantas pessoas e de quais empresas.
    if (summary.textContent) announce(summary.textContent);
  });

  kindSel.addEventListener('change', () => {
    paint();
    announce(summary.textContent || `Todos os tipos: ${plural(listPeople(store.people, filters()).length, 'pessoa', 'pessoas')}.`);
  });

  // Novo squad e Novo cargo, ao lado de Nova pessoa; as telas Squads e Cargos pelos links.
  const squadsLink = h('a', { href: '#/pessoas/squads' });
  const cargosLink = h('a', { href: '#/pessoas/cargos' });
  const companiesLink = h('a', { href: '#/pessoas/empresas' });
  const typesLink = h('a', { href: '#/pessoas/tipos' });
  const paintLinks = () => {
    squadsLink.textContent = `Squads (${store.squads.length})`;
    cargosLink.textContent = `Cargos (${store.cargos.length})`;
    companiesLink.textContent = `Empresas (${store.companies.length})`;
    typesLink.textContent = `Tipos de anotação (${store.annotationTypes('people').length})`;
  };
  paintLinks();
  const catalogButton = (kind, id, text) => {
    const btn = h('button', { type: 'button', class: 'botao secundario', id }, icon('plus'), ` ${text}`);
    btn.addEventListener('click', async () => {
      const saved = await catalogDialog(ctx, kind);
      if (!saved) return;
      paintLinks();
      // A janela da empresa já anunciou (criada, ou já existia).
      if (kind !== 'company') announce(savedMessage(ctx, kind, saved, true));
    });
    return btn;
  };
  const newSquadBtn = catalogButton('squad', 'novo-squad', 'Novo squad');
  const newCargoBtn = catalogButton('cargo', 'novo-cargo', 'Novo cargo');
  const newCompanyBtn = catalogButton('company', 'nova-empresa', 'Nova empresa');

  main.replaceChildren(
    h('h1', { tabindex: '-1', id: headingId }, 'Pessoas'),
    h('div', { class: 'linha-botoes' }, newBtn, candidatesBtn, newSquadBtn, newCargoBtn, newCompanyBtn),
    h('p', { class: 'cadastros' }, 'Cadastros: ', squadsLink, ' · ', cargosLink, ' · ', companiesLink, ' · ', typesLink),
    h('div', { class: 'filtros-busca filtros-linha' },
      h('div', { class: 'campo' }, h('label', { for: kindId }, 'Tipo de pessoa'), kindSel),
      h('div', { class: 'campo' }, h('label', { for: showId }, 'Mostrar'), showSel),
      h('div', { class: 'campo' }, h('label', { for: squadId }, 'Squad'), squadSel),
      h('div', { class: 'campo' }, h('label', { for: qId }, 'Buscar nas anotações'), qInput)),
    summary,
    area);
  paint();
  return {
    title: 'Pessoas',
    update(change) {
      const key = focusKey(main);
      paintLinks();
      paint();
      refocus(main, key);
    },
  };
}

function renderPerson(ctx, main, id) {
  const { store } = ctx;
  const h1 = h('h1', { tabindex: '-1', id: 'pessoa-titulo' });
  const archivedNote = h('p', { class: 'aviso-arquivada' });
  const cadastro = h('section', { class: 'cartao-secao', 'aria-labelledby': 'pessoa-cadastro' });
  const cadernos = h('section', { class: 'cartao-secao', 'aria-labelledby': 'pessoa-cadernos' });
  const anotacoes = h('section', { class: 'cartao-secao', 'aria-labelledby': 'pessoa-anotacoes' });
  const growth = growthSection(ctx, id);
  const agenda = agendaSection(ctx, id, {
    onClosed: (a) => { paintAnotacoes(); focusAfterDialog(() => history.target(a.id)); },
    onChange: () => {},
  });

  const person = () => store.getPerson(id);

  function paintHeader() {
    const p = person();
    h1.textContent = p ? p.name : 'Pessoa não encontrada';
    archivedNote.hidden = !(p && p.archivedAt);
    archivedNote.textContent = p && p.archivedAt ? 'Pessoa arquivada' : '';
  }

  function paintCadastro() {
    const p = person();
    if (!p) { cadastro.replaceChildren(); return; }
    const editBtn = h('button', { type: 'button', class: 'botao secundario', onclick: async () => {
      const saved = await personDialog(ctx, person());
      if (!saved) return;
      announce(`${saved.name} salva`);
      paintAll();
      focusAfterDialog(() => cadastro.querySelector('button'));
    } }, 'Alterar');
    const toggle = p.archivedAt
      ? h('button', { type: 'button', class: 'botao secundario', onclick: () => { store.reactivatePerson(id); announce(`${p.name} reativada`); paintAll(); focusEl(cadastro.querySelector('button:last-of-type')); } }, 'Reativar')
      : h('button', { type: 'button', class: 'botao secundario', onclick: () => { store.archivePerson(id); announce(`${p.name} arquivada`); showUndo(ctx, `${p.name} arquivada.`); paintAll(); focusEl(cadastro.querySelector('button:last-of-type')); } }, 'Arquivar');
    const dl = h('dl', { class: 'cadastro' },
      h('dt', {}, 'Tipo de pessoa'), h('dd', {}, ...withUnknown(p, 'kind', personKindName(p.kind))),
      ...PERSON_FIELDS.flatMap((k) => [h('dt', {}, PERSON_FIELD_NAMES[k]), h('dd', {}, p[k] || '—')]),
      h('dt', {}, 'Aniversário'), h('dd', {}, ...withUnknown(p, 'birthday', birthdayLong(p.birthday) || '—')));
    const interview = store.candidateOfPerson(id);
    cadastro.replaceChildren(h('h2', { id: 'pessoa-cadastro' }, 'Cadastro'), dl, interview ? h('p', { class: 'cadastros' }, h('a', { href: candidateHref(interview.id) }, 'Ver a entrevista')) : '', h('div', { class: 'linha-botoes' }, editBtn, toggle));
  }

  function paintCadernos(focusAfter = null) {
    const p = person();
    if (!p) { cadernos.replaceChildren(); return; }
    const linkBtn = h('button', { type: 'button', class: 'botao secundario', id: 'vincular-cadernos', onclick: async () => {
      const r = await linkDialog(ctx, person());
      if (!r) return;
      paintCadernos();
      focusAfterDialog(() => cadernos.querySelector('#vincular-cadernos'));
    } }, 'Vincular cadernos…');
    const list = store.linkedNotebooks(id);
    let content;
    if (!list.length) content = h('p', { class: 'vazio' }, 'Nenhum caderno vinculado.');
    else {
      content = h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela' },
        h('caption', {}, `Cadernos vinculados, ${list.length}`),
        h('thead', {}, h('tr', {}, ...['Caderno', 'Pasta', 'Notas', 'Ações'].map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
        h('tbody', {}, ...list.map((nb, i) => {
          const folder = nb.folderId ? store.getFolder(nb.folderId) : null;
          const notes = store.notes.filter((n) => n.notebookId === nb.id).length;
          const open = h('a', { href: '#/notas', class: 'caderno-nome', dataset: { notebookId: nb.id }, onclick: (e) => {
            // Abre a tela Notas já filtrada por este caderno.
            e.preventDefault();
            ctx.savePrefs({ filter: { kind: 'notebook', id: nb.id } });
            ctx.navigate('#/notas');
          } }, nb.name);
          const unlink = h('button', { type: 'button', class: 'botao texto', 'aria-label': `Desvincular ${nb.name}`, onclick: () => {
            store.unlinkNotebook(id, nb.id);
            announce(`${nb.name} desvinculado`);
            showUndo(ctx, `${nb.name} desvinculado.`);
            const rest = store.linkedNotebooks(id);
            paintCadernos(rest[Math.min(i, rest.length - 1)] ? rest[Math.min(i, rest.length - 1)].id : 'link');
          } }, 'Desvincular');
          return h('tr', {}, h('th', { scope: 'row' }, open), h('td', {}, folder ? folder.name : '—'), h('td', {}, String(notes)), h('td', { class: 'col-acoes' }, unlink));
        }))));
    }
    cadernos.replaceChildren(h('h2', { id: 'pessoa-cadernos' }, 'Cadernos vinculados'), h('div', { class: 'linha-botoes' }, linkBtn), content);
    if (focusAfter === 'link') focusEl(linkBtn);
    else if (focusAfter) focusEl(cadernos.querySelector(`a[data-notebook-id="${CSS.escape(focusAfter)}"]`) || linkBtn);
  }

  const history = annotationHistory(ctx, {
    section: anotacoes, headingId: 'pessoa-anotacoes', area: 'people', search: true, emptyText: 'Nenhuma anotação ainda.',
    name: () => (person() || {}).name || '', list: (newest) => store.annotationsOf(id, newest),
    open: (a) => openAnnotation(a), remove: (annId) => store.deleteAnnotation(annId), focusAfter: focusAfterDialog,
  });
  const paintAnotacoes = () => { if (person()) history.paint(); else anotacoes.replaceChildren(); };

  async function openAnnotation(a) {
    const p = person();
    if (!p) return;
    const saved = await annotationDialog(ctx, p, a, { onChange: () => paintAnotacoes() });
    paintAnotacoes();
    focusAfterDialog(() => history.target(saved ? saved.id : null));
  }

  function paintAll() {
    paintHeader();
    paintCadastro();
    paintCadernos();
    growth.refresh();
    agenda.refresh();
    paintAnotacoes();
  }

  main.replaceChildren(
    h('p', { class: 'voltar' }, h('a', { href: '#/pessoas' }, 'Pessoas')),
    h1, archivedNote, cadastro, growth.section, cadernos, agenda.section, anotacoes);
  paintAll();
  const p = person();
  return {
    title: p ? p.name : 'Pessoa',
    initialFocus: h1,
    onKey(e) {
      if (e.key === 'F2' && !e.altKey && !e.ctrlKey && !e.metaKey && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        const btn = cadastro.querySelector('button');
        if (btn) btn.click();
      }
    },
    update(change) {
      // Com o editor de anotação aberto, ele mesmo redesenha a lista (onChange).
      if (document.querySelector('dialog[open]') && change && change.type === 'annotations-changed') return;
      const key = focusKey(main);
      paintAll();
      refocus(main, key);
    },
  };
}
