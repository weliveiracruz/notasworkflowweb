// Notas Workflow Web - Projetos: a lista de ideias e projetos com filtros (#/projetos), a página
// de cada projeto (#/projetos/<id>) com Cadastro, Squads, Cadernos vinculados, Notas dos
// cadernos e Anotações, e as listas Releases e Sprints (#/projetos/releases e /sprints).
// No mesmo modelo de Pessoas: só o título é obrigatório.

import { h, nextId, icon, focusEl } from '../dom.js';
import { announce, announceError } from '../announce.js';
import { modal, confirmDialog, menuButton } from '../dialogs.js';
import { showUndo, laneBadge, noteRow, noteTable } from '../actions.js';
import { safeFragment } from '../safeHtml.js';
import { attachRichPaste, attachFormatKeys } from '../richText.js';
import { linkNotebooksDialog, focusAfterDialog, focusKey, refocus } from './people.js';
import { textToHtml, htmlToText } from '../../core/markup.js';
import { MAX_NAME, MAX_TITLE, MAX_CONTENT, LANES, laneName } from '../../core/model.js';
import { formatDateTime } from '../../core/dates.js';
import { todayLocal, dayLong, isDay } from '../../core/people.js';
import { byName } from '../../core/catalogs.js';
import {
  listProjects, laneCounts, LEVELS, PRIORITY_NAMES, SIZE_NAMES, NO_SQUAD, SHOW_OPTIONS,
} from '../../core/projects.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Com muitos projetos, a tabela mostra 100 por vez (Mostrar mais), como as raias da Home.
const PAGE = 100;
const NOTES_PAGE = 20;
const LANE_ICON = { todo: 'backlog', inprogress: 'inprogress', blocked: 'blocked', done: 'done' };
const fold = (s) => String(s).trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const MS = {
  releases: { route: 'releases', Title: 'Releases', One: 'Release', one: 'release', New: 'Nova release', none: 'Sem release', field: 'release', button: 'nova-release', hint: 'Por exemplo: 2027.1 ou Release de março.' },
  sprints: { route: 'sprints', Title: 'Sprints', One: 'Sprint', one: 'sprint', New: 'Nova sprint', none: 'Sem sprint', field: 'sprint', button: 'nova-sprint', hint: 'Por exemplo: Sprint 12.' },
};

function select(id, options, value) {
  const el = h('select', { id }, ...options.map(([v, t]) => h('option', { value: v }, t)));
  el.value = value;
  return el;
}

// ---- janela Nova release / Nova sprint (e Alterar) ----------------------------------------

/** Resolve com o item salvo, ou undefined se cancelou. */
export function milestoneDialog(ctx, key, item = null) {
  const { store } = ctx;
  const M = MS[key];
  return modal({
    title: item ? `Alterar ${M.one} ${item.name}` : M.New,
    className: 'janela-cadastro',
    build(close) {
      const nameId = nextId('campo');
      const errId = nextId('erro');
      const hintId = nextId('dica');
      const input = h('input', { id: nameId, type: 'text', maxlength: MAX_NAME, autocomplete: 'off', lang: 'pt-BR', required: true, 'aria-describedby': `${hintId} ${errId}`, value: item ? item.name : '' });
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const fail = (msg) => {
        err.hidden = false;
        err.replaceChildren(icon('warn'), ` ${msg}`);
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        announceError(msg);
      };
      const form = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          if (!input.value.trim()) { fail(`Digite o nome da ${M.one}`); return; }
          try {
            if (item) {
              const r = store.updateMilestone(key, item.id, { name: input.value });
              announce(`${M.One} ${r.item.name} salva${r.projects ? `; ${plural(r.projects, 'projeto atualizado', 'projetos atualizados')}` : ''}`);
              close(r.item);
            } else {
              const r = store.createMilestone(key, { name: input.value });
              announce(r.existing ? `A ${M.one} ${r.item.name} já existe` : `${M.One} ${r.item.name} criada`);
              close(r.item);
            }
          } catch (ex) { fail(ex.message); }
        },
      },
      h('div', { class: 'campo' }, h('label', { for: nameId }, 'Nome (obrigatório)'),
        h('p', { id: hintId, class: 'dica' }, item ? `Os projetos desta ${M.one} passam a ter o nome novo.` : M.hint), input, err),
      h('div', { class: 'janela-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        h('button', { type: 'submit', class: 'botao primario' }, 'Salvar')));
      return { body: form, initialFocus: () => { input.select(); return input; } };
    },
  });
}

// ---- janela do cadastro (Nova ideia ou projeto / Alterar) -----------------------------------

/** Resolve com o projeto salvo, ou undefined se cancelou. */
export function projectDialog(ctx, project = null, { laneId = null } = {}) {
  const { store } = ctx;
  return modal({
    title: project ? `Alterar ${project.title}` : 'Nova ideia ou projeto',
    className: 'janela-projeto',
    build(close) {
      const ids = {};
      for (const k of ['title', 'desc', 'lane', 'priority', 'effort', 'impact', 'release', 'sprint', 'err', 'descHint', 'msHint']) ids[k] = nextId('campo');
      const title = h('input', { id: ids.title, type: 'text', maxlength: MAX_TITLE, autocomplete: 'off', lang: 'pt-BR', spellcheck: 'true', required: true, 'aria-describedby': ids.err, value: project ? project.title : '' });
      const err = h('p', { id: ids.err, class: 'erro-campo', hidden: true });
      const desc = h('textarea', { id: ids.desc, class: 'campo-conteudo', rows: 6, maxlength: MAX_CONTENT, lang: 'pt-BR', spellcheck: ctx.prefs.spellcheck ? 'true' : 'false', 'aria-describedby': ids.descHint });
      desc.value = project ? htmlToText(project.description) : '';
      attachRichPaste(desc);
      attachFormatKeys(desc, () => {});
      const lane = select(ids.lane, LANES.map((l) => [l.id, l.name]), project ? project.laneId : laneId || 'todo');
      const level = (id, names, v) => select(id, LEVELS.map((x) => [x, names[x]]), v);
      const priority = level(ids.priority, PRIORITY_NAMES, project ? project.priority : 'medium');
      const effort = level(ids.effort, SIZE_NAMES, project ? project.effort : 'medium');
      const impact = level(ids.impact, SIZE_NAMES, project ? project.impact : 'medium');
      // Release e sprint: as listas cadastradas em Projetos > Releases e Sprints, e "Nova…".
      const milestone = (key, id) => {
        const M = MS[key];
        const el = h('select', { id, 'aria-describedby': ids.msHint });
        const fill = (value) => {
          const names = store.milestoneNames(key);
          if (value && !names.some((n) => fold(n) === fold(value))) names.push(value);
          el.replaceChildren(h('option', { value: '' }, M.none), ...names.map((n) => h('option', { value: n }, n)));
          el.value = names.find((n) => fold(n) === fold(value || '')) || '';
        };
        fill(project ? project[M.field] : '');
        const add = h('button', {
          type: 'button', class: 'botao secundario', 'aria-label': `${M.New}…`,
          onclick: async () => {
            const item = await milestoneDialog(ctx, key);
            if (item) fill(item.name);
            el.focus();
          },
        }, icon('plus'), ` ${M.New}…`);
        return { el, add, fill };
      };
      const release = milestone('releases', ids.release);
      const sprint = milestone('sprints', ids.sprint);
      // Squads: um ou mais, os cadastrados em Pessoas > Squads.
      const chosen = new Set((project ? project.squads : []).map(fold));
      const squadBox = h('fieldset', { class: 'grupo-cadernos' });
      const paintSquads = () => {
        const names = byName(store.squads).map((s) => s.name);
        for (const s of project ? project.squads : []) if (!names.some((n) => fold(n) === fold(s))) names.push(s);
        const rows = names.map((n) => {
          const id = nextId('squad');
          const box = h('input', { type: 'checkbox', id, checked: chosen.has(fold(n)), dataset: { squad: n } });
          box.addEventListener('change', () => { if (box.checked) chosen.add(fold(n)); else chosen.delete(fold(n)); });
          return h('div', { class: 'caixa' }, box, h('label', { for: id }, n));
        });
        squadBox.replaceChildren(h('legend', {}, 'Squads'),
          ...(rows.length ? rows : [h('p', { class: 'vazio' }, 'Nenhum squad cadastrado. Cadastre em Pessoas > Squads.')]));
      };
      paintSquads();
      // Cadernos: as caixas de marcar, agrupadas por pasta.
      const nbChecked = new Set(project ? project.notebookIds : []);
      const nbGroups = [...store.folders.map((f) => [`Pasta ${f.name}`, store.notebooksIn(f.id)]), ['Cadernos sem pasta', store.notebooksIn(null)]].filter(([, l]) => l.length);
      const nbBox = h('fieldset', { class: 'grupo-cadernos' }, h('legend', {}, 'Cadernos vinculados'),
        ...(nbGroups.length ? nbGroups.map(([legend, list]) => h('div', { class: 'grupo-pasta' },
          h('p', { class: 'grupo-pasta-nome' }, legend),
          ...list.map((nb) => {
            const id = nextId('caderno');
            const box = h('input', { type: 'checkbox', id, checked: nbChecked.has(nb.id), dataset: { notebookId: nb.id } });
            box.addEventListener('change', () => { if (box.checked) nbChecked.add(nb.id); else nbChecked.delete(nb.id); });
            return h('div', { class: 'caixa' }, box, h('label', { for: id }, nb.name));
          }))) : [h('p', { class: 'vazio' }, 'Ainda não há cadernos.')]));

      const form = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          if (!title.value.trim()) {
            err.hidden = false;
            err.replaceChildren(icon('warn'), ' Digite o título da ideia ou projeto');
            title.setAttribute('aria-invalid', 'true');
            title.focus();
            announceError('Digite o título da ideia ou projeto');
            return;
          }
          const allSquads = [...byName(store.squads).map((s) => s.name), ...(project ? project.squads : [])];
          const fields = {
            title: title.value,
            description: desc.value.trim() ? textToHtml(desc.value) : '',
            laneId: lane.value,
            priority: priority.value,
            effort: effort.value,
            impact: impact.value,
            release: release.el.value,
            sprint: sprint.el.value,
            squads: [...new Set(allSquads.filter((n) => chosen.has(fold(n))))],
          };
          try {
            let saved;
            if (project) {
              const r = store.updateProject(project.id, fields);
              store.setProjectNotebooks(project.id, [...nbChecked]);
              saved = store.getProject(r.project.id);
              if (r.duplicate) announceError('Já existe outro projeto com este título');
            } else {
              const r = store.createProject({ ...fields, notebookIds: [...nbChecked] });
              saved = r.project;
              if (r.duplicate) announceError('Já existe outro projeto com este título');
            }
            close(saved);
          } catch (ex) {
            announceError(ex.message);
          }
        },
      },
      h('div', { class: 'campo' }, h('label', { for: ids.title }, 'Título (obrigatório)'), title, err),
      h('div', { class: 'campo' }, h('label', { for: ids.desc }, 'Descrição'),
        h('p', { id: ids.descHint, class: 'dica' }, 'Opcional. Marcação: ## título, - lista, **negrito**, *itálico*, | tabela |.'), desc),
      h('div', { class: 'grade-campos' },
        h('div', { class: 'campo' }, h('label', { for: ids.lane }, 'Status'), lane),
        h('div', { class: 'campo' }, h('label', { for: ids.priority }, 'Prioridade'), priority),
        h('div', { class: 'campo' }, h('label', { for: ids.effort }, 'Esforço'), effort),
        h('div', { class: 'campo' }, h('label', { for: ids.impact }, 'Impacto'), impact)),
      h('p', { id: ids.msHint, class: 'dica' }, 'Releases e sprints vêm das listas de Projetos. Use Nova… para cadastrar sem sair daqui.'),
      h('div', { class: 'grade-campos' },
        h('div', { class: 'campo' }, h('label', { for: ids.release }, 'Release alvo'), h('div', { class: 'linha-campo' }, release.el, release.add)),
        h('div', { class: 'campo' }, h('label', { for: ids.sprint }, 'Sprint'), h('div', { class: 'linha-campo' }, sprint.el, sprint.add))),
      squadBox,
      nbBox,
      h('div', { class: 'janela-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        h('button', { type: 'submit', class: 'botao primario' }, 'Salvar')));
      return { body: form, initialFocus: () => { title.select(); return title; } };
    },
  });
}

// ---- janela da anotação do projeto ---------------------------------------------------------

/** Abre a anotação (ou uma nova, criada só quando houver texto). Esc salva e fecha. */
function projectNoteDialog(ctx, project, note = null, { onChange } = {}) {
  const { store } = ctx;
  let current = note;
  let cancelHook = null;
  return modal({
    title: note ? `Anotação de ${project.title}` : `Nova anotação: ${project.title}`,
    className: 'janela-anotacao',
    build(close) {
      const dateId = nextId('campo');
      const textId = nextId('campo');
      const hintId = nextId('dica');
      const dateInput = h('input', { id: dateId, type: 'date', value: current ? current.date : todayLocal(), required: true });
      const textarea = h('textarea', { id: textId, class: 'campo-conteudo', rows: 12, maxlength: MAX_CONTENT, spellcheck: ctx.prefs.spellcheck ? 'true' : 'false', lang: ctx.prefs.spellLang, 'aria-describedby': hintId });
      textarea.value = current ? htmlToText(current.content) : '';
      const status = h('p', { class: 'situacao' });
      let timer = null;
      const paintStatus = (text) => status.replaceChildren(icon('check'), ` ${text}`);
      function commit() {
        clearTimeout(timer);
        timer = null;
        const text = textarea.value;
        const date = isDay(dateInput.value) ? dateInput.value : null;
        if (!current) {
          if (!text.trim()) return;
          current = store.createProjectNote(project.id, { date: date || todayLocal(), content: textToHtml(text) });
        } else {
          current = store.updateProjectNote(current.id, { content: textToHtml(text), ...(date ? { date } : {}) });
        }
        if (onChange) onChange(current);
        paintStatus('Salva automaticamente');
      }
      const schedule = () => { clearTimeout(timer); timer = setTimeout(commit, 300); status.replaceChildren(' Alterações não salvas…'); };
      textarea.addEventListener('input', schedule);
      attachRichPaste(textarea);
      attachFormatKeys(textarea, schedule);
      dateInput.addEventListener('change', () => { if (isDay(dateInput.value)) { commit(); if (current) announce(`Data: ${dayLong(dateInput.value)}`); } });
      const done = () => { commit(); close(current); };
      const form = h('form', { onsubmit: (e) => { e.preventDefault(); done(); } },
        h('div', { class: 'campo' }, h('label', { for: dateId }, 'Data'), dateInput),
        h('div', { class: 'campo' }, h('label', { for: textId }, 'Texto'),
          h('p', { id: hintId, class: 'dica' }, 'Marcação: ## título, - lista, **negrito**, *itálico*, | tabela |. Salva sozinho; Esc salva e fecha.'), textarea),
        status,
        h('div', { class: 'janela-botoes' }, h('button', { type: 'submit', class: 'botao primario' }, 'Fechar')));
      cancelHook = done;
      return { body: form, initialFocus: textarea };
    },
    onCancel: () => { if (cancelHook) cancelHook(); },
  });
}

// ---- tela Projetos (a lista) ----------------------------------------------------------------

export function renderProjects(ctx, main, params, arg) {
  if (arg === 'releases') return renderMilestones(ctx, main, 'releases');
  if (arg === 'sprints') return renderMilestones(ctx, main, 'sprints');
  if (arg) return renderProject(ctx, main, arg);
  const { store } = ctx;
  const saved = ctx.prefs.projectFilters || {};
  const ids = {};
  for (const k of ['show', 'lane', 'squad', 'priority', 'release', 'sprint', 'q']) ids[k] = nextId('filtro');
  const showSel = select(ids.show, Object.entries(SHOW_OPTIONS), SHOW_OPTIONS[saved.show] ? saved.show : 'active');
  const laneSel = select(ids.lane, [['', 'Todos'], ...LANES.map((l) => [l.id, l.name])], saved.lane || '');
  const prioSel = select(ids.priority, [['', 'Todas'], ...LEVELS.map((x) => [x, PRIORITY_NAMES[x]])], saved.priority || '');
  const squadSel = h('select', { id: ids.squad });
  const relSel = h('select', { id: ids.release });
  const sprSel = h('select', { id: ids.sprint });
  const qInput = h('input', { id: ids.q, type: 'search', autocomplete: 'off', lang: 'pt-BR', value: saved.q || '' });
  const want = { squad: saved.squad || '', release: saved.release || '', sprint: saved.sprint || '' };
  const newBtn = h('button', { type: 'button', class: 'botao primario', id: 'novo-projeto' }, icon('plus'), ' Nova ideia ou projeto');
  const clearBtn = h('button', { type: 'button', class: 'botao secundario', id: 'limpar-filtros' }, 'Limpar filtros');
  const cards = h('ul', { class: 'cartoes-resumo cartoes-projetos', 'aria-label': 'Projetos por status, com os filtros' });
  const area = h('div', { class: 'area-pessoas' });

  function fillSelect(el, key, options, none) {
    const cur = el.value || want[key];
    el.replaceChildren(h('option', { value: '' }, 'Todas'), ...options.map((n) => h('option', { value: n }, n)), h('option', { value: NO_SQUAD }, none));
    el.value = cur;
    if (el.value !== cur) el.value = '';
    want[key] = '';
  }
  function fillAll() {
    const squads = [...new Set([...byName(store.squads).map((s) => s.name), ...store.projects.flatMap((p) => p.squads)])];
    fillSelect(squadSel, 'squad', squads, 'Sem squad');
    squadSel.firstChild.textContent = 'Todos';
    fillSelect(relSel, 'release', store.milestoneNames('releases'), 'Sem release');
    fillSelect(sprSel, 'sprint', store.milestoneNames('sprints'), 'Sem sprint');
  }
  const filters = () => ({ show: showSel.value, lane: laneSel.value, squad: squadSel.value, priority: prioSel.value, release: relSel.value, sprint: sprSel.value, q: qInput.value });
  const save = () => ctx.savePrefs({ projectFilters: filters() });

  /** "Projetos em andamento do squad CX Analytics, 4" */
  function caption(n) {
    const f = filters();
    const parts = [f.show === 'all' ? 'Todos os projetos' : f.show === 'done' ? 'Projetos concluídos' : f.show === 'archived' ? 'Projetos arquivados' : 'Projetos ativos'];
    if (f.lane) parts.push(`em ${laneName(f.lane).toLocaleLowerCase('pt-BR')}`);
    if (f.priority) parts.push(`de prioridade ${PRIORITY_NAMES[f.priority].toLocaleLowerCase('pt-BR')}`);
    if (f.squad) parts.push(f.squad === NO_SQUAD ? 'sem squad' : `do squad ${f.squad}`);
    if (f.release) parts.push(f.release === NO_SQUAD ? 'sem release' : `da release ${f.release}`);
    if (f.sprint) parts.push(f.sprint === NO_SQUAD ? 'sem sprint' : `da sprint ${f.sprint}`);
    if (f.q.trim()) parts.push(`com “${f.q.trim()}” no título`);
    return `${parts.join(' ')}, ${n}`;
  }

  function paintCards(base) {
    // Os cartões contam por status com os outros filtros (sem o próprio filtro de status).
    cards.replaceChildren(...laneCounts(base).map(([id, name, n]) => h('li', {}, h('button', {
      type: 'button', class: `cartao-resumo cartao-resumo-${id}`, 'aria-pressed': String(laneSel.value === id),
      onclick: () => {
        laneSel.value = laneSel.value === id ? '' : id;
        if (laneSel.value === 'done' && showSel.value === 'active') showSel.value = 'done';
        shown = PAGE;
        save();
        paint();
        announce(`${caption(listProjects(store.projects, filters()).length)}`);
        focusEl(cards.querySelector(`.cartao-resumo-${id}`));
      },
    }, icon(LANE_ICON[id]), h('span', { class: 'cartao-resumo-nome' }, name, h('span', { class: 'virgula-oculta' }, ',')), h('span', { class: 'cartao-resumo-qtd' }, plural(n, 'projeto', 'projetos'))))));
  }

  let shown = PAGE;
  function paint(focus = null) {
    fillAll();
    // Uma ordenação só: os cartões usam a lista sem o filtro de status; a tabela, com ele.
    const base = listProjects(store.projects, { ...filters(), lane: '' });
    paintCards(base);
    const all = laneSel.value ? base.filter((p) => p.laneId === laneSel.value) : base;
    // O projeto que vai receber o foco precisa estar entre os mostrados.
    if (typeof focus === 'string') { const i = all.findIndex((p) => p.id === focus); if (i >= shown) shown = Math.ceil((i + 1) / PAGE) * PAGE; }
    const list = all.slice(0, shown);
    if (!list.length) {
      area.replaceChildren(h('p', { class: 'vazio' }, store.projects.length ? 'Nenhum projeto com estes filtros.' : 'Nenhuma ideia ou projeto cadastrado. Use Nova ideia ou projeto.'));
    } else {
      const rows = list.map((p) => {
        const link = h('a', { href: `#/projetos/${encodeURIComponent(p.id)}`, class: 'pessoa-nome', dataset: { projectId: p.id } }, p.title);
        const actions = menuButton({
          label: '', iconName: 'more', ariaLabel: `Ações do projeto ${p.title}`, className: 'botao icone-so pequeno',
          items: () => [
            { label: 'Abrir', action: () => ctx.navigate(`#/projetos/${encodeURIComponent(p.id)}`) },
            { label: 'Alterar…', action: () => edit(p) },
            ...LANES.filter((l) => l.id !== p.laneId).map((l) => ({ label: `Mover para ${l.name}`, action: () => moveTo(p, l.id) })),
            { label: 'Vincular cadernos…', action: () => link_(p) },
            p.archivedAt ? { label: 'Reativar', action: () => reactivate(p) } : { label: 'Arquivar', action: () => archive(p) },
          ],
        });
        const tr = h('tr', { dataset: { projectId: p.id } },
          h('th', { scope: 'row' }, link, p.archivedAt ? h('span', { class: 'etiqueta-pessoa' }, ' arquivado') : ''),
          h('td', {}, laneBadge(p.laneId)),
          h('td', {}, h('span', { class: `nivel nivel-${p.priority}` }, PRIORITY_NAMES[p.priority])),
          h('td', {}, SIZE_NAMES[p.effort]),
          h('td', {}, SIZE_NAMES[p.impact]),
          h('td', {}, p.squads.length ? p.squads.join(', ') : '—'),
          h('td', {}, p.release || '—'),
          h('td', {}, p.sprint || '—'),
          h('td', {}, String(store.projectNotebooks(p.id).length)),
          h('td', { class: 'col-acoes' }, actions));
        tr.addEventListener('keydown', (e) => {
          if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest('[role="menu"]')) return;
          if (e.key === 'F2') { e.preventDefault(); edit(p); }
          if (e.key === 'Delete' && !p.archivedAt) { e.preventDefault(); archive(p); }
        });
        return tr;
      });
      const rest = all.length - list.length;
      const more = rest > 0 ? h('div', { class: 'linha-botoes' }, h('button', {
        type: 'button', class: 'botao secundario', id: 'mostrar-mais-projetos',
        onclick: () => {
          const first = list.length;
          shown += PAGE;
          paint();
          const links = area.querySelectorAll('a[data-project-id]');
          if (links[first]) focusEl(links[first]);
          announce(`Mostrando ${Math.min(shown, all.length)} de ${all.length}`);
        },
      }, `Mostrar mais (${plural(rest, 'restante', 'restantes')})`)) : null;
      area.replaceChildren(h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-pessoas tabela-projetos' },
        h('caption', {}, `${caption(all.length)}${rest > 0 ? `; mostrando ${list.length}` : ''}`),
        h('thead', {}, h('tr', {}, ...['Título', 'Status', 'Prioridade', 'Esforço', 'Impacto', 'Squads', 'Release', 'Sprint', 'Cadernos', 'Ações'].map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
        h('tbody', {}, ...rows))), ...(more ? [more] : []));
    }
    if (focus) focusEl(linkOf(focus) || newBtn);
  }
  const linkOf = (id) => (typeof id === 'string' ? area.querySelector(`a[data-project-id="${CSS.escape(id)}"]`) : null);
  const visible = () => listProjects(store.projects, filters()).map((x) => x.id);
  /** Depois de sumir da lista (filtro): o foco vai para a linha que ficou no lugar. */
  function after(p, before) {
    const now = visible();
    const i = before.indexOf(p.id);
    return now.includes(p.id) ? p.id : now[Math.min(i, now.length - 1)] || 'new';
  }

  async function edit(p) {
    const saved_ = await projectDialog(ctx, store.getProject(p.id));
    if (!saved_) return;
    announce(`${saved_.title} salvo`);
    paint();
    focusAfterDialog(() => linkOf(saved_.id) || newBtn);
  }
  function moveTo(p, laneId) {
    const before = visible();
    store.setProjectLane(p.id, laneId);
    announce(`${p.title}: ${laneName(laneId)}`);
    showUndo(ctx, `${p.title} movido para ${laneName(laneId)}.`);
    paint(after(p, before));
  }
  async function link_(p) {
    const r = await linkNotebooksDialog(ctx, { title: `Vincular cadernos a ${p.title}`, ids: store.getProject(p.id).notebookIds, save: (list) => store.setProjectNotebooks(p.id, list) });
    if (!r) return;
    paint();
    focusAfterDialog(() => linkOf(p.id) || newBtn);
  }
  function archive(p) {
    // Sem pergunta: arquivar não apaga nada e pode ser desfeito.
    const before = visible();
    store.archiveProject(p.id);
    announce(`${p.title} arquivado`);
    showUndo(ctx, `${p.title} arquivado.`);
    paint(after(p, before));
  }
  function reactivate(p) {
    const before = visible();
    store.reactivateProject(p.id);
    announce(`${p.title} reativado`);
    paint(after(p, before));
  }

  newBtn.addEventListener('click', async () => {
    const saved_ = await projectDialog(ctx, null, { laneId: laneSel.value || null });
    if (!saved_) return;
    announce(`Ideia cadastrada: ${saved_.title}`);
    // Para o novo aparecer, limpa os filtros que o esconderiam.
    if (!visible().includes(saved_.id)) { clear(false); }
    paint();
    focusAfterDialog(() => linkOf(saved_.id) || newBtn);
  });
  function clear(talk = true) {
    showSel.value = 'active';
    for (const el of [laneSel, prioSel, squadSel, relSel, sprSel]) el.value = '';
    qInput.value = '';
    shown = PAGE;
    save();
    paint();
    if (talk) { announce(`Filtros limpos. ${caption(visible().length)}`); focusEl(clearBtn); }
  }
  clearBtn.addEventListener('click', () => clear());
  for (const el of [showSel, laneSel, prioSel, squadSel, relSel, sprSel]) {
    el.addEventListener('change', () => { shown = PAGE; save(); paint(); announce(caption(visible().length)); });
  }
  let qTimer = null;
  qInput.addEventListener('input', () => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { shown = PAGE; save(); paint(); announce(caption(visible().length)); }, 250);
  });

  const releasesLink = h('a', { href: '#/projetos/releases' });
  const sprintsLink = h('a', { href: '#/projetos/sprints' });
  const paintLinks = () => {
    releasesLink.textContent = `Releases (${store.releases.length})`;
    sprintsLink.textContent = `Sprints (${store.sprints.length})`;
  };
  paintLinks();
  const field = (id, label, el) => h('div', { class: 'campo' }, h('label', { for: id }, label), el);
  main.replaceChildren(
    h('h1', { tabindex: '-1', id: 'projetos-titulo' }, 'Projetos'),
    h('div', { class: 'linha-botoes' }, newBtn),
    h('p', { class: 'cadastros' }, 'Cadastros: ', releasesLink, ' · ', sprintsLink),
    h('div', { class: 'filtros-busca filtros-linha filtros-projetos', role: 'group', 'aria-label': 'Filtros' },
      field(ids.q, 'Buscar no título', qInput),
      field(ids.show, 'Mostrar', showSel),
      field(ids.lane, 'Status', laneSel),
      field(ids.squad, 'Squad', squadSel),
      field(ids.priority, 'Prioridade', prioSel),
      field(ids.release, 'Release', relSel),
      field(ids.sprint, 'Sprint', sprSel),
      h('div', { class: 'campo campo-botao' }, clearBtn)),
    cards,
    area);
  paint();
  return {
    title: 'Projetos',
    update() {
      const key = focusKey(main);
      paintLinks();
      paint();
      refocus(main, key);
    },
  };
}

// ---- telas Releases e Sprints ----------------------------------------------------------------

function renderMilestones(ctx, main, key) {
  const { store } = ctx;
  const M = MS[key];
  const newBtn = h('button', { type: 'button', class: 'botao primario', id: M.button }, icon('plus'), ` ${M.New}`);
  const area = h('div', { class: 'area-pessoas' });
  const rowBtn = (id) => area.querySelector(`button[data-edit="${CSS.escape(id)}"]`);

  function cell(item) {
    const list = byName(store.projectsWith(key, item.name).map((p) => ({ ...p, name: p.title })));
    if (!list.length) return h('td', {}, '0');
    const where = `na ${M.one} ${item.name}`;
    return h('td', { class: 'col-pessoas' }, h('details', { class: 'acordeao-pessoas', name: `projetos-${key}`, dataset: { itemId: item.id } },
      h('summary', {}, icon('down'), ` ${plural(list.length, 'projeto', 'projetos')}`, h('span', { class: 'visualmente-oculto' }, ` ${where}`)),
      h('ul', { class: 'lista-acordeao', 'aria-label': `Projetos ${where}` }, ...list.map((p) => h('li', {},
        h('a', { href: `#/projetos/${encodeURIComponent(p.id)}` }, p.title),
        h('span', { class: 'acordeao-extra' }, ` ${laneName(p.laneId)}`))))));
  }

  function paint(focusId = null) {
    const was = area.querySelector('details[open]');
    const openId = was ? was.dataset.itemId : null;
    const list = byName(store[key]);
    if (!list.length) area.replaceChildren(h('p', { class: 'vazio' }, `Nenhuma ${M.one} cadastrada. Use ${M.New}.`));
    else {
      area.replaceChildren(h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-pessoas' },
        h('caption', {}, `${M.Title}, ${list.length}`),
        h('thead', {}, h('tr', {}, ...['Nome', 'Projetos', 'Ações'].map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
        h('tbody', {}, ...list.map((x) => {
          const edit = h('button', { type: 'button', class: 'botao texto', 'aria-label': `Alterar ${M.one} ${x.name}`, dataset: { edit: x.id }, onclick: () => editItem(x) }, 'Alterar');
          const del = h('button', { type: 'button', class: 'botao texto perigo', 'aria-label': `Excluir ${M.one} ${x.name}`, onclick: () => remove(x) }, 'Excluir');
          const tr = h('tr', { dataset: { itemId: x.id } }, h('th', { scope: 'row' }, x.name), cell(x), h('td', { class: 'col-acoes' }, edit, ' ', del));
          tr.addEventListener('keydown', (e) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            if (e.key === 'F2') { e.preventDefault(); editItem(x); }
            if (e.key === 'Delete') { e.preventDefault(); remove(x); }
          });
          return tr;
        })))));
      if (openId) { const d = area.querySelector(`details[data-item-id="${CSS.escape(openId)}"]`); if (d) d.open = true; }
    }
    if (focusId) focusEl(rowBtn(focusId) || newBtn);
  }

  async function editItem(x) {
    const saved = await milestoneDialog(ctx, key, x);
    if (!saved) return;
    paint();
    focusAfterDialog(() => rowBtn(saved.id) || newBtn);
  }
  async function remove(x) {
    const n = store.projectsWith(key, x.name).length;
    const ok = await confirmDialog({
      title: `Excluir ${M.one}`, danger: true, confirmLabel: 'Excluir',
      message: `Excluir a ${M.one} ${x.name}?${n ? ` ${plural(n, 'projeto continua', 'projetos continuam')} com o texto “${x.name}”.` : ''}`,
    });
    if (!ok) return;
    const ids = byName(store[key]).map((y) => y.id);
    const i = ids.indexOf(x.id);
    store.deleteMilestone(key, x.id);
    announce(`${M.One} ${x.name} excluída`);
    showUndo(ctx, `${M.One} ${x.name} excluída.`);
    const rest = byName(store[key]);
    paint();
    focusAfterDialog(() => (rest[Math.min(i, rest.length - 1)] ? rowBtn(rest[Math.min(i, rest.length - 1)].id) : newBtn));
  }
  newBtn.addEventListener('click', async () => {
    const saved = await milestoneDialog(ctx, key);
    if (!saved) return;
    paint();
    focusAfterDialog(() => rowBtn(saved.id) || newBtn);
  });

  main.replaceChildren(
    h('p', { class: 'voltar' }, h('a', { href: '#/projetos' }, 'Projetos')),
    h('h1', { tabindex: '-1' }, M.Title),
    h('p', { class: 'dica' }, `As ${M.Title.toLocaleLowerCase('pt-BR')} aparecem no campo ${M.One} dos projetos. Renomear leva o nome novo para os projetos; excluir deixa o texto neles.`),
    h('div', { class: 'linha-botoes' }, newBtn),
    area);
  paint();
  return {
    title: M.Title,
    update() {
      const key_ = focusKey(main);
      paint();
      refocus(main, key_);
    },
  };
}

// ---- página do projeto ------------------------------------------------------------------------

function renderProject(ctx, main, id) {
  const { store } = ctx;
  const h1 = h('h1', { tabindex: '-1', id: 'projeto-titulo' });
  const archivedNote = h('p', { class: 'aviso-arquivada' });
  const cadastro = h('section', { class: 'cartao-secao', 'aria-labelledby': 'projeto-cadastro' });
  const squadsSec = h('section', { class: 'cartao-secao', 'aria-labelledby': 'projeto-squads' });
  const cadernos = h('section', { class: 'cartao-secao', 'aria-labelledby': 'projeto-cadernos' });
  const notas = h('section', { class: 'cartao-secao', 'aria-labelledby': 'projeto-notas' });
  const anotacoes = h('section', { class: 'cartao-secao', 'aria-labelledby': 'projeto-anotacoes' });
  let newestFirst = Boolean(ctx.prefs.annotationsNewestFirst);
  const project = () => store.getProject(id);

  function paintHeader() {
    const p = project();
    h1.textContent = p ? p.title : 'Projeto não encontrado';
    archivedNote.hidden = !(p && p.archivedAt);
    archivedNote.textContent = p && p.archivedAt ? 'Projeto arquivado' : '';
  }

  function paintCadastro(focusAfter = null) {
    const p = project();
    if (!p) { cadastro.replaceChildren(h('p', {}, h('a', { href: '#/projetos' }, 'Voltar para Projetos'))); return; }
    const editBtn = h('button', { type: 'button', class: 'botao secundario', id: 'alterar-projeto', onclick: async () => {
      const saved = await projectDialog(ctx, project());
      if (!saved) return;
      announce(`${saved.title} salvo`);
      paintAll();
      focusAfterDialog(() => cadastro.querySelector('#alterar-projeto'));
    } }, 'Alterar…');
    const toggle = p.archivedAt
      ? h('button', { type: 'button', class: 'botao secundario', id: 'arquivar-projeto', onclick: () => { store.reactivateProject(id); announce(`${p.title} reativado`); paintAll(); focusEl(cadastro.querySelector('#arquivar-projeto')); } }, 'Reativar')
      : h('button', { type: 'button', class: 'botao secundario', id: 'arquivar-projeto', onclick: () => { store.archiveProject(id); announce(`${p.title} arquivado`); showUndo(ctx, `${p.title} arquivado.`); paintAll(); focusEl(cadastro.querySelector('#arquivar-projeto')); } }, 'Arquivar');
    // Mover para…: um botão para cada um dos outros status, como nas notas.
    const moves = LANES.filter((l) => l.id !== p.laneId).map((l) => h('button', {
      type: 'button', class: 'botao secundario', dataset: { lane: l.id },
      onclick: () => {
        store.setProjectLane(id, l.id);
        announce(`Status: ${l.name}`);
        showUndo(ctx, `${p.title} movido para ${l.name}.`);
        paintAll();
        // O foco fica no grupo Mover para (no primeiro botão), perto de onde estava.
        focusEl(cadastro.querySelector('.linha-mover button') || h1);
      },
    }, icon(LANE_ICON[l.id]), ` ${l.name}`));
    const dates = [`Criado ${formatDateTime(p.createdAt).replace(/^(\d)/, 'em $1')}`, `atualizado ${formatDateTime(p.updatedAt).replace(/^(\d)/, 'em $1')}`];
    if (p.doneAt) dates.push(`concluído ${formatDateTime(p.doneAt).replace(/^(\d)/, 'em $1')}`);
    const dl = h('dl', { class: 'cadastro' },
      h('dt', {}, 'Status'), h('dd', {}, laneBadge(p.laneId)),
      h('dt', {}, 'Prioridade'), h('dd', {}, PRIORITY_NAMES[p.priority]),
      h('dt', {}, 'Esforço'), h('dd', {}, SIZE_NAMES[p.effort]),
      h('dt', {}, 'Impacto'), h('dd', {}, SIZE_NAMES[p.impact]),
      h('dt', {}, 'Release alvo'), h('dd', {}, p.release || '—'),
      h('dt', {}, 'Sprint'), h('dd', {}, p.sprint || '—'));
    cadastro.replaceChildren(
      h('h2', { id: 'projeto-cadastro' }, 'Cadastro'),
      dl,
      h('div', { class: 'descricao' }, h('h3', {}, 'Descrição'), p.description ? safeFragment(p.description, { headingShift: 3 }) : h('p', { class: 'vazio' }, 'Sem descrição.')),
      h('p', { class: 'cartao-data' }, `${dates.join(', ')}.`),
      h('div', { class: 'linha-botoes' }, editBtn, toggle),
      h('div', { class: 'linha-botoes linha-mover', role: 'group', 'aria-label': 'Mover para' }, h('span', { class: 'rotulo-grupo', 'aria-hidden': 'true' }, 'Mover para:'), ...moves));
    if (focusAfter) focusEl(cadastro.querySelector(focusAfter));
  }

  function paintSquads() {
    const p = project();
    if (!p) { squadsSec.replaceChildren(); return; }
    const items = p.squads.map((s, i) => {
      const who = byName(store.peopleWith('squad', s));
      const where = `no squad ${s}`;
      return h('li', { class: 'squad-projeto' },
        h('a', { href: '#/pessoas/squads' }, s), ' ',
        who.length ? h('details', { class: 'acordeao-pessoas', name: 'pessoas-projeto', dataset: { itemId: `sq${i}` } },
          h('summary', {}, icon('down'), ` ${plural(who.length, 'pessoa', 'pessoas')}`, h('span', { class: 'visualmente-oculto' }, ` ${where}`)),
          h('ul', { class: 'lista-acordeao', 'aria-label': `Pessoas ${where}` }, ...who.map((x) => h('li', {},
            h('a', { href: `#/pessoas/${encodeURIComponent(x.id)}` }, x.name), x.papel ? h('span', { class: 'acordeao-extra' }, ` ${x.papel}`) : null))))
          : h('span', { class: 'acordeao-extra' }, ' (sem pessoas cadastradas)'));
    });
    squadsSec.replaceChildren(h('h2', { id: 'projeto-squads' }, `Squads (${p.squads.length})`),
      items.length ? h('ul', { class: 'lista-squads' }, ...items) : h('p', { class: 'vazio' }, 'Nenhum squad. Use Alterar… para escolher.'));
  }

  function paintCadernos(focusAfter = null) {
    const p = project();
    if (!p) { cadernos.replaceChildren(); return; }
    const linkBtn = h('button', { type: 'button', class: 'botao secundario', id: 'vincular-cadernos', onclick: async () => {
      const r = await linkNotebooksDialog(ctx, { title: `Vincular cadernos a ${project().title}`, ids: project().notebookIds, save: (list) => store.setProjectNotebooks(id, list) });
      if (!r) return;
      paintCadernos();
      paintNotas();
      focusAfterDialog(() => cadernos.querySelector('#vincular-cadernos'));
    } }, 'Vincular cadernos…');
    const list = store.projectNotebooks(id);
    let content;
    if (!list.length) content = h('p', { class: 'vazio' }, 'Nenhum caderno vinculado.');
    else {
      content = h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela' },
        h('caption', {}, `Cadernos vinculados, ${list.length}`),
        h('thead', {}, h('tr', {}, ...['Caderno', 'Pasta', 'Notas', 'Ações'].map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
        h('tbody', {}, ...list.map((nb, i) => {
          const folder = nb.folderId ? store.getFolder(nb.folderId) : null;
          const n = store.notes.filter((x) => x.notebookId === nb.id).length;
          const open = h('a', { href: '#/notas', class: 'caderno-nome', dataset: { notebookId: nb.id }, onclick: (e) => {
            e.preventDefault();
            ctx.savePrefs({ filter: { kind: 'notebook', id: nb.id } });
            ctx.navigate('#/notas');
          } }, nb.name);
          const unlink = h('button', { type: 'button', class: 'botao texto', 'aria-label': `Desvincular ${nb.name}`, onclick: () => {
            store.unlinkProjectNotebook(id, nb.id);
            announce(`${nb.name} desvinculado`);
            showUndo(ctx, `${nb.name} desvinculado.`);
            const rest = store.projectNotebooks(id);
            const next = rest[Math.min(i, rest.length - 1)];
            paintCadernos(next ? next.id : 'link');
            paintNotas();
          } }, 'Desvincular');
          return h('tr', {}, h('th', { scope: 'row' }, open), h('td', {}, folder ? folder.name : '—'), h('td', {}, String(n)), h('td', { class: 'col-acoes' }, unlink));
        }))));
    }
    cadernos.replaceChildren(h('h2', { id: 'projeto-cadernos' }, 'Cadernos vinculados'), h('div', { class: 'linha-botoes' }, linkBtn), content);
    if (focusAfter === 'link') focusEl(linkBtn);
    else if (focusAfter) focusEl(cadernos.querySelector(`a[data-notebook-id="${CSS.escape(focusAfter)}"]`) || linkBtn);
  }

  /** Notas dos cadernos vinculados, uma tabela por status (só os que têm notas). */
  const notesShown = {};
  function paintNotas() {
    const p = project();
    if (!p) { notas.replaceChildren(); return; }
    const groups = store.projectNotesByLane(id);
    const total = groups.reduce((n, [, list]) => n + list.length, 0);
    const parts = [h('h2', { id: 'projeto-notas' }, `Notas dos cadernos (${total})`)];
    if (!store.projectNotebooks(id).length) parts.push(h('p', { class: 'vazio' }, 'Vincule cadernos para ver as notas deles aqui, por status.'));
    else if (!total) parts.push(h('p', { class: 'vazio' }, 'Os cadernos vinculados ainda não têm notas.'));
    else {
      parts.push(h('p', { class: 'dica' }, groups.map(([l, list]) => `${l.name} ${list.length}`).join(', ')));
      for (const [l, list] of groups) {
        if (!list.length) continue;
        const hid = `projeto-notas-${l.id}`;
        const max = notesShown[l.id] || NOTES_PAGE;
        const page = list.slice(0, max);
        const ids = () => page.map((n) => n.id);
        const rest = list.length - page.length;
        parts.push(h('h3', { id: hid }, `${l.name}, ${plural(list.length, 'nota', 'notas')}`),
          h('div', { class: 'tabela-rolagem' }, noteTable({ labelledBy: hid, rows: page.map((n) => noteRow(ctx, n, { visibleIds: ids, recent: 'Aqui as notas ficam na ordem do caderno. Para mudar a posição, use a tela Notas', from: 'projeto' })) })));
        if (rest > 0) {
          parts.push(h('div', { class: 'linha-botoes' }, h('button', {
            type: 'button', class: 'botao secundario', dataset: { more: l.id }, 'aria-label': `Mostrar mais notas em ${l.name} (${plural(rest, 'restante', 'restantes')})`,
            onclick: () => {
              notesShown[l.id] = max + NOTES_PAGE * 5;
              paintNotas();
              const links = notas.querySelectorAll(`table[aria-labelledby="${hid}"] a.cartao-titulo`);
              if (links[max]) focusEl(links[max]);
            },
          }, `Mostrar mais (${plural(rest, 'restante', 'restantes')})`)));
        }
      }
    }
    notas.replaceChildren(...parts);
  }

  async function openNote(a) {
    const p = project();
    if (!p) return;
    const saved = await projectNoteDialog(ctx, p, a, { onChange: () => paintAnotacoes() });
    paintAnotacoes();
    focusAfterDialog(() => noteTarget(saved ? saved.id : 'new'));
  }
  async function removeNote(a) {
    const ok = await confirmDialog({ title: 'Excluir anotação', danger: true, confirmLabel: 'Excluir', message: `Excluir a anotação de ${dayLong(a.date)}? Ela fica 30 dias na Lixeira.` });
    if (!ok) return;
    const list = store.projectNotesOf(id, newestFirst).map((x) => x.id);
    const i = list.indexOf(a.id);
    store.deleteProjectNote(a.id);
    announce(`Anotação de ${dayLong(a.date)} excluída`);
    showUndo(ctx, 'Anotação excluída.');
    const rest = store.projectNotesOf(id, newestFirst);
    const next = rest[Math.min(i, rest.length - 1)];
    paintAnotacoes();
    focusAfterDialog(() => noteTarget(next ? next.id : 'new'));
  }
  function noteTarget(annId) {
    if (annId === 'new') return anotacoes.querySelector('#nova-anotacao');
    const art = anotacoes.querySelector(`article[data-annotation-id="${CSS.escape(annId)}"]`);
    return art ? art.querySelector('button') || art : anotacoes.querySelector('#nova-anotacao');
  }
  function paintAnotacoes() {
    const p = project();
    if (!p) { anotacoes.replaceChildren(); return; }
    const newBtn = h('button', { type: 'button', class: 'botao primario', id: 'nova-anotacao', onclick: () => openNote(null) }, icon('plus'), ' Nova anotação');
    const orderBtn = h('button', {
      type: 'button', class: 'botao secundario', 'aria-pressed': String(newestFirst),
      onclick: () => {
        newestFirst = !newestFirst;
        ctx.savePrefs({ annotationsNewestFirst: newestFirst });
        announce(newestFirst ? 'Mais recentes primeiro' : 'Mais antigas primeiro');
        paintAnotacoes();
        focusEl(anotacoes.querySelector('[aria-pressed]'));
      },
    }, 'Mais recentes primeiro');
    const list = store.projectNotesOf(id, newestFirst);
    const items = list.map((a) => {
      const hid = `anotacao-${a.id}`;
      const edit = h('button', { type: 'button', class: 'botao texto', 'aria-label': `Alterar anotação de ${dayLong(a.date)}`, onclick: () => openNote(a) }, 'Alterar');
      const del = h('button', { type: 'button', class: 'botao texto perigo', 'aria-label': `Excluir anotação de ${dayLong(a.date)}`, onclick: () => removeNote(a) }, 'Excluir');
      const art = h('article', { class: 'anotacao', 'aria-labelledby': hid, tabindex: '-1', dataset: { annotationId: a.id } },
        h('h3', { id: hid }, dayLong(a.date)),
        h('div', { class: 'anotacao-texto' }, safeFragment(a.content, { headingShift: 3 })),
        h('p', { class: 'cartao-data' }, `Criada ${formatDateTime(a.createdAt).replace(/^(\d)/, 'em $1')}`),
        h('div', { class: 'linha-botoes' }, edit, del));
      art.addEventListener('keydown', (e) => {
        if (e.key === 'Delete' && !e.altKey && !e.ctrlKey && !e.metaKey && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); removeNote(a); }
      });
      return art;
    });
    anotacoes.replaceChildren(
      h('h2', { id: 'projeto-anotacoes' }, `Anotações (${list.length})`),
      h('div', { class: 'linha-botoes' }, newBtn, orderBtn),
      ...(items.length ? items : [h('p', { class: 'vazio' }, 'Nenhuma anotação ainda. Registre aqui decisões, conversas e mudanças de rumo.')]));
  }

  function paintAll() {
    paintHeader();
    paintCadastro();
    paintSquads();
    paintCadernos();
    paintNotas();
    paintAnotacoes();
  }

  main.replaceChildren(
    h('p', { class: 'voltar' }, h('a', { href: '#/projetos' }, 'Projetos')),
    h1, archivedNote, cadastro, squadsSec, cadernos, notas, anotacoes);
  paintAll();
  const p = project();
  return {
    title: p ? p.title : 'Projeto',
    initialFocus: h1,
    onKey(e) {
      if (e.key === 'F2' && !e.altKey && !e.ctrlKey && !e.metaKey && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        const btn = cadastro.querySelector('#alterar-projeto');
        if (btn) btn.click();
      }
    },
    update(change) {
      if (document.querySelector('dialog[open]') && change && change.type === 'project-notes-changed') return;
      const key = focusKey(main);
      const open = main.querySelector('details[open]');
      const openId = open ? open.dataset.itemId : null;
      paintAll();
      if (openId) { const d = main.querySelector(`details[data-item-id="${CSS.escape(openId)}"]`); if (d) d.open = true; }
      refocus(main, key);
    },
  };
}

