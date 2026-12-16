// Testes de desempenho (PERF-xx) com 10 mil e 50 mil notas, cada uma num arquivo .md na
// pasta notas. Limites da seção 13 da especificação; percentil 95. Os números medidos vão
// para reports/desempenho.json.
import { test, expect } from '@playwright/test';
import { writeFileSync, mkdirSync, existsSync, readFileSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { resetData, VAULT_DIR } from '../helpers.mjs';
import { generate } from '../gerar-massa.mjs';
import { buildLayout } from '../../src/core/vault.js';

/** Grava as notas como a ferramenta grava: um .md por nota, pastas e cadernos como pastas. */
function writeVault(data) {
  const layout = buildLayout(data);
  const made = new Set();
  for (const [rel, text] of layout.files) {
    const full = path.join(VAULT_DIR, rel);
    const dir = path.dirname(full);
    if (!made.has(dir)) { mkdirSync(dir, { recursive: true }); made.add(dir); }
    writeFileSync(full, text);
  }
  return layout;
}

// Metas para as notas em arquivos .md, com a leitura e a gravação dos arquivos num Web Worker
// (dez/2026): cerca do dobro do medido no Chromium, para caber a variação do GitHub Actions,
// do Firefox e do WebKit. Busca, status e abrir nota mantêm as metas originais.
// A memória medida é a da página; a do Worker não entra em performance.memory.
// Abrir de novo (cache do navegador, dez/2026): medido 0,5 s / 1,9 s no Chromium; meta 1,5 s / 5 s.
// Conferir a pasta depois de abrir pelo cache roda em segundo plano: meta igual à de abrir.
const LIMITS = {
  10000: { readyCached: 1500, ready: 5000, search: 30, searchMax: 150, index: 500, typeBlock: 50, saveBlock: 50, saveTotal: 2000, status: 50, open: 50, merge: 2500, mergeBlock: 200, memMB: 150 },
  50000: { readyCached: 5000, ready: 25000, search: 50, searchMax: 150, index: 3000, typeBlock: 200, saveBlock: 50, saveTotal: 5000, status: 100, open: 100, merge: 13000, mergeBlock: 800, memMB: 400 },
};

const QUERIES = [
  'relatório', 'reunião cliente', 'acao', 'orçamento revisão', 'xyzwk', 'acessibilidade leitor tela', 'rel', 'pr', '"plano meta"',
  'squad', 'jornada satisfação', 'cartão', 'conta pagamento', 'teste qualidade', 'documento', 'caderno', 'nota 99', 'busca teclado',
  'experiência digital', 'fornecedor contrato', 'indicador', 'bloqueio', 'aprovação', 'sprint backlog', 'métrica', 'canal',
  'aplicativo atendimento', 'entrega prazo', 'apresentação', 'pesquisa', 'time', 'navegação', 'plano', 'meta', 'status', 'pasta',
  'Relatório Reunião', 'ACESSIBILIDADE', 'satisfacao', 'metrica', 'apresentacao', 'nada que exista', 'tela', 'qual', 'cli', 'o', 'a b c',
  'projeto entrega', 'digital', '12345',
];

const results = {};
function p95(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)];
}

test.afterAll(() => {
  mkdirSync('reports', { recursive: true });
  const prev = existsSync('reports/desempenho.json') ? JSON.parse(readFileSync('reports/desempenho.json', 'utf8')) : {};
  writeFileSync('reports/desempenho.json', JSON.stringify({ ...prev, ...results, medidoEm: new Date().toISOString() }, null, 2));
});

async function measure(page, N) {
    const r = { notas: N };
    resetData();
    const data = generate(N);
    const layout = writeVault(data);

    // PERF-01 abrir até a Home utilizável
    await page.goto('/');
    await page.waitForSelector('body.pronto', { timeout: 120000 });
    r.abrirMs = await page.evaluate(() => window.__nwwReadyMs);
    // PERF-03 índice de busca em segundo plano
    await expect.poll(() => page.evaluate(() => window.__nww.search.ready), { timeout: 60000 }).toBe(true);
    r.indiceMs = await page.evaluate(() => window.__nww.search.lastBuildMs || 0);

    // PERF-02 busca: da consulta ao resultado (inclui a ida e a volta do Worker)
    const times = await page.evaluate(async (qs) => {
      const out = [];
      for (const q of qs) {
        const t = performance.now();
        await window.__nww.search.query(q);
        out.push(performance.now() - t);
      }
      return out;
    }, QUERIES);
    r.buscaP95Ms = p95(times);
    r.buscaMaxMs = Math.max(...times);
    // Busca digitando letra a letra no campo do topo, com a tela atualizando
    await page.locator('#campo-busca').focus();
    const typed = [];
    for (const ch of 'relatorio cliente') {
      await page.keyboard.type(ch);
      const q = (await page.locator('#campo-busca').inputValue()).trim();
      if (!q) continue;
      await page.waitForFunction((qq) => window.__nwwLastSearch && window.__nwwLastSearch.q === qq, q, { timeout: 5000 });
      typed.push(await page.evaluate(() => window.__nwwLastSearch.ms)); r.ultimaBusca = await page.evaluate(() => window.__nwwLastSearch);
    }
    r.buscaDigitandoP95Ms = p95(typed);
    await page.locator('#campo-busca').press('Escape');

    // PERF-04/05 digitação durante o salvamento automático: nenhuma tarefa longa na tela
    const noteId = data.notes[5].id;
    await page.evaluate((id) => window.__nww.openNote(id), noteId);
    await page.waitForSelector('textarea.campo-conteudo');
    await page.evaluate(() => {
      window.__long = [];
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__long.push(e.duration); }).observe({ type: 'longtask', buffered: false });
    });
    await page.locator('textarea.campo-conteudo').focus();
    const t0 = Date.now();
    while (Date.now() - t0 < 11000) await page.keyboard.type('digitando ', { delay: 20 });
    const saves = await page.evaluate(() => window.__nww.persistence.lastSavedAt);
    expect(saves).toBeTruthy();
    const longs = await page.evaluate(() => window.__long);
    r.tarefasLongasDuranteDigitacao = longs.length;
    r.maiorTarefaMs = longs.length ? Math.max(...longs) : 0;
    // Bloqueio da tela durante uma gravação
    // Bloqueio da tela durante uma gravação: a maior tarefa enquanto o arquivo é montado e gravado.
    r.bloqueioGravacaoMs = await page.evaluate(async () => {
      window.__nww.store.updateNote(window.__nww.store.notes[7].id, { content: `<p>${Date.now()}</p>` });
      const long = [];
      const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); });
      obs.observe({ type: 'longtask' });
      await window.__nww.persistence.save({ force: true });
      await new Promise((res) => setTimeout(res, 100));
      obs.disconnect();
      return Math.max(0, ...long);
    });
    // PERF-06 tempo total de gravação
    r.gravarTotalMs = await page.evaluate(async () => {
      window.__nww.store.updateNote(window.__nww.store.notes[8].id, { content: `<p>${Date.now()}</p>` });
      const t = performance.now();
      await window.__nww.persistence.save({ force: true });
      return performance.now() - t;
    });
    await page.keyboard.press('Escape');
    // A nota é uma janela sobre a Home: espera a janela fechar (o que inclui gravar o pendente).
    await expect(page.locator('dialog.janela-nota')).toHaveCount(0, { timeout: 30000 });

    // PERF-07 mudar status (com a Home refeita)
    const statusTimes = await page.evaluate(() => {
      const out = [];
      const s = window.__nww.store;
      for (let i = 0; i < 10; i += 1) {
        const id = s.notes[100 + i].id;
        const t = performance.now();
        s.shiftLane(id, s.getNote(id).laneId === 'done' ? -1 : 1);
        out.push(performance.now() - t);
      }
      return out;
    });
    r.statusP95Ms = p95(statusTimes);

    // PERF-08 abrir uma nota
    const openTimes = [];
    for (let i = 0; i < 5; i += 1) {
      const id = data.notes[200 + i].id;
      const ms = await page.evaluate(async (nid) => {
        const t = performance.now();
        window.__nww.openNote(nid);
        await new Promise((res) => {
          // setTimeout e não requestAnimationFrame: sem janela visível, o WebKit atrasa os quadros.
          const check = () => (document.querySelector('textarea.campo-conteudo') && window.__nww.view && window.__nww.view.noteId === nid ? res() : setTimeout(check, 1));
          check();
        });
        return performance.now() - t;
      }, id);
      openTimes.push(ms);
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog.janela-nota')).toHaveCount(0, { timeout: 30000 });
    }
    r.abrirNotaP95Ms = p95(openTimes);

    // PERF-09 mesclar com arquivos mudados fora da ferramenta (outro computador ou editor)
    // 50 arquivos .md têm o texto trocado; medimos o total e a maior tarefa da tela.
    const later = new Date(Date.now() + 5000);
    for (let i = 0; i < 50; i += 1) {
      const full = path.join(VAULT_DIR, layout.pathById.get(data.notes[1000 + i].id));
      const text = readFileSync(full, 'utf8');
      writeFileSync(full, `${text.slice(0, text.indexOf('\n---\n') + 5)}\noutro computador ${i}\n`);
      utimesSync(full, later, later);
    }
    const merged = await page.evaluate(async () => {
      window.__longMerge = [];
      const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longMerge.push(e.duration); });
      obs.observe({ type: 'longtask' });
      const t = performance.now();
      const changed = await window.__nww.persistence.checkExternal();
      const ms = performance.now() - t;
      await new Promise((r) => setTimeout(r, 100));
      obs.disconnect();
      return { ms, changed, long: Math.max(0, ...window.__longMerge), got: window.__nww.store.getNote('n1000').content, timing: window.__nww.persistence.lastSyncTiming };
    });
    expect(merged.changed).toBe(true);
    expect(merged.got).toBe('<p>outro computador 0</p>');
    r.mesclarMs = merged.ms;
    r.maiorTarefaMesclarMs = merged.long;
    r.mesclarPartes = merged.timing;

    // PERF-11 abrir de novo: as notas vêm do cache do navegador e a pasta é conferida depois.
    await page.evaluate(async () => { await window.__nww.persistence.save({ force: true }); await window.__nww.storage.flushCache(); });
    const again = await page.context().newPage();
    await again.goto('/', { waitUntil: 'domcontentloaded' });
    await again.waitForSelector('body.pronto', { timeout: 120000 });
    r.abrirDeNovoMs = await again.evaluate(() => window.__nwwReadyMs);
    // Abriu pelo cache (a conferência da pasta pode já ter terminado numa máquina rápida).
    expect(await again.evaluate(() => typeof window.__nww.persistence.openTiming.cacheMs)).toBe('number');
    expect(await again.evaluate(() => window.__nww.store.notes.length)).toBe(N);
    await again.waitForSelector('body.conferido', { timeout: 120000 });
    r.conferirPastaMs = await again.evaluate(() => window.__nwwRefreshedMs - window.__nwwReadyMs);
    expect(await again.evaluate(() => window.__nww.store.getNote('n1000').content)).toBe('<p>outro computador 0</p>');
    await again.close();

    // PERF-10 memória
    r.memoriaMB = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0));
  return r;
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

const RUNS = Number(process.env.NWW_EXECUCOES || 3);

const MASSAS = (process.env.NWW_MASSAS || '10000,50000').split(',').map(Number);
for (const N of MASSAS) {
  test(`PERF ${N} notas: abrir, busca, índice, digitação durante o salvamento, status, abrir nota, gravar, mesclar, memória (mediana de ${RUNS} execuções)`, async ({ browser }) => {
    test.setTimeout(480000 * RUNS);
    const L = LIMITS[N];
    const runs = [];
    for (let k = 0; k < RUNS; k += 1) {
      const context = await browser.newContext();
      const page = await context.newPage();
      runs.push(await measure(page, N));
      await context.close();
    }
    const r = { notas: N, execucoes: RUNS };
    for (const key of Object.keys(runs[0])) {
      if (typeof runs[0][key] === 'number' && key !== 'notas') r[key] = median(runs.map((x) => x[key]));
    }
    r.todas = runs.map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => typeof v === 'number')));
    results[N] = r;
    console.log(JSON.stringify({ ...r, todas: undefined }));
    expect(r.abrirMs, 'abrir').toBeLessThanOrEqual(L.ready);
    expect(r.abrirDeNovoMs, 'abrir de novo, pelo cache').toBeLessThanOrEqual(L.readyCached);
    expect(r.conferirPastaMs, 'conferir a pasta depois de abrir pelo cache').toBeLessThanOrEqual(L.ready);
    expect(r.buscaP95Ms, 'busca p95').toBeLessThanOrEqual(L.search);
    expect(r.buscaDigitandoP95Ms, 'busca digitando, da tecla à tela').toBeLessThanOrEqual(L.search);
    expect(r.buscaMaxMs, 'busca pior caso').toBeLessThanOrEqual(L.searchMax);
    expect(r.indiceMs, 'índice').toBeLessThanOrEqual(L.index);
    expect(r.maiorTarefaMs, 'nenhuma tarefa longa acima do limite durante a digitação').toBeLessThanOrEqual(L.typeBlock);
    expect(r.bloqueioGravacaoMs, 'bloqueio na gravação').toBeLessThanOrEqual(L.saveBlock);
    expect(r.gravarTotalMs, 'gravar total').toBeLessThanOrEqual(L.saveTotal);
    expect(r.statusP95Ms, 'status').toBeLessThanOrEqual(L.status);
    expect(r.abrirNotaP95Ms, 'abrir nota').toBeLessThanOrEqual(L.open);
    expect(r.mesclarMs, 'mesclar').toBeLessThanOrEqual(L.merge);
    expect(r.maiorTarefaMesclarMs, 'mesclar sem travar a tela').toBeLessThanOrEqual(L.mergeBlock);
    expect(r.memoriaMB, 'memória').toBeLessThanOrEqual(L.memMB);
  });
}
