// Prioridade das notas na tela (FUN-PRI-*, ACE-PRI), só com o teclado.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { resetData, seed, openApp, waitAnnouncement, flushSave, closeNote, readNoteFile, writeNoteFile } from '../helpers.mjs';

test.beforeEach(() => resetData());
const note = (page) => page.locator('.janela-nota');
const dlg = (page) => page.locator('dialog[open]').last();
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };
const card = (page, id) => page.locator(`a.cartao-titulo[data-note-id="${id}"]`).first();
const titles = (page) => page.locator('#coluna-todo').locator('xpath=ancestor::section').locator('a.cartao-titulo');
const start = async (page, notes = [['a', 'Ata'], ['b', 'Bolo'], ['c', 'Carta']]) => { seed({ notes: notes.map(([id, title]) => ({ id, title, content: '<p>x</p>' })) }); await openApp(page); await flushSave(page); };

test('FUN-PRI-01 pelo campo da nota: escrita no arquivo e na lista; Sem prioridade tira', async ({ page }) => {
  await start(page);
  const other = readNoteFile('Bolo');
  await page.goto('/#/nota/a');
  const sel = note(page).getByLabel('Prioridade');
  await expect(sel.locator('option')).toHaveText(['Sem prioridade', 'Baixa', 'Média', 'Alta', 'Urgente']);
  await sel.selectOption({ label: 'Alta' });
  await waitAnnouncement(page, 'Prioridade Alta');
  await closeNote(page);
  await expect(page.locator('tr[data-note-id="a"] td.col-prioridade').first()).toHaveText('Alta');
  await flushSave(page);
  expect(readNoteFile('Ata')).toMatch(/^prioridade: Alta$/m);
  expect(readNoteFile('Bolo')).toBe(other);
  await page.reload();
  await page.goto('/#/nota/a');
  await expect(sel).toHaveValue('high');
  await sel.selectOption({ label: 'Sem prioridade' });
  await waitAnnouncement(page, 'Sem prioridade');
  await closeNote(page);
  await flushSave(page);
  expect(readNoteFile('Ata')).not.toMatch(/prioridade|verificacao_extras/);
});

test('FUN-PRI-02 Alt+Shift+1 a 5 no cartão, sem abrir a nota: anúncio, foco no lugar e Desfazer; em campo de texto não age', async ({ page }) => {
  await start(page);
  await card(page, 'b').focus();
  for (const [k, name] of [['5', 'Prioridade Urgente'], ['4', 'Prioridade Alta'], ['3', 'Prioridade Média'], ['2', 'Prioridade Baixa']]) {
    await page.keyboard.press(`Alt+Shift+Digit${k}`);
    await waitAnnouncement(page, name);
    await expect(card(page, 'b')).toBeFocused();
    await expect(page.locator('tr[data-note-id="b"] td.col-prioridade').first()).toHaveText(name.replace('Prioridade ', ''));
  }
  await page.keyboard.press('Alt+Shift+Digit2');
  await waitAnnouncement(page, 'Já está em prioridade Baixa');
  await page.keyboard.press('Alt+Shift+Digit1');
  await waitAnnouncement(page, 'Sem prioridade');
  await page.keyboard.press('Control+z');
  await waitAnnouncement(page, 'Prioridade: Baixa');
  await expect(page.locator('tr[data-note-id="b"] td.col-prioridade').first()).toHaveText('Baixa');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  // Fora de um cartão a tecla não faz nada na ferramenta.
  await page.locator('#campo-busca').focus();
  await page.keyboard.press('Alt+Shift+Digit5');
  expect(await page.evaluate(() => window.__nww.store.notes.filter((n) => n.prio === 'urgent').length)).toBe(0);
});

test('FUN-PRI-03 Ordem por prioridade e filtro na janela Mostrar…, sozinho e com o caderno; lembrados', async ({ page }) => {
  await start(page);
  await page.evaluate(() => { const s = window.__nww.store; s.setPriority('b', 'low'); s.setPriority('c', 'urgent'); });
  await page.getByLabel('Ordem').selectOption({ label: 'Prioridade (mais alta primeiro)' });
  await waitAnnouncement(page, 'Ordem: Prioridade (mais alta primeiro)');
  await expect(titles(page)).toHaveText(['Carta', 'Bolo', 'Ata']);
  await press(page, card(page, 'c'), 'Control+Shift+ArrowDown');
  await waitAnnouncement(page, /Para mudar a posição, escolha Ordem manual/);
  await press(page, page.getByRole('button', { name: 'Mostrar…' }));
  await dlg(page).getByLabel('Prioridade').selectOption({ label: 'Urgente' });
  await press(page, dlg(page).getByRole('button', { name: 'Mostrar', exact: true }));
  await waitAnnouncement(page, /^Mostrando: Todas as notas, prioridade Urgente\./);
  await expect(titles(page)).toHaveText(['Carta']);
  await page.reload();
  await expect(titles(page)).toHaveText(['Carta']);
  await press(page, page.getByRole('button', { name: 'Mostrar…' }));
  await expect(dlg(page).getByLabel('Prioridade')).toHaveValue('urgent');
  await dlg(page).getByLabel('Prioridade').selectOption({ label: 'Sem prioridade' });
  await press(page, dlg(page).getByRole('button', { name: 'Mostrar', exact: true }));
  await expect(titles(page)).toHaveText(['Ata']);
  await press(page, page.getByRole('button', { name: 'Mostrar…' }));
  await dlg(page).getByLabel('Prioridade').selectOption({ label: 'Todas' });
  await press(page, dlg(page).getByRole('button', { name: 'Mostrar', exact: true }));
  await expect(titles(page)).toHaveCount(3);
});

test('FUN-PRI-04 aparece na busca; valor não reconhecido é mostrado na nota; atalho pode ser trocado', async ({ page }) => {
  await start(page);
  await page.evaluate(() => window.__nww.store.setPriority('c', 'medium'));
  await flushSave(page);
  writeNoteFile('Ata', readNoteFile('Ata').replace(/^verificacao:/m, 'prioridade: crítica\nverificacao:'));
  await page.reload();
  await page.goto('/#/busca?q=carta');
  await expect(page.locator('tr.resultado td.col-prioridade')).toHaveText('Média');
  await page.goto('/#/nota/a');
  await expect(note(page).getByLabel('Prioridade')).toHaveValue('');
  await expect(note(page).getByLabel('Prioridade')).toHaveAccessibleDescription(/crítica/);
  await closeNote(page);
  await page.goto('/#/configuracoes');
  await expect(page.getByLabel('Prioridade da nota na lista: Urgente')).toHaveValue(/^(Alt|Option)\+Shift\+5$/);
});

test('ACE-PRI nota, lista e janela Mostrar: axe nos dois temas e 320 px', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, [['a', 'Ata'], ['b', 'Bolo'], ['c', 'Carta'], ['d', 'Doce']]);
  await page.evaluate(() => ['low', 'medium', 'high', 'urgent'].forEach((p, i) => window.__nww.store.setPriority('abcd'[i], p)));
  const axe = async (what) => { const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze(); expect(r.violations.map((v) => `${what}: ${v.id} ${v.nodes[0].target}`)).toEqual([]); };
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  for (const t of ['claro', 'escuro']) { await page.evaluate((x) => document.documentElement.setAttribute('data-tema', x), t); await axe(`Home, ${t}`); }
  await page.setViewportSize({ width: 320, height: 700 });
  await fits();
  await press(page, page.getByRole('button', { name: 'Mostrar…' }));
  await axe('Mostrar, 320');
  await page.keyboard.press('Escape');
  await page.goto('/#/nota/d');
  await axe('nota, 320');
  expect(await note(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});
