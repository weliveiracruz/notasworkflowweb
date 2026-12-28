// O que se espera de cada nível (FUN-NIV-*), só com o teclado.
import { test, expect } from '@playwright/test';
import { resetData, openApp, waitAnnouncement, flushSave } from '../helpers.mjs';

test.beforeEach(() => resetData());
const dialog = (page) => page.locator('dialog[open]').last();
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };

test('FUN-NIV-01 escrever por cargo, marcar a situação, ligar anotação, mudar de nível, copiar e desfazer', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  const id = await page.evaluate(() => {
    const s = window.__nww.store;
    s.createCargo({ name: 'Engenheiro', newChildren: ['Pleno', 'Sênior'] });
    const p = s.createPerson({ name: 'Ana Souza', cargo: 'Engenheiro', nivel: 'Pleno' }).person;
    s.createAnnotation(p.id, { content: '<p>Puxou a decisão do SDK.</p>', type: 'Elogio', date: '2026-03-10' });
    return p.id;
  });
  // Sem expectativas: a seção diz o que falta, com o link para escrever.
  await page.goto(`/#/pessoas/${id}`);
  const sec = page.locator('section', { has: page.locator('#pessoa-nivel') });
  await expect(sec).toContainText('Nada escrito para Pleno.');
  await page.goto('/#/pessoas/cargos');
  await press(page, page.getByRole('link', { name: 'Expectativas de Engenheiro' }));
  await expect(page.locator('h1')).toHaveText('O que se espera: Engenheiro');
  for (const [level, items] of [['Pleno', ['Resolve sozinho', 'Escreve testes']], ['Sênior', ['Puxa as decisões', 'Ajuda os mais novos']]]) {
    await press(page, page.getByRole('button', { name: `Nova expectativa de ${level}` }));
    for (const t of items) { await page.keyboard.type(t); await page.keyboard.press('Enter'); await waitAnnouncement(page, `Expectativa incluída: ${t}`); }
    await page.keyboard.press('Escape');
  }
  await expect(page.locator('main h2')).toHaveText(['Pleno (2)', 'Sênior (2)']);
  const act = page.getByRole('button', { name: 'Ações da expectativa Escreve testes' });
  await press(page, act, 'F2');
  await page.keyboard.type('Escreve testes do que entrega');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Ações da expectativa Escreve testes do que entrega' })).toBeFocused();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Posição 1 de 2');
  await page.keyboard.press('Delete');
  await expect(page.locator('main h2').first()).toHaveText('Pleno (1)');
  await page.keyboard.press('Control+z');
  await expect(page.locator('main h2').first()).toHaveText('Pleno (2)');

  await page.goto(`/#/pessoas/${id}`);
  await expect(sec.locator('h3')).toHaveText(['Nível atual: Pleno', 'Próximo nível: Sênior']);
  const sel = sec.getByRole('combobox', { name: 'Puxa as decisões' });
  await sel.focus();
  await sel.selectOption('Atende');
  await waitAnnouncement(page, 'Atende. Sênior: atende 1 de 2');
  await expect(sec.getByRole('combobox', { name: 'Puxa as decisões' })).toBeFocused();
  await sec.getByRole('combobox', { name: 'Ajuda os mais novos' }).selectOption('Em desenvolvimento');
  await expect(sec).toContainText('Sênior: atende 1 de 2, 1 em desenvolvimento');

  await press(page, sec.getByRole('button', { name: 'Ligar anotação a: Puxa as decisões' }));
  await expect(dialog(page).getByRole('checkbox', { name: '10 de março de 2026, Elogio' })).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, '1 exemplo ligado');
  await expect(sec.getByRole('button', { name: 'Ligar anotação a: Puxa as decisões' })).toBeFocused();
  await press(page, sec.getByRole('button', { name: 'Abrir anotação de 10 de março de 2026, Elogio' }));
  await expect(dialog(page).getByLabel('Texto')).toHaveValue('Puxou a decisão do SDK.');
  await page.keyboard.press('Escape');
  await expect(sec.getByRole('button', { name: 'Abrir anotação de 10 de março de 2026, Elogio' })).toBeFocused();

  await press(page, sec.getByRole('button', { name: 'Copiar para a conversa' }));
  await waitAnnouncement(page, /^Copiado\./);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Próximo nível: Sênior');
  expect(text).toContain('- Atende: Puxa as decisões');
  expect(text).toContain('Puxou a decisão do SDK.');

  // Excluir a anotação tira a ligação; restaurar traz de volta.
  await page.evaluate(() => { const s = window.__nww.store; s.deleteAnnotation(s.annotations[0].id); });
  await expect(sec.locator('.expectativa-exemplos')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(sec.locator('.expectativa-exemplos')).toHaveCount(1);

  // Mudou de nível: o próximo vira o atual, com o que já estava marcado.
  await sec.getByRole('combobox', { name: 'Resolve sozinho' }).selectOption('Atende');
  await page.evaluate((x) => window.__nww.store.updatePerson(x, { nivel: 'Sênior' }), id);
  await expect(sec.locator('h3').first()).toHaveText('Nível atual: Sênior');
  await expect(sec.getByRole('combobox', { name: 'Próximo nível', exact: true })).toHaveValue(''); // em Sênior, é escolhido (FUN-PNI)
  await expect(sec.getByRole('combobox', { name: 'Puxa as decisões' })).toHaveValue('ok');
  await expect(sec.locator('details')).not.toHaveAttribute('open', '');
  await flushSave(page);
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(sec.getByRole('combobox', { name: 'Puxa as decisões' })).toHaveValue('ok');
  // Nada disso fora da página da pessoa.
  for (const r of ['#/pessoas', '#/', '#/busca?q=decisoes']) { await page.goto(`/${r}`); await expect(page.locator('main')).not.toContainText('Puxa as decisões'); }
});
