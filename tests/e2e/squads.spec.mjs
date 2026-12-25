// Squads e cargos (FUN-SQ-xx): botões ao lado de Nova pessoa, papéis e níveis novos ou
// reaproveitados, telas Squads e Cargos, e as sugestões no cadastro da pessoa. Só com o teclado.
import { test, expect } from '@playwright/test';
import { resetData, openApp, waitAnnouncement, readPeopleData } from '../helpers.mjs';

test.beforeEach(() => resetData());

const dialog = (page) => page.locator('dialog[open]');

/** Digita um papel/nível novo e pressiona Enter (adiciona, não salva a janela). */
async function addChild(page, label, name) {
  await dialog(page).getByLabel(label, { exact: true }).fill(name);
  await dialog(page).getByLabel(label, { exact: true }).press('Enter');
}

test('FUN-SQ-01 Novo squad ao lado de Nova pessoa; papéis novos; outro squad reaproveita; tela Squads; alterar e excluir', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  const order = await page.locator('main .linha-botoes').first().locator('button').allTextContents();
  expect(order.map((t) => t.trim())).toEqual(['Nova pessoa', 'Candidatos', 'Novo squad', 'Novo cargo', 'Nova empresa']);

  // Primeiro squad: três papéis novos.
  await page.locator('#novo-squad').focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('h2')).toHaveText('Novo squad');
  await expect(dialog(page).getByLabel('Nome (obrigatório)')).toBeFocused();
  await expect(dialog(page).locator('legend')).toHaveText('Papéis já criados');
  await expect(dialog(page).locator('fieldset')).toContainText('Ainda não há papéis');
  // Salvar sem nome: erro, e nada some.
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog(page).locator('.erro-campo')).toHaveText(/Digite o nome do squad/);
  await dialog(page).getByLabel('Nome (obrigatório)').fill('CX Analytics');
  for (const r of ['Tech Lead', 'Desenvolvedor', 'QA']) await addChild(page, 'Novo papel', r);
  await expect(dialog(page)).toHaveCount(1); // Enter no campo não fecha a janela
  await expect(dialog(page).getByRole('list', { name: 'Papéis novos' }).locator('li')).toHaveCount(3);
  await dialog(page).getByRole('button', { name: 'Remover Desenvolvedor' }).click();
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await waitAnnouncement(page, 'Squad CX Analytics criado com 2 papéis');
  await expect(page.getByRole('link', { name: 'Squads (1)' })).toBeVisible();

  // Segundo squad: marca um papel existente e digita outro que já existe com outra caixa.
  await page.locator('#novo-squad').click();
  await dialog(page).getByLabel('Nome (obrigatório)').fill('Pesquisa Core');
  await expect(dialog(page).locator('fieldset .dica')).toHaveText(['em CX Analytics', 'em CX Analytics']);
  await dialog(page).getByLabel('Tech Lead').check();
  await addChild(page, 'Novo papel', 'qa');
  await waitAnnouncement(page, 'QA já existe: marcado');
  await expect(dialog(page).getByLabel('QA')).toBeChecked();
  await addChild(page, 'Novo papel', 'Designer');
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Squad Pesquisa Core criado com 3 papéis');
  const disk = await page.evaluate(() => window.__nww.store.roles.map((r) => r.name).sort());
  expect(disk).toEqual(['Designer', 'QA', 'Tech Lead']);

  // Tela Squads.
  await page.getByRole('link', { name: 'Squads (2)' }).click();
  await expect(page.locator('h1')).toHaveText('Squads');
  await expect(page.locator('caption')).toHaveText('Squads, 2');
  await expect(page.locator('thead th')).toHaveText(['Nome', 'Papéis', 'Pessoas', 'Empresas', 'Ações']);
  await expect(page.locator('tbody th')).toHaveText(['CX Analytics', 'Pesquisa Core']);
  await expect(page.locator('tbody tr').nth(1).locator('td').first()).toHaveText('Tech Lead, QA, Designer');
  // F2 altera.
  await page.getByRole('button', { name: 'Alterar CX Analytics' }).focus();
  await page.keyboard.press('F2');
  await expect(dialog(page).locator('h2')).toHaveText('Alterar squad CX Analytics');
  await expect(dialog(page).getByLabel('Tech Lead')).toBeChecked();
  await expect(dialog(page).getByLabel('Designer')).not.toBeChecked();
  await dialog(page).getByLabel('Designer').check();
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Squad CX Analytics salvo com 3 papéis');
  await expect(page.getByRole('button', { name: 'Alterar CX Analytics' })).toBeFocused();
  // Excluir com Desfazer.
  await page.getByRole('button', { name: 'Excluir Pesquisa Core' }).focus();
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Squad Pesquisa Core excluído');
  await expect(page.locator('tbody th')).toHaveText(['CX Analytics']);
  await page.locator('#avisos').getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('tbody th')).toHaveText(['CX Analytics', 'Pesquisa Core']);
  await page.evaluate(() => window.__nww.persistence.save({ force: true }));
  expect(readPeopleData().data.squads.map((s) => s.name).sort()).toEqual(['CX Analytics', 'Pesquisa Core']);
});

test('FUN-SQ-02 Novo cargo com níveis; outro cargo reaproveita níveis; a pessoa recebe as sugestões filtradas', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await page.locator('#novo-cargo').click();
  await expect(dialog(page).locator('h2')).toHaveText('Novo cargo');
  await dialog(page).getByLabel('Nome (obrigatório)').fill('Engenheiro de software');
  for (const n of ['Júnior', 'Pleno', 'Sênior']) await addChild(page, 'Novo nível', n);
  // O que ficou digitado sem Enter também entra ao salvar.
  await dialog(page).getByLabel('Novo nível', { exact: true }).fill('Especialista');
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Cargo Engenheiro de software criado com 4 níveis');

  await page.locator('#novo-cargo').click();
  await dialog(page).getByLabel('Nome (obrigatório)').fill('Analista');
  for (const n of ['Júnior', 'Pleno', 'Sênior']) await dialog(page).getByLabel(n).check();
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Cargo Analista criado com 3 níveis');
  expect(await page.evaluate(() => window.__nww.store.levels.length)).toBe(4);

  await page.getByRole('link', { name: 'Cargos (2)' }).click();
  await expect(page.locator('h1')).toHaveText('Cargos');
  await expect(page.locator('thead th')).toHaveText(['Nome', 'Níveis', 'Pessoas', 'Empresas', 'Ações']);
  await expect(page.locator('tbody tr').nth(1).locator('td').first()).toHaveText('Júnior, Pleno, Sênior, Especialista');

  // Squad para as sugestões de papel.
  await page.goto('/#/pessoas');
  await page.locator('#novo-squad').click();
  await dialog(page).getByLabel('Nome (obrigatório)').fill('CX Analytics');
  for (const r of ['Tech Lead', 'QA']) await addChild(page, 'Novo papel', r);
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog(page)).toHaveCount(0);

  // Na pessoa: Nível sugere os níveis do cargo digitado; Papel, os papéis do squad.
  await page.locator('#nova-pessoa').click();
  const opts = (label) => dialog(page).getByLabel(label, { exact: true }).evaluate((el) => [...el.list.options].map((o) => o.value));
  expect(await opts('Cargo')).toEqual(['Analista', 'Engenheiro de software']);
  await dialog(page).getByLabel('Cargo', { exact: true }).fill('Analista');
  expect(await opts('Nível')).toEqual(['Júnior', 'Pleno', 'Sênior']);
  await dialog(page).getByLabel('Squad', { exact: true }).fill('CX Analytics');
  expect(await opts('Papel')).toEqual(['Tech Lead', 'QA']);
  // Texto livre continua valendo.
  await dialog(page).getByLabel('Nome', { exact: false }).first().fill('Ana Souza');
  await dialog(page).getByLabel('Nível', { exact: true }).fill('Pleno');
  await dialog(page).getByLabel('Papel', { exact: true }).fill('Agilista');
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(page.locator('.tabela-pessoas tbody tr').first().locator('td')).toHaveText(['Time', 'Analista', 'Pleno', 'Agilista', 'CX Analytics', '', '—', '0', /Alterar/]);
  await page.goto('/#/pessoas/squads');
  await expect(page.locator('tbody tr').first().locator('td').nth(1)).toHaveText(/^\s*1 pessoa no squad CX Analytics/);
  // Renomear o squad e o cargo muda também na pessoa.
  await page.getByRole('button', { name: 'Alterar CX Analytics' }).click();
  await dialog(page).getByLabel('Nome (obrigatório)').fill('CX Analytics e Dados');
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Squad CX Analytics e Dados salvo com 2 papéis; 1 pessoa atualizada');
  await page.goto('/#/pessoas/cargos');
  await page.getByRole('button', { name: 'Alterar Analista' }).click();
  await dialog(page).getByLabel('Nome (obrigatório)').fill('Analista de dados');
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Cargo Analista de dados salvo com 3 níveis; 1 pessoa atualizada');
  await page.goto('/#/pessoas');
  await expect(page.locator('.tabela-pessoas tbody tr').first().locator('td')).toHaveText(['Time', 'Analista de dados', 'Pleno', 'Agilista', 'CX Analytics e Dados', '', '—', '0', /Alterar/]);
  await page.goto('/#/pessoas/squads');
  await expect(page.locator('thead th')).toHaveText(['Nome', 'Papéis', 'Pessoas', 'Empresas', 'Ações']);
  await expect(page.locator('tbody tr').first().locator('td').nth(2)).toHaveText('Sem empresa 1');
});

test('FUN-SQ-03 Empresa na pessoa (nova e alterar), lista reaproveitada; escolher o squad mostra quantas pessoas e de quais empresas', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await page.evaluate(() => window.__nww.store.createSquad({ name: 'CX Analytics', newChildren: ['QA'] }));
  const add = async (name, empresa, squad = 'CX Analytics') => {
    await page.locator('#nova-pessoa').click();
    await dialog(page).getByLabel('Nome', { exact: false }).first().fill(name);
    await dialog(page).getByLabel('Squad', { exact: true }).fill(squad);
    await dialog(page).getByLabel('Empresa', { exact: true }).fill(empresa);
    await dialog(page).getByRole('button', { name: 'Salvar' }).click();
    await expect(dialog(page)).toHaveCount(0);
  };
  await add('Ana Souza', 'Itaú');
  // A empresa digitada entrou na lista: a próxima pessoa já recebe a sugestão.
  await page.locator('#nova-pessoa').click();
  const opts = await dialog(page).getByLabel('Empresa', { exact: true }).evaluate((el) => [...el.list.options].map((o) => o.value));
  expect(opts).toEqual(['Itaú']);
  await page.keyboard.press('Escape');
  await add('Bruno Lima', 'itaú'); // mesma empresa, escrita diferente: não duplica
  await add('Carla Dias', 'Accenture');
  await add('Davi Reis', '');
  await add('Eva Melo', 'Accenture', 'Pesquisa Core');
  expect(await page.evaluate(() => window.__nww.store.companies.map((c) => c.name).sort())).toEqual(['Accenture', 'Itaú']);
  await expect(page.locator('.tabela-pessoas thead th')).toContainText(['Empresa']);

  // Alterar a empresa de uma pessoa.
  await page.locator('.tabela-pessoas a', { hasText: 'Davi Reis' }).focus();
  await page.keyboard.press('F2');
  await expect(dialog(page).getByLabel('Empresa', { exact: true })).toHaveValue('');
  await dialog(page).getByLabel('Empresa', { exact: true }).fill('Itaú');
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog(page)).toHaveCount(0);

  // Escolher o squad: resumo na tela e anunciado.
  await page.getByLabel('Squad', { exact: true }).selectOption('CX Analytics');
  await expect(page.locator('#resumo-squad')).toHaveText('Time, CX Analytics: 4 pessoas. Empresas: Itaú 3, Accenture 1.');
  await waitAnnouncement(page, 'Time, CX Analytics: 4 pessoas. Empresas: Itaú 3, Accenture 1.');
  await expect(page.locator('.tabela-pessoas caption')).toHaveText('Pessoas ativas, 4');
  await page.getByLabel('Squad', { exact: true }).selectOption('');
  await expect(page.locator('#resumo-squad')).toHaveText('Time: 5 pessoas.');

  // Tela Squads: coluna Empresas.
  await page.goto('/#/pessoas/squads');
  await expect(page.locator('tbody tr').first().locator('td')).toHaveText(['QA', /^\s*4 pessoas no squad CX Analytics/, 'Itaú 3, Accenture 1', /Alterar/]);

  // Gravado: empresa no _pessoa.md e a lista em _empresas.md.
  await page.evaluate(() => window.__nww.persistence.save({ force: true }));
  const disk = readPeopleData();
  expect(disk.data.people.find((p) => p.name === 'Carla Dias').empresa).toBe('Accenture');
  expect(disk.data.companies.map((c) => c.name).sort()).toEqual(['Accenture', 'Itaú']);
});

test('FUN-SQ-04 Nova empresa ao lado de Novo cargo; tela Empresas; sem duplicar; renomear leva as pessoas; excluir e Desfazer', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await expect(page.getByRole('link', { name: 'Empresas (0)' })).toBeVisible();
  await page.locator('#nova-empresa').focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('h2')).toHaveText('Nova empresa');
  await expect(dialog(page).getByLabel('Nome (obrigatório)')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('.erro-campo')).toHaveText(/Digite o nome da empresa/);
  await page.keyboard.type('Itaú');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Empresa Itaú criada');
  await expect(page.getByRole('link', { name: 'Empresas (1)' })).toBeVisible();
  // Mesmo nome escrito de outro jeito: não duplica.
  await page.locator('#nova-empresa').click();
  await page.keyboard.type('ITAU');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'A empresa Itaú já existe');
  await expect(page.getByRole('link', { name: 'Empresas (1)' })).toBeVisible();
  // A criada aparece como sugestão na pessoa.
  await page.locator('#nova-pessoa').click();
  expect(await dialog(page).getByLabel('Empresa', { exact: true }).evaluate((el) => [...el.list.options].map((o) => o.value))).toEqual(['Itaú']);
  await dialog(page).getByLabel('Nome', { exact: false }).first().fill('Ana Souza');
  await dialog(page).getByLabel('Squad', { exact: true }).fill('CX Analytics');
  await dialog(page).getByLabel('Empresa', { exact: true }).fill('Itaú');
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog(page)).toHaveCount(0);

  // Tela Empresas.
  await page.getByRole('link', { name: 'Empresas (1)' }).click();
  await expect(page.locator('h1')).toHaveText('Empresas');
  await expect(page.locator('caption')).toHaveText('Empresas, 1');
  await expect(page.locator('thead th')).toHaveText(['Nome', 'Pessoas', 'Squads', 'Ações']);
  await expect(page.locator('tbody tr').first().locator('td')).toHaveText([/^\s*1 pessoa na empresa/, 'CX Analytics 1', /Alterar/]);
  await page.locator('#nova-empresa').click();
  await page.keyboard.type('Accenture');
  await page.keyboard.press('Enter');
  await expect(page.locator('tbody th')).toHaveText(['Accenture', 'Itaú']);
  await expect(page.getByRole('button', { name: 'Alterar Accenture' })).toBeFocused();
  // Renomear leva as pessoas junto.
  await page.getByRole('button', { name: 'Alterar Itaú' }).focus();
  await page.keyboard.press('F2');
  await expect(dialog(page).locator('h2')).toHaveText('Alterar empresa Itaú');
  await dialog(page).getByLabel('Nome (obrigatório)').fill('Accenture');
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('.erro-campo')).toHaveText(/Já existe a empresa Accenture/);
  await dialog(page).getByLabel('Nome (obrigatório)').fill('Itaú Unibanco');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Empresa Itaú Unibanco salva; 1 pessoa atualizada');
  expect(await page.evaluate(() => window.__nww.store.people[0].empresa)).toBe('Itaú Unibanco');
  // Excluir e Desfazer; a pessoa continua com o texto.
  await page.getByRole('button', { name: 'Excluir Accenture' }).click();
  await waitAnnouncement(page, 'Empresa Accenture excluída');
  await expect(page.locator('tbody th')).toHaveText(['Itaú Unibanco']);
  await page.locator('#avisos').getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('tbody th')).toHaveText(['Accenture', 'Itaú Unibanco']);
  await page.evaluate(() => window.__nww.persistence.save({ force: true }));
  const disk = readPeopleData();
  expect(disk.data.companies.map((c) => c.name).sort()).toEqual(['Accenture', 'Itaú Unibanco']);
  expect(disk.data.people[0].empresa).toBe('Itaú Unibanco');
});
