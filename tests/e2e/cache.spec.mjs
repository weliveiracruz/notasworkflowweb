// Abrir rápido (FUN-CACHE-xx): as notas vêm do cache do navegador (IndexedDB) e a pasta é
// conferida logo depois, aplicando só o que mudou com a ferramenta fechada.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync, unlinkSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { resetData, openApp, createNote, closeNote, VAULT_DIR, waitAnnouncement } from '../helpers.mjs';

test.beforeEach(() => resetData());

const mdFiles = () => readdirSync(VAULT_DIR).filter((f) => f.endsWith('.md'));

test('FUN-CACHE-01 abrir de novo pelo cache e aplicar o que mudou na pasta com a ferramenta fechada', async ({ page, context }) => {
  await openApp(page);
  for (const t of ['Primeira', 'Segunda', 'Terceira']) { await createNote(page, t); await closeNote(page); }
  await page.evaluate(async () => { await window.__nww.persistence.save({ force: true }); await window.__nww.storage.flushCache(); });
  await page.close();

  // Abrir de novo sem nada mudado: vem do cache, e a conferência não muda nada.
  const p2 = await context.newPage();
  await openApp(p2);
  expect(await p2.evaluate(() => window.__nww.persistence.openTiming.cacheMs >= 0)).toBe(true);
  await p2.waitForSelector('body.conferido');
  expect(await p2.evaluate(() => window.__nww.store.notes.map((n) => n.title).sort())).toEqual(['Primeira', 'Segunda', 'Terceira']);
  await p2.evaluate(async () => { await window.__nww.storage.flushCache(); });
  await p2.close();

  // Com a ferramenta fechada: uma nota editada, uma apagada e uma criada por fora.
  const second = mdFiles().find((f) => f.startsWith('Segunda'));
  const third = mdFiles().find((f) => f.startsWith('Terceira'));
  const file = path.join(VAULT_DIR, second);
  writeFileSync(file, `${readFileSync(file, 'utf8').trimEnd()}\n\nEscrito no editor de texto\n`);
  unlinkSync(path.join(VAULT_DIR, third));
  writeFileSync(path.join(VAULT_DIR, 'Criada por fora.md'), 'Nota nova do Bloco de Notas\n');

  const p3 = await context.newPage();
  await openApp(p3);
  // A tela abre pelo cache e a conferência traz as mudanças, com um aviso.
  await p3.waitForSelector('body.conferido');
  await waitAnnouncement(p3, 'Notas atualizadas pelos arquivos da pasta');
  await expect.poll(() => p3.evaluate(() => window.__nww.store.notes.map((n) => n.title).sort())).toEqual(['Criada por fora', 'Primeira', 'Segunda']);
  expect(await p3.evaluate(() => window.__nww.store.notes.find((n) => n.title === 'Segunda').content)).toContain('Escrito no editor de texto');
  await expect(p3.locator('main')).toContainText('Criada por fora');
  await expect(p3.locator('main')).not.toContainText('Terceira');
  // Nada voltou para a pasta: a nota apagada por fora continua apagada.
  await p3.evaluate(async () => { await window.__nww.persistence.save({ force: true }); });
  expect(mdFiles().some((f) => f.startsWith('Terceira'))).toBe(false);
});

test('FUN-CACHE-02 editar logo ao abrir pelo cache: a gravação espera a conferência e não desfaz o que mudou por fora', async ({ page, context }) => {
  await openApp(page);
  for (const t of ['Mudada por fora', 'Editada aqui']) { await createNote(page, t); await closeNote(page); }
  await page.evaluate(async () => { await window.__nww.persistence.save({ force: true }); await window.__nww.storage.flushCache(); });
  await page.close();
  const f = path.join(VAULT_DIR, mdFiles().find((x) => x.startsWith('Mudada por fora')));
  writeFileSync(f, `${readFileSync(f, 'utf8').trimEnd()}\n\nmudou no outro computador\n`);

  const p2 = await context.newPage();
  await openApp(p2);
  // Edita e grava na hora, sem esperar.
  const ok = await p2.evaluate(async () => {
    const s = window.__nww.store;
    const n = s.notes.find((x) => x.title === 'Editada aqui');
    s.updateNote(n.id, { content: '<p>editada logo ao abrir</p>' });
    return window.__nww.persistence.save({ force: true });
  });
  expect(ok).toBe(true);
  const text = (t) => readFileSync(path.join(VAULT_DIR, mdFiles().find((x) => x.startsWith(t))), 'utf8');
  expect(text('Mudada por fora')).toContain('mudou no outro computador');
  expect(text('Editada aqui')).toContain('editada logo ao abrir');
});
