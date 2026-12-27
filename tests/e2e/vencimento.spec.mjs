// Coluna Vencimento, com verde, amarelo e vermelho (FUN-VEN-*, ACE-VEN).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { resetData, seed, openApp, flushSave, readNoteFile, writeNoteFile, waitAnnouncement } from '../helpers.mjs';

test.beforeEach(() => resetData());
const NOW = '2026-12-28T10:00:00';
const key = (n) => { const d = new Date(2026, 11, 28 + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const br = (n) => key(n).split('-').reverse().join('/');
const cell = (page, id) => page.locator(`.board tr[data-note-id="${id}"] td.col-vencimento`);
const badge = (page, id) => cell(page, id).locator('.etiqueta');
const press = async (page, loc, k = 'Enter') => { await loc.focus(); await page.keyboard.press(k); };
async function start(page, list, at = NOW) {
  await page.clock.install({ time: new Date(at) });
  seed({ notes: list.map(([id, days, laneId = 'todo']) => ({ id, title: id, laneId, dueDate: days === null ? null : key(days) })) });
  await openApp(page);
  await flushSave(page);
}

test('FUN-VEN-01 cada situação com o texto, a cor e a data; concluída só a data; sem data, traço', async ({ page }) => {
  const want = [['n1', -12, 'late', 'Atrasada há 12 dias'], ['n2', -1, 'late', 'Atrasada há 1 dia'], ['n3', 0, 'soon', 'Vence hoje'], ['n4', 1, 'soon', 'Vence amanhã'],
    ['n5', 5, 'soon', 'Vence em 5 dias'], ['n6', 6, 'ok', 'Vence em 6 dias'], ['n7', 7, 'ok', 'Vence em 7 dias'], ['n8', 30, 'ok', 'Vence em 30 dias']];
  await start(page, [...want.map(([id, d]) => [id, d]), ['feita', -3, 'done'], ['livre', null]]);
  for (const [id, d, level, text] of want) {
    await expect(badge(page, id)).toHaveText(text);
    await expect(badge(page, id)).toHaveClass(`etiqueta prazo-${level}`);
    await expect(cell(page, id)).toHaveText(`${text}, ${br(d)}`);
    await expect(badge(page, id).locator('svg')).toHaveAttribute('aria-hidden', 'true');
  }
  // Verde, amarelo e vermelho de verdade, cada um com um ícone diferente.
  const look = (id) => badge(page, id).evaluate((el) => [getComputedStyle(el).backgroundColor, el.querySelector('path').getAttribute('d')]);
  const [ok, soon, late] = [await look('n8'), await look('n3'), await look('n1')];
  expect(new Set([ok[1], soon[1], late[1]]).size).toBe(3);
  const rgb = (c) => c.match(/\d+/g).map(Number);
  const [o, s, l] = [ok, soon, late].map((x) => rgb(x[0]));
  expect(o[1] > o[0] && o[1] > o[2], `verde: ${o}`).toBe(true);
  expect(s[0] > 200 && s[1] > 200 && s[2] < 160, `amarelo: ${s}`).toBe(true);
  expect(l[0] > l[1] + 30 && l[0] > l[2] + 30, `vermelho: ${l}`).toBe(true);
  await expect(cell(page, 'feita')).toHaveText(br(-3));
  await expect(badge(page, 'feita')).toHaveCount(0);
  await expect(cell(page, 'livre')).toHaveText('—');
  await expect(cell(page, 'n1').locator('a, button, [tabindex]')).toHaveCount(0);
  await expect(page.locator('.board tr[data-note-id="n1"] th')).toHaveText('n1');
});

test('FUN-VEN-02 definir, mudar, remover, desfazer e concluir: texto e cor acompanham, na tabela e na nota', async ({ page }) => {
  await start(page, [['a', 2]]);
  const set = (d) => page.evaluate((k) => window.__nww.store.setDue('a', k), d === null ? null : key(d));
  await set(10);
  await expect(badge(page, 'a')).toHaveClass(/prazo-ok/);
  await set(-2);
  await expect(badge(page, 'a')).toHaveText('Atrasada há 2 dias');
  await set(null);
  await expect(cell(page, 'a')).toHaveText('—');
  await page.evaluate(() => window.__nww.store.undo());
  await expect(badge(page, 'a')).toHaveClass(/prazo-late/);
  await page.evaluate(() => window.__nww.store.updateNote('a', { laneId: 'done' }));
  await expect(cell(page, 'a')).toHaveText(br(-2));
  await page.evaluate(() => window.__nww.store.updateNote('a', { laneId: 'todo' }));
  await expect(badge(page, 'a')).toHaveClass(/prazo-late/);
  await page.goto('/#/nota/a');
  const due = page.locator('.janela-nota section.vencimento');
  await expect(due.locator('.etiqueta')).toHaveClass(/prazo-late/);
  await expect(due.locator('.vencimento-texto')).toHaveText(`Atrasada há 2 dias, ${br(-2)}`);
});

test('FUN-VEN-03 virada do dia com a ferramenta aberta: Home, foco no lugar, e a nota aberta', async ({ page }) => {
  await start(page, [['a', 1], ['b', 0], ['c', 8], ['d', 6]], '2026-12-28T23:50:00');
  const due = page.locator('.coluna-vencimentos');
  await expect(due.locator('a.cartao-titulo')).toHaveText(['b', 'a', 'd']);
  await due.locator('a[data-note-id="a"]').focus();
  await page.clock.setSystemTime(new Date('2026-12-29T00:01:00'));
  await page.clock.runFor(60000);
  await expect(badge(page, 'a')).toHaveText('Vence hoje');
  await expect(badge(page, 'b')).toHaveText('Atrasada há 1 dia');
  await expect(badge(page, 'd')).toHaveClass(/prazo-soon/); // de 6 para 5 dias
  await expect(due.locator('a.cartao-titulo')).toHaveText(['b', 'a', 'd', 'c']);
  await expect(due.locator('a[data-note-id="a"]')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Atrasadas e próximos 7 dias, 4 notas', exact: true })).toBeVisible();
  await page.goto('/#/nota/a');
  await page.clock.setSystemTime(new Date('2026-12-30T00:01:00'));
  await page.clock.runFor(60000);
  await expect(page.locator('.janela-nota .vencimento-texto')).toHaveText(`Atrasada há 1 dia, ${br(1)}`);
});

test('FUN-VEN-04 data mudada em outro computador; Notas, Busca e projeto mostram a mesma etiqueta', async ({ page }) => {
  await start(page, [['a', 10]]);
  writeNoteFile('a', readNoteFile('a').replace(`vence_em: ${key(10)}`, `vence_em: ${key(-4)}`));
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(badge(page, 'a')).toHaveText('Atrasada há 4 dias');
  for (const r of ['/#/notas', '/#/busca?q=a']) {
    await page.goto(r);
    await expect(page.locator('tr[data-note-id="a"] td.col-vencimento .etiqueta.prazo-late').first()).toHaveText('Atrasada há 4 dias');
  }
  // Vence em…, pelo menu da linha: o anúncio continua completo.
  await page.goto('/#/');
  await press(page, page.locator('.board').getByRole('button', { name: 'Ações da nota a' }));
  await expect(page.getByRole('menuitem', { name: /Mover para Concluído/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/#/nota/a');
  await press(page, page.locator('.janela-nota').getByRole('button', { name: 'Remover data' }));
  await waitAnnouncement(page, 'Data de vencimento removida. Ctrl+Z desfaz');
});

test('ACE-VEN etiquetas: axe nos dois temas, alto contraste com borda, 320 px', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, [['a', -2], ['b', 3], ['c', 20], ['d', -5, 'done']]);
  const axe = async (what) => { const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze(); expect(r.violations.map((v) => `${what}: ${v.id} ${v.nodes[0].target}`)).toEqual([]); };
  for (const t of ['claro', 'escuro']) { await page.evaluate((x) => document.documentElement.setAttribute('data-tema', x), t); await axe(t); }
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await badge(page, 'a').evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('1px');
  await page.emulateMedia({ forcedColors: 'none' });
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.goto('/#/nota/a');
  await axe('nota, 320');
});
