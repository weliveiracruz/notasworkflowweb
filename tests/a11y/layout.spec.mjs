// Critérios LAY-01 a LAY-11 do layout no padrão visual do Itaú (docs/LAYOUT-ITAU.md, seção 10).
// LAY-12 é a suíte inteira passando com as metas de desempenho.
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { seed, openApp, activeInfo } from '../helpers.mjs';

const ROUTES = ['#/', '#/notas', '#/notas/modelos', '#/pessoas', '#/pessoas/tipos', '#/pessoas/candidatos', '#/projetos', '#/projetos/tipos', '#/projetos/releases', '#/projetos/sprints', '#/lixeira', '#/configuracoes', '#/busca?q=caf'];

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

// ---- Ajuste fino de layout (dez/2026): cada correção da auditoria medida na tela ----------------

async function team(page) {
  return page.evaluate(() => {
    const s = window.__nww.store;
    s.createSquad({ name: 'CX Analytics', newChildren: ['QA'] });
    const ana = s.createPerson({ name: 'Ana Souza', squad: 'CX Analytics', papel: 'QA', empresa: 'Itaú' }).person;
    s.createAnnotation(ana.id, { content: '<p>Conversa sobre carreira.</p>' });
    s.createMilestone('releases', { name: '2027.1' });
    s.createProject({ title: 'Portal do cliente', release: '2027.1', squads: ['CX Analytics'], notebookIds: ['nb1'] });
    return ana.id;
  });
}
const SCREENS = (ana) => ['#/', '#/notas', '#/notas/modelos', '#/busca?q=caf', '#/pessoas', `#/pessoas/${ana}`, '#/pessoas/squads', '#/pessoas/empresas', '#/pessoas/tipos', '#/pessoas/candidatos', '#/projetos', '#/projetos/tipos', '#/projetos/releases', '#/projetos/sprints', '#/lixeira', '#/configuracoes'];

test('LAY-11 (A1) nenhuma tela escreve “null” ou “undefined”', async ({ page }) => {
  sample();
  await openApp(page);
  const ana = await team(page);
  for (const w of [1280, 375]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const r of SCREENS(ana)) {
      await page.goto(`/${r}`);
      await page.waitForTimeout(100);
      const bad = await page.evaluate(() => /(^|[\s>])(null|undefined)([\s<.,]|$)/.test(document.body.innerText));
      expect(bad, `${r} em ${w} px`).toBe(false);
    }
  }
});

test('LAY-12 (A2) coluna Ações: com botões de texto, o texto termina na mesma borda do título; com “…”, centralizados', async ({ page }) => {
  sample();
  await openApp(page);
  const ana = await team(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  const right = async () => page.evaluate(() => {
    const text = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
    return [...document.querySelectorAll('table.tabela')].filter((t) => t.querySelector('th.col-acoes')).map((t) => {
      const th = text(t.querySelector('th.col-acoes'));
      return [...t.querySelectorAll('td.col-acoes')].map((td) => { const b = [...td.querySelectorAll('.botao.texto')].pop(); return b ? Math.round(text(b).right - th.right) : 0; });
    }).flat();
  });
  for (const r of ['#/pessoas', '#/pessoas/squads', '#/pessoas/empresas', '#/projetos/releases']) {
    await page.goto(`/${r}`);
    const d = await right();
    expect(d.length, r).toBeGreaterThan(0);
    expect(d.every((x) => Math.abs(x) <= 1), `${r}: ${d}`).toBe(true);
  }
  // Notas e projetos: título e botão “…” no mesmo eixo.
  for (const [r, sel] of [['#/', 'table.tabela-notas'], ['#/projetos', 'table.tabela-projetos']]) {
    await page.goto(`/${r}`);
    const d = await page.evaluate((s) => {
      const t = document.querySelector(s);
      const c = (el) => { const x = el.getBoundingClientRect(); return x.left + x.width / 2; };
      const r_ = document.createRange(); r_.selectNodeContents(t.querySelector('th.col-acoes'));
      const th = r_.getBoundingClientRect();
      return Math.round(c(t.querySelector('td.col-acoes button')) - (th.left + th.width / 2));
    }, sel);
    expect(Math.abs(d), r).toBeLessThanOrEqual(1);
  }
  // Os botões não passam da borda da tabela (nada de rolagem lateral por causa deles).
  await page.goto('/#/pessoas');
  expect(await page.evaluate(() => [...document.querySelectorAll('.tabela-rolagem')].every((x) => x.scrollWidth <= x.clientWidth))).toBe(true);
  await page.goto(`/#/pessoas/${ana}`);
  // (A3) o texto do primeiro botão de texto alinha com o conteúdo da anotação; o toque continua com 44 px.
  const a3 = await page.evaluate(() => {
    const b = document.querySelector('article.anotacao .linha-botoes .botao.texto');
    const r = document.createRange(); r.selectNodeContents(b);
    return { d: Math.round(r.getBoundingClientRect().left - document.querySelector('article.anotacao h3').getBoundingClientRect().left), h: b.getBoundingClientRect().height };
  });
  expect(Math.abs(a3.d)).toBeLessThanOrEqual(1);
  expect(a3.h).toBeGreaterThanOrEqual(44);
});

test('LAY-13 (A4) cartões de resumo compactos: até 150 px (eram 170), mesma altura na linha; 5, 3 e 2 colunas', async ({ page }) => {
  sample();
  await openApp(page);
  for (const [w, cols] of [[1280, 5], [1024, 3], [375, 2]]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto('/#/');
    const r = await page.evaluate(() => [...document.querySelectorAll('.cartoes-resumo .cartao-resumo')].map((b) => { const x = b.getBoundingClientRect(); return [Math.round(x.top), Math.round(x.height)]; }));
    const rows = new Map();
    for (const [top, hgt] of r) rows.set(top, [...(rows.get(top) || []), hgt]);
    expect([...rows.values()][0].length, `${w} px`).toBe(cols);
    for (const hs of rows.values()) expect(new Set(hs).size, `${w} px: mesma altura na linha`).toBe(1);
    if (w >= 768) {
      // 117 px com Inter, San Francisco ou Segoe UI; 142 px com a DejaVu, mais larga (GitHub); antes, 170 px.
      expect(Math.max(...r.map(([, hgt]) => hgt)), `${w} px`).toBeLessThanOrEqual(150);
    } else {
      // Celular: o que conta é a rolagem até a primeira raia. Antes, um cartão por linha: 550 px com
      // a Inter. Agora, duas colunas: 462 px com a DejaVu (GitHub), menos com Inter, SF ou Segoe UI.
      const block = await page.evaluate(() => Math.round(document.querySelector('.cartoes-resumo').getBoundingClientRect().height));
      expect(block, `${w} px: altura dos cartões`).toBeLessThanOrEqual(500);
    }
  }
});

test('LAY-14 (A5, A9) celular: título da tabela com pelo menos 12 rem (rola dentro do cartão) e filtros na largura toda', async ({ page }) => {
  sample();
  await openApp(page);
  await team(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/#/');
  const w = await page.evaluate(() => [...document.querySelectorAll('.tabela-notas th.col-titulo')].map((x) => x.getBoundingClientRect().width));
  expect(Math.min(...w)).toBeGreaterThanOrEqual(192);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.goto('/#/pessoas');
  const f = await page.evaluate(() => {
    const box = document.querySelector('main .filtros-busca').getBoundingClientRect();
    const sels = [...document.querySelectorAll('main .filtros-busca select')].map((s) => s.getBoundingClientRect());
    return { full: sels.every((s) => Math.abs(s.width - box.width) <= 1), gaps: sels.slice(1).map((s, i) => Math.round(s.top - sels[i].bottom)) };
  });
  expect(f.full).toBe(true);
  // Entre um campo e o próximo: o rótulo (24 px) e 16 px de espaço.
  for (const g of f.gaps) expect(g).toBeLessThanOrEqual(48);
});

test('LAY-15 (A6, A7, A10) barra de formatação numa linha; linha de situação alinhada; cartão de filtros da Busca com 24 px', async ({ page }) => {
  sample();
  await openApp(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  // As duas partes (salvamento e contagem) visíveis: o centro vertical das duas é o mesmo.
  const centers = () => page.evaluate(() => [...document.querySelectorAll('.estado > span')]
    .filter((x) => !x.hidden && x.getBoundingClientRect().height)
    .map((x) => { const r = x.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
  // Mede numa leitura só (a linha é reescrita a cada salvamento): -1 enquanto uma das partes some.
  await expect.poll(async () => { const c = await centers(); return c.length === 2 ? new Set(c).size : -1; }).toBe(1);
  await page.goto('/#/busca?q=caf');
  const card = await page.evaluate(() => { const c = document.querySelector('main .filtros-busca'); const f = c.querySelector('.campo'); const a = c.getBoundingClientRect(); const b = f.getBoundingClientRect(); return [Math.round(b.top - a.top), Math.round(a.bottom - b.bottom)]; });
  expect(card[0]).toBe(card[1]);
  await page.goto('/#/');
  await page.locator('a.cartao-titulo').first().click();
  await page.locator('.barra-formatacao button').last().waitFor(); // a janela abre um pouco depois do clique
  const lines = await page.evaluate(() => new Set([...document.querySelectorAll('.barra-formatacao button')].map((b) => Math.round(b.getBoundingClientRect().top))).size);
  expect(lines).toBe(1);
});

test('LAY-16 (A8) parágrafos e dicas com no máximo 80 caracteres por linha', async ({ page }) => {
  sample();
  await openApp(page);
  const ana = await team(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const r of SCREENS(ana)) {
    await page.goto(`/${r}`);
    const long = await page.evaluate(() => [...document.querySelectorAll('main p, .dica')].filter((p) => {
      const cs = getComputedStyle(p);
      if (!p.textContent.trim() || p.textContent.trim().length < 90 || !p.getBoundingClientRect().width) return false;
      // Caracteres por linha: largura da linha dividida pela largura média de um caractere desta fonte.
      const probe = document.createElement('span');
      probe.style.cssText = `font:${cs.font};position:absolute;visibility:hidden;white-space:nowrap`;
      probe.textContent = 'abcdefghij klmnopqrs tuvwxyz ABCDE ãéíóú 0123456789';
      document.body.append(probe);
      const avg = probe.getBoundingClientRect().width / probe.textContent.length;
      probe.remove();
      return p.getBoundingClientRect().width / avg > 80;
    }).map((p) => p.textContent.trim().slice(0, 30)));
    expect(long, r).toEqual([]);
  }
});
