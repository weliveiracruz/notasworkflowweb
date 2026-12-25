// Notas Workflow Web - seção Anexos da nota: anexar, abrir (baixar), renomear e remover, só com o
// teclado. A ferramenta copia o arquivo; o original fica onde estava. Nada é aberto na página.

import { h, icon, focusEl } from './dom.js';
import { announce, announceError } from './announce.js';
import { confirmDialog, promptDialog } from './dialogs.js';
import { showUndo } from './actions.js';
import { formatFullDateTime } from '../core/dates.js';
import { attachmentKey, freeFileName, isBlocked, sizeText, kindText, MAX_ATTACHMENT, BIG_ATTACHMENT } from '../core/attachments.js';
import { missingFiles } from '../storage/attachments.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const attachmentCount = (note) => { const n = ((note && note.attachments) || []).length; return n ? plural(n, 'anexo', 'anexos') : ''; };

export function attachmentsSection(ctx, noteId, { beforeChange, fallback }) {
  const { store } = ctx;
  const heading = h('h3', { id: 'nota-anexos' });
  const list = h('ul', { class: 'lista-tarefas' });
  const section = h('section', { class: 'secao-nota', 'aria-labelledby': 'nota-anexos' }, heading, list);
  const input = h('input', { type: 'file', multiple: true, hidden: true });
  let missing = new Set();
  let painted = null; // a lista que está na tela
  const items = () => ((store.getNote(noteId) || {}).attachments || []);
  const btn = (key, act) => list.querySelector(`li[data-anexo="${CSS.escape(key)}"] button[data-acao="${act}"]`);

  function paint() {
    const all = items();
    painted = (store.getNote(noteId) || {}).attachments;
    section.hidden = !all.length;
    heading.textContent = `Anexos (${all.length})`;
    list.replaceChildren(...all.map((a) => {
      const key = attachmentKey(a);
      const gone = missing.has(key);
      const b = (act, label, name, fn, extra = '') => h('button', { type: 'button', class: `botao texto pequeno ${extra}`, 'aria-label': `${label} ${a.name}`, dataset: { acao: act }, onclick: fn }, name);
      const li = h('li', { class: 'tarefa anexo', dataset: { anexo: key } },
        h('div', { class: 'linha-texto' }, h('span', { class: 'anexo-nome' }, a.name), h('span', { class: 'tarefa-nota' }, ` ${[kindText(a.file), sizeText(a.size), a.addedAt ? `anexado em ${formatFullDateTime(a.addedAt)}` : ''].filter(Boolean).join(', ')}`),
          gone ? h('p', { class: 'erro-campo' }, icon('warn'), ' O arquivo não está nesta pasta. Pode ainda não ter sincronizado ou ter sido apagado por fora.') : null),
        h('div', { class: 'anexo-acoes' }, b('abrir', 'Abrir', 'Abrir', () => open(a)), b('renomear', 'Renomear', 'Renomear…', () => rename(a)), b('remover', 'Remover', 'Remover…', () => remove(a), 'perigo')));
      li.addEventListener('keydown', (e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === 'F2') { e.preventDefault(); rename(a); }
        if (e.key === 'Delete') { e.preventDefault(); remove(a); }
      });
      return li;
    }));
  }
  /** Confere na pasta o que falta, sem segurar a tela. */
  async function check() {
    const all = items();
    if (!all.length || !ctx.attachments) return;
    try {
      const now = await missingFiles(ctx.attachments, all);
      if (!section.isConnected || (now.size === missing.size && [...now].every((k) => missing.has(k)))) return;
      const a = document.activeElement;
      const at = a && list.contains(a) ? [a.closest('li').dataset.anexo, a.dataset.acao] : null;
      missing = now;
      paint();
      if (at) focusEl(btn(...at));
    } catch { /* sem acesso à pasta agora: a linha fica como está */ }
  }

  async function open(a) {
    const key = attachmentKey(a);
    let file = null;
    try { file = await ctx.attachments.read(a.dir, a.file); } catch { file = null; }
    if (!file) {
      missing.add(key);
      paint();
      focusEl(btn(key, 'abrir'));
      announceError(`${a.name} não está nesta pasta. Pode ainda não ter sincronizado ou ter sido apagado por fora.`);
      return;
    }
    // Sempre baixado, com tipo genérico: a página nunca mostra o conteúdo.
    const url = URL.createObjectURL(new Blob([file], { type: 'application/octet-stream' }));
    const link = h('a', { href: url, download: a.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    announce(`${a.name} baixado. Abra pela lista de downloads do navegador`);
  }
  async function rename(a) {
    const key = attachmentKey(a);
    const v = await promptDialog({ title: `Renomear ${a.name}`, label: 'Nome do anexo', value: a.name, okLabel: 'Salvar' });
    if (v) {
      beforeChange();
      try { announce(`Anexo renomeado para ${store.renameAttachment(noteId, key, v).name}`); } catch (e) { announceError(e.message); }
      paint();
    }
    focusEl(btn(key, 'renomear') || fallback());
  }
  async function remove(a) {
    const key = attachmentKey(a);
    const ok = await confirmDialog({ title: 'Remover anexo', danger: true, confirmLabel: 'Remover', message: `Remover ${a.name} desta nota? O arquivo original, de onde ele veio, não muda.` });
    if (!ok) { focusEl(btn(key, 'remover')); return; }
    beforeChange();
    const i = items().findIndex((x) => attachmentKey(x) === key);
    store.removeAttachment(noteId, key);
    paint();
    announce(`${a.name} removido. Ctrl+Z desfaz`);
    showUndo(ctx, `Anexo ${a.name} removido.`);
    const rest = items();
    focusEl(rest.length ? btn(attachmentKey(rest[Math.min(i, rest.length - 1)]), 'remover') : fallback());
  }

  async function add(files) {
    const errors = [];
    const added = [];
    const big = [];
    if (!ctx.attachments) { announceError('Não dá para anexar agora. Abra as notas de novo.'); return; }
    announce(files.length === 1 ? 'Anexando o arquivo…' : `Anexando ${files.length} arquivos…`);
    beforeChange();
    let taken;
    try { taken = new Set([...(await ctx.attachments.files(noteId)).map((f) => f.file), ...items().filter((a) => a.dir === noteId).map((a) => a.file)]); } catch { taken = new Set(items().map((a) => a.file)); }
    for (const f of files) {
      if (isBlocked(f.name)) { errors.push(`${f.name} não foi anexado: programas e scripts não são aceitos.`); continue; }
      if (f.size > MAX_ATTACHMENT) { errors.push(`${f.name} não foi anexado: tem ${sizeText(f.size)}, e o máximo é 50 MB.`); continue; }
      const file = freeFileName(f.name, taken);
      try {
        await ctx.attachments.write(noteId, file, f);
        taken.add(file);
        added.push({ dir: noteId, file, name: file, size: f.size, addedAt: new Date().toISOString() });
        if (f.size > BIG_ATTACHMENT) big.push(f.name);
      } catch { errors.push(`${f.name} não foi anexado: não foi possível gravar o arquivo.`); }
    }
    if (added.length && store.getNote(noteId)) {
      beforeChange();
      store.addAttachments(noteId, added);
      paint();
      const n = items().length;
      const msg = `${added.length === 1 ? `${added[0].name} anexado` : `${added.length} arquivos anexados`}. ${plural(n, 'anexo', 'anexos')} na nota.${big.length ? ' Arquivo grande: pode demorar para sincronizar.' : ''}`;
      announce(msg);
      showUndo(ctx, msg);
      focusEl(btn(attachmentKey(added[0]), 'abrir'));
    } else focusEl(fallback());
    if (errors.length) announceError(errors.join(' '));
  }
  input.addEventListener('change', () => { const files = input.files ? [...input.files] : []; input.value = ''; if (files.length) add(files); });

  section.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      const r = store.undo();
      announce(r ? r.label : 'Nada para desfazer');
      paint();
      if (!section.contains(document.activeElement)) focusEl(list.querySelector('button') || fallback());
    }
  });
  paint();
  check();
  return { section, input, pick: () => input.click(), refresh() { if ((store.getNote(noteId) || {}).attachments === painted) return; const a = document.activeElement; const at = a && list.contains(a) && a.closest('li') ? [a.closest('li').dataset.anexo, a.dataset.acao] : null; paint(); check(); if (at) focusEl(btn(...at) || fallback()); } };
}
