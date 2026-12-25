// Testes de ponta a ponta de Pessoas (FUN-PES-xx): os 15 critérios de aceite da especificação,
// usados só com o teclado, no servidor local (modo B).
import { test, expect } from '@playwright/test';
import {
  resetData, seed, openApp, waitAnnouncement, activeInfo, flushSave, readData, readPeopleData, notesVaultText,
} from '../helpers.mjs';

test.beforeEach(() => resetData());

const PEOPLE = 'Alt+Shift+KeyP';
const dialog = (page) => page.locator('dialog[open]');

/** Preenche e salva a janela Nova pessoa / Alterar, só com o teclado. */
async function fillPerson(page, fields) {
  for (const [label, value] of Object.entries(fields)) {
    await dialog(page).getByLabel(label, { exact: false }).first().fill(value);
  }
  await dialog(page).getByRole('button', { name: 'Salvar' }).focus();
  await page.keyboard.press('Enter');
}

async function newPerson(page, fields) {
  await page.locator('#nova-pessoa').focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('h2')).toHaveText('Nova pessoa');
  await fillPerson(page, fields);
  await expect(dialog(page)).toHaveCount(0);
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const dayKey = (t) => { const [d, , m, , y] = t.split(' '); return Number(y) * 10000 + (MONTHS.indexOf(m) + 1) * 100 + Number(d); };
const byDay = (a, b) => dayKey(a) - dayKey(b);

const names = (page) => page.locator('.tabela-pessoas tbody th a').allTextContents();

async function openPerson(page, name) {
  await page.locator('.tabela-pessoas a', { hasText: name }).first().focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('h1')).toHaveText(name);
}

test('FUN-PES-01 menu em todas as telas; cadastro só com o nome; erro sem nome; nome repetido (critérios 1 a 4)', async ({ page }) => {
  await openApp(page);
  for (const route of ['#/', '#/notas', '#/lixeira', '#/configuracoes']) {
    await page.goto(`/${route}`);
    await page.waitForSelector('body.pronto');
    await expect(page.locator('nav a[data-rota="pessoas"]')).toHaveText('Pessoas');
  }
  // Ordem do menu: Notas, Pessoas, Lixeira (o Organizar entrou na tela Notas).
  const menu = await page.locator('nav a[data-rota]').evaluateAll((els) => els.map((e) => e.dataset.rota));
  expect(menu).not.toContain('organizar');
  expect(menu.indexOf('pessoas')).toBe(menu.indexOf('notas') + 1);
  // Projetos vem logo depois de Pessoas; depois, a Lixeira.
  expect(menu.indexOf('projetos')).toBe(menu.indexOf('pessoas') + 1);
  expect(menu.indexOf('lixeira')).toBe(menu.indexOf('pessoas') + 2);

  await page.keyboard.press(PEOPLE);
  await expect(page.locator('h1')).toHaveText('Pessoas');
  await expect(page).toHaveTitle('Pessoas — Notas Workflow');

  // Salvar sem nome: erro, e o que foi digitado nos outros campos continua lá.
  await page.locator('#nova-pessoa').focus();
  await page.keyboard.press('Enter');
  expect((await activeInfo(page)).tag).toBe('INPUT');
  await dialog(page).getByLabel('Cargo').fill('Engenheira de software');
  await dialog(page).getByRole('button', { name: 'Salvar' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('.erro-campo:not([hidden])')).toHaveText(/Digite o nome da pessoa/);
  await expect(dialog(page).getByLabel('Cargo')).toHaveValue('Engenheira de software');
  await expect(dialog(page).getByLabel('Nome', { exact: false })).toBeFocused();
  await dialog(page).getByLabel('Nome', { exact: false }).fill('Bruno Lima');
  await dialog(page).getByRole('button', { name: 'Salvar' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('.tabela-pessoas a', { hasText: 'Bruno Lima' })).toBeFocused();

  await newPerson(page, { Nome: 'Ana Souza' });
  await expect(page.locator('.tabela-pessoas a', { hasText: 'Ana Souza' })).toBeFocused();
  expect(await names(page)).toEqual(['Ana Souza', 'Bruno Lima']);
  await expect(page.locator('.tabela-pessoas caption')).toHaveText('Pessoas ativas, 2');
  const heads = await page.locator('.tabela-pessoas thead th').allTextContents();
  expect(heads).toEqual(['Nome', 'Tipo', 'Cargo', 'Nível', 'Papel', 'Squad', 'Empresa', 'Aniversário', 'Cadernos', 'Ações']);

  // Nome repetido: salva e avisa.
  await newPerson(page, { Nome: 'ana souza' });
  await waitAnnouncement(page, 'Já existe outra pessoa com este nome');
  await expect(page.locator('.tabela-pessoas tbody tr')).toHaveCount(3);

  // Esc no cadastro cancela.
  await page.locator('#nova-pessoa').focus();
  await page.keyboard.press('Enter');
  await dialog(page).getByLabel('Nome', { exact: false }).fill('Não salvar');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('.tabela-pessoas tbody tr')).toHaveCount(3);
});

test('FUN-PES-02 alterar mantém anotações e cadernos; arquivar, desfazer, arquivadas e reativar (critérios 5 e 6)', async ({ page }) => {
  seed({ notebooks: [{ id: 'nb1', name: '1:1 Ana' }], notes: [{ title: 'Pauta', notebookId: 'nb1' }] });
  await openApp(page, '/#/pessoas');
  await newPerson(page, { Nome: 'Ana', Squad: 'CX Analytics' });
  await newPerson(page, { Nome: 'Carla' });
  const ana = await page.evaluate(() => window.__nww.store.people.find((p) => p.name === 'Ana').id);
  await page.evaluate((id) => {
    window.__nww.store.linkNotebooks(id, ['nb1']);
    window.__nww.store.createAnnotation(id, { content: '<p>primeira conversa</p>' });
  }, ana);

  // F2 na linha abre Alterar já preenchido.
  await page.locator('.tabela-pessoas a', { hasText: 'Ana' }).first().focus();
  await page.keyboard.press('F2');
  await expect(dialog(page).locator('h2')).toHaveText('Alterar Ana');
  await expect(dialog(page).getByLabel('Squad')).toHaveValue('CX Analytics');
  await fillPerson(page, { 'Nome': 'Ana Souza', 'Cargo': 'Engenheira', 'Nível': 'Sênior', 'Papel': 'QA', 'Squad': 'Pesquisa' });
  await expect(page.locator('.tabela-pessoas a', { hasText: 'Ana Souza' })).toBeFocused();
  const row = page.locator('.tabela-pessoas tbody tr', { hasText: 'Ana Souza' });
  await expect(row.locator('td')).toHaveText(['Time', 'Engenheira', 'Sênior', 'QA', 'Pesquisa', '', '—', '1', /Alterar/]);
  const kept = await page.evaluate((id) => ({ nb: window.__nww.store.getPerson(id).notebookIds, an: window.__nww.store.annotationsOf(id).length }), ana);
  expect(kept).toEqual({ nb: ['nb1'], an: 1 });

  // Arquivar: sem pergunta, aviso Desfazer, foco na próxima pessoa.
  await row.getByRole('button', { name: 'Arquivar Ana Souza' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await waitAnnouncement(page, 'Ana Souza arquivada');
  expect(await names(page)).toEqual(['Carla']);
  await expect(page.locator('.tabela-pessoas a', { hasText: 'Carla' })).toBeFocused();
  await page.locator('#avisos').getByRole('button', { name: 'Desfazer' }).click();
  await expect.poll(() => names(page)).toEqual(['Ana Souza', 'Carla']);

  // Arquivar de novo e ver em Arquivadas, com tudo completo.
  await page.locator('.tabela-pessoas').getByRole('button', { name: 'Arquivar Ana Souza' }).click();
  await page.getByLabel('Mostrar').selectOption('archived');
  await expect(page.locator('.tabela-pessoas caption')).toHaveText('Pessoas arquivadas, 1');
  await openPerson(page, 'Ana Souza');
  await expect(page.locator('.aviso-arquivada')).toHaveText('Pessoa arquivada');
  await expect(page.locator('section h2')).toHaveText(['Cadastro', 'Nível e próximo passo', 'Cadernos vinculados', 'Próxima conversa (0)', 'Anotações (1)']);
  await expect(page.locator('.anotacao-texto')).toHaveText('primeira conversa');
  await expect(page.locator('a.caderno-nome')).toHaveText('1:1 Ana');
  // Reativar devolve às ativas.
  await page.getByRole('button', { name: 'Reativar' }).click();
  await waitAnnouncement(page, 'Ana Souza reativada');
  await expect(page.locator('.aviso-arquivada')).toBeHidden();
  await page.goto('/#/pessoas');
  await expect.poll(() => names(page)).toEqual(['Ana Souza', 'Carla']);

  // Filtro Squad: Pesquisa e Sem squad.
  await page.getByLabel('Squad').selectOption('Pesquisa');
  expect(await names(page)).toEqual(['Ana Souza']);
  await page.getByLabel('Squad').selectOption({ label: 'Sem squad' });
  expect(await names(page)).toEqual(['Carla']);
});

test('FUN-PES-03 vincular três cadernos; caderno em duas pessoas; renomear, mover, excluir e restaurar (critérios 7 a 9)', async ({ page }) => {
  seed({
    folders: [{ id: 'f1', name: 'Time' }, { id: 'f2', name: 'Projetos' }],
    notebooks: [{ id: 'nb1', name: '1:1 Ana', folderId: 'f1' }, { id: 'nb2', name: 'PDI Ana', folderId: 'f1' }, { id: 'nb3', name: 'Squad CX', folderId: 'f2' }, { id: 'nb4', name: 'Solto' }],
    notes: [{ title: 'Pauta', notebookId: 'nb1', folderId: 'f1' }, { title: 'Metas', notebookId: 'nb2', folderId: 'f1' }],
  });
  await openApp(page, '/#/pessoas');
  await newPerson(page, { Nome: 'Ana Souza' });
  await newPerson(page, { Nome: 'Bruno Lima' });
  await openPerson(page, 'Ana Souza');

  await page.locator('#vincular-cadernos').focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('legend')).toHaveText(['Pasta Time', 'Pasta Projetos', 'Cadernos sem pasta']);
  for (const nb of ['1:1 Ana', 'PDI Ana', 'Squad CX']) {
    await dialog(page).getByLabel(nb).focus();
    await page.keyboard.press('Space');
  }
  await dialog(page).getByRole('button', { name: 'Salvar' }).focus();
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, '3 cadernos vinculados');
  await expect(page.locator('a.caderno-nome')).toHaveText(['1:1 Ana', 'PDI Ana', 'Squad CX']);
  await expect(page.locator('section[aria-labelledby="pessoa-cadernos"] tbody tr').first().locator('td')).toHaveText(['Time', '1', /Desvincular/]);
  // As notas continuam nos cadernos de sempre.
  const placed = await page.evaluate(() => window.__nww.store.notes.map((n) => [n.title, n.notebookId]).sort());
  expect(placed).toEqual([['Metas', 'nb2'], ['Pauta', 'nb1']]);

  // Bruno também com 1:1 Ana; desvincular da Ana não afeta o Bruno.
  const ids = await page.evaluate(() => Object.fromEntries(window.__nww.store.people.map((p) => [p.name, p.id])));
  await page.evaluate((id) => window.__nww.store.linkNotebooks(id, ['nb1']), ids['Bruno Lima']);
  await page.getByRole('button', { name: 'Desvincular 1:1 Ana' }).focus();
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, '1:1 Ana desvinculado');
  await expect(page.locator('a.caderno-nome')).toHaveText(['PDI Ana', 'Squad CX']);
  await expect(page.locator('a.caderno-nome', { hasText: 'PDI Ana' })).toBeFocused();
  expect(await page.evaluate((id) => window.__nww.store.getPerson(id).notebookIds, ids['Bruno Lima'])).toEqual(['nb1']);
  expect(await page.evaluate(() => window.__nww.store.notebooks.length)).toBe(4);

  // Em Notas, o caderno escolhido na árvore mostra as pessoas vinculadas.
  await page.goto('/#/notas');
  await page.waitForSelector('body.pronto');
  await page.getByRole('treeitem', { name: /Pasta Time/ }).first().click();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('treeitem', { name: /Caderno 1:1 Ana/ }).click();
  await expect(page.locator('.pessoas-do-caderno h2')).toHaveText('Pessoas vinculadas');
  await expect(page.locator('.pessoas-do-caderno a')).toHaveText(['Bruno Lima']);
  await page.getByRole('treeitem', { name: /Caderno PDI Ana/ }).click();
  await expect(page.locator('.pessoas-do-caderno a')).toHaveText(['Ana Souza']);

  // Renomear e mover o caderno mantém o vínculo; excluir tira da lista e restaurar devolve.
  await page.evaluate(() => { window.__nww.store.renameNotebook('nb2', 'PDI Ana 2027'); window.__nww.store.moveNotebook('nb2', 'f2'); });
  await page.goto(`/#/pessoas/${ids['Ana Souza']}`);
  await expect(page.locator('a.caderno-nome')).toHaveText(['PDI Ana 2027', 'Squad CX']);
  await expect(page.locator('section[aria-labelledby="pessoa-cadernos"] tbody tr').first().locator('td').first()).toHaveText('Projetos');
  await page.evaluate(() => window.__nww.store.deleteNotebook('nb3'));
  await expect(page.locator('a.caderno-nome')).toHaveText(['PDI Ana 2027']);
  await page.evaluate(() => window.__nww.store.restoreFromTrash('nb3'));
  await expect(page.locator('a.caderno-nome')).toHaveText(['PDI Ana 2027', 'Squad CX']);

  // O nome do caderno abre Notas filtrada por ele.
  await page.locator('a.caderno-nome', { hasText: 'PDI Ana 2027' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('h1')).toHaveText('Notas');
  expect(await page.evaluate(() => window.__nww.prefs.filter)).toEqual({ kind: 'notebook', id: 'nb2' });
});

test('FUN-PES-04 anotações: data de hoje, só daquela pessoa, ordem por data, trocar a data sem perder o foco (critérios 10 a 12)', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await newPerson(page, { Nome: 'Ana Souza' });
  await newPerson(page, { Nome: 'Bruno Lima' });
  await openPerson(page, 'Ana Souza');
  const todayLong = await page.evaluate(() => new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }));
  // A anotação de hoje foi a primeira criada: no mesmo dia, vem antes das outras.
  const order = (list) => [todayLong, ...list].sort(byDay);
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });

  // Nova anotação: foco em Texto, Data com hoje, Esc salva e fecha.
  await page.locator('#nova-anotacao').focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByLabel('Texto')).toBeFocused();
  await expect(dialog(page).getByLabel('Data')).toHaveValue(today);
  await page.keyboard.type('Conversa sobre **metas**');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('article.anotacao')).toHaveCount(1);
  await expect(page.locator('article.anotacao strong')).toHaveText('metas');
  const ids = await page.evaluate(() => Object.fromEntries(window.__nww.store.people.map((p) => [p.name, p.id])));
  const anns = await page.evaluate(() => window.__nww.store.annotations.map((a) => ({ p: a.personId, d: a.date })));
  expect(anns).toEqual([{ p: ids['Ana Souza'], d: today }]);

  // Só no histórico da Ana.
  await page.goto(`/#/pessoas/${ids['Bruno Lima']}`);
  await expect(page.locator('#pessoa-anotacoes')).toHaveText('Anotações (0)');
  await page.goto(`/#/pessoas/${ids['Ana Souza']}`);
  await expect(page.locator('#pessoa-anotacoes')).toHaveText('Anotações (1)');

  // 10/12, 01/12 e 15/12 criadas nessa sequência: mostradas 01/12, 10/12, 15/12.
  for (const [d, t] of [['2026-12-10', 'dez'], ['2026-12-01', 'um'], ['2026-12-15', 'quinze']]) {
    await page.locator('#nova-anotacao').focus();
    await page.keyboard.press('Enter');
    await dialog(page).getByLabel('Data').fill(d);
    await dialog(page).getByLabel('Texto').focus();
    await page.keyboard.type(t);
    await dialog(page).getByRole('button', { name: 'Fechar' }).click();
    await expect(dialog(page)).toHaveCount(0);
  }
  await expect(page.locator('article.anotacao h3')).toHaveText(order(['1 de dezembro de 2026', '10 de dezembro de 2026', '15 de dezembro de 2026']));
  // Mais recentes primeiro inverte e fica lembrado.
  await page.getByRole('button', { name: 'Mais recentes primeiro' }).click();
  await expect(page.getByRole('button', { name: 'Mais recentes primeiro' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('article.anotacao h3')).toHaveText(order(['1 de dezembro de 2026', '10 de dezembro de 2026', '15 de dezembro de 2026']).reverse());
  await page.getByRole('button', { name: 'Mais recentes primeiro' }).click();

  // Trocar a data reposiciona a anotação, e o foco fica no campo Data.
  await page.getByRole('button', { name: 'Alterar anotação de 1 de dezembro de 2026' }).focus();
  await page.keyboard.press('Enter');
  const date = dialog(page).getByLabel('Data');
  await date.fill('2030-12-20'); // longe de hoje: no dia 20/12/2026 colidia com a anotação de hoje
  await date.dispatchEvent('change');
  await expect(date).toBeFocused();
  await expect(page.locator('article.anotacao h3')).toHaveText(order(['10 de dezembro de 2026', '15 de dezembro de 2026', '20 de dezembro de 2030']));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Alterar anotação de 20 de dezembro de 2030' })).toBeFocused();

  // Excluir pede confirmação e vai para a Lixeira.
  await page.locator('article.anotacao', { hasText: 'dez' }).first().getByRole('button', { name: /^Excluir/ }).focus();
  await page.keyboard.press('Delete');
  await expect(dialog(page).locator('h2')).toHaveText('Excluir anotação');
  await dialog(page).getByRole('button', { name: 'Excluir' }).click();
  await expect(page.locator('article.anotacao h3')).toHaveText(order(['15 de dezembro de 2026', '20 de dezembro de 2030']));
  await page.goto('/#/lixeira');
  await expect(page.locator('.item-nome')).toHaveText('Anotação: Ana Souza, 10 de dezembro de 2026');
  await page.getByRole('button', { name: /Restaurar anotação/ }).click();
  await waitAnnouncement(page, /Anotação restaurada/);
});

test('FUN-PES-05 tudo continua depois de reabrir; arquivos em pessoas/ e nada em notas/ nem na Home (critérios 13 e 14)', async ({ page }) => {
  seed({ notebooks: [{ id: 'nb1', name: '1:1 Ana' }], notes: [{ title: 'Nota comum', notebookId: 'nb1' }] });
  await openApp(page, '/#/pessoas');
  await newPerson(page, { Nome: 'Ana Souza', Cargo: 'Engenheira' });
  const id = await page.evaluate(() => window.__nww.store.people[0].id);
  await page.evaluate((pid) => window.__nww.store.linkNotebooks(pid, ['nb1']), id);
  await openPerson(page, 'Ana Souza');
  await page.locator('#nova-anotacao').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Anotação confidencial XYZ');
  await page.keyboard.press('Escape');
  await flushSave(page);

  const disk = readPeopleData();
  expect(disk.data.people.map((p) => [p.name, p.cargo, p.notebookIds])).toEqual([['Ana Souza', 'Engenheira', ['nb1']]]);
  expect(disk.data.annotations).toHaveLength(1);
  expect(disk.files.some((f) => /^Ana Souza\/_pessoa\.md$/.test(f))).toBe(true);
  expect(disk.files.some((f) => /^Ana Souza\/\d{4}-\d{2}-\d{2} [\w-]{6}\.md$/.test(f))).toBe(true);
  expect(notesVaultText()).not.toContain('XYZ');
  expect(notesVaultText()).not.toContain('Ana Souza');
  expect(readData().notes.map((n) => n.title)).toEqual(['Nota comum']);

  // Fechar e abrir: tudo continua.
  const page2 = await page.context().newPage();
  await openApp(page2, `/#/pessoas/${id}`);
  await expect(page2.locator('h1')).toHaveText('Ana Souza');
  await expect(page2.locator('a.caderno-nome')).toHaveText('1:1 Ana');
  await expect(page2.locator('.anotacao-texto')).toHaveText('Anotação confidencial XYZ');
  // Home, Notas e a busca não mostram anotações.
  await page2.goto('/#/');
  await page2.waitForSelector('body.pronto');
  await expect(page2.locator('main')).not.toContainText('XYZ');
  await page2.goto('/#/notas');
  await expect(page2.locator('main')).not.toContainText('XYZ');
  await page2.locator('#campo-busca').fill('XYZ');
  await page2.keyboard.press('Enter');
  await expect(page2.locator('main')).not.toContainText('confidencial');
  await page2.close();
});

test('FUN-PES-TP tipo de pessoa: marcar ao criar e ao alterar, ver na tabela e na página, filtrar com anúncio', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  const add = async (name, kind) => {
    await page.locator('#nova-pessoa').click();
    await expect(dialog(page).getByLabel('Tipo de pessoa').locator('option')).toHaveText(['Time', 'Pares e parceiros', 'Mentor', 'Mentorado']);
    if (kind) await dialog(page).getByLabel('Tipo de pessoa').selectOption({ label: kind });
    await fillPerson(page, { Nome: name });
    await expect(dialog(page)).toHaveCount(0);
  };
  await add('Ana Souza');
  await add('Bia Reis', 'Mentor');
  await add('Caio Melo', 'Pares e parceiros');
  // Cadastrar outro tipo leva o filtro para ele; ao abrir a tela, é sempre Time.
  const filter = page.locator('main').getByLabel('Tipo de pessoa');
  await expect(filter).toHaveValue('partner');
  expect(await names(page)).toEqual(['Caio Melo']);
  await page.goto('/#/notas');
  await page.goto('/#/pessoas');
  await expect(filter).toHaveValue('team');
  expect(await names(page)).toEqual(['Ana Souza']);
  await expect(page.locator('#resumo-squad')).toHaveText('Time: 1 pessoa.');
  expect(await page.locator('.filtros-linha label').allTextContents()).toEqual(['Tipo de pessoa', 'Mostrar', 'Squad', 'Buscar nas anotações']);
  await filter.selectOption({ label: 'Todos' });
  const kinds = () => page.locator('.tabela-pessoas tbody tr td:nth-child(2)').allTextContents();
  expect(await kinds()).toEqual(['Time', 'Mentor', 'Pares e parceiros']);
  // O foco fica no filtro.
  await filter.focus();
  await filter.selectOption({ label: 'Mentor' });
  expect(await names(page)).toEqual(['Bia Reis']);
  await waitAnnouncement(page, 'Mentor: 1 pessoa.');
  await expect(filter).toBeFocused();
  // Pessoa nova com o filtro ligado já vem com o tipo do filtro.
  await page.locator('#nova-pessoa').click();
  await expect(dialog(page).getByLabel('Tipo de pessoa')).toHaveValue('mentor');
  await page.keyboard.press('Escape');
  // Alterar: sai do filtro.
  await page.getByRole('button', { name: 'Alterar Bia Reis' }).focus();
  await page.keyboard.press('F2');
  await dialog(page).getByLabel('Tipo de pessoa').selectOption({ label: 'Mentorado' });
  await dialog(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(page.locator('.area-pessoas')).toHaveText('Nenhuma pessoa com estes filtros.');
  await expect(page.locator('#nova-pessoa')).toBeFocused();
  await waitAnnouncement(page, 'Bia Reis salva. Não aparece com os filtros atuais');
  await filter.selectOption({ label: 'Todos' });
  await waitAnnouncement(page, 'Todos os tipos: 3 pessoas.');
  await openPerson(page, 'Bia Reis');
  await expect(page.locator('dl.cadastro dd').first()).toHaveText('Mentorado');
  await flushSave(page);
  const kindOf = Object.fromEntries(readPeopleData().data.people.map((p) => [p.name, p.kind]));
  expect(kindOf).toEqual({ 'Ana Souza': 'team', 'Bia Reis': 'mentee', 'Caio Melo': 'partner' });
});
