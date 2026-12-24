// Próxima conversa (FUN-AGE-*), só com o teclado.
import { test, expect } from '@playwright/test';
import { resetData, seed, openApp, waitAnnouncement, flushSave } from '../helpers.mjs';

test.beforeEach(() => resetData());
const dialog = (page) => page.locator('dialog[open]').last();
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };
const box = (page, name) => page.getByRole('checkbox', { name, exact: true });

test('FUN-AGE-01 incluir vários seguidos, marcar, encerrar, cancelar e desfazer', async ({ page }) => {
  await openApp(page);
  const id = await page.evaluate(() => window.__nww.store.createPerson({ name: 'João Lima' }).person.id);
  await page.goto(`/#/pessoas/${id}`);
  const sec = page.locator('section', { has: page.locator('#pessoa-proxima-conversa') });
  await expect(sec).toContainText('Nada anotado para a próxima conversa.');
  await expect(page.locator('#encerrar-conversa')).toBeHidden();
  await press(page, sec.getByRole('button', { name: 'Novo assunto' }));
  for (const t of ['Certificação', 'Férias', 'Painel']) { await page.keyboard.type(t); await page.keyboard.press('Enter'); await waitAnnouncement(page, `Assunto incluído: ${t}`); }
  await expect(sec.getByLabel('Novo assunto')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sec.locator('h2')).toHaveText('Próxima conversa (3)');
  await expect(sec.locator('.tarefa-nota').first()).toContainText('desde ');

  await press(page, box(page, 'Férias'), 'Space');
  await waitAnnouncement(page, 'Conversado. Faltam 2 assuntos');
  await expect(box(page, 'Férias')).toBeFocused();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Posição 1 de 3');
  await expect(box(page, 'Férias')).toBeFocused();
  await press(page, box(page, 'Painel'), 'F2');
  await page.keyboard.type('Painel novo');
  await page.keyboard.press('Enter');
  await expect(box(page, 'Painel novo')).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(box(page, 'Certificação')).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(box(page, 'Painel novo')).toHaveCount(1);

  // Cancelar não muda nada; com texto escrito, pergunta antes.
  await press(page, page.locator('#encerrar-conversa'));
  await expect(dialog(page).getByLabel('Texto')).toHaveValue('## Assuntos conversados\n\n- Férias\n\n');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#encerrar-conversa')).toBeFocused();
  await expect(box(page, 'Férias')).toBeChecked();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('Sai em julho.');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toContainText('não foi salvo');
  await press(page, dialog(page).getByRole('button', { name: 'Continuar escrevendo' }));
  await expect(dialog(page).getByLabel('Texto')).toHaveValue(/Sai em julho/);
  expect(await page.evaluate(() => window.__nww.store.annotations.length)).toBe(0);
  await press(page, dialog(page).getByRole('button', { name: 'Salvar' }));
  await waitAnnouncement(page, 'Conversa registrada. 2 assuntos ficaram para a próxima.');
  await expect(sec.locator('h2')).toHaveText('Próxima conversa (2)');
  await expect(page.locator('article.anotacao')).toContainText('Sai em julho.');
  await expect(page.locator('article.anotacao').getByRole('button', { name: /^Alterar/ })).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(sec.locator('h2')).toHaveText('Próxima conversa (3)');
  await expect(page.locator('article.anotacao')).toHaveCount(0);
  await flushSave(page);
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(box(page, 'Férias')).toBeChecked();
});

test('FUN-AGE-02 Assunto para uma pessoa, de outra tela, sem perder a nota; lista e filtro só com a quantidade; privacidade', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'Ata' }] });
  await openApp(page);
  const [ana] = await page.evaluate(() => { const s = window.__nww.store; const a = s.createPerson({ name: 'Ana' }).person; const z = s.createPerson({ name: 'Zeca' }).person; s.archivePerson(z.id); return [a.id]; });
  // Atalho escolhido em Configurações, usado no meio de uma nota.
  await page.goto('/#/configuracoes');
  await page.getByLabel('Assunto para uma pessoa').fill('Ctrl+Shift+U');
  await page.keyboard.press('Tab');
  await waitAnnouncement(page, 'Assunto para uma pessoa: Ctrl+Shift+U');
  await page.goto('/#/nota/n1');
  const text = page.locator('.janela-nota .campo-conteudo');
  await text.focus();
  await page.keyboard.type('escrevendo');
  await page.keyboard.press('Control+Shift+KeyU');
  await expect(dialog(page).locator('h2')).toHaveText('Assunto para uma pessoa');
  await expect(dialog(page).getByLabel('Pessoa').locator('option')).toHaveText(['Escolha a pessoa', 'Ana']);
  await page.keyboard.press('Enter');
  await dialog(page).getByLabel('Pessoa').selectOption({ label: 'Ana' });
  await dialog(page).getByLabel('Assunto (obrigatório)').fill('Assunto sigiloso');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Assunto incluído para Ana');
  await expect(text).toBeFocused();
  await expect(text).toHaveValue('escrevendo');
  await page.keyboard.press('Escape');
  await expect(page.locator('.janela-nota')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/$/);
  await page.goto('/#/pessoas');
  await expect(page.locator('.tabela-pessoas tbody th')).toContainText('1 assunto para a próxima conversa');
  await expect(page.locator('main')).not.toContainText('sigiloso');
  await page.getByLabel('Mostrar').selectOption('topics');
  await expect(page.locator('.tabela-pessoas tbody tr')).toHaveCount(1);
  for (const r of ['#/', '#/busca?q=sigiloso', '#/projetos']) { await page.goto(`/${r}`); await expect(page.locator('main')).not.toContainText('Assunto sigiloso'); }
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__nww.exportData())]);
  const { readFileSync } = await import('node:fs');
  expect(readFileSync(await dl.path(), 'utf8')).not.toContain('sigiloso');
  // Pelo menu Criar…, na página da pessoa, ela já vem escolhida.
  await page.goto(`/#/pessoas/${ana}`);
  await press(page, page.getByRole('button', { name: 'Criar…' }));
  await page.getByRole('menuitem', { name: 'Assunto para uma pessoa…' }).click();
  await expect(dialog(page).getByLabel('Pessoa')).toHaveValue(ana);
  await page.keyboard.type('Outro');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pessoa-proxima-conversa')).toHaveText('Próxima conversa (2)');
});
