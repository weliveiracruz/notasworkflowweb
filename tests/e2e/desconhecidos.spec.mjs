// O que a versão aberta não conhece na pasta (FUN-DES-xx): campos, valores e seções continuam nos
// arquivos ao usar a tela; aviso de pasta mais nova; e pasta que abre só para leitura.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, writeFileSync, utimesSync, readdirSync, statSync } from 'node:fs';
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
