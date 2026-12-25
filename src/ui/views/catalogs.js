// Notas Workflow Web - cadastros de Pessoas: Squads (#/pessoas/squads) e Cargos
// (#/pessoas/cargos), e as janelas Novo squad e Novo cargo. No squad, os papéis; no cargo, os
// níveis. Em cada janela dá para marcar papéis (ou níveis) já criados em outros squads (ou
// cargos) e criar novos. Um novo com o mesmo nome de um existente reaproveita o existente.

import { h, nextId, icon, focusEl } from '../dom.js';
import { announce, announceError } from '../announce.js';
import { modal } from '../dialogs.js';
import { showUndo } from '../actions.js';
import { MAX_NAME } from '../../core/model.js';
import { expectationsHref } from './expectations.js';
import { byName, companyCounts, companyText } from '../../core/catalogs.js';

const fold = (s) => String(s).trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export const KIND = {
  squad: {
    list: 'squads', child: 'roles', link: 'roleIds', route: 'squads', personField: 'squad',
    New: 'Novo squad', Title: 'Squads', One: 'Squad', one: 'squad', many: 'squads', the: 'o squad',
    childOne: 'papel', childMany: 'papéis', ChildMany: 'Papéis', childNew: 'Novo papel', childAdd: 'Adicionar papel',
    childHint: 'Por exemplo: Tech Lead, Desenvolvedor, QA. Marque os que já existem ou crie novos.',
    created: (n) => `${n} criado`, deleted: (n) => `Squad ${n} excluído`,
    create: 'createSquad', update: 'updateSquad', remove: 'deleteSquad', button: 'novo-squad',
  },
  cargo: {
    list: 'cargos', child: 'levels', link: 'levelIds', route: 'cargos', personField: 'cargo',
    New: 'Novo cargo', Title: 'Cargos', One: 'Cargo', one: 'cargo', many: 'cargos', the: 'o cargo',
    childOne: 'nível', childMany: 'níveis', ChildMany: 'Níveis', childNew: 'Novo nível', childAdd: 'Adicionar nível',
    childHint: 'Por exemplo: Júnior, Pleno, Sênior, ou 1, 2, 3. Marque os que já existem ou crie novos.',
    created: (n) => `${n} criado`, deleted: (n) => `Cargo ${n} excluído`,
    create: 'createCargo', update: 'updateCargo', remove: 'deleteCargo', button: 'novo-cargo',
  },
  company: {
    list: 'companies', route: 'empresas', personField: 'empresa',
    New: 'Nova empresa', Title: 'Empresas', One: 'Empresa', one: 'empresa', many: 'empresas',
    deleted: (n) => `Empresa ${n} excluída`,
    remove: 'deleteCompany', button: 'nova-empresa',
  },
};

/** Janela Nova empresa (ou Alterar): só o nome. Resolve com a empresa, ou undefined. */
function companyDialog(ctx, item = null) {
  const { store } = ctx;
  return modal({
    title: item ? `Alterar empresa ${item.name}` : 'Nova empresa',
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
      const hint = item
        ? 'As pessoas desta empresa passam a ter o nome novo.'
        : 'A empresa aparece como sugestão no campo Empresa das pessoas.';
      const form = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          if (!input.value.trim()) { fail('Digite o nome da empresa'); return; }
          try {
            if (item) {
              const r = store.updateCompany(item.id, { name: input.value });
              announce(`Empresa ${r.item.name} salva${r.people ? `; ${r.people} ${r.people === 1 ? 'pessoa atualizada' : 'pessoas atualizadas'}` : ''}`);
              close(r.item);
            } else {
              const r = store.createCompany({ name: input.value });
              announce(r.existing ? `A empresa ${r.item.name} já existe` : `Empresa ${r.item.name} criada`);
              close(r.item);
            }
          } catch (ex) {
            fail(ex.message);
          }
        },
      },
      h('div', { class: 'campo' }, h('label', { for: nameId }, 'Nome (obrigatório)'), h('p', { id: hintId, class: 'dica' }, hint), input, err),
      h('div', { class: 'janela-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        h('button', { type: 'submit', class: 'botao primario' }, 'Salvar')));
      return { body: form, initialFocus: input };
    },
  });
}

/** Janela Novo squad / Novo cargo (ou Alterar). Resolve com o item salvo, ou undefined. */
export function catalogDialog(ctx, kind, item = null) {
  if (kind === 'company') return companyDialog(ctx, item);
  const { store } = ctx;
  const K = KIND[kind];
  return modal({
    title: item ? `Alterar ${K.one} ${item.name}` : K.New,
    className: 'janela-cadastro',
    build(close) {
      const nameId = nextId('campo');
      const errId = nextId('erro');
      const nameInput = h('input', { id: nameId, type: 'text', maxlength: MAX_NAME, autocomplete: 'off', lang: 'pt-BR', required: true, 'aria-describedby': errId, value: item ? item.name : '' });
      const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
      const checked = new Set(item ? item[K.link] : []);
      const added = []; // nomes novos, na ordem em que foram adicionados

      // Os já criados (em qualquer squad ou cargo), em ordem alfabética, com onde já são usados.
      const existing = h('fieldset', { class: 'grupo-cadernos' }, h('legend', {}, `${K.ChildMany} já criados`));
      const paintExisting = (focusId = null) => {
        const all = byName(store[K.child]);
        const rows = all.map((c) => {
          const id = nextId('item');
          const where = store.usedIn(kind, c.id).filter((x) => !item || x.id !== item.id).map((x) => x.name);
          const hintId = where.length ? nextId('dica') : null;
          const box = h('input', { type: 'checkbox', id, checked: checked.has(c.id), dataset: { childId: c.id }, 'aria-describedby': hintId || undefined });
          box.addEventListener('change', () => { if (box.checked) checked.add(c.id); else checked.delete(c.id); });
          return h('div', { class: 'caixa' }, box, h('label', { for: id }, c.name),
            hintId ? h('span', { id: hintId, class: 'dica' }, `em ${where.join(', ')}`) : '');
        });
        existing.replaceChildren(h('legend', {}, `${K.ChildMany} já criados`),
          ...(rows.length ? rows : [h('p', { class: 'vazio' }, `Ainda não há ${K.childMany}. Crie abaixo.`)]));
        if (focusId) focusEl(existing.querySelector(`input[data-child-id="${CSS.escape(focusId)}"]`));
      };
      paintExisting();

      // Criar novos.
      const newId_ = nextId('campo');
      const newHintId = nextId('dica');
      const newInput = h('input', { id: newId_, type: 'text', maxlength: MAX_NAME, autocomplete: 'off', lang: 'pt-BR', 'aria-describedby': newHintId });
      const addedList = h('ul', { class: 'lista-simples', 'aria-label': `${K.ChildMany} novos` });
      const paintAdded = () => {
        addedList.replaceChildren(...added.map((n, i) => h('li', {}, n, ' ',
          h('button', { type: 'button', class: 'botao texto', 'aria-label': `Remover ${n}`, onclick: () => {
            added.splice(i, 1);
            paintAdded();
            announce(`${n} removido`);
            focusEl(addedList.querySelector('button') || newInput);
          } }, 'Remover'))));
        addedList.hidden = !added.length;
      };
      paintAdded();
      const addChild = () => {
        const name = newInput.value.trim();
        if (!name) { announceError(`Digite o nome do ${K.childOne}`); newInput.focus(); return; }
        const same = store[K.child].find((c) => fold(c.name) === fold(name));
        if (same) {
          // Já existe: reaproveita, marcando o existente.
          checked.add(same.id);
          paintExisting();
          announce(`${same.name} já existe: marcado`);
        } else if (added.some((n) => fold(n) === fold(name))) {
          announce(`${name} já foi adicionado`);
        } else {
          added.push(name);
          paintAdded();
          announce(`${name} adicionado`);
        }
        newInput.value = '';
        newInput.focus();
      };
      // Enter no campo adiciona (não salva a janela).
      newInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addChild(); } });
      const addBtn = h('button', { type: 'button', class: 'botao secundario', onclick: addChild }, icon('plus'), ` ${K.childAdd}`);

      const form = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          if (!nameInput.value.trim()) {
            err.hidden = false;
            err.replaceChildren(icon('warn'), ` Digite o nome d${K.the.slice(0, 1)} ${K.one}`);
            nameInput.setAttribute('aria-invalid', 'true');
            nameInput.focus();
            announceError(`Digite o nome d${K.the.slice(0, 1)} ${K.one}`);
            return;
          }
          // O que ficou digitado em "Novo" e não foi adicionado também entra.
          if (newInput.value.trim()) addChild();
          // Ordem: a que já tinha; depois a ordem em que foram criados (níveis: Júnior, Pleno, Sênior).
          const order = [...new Set([...(item ? item[K.link] : []), ...store[K.child].map((c) => c.id)])];
          const childIds = order.filter((id) => checked.has(id));
          const fields = { name: nameInput.value, childIds, newChildren: added };
          const r = item ? store[K.update](item.id, fields) : store[K.create](fields);
          if (r.people) renamed.set(r.item, r.people);
          if (r.duplicate) announceError(`Já existe outr${K.the.slice(0, 1)} ${K.one} com este nome`);
          close(r.item);
        },
      },
      h('div', { class: 'campo' }, h('label', { for: nameId }, 'Nome (obrigatório)'), nameInput, err),
      h('h3', {}, K.ChildMany),
      h('p', { class: 'dica' }, K.childHint),
      existing,
      h('div', { class: 'campo' },
        h('label', { for: newId_ }, K.childNew),
        h('p', { id: newHintId, class: 'dica' }, `Digite e pressione Enter ou ${K.childAdd}. Se já existir, o existente é marcado.`),
        h('div', { class: 'linha-campo' }, newInput, addBtn)),
      addedList,
      h('div', { class: 'janela-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        h('button', { type: 'submit', class: 'botao primario' }, 'Salvar')));
      return { body: form, initialFocus: nameInput };
    },
  });
}

/** Mensagem depois de salvar: "Squad CX Analytics criado com 3 papéis". */
export function savedMessage(ctx, kind, item, isNew) {
  const K = KIND[kind];
  if (kind === 'company') return '';
  const n = item[K.link].length;
  const people = renamed.get(item) || 0;
  return `${K.One} ${item.name} ${isNew ? 'criado' : 'salvo'} com ${plural(n, K.childOne, K.childMany)}${people ? `; ${people} ${people === 1 ? 'pessoa atualizada' : 'pessoas atualizadas'}` : ''}`;
}

/** Quantas pessoas mudaram de nome de squad ou cargo ao salvar (para o anúncio). */
const renamed = new WeakMap();

/** Tela Squads ou Cargos: tabela com Alterar e Excluir. */
export function renderCatalog(ctx, main, kind) {
  const { store } = ctx;
  const K = KIND[kind];
  const newBtn = h('button', { type: 'button', class: 'botao primario', id: K.button }, icon('plus'), ` ${K.New}`);
  const area = h('div', { class: 'area-pessoas' });
  const rowLink = (id) => area.querySelector(`button[data-edit="${CSS.escape(id)}"]`);
  // Acordeões de pessoas abertos: lidos da tela antes de redesenhar a tabela, para continuarem abertos.
  const open = new Set();
  const extra = { squad: 'papel', cargo: 'nivel', company: 'squad' }[kind];

  /** Coluna Pessoas: o número; com pessoas, um acordeão (details) que abre a lista com links. */
  function peopleCell(x, who) {
    if (!who.length) return h('td', {}, '0');
    const where = kind === 'company' ? `na empresa ${x.name}` : `no ${K.one} ${x.name}`;
    // name igual em todos: acordeão exclusivo do navegador (abrir um fecha o outro).
    const details = h('details', { class: 'acordeao-pessoas', name: `pessoas-${kind}`, dataset: { itemId: x.id, key: fold(x.name) }, open: open.has(x.id) || open.has(fold(x.name)) },
      h('summary', {}, icon('down'), ` ${plural(who.length, 'pessoa', 'pessoas')}`, h('span', { class: 'visualmente-oculto' }, ` ${where}`)),
      h('ul', { class: 'lista-acordeao', 'aria-label': `Pessoas ${where}` }, ...byName(who).map((p) => h('li', {},
        h('a', { href: `#/pessoas/${encodeURIComponent(p.id)}`, dataset: { personId: p.id } }, p.name),
        p[extra] ? h('span', { class: 'acordeao-extra' }, ` ${p[extra]}`) : null))));
    details.addEventListener('toggle', () => {
      // O aviso de "abriu" chega um pouco depois: se a tabela já foi redesenhada, este acordeão
      // saiu da tela e não pode fechar o novo (que já veio aberto no lugar dele).
      if (!details.open || !details.isConnected) return;
      // Navegador sem o name do details: fecha os outros aqui.
      for (const d of area.querySelectorAll('details.acordeao-pessoas[open]')) if (d !== details) d.open = false;
      // O de cima fechou e a tabela subiu: a linha aberta continua à vista, sem pular.
      const s = details.querySelector('summary');
      if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' });
    });
    return h('td', { class: 'col-pessoas' }, details);
  }

  function paint(focusId = null) {
    // Qual acordeão está aberto agora (só um; pelo id e pelo nome: uma empresa pode voltar com outro id).
    open.clear();
    const was = area.querySelector('details.acordeao-pessoas[open]');
    if (was) { open.add(was.dataset.itemId); open.add(was.dataset.key); }
    const list = byName(store[K.list]);
    if (!list.length) {
      area.replaceChildren(h('p', { class: 'vazio' }, kind === 'company' ? 'Nenhuma empresa cadastrada. Use Nova empresa.' : `Nenhum ${K.one} cadastrado. Use ${K.New}.`));
    } else {
      area.replaceChildren(h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-pessoas' },
        h('caption', {}, `${K.Title}, ${list.length}`),
        h('thead', {}, h('tr', {}, ...(kind === 'company' ? ['Nome', 'Pessoas', 'Squads', 'Ações'] : ['Nome', K.ChildMany, 'Pessoas', 'Empresas', 'Ações']).map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
        h('tbody', {}, ...list.map((x) => {
          const kids = kind === 'company' ? [] : store.childrenOf(kind, x.id).map((c) => c.name);
          const who = store.peopleWith(K.personField, x.name);
          const people = who.length;
          const edit = h('button', { type: 'button', class: 'botao texto', 'aria-label': `Alterar ${x.name}`, dataset: { edit: x.id }, onclick: () => edit_(x) }, 'Alterar');
          const del = h('button', { type: 'button', class: 'botao texto perigo', 'aria-label': `Excluir ${x.name}`, onclick: () => remove(x) }, 'Excluir');
          const cells = kind === 'company'
            ? [peopleCell(x, who), h('td', {}, people ? store.squadsOfCompany(x.name).map(([s, n]) => `${s} ${n}`).join(', ') : '—')]
            : [h('td', {}, kids.length ? kids.join(', ') : '—'), peopleCell(x, who), h('td', {}, people ? companyText(companyCounts(who)) : '—')];
          const tr = h('tr', { dataset: { itemId: x.id } },
            h('th', { scope: 'row' }, x.name),
            ...cells,
            h('td', { class: 'col-acoes' }, kind === 'cargo' ? [h('a', { class: 'botao texto', href: expectationsHref(x.id), 'aria-label': `Expectativas de ${x.name}` }, 'Expectativas…'), ' '] : null, edit, ' ', del));
          tr.addEventListener('keydown', (e) => {
            if (e.key === 'F2' && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); edit_(x); }
          });
          return tr;
        })))));
    }
    if (focusId) focusEl((focusId === 'new' ? newBtn : rowLink(focusId)) || newBtn);
  }

  async function edit_(x) {
    const saved = await catalogDialog(ctx, kind, store.catalogItem(K.list, x.id));
    if (!saved) return;
    if (kind !== 'company') announce(savedMessage(ctx, kind, saved, false));
    paint();
    afterDialog(() => rowLink(saved.id));
  }

  function remove(x) {
    // Sem pergunta: as pessoas continuam com o texto do campo, e dá para desfazer.
    const list = byName(store[K.list]).map((y) => y.id);
    const i = list.indexOf(x.id);
    store[K.remove](x.id);
    announce(K.deleted(x.name));
    showUndo(ctx, `${K.deleted(x.name)}.`);
    const rest = byName(store[K.list]);
    paint(rest[Math.min(i, rest.length - 1)] ? rest[Math.min(i, rest.length - 1)].id : 'new');
  }

  newBtn.addEventListener('click', async () => {
    const saved = await catalogDialog(ctx, kind);
    if (!saved) return;
    if (kind !== 'company') announce(savedMessage(ctx, kind, saved, true));
    paint();
    afterDialog(() => rowLink(saved.id));
  });

  main.replaceChildren(
    h('p', { class: 'voltar' }, h('a', { href: '#/pessoas' }, 'Pessoas')),
    h('h1', { tabindex: '-1' }, K.Title),
    h('p', { class: 'dica' }, {
      squad: 'Cada squad tem os seus papéis. Um papel criado num squad pode ser escolhido nos outros. No cadastro da pessoa, o campo Papel sugere os papéis do squad dela.',
      cargo: 'Cada cargo tem os seus níveis. Um nível criado num cargo pode ser escolhido nos outros. No cadastro da pessoa, o campo Nível sugere os níveis do cargo dela.',
      company: 'As empresas das pessoas do time. No cadastro da pessoa, o campo Empresa sugere estas. Renomear uma empresa muda o nome nas pessoas dela; excluir não mexe nas pessoas.',
    }[kind]),
    h('div', { class: 'linha-botoes' }, newBtn),
    area);
  paint();
  return {
    title: K.Title,
    update() {
      const a = document.activeElement;
      const row = a && area.contains(a) ? a.closest('tr') : null;
      const label = a && a.getAttribute ? a.getAttribute('aria-label') : null;
      paint();
      if (row && !area.contains(document.activeElement)) {
        const fresh = area.querySelector(`tr[data-item-id="${CSS.escape(row.dataset.itemId)}"]`);
        // Foco estava no acordeão (ou numa pessoa dele): volta para o mesmo lugar.
        if (fresh && a.tagName === 'SUMMARY') { const s = fresh.querySelector('summary'); if (s) { focusEl(s, { preventScroll: true }); return; } }
        if (fresh && a.dataset && a.dataset.personId) {
          const same = fresh.querySelector(`a[data-person-id="${CSS.escape(a.dataset.personId)}"]`) || fresh.querySelector('summary');
          if (same) { focusEl(same, { preventScroll: true }); return; }
        }
        const same = label && [...area.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);
        focusEl(same || rowLink(row.dataset.itemId), { preventScroll: true });
      }
    },
  };
}

/** Foco depois de fechar a janela, à prova do Safari (que devolve o foco um pouco depois). */
export function afterDialog(find) {
  const put = () => { const el = find(); if (el) focusEl(el); return el; };
  if (!put()) return;
  const fix = () => { const a = document.activeElement; if (!a || a === document.body || !a.isConnected) put(); };
  setTimeout(fix, 0);
  setTimeout(fix, 60);
}
