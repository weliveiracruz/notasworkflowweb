// Testes de desempenho (PERF-xx) com 10 mil e 100 mil notas. Limites da seção 13 da
// especificação; percentil 95. Os números medidos vão para reports/desempenho.json.
import { test, expect } from '@playwright/test';
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { resetData, DATA_FILE } from '../helpers.mjs';
import { generate } from '../gerar-massa.mjs';

const LIMITS = {
  10000: { ready: 1000, search: 30, searchMax: 150, index: 500, block: 10, saveTotal: 500, status: 50, open: 50, merge: 300, memMB: 150 },
  100000: { ready: 3000, search: 50, searchMax: 150, index: 3000, block: 50, saveTotal: 4000, status: 100, open: 100, merge: 2000, memMB: 600 },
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
    writeFileSync(DATA_FILE, JSON.stringify(data));

    // PERF-01 abrir até a Home utilizável
    await page.goto('/');
    await page.waitForSelector('body.pronto', { timeout: 30000 });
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
          const check = () => (document.querySelector('textarea.campo-conteudo') && window.__nww.view && window.__nww.view.noteId === nid ? res() : requestAnimationFrame(check));
          check();
        });
        return performance.now() - t;
      }, id);
      openTimes.push(ms);
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog.janela-nota')).toHaveCount(0, { timeout: 30000 });
    }
    r.abrirNotaP95Ms = p95(openTimes);

    // PERF-09 mesclar com o arquivo mudado por outro computador
    // Outro computador muda 50 notas e o arquivo; medimos o total e a maior tarefa da tela.
    const other = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
    const stampNow = new Date().toISOString();
    for (let i = 0; i < 50; i += 1) Object.assign(other.notes[1000 + i], { content: `<p>outro computador ${i}</p>`, updatedAt: stampNow });
    other.savedAt = stampNow;
    writeFileSync(DATA_FILE, JSON.stringify(other));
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

    // PERF-10 memória
    r.memoriaMB = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0));
  return r;
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

const RUNS = Number(process.env.NWW_EXECUCOES || 3);

for (const N of [10000, 100000]) {
  test(`PERF ${N} notas: abrir, busca, índice, digitação durante o salvamento, status, abrir nota, gravar, mesclar, memória (mediana de ${RUNS} execuções)`, async ({ browser }) => {
    test.setTimeout(240000 * RUNS);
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
    expect(r.buscaP95Ms, 'busca p95').toBeLessThanOrEqual(L.search);
    expect(r.buscaDigitandoP95Ms, 'busca digitando, da tecla à tela').toBeLessThanOrEqual(L.search);
    expect(r.buscaMaxMs, 'busca pior caso').toBeLessThanOrEqual(L.searchMax);
    expect(r.indiceMs, 'índice').toBeLessThanOrEqual(L.index);
    expect(r.maiorTarefaMs, 'nenhuma tarefa longa acima do limite durante a digitação').toBeLessThanOrEqual(L.block);
    expect(r.bloqueioGravacaoMs, 'bloqueio na gravação').toBeLessThanOrEqual(L.block);
    expect(r.gravarTotalMs, 'gravar total').toBeLessThanOrEqual(L.saveTotal);
    expect(r.statusP95Ms, 'status').toBeLessThanOrEqual(L.status);
    expect(r.abrirNotaP95Ms, 'abrir nota').toBeLessThanOrEqual(L.open);
    expect(r.mesclarMs, 'mesclar').toBeLessThanOrEqual(L.merge);
    expect(r.maiorTarefaMesclarMs, 'mesclar sem travar a tela').toBeLessThanOrEqual(L.block);
    expect(r.memoriaMB, 'memória').toBeLessThanOrEqual(L.memMB);
  });
}
