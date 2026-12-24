// Tipos de anotação (FUN-TIP-*) e busca nas anotações (FUN-BAN-*), só com o teclado.
import { test, expect } from '@playwright/test';
import { resetData, seed, openApp, waitAnnouncement, flushSave } from '../helpers.mjs';

test.beforeEach(() => resetData());
const dialog = (page) => page.locator('dialog[open]').last();
const year = new Date().getFullYear();
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };

async function people(page) {
  return page.evaluate((y) => {
    const s = window.__nww.store;
    s.createSquad({ name: 'CX', newChildren: [] });
    const ana = s.createPerson({ name: 'Ana Souza', squad: 'CX' }).person;
    const rui = s.createPerson({ name: 'Rui Lima' }).person;
    const old = s.createPerson({ name: 'Zeca Antigo' }).person;
    const ids = [
      s.createAnnotation(ana.id, { date: `${y}-01-10`, content: '<h2>Crise</h2><p>Conduziu a Ação com calma.</p>', type: 'Elogio' }),
      s.createAnnotation(ana.id, { date: `${y - 1}-05-02`, content: '<p>Ajudou o time.</p>', type: 'Elogio' }),
      s.createAnnotation(ana.id, { date: `${y}-01-11`, content: '<p>Falamos de férias.</p>' }),
    ].map((a) => a.id);
    s.createAnnotation(rui.id, { date: `${y}-01-12`, content: '<p>Plano de ação do painel.</p>' });
    s.createAnnotation(old.id, { date: `${y}-01-12`, content: '<p>Ação antiga.</p>' });
    s.archivePerson(old.id);
    return { ana: ana.id, rui: rui.id, ids };
  }, year);
}

test('FUN-TIP-01 criar com tipo novo sem perder o texto; menu Tipo com Desfazer; filtrar, contar, limpar e copiar', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  const p = await people(page);
  await page.goto(`/#/pessoas/${p.ana}`);
  // O tipo aparece junto da data, no título da anotação.
  await expect(page.locator('article h3', { hasText: `10 de janeiro de ${year}` })).toHaveText(`10 de janeiro de ${year}, Elogio`);
  await expect(page.locator('article h3', { hasText: `11 de janeiro de ${year}` })).toHaveText(`11 de janeiro de ${year}`);

  // Nova anotação: escreve, cria um tipo no meio e o texto continua lá.
  await press(page, page.locator('#nova-anotacao'));
  await page.keyboard.type('Quer ir para arquitetura.');
  await expect(dialog(page).getByLabel('Tipo')).toHaveValue('');
  await press(page, dialog(page).getByRole('button', { name: 'Novo tipo…' }));
  await page.keyboard.type('Carreira');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Tipo Carreira criado');
  await expect(dialog(page).getByLabel('Tipo')).toHaveValue('Carreira');
  await expect(dialog(page).getByLabel('Tipo')).toBeFocused();
  await expect(dialog(page).getByLabel('Texto')).toHaveValue('Quer ir para arquitetura.');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('article h3', { hasText: 'Carreira' })).toHaveCount(1);
  // A próxima começa sem tipo.
  await press(page, page.locator('#nova-anotacao'));
  await expect(dialog(page).getByLabel('Tipo')).toHaveValue('');
  await page.keyboard.press('Escape');

  // Menu Tipo: muda sem abrir; o foco continua na mesma anotação; Ctrl+Z volta.
  const art = page.locator(`article[data-annotation-id="${p.ids[2]}"]`);
  const kind = art.getByRole('button', { name: /^Tipo da anotação/ });
  await press(page, kind);
  await page.getByRole('menuitem', { name: 'Combinado' }).focus();
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Tipo da anotação: Combinado');
  await expect(art.locator('h3')).toContainText('Combinado');
  await expect(kind).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(art.locator('h3')).not.toContainText('Combinado');

  // Contagem do ano e filtro.
  await expect(page.locator('.contagem-ano')).toHaveText(`Em ${year}: 1 elogio1 carreira`);
  await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('Elogio');
  await waitAnnouncement(page, 'Elogios de Ana Souza: 2 anotações');
  await press(page, page.getByRole('button', { name: 'Este ano' }));
  await waitAnnouncement(page, `Elogios de Ana Souza em ${year}: 1 anotação`);
  await expect(page.locator('article')).toHaveCount(1);

  // Copiar: pergunta, copia HTML e texto e devolve o foco.
  await press(page, page.locator('#copiar-anotacoes'));
  await expect(dialog(page)).toContainText('Copiar 1 anotação de Ana Souza?');
  await press(page, dialog(page).getByRole('button', { name: 'Copiar' }));
  await waitAnnouncement(page, '1 anotação copiada');
  await expect(page.locator('#copiar-anotacoes')).toBeFocused();
  const clip = await page.evaluate(async () => { const [i] = await navigator.clipboard.read(); return { html: await (await i.getType('text/html')).text(), text: await (await i.getType('text/plain')).text() }; });
  expect(clip.html).toContain(`Elogios de Ana Souza em ${year}</h1>`);
  expect(clip.html).toContain(`10 de janeiro de ${year}, Elogio</h2>`);
  expect(clip.html).toMatch(/<h4[^>]*>Crise<\/h4>/);
  expect(clip.text).toContain(`10 de janeiro de ${year}, Elogio\n## Crise`);
  expect(clip.text).not.toContain('férias');

  await press(page, page.getByRole('button', { name: 'Limpar filtros' }));
  await waitAnnouncement(page, 'Filtros limpos. 4 anotações');
  // Mudar o tipo com filtro ligado: a anotação sai, e o foco vai para a que ficou no lugar.
  await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('Elogio');
  await press(page, page.locator('article').first().getByRole('button', { name: /^Tipo da anotação/ }));
  await page.getByRole('menuitem', { name: 'Sem tipo' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('article')).toHaveCount(1);
  await expect(page.locator('article').getByRole('button', { name: /^Tipo da anotação/ })).toBeFocused();
  // Os filtros não ficam lembrados ao trocar de pessoa.
  await page.goto(`/#/pessoas/${p.rui}`);
  await expect(page.getByRole('combobox', { name: 'Tipo', exact: true })).toHaveValue('');
});

test('FUN-TIP-02 tela Tipos: criar, renomear com as anotações, excluir com Desfazer; Projetos com lista própria', async ({ page }) => {
  await openApp(page);
  const p = await people(page);
  await page.goto('/#/pessoas');
  await press(page, page.getByRole('link', { name: 'Tipos de anotação (3)' }));
  await expect(page.locator('h1')).toHaveText('Tipos de anotação');
  const row = (n) => page.locator('tbody tr', { has: page.locator('th', { hasText: n }) });
  await expect(row('Elogio').locator('td').first()).toHaveText('2');
  await press(page, page.getByRole('button', { name: 'Alterar tipo Elogio' }), 'F2');
  await page.keyboard.type('Feedback');
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(1); // já existe: continua aberta
  await page.keyboard.type('Reconhecimento');
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Tipo Reconhecimento salvo; 2 anotações atualizadas');
  await expect(page.getByRole('button', { name: 'Alterar tipo Reconhecimento' })).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(dialog(page)).toContainText('2 anotações continuam com o tipo “Reconhecimento” escrito.');
  await press(page, dialog(page).getByRole('button', { name: 'Excluir' }));
  await expect(page.getByRole('button', { name: 'Alterar tipo Feedback' })).toBeFocused();
  await flushSave(page);
  await page.reload();
  await page.waitForSelector('body.pronto');
  await expect(row('Reconhecimento')).toHaveCount(0); // não volta sozinho
  await expect(row('Elogio')).toHaveCount(0);
  await page.goto(`/#/pessoas/${p.ana}`);
  await expect(page.locator('article h3', { hasText: 'Reconhecimento' })).toHaveCount(2);

  const j = await page.evaluate(() => { const s = window.__nww.store; const x = s.createProject({ title: 'Portal' }).project; s.createProjectNote(x.id, { content: '<p>SDK</p>' }); return x.id; });
  await page.goto(`/#/projetos/${j}`);
  await press(page, page.locator('article').getByRole('button', { name: /^Tipo da anotação/ }));
  await expect(page.getByRole('menuitem')).toHaveText(['Decisão', 'Risco', 'Sem tipo (atual)']);
  await page.keyboard.press('Enter');
  await expect(page.locator('article h3')).toContainText('Decisão');
  await expect(page.getByLabel('Buscar nas anotações')).toHaveCount(0);
});

test('FUN-BAN-01 buscar nas anotações do time: anunciar, abrir, voltar ao resultado e limpar; filtros valem; busca do topo sem Pessoas', async ({ page }) => {
  await openApp(page);
  const p = await people(page);
  await page.goto('/#/pessoas');
  const q = page.getByLabel('Buscar nas anotações');
  await q.focus();
  await page.keyboard.type('acao');
  await waitAnnouncement(page, '2 anotações encontradas, de 2 pessoas'); // a arquivada fica de fora
  await expect(page.locator('.tabela-anotacoes tbody th')).toHaveText(['Rui Lima', 'Ana Souza']);
  await expect(page.locator('.tabela-anotacoes mark').first()).toHaveText('ação');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: /^Abrir anotação de Ana Souza/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByLabel('Texto')).toHaveValue(/Conduziu a Ação/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Abrir anotação de Ana Souza/ })).toBeFocused();
  await page.getByLabel('Squad').selectOption('CX');
  await expect(page.locator('.tabela-anotacoes tbody tr')).toHaveCount(1);
  await page.getByLabel('Squad').selectOption('');
  await page.getByLabel('Mostrar').selectOption('all');
  await expect(page.locator('.tabela-anotacoes tbody tr')).toHaveCount(3);
  await page.getByRole('button', { name: /^Abrir anotação/ }).first().focus();
  await page.keyboard.press('Escape');
  await expect(q).toBeFocused();
  await expect(q).toHaveValue('');
  await expect(page.locator('.tabela-pessoas')).toHaveCount(1);
  expect(page.url()).not.toContain('acao');
  // Excluída: não aparece mais.
  await page.evaluate((id) => window.__nww.store.deleteAnnotation(id), p.ids[0]);
  await q.fill('conduziu');
  await expect(page.locator('.tabela-anotacoes')).toHaveCount(0);
  // Na página da pessoa, só as dela.
  await page.goto(`/#/pessoas/${p.ana}`);
  await page.getByLabel('Buscar nas anotações').fill('ferias');
  await waitAnnouncement(page, '1 anotação encontrada');
  await expect(page.locator('article')).toHaveCount(1);
  // A busca do topo continua sem Pessoas.
  await page.goto('/#/busca?q=conduziu');
  await expect(page.locator('main')).not.toContainText('Ana Souza');
  await page.goto('/#/busca?q=ferias');
  await expect(page.locator('main')).not.toContainText('Falamos');
});
