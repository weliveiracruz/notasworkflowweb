// Critérios LAY-01 a LAY-11 do layout no padrão visual do Itaú (docs/LAYOUT-ITAU.md, seção 10).
// LAY-12 é a suíte inteira passando com as metas de desempenho.
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { seed, openApp, activeInfo } from '../helpers.mjs';

const ROUTES = ['#/', '#/notas', '#/pessoas', '#/projetos', '#/projetos/releases', '#/projetos/sprints', '#/lixeira', '#/configuracoes', '#/busca?q=caf'];

function sample() {
  seed({
    folders: [{ id: 'f1', name: 'Projetos' }],
    notebooks: [{ id: 'nb1', name: 'Site', folderId: 'f1' }],
    notes: [
      { title: 'Comprar café', pinned: 1 }, { title: 'Outra nota' },
      { title: 'Revisar relatório mensal com um título bem comprido para quebrar a linha', laneId: 'inprogress', notebookId: 'nb1', pinned: 2 },
      { title: 'Aguardando aprovação', laneId: 'blocked', folderId: 'f1' },
      { title: 'Enviar e-mail', laneId: 'done' },
    ],
  });
}

/** Elementos com texto próprio dentro de um seletor, com tamanho e peso calculados. */
async function textStyles(page, selector) {
  return page.evaluate((sel) => {
    const out = [];
    for (const root of document.querySelectorAll(sel)) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent.trim()) continue;
        const el = n.parentElement;
        if (el.closest('.visualmente-oculto')) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const cs = getComputedStyle(el);
        out.push({ text: n.textContent.trim().slice(0, 30), size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight) });
      }
    }
    return out;
  }, selector);
}

test('LAY-01 todo texto da faixa laranja tem pelo menos 20 px e negrito', async ({ page }) => {
  sample();
  await openApp(page);
  const styles = await textStyles(page, '.topo-marca');
  expect(styles.length).toBeGreaterThan(5);
  const bad = styles.filter((s) => s.size < 20 || s.weight < 700);
  expect(bad, JSON.stringify(bad)).toEqual([]);
});

test('LAY-02 todo botão principal tem texto de pelo menos 20 px em negrito', async ({ page }) => {
  sample();
  await openApp(page);
  const bad = [];
  const check = async (where) => {
    const found = await page.evaluate(() => [...document.querySelectorAll('.botao.primario')].filter((b) => b.getBoundingClientRect().width)
      .map((b) => { const cs = getComputedStyle(b); return { text: b.textContent.trim(), size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight) }; }));
    for (const f of found) if (f.size < 20 || f.weight < 700) bad.push(`${where}: ${JSON.stringify(f)}`);
    return found.length;
  };
  let total = 0;
  for (const r of ROUTES) { await page.goto(`/${r}`); await page.waitForSelector('body.pronto'); total += await check(r); }
  await page.goto('/#/');
  await page.locator('a.cartao-titulo').first().click();
  await page.locator('dialog[open]').waitFor();
  total += await check('nota');
  expect(total).toBeGreaterThan(6);
  expect(bad).toEqual([]);
});

test('LAY-04 nenhuma cor antiga fica em src/ ou static/', () => {
  const old = /#(EC7000|1C2B6B|A84A00|FDEBDC)\b|"(EC7000|1C2B6B)"/i;
  const hits = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = path.join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(css|js|mjs|html)$/.test(f) && old.test(readFileSync(p, 'utf8'))) hits.push(p);
    }
  };
  walk('src');
  walk('static');
  expect(hits).toEqual([]);
});

test('LAY-05 e LAY-06 ordem de tabulação e nomes do cabeçalho iguais aos da 2.0.0 (mais Projetos no menu)', async ({ page }) => {
  sample();
  await openApp(page);
  await page.locator('body').focus();
  const seen = [];
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    const a = await activeInfo(page);
    seen.push(a.text || `#${a.id}`);
  }
  expect(seen).toEqual([
    'Pular para o conteúdo', 'Home', 'Notas', 'Pessoas', 'Projetos', 'Lixeira', 'Configurações',
    '#campo-busca', 'Buscar', 'Criar…', 'Atalhos', 'Ajuda (abre em nova aba)',
  ]);
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(1);
  await expect(page.getByRole('search')).toHaveCount(1);
  await expect(page.getByRole('searchbox', { name: 'Buscar notas' })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Avisos' })).toHaveCount(1);
});

test('LAY-07 cartões de resumo: status e quantidade no nome; o foco vai para o título da raia', async ({ page }) => {
  sample();
  await openApp(page);
  const cards = page.getByRole('list', { name: 'Resumo das raias' }).getByRole('button');
  await expect(cards).toHaveCount(5); // quatro status + Atrasadas e próximos 7 dias
  for (const name of ['Backlog, 2 notas', 'Em andamento, 1 nota', 'Bloqueado, 1 nota', 'Concluído (15 dias), 1 nota']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(1);
  }
  for (const [i, lane] of [[0, 'todo'], [1, 'inprogress'], [2, 'blocked'], [3, 'done']]) {
    await cards.nth(i).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(`#coluna-${lane}`)).toBeFocused();
  }
  // O texto do resumo continua para o leitor de tela.
  await expect(page.locator('#resumo-status')).toHaveText(/^Backlog 2, Em andamento 1, Bloqueado 1, Concluído nos últimos 15 dias 1$/);
});

test('LAY-08 sem rolagem horizontal da página em 320 px e nos zooms de 200% e 400%', async ({ page }) => {
  sample();
  await openApp(page);
  const bad = [];
  // 1280 px com zoom de 400% equivale a 320 px de largura; com 200%, a 640 px.
  for (const width of [320, 640]) {
    await page.setViewportSize({ width, height: 800 });
    for (const r of ROUTES) {
      await page.goto(`/${r}`);
      await page.waitForSelector('body.pronto');
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 0) bad.push(`${width} px ${r}: ${over} px a mais`);
    }
  }
  expect(bad).toEqual([]);
});

for (const scheme of ['light', 'dark']) {
  test(`LAY-09 foco visível no cabeçalho, nos cartões e na tabela (tema ${scheme === 'light' ? 'claro' : 'escuro'})`, async ({ page }) => {
    sample();
    await page.emulateMedia({ colorScheme: scheme });
    await openApp(page);
    const targets = ['#navegacao a[data-rota="notas"]', '#campo-busca', '#botao-atalhos', '.cartao-resumo', 'a.cartao-titulo', '.rodape a'];
    for (const sel of targets) {
      await page.locator(sel).first().focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const st = await page.evaluate(() => { const cs = getComputedStyle(document.activeElement); return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) }; });
      expect(st.style, sel).not.toBe('none');
      expect(st.width, sel).toBeGreaterThanOrEqual(2);
    }
  });
}

test('LAY-10 em alto contraste, cartões, etiquetas e botões mantêm borda', async ({ page }) => {
  sample();
  await page.emulateMedia({ forcedColors: 'active' });
  await openApp(page);
  const res = await page.evaluate(() => ['.cartao-resumo', '.coluna', '.fixadas', '.etiqueta', '.botao.primario', '.botao.secundario'].map((sel) => {
    const el = document.querySelector(sel);
    const cs = getComputedStyle(el);
    return { sel, style: cs.borderTopStyle, width: parseFloat(cs.borderTopWidth) };
  }));
  for (const r of res) {
    expect(r.style, r.sel).not.toBe('none');
    expect(r.width, r.sel).toBeGreaterThan(0);
  }
});

test('LAY-11 funciona sem as fontes Itaú: a pilha cai na fonte do sistema', async ({ page }) => {
  sample();
  await openApp(page);
  const f = await page.evaluate(() => ({
    body: getComputedStyle(document.body).fontFamily,
    h1: getComputedStyle(document.querySelector('h1')).fontFamily,
    itau: document.fonts.check('16px "Itau Text"'),
  }));
  expect(f.body).toMatch(/^"Itau Text", system-ui/);
  expect(f.h1).toMatch(/^"Itau Display", "Itau Text", system-ui/);
  // Nenhuma fonte é carregada de fora: só as instaladas no computador.
  const css = readFileSync('src/css/app.css', 'utf8') + readFileSync('src/css/tokens.css', 'utf8');
  expect(css).not.toMatch(/@font-face|url\(/);
  expect(typeof f.itau).toBe('boolean');
});
