// Aniversário das pessoas pela tela (FUN-ANI-xx, ACE-ANI): cadastro, tabela, lembrete na Home e
// Aniversariantes do mês. O relógio da página é fixado: 2027-03-10 é uma quarta-feira.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, writeFileSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { seed, openApp, waitAnnouncement, announcements, flushSave, DATA_DIR } from '../helpers.mjs';

const dlg = (page) => page.locator('dialog[open]');
const banner = (page) => page.locator('.aniversarios-topo');
const month = (page) => page.getByRole('button', { name: /^Aniversariantes do mês/ });
const file = (n) => path.join(DATA_DIR, 'pessoas', n, '_pessoa.md');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const axe = async (page, label) => expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => `${label}: ${v.id} ${v.nodes[0].target}`)).toEqual([]);

async function start(page, at, people = [], url = '/') {
  await page.clock.install({ time: new Date(at) });
  seed({ notes: [{ id: 'n1', title: 'Ata', content: '<p>x</p>' }] });
  await openApp(page);
  await page.evaluate((list) => { for (const p of list) window.__nww.store.createPerson(p); }, people);
  await page.evaluate(async () => { await window.__nww.persistence.save({ force: true }); });
  await page.evaluate(() => { window.__nww.saidBirthdays = undefined; });
  await openApp(page, url);
}
const ANA = { name: 'Ana Souza', birthday: '11/03' };
const BIA = { name: 'Bia Lima', birthday: '11/03', kind: 'mentor' };

test('FUN-ANI-01 cadastrar só com o teclado: erro ligado ao campo, ano não fica, tabela e Cadastro mostram', async ({ page }) => {
  await start(page, '2027-03-02T10:00:00', [], '/#/pessoas');
  await page.locator('#nova-pessoa').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Ana Souza');
  const field = dlg(page).getByLabel('Aniversário (dia e mês)');
  await field.focus();
  await expect(field).toHaveAccessibleDescription(/Por exemplo, 10\/03\. O ano não é guardado\./);
  await page.keyboard.type('31/02');
  await page.keyboard.press('Enter');
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(/Digite um dia e um mês que existam, por exemplo 10\/03/);
  await waitAnnouncement(page, 'Digite um dia e um mês que existam, por exemplo 10/03');
  await field.fill('10 de março de 1990');
  await page.keyboard.press('Enter');
  await expect(dlg(page)).toHaveCount(0);
  const row = page.locator('.tabela-pessoas tbody tr');
  await expect(row.locator('td').nth(6)).toHaveText('10/03');
  await flushSave(page);
  expect(readFileSync(file('Ana Souza'), 'utf8')).toMatch(/^aniversario: 10\/03$/m);
  expect(readFileSync(file('Ana Souza'), 'utf8')).not.toMatch(/1990/);
  await page.getByRole('link', { name: 'Ana Souza' }).click();
  await expect(page.locator('.cadastro')).toContainText('Aniversário10 de março');
  // Tirar a data.
  await page.getByRole('button', { name: 'Alterar', exact: true }).click();
  await expect(field).toHaveValue('10/03');
  await field.fill('');
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(page.locator('.cadastro')).toContainText('Aniversário—');
  await page.goto('/#/pessoas');
  await expect(row.locator('td').nth(6)).toHaveText('—');
});

test('FUN-ANI-02 véspera: aviso na Home, falado uma vez, sem mover o foco e sem sumir sozinho', async ({ page }) => {
  await page.addInitScript(() => { window.__nwwAvisoMs = 300; });
  await start(page, '2027-03-10T10:00:00', [ANA]);
  await expect(banner(page).locator('li')).toHaveText(/^Amanhã, 11 de março, é aniversário de Ana Souza\.\s*Descartar o lembrete de aniversário de Ana Souza$/);
  await waitAnnouncement(page, 'Amanhã, 11 de março, é aniversário de Ana Souza.');
  expect(await page.evaluate(() => Boolean(document.activeElement.closest('.aniversarios-topo')))).toBe(false);
  await page.clock.runFor(60000);
  await expect(banner(page)).toBeVisible();
  await page.goto('/#/notas');
  await page.goto('/#/');
  await expect(banner(page)).toBeVisible();
  expect((await announcements(page)).filter((t) => /é aniversário de/.test(t))).toHaveLength(1);
  await banner(page).getByRole('link', { name: 'Ana Souza' }).click();
  await expect(page.locator('main h1')).toHaveText(/Ana Souza/);
});

test('FUN-ANI-08 o lembrete é uma seção com título próprio, logo depois do título Home; sem lembrete, o título some', async ({ page }) => {
  await start(page, '2027-03-10T10:00:00', [ANA, BIA]);
  const heading = page.getByRole('heading', { level: 2, name: 'Lembretes de aniversário' });
  await expect(heading).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Lembretes de aniversário' }).locator('li')).toHaveCount(2);
  // A ordem dos títulos da Home: Home, Lembretes, as raias e, no fim, Aniversariantes do mês.
  const titles = await page.locator('main').getByRole('heading').allTextContents();
  expect(titles.slice(0, 2)).toEqual(['Home', 'Lembretes de aniversário']);
  expect(titles[2]).toMatch(/^Backlog/);
  expect(titles[titles.length - 1]).toMatch(/^Aniversariantes do mês/);
  // Na tela também: abaixo do título e acima dos cartões.
  const y = (sel) => page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().top);
  expect(await y('main h1')).toBeLessThan(await y('.aniversarios-topo'));
  expect(await y('.aniversarios-topo')).toBeLessThan(await y('.cartoes-resumo'));
  // Do título, o próximo Tab dentro da seção é o nome da pessoa e depois o botão dela.
  await banner(page).getByRole('link', { name: 'Ana Souza' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Descartar o lembrete de aniversário de Ana Souza' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(heading).toHaveCount(0);
  await expect(page.locator('main h1')).toBeFocused();
});

test('FUN-ANI-03 dois no mesmo dia: descartar um, foco no outro, Desfazer; descartado não volta ao recarregar, nem no dia', async ({ page }) => {
  await start(page, '2027-03-10T10:00:00', [ANA, BIA]);
  await expect(banner(page).locator('.aviso')).toHaveCount(1);
  // O texto inteiro está na tela, não só no leitor de tela.
  await expect(banner(page).locator('button .visualmente-oculto')).toHaveCount(0);
  await expect(banner(page).locator('li')).toHaveCount(2);
  const a = page.getByRole('button', { name: 'Descartar o lembrete de aniversário de Ana Souza' });
  const b = page.getByRole('button', { name: 'Descartar o lembrete de aniversário de Bia Lima' });
  await a.focus();
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Lembrete de Ana Souza descartado');
  await expect(a).toHaveCount(0);
  await expect(b).toBeFocused();
  await page.locator('#avisos').getByRole('button', { name: 'Desfazer' }).click();
  await expect(a).toBeFocused();
  await page.keyboard.press('Space');
  await expect(b).toBeFocused();
  await page.keyboard.press('Space');
  await expect(banner(page)).toBeHidden();
  await expect(page.locator('main h1')).toBeFocused();
  const files = readFileSync(file('Ana Souza'), 'utf8');
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(banner(page)).toBeHidden();
  await page.clock.setSystemTime(new Date('2027-03-11T09:00:00'));
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(banner(page)).toBeHidden();
  expect(readFileSync(file('Ana Souza'), 'utf8')).toBe(files); // descartar não muda arquivo
  // No ano seguinte volta.
  await page.clock.setSystemTime(new Date('2028-03-10T09:00:00'));
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(banner(page).locator('li')).toHaveCount(2);
});

test('FUN-ANI-04 Home aberta na virada do dia: véspera aparece, vira Hoje e some depois', async ({ page }) => {
  await start(page, '2027-03-09T23:59:00', [ANA]);
  await expect(banner(page)).toBeHidden();
  await page.clock.runFor(2 * 60000);
  await expect(banner(page)).toContainText('Amanhã, 11 de março');
  await page.clock.setSystemTime(new Date('2027-03-11T00:01:00'));
  await page.clock.runFor(60000);
  await expect(banner(page)).toContainText('Hoje, 11 de março, é aniversário de Ana Souza');
  await expect(month(page)).toContainText('1 pessoa');
  await page.clock.setSystemTime(new Date('2027-03-12T00:01:00'));
  await page.clock.runFor(60000);
  await expect(banner(page)).toBeHidden();
});

test('FUN-ANI-05 arquivar, reativar e mudar a data mexem no aviso; o filtro Mostrar não', async ({ page }) => {
  await start(page, '2027-03-12T10:00:00', [{ name: 'Seg', birthday: '15/03' }]); // sexta-feira
  await expect(banner(page)).toContainText('Segunda-feira, 15 de março, é aniversário de Seg');
  const act = (fn) => page.evaluate(fn);
  await act(() => { const s = window.__nww.store; s.archivePerson(s.people[0].id); });
  await expect(banner(page)).toBeHidden();
  await expect(month(page)).toContainText('0 pessoas');
  await act(() => { const s = window.__nww.store; s.reactivatePerson(s.people[0].id); });
  await expect(banner(page)).toBeVisible();
  await act(() => window.__nww.savePrefs({ filter: { kind: 'loose', id: null } }));
  await page.goto('/#/notas');
  await page.goto('/#/');
  await expect(banner(page)).toBeVisible();
  await page.getByRole('button', { name: 'Descartar o lembrete de aniversário de Seg' }).click();
  await act(() => { const s = window.__nww.store; s.updatePerson(s.people[0].id, { birthday: '13/03' }); });
  await expect(banner(page)).toContainText('Amanhã, 13 de março');
});

test('FUN-ANI-06 Aniversariantes do mês: no fim da Home, sempre contraída, abre por Enter, Espaço e clique', async ({ page }) => {
  await start(page, '2027-03-20T10:00:00', [{ name: 'Zeca', birthday: '28/03' }, { name: 'Ana', birthday: '05/03' }, { name: 'Bia', birthday: '20/03' }, { name: 'Abril', birthday: '20/04' }]);
  const b = month(page);
  const table = page.locator('.tabela-aniversarios');
  await expect(b).toHaveAccessibleName('Aniversariantes do mês, 3 pessoas');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await expect(table).toBeHidden();
  expect(await page.evaluate(() => document.querySelector('main').lastElementChild.classList.contains('aniversariantes'))).toBe(true);
  await expect(page.getByRole('heading', { name: /^Aniversariantes do mês/ })).toHaveCount(1);
  await b.focus();
  await page.keyboard.press('Enter');
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  await expect(table.locator('thead th')).toHaveText(['Nome', 'Data']);
  await expect(table.locator('tbody tr')).toHaveText(['Ana05/03', 'Bia20/03, hoje', 'Zeca28/03']);
  // Uma mudança com ela aberta não fecha.
  await page.evaluate(() => window.__nww.store.createPerson({ name: 'Caio', birthday: '01/03' }));
  await expect(table.locator('tbody tr').first()).toHaveText('Caio01/03');
  await page.keyboard.press('Space');
  await expect(table).toBeHidden();
  await b.click();
  await expect(table).toBeVisible();
  await page.goto('/#/notas');
  await page.goto('/#/');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await b.click();
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  // Mês sem ninguém.
  await page.clock.setSystemTime(new Date('2027-07-01T10:00:00'));
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(b).toHaveAccessibleName('Aniversariantes do mês, 0 pessoas');
  await b.click();
  await expect(page.locator('#aniversariantes-lista')).toHaveText('Nenhum aniversariante neste mês');
});

test('FUN-ANI-07 data escrita por fora: válida aparece; não reconhecida é mostrada e mantida; exportar não leva', async ({ page }) => {
  await start(page, '2027-03-10T10:00:00', [ANA], '/#/pessoas');
  const cell = page.locator('.tabela-pessoas tbody tr td').nth(6);
  await expect(cell).toHaveText('11/03');
  await page.evaluate(async () => { await window.__nww.persistence.save({ force: true }); });
  const f = file('Ana Souza');
  const put = (v, sec) => { writeFileSync(f, readFileSync(f, 'utf8').replace(/^aniversario: .*$/m, `aniversario: ${v}`)); const d = new Date(Date.now() + sec * 1000); utimesSync(f, d, d); };
  put('12 de março', 10);
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(cell).toHaveText('12/03');
  // O relógio da página está em 2027 e a data do arquivo não: grava, para a próxima edição ser mais nova.
  await page.evaluate(async () => { await window.__nww.persistence.save({ force: true }); });
  put('primavera', 20);
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(cell).toHaveText('não reconhecido: primavera');
  await page.getByRole('button', { name: 'Alterar Ana Souza' }).click();
  await expect(dlg(page).getByLabel('Aniversário (dia e mês)')).toHaveAccessibleDescription(/Valor desta pasta não reconhecido: primavera/);
  await dlg(page).getByLabel('Papel').fill('QA');
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await page.evaluate(async () => { await window.__nww.persistence.save({ force: true }); });
  expect(readFileSync(f, 'utf8')).toMatch(/^aniversario: primavera$/m);
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__nww.exportData())]);
  expect(readFileSync(await download.path(), 'utf8')).not.toMatch(/birthday|primavera|Ana Souza/);
});

test('ACE-ANI aviso, lista aberta, janela e tabela: axe nos dois temas, 320 px e tamanho dos alvos', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, '2027-03-10T10:00:00', [ANA, BIA, { name: 'Nome muito comprido de uma pessoa para quebrar a linha', birthday: '11/03' }]);
  await month(page).click();
  const theme = (t) => page.evaluate((x) => document.documentElement.setAttribute('data-tema', x), t);
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  for (const t of ['claro', 'escuro']) { await theme(t); await axe(page, `Home, ${t}`); }
  await page.setViewportSize({ width: 320, height: 700 });
  await fits();
  // O nome comprido no botão quebra a linha em vez de sair da tela.
  for (const b of await page.locator('.aniversarios-topo button').all()) { const r = await b.evaluate((el) => [el.getBoundingClientRect().right, el.scrollWidth - el.clientWidth]); expect(r[0]).toBeLessThanOrEqual(320); expect(r[1]).toBeLessThanOrEqual(0); }
  await axe(page, 'Home, 320');
  for (const el of await page.locator('.aniversarios-topo button, .aniversarios-topo a, .aniversariantes button, .tabela-aniversarios a').all()) {
    const box = await el.boundingBox();
    expect(box.height, await el.textContent()).toBeGreaterThanOrEqual(24);
  }
  await page.goto('/#/pessoas?tipo=todos');
  await expect(page.locator('.tabela-pessoas thead th').nth(7)).toHaveText('Aniversário');
  await fits();
  await axe(page, 'Pessoas, 320');
  await page.locator('#nova-pessoa').click();
  await axe(page, 'Nova pessoa');
});
