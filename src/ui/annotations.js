// Notas Workflow Web - o que as anotações de Pessoas e de Projetos têm em comum: o campo Tipo
// (com Novo tipo…) e o histórico com busca, filtro por tipo e período, contagem do ano, menu
// Tipo em cada anotação e Copiar anotações filtradas.

import { h, nextId, icon, focusEl } from './dom.js';
import { announce, announceError } from './announce.js';
import { confirmDialog, promptDialog, menuButton } from './dialogs.js';
import { showUndo } from './actions.js';
import { safeFragment } from './safeHtml.js';
import { copyRich } from './clipboard.js';
import { formatDateTime } from '../core/dates.js';
import { htmlToText } from '../core/markup.js';
import { richHtml, richHeading, richPara } from '../core/rich-copy.js';
import { dayLong, dayShort, isDay, todayLocal } from '../core/people.js';
import { NO_TYPE, filterAnnotations, searchAnnotations, yearCounts, typeCount, pluralType, sameType } from '../core/annotation-types.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const annotationTitle = (a) => (a.type ? `${dayLong(a.date)}, ${a.type}` : dayLong(a.date));

/** Pede o nome e cria o tipo (ou acha o que já existe). Resolve com o nome, ou undefined. */
export async function newTypeFlow(ctx, area) {
  const name = await promptDialog({ title: 'Novo tipo de anotação', label: 'Nome do tipo', okLabel: 'Criar' });
  if (!name) return undefined;
  try {
    const r = ctx.store.createType(area, name);
    announce(r.existing ? `O tipo ${r.item.name} já existe` : `Tipo ${r.item.name} criado`);
    return r.item.name;
  } catch (e) { announceError(e.message); return undefined; }
}

/** Campo Tipo das janelas de anotação. onChange depois de escolher. */
export function typeField(ctx, area, value, onChange) {
  const id = nextId('campo');
  const sel = h('select', { id });
  const fill = (cur) => {
    const names = ctx.store.annotationTypes(area).map((t) => t.name);
    // Tipo escrito na anotação e que não está mais na lista: continua à escolha.
    if (cur && !names.some((n) => sameType(n, cur))) names.push(cur);
    sel.replaceChildren(h('option', { value: '' }, 'Sem tipo'), ...names.map((n) => h('option', { value: n }, n)));
    sel.value = names.find((n) => sameType(n, cur)) || '';
  };
  fill(value || '');
  sel.addEventListener('change', () => onChange());
  const newBtn = h('button', { type: 'button', class: 'botao secundario', onclick: async () => {
    const name = await newTypeFlow(ctx, area);
    if (name) { fill(name); onChange(); }
    focusEl(name ? sel : newBtn);
  } }, 'Novo tipo…');
  const field = h('div', { class: 'campo campo-tipo' }, h('label', { for: id }, 'Tipo'), h('div', { class: 'linha-botoes' }, sel, newBtn));
  // O mesmo tipo escrito de outro jeito ("elogio") não conta como mudança.
  return { field, get value() { return value && sameType(sel.value, value) ? value : sel.value; } };
}

/**
 * Histórico de anotações dentro de uma seção. cfg: {section, headingId, area, name(), list(maisNovas),
 * open(anotação|null), remove(id), search, emptyText}. Devolve {paint, focusOn, busy}.
 */
export function annotationHistory(ctx, cfg) {
  const { store } = ctx;
  const { section, area } = cfg;
  let newestFirst = Boolean(ctx.prefs.annotationsNewestFirst);
  const ids = Object.fromEntries(['q', 'type', 'from', 'to', 'err'].map((k) => [k, nextId('filtro')]));
  const heading = h('h2', { id: cfg.headingId });
  const newBtn = h('button', { type: 'button', class: 'botao primario', id: 'nova-anotacao', onclick: () => cfg.open(null) }, icon('plus'), ' Nova anotação');
  const orderBtn = h('button', { type: 'button', class: 'botao secundario', 'aria-pressed': String(newestFirst) }, 'Mais recentes primeiro');
  const copyBtn = h('button', { type: 'button', class: 'botao secundario', id: 'copiar-anotacoes' }, 'Copiar anotações filtradas');
  const year = h('div', { class: 'contagem-ano' });
  const q = cfg.search ? h('input', { id: ids.q, type: 'search', autocomplete: 'off', lang: 'pt-BR' }) : null;
  const type = h('select', { id: ids.type });
  const from = h('input', { id: ids.from, type: 'date', 'aria-describedby': ids.err });
  const to = h('input', { id: ids.to, type: 'date', 'aria-describedby': ids.err });
  const err = h('p', { id: ids.err, class: 'erro-campo', hidden: true });
  const clearBtn = h('button', { type: 'button', class: 'botao secundario' }, 'Limpar filtros');
  const field = (id, label, el) => h('div', { class: 'campo' }, h('label', { for: id }, label), el);
  const today = () => todayLocal();
  const period = (label, range) => h('button', { type: 'button', class: 'botao texto pequeno', onclick: () => { [from.value, to.value] = range(); apply(); } }, label);
  const daysAgo = (n) => { const d = new Date(`${today()}T12:00:00`); d.setDate(d.getDate() - n); return todayLocal(d.getTime()); };
  const filters = h('div', { class: 'filtros-anotacoes', role: 'group', 'aria-label': 'Filtros das anotações' },
    h('div', { class: 'filtros-busca filtros-linha' }, q ? field(ids.q, 'Buscar nas anotações', q) : null, field(ids.type, 'Tipo', type), field(ids.from, 'De', from), field(ids.to, 'Até', to)),
    err,
    h('div', { class: 'linha-botoes' },
      period('Este ano', () => [`${today().slice(0, 4)}-01-01`, `${today().slice(0, 4)}-12-31`]),
      period('Este semestre', () => { const y = today().slice(0, 4); return Number(today().slice(5, 7)) <= 6 ? [`${y}-01-01`, `${y}-06-30`] : [`${y}-07-01`, `${y}-12-31`]; }),
      period('Últimos 90 dias', () => [daysAgo(90), today()]),
      clearBtn));
  const summary = h('p', { class: 'resumo-squad', hidden: true });
  const body = h('div', {});
  section.replaceChildren(heading, h('div', { class: 'linha-botoes' }, newBtn, orderBtn, copyBtn), year, filters, summary, body);

  const query = () => (q ? q.value.trim() : '');
  const active = () => Boolean(query() || type.value || from.value || to.value);
  const all = () => cfg.list(newestFirst);
  function shown() {
    const list = filterAnnotations(all(), { type: type.value, from: isDay(from.value) ? from.value : '', to: isDay(to.value) ? to.value : '' });
    return query() ? searchAnnotations(list, query()) : list;
  }

  /** "em 2026", "de 01/03/2026 a 10/04/2026", "desde …", "até …" ou "". */
  function periodText() {
    const f = from.value;
    const t = to.value;
    if (f && t && f.endsWith('-01-01') && t === `${f.slice(0, 4)}-12-31`) return ` em ${f.slice(0, 4)}`;
    if (f && t) return ` de ${dayShort(f)} a ${dayShort(t)}`;
    return f ? ` desde ${dayShort(f)}` : t ? ` até ${dayShort(t)}` : '';
  }
  /** "Elogios de Ana Souza em 2026". */
  function scopeText() {
    const many = type.value && type.value !== NO_TYPE ? pluralType(type.value) : '';
    const what = !type.value ? 'Anotações' : type.value === NO_TYPE ? 'Anotações sem tipo' : many ? many[0].toLocaleUpperCase('pt-BR') + many.slice(1) : `Anotações do tipo ${type.value}`;
    return `${what} de ${cfg.name()}${periodText()}${query() ? `, com “${query()}”` : ''}`;
  }

  function paintTypes() {
    const cur = type.value;
    type.replaceChildren(h('option', { value: '' }, 'Todos'), ...store.typeNames(area).map((n) => h('option', { value: n }, n)), h('option', { value: NO_TYPE }, 'Sem tipo'));
    type.value = cur;
    if (type.value !== cur) type.value = '';
  }

  function paintYear(list) {
    const y = today().slice(0, 4);
    const counts = yearCounts(list, y, store.annotationTypes(area));
    year.hidden = !counts.length;
    year.replaceChildren(h('span', {}, `Em ${y}: `), h('ul', { class: 'lista-contagem', 'aria-label': `Anotações de ${y} por tipo` }, ...counts.map(([name, n]) => h('li', {}, h('button', {
      type: 'button', class: 'botao texto pequeno', 'aria-label': `${typeCount(name, n)} em ${y}: filtrar`,
      onclick: () => { type.value = [...type.options].map((o) => o.value).find((v) => sameType(v, name)) || ''; from.value = `${y}-01-01`; to.value = `${y}-12-31`; if (q) q.value = ''; apply(); },
    }, typeCount(name, n))))));
  }

  function article(a) {
    const hid = `anotacao-${a.id}`;
    const name = annotationTitle(a);
    const edit = h('button', { type: 'button', class: 'botao texto', 'aria-label': `Alterar anotação de ${name}`, onclick: () => cfg.open(a) }, 'Alterar');
    const kinds = menuButton({
      label: 'Tipo', ariaLabel: `Tipo da anotação de ${name}`, className: 'botao texto',
      items: () => {
        const names = store.annotationTypes(area).map((t) => t.name);
        if (a.type && !names.some((n) => sameType(n, a.type))) names.push(a.type);
        return [...names, ''].map((n) => {
          const on = n ? Boolean(a.type) && sameType(n, a.type) : !a.type;
          return { label: `${n || 'Sem tipo'}${on ? ' (atual)' : ''}`, disabled: on, action: () => change(a, n) };
        });
      },
    });
    const del = h('button', { type: 'button', class: 'botao texto perigo', 'aria-label': `Excluir anotação de ${name}`, onclick: () => remove(a) }, 'Excluir');
    const art = h('article', { class: 'anotacao', 'aria-labelledby': hid, tabindex: '-1', dataset: { annotationId: a.id } },
      h('h3', { id: hid }, dayLong(a.date), a.type ? [', ', h('span', { class: 'anotacao-tipo' }, a.type)] : null),
      h('div', { class: 'anotacao-texto' }, safeFragment(a.content, { headingShift: 3 })),
      h('p', { class: 'cartao-data' }, `Criada ${formatDateTime(a.createdAt).replace(/^(\d)/, 'em $1')}`),
      h('div', { class: 'linha-botoes' }, edit, kinds, del));
    art.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.target.closest('[role="menu"]')) { e.preventDefault(); remove(a); }
    });
    return art;
  }

  function paint() {
    const list = all();
    heading.textContent = `Anotações (${list.length})`;
    paintTypes();
    paintYear(list);
    filters.hidden = !list.length;
    copyBtn.hidden = !list.length;
    const vis = shown();
    summary.hidden = !active() || !list.length;
    summary.textContent = summary.hidden ? '' : `${scopeText()}: ${plural(vis.length, 'anotação', 'anotações')}`;
    body.replaceChildren(...(vis.length ? vis.map(article) : [h('p', { class: 'vazio' }, list.length ? 'Nenhuma anotação com estes filtros.' : cfg.emptyText)]));
    err.hidden = !(from.value && to.value && from.value > to.value);
    err.replaceChildren(...(err.hidden ? [] : [icon('warn'), ' A data De é depois da data Até.']));
  }
  function apply() {
    paint();
    announce(summary.textContent || `Todas as anotações: ${all().length}`);
  }
  for (const el of [type, from, to]) el.addEventListener('change', apply);
  function clear() {
    for (const el of [q, type, from, to]) if (el) el.value = '';
    paint();
    announce(`Filtros limpos. ${plural(all().length, 'anotação', 'anotações')}`);
  }
  clearBtn.addEventListener('click', clear);
  if (q) {
    let timer = null;
    q.addEventListener('input', () => { paint(); clearTimeout(timer); timer = setTimeout(() => { if (q.isConnected) announce(query() ? `${plural(shown().length, 'anotação encontrada', 'anotações encontradas')}` : 'Busca limpa'); }, 500); });
    q.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { const b = body.querySelector('article button'); if (b) { e.preventDefault(); b.focus(); } }
      if (e.key === 'Escape' && q.value) { e.preventDefault(); e.stopPropagation(); clearTimeout(timer); q.value = ''; paint(); announce('Busca limpa'); }
    });
  }
  orderBtn.addEventListener('click', () => {
    newestFirst = !newestFirst;
    orderBtn.setAttribute('aria-pressed', String(newestFirst));
    ctx.savePrefs({ annotationsNewestFirst: newestFirst });
    announce(newestFirst ? 'Mais recentes primeiro' : 'Mais antigas primeiro');
    paint();
  });

  const target = (id, sel = 'button') => {
    const art = id ? body.querySelector(`article[data-annotation-id="${CSS.escape(id)}"]`) : null;
    return art ? art.querySelector(sel) || art : newBtn;
  };
  /** Depois de mudar ou excluir: a mesma anotação ou, se ela saiu do filtro, a que ficou no lugar. */
  function near(id, before) {
    const now = shown().map((x) => x.id);
    return now.includes(id) ? id : now[Math.min(Math.max(before.indexOf(id), 0), now.length - 1)] || null;
  }
  function change(a, name) {
    const before = shown().map((x) => x.id);
    store.setAnnotationType(area, a.id, name);
    const msg = name ? `Tipo da anotação: ${name}` : 'Anotação sem tipo';
    announce(msg);
    showUndo(ctx, `${msg}.`);
    paint();
    focusEl(target(near(a.id, before), '.menu-envoltorio button'));
  }
  async function remove(a) {
    const before = shown().map((x) => x.id);
    const ok = await confirmDialog({ title: 'Excluir anotação', danger: true, confirmLabel: 'Excluir', message: `Excluir a anotação de ${dayLong(a.date)}? Ela fica 30 dias na Lixeira.` });
    if (!ok) return;
    cfg.remove(a.id);
    announce(`Anotação de ${dayLong(a.date)} excluída`);
    showUndo(ctx, 'Anotação excluída.');
    paint();
    cfg.focusAfter(() => target(near(a.id, before)));
  }
  copyBtn.addEventListener('click', async () => {
    const list = shown();
    if (!list.length) { announceError('Nenhuma anotação para copiar com estes filtros.'); return; }
    const ok = await confirmDialog({
      title: 'Copiar anotações', confirmLabel: 'Copiar', cancelLabel: 'Cancelar',
      message: `Copiar ${plural(list.length, 'anotação', 'anotações')} de ${cfg.name()}?${area === 'people' ? ' O texto fala de uma pessoa: depois de copiado, ele sai da proteção da ferramenta.' : ''} Nada é enviado.`,
    });
    if (!ok) return;
    const title = scopeText();
    const html = [richHeading(1, title), richPara(plural(list.length, 'anotação', 'anotações')), ...list.map((a) => richHeading(2, annotationTitle(a)) + richHtml(a.content, { shift: 2 }))].join('');
    const text = [title, ...list.map((a) => `${annotationTitle(a)}\n${htmlToText(a.content).trim()}`)].join('\n\n');
    if (await copyRich(html, text)) announce(`${plural(list.length, 'anotação copiada', 'anotações copiadas')}`);
    else announceError('O navegador não deixou copiar. Tente de novo.');
    focusEl(copyBtn);
  });

  paint();
  return { paint, target, clear, shown };
}
