// Colunas Prioridade e Tarefas nas tabelas de notas (FUN-COL-*, ACE-COL).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { resetData, seed, openApp, flushSave, readNoteFile, writeNoteFile } from '../helpers.mjs';

test.beforeEach(() => resetData());
const HEAD = ['Título', 'Prioridade', 'Tarefas', 'Status', 'Local', 'Alterada em', 'Ações'];
const T = (...done) => done.map((d, i) => ({ text: `t${i + 1}`, done: d }));
const row = (page, id) => page.locator(`main tr[data-note-id="${id}"]`).first();
const cells = (page, id) => row(page, id).locator('td.col-prioridade, td.col-tarefas');
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const LONG = 'Revisar o contrato de fornecimento de infraestrutura de pesquisa e escuta digital com a área jurídica';
async function start(page) {
  seed({ folders: [{ id: 'f', name: 'Projetos do time' }], notebooks: [{ id: 'nb', name: 'Notas workflow web', folderId: 'f' }], notes: [
    { id: 'a', title: 'Ata', notebookId: 'nb', tasks: T(true, true, false, false, false), dueDate: day(1) },
    { id: 'b', title: 'Bolo', tasks: T(false) },
    { id: 'c', title: 'Carta', laneId: 'inprogress' },
    { id: 'd', title: 'Doce', laneId: 'blocked', tasks: T(true, true) },
    { id: 'e', title: 'Eco', laneId: 'done', tasks: T(true) },
    { id: 'l', title: LONG, tasks: T(...Array(25).fill(false)) },
  ] });
  await openApp(page);
  await page.evaluate(() => { const s = window.__nww.store; s.setPriority('a', 'high'); s.setPriority('b', 'low'); s.setPriority('c', 'medium'); s.setPriority('l', 'urgent'); s.createProject({ title: 'Portal', notebookIds: ['nb'] }); });
  await flushSave(page);
}

test('FUN-COL-01 os sete cabeçalhos, na ordem, em todas as tabelas de notas', async ({ page }) => {
  await start(page);
  const all = async (min) => {
    await expect.poll(() => page.locator('main table.tabela-notas').count()).toBeGreaterThanOrEqual(min);
    for (const t of await page.locator('main table.tabela-notas').all()) {
      await expect(t.getByRole('columnheader')).toHaveText(HEAD);
      expect(await t.locator('tbody tr').evaluateAll((l) => l.map((r) => r.children.length))).toEqual(Array(await t.locator('tbody tr').count()).fill(7));
    }
  };
  await all(5); // Atrasadas e próximos 7 dias e as quatro raias
  await expect(page.getByRole('table', { name: /Atrasadas e próximos/ }).getByRole('columnheader')).toHaveText(HEAD);
  await page.evaluate(() => window.__nww.savePrefs({ openLanes: { todo: true, inprogress: true, blocked: true, done: true } }));
  await page.goto('/#/notas');
  await all(4);
  await page.goto('/#/busca?q=ata');
  await all(1);
  const id = await page.evaluate(() => window.__nww.store.projects[0].id);
  await page.goto(`/#/projetos/${id}`);
  await all(1);
});

test('FUN-COL-02 o que cada célula mostra; traço quando não há; nada repetido abaixo do título', async ({ page }) => {
  await start(page);
  const want = { a: ['Alta', '2 de 5'], b: ['Baixa', '0 de 1'], c: ['Média', '—'], d: ['—', '2 de 2'], e: ['—', '1 de 1'], l: ['Urgente', '0 de 25'] };
  for (const [id, v] of Object.entries(want)) await expect(cells(page, id)).toHaveText(v);
  for (const r of await page.locator('main tr[data-note-id] th').all()) await expect(r).not.toContainText(/Prioridade|tarefa/);
  // O vencimento continua abaixo do título; a célula não tem link nem botão, e a seta não é lida.
  await expect(row(page, 'a').locator('th')).toContainText('Vence amanhã');
  await expect(cells(page, 'a').locator('a, button, [tabindex]')).toHaveCount(0);
  await expect(cells(page, 'a').locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.getByRole('cell', { name: 'Alta', exact: true }).first()).toBeVisible();
});

test('FUN-COL-03 a coluna Tarefas acompanha a nota: marcar, incluir, excluir, desfazer e concluir tudo', async ({ page }) => {
  await start(page);
  const tasks = () => row(page, 'a').locator('td.col-tarefas');
  await page.evaluate(() => window.__nww.store.toggleTask('a', 2, true));
  await expect(tasks()).toHaveText('3 de 5');
  await page.evaluate(() => window.__nww.store.addTask('a', 'nova'));
  await expect(tasks()).toHaveText('3 de 6');
  await page.evaluate(() => window.__nww.store.undo());
  await expect(tasks()).toHaveText('3 de 5');
  await page.evaluate(() => window.__nww.store.deleteTask('a', 0));
  await expect(tasks()).toHaveText('2 de 4');
  await press(page, row(page, 'a').locator('a.cartao-titulo'), 'Alt+Shift+Digit5');
  await expect(row(page, 'a').locator('td.col-prioridade')).toHaveText('Urgente');
  await expect(row(page, 'a').locator('a.cartao-titulo')).toBeFocused();
  // Concluir com tarefas abertas, pelo menu.
  await press(page, row(page, 'a').getByRole('button', { name: 'Ações da nota Ata' }));
  await press(page, page.getByRole('menuitem', { name: 'Mover para Concluído' }));
  await press(page, page.locator('dialog[open]').getByRole('button', { name: /Concluir as tarefas/ }));
  await expect(tasks()).toHaveText('4 de 4');
});

test('FUN-COL-04 mudança de outro computador nas duas colunas; prioridade não reconhecida vira traço e fica no arquivo', async ({ page }) => {
  await start(page);
  writeNoteFile('Bolo', readNoteFile('Bolo').replace('- [ ] t1', '- [x] t1\n- [ ] t2').replace(/^prioridade: .*$/m, 'prioridade: crítica'));
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(cells(page, 'b')).toHaveText(['—', '1 de 2']);
  await flushSave(page);
  expect(readNoteFile('Bolo')).toMatch(/^prioridade: crítica$/m);
});

test('FUN-COL-05 na lista Atrasadas, prioridade e status pelo teclado deixam o foco na lista; na raia, na raia', async ({ page }) => {
  await start(page);
  const at = () => page.evaluate(() => (document.activeElement.closest('.coluna-vencimentos') ? 'atrasadas' : document.activeElement.closest('.board') ? 'raia' : document.activeElement.tagName));
  const due = page.locator('.coluna-vencimentos a[data-note-id="a"]');
  await press(page, due, 'Alt+Shift+Digit2');
  await expect(due).toBeFocused();
  expect(await at()).toBe('atrasadas');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await expect(page.locator('.coluna-vencimentos tr[data-note-id="a"] td.col-status')).toContainText('Em andamento');
  expect(await at()).toBe('atrasadas');
  await press(page, page.locator('.board a[data-note-id="a"]'), 'Alt+Shift+Digit4');
  await expect(page.locator('.board a[data-note-id="a"]')).toBeFocused();
  expect(await at()).toBe('raia');
});

test('ACE-COL sete colunas: axe nos dois temas; título legível e nada cortado em 1366, 1024, 768 e 320 px', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  for (const t of ['claro', 'escuro']) {
    await page.evaluate((x) => document.documentElement.setAttribute('data-tema', x), t);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    expect(r.violations.map((v) => `${t}: ${v.id} ${v.nodes[0].target}`)).toEqual([]);
  }
  // Com a fonte da ferramenta e com a DejaVu, bem mais larga (a que sobra em alguns Linux).
  for (const [width, font] of [[1366], [1024], [768], [320], [1366, 'DejaVu Sans'], [1024, 'DejaVu Sans'], [768, 'DejaVu Sans'], [320, 'DejaVu Sans']]) {
    if (font) await page.evaluate((f) => { for (const v of ['--fonte', '--fonte-titulo']) document.documentElement.style.setProperty(v, `'${f}'`); }, font);
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}${font || ''}: a página não alarga`).toBeLessThanOrEqual(0);
    const bad = await page.locator('main table.tabela-notas').evaluateAll((l) => l.flatMap((t) => [...t.querySelectorAll('th, td')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => `${c.className}: ${c.textContent}`)));
    expect(bad, `${width}${font || ''}: texto saindo da célula`).toEqual([]);
    const w = (await row(page, 'l').locator('th').boundingBox()).width;
    expect(w, `${width}${font || ''}: largura do título`).toBeGreaterThanOrEqual(180);
    const local = (await row(page, 'a').locator('td.col-local').boundingBox()).width;
    expect(local, `${width}${font || ''}: largura do local`).toBeGreaterThanOrEqual(100);
    if (width >= 1024) expect(await page.locator('.tabela-rolagem').first().evaluate((el) => el.scrollWidth - el.clientWidth), `${width}${font || ''}: sem rolagem`).toBeLessThanOrEqual(0);
  }
});
