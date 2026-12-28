// Notas Workflow Web - o que se espera de cada nível: a tela do cargo
// (#/pessoas/expectativas?cargo=…), com uma lista por nível, e a seção Nível e próximo passo da
// página da pessoa, com a situação de cada expectativa, os exemplos e Copiar para a conversa.

import { h, nextId, icon, focusEl } from '../dom.js';
import { announce, announceError } from '../announce.js';
import { modal } from '../dialogs.js';
import { showUndo } from '../actions.js';
import { lineList } from '../line-list.js';
import { copyRich } from '../clipboard.js';
import { annotationTitle } from '../annotations.js';
import { byName } from '../../core/catalogs.js';
import { htmlToText } from '../../core/markup.js';
import { GROWTH_STATES, NEXT_LEVELS, growthName, nextLevelName } from '../../core/expectations.js';
import { richHeading, richPara, richHtml } from '../../core/rich-copy.js';
import { escapeHtml } from '../../core/markup.js';
import { unknownHint } from '../unknown.js';
import { annotationDialog, focusAfterDialog } from './people.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const expectationsHref = (cargoId) => `#/pessoas/expectativas?cargo=${encodeURIComponent(cargoId)}`;

// ---- tela do cargo ------------------------------------------------------------------------------

export function renderExpectations(ctx, main, cargoId) {
  const { store } = ctx;
  const cargo = store.catalogItem('cargos', cargoId);
  const back = h('p', { class: 'voltar' }, h('a', { href: '#/pessoas/cargos' }, 'Cargos'));
  if (!cargo) {
    main.replaceChildren(back, h('h1', { tabindex: '-1' }, 'Cargo não encontrado'));
    return { title: 'Cargo não encontrado' };
  }
  const levels = store.childrenOf('cargo', cargoId);
  const copyBtn = h('button', { type: 'button', class: 'botao secundario', id: 'copiar-expectativas' }, 'Copiar de outro cargo…');
  const parts = levels.map((level) => {
    const id = nextId('nivel');
    const heading = h('h2', { id });
    const items = () => store.expectationsOf(cargoId, level.id);
    const lines = lineList(ctx, {
      label: `Expectativas de ${level.name}`, one: 'expectativa', One: 'Expectativa', newLabel: 'Nova expectativa', fem: true, items,
      add: (t) => store.addExpectation(cargoId, level.id, t),
      rename: (i, t) => store.renameExpectation(items()[i].id, t),
      remove: (i) => store.deleteExpectation(items()[i].id),
      move: (i, step) => store.moveExpectation(items()[i].id, step),
      changed: () => paint(),
    });
    lines.newBtn.setAttribute('aria-label', `Nova expectativa de ${level.name}`);
    const paint = () => { heading.textContent = `${level.name} (${items().length})`; };
    paint();
    return { el: h('section', { class: 'cartao-secao', 'aria-labelledby': id }, heading, lines.list, h('div', { class: 'linha-botoes' }, lines.newBtn)), refresh() { lines.refresh(); paint(); } };
  });
  copyBtn.addEventListener('click', async () => {
    const others = byName(store.cargos).filter((c) => c.id !== cargoId && store.expectations.some((e) => e.cargoId === c.id));
    if (!others.length) { announceError('Nenhum outro cargo tem expectativas para copiar.'); return; }
    const from = await copyDialog(others, cargo);
    if (from) {
      const r = store.copyExpectations(from, cargoId);
      const msg = `${plural(r.added, 'expectativa copiada', 'expectativas copiadas')}${r.skipped ? `; ${plural(r.skipped, 'ficou de fora', 'ficaram de fora')}, de níveis que este cargo não tem` : ''}`;
      announce(msg);
      if (r.added) showUndo(ctx, `${msg}.`);
      for (const p of parts) p.refresh();
    }
    focusEl(copyBtn);
  });
  main.replaceChildren(back, h('h1', { tabindex: '-1' }, `O que se espera: ${cargo.name}`),
    h('p', { class: 'dica' }, 'As expectativas são deste cargo em cada nível. Elas aparecem na página de cada pessoa do cargo, com o nível atual e o próximo.'),
    h('div', { class: 'linha-botoes' }, copyBtn),
    ...(parts.length ? parts.map((p) => p.el) : [h('p', { class: 'vazio' }, 'Este cargo ainda não tem níveis. Inclua os níveis em Cargos > Alterar.')]));
  return { title: `O que se espera: ${cargo.name}`, update() { for (const p of parts) p.refresh(); } };
}

function copyDialog(others, cargo) {
  return modal({
    title: `Copiar expectativas para ${cargo.name}`,
    build(close) {
      const id = nextId('campo');
      const hint = nextId('dica');
      const sel = h('select', { id, 'aria-describedby': hint }, ...others.map((c) => h('option', { value: c.id }, c.name)));
      const form = h('form', { onsubmit: (e) => { e.preventDefault(); close(sel.value); } },
        h('div', { class: 'campo' }, h('label', { for: id }, 'Copiar do cargo'), sel,
          h('p', { id: hint, class: 'dica' }, 'Vêm as expectativas dos níveis que os dois cargos têm. As que já existem aqui ficam.')),
        h('div', { class: 'janela-botoes' }, h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'), h('button', { type: 'submit', class: 'botao primario' }, 'Copiar')));
      return { body: form, initialFocus: sel };
    },
  });
}

// ---- seção da pessoa ------------------------------------------------------------------------------

/** "atende 1 de 2, 1 em desenvolvimento" */
function summaryOf(items) {
  const ok = items.filter((e) => e.state === 'ok').length;
  const doing = items.filter((e) => e.state === 'doing').length;
  return `atende ${ok} de ${items.length}${doing ? `, ${doing} em desenvolvimento` : ''}`;
}

export function growthSection(ctx, personId) {
  const { store } = ctx;
  const section = h('section', { class: 'cartao-secao', 'aria-labelledby': 'pessoa-nivel' });
  const examplesOf = (e) => e.examples.map((id) => store.getAnnotation(id)).filter((a) => a && a.personId === personId);

  function item(e, part) {
    const id = nextId('campo');
    const sel = h('select', { id, dataset: { expectation: e.id } }, ...GROWTH_STATES.map(([v, name]) => h('option', { value: v }, name)));
    sel.value = e.state;
    sel.addEventListener('change', () => {
      store.setGrowthState(personId, e.id, sel.value);
      const g = store.growthOf(personId);
      const now = [g.current, g.next, ...g.past].find((x) => x && x.level.id === part.level.id && x.cargo.id === part.cargo.id);
      announce(`${growthName(sel.value)}. ${now ? `${part.level.name}: ${summaryOf(now.items)}` : ''}`);
      paint();
      focusEl(section.querySelector(`select[data-expectation="${CSS.escape(e.id)}"]`));
    });
    const list = examplesOf(e);
    const linkBtn = h('button', { type: 'button', class: 'botao texto', 'aria-label': `Ligar anotação a: ${e.text}`, dataset: { ligar: e.id }, onclick: async () => {
      const ids = await examplesDialog(ctx, personId, e, list);
      if (ids) {
        store.setGrowthExamples(personId, e.id, ids);
        announce(`${plural(ids.length, 'exemplo ligado', 'exemplos ligados')}`);
        paint();
      }
      focusAfterDialog(() => section.querySelector(`button[data-ligar="${CSS.escape(e.id)}"]`));
    } }, 'Ligar anotação…');
    return h('li', { class: 'expectativa' },
      h('label', { for: id, class: 'expectativa-texto' }, e.text),
      sel,
      e.raw && !e.state ? h('p', { class: 'dica valor-desconhecido' }, `Valor desta pasta não reconhecido: ${e.raw}`) : null,
      list.length ? h('div', { class: 'expectativa-exemplos' }, h('p', {}, plural(list.length, 'exemplo', 'exemplos')), h('ul', {}, ...list.map((a) => h('li', {}, h('button', {
        type: 'button', class: 'botao texto pequeno', dataset: { exemplo: `${e.id}|${a.id}` },
        onclick: async () => {
          await annotationDialog(ctx, store.getPerson(personId), store.getAnnotation(a.id));
          paint();
          focusAfterDialog(() => section.querySelector(`button[data-exemplo="${CSS.escape(`${e.id}|${a.id}`)}"]`));
        },
      }, `Abrir anotação de ${annotationTitle(a)}`))))) : null,
      linkBtn);
  }
  const listOf = (part) => h('ul', { class: 'lista-expectativas', 'aria-label': `Expectativas de ${part.level.name}` }, ...part.items.map((e) => item(e, part)));
  const write = (cargo, words) => h('a', { href: expectationsHref(cargo.id) }, words);

  function block(title, part, extra = null) {
    return [h('h3', {}, `${title}: ${part.level.name}`), extra, part.items.length
      ? [h('p', { class: 'resumo-squad' }, `${part.level.name}: ${summaryOf(part.items)}`), listOf(part)]
      : h('p', { class: 'vazio' }, `Nada escrito para ${part.level.name}. `, write(part.cargo, `Escrever o que se espera de ${part.cargo.name}`), '.')];
  }

  /** Em SR, o próximo nível é escolhido aqui, e só aqui: Alterar não tem este campo. */
  function chooser(g) {
    const hint = nextId('dica');
    const sel = h('select', { id: 'proximo-nivel', 'aria-describedby': hint }, h('option', { value: '' }, 'Escolha o próximo nível'), ...NEXT_LEVELS.map(([v, name]) => h('option', { value: v }, name)));
    sel.value = g.choice;
    sel.addEventListener('change', () => {
      const back = () => { paint(); focusEl(section.querySelector('#proximo-nivel')); };
      try { store.setNextLevel(personId, sel.value); } catch (e) { back(); announceError(e.message); return; } // só leitura
      const now = store.growthOf(personId);
      announce(`Próximo nível: ${now.choice ? nextLevelName(now.choice) : 'a escolher'}.${now.next && now.next.items.length ? ` ${summaryOf(now.next.items)}` : ''}`);
      back();
    });
    const field = h('div', { class: 'campo' }, h('label', { for: 'proximo-nivel' }, 'Próximo nível'), sel,
      h('p', { id: hint, class: 'dica' }, 'Não muda o Cargo nem o Nível do cadastro.'), unknownHint(g.person, 'nextLevel', sel));
    if (g.next) return block('Próximo nível', g.next, [field, g.cargo && g.next.cargo.id === g.cargo.id ? null : h('p', { class: 'dica' }, `Expectativas do cargo ${g.next.cargo.name}.`)]);
    return [h('h3', {}, `Próximo nível: ${g.choice ? nextLevelName(g.choice) : 'a escolher'}`), field,
      g.choice ? h('p', { class: 'vazio' }, `O nível ${nextLevelName(g.choice)} não está cadastrado neste cargo nem no de gestão. `, h('a', { href: '#/pessoas/cargos' }, 'Abrir Cargos'), '.') : null];
  }

  function paint() {
    const hadFocus = document.activeElement && document.activeElement.id === 'proximo-nivel' && section.contains(document.activeElement);
    const g = store.growthOf(personId);
    section.hidden = !g;
    if (!g) return;
    const wasOpen = Boolean(section.querySelector('details[open]'));
    const p = g.person;
    let body;
    if (!p.cargo) body = h('p', { class: 'vazio' }, 'Preencha o Cargo no cadastro para ver o que se espera do nível.');
    else if (!g.cargo) body = h('p', { class: 'vazio' }, `O cargo ${p.cargo} não está cadastrado. `, h('a', { href: '#/pessoas/cargos' }, 'Abrir Cargos'), '.');
    else if (!g.current) body = h('p', { class: 'vazio' }, p.nivel ? `O nível ${p.nivel} não está no cargo ${g.cargo.name}. ` : 'Preencha o Nível no cadastro para ver o que se espera dele. ', write(g.cargo, `Ver o que se espera de ${g.cargo.name}`), '.');
    else {
      body = [block('Nível atual', g.current), g.choosing ? null : g.next ? block('Próximo nível', g.next) : h('p', {}, 'Já está no último nível deste cargo.')];
    }
    if (g.choosing) body = [body, chooser(g)];
    const any = g.current && [...g.current.items, ...(g.next ? g.next.items : [])].length;
    const copyBtn = any ? h('button', { type: 'button', class: 'botao secundario', id: 'copiar-nivel', onclick: () => copy(g) }, 'Copiar para a conversa') : null;
    section.replaceChildren(h('h2', { id: 'pessoa-nivel' }, 'Nível e próximo passo'), ...[body].flat(5).filter(Boolean),
      ...(copyBtn ? [h('div', { class: 'linha-botoes' }, copyBtn)] : []),
      ...(g.past.length ? [h('details', { class: 'niveis-anteriores', open: wasOpen }, h('summary', {}, 'Outros níveis'),
        ...g.past.flatMap((part) => [h('h3', {}, part.cargo.id === (g.cargo || {}).id ? part.level.name : `${part.cargo.name}, ${part.level.name}`), listOf(part)]))] : []));
    if (hadFocus) focusEl(section.querySelector('#proximo-nivel') || section.querySelector('h2'));
  }

  async function copy(g) {
    const p = g.person;
    const title = `${p.name}: nível e próximo passo`;
    const parts = [['Nível atual', g.current], ['Próximo nível', g.next]].filter(([, x]) => x);
    const html = [richHeading(1, title), richPara(`Cargo: ${g.cargo.name}. Nível: ${g.current.level.name}.`)];
    const text = [title, `Cargo: ${g.cargo.name}. Nível: ${g.current.level.name}.`];
    for (const [name, part] of parts) {
      html.push(richHeading(2, `${name}: ${part.level.name}`));
      text.push(`${name}: ${part.level.name}`);
      if (!part.items.length) { html.push(richPara('Nada escrito para este nível.')); text.push('Nada escrito para este nível.'); continue; }
      html.push(richPara(`${part.level.name}: ${summaryOf(part.items)}`));
      html.push(richHtml(`<ul>${part.items.map((e) => `<li><strong>${escapeHtml(growthName(e.state))}</strong>: ${escapeHtml(e.text)}</li>`).join('')}</ul>`));
      text.push(part.items.map((e) => `- ${growthName(e.state)}: ${e.text}`).join('\n'));
      for (const e of part.items) {
        const list = examplesOf(e);
        if (!list.length) continue;
        html.push(richHeading(3, `Exemplos: ${e.text}`), ...list.map((a) => richHeading(4, annotationTitle(a)) + richHtml(a.content, { shift: 4 })));
        text.push([`Exemplos: ${e.text}`, ...list.map((a) => `${annotationTitle(a)}\n${htmlToText(a.content).trim()}`)].join('\n\n'));
      }
    }
    if (g.choosing && !g.next) { const t = `Próximo nível: ${g.choice ? nextLevelName(g.choice) : 'a escolher'}`; html.push(richHeading(2, t)); text.push(t); }
    if (g.last) { html.push(richPara('Já está no último nível deste cargo.')); text.push('Já está no último nível deste cargo.'); }
    if (await copyRich(html.join(''), text.join('\n\n'))) announce('Copiado. O texto fala de uma pessoa: cuidado com onde ele vai ser colado');
    else announceError('O navegador não deixou copiar. Tente de novo.');
    focusEl(section.querySelector('#copiar-nivel'));
  }
  paint();
  return { section, refresh: paint };
}

/** Escolhe as anotações da pessoa que servem de exemplo. Resolve com os ids, ou undefined. */
function examplesDialog(ctx, personId, e, linked) {
  const all = ctx.store.annotationsOf(personId, true);
  return modal({
    title: 'Ligar anotação como exemplo',
    className: 'janela-cadastro',
    build(close) {
      const on = new Set(linked.map((a) => a.id));
      const boxes = all.map((a) => {
        const id = nextId('campo');
        const hint = nextId('dica');
        const box = h('input', { type: 'checkbox', id, checked: on.has(a.id), 'aria-describedby': hint });
        box.addEventListener('change', () => { if (box.checked) on.add(a.id); else on.delete(a.id); });
        const first = htmlToText(a.content).replace(/[#*|>`]+/g, ' ').replace(/\s+/g, ' ').trim();
        return h('div', { class: 'caixa' }, box, h('label', { for: id }, annotationTitle(a)), h('span', { id: hint, class: 'dica' }, first.length > 90 ? `${first.slice(0, 90)}…` : first));
      });
      const ok = h('button', { type: 'submit', class: 'botao primario' }, all.length ? 'Salvar' : 'Fechar');
      const form = h('form', { onsubmit: (ev) => { ev.preventDefault(); close(all.length ? all.filter((a) => on.has(a.id)).map((a) => a.id) : undefined); } },
        h('p', {}, e.text),
        all.length ? h('fieldset', { class: 'grupo-cadernos' }, h('legend', {}, 'Anotações'), ...boxes) : h('p', { class: 'vazio' }, 'Esta pessoa ainda não tem anotações.'),
        h('div', { class: 'janela-botoes' }, all.length ? h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar') : null, ok));
      return { body: form, initialFocus: () => form.querySelector('input') || ok };
    },
  });
}
