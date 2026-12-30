// Notas Workflow Web - aplicação: escolha do armazenamento, rotas, atalhos e salvamento.

import { versionNotice, LOCKED_TEXT } from './unknown.js';
import { NotesStore } from '../core/store.js';
import { sanitizeData, byLane, parseIso, APP_VERSION } from '../core/model.js';
import { importInto } from '../core/merge.js';
import { buildExport } from '../core/exporter.js';
import { buildTemplateXlsx, readXlsxRows, rowsFromJson, rowsToImport, importSummary } from '../core/planilha.js';
import { buildProjectsTemplateXlsx, rowsToProjects, projectsImportSummary, PROJECTS_TEMPLATE_NAME, buildProjectsExportXlsx, projectsExportSummary, exportFileName } from '../core/planilha-projetos.js';
import { formatFullDateTime } from '../core/dates.js';
import { Persistence } from '../app/persistence.js';
import {
  FsAccessStorage, ServerStorage, LocalStorageOnly, downloadText, downloadBlob, idbGet,
} from '../storage/adapters.js';
import { VaultWorkerClient } from '../storage/vault-client.js';
import { VAULT_DIR } from '../core/vault.js';
import {
  importMarkdown, importMarkdownSummary, addReports, dirsOf, MD_RE, MD_BATCH, MAX_MD_FILE,
} from '../core/mdimport.js';
import { zipEntries, zipText } from '../core/zip.js';

/** Notas como arquivos .md na pasta "notas", dentro da pasta da ferramenta. */
// O trabalho com os arquivos (listar, conferir, montar e gravar) roda num Web Worker.
const fsVault = (dir) => new VaultWorkerClient({ kind: 'fs', label: dir.name, dir, code: VAULT_CODE });
const serverVault = (token) => new VaultWorkerClient({ kind: 'server', label: 'servidor local', token, code: VAULT_CODE });
import { h, icon, focusEl, releaseFields, wrapTab } from './dom.js';
import { showNotice } from './notices.js';
import { initAnnouncer, announce, announceError } from './announce.js';
import { loadPrefs, savePrefs } from './prefs.js';
import { priorityFlow, repaintDues } from './actions.js';
import { todayKey } from '../core/model.js';
import { actionFor, SHORTCUT_ACTIONS, PRIO_ACTIONS, displayCombo } from './shortcuts.js';
import { SearchClient } from './searchClient.js';
import { readDocument } from './importer.js';
import {
  newNoteDialog, isConfirmOpen, modal, filterLabel, menuButton, newNotebookDialog, newFolderFlow,
} from './dialogs.js';
import { renderHome, summaryText } from './views/home.js';
import { renderNotes, focusNotesTree } from './views/notes.js';
import { renderEditor } from './views/editor.js';
import { renderSearch } from './views/search.js';
import { FsAttachments, ServerAttachments, LocalAttachments, sweepAttachments } from '../storage/attachments.js';
import { topicDialog } from './agenda.js';
import { renderTemplates } from './views/templates.js';
import { renderTrash } from './views/trash.js';
import { renderPeople, annotationDialog } from './views/people.js';
import { renderProjects, projectDialog } from './views/projects.js';
import { renderSettings } from './views/settings.js';

/* global __SEARCH_WORKER_CODE__, __SYNC_WORKER_CODE__, __VAULT_WORKER_CODE__ */
const WORKER_CODE = typeof __SEARCH_WORKER_CODE__ !== 'undefined' ? __SEARCH_WORKER_CODE__ : null;
const SYNC_CODE = typeof __SYNC_WORKER_CODE__ !== 'undefined' ? __SYNC_WORKER_CODE__ : null;
const VAULT_CODE = typeof __VAULT_WORKER_CODE__ !== 'undefined' ? __VAULT_WORKER_CODE__ : null;

/** Worker que lê o arquivo mudado por outro computador e devolve só as diferenças. */
function syncWorker(storage) {
  if (!SYNC_CODE || typeof Worker === 'undefined' || storage.kind === 'local' || storage.vault) return null;
  let worker;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([SYNC_CODE], { type: 'text/javascript' })));
  } catch {
    return null;
  }
  let seq = 0;
  const waiting = new Map();
  worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (w) { waiting.delete(e.data.id); w(e.data); } };
  worker.onerror = () => { for (const [, w] of waiting) w({ ok: false }); waiting.clear(); };
  return (req) => new Promise((resolve) => {
    seq += 1;
    waiting.set(seq, resolve);
    const msg = { id: seq, kind: storage.kind, stamps: req.stamps, localOrderedAt: req.localOrderedAt };
    if (storage.kind === 'server') { msg.token = storage.token; msg.origin = location.origin; } else msg.dir = storage.dir;
    worker.postMessage(msg);
  });
}

const ROUTES = [
  ['', 'Home'],
  ['notas', 'Notas'],
  ['pessoas', 'Pessoas'],
  ['projetos', 'Projetos'],
  ['lixeira', 'Lixeira'],
  ['configuracoes', 'Configurações'],
];

const ctx = {
  prefs: loadPrefs(),
  view: null,
  pendingFocus: null,
  returnTo: null,
  started: false,
};
window.__nww = ctx;

ctx.savePrefs = (patch) => { ctx.prefs = savePrefs(patch); return ctx.prefs; };

const $ = (id) => document.getElementById(id);

// ---- aparência e ortografia ---------------------------------------------------------------

ctx.applyTheme = () => {
  const t = ctx.prefs.theme;
  if (t === 'system') document.documentElement.removeAttribute('data-tema');
  else document.documentElement.setAttribute('data-tema', t === 'dark' ? 'escuro' : 'claro');
};

ctx.applySpellcheck = () => {
  for (const el of document.querySelectorAll('input[type="text"], input[type="search"], textarea')) {
    if (el.classList.contains('campo-atalho') || el.id === 'campo-computador') continue;
    el.setAttribute('spellcheck', ctx.prefs.spellcheck ? 'true' : 'false');
    el.setAttribute('lang', ctx.prefs.spellLang);
  }
};

// ---- estado do salvamento no cabeçalho ----------------------------------------------------

function statusLabel(s) {
  if (ctx.persistence && ctx.persistence.readOnly) return 'Só para leitura';
  if (s.state === 'error') return 'Não salvo (tentando de novo)';
  if (s.state === 'dirty') return 'Alterações não salvas…';
  if (s.lastSavedAt) return `Salvo em ${formatFullDateTime(new Date(s.lastSavedAt).toISOString())}`;
  return 'Salvo';
}

function onStatus(s) {
  const el = $('estado-salvamento');
  if (el) el.replaceChildren(icon(s.state === 'error' ? 'warn' : 'check'), ` ${statusLabel(s)}`);
  if (el) el.dataset.estado = s.state;
  if (s.state === 'error' && s.first) announceError(`Não foi possível salvar as notas. Tentando de novo em ${ctx.prefs.autosaveSeconds} segundos.`);
  if (s.state === 'saved' && s.recovered) announce('As notas voltaram a ser salvas.');
  else if (s.state === 'saved' && ctx.prefs.announceAutosave && !ctx.manualSave) announce('Notas salvas');
  if (ctx.view && ctx.view.onStatus) ctx.view.onStatus();
}

/** Na Home, ao lado de "Salvo em …": quantas notas a Home está mostrando (com o filtro Mostrar). */
ctx.paintCount = () => {
  const el = $('contagem-notas');
  if (!el) return;
  const v = ctx.baseView;
  const n = v && v.count ? v.count() : null;
  if (n === null) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  el.textContent = `· ${n.toLocaleString('pt-BR')} ${n === 1 ? 'nota' : 'notas'} nesta visualização`;
};

ctx.saveNow = async () => {
  ctx.manualSave = true;
  try {
    return await ctx.persistence.save({ force: true });
  } finally {
    ctx.manualSave = false;
  }
};

// ---- armazenamento ------------------------------------------------------------------------

ctx.storageDescription = () => {
  const s = ctx.storage;
  if (!s) return '';
  if (s.kind === 'fs') return `Cada nota é um arquivo .md na pasta ${VAULT_DIR}, dentro da pasta ${s.label}: as pastas e os cadernos são pastas do computador. Dá para abrir e editar as notas em qualquer editor de texto; a ferramenta percebe as mudanças em até 15 segundos. Coloque a pasta ${s.label} dentro do OneDrive para ter as notas atualizadas em todos os computadores.`;
  if (s.kind === 'server') return `Cada nota é um arquivo .md na pasta ${VAULT_DIR}, dentro da pasta da ferramenta, gravado pelo servidor local: as pastas e os cadernos são pastas do computador. Dá para abrir e editar as notas em qualquer editor de texto; a ferramenta percebe as mudanças em até 15 segundos.`;
  return 'As notas estão só neste navegador: os arquivos .md não estão sendo gravados. Use Exportar dados para guardar uma cópia, ou abra a ferramenta pelo Chrome ou pelo Edge, ou pelo servidor local (Abrir Notas), para gravar o arquivo na pasta.';
};

ctx.canPickFolder = () => FsAccessStorage.supported() && (!ctx.storage || ctx.storage.kind !== 'server');

ctx.pickFolder = async () => {
  try {
    const dir = await FsAccessStorage.pick();
    if (ctx.started) {
      await ctx.persistence.save();
      location.reload();
      return;
    }
    await start(fsVault(dir));
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    announceError('Não foi possível usar essa pasta. Escolha outra pasta.');
  }
};

// "Pular para o conteúdo": o Firefox e o Safari não levam o foco ao alvo do link sozinhos, e o
// endereço (#conteudo) atrapalharia as rotas (#/notas…). Leva o foco ao <main> direto.
document.addEventListener('click', (e) => {
  const link = e.target && e.target.closest && e.target.closest('a.pular');
  if (!link) return;
  e.preventDefault();
  const main = $('conteudo');
  if (main) { main.focus(); main.scrollIntoView({ block: 'start' }); }
});

// Os links de dentro da ferramenta (#/…) trocam a tela aqui mesmo. Sem isto, a navegação fica por
// conta do navegador, e há Edge que abre outra janela com o index.html aberto direto do disco.
// Ctrl, Shift ou Alt com o clique, e o botão do meio, continuam com o navegador.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const link = e.target && e.target.closest && e.target.closest('a[href^="#/"]');
  if (!link || !ctx.started) return;
  e.preventDefault();
  // Link para uma nota no meio de um texto (anotações, descrições): fechar a nota volta para cá.
  if (link.dataset.linkNota) {
    if (ctx.store.getNote(link.dataset.linkNota)) ctx.openNote(link.dataset.linkNota); else announceError('Esta nota foi excluída.');
    return;
  }
  ctx.navigate(link.getAttribute('href'));
});

// Foco não encoberto (2.4.11): se o elemento focado ficou fora da janela, traz para dentro.
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!el || !el.getBoundingClientRect || el === document.body) return;
  requestAnimationFrame(() => {
    const r = el.getBoundingClientRect();
    if (r.height && (r.top < 0 || r.bottom > window.innerHeight)) el.scrollIntoView({ block: 'nearest' });
  });
});

function startScreen(remembered) {
  const main = $('conteudo');
  const items = [];
  if (remembered) {
    items.push(h('button', {
      type: 'button',
      class: 'botao primario',
      onclick: async () => {
        try {
          const state = await FsAccessStorage.permission(remembered, true);
          if (state === 'granted') await start(fsVault(remembered));
          else announceError('O navegador não deu permissão para a pasta. Tente de novo ou escolha a pasta.');
        } catch {
          announceError('Não foi possível abrir a pasta. Escolha a pasta de novo.');
        }
      },
    }, `Continuar com a pasta ${remembered.name}`));
  }
  items.push(h('button', { type: 'button', class: `botao ${remembered ? 'secundario' : 'primario'}`, onclick: () => ctx.pickFolder() }, 'Escolher a pasta da ferramenta…'));
  items.push(h('button', { type: 'button', class: 'botao secundario', onclick: () => start(new LocalStorageOnly()) }, 'Usar só este navegador'));
  main.replaceChildren(
    h('h1', { tabindex: '-1' }, remembered ? 'Continuar com as suas notas' : 'Escolha a pasta das notas'),
    h('p', {}, remembered
      ? `Cada nota é um arquivo .md na pasta ${VAULT_DIR}, dentro da pasta ${remembered.name}. Por segurança, o navegador pede para confirmar o acesso à pasta a cada vez que a ferramenta é aberta.`
      : `Escolha a pasta onde está esta ferramenta (por exemplo, NotasWorkflowWeb dentro do OneDrive). Cada nota será um arquivo .md na pasta ${VAULT_DIR}, dentro dela, gravado a cada 5 segundos. Se a pasta tiver o arquivo notas-workflow-web.json da versão anterior, as notas dele viram arquivos .md (o .json fica como está).`),
    h('div', { class: 'linha-botoes' }, ...items),
    h('p', { class: 'dica' }, 'Usar só este navegador guarda as notas no navegador, sem o arquivo: serve para experimentar ou quando não for possível escolher uma pasta.'),
  );
  document.title = 'Notas Workflow';
  $('conteudo').querySelector('h1').focus();
}

async function chooseStorage() {
  const token = ServerStorage.token();
  if (token) return start(serverVault(token));
  if (FsAccessStorage.supported()) {
    const remembered = await FsAccessStorage.remembered();
    if (remembered) {
      let state = 'prompt';
      try { state = await FsAccessStorage.permission(remembered, false); } catch { state = 'prompt'; }
      if (state === 'granted') return start(fsVault(remembered));
    }
    return startScreen(remembered);
  }
  $('avisos-topo').replaceChildren();
  showNotice('Este navegador não grava arquivos pela página. As notas ficam só neste navegador. Para gravar as notas como arquivos .md na pasta, abra a ferramenta pelo atalho Abrir Notas (servidor local) ou pelo Chrome ou Edge.');
  return start(new LocalStorageOnly());
}

async function start(storage) {
  ctx.storage = storage;
  ctx.attachments = !storage.vault ? new LocalAttachments() : storage.kind === 'fs' ? new FsAttachments(storage.opts.dir) : new ServerAttachments(storage.opts.token);
  ctx.store = new NotesStore(undefined, { device: ctx.prefs.device });
  ctx.persistence = new Persistence(ctx.store, storage, {
    onStatus,
    beforeSave: () => { if (ctx.view && ctx.view.flush) ctx.view.flush(); },
    syncDiff: syncWorker(storage),
    onNewer: ({ readOnly }) => {
      if (readOnly) ctx.store.lock(LOCKED_TEXT, () => announceError(LOCKED_TEXT));
      versionNotice(readOnly);
      if (ctx.started) onStatus({ state: 'saved', lastSavedAt: ctx.persistence.lastSavedAt });
    },
    onExternal: ({ conflicts }) => {
      if (conflicts.length) announce(`Notas atualizadas de outro computador. ${conflicts.length} ${conflicts.length === 1 ? 'nota foi mudada' : 'notas foram mudadas'} nos dois computadores: a outra versão virou uma nota com “versão de” no título.`);
      else announce(ctx.storage && ctx.storage.vault ? 'Notas atualizadas pelos arquivos da pasta' : 'Notas atualizadas de outro computador');
    },
  }, { intervalMs: ctx.prefs.autosaveSeconds * 1000 });
  let info;
  try {
    info = await ctx.persistence.open();
  } catch (e) {
    announceError('Não foi possível ler o arquivo das notas. Confira se a pasta existe e pode ser lida.');
    throw e;
  }
  const notices = [];
  if (info.notice && info.notice.kind === 'corrupt') notices.push(`O arquivo das notas estava danificado. Ele foi guardado como ${info.notice.name} e a cópia de segurança foi usada.`);
  if (info.notice && info.notice.kind === 'too-big') notices.push(`O arquivo das notas tem mais de 200 MB e não foi aberto. Ele foi guardado como ${info.notice.name || 'outro nome'}${ctx.store.notes.length ? ' e a cópia de segurança foi usada' : ''}.`);
  if (info.recovered) notices.push('Alterações que ainda não estavam no arquivo foram recuperadas deste navegador.');
  if (info.migrated) announce(`As notas do arquivo notas-workflow-web.json estão sendo gravadas como arquivos .md na pasta ${VAULT_DIR}. O arquivo .json continua na pasta, sem mudanças.`);
  if (notices.length) {
    for (const t of notices) showNotice(t);
    announceError(notices.join(' '));
  }
  ctx.search = new SearchClient(ctx.store, WORKER_CODE);
  ctx.store.on((change) => {
    // Mudanças vindas de outro computador redesenham a tela no quadro seguinte,
    // separando o trabalho da mesclagem do trabalho da tela (nenhuma tarefa longa).
    const views = () => [ctx.view, ctx.baseView !== ctx.view ? ctx.baseView : null].filter((v) => v && v.update);
    if (change && change.type === 'external') {
      setTimeout(() => { for (const v of views()) v.update(change); ctx.paintCount(); }, 0);
      return;
    }
    for (const v of views()) v.update(change);
    ctx.paintCount();
    if (ctx.pendingFocus) applyPendingFocus();
  });
  // Só no navegador: o arquivo não está sendo gravado. O aviso some em 20 s, como os outros;
  // a mesma informação continua em Configurações, em "Onde as notas ficam".
  if (storage.kind === 'local' && !$('avisos-topo').textContent.includes('só neste navegador')) {
    showNotice('As notas ficam só neste navegador: os arquivos .md não estão sendo gravados. Use Exportar dados, em Configurações, para guardar uma cópia.');
  }
  onStatus({ state: ctx.persistence.dirty ? 'dirty' : 'saved', lastSavedAt: ctx.persistence.lastSavedAt });
  ctx.persistence.start();
  ctx.persistence.warmUp();
  // Anexos de notas que já saíram da Lixeira: apagados com calma, depois de abrir.
  setTimeout(() => ctx.sweepAttachments(), 20000);
  if (info.created || info.recovered || info.migrated) ctx.persistence.save();
  ctx.started = true;
  render();
  document.body.classList.add('pronto');
  window.__nwwReadyMs = performance.now();
  // Abriu pelo cache do navegador: confere a pasta logo depois da primeira pintura, em segundo
  // plano. Só as diferenças são aplicadas; nada é anunciado se a pasta estava igual.
  if (info.cached) {
    setTimeout(() => {
      ctx.persistence.refresh().then((changed) => {
        document.body.classList.add('conferido');
        window.__nwwRefreshedMs = performance.now();
        // Com conflito, o aviso de conflito (onExternal) já foi falado.
        if (changed && !ctx.persistence.lastRefreshConflicts) announce('Notas atualizadas pelos arquivos da pasta');
      });
    }, 0);
  } else {
    document.body.classList.add('conferido');
  }
}

// ---- rotas --------------------------------------------------------------------------------

function parseRoute(hash = location.hash) {
  const raw = hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').map(decodeURIComponent);
  return { name: parts[0] || '', arg: parts[1] || null, params: new URLSearchParams(qs || '') };
}

function setNav(name) {
  for (const a of document.querySelectorAll('#navegacao a')) {
    if (a.dataset.rota === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

let lastRouteName = null;

function renderBase(route, main) {
  switch (route.name) {
    case 'notas': return route.arg === 'modelos' ? renderTemplates(ctx, main) : renderNotes(ctx, main, route.params);
    case 'busca': return renderSearch(ctx, main, route.params);
    // O antigo Organizar agora é a árvore de pastas e cadernos dentro de Notas.
    case 'organizar': return renderNotes(ctx, main, new URLSearchParams('foco=pastas'));
    case 'pessoas': return renderPeople(ctx, main, route.params, route.arg);
    case 'projetos': return renderProjects(ctx, main, route.params, route.arg);
    case 'lixeira': return renderTrash(ctx, main, route.params);
    case 'configuracoes': return renderSettings(ctx, main, route.params);
    default: return renderHome(ctx, main, route.params);
  }
}

// ---- a nota numa janela modal ---------------------------------------------------------------
// A nota abre num <dialog> por cima da tela de onde veio: Esc, o botão Fechar e o Voltar do
// navegador gravam o pendente e fecham a janela; a tela de baixo continua lá, atualizada.

let noteDlg = null;
/** Notas abertas por links, uma a partir da outra: fechar volta para a anterior. */
const noteTrail = [];

ctx.openLinkedNote = (from, to) => {
  if (!ctx.store.getNote(to)) { announceError('Esta nota foi excluída.'); return; }
  if (from === to) return;
  noteTrail.push({ from, to, returnTo: ctx.returnTo });
  ctx.returnTo = { hash: ctx.baseHash || '#/', noteId: to, laneId: null, laneOrder: [] };
  ctx.navigate(`#/nota/${encodeURIComponent(to)}`);
};

function openNoteDialog(route) {
  if (!noteDlg) {
    const dlg = h('dialog', { class: 'janela janela-nota', 'aria-labelledby': 'nota-titulo' });
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (ctx.view && ctx.view.leave) ctx.view.leave(); else ctx.navigate(ctx.baseHash || '#/');
    });
    dlg.addEventListener('keydown', (e) => { if (e.target.closest('dialog') === dlg) wrapTab(e, dlg); });
    document.body.append(dlg);
    dlg.showModal();
    noteDlg = dlg;
  }
  // Voltou pelo navegador para a nota de onde o link saiu: ela deixa de ser um passo pendente.
  const top = noteTrail[noteTrail.length - 1];
  if (top && top.from === route.arg) { noteTrail.pop(); ctx.returnTo = top.returnTo; }
  if (ctx.view && ctx.view.dispose) ctx.view.dispose();
  return renderEditor(ctx, noteDlg, route.params, route.arg);
}

function closeNoteDialog() {
  if (!noteDlg) return false;
  if (ctx.view && ctx.view.dispose) ctx.view.dispose();
  noteTrail.length = 0;
  const dlg = noteDlg;
  noteDlg = null;
  // Sem isso o navegador devolve o foco ao link que abriu a nota e, logo depois, a ferramenta o
  // leva à linha certa: o leitor de tela falaria duas vezes. Assim o foco vai direto à linha.
  if (dlg.contains(document.activeElement)) document.activeElement.blur();
  dlg.close();
  dlg.remove();
  return true;
}

ctx.isNoteOpen = () => Boolean(noteDlg);

/** Fecha a nota sem mexer no foco (para um atalho levar o foco a outro lugar, como a busca). */
ctx.closeNoteQuietly = () => {
  if (!noteDlg) return;
  if (ctx.view && ctx.view.flush) ctx.view.flush();
  if (ctx.persistence && ctx.persistence.dirty) ctx.persistence.save();
  closeNoteDialog();
  ctx.view = ctx.baseView;
  ctx.returnTo = null;
  ctx.pendingFocus = null;
  ctx.navigate(ctx.baseHash || '#/', { keepFocus: true });
};

function render() {
  if (!ctx.started) return;
  const route = parseRoute();
  const main = $('conteudo');
  const keepFocus = ctx.keepFocusOnRender;
  ctx.keepFocusOnRender = false;
  let view;
  if (route.name === 'nota') {
    // A tela de baixo: a de onde a nota foi aberta (ou a Home, num endereço aberto direto).
    if (!ctx.baseView) {
      ctx.baseHash = '#/';
      ctx.baseView = renderBase(parseRoute('#/'), main);
      setNav('');
    }
    view = openNoteDialog(route);
  } else {
    const hash = location.hash || '#/';
    const wasOpen = closeNoteDialog();
    if (wasOpen && ctx.baseView && ctx.baseHash === hash) {
      // Voltou da nota para a mesma tela: ela já está desenhada e atualizada.
      view = ctx.baseView;
    } else {
      releaseFields(main);
      view = renderBase(route, main);
      ctx.baseView = view;
      ctx.baseHash = hash;
    }
    setNav(route.name === 'busca' ? null : route.name === 'organizar' ? 'notas' : route.name);
  }
  ctx.view = view;
  ctx.route = route;
  ctx.paintCount();
  document.title = `${view.title} — Notas Workflow`;
  ctx.applySpellcheck();
  lastRouteName = route.name;
  if (ctx.pendingFocus && applyPendingFocus()) { ctx.renderedOnce = true; return; }
  if (keepFocus) { ctx.renderedOnce = true; return; }
  if (view.initialFocus) { view.initialFocus.focus(); return; }
  if (route.name === 'nota') { focusEl(noteDlg.querySelector('#nota-titulo')); return; }
  // No primeiro carregamento o foco fica no começo da página (link Pular para o conteúdo);
  // nas trocas de tela vai para o título, para o leitor de tela anunciar a nova tela.
  if (!ctx.renderedOnce) { ctx.renderedOnce = true; return; }
  focusEl(main.querySelector('h1'));
}

function applyPendingFocus() {
  const p = ctx.pendingFocus;
  if (!p || !ctx.view) return false;
  ctx.pendingFocus = null;
  if (p.noteId && ctx.view.focusNote && ctx.view.focusNote(p.noteId)) return true;
  if (p.selector) { const el = document.querySelector(p.selector); if (el) { focusEl(el); return true; } }
  if (p.noteId) { focusEl($('conteudo').querySelector('h1')); return true; }
  return false;
}

ctx.render = render;

ctx.navigate = (hash, { keepFocus = false } = {}) => {
  ctx.keepFocusOnRender = keepFocus;
  if (location.hash === hash) render(); else location.hash = hash;
};

ctx.openNote = (id, { from, focusContent = false } = {}) => {
  if (ctx.view && ctx.view.flush) ctx.view.flush();
  const note = ctx.store.getNote(id);
  let laneOrder = [];
  if (note) laneOrder = byLane(ctx.store.filtered(ctx.prefs.filter))[note.laneId].map((n) => n.id);
  const backHash = parseRoute().name === 'nota' ? (ctx.baseHash || '#/') : (location.hash || '#/');
  ctx.returnTo = { hash: backHash, from, noteId: id, laneId: note ? note.laneId : null, laneOrder };
  ctx.navigate(`#/nota/${encodeURIComponent(id)}${focusContent ? '?foco=conteudo' : ''}`);
};

ctx.backFromNote = (id, { moved = false, deleted = false } = {}) => {
  const step = noteTrail[noteTrail.length - 1];
  if (step && step.to === id && ctx.store.getNote(step.from)) {
    noteTrail.pop();
    ctx.returnTo = step.returnTo;
    ctx.pendingFocus = { selector: `.janela-nota [data-ligada="${CSS.escape(id)}"]` };
    ctx.navigate(`#/nota/${encodeURIComponent(step.from)}`);
    return;
  }
  const back = ctx.returnTo && ctx.returnTo.noteId === id ? ctx.returnTo : { hash: '#/', laneOrder: [] };
  let target = { noteId: id };
  if (moved || deleted) {
    // "Trabalhar a pilha": o foco vai para a próxima nota da mesma coluna (RF-08).
    const order = back.laneOrder || [];
    const i = order.indexOf(id);
    const still = (nid) => { const n = ctx.store.getNote(nid); return n && n.laneId === back.laneId; };
    const next = order.slice(i + 1).find(still) || order.slice(0, Math.max(0, i)).reverse().find(still);
    target = next ? { noteId: next } : { selector: back.laneId ? `#coluna-${back.laneId}, #raia-${back.laneId}` : 'h1' };
    if (!next && back.laneId) target = { selector: `#coluna-${back.laneId}` };
  }
  ctx.pendingFocus = target;
  ctx.returnTo = null;
  ctx.navigate(back.hash.startsWith('#/nota') ? (ctx.baseHash || '#/') : back.hash);
};

ctx.sweepAttachments = async () => {
  try { return await sweepAttachments(ctx.attachments, ctx.store.data); } catch { return 0; }
};

ctx.focusSearchInput = () => $('campo-busca').focus();

// ---- nova nota, documentos, importar e exportar --------------------------------------------

ctx.newNote = async ({ place, laneId, title } = {}) => {
  if (ctx.view && ctx.view.flush) ctx.view.flush();
  if (ctx.persistence && ctx.persistence.dirty) ctx.persistence.save();
  let defPlace = place;
  if (!defPlace) {
    const f = ctx.prefs.filter;
    if (f.kind === 'notebook') defPlace = { notebookId: f.id };
    else if (f.kind === 'folder') defPlace = { folderId: f.id };
  }
  const note = await newNoteDialog(ctx, { place: defPlace, laneId, title });
  if (!note) return null;
  // Sem anúncio: a nota abre com o foco no Conteúdo, e o leitor de tela fala só o nome do campo.
  ctx.openNote(note.id, { from: lastRouteName, focusContent: true });
  return note;
};

ctx.readDocument = readDocument;

ctx.noteFromDocument = ({ place } = {}) => {
  const input = h('input', { type: 'file', accept: '.docx,.pptx,.txt,.md,.html,.htm,.eml', hidden: true });
  document.body.append(input);
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    input.remove();
    if (!f) return;
    announce('Lendo o documento…');
    try {
      const doc = await readDocument(f);
      const before = ctx.store.notes.length;
      const note = await newNoteDialog(ctx, { title: doc.title, place, useTemplate: false });
      if (!note || ctx.store.notes.length === before) return;
      let text = doc.text;
      let cut = false;
      if (text.length > 1024 * 1024) { text = text.slice(0, 1024 * 1024); cut = true; }
      const { textToHtml } = await import('../core/markup.js');
      ctx.store.updateNote(note.id, { content: textToHtml(text) });
      if (cut) announce('O texto era longo demais: só a primeira parte foi usada (uma nota guarda até 1 MB).');
      ctx.openNote(note.id, { focusContent: true });
    } catch (e) {
      announceError(e.message);
    }
  });
  input.click();
};

ctx.exportData = () => {
  if (ctx.view && ctx.view.flush) ctx.view.flush();
  // Só as notas, os lugares e os modelos: pessoas, candidatos e projetos ficam de fora.
  const all = ctx.store.snapshot();
  const KINDS = ['note', 'notebook', 'folder', 'template'];
  const snap = Object.fromEntries(['format', 'version', 'app', 'savedAt', 'orderedAt', 'folders', 'notebooks', 'notes', 'templates'].map((k) => [k, all[k]]));
  snap.deleted = all.deleted.filter((t) => KINDS.includes(t.kind));
  snap.trash = all.trash.filter((e) => KINDS.includes(e.kind));
  // O que esta versão não conhece nestas pastas vai junto (o mesmo limite: só notas e modelos).
  const unknown = Object.fromEntries(Object.entries(all.unknown || {}).filter(([k]) => ['notas', 'modelos', 'dados'].includes(k)));
  if (Object.keys(unknown).length) snap.unknown = unknown;
  const text = ctx.persistence.serializer.serialize(snap);
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  downloadText(`notas-workflow-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`, text);
  announce(`Exportado: ${ctx.store.notes.length} notas`);
};

ctx.importDataFile = async (file) => {
  if (file.size > 200 * 1024 * 1024) { announceError('O arquivo tem mais de 200 MB e não foi aberto.'); return; }
  let incoming;
  try {
    incoming = sanitizeData(JSON.parse(await file.text()));
  } catch {
    announceError('Este arquivo não tem notas do Notas Workflow.');
    return;
  }
  const { data, counts } = importInto(ctx.store.data, incoming);
  ctx.store.load(data);
  ctx.store.emit({ type: 'loaded', ids: [], lanes: [] });
  await ctx.persistence.save({ force: true });
  const msg = `Importado: ${counts.notes} notas, ${counts.notebooks} cadernos e ${counts.folders} pastas novos; as notas que já existiam ficaram com a versão alterada por último.`;
  announce(msg);
  return msg;
};

// ---- planilha de importação de notas -----------------------------------------------------

ctx.downloadTemplate = () => {
  const bytes = buildTemplateXlsx({ folders: ctx.store.folders, notebooks: ctx.store.notebooks });
  const name = 'modelo-importacao-notas.xlsx';
  downloadBlob(name, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  announce(`Modelo baixado: ${name}`);
};

/** Importa notas de uma planilha .xlsx ou de um .json. Devolve o resumo, ou null se não deu. */
ctx.importNotesFile = async (file) => {
  if (!ctx.started) return null;
  if (file.size > 200 * 1024 * 1024) { announceError('O arquivo tem mais de 200 MB e não foi aberto.'); return null; }
  const lower = file.name.toLowerCase();
  try {
    let rows;
    if (lower.endsWith('.json')) {
      let value;
      try { value = JSON.parse(await file.text()); } catch { throw new Error('Este arquivo .json não pôde ser lido. Confira se ele não está danificado.'); }
      // Arquivo de dados da ferramenta ou do NotasWorkflowNVDA: a importação de dados de sempre.
      const isData = value && ((!Array.isArray(value) && (value.format === 'notas-workflow' || Array.isArray(value.notes) || Array.isArray(value.notebooks) || Array.isArray(value.folders)))
        || (Array.isArray(value) && value.some((x) => x && typeof x === 'object' && ('laneId' in x || 'notebookId' in x))));
      if (isData) return await ctx.importDataFile(file);
      rows = rowsFromJson(value);
      if (!rows) throw new Error('Este arquivo .json não tem notas. Use uma lista de objetos com Título, Status, Pasta, Caderno e Conteúdo, ou um arquivo de dados do Notas Workflow.');
    } else if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) {
      announce('Lendo a planilha…');
      rows = (await readXlsxRows(await file.arrayBuffer())).rows;
    } else if (lower.endsWith('.xls') || lower.endsWith('.ods') || lower.endsWith('.csv')) {
      throw new Error('Use uma planilha .xlsx: abra o arquivo no Excel e salve como Pasta de Trabalho do Excel (.xlsx).');
    } else {
      throw new Error('Escolha uma planilha do Excel (.xlsx) ou um arquivo .json.');
    }
    const { incoming, report } = rowsToImport(rows, ctx.store.data, { now: Date.now(), device: ctx.store.device });
    if (!report.notes) throw new Error('Nenhuma nota para importar: a planilha não tem linhas preenchidas abaixo dos nomes das colunas.');
    if (ctx.view && ctx.view.flush) ctx.view.flush();
    // As notas já vêm de makeNote/makeFolder/makeNotebook (válidas). Não passam por sanitizeData,
    // que descartaria a referência a pastas e cadernos que já existem e não estão no arquivo.
    const { data } = importInto(ctx.store.data, incoming);
    ctx.store.load(data);
    ctx.store.emit({ type: 'loaded', ids: [], lanes: [] });
    await ctx.persistence.save({ force: true });
    const msg = importSummary(report);
    announce(msg);
    return msg;
  } catch (e) {
    announceError(e && e.message ? e.message : 'Não foi possível importar as notas.');
    return null;
  }
};

// ---- planilha de importação de projetos --------------------------------------------------

ctx.downloadProjectsTemplate = () => {
  const s = ctx.store;
  const bytes = buildProjectsTemplateXlsx({ squads: s.data.squads, releases: s.data.releases, sprints: s.data.sprints, folders: s.folders, notebooks: s.notebooks });
  downloadBlob(PROJECTS_TEMPLATE_NAME, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  announce(`Modelo baixado: ${PROJECTS_TEMPLATE_NAME}`);
};

/** Exporta todos os projetos numa planilha .xlsx. Devolve o resumo, ou null se não há projetos. */
ctx.exportProjects = () => {
  if (!ctx.started) return null;
  const s = ctx.store;
  if (ctx.view && ctx.view.flush) ctx.view.flush();
  if (!s.data.projects.length) {
    announceError('Não há projetos para exportar. Cadastre em Projetos ou importe uma planilha.');
    return null;
  }
  const { bytes, report } = buildProjectsExportXlsx({ projects: s.data.projects, projectNotes: s.data.projectNotes, folders: s.folders, notebooks: s.notebooks });
  const name = exportFileName(Date.now());
  downloadBlob(name, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const msg = projectsExportSummary(report, name);
  announce(msg);
  return msg;
};

/** Importa projetos de uma planilha .xlsx. Devolve o resumo, ou null se não deu. */
ctx.importProjectsFile = async (file) => {
  if (!ctx.started) return null;
  const lower = file.name.toLowerCase();
  try {
    if (/\.(xls|ods|csv)$/.test(lower)) throw new Error('Use uma planilha .xlsx: abra o arquivo no Excel e salve como Pasta de Trabalho do Excel (.xlsx).');
    if (!/\.xls[xm]$/.test(lower)) throw new Error('Escolha uma planilha do Excel (.xlsx).');
    if (file.size > 50 * 1024 * 1024) throw new Error('O arquivo tem mais de 50 MB e não foi aberto. Divida a planilha em arquivos menores.');
    announce('Lendo a planilha…');
    const { rows } = await readXlsxRows(await file.arrayBuffer(), { sheet: 'projetos' });
    const s = ctx.store;
    const { incoming, report } = rowsToProjects(rows, { projects: s.data.projects, squads: s.data.squads, releases: s.data.releases, sprints: s.data.sprints, folders: s.folders, notebooks: s.notebooks }, { now: Date.now() });
    if (!report.projects) throw new Error('Nenhum projeto para importar: a planilha não tem linhas preenchidas abaixo dos nomes das colunas.');
    if (ctx.view && ctx.view.flush) ctx.view.flush();
    const { data } = importInto(s.data, incoming);
    s.load(data);
    s.emit({ type: 'loaded', ids: [], lanes: [] });
    // Desfazer: tira os projetos importados e o que a importação criou e ninguém mais usa.
    const ids = {
      projects: new Set(incoming.projects.map((x) => x.id)),
      releases: new Set(incoming.releases.map((x) => x.id)),
      sprints: new Set(incoming.sprints.map((x) => x.id)),
      notebooks: new Set(incoming.notebooks.map((x) => x.id)),
      folders: new Set(incoming.folders.map((x) => x.id)),
    };
    s.pushUndo(`Importação desfeita: ${report.projects.toLocaleString('pt-BR')} ${report.projects === 1 ? 'projeto removido' : 'projetos removidos'}`, () => {
      const d = s.data;
      const at = s.now();
      const gone = [];
      d.projects = d.projects.filter((p) => !(ids.projects.has(p.id) && gone.push({ id: p.id, kind: 'project', deletedAt: at })));
      for (const [key, kind, field] of [['releases', 'release', 'release'], ['sprints', 'sprint', 'sprint']]) {
        const used = new Set(d.projects.map((p) => (p[field] || '').toLowerCase()));
        d[key] = d[key].filter((x) => !(ids[key].has(x.id) && !used.has(x.name.toLowerCase()) && gone.push({ id: x.id, kind, deletedAt: at })));
      }
      const linked = new Set(d.projects.flatMap((p) => p.notebookIds));
      const withNotes = new Set(d.notes.map((n) => n.notebookId));
      d.notebooks = d.notebooks.filter((nb) => !(ids.notebooks.has(nb.id) && !linked.has(nb.id) && !withNotes.has(nb.id) && gone.push({ id: nb.id, kind: 'notebook', deletedAt: at })));
      const busy = new Set([...d.notebooks.map((nb) => nb.folderId), ...d.notes.map((n) => n.folderId)]);
      d.folders = d.folders.filter((f) => !(ids.folders.has(f.id) && !busy.has(f.id) && gone.push({ id: f.id, kind: 'folder', deletedAt: at })));
      d.deleted.push(...gone);
      s.reindex();
      s.version += 1;
      s.emit({ type: 'loaded', ids: [], lanes: [] });
    });
    await ctx.persistence.save({ force: true });
    const msg = projectsImportSummary(report);
    announce(msg);
    return msg;
  } catch (e) {
    announceError(e && e.message ? e.message : 'Não foi possível importar os projetos.');
    return null;
  }
};

/** Importa arquivos .md (vários, de uma pasta ou dentro de .zip). fromFolder: veio de
 * "Escolher uma pasta" (o nome da pasta escolhida não vira pasta nem caderno). */
ctx.importMarkdownFiles = async (fileList, { fromFolder = false } = {}) => {
  if (!ctx.started) return null;
  const list = [...fileList];
  try {
    announce('Lendo os arquivos .md…');
    // Primeiro só a lista (sem ler o texto): a leitura e a importação vão em lotes.
    const items = [];
    let ignored = 0;
    let tooBig = 0;
    for (const f of list) {
      const rel = (fromFolder && f.webkitRelativePath ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name) || f.name;
      if (/\.zip$/i.test(f.name)) {
        let entries;
        try { entries = zipEntries(await f.arrayBuffer()); } catch { throw new Error(`${f.name} não pôde ser aberto. Confira se o .zip não está danificado (ou se não passa de 200 MB).`); }
        for (const name of entries.keys()) {
          if (!MD_RE.test(name) || name.startsWith('__MACOSX/')) continue;
          items.push({ path: name, read: () => zipText(entries, name), mtime: f.lastModified });
        }
      } else if (MD_RE.test(f.name)) {
        if (f.size > MAX_MD_FILE) tooBig += 1;
        else items.push({ path: rel, read: () => f.text(), mtime: f.lastModified });
      } else ignored += 1;
    }
    if (!items.length) throw new Error('Nenhum arquivo .md encontrado. Escolha arquivos .md, uma pasta com arquivos .md ou um .zip exportado pela ferramenta.');
    const dirs = dirsOf(items.map((it) => it.path));
    const isMarker = (p) => /(^|\/)_(pasta|caderno)\.md$/i.test(p);
    const markers = await Promise.all(items.filter((it) => isMarker(it.path)).map(async (it) => ({ path: it.path, text: await it.read(), mtime: it.mtime })));
    const notes = items.filter((it) => !isMarker(it.path));
    if (ctx.view && ctx.view.flush) ctx.view.flush();
    let report = null;
    let changed = false;
    const total = notes.length;
    for (let i = 0; i < Math.max(total, 1); i += MD_BATCH) {
      const batch = await Promise.all(notes.slice(i, i + MD_BATCH).map(async (it) => ({ path: it.path, text: await it.read(), mtime: it.mtime })));
      const r = importMarkdown([...markers, ...batch], ctx.store.data, { now: Date.now(), device: ctx.store.device, dirs });
      report = report ? addReports(report, r.report) : r.report;
      if (r.incoming.notes.length || r.incoming.folders.length || r.incoming.notebooks.length) {
        ctx.store.load(importInto(ctx.store.data, r.incoming).data);
        changed = true;
      }
      if (total > MD_BATCH) announce(`Importando: ${Math.min(i + MD_BATCH, total).toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} arquivos…`);
      await new Promise((res) => setTimeout(res, 0));
    }
    let msg = importMarkdownSummary(report);
    if (tooBig) msg += ` ${tooBig} ${tooBig === 1 ? 'arquivo com mais de 16 MB foi ignorado' : 'arquivos com mais de 16 MB foram ignorados'}.`;
    if (ignored) msg += ` ${ignored} ${ignored === 1 ? 'arquivo que não é .md foi ignorado' : 'arquivos que não são .md foram ignorados'}.`;
    if (changed) {
      ctx.store.emit({ type: 'loaded', ids: [], lanes: [] });
      if (total > MD_BATCH) announce('Gravando as notas importadas…');
      await ctx.persistence.save({ force: true });
    }
    announce(msg);
    return msg;
  } catch (e) {
    announceError(e && e.message ? e.message : 'Não foi possível importar os arquivos .md.');
    return null;
  }
};

async function exportDialog(scopeDefault) {
  const { store } = ctx;
  return modal({
    title: 'Exportar como documento',
    build(close) {
      const what = h('select', { id: 'exp-o-que' });
      const opts = [];
      if (scopeDefault && scopeDefault.kind === 'note') opts.push(['note', scopeDefault.id, `Esta nota: ${store.getNote(scopeDefault.id).title}`]);
      for (const nb of store.notebooks) opts.push(['notebook', nb.id, `Caderno ${nb.name}`]);
      for (const f of store.folders) opts.push(['folder', f.id, `Pasta ${f.name}`]);
      if (!opts.length) {
        return {
          body: h('div', {}, h('p', {}, 'Não há cadernos nem pastas para exportar. Abra uma nota e use Mais ações, Exportar esta nota.'), h('div', { class: 'janela-botoes' }, h('button', { type: 'button', class: 'botao primario', onclick: () => close(undefined) }, 'Fechar'))),
          initialFocus: null,
        };
      }
      what.append(...opts.map(([k, id, label]) => h('option', { value: `${k}:${id}` }, label)));
      const fmt = h('select', { id: 'exp-formato' }, h('option', { value: 'docx' }, 'Documento do Word (.docx)'), h('option', { value: 'md' }, 'Markdown (.md)'), h('option', { value: 'html' }, 'Página HTML (.html)'));
      const mode = h('select', { id: 'exp-modo' }, h('option', { value: 'single' }, 'Um arquivo com todas as notas'), h('option', { value: 'perNote' }, 'Um arquivo para cada nota (.zip)'));
      const body = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          const [kind, id] = what.value.split(':');
          close({ scope: { kind, id }, format: fmt.value, mode: mode.value });
        },
      },
      h('div', { class: 'campo' }, h('label', { for: 'exp-o-que' }, 'O que exportar'), what),
      h('div', { class: 'campo' }, h('label', { for: 'exp-formato' }, 'Formato'), fmt),
      h('div', { class: 'campo' }, h('label', { for: 'exp-modo' }, 'Como gravar (caderno ou pasta)'), mode),
      h('div', { class: 'janela-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => close(undefined) }, 'Cancelar'),
        h('button', { type: 'submit', class: 'botao primario' }, 'Exportar')));
      return { body, initialFocus: what };
    },
  });
}

async function runExport(scopeDefault) {
  if (ctx.view && ctx.view.flush) ctx.view.flush();
  const choice = await exportDialog(scopeDefault);
  if (!choice) return;
  const { store } = ctx;
  const out = buildExport(store, choice.scope, choice.format, choice.mode);
  if (!out.count) {
    const label = choice.scope.kind === 'notebook' ? store.getNotebook(choice.scope.id).name : store.getFolder(choice.scope.id).name;
    announce(`Nada para exportar: ${label}`);
    return;
  }
  downloadBlob(out.name, new Blob([out.data], { type: out.type }));
  announce(`Exportado: ${out.count} ${out.count === 1 ? 'nota' : 'notas'}${out.perNote ? ', um arquivo por nota,' : ','} em ${out.name}`);
}

ctx.exportDocuments = () => runExport(null);
ctx.exportNote = (id) => runExport({ kind: 'note', id });

ctx.undo = () => {
  const r = ctx.store.undo();
  if (!r) { announce('Nada para desfazer'); return; }
  if (r.failed) announceError(r.label); else announce(r.label);
};

function shortcutsDialog() {
  return modal({
    title: 'Atalhos de teclado',
    build(close) {
      const rows = SHORTCUT_ACTIONS.map(([a, label]) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, displayCombo(ctx.prefs.shortcuts[a]) || 'sem atalho')));
      const more = [
        ['Abrir a nota', 'Enter no título'],
        ['Status seguinte ou anterior', 'Alt+Shift+Seta para a direita ou esquerda'],
        ['Subir ou descer a nota', 'Ctrl+Shift+Seta para cima ou para baixo (Cmd no Mac)'],
        ['Excluir a nota', 'Delete'],
        ['Desfazer a última ação', 'Ctrl+Z fora de campos de texto'],
        ['Salvar agora', 'Ctrl+S (Cmd+S no Mac)'],
        ['Negrito e itálico no Conteúdo', 'Ctrl+B e Ctrl+I'],
        ['Fechar a nota (salva antes)', 'Esc'],
      ].map(([a, k]) => h('tr', {}, h('th', { scope: 'row' }, a), h('td', {}, k)));
      const close1 = h('button', { type: 'button', class: 'botao primario', onclick: () => close() }, 'Fechar');
      const body = h('div', {},
        h('table', { class: 'tabela' }, h('caption', {}, 'De qualquer lugar'), h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Ação'), h('th', { scope: 'col' }, 'Atalho'))), h('tbody', {}, ...rows)),
        h('table', { class: 'tabela' }, h('caption', {}, 'Nas notas e no editor'), h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Ação'), h('th', { scope: 'col' }, 'Tecla'))), h('tbody', {}, ...more)),
        h('div', { class: 'janela-botoes' }, close1));
      return { body, initialFocus: close1 };
    },
  });
}

// ---- teclado global -----------------------------------------------------------------------

function isTextField(el) {
  return el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|number|email|tel|url)$/.test(el.type)) || el.isContentEditable);
}

async function runAction(action) {
  if (!ctx.started) return;
  if (action === 'newNote') {
    if (isConfirmOpen()) { announce('Responda a pergunta aberta antes de criar uma nota'); return; }
    await ctx.newNote({ place: createPlace() || undefined });
  } else if (action === 'search') {
    ctx.closeNoteQuietly();
    const input = $('campo-busca');
    input.focus();
    input.select();
  } else if (action === 'home') ctx.navigate('#/');
  else if (action === 'notes') ctx.navigate('#/notas');
  else if (action === 'organize') { if (!focusNotesTree(ctx)) ctx.navigate('#/notas?foco=pastas'); }
  else if (action === 'people') ctx.navigate('#/pessoas');
  else if (action === 'projects') ctx.navigate('#/projetos');
  else if (action === 'newAnnotation') await quickAnnotation();
  else if (action === 'newTopic') await quickTopic();
  else if (action === 'summary') announce(summaryText(ctx.store, ctx.prefs.filter));
  else if (action === 'shortcuts') shortcutsDialog();
}

/** Assunto para a próxima conversa com uma pessoa, de qualquer tela. */
async function quickTopic() {
  if (isConfirmOpen()) { announce('Responda a pergunta aberta antes de incluir um assunto'); return; }
  if (document.querySelector('dialog.janela-assunto[open]')) return;
  const route = parseRoute();
  const saved = await topicDialog(ctx, { preset: route.name === 'pessoas' && route.arg ? route.arg : null });
  if (saved) for (const v of [ctx.view, ctx.baseView !== ctx.view ? ctx.baseView : null]) if (v && v.update) v.update({ type: 'people-changed', ids: [saved] });
}

/** Nova anotação para uma pessoa, de qualquer tela (atalho ou Criar…). */
async function quickAnnotation() {
  if (isConfirmOpen()) { announce('Responda a pergunta aberta antes de criar uma anotação'); return; }
  const open = document.querySelector('dialog.janela-anotacao[open]');
  if (open) { announce('A janela de anotação já está aberta'); const f = open.querySelector('select, textarea'); if (f) f.focus(); return; }
  const route = parseRoute();
  const preset = route.name === 'pessoas' && route.arg && ctx.store.getPerson(route.arg) ? route.arg : null;
  const saved = await annotationDialog(ctx, null, null, { preset });
  // A tela de trás não se redesenha com a janela aberta: atualiza agora (ex.: a pessoa aberta ganhou a anotação).
  if (saved) for (const v of [ctx.view, ctx.baseView !== ctx.view ? ctx.baseView : null]) if (v && v.update) v.update({ type: 'annotations-changed', ids: [saved.id], personId: saved.personId });
}

document.addEventListener('keydown', (e) => {
  let action = actionFor(e, ctx.prefs.shortcuts);
  if (action && action in PRIO_ACTIONS) {
    // Só no título de uma nota numa lista; em outro lugar a tecla continua do sistema.
    const card = e.target.closest && e.target.closest('a.cartao-titulo[data-note-id], a.fixada-link[data-note-id]');
    const note = ctx.started && card ? ctx.store.getNote(card.dataset.noteId) : null;
    if (note) { e.preventDefault(); e.stopPropagation(); priorityFlow(ctx, note, PRIO_ACTIONS[action]); return; }
    action = null;
  }
  if (action) {
    e.preventDefault();
    e.stopPropagation();
    runAction(action);
    return;
  }
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey && !e.shiftKey && (e.key === 's' || e.key === 'S')) {
    e.preventDefault();
    if (!ctx.started) return;
    ctx.saveNow().then((ok) => { if (ok) announce(parseRoute().name === 'nota' ? 'Nota salva' : 'Notas salvas'); });
    return;
  }
  if (mod && !e.altKey && !e.shiftKey && (e.key === 'z' || e.key === 'Z') && !isTextField(document.activeElement) && !document.querySelector('dialog[open]')) {
    if (!ctx.started) return;
    e.preventDefault();
    ctx.undo();
  }
}, true);

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
  if (ctx.view && ctx.view.onKey) ctx.view.onKey(e);
});

// ---- busca do cabeçalho -------------------------------------------------------------------

function wireSearch() {
  const form = $('form-busca');
  const input = $('campo-busca');
  let previous = null;
  input.addEventListener('input', () => {
    if (!ctx.started) return;
    const q = input.value;
    if (parseRoute().name === 'busca' && ctx.view && ctx.view.setQuery) {
      history.replaceState(null, '', `#/busca?q=${encodeURIComponent(q)}`);
      ctx.view.setQuery(q);
    } else {
      previous = location.hash || '#/';
      ctx.navigate(`#/busca?q=${encodeURIComponent(q)}`, { keepFocus: true });
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && ctx.view && ctx.view.focusFirst) { if (ctx.view.focusFirst()) e.preventDefault(); }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      input.value = '';
      if (parseRoute().name === 'busca') ctx.navigate(previous || '#/', { keepFocus: true });
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!ctx.started) return;
    if (parseRoute().name !== 'busca') ctx.navigate(`#/busca?q=${encodeURIComponent(input.value)}`, { keepFocus: true });
    setTimeout(() => { if (ctx.view && ctx.view.focusFirst && !ctx.view.focusFirst()) focusEl($('conteudo').querySelector('h1')); }, 150);
  });
}

// ---- botão Criar do cabeçalho (todas as telas) -----------------------------------------------

/** Lugar sugerido para o que for criado: o item da árvore de Notas ou o filtro Mostrar. */
function createPlace() {
  if (ctx.view && ctx.view.createPlace) return ctx.view.createPlace();
  const f = ctx.prefs.filter;
  if (f.kind === 'notebook') return { notebookId: f.id };
  if (f.kind === 'folder') return { folderId: f.id };
  return null;
}

function createMenu() {
  return menuButton({
    label: 'Criar…',
    className: 'botao primario',
    items: () => [
      { label: 'Nota…', action: () => runAction('newNote') },
      { label: 'Caderno…', action: async () => {
        if (!ctx.started) return;
        const p = createPlace() || {};
        const folderId = p.folderId || (p.notebookId && ctx.store.getNotebook(p.notebookId) ? ctx.store.getNotebook(p.notebookId).folderId : null);
        const nb = await newNotebookDialog(ctx, { folderId });
        if (nb && ctx.view && ctx.view.afterCreate) ctx.view.afterCreate(`nb:${nb.id}`);
      } },
      { label: 'Pasta…', action: async () => {
        if (!ctx.started) return;
        const f = await newFolderFlow(ctx);
        if (f && ctx.view && ctx.view.afterCreate) ctx.view.afterCreate(`f:${f.id}`);
      } },
      { label: 'Ideia ou projeto…', action: async () => {
        if (!ctx.started) return;
        const saved = await projectDialog(ctx);
        if (saved) { announce(`Ideia cadastrada: ${saved.title}`); ctx.navigate(`#/projetos/${encodeURIComponent(saved.id)}`); }
      } },
      { label: 'Anotação para uma pessoa…', action: () => runAction('newAnnotation') },
      { label: 'Assunto para uma pessoa…', action: () => runAction('newTopic') },
      { label: 'Nota a partir de documento…', action: () => { if (ctx.started) ctx.noteFromDocument({ place: createPlace() || undefined }); } },
    ],
  });
}

// ---- início -------------------------------------------------------------------------------

function boot() {
  initAnnouncer($('anuncio'), $('anuncio-alerta'));
  ctx.applyTheme();
  $('topo-acoes').prepend(createMenu());
  $('versao-rodape').textContent = `versão ${APP_VERSION}`;
  $('botao-atalhos').addEventListener('click', () => shortcutsDialog());
  wireSearch();
  window.addEventListener('hashchange', () => {
    if (ctx.view && ctx.view.flush) ctx.view.flush();
    if (ctx.persistence && ctx.persistence.dirty) ctx.persistence.save();
    render();
  });
  const flushAll = () => {
    if (!ctx.started) return;
    if (ctx.view && ctx.view.flush) ctx.view.flush();
    if (ctx.persistence.dirty) { ctx.persistence.emergencyCache(); ctx.persistence.save(); }
  };
  // Virada do dia com a ferramenta aberta (ou o computador acordou): "Vence amanhã" vira "Vence hoje".
  let today = todayKey();
  const checkDay = () => {
    if (!ctx.started || todayKey() === today) return;
    today = todayKey();
    const a = document.activeElement;
    const row = a && a.closest('tr[data-note-id]');
    const id = row ? row.dataset.noteId : null;
    for (const v of new Set([ctx.view, ctx.baseView])) if (v && v.dayChanged) v.dayChanged();
    repaintDues(ctx.store);
    if (id && !a.isConnected && ctx.view.focusNote) ctx.view.focusNote(id);
  };
  setInterval(checkDay, 30000);
  document.addEventListener('visibilitychange', checkDay);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
    else if (ctx.started) ctx.persistence.checkExternal();
  });
  window.addEventListener('pagehide', flushAll);
  window.addEventListener('focus', () => { if (ctx.started) ctx.persistence.checkExternal(); });
  chooseStorage().catch(() => {});
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

export { idbGet, parseIso, filterLabel };
