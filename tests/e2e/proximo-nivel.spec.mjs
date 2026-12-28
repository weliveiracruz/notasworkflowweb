// Próximo nível de quem está em SR (FUN-PNI-*), só com o teclado.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { resetData, openApp, waitAnnouncement, flushSave } from '../helpers.mjs';

test.beforeEach(() => resetData());
const section = (page) => page.locator('section', { has: page.locator('#pessoa-nivel') });
const combo = (page) => page.getByRole('combobox', { name: 'Próximo nível', exact: true });
const setup = (page) => page.evaluate(() => {
  const s = window.__nww.store;
  const net = s.createCargo({ name: 'back .net', newChildren: ['PL', 'SR', 'Spec'] }).item;
  s.createCargo({ name: 'IOS', newChildren: ['PL', 'SR'] });
  const ges = s.createCargo({ name: 'gestor', newChildren: ['Spec', 'Coordenador'] }).item;
  s.addExpectation(net.id, net.levelIds[1], 'Conduz iniciativas');
  s.addExpectation(net.id, net.levelIds[2], 'Define a direção técnica');
  s.addExpectation(ges.id, ges.levelIds[1], 'Faz conversas individuais');
  const mk = (name, cargo, nivel) => s.createPerson({ name, cargo, nivel }).person.id;
  return { ana: mk('Ana Souza', 'back .net', 'SR'), bia: mk('Bia Lima', 'IOS', 'SR'), caio: mk('Caio Reis', 'back .net', 'PL'), davi: mk('Davi Melo', 'back .net', 'Spec') };
});

test('FUN-PNI-01 escolher, trocar, limpar e desfazer só com o teclado; foco, aviso, arquivo e recarregar', async ({ page }) => {
  await openApp(page);
  const { ana, bia, caio, davi } = await setup(page);
  await page.goto(`/#/pessoas/${caio}`);
  await expect(section(page).locator('h3')).toHaveText(['Nível atual: PL', 'Próximo nível: SR']);
  await expect(combo(page)).toHaveCount(0);
  await page.goto(`/#/pessoas/${davi}`);
  await expect(section(page)).toContainText('Já está no último nível deste cargo.');
  await expect(combo(page)).toHaveCount(0);

  await page.goto(`/#/pessoas/${ana}`);
  await expect(section(page).locator('h3')).toHaveText(['Nível atual: SR', 'Próximo nível: a escolher']);
  await expect(section(page)).not.toContainText('Já está no último nível');
  await expect(combo(page).locator('option')).toHaveText(['Escolha o próximo nível', 'Coordenador', 'Spec']);
  await expect(combo(page)).toHaveValue('');
  await combo(page).focus();
  await page.keyboard.press('ArrowDown');
  await waitAnnouncement(page, 'Próximo nível: Coordenador. atende 0 de 1');
  await expect(combo(page)).toBeFocused();
  await expect(section(page).locator('h3')).toHaveText(['Nível atual: SR', 'Próximo nível: Coordenador']);
  await expect(section(page)).toContainText('Expectativas do cargo gestor.');
  await section(page).getByRole('combobox', { name: 'Faz conversas individuais' }).selectOption('Atende');
  await combo(page).focus();
  await page.keyboard.press('ArrowDown');
  await waitAnnouncement(page, 'Próximo nível: Spec. atende 0 de 1');
  await expect(combo(page)).toBeFocused();
  await expect(section(page).getByRole('combobox', { name: 'Define a direção técnica' })).toBeVisible();
  // O que foi marcado no outro caminho continua, em Outros níveis.
  await expect(section(page).locator('summary')).toHaveText('Outros níveis');
  await section(page).locator('summary').click();
  await expect(section(page).getByRole('combobox', { name: 'Faz conversas individuais' })).toHaveValue('ok');

  await combo(page).focus();
  await page.keyboard.press('Control+z');
  await expect(combo(page)).toHaveValue('coord');
  await expect(combo(page)).toBeFocused();
  await page.keyboard.press('Home');
  await waitAnnouncement(page, 'Próximo nível: a escolher.');
  await expect(combo(page)).toHaveValue('');
  await page.keyboard.press('End');
  await expect(combo(page)).toHaveValue('spec');
  await flushSave(page);
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(combo(page)).toHaveValue('spec');
  await expect(page.locator('main')).toContainText('SR'); // o cadastro não mudou

  // Cargo sem Spec: vem do cargo de gestão, com o link para escrever.
  await page.goto(`/#/pessoas/${bia}`);
  await combo(page).selectOption('Spec');
  await expect(section(page)).toContainText('Nada escrito para Spec. Escrever o que se espera de gestor.');
  // Alterar não tem o campo.
  await page.getByRole('button', { name: /^Alterar/ }).first().click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  await expect(page.locator('dialog[open]').getByLabel('Próximo nível')).toHaveCount(0);
});

test('FUN-PNI-02 nível sem cadastro, valor não reconhecido, mudança de nível e só leitura', async ({ page }) => {
  await openApp(page);
  const id = await page.evaluate(() => {
    const s = window.__nww.store;
    s.createCargo({ name: 'IOS', newChildren: ['PL', 'SR'] });
    const p = s.createPerson({ name: 'Bia Lima', cargo: 'IOS', nivel: 'SR' }).person;
    s.replacePerson({ ...p, extras: { values: [{ f: 'proximo_nivel', k: 'nextLevel', raw: 'Gerente', as: null }] } });
    return p.id;
  });
  await page.goto(`/#/pessoas/${id}`);
  await expect(section(page).locator('.valor-desconhecido')).toContainText('Gerente');
  await combo(page).selectOption('Coordenador');
  await expect(section(page).locator('.valor-desconhecido')).toHaveCount(0);
  await expect(section(page)).toContainText('O nível Coordenador não está cadastrado');
  await expect(section(page).getByRole('link', { name: 'Abrir Cargos' })).toHaveAttribute('href', '#/pessoas/cargos');
  await page.evaluate((x) => window.__nww.store.updatePerson(x, { nivel: 'PL' }), id);
  await expect(combo(page)).toHaveCount(0);
  await page.evaluate((x) => window.__nww.store.updatePerson(x, { nivel: 'Sênior' }), id);
  await expect(combo(page)).toHaveValue('coord');
  await page.evaluate(() => window.__nww.store.lock('Só para leitura aqui'));
  await combo(page).selectOption('Spec');
  await expect(combo(page)).toHaveValue('coord');
  await expect(combo(page)).toBeFocused();
  expect(await page.evaluate((x) => window.__nww.store.getPerson(x).nextLevel, id)).toBe('coord');
});

test('FUN-PNI-03 copiar para a conversa, com e sem escolha; nada fora da página da pessoa', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  const { ana } = await setup(page);
  await page.goto(`/#/pessoas/${ana}`);
  const copy = async () => {
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await section(page).getByRole('button', { name: 'Copiar para a conversa' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).not.toBe('');
    return page.evaluate(() => navigator.clipboard.readText());
  };
  const none = await copy();
  expect(none).toContain('Próximo nível: a escolher');
  expect(none).not.toContain('Já está no último nível');
  await combo(page).selectOption('Coordenador');
  const text = await copy();
  expect(text).toContain('Próximo nível: Coordenador');
  expect(text).toContain('Faz conversas individuais');
  for (const r of ['#/pessoas', '#/', '#/busca?q=coordenador']) {
    await page.goto(`/${r}`);
    await expect(page.locator('h1')).toBeVisible();
    const main = await page.locator('main').innerText();
    expect(main).not.toContain('Próximo nível');
    expect(main).not.toContain('Coordenador'); // a busca escreve o termo como foi digitado, em minúsculas
  }
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__nww.exportData())]);
  expect(readFileSync(await download.path(), 'utf8')).not.toMatch(/nextLevel|Ana Souza/);
});
