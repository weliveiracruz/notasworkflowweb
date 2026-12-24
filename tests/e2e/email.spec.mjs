// Enviar por e-mail e Copiar como texto formatado (FUN-EML-*).
import { test, expect } from '@playwright/test';
import { resetData, seed, openApp, waitAnnouncement } from '../helpers.mjs';

test.beforeEach(() => resetData());
async function setup(page) {
  seed({ notes: [{ id: 'n1', title: 'Ata & ação', content: '<h2>Decisões</h2><p>um</p>', tasks: [{ text: 'Ligar', done: false }] }, { id: 'n2', title: 'Vazia' }] });
  await openApp(page);
  // Guarda o endereço em vez de abrir o programa de e-mail.
  await page.evaluate(() => { window.__mail = []; document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href^="mailto:"]'); if (a) { e.preventDefault(); window.__mail.push(a.href); } }, true); const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function click() { if (this.href.startsWith('mailto:')) window.__mail.push(this.href); else c.call(this); }; });
}
const mails = (page) => page.evaluate(() => window.__mail);
async function more(page, item) {
  const b = page.locator('.janela-nota').getByRole('button', { name: 'Mais ações' });
  await b.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: item }).focus();
  await page.keyboard.press('Enter');
  return b;
}

test('FUN-EML-01 da nota: copia o que ainda não foi gravado, abre o e-mail com o título no assunto, foco em Mais ações; copiar; vazia', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setup(page);
  await page.evaluate(() => { location.hash = '#/nota/n1'; });
  const content = page.locator('.janela-nota .campo-conteudo');
  await content.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' recém-digitado');
  const b = await more(page, 'Enviar por e-mail…');
  await waitAnnouncement(page, 'Nota copiada. Cole no corpo do e-mail.');
  await expect(b).toBeFocused();
  const [m] = await mails(page);
  expect(decodeURIComponent(m)).toBe('mailto:?subject=Ata & ação');
  const html = await page.evaluate(async () => { const [i] = await navigator.clipboard.read(); return (await i.getType('text/html')).text(); });
  expect(html).toContain('recém-digitado');
  expect(html).toContain('Decisões</h2>');
  expect(html).toContain('Aberta: Ligar');
  await more(page, 'Copiar como texto formatado');
  await waitAnnouncement(page, 'Nota copiada com a formatação');
  expect((await mails(page)).length).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.janela-nota')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ações da nota Vazia' }).first().click();
  await page.getByRole('menuitem', { name: 'Enviar por e-mail…' }).click();
  await waitAnnouncement(page, 'A nota está vazia. Não há nada para copiar.');
  expect((await mails(page)).length).toBe(1);
});

test('FUN-EML-02 cópia negada: avisa e não abre o e-mail', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { navigator.clipboard.write = () => Promise.reject(new Error('não')); document.execCommand = () => false; });
  await page.getByRole('button', { name: 'Ações da nota Ata & ação' }).first().click();
  await page.getByRole('menuitem', { name: 'Enviar por e-mail…' }).click();
  await waitAnnouncement(page, 'O navegador não deixou copiar a nota. O e-mail não foi aberto. Tente de novo.');
  expect(await mails(page)).toEqual([]);
});
