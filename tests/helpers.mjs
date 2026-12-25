// Ajudantes dos testes de navegador.
import { promises as fs, readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, rmSync, readdirSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { readVault } from '../src/core/vault.js';
import { readPeople } from '../src/core/people-vault.js';
import { readProjects } from '../src/core/project-vault.js';

export const DATA_DIR = path.resolve('tests/.dados');
export const DATA_FILE = path.join(DATA_DIR, 'notas-workflow-web.json');

export function resetData() {
  mkdirSync(DATA_DIR, { recursive: true });
  // O servidor pode estar terminando de gravar o teste anterior: um arquivo novo aparece no meio da limpeza.
  for (let i = 0; ; i += 1) {
    try {
      for (const f of readdirSync(DATA_DIR)) rmSync(path.join(DATA_DIR, f), { force: true, recursive: true });
      return;
    } catch (e) {
      if (i >= 40 || !['ENOTEMPTY', 'EBUSY', 'EPERM'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

const iso = (d) => new Date(d).toISOString();

/** Escreve um arquivo de dados. notes: [{title, laneId?, notebookId?, folderId?, content?, daysAgo?}] */
export function seed({ notes = [], notebooks = [], folders = [], now = Date.now() } = {}) {
  resetData();
  let i = 0;
  const data = {
    format: 'notas-workflow',
    version: 1,
    savedAt: iso(now - 1000),
    folders: folders.map((f) => ({ id: f.id, name: f.name, color: '#FF9500', createdAt: iso(now - 86400000), updatedAt: iso(now - 86400000) })),
    notebooks: notebooks.map((n) => ({ id: n.id, name: n.name, folderId: n.folderId || null, color: '#007AFF', createdAt: iso(now - 86400000), updatedAt: iso(now - 86400000) })),
    notes: notes.map((n) => {
      i += 1;
      const at = iso(now - (n.daysAgo || 0) * 86400000 - i * 1000);
      return {
        id: n.id || `nota-${i}`,
        title: n.title,
        content: n.content || '',
        tags: [],
        tasks: n.tasks || [],
        dueDate: n.dueDate || null,
        pinned: n.pinned || null,
        laneId: n.laneId || 'todo',
        notebookId: n.notebookId || null,
        folderId: n.folderId || null,
        createdAt: at,
        updatedAt: at,
        completedAt: n.laneId === 'done' ? at : null,
        updatedBy: '',
      };
    }),
    deleted: [],
    trash: [],
  };
  writeFileSyncAtomic(JSON.stringify(data));
  return data;
}

function writeFileSyncAtomic(text) {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, DATA_FILE);
}

export const VAULT_DIR = path.join(DATA_DIR, 'notas');

/** Dados como a ferramenta gravou: os arquivos .md da pasta notas (ou o .json antigo). */
export function readData() {
  if (existsSync(path.join(VAULT_DIR, '_controle.json'))) {
    const files = [];
    const dirs = [];
    const walk = (abs, rel) => {
      for (const e of readdirSync(abs, { withFileTypes: true })) {
        if (e.name.startsWith('.')) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { dirs.push(r); walk(path.join(abs, e.name), r); } else if (e.name.endsWith('.md')) files.push({ path: r, mtime: 0, text: readFileSync(path.join(abs, e.name), 'utf8') });
      }
    };
    walk(VAULT_DIR, '');
    let control = null;
    try { control = JSON.parse(readFileSync(path.join(VAULT_DIR, '_controle.json'), 'utf8')); } catch { /* gravando */ }
    return readVault({ files, dirs, control }).data;
  }
  if (!existsSync(DATA_FILE)) return null;
  return JSON.parse(readFileSync(DATA_FILE, 'utf8'));
}

/** Texto do .md de uma nota solta (na raiz da pasta notas). */
export function readNoteFile(title) {
  return readFileSync(path.join(VAULT_DIR, `${title}.md`), 'utf8');
}

/** Grava o .md de uma nota solta como um editor de fora faria (data de alteração mais nova). */
export function writeNoteFile(title, text) {
  const f = path.join(VAULT_DIR, `${title}.md`);
  writeFileSync(f, text);
  const later = new Date(Date.now() + 5000);
  utimesSync(f, later, later);
}

export const PEOPLE_DIR = path.join(DATA_DIR, 'pessoas');

function walkMd(root) {
  const files = [];
  const dirs = [];
  const walk = (abs, rel) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { dirs.push(r); walk(path.join(abs, e.name), r); } else if (e.name.endsWith('.md')) files.push({ path: r, mtime: 0, text: readFileSync(path.join(abs, e.name), 'utf8') });
    }
  };
  walk(root, '');
  return { files, dirs };
}

/** Pessoas e anotações como a ferramenta gravou em pessoas/ (null se a pasta não existe). */
export function readPeopleData() {
  if (!existsSync(PEOPLE_DIR)) return null;
  const { files, dirs } = walkMd(PEOPLE_DIR);
  let control = null;
  try { control = JSON.parse(readFileSync(path.join(PEOPLE_DIR, '_controle.json'), 'utf8')); } catch { /* gravando */ }
  return { ...readPeople({ files, dirs, control }), files: files.map((f) => f.path) };
}

/** Todos os .md de notas/ (texto), para conferir que nada de pessoas foi parar lá. */
export function notesVaultText() {
  if (!existsSync(VAULT_DIR)) return '';
  return walkMd(VAULT_DIR).files.map((f) => `${f.path}\n${f.text}`).join('\n');
}

/** Existe algo gravado (os .md ou o .json)? */
export function hasData() {
  return existsSync(path.join(VAULT_DIR, '_controle.json')) || existsSync(DATA_FILE);
}

export async function openApp(page, url = '/') {
  // Só o conteúdo da página: o evento "load" às vezes demora mais de 90 s no Firefox do GitHub
  // Actions, e a ferramenta não precisa dele (body.pronto diz quando ela está pronta).
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('body.pronto');
  await expect(page.locator('h1')).not.toHaveText('Carregando as notas…');
}

export const NEW_NOTE = 'Control+Shift+KeyF';

export async function announcements(page) {
  return page.evaluate(() => (window.__nwwAnnouncements ? window.__nwwAnnouncements().map((a) => a.text) : []));
}

export async function lastAnnouncement(page) {
  const a = await announcements(page);
  return a[a.length - 1];
}

export async function waitAnnouncement(page, re) {
  await expect.poll(async () => (await announcements(page)).some((t) => (re instanceof RegExp ? re.test(t) : t === re)), { timeout: 7000 }).toBe(true);
}

export async function activeInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    return {
      tag: el.tagName, id: el.id, text: (el.textContent || '').trim().slice(0, 80), className: el.className,
      start: 'selectionStart' in el ? el.selectionStart : null, end: 'selectionEnd' in el ? el.selectionEnd : null,
      noteId: el.dataset ? el.dataset.noteId || null : null, role: el.getAttribute('role'),
    };
  });
}

export async function createNote(page, title, { laneLabel } = {}) {
  await page.keyboard.press(NEW_NOTE);
  // A nota abre numa janela própria (dialog.janela-nota); aqui só importa a janela Nova nota.
  const novo = page.locator('dialog[open]:not(.janela-nota)');
  await expect(novo).toBeVisible();
  await page.keyboard.type(title);
  if (laneLabel) await novo.locator('select').selectOption({ label: laneLabel });
  await novo.locator('button[type="submit"]').click();
  await expect(novo).toHaveCount(0);
  await expect(page.locator('.campo-conteudo')).toBeFocused();
}

/** Fecha a janela da nota com Esc e espera ela sumir (o que inclui gravar o pendente). */
export async function closeNote(page) {
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.janela-nota')).toHaveCount(0);
}

export async function flushSave(page) {
  await page.evaluate(async () => { await window.__nww.persistence.save({ force: true }); });
}

export { fs };

/** Espera o foco chegar num elemento com esse texto. */
export async function expectFocusText(page, text) {
  await expect.poll(async () => (await activeInfo(page)).text, { timeout: 5000 }).toBe(text);
}

export const PROJECTS_DIR = path.join(DATA_DIR, 'projetos');

/** Projetos, anotações, releases e sprints como a ferramenta gravou em projetos/ (null se a pasta não existe). */
export function readProjectsData() {
  if (!existsSync(PROJECTS_DIR)) return null;
  const { files, dirs } = walkMd(PROJECTS_DIR);
  let control = null;
  try { control = JSON.parse(readFileSync(path.join(PROJECTS_DIR, '_controle.json'), 'utf8')); } catch { /* gravando */ }
  return { ...readProjects({ files, dirs, control }), files: files.map((f) => f.path) };
}
