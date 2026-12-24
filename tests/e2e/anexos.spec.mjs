// Anexos das notas (FUN-ANX-*): pelo servidor local, com a pasta escolhida e só no navegador.
import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { resetData, seed, openApp, waitAnnouncement, flushSave, DATA_DIR } from '../helpers.mjs';

test.beforeEach(() => resetData());
const dialog = (page) => page.locator('dialog[open]').last();
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };
const note = (page) => page.locator('.janela-nota');
const file = (name, text = 'conteúdo') => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
async function attach(page, files) {
  await press(page, note(page).getByRole('button', { name: 'Mais ações' }));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Anexar arquivo…' }).focus();
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(files);
}
const items = (page) => note(page).locator('.anexo-nome');

test('FUN-ANX-01 anexar, repetido, recusado, abrir, renomear, remover, desfazer; sumiu da pasta; Lixeira', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'Ata', content: '<p>texto</p>' }, { id: 'n2', title: 'Outra' }] });
  await openApp(page);
  await flushSave(page);
  const before = readFileSync(path.join(DATA_DIR, 'notas', 'Outra.md'), 'utf8');
  await page.goto('/#/nota/n1');
  await expect(note(page).locator('#nota-anexos')).toBeHidden();
  await attach(page, [file('Ata ção.pdf', 'um')]);
  await waitAnnouncement(page, 'Ata ção.pdf anexado. 1 anexo na nota.');
  await expect(note(page).getByRole('button', { name: 'Abrir Ata ção.pdf' })).toBeFocused();
  await attach(page, [file('Ata ção.pdf', 'dois'), file('virus.exe')]);
  await waitAnnouncement(page, 'virus.exe não foi anexado: programas e scripts não são aceitos.');
  await expect(items(page)).toHaveText(['Ata ção.pdf', 'Ata ção (2).pdf']);
  await expect(note(page).locator('#nota-anexos')).toHaveText('Anexos (2)');
  const dir = path.join(DATA_DIR, 'anexos', 'n1');
  expect(readdirSync(dir).map((f) => f.normalize('NFC')).sort()).toEqual(['Ata ção (2).pdf', 'Ata ção.pdf']);

  const dl = page.waitForEvent('download');
  await press(page, note(page).getByRole('button', { name: 'Abrir Ata ção (2).pdf' }));
  const d = await dl;
  // Numa máquina sem UTF-8 no sistema (alguns servidores de teste), o Chromium troca o nome com acento.
  expect(['Ata ção (2).pdf', 'download']).toContain(d.suggestedFilename());
  expect(readFileSync(await d.path(), 'utf8')).toBe('dois');

  await press(page, note(page).getByRole('button', { name: 'Abrir Ata ção (2).pdf' }), 'F2');
  await page.keyboard.type('Contrato');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Anexo renomeado para Contrato.pdf');
  await expect(note(page).getByRole('button', { name: 'Renomear Contrato.pdf' })).toBeFocused();
  await page.keyboard.press('Delete');
  await press(page, dialog(page).getByRole('button', { name: 'Remover' }));
  await expect(items(page)).toHaveText(['Ata ção.pdf']);
  await expect(note(page).getByRole('button', { name: 'Remover Ata ção.pdf' })).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(items(page)).toHaveText(['Ata ção.pdf', 'Contrato.pdf']);
  await flushSave(page);
  expect(readFileSync(path.join(DATA_DIR, 'notas', 'Ata.md'), 'utf8')).toContain('](../anexos/n1/');
  expect(readFileSync(path.join(DATA_DIR, 'notas', 'Outra.md'), 'utf8')).toBe(before);

  // Apagado por fora: a linha diz, sem erro.
  for (const f of readdirSync(dir)) if (!f.includes('(2)')) rmSync(path.join(dir, f));
  await page.keyboard.press('Escape');
  await expect(note(page)).toHaveCount(0);
  await expect(page.locator('.linha-nota', { hasText: 'Ata' }).first()).toContainText('2 anexos');
  await page.locator('a.cartao-titulo', { hasText: 'Ata' }).first().click();
  await expect(note(page).locator('.anexo').first()).toContainText('O arquivo não está nesta pasta.');
  await expect(note(page).locator('.anexo').nth(1)).not.toContainText('não está');
  await press(page, note(page).getByRole('button', { name: 'Abrir Ata ção.pdf' }));
  await waitAnnouncement(page, /^Ata ção\.pdf não está nesta pasta\./);
  await page.keyboard.press('Escape');
  await expect(note(page)).toHaveCount(0);

  // Na Lixeira, o arquivo fica; ao esvaziar, vai junto.
  await page.evaluate(() => window.__nww.store.deleteNote('n1'));
  await page.evaluate(() => window.__nww.sweepAttachments());
  expect(existsSync(dir)).toBe(true);
  await page.evaluate(() => { window.__nww.store.restoreFromTrash('n1'); });
  expect(await page.evaluate(() => window.__nww.store.getNote('n1').attachments.length)).toBe(2);
  await page.evaluate(() => window.__nww.store.deleteNote('n1'));
  await page.goto('/#/lixeira');
  await page.getByRole('button', { name: 'Esvaziar a Lixeira…' }).click();
  await dialog(page).getByRole('button', { name: 'Esvaziar' }).click();
  await expect.poll(() => existsSync(dir)).toBe(false);
});

for (const mode of ['pasta', 'navegador']) {
  test(`FUN-ANX-02 anexar com ${mode === 'pasta' ? 'a pasta escolhida no navegador' : 'Usar só este navegador'}`, async ({ page }) => {
    // Sem a chave do servidor, a página usa a pasta (aqui, a do navegador) ou só o navegador.
    await page.route('**/', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace(/(name="nww-token" content=")[^"]*/, '$1') }); });
    await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('ferramenta', { create: true }); });
    await page.goto('/');
    await page.getByRole('button', { name: mode === 'pasta' ? 'Escolher a pasta da ferramenta…' : 'Usar só este navegador' }).click();
    await page.waitForSelector('body.pronto');
    expect(await page.evaluate(() => window.__nww.storage.kind)).toBe(mode === 'pasta' ? 'fs' : 'local');
    const id = await page.evaluate(() => { const n = window.__nww.store.createNote({ title: 'Ata' }); window.__nww.openNote(n.id); return n.id; });
    await attach(page, [file('dados.csv', 'a;b')]);
    await waitAnnouncement(page, 'dados.csv anexado. 1 anexo na nota.');
    const dl = page.waitForEvent('download');
    await press(page, note(page).getByRole('button', { name: 'Abrir dados.csv' }));
    expect((await dl).suggestedFilename()).toBe('dados.csv');
    expect(readFileSync(await (await dl).path(), 'utf8')).toBe('a;b');
    await page.waitForTimeout(100);
    await expect(note(page).locator('.anexo')).not.toContainText('não está');
    await page.evaluate(async (x) => { const c = window.__nww; c.store.deleteNote(x); c.store.emptyTrash(); await c.sweepAttachments(); }, id);
    expect(await page.evaluate(() => window.__nww.attachments.dirs())).toEqual([]);
  });
}
