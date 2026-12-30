// Projetos (FUN-PJ-xx): cadastro, lista com filtros, status, releases e sprints, página do
// projeto, atalho e Criar…, gravação em projetos/ e edição por fora.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { resetData, seed, openApp, waitAnnouncement, flushSave, readProjectsData, PROJECTS_DIR } from '../helpers.mjs';

test.beforeEach(() => resetData());
const dlg = (page) => page.locator('dialog[open]');
const rowOf = (page, title) => page.locator('table.tabela-projetos tbody tr', { has: page.locator('th a', { hasText: title }) });
const titles = (page) => page.locator('table.tabela-projetos tbody th a').allTextContents();

async function base(page) {
  await page.evaluate(() => {
    const s = window.__nww.store;
    s.createSquad({ name: 'CX Analytics', newChildren: [] });
    s.createSquad({ name: 'Pesquisa Core', newChildren: [] });
    s.createSquad({ name: 'CX RAIOS', newChildren: [] });
    s.createPerson({ name: 'Ana Souza', squad: 'CX Analytics', papel: 'Tech Lead' });
    s.createMilestone('releases', { name: '2027.1' });
    s.createMilestone('releases', { name: '2027.2' });
    s.createMilestone('sprints', { name: 'Sprint 12' });
  });
}

test('FUN-PJ-01 cadastrar ideia com todos os campos e com só o título; título obrigatório; Alterar (F2); Desfazer', async ({ page }) => {
  seed({ notebooks: [{ id: 'nb1', name: 'Portal' }, { id: 'nb2', name: 'Outro' }] });
  await openApp(page, '/#/projetos');
  await base(page);
  await page.goto('/#/projetos');
  await expect(page.locator('main .vazio')).toHaveText('Nenhuma ideia ou projeto cadastrado. Use Nova ideia ou projeto.');
  await page.getByRole('button', { name: 'Nova ideia ou projeto' }).click();
  await expect(dlg(page).locator('h2')).toHaveText('Nova ideia ou projeto');
  await expect(dlg(page).getByLabel('Título (obrigatório)')).toBeFocused();
  // Título vazio: erro no campo, nada salvo.
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(dlg(page).locator('.erro-campo:not([hidden])')).toHaveText(/Digite o título da ideia ou projeto/);
  await expect(dlg(page).getByLabel('Título (obrigatório)')).toHaveAttribute('aria-invalid', 'true');
  await expect(dlg(page).getByLabel('Título (obrigatório)')).toBeFocused();
  // Todos os campos.
  await dlg(page).getByLabel('Título (obrigatório)').fill('Portal do cliente');
  await dlg(page).getByLabel('Descrição').fill('## Objetivo\n\nMedir **NPS** no app.');
  await dlg(page).getByLabel('Status').selectOption({ label: 'Em andamento' });
  await dlg(page).getByLabel('Prioridade').selectOption({ label: 'Alta' });
  await dlg(page).getByLabel('Esforço').selectOption({ label: 'Baixo' });
  await dlg(page).getByLabel('Impacto').selectOption({ label: 'Alto' });
  await expect(dlg(page).getByLabel('Release alvo').locator('option')).toHaveText(['Sem release', '2027.1', '2027.2']);
  await dlg(page).getByLabel('Release alvo').selectOption('2027.1');
  // Nova sprint sem sair da janela: já vem escolhida.
  await dlg(page).getByRole('button', { name: 'Nova sprint…' }).click();
  await page.locator('dialog[open]').last().getByLabel('Nome (obrigatório)').fill('Sprint 13');
  await page.locator('dialog[open]').last().getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Sprint Sprint 13 criada');
  await expect(dlg(page).getByLabel('Sprint', { exact: true })).toHaveValue('Sprint 13');
  await expect(dlg(page).getByLabel('Sprint', { exact: true })).toBeFocused();
  // Mais de um squad.
  await dlg(page).getByRole('checkbox', { name: 'CX Analytics' }).check();
  await dlg(page).getByRole('checkbox', { name: 'Pesquisa Core' }).check();
  await dlg(page).getByRole('checkbox', { name: 'Portal' }).check();
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Ideia cadastrada: Portal do cliente');
  await expect(rowOf(page, 'Portal do cliente').locator('td')).toHaveText(['Em andamento', 'Alta', 'Baixo', 'Alto', 'CX Analytics, Pesquisa Core', '2027.1', 'Sprint 13', '1', '']);
  await expect(page.getByRole('link', { name: 'Portal do cliente' })).toBeFocused();
  // Só o título: padrões (Backlog, Média, Médio, Médio, sem release/sprint/squad).
  await page.getByRole('button', { name: 'Nova ideia ou projeto' }).click();
  await dlg(page).getByLabel('Título (obrigatório)').fill('Ideia solta');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Ideia cadastrada: Ideia solta');
  await expect(rowOf(page, 'Ideia solta').locator('td')).toHaveText(['Backlog', 'Média', 'Médio', 'Médio', '—', '—', '—', '0', '']);
  // F2 na linha abre Alterar, preenchido.
  await page.getByRole('link', { name: 'Ideia solta' }).focus();
  await page.keyboard.press('F2');
  await expect(dlg(page).locator('h2')).toHaveText('Alterar Ideia solta');
  await expect(dlg(page).getByLabel('Título (obrigatório)')).toHaveValue('Ideia solta');
  await dlg(page).getByLabel('Prioridade').selectOption({ label: 'Baixa' });
  await dlg(page).getByLabel('Título (obrigatório)').fill('Ideia de pesquisa');
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Ideia de pesquisa salvo');
  await expect(rowOf(page, 'Ideia de pesquisa').locator('td').nth(1)).toHaveText('Baixa');
  // Cancelar não salva nada.
  await page.getByRole('link', { name: 'Ideia de pesquisa' }).focus();
  await page.keyboard.press('F2');
  await dlg(page).getByLabel('Título (obrigatório)').fill('Não salvar');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Ideia de pesquisa' })).toBeVisible();
  // Desfazer pela tecla da ferramenta: volta a prioridade e o título.
  await page.evaluate(() => window.__nww.store.undo());
  await expect(page.getByRole('link', { name: 'Ideia solta' })).toBeVisible();
  // Gravado em projetos/.
  await flushSave(page);
  const disk = readProjectsData();
  const p = disk.data.projects.find((x) => x.title === 'Portal do cliente');
  expect([p.laneId, p.priority, p.effort, p.impact, p.release, p.sprint]).toEqual(['inprogress', 'high', 'low', 'high', '2027.1', 'Sprint 13']);
  expect(p.squads).toEqual(['CX Analytics', 'Pesquisa Core']);
  expect(p.notebookIds).toEqual(['nb1']);
  expect(disk.data.sprints.map((x) => x.name).sort()).toEqual(['Sprint 12', 'Sprint 13']);
  expect(disk.files).toContain('Portal do cliente/_projeto.md');
});

test('FUN-PJ-02 filtros sozinhos e combinados, cartões de status, legenda, busca e Limpar filtros; ficam lembrados', async ({ page }) => {
  await openApp(page, '/#/projetos');
  await base(page);
  await page.evaluate(() => {
    const s = window.__nww.store;
    const mk = (title, f) => s.createProject({ title, ...f });
    mk('Zeta baixa', { priority: 'low', squads: ['CX RAIOS'] });
    mk('Alfa média', { release: '2027.1', sprint: 'Sprint 12' });
    mk('Beta alta', { priority: 'high', squads: ['CX Analytics', 'CX RAIOS'], release: '2027.1', laneId: 'inprogress' });
    mk('Gama alta', { priority: 'high', laneId: 'blocked' });
    mk('Delta concluída', { laneId: 'done' });
  });
  await page.goto('/#/projetos');
  await expect.poll(() => titles(page)).toEqual(['Beta alta', 'Gama alta', 'Alfa média', 'Zeta baixa']);
  await expect(page.locator('table.tabela-projetos caption')).toHaveText('Projetos ativos, 4');
  await expect(page.locator('.cartoes-projetos .cartao-resumo')).toHaveText([/Backlog.*2 projetos/, /Em andamento.*1 projeto/, /Bloqueado.*1 projeto/, /Concluído.*0 projetos/]);
  // Squad: um projeto com dois squads aparece nos dois.
  await page.getByLabel('Squad').selectOption('CX RAIOS');
  await waitAnnouncement(page, 'Projetos ativos do squad CX RAIOS, 2');
  await expect.poll(() => titles(page)).toEqual(['Beta alta', 'Zeta baixa']);
  await page.getByLabel('Prioridade').selectOption({ label: 'Alta' });
  await expect(page.locator('table.tabela-projetos caption')).toHaveText('Projetos ativos de prioridade alta do squad CX RAIOS, 1');
  await page.getByLabel('Release').selectOption('2027.1');
  await expect.poll(() => titles(page)).toEqual(['Beta alta']);
  // Limpar filtros.
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await waitAnnouncement(page, 'Filtros limpos. Projetos ativos, 4');
  await expect(page.getByRole('button', { name: 'Limpar filtros' })).toBeFocused();
  // Cartão aplica o status (e desmarca no segundo toque).
  await page.locator('.cartao-resumo-blocked').click();
  await expect(page.locator('.cartao-resumo-blocked')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => titles(page)).toEqual(['Gama alta']);
  await page.locator('.cartao-resumo-blocked').click();
  await expect.poll(() => titles(page)).toHaveLength(4);
  // Concluídos e Sprint "Sem sprint".
  await page.getByLabel('Mostrar').selectOption({ label: 'Concluídos' });
  await expect.poll(() => titles(page)).toEqual(['Delta concluída']);
  await page.getByLabel('Mostrar').selectOption({ label: 'Todos' });
  await page.getByLabel('Sprint').selectOption({ label: 'Sem sprint' });
  await expect.poll(() => titles(page)).toEqual(['Beta alta', 'Gama alta', 'Delta concluída', 'Zeta baixa']);
  // Busca no título (sem acento) e lembrar os filtros ao voltar à tela.
  await page.getByLabel('Buscar no título').fill('concluida');
  await expect.poll(() => titles(page)).toEqual(['Delta concluída']);
  await page.goto('/#/');
  await page.goto('/#/projetos');
  await expect(page.getByLabel('Buscar no título')).toHaveValue('concluida');
  await expect(page.getByLabel('Mostrar')).toHaveValue('all');
  await expect.poll(() => titles(page)).toEqual(['Delta concluída']);
});

test('FUN-PJ-03 mudar status pela página e pelo menu Ações; arquivar e reativar; Desfazer', async ({ page }) => {
  await openApp(page, '/#/projetos');
  await page.evaluate(() => { const s = window.__nww.store; s.createProject({ title: 'Portal' }); s.createProject({ title: 'App' }); });
  await page.goto('/#/projetos');
  // Pelo menu Ações da tabela.
  await page.getByRole('button', { name: 'Ações do projeto Portal' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Abrir', 'Alterar…', 'Mover para Em andamento', 'Mover para Bloqueado', 'Mover para Concluído', 'Vincular cadernos…', 'Arquivar']);
  await page.getByRole('menuitem', { name: 'Mover para Em andamento' }).click();
  await waitAnnouncement(page, 'Portal: Em andamento');
  await expect(rowOf(page, 'Portal').locator('td').first()).toHaveText('Em andamento');
  // Concluído some dos ativos; o foco vai para a linha que ficou.
  await page.getByRole('button', { name: 'Ações do projeto Portal' }).click();
  await page.getByRole('menuitem', { name: 'Mover para Concluído' }).click();
  await expect.poll(() => titles(page)).toEqual(['App']);
  await expect(page.getByRole('link', { name: 'App' })).toBeFocused();
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect.poll(() => titles(page)).toEqual(['App', 'Portal']);
  // Delete na linha arquiva (sem pergunta) e Desfazer reativa.
  await page.getByRole('link', { name: 'App' }).focus();
  await page.keyboard.press('Delete');
  await waitAnnouncement(page, 'App arquivado');
  await expect.poll(() => titles(page)).toEqual(['Portal']);
  await page.getByLabel('Mostrar').selectOption({ label: 'Arquivados' });
  await expect.poll(() => titles(page)).toEqual(['App']);
  await page.getByRole('button', { name: 'Ações do projeto App' }).click();
  await page.getByRole('menuitem', { name: 'Reativar' }).click();
  await waitAnnouncement(page, 'App reativado');
  // Pela página do projeto: Mover para…
  await page.getByLabel('Mostrar').selectOption({ label: 'Ativos' });
  await page.getByRole('link', { name: 'Portal' }).click();
  await expect(page.locator('h1')).toHaveText('Portal');
  await expect(page.getByRole('group', { name: 'Mover para' }).getByRole('button')).toHaveText(['Backlog', 'Bloqueado', 'Concluído']);
  await page.getByRole('group', { name: 'Mover para' }).getByRole('button', { name: 'Bloqueado' }).click();
  await waitAnnouncement(page, 'Status: Bloqueado');
  await expect(page.locator('.cadastro dd').first()).toHaveText('Bloqueado');
  await expect(page.getByRole('group', { name: 'Mover para' }).getByRole('button').first()).toBeFocused();
  await page.getByRole('group', { name: 'Mover para' }).getByRole('button', { name: 'Concluído' }).click();
  await expect(page.locator('.cartao-data')).toHaveText(/concluído/);
  await page.getByRole('button', { name: 'Arquivar' }).click();
  await expect(page.locator('.aviso-arquivada')).toHaveText('Projeto arquivado');
  await page.getByRole('button', { name: 'Reativar' }).click();
  await expect(page.locator('.aviso-arquivada')).toBeHidden();
});

test('FUN-PJ-04 telas Releases e Sprints: criar, repetido, renomear (leva aos projetos), excluir com pergunta e Desfazer, acordeão com os projetos', async ({ page }) => {
  await openApp(page, '/#/projetos');
  await page.evaluate(() => window.__nww.store.createProject({ title: 'Portal', release: '2027.1' }));
  await page.goto('/#/projetos');
  await page.getByRole('link', { name: 'Releases (1)' }).click();
  await expect(page.locator('h1')).toHaveText('Releases');
  await page.getByRole('button', { name: 'Nova release' }).click();
  await dlg(page).getByLabel('Nome (obrigatório)').fill('2027.2');
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Release 2027.2 criada');
  await page.getByRole('button', { name: 'Nova release' }).click();
  await dlg(page).getByLabel('Nome (obrigatório)').fill(' 2027.2 ');
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'A release 2027.2 já existe');
  await expect(page.locator('tbody th')).toHaveText(['2027.1', '2027.2']);
  // Acordeão: 1 projeto na 2027.1.
  const summary = page.locator('tbody tr', { has: page.locator('th', { hasText: '2027.1' }) }).locator('summary');
  await expect(summary).toHaveText('1 projeto na release 2027.1');
  await summary.click();
  await expect(page.locator('.lista-acordeao a')).toHaveText(['Portal']);
  // Renomear leva o nome novo ao projeto.
  await page.getByRole('button', { name: 'Alterar release 2027.1' }).click();
  await dlg(page).getByLabel('Nome (obrigatório)').fill('Release de março');
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, 'Release Release de março salva; 1 projeto atualizado');
  expect(await page.evaluate(() => window.__nww.store.projects[0].release)).toBe('Release de março');
  // Excluir pergunta; o projeto fica com o texto; Desfazer devolve.
  await page.getByRole('button', { name: 'Excluir release Release de março' }).click();
  await expect(dlg(page)).toContainText('1 projeto continua com o texto “Release de março”');
  await dlg(page).getByRole('button', { name: 'Excluir' }).click();
  await waitAnnouncement(page, 'Release Release de março excluída');
  await expect(page.locator('tbody th')).toHaveText(['2027.2']);
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('tbody th')).toHaveText(['2027.2', 'Release de março']);
  // Sprints: mesma tela; F2 e Delete na linha.
  await page.goto('/#/projetos/sprints');
  await expect(page.locator('main .vazio')).toHaveText('Nenhuma sprint cadastrada. Use Nova sprint.');
  await page.getByRole('button', { name: 'Nova sprint' }).click();
  await dlg(page).getByLabel('Nome (obrigatório)').fill('Sprint 1');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Alterar sprint Sprint 1' })).toBeFocused();
  await page.keyboard.press('F2');
  await expect(dlg(page).locator('h2')).toHaveText('Alterar sprint Sprint 1');
  await page.keyboard.press('Escape');
});

test('FUN-PJ-05 página do projeto: squads com as pessoas, cadernos vinculados, notas dos cadernos por status e anotações', async ({ page }) => {
  seed({ notebooks: [{ id: 'nb1', name: 'Portal' }, { id: 'nb2', name: 'Pesquisa' }], notes: [{ title: 'Levantar métricas', notebookId: 'nb1', laneId: 'inprogress' }, { title: 'Desenhar telas', notebookId: 'nb1' }, { title: 'Roteiro', notebookId: 'nb2' }, { title: 'Fora do projeto' }] });
  await openApp(page, '/#/projetos');
  await base(page);
  const id = await page.evaluate(() => window.__nww.store.createProject({ title: 'Portal do cliente', squads: ['CX Analytics', 'Pesquisa Core'], notebookIds: ['nb1'] }).project.id);
  await page.goto(`/#/projetos/${id}`);
  await expect(page.locator('h1')).toHaveText('Portal do cliente');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Cadastro', 'Squads (2)', 'Cadernos vinculados', 'Notas dos cadernos (2)', 'Anotações (0)']);
  // Squads: o acordeão com as pessoas do squad.
  await page.locator('.squad-projeto summary').click();
  await expect(page.locator('.squad-projeto .lista-acordeao')).toContainText('Ana Souza');
  await expect(page.locator('.squad-projeto').nth(1)).toContainText('sem pessoas cadastradas');
  // Notas dos cadernos por status.
  await expect(page.getByRole('heading', { level: 3, name: /Backlog, 1 nota|Em andamento, 1 nota/ })).toHaveCount(2);
  await expect(page.locator('#projeto-notas ~ * a.cartao-titulo, section[aria-labelledby="projeto-notas"] a.cartao-titulo')).toHaveText(['Desenhar telas', 'Levantar métricas']);
  // Vincular mais um caderno: as notas dele entram.
  await page.getByRole('button', { name: 'Vincular cadernos…' }).click();
  await dlg(page).getByRole('checkbox', { name: 'Pesquisa' }).check();
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await waitAnnouncement(page, '1 caderno vinculado');
  await expect(page.getByRole('heading', { name: 'Notas dos cadernos (3)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vincular cadernos…' })).toBeFocused();
  // Desvincular com Desfazer.
  await page.getByRole('button', { name: 'Desvincular Pesquisa' }).click();
  await waitAnnouncement(page, 'Pesquisa desvinculado');
  await expect(page.getByRole('heading', { name: 'Notas dos cadernos (2)' })).toBeVisible();
  // Anotações: nova, salva sozinha, Esc salva e fecha; excluir com pergunta.
  await page.getByRole('button', { name: 'Nova anotação' }).click();
  await expect(dlg(page).getByLabel('Texto')).toBeFocused();
  await dlg(page).getByLabel('Texto').fill('Decisão: usar o **SDK** de pesquisa.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Anotações (1)' })).toBeVisible();
  await expect(page.locator('article.anotacao')).toContainText('Decisão: usar o SDK de pesquisa.');
  await expect(page.locator('article.anotacao strong')).toHaveText('SDK');
  await page.getByRole('button', { name: /^Excluir anotação de/ }).click();
  await dlg(page).getByRole('button', { name: 'Excluir' }).click();
  await expect(page.getByRole('heading', { name: 'Anotações (0)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nova anotação' })).toBeFocused();
  // Na Lixeira, a anotação do projeto pode voltar.
  await page.evaluate(() => window.__nww.store.undo());
  await expect(page.getByRole('heading', { name: 'Anotações (1)' })).toBeVisible();
  // F2 na página abre Alterar.
  await page.locator('h1').focus();
  await page.keyboard.press('F2');
  await expect(dlg(page).locator('h2')).toHaveText('Alterar Portal do cliente');
  await page.keyboard.press('Escape');
});

test('FUN-PJ-06 Alt+Shift+J, item Projetos no menu e Criar… > Ideia ou projeto… de qualquer tela', async ({ page }) => {
  seed({ notes: [{ title: 'Uma nota' }] });
  await openApp(page);
  await expect(page.locator('#navegacao a')).toHaveText(['Home', 'Notas', 'Pessoas', 'Projetos', 'Lixeira', 'Configurações']);
  await page.keyboard.press('Alt+Shift+KeyJ');
  await expect(page.locator('h1')).toHaveText('Projetos');
  await expect(page.locator('#navegacao a[data-rota="projetos"]')).toHaveAttribute('aria-current', 'page');
  for (const route of ['#/', '#/notas', '#/pessoas', '#/lixeira']) {
    await page.goto(`/${route}`);
    await page.locator('header').getByRole('button', { name: 'Criar…' }).click();
    await expect(page.getByRole('menuitem', { name: 'Ideia ou projeto…' })).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await page.locator('header').getByRole('button', { name: 'Criar…' }).click();
  await page.getByRole('menuitem', { name: 'Ideia ou projeto…' }).click();
  await expect(dlg(page).locator('h2')).toHaveText('Nova ideia ou projeto');
  await dlg(page).getByLabel('Título (obrigatório)').fill('Ideia criada da Lixeira');
  await dlg(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(page.locator('h1')).toHaveText('Ideia criada da Lixeira');
  // O atalho na lista de atalhos.
  await page.keyboard.press('Alt+Shift+KeyK');
  await expect(page.locator('dialog[open]')).toContainText('Ir para Projetos');
  await expect(page.locator('dialog[open]')).toContainText('Alt+Shift+J');
});

test('FUN-PJ-07 projeto editado por fora no .md aparece na ferramenta (outro computador)', async ({ page }) => {
  await openApp(page, '/#/projetos');
  await page.evaluate(() => window.__nww.store.createProject({ title: 'Portal', squads: ['CX Analytics'] }));
  await flushSave(page);
  await page.goto('/#/projetos');
  const f = path.join(PROJECTS_DIR, 'Portal', '_projeto.md');
  writeFileSync(f, readFileSync(f, 'utf8').replace('status: Backlog', 'status: Bloqueado').replace('prioridade: media', 'prioridade: alta').replace('["CX Analytics"]', '["CX Analytics","CX RAIOS"]'));
  const later = new Date(Date.now() + 5000);
  utimesSync(f, later, later);
  writeFileSync(path.join(PROJECTS_DIR, 'Portal', '2026-12-21 de fora.md'), 'Anotação escrita em outro computador.\n');
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(rowOf(page, 'Portal').locator('td')).toHaveText(['Bloqueado', 'Alta', 'Médio', 'Médio', 'CX Analytics, CX RAIOS', '—', '—', '0', '']);
  await page.getByRole('link', { name: 'Portal' }).click();
  await expect(page.getByRole('heading', { name: 'Anotações (1)' })).toBeVisible();
  await expect(page.locator('article.anotacao')).toContainText('Anotação escrita em outro computador.');
});

test('FUN-PJ-08 Configurações: baixar o modelo de projetos, importar do Excel, ver em Projetos e desfazer', async ({ page }) => {
  const { readXlsxRows } = await import('../../src/core/planilha.js');
  const { PROJECT_COLUMNS } = await import('../../src/core/planilha-projetos.js');
  const fs = await import('node:fs');
  seed({ folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }] });
  await openApp(page, '/#/configuracoes');
  await base(page);
  await page.evaluate(() => window.__nww.store.createProject({ title: 'Painel de indicadores' }));
  await page.goto('/#/configuracoes');
  // Só em Configurações, ao lado das outras importações.
  await expect(page.getByRole('heading', { name: 'Importar projetos de uma planilha' })).toBeVisible();
  // 1. Modelo com as colunas e a aba Listas com os squads cadastrados
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar modelo de projetos' }).click();
  const dl = await download;
  expect(dl.suggestedFilename()).toBe('modelo-importacao-projetos.xlsx');
  const model = fs.readFileSync(await dl.path());
  expect((await readXlsxRows(model, { sheet: 'projetos' })).rows[0]).toEqual(PROJECT_COLUMNS);
  expect((await readXlsxRows(model, { sheet: 'listas' })).rows.map((r) => r[0])).toEqual(['Squads', 'CX Analytics', 'CX RAIOS', 'Pesquisa Core']);
  await waitAnnouncement(page, 'Modelo baixado: modelo-importacao-projetos.xlsx');
  // 2. Importar a planilha preenchida
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importar projetos (Excel)…' }).click();
  await (await chooser).setFiles('tests/fixtures/projetos-openpyxl.xlsx');
  const result = page.locator('#resultado-importacao-projetos');
  await expect(result).toHaveText(/^Importados 4 projetos, com 1 caderno novo\. Atenção: 2 projetos têm o mesmo título de outro/);
  await expect(result).toContainText('o squad Squad Fantasma não está cadastrado em Pessoas > Squads e não foi vinculado');
  await waitAnnouncement(page, /Importados 4 projetos/);
  await flushSave(page);
  const saved = readProjectsData().data;
  expect(saved.projects.map((p) => p.title).sort()).toEqual(['Painel de indicadores', 'Painel de indicadores', 'Portal do cliente', 'Portal do cliente', 'Sem título']);
  const portal = saved.projects.find((p) => p.title === 'Portal do cliente' && p.laneId === 'inprogress');
  expect(portal.squads).toEqual(['CX Analytics', 'Pesquisa Core']);
  expect(portal.notebookIds).toEqual(['nb1']);
  expect(saved.sprints.map((x) => x.name)).toEqual(['Sprint 12']);
  // 3. Aparecem na tela Projetos (Todos), com os repetidos lado a lado para resolver
  await page.goto('/#/projetos');
  await page.getByLabel('Mostrar').selectOption('all');
  await expect(page.locator('table.tabela-projetos tbody th a', { hasText: 'Portal do cliente' })).toHaveCount(2);
  await expect(page.locator('table.tabela-projetos tbody th a', { hasText: 'Painel de indicadores' })).toHaveCount(2);
  // 4. Desfazer tira os importados e o caderno criado; o projeto que já existia fica
  await page.locator('main h1').focus();
  await page.keyboard.press('Control+z');
  await waitAnnouncement(page, /Importação desfeita: 4 projetos removidos/);
  await expect(page.locator('table.tabela-projetos tbody th a')).toHaveText(['Painel de indicadores']);
  expect(await page.evaluate(() => window.__nww.store.notebooks.map((n) => n.name))).toEqual(['Site']);
  // 5. Arquivo errado: erro claro, nada importado
  await page.goto('/#/configuracoes');
  fs.writeFileSync('tests/.dados/projetos.csv', 'Título\nX');
  const c2 = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importar projetos (Excel)…' }).click();
  await (await c2).setFiles('tests/.dados/projetos.csv');
  await expect(page.locator('#anuncio-alerta')).toContainText('Use uma planilha .xlsx');
  expect(await page.evaluate(() => window.__nww.store.projects.length)).toBe(1);
});

test('FUN-PJ-09 Configurações: exportar projetos (Excel) com arquivados e anotações; sem projetos, avisa', async ({ page }) => {
  const { readXlsxRows } = await import('../../src/core/planilha.js');
  const { EXPORT_COLUMNS } = await import('../../src/core/planilha-projetos.js');
  const fs = await import('node:fs');
  seed({ folders: [{ id: 'f1', name: 'Projetos' }], notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }] });
  await openApp(page, '/#/configuracoes');
  await base(page);
  await page.goto('/#/configuracoes');
  // Sem projetos: aviso claro e nenhum arquivo
  await expect(page.getByRole('heading', { name: 'Exportar projetos' })).toBeVisible();
  const btn = page.getByRole('button', { name: 'Exportar projetos (Excel)' });
  await btn.click();
  await expect(page.locator('#anuncio-alerta')).toContainText('Não há projetos para exportar');
  await expect(page.locator('#resultado-exportacao-projetos')).toBeHidden();
  // Com projetos
  await page.evaluate(() => {
    const s = window.__nww.store;
    const { project } = s.createProject({ title: 'Portal do cliente', laneId: 'inprogress', priority: 'high', squads: ['CX Analytics'], notebookIds: ['nb1'], release: '2027.1' });
    s.createProjectNote(project.id, { date: '2026-12-20', content: '<p>Reunião</p>' });
    const old = s.createProject({ title: 'Antigo', laneId: 'done' }).project;
    s.archiveProject(old.id);
  });
  const download = page.waitForEvent('download');
  await btn.click();
  const dl = await download;
  expect(dl.suggestedFilename()).toMatch(/^projetos-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const msg = `Exportados 2 projetos (1 arquivado) e 1 anotação: ${dl.suggestedFilename()}.`;
  await expect(page.locator('#resultado-exportacao-projetos')).toHaveText(msg);
  await waitAnnouncement(page, msg);
  await expect(btn).toBeFocused();
  const bytes = fs.readFileSync(await dl.path());
  const { rows } = await readXlsxRows(bytes, { sheet: 'projetos' });
  expect(rows[0]).toEqual(EXPORT_COLUMNS);
  expect(rows.slice(1)).toEqual([
    ['Portal do cliente', '', 'Em andamento', 'Alta', 'Médio', 'Médio', '2027.1', '', 'CX Analytics', 'Projetos / Site', ''],
    ['Antigo', '', 'Concluído', 'Média', 'Médio', 'Médio', '', '', '', '', 'Sim'],
  ]);
  expect((await readXlsxRows(bytes, { sheet: 'anotacoes' })).rows[1]).toEqual(['Portal do cliente', '20/12/2026', 'Reunião']);
  // Exportar não muda nenhum arquivo nem projeto
  expect(await page.evaluate(() => window.__nww.store.projects.length)).toBe(2);
});
