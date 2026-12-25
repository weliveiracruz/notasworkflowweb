// Editor que mostra a formatação (FUN-EDT-*) e links entre notas (FUN-LNK-*), só com o teclado.
import { test, expect } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { resetData, seed, openApp, waitAnnouncement, flushSave, DATA_DIR } from '../helpers.mjs';

// Aqui vale o padrão da ferramenta: o campo que mostra a formatação.
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(() => resetData());

const note = (page) => page.locator('.janela-nota');
const field = (page) => note(page).getByRole('textbox', { name: 'Conteúdo' });
const inner = (page) => field(page).evaluate((e) => e.innerHTML.replace(/ class="ProseMirror[^"]*"/g, '').replace(/<br>(?=<\/(p|h\d|td|th)>)/g, ''));
const md = (page) => page.evaluate(async () => { window.__nww.view.flush(); return window.__nww.store.getNote('n1').content; });
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };
const dialog = (page) => page.locator('dialog[open]').last();

async function open(page, content = '', extra = []) {
  seed({ notes: [{ id: 'n1', title: 'Ata', content }, ...extra] });
  await openApp(page);
  await page.goto('/#/nota/n1?foco=conteudo');
  await expect(field(page)).toBeFocused();
}
async function paste(page, { html = '', text = '', plain = false }) {
  await field(page).evaluate((el, d) => {
    if (d.plain) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true, bubbles: true }));
    const data = new DataTransfer();
    if (d.html) data.setData('text/html', d.html);
    data.setData('text/plain', d.text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, { html, text, plain });
}

test('FUN-EDT-01 digitar a marcação vira formatação de verdade; Enter e Backspace naturais; Ctrl+Z desfaz a conversão', async ({ page }) => {
  await open(page);
  await page.keyboard.type('## Decisões');
  await waitAnnouncement(page, 'Título 2');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- um **forte**');
  await waitAnnouncement(page, 'Negrito');
  await page.keyboard.press('Enter');
  await page.keyboard.type('dois');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('1. a');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('> citação');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('fim *i* ~~s~~ `c` 2*3*4');
  expect(await md(page)).toBe('<h2>Decisões</h2><ul><li><p>um <strong>forte</strong></p></li><li><p>dois</p></li></ul><ol><li><p>a</p></li></ol><blockquote><p>citação</p></blockquote><p>fim <em>i</em> <s>s</s> <code>c</code> 2*3*4</p>');
  // Desfazer a conversão: volta o que foi digitado.
  await page.keyboard.press('Enter');
  await page.keyboard.type('### ');
  await expect(field(page).locator('h3')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(field(page).locator('h3')).toHaveCount(0);
  expect(await inner(page)).toMatch(/<p>### <\/p>$/);
  // Backspace no começo de um título tira a formatação.
  // Milésimos depois do Ctrl+Z o editor ainda está redesenhando e o cursor pode ficar onde estava:
  // espera o mínimo de uma pessoa e aperta uma vez só.
  await page.waitForTimeout(200);
  await page.keyboard.press('Control+Home');
  await expect(note(page).getByRole('button', { name: 'Título 2' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Backspace');
  expect(await inner(page)).toMatch(/^<p>Decisões<\/p>/);
  await flushSave(page);
  expect(readFileSync(path.join(DATA_DIR, 'notas', 'Ata.md'), 'utf8')).toContain('- um **forte**\n- dois\n1. a\n> citação\nfim *i* ~~s~~ `c` 2*3*4');
});

test('FUN-EDT-02 nome do campo, Tab sai, Esc salva e fecha, barra e Ctrl+B iguais; abrir e fechar não regrava', async ({ page }) => {
  await open(page, '<h2>Título</h2><p>texto <strong>a</strong></p><p>  - recuado</p>');
  await flushSave(page);
  const file = path.join(DATA_DIR, 'notas', 'Ata.md');
  const before = [readFileSync(file, 'utf8'), statSync(file).mtimeMs];
  await expect(field(page)).toHaveAttribute('aria-multiline', 'true');
  expect(await field(page).getAttribute('aria-describedby')).toBe(null);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await expect(field(page)).not.toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(note(page)).toHaveCount(0);
  await flushSave(page);
  expect([readFileSync(file, 'utf8'), statSync(file).mtimeMs]).toEqual(before);

  await page.locator('a.cartao-titulo').first().click();
  await field(page).focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+b');
  await waitAnnouncement(page, 'Negrito');
  await page.keyboard.type('x');
  await page.keyboard.press('Control+b');
  await waitAnnouncement(page, 'Negrito removido');
  await page.keyboard.type('y');
  await page.keyboard.press('Enter');
  await page.keyboard.type('z');
  const bar = note(page).getByRole('toolbar', { name: 'Formatação' });
  await press(page, bar.getByRole('button', { name: 'Negrito' }));
  await expect(field(page)).toBeFocused();
  await bar.getByRole('button', { name: 'Título 3' }).click();
  await expect(bar.getByRole('button', { name: 'Título 3' })).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'Lista com marcadores' }).click();
  await bar.getByRole('button', { name: 'Lista numerada' }).click();
  await bar.getByRole('button', { name: 'Citação' }).click();
  await bar.getByRole('button', { name: 'Citação' }).click();
  await bar.getByRole('button', { name: 'Divisor' }).click();
  expect(await md(page)).toBe('<h2>Título</h2><p>texto <strong>a</strong></p><p>  - recuado</p><p><strong>x</strong>y</p><p>z</p><hr><p></p>');
  await expect(note(page).getByRole('button', { name: 'Visualizar' })).toBeHidden();
});

test('FUN-EDT-03 tabela colada vira tabela com cabeçalho; Tab entre células e saída; menu Tabela; Ctrl+Shift+V só texto', async ({ page }) => {
  await open(page);
  await paste(page, { html: '<table><tr><td>Nome</td><td>Valor</td></tr><tr><td>Ana</td><td><b>1</b></td></tr></table>', text: 'Nome\tValor\nAna\t1' });
  await waitAnnouncement(page, 'Tabela colada: 2 linhas e 2 colunas, contando o cabeçalho.');
  await expect(field(page).locator('th[scope="col"]')).toHaveText(['Nome', 'Valor']);
  await field(page).locator('td').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Souza');
  await page.keyboard.press('Tab');
  await page.keyboard.type('9');
  await page.keyboard.press('Tab'); // última célula: sai da tabela
  await waitAnnouncement(page, 'Fora da tabela');
  await page.keyboard.type('depois');
  const table = '<table><thead><tr><th>Nome</th><th>Valor</th></tr></thead><tbody><tr><td>Ana Souza</td><td>9</td></tr></tbody></table>';
  expect((await md(page)).replace(/<strong>9<\/strong>/, '9')).toContain(`${table}<p>depois</p>`);
  await expect(field(page)).toBeFocused();

  await field(page).locator('td').first().click();
  const menu = async (item) => { await press(page, note(page).getByRole('button', { name: 'Tabela', exact: true })); await page.getByRole('menuitem', { name: item, exact: true }).focus(); await page.keyboard.press('Enter'); await expect(field(page)).toBeFocused(); };
  await menu('Incluir linha abaixo');
  await waitAnnouncement(page, 'Linha incluída. 3 linhas e 2 colunas');
  await menu('Incluir coluna depois');
  await waitAnnouncement(page, 'Coluna incluída. 3 linhas e 3 colunas');
  await expect(field(page).locator('th')).toHaveCount(3);
  await menu('Excluir coluna');
  await menu('Excluir linha');
  await field(page).locator('th').first().click();
  await menu('Excluir linha'); // o cabeçalho sai: a linha de baixo passa a ser o cabeçalho
  await expect(field(page).locator('th').first()).toBeVisible();
  await expect(field(page).locator('td').count()).resolves.toBeLessThanOrEqual(3);
  await menu('Excluir tabela');
  await expect(field(page).locator('table')).toHaveCount(0);

  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await paste(page, { html: '<b>x</b>', text: 'só texto\nlinha 2', plain: true });
  expect(await md(page)).toMatch(/<p>depois<\/p><p>só texto<\/p><p>linha 2<\/p>$/);
});

test('FUN-EDT-04 colar do Word e de página; HTML hostil não roda; copiar e colar dentro da nota mantém tudo', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  let alerted = false;
  page.on('dialog', (d) => { alerted = true; d.dismiss(); });
  await open(page);
  await paste(page, { html: '<h2>Pauta</h2><p class=MsoListParagraph><span style="mso-list:Ignore">·</span>um</p><p>a<img src=x onerror=alert(1)><script>alert(2)</script><a href="javascript:alert(3)" onclick="alert(4)">b</a></p>', text: 'x' });
  expect(await md(page)).toBe('<h2>Pauta</h2><ul><li><p>um</p></li></ul><p>ab</p>');
  await expect(field(page).locator('img, script, a')).toHaveCount(0);
  expect(alerted).toBe(false);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await expect.poll(() => md(page)).toMatch(/^(<h2>Pauta<\/h2><ul><li><p>um<\/p><\/li><\/ul><p>ab<\/p>){2}$/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('## Pauta\n- um\nab');
});

test('FUN-EDT-05 Editar marcação alterna, sem perder o texto, e fica lembrado; mudança de outro computador entra', async ({ page }) => {
  await open(page, '<h2>T</h2>');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' novo');
  const btn = note(page).getByRole('button', { name: 'Editar marcação' });
  await press(page, btn);
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(note(page).locator('textarea')).toHaveValue('## T novo');
  await note(page).locator('textarea').fill('## T novo\n- a');
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(note(page).locator('textarea')).toHaveCount(1);
  await press(page, btn);
  await expect(field(page).locator('h2')).toHaveCount(1);
  await note(page).getByLabel('Título', { exact: true }).focus();
  await page.evaluate(() => { const s = window.__nww.store; s.updateNote('n1', { content: '<p>de fora</p>' }); s.emit({ type: 'external' }); });
  await expect(field(page)).toHaveText('de fora');
});

test('FUN-EDT-06 vale nas anotações de Pessoas, em Projetos e na entrevista', async ({ page }) => {
  await openApp(page);
  const ids = await page.evaluate(() => { const s = window.__nww.store; return { p: s.createPerson({ name: 'Ana' }).person.id, j: s.createProject({ title: 'Portal' }).project.id, c: s.createCandidate({ name: 'Bia' }).id }; });
  for (const [route, button] of [[`#/pessoas/${ids.p}`, '#nova-anotacao'], [`#/projetos/${ids.j}`, '#nova-anotacao']]) {
    await page.goto(`/${route}`);
    await press(page, page.locator(button));
    await expect(dialog(page).getByRole('textbox', { name: 'Texto' })).toBeFocused();
    await page.keyboard.type('- item **b**');
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page.locator('article.anotacao li strong')).toHaveText('b');
  }
  await press(page, page.locator('#alterar-projeto'));
  await dialog(page).getByRole('textbox', { name: 'Descrição' }).focus();
  await page.keyboard.type('## Objetivo');
  await press(page, dialog(page).getByRole('button', { name: 'Salvar' }));
  await expect(page.locator('.descricao').getByRole('heading', { name: 'Objetivo' })).toHaveCount(1);
  await page.goto(`/#/pessoas/candidatos?id=${ids.c}`);
  await page.getByRole('textbox', { name: 'Anotações da entrevista' }).focus();
  await page.keyboard.type('## Técnica');
  await page.keyboard.press('Escape');
  await expect(page.locator('h1')).toHaveText('Candidatos');
  expect(await page.evaluate(() => window.__nww.store.candidates[0].notes)).toBe('<h2>Técnica</h2>');
});

for (const mode of ['formatado', 'marcação']) {
  test(`FUN-LNK-01 linkar, abrir, voltar, citada em, excluída, remover (campo: ${mode})`, async ({ page }) => {
    if (mode === 'marcação') await page.addInitScript(() => { if (!localStorage.getItem('notas-workflow-web:prefs')) localStorage.setItem('notas-workflow-web:prefs', '{"contentFormatted":false}'); });
    seed({ notes: [{ id: 'n1', title: 'Ata', content: '<p>Ver a decisão hoje</p>' }, { id: 'n2', title: 'Reunião de kickoff', content: '<p>abc</p>', laneId: 'inprogress' }, { id: 'n3', title: 'Outra' }] });
    await openApp(page);
    await page.locator('a.cartao-titulo', { hasText: 'Ata' }).first().click();
    await expect(note(page).locator('#nota-links')).toBeHidden();
    await field(page).focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' ');
    await press(page, note(page).getByRole('button', { name: 'Linkar nota…' }));
    const q = dialog(page).getByLabel('Buscar nota');
    await expect(q).toBeFocused();
    await expect(dialog(page).locator('.lista-notas-busca li')).toHaveCount(2); // antes de digitar: as últimas alteradas, sem ela mesma
    await page.keyboard.type('reuniao');
    await waitAnnouncement(page, '1 nota encontrada');
    await page.keyboard.press('ArrowDown');
    await expect(dialog(page).getByRole('button', { name: /^Reunião de kickoff ?, Em andamento, nota solta$/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await waitAnnouncement(page, 'Link para Reunião de kickoff inserido');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(' ok');
    await flushSave(page);
    expect(readFileSync(path.join(DATA_DIR, 'notas', 'Ata.md'), 'utf8')).toContain('Ver a decisão hoje [Reunião de kickoff](nota:n2) ok');
    const links = note(page).locator('section', { has: page.locator('#nota-links') });
    await expect(links).toContainText('Em andamento');

    // Abre a segunda (salvando a primeira); fechar volta para a primeira, no mesmo link.
    await press(page, links.getByRole('link', { name: 'Reunião de kickoff' }));
    await expect(note(page).locator('#nota-titulo')).toHaveText('Reunião de kickoff');
    const back = note(page).locator('section', { has: page.locator('#nota-citada') });
    await expect(back.getByRole('link')).toHaveText(['Ata']);
    await page.keyboard.press('Escape');
    await expect(note(page).locator('#nota-titulo')).toHaveText('Ata');
    await expect(links.getByRole('link', { name: 'Reunião de kickoff' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(note(page)).toHaveCount(0);
    await expect(page.locator('a.cartao-titulo', { hasText: 'Ata' }).first()).toBeFocused();

    // Renomear não quebra; na Lixeira e restaurada; remover deixa o texto.
    await page.evaluate(() => { const s = window.__nww.store; s.updateNote('n2', { title: 'Kickoff 2027' }); });
    await page.evaluate(() => { location.hash = '#/nota/n1'; });
    await expect(links.getByRole('link', { name: 'Kickoff 2027' })).toHaveCount(1);
    await page.evaluate(() => window.__nww.store.deleteNote('n2'));
    await expect(links).toContainText('Kickoff 2027 (na Lixeira)');
    await page.evaluate(() => window.__nww.store.restoreFromTrash('n2'));
    await expect(links.getByRole('link', { name: 'Kickoff 2027' })).toHaveCount(1);
    await press(page, links.getByRole('button', { name: 'Remover link para Kickoff 2027' }));
    await waitAnnouncement(page, 'Link para Kickoff 2027 removido. O texto continua na nota');
    await expect(note(page).locator('#nota-links')).toBeHidden();
    await expect(note(page).getByRole('button', { name: 'Linkar nota…' })).toBeFocused();
    await flushSave(page);
    expect(readFileSync(path.join(DATA_DIR, 'notas', 'Ata.md'), 'utf8')).toContain('Ver a decisão hoje Reunião de kickoff ok');
  });
}

test('FUN-LNK-02 trecho selecionado vira o texto do link; link da Visualização; cancelar volta ao texto', async ({ page }) => {
  await open(page, '<p>decisão</p>', [{ id: 'n2', title: 'Kickoff' }]);
  await page.keyboard.press('Control+a');
  await press(page, note(page).getByRole('button', { name: 'Linkar nota…' }));
  await page.keyboard.press('Escape');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await press(page, note(page).getByRole('button', { name: 'Linkar nota…' }));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  expect(await md(page)).toBe('<p><a href="nota:n2">decisão</a></p>');
  await press(page, note(page).getByRole('button', { name: 'Editar marcação' }));
  await press(page, note(page).getByRole('button', { name: 'Visualizar' }));
  await press(page, note(page).locator('#nota-visualizacao').getByRole('link', { name: 'decisão' }));
  await expect(note(page).locator('#nota-titulo')).toHaveText('Kickoff');
});
