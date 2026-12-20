// Nova anotação para uma pessoa de qualquer tela (FUN-AR-xx): atalho Ctrl+Shift+O e Criar…,
// campo Pessoa (combobox) que se atualiza sozinho, mover entre pessoas e gravação na pessoa certa.
import { test, expect } from '@playwright/test';
import { resetData, seed, openApp, waitAnnouncement, readPeopleData } from '../helpers.mjs';

test.beforeEach(() => resetData());

const dlg = (page) => page.locator('dialog.janela-anotacao[open]');
const SHORT = 'Control+Shift+KeyO';

async function team(page) {
  return page.evaluate(() => {
    const s = window.__nww.store;
    const ids = {};
    for (const [name, squad] of [['Carla Dias', 'Pesquisa Core'], ['Ana Souza', 'CX Analytics'], ['Bruno Lima', '']]) ids[name] = s.createPerson({ name, squad }).person.id;
    return ids;
  });
}
const notesOf = (page, id) => page.evaluate((pid) => window.__nww.store.annotationsOf(pid).map((a) => a.content), id);

async function write(page, person, text) {
  if (person) await dlg(page).getByLabel('Pessoa (obrigatório)').selectOption({ label: person });
  await dlg(page).getByLabel('Texto').fill(text);
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toHaveCount(0);
}

test('FUN-AR-01 atalho abre a janela em todas as telas e com uma nota aberta; a anotação vai para a pessoa escolhida e só para ela', async ({ page }) => {
  seed({ notes: [{ title: 'Pauta da semana' }] });
  await openApp(page);
  const ids = await team(page);
  const telas = ['#/', '#/notas', '#/busca?q=pauta', '#/pessoas', '#/lixeira', '#/configuracoes', '#/pessoas/squads'];
  for (const [i, route] of telas.entries()) {
    await page.goto(`/${route}`);
    await page.waitForSelector('body.pronto');
    await page.keyboard.press(SHORT);
    await expect(dlg(page).locator('h2'), route).toHaveText('Nova anotação');
    // Fora da tela de uma pessoa, o foco começa em Pessoa, sem ninguém escolhido.
    await expect(dlg(page).getByLabel('Pessoa (obrigatório)')).toBeFocused();
    await expect(dlg(page).getByLabel('Pessoa (obrigatório)')).toHaveValue('');
    await expect(dlg(page).getByLabel('Data')).toBeVisible();
    await write(page, 'Ana Souza (CX Analytics)', `anotação ${i + 1}`);
    await waitAnnouncement(page, 'Anotação salva para Ana Souza');
  }
  // Com uma nota aberta (e o foco no texto dela).
  await page.goto('/#/');
  await page.locator('a.cartao-titulo', { hasText: 'Pauta da semana' }).click();
  await page.locator('dialog.janela-nota [contenteditable], dialog.janela-nota textarea').first().focus();
  await page.keyboard.press(SHORT);
  await expect(dlg(page).locator('h2')).toHaveText('Nova anotação');
  await write(page, 'Bruno Lima', 'durante a nota');
  await expect(page.locator('dialog.janela-nota')).toBeVisible(); // a nota continua aberta por baixo
  // Cada anotação caiu na pessoa escolhida; a Carla não recebeu nada.
  expect((await notesOf(page, ids['Ana Souza'])).length).toBe(telas.length);
  expect(await notesOf(page, ids['Bruno Lima'])).toEqual(['<p>durante a nota</p>']);
  expect(await notesOf(page, ids['Carla Dias'])).toEqual([]);
  // Gravado no disco, na pasta de cada pessoa.
  await page.evaluate(() => window.__nww.persistence.save({ force: true }));
  const disk = readPeopleData();
  const by = (n) => disk.data.annotations.filter((a) => a.personId === ids[n]).length;
  expect([by('Ana Souza'), by('Bruno Lima'), by('Carla Dias')]).toEqual([telas.length, 1, 0]);
});

test('FUN-AR-02 Criar… > Anotação para uma pessoa…; na tela da pessoa ela já vem escolhida e o foco vai para o Texto; a lista dela atualiza', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  const ids = await team(page);
  await page.locator('header').getByRole('button', { name: 'Criar…' }).click();
  await page.getByRole('menuitem', { name: 'Anotação para uma pessoa…' }).click();
  await expect(dlg(page).locator('h2')).toHaveText('Nova anotação');
  await page.keyboard.press('Escape'); // sem texto: fecha sem criar nada
  await expect(dlg(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__nww.store.annotations.length)).toBe(0);
  // Na tela da Carla.
  await page.goto(`/#/pessoas/${ids['Carla Dias']}`);
  await expect(page.locator('h1')).toHaveText('Carla Dias');
  await page.keyboard.press(SHORT);
  await expect(dlg(page).getByLabel('Pessoa (obrigatório)')).toHaveValue(ids['Carla Dias']);
  await expect(dlg(page).getByLabel('Texto')).toBeFocused();
  await dlg(page).getByLabel('Texto').fill('combinar as férias');
  await dlg(page).getByRole('button', { name: 'Fechar' }).click();
  await waitAnnouncement(page, 'Anotação salva para Carla Dias');
  await expect(page.getByRole('heading', { name: 'Anotações (1)' })).toBeVisible();
  await expect(page.locator('article.anotacao')).toContainText('combinar as férias');
  // O atalho na lista de atalhos e em Configurações, onde pode ser trocado.
  await page.keyboard.press('Alt+Shift+KeyK');
  await expect(page.locator('dialog[open]')).toContainText('Nova anotação para uma pessoa');
  await expect(page.locator('dialog[open]')).toContainText('Ctrl+Shift+O');
  await page.keyboard.press('Escape');
  await page.goto('/#/configuracoes');
  const field = page.getByRole('textbox', { name: 'Nova anotação para uma pessoa' });
  await expect(field).toHaveValue('Ctrl+Shift+O');
  await field.fill('Ctrl+Shift+N');
  await field.press('Tab');
  await expect(page.locator('.erro-campo').filter({ hasText: 'Essa combinação é do navegador' })).toBeVisible();
});

test('FUN-AR-03 combobox vivo: pessoa nova aparece, arquivada some, a escolha fica; ordem alfabética com o squad', async ({ page }) => {
  await openApp(page);
  const ids = await team(page);
  await page.keyboard.press(SHORT);
  const who = dlg(page).getByLabel('Pessoa (obrigatório)');
  await expect(who.locator('option')).toHaveText(['Escolha a pessoa', 'Ana Souza (CX Analytics)', 'Bruno Lima', 'Carla Dias (Pesquisa Core)']);
  await who.selectOption({ label: 'Bruno Lima' });
  // Cadastrada com a janela aberta (por outra aba ou outro computador).
  await page.evaluate(() => window.__nww.store.createPerson({ name: 'Aline Reis', squad: 'CX Analytics' }));
  await expect(who.locator('option')).toHaveText(['Escolha a pessoa', 'Aline Reis (CX Analytics)', 'Ana Souza (CX Analytics)', 'Bruno Lima', 'Carla Dias (Pesquisa Core)']);
  await expect(who).toHaveValue(ids['Bruno Lima']);
  // Arquivada some.
  await page.evaluate((id) => window.__nww.store.archivePerson(id), ids['Carla Dias']);
  await expect(who.locator('option')).toHaveText(['Escolha a pessoa', 'Aline Reis (CX Analytics)', 'Ana Souza (CX Analytics)', 'Bruno Lima']);
  await expect(who).toHaveValue(ids['Bruno Lima']);
  await page.keyboard.press('Escape');
});

test('FUN-AR-04 trocar a pessoa depois de salvo move a anotação; sem pessoa e com texto avisa e não perde o texto', async ({ page }) => {
  await openApp(page);
  const ids = await team(page);
  await page.keyboard.press(SHORT);
  // Sem pessoa: escreve e tenta fechar.
  await dlg(page).getByLabel('Texto').fill('reconhecer a entrega do squad');
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toHaveCount(1);
  await expect(dlg(page).locator('.erro-campo:not([hidden])')).toHaveText(/Escolha a pessoa para salvar a anotação, ou apague o texto para fechar sem salvar\./);
  await expect(dlg(page).getByLabel('Pessoa (obrigatório)')).toBeFocused();
  await expect(dlg(page).getByLabel('Pessoa (obrigatório)')).toHaveAttribute('aria-invalid', 'true');
  await expect(dlg(page).getByLabel('Texto')).toHaveValue('reconhecer a entrega do squad');
  expect(await page.evaluate(() => window.__nww.store.annotations.length)).toBe(0);
  // Escolhe a Ana: salva nela.
  await dlg(page).getByLabel('Pessoa (obrigatório)').selectOption({ label: 'Ana Souza (CX Analytics)' });
  await expect(dlg(page).locator('.situacao')).toHaveText(/Salva automaticamente/);
  expect((await notesOf(page, ids['Ana Souza'])).length).toBe(1);
  // Troca para a Carla: move, não duplica.
  await dlg(page).getByLabel('Pessoa (obrigatório)').selectOption({ label: 'Carla Dias (Pesquisa Core)' });
  await waitAnnouncement(page, 'Anotação movida para Carla Dias');
  expect(await notesOf(page, ids['Ana Souza'])).toEqual([]);
  expect(await notesOf(page, ids['Carla Dias'])).toEqual(['<p>reconhecer a entrega do squad</p>']);
  await page.keyboard.press('Escape');
  await waitAnnouncement(page, 'Anotação salva para Carla Dias');
  expect(await page.evaluate(() => window.__nww.store.annotations.length)).toBe(1);
  // Apagar o texto de uma nova sem pessoa fecha sem criar nada.
  await page.keyboard.press(SHORT);
  await dlg(page).getByLabel('Texto').fill('x');
  await dlg(page).getByLabel('Texto').fill('');
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__nww.store.annotations.length)).toBe(1);
});
