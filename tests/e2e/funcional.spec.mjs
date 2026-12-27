// Testes funcionais de ponta a ponta (FUN-xx). Só teclado, servidor local (modo B).
import { test, expect } from '@playwright/test';
import {
  resetData, seed, readData, openApp, NEW_NOTE, createNote, announcements, lastAnnouncement, waitAnnouncement,
  activeInfo, flushSave, DATA_FILE, expectFocusText, closeNote, hasData, VAULT_DIR, readNoteFile, writeNoteFile,
} from '../helpers.mjs';
import { statSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

test.beforeEach(() => resetData());

test('FUN-01 primeiro uso cria a pasta notas e mostra a Home vazia', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('h1')).toHaveText('Home');
  await expect(page).toHaveTitle('Home — Notas Workflow');
  await expect.poll(() => hasData()).toBe(true);
  expect(existsSync(DATA_FILE)).toBe(false);
  await expect(page.locator('#coluna-todo')).toContainText('0 notas');
  await expect(page.locator('#resumo-status')).toHaveText('Backlog 0, Em andamento 0, Bloqueado 0, Concluído nos últimos 15 dias 0');
});

test('FUN-SC-01 atalho de nova nota em cada tela e dentro de campos', async ({ page }) => {
  await openApp(page);
  for (const route of ['#/', '#/notas', '#/lixeira', '#/configuracoes']) {
    await page.goto(`/${route}`);
    await page.waitForSelector('body.pronto');
    await page.keyboard.press(NEW_NOTE);
    await expect(page.locator('dialog[open] h2')).toHaveText('Nova nota');
    expect((await activeInfo(page)).tag).toBe('INPUT');
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  }
  // Dentro do campo de busca do topo
  await page.locator('#campo-busca').focus();
  await page.keyboard.press(NEW_NOTE);
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#campo-busca')).toBeFocused();
});

test('FUN-SC-02 nova nota no meio da digitação: grava antes e Esc volta ao cursor exato', async ({ page }) => {
  await openApp(page);
  await createNote(page, 'Primeira');
  await page.keyboard.type('abc def');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  const before = await activeInfo(page);
  await page.keyboard.press(NEW_NOTE);
  await expect(page.locator('dialog[open]:not(.janela-nota)')).toBeVisible();
  // A primeira gravação pode chegar antes da nota: lê de novo até ela aparecer.
  await expect.poll(() => { const d = readData(); return (d && d.notes[0] && d.notes[0].content) || ''; }).toContain('abc def');
  await page.keyboard.press('Escape');
  const after = await activeInfo(page);
  expect(after.className).toContain('campo-conteudo');
  expect(after.start).toBe(before.start);
  expect(after.end).toBe(before.end);
});

test('FUN-SC-03 com uma confirmação aberta o atalho não abre outra janela', async ({ page }) => {
  seed({ notes: [{ title: 'Apagar' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo').first().focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('dialog[open] h2')).toHaveText('Excluir nota');
  await page.keyboard.press(NEW_NOTE);
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await waitAnnouncement(page, 'Responda a pergunta aberta antes de criar uma nota');
  await expect(page.locator('dialog[open] button', { hasText: 'Não' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('a.cartao-titulo')).toHaveCount(1);
});

test('FUN-02 criar nota com status, caderno novo e pasta nova sem perder o título (3.3.7)', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press(NEW_NOTE);
  await page.keyboard.type('Relatório mensal');
  await page.getByRole('button', { name: 'Nova pasta…' }).click();
  await page.keyboard.type('Projetos');
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Novo caderno…' }).click();
  await expect(page.locator('dialog[open] h2').last()).toHaveText('Novo caderno');
  await page.keyboard.type('Site');
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(page.locator('dialog[open] input[type="text"]').first()).toHaveValue('Relatório mensal');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toContainText('Caderno Site');
  await page.locator('dialog[open] select').selectOption({ label: 'Em andamento' });
  await page.locator('dialog[open] button[type="submit"]').click();
  await expect(page.locator('textarea.campo-conteudo')).toBeFocused();
  await flushSave(page);
  const d = readData();
  const n = d.notes.find((x) => x.title === 'Relatório mensal');
  expect(n.laneId).toBe('inprogress');
  expect(d.notebooks[0].folderId).toBe(d.folders[0].id);
  expect(n.notebookId).toBe(d.notebooks[0].id);
});

test('FUN-02b título vazio mostra erro ligado ao campo', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press(NEW_NOTE);
  await page.keyboard.press('Enter');
  const input = page.locator('dialog[open] input[type="text"]').first();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toBeFocused();
  const errId = await input.getAttribute('aria-describedby');
  await expect(page.locator(`#${errId}`)).toContainText('Digite um título');
});

test('FUN-AS-01 digitar sem parar por 30 s: grava a cada 5 s sem mexer no foco nem no cursor', async ({ page }) => {
  test.setTimeout(80000);
  await openApp(page);
  await createNote(page, 'Digitação contínua');
  await flushSave(page);
  const textarea = page.locator('textarea.campo-conteudo');
  const annBefore = (await announcements(page)).length;
  const saves = new Set();
  const t0 = Date.now();
  let i = 0;
  const watch = setInterval(() => {
    try { saves.add(statSync(`${VAULT_DIR}/Digitação contínua.md`).mtimeMs); } catch { /* gravando */ }
  }, 100);
  while (Date.now() - t0 < 30000) {
    await page.keyboard.type(`palavra${i} `, { delay: 15 });
    i += 1;
    const info = await activeInfo(page);
    expect(info.className).toContain('campo-conteudo');
    const len = await textarea.evaluate((el) => el.value.length);
    expect(info.start).toBe(len);
    expect(info.end).toBe(len);
  }
  clearInterval(watch);
  const writes = saves.size - 1;
  expect(writes).toBeGreaterThanOrEqual(5);
  expect(writes).toBeLessThanOrEqual(7);
  const ann = (await announcements(page)).slice(annBefore);
  expect(ann).toEqual([]);
  await expect(page.locator('#situacao-salvamento')).toContainText(/Salva em|Alterações não salvas/);
});

test('FUN-AS-02 fechar a aba 1 s depois de digitar não perde o texto', async ({ context }) => {
  const page = await context.newPage();
  await openApp(page);
  await createNote(page, 'Fechar rápido');
  await page.keyboard.type('texto importante');
  await page.waitForTimeout(1000);
  await page.close({ runBeforeUnload: true });
  const page2 = await context.newPage();
  await openApp(page2);
  await expect.poll(async () => {
    const d = readData();
    return d && d.notes.some((n) => n.content.includes('texto importante'));
  }, { timeout: 8000 }).toBe(true);
});

test('FUN-AS-03 falha de gravação: avisa uma vez, tenta de novo e não perde nada', async ({ page }) => {
  test.setTimeout(60000);
  await openApp(page);
  await createNote(page, 'Falha');
  await flushSave(page);
  let fail = true;
  await page.route('**/api/vault/gravar', (route) => {
    if (fail) return route.fulfill({ status: 500, body: 'erro' });
    return route.continue();
  });
  await page.keyboard.type('durante a falha');
  await expect(page.locator('#situacao-salvamento')).toContainText('Não salva', { timeout: 12000 });
  await expect(page.locator('textarea.campo-conteudo')).toBeFocused();
  const alerts = (await announcements(page)).filter((t) => t.startsWith('Não foi possível salvar'));
  expect(alerts.length).toBe(1);
  fail = false;
  await waitAnnouncement(page, 'As notas voltaram a ser salvas.');
  expect(readData().notes[0].content).toContain('durante a falha');
});

test('FUN-DT-01 data da última atualização na tela da nota; mudar a ordem não muda a data', async ({ page }) => {
  seed({ notes: [{ title: 'Antiga', daysAgo: 3 }, { title: 'Outra', daysAgo: 3 }] });
  await openApp(page);
  const before = readData().notes.find((n) => n.title === 'Outra').updatedAt;
  // Ordem não muda a data
  await page.locator('a.cartao-titulo', { hasText: 'Outra' }).focus();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Posição 1 de 2');
  await flushSave(page);
  expect(readData().notes.find((n) => n.title === 'Outra').updatedAt).toBe(before);
  await page.locator('a.cartao-titulo', { hasText: 'Antiga' }).click();
  await expect(page.locator('#nota-atualizada')).toHaveText(/Atualizada em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}/);
  await page.locator('textarea.campo-conteudo').fill('novo texto');
  await expect(page.locator('#nota-atualizada')).toHaveText(/Atualizada hoje às \d{2}:\d{2}/);
});

test('FUN-SP-01 verificação ortográfica em todos os campos de texto livre e desligável', async ({ page }) => {
  seed({ notes: [{ title: 'Ortografia' }] });
  await openApp(page);
  await expect(page.locator('#campo-busca')).toHaveAttribute('spellcheck', 'true');
  await page.locator('a.cartao-titulo').first().click();
  for (const sel of ['input.campo-titulo', 'textarea.campo-conteudo']) {
    await expect(page.locator(sel)).toHaveAttribute('spellcheck', 'true');
    await expect(page.locator(sel)).toHaveAttribute('lang', 'pt-BR');
  }
  await page.goto('/#/configuracoes');
  await page.getByLabel('Verificar a ortografia nos campos de texto').uncheck();
  await page.goto('/#/notas');
  await expect(page.locator('#campo-busca')).toHaveAttribute('spellcheck', 'false');
  await page.goto('/#/configuracoes');
  await page.getByLabel('Verificar a ortografia nos campos de texto').check();
  await page.getByLabel('Idioma da verificação').selectOption('en-US');
  await page.locator('a.cartao-titulo').count();
  await page.goto('/#/');
  await page.locator('a.cartao-titulo').first().click();
  await expect(page.locator('textarea.campo-conteudo')).toHaveAttribute('lang', 'en-US');
});

test('FUN-HM-01 Concluído mostra só os últimos 15 dias', async ({ page }) => {
  seed({ notes: [
    { title: 'Há 14 dias', laneId: 'done', daysAgo: 14 },
    { title: 'Há 15 dias', laneId: 'done', daysAgo: 14.9 },
    { title: 'Há 16 dias', laneId: 'done', daysAgo: 16 },
    { title: 'Backlog 1' }, { title: 'Em andamento 1', laneId: 'inprogress' }, { title: 'Bloqueado 1', laneId: 'blocked' },
  ] });
  await openApp(page);
  const done = page.locator('section.coluna-done');
  await expect(done.locator('a.cartao-titulo')).toHaveText(['Há 14 dias', 'Há 15 dias']);
  await expect(done.getByRole('link', { name: 'Ver todas as concluídas (3)' })).toBeVisible();
  await expect(page.locator('#resumo-status')).toHaveText('Backlog 1, Em andamento 1, Bloqueado 1, Concluído nos últimos 15 dias 2');
  await page.keyboard.press('Alt+Shift+KeyR');
  await waitAnnouncement(page, 'Backlog 1, Em andamento 1, Bloqueado 1, Concluído nos últimos 15 dias 2');
});

test('FUN-07 mudar status com Alt+Shift+Setas: foco acompanha, pontas avisam, desfazer', async ({ page }) => {
  seed({ notes: [{ title: 'Tarefa A' }, { title: 'Tarefa B' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo', { hasText: 'Tarefa A' }).focus();
  await page.keyboard.press('Alt+Shift+ArrowLeft');
  await waitAnnouncement(page, 'Já está no primeiro status');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await waitAnnouncement(page, 'Status atualizado para Em andamento');
  await expectFocusText(page, 'Tarefa A');
  await expect(page.locator('section.coluna-inprogress a.cartao-titulo')).toHaveText(['Tarefa A']);
  await expect(page.locator('#coluna-inprogress')).toContainText('1 nota');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await waitAnnouncement(page, 'Status atualizado para Concluído');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await waitAnnouncement(page, 'Já está no último status');
  await expectFocusText(page, 'Tarefa A');
  await page.keyboard.press('Control+KeyZ');
  await waitAnnouncement(page, 'Status voltou para Bloqueado');
  await flushSave(page);
  const n = readData().notes.find((x) => x.title === 'Tarefa A');
  expect(n.laneId).toBe('blocked');
  expect(n.completedAt).toBe(null);
});

test('FUN-RF09 ordem na coluna com Ctrl+Shift+Setas', async ({ page }) => {
  seed({ notes: [{ title: 'Um' }, { title: 'Dois' }, { title: 'Três' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo', { hasText: 'Três' }).focus();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Posição 2 de 3');
  await expect(page.locator('section.coluna-todo a.cartao-titulo')).toHaveText(['Um', 'Três', 'Dois']);
  await expectFocusText(page, 'Três');
  await page.keyboard.press('Control+Shift+ArrowUp');
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Já está no topo da coluna');
  await flushSave(page);
  expect(readData().notes.map((n) => n.title)).toEqual(['Três', 'Um', 'Dois']);
});

test('FUN-09 excluir com Delete: confirmação com Não padrão, foco na vizinha, Lixeira e desfazer', async ({ page }) => {
  seed({ notes: [{ title: 'Primeira' }, { title: 'Segunda' }, { title: 'Terceira' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo', { hasText: 'Segunda' }).focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('dialog[open]')).toContainText('Excluir a nota Segunda?');
  await expect(page.getByRole('button', { name: 'Não' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('a.cartao-titulo')).toHaveCount(3);
  await page.keyboard.press('Delete');
  await page.locator('dialog[open]').getByRole('button', { name: 'Excluir', exact: true }).click();
  await waitAnnouncement(page, 'Nota excluída: Segunda');
  await expect(page.locator('a.cartao-titulo')).toHaveCount(2);
  await expectFocusText(page, 'Terceira');
  await expect(page.locator('.aviso-desfazer')).toContainText('Nota excluída: Segunda');
  await expectFocusText(page, 'Terceira');
  await page.goto('/#/lixeira');
  await expect(page.locator('.item-lixeira')).toContainText('Nota: Segunda');
  await page.getByRole('button', { name: 'Restaurar nota Segunda' }).click();
  await waitAnnouncement(page, /Nota restaurado|Nota restaurada|restaurado: Segunda/);
  await page.goto('/#/');
  await expect(page.locator('a.cartao-titulo')).toHaveCount(3);
});

test('FUN-08 trabalhar a pilha: mudar status na nota e voltar leva à próxima da coluna', async ({ page }) => {
  seed({ notes: [{ title: 'P1' }, { title: 'P2' }, { title: 'P3' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo', { hasText: 'P1' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open] #nota-titulo')).toHaveText('P1');
  await page.getByLabel('Status').selectOption({ label: 'Concluído' });
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.janela-nota')).toHaveCount(0);
  await expect(page.locator('h1')).toHaveText('Home');
  await expectFocusText(page, 'P2');
  // Só editou: o foco volta para a própria nota
  await page.keyboard.press('Enter');
  await page.locator('textarea.campo-conteudo').fill('só editei');
  await closeNote(page);
  await expectFocusText(page, 'P2');
});

test('FUN-05 formatação pela barra e por Ctrl+B, com aria-pressed e anúncio', async ({ page }) => {
  await openApp(page);
  await createNote(page, 'Formatada');
  await page.keyboard.type('palavra');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Control+KeyB');
  await waitAnnouncement(page, 'Negrito');
  await expect(page.locator('textarea.campo-conteudo')).toHaveValue('**palavra**');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('button', { name: 'Negrito' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Lista numerada' }).click();
  await expect(page.locator('textarea.campo-conteudo')).toHaveValue('1. **palavra**');
  await expect(page.locator('textarea.campo-conteudo')).toBeFocused();
  // setas na barra
  await page.getByRole('button', { name: 'Negrito' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Itálico' })).toBeFocused();
  await page.getByRole('button', { name: 'Visualizar' }).click();
  await expect(page.locator('#nota-visualizacao ol li strong')).toHaveText('palavra');
  await flushSave(page);
  expect(readData().notes[0].content).toBe('<ol><li><p><strong>palavra</strong></p></li></ol>');
});

test('FUN-11 mover para caderno pelo menu Ações e anunciar o lugar', async ({ page }) => {
  seed({ folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }], notes: [{ title: 'Mover' }] });
  await openApp(page);
  await page.getByRole('button', { name: 'Ações da nota Mover' }).click();
  await page.getByRole('menuitem', { name: 'Mover para caderno ou pasta…' }).click();
  await expect(page.locator('dialog[open] h2')).toHaveText('Mover Mover para');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Agora em: Caderno Site (pasta Projetos)');
  await expect(page.locator('.cartao-local')).toHaveText('Caderno Site (pasta Projetos)');
});

test('FUN-10 filtro Mostrar e ordem de pastas com Ctrl+Shift+Setas', async ({ page }) => {
  seed({
    folders: [{ id: 'f1', name: 'Alfa' }, { id: 'f2', name: 'Beta' }],
    notebooks: [{ id: 'nb1', name: 'Caderno A', folderId: 'f1' }],
    notes: [{ title: 'Na pasta', folderId: 'f1' }, { title: 'No caderno', notebookId: 'nb1' }, { title: 'Solta' }],
  });
  await openApp(page);
  await page.getByRole('button', { name: 'Mostrar…' }).click();
  await expect(page.locator('[role="tree"]')).toBeVisible();
  await page.keyboard.press('End');
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Posição 1 de 2');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Aqui só pastas e cadernos mudam de ordem');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toContainText('Pasta: Alfa');
  await page.keyboard.press('Enter');
  await expect(page.locator('#filtro-atual')).toHaveText('Mostrando: Pasta: Alfa');
  await expect(page.locator('a.cartao-titulo')).toHaveText(['Na pasta', 'No caderno']);
  await flushSave(page);
  expect(readData().folders.map((f) => f.name)).toEqual(['Beta', 'Alfa']);
});

test('FUN-14 Pastas e cadernos em Notas: renomear com F2, mostrar nas raias, excluir pasta em cascata com contagem e restaurar', async ({ page }) => {
  seed({ folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }], notes: [{ title: 'A', notebookId: 'nb1' }, { title: 'B', folderId: 'f1' }, { title: 'Fora' }] });
  await openApp(page, '/#/notas');
  const tree = page.getByRole('tree');
  await tree.locator('[role="treeitem"][data-id="f:f1"]').focus();
  await page.keyboard.press('F2');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Projetos 2026');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Renomeado para Projetos 2026');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toContainText('Pasta Projetos 2026');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  // Na árvore, só o caderno; Enter na pasta mostra as notas dela nas raias de status.
  await expect(page.locator('[role="treeitem"][aria-level="2"]')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Mostrando: Pasta: Projetos 2026, 2 notas');
  await expect(page.locator('#notas-rotulo')).toHaveText('Mostrando: Pasta: Projetos 2026 (2 notas)');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toBeFocused();
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toContainText('mostrando');
  await page.keyboard.press('Delete');
  await expect(page.locator('dialog[open]')).toContainText('1 caderno e 2 notas');
  await page.locator('dialog[open]').getByRole('button', { name: 'Excluir', exact: true }).click();
  await waitAnnouncement(page, 'Pasta Projetos 2026 excluída');
  await flushSave(page);
  let d = readData();
  expect(d.notes.map((n) => n.title)).toEqual(['Fora']);
  expect(d.deleted.length).toBe(4);
  await page.keyboard.press('Control+KeyZ');
  await waitAnnouncement(page, 'Pasta restaurada: Projetos 2026');
  await flushSave(page);
  d = readData();
  expect(d.notes.length).toBe(3);
  expect(d.notebooks[0].folderId).toBe('f1');
});

test('FUN-15 busca enquanto digita, sem tirar o foco do campo, com seta para baixo e Esc', async ({ page }) => {
  seed({ notes: [
    { title: 'Relatório mensal', content: '<p>números do mês</p>' },
    { title: 'Reunião', content: '<p>discutir o relatório e a ação</p>', laneId: 'done' },
    { title: 'Nada a ver', content: '<p>outra coisa</p>' },
  ] });
  await openApp(page);
  await page.keyboard.press('Control+Shift+KeyB');
  await expect(page.locator('#campo-busca')).toBeFocused();
  await page.keyboard.type('relat acao', { delay: 30 });
  await expect(page.locator('#resultados-titulo')).toHaveText('Resultados: 2 notas');
  await expect(page.locator('#campo-busca')).toBeFocused();
  await expect(page.locator('.resultado a.cartao-titulo').first()).toHaveText('Reunião');
  const tabela = page.getByRole('table', { name: 'Resultados: 2 notas' });
  await expect(tabela.getByRole('columnheader')).toHaveText(['Título', 'Prioridade', 'Tarefas', 'Vencimento', 'Status', 'Local', 'Alterada em', 'Ações']);
  await expect(tabela.locator('tbody tr').first().getByRole('cell').nth(3)).toHaveText('Concluído');
  await waitAnnouncement(page, '2 notas encontradas');
  const n = (await announcements(page)).filter((t) => /encontrad/.test(t)).length;
  expect(n).toBe(1);
  await page.keyboard.press('ArrowDown');
  await expectFocusText(page, 'Reunião');
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open] #nota-titulo')).toHaveText('Reunião');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.janela-nota')).toHaveCount(0);
  await expect(page.locator('h1')).toHaveText('Resultados: 2 notas');
  await expectFocusText(page, 'Reunião');
  await page.locator('#campo-busca').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#campo-busca')).toHaveValue('');
  await page.locator('#campo-busca').fill('"discutir o"');
  await expect(page.locator('#resultados-titulo')).toHaveText('Resultados: 1 nota');
  await page.getByLabel('Status').selectOption({ label: 'Backlog' });
  await expect(page.locator('#resultados-titulo')).toHaveText('Resultados: 0 notas');
  await waitAnnouncement(page, 'Nenhuma nota encontrada');
});

test('FUN-17 exportar e importar dados (.json), aceitando arquivo do NotasWorkflowNVDA', async ({ page }) => {
  seed({ notes: [{ id: 'a', title: 'Minha nota' }] });
  await openApp(page, '/#/configuracoes');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar dados' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^notas-workflow-\d{4}-\d{2}-\d{2}\.json$/);
  const nvda = { format: 'notas-workflow', version: 1, folders: [], notebooks: [{ id: 'nb', name: 'Do NVDA', folderId: null, color: '#007AFF', createdAt: '2026-01-01T00:00:00.000Z' }], notes: [{ id: 'z1', title: 'Do complemento', content: '<p>oi</p>', tags: ['x'], laneId: 'blocked', notebookId: 'nb', folderId: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] };
  await page.locator('#arquivo-importar-dados').setInputFiles({ name: 'NotasWorkflowNVDA-data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(nvda)) });
  await waitAnnouncement(page, /Importado: 1 notas, 1 cadernos e 0 pastas/);
  const d = readData();
  expect(d.notes.map((n) => n.title).sort()).toEqual(['Do complemento', 'Minha nota']);
  expect(d.notes.find((n) => n.id === 'z1').tags).toEqual(['x']);
  await page.locator('#arquivo-importar-dados').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"foo":1}') });
  await waitAnnouncement(page, 'Este arquivo não tem notas do Notas Workflow.');
});

test('FUN-19 exportar como documento: Word de um caderno e Markdown de uma nota', async ({ page }) => {
  seed({ notebooks: [{ id: 'nb1', name: 'Trabalho' }], notes: [{ title: 'Ata', notebookId: 'nb1', content: '<h2>Pauta</h2><ul><li><p>um</p></li></ul>' }] });
  await openApp(page, '/#/configuracoes');
  await page.getByRole('button', { name: 'Exportar como documento…' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('dialog[open] button[type="submit"]').click()]);
  expect(dl.suggestedFilename()).toBe('Trabalho.docx');
  await waitAnnouncement(page, 'Exportado: 1 nota, em Trabalho.docx');
  await page.goto('/#/');
  await page.locator('a.cartao-titulo').click();
  await page.getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: 'Exportar esta nota…' }).click();
  await page.getByLabel('Formato').selectOption('md');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('dialog[open] button[type="submit"]').click()]);
  expect(dl2.suggestedFilename()).toBe('Ata.md');
  const fs = await import('node:fs');
  const md = fs.readFileSync(await dl2.path(), 'utf8');
  expect(md).toContain('# Ata');
  expect(md).toContain('## Pauta');
  expect(md).toContain('- um');
});

test('FUN-20 nota a partir de documento (.docx gerado) e inserir documento (.eml)', async ({ page }) => {
  await openApp(page, '/#/notas');
  const docx = await page.evaluate(async () => {
    // usa o próprio exportador para gerar um .docx de teste
    return null;
  });
  expect(docx).toBe(null);
  const { NotesStore } = await import('../../src/core/store.js');
  const { toDocx, collect } = await import('../../src/core/exporter.js');
  const { textToHtml } = await import('../../src/core/markup.js');
  const s = new NotesStore();
  const n = s.createNote({ title: 'Documento de teste', content: textToHtml('## Seção\n- item **forte**\n1. primeiro\nparágrafo final') });
  const bytes = Buffer.from(toDocx(s, collect(s, { kind: 'note', id: n.id })));
  await page.getByRole('button', { name: 'Criar…' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Nota a partir de documento…' }).click();
  await (await chooser).setFiles({ name: 'Relatorio.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: bytes });
  await expect(page.locator('dialog[open] input[type="text"]').first()).toHaveValue('Relatorio');
  await page.locator('dialog[open] button[type="submit"]').click();
  await expect(page.locator('textarea.campo-conteudo')).toBeFocused();
  await expect(page.locator('textarea.campo-conteudo')).toHaveValue(/Documento de teste/);
  const value = await page.locator('textarea.campo-conteudo').inputValue();
  expect(value).toContain('# Documento de teste');
  expect(value).toContain('- item **forte**');
  expect(value).toContain('1. primeiro');
  const eml = ['From: Ana <ana@exemplo.com>', 'To: Wellington', 'Subject: =?UTF-8?B?UmV1bmnDo28=?=', 'Date: Fri, 4 Dec 2026 10:00:00 -0300', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '', 'Ol=C3=A1, segue a pauta.'].join('\r\n');
  await page.locator('textarea.campo-conteudo').press('Control+End');
  const chooser2 = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Inserir documento…' }).click();
  await (await chooser2).setFiles({ name: 'mensagem.eml', mimeType: 'message/rfc822', buffer: Buffer.from(eml) });
  await waitAnnouncement(page, 'Texto de mensagem.eml inserido');
  const v2 = await page.locator('textarea.campo-conteudo').inputValue();
  expect(v2).toContain('**De:** Ana <ana@exemplo.com>');
  expect(v2).toContain('Olá, segue a pauta.');
  const chooser3 = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Inserir documento…' }).click();
  await (await chooser3).setFiles({ name: 'velho.doc', mimeType: 'application/msword', buffer: Buffer.from('x') });
  await waitAnnouncement(page, /velho\.doc não pode ser lido/);
});

test('FUN-SY-01/02/03 dois computadores na mesma pasta: mescla, cópia de conflito e exclusão', async ({ browser }) => {
  seed({ notes: [{ id: 'a', title: 'Comum' }, { id: 'b', title: 'Outra' }, { id: 'c', title: 'Apagar' }] });
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();
  await A.addInitScript(() => localStorage.setItem('notas-workflow-web:prefs', JSON.stringify({ device: 'Mac' })));
  await B.addInitScript(() => localStorage.setItem('notas-workflow-web:prefs', JSON.stringify({ device: 'Windows' })));
  await openApp(A);
  await openApp(B);
  // Notas diferentes
  await A.evaluate(() => window.__nww.store.updateNote('a', { content: '<p>do Mac</p>' }));
  await A.evaluate(() => window.__nww.persistence.save());
  await B.evaluate(() => window.__nww.store.updateNote('b', { content: '<p>do Windows</p>' }));
  await B.evaluate(() => window.__nww.persistence.save());
  await A.evaluate(() => window.__nww.persistence.checkExternal());
  let d = readData();
  expect(d.notes.find((n) => n.id === 'a').content).toBe('<p>do Mac</p>');
  expect(d.notes.find((n) => n.id === 'b').content).toBe('<p>do Windows</p>');
  expect(await A.evaluate(() => window.__nww.store.getNote('b').content)).toBe('<p>do Windows</p>');
  await waitAnnouncement(A, /Notas atualizadas/);
  // A mesma nota nos dois
  await A.evaluate(() => window.__nww.store.updateNote('a', { content: '<p>versão Mac</p>' }));
  await B.evaluate(() => window.__nww.persistence.checkExternal());
  await B.evaluate(() => window.__nww.store.updateNote('a', { content: '<p>versão Windows</p>' }));
  await A.evaluate(() => window.__nww.persistence.save());
  await new Promise((r) => setTimeout(r, 20));
  await B.evaluate(() => window.__nww.persistence.save());
  d = readData();
  const contents = d.notes.map((n) => n.content);
  expect(contents).toContain('<p>versão Mac</p>');
  expect(contents).toContain('<p>versão Windows</p>');
  expect(d.notes.some((n) => /\(versão de (Mac|Windows)\)$/.test(n.title))).toBe(true);
  // Exclusão não volta
  await A.evaluate(() => window.__nww.persistence.checkExternal());
  await A.evaluate(() => window.__nww.store.deleteNote('c'));
  await A.evaluate(() => window.__nww.persistence.save());
  await B.evaluate(() => window.__nww.store.updateNote('b', { title: 'Outra editada' }));
  await B.evaluate(() => window.__nww.persistence.save());
  d = readData();
  expect(d.notes.some((n) => n.id === 'c')).toBe(false);
  expect(d.notes.find((n) => n.id === 'b').title).toBe('Outra editada');
  await ctxA.close();
  await ctxB.close();
});

test('FUN-CORRUPT arquivo de controle danificado: as notas abrem assim mesmo e ele é refeito', async ({ page }) => {
  const fs = await import('node:fs');
  seed({ notes: [{ title: 'Boa' }] });
  await openApp(page);
  await flushSave(page);
  fs.writeFileSync(`${VAULT_DIR}/_controle.json`, '{ quebrado');
  const page2 = page;
  await openApp(page2);
  await expect(page2.locator('a.cartao-titulo')).toHaveText(['Boa']);
  await page2.evaluate(() => { window.__nww.persistence.dirty = true; return window.__nww.persistence.save({ force: true }); });
  await page2.evaluate(() => window.__nww.store.createNote({ title: 'Nova' }));
  await flushSave(page2);
  expect(JSON.parse(fs.readFileSync(`${VAULT_DIR}/_controle.json`, 'utf8')).ordem.notas).toHaveLength(2);
});

test('FUN-27 desfazer com Ctrl+Z e aviso Desfazer que não rouba o foco', async ({ page }) => {
  seed({ notes: [{ title: 'X' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo').focus();
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await expect(page.locator('.aviso-desfazer')).toBeVisible();
  await expectFocusText(page, 'X');
  await page.locator('.aviso-desfazer button').click();
  await waitAnnouncement(page, 'Status voltou para Backlog');
  await expect(page.locator('section.coluna-todo a.cartao-titulo')).toHaveText(['X']);
});

test('FUN-LISTA tela Notas: seções que abrem e fecham e Mostrar mais', async ({ page }) => {
  seed({ notes: Array.from({ length: 205 }, (_, i) => ({ title: `Nota ${i + 1}` })) });
  await openApp(page, '/#/notas');
  const btn = page.locator('#raia-todo');
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('section.raia-todo a.cartao-titulo')).toHaveCount(200);
  await page.getByRole('button', { name: /Mostrar mais 5 notas/ }).click();
  await expect(page.locator('section.raia-todo a.cartao-titulo')).toHaveCount(205);
  await expectFocusText(page, 'Nota 201');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await expect(btn).toBeFocused();
});

test('FUN-CONFIG intervalo do salvamento e atalho trocado', async ({ page }) => {
  await openApp(page, '/#/configuracoes');
  await page.getByLabel('Salvar automaticamente a cada (segundos)').fill('50');
  await page.getByLabel('Salvar automaticamente a cada (segundos)').press('Tab');
  await waitAnnouncement(page, 'Use um número inteiro de 1 a 30.');
  await page.getByLabel('Salvar automaticamente a cada (segundos)').fill('3');
  await page.getByLabel('Salvar automaticamente a cada (segundos)').press('Tab');
  await waitAnnouncement(page, 'Salvamento automático a cada 3 segundos');
  const field = page.getByRole('textbox', { name: 'Nova nota' });
  await field.fill('N');
  await field.press('Tab');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await field.fill('Ctrl+Shift+B');
  await field.press('Tab');
  await waitAnnouncement(page, 'Já é o atalho de Buscar.');
  // Ctrl+Shift+N é a janela anônima: o navegador nem passa a tecla para a página
  await field.fill('Ctrl+Shift+N');
  await field.press('Tab');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  // Alt+Shift+J é de Ir para Projetos desde a nota de Projetos: a troca usa uma combinação livre.
  await field.fill('Alt+Shift+J');
  await field.press('Tab');
  await waitAnnouncement(page, 'Já é o atalho de Ir para Projetos.');
  await field.fill('Alt+Shift+Y');
  await field.press('Tab');
  await page.keyboard.press('Alt+Shift+KeyY');
  await expect(page.locator('dialog[open] h2')).toHaveText('Nova nota');
});

test('FUN-MODO-C sem File System Access e sem servidor: usa o navegador e avisa', async ({ page }) => {
  const fs = await import('node:fs');
  const html = fs.readFileSync('dist/index.html', 'utf8');
  await page.route('http://localhost:4999/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
  await page.addInitScript(() => { delete window.showDirectoryPicker; });
  await page.goto('http://localhost:4999/');
  await page.waitForSelector('body.pronto');
  await expect(page.locator('#avisos-topo')).toContainText('As notas ficam só neste navegador');
  await expect(page.locator('#estado-salvamento')).toHaveText(/Salvo|Alterações não salvas/);
  await createNote(page, 'No navegador');
  await closeNote(page);
  await expect(page.locator('h1')).toHaveText('Home');
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(page.locator('a.cartao-titulo')).toHaveText(['No navegador']);
});

test('FUN-MODO-A pasta escolhida pelo navegador (File System Access) grava os .md nela', async ({ page, browserName }) => {
  // O Safari (WebKit) não tem como gravar numa pasta escolhida: lá a ferramenta usa o servidor local.
  test.skip(browserName === 'webkit', 'pasta escolhida só no Chrome, Edge e Firefox (OPFS); Safari usa o servidor local');
  const fs = await import('node:fs');
  const html = fs.readFileSync('dist/index.html', 'utf8');
  await page.context().route('http://localhost:4998/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
  await page.context().addInitScript(() => {
    // Pasta simulada: o sistema de arquivos privado do navegador (mesma API dos arquivos reais).
    window.showDirectoryPicker = async () => navigator.storage.getDirectory();
    const P = window.FileSystemDirectoryHandle && window.FileSystemDirectoryHandle.prototype;
    if (P && !P.queryPermission) { P.queryPermission = async () => 'granted'; P.requestPermission = async () => 'granted'; }
  });
  await page.goto('http://localhost:4998/');
  await expect(page.locator('h1')).toHaveText('Escolha a pasta das notas');
  await page.getByRole('button', { name: 'Escolher a pasta da ferramenta…' }).click();
  await page.waitForSelector('body.pronto');
  // A pasta escolhida vai para o Web Worker, que grava os .md fora da tela.
  await expect.poll(() => page.evaluate(() => window.__nww.storage.inWorker)).toBe(true);
  await createNote(page, 'Na pasta');
  await page.keyboard.type('conteúdo');
  await closeNote(page);
  await flushSave(page);
  const text = await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('notas');
    const f = await (await dir.getFileHandle('Na pasta.md')).getFile();
    return f.text();
  });
  expect(text).toContain('titulo: "Na pasta"');
  expect(text).toMatch(/---\n\nconteúdo\n$/);
  // Editado por fora (outro programa): a ferramenta percebe na próxima conferência.
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('notas');
    const h = await dir.getFileHandle('Na pasta.md');
    const t = await (await h.getFile()).text();
    const w = await h.createWritable();
    await w.write(t.replace('conteúdo', 'conteúdo mudado por fora'));
    await w.close();
    await window.__nww.persistence.checkExternal();
  });
  expect(await page.evaluate(() => window.__nww.store.notes[0].content)).toContain('mudado por fora');
  // Abrir de novo com a pasta guardada. O Chromium sem janela do GitHub Actions fecha a página ao
  // restaurar a pasta guardada (no computador e no Firefox funciona): lá esse passo fica de fora.
  if (browserName === 'chromium' && process.env.CI) return;
  await page.evaluate(() => window.__nww.persistence.save({ force: true }));
  const again = await page.context().newPage();
  await again.goto('http://localhost:4998/');
  await again.waitForSelector('body.pronto');
  await expect(again.locator('a.cartao-titulo')).toHaveText(['Na pasta']);
});

test('FUN-TAB-01 Home e Notas mostram cada raia numa tabela, uma linha por nota, com Título, Status, Local, Alterada em e Ações', async ({ page }) => {
  seed({ folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }], notes: [
    { title: 'Um' }, { title: 'Dois', notebookId: 'nb1' }, { title: 'Três', laneId: 'blocked', folderId: 'f1' },
  ] });
  await openApp(page);
  const backlog = page.getByRole('table', { name: /Backlog, 2 notas/ });
  await expect(backlog.getByRole('columnheader')).toHaveText(['Título', 'Prioridade', 'Tarefas', 'Vencimento', 'Status', 'Local', 'Alterada em', 'Ações']);
  await expect(backlog.getByRole('rowheader')).toHaveText(['Um', 'Dois']);
  const dois = backlog.getByRole('row', { name: /Dois/ });
  await expect(dois.getByRole('cell')).toHaveText(['—', '—', '—', 'Backlog', 'Caderno Site (pasta Projetos)', /^\d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}$/, '']);
  await expect(dois.getByRole('button', { name: 'Ações da nota Dois' })).toBeVisible();
  await expect(page.getByRole('table', { name: /Bloqueado, 1 nota/ }).getByRole('rowheader')).toHaveText(['Três']);
  await expect(page.getByRole('table', { name: /Em andamento/ })).toHaveCount(0);
  // As raias ficam uma embaixo da outra
  const boxes = await page.locator('.board section.coluna').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  expect(boxes).toEqual([...boxes].sort((x, y) => x - y));
  expect(new Set(boxes).size).toBe(4);
  await page.goto('/#/notas?status=todo');
  await expect(page.getByRole('table', { name: 'Backlog: 2 notas' }).getByRole('rowheader')).toHaveText(['Um', 'Dois']);
});

test('FUN-TAB-02 Notas: a árvore tem só pastas e cadernos; Enter mostra as notas do item nas raias de status', async ({ page }) => {
  seed({ folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }], notes: [
    { title: 'A', notebookId: 'nb1' }, { title: 'B', folderId: 'f1' }, { title: 'Fora' },
  ] });
  await openApp(page, '/#/notas');
  await expect(page.locator('[role="treeitem"]', { hasText: /^A$/ })).toHaveCount(0);
  await expect(page.locator('main h2').first()).toHaveText('Pastas e cadernos');
  expect(await page.locator('[role="tree"] > [role="treeitem"]').evaluateAll((els) => els.map((e) => e.dataset.id))).toEqual(['all', 'loose', 'recent', 'pinned', 'f:f1']);
  await expect(page.getByRole('treeitem', { name: /^Todas as notas · 3 notas, mostrando$/ })).toHaveCount(1);
  const tree = page.getByRole('tree');
  await tree.locator('[role="treeitem"][data-id="f:f1"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('table', { name: 'Backlog: 2 notas' }).getByRole('rowheader')).toHaveText(['A', 'B']);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Mostrando: Caderno: Site, 1 nota');
  await expect(page.getByRole('table', { name: 'Backlog: 1 nota' }).getByRole('rowheader')).toHaveText(['A']);
  // Da árvore, Tab segue para as raias; F2 na nota renomeia.
  await page.getByRole('table', { name: 'Backlog: 1 nota' }).locator('a.cartao-titulo').focus();
  await expectFocusText(page, 'A');
  await page.keyboard.press('F2');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('A renomeada');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Renomeado para A renomeada');
  await expectFocusText(page, 'A renomeada');
  await page.locator('[role="treeitem"]', { hasText: 'Notas soltas' }).click();
  await expect(page.getByRole('table', { name: 'Backlog: 1 nota' }).getByRole('rowheader')).toHaveText(['Fora']);
});

test('FUN-SC-04 atalhos padrão: Ctrl+Shift+F abre a Nova nota e Ctrl+Shift+B a busca; quem tinha os antigos passa para os novos', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('body')).toBeVisible();
  await page.keyboard.press('Control+Shift+KeyF');
  await expect(page.locator('dialog[open] h2')).toHaveText('Nova nota');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+KeyB');
  await expect(page.locator('#campo-busca')).toBeFocused();
  // Preferência gravada com os padrões antigos (versão 1.0.0) e um atalho trocado pela pessoa
  await page.evaluate(() => localStorage.setItem('notas-workflow-web:prefs', JSON.stringify({ shortcuts: { newNote: 'Alt+Shift+KeyN', search: 'Alt+Shift+KeyB', home: 'Alt+Shift+KeyJ' } })));
  await page.reload();
  await page.waitForSelector('body.pronto');
  await page.keyboard.press('Control+Shift+KeyF');
  await expect(page.locator('dialog[open] h2')).toHaveText('Nova nota');
  await page.keyboard.press('Escape');
  await page.goto('/#/configuracoes');
  await expect(page.getByRole('textbox', { name: 'Nova nota' })).toHaveValue('Ctrl+Shift+F');
  await expect(page.getByRole('textbox', { name: 'Buscar' })).toHaveValue('Ctrl+Shift+B');
  await expect(page.getByRole('textbox', { name: 'Ir para a Home' })).toHaveValue('Alt+Shift+J');
});

test('FUN-CR-01 botão Criar no cabeçalho de todas as telas: nota, caderno, pasta e nota a partir de documento', async ({ page }) => {
  seed({ folders: [{ id: 'f1', name: 'Projetos' }], notes: [{ title: 'Uma' }] });
  await openApp(page);
  for (const route of ['#/', '#/notas', '#/lixeira', '#/configuracoes', '#/busca?q=uma']) {
    await page.goto(`/${route}`);
    const btn = page.locator('header').getByRole('button', { name: 'Criar…' });
    await expect(btn, route).toHaveCount(1);
    await btn.click();
    await expect(page.getByRole('menuitem')).toHaveText(['Nota…', 'Caderno…', 'Pasta…', 'Ideia ou projeto…', 'Anotação para uma pessoa…', 'Assunto para uma pessoa…', 'Nota a partir de documento…']);
    await page.keyboard.press('Escape');
    await expect(btn).toBeFocused();
  }
  // Também dentro de uma nota
  await page.goto('/#/');
  await page.locator('a.cartao-titulo').first().click();
  await expect(page.locator('header').getByRole('button', { name: 'Criar…' })).toHaveCount(1);
  // Pasta e caderno pelo cabeçalho; em Notas, o caderno nasce na pasta escolhida na árvore
  await page.goto('/#/notas');
  await page.locator('[role="treeitem"][data-id="f:f1"]').focus();
  await page.locator('header').getByRole('button', { name: 'Criar…' }).click();
  await page.getByRole('menuitem', { name: 'Caderno…' }).click();
  await expect(page.locator('dialog[open] input[type="text"]').first()).toBeFocused();
  await page.keyboard.type('Novo caderno');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toContainText('Caderno Novo caderno');
  await flushSave(page);
  expect(readData().notebooks.find((nb) => nb.name === 'Novo caderno').folderId).toBe('f1');
  await page.locator('header').getByRole('button', { name: 'Criar…' }).click();
  await page.getByRole('menuitem', { name: 'Pasta…' }).click();
  await expect(page.locator('dialog[open] input[type="text"]').first()).toBeFocused();
  await page.keyboard.type('Pessoal');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toContainText('Pasta Pessoal');
  // Nota pelo menu: abre a nota com o foco no Conteúdo
  await page.locator('header').getByRole('button', { name: 'Criar…' }).click();
  await page.getByRole('menuitem', { name: 'Nota…' }).click();
  await expect(page.locator('dialog[open] input[type="text"]').first()).toBeFocused();
  await page.keyboard.type('Pelo menu');
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea.campo-conteudo')).toBeFocused();
});

test('FUN-ST-01 situação do salvamento no cabeçalho: só "Salvo em DD/MM/AAAA às HH:MM", sem o nome do arquivo', async ({ page }) => {
  seed({ notes: [{ title: 'Uma' }] });
  await openApp(page);
  const st = page.locator('#estado-salvamento');
  await expect(st).toHaveText(/^\s*Salvo em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}$/);
  await expect(page.locator('header')).not.toContainText('notas-workflow-web.json');
  await expect(page.locator('header')).not.toContainText('Arquivo:');
  await page.locator('a.cartao-titulo').first().click();
  await page.locator('textarea.campo-conteudo').fill('mudou');
  await page.keyboard.press('Control+KeyS');
  await expect(st).toHaveText(/^\s*Salvo em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}$/);
  await expect(page.locator('#situacao-salvamento')).toContainText(/Salva em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}/);
});

test('FUN-MD-01 a nota abre numa janela modal com o nome da nota; Esc grava e fecha, com o foco indo uma vez só para a linha', async ({ page }) => {
  seed({ notes: [{ title: 'Primeira' }, { title: 'Segunda' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo', { hasText: 'Segunda' }).focus();
  await page.keyboard.press('Enter');
  const dlg = page.getByRole('dialog', { name: 'Segunda' });
  await expect(dlg).toBeVisible();
  await expect(page.locator('dialog.janela-nota')).toHaveJSProperty('open', true);
  // Modal: a tela de baixo continua lá, mas fora do alcance (inerte)
  await expect(page.locator('main h1')).toHaveText('Home');
  expect(await page.evaluate(() => document.querySelector('dialog.janela-nota').matches(':modal'))).toBe(true);
  // Tab fica dentro da janela
  await page.locator('dialog.janela-nota button', { hasText: 'Fechar' }).focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement.closest('dialog.janela-nota')))).toBe(true);
  // Esc dentro do Conteúdo, no meio da digitação: grava e fecha
  await page.locator('textarea.campo-conteudo').click();
  await page.keyboard.type('texto da janela');
  await page.evaluate(() => { window.__focos = []; document.addEventListener('focusin', (e) => window.__focos.push((e.target.textContent || e.target.tagName).trim().slice(0, 20)), true); });
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.janela-nota')).toHaveCount(0);
  await expectFocusText(page, 'Segunda');
  expect(await page.evaluate(() => window.__focos)).toEqual(['Segunda']);
  expect(readData().notes.find((n) => n.title === 'Segunda').content).toContain('texto da janela');
  await expect(page).toHaveTitle('Home — Notas Workflow');
  // O botão Fechar faz o mesmo
  await page.keyboard.press('Enter');
  await expect(dlg).toBeVisible();
  await page.locator('dialog.janela-nota button', { hasText: 'Fechar' }).click();
  await expect(page.locator('dialog.janela-nota')).toHaveCount(0);
  await expectFocusText(page, 'Segunda');
  // E o Voltar do navegador também
  await page.keyboard.press('Enter');
  await expect(dlg).toBeVisible();
  await page.goBack();
  await expect(page.locator('dialog.janela-nota')).toHaveCount(0);
  await expect(page.locator('main h1')).toHaveText('Home');
});

test('FUN-MD-02 com a nota aberta: Ctrl+Shift+B fecha a nota e vai para a busca; endereço da nota abre a janela sobre a Home', async ({ page }) => {
  seed({ notes: [{ title: 'Alfa' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo').first().click();
  await expect(page.locator('dialog.janela-nota')).toHaveCount(1);
  await page.locator('textarea.campo-conteudo').fill('antes da busca');
  await page.keyboard.press('Control+Shift+KeyB');
  await expect(page.locator('dialog.janela-nota')).toHaveCount(0);
  await expect(page.locator('#campo-busca')).toBeFocused();
  await flushSave(page);
  expect(readData().notes[0].content).toContain('antes da busca');
  // Endereço direto da nota
  const id = readData().notes[0].id;
  await page.goto(`/#/nota/${id}`);
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(page.getByRole('dialog', { name: 'Alfa' })).toBeVisible();
  await expect(page.locator('main h1')).toHaveText('Home');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.janela-nota')).toHaveCount(0);
  await expectFocusText(page, 'Alfa');
});

test('FUN-CT-01 na Home, ao lado de "Salvo em", a quantidade de notas mostradas, seguindo o filtro e as mudanças', async ({ page }) => {
  seed({ folders: [{ id: 'f1', name: 'Projetos' }], notes: [
    { title: 'A' }, { title: 'B', laneId: 'inprogress' }, { title: 'C', laneId: 'blocked', folderId: 'f1' },
    { title: 'Feita agora', laneId: 'done' }, { title: 'Feita há tempo', laneId: 'done', daysAgo: 40 },
  ] });
  await openApp(page);
  const ct = page.locator('#contagem-notas');
  // A concluída há 40 dias não aparece na Home, então não conta
  await expect(ct).toHaveText('· 4 notas nesta visualização');
  await expect(page.locator('header .estado')).toContainText(/Salvo em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}.*4 notas nesta visualização/);
  // Excluir uma nota atualiza a conta
  await page.locator('a.cartao-titulo', { hasText: /^A$/ }).focus();
  await page.keyboard.press('Delete');
  await page.locator('dialog[open]').getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect(ct).toHaveText('· 3 notas nesta visualização');
  // Filtro Mostrar: só a pasta Projetos
  await page.getByRole('button', { name: 'Mostrar…' }).click();
  await page.locator('[role="treeitem"]', { hasText: 'Pasta: Projetos' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(ct).toHaveText('· 1 nota nesta visualização');
  // Com a nota aberta por cima da Home, a conta continua; nas outras telas, some
  await page.locator('a.cartao-titulo').first().click();
  await expect(page.locator('dialog.janela-nota')).toHaveCount(1);
  await expect(page.locator('#nota-titulo')).toBeFocused();
  await expect(ct).toHaveText('· 1 nota nesta visualização');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.janela-nota')).toHaveCount(0);
  await page.goto('/#/notas');
  await expect(ct).toBeHidden();
  await page.goto('/#/');
  await expect(ct).toBeVisible();
});

test('FUN-IM-01 Configurações: baixar o modelo e importar notas de uma planilha Excel e de um .json', async ({ page }) => {
  const { readXlsxRows, TEMPLATE_COLUMNS } = await import('../../src/core/planilha.js');
  const { htmlToText } = await import('../../src/core/markup.js');
  const fs = await import('node:fs');
  seed({ folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }], notes: [{ title: 'Já existia' }] });
  await openApp(page, '/#/configuracoes');
  // 1. Baixar o modelo
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar modelo para importação' }).click();
  const dl = await download;
  expect(dl.suggestedFilename()).toBe('modelo-importacao-notas.xlsx');
  const model = fs.readFileSync(await dl.path());
  expect((await readXlsxRows(model)).rows[0]).toEqual(TEMPLATE_COLUMNS);
  await waitAnnouncement(page, 'Modelo baixado: modelo-importacao-notas.xlsx');
  // 2. Importar uma planilha preenchida (gravada por outro programa, como o Excel grava)
  let chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importar notas (Excel ou .json)…' }).click();
  await (await chooser).setFiles('tests/fixtures/preenchida-openpyxl.xlsx');
  const result = page.locator('#resultado-importacao');
  await expect(result).toHaveText(/^Importadas 7 notas, com 2 pastas novas e 2 cadernos novos\./);
  await waitAnnouncement(page, /Importadas 7 notas/);
  let d = readData();
  expect(d.notes).toHaveLength(8);
  const revisar = d.notes.find((n) => n.title === 'Revisar relatório');
  expect(revisar.notebookId).toBe('nb1');
  expect(revisar.laneId).toBe('inprogress');
  expect(htmlToText(revisar.content)).toBe('Linha 1\nLinha 2\n---\n## não é título\nResponsável: Wellington');
  expect(d.folders.map((f) => f.name)).toEqual(['Projetos', 'Clientes', '2026']);
  // As notas importadas aparecem nas tabelas
  await page.goto('/#/notas');
  await page.getByRole('treeitem', { name: /^Pasta Projetos/ }).click();
  await expect(page.getByRole('table', { name: 'Em andamento: 1 nota' }).getByRole('rowheader')).toHaveText(['Revisar relatório']);
  // 3. Importar um .json com uma lista de notas
  await page.goto('/#/configuracoes');
  fs.writeFileSync('tests/.dados/importar.json', JSON.stringify([{ Título: 'Do JSON', Status: 'Bloqueado', Pasta: 'Projetos', Caderno: 'Site', Conteúdo: 'linha 1\nlinha 2' }]));
  chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importar notas (Excel ou .json)…' }).click();
  await (await chooser).setFiles('tests/.dados/importar.json');
  await expect(result).toHaveText(/^Importadas 1 nota\./);
  d = readData();
  const j = d.notes.find((n) => n.title === 'Do JSON');
  expect(j.laneId).toBe('blocked');
  expect(j.notebookId).toBe('nb1');
  expect(htmlToText(j.content)).toBe('linha 1\nlinha 2');
  // 4. Arquivo errado: erro claro, nada importado
  fs.writeFileSync('tests/.dados/errado.xlsx', 'não sou planilha');
  chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importar notas (Excel ou .json)…' }).click();
  await (await chooser).setFiles('tests/.dados/errado.xlsx');
  await expect(page.locator('#anuncio-alerta')).toContainText('não é uma planilha do Excel');
  expect(readData().notes).toHaveLength(9);
});

test('FUN-MD-IMP importar arquivos .md: vários arquivos, uma pasta inteira e sem duplicar', async ({ page }) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  seed({ folders: [{ id: 'f1', name: 'Trabalho' }], notebooks: [{ id: 'nb1', name: 'Projeto X', folderId: 'f1' }], notes: [{ title: 'Já existe' }] });
  await openApp(page, '/#/configuracoes');
  await page.locator('#arquivo-importar-md').setInputFiles([
    { name: 'Ata.md', mimeType: 'text/markdown', buffer: Buffer.from('# Ata da reunião\n\n- item um\n') },
    { name: 'Rascunho.md', mimeType: 'text/markdown', buffer: Buffer.from('só texto') },
  ]);
  await waitAnnouncement(page, /^Importado de 2 arquivos: 2 notas novas\.$/);
  await expect(page.locator('#resultado-importacao-md')).toHaveText('Importado de 2 arquivos: 2 notas novas.');
  // Pasta escolhida: a subpasta Trabalho/Projeto X já existe e é reaproveitada.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nww-md-'));
  const root = path.join(dir, 'Minhas notas');
  fs.mkdirSync(path.join(root, 'Trabalho', 'Projeto X'), { recursive: true });
  fs.mkdirSync(path.join(root, 'Viagem'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Trabalho', 'Projeto X', 'Cronograma.md'), 'fases do projeto');
  fs.writeFileSync(path.join(root, 'Viagem', 'Roteiro.md'), '# Roteiro de Lisboa\n\ndia 1');
  fs.writeFileSync(path.join(root, 'Solta.md'), 'nota solta');
  await page.locator('#pasta-importar-md').setInputFiles(root);
  await waitAnnouncement(page, /^Importado de 3 arquivos: 3 notas novas, 1 caderno criado\.$/);
  await flushSave(page);
  const d = readData();
  const by = (t) => d.notes.find((n) => n.title === t);
  expect(by('Cronograma').notebookId).toBe('nb1');
  expect(d.notebooks.find((nb) => nb.id === by('Roteiro de Lisboa').notebookId).name).toBe('Viagem');
  expect(by('Solta').notebookId).toBe(null);
  expect(d.notebooks.some((nb) => nb.name === 'Minhas notas')).toBe(false);
  // De novo: nada duplica.
  await page.locator('#pasta-importar-md').setInputFiles(root);
  await waitAnnouncement(page, /3 notas repetidas ignoradas/);
  expect(readData().notes).toHaveLength(6);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('FUN-COLAR-TABELA colar do Excel e do Word vira tabela; Ctrl+Shift+V cola só o texto; Visualizar mostra a tabela', async ({ page, browserName }) => {
  // O Firefox não deixa ler a área de transferência de uma colagem criada por script (só de uma
  // colagem de verdade): a conversão continua coberta pelos testes de unidade (TAB-03, TAB-04).
  test.skip(browserName === 'firefox', 'Firefox não entrega os dados de uma colagem simulada');
  await openApp(page);
  await createNote(page, 'Metas');
  const area = page.locator('textarea.campo-conteudo');
  await area.type('Resultado:');
  const paste = (html, text) => page.evaluate(([h, t]) => {
    const dt = new DataTransfer();
    if (h) dt.setData('text/html', h);
    dt.setData('text/plain', t);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, [html, text]);
  await paste('<table><tr><td>Mês</td><td>Valor</td></tr><tr><td>Jan</td><td>1.200</td></tr></table>', 'Mês\tValor\nJan\t1.200');
  await expect(area).toHaveValue('Resultado:\n| Mês | Valor |\n| --- | --- |\n| Jan | 1.200 |');
  await waitAnnouncement(page, /Tabela colada: 2 linhas e 2 colunas/);
  // Excel sem HTML (Numbers, Planilhas): tabulação vira tabela.
  await area.press('End');
  await area.press('Enter');
  await paste('', 'A\tB\n1\t2');
  await expect(area).toHaveValue(/\| Jan \| 1\.200 \|\n\| A \| B \|\n\| --- \| --- \|\n\| 1 \| 2 \|$/);
  // Ctrl+Shift+V: o editor não mexe na colagem.
  const before = await area.inputValue();
  await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true, bubbles: true })));
  await paste('<b>negrito</b>', 'negrito');
  await expect(area).toHaveValue(before);
  // Ctrl+Z desfaz a última colagem com formatação.
  await area.press('Control+z');
  // O Chromium desfaz só a colagem; o WebKit desfaz a colagem e o Enter juntos.
  await expect(area).toHaveValue(/^Resultado:\n\| Mês \| Valor \|\n\| --- \| --- \|\n\| Jan \| 1\.200 \|\n?$/);
  await page.getByRole('button', { name: 'Visualizar' }).click();
  const table = page.locator('#nota-visualizacao table');
  await expect(table).toHaveCount(1);
  await expect(table.getByRole('columnheader')).toHaveText(['Mês', 'Valor']);
  await expect(table.getByRole('cell')).toHaveText(['Jan', '1.200']);
});

test('FUN-WORKER a gravação dos .md roda num processo separado (Web Worker), também com a pasta do navegador', async ({ page }) => {
  await openApp(page);
  await expect.poll(() => page.evaluate(() => window.__nww.storage.inWorker)).toBe(true);
  await createNote(page, 'Gravada pelo Worker');
  await page.locator('textarea.campo-conteudo').fill('texto');
  await flushSave(page);
  expect(readData().notes.map((n) => n.title)).toContain('Gravada pelo Worker');
});

test('FUN-NT-01 Notas com pastas e cadernos: Alt+Shift+O leva à árvore, pastas abertas são lembradas, Ctrl+Shift+Seta muda a ordem', async ({ page }) => {
  seed({
    folders: [{ id: 'f1', name: 'Alfa' }, { id: 'f2', name: 'Beta' }],
    notebooks: [{ id: 'nb1', name: 'Caderno A', folderId: 'f1' }],
    notes: [{ title: 'No caderno', notebookId: 'nb1' }, { title: 'Solta' }],
  });
  await openApp(page);
  // Não há mais Organizar no menu; o atalho abre Notas com o foco na árvore.
  await expect(page.locator('#navegacao a[data-rota="organizar"]')).toHaveCount(0);
  await page.keyboard.press('Alt+Shift+KeyO');
  await expect(page).toHaveTitle('Notas — Notas Workflow');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toBeFocused();
  // Abrir a pasta Alfa e recarregar: continua aberta.
  await page.locator('[role="treeitem"][data-id="f:f1"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[role="treeitem"][data-id="f:f1"]')).toHaveAttribute('aria-expanded', 'true');
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(page.locator('[role="treeitem"][data-id="f:f1"]')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[role="treeitem"][data-id="nb:nb1"]')).toBeVisible();
  // Ordem das pastas: Beta sobe para a posição 1.
  await page.locator('[role="treeitem"][data-id="f:f2"]').focus();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Posição 1 de 2');
  await flushSave(page);
  expect(readData().folders.map((f) => f.name)).toEqual(['Beta', 'Alfa']);
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toHaveAttribute('data-id', 'f:f2');
  // Com o foco em outro lugar da tela Notas, o atalho volta para a árvore.
  await page.locator('a.cartao-titulo').first().focus();
  await page.keyboard.press('Alt+Shift+KeyO');
  await expect(page.locator('[role="treeitem"][data-id="f:f2"]')).toBeFocused();
});

test('FUN-HC-01 Home: Mostrar vários cadernos de uma vez, deixando outros de fora; lembrado ao reabrir', async ({ page }) => {
  seed({
    folders: [{ id: 'f1', name: 'Projetos' }],
    notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }, { id: 'nb2', name: 'App', folderId: 'f1' }, { id: 'nb3', name: 'Pessoal' }],
    notes: [
      { title: 'Do site', notebookId: 'nb1' }, { title: 'Do app', notebookId: 'nb2', laneId: 'inprogress' },
      { title: 'Do pessoal', notebookId: 'nb3', laneId: 'blocked' }, { title: 'Solta' },
    ],
  });
  await openApp(page);
  await page.getByRole('button', { name: 'Mostrar…' }).click();
  const dlg = page.locator('dialog[open]');
  await expect(dlg.getByRole('heading', { name: 'Vários cadernos' })).toBeVisible();
  await expect(dlg.getByRole('group', { name: 'Pasta Projetos' }).getByRole('checkbox')).toHaveCount(2);
  await expect(dlg.getByRole('group', { name: 'Cadernos sem pasta' }).getByRole('checkbox', { name: 'Pessoal' })).toBeVisible();
  // Sem nada marcado: erro ligado ao campo, a janela continua aberta.
  await dlg.getByRole('button', { name: 'Mostrar os cadernos marcados (0)' }).click();
  await expect(dlg.locator('.erro-campo')).toHaveText('Marque pelo menos um caderno.');
  await expect(dlg.getByRole('checkbox', { name: 'Site' })).toBeFocused();
  // Marcar todos e deixar o Pessoal de fora.
  await dlg.getByRole('button', { name: 'Marcar todos', exact: true }).click();
  await waitAnnouncement(page, '3 cadernos marcados');
  await dlg.getByRole('checkbox', { name: 'Pessoal' }).uncheck();
  await expect(dlg.locator('.erro-campo')).toBeHidden();
  await dlg.getByRole('button', { name: 'Mostrar os cadernos marcados (2)' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mostrar…' })).toBeFocused();
  await expect(page.locator('#filtro-atual')).toHaveText('Mostrando: Cadernos: Site e App');
  await waitAnnouncement(page, 'Mostrando: Cadernos: Site e App. Backlog 1, Em andamento 1, Bloqueado 0, Concluído nos últimos 15 dias 0');
  await expect(page.locator('a.cartao-titulo')).toHaveText(['Do site', 'Do app']);
  // Lembrado ao recarregar e na tela Notas.
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(page.locator('#filtro-atual')).toHaveText('Mostrando: Cadernos: Site e App');
  await page.goto('/#/notas');
  await expect(page.locator('#notas-rotulo')).toHaveText('Mostrando: Cadernos: Site e App (2 notas)');
  // Reabrir: as marcas estão lá; um só caderno vira o filtro de um caderno.
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Mostrar…' }).click();
  await expect(dlg.getByRole('checkbox', { name: 'Site' })).toBeChecked();
  await expect(dlg.getByRole('checkbox', { name: 'App' })).toBeChecked();
  await expect(dlg.getByRole('checkbox', { name: 'Pessoal' })).not.toBeChecked();
  await dlg.getByRole('button', { name: 'Desmarcar todos' }).click();
  await dlg.getByRole('checkbox', { name: 'Pessoal' }).check();
  await dlg.getByRole('button', { name: 'Mostrar os cadernos marcados (1)' }).click();
  await expect(page.locator('#filtro-atual')).toHaveText('Mostrando: Caderno: Pessoal');
  await expect(page.locator('a.cartao-titulo')).toHaveText(['Do pessoal']);
  // Cancelar não muda nada; a árvore continua escolhendo um item só.
  await page.getByRole('button', { name: 'Mostrar…' }).click();
  await dlg.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.locator('#filtro-atual')).toHaveText('Mostrando: Caderno: Pessoal');
});

test('FUN-HC-02 caderno excluído sai do filtro de vários cadernos', async ({ page }) => {
  seed({
    notebooks: [{ id: 'nb1', name: 'Site' }, { id: 'nb2', name: 'App' }, { id: 'nb3', name: 'Pessoal' }],
    notes: [{ title: 'Do site', notebookId: 'nb1' }, { title: 'Do app', notebookId: 'nb2' }, { title: 'Do pessoal', notebookId: 'nb3' }],
  });
  await openApp(page);
  await page.evaluate(() => localStorage.setItem('notas-workflow-web:prefs', JSON.stringify({ filter: { kind: 'notebooks', id: null, ids: ['nb1', 'nb2', 'nb3'] } })));
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(page.locator('#filtro-atual')).toHaveText('Mostrando: Cadernos: Site, App e Pessoal');
  await page.evaluate(() => window.__nww.store.deleteNotebook('nb3'));
  await page.goto('/#/notas');
  await page.goto('/#/');
  await expect(page.locator('#filtro-atual')).toHaveText('Mostrando: Cadernos: Site e App');
});

test('FUN-OR-01 Ordem das raias: alteradas recentemente, mais novas, mais antigas e manual; lembrada e igual em Notas', async ({ page }) => {
  seed({ notes: [{ title: 'Antiga', daysAgo: 3 }, { title: 'Nova', daysAgo: 1 }, { title: 'Meio', daysAgo: 2 }] });
  await openApp(page);
  const titles = () => page.getByRole('table', { name: /^Backlog/ }).getByRole('rowheader');
  const order = page.getByRole('combobox', { name: 'Ordem' });
  await expect(order).toHaveValue('manual');
  await expect(titles()).toHaveText(['Antiga', 'Nova', 'Meio']);
  await order.focus();
  await order.selectOption({ label: 'Mais novas primeiro' });
  await waitAnnouncement(page, 'Ordem: Mais novas primeiro');
  await expect(order).toBeFocused(); // o campo não é redesenhado: o foco fica nele
  await expect(titles()).toHaveText(['Nova', 'Meio', 'Antiga']);
  await order.selectOption({ label: 'Mais antigas primeiro' });
  await expect(titles()).toHaveText(['Antiga', 'Meio', 'Nova']);
  // Alterar a nota Meio a coloca no topo de Alteradas recentemente.
  await page.evaluate(() => { const n = window.__nww.store.notes.find((x) => x.title === 'Meio'); window.__nww.store.updateNote(n.id, { content: 'mudou' }); });
  await order.selectOption({ label: 'Alteradas recentemente' });
  await expect(titles()).toHaveText(['Meio', 'Nova', 'Antiga']);
  // Numa ordem automática, Ctrl+Shift+Seta avisa e não muda nada.
  await page.locator('a.cartao-titulo', { hasText: 'Antiga' }).focus();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'As notas estão em Alteradas recentemente. Para mudar a posição, escolha Ordem manual');
  await expect(titles()).toHaveText(['Meio', 'Nova', 'Antiga']);
  await page.getByRole('button', { name: 'Ações da nota Antiga' }).click();
  await expect(page.getByRole('menuitem', { name: 'Subir uma posição' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // Lembrada ao recarregar e usada também na tela Notas.
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(order).toHaveValue('updated');
  await page.goto('/#/notas');
  await expect(page.getByRole('combobox', { name: 'Ordem' })).toHaveValue('updated');
  await expect(page.getByRole('table', { name: /^Backlog/ }).getByRole('rowheader')).toHaveText(['Meio', 'Nova', 'Antiga']);
  // Voltar para a ordem manual devolve a ordem de antes e o Ctrl+Shift+Seta volta a funcionar.
  await page.getByRole('combobox', { name: 'Ordem' }).selectOption({ label: 'Ordem manual' });
  await expect(page.getByRole('table', { name: /^Backlog/ }).getByRole('rowheader')).toHaveText(['Antiga', 'Nova', 'Meio']);
  await page.locator('a.cartao-titulo', { hasText: 'Meio' }).focus();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Posição 2 de 3');
});

test('FUN-AV-01 avisos somem sozinhos (20 s; aqui encurtado) e esperam enquanto o foco está neles', async ({ page }) => {
  await page.addInitScript(() => { window.__nwwAvisoMs = 1500; });
  seed({ notes: [{ title: 'Uma' }, { title: 'Duas' }] });
  await openApp(page);
  // Desfazer: some sozinho, sem tirar o foco de onde está.
  await page.locator('a.cartao-titulo', { hasText: 'Uma' }).focus();
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await expect(page.locator('.aviso-desfazer')).toBeVisible();
  await expectFocusText(page, 'Uma');
  await expect(page.locator('.aviso-desfazer')).toHaveCount(0, { timeout: 5000 });
  await expectFocusText(page, 'Uma');
  // Com o foco no botão Desfazer, o aviso espera; quando o foco sai, ele some.
  await page.locator('a.cartao-titulo', { hasText: 'Duas' }).focus();
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await page.locator('.aviso-desfazer button').focus();
  await page.waitForTimeout(3000);
  await expect(page.locator('.aviso-desfazer')).toBeVisible();
  await page.locator('a.cartao-titulo', { hasText: 'Duas' }).focus();
  await expect(page.locator('.aviso-desfazer')).toHaveCount(0, { timeout: 5000 });
});

test('FUN-AV-02 alerta do topo some sozinho; sem o tempo encurtado, continua na tela nos primeiros segundos', async ({ page }) => {
  const fs = await import('node:fs');
  const html = fs.readFileSync('dist/index.html', 'utf8');
  await page.route('http://localhost:4999/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
  await page.addInitScript(() => { delete window.showDirectoryPicker; });
  await page.goto('http://localhost:4999/');
  await page.waitForSelector('body.pronto');
  await expect(page.locator('#avisos-topo .aviso')).toHaveCount(1);
  await page.waitForTimeout(3000);
  await expect(page.locator('#avisos-topo .aviso')).toHaveCount(1); // 20 s por padrão
  // Outra aba com o tempo encurtado: o alerta some e a faixa vazia não ocupa espaço.
  const p2 = await page.context().newPage();
  await p2.route('http://localhost:4999/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
  await p2.addInitScript(() => { delete window.showDirectoryPicker; window.__nwwAvisoMs = 1000; });
  await p2.goto('http://localhost:4999/');
  await p2.waitForSelector('body.pronto');
  await expect(p2.locator('#avisos-topo')).toContainText('só neste navegador');
  await expect(p2.locator('#avisos-topo .aviso')).toHaveCount(0, { timeout: 5000 });
  await expect(p2.locator('#avisos-topo')).toBeHidden();
  await p2.close();
});

test('FUN-ST-02 menu Ações move para qualquer status; o status atual fica desativado', async ({ page }) => {
  seed({ notes: [{ title: 'Pular etapas' }, { title: 'Outra' }] });
  await openApp(page);
  await page.getByRole('button', { name: 'Ações da nota Pular etapas' }).click();
  await expect(page.getByRole('menuitem', { name: /^Mover para (Backlog|Em andamento|Bloqueado|Concluído)/ })).toHaveText([
    'Mover para Backlog (status atual)', 'Mover para Em andamento', 'Mover para Bloqueado', 'Mover para Concluído',
  ]);
  await expect(page.getByRole('menuitem', { name: 'Mover para Backlog (status atual)' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menuitem', { name: /^Voltar para/ })).toHaveCount(0);
  // Item desativado: Enter não faz nada e o menu continua aberto.
  await page.getByRole('menuitem', { name: 'Mover para Backlog (status atual)' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  // Direto de Backlog para Concluído, sem passar pelos outros.
  await page.getByRole('menuitem', { name: 'Mover para Concluído', exact: true }).click();
  await waitAnnouncement(page, 'Status atualizado para Concluído');
  await expect(page.locator('section.coluna-done a.cartao-titulo')).toHaveText(['Pular etapas']);
  await expect(page.locator('.aviso-desfazer')).toContainText('Status atualizado para Concluído.');
  await expectFocusText(page, 'Pular etapas');
  // Do Concluído direto para Bloqueado; o atual agora é Concluído.
  await page.getByRole('button', { name: 'Ações da nota Pular etapas' }).click();
  await expect(page.getByRole('menuitem', { name: 'Mover para Concluído (status atual)' })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('menuitem', { name: 'Mover para Bloqueado', exact: true }).click();
  await expect(page.locator('section.coluna-blocked a.cartao-titulo')).toHaveText(['Pular etapas']);
  // Ctrl+Z desfaz voltando para Concluído.
  await page.locator('h1').focus();
  await page.keyboard.press('Control+KeyZ');
  await waitAnnouncement(page, 'Status voltou para Concluído');
  await flushSave(page);
  expect(readData().notes.find((n) => n.title === 'Pular etapas').laneId).toBe('done');
});

test('FUN-DT-02 coluna Alterada em na Home, em Notas e na Busca, atualizada ao mudar a nota', async ({ page }) => {
  const at = Date.parse('2026-12-01T13:05:00');
  seed({ notes: [{ title: 'Antiga' }], now: at + 1000 });
  await openApp(page);
  const row = () => page.getByRole('row', { name: /Antiga/ });
  const cell = () => row().locator('td.col-data time');
  await expect(cell()).toHaveText(/^\d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}$/);
  const before = await cell().textContent();
  expect(before.startsWith('01/12/2026')).toBe(true);
  expect(await cell().getAttribute('datetime')).toMatch(/^2026-12-01T/);
  for (const r of ['#/notas', '#/busca?q=antiga']) {
    await page.goto(`/${r}`);
    await expect(page.getByRole('columnheader', { name: 'Alterada em' }).first()).toBeVisible();
    await expect(cell()).toHaveText(before);
  }
  // Mudar a nota atualiza a data na linha.
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Ações da nota Antiga' }).click();
  await page.getByRole('menuitem', { name: 'Mover para Em andamento', exact: true }).click();
  await expect(cell()).not.toHaveText(before);
  const today = new Date();
  const dd = String(today.getDate()).padStart(2, '0');
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  await expect(cell()).toHaveText(new RegExp(`^${dd}/${mm}/${today.getFullYear()} às`));
});

test('FUN-TF-01 tarefas na nota: Nova tarefa pelo botão, várias seguidas, marcar, F2, Delete com Desfazer e ordem', async ({ page }) => {
  seed({ notes: [{ title: 'Relatório mensal' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo', { hasText: 'Relatório mensal' }).click();
  const dlg = page.locator('dialog.janela-nota');
  await expect(dlg).toBeVisible();
  // Sem tarefas: a seção não aparece; o botão fica entre Inserir documento… e Mais ações.
  await expect(dlg.locator('section.tarefas')).toBeHidden();
  const order = await dlg.locator('.formulario-nota > .linha-botoes').first().locator('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.textContent.trim()));
  expect(order.slice(order.indexOf('Inserir documento…'), order.indexOf('Inserir documento…') + 5)).toEqual(['Inserir documento…', 'Linkar nota…', 'Nova tarefa', 'Novo comentário', 'Mais ações']);
  await dlg.getByRole('button', { name: 'Nova tarefa' }).click();
  const field = dlg.getByRole('textbox', { name: 'Nova tarefa' });
  await expect(field).toBeFocused();
  for (const t of ['Levantar números', 'Revisar com a squad', 'Enviar ao diretor']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
    await waitAnnouncement(page, `Tarefa incluída: ${t}`);
    await expect(dlg.getByRole('textbox', { name: 'Nova tarefa' })).toBeFocused();
  }
  await page.keyboard.press('Enter'); // vazio: fecha
  await expect(dlg.getByRole('button', { name: 'Nova tarefa' })).toBeFocused();
  await expect(dlg.getByRole('heading', { name: 'Tarefas, 0 de 3 concluídas' })).toBeVisible();
  // Marcar.
  await dlg.getByRole('checkbox', { name: 'Levantar números' }).check();
  await waitAnnouncement(page, 'Concluída: Levantar números');
  await expect(dlg.getByRole('heading', { name: 'Tarefas, 1 de 3 concluídas' })).toBeVisible();
  await expect(dlg.getByRole('checkbox', { name: 'Levantar números' })).toBeFocused();
  // F2 edita.
  await dlg.getByRole('checkbox', { name: 'Revisar com a squad' }).focus();
  await page.keyboard.press('F2');
  await expect(dlg.getByRole('textbox', { name: 'Editar tarefa 2' })).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Revisar com a squad CX');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Tarefa renomeada para Revisar com a squad CX');
  await expect(dlg.getByRole('checkbox', { name: 'Revisar com a squad CX' })).toBeFocused();
  // Ordem.
  await page.keyboard.press('Control+Shift+ArrowDown');
  await waitAnnouncement(page, 'Posição 3 de 3');
  await expect(dlg.locator('.lista-tarefas label')).toHaveText(['Levantar números', 'Enviar ao diretor', 'Revisar com a squad CX']);
  await expect(dlg.getByRole('checkbox', { name: 'Revisar com a squad CX' })).toBeFocused();
  // Delete com Desfazer.
  await page.keyboard.press('Delete');
  await waitAnnouncement(page, 'Tarefa excluída: Revisar com a squad CX. Ctrl+Z desfaz');
  await expect(dlg.locator('.lista-tarefas label')).toHaveText(['Levantar números', 'Enviar ao diretor']);
  await expect(dlg.getByRole('checkbox', { name: 'Enviar ao diretor' })).toBeFocused();
  await page.keyboard.press('Control+KeyZ');
  await waitAnnouncement(page, 'Tarefa Revisar com a squad CX voltou');
  await expect(dlg.locator('.lista-tarefas label')).toHaveText(['Levantar números', 'Enviar ao diretor', 'Revisar com a squad CX']);
  // Marcar todas: anúncio final.
  await dlg.getByRole('checkbox', { name: 'Enviar ao diretor' }).check();
  await dlg.getByRole('checkbox', { name: 'Revisar com a squad CX' }).check();
  await waitAnnouncement(page, 'Concluída: Revisar com a squad CX. Todas as tarefas concluídas');
  // Grava no .md, no padrão de tarefas do Markdown.
  await flushSave(page);
  const md = readNoteFile('Relatório mensal');
  expect(md).toMatch(/## Tarefas\n- \[x\] Levantar números\n- \[x\] Enviar ao diretor\n- \[x\] Revisar com a squad CX\n$/);
  // Na tabela, o progresso abaixo do título.
  await dlg.getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByRole('row', { name: /Relatório mensal/ }).locator('td.col-tarefas')).toHaveText('3 de 3');
});

test('FUN-TF-02 mover para Concluído com tarefas abertas pergunta, pelos quatro caminhos; Cancelar não muda nada; Ctrl+Z volta tudo', async ({ page }) => {
  const tasks = [{ text: 'Uma', done: true }, { text: 'Duas', done: false }, { text: 'Três', done: false }];
  seed({ notes: [{ title: 'Com tarefas', laneId: 'blocked', tasks }, { title: 'Sem tarefas', laneId: 'blocked' }] });
  await openApp(page);
  const row = () => page.getByRole('row', { name: /Com tarefas/ });
  await expect(row().locator('td.col-tarefas')).toHaveText('1 de 3');
  const ask = page.locator('dialog[open]', { has: page.getByRole('heading', { name: 'Concluir a nota com tarefas abertas?' }) });
  // 1) Menu Ações > Mover para Concluído > Cancelar.
  await page.getByRole('button', { name: 'Ações da nota Com tarefas' }).click();
  await page.getByRole('menuitem', { name: 'Mover para Concluído', exact: true }).click();
  await expect(ask).toBeVisible();
  await expect(ask.getByRole('listitem')).toHaveText(['Duas', 'Três']);
  await expect(ask.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await ask.getByRole('button', { name: 'Cancelar' }).click();
  await waitAnnouncement(page, 'Movimentação cancelada. A nota continua no mesmo status');
  await expect(page.locator('section.coluna-blocked a.cartao-titulo')).toContainText(['Com tarefas']);
  // 2) Alt+Shift+Seta para a direita > Esc cancela também.
  await page.locator('a.cartao-titulo', { hasText: 'Com tarefas' }).focus();
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await expect(ask).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  await expectFocusText(page, 'Com tarefas');
  // 3) Alt+Shift+Seta > Concluir as tarefas e mover.
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await ask.getByRole('button', { name: 'Concluir as tarefas e mover' }).click();
  await waitAnnouncement(page, 'Tarefas concluídas e status atualizado para Concluído');
  await expect(page.locator('section.coluna-done a.cartao-titulo')).toHaveText(['Com tarefas']);
  await expect(page.getByRole('row', { name: /Com tarefas/ }).locator('td.col-tarefas')).toHaveText('3 de 3');
  // Ctrl+Z volta status e tarefas juntos.
  await page.locator('main h1').focus();
  await page.keyboard.press('Control+KeyZ');
  await waitAnnouncement(page, 'Status voltou para Bloqueado e as tarefas foram reabertas');
  await expect(row().locator('td.col-tarefas')).toHaveText('1 de 3');
  // Nota sem tarefas: move direto, sem perguntar.
  await page.getByRole('button', { name: 'Ações da nota Sem tarefas' }).click();
  await page.getByRole('menuitem', { name: 'Mover para Concluído', exact: true }).click();
  await waitAnnouncement(page, 'Status atualizado para Concluído');
  await expect(ask).toHaveCount(0);
  // 4) Campo Status dentro da nota: Cancelar devolve o valor; Concluir move.
  await page.locator('a.cartao-titulo', { hasText: 'Com tarefas' }).click();
  const dlg = page.locator('dialog.janela-nota');
  const status = dlg.getByRole('combobox', { name: 'Status' });
  await status.selectOption({ label: 'Concluído' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Cancelar' }).click();
  await expect(status).toHaveValue('blocked');
  await expect(status).toBeFocused();
  await status.selectOption({ label: 'Concluído' });
  await ask.getByRole('button', { name: 'Concluir as tarefas e mover' }).click();
  await expect(status).toHaveValue('done');
  await expect(dlg.getByRole('heading', { name: 'Tarefas, 3 de 3 concluídas' })).toBeVisible();
  for (const name of ['Uma', 'Duas', 'Três']) await expect(dlg.getByRole('checkbox', { name })).toBeChecked();
  await flushSave(page);
  const n = readData().notes.find((x) => x.title === 'Com tarefas');
  expect(n.laneId).toBe('done');
});

test('FUN-TF-03 nota em Concluído: não desmarca tarefa; tarefa nova já entra marcada', async ({ page }) => {
  seed({ notes: [{ title: 'Pronta', laneId: 'done', tasks: [{ text: 'Feita', done: true }] }] });
  await openApp(page);
  await page.locator('a.cartao-titulo', { hasText: 'Pronta' }).click();
  const dlg = page.locator('dialog.janela-nota');
  const box = dlg.getByRole('checkbox', { name: 'Feita' });
  await box.focus();
  await page.keyboard.press('Space');
  await waitAnnouncement(page, 'A nota está em Concluído. Para desmarcar uma tarefa, mova a nota para outro status.');
  await expect(box).toBeChecked();
  await dlg.getByRole('button', { name: 'Nova tarefa' }).click();
  await page.keyboard.type('Registrar a entrega');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Tarefa incluída já concluída, porque a nota está em Concluído: Registrar a entrega');
  await expect(dlg.getByRole('checkbox', { name: 'Registrar a entrega' })).toBeChecked();
  await expect(dlg.getByRole('heading', { name: 'Tarefas, 2 de 2 concluídas' })).toBeVisible();
  await page.keyboard.press('Escape');
  // Em outro status, desmarca normalmente.
  await dlg.getByRole('combobox', { name: 'Status' }).selectOption({ label: 'Em andamento' });
  await box.uncheck();
  await waitAnnouncement(page, 'Reaberta: Feita');
});

test('FUN-TF-04 tarefa marcada por fora no .md aparece na ferramenta; a busca acha a nota pela tarefa', async ({ page }) => {
  seed({ notes: [{ title: 'Externa', tasks: [{ text: 'Ligar para o fornecedor', done: false }] }] });
  await openApp(page);
  await flushSave(page);
  const md = readNoteFile('Externa');
  expect(md).toContain('- [ ] Ligar para o fornecedor');
  writeNoteFile('Externa', md.replace('- [ ] Ligar', '- [x] Ligar'));
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(page.getByRole('row', { name: /Externa/ }).locator('td.col-tarefas')).toHaveText('1 de 1');
  await page.getByRole('searchbox', { name: 'Buscar notas' }).fill('fornecedor');
  await page.keyboard.press('Enter');
  await expect(page.locator('a.cartao-titulo', { hasText: 'Externa' })).toBeVisible();
});

/** "AAAA-MM-DD" a n dias de hoje, no fuso do computador. */
function dayFromToday(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const br = (k) => k.split('-').reverse().join('/');

test('FUN-VC-01 Mais ações > Vence em… define a data; seção Vencimento depois das Tarefas; alterar e remover', async ({ page }) => {
  seed({ notes: [{ title: 'Relatório', tasks: [{ text: 'Fazer', done: false }] }] });
  await openApp(page);
  await page.locator('a.cartao-titulo', { hasText: 'Relatório' }).click();
  const dlg = page.locator('dialog.janela-nota');
  await expect(dlg.getByRole('heading', { name: 'Vencimento' })).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: 'Vence em…' }).click();
  const ask = page.locator('dialog[open]', { has: page.getByRole('heading', { name: 'Vence em' }) });
  const field = ask.getByLabel('Data de vencimento da nota Relatório');
  await expect(field).toBeFocused();
  // Sem data: erro ligado ao campo.
  await ask.getByRole('button', { name: 'Salvar' }).click();
  await expect(ask.locator('.erro-campo')).toHaveText('Escolha a data de vencimento.');
  await field.fill(dayFromToday(1));
  await ask.getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, `Vencimento definido para ${br(dayFromToday(1))}. Vence amanhã (${br(dayFromToday(1))})`);
  // Seção Vencimento logo depois das Tarefas.
  const order = await dlg.locator('section.tarefas, section.vencimento').evaluateAll((els) => els.map((e) => e.className));
  expect(order).toEqual(['tarefas', 'vencimento']);
  await expect(dlg.locator('section.vencimento')).toContainText(`Vence amanhã, ${br(dayFromToday(1))}`);
  await expect(dlg.getByRole('button', { name: 'Alterar data…' })).toBeFocused();
  // Alterar pela seção.
  await dlg.getByRole('button', { name: 'Alterar data…' }).click();
  await ask.getByLabel('Data de vencimento da nota Relatório').fill(dayFromToday(-2));
  await ask.getByRole('button', { name: 'Salvar' }).click();
  await expect(dlg.locator('section.vencimento')).toContainText(`Atrasada há 2 dias, ${br(dayFromToday(-2))}`);
  await flushSave(page);
  expect(readNoteFile('Relatório')).toContain(`vence_em: ${dayFromToday(-2)}`);
  // Remover pela seção: ela some, o foco vai para Mais ações e o arquivo perde a linha vence_em.
  await dlg.getByRole('button', { name: 'Remover data' }).click();
  await waitAnnouncement(page, 'Data de vencimento removida. Ctrl+Z desfaz');
  await expect(dlg.locator('section.vencimento')).toBeHidden();
  await expect(dlg.getByRole('button', { name: 'Mais ações' })).toBeFocused();
  await flushSave(page);
  expect(readNoteFile('Relatório')).not.toContain('vence_em');
  // Remover também pela janela (botão Remover data só aparece quando há data).
  await dlg.getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: 'Vence em…' }).click();
  await expect(ask.getByRole('button', { name: 'Remover data' })).toHaveCount(0);
  await ask.getByRole('button', { name: 'Cancelar' }).click();
});

test('FUN-VC-02 vencimento escrito nas tabelas da Home, de Notas e da Busca', async ({ page }) => {
  seed({ notes: [
    { title: 'Atrasada', dueDate: dayFromToday(-3) }, { title: 'Hoje', dueDate: dayFromToday(0), laneId: 'inprogress' },
    { title: 'Daqui a 5', dueDate: dayFromToday(5) }, { title: 'Longe', dueDate: dayFromToday(30) },
    { title: 'Feita', dueDate: dayFromToday(-10), laneId: 'done' }, { title: 'Sem data' },
  ] });
  await openApp(page);
  const line = (title) => page.locator('.board section.coluna').getByRole('row', { name: new RegExp(`^${title}`) }).locator('.cartao-vencimento');
  await expect(line('Atrasada')).toHaveText(`Atrasada há 3 dias, ${br(dayFromToday(-3))}`);
  await expect(line('Hoje')).toHaveText(`Vence hoje, ${br(dayFromToday(0))}`);
  await expect(line('Daqui a 5')).toHaveText(`Vence em 5 dias, ${br(dayFromToday(5))}`);
  await expect(line('Longe')).toHaveText(`Vence em 30 dias, ${br(dayFromToday(30))}`);
  await expect(line('Feita')).toHaveText(br(dayFromToday(-10)));
  await expect(page.getByRole('row', { name: /^Sem data/ }).locator('.cartao-vencimento')).toHaveCount(0);
  // O vencimento está na coluna dele, e não junto do título.
  await expect(page.locator('section.coluna-todo').getByRole('rowheader', { name: 'Atrasada', exact: true })).toHaveCount(1);
  await expect(page.locator('section.coluna-todo').getByRole('cell', { name: /^Atrasada há 3 dias/ })).toHaveCount(1);
  for (const r of ['#/notas', '#/busca?q=atrasada']) {
    await page.goto(`/${r}`);
    await expect(page.getByRole('row', { name: /^Atrasada/ }).locator('.cartao-vencimento').first()).toHaveText(`Atrasada há 3 dias, ${br(dayFromToday(-3))}`);
  }
});

test('FUN-VC-03 cartão "Atrasadas e próximos 7 dias" leva o foco à lista, sem as concluídas', async ({ page }) => {
  seed({ notes: [
    { title: 'Atrasada', dueDate: dayFromToday(-1) }, { title: 'Sete dias', dueDate: dayFromToday(7), laneId: 'blocked' },
    { title: 'Oito dias', dueDate: dayFromToday(8) }, { title: 'Concluída atrasada', dueDate: dayFromToday(-5), laneId: 'done' },
    { title: 'Sem data' },
  ] });
  await openApp(page);
  const card = page.getByRole('button', { name: 'Atrasadas e próximos 7 dias, 2 notas', exact: true });
  await expect(card).toBeVisible();
  await card.click();
  await expect(page.locator('#vencimentos')).toBeFocused();
  await expect(page.locator('#vencimentos')).toHaveText('Atrasadas e próximos 7 dias, 2 notas');
  await expect(page.locator('section.coluna-vencimentos a.cartao-titulo')).toHaveText(['Atrasada', 'Sete dias']);
  expect(await page.locator('section.coluna-vencimentos').textContent()).not.toContain('null');
  // Concluir a atrasada tira ela da lista e do cartão.
  await page.getByRole('button', { name: 'Ações da nota Atrasada' }).first().click();
  await page.getByRole('menuitem', { name: 'Mover para Concluído', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Atrasadas e próximos 7 dias, 1 nota', exact: true })).toBeVisible();
  await expect(page.locator('section.coluna-vencimentos a.cartao-titulo')).toHaveText(['Sete dias']);
});

test('FUN-VC-04 sem atrasadas: cartão avisa e a lista não aparece; data alterada por fora aparece; Ordem por vencimento', async ({ page }) => {
  seed({ notes: [{ title: 'Primeira', dueDate: dayFromToday(20) }, { title: 'Segunda', dueDate: dayFromToday(10) }, { title: 'Terceira' }] });
  await openApp(page);
  await expect(page.locator('section.coluna-vencimentos')).toBeHidden();
  await page.getByRole('button', { name: 'Atrasadas e próximos 7 dias, 0 notas', exact: true }).click();
  await waitAnnouncement(page, 'Nenhuma nota atrasada ou a vencer nos próximos 7 dias');
  // Ordem "Vencimento mais próximo": sem data no fim.
  await page.getByRole('combobox', { name: 'Ordem' }).selectOption({ label: 'Vencimento mais próximo' });
  await expect(page.locator('section.coluna-todo a.cartao-titulo')).toHaveText(['Segunda', 'Primeira', 'Terceira']);
  // Data mudada por fora no .md.
  await flushSave(page);
  const md = readNoteFile('Primeira');
  writeNoteFile('Primeira', md.replace(`vence_em: ${dayFromToday(20)}`, `vence_em: ${dayFromToday(2)}`));
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(page.getByRole('button', { name: 'Atrasadas e próximos 7 dias, 1 nota', exact: true })).toBeVisible();
  await expect(page.locator('section.coluna-vencimentos a.cartao-titulo')).toHaveText(['Primeira']);
  await expect(page.locator('section.coluna-todo a.cartao-titulo')).toHaveText(['Primeira', 'Segunda', 'Terceira']);
});

// ---- notas fixadas na Home ---------------------------------------------------------------------

const pinnedLinks = (page) => page.locator('section.fixadas a.fixada-link');

test('FUN-FX-01 fixar pela nota (Mais ações) e pelo menu Ações; seção Fixadas acima dos cartões', async ({ page }) => {
  seed({ notebooks: [{ id: 'nb1', name: 'Site' }], notes: [{ title: 'Contatos', notebookId: 'nb1' }, { title: 'Senhas do Wi-Fi não' }, { title: 'Roteiro' }] });
  await openApp(page);
  await expect(page.locator('section.fixadas')).toBeHidden();
  // Pela nota.
  await page.locator('a.cartao-titulo', { hasText: 'Contatos' }).click();
  const dlg = page.locator('dialog.janela-nota');
  await dlg.getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: 'Fixar na Home' }).click();
  await waitAnnouncement(page, 'Fixada na Home: Contatos. 1 de 10 fixadas');
  await dlg.getByRole('button', { name: 'Mais ações' }).click();
  await expect(page.getByRole('menuitem', { name: 'Desafixar da Home' })).toBeVisible();
  await page.keyboard.press('Escape');
  await closeNote(page);
  // Pelo menu Ações da tabela.
  await page.getByRole('button', { name: 'Ações da nota Roteiro' }).click();
  await page.getByRole('menuitem', { name: 'Fixar na Home' }).click();
  await waitAnnouncement(page, 'Fixada na Home: Roteiro. 2 de 10 fixadas');
  await expect(page.getByRole('heading', { name: 'Fixadas, 2 notas', level: 2 })).toBeVisible();
  await expect(pinnedLinks(page)).toHaveText(['Contatos', 'Roteiro']);
  await expect(page.locator('section.fixadas .fixada-local')).toHaveText(['Caderno Site', 'Nota solta']);
  // A seção vem antes dos cartões de resumo.
  const order = await page.locator('section.fixadas, ul.cartoes-resumo').evaluateAll((els) => els.map((e) => e.className));
  expect(order).toEqual(['fixadas', 'cartoes-resumo']);
  // Marcador "Fixada na Home" na tabela; o link abre a nota.
  await expect(page.locator('section.coluna-todo tr', { hasText: 'Contatos' }).locator('.cartao-fixada')).toHaveText(/Fixada na Home/);
  await flushSave(page);
  expect(readFileSync(path.join(VAULT_DIR, 'Site', 'Contatos.md'), 'utf8')).toContain('fixada: 1');
  expect(readNoteFile('Roteiro')).toContain('fixada: 2');
  expect(readNoteFile('Senhas do Wi-Fi não')).not.toContain('fixada');
  await pinnedLinks(page).first().click();
  await expect(dlg.getByLabel('Título')).toHaveValue('Contatos');
});

test('FUN-FX-02 mudar a ordem das fixadas (Ctrl+Shift+Setas e menu) e desafixar', async ({ page }) => {
  seed({ notes: [{ title: 'Um', pinned: 1 }, { title: 'Dois', pinned: 2 }, { title: 'Três', pinned: 3 }] });
  await openApp(page);
  await expect(pinnedLinks(page)).toHaveText(['Um', 'Dois', 'Três']);
  await pinnedLinks(page).nth(2).focus();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Posição 2 de 3');
  await expect(pinnedLinks(page)).toHaveText(['Um', 'Três', 'Dois']);
  await expect(pinnedLinks(page).nth(1)).toBeFocused();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await page.keyboard.press('Control+Shift+ArrowUp');
  await waitAnnouncement(page, 'Já é a primeira fixada');
  await expect(pinnedLinks(page)).toHaveText(['Três', 'Um', 'Dois']);
  // Pelo menu "…": Subir desativado na primeira; Descer.
  await page.getByRole('button', { name: 'Ações da fixada Três' }).click();
  await expect(page.getByRole('menuitem', { name: 'Subir uma posição' })).toBeDisabled();
  await page.getByRole('menuitem', { name: 'Descer uma posição' }).click();
  await waitAnnouncement(page, 'Posição 2 de 3');
  await expect(pinnedLinks(page)).toHaveText(['Um', 'Três', 'Dois']);
  // Desafixar: foco vai para a próxima; Desfazer devolve.
  await page.getByRole('button', { name: 'Ações da fixada Três' }).click();
  await page.getByRole('menuitem', { name: 'Desafixar da Home' }).click();
  await waitAnnouncement(page, 'Desafixada da Home: Três');
  await expect(pinnedLinks(page)).toHaveText(['Um', 'Dois']);
  await expect(pinnedLinks(page).nth(1)).toBeFocused();
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(pinnedLinks(page)).toHaveText(['Um', 'Três', 'Dois']);
  // Desafixar todas: a seção some.
  for (const t of ['Um', 'Três', 'Dois']) {
    await page.getByRole('button', { name: `Ações da fixada ${t}` }).click();
    await page.getByRole('menuitem', { name: 'Desafixar da Home' }).click();
  }
  await expect(page.locator('section.fixadas')).toBeHidden();
  await flushSave(page);
  expect(readNoteFile('Um')).not.toContain('fixada');
});

test('FUN-FX-03 limite de 10 fixadas com aviso', async ({ page }) => {
  seed({ notes: [...Array.from({ length: 10 }, (_, i) => ({ title: `F${i + 1}`, pinned: i + 1 })), { title: 'Extra' }] });
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'Fixadas, 10 notas', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: 'Ações da nota Extra' }).click();
  await page.getByRole('menuitem', { name: 'Fixar na Home' }).click();
  await waitAnnouncement(page, 'Já há 10 notas fixadas, o máximo. Desafixe uma antes de fixar outra.');
  await expect(pinnedLinks(page)).toHaveCount(10);
  await page.getByRole('button', { name: 'Ações da fixada F4' }).click();
  await page.getByRole('menuitem', { name: 'Desafixar da Home' }).click();
  await page.getByRole('button', { name: 'Ações da nota Extra' }).click();
  await page.getByRole('menuitem', { name: 'Fixar na Home' }).click();
  await waitAnnouncement(page, 'Fixada na Home: Extra. 10 de 10 fixadas');
  await expect(pinnedLinks(page).last()).toHaveText('Extra');
});

test('FUN-FX-04 item Notas fixadas na árvore de Notas e na janela Mostrar…', async ({ page }) => {
  seed({ notes: [{ title: 'Solta A', pinned: 2 }, { title: 'Solta B' }, { title: 'Solta C', pinned: 1 }] });
  await openApp(page);
  await page.getByRole('button', { name: 'Mostrar…' }).click();
  await page.getByRole('treeitem', { name: /Notas fixadas/ }).click();
  await expect(page.locator('#filtro-atual')).toHaveText('Mostrando: Notas fixadas');
  await expect(page.locator('section.coluna-todo a.cartao-titulo')).toHaveText(['Solta C', 'Solta A']);
  await page.goto('/#/notas');
  await page.getByRole('treeitem', { name: /Notas fixadas/ }).click();
  await expect(page.locator('main a.cartao-titulo')).toHaveText(['Solta C', 'Solta A']);
});

test('FUN-FX-05 nota fixada por fora no .md aparece na Home (outro computador)', async ({ page }) => {
  seed({ notes: [{ title: 'Agenda' }, { title: 'Leituras' }] });
  await openApp(page);
  await flushSave(page);
  writeNoteFile('Leituras', readNoteFile('Leituras').replace(/\nverificacao:/, '\nfixada: 1\nverificacao:'));
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(page.getByRole('heading', { name: 'Fixadas, 1 nota', level: 2 })).toBeVisible();
  await expect(pinnedLinks(page)).toHaveText(['Leituras']);
  await flushSave(page);
  await page.waitForTimeout(1100); // outra alteração, um segundo depois
  writeNoteFile('Leituras', readNoteFile('Leituras').replace('fixada: 1\n', ''));
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(page.locator('section.fixadas')).toBeHidden();
});
