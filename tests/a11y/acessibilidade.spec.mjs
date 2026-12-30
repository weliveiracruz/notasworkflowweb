// Testes de acessibilidade (ACE-xx): axe-core com as regras WCAG 2.0, 2.1 e 2.2 níveis A e AA,
// e verificações próprias do que o axe não cobre (alvos, refluxo, foco, ordem, atalhos).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { resetData, seed, openApp, NEW_NOTE, createNote, activeInfo, waitAnnouncement } from '../helpers.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function axe(page, label) {
  const r = await new AxeBuilder({ page }).withTags(TAGS).options({ rules: { 'label-content-name-mismatch': { enabled: true } } }).analyze();
  const v = r.violations.map((x) => `${label}: ${x.id} (${x.impact}) ${x.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')} — ${x.nodes[0].failureSummary.split('\n').slice(0, 2).join(' ')}`);
  expect(v, v.join('\n')).toEqual([]);
  return r;
}

function richSeed() {
  seed({
    folders: [{ id: 'f1', name: 'Projetos' }],
    notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }, { id: 'nb2', name: 'Casa' }],
    notes: [
      { title: 'Relatório mensal', notebookId: 'nb1', content: '<h2>Pauta</h2><ul><li><p>revisar o <strong>orçamento</strong></p></li></ul><blockquote><p>citação</p></blockquote><table><thead><tr><th>Equipe</th><th>Meta</th></tr></thead><tbody><tr><td>Squad A</td><td>95%</td></tr></tbody></table>' },
      { title: 'Em andamento agora', laneId: 'inprogress', folderId: 'f1' },
      { title: 'Esperando aprovação', laneId: 'blocked' },
      { title: 'Entregue ontem', laneId: 'done', daysAgo: 1 },
      { title: 'Comprar café', notebookId: 'nb2' },
    ],
  });
}

test.beforeEach(() => resetData());

test('ACE-01 axe WCAG 2.2 A/AA em todas as telas', async ({ page }) => {
  await openApp(page);
  await axe(page, 'Home vazia');
  richSeed();
  await page.reload();
  await page.waitForSelector('body.pronto');
  await axe(page, 'Home');
  await page.goto('/#/notas');
  await axe(page, 'Notas');
  await page.locator('a.cartao-titulo', { hasText: 'Relatório mensal' }).click();
  await axe(page, 'Nota');
  await page.getByRole('button', { name: 'Visualizar' }).click();
  await axe(page, 'Nota com visualização');
  await page.goto('/#/busca?q=or%C3%A7amento');
  await expect(page.locator('#resultados-titulo')).toHaveText(/Resultados: 1 nota/);
  await axe(page, 'Busca');
  await page.goto('/#/notas');
  await page.getByRole('tree').locator('[role="treeitem"][aria-expanded]').first().focus();
  await page.keyboard.press('ArrowRight');
  await axe(page, 'Notas com pastas e cadernos');
  await page.goto('/#/');
  await page.locator('a.cartao-titulo', { hasText: 'Comprar café' }).focus();
  await page.keyboard.press('Delete');
  await page.locator('dialog[open]').getByRole('button', { name: 'Excluir', exact: true }).click();
  await page.goto('/#/lixeira');
  await axe(page, 'Lixeira');
  await page.goto('/#/configuracoes');
  await axe(page, 'Configurações');
});

test('ACE-02 axe nas janelas e menus abertos', async ({ page }) => {
  richSeed();
  await openApp(page);
  await page.keyboard.press(NEW_NOTE);
  await axe(page, 'Nova nota');
  await page.keyboard.press('Enter');
  await axe(page, 'Nova nota com erro');
  await page.getByRole('button', { name: 'Novo caderno…' }).click();
  await axe(page, 'Novo caderno');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Mostrar…' }).click();
  await axe(page, 'Mostrar');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Ações da nota Comprar café' }).click();
  await axe(page, 'Menu de ações');
  await page.getByRole('menuitem', { name: 'Mover para caderno ou pasta…' }).click();
  await axe(page, 'Mover para');
  await page.keyboard.press('Escape');
  await page.locator('a.cartao-titulo', { hasText: 'Comprar café' }).focus();
  await page.keyboard.press('Delete');
  await axe(page, 'Confirmação');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+Shift+KeyK');
  await axe(page, 'Atalhos');
});

test('ACE-03 tema escuro, alto contraste e 320 px também passam no axe', async ({ page }) => {
  richSeed();
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await axe(page, 'Escuro: Home');
  await page.locator('a.cartao-titulo').first().click();
  await axe(page, 'Escuro: Nota');
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'active' });
  await page.goto('/#/');
  await axe(page, 'Alto contraste');
  await page.emulateMedia({ forcedColors: 'none' });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/#/');
  await axe(page, '320 px');
});

function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test('ACE-04 contraste de todos os pares de tokens (claro e escuro), 1.4.3 e 1.4.11', () => {
  const css = readFileSync('src/css/tokens.css', 'utf8');
  const block = (sel) => {
    const i = css.indexOf(sel);
    const body = css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i));
    return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
  };
  const light = block(':root {');
  const dark = { ...light, ...block(':root[data-tema="escuro"]') };
  const pairs = [
    ['cor-texto', 'cor-fundo', 4.5], ['cor-texto', 'cor-fundo-alt', 4.5], ['cor-texto', 'cor-superficie', 4.5],
    ['cor-texto-suave', 'cor-superficie', 4.5], ['cor-texto-suave', 'cor-fundo-alt', 4.5], ['cor-link', 'cor-superficie', 4.5],
    ['cor-erro', 'cor-superficie', 4.5], ['cor-sucesso', 'cor-superficie', 4.5], ['cor-info', 'cor-superficie', 4.5],
    ['status-todo', 'cor-superficie', 4.5], ['status-inprogress', 'cor-superficie', 4.5], ['status-blocked', 'cor-superficie', 4.5], ['status-done', 'cor-superficie', 4.5],
    // Faixa laranja: branco sobre #FF6200 tem 3:1, por isso só texto grande e negrito (LAY-01 confere no navegador).
    ['cor-topo-texto', 'cor-topo', 3], ['cor-texto', 'cor-marca-fundo', 4.5], ['cor-texto', 'cor-mark', 4.5],
    ['cor-primario-texto', 'cor-primario', 3], ['cor-primario-texto', 'cor-primario-hover', 3], // texto grande e negrito (LAY-02)
    ['cor-borda-campo', 'cor-superficie', 3], ['cor-foco', 'cor-superficie', 3], ['cor-foco', 'cor-fundo-alt', 3],
    ['cor-foco', 'cor-topo', 3], ['cor-foco-externo', 'cor-topo', 3],
    // LAY-03: etiquetas de status, desativado, aviso Desfazer, botão secundário, ícones e rodapé
    ['status-todo', 'status-todo-fundo', 4.5], ['status-inprogress', 'status-inprogress-fundo', 4.5],
    ['status-blocked', 'status-blocked-fundo', 4.5], ['status-done', 'status-done-fundo', 4.5],
    ['prazo-ok', 'prazo-ok-fundo', 4.5], ['prazo-soon', 'prazo-soon-fundo', 4.5], ['prazo-late', 'prazo-late-fundo', 4.5],
    ['status-inprogress-icone', 'cor-superficie', 3], ['cor-erro', 'status-blocked-fundo', 4.5],
    ['cor-desativado-texto', 'cor-desativado', 4.5], ['cor-aviso-texto', 'cor-aviso-fundo', 4.5],
    ['cor-secundario', 'cor-superficie', 4.5], ['cor-secundario', 'cor-secundario-hover', 4.5], ['cor-secundario', 'cor-fundo-alt', 4.5],
    ['cor-link', 'cor-fundo-alt', 4.5], ['cor-link-hover', 'cor-superficie', 4.5], ['cor-icone', 'cor-superficie', 3], ['cor-icone', 'cor-fundo-alt', 3],
    ['cor-rodape-texto', 'cor-rodape', 4.5], ['cor-texto', 'cor-fundo-alt', 4.5], ['cor-texto-suave', 'cor-fundo', 4.5],
  ];
  const fails = [];
  for (const [name, theme] of [['claro', light], ['escuro', dark]]) {
    for (const [fg, bg, min] of pairs) {
      const r = contrast(theme[fg], theme[bg]);
      if (r < min) fails.push(`${name}: --${fg} sobre --${bg} = ${r.toFixed(2)} (mínimo ${min})`);
    }
  }
  expect(fails, fails.join('\n')).toEqual([]);
});

async function smallTargets(page) {
  return page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role="treeitem"] > .arvore-linha, [role="menuitem"]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || el.closest('[hidden]')) continue;
      if (el.matches('input[type="checkbox"], input[type="radio"]') ) { if (r.width < 24 || r.height < 24) out.push(`${el.tagName} ${el.id}`); continue; }
      // links dentro de frases são exceção do 2.5.8
      if (el.tagName === 'A' && el.closest('p') && !el.classList.contains('cartao-titulo')) continue;
      if (el.classList.contains('pular')) continue;
      if (r.width < 24 || r.height < 24) out.push(`${el.tagName}.${el.className} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

test('ACE-05 alvos de pelo menos 24 × 24 px (2.5.8)', async ({ page }) => {
  richSeed();
  await openApp(page);
  for (const route of ['#/', '#/notas', '#/configuracoes', '#/busca?q=a']) {
    await page.goto(`/${route}`);
    await page.waitForSelector('body.pronto');
    await page.waitForTimeout(200);
    expect(await smallTargets(page), route).toEqual([]);
  }
  await page.goto('/#/');
  await page.locator('a.cartao-titulo').first().click();
  expect(await smallTargets(page), 'nota').toEqual([]);
  await page.keyboard.press(NEW_NOTE);
  expect(await smallTargets(page), 'nova nota').toEqual([]);
});

test('ACE-06 refluxo em 320 px sem rolagem horizontal (1.4.10) e zoom de 200% (1.4.4)', async ({ page }) => {
  richSeed();
  await page.setViewportSize({ width: 320, height: 700 });
  await openApp(page);
  for (const route of ['#/', '#/notas', '#/configuracoes', '#/lixeira', '#/busca?q=or']) {
    await page.goto(`/${route}`);
    await page.waitForSelector('body.pronto');
    await page.waitForTimeout(150);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(sw, route).toBeLessThanOrEqual(320);
  }
  await page.goto('/#/');
  await page.locator('a.cartao-titulo').first().click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  // 200%: 1280 px de janela com o texto dobrado equivale a 640 px
  await page.setViewportSize({ width: 640, height: 800 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
});

test('ACE-07 espaçamento de texto do 1.4.12 não corta conteúdo', async ({ page }) => {
  richSeed();
  await openApp(page);
  await page.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }' }).catch(() => {});
  await page.evaluate(() => {
    const s = document.createElement('style');
    s.textContent = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }';
    document.head.append(s);
  });
  const clipped = await page.evaluate(() => [...document.querySelectorAll('button, a, h1, h2, h3, p, label')]
    .filter((el) => !el.closest('.visualmente-oculto') && !el.classList.contains('visualmente-oculto'))
    .filter((el) => { const st = getComputedStyle(el); return (st.overflow === 'hidden' || st.overflowX === 'hidden') && el.scrollWidth > el.clientWidth + 1; })
    .map((el) => `${el.tagName}.${el.className}: ${el.textContent.trim().slice(0, 30)}`));
  expect(clipped, clipped.join('\n')).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('ACE-08 estrutura: idioma, título da página, marcos, um h1, link Pular para o conteúdo', async ({ page }) => {
  await openApp(page);
  expect(await page.getAttribute('html', 'lang')).toBe('pt-BR');
  await expect(page.locator('header')).toHaveCount(1);
  await expect(page.locator('nav[aria-label="Principal"]')).toHaveCount(1);
  await expect(page.locator('[role="search"]')).toHaveCount(1);
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveCount(1);
  await page.keyboard.press('Tab');
  expect((await activeInfo(page)).text).toBe('Pular para o conteúdo');
  await expect(page.locator('.pular')).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await activeInfo(page)).id).toBe('conteudo');
  for (const [route, title] of [['#/notas', 'Notas'], ['#/lixeira', 'Lixeira'], ['#/configuracoes', 'Configurações']]) {
    await page.goto(`/${route}`);
    await expect(page).toHaveTitle(`${title} — Notas Workflow`);
    await expect(page.locator(`#navegacao a[aria-current="page"]`)).toHaveText(title);
    await expect(page.locator('h1')).toBeFocused();
  }
  // O endereço antigo do Organizar abre Notas com o foco na árvore de pastas e cadernos.
  await page.goto('/#/organizar');
  await expect(page).toHaveTitle('Notas — Notas Workflow');
  await expect(page.locator('#navegacao a[aria-current="page"]')).toHaveText('Notas');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toBeFocused();
});

test('ACE-09 regiões de anúncio e mensagens de status sem mover o foco (4.1.3)', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#anuncio')).toHaveAttribute('aria-live', 'polite');
  await expect(page.locator('#anuncio')).toHaveAttribute('role', 'status');
  await expect(page.locator('#anuncio-alerta')).toHaveAttribute('role', 'alert');
  await createNote(page, 'Anúncio');
  await expect(page.locator('textarea.campo-conteudo')).toBeFocused();
  // Criar a nota não é anunciado: o foco vai ao Conteúdo, e o leitor de tela fala só o nome do campo
  await page.waitForTimeout(300);
  await expect(page.locator('#anuncio')).not.toContainText('Nota criada');
});

test('ACE-10 ordem de tabulação da nota (2.4.3) e foco visível (2.4.7)', async ({ page }) => {
  await openApp(page);
  await createNote(page, 'Ordem');
  await page.locator('input.campo-titulo').focus();
  const order = [];
  for (let i = 0; i < 14; i += 1) {
    const info = await activeInfo(page);
    order.push(info.tag === 'TEXTAREA' ? 'Conteúdo' : info.className.includes('campo-titulo') ? 'Título' : info.tag === 'SELECT' ? await page.evaluate(() => document.activeElement.labels[0].textContent) : info.text || info.tag);
    const ring = await page.evaluate(() => { const st = getComputedStyle(document.activeElement); return parseFloat(st.outlineWidth) >= 2 || st.boxShadow !== 'none'; });
    expect(ring, `foco visível em ${order[order.length - 1]}`).toBe(true);
    await page.keyboard.press('Tab');
  }
  expect(order).toEqual(['Título', 'Local…', 'Status', 'Prioridade', 'Negrito', 'Conteúdo', 'Editar marcação', 'Visualizar', 'Inserir documento…', 'Linkar nota…', 'Nova tarefa', 'Novo comentário', 'Mais ações', 'Fechar']);
});

test('ACE-11 foco não encoberto (2.4.11) ao navegar por uma lista longa', async ({ page }) => {
  seed({ notes: Array.from({ length: 60 }, (_, i) => ({ title: `Nota ${i + 1}` })) });
  await page.setViewportSize({ width: 1024, height: 600 });
  await openApp(page, '/#/notas');
  await page.locator('a.cartao-titulo').first().focus();
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab');
    // O foco traz o elemento para dentro da janela (pode levar um quadro).
    await expect.poll(() => page.evaluate(() => {
      const el = document.activeElement;
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight ? true : `${el.tagName}.${el.className} "${(el.textContent || '').trim().slice(0, 20)}" top=${Math.round(r.top)} bottom=${Math.round(r.bottom)} janela=${window.innerHeight}`;
    }), { timeout: 2000 }).toBe(true);
  }
});

test('ACE-12 nenhum atalho de uma tecla só (2.1.4)', async ({ page }) => {
  richSeed();
  await openApp(page);
  await page.locator('main h1').focus();
  const before = page.url();
  for (const k of ['n', 'b', 'h', 'l', 'o', 'r', 'k', '?', '/', 's']) await page.keyboard.press(k);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(page.url()).toBe(before);
});

test('ACE-13 janelas: foco preso dentro, Esc fecha e devolve o foco (2.1.2, 2.4.3)', async ({ page }) => {
  richSeed();
  await openApp(page);
  await page.getByRole('button', { name: 'Mostrar…' }).focus();
  await page.keyboard.press('Enter');
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement.closest('dialog[open]')))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Mostrar…' })).toBeFocused();
});

test('ACE-14 árvores seguem o padrão Treeview: níveis, posições, expandido e um item na tabulação', async ({ page }) => {
  richSeed();
  await openApp(page, '/#/notas');
  // O primeiro item com ramo (uma pasta com cadernos).
  const folder = page.getByRole('tree').locator('[role="treeitem"][aria-expanded]').first();
  await folder.focus();
  await page.keyboard.press('ArrowRight');
  const info = await page.evaluate(() => [...document.querySelectorAll('[role="tree"] [role="treeitem"]')].map((li) => ({
    level: li.getAttribute('aria-level'), set: li.getAttribute('aria-setsize'), pos: li.getAttribute('aria-posinset'), exp: li.getAttribute('aria-expanded'), tab: li.getAttribute('tabindex'),
  })));
  expect(info.every((x) => x.level && x.set && x.pos)).toBe(true);
  expect(info.filter((x) => x.tab === '0').length).toBe(1);
  await expect(folder).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toHaveAttribute('aria-level', '2');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toHaveAttribute('aria-level', '1');
  await page.keyboard.press('Home');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toContainText('Todas as notas');
  await page.keyboard.press('n');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toContainText('Notas soltas');
  await page.keyboard.press('End');
  const last = await page.locator('[role="tree"] > [role="treeitem"]').last().getAttribute('data-id');
  await expect(page.locator('[role="treeitem"][tabindex="0"]')).toHaveAttribute('data-id', last);
});

test('ACE-15 status nunca só por cor (1.4.1) e ajuda consistente (3.2.6)', async ({ page }) => {
  richSeed();
  await openApp(page);
  for (const name of ['Backlog', 'Em andamento', 'Bloqueado', 'Concluído']) await expect(page.locator('h2.coluna-titulo', { hasText: name })).toHaveCount(1);
  await page.goto('/#/busca?q=e');
  await expect(page.locator('.etiqueta').first()).toHaveText(/Backlog|Em andamento|Bloqueado|Concluído/);
  const positions = [];
  for (const route of ['#/', '#/notas', '#/configuracoes']) {
    await page.goto(`/${route}`);
    positions.push(await page.evaluate(() => [...document.querySelectorAll('header a, header button')].findIndex((el) => el.textContent.trim().startsWith('Ajuda'))));
  }
  expect(new Set(positions).size).toBe(1);
  expect(positions[0]).toBeGreaterThan(-1);
});

test('ACE-16 manual de uso acessível', async ({ page }) => {
  await page.goto('/manual.html');
  await axe(page, 'Manual');
  await expect(page.locator('h1')).toHaveCount(1);
  expect(await page.getAttribute('html', 'lang')).toBe('pt-BR');
  expect(await page.locator('th[scope="col"]').count()).toBeGreaterThan(5);
});

test('ACE-17 erros de formulário identificados e descritos (3.3.1, 3.3.3)', async ({ page }) => {
  await openApp(page, '/#/configuracoes');
  const f = page.getByLabel('Salvar automaticamente a cada (segundos)');
  await f.fill('0');
  await f.press('Tab');
  await expect(f).toHaveAttribute('aria-invalid', 'true');
  const id = await f.getAttribute('aria-describedby');
  await expect(page.locator(`#${id}`)).toHaveText('Use um número inteiro de 1 a 30.');
  await waitAnnouncement(page, 'Use um número inteiro de 1 a 30.');
});

test('ACE-18 campo Conteúdo da nota: ao receber o foco, o leitor de tela fala só o nome do campo', async ({ page }) => {
  seed({ notes: [{ title: 'Uma nota', content: '<p>texto</p>' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo').first().click();
  const content = page.locator('textarea.campo-conteudo');
  await expect(content).toHaveAccessibleName('Conteúdo');
  await expect(content).toHaveAccessibleDescription('');
  for (const attr of ['aria-describedby', 'aria-description', 'aria-label', 'title', 'placeholder']) expect(await content.getAttribute(attr), attr).toBeNull();
  // A dica de marcação continua na tela, logo depois do campo
  await expect(page.locator('.janela-nota .campo > p.dica')).toContainText('Marcação');
});

test('ACE-19 campo Buscar notas: ao receber o foco, o leitor de tela fala só o nome do campo; os resultados continuam anunciados', async ({ page, browserName }) => {
  seed({ notes: [{ title: 'Relatório mensal' }] });
  await openApp(page);
  if (browserName === 'chromium') {
    // O que o Chrome entrega ao leitor de tela (árvore de acessibilidade do navegador, só no Chromium)
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Accessibility.enable');
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const box = nodes.find((n) => n.role && n.role.value === 'searchbox');
    expect(box.name.value).toBe('Buscar notas');
    expect(box.description ? box.description.value : '').toBe('');
    const region = nodes.find((n) => n.role && n.role.value === 'search');
    expect(region.name ? region.name.value : '').toBe('');
  } else {
    // Nos outros navegadores: o nome acessível do campo, pelo Playwright
    await expect(page.getByRole('searchbox', { name: 'Buscar notas', exact: true })).toHaveCount(1);
  }
  const input = page.locator('#campo-busca');
  for (const attr of ['aria-describedby', 'aria-description', 'title']) expect(await input.getAttribute(attr), attr).toBeNull();
  // A busca continua anunciando os resultados como antes
  await input.focus();
  await page.keyboard.type('relat', { delay: 30 });
  await waitAnnouncement(page, '1 nota encontrada');
  await expect(input).toBeFocused();
});

// ---- Pessoas -----------------------------------------------------------------------------------

async function peopleSeed(page) {
  richSeed();
  await openApp(page, '/#/pessoas');
  return page.evaluate(() => {
    const s = window.__nww.store;
    const { person } = s.createPerson({ name: 'Ana Souza', cargo: 'Engenheira de software', nivel: '3', papel: 'Referência técnica', squad: 'CX Analytics' });
    s.createPerson({ name: 'Bruno Lima' });
    const c = s.createPerson({ name: 'Carla Dias' }).person;
    s.archivePerson(c.id);
    s.linkNotebooks(person.id, ['nb1', 'nb2']);
    s.createAnnotation(person.id, { date: '2026-12-01', content: '<p>Conversa de <strong>PDI</strong></p><ul><li><p>meta 1</p></li></ul>' });
    s.createAnnotation(person.id, { date: '2026-12-10', content: '<table><thead><tr><th>Tema</th><th>Combinado</th></tr></thead><tbody><tr><td>Testes</td><td>Sim</td></tr></tbody></table>' });
    return person.id;
  });
}

test('ACE-20 Pessoas: axe WCAG 2.2 A/AA na lista, na pessoa e nas janelas', async ({ page }) => {
  const id = await peopleSeed(page);
  await axe(page, 'Pessoas');
  await page.getByLabel('Mostrar').selectOption('all');
  await axe(page, 'Pessoas, todas');
  await page.locator('#nova-pessoa').click();
  await axe(page, 'Nova pessoa');
  await page.locator('dialog[open]').getByRole('button', { name: 'Salvar' }).click();
  await axe(page, 'Nova pessoa com erro');
  await page.keyboard.press('Escape');
  await page.goto(`/#/pessoas/${id}`);
  await expect(page.locator('h1')).toHaveText('Ana Souza');
  await axe(page, 'Pessoa');
  await page.locator('#vincular-cadernos').click();
  await axe(page, 'Vincular cadernos');
  await page.keyboard.press('Escape');
  await page.locator('#nova-anotacao').click();
  await axe(page, 'Nova anotação');
  await page.keyboard.press('Escape');
  await page.goto('/#/notas');
  await page.getByRole('treeitem', { name: /Pasta Projetos/ }).first().click();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('treeitem', { name: /Caderno Site/ }).click();
  await expect(page.locator('.pessoas-do-caderno a')).toHaveText('Ana Souza');
  await axe(page, 'Notas com pessoas vinculadas');
});

test('ACE-21 Pessoas: alvos de 24 px, refluxo em 320 px e títulos em ordem', async ({ page }) => {
  const id = await peopleSeed(page);
  expect(await smallTargets(page), 'pessoas').toEqual([]);
  await page.goto(`/#/pessoas/${id}`);
  await expect(page.locator('h1')).toHaveText('Ana Souza');
  expect(await smallTargets(page), 'pessoa').toEqual([]);
  await page.locator('#vincular-cadernos').click();
  expect(await smallTargets(page), 'vincular').toEqual([]);
  await page.keyboard.press('Escape');
  // Um h1 e as seções em h2, cada anotação em h3; nenhum nível pulado.
  const levels = await page.locator('main :is(h1, h2, h3, h4, h5, h6)').evaluateAll((els) => els.map((e) => Number(e.tagName[1])));
  expect(levels.filter((l) => l === 1)).toHaveLength(1);
  for (let i = 1; i < levels.length; i += 1) expect(levels[i] - levels[i - 1], `títulos ${levels.join(',')}`).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 320, height: 700 });
  for (const route of ['#/pessoas', `#/pessoas/${id}`]) {
    await page.goto(`/${route}`);
    await page.waitForSelector('body.pronto');
    await page.waitForTimeout(150);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(sw, route).toBeLessThanOrEqual(320);
  }
});

test('ACE-22 Pessoas só com o teclado: Alt+Shift+P, cadastrar, abrir, anotar e voltar, com o foco sempre no lugar', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Alt+Shift+KeyP');
  await expect(page.locator('h1')).toHaveText('Pessoas');
  await expect(page.locator('h1')).toBeFocused();
  // Tab chega em Nova pessoa logo depois do título.
  await page.keyboard.press('Tab');
  expect((await activeInfo(page)).text).toContain('Nova pessoa');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Ana Souza');
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('.tabela-pessoas a', { hasText: 'Ana Souza' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('h1')).toHaveText('Ana Souza');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page).toHaveTitle('Ana Souza — Notas Workflow');
  // Tab a partir do título segue a ordem das seções: Cadastro, Cadernos vinculados, Anotações.
  const order = [];
  for (let i = 0; i < 6; i += 1) { await page.keyboard.press('Tab'); order.push((await activeInfo(page)).text.trim()); }
  expect(order).toEqual(['Alterar', 'Arquivar', 'Vincular cadernos…', 'Novo assunto', 'Nova anotação', 'Mais recentes primeiro']);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open] textarea')).toBeFocused();
  await page.keyboard.type('Primeira conversa');
  // Tab fica dentro da janela.
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement.closest('dialog[open]')))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('article.anotacao')).toHaveCount(1);
  await expect(page.locator('article.anotacao').getByRole('button', { name: /^Alterar anotação/ })).toBeFocused();
  // F2 na tela da pessoa abre Alterar.
  await page.keyboard.press('F2');
  await expect(page.locator('dialog[open] h2')).toHaveText('Alterar Ana Souza');
  await page.keyboard.press('Escape');
});

// ---- Squads e cargos ---------------------------------------------------------------------------

test('ACE-23 Squads e cargos: axe WCAG 2.2 A/AA nas telas e janelas, alvos de 24 px e refluxo em 320 px', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await page.evaluate(() => {
    const s = window.__nww.store;
    s.createSquad({ name: 'CX Analytics', newChildren: ['Tech Lead', 'QA'] });
    s.createCargo({ name: 'Engenheiro de software', newChildren: ['Júnior', 'Pleno', 'Sênior'] });
    s.createCompany({ name: 'Accenture' });
    s.createPerson({ name: 'Ana Souza', squad: 'CX Analytics', cargo: 'Engenheiro de software', empresa: 'Itaú' });
  });
  await axe(page, 'Pessoas com Novo squad e Novo cargo');
  expect(await smallTargets(page), 'pessoas').toEqual([]);
  await page.locator('#nova-empresa').click();
  await axe(page, 'Nova empresa');
  expect(await smallTargets(page), 'Nova empresa').toEqual([]);
  await page.keyboard.press('Escape');
  for (const [btn, label] of [['#novo-squad', 'Novo squad'], ['#novo-cargo', 'Novo cargo']]) {
    await page.locator(btn).click();
    const novo = label === 'Novo squad' ? 'Novo papel' : 'Novo nível';
    await page.locator('dialog[open]').getByLabel(novo, { exact: true }).fill('Item novo');
    await page.locator('dialog[open]').getByLabel(novo, { exact: true }).press('Enter');
    await axe(page, label);
    expect(await smallTargets(page), label).toEqual([]);
    await page.locator('dialog[open]').getByRole('button', { name: 'Salvar' }).click();
    await axe(page, `${label} com erro`);
    await page.keyboard.press('Escape');
  }
  for (const route of ['#/pessoas/squads', '#/pessoas/cargos', '#/pessoas/empresas']) {
    await page.goto(`/${route}`);
    await page.waitForSelector('body.pronto');
    await axe(page, route);
    expect(await smallTargets(page), route).toEqual([]);
    const levels = await page.locator('main :is(h1, h2, h3)').evaluateAll((els) => els.map((e) => Number(e.tagName[1])));
    expect(levels[0]).toBe(1);
  }
  await page.setViewportSize({ width: 320, height: 700 });
  for (const route of ['#/pessoas', '#/pessoas/squads', '#/pessoas/cargos', '#/pessoas/empresas']) {
    await page.goto(`/${route}`);
    await page.waitForSelector('body.pronto');
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(320);
  }
});

test('ACE-TF axe na nota com tarefas, no campo Nova tarefa e na janela de tarefas abertas', async ({ page }) => {
  seed({ notes: [{ title: 'Com tarefas', laneId: 'inprogress', tasks: [{ text: 'Feita', done: true }, { text: 'Aberta', done: false }] }] });
  await openApp(page);
  await page.locator('a.cartao-titulo', { hasText: 'Com tarefas' }).click();
  const dlg = page.locator('dialog.janela-nota');
  await expect(dlg.getByRole('heading', { name: 'Tarefas, 1 de 2 concluídas' })).toBeVisible();
  await dlg.getByRole('button', { name: 'Nova tarefa' }).click();
  await axe(page, 'Nota com tarefas');
  await page.keyboard.press('Escape');
  await dlg.getByRole('combobox', { name: 'Status' }).selectOption({ label: 'Concluído' });
  await expect(page.getByRole('heading', { name: 'Concluir a nota com tarefas abertas?' })).toBeVisible();
  await axe(page, 'Janela de tarefas abertas');
});

test('ACE-VC axe na Home com vencimentos, na nota com a seção Vencimento e na janela Vence em', async ({ page }) => {
  const d = new Date(); d.setDate(d.getDate() - 1);
  const ontem = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  seed({ notes: [{ title: 'Com prazo', dueDate: ontem }, { title: 'Sem prazo' }] });
  await openApp(page);
  await expect(page.locator('#vencimentos')).toBeVisible();
  await axe(page, 'Home com vencimentos');
  // 320 px: sem rolagem lateral da página com o quinto cartão e a lista.
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('section.coluna-todo a.cartao-titulo', { hasText: 'Com prazo' }).click();
  await expect(page.locator('dialog.janela-nota section.vencimento')).toBeVisible();
  await axe(page, 'Nota com vencimento');
  await page.getByRole('button', { name: 'Alterar data…' }).click();
  await expect(page.getByRole('heading', { name: 'Vence em' })).toBeVisible();
  await axe(page, 'Janela Vence em');
});

test('ACE-FX axe na Home com fixadas e no menu da fixada; alvos de 24 px; 320 px sem rolagem lateral', async ({ page }) => {
  seed({ notes: [{ title: 'Contatos da equipe com um título bem comprido para quebrar a linha', pinned: 1 }, { title: 'Roteiro', pinned: 2 }, { title: 'Outra' }] });
  await openApp(page);
  await expect(page.locator('section.fixadas')).toBeVisible();
  await axe(page, 'Home com fixadas');
  expect(await smallTargets(page), 'Home com fixadas').toEqual([]);
  await page.getByRole('button', { name: 'Ações da fixada Roteiro' }).click();
  await expect(page.getByRole('menuitem', { name: 'Desafixar da Home' })).toBeVisible();
  await axe(page, 'Menu da fixada');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Ações da fixada Roteiro' })).toBeFocused();
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await axe(page, 'Home com fixadas em 320 px');
});

test('ACE-AC axe nas telas Squads, Cargos e Empresas com o acordeão de pessoas fechado e aberto; alvos de 24 px; 320 px', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await page.evaluate(() => {
    const s = window.__nww.store;
    s.createSquad({ name: 'CX Analytics', newChildren: ['QA'] });
    s.createCargo({ name: 'Analista', newChildren: ['Pleno'] });
    for (const n of ['Ana Souza', 'Bruno Lima com um nome bem comprido para quebrar a linha', 'Carla Dias']) s.createPerson({ name: n, squad: 'CX Analytics', papel: 'QA', cargo: 'Analista', nivel: 'Pleno', empresa: 'Itaú' });
  });
  for (const route of ['squads', 'cargos', 'empresas']) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/#/pessoas/${route}`);
    const summary = page.locator('summary').first();
    await expect(summary).toBeVisible();
    await axe(page, `${route} com o acordeão fechado`);
    // Nome do acordeão diz o número e o lugar; o estado aberto/fechado vem do próprio details.
    expect(await summary.evaluate((el) => el.textContent.trim())).toMatch(/^3 pessoas (no|na) /);
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.lista-acordeao').first()).toBeVisible();
    await axe(page, `${route} com o acordeão aberto`);
    expect(await smallTargets(page), route).toEqual([]);
    // Foco visível no acordeão.
    const outline = await summary.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline, `${route} foco`).not.toBe('none');
    await page.setViewportSize({ width: 320, height: 700 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${route} 320 px`).toBeLessThanOrEqual(320);
  }
});

test('ACE-AR axe na janela Nova anotação de qualquer tela (vazia, com erro e preenchida); rótulos; 320 px', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { const s = window.__nww.store; s.createPerson({ name: 'Ana Souza', squad: 'CX Analytics' }); s.createPerson({ name: 'Bruno Lima' }); });
  await page.keyboard.press('Control+Shift+KeyO');
  const dlg = page.locator('dialog.janela-anotacao[open]');
  await expect(dlg).toBeVisible();
  await expect(dlg).toHaveAttribute('aria-labelledby', /.+/);
  const who = dlg.getByRole('combobox', { name: 'Pessoa (obrigatório)' });
  await expect(who).toBeFocused();
  await expect(who).toHaveAttribute('aria-describedby', /.+/);
  await axe(page, 'Nova anotação vazia');
  expect(await smallTargets(page), 'Nova anotação').toEqual([]);
  await dlg.getByLabel('Texto').fill('texto sem pessoa');
  await page.keyboard.press('Escape');
  await expect(who).toHaveAttribute('aria-invalid', 'true');
  // A mensagem de erro faz parte da descrição do campo.
  const described = await who.evaluate((el) => el.getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id).textContent).join(' '));
  expect(described).toContain('Escolha a pessoa para salvar a anotação');
  await axe(page, 'Nova anotação com erro');
  await who.selectOption({ label: 'Bruno Lima' });
  await axe(page, 'Nova anotação preenchida');
  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await axe(page, 'Nova anotação em 320 px');
});

test('ACE-AC2 só um acordeão aberto: leitor de tela recebe expandido e recolhido certos; axe e 320 px nas três telas', async ({ page }) => {
  await openApp(page, '/#/pessoas');
  await page.evaluate(() => {
    const s = window.__nww.store;
    for (const n of ['Alfa', 'Beta']) {
      s.createSquad({ name: n, newChildren: [] });
      s.createCargo({ name: `Cargo ${n}`, newChildren: [] });
      for (const p of ['1', '2']) s.createPerson({ name: `${n} ${p}`, squad: n, cargo: `Cargo ${n}`, empresa: `Empresa ${n}` });
    }
  });
  for (const [route, a, b] of [['squads', 'Alfa', 'Beta'], ['cargos', 'Cargo Alfa', 'Cargo Beta'], ['empresas', 'Empresa Alfa', 'Empresa Beta']]) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/#/pessoas/${route}`);
    const sa = page.locator('tbody tr', { has: page.locator('th', { hasText: a }) }).locator('summary');
    const sb = page.locator('tbody tr', { has: page.locator('th', { hasText: b }) }).locator('summary');
    await sa.focus();
    await page.keyboard.press('Enter');
    await sb.focus();
    await page.keyboard.press('Enter');
    // O estado que chega à árvore de acessibilidade do navegador (o que o NVDA e o VoiceOver leem).
    const cdp = await page.context().newCDPSession(page);
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const expanded = (name) => {
      const n = nodes.find((x) => x.name && x.name.value === name && (x.properties || []).some((p) => p.name === 'expanded'));
      return n ? n.properties.find((p) => p.name === 'expanded').value.value : 'sem estado';
    };
    const where = route === 'empresas' ? 'na empresa' : route === 'cargos' ? 'no cargo' : 'no squad';
    expect(expanded(`2 pessoas ${where} ${a}`), `${route}: ${a}`).toBe(false);
    expect(expanded(`2 pessoas ${where} ${b}`), `${route}: ${b}`).toBe(true);
    await cdp.detach();
    expect(await sa.evaluate((el) => el.parentElement.open), `${route} primeiro recolhido`).toBe(false);
    expect(await sb.evaluate((el) => el.parentElement.open), `${route} segundo expandido`).toBe(true);
    const states = await page.evaluate(() => [...document.querySelectorAll('summary')].map((s) => s.parentElement.open));
    expect(states.filter(Boolean).length, route).toBe(1);
    await axe(page, `${route} com um acordeão aberto`);
    await page.setViewportSize({ width: 320, height: 700 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${route} 320 px`).toBeLessThanOrEqual(320);
  }
});

test('ACE-PJ axe em Projetos (com e sem filtros), na janela de cadastro (com erro), na página do projeto e em Releases e Sprints; alvos; 320 px', async ({ page }) => {
  seed({ notebooks: [{ id: 'nb1', name: 'Portal' }], notes: [{ title: 'Levantar métricas', notebookId: 'nb1', laneId: 'inprogress' }] });
  await openApp(page, '/#/projetos');
  const id = await page.evaluate(() => {
    const s = window.__nww.store;
    s.createSquad({ name: 'CX Analytics', newChildren: [] });
    s.createPerson({ name: 'Ana Souza', squad: 'CX Analytics', papel: 'Tech Lead' });
    s.createMilestone('releases', { name: '2027.1' });
    s.createMilestone('sprints', { name: 'Sprint 12' });
    const p = s.createProject({ title: 'Portal do cliente com um título bem comprido para quebrar a linha', priority: 'high', squads: ['CX Analytics'], release: '2027.1', sprint: 'Sprint 12', notebookIds: ['nb1'], laneId: 'inprogress' }).project;
    s.createProjectNote(p.id, { content: '<p>Kickoff</p>' });
    s.createProject({ title: 'App', laneId: 'blocked' });
    return p.id;
  });
  const check = async (what) => {
    await axe(page, what);
    expect(await smallTargets(page), what).toEqual([]);
  };
  await page.goto('/#/projetos');
  await check('Projetos');
  // Rótulos visíveis em todos os filtros; a legenda diz o que está aparecendo.
  for (const l of ['Buscar no título', 'Mostrar', 'Status', 'Squad', 'Prioridade', 'Release', 'Sprint']) await expect(page.getByLabel(l, { exact: true })).toBeVisible();
  await page.getByLabel('Squad').selectOption('CX Analytics');
  await expect(page.locator('caption')).toHaveText('Projetos ativos do squad CX Analytics, 1');
  await check('Projetos com filtro');
  await page.getByRole('button', { name: 'Ações do projeto App' }).count();
  await page.getByRole('button', { name: 'Nova ideia ou projeto' }).click();
  await check('Nova ideia ou projeto');
  await page.locator('dialog[open]').getByRole('button', { name: 'Salvar' }).click();
  const title = page.locator('dialog[open]').getByLabel('Título (obrigatório)');
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  const described = await title.evaluate((el) => el.getAttribute('aria-describedby').split(' ').map((x) => document.getElementById(x).textContent).join(' '));
  expect(described).toContain('Digite o título da ideia ou projeto');
  await check('Nova ideia ou projeto com erro');
  await page.keyboard.press('Escape');
  await page.goto(`/#/projetos/${id}`);
  await page.locator('summary').first().click();
  await check('Página do projeto');
  for (const r of ['#/projetos/releases', '#/projetos/sprints']) { await page.goto(`/${r}`); await check(r); }
  for (const r of ['#/projetos', `#/projetos/${id}`]) {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(`/${r}`);
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${r} 320 px`).toBeLessThanOrEqual(320);
    await axe(page, `${r} em 320 px`);
    await page.setViewportSize({ width: 1280, height: 800 });
  }
});

test('ACE-PIM importação de projetos: axe em Configurações com o resumo, resumo anunciado sem mover o foco', async ({ page }) => {
  await openApp(page, '/#/configuracoes');
  const btn = page.getByRole('button', { name: 'Importar projetos (Excel)…' });
  await expect(btn).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await btn.click();
  await (await chooser).setFiles('tests/fixtures/projetos-openpyxl.xlsx');
  await waitAnnouncement(page, /^Importados 4 projetos/);
  await expect(page.locator('#resultado-importacao-projetos')).toBeVisible();
  await expect(btn).toBeFocused();
  await axe(page, 'Configurações com o resumo da importação de projetos');
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('ACE-MO axe em Modelos (vazia e com modelos), em Nova nota com Usar modelo e em Salvar como modelo; alvos de 24 px; 320 px', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'One-on-one', content: '<h2>Combinados</h2><p>x</p>' }] });
  await openApp(page, '/#/notas/modelos');
  const check = async (what) => { await axe(page, what); expect(await smallTargets(page), what).toEqual([]); };
  await check('Modelos vazia');
  await page.evaluate(() => window.__nww.store.saveAsTemplate('n1', { name: 'One-on-one com a pessoa, modelo de nome bem comprido' }));
  await check('Modelos');
  await page.keyboard.press('Control+Shift+KeyF');
  await expect(page.locator('dialog[open]').getByLabel('Usar modelo')).toBeVisible();
  await check('Nova nota com Usar modelo');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await axe(page, 'Modelos em 320 px');
  await page.goto('/#/nota/n1');
  await page.locator('.janela-nota').getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: 'Salvar como modelo…' }).click();
  await check('Salvar como modelo');
});

test('ACE-TIP tipos de anotação e busca nas anotações: axe, alvos de 24 px e 320 px', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'Nota' }] });
  await openApp(page);
  const check = async (what) => { await axe(page, what); expect(await smallTargets(page), what).toEqual([]); };
  const id = await page.evaluate(() => {
    const s = window.__nww.store;
    const p = s.createPerson({ name: 'Ana Souza' }).person;
    s.createAnnotation(p.id, { content: '<p>Conduziu a crise com calma.</p>', type: 'Elogio' });
    s.createAnnotation(p.id, { content: '<p>Sem tipo.</p>' });
    return p.id;
  });
  for (const w of [1280, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto('/#/pessoas/tipos');
    await check(`Tipos ${w}`);
    await page.goto(`/#/pessoas/${id}`);
    await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('Elogio');
    await check(`Histórico filtrado ${w}`);
    await page.getByRole('button', { name: /^Tipo da anotação/ }).click();
    await check(`Menu Tipo ${w}`);
    await page.keyboard.press('Escape');
    await page.locator('#nova-anotacao').click();
    await check(`Nova anotação ${w}`);
    await page.keyboard.press('Escape');
    await page.goto('/#/pessoas');
    await page.getByLabel('Buscar nas anotações').fill('crise');
    await check(`Busca ${w}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
  }
});

test('ACE-AGE próxima conversa: axe, alvos de 24 px e 320 px', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'Nota' }] });
  await openApp(page);
  const check = async (what) => { await axe(page, what); expect(await smallTargets(page), what).toEqual([]); };
  const id = await page.evaluate(() => {
    const s = window.__nww.store;
    const p = s.createPerson({ name: 'Ana Souza' }).person;
    s.addTopic(p.id, 'Certificação de nuvem com um texto bem comprido para quebrar a linha no celular', '2026-01-10');
    s.addTopic(p.id, 'Férias', '2026-01-10'); s.toggleTopic(p.id, 1, true);
    return p.id;
  });
  for (const w of [1280, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto(`/#/pessoas/${id}`);
    await page.getByRole('button', { name: 'Novo assunto' }).click();
    await check(`Próxima conversa ${w}`);
    await page.keyboard.press('Escape');
    await page.locator('#encerrar-conversa').click();
    await check(`Encerrar ${w}`);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Criar…' }).click();
    await page.getByRole('menuitem', { name: 'Assunto para uma pessoa…' }).click();
    await check(`Assunto para uma pessoa ${w}`);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
  }
});

test('ACE-NIV o que se espera de cada nível: axe, alvos de 24 px e 320 px', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'Nota' }] });
  await openApp(page);
  const check = async (what) => { await axe(page, what); expect(await smallTargets(page), what).toEqual([]); };
  const [id, cargo] = await page.evaluate(() => {
    const s = window.__nww.store;
    const c = s.createCargo({ name: 'Engenheiro', newChildren: ['Júnior', 'Pleno', 'Sênior'] }).item;
    const p = s.createPerson({ name: 'Ana Souza', cargo: 'Engenheiro', nivel: 'Pleno' }).person;
    const a = s.createAnnotation(p.id, { content: '<p>Conduziu a crise.</p>', type: 'Elogio' });
    const es = c.levelIds.map((l) => s.addExpectation(c.id, l, 'Resolve sozinho os problemas da squad, mesmo os mais compridos de explicar'));
    s.setGrowthState(p.id, es[0].id, 'ok'); s.setGrowthExamples(p.id, es[1].id, [a.id]);
    return [p.id, c.id];
  });
  for (const w of [1280, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto(`/#/pessoas/expectativas?cargo=${cargo}`);
    await check(`Expectativas ${w}`);
    await page.getByRole('button', { name: 'Nova expectativa de Pleno' }).click();
    await check(`Nova expectativa ${w}`);
    await page.goto(`/#/pessoas/${id}`);
    await page.locator('.niveis-anteriores summary').click();
    await check(`Nível e próximo passo ${w}`);
    await page.getByRole('button', { name: /^Ligar anotação/ }).first().click();
    await check(`Ligar anotação ${w}`);
    await page.keyboard.press('Escape');
    await page.goto('/#/pessoas/cargos');
    await check(`Cargos ${w}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
  }
});

test('ACE-PNI próximo nível depois de SR: axe nos dois temas, alvos de 24 px, títulos e 320 px', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'Nota' }] });
  await page.emulateMedia({ reducedMotion: 'reduce' }); // sem a transição de cor na troca de tema
  await openApp(page);
  const id = await page.evaluate(() => {
    const s = window.__nww.store;
    const c = s.createCargo({ name: 'Engenheiro', newChildren: ['PL', 'SR'] }).item;
    const g = s.createCargo({ name: 'gestor', newChildren: ['Spec', 'Coordenador'] }).item;
    s.addExpectation(c.id, c.levelIds[1], 'Conduz iniciativas que passam por mais de uma squad');
    s.addExpectation(g.id, g.levelIds[1], 'Faz conversas individuais regulares, com combinados registrados e acompanhados');
    return s.createPerson({ name: 'Ana Souza', cargo: 'Engenheiro', nivel: 'SR' }).person.id;
  });
  for (const theme of ['claro', 'escuro']) for (const w of [1280, 320]) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-tema', t), theme);
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto(`/#/pessoas/${id}`);
    for (const v of ['', 'coord', 'spec']) {
      await page.locator('#proximo-nivel').selectOption(v);
      await axe(page, `Próximo nível ${theme} ${w} ${v}`);
      expect(await smallTargets(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    }
  }
});

test('ACE-CAN candidatos: axe, alvos de 24 px e 320 px', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'Nota' }] });
  await openApp(page);
  const check = async (what) => { await axe(page, what); expect(await smallTargets(page), what).toEqual([]); };
  const id = await page.evaluate(() => {
    const s = window.__nww.store;
    const c = s.createCandidate({ name: 'Ana Souza de Albuquerque Cavalcanti', phone: '(11) 98888-1234', email: 'ana.souza.albuquerque@empresa.com.br', profile: 'QA', level: 'Pleno', stage: 'waiting', notes: '<p>x</p>' });
    s.createCandidate({ name: 'Bia', stage: 'approved' });
    return c.id;
  });
  for (const w of [1280, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto('/#/pessoas/candidatos');
    await check(`Candidatos ${w}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    await page.getByRole('button', { name: /^Ações de Ana/ }).click();
    await check(`Ações ${w}`);
    await page.keyboard.press('Escape');
    await page.locator('#novo-candidato').click();
    await dialogSubmit(page);
    await check(`Novo candidato com erro ${w}`);
    await page.keyboard.press('Escape');
    await page.goto(`/#/pessoas/candidatos?id=${id}`);
    await check(`Página do candidato ${w}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    await page.getByRole('button', { name: 'Excluir…' }).click();
    await check(`Excluir ${w}`);
    await page.keyboard.press('Escape');
  }
});
async function dialogSubmit(page) { await page.locator('dialog[open]').getByRole('button', { name: 'Salvar' }).click(); }

test('ACE-ANX anexos: axe, alvos de 24 px e 320 px', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'Nota' }] });
  await openApp(page);
  const check = async (what) => { await axe(page, what); expect(await smallTargets(page), what).toEqual([]); };
  await page.evaluate(() => window.__nww.store.addAttachments('n1', [{ dir: 'n1', file: 'a.pdf', name: 'Relatório trimestral de indicadores com um nome bem comprido.pdf', size: 5000, addedAt: '2026-01-10T10:00:00Z' }]));
  for (const w of [1280, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto('/#/');
    await page.goto('/#/nota/n1');
    await expect(page.locator('.anexo')).toContainText('O arquivo não está nesta pasta.');
    await check(`Anexos ${w}`);
    expect(await page.evaluate(() => { const d = document.querySelector('.janela-nota'); return d.scrollWidth - d.clientWidth; })).toBeLessThanOrEqual(0);
  }
});

test.describe('com o campo que mostra a formatação (o padrão)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('ACE-EDT editor formatado, menu Tabela, Linkar nota e seções de links: axe, elementos de verdade, 24 px e 320 px, claro e escuro', async ({ page }) => {
    seed({ notes: [{ id: 'n1', title: 'Ata', content: '<h2>Decisões</h2><ul><li><p>um</p></li><li><p>dois</p></li></ul><table><thead><tr><th>Coluna A</th><th>Coluna B</th></tr></thead><tbody><tr><td>1</td><td>palavra bem compridaaaaaaaaaaaaaaaaaaaa</td></tr></tbody></table><p>Ver <a href="nota:n2">Kickoff</a></p>' }, { id: 'n2', title: 'Kickoff', content: '<p><a href="nota:n1">ata</a></p>' }] });
    await openApp(page);
    const check = async (what) => { await axe(page, what); expect(await smallTargets(page), what).toEqual([]); };
    for (const [w, scheme] of [[1280, 'light'], [320, 'dark']]) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto('/#/');
      await page.goto('/#/nota/n1?foco=conteudo');
      const f = page.locator('.janela-nota').getByRole('textbox', { name: 'Conteúdo' });
      await expect(f).toBeFocused();
      // O leitor de tela encontra título, lista e tabela dentro do campo.
      await expect(f.getByRole('heading', { level: 2, name: 'Decisões' })).toHaveCount(1);
      await expect(f.getByRole('listitem')).toHaveCount(2);
      await expect(f.getByRole('columnheader', { name: 'Coluna A' })).toHaveCount(1);
      await check(`Editor ${w}`);
      await f.locator('td').first().click();
      await page.locator('.janela-nota').getByRole('button', { name: 'Tabela', exact: true }).click();
      await expect(page.getByRole('menuitem')).toHaveText(['Incluir linha acima', 'Incluir linha abaixo', 'Incluir coluna antes', 'Incluir coluna depois', 'Excluir linha', 'Excluir coluna', 'Excluir tabela']);
      await check(`Menu Tabela ${w}`);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Linkar nota…' }).click();
      await check(`Linkar nota ${w}`);
      await page.keyboard.press('Escape');
      expect(await page.evaluate(() => { const d = document.querySelector('.janela-nota'); return d.scrollWidth - d.clientWidth; }), `${w}`).toBeLessThanOrEqual(0);
    }
  });
});

test('ACE-PEX exportar projetos: axe em Configurações com o resumo, resumo anunciado sem mover o foco', async ({ page }) => {
  await openApp(page, '/#/configuracoes');
  await page.evaluate(() => window.__nww.store.createProject({ title: 'Portal do cliente' }));
  const btn = page.getByRole('button', { name: 'Exportar projetos (Excel)' });
  const download = page.waitForEvent('download');
  await btn.click();
  await download;
  await waitAnnouncement(page, /^Exportados 1 projeto e 0 anotações/);
  await expect(page.locator('#resultado-exportacao-projetos')).toBeVisible();
  await expect(btn).toBeFocused();
  await axe(page, 'Configurações com o resumo da exportação de projetos');
});
