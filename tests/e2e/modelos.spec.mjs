// Modelos de nota (FUN-MO-xx): salvar uma nota como modelo, usar em Nova nota e a tela Modelos.
import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { seed, openApp, waitAnnouncement, flushSave, closeNote, NEW_NOTE, DATA_DIR } from '../helpers.mjs';

const dialog = (page) => page.locator('dialog[open]:not(.janela-nota)');
const BASE = '<h2>Como a pessoa está</h2><h2>Combinados</h2>';

async function saveAs(page, name) {
  await page.locator('.janela-nota').getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: 'Salvar como modelo…' }).click();
  if (name) await dialog(page).getByLabel('Nome do modelo').fill(name);
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
}

test.beforeEach(() => seed({ notes: [
  { id: 'n1', title: 'One-on-one', content: BASE, tasks: [{ text: 'Rever combinados', done: true }] },
  { id: 'n2', title: 'Vazia' },
] }));

test('FUN-MO-01 salvar como modelo e usar em Nova nota, só com o teclado; o texto ainda não gravado entra', async ({ page }) => {
  await openApp(page);
  // Sem modelos, a janela Nova nota é a de sempre.
  await page.keyboard.press(NEW_NOTE);
  await expect(dialog(page).getByLabel('Usar modelo')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.locator('a[data-note-id="n1"]').click();
  await page.locator('textarea.campo-conteudo').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n## Pontos dela');
  const more = page.locator('.janela-nota').getByRole('button', { name: 'Mais ações' });
  await more.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Salvar como modelo…' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByLabel('Nome do modelo')).toBeFocused();
  await expect(dialog(page).getByLabel('Nome do modelo')).toHaveValue('One-on-one');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Modelo One-on-one salvo');
  await expect(more).toBeFocused();
  await closeNote(page);

  await page.keyboard.press(NEW_NOTE);
  await expect(dialog(page).getByLabel('Título')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog(page).getByLabel('Usar modelo')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await waitAnnouncement(page, 'Título preenchido: One-on-one');
  await dialog(page).getByLabel('Título').fill('One-on-one Ana');
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea.campo-conteudo')).toBeFocused();
  await expect(page.locator('textarea.campo-conteudo')).toHaveValue(/## Como a pessoa está[\s\S]*## Combinados[\s\S]*## Pontos dela/);
  await expect(page.locator('.janela-nota').getByRole('checkbox', { name: 'Rever combinados' })).not.toBeChecked();
  await closeNote(page);
  await flushSave(page);
  expect(readFileSync(path.join(DATA_DIR, 'modelos', 'One-on-one.md'), 'utf8')).toMatch(/tipo: modelo[\s\S]*## Pontos dela/);
  // Abrir de novo (pelo cache do navegador e pela pasta): o modelo continua lá.
  await page.reload();
  await page.waitForSelector('body.conferido');
  await page.keyboard.press(NEW_NOTE);
  await expect(dialog(page).getByLabel('Usar modelo').locator('option')).toHaveText(['Nenhum (nota em branco)', 'One-on-one']);
  // Título digitado antes não é trocado; voltar para Nenhum cria em branco.
  await dialog(page).getByLabel('Título').fill('Meu título');
  await dialog(page).getByLabel('Usar modelo').selectOption({ label: 'One-on-one' });
  await expect(dialog(page).getByLabel('Título')).toHaveValue('Meu título');
  await dialog(page).getByLabel('Usar modelo').selectOption('');
  await dialog(page).getByRole('button', { name: 'Criar' }).click();
  await expect(page.locator('textarea.campo-conteudo')).toHaveValue('');
});

test('FUN-MO-02 nota vazia não vira modelo; mesmo nome pergunta antes de substituir; Não volta ao nome', async ({ page }) => {
  await openApp(page);
  await page.locator('a[data-note-id="n2"]').click();
  await page.locator('.janela-nota').getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: 'Salvar como modelo…' }).click();
  await waitAnnouncement(page, /A nota está vazia/);
  await expect(dialog(page)).toHaveCount(0);
  await page.locator('textarea.campo-conteudo').fill('Texto novo');
  await saveAs(page, 'Reunião');
  await waitAnnouncement(page, 'Modelo Reunião salvo');
  await closeNote(page);
  // Pelo menu da linha, com o mesmo nome (outra caixa).
  await page.getByRole('button', { name: 'Ações da nota One-on-one' }).first().click();
  await page.getByRole('menuitem', { name: 'Salvar como modelo…' }).click();
  await dialog(page).getByLabel('Nome do modelo').fill('reunião');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('Já existe o modelo Reunião. Substituir');
  await expect(dialog(page).getByRole('button', { name: 'Não' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByLabel('Nome do modelo')).toHaveValue('reunião');
  await page.keyboard.press('Enter');
  await dialog(page).getByRole('button', { name: 'Substituir' }).click();
  await waitAnnouncement(page, /Modelo reunião substituído/);
  await expect(page.getByRole('button', { name: 'Ações da nota One-on-one' }).first()).toBeFocused();
  expect(await page.evaluate(() => window.__nww.store.templates.map((t) => t.content.includes('Combinados')))).toEqual([true]);
});

test('FUN-MO-03 tela Modelos: chegar por Notas, renomear com F2, nome repetido, excluir com Não como padrão e desfazer', async ({ page }) => {
  await openApp(page, '/#/notas');
  await expect(page.getByRole('link', { name: 'Modelos de nota (0)' })).toBeVisible();
  await page.evaluate(() => { const s = window.__nww.store; s.saveAsTemplate('n1', { name: 'One-on-one' }); s.saveAsTemplate('n1', { name: 'Incidente' }); });
  await page.getByRole('link', { name: 'Modelos de nota (2)' }).click();
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.locator('h1')).toHaveText('Modelos de nota');
  await expect(page.locator('#navegacao a[aria-current="page"]')).toHaveText('Notas');
  await expect(page.locator('tbody th')).toHaveText(['Incidente', 'One-on-one']);
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('Como a pessoa está, Combinados');
  await page.getByRole('button', { name: 'Renomear Incidente' }).focus();
  await page.keyboard.press('F2');
  await dialog(page).getByLabel('Nome').fill('one-on-one');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Já existe o modelo One-on-one.');
  await dialog(page).getByLabel('Nome').fill('Pós-incidente');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Renomeado para Pós-incidente');
  await expect(page.getByRole('button', { name: 'Renomear Pós-incidente' })).toBeFocused();
  await page.getByRole('button', { name: 'Excluir Pós-incidente' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Não' })).toBeFocused();
  await dialog(page).getByRole('button', { name: 'Excluir' }).click();
  await waitAnnouncement(page, 'Modelo Pós-incidente excluído');
  await expect(page.locator('tbody th')).toHaveText(['One-on-one']);
  await expect(page.getByRole('button', { name: 'Renomear One-on-one' })).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(page.locator('tbody th')).toHaveText(['One-on-one', 'Pós-incidente']);
  await flushSave(page);
  expect(existsSync(path.join(DATA_DIR, 'modelos', 'Pós-incidente.md'))).toBe(true);
});
