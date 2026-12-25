// O que a versão aberta não conhece na pasta (FUN-DES-xx): campos, valores e seções continuam nos
// arquivos ao usar a tela; aviso de pasta mais nova; e pasta que abre só para leitura.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, writeFileSync, utimesSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { seed, openApp, waitAnnouncement, flushSave, closeNote, DATA_DIR } from '../helpers.mjs';

const dlg = (page) => page.locator('dialog[open]');
const file = (p) => path.join(DATA_DIR, p);
const read = (p) => readFileSync(file(p), 'utf8');
let tick = 0;
function edit(p, fn) {
  const t = fn(read(p));
  expect(t).not.toBe(read(p));
  writeFileSync(file(p), t);
  tick += 5;
  const d = new Date(Date.now() + tick * 1000);
  utimesSync(file(p), d, d);
}
const all = () => Object.fromEntries(readdirSync(DATA_DIR, { recursive: true }).filter((p) => /\.(md|json)$/.test(p) && !/copia-de-seguranca/.test(p) && statSync(file(p)).isFile()).map((p) => [p, read(p)]));
const add = (...lines) => (t) => t.replace(/^verificacao: /m, `${lines.join('\n')}\nverificacao: `);
const control = (patch) => (t) => JSON.stringify({ ...JSON.parse(t), ...patch });

async function folder(page) {
  seed({ notes: [{ id: 'n1', title: 'Ata', content: '<p>texto</p>' }, { id: 'n2', title: 'Outra' }] });
  await openApp(page);
  await page.evaluate(() => {
    const s = window.__nww.store;
    s.createPerson({ name: 'Ana Souza', kind: 'mentor' });
    s.createProject({ title: 'Portal' });
    s.createCandidate({ name: 'Bia Lima' });
  });
  await flushSave(page);
  await page.goto('about:blank');
}

test('FUN-DES-01 editar pela tela mantém campos, valores e seções; o valor aparece ligado ao campo', async ({ page }) => {
  await folder(page);
  edit('notas/Ata.md', (t) => add('cliente: "Cartões"')(t).replace(/^status: .*$/m, 'status: Em revisão'));
  edit('pessoas/Ana Souza/_pessoa.md', (t) => `${add('aniversario: 10/03')(t).replace('tipo_pessoa: mentor', 'tipo_pessoa: fornecedor')}\n## Metas\n\n- certificação\n`);
  edit('projetos/Portal/_projeto.md', (t) => add('orcamento: 10')(t).replace(/^prioridade: .*$/m, 'prioridade: <b>urgente</b>'));
  edit('candidatos/Bia Lima.md', (t) => add('origem: indicação')(t).replace(/^etapa: .*$/m, 'etapa: teste-pratico'));
  await openApp(page);
  await expect(page.locator('.aviso-versao')).toHaveCount(0); // campo à mão não gera aviso

  await page.locator('a[data-note-id="n1"]').click();
  const status = page.locator('.janela-nota').getByLabel('Status', { exact: true });
  await expect(status).toHaveValue('todo');
  await expect(status).toHaveAccessibleDescription('Valor desta pasta não reconhecido: Em revisão');
  await page.locator('textarea.campo-conteudo').fill('texto mudado');
  await closeNote(page);

  await page.goto('/#/pessoas?tipo=todos');
  await page.getByRole('link', { name: 'Ana Souza' }).click();
  await expect(page.locator('.cadastro')).toContainText('Valor desta pasta não reconhecido: fornecedor');
  await page.getByRole('button', { name: /^Alterar/ }).first().click();
  await expect(dlg(page).getByLabel('Tipo de pessoa')).toHaveAccessibleDescription('Valor desta pasta não reconhecido: fornecedor');
  await dlg(page).getByLabel('Papel').fill('Tech Lead');
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(dlg(page)).toHaveCount(0);

  await page.goto('/#/projetos');
  await page.getByRole('link', { name: 'Portal' }).click();
  await expect(page.locator('.cadastro')).toContainText('Valor desta pasta não reconhecido: <b>urgente</b>'); // só texto
  await page.getByRole('button', { name: /^Alterar/ }).first().click();
  const prio = dlg(page).getByLabel('Prioridade');
  await expect(prio).toHaveAccessibleDescription('Valor desta pasta não reconhecido: <b>urgente</b>');
  await prio.selectOption({ label: 'Alta' });
  await expect(prio).toHaveAccessibleDescription('');
  await dlg(page).getByLabel('Esforço').selectOption({ label: 'Baixo' });
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(dlg(page)).toHaveCount(0);
  const violations = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations;
  expect(violations.map((v) => v.id)).toEqual([]);

  await page.goto('/#/pessoas/candidatos');
  await page.getByRole('link', { name: 'Bia Lima' }).click();
  await expect(page.locator('.cadastro')).toContainText('Valor desta pasta não reconhecido: teste-pratico');
  await flushSave(page);

  expect(read('notas/Ata.md')).toMatch(/^status: Em revisão$[\s\S]*^cliente: "Cartões"$[\s\S]*texto mudado/m);
  expect(read('pessoas/Ana Souza/_pessoa.md')).toMatch(/^papel: "Tech Lead"$[\s\S]*^tipo_pessoa: fornecedor$[\s\S]*^aniversario: 10\/03$[\s\S]*## Metas\n\n- certificação/m);
  expect(read('projetos/Portal/_projeto.md')).toMatch(/^prioridade: alta$[\s\S]*^esforco: baixo$[\s\S]*^orcamento: 10$/m);
  expect(read('candidatos/Bia Lima.md')).toMatch(/^etapa: teste-pratico$[\s\S]*^origem: indicação$/m);
});

test('FUN-DES-02 Lixeira, Desfazer e recarregar mantêm o campo; o cache do navegador também', async ({ page }) => {
  await folder(page);
  edit('notas/Ata.md', add('cliente: "Cartões"'));
  await openApp(page);
  await flushSave(page);
  const saved = all();
  expect(saved['notas/Ata.md']).toMatch(/verificacao_extras: \w+/);
  // Abre pelo cache do navegador, sem mudar nada.
  await page.evaluate(() => window.__nww.storage.flushCache());
  await openApp(page);
  await page.waitForSelector('body.conferido');
  await flushSave(page);
  expect(all()).toEqual(saved);
  await page.evaluate(() => window.__nww.store.deleteNote('n1'));
  await flushSave(page);
  expect(all()['notas/Ata.md']).toBeUndefined();
  await page.reload();
  await page.waitForSelector('body.conferido');
  await page.evaluate(() => window.__nww.store.restoreFromTrash('n1'));
  await flushSave(page);
  expect(read('notas/Ata.md')).toMatch(/^cliente: "Cartões"$/m);
});

test('FUN-DES-03 pasta de uma versão mais nova: aviso uma vez, sem tirar o foco, fecha pelo teclado e nada é regravado', async ({ page }) => {
  await folder(page);
  for (const a of ['notas', 'pessoas']) edit(`${a}/_controle.json`, control({ versao: 9, quadros: [1] }));
  writeFileSync(file('notas/_quadros.md'), '# Quadros\n');
  const before = all();
  await openApp(page);
  await waitAnnouncement(page, /^Esta pasta tem dados de uma versão mais nova/);
  await expect(page.locator('.aviso-versao')).toHaveCount(1);
  expect(await page.evaluate(() => Boolean(document.activeElement.closest('.aviso-versao')))).toBe(false);
  await expect(page.locator('a[data-note-id]')).toHaveCount(2);
  const violations = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations;
  expect(violations.map((v) => v.id)).toEqual([]);
  await flushSave(page);
  expect(all()).toEqual(before);
  await page.getByRole('button', { name: 'Fechar aviso' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.aviso-versao')).toHaveCount(0);
  await expect(page.locator('#conteudo h1')).toBeFocused();
  // Mudar uma nota grava só ela, e o número do formato continua o da versão mais nova.
  await page.evaluate(() => window.__nww.store.updateNote('n2', { content: '<p>novo</p>' }));
  await flushSave(page);
  const now = all();
  expect(Object.keys(now).filter((k) => now[k] !== before[k])).toEqual(['notas/Outra.md']);
  await expect(page.locator('.aviso-versao')).toHaveCount(0);
});

test('FUN-DES-04 formato que esta versão não sabe gravar: só leitura, com aviso, e nenhum arquivo muda', async ({ page }) => {
  await folder(page);
  edit('notas/_controle.json', control({ versao: 9, versao_minima: 9 }));
  const before = all();
  await openApp(page);
  await waitAnnouncement(page, /abriu só para leitura/);
  await expect(page.locator('.aviso-versao')).toContainText('só para leitura');
  await expect(page.locator('#estado-salvamento')).toContainText('Só para leitura');
  await page.locator('a[data-note-id="n1"]').click();
  await page.locator('textarea.campo-conteudo').fill('não pode');
  await closeNote(page);
  await page.evaluate(() => { try { window.__nww.store.createNote({ title: 'x' }); } catch { /* avisado */ } });
  await flushSave(page);
  await page.waitForTimeout(600);
  expect(all()).toEqual(before);
  // Fechar e abrir: nada ficou guardado no navegador para gravar depois.
  await openApp(page);
  await expect(page.locator('a[data-note-id="n1"]')).toBeVisible();
  expect(await page.evaluate(() => window.__nww.store.getNote('n1').content)).toBe('<p>texto</p>');
  expect(all()).toEqual(before);
});

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const axe = async (page, label) => expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => `${label}: ${v.id} ${v.nodes[0].target}`)).toEqual([]);

test('FUN-DES-05 no campo formatado, digitar e criar título não perde o campo', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('notas-workflow-web:prefs', '{"contentFormatted":true}'));
  await folder(page);
  edit('notas/Ata.md', add('cliente: "Cartões"', 'marcos:', '  - kickoff'));
  await openApp(page);
  await page.locator('a[data-note-id="n1"]').click();
  const box = page.locator('.janela-nota [contenteditable="true"]');
  await box.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' mais');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## Seção');
  await closeNote(page);
  await flushSave(page);
  expect(read('notas/Ata.md')).toMatch(/\ncliente: "Cartões"\nmarcos:\n  - kickoff\nverificacao: [\s\S]*texto mais\n+## Seção/);
});

test('FUN-DES-06 status pela tela: escolher outro troca o valor; voltar ao padrão também é uma escolha', async ({ page }) => {
  await folder(page);
  edit('notas/Ata.md', (t) => t.replace(/^status: .*$/m, 'status: Em revisão'));
  await openApp(page);
  await page.locator('a[data-note-id="n1"]').click();
  const nota = page.locator('.janela-nota');
  const hint = nota.locator('.valor-desconhecido');
  await expect(hint).toBeVisible();
  await nota.getByLabel('Status', { exact: true }).selectOption('inprogress');
  await expect(hint).toBeHidden();
  await nota.getByLabel('Status', { exact: true }).selectOption('todo');
  await closeNote(page);
  await flushSave(page);
  expect(read('notas/Ata.md')).toMatch(/^status: Backlog$/m);
  await page.locator('a[data-note-id="n1"]').click();
  await expect(hint).toHaveCount(0);
});

test('FUN-DES-07 a pasta muda com a ferramenta aberta: o campo novo é percebido e mantido', async ({ page }) => {
  await folder(page);
  await openApp(page);
  edit('notas/Ata.md', (t) => add('cliente: Seguros')(t).replace('texto', 'texto de fora'));
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await waitAnnouncement(page, 'Notas atualizadas pelos arquivos da pasta');
  await page.locator('a[data-note-id="n1"]').click();
  await expect(page.locator('textarea.campo-conteudo')).toHaveValue('texto de fora');
  await page.locator('.janela-nota').getByLabel('Título', { exact: true }).fill('Ata nova');
  await closeNote(page);
  await flushSave(page);
  expect(read('notas/Ata nova.md')).toMatch(/^cliente: Seguros$/m);
});

test('FUN-DES-08 excluir e restaurar pela tela da Lixeira', async ({ page }) => {
  await folder(page);
  edit('notas/Ata.md', add('cliente: "Cartões"'));
  await openApp(page);
  await page.locator('a[data-note-id="n1"]').click();
  await page.locator('.janela-nota').getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: 'Excluir esta nota…' }).click();
  await page.locator('dialog[open]:not(.janela-nota)').getByRole('button', { name: /^(Sim|Excluir)/ }).click();
  await waitAnnouncement(page, /^Nota excluída/);
  await flushSave(page);
  await page.goto('/#/lixeira');
  await page.getByRole('button', { name: /^Restaurar/ }).first().click();
  await flushSave(page);
  expect(read('notas/Ata.md')).toMatch(/^cliente: "Cartões"$/m);
});

test('FUN-DES-09 arquivos e pastas com sublinhado não aparecem e não são tocados', async ({ page }) => {
  await folder(page);
  writeFileSync(file('notas/_quadros.md'), '# Quadros\n');
  mkdirSync(file('notas/_arquivo'), { recursive: true });
  writeFileSync(file('notas/_arquivo/Antiga.md'), 'antiga');
  writeFileSync(file('candidatos/_funil.md'), '# Funil\n');
  await openApp(page);
  await page.goto('/#/notas');
  await expect(page.locator('main')).toContainText('Ata');
  await expect(page.locator('main')).not.toContainText(/quadros|arquivo|Antiga\b/);
  await page.goto('/#/pessoas/candidatos');
  await expect(page.locator('main table tbody tr')).toHaveCount(1);
  await page.evaluate(() => window.__nww.store.updateNote('n1', { content: '<p>x</p>' }));
  await flushSave(page);
  expect(read('notas/_quadros.md')).toBe('# Quadros\n');
  expect(read('notas/_arquivo/Antiga.md')).toBe('antiga');
  expect(read('candidatos/_funil.md')).toBe('# Funil\n');
});

test('FUN-DES-10 usar só este navegador: dados de uma versão mais nova voltam ao recarregar', async ({ page }) => {
  const local = async () => {
    await page.goto(`file://${path.resolve('dist/index.html')}`);
    await page.getByRole('button', { name: 'Usar só este navegador' }).click();
    await page.waitForSelector('body.pronto');
  };
  await local();
  // O arquivo exportado por uma versão mais nova, importado aqui.
  const at = '2026-12-20T10:00:00.000Z';
  const json = { format: 'notas-workflow', version: 7, notes: [{ id: 'x1', title: 'Do futuro', content: '<p>a</p>', laneId: 'review', cliente: 'Cartões', createdAt: at, updatedAt: at }], quadros: [{ id: 'q' }] };
  await page.evaluate(async (t) => { await window.__nww.importDataFile(new File([t], 'dados.json')); }, JSON.stringify(json));
  await page.evaluate(async () => { window.__nww.store.updateNote('x1', { title: 'Mudada aqui' }); await window.__nww.persistence.save({ force: true }); });
  await local();
  const n = await page.evaluate(() => window.__nww.store.getNote('x1'));
  expect(n.title).toBe('Mudada aqui');
  expect(n.extras.json).toEqual({ cliente: 'Cartões', laneId: 'review' });
});

test('SEG-DES campo e valor com HTML e script nunca são executados nem viram elementos', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', (d) => { dialogs += 1; d.dismiss(); });
  await folder(page);
  const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>';
  edit('notas/Ata.md', (t) => add(`"><script>: ${evil}`, `cliente: ${evil}`)(t).replace(/^status: .*$/m, `status: ${evil}`));
  edit('projetos/Portal/_projeto.md', (t) => t.replace(/^impacto: .*$/m, `impacto: ${evil}`));
  await openApp(page);
  await page.locator('a[data-note-id="n1"]').click();
  await expect(page.locator('.janela-nota .valor-desconhecido')).toContainText(evil);
  await closeNote(page);
  await page.goto('/#/projetos');
  await page.getByRole('link', { name: 'Portal' }).click();
  await expect(page.locator('.cadastro .valor-desconhecido')).toContainText(evil);
  expect(await page.locator('.valor-desconhecido img, .valor-desconhecido script').count()).toBe(0);
  expect(dialogs).toBe(0);
});

test('ACE-DES aviso e texto do valor: temas claro e escuro, 320 px, alvo, ordem do Tab e só leitura', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // sem a transição de cores ao trocar o tema
  await folder(page);
  edit('notas/_controle.json', control({ versao: 9 }));
  edit('notas/Ata.md', (t) => t.replace(/^status: .*$/m, `status: ${'valor-muito-longo-'.repeat(12)}`));
  await openApp(page);
  const close = page.getByRole('button', { name: 'Fechar aviso' });
  for (const tema of ['claro', 'escuro']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-tema', t), tema);
    await axe(page, `aviso, ${tema}`);
  }
  await page.setViewportSize({ width: 320, height: 700 });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await wide()).toBeLessThanOrEqual(0);
  const box = await close.boundingBox();
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
  // Chega ao botão com Tab, antes do conteúdo da tela.
  let found = false;
  for (let i = 0; i < 30 && !found; i += 1) { await page.keyboard.press('Tab'); found = await close.evaluate((el) => el === document.activeElement); }
  expect(found).toBe(true);
  await page.keyboard.press('Space');
  await expect(page.locator('.aviso-versao')).toHaveCount(0);
  await page.locator('a[data-note-id="n1"]').click();
  await expect(page.locator('.janela-nota .valor-desconhecido')).toBeVisible();
  expect(await page.locator('dialog.janela-nota').evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
  await axe(page, 'nota');
  await closeNote(page);
  // Só leitura: cada tentativa de mudar avisa por voz.
  edit('notas/_controle.json', control({ versao_minima: 9 }));
  await openApp(page);
  await axe(page, 'só leitura');
  const spoken = () => page.evaluate(() => window.__nwwAnnouncements().filter((a) => /abriu só para leitura/.test(a.text)).length);
  const before = await spoken();
  await page.locator('a[data-note-id="n1"]').click();
  await page.locator('.janela-nota').getByLabel('Status', { exact: true }).selectOption('done');
  await expect.poll(spoken).toBeGreaterThan(before);
  expect(await page.evaluate(() => window.__nww.store.getNote('n1').laneId)).toBe('todo');
});
