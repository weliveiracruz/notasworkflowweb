// Notas Workflow Web - tela Candidatos (#/pessoas/candidatos) e a página de cada um
// (#/pessoas/candidatos?id=…), com as anotações da entrevista já no campo de texto e o histórico. Candidatos
// não se misturam ao time: ao virar Contratado, a pessoa é criada em Pessoas.

import { unknownHint, withUnknown } from '../unknown.js';
import { h, nextId, icon, focusEl } from '../dom.js';
import { announce, announceError } from '../announce.js';
import { modal, confirmDialog, menuButton } from '../dialogs.js';
import { showUndo } from '../actions.js';
import { copyRich } from '../clipboard.js';
import { historySection, historyCount, quickHistory } from '../history.js';
import { contentField, labelledField } from '../contentField.js';
import { escapeHtml, escapeAttr } from '../../core/markup.js';
import { MAX_NAME, MAX_CONTENT } from '../../core/model.js';
import { dayLong, todayLocal } from '../../core/people.js';
import { STAGES, NO_VALUE, stageName, listCandidates, isEmail, digits, historyOf } from '../../core/candidates.js';
import { catalogDialog } from './catalogs.js';
import { focusAfterDialog, focusKey, refocus, personDialog } from './people.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const LIST = '#/pessoas/candidatos';
export const candidateHref = (id) => `${LIST}?id=${encodeURIComponent(id)}`;
const sameText = (a, b) => String(a || '').localeCompare(String(b || ''), 'pt-BR', { sensitivity: 'base' }) === 0;
const personHref = (id) => `#/pessoas/${encodeURIComponent(id)}`;
const PRIVACY = 'Escreva só o que tem relação com a vaga. Nada de idade, saúde ou vida pessoal.';
const day = (iso) => dayLong(todayLocal(Date.parse(iso)));
const phoneLink = (c) => (digits(c.phone) ? h('a', { href: `tel:${c.phone.replace(/[^\d+]/g, '')}` }, c.phone) : c.phone || '—');
/** Só o endereço, codificado: nada nele vira cópia, assunto ou texto da mensagem. */
export const mailHref = (email) => `mailto:${encodeURIComponent(email.trim()).replace(/%40/g, '@')}`;
const mailLink = (c) => (isEmail(c.email) ? h('a', { href: mailHref(c.email) }, c.email) : c.email || '—');

/** O cargo por escrito: "QA (não está em Cargos)" quando não há um cargo com esse nome. */
const cargoText = (store, value) => { const c = store.candidateCargo(value); return !c.name ? '—' : c.known ? c.name : `${c.name} (não está em Cargos)`; };

// ---- mudar de etapa, copiar e excluir (na lista, na página e na janela) ----------------------------

/** Já existe alguém no Time com o mesmo nome: 'use', 'new' ou undefined. */
function namesakeDialog(c, person) {
  return modal({
    title: 'Já existe alguém com este nome no Time',
    isConfirm: true,
    build(close) {
      const extra = [person.cargo, person.squad].filter(Boolean).join(', ');
      const use = h('button', { type: 'button', class: 'botao primario', onclick: () => close('use') }, 'Usar essa pessoa');
      return {
        body: h('div', {}, h('p', {}, `${person.name}${extra ? ` (${extra})` : ''}${person.archivedAt ? ', arquivada,' : ''} já está em Pessoas. ${c.name} é a mesma pessoa?`),
          h('div', { class: 'janela-botoes' },
            h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
            h('button', { type: 'button', class: 'botao secundario', onclick: () => close('new') }, 'Criar outra'), use)),
        initialFocus: use,
      };
    },
  });
}

/** Muda a etapa com anúncio e Desfazer. Resolve com false se cancelou. */
export async function moveCandidate(ctx, id, stage) {
  const { store } = ctx;
  const c = store.getCandidate(id);
  let usePersonId = null;
  if (stage === 'hired' && !(c.personId && store.getPerson(c.personId))) {
    const p = store.teamNamesake(c.name);
    if (p) {
      const r = await namesakeDialog(c, p);
      if (!r) return false;
      if (r === 'use') usePersonId = p.id;
    }
  }
  const r = store.setCandidateStage(id, stage, { usePersonId });
  if (stage === 'hired') {
    const msg = `${c.name} agora está no Time`;
    announce(msg);
    showUndo(ctx, `${msg}.`, { label: 'Completar cadastro', action: async () => {
      const saved = await personDialog(ctx, store.getPerson(r.person.id));
      if (saved) announce(`${saved.name} salva`);
    } });
  } else if (r.left) {
    const msg = `${c.name}: ${stageName(stage)}. A pessoa continua no Time`;
    announce(msg);
    showUndo(ctx, `${msg}.`, { label: 'Abrir a pessoa', action: () => ctx.navigate(personHref(r.left.id)) });
  } else {
    announce(`${c.name}: ${stageName(stage)}`);
    showUndo(ctx, `${c.name}: ${stageName(stage)}.`);
  }
  return true;
}

/** Abre uma mensagem para o candidato no programa de e-mail do computador. Nada é enviado. Resolve com true se mudou o cadastro. */
async function mailCandidate(ctx, c) {
  if (isEmail(c.email)) {
    announce(`Abrindo o e-mail para ${c.name}`);
    const a = document.createElement('a');
    a.href = mailHref(c.email);
    a.click();
    return false;
  }
  const ok = await confirmDialog(c.email
    ? { title: 'E-mail incompleto', message: `O e-mail de ${c.name} não está completo: ${c.email}. Corrija para enviar.`, confirmLabel: 'Corrigir e-mail', cancelLabel: 'Cancelar' }
    : { title: 'Sem e-mail', message: `${c.name} não tem e-mail cadastrado.`, confirmLabel: 'Cadastrar e-mail', cancelLabel: 'Cancelar' });
  return Boolean(ok && await candidateDialog(ctx, ctx.store.getCandidate(c.id), { focus: 'email' }));
}

async function copyContact(c) {
  const lines = [c.name, c.phone, c.email].filter(Boolean);
  const mail = isEmail(c.email) ? `<a href="mailto:${escapeAttr(c.email)}">${escapeHtml(c.email)}</a>` : escapeHtml(c.email);
  const html = `<p>${[escapeHtml(c.name), escapeHtml(c.phone), mail].filter(Boolean).join('<br>')}</p>`;
  if (await copyRich(html, lines.join('\n'))) announce(`Contato de ${c.name} copiado`);
  else announceError('O navegador não deixou copiar. Tente de novo.');
}

/** Pergunta e exclui. Resolve com true se excluiu. */
async function removeCandidate(ctx, c) {
  const how = await modal({
    title: 'Excluir candidato',
    isConfirm: true,
    build(close) {
      const no = h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Não');
      return {
        body: h('div', {}, h('p', {}, `Excluir ${c.name}? Fica 30 dias na Lixeira. Excluir de vez apaga agora, sem volta.`),
          h('div', { class: 'janela-botoes' }, no,
            h('button', { type: 'button', class: 'botao secundario', onclick: () => close('forever') }, 'Excluir de vez agora'),
            h('button', { type: 'button', class: 'botao perigo', onclick: () => close('trash') }, 'Excluir'))),
        initialFocus: no,
      };
    },
  });
  if (!how) return false;
  ctx.store.deleteCandidate(c.id, { forever: how === 'forever' });
  announce(how === 'forever' ? `${c.name} excluído de vez` : `${c.name} excluído`);
  if (how === 'trash') showUndo(ctx, `${c.name} excluído.`);
  else document.getElementById('avisos').replaceChildren();
  return true;
}

// ---- janela Novo candidato / Alterar -----------------------------------------------------------

/** Resolve com o candidato salvo, ou undefined. */
export function candidateDialog(ctx, candidate = null, { focus = 'name' } = {}) {
  const { store } = ctx;
  let cancel = null;
  return modal({
    title: candidate ? `Alterar ${candidate.name}` : 'Novo candidato',
    className: 'janela-pessoa',
    build(close) {
      const errors = {};
      const field = (key, label, el, { hint = null, extra = null } = {}) => {
        const id = nextId('campo');
        const errId = nextId('erro');
        const hintId = hint ? nextId('dica') : null;
        el.id = id;
        el.setAttribute('aria-describedby', [hintId, errId].filter(Boolean).join(' '));
        errors[key] = h('p', { id: errId, class: 'erro-campo', hidden: true });
        return h('div', { class: `campo${extra ? ' campo-tipo' : ''}` }, h('label', { for: id }, label), hint ? h('p', { id: hintId, class: 'dica' }, hint) : null,
          extra ? h('div', { class: 'linha-botoes' }, el, extra) : el, errors[key]);
      };
      const text = (value, attrs = {}) => h('input', { type: 'text', maxlength: MAX_NAME, autocomplete: 'off', value: value || '', ...attrs });
      const c = candidate || {};
      const name = text(c.name, { lang: 'pt-BR', required: true });
      const phone = text(c.phone, { type: 'tel', inputmode: 'tel' });
      const email = text(c.email, { type: 'email', inputmode: 'email', spellcheck: 'false' });
      // Cargo: só os cadastrados em Pessoas > Cargos. Um nome que não está lá continua à escolha até ser trocado.
      const cargo = h('select', {});
      const fillCargos = (value) => {
        const names = store.cargos.map((x) => x.name).sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base', numeric: true }));
        const cur = store.candidateCargo(value);
        cargo.replaceChildren(h('option', { value: '' }, 'Sem cargo'), ...names.map((n) => h('option', { value: n }, n)), ...(cur.name && !cur.known ? [h('option', { value: cur.name }, cargoText(store, cur.name))] : []));
        cargo.value = cur.name;
      };
      // Nível: só os do cargo escolhido; sem cargo cadastrado, todos.
      const level = h('select', {});
      const levelsOf = () => (store.candidateCargo(cargo.value).known ? store.suggestionsFor('nivel', { cargo: cargo.value }) : store.candidateLevels());
      const fillLevels = (value, keep) => {
        const names = levelsOf();
        const mine = names.find((n) => sameText(n, value));
        const odd = value && !mine && keep;
        level.replaceChildren(h('option', { value: '' }, 'Sem nível'), ...names.map((n) => h('option', { value: n }, n)), ...(odd ? [h('option', { value }, `${value} (não está neste cargo)`)] : []));
        level.value = mine || (odd ? value : '');
      };
      fillCargos(c.profile);
      fillLevels(c.level, true);
      const cargoChanged = () => {
        const before = level.value;
        fillLevels(before, false);
        if (before && !level.value) announce(`O cargo ${cargo.value} não tem o nível ${before}. Agora: Sem nível`);
      };
      cargo.addEventListener('change', cargoChanged);
      const newCargo = h('button', { type: 'button', class: 'botao secundario', onclick: async () => {
        const item = await catalogDialog(ctx, 'cargo');
        if (item) {
          fillCargos(item.name);
          paintHelp();
          announce(`Cargo ${item.name} criado e escolhido`);
          cargoChanged();
        }
        focusEl(item ? cargo : newCargo);
      } }, 'Novo cargo…');
      const toCargos = h('a', { href: '#/pessoas/cargos', onclick: async (e) => {
        e.preventDefault();
        if (await cancel() !== false) ctx.navigate('#/pessoas/cargos');
      } }, 'Abrir Cargos');
      const cargoHelp = h('span', {});
      const paintHelp = () => { cargoHelp.textContent = store.cargos.length ? 'Cadastre os cargos em Pessoas > Cargos. ' : 'Nenhum cargo cadastrado. Cadastre primeiro em Pessoas > Cargos. '; };
      paintHelp();
      const stage = h('select', { required: true }, ...STAGES.map(([id, label]) => h('option', { value: id }, label)));
      stage.value = c.stage || 'contact';
      const { field: notes, el: notesBox } = labelledField(ctx, 'Anotações da entrevista', { html: c.notes || '', rows: 6, maxlength: MAX_CONTENT, more: `Pode ficar em branco agora. ${PRIVACY}` });
      const fail = (key, el, msg) => {
        errors[key].hidden = false;
        errors[key].replaceChildren(icon('warn'), ` ${msg}`);
        el.setAttribute('aria-invalid', 'true');
      };
      const state = () => JSON.stringify([name, phone, email, cargo, level, stage].map((x) => x.value).concat(notes.html));
      const submit = async () => {
        for (const e of Object.values(errors)) e.hidden = true;
        for (const el of [name, phone, email]) el.removeAttribute('aria-invalid');
        const bad = [];
        if (!name.value.trim()) { fail('name', name, 'Digite o nome do candidato'); bad.push([name, 'Digite o nome do candidato']); }
        if (email.value.trim() && !isEmail(email.value)) { const m = 'Este e-mail não está completo. Exemplo: ana@empresa.com.br'; fail('email', email, m); bad.push([email, m]); }
        if (bad.length) { bad[0][0].focus(); announceError(bad[0][1]); return; }
        const twin = store.sameContact({ email: email.value, phone: phone.value }, c.id);
        if (twin && (!candidate || c.email !== email.value.trim() || c.phone !== phone.value.trim())) {
          const ok = await confirmDialog({ title: 'Contato repetido', confirmLabel: 'Salvar mesmo assim', cancelLabel: 'Voltar ao cadastro', message: `${twin.candidate.name} já tem este ${twin.by}. Salvar mesmo assim?` });
          if (!ok) return;
        }
        const fields = { name: name.value, phone: phone.value, email: email.value, profile: cargo.value, level: level.value, notes: notes.empty ? '' : notes.html };
        try {
          const saved = candidate ? store.updateCandidate(c.id, fields) : store.createCandidate({ ...fields, stage: stage.value });
          close({ id: saved.id, stage: stage.value });
        } catch (e) { announceError(e.message); }
      };
      const form = h('form', { onsubmit: (e) => { e.preventDefault(); submit(); } },
        field('name', 'Nome (obrigatório)', name),
        field('phone', 'Telefone', phone),
        field('email', 'E-mail', email),
        field('profile', 'Cargo', cargo, { hint: [cargoHelp, toCargos], extra: newCargo }),
        field('level', 'Nível', level),
        field('stage', 'Etapa (obrigatório)', stage),
        unknownHint(candidate, 'stage', stage),
        notesBox,
        h('div', { class: 'janela-botoes' },
          h('button', { type: 'button', class: 'botao secundario', onclick: () => cancel() }, 'Cancelar'),
          h('button', { type: 'submit', class: 'botao primario' }, 'Salvar')));
      const before = state();
      cancel = async () => {
        if (state() !== before && !await confirmDialog({ title: 'Descartar o que foi digitado?', message: 'O cadastro ainda não foi salvo.', confirmLabel: 'Descartar', cancelLabel: 'Continuar', danger: true })) return false;
        close(undefined);
        return true;
      };
      return { body: form, initialFocus: focus === 'email' ? email : name };
    },
    onCancel: () => cancel && cancel(),
  }).then(async (r) => {
    if (!r) return undefined;
    // A etapa vai por último: Contratado cria a pessoa e pode perguntar.
    let c = ctx.store.getCandidate(r.id);
    announce(`Cadastro de ${c.name} salvo`);
    if (r.stage !== c.stage) await moveCandidate(ctx, c.id, r.stage);
    c = ctx.store.getCandidate(r.id);
    return c;
  });
}

// ---- lista ---------------------------------------------------------------------------------------

export function renderCandidates(ctx, main, params) {
  if (params.get('id')) return renderCandidate(ctx, main, params.get('id'));
  const { store } = ctx;
  const ids = Object.fromEntries(['q', 'stage', 'profile', 'level'].map((k) => [k, nextId('filtro')]));
  const kept = ctx.candidateFilters || {}; // vale só nesta sessão, para voltar da página do candidato
  const q = h('input', { id: ids.q, type: 'search', autocomplete: 'off', value: kept.q || '' });
  const stage = h('select', { id: ids.stage }, h('option', { value: '' }, 'Em andamento'), h('option', { value: 'all' }, 'Todas'), ...STAGES.map(([id, n]) => h('option', { value: id }, n)));
  stage.value = kept.stage || '';
  const profile = h('select', { id: ids.profile });
  const level = h('select', { id: ids.level });
  const newBtn = h('button', { type: 'button', class: 'botao primario', id: 'novo-candidato' }, icon('plus'), ' Novo candidato');
  const summary = h('p', { class: 'resumo-squad' });
  const area = h('div', { class: 'area-pessoas' });
  const linkOf = (id) => area.querySelector(`a[data-candidate-id="${CSS.escape(id)}"]`);
  const actionsOf = (id) => area.querySelector(`tr[data-candidate-id="${CSS.escape(id)}"] [aria-haspopup="menu"]`);
  const filters = () => ({ q: q.value, stage: stage.value, profile: profile.value, level: level.value });
  const visible = () => listCandidates(store.candidates, filters());

  function fill(el, names, none, first, text = (n) => n) {
    const cur = el.options.length ? el.value : kept[first] || '';
    el.replaceChildren(h('option', { value: '' }, 'Todos'), ...names.map((n) => h('option', { value: n }, text(n))), h('option', { value: NO_VALUE }, none));
    el.value = cur;
    if (el.value !== cur) el.value = '';
  }
  function scope() {
    const parts = [stage.value === 'all' ? 'Todas as etapas' : stage.value ? stageName(stage.value) : 'Em andamento'];
    if (profile.value) parts.push(profile.value === NO_VALUE ? 'sem cargo' : `cargo ${profile.value}`);
    if (level.value) parts.push(level.value === NO_VALUE ? 'sem nível' : `nível ${level.value}`);
    if (q.value.trim()) parts.push(`com “${q.value.trim()}”`);
    return `${parts.join(', ')}: ${plural(visible().length, 'candidato', 'candidatos')}`;
  }

  function paint() {
    fill(profile, store.candidateCargoNames(), 'Sem cargo', 'profile', (n) => cargoText(store, n));
    fill(level, store.candidateLevels(), 'Sem nível', 'level');
    ctx.candidateFilters = filters();
    const list = visible();
    summary.textContent = store.candidates.length ? scope() : '';
    if (!list.length) { area.replaceChildren(h('p', { class: 'vazio' }, store.candidates.length ? 'Nenhum candidato com estes filtros.' : 'Nenhum candidato cadastrado. Use Novo candidato.')); return; }
    area.replaceChildren(h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-pessoas tabela-projetos' },
      h('caption', {}, `Candidatos, ${list.length}`),
      h('thead', {}, h('tr', {}, ...['Nome', 'Etapa', 'Cargo', 'Nível', 'Telefone', 'E-mail', 'Ações'].map((t) => h('th', { scope: 'col', class: t === 'Ações' ? 'col-acoes' : null }, t)))),
      h('tbody', {}, ...list.map((c) => {
        const tr = h('tr', { dataset: { candidateId: c.id } },
          h('th', { scope: 'row' }, h('a', { class: 'pessoa-nome', href: candidateHref(c.id), dataset: { candidateId: c.id } }, c.name), c.notes ? h('span', { class: 'cartao-tarefas' }, 'com anotações da entrevista') : null, historyOf(c).length ? h('span', { class: 'cartao-tarefas' }, historyCount(historyOf(c).length)) : null),
          h('td', {}, h('span', { class: `etapa etapa-${c.stage}` }, stageName(c.stage))), h('td', {}, cargoText(store, c.profile)), h('td', {}, c.level || '—'), h('td', { class: 'contato' }, phoneLink(c)), h('td', { class: 'contato' }, mailLink(c)),
          h('td', { class: 'col-acoes' }, menuButton({
            label: '', iconName: 'more', ariaLabel: `Ações de ${c.name}`, className: 'botao icone-so pequeno',
            items: () => [
              { label: 'Alterar…', action: () => edit(c) },
              { label: 'Nova anotação…', action: () => annotate(c) },
              { label: 'Enviar e-mail', action: () => mail(c) },
              ...STAGES.filter(([id]) => id !== c.stage).map(([id, n]) => ({ label: `Mover para ${n}`, action: () => move(c, id) })),
              { label: 'Copiar contato', action: () => copyContact(c) },
              { label: 'Excluir…', action: () => remove(c) },
            ],
          })));
        tr.addEventListener('keydown', (e) => {
          if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest('[role="menu"]')) return;
          if (e.key === 'F2') { e.preventDefault(); edit(c); }
          if (e.key === 'Delete') { e.preventDefault(); remove(c); }
        });
        return tr;
      })))));
  }
  /** A mesma linha ou, se saiu do filtro, a que ficou no lugar. */
  function near(id, before) {
    const now = visible().map((x) => x.id);
    const to = now.includes(id) ? id : now[Math.min(Math.max(before.indexOf(id), 0), now.length - 1)];
    return (to && linkOf(to)) || newBtn;
  }
  const order = () => visible().map((x) => x.id);
  async function edit(c) {
    const before = order();
    const saved = await candidateDialog(ctx, store.getCandidate(c.id));
    if (!saved) return;
    paint();
    focusAfterDialog(() => near(c.id, before));
  }
  async function annotate(c) {
    const said = await quickHistory(ctx, store.getCandidate(c.id));
    if (said) { paint(); announce(said); }
    focusAfterDialog(() => actionsOf(c.id) || newBtn);
  }
  async function mail(c) {
    if (await mailCandidate(ctx, store.getCandidate(c.id))) paint();
    focusAfterDialog(() => actionsOf(c.id) || newBtn);
  }
  async function move(c, to) {
    const before = order();
    if (!await moveCandidate(ctx, c.id, to)) { focusEl(linkOf(c.id)); return; }
    paint();
    focusAfterDialog(() => near(c.id, before));
  }
  async function remove(c) {
    const before = order();
    if (!await removeCandidate(ctx, c)) return;
    paint();
    focusAfterDialog(() => near(c.id, before));
  }
  newBtn.addEventListener('click', async () => {
    const saved = await candidateDialog(ctx);
    if (!saved) return;
    if (!visible().some((x) => x.id === saved.id)) { q.value = ''; profile.value = ''; level.value = ''; stage.value = ['hired', 'rejected'].includes(saved.stage) ? saved.stage : ''; }
    paint();
    focusAfterDialog(() => linkOf(saved.id) || newBtn);
  });
  for (const el of [stage, profile, level]) el.addEventListener('change', () => { paint(); announce(scope()); });
  let timer = null;
  q.addEventListener('input', () => { paint(); clearTimeout(timer); timer = setTimeout(() => { if (q.isConnected) announce(scope()); }, 500); });
  const field = (id, label, el) => h('div', { class: 'campo' }, h('label', { for: id }, label), el);
  // Ao voltar para Pessoas, o foco vai para o botão Candidatos.
  const back = h('a', { href: '#/pessoas', onclick: () => { ctx.pendingFocus = { selector: '#abrir-candidatos' }; } }, 'Pessoas');
  main.replaceChildren(
    h('p', { class: 'voltar' }, back),
    h('h1', { tabindex: '-1' }, 'Candidatos'),
    h('div', { class: 'linha-botoes' }, newBtn),
    h('div', { class: 'filtros-busca filtros-linha', role: 'group', 'aria-label': 'Filtros' },
      field(ids.q, 'Buscar (nome, telefone ou e-mail)', q), field(ids.stage, 'Etapa', stage), field(ids.profile, 'Cargo', profile), field(ids.level, 'Nível', level)),
    summary, area);
  paint();
  return { title: 'Candidatos', update() { const key = focusKey(main); paint(); refocus(main, key); } };
}

// ---- página do candidato ----------------------------------------------------------------------------

function renderCandidate(ctx, main, id) {
  const { store } = ctx;
  const get = () => store.getCandidate(id);
  const back = h('p', { class: 'voltar' }, h('a', { href: LIST, onclick: () => { ctx.pendingFocus = { selector: `a[data-candidate-id="${CSS.escape(id)}"]` }; } }, 'Candidatos'));
  if (!get()) {
    main.replaceChildren(back, h('h1', { tabindex: '-1' }, 'Candidato não encontrado'));
    return { title: 'Candidato não encontrado' };
  }
  const h1 = h('h1', { tabindex: '-1' });
  const info = h('section', { class: 'cartao-secao', 'aria-labelledby': 'candidato-cadastro' });
  const textId = nextId('campo');
  const status = h('p', { class: 'situacao' });
  let timer = null;
  const text = contentField(ctx, {
    id: textId, labelledBy: 'candidato-entrevista', html: get().notes || '', rows: 16, maxlength: MAX_CONTENT, describedBy: ' ', more: `${PRIVACY} Salva sozinho; Esc salva e volta para a lista.`,
    onInput: () => { status.replaceChildren(' Alterações não salvas…'); clearTimeout(timer); timer = setTimeout(flush, 300); },
    onOpenLink: (nid) => { flush(); if (store.getNote(nid)) ctx.openNote(nid); },
  });
  let written = text.html;
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!get() || text.html === written) return;
    written = text.html;
    store.updateCandidate(id, { notes: written });
    status.replaceChildren(icon('check'), ' Salva automaticamente');
  }
  const history = historySection(ctx, id, { beforeChange: flush, onOpen: (nid) => { flush(); if (store.getNote(nid)) ctx.openNote(nid); } });
  text.el.addEventListener('focusout', flush);
  text.el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    flush();
    ctx.pendingFocus = { selector: `a[data-candidate-id="${CSS.escape(id)}"]` };
    ctx.navigate(LIST);
  });

  function paint() {
    const c = get();
    if (!c) return;
    h1.textContent = c.name;
    const person = c.personId ? store.getPerson(c.personId) : null;
    const row = (t, v) => [h('dt', {}, t), h('dd', {}, v)];
    info.replaceChildren(h('h2', { id: 'candidato-cadastro' }, 'Cadastro'),
      h('dl', { class: 'cadastro' }, ...row('Etapa', withUnknown(c, 'stage', `${stageName(c.stage)}, desde ${day(c.stageAt)}`)), ...row('Telefone', phoneLink(c)), ...row('E-mail', mailLink(c)), ...row('Cargo', cargoText(store, c.profile)), ...row('Nível', c.level || '—'),
        ...(person ? row('No Time', h('a', { href: personHref(person.id) }, person.name)) : [])),
      h('div', { class: 'linha-botoes' },
        h('button', { type: 'button', class: 'botao secundario', id: 'alterar-candidato', onclick: async () => {
          flush();
          const saved = await candidateDialog(ctx, get());
          if (!saved) return;
          written = saved.notes || '';
          text.set(written);
          paint();
          focusAfterDialog(() => info.querySelector('#alterar-candidato'));
        } }, 'Alterar'),
        menuButton({ label: 'Mover para…', items: () => STAGES.filter(([s]) => s !== get().stage).map(([s, n]) => ({ label: n, action: async () => { await moveCandidate(ctx, id, s); paint(); focusAfterDialog(() => info.querySelector('[aria-haspopup="menu"]')); } })) }),
        h('button', { type: 'button', class: 'botao secundario', onclick: () => copyContact(get()) }, 'Copiar contato'),
        h('button', { type: 'button', class: 'botao secundario', id: 'email-candidato', onclick: async () => {
          flush();
          if (!await mailCandidate(ctx, get())) return;
          written = get().notes || '';
          text.set(written);
          paint();
          focusAfterDialog(() => info.querySelector('#email-candidato'));
        } }, 'Enviar e-mail'),
        h('button', { type: 'button', class: 'botao texto perigo', onclick: async () => { flush(); if (await removeCandidate(ctx, get())) ctx.navigate(LIST); } }, 'Excluir…')));
  }
  main.replaceChildren(back, h1, info,
    h('section', { class: 'cartao-secao', 'aria-labelledby': 'candidato-entrevista' },
      h('h2', { id: 'candidato-entrevista' }, 'Anotações da entrevista'), text.hint, text.el, text.tools, status),
    history.section);
  paint();
  return {
    title: get().name,
    flush,
    update() {
      const c = get();
      if (!c) { h1.textContent = 'Candidato não encontrado'; info.replaceChildren(); history.refresh(); return; }
      // Mudado em outro computador (ou desfeito): o texto acompanha, se não há nada pendente aqui.
      const now = c.notes || '';
      if (text.html === written && now !== written && !text.el.contains(document.activeElement)) { written = now; text.set(now); }
      const key = focusKey(main);
      paint();
      refocus(main, key);
      history.refresh();
    },
  };
}
