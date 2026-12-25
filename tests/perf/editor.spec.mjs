// Desempenho do campo que mostra a formatação (PERF-EDT) com uma nota de 1 MB.
import { test, expect } from '@playwright/test';
import { seed, openApp } from '../helpers.mjs';

test.use({ storageState: { cookies: [], origins: [] } });

test('PERF-EDT nota de 1 MB: abrir, digitar e colar uma tabela grande sem travar', async ({ page }) => {
  const p = `<p>${'Um parágrafo comum de uma nota grande, com acentos e <strong>negrito</strong>. '.repeat(3)}</p>`;
  seed({ notes: [{ id: 'n1', title: 'Grande', content: p.repeat(Math.floor(1000000 / p.length)) }] });
  await openApp(page);
  const t0 = Date.now();
  await page.goto('/#/nota/n1?foco=conteudo');
  const f = page.locator('.janela-nota').getByRole('textbox', { name: 'Conteúdo' });
  await expect(f).toBeFocused();
  const opened = Date.now() - t0;
  expect(await f.evaluate((e) => e.textContent.length)).toBeGreaterThan(700000);
  await page.evaluate(() => { window.__long = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long = Math.max(window.__long, e.duration); }).observe({ entryTypes: ['longtask'] }); });
  const t1 = Date.now();
  await page.keyboard.type('digitando numa nota de um megabyte ', { delay: 30 });
  const typing = (Date.now() - t1) / 35 - 30;
  await page.waitForTimeout(700);
  const long = await page.evaluate(() => window.__long);
  const paste = await f.evaluate((el) => {
    const d = new DataTransfer();
    d.setData('text/plain', Array.from({ length: 500 }, (_, i) => Array.from({ length: 8 }, (_, k) => `c${i}-${k}`).join('\t')).join('\n'));
    const t = performance.now();
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    return performance.now() - t;
  });
  process.stdout.write(`    abrir ${opened} ms; por tecla ${typing.toFixed(1)} ms; maior travada ${long.toFixed(0)} ms; colar 500 linhas ${paste.toFixed(0)} ms\n`);
  expect(opened).toBeLessThan(4000);
  expect(typing).toBeLessThan(50);
  expect(long).toBeLessThan(250);
  expect(paste).toBeLessThan(1500);
});
