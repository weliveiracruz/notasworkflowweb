import { test, expect } from '@playwright/test';
import { writeFileSync, mkdirSync, readFileSync, unlinkSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { resetData, VAULT_DIR } from '../helpers.mjs';
import { generate } from '../gerar-massa.mjs';
import { buildLayout } from '../../src/core/vault.js';
const N = Number(process.env.DEMO_N || 100000);
const s = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
test('demo', async ({ context }) => {
  test.setTimeout(1800000);
  resetData();
  const layout = buildLayout(generate(N));
  for (const [rel, text] of layout.files) { const f = path.join(VAULT_DIR, rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, text); }
  const open = async () => {
    const p = await context.newPage();
    const ann = [];
    await p.exposeFunction('__ann', (t) => ann.push(t));
    await p.addInitScript(() => { new MutationObserver(() => { for (const el of document.querySelectorAll('[aria-live]')) if (el.textContent.trim()) window.__ann(el.textContent.trim()); }).observe(document, { subtree: true, childList: true, characterData: true }); });
    await p.goto('/', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('body.pronto', { timeout: 1500000 });
    await p.waitForSelector('body.conferido', { timeout: 1500000 });
    const r = await p.evaluate(() => ({ ready: window.__nwwReadyMs, conf: window.__nwwRefreshedMs ? window.__nwwRefreshedMs - window.__nwwReadyMs : null, n: window.__nww.store.notes.length, cached: typeof window.__nww.persistence.openTiming.cacheMs === 'number', h1: document.querySelector('h1').textContent }));
    return { p, r, ann };
  };
  const out = [];
  const a = await open();
  out.push(`1) Primeira abertura neste navegador (lê os ${N} arquivos e monta a cópia): Home pronta em ${s(a.r.ready)} — ${a.r.n} notas, tela "${a.r.h1}"`);
  await a.p.evaluate(async () => { await window.__nww.persistence.save({ force: true }); await window.__nww.storage.flushCache(); });
  await a.p.close();
  const b = await open();
  out.push(`2) Abrir de novo, pela cópia: Home pronta em ${s(b.r.ready)} (abriu pela cópia: ${b.r.cached ? 'sim' : 'não'}); conferência da pasta terminou ${s(b.r.conf)} depois, em segundo plano; ${b.r.n} notas`);
  await b.p.evaluate(async () => { await window.__nww.storage.flushCache(); });
  await b.p.close();
  // Com a ferramenta fechada: muda 3 arquivos por fora.
  const all = []; const walk = (d, r = '') => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(d, e.name), `${r}${e.name}/`); else if (e.name.endsWith('.md') && !e.name.startsWith('_')) all.push(`${r}${e.name}`); } };
  walk(VAULT_DIR);
  const ed = all[10]; const del = all[20];
  writeFileSync(path.join(VAULT_DIR, ed), `${readFileSync(path.join(VAULT_DIR, ed), 'utf8').trimEnd()}\n\nLinha escrita no outro computador\n`);
  unlinkSync(path.join(VAULT_DIR, del));
  writeFileSync(path.join(VAULT_DIR, 'Nota criada no editor de texto.md'), 'Escrita fora da ferramenta\n');
  const c = await open();
  const has = await c.p.evaluate(() => ({ nova: window.__nww.store.notes.some((n) => n.title === 'Nota criada no editor de texto'), editada: window.__nww.store.notes.some((n) => n.content.includes('Linha escrita no outro computador')) }));
  out.push(`3) Depois de editar 1 nota, apagar 1 e criar 1 por fora: Home pronta em ${s(c.r.ready)}; conferência ${s(c.r.conf)} depois; nota nova apareceu: ${has.nova ? 'sim' : 'não'}; nota editada atualizada: ${has.editada ? 'sim' : 'não'}; ${c.r.n} notas (antes ${b.r.n}); aviso falado: "${[...new Set(c.ann)].filter((t) => /atualizadas/.test(t))[0] || '(nenhum)'}"`);
  await c.p.close();
  console.log(`\nRESULTADO\n${out.join('\n')}\n`);
});
