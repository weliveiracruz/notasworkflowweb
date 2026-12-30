// Desempenho da importação de projetos por planilha (PERF-PIM): 2.000 linhas preenchidas,
// do arquivo escolhido ao resumo na tela, e o modelo gerado com 200 squads e cadernos.
import { test, expect } from '@playwright/test';
import { writeFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetData, seed, openApp, waitAnnouncement } from '../helpers.mjs';
import { sheetXml, buildWorkbook } from '../../src/core/planilha.js';
import { PROJECT_COLUMNS, buildProjectsTemplateXlsx, buildProjectsExportXlsx } from '../../src/core/planilha-projetos.js';

// Metas (dez/2026): 2.000 linhas em até 3 s e modelo em até 1 s, como na especificação;
// exportar os 2.000 projetos em até 1,5 s, do clique ao arquivo.
const ROWS = 2000;
const LIMITS = { import: 3000, template: 1000, export: 1500 };

test.beforeEach(() => resetData());

test(`PERF-PIM importar ${ROWS} projetos de uma planilha, gerar o modelo e exportar`, async ({ page }) => {
  test.setTimeout(120000);
  const lanes = ['Backlog', 'Em andamento', 'Bloqueado', 'Concluído'];
  const rows = [PROJECT_COLUMNS.map((text) => ({ text, style: 1 }))];
  for (let i = 0; i < ROWS; i += 1) {
    rows.push([`Projeto ${i}`, `Descrição do projeto ${i}\nsegunda linha`, lanes[i % 4], ['Alta', 'Média', 'Baixa'][i % 3], 'Médio', 'Alto',
      `2027.${(i % 4) + 1}`, `Sprint ${(i % 20) + 1}`, `Squad ${i % 50}; Squad ${(i + 1) % 50}`, `Pasta ${i % 10} / Caderno ${i % 100}`]);
  }
  const bytes = buildWorkbook([{ name: 'Projetos', xml: sheetXml(rows), table: { name: 'Projetos', columns: PROJECT_COLUMNS } }]);
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'nww-pim-')), 'projetos-2000.xlsx');
  writeFileSync(file, bytes);
  seed({ notebooks: Array.from({ length: 200 }, (_, i) => ({ id: `nb${i}`, name: `Caderno existente ${i}` })) });
  await openApp(page, '/#/configuracoes');
  await page.evaluate(() => { for (let i = 0; i < 200; i += 1) window.__nww.store.createSquad({ name: `Squad ${i}`, newChildren: [] }); });
  await page.goto('/#/configuracoes');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importar projetos (Excel)…' }).click();
  const fc = await chooser;
  const t0 = Date.now();
  await fc.setFiles(file);
  await expect(page.locator('#resultado-importacao-projetos')).toHaveText(/^Importados 2\.000 projetos/, { timeout: 30000 });
  const importMs = Date.now() - t0;
  await waitAnnouncement(page, /^Importados 2\.000 projetos/);
  expect(await page.evaluate(() => window.__nww.store.projects.length)).toBe(ROWS);
  const places = {
    squads: Array.from({ length: 200 }, (_, i) => ({ name: `Squad ${i}` })),
    notebooks: Array.from({ length: 200 }, (_, i) => ({ id: `nb${i}`, name: `Caderno ${i}`, folderId: null })),
    releases: [], sprints: [], folders: [],
  };
  const t1 = performance.now();
  buildProjectsTemplateXlsx(places);
  const templateMs = performance.now() - t1;
  // Exportar os 2.000 importados, no navegador, do clique ao arquivo baixado
  const download = page.waitForEvent('download');
  const t2 = Date.now();
  await page.getByRole('button', { name: 'Exportar projetos (Excel)' }).click();
  await download;
  const exportMs = Date.now() - t2;
  await expect(page.locator('#resultado-exportacao-projetos')).toHaveText(/^Exportados 2\.000 projetos/);
  const t3 = performance.now();
  buildProjectsExportXlsx({ projects: await page.evaluate(() => window.__nww.store.data.projects) });
  const exportCoreMs = performance.now() - t3;
  console.log(JSON.stringify({ importMs, templateMs, exportMs, exportCoreMs }));
  expect(exportMs, 'exportar').toBeLessThanOrEqual(LIMITS.export);
  expect(importMs, 'importar').toBeLessThanOrEqual(LIMITS.import);
  expect(templateMs, 'modelo').toBeLessThanOrEqual(LIMITS.template);
});
