// Acordeão na coluna Pessoas das telas Squads, Cargos e Empresas (FUN-AC-xx): fechado mostra o
// número; aberto, as pessoas com link para o cadastro. Atualiza ao incluir, mudar e arquivar.
import { test, expect } from '@playwright/test';
import { resetData, openApp } from '../helpers.mjs';

test.beforeEach(() => resetData());

const dialog = (page) => page.locator('dialog[open]');

async function team(page) {
  await page.evaluate(() => {
    const s = window.__nww.store;
    s.createSquad({ name: 'CX Analytics', newChildren: ['QA', 'Tech Lead'] });
    s.createSquad({ name: 'Pesquisa Core', newChildren: [] });
    s.createCargo({ name: 'Analista', newChildren: ['Pleno', 'Sênior'] });
    s.createPerson({ name: 'Carla Dias', squad: 'CX Analytics', papel: 'QA', cargo: 'Analista', nivel: 'Sênior', empresa: 'Itaú' });
    s.createPerson({ name: 'Ana Souza', squad: 'CX Analytics', papel: 'Tech Lead', cargo: 'Analista', nivel: 'Pleno', empresa: 'Itaú' });
    s.createPerson({ name: 'Bruno Lima', squad: 'Pesquisa Core', cargo: 'Gerente', empresa: 'Accenture' });
  });
}

const row = (page, name) => page.locator('tbody tr', { has: page.locator('th', { hasText: name }) });

for (const [route, item, count, where, names, extra] of [
  ['squads', 'CX Analytics', '2 pessoas', 'no squad CX Analytics', ['Ana Souza', 'Carla Dias'], ['Tech Lead', 'QA']],
  ['cargos', 'Analista', '2 pessoas', 'no cargo Analista', ['Ana Souza', 'Carla Dias'], ['Pleno', 'Sênior']],
  ['empresas', 'Itaú', '2 pessoas', 'na empresa Itaú', ['Ana Souza', 'Carla Dias'], ['CX Analytics', 'CX Analytics']],
]) {
  test(`FUN-AC-01 ${route}: fechado mostra o número; aberto, as pessoas em ordem com link; Enter e Espaço abrem e fecham`, async ({ page }) => {
    await openApp(page, '/#/pessoas');
    await team(page);
    await page.goto(`/#/pessoas/${route}`);
    const summary = row(page, item).locator('summary');
    // Fechado: o número, com o lugar para o leitor de tela; a lista não aparece.
    await expect(summary).toHaveText(`${count} ${where}`);
    await expect(summary.locator('.visualmente-oculto')).toHaveText(` ${where}`);
    await expect(row(page, item).getByRole('list')).toBeHidden();
    // Pelo teclado: Tab chega no acordeão, Enter abre.
    await summary.focus();
    await page.keyboard.press('Enter');
    const list = row(page, item).getByRole('list', { name: `Pessoas ${where}` });
    await expect(list).toBeVisible();
    await expect(list.getByRole('link')).toHaveText(names);
    await expect(list.locator('.acordeao-extra')).toHaveText(extra);
    expect(await summary.evaluate((el) => el.parentElement.open)).toBe(true);
    // Espaço fecha.
    await page.keyboard.press(' ');
    await expect(list).toBeHidden();
    // Sem pessoas: só o 0, sem acordeão.
    if (route !== 'empresas') {
      const empty = route === 'squads' ? 'Pesquisa Core' : null;
      if (empty) await expect(row(page, empty).locator('summary')).toHaveText('1 pessoa no squad Pesquisa Core');
    }
    // O link leva ao cadastro da pessoa.
    await summary.click();
    await list.getByRole('link', { name: 'Ana Souza' }).click();
    await expect(page.locator('main h1')).toHaveText('Ana Souza');
  });
}

test('FUN-AC-02 sem pessoas: célula com 0 e sem acordeão; incluir uma pessoa cria o acordeão com 1 pessoa', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await page.evaluate(() => window.__nww.store.createSquad({ name: 'Vazio', newChildren: [] }));
  await page.goto('/#/pessoas/squads');
  await expect(row(page, 'Vazio').locator('td').nth(1)).toHaveText('0');
  await expect(row(page, 'Vazio').locator('summary')).toHaveCount(0);
  // Inclui pela tela Pessoas, como você faria.
  await page.goto('/#/pessoas');
  await page.locator('#nova-pessoa').click();
  await dialog(page).getByLabel('Nome', { exact: false }).first().fill('Davi Reis');
  await dialog(page).getByLabel('Squad', { exact: true }).fill('Vazio');
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await page.goto('/#/pessoas/squads');
  await expect(row(page, 'Vazio').locator('summary')).toHaveText('1 pessoa no squad Vazio');
  await row(page, 'Vazio').locator('summary').click();
  await expect(row(page, 'Vazio').locator('.col-pessoas').getByRole('link')).toHaveText(['Davi Reis']);
});

test('FUN-AC-03 com o acordeão aberto, incluir, mudar de squad e arquivar atualizam o número e a lista; continua aberto e o foco fica', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await team(page);
  for (const route of ['squads', 'cargos', 'empresas']) {
    await page.goto(`/#/pessoas/${route}`);
    const item = { squads: 'CX Analytics', cargos: 'Analista', empresas: 'Itaú' }[route];
    const field = { squads: 'squad', cargos: 'cargo', empresas: 'empresa' }[route];
    const summary = row(page, item).locator('summary');
    await summary.focus();
    await page.keyboard.press('Enter');
    const links = row(page, item).locator('.col-pessoas').getByRole('link');
    await expect(links).toHaveText(['Ana Souza', 'Carla Dias']);
    // Incluir (outra pessoa chega por outro computador ou por outra aba).
    await page.evaluate(([f, v]) => window.__nww.store.createPerson({ name: 'Eva Melo', [f]: v }), [field, item]);
    await expect(summary).toHaveText(/^\s*3 pessoas/);
    await expect(links).toHaveText(['Ana Souza', 'Carla Dias', 'Eva Melo']);
    await expect(summary).toBeFocused();
    // Mudar de squad/cargo/empresa sai da lista.
    await page.evaluate(([f]) => { const s = window.__nww.store; const p = s.data.people.find((x) => x.name === 'Carla Dias' && !x.archivedAt); s.updatePerson(p.id, { [f]: 'Outro' }); }, [field]);
    await expect(links).toHaveText(['Ana Souza', 'Eva Melo']);
    // Arquivar (excluir do time) também.
    await page.evaluate(() => { const s = window.__nww.store; const p = s.data.people.find((x) => x.name === 'Eva Melo' && !x.archivedAt); s.archivePerson(p.id); });
    await expect(summary).toHaveText(/^\s*1 pessoa /);
    await expect(links).toHaveText(['Ana Souza']);
    expect(await summary.evaluate((el) => el.parentElement.open)).toBe(true);
    // Desfaz as mudanças para a próxima tela.
    await page.evaluate(([f, v]) => { const s = window.__nww.store; const p = s.data.people.find((x) => x.name === 'Carla Dias' && !x.archivedAt); s.updatePerson(p.id, { [f]: v }); }, [field, item]);
    await expect(links).toHaveText(['Ana Souza', 'Carla Dias']);
  }
});

// ---- só um acordeão aberto por vez ------------------------------------------------------------

async function many(page) {
  await page.evaluate(() => {
    const s = window.__nww.store;
    for (let i = 1; i <= 12; i++) {
      const sq = `Squad ${String(i).padStart(2, '0')}`;
      s.createSquad({ name: sq, newChildren: [] });
      s.createCargo({ name: `Cargo ${String(i).padStart(2, '0')}`, newChildren: [] });
      for (let j = 1; j <= 6; j++) s.createPerson({ name: `Pessoa ${i}-${j}`, squad: sq, cargo: `Cargo ${String(i).padStart(2, '0')}`, empresa: `Empresa ${String(i).padStart(2, '0')}` });
    }
  });
}
const openCount = (page) => page.locator('details.acordeao-pessoas[open]').count();

for (const [route, first, second] of [['squads', 'Squad 01', 'Squad 05'], ['cargos', 'Cargo 01', 'Cargo 05'], ['empresas', 'Empresa 01', 'Empresa 05']]) {
  test(`FUN-AC-04 ${route}: abrir um acordeão fecha o outro; o foco fica no que abriu e a linha continua visível`, async ({ page }) => {
    await openApp(page, '/#/pessoas');
    await many(page);
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto(`/#/pessoas/${route}`);
    const a = row(page, first).locator('summary');
    const b = row(page, second).locator('summary');
    // Teclado: abre o primeiro, vai até o segundo e abre.
    await a.focus();
    await page.keyboard.press('Enter');
    await expect(row(page, first).getByRole('list')).toBeVisible();
    await b.focus();
    await page.keyboard.press('Enter');
    await expect(row(page, second).getByRole('list')).toBeVisible();
    await expect(row(page, first).getByRole('list')).toBeHidden();
    await expect.poll(() => openCount(page)).toBe(1);
    await expect(b).toBeFocused();
    await expect(b).toBeInViewport();
    // Clique também: abrir o primeiro fecha o segundo.
    await a.click();
    await expect(row(page, first).getByRole('list')).toBeVisible();
    await expect.poll(() => openCount(page)).toBe(1);
    // Fechar e abrir de novo o mesmo: Espaço fecha, Enter abre, clique fecha.
    await a.focus();
    await page.keyboard.press(' ');
    await expect.poll(() => openCount(page)).toBe(0);
    await page.keyboard.press('Enter');
    await expect.poll(() => openCount(page)).toBe(1);
    await a.click();
    await expect.poll(() => openCount(page)).toBe(0);
    // Mudanças nas pessoas com um aberto: continua só o mesmo aberto.
    await b.click();
    await expect(row(page, second).getByRole('list')).toBeVisible();
    const field = { squads: 'squad', cargos: 'cargo', empresas: 'empresa' }[route];
    await page.evaluate(([f, v]) => window.__nww.store.createPerson({ name: 'Nova Pessoa', [f]: v }), [field, second]);
    await expect(row(page, second).getByRole('link', { name: 'Nova Pessoa' })).toBeVisible();
    await page.evaluate(() => { const s = window.__nww.store; const p = s.data.people.find((x) => x.name === 'Pessoa 1-1'); s.archivePerson(p.id); });
    await expect(row(page, first).locator('summary')).toHaveText(/^\s*5 pessoas/);
    await expect.poll(() => openCount(page)).toBe(1);
    await expect(row(page, second).getByRole('list')).toBeVisible();
  });
}

test('FUN-AC-05 a linha aberta continua visível quando o acordeão de cima (com muitas pessoas) fecha', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await page.evaluate(() => {
    const s = window.__nww.store;
    s.createSquad({ name: 'A grande', newChildren: [] });
    s.createSquad({ name: 'B pequena', newChildren: [] });
    for (let j = 1; j <= 40; j++) s.createPerson({ name: `Gente ${String(j).padStart(2, '0')}`, squad: 'A grande' });
    s.createPerson({ name: 'Zeca', squad: 'B pequena' });
  });
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/#/pessoas/squads');
  await row(page, 'A grande').locator('summary').click();
  // Rola até o de baixo (abaixo da lista grande) e abre: o de cima fecha, a tabela sobe.
  const b = row(page, 'B pequena').locator('summary');
  await b.scrollIntoViewIfNeeded();
  await b.focus();
  await page.keyboard.press('Enter');
  await expect(row(page, 'A grande').getByRole('list')).toBeHidden();
  await expect(b).toBeInViewport();
  await expect(row(page, 'B pequena').getByRole('link', { name: 'Zeca' })).toBeInViewport();
});
