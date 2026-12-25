// Bugs de 24/12/2026: a opção Usar só este navegador guarda tudo (FUN-NAV-01) e os links do menu
// não deixam o navegador abrir outra janela, também com o index.html aberto do disco (FUN-NAV-02).
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const FILE = `file://${path.resolve('dist/index.html')}`;
async function local(page) {
  await page.goto(FILE);
  await page.getByRole('button', { name: 'Usar só este navegador' }).click();
  await page.waitForSelector('body.pronto');
}
const counts = (page) => page.evaluate(() => { const d = window.__nww.store.data; return Object.fromEntries(Object.entries(d).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])); });

test('FUN-NAV-01 só neste navegador: pessoas, anotações, squads, projetos e modelos voltam ao recarregar; exportar continua sem eles', async ({ page }) => {
  await local(page);
  await page.evaluate(async () => {
    const s = window.__nww.store;
    const n = s.createNote({ title: 'Nota', content: '<p>x</p>' });
    s.saveAsTemplate(n.id, { name: 'Modelo' });
    const p = s.createPerson({ name: 'Ana', kind: 'mentor', empresa: 'Itaú' }).person;
    s.createAnnotation(p.id, { content: '<p>conversa</p>' });
    s.createSquad({ name: 'CX', newChildren: ['QA'] });
    s.createCargo({ name: 'Dev', newChildren: ['Pleno'] });
    const j = s.createProject({ title: 'Portal', release: '2027.1', sprint: 'S1' }).project;
    s.createProjectNote(j.id, { content: '<p>kickoff</p>' });
    await window.__nww.persistence.save({ force: true });
  });
  const before = await counts(page);
  await local(page);
  expect(await counts(page)).toEqual(before);
  expect(before.people + before.projects + before.annotations + before.releases).toBe(4);
  const download = page.waitForEvent('download');
  await page.evaluate(() => window.__nww.exportData());
  const out = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  expect(Object.keys(out).sort()).toEqual(['app', 'deleted', 'folders', 'format', 'notebooks', 'notes', 'orderedAt', 'savedAt', 'templates', 'trash', 'version']);
});

test('FUN-NAV-02 menu: a troca de tela é da ferramenta, na mesma janela; Ajuda e Manual continuam em nova aba', async ({ page, context }) => {
  await local(page);
  let opened = 0;
  context.on('page', () => { opened += 1; });
  // Um link que pediria outra janela (o que se vê no Edge) não chega a abrir.
  await page.evaluate(() => { for (const a of document.querySelectorAll('#navegacao a')) a.target = '_blank'; });
  for (const [name, h1] of [['Notas', 'Notas'], ['Projetos', 'Projetos'], ['Pessoas', 'Pessoas'], ['Lixeira', 'Lixeira'], ['Configurações', 'Configurações']]) {
    await page.locator('#navegacao').getByRole('link', { name }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('h1')).toHaveText(h1);
    await expect(page.locator('h1')).toBeFocused();
  }
  await page.locator('#navegacao').getByRole('link', { name: 'Notas' }).click();
  await expect(page.locator('h1')).toHaveText('Notas');
  expect(opened).toBe(0);
  await expect(page.locator('a.link-ajuda')).toHaveAttribute('target', '_blank');
});
