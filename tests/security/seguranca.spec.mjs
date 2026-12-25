// Testes de segurança (SEG-xx): sem rede, CSP, nada executado das notas, servidor local
// fechado para fora, limites de tamanho e código sem padrões proibidos.
import { test, expect } from '@playwright/test';
import http from 'node:http';
import { readFileSync, readdirSync, statSync, openSync, closeSync, ftruncateSync, existsSync } from 'node:fs';
import path from 'node:path';
import { resetData, seed, openApp, createNote, flushSave, DATA_DIR, DATA_FILE, waitAnnouncement, closeNote, readData,
} from '../helpers.mjs';

const PORT = 4820;

test.beforeEach(() => resetData());

test('SEG-01 nenhuma requisição para fora do computador num uso completo', async ({ page }) => {
  const external = [];
  page.on('request', (req) => {
    const u = req.url();
    if (!u.startsWith(`http://127.0.0.1:${PORT}/`) && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u);
  });
  seed({ notes: [{ title: 'Uma nota', content: '<p>texto</p>' }] });
  await openApp(page);
  await createNote(page, 'Outra');
  await page.keyboard.type('conteúdo com ação');
  await closeNote(page);
  await expect(page.locator('h1')).toHaveText('Home');
  await page.locator('#campo-busca').fill('acao');
  await expect(page.locator('#resultados-titulo')).toHaveText(/Resultados: 1 nota/);
  for (const r of ['#/notas', '#/lixeira', '#/configuracoes']) await page.goto(`/${r}`);
  await page.goto('/manual.html');
  expect(external).toEqual([]);
});

test('SEG-02 Content-Security-Policy: sem script inline genérico, sem eval, sem origens de fora', async ({ page }) => {
  const html = readFileSync('dist/index.html', 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  expect(csp).toContain("default-src 'none'");
  expect(csp).toMatch(/script-src 'sha256-[A-Za-z0-9+/=]+'/);
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).not.toContain('unsafe-eval');
  expect(csp).not.toMatch(/https?:/);
  const errors = [];
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  await openApp(page);
  await createNote(page, 'CSP');
  await page.goto('/#/notas');
  expect(errors).toEqual([]);
  // Um script colocado na página (como faria um conteúdo hostil) é recusado pela CSP.
  const blocked = await page.evaluate(() => new Promise((resolve) => {
    document.addEventListener('securitypolicyviolation', (e) => resolve(e.violatedDirective), { once: true });
    const sc = document.createElement('script');
    sc.textContent = 'window.__injetado = 1';
    document.body.append(sc);
    setTimeout(() => resolve(window.__injetado ? 'executou' : 'sem evento'), 500);
  }));
  expect(blocked).toMatch(/^script-src/);
  expect(await page.evaluate(() => window.__injetado)).toBeUndefined();
});

test('SEG-03 HTML hostil no arquivo nunca é executado nem vira página', async ({ page }) => {
  seed({ notes: [{
    title: '<img src=x onerror="window.__pwned=1">Título hostil',
    content: '<p>oi</p><script>window.__pwned=2</script><img src=x onerror="window.__pwned=3"><a href="javascript:window.__pwned=4">clique</a><iframe src="https://exemplo.com"></iframe><style>body{display:none}</style><p onclick="window.__pwned=5">fim</p>',
  }] });
  await openApp(page);
  const link = page.locator('a.cartao-titulo').first();
  await expect(link).toHaveText('<img src=x onerror="window.__pwned=1">Título hostil');
  await link.click();
  await page.getByRole('button', { name: 'Visualizar' }).click();
  const prev = page.locator('#nota-visualizacao');
  await expect(prev).toContainText('oi');
  await expect(prev).toContainText('fim');
  expect(await prev.locator('script, img, iframe, a, style, [onclick]').count()).toBe(0);
  await page.goto('/#/busca?q=oi');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  await expect(page.locator('body')).toBeVisible();
});

function req(pathname, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: pathname, method, headers }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

test('SEG-04 servidor local: token, Host, Origin, rotas fixas e só JSON válido', async ({ page }) => {
  seed({ notes: [{ title: 'Segredo' }] });
  expect((await req('/api/dados')).status).toBe(403);
  expect((await req('/api/dados', { headers: { 'X-NWW-Token': 'errado' } })).status).toBe(403);
  // Identificação da pasta (cache do navegador): também só com a chave, e sem revelar o caminho.
  expect((await req('/api/vault/pasta')).status).toBe(403);
  await page.goto('/');
  const token = await page.locator('meta[name="nww-token"]').getAttribute('content');
  expect(token).toMatch(/^[0-9a-f]{48}$/);
  const pasta = JSON.parse((await req('/api/vault/pasta', { headers: { 'X-NWW-Token': token } })).body);
  expect(pasta.id).toMatch(/^[0-9a-f]{32}$/);
  const ok = await req('/api/dados', { headers: { 'X-NWW-Token': token } });
  expect(ok.status).toBe(200);
  expect(ok.headers['x-content-type-options']).toBe('nosniff');
  expect((await req('/api/dados', { headers: { 'X-NWW-Token': token, Host: `evil.example:${PORT}` } })).status).toBe(403);
  expect((await req('/api/dados', { headers: { 'X-NWW-Token': token, Origin: 'http://evil.example' } })).status).toBe(403);
  for (const p of ['/servidor.mjs', '/../servidor.mjs', '/%2e%2e/servidor.mjs', '/notas-workflow-web.json', '/package.json', '/api/../servidor.mjs']) {
    expect((await req(p)).status, p).toBe(404);
  }
  const before = readFileSync(DATA_FILE, 'utf8');
  const bad = await req('/api/dados', { method: 'PUT', headers: { 'X-NWW-Token': token, 'Content-Type': 'application/json' }, body: '{ não é json' });
  expect(bad.status).toBe(500);
  expect(readFileSync(DATA_FILE, 'utf8')).toBe(before);
  // O token muda a cada início do servidor: não fica gravado em nenhum arquivo.
  expect(readFileSync('dist/index.html', 'utf8')).toContain('<meta name="nww-token" content="">');
});

test('SEG-05 .json antigo acima de 200 MB não é lido: avisa e o arquivo fica intacto', async ({ page }) => {
  resetData();
  const fd = openSync(DATA_FILE, 'w');
  ftruncateSync(fd, 201 * 1024 * 1024);
  closeSync(fd);
  await openApp(page);
  await expect(page.locator('#avisos-topo')).toContainText('mais de 200 MB');
  expect(statSync(DATA_FILE).size).toBe(201 * 1024 * 1024);
});

test('SEG-06 o conteúdo das notas nunca vai para o console', async ({ page }) => {
  const logs = [];
  page.on('console', (m) => logs.push(m.text()));
  await openApp(page);
  await createNote(page, 'Título-secreto-123');
  await page.keyboard.type('conteudo-secreto-456');
  await flushSave(page);
  await page.route('**/api/vault/gravar', (r) => r.fulfill({ status: 500 }));
  await page.keyboard.type(' mais');
  await flushSave(page);
  expect(logs.join('\n')).not.toMatch(/secreto/);
});

test('SEG-07 importação de arquivo hostil: tipos e IDs inválidos descartados', async ({ page }) => {
  await openApp(page, '/#/configuracoes');
  const hostile = {
    notes: [
      { id: '../../etc/passwd', title: 'caminho' },
      { id: 'ok-1', title: 'x'.repeat(5000), content: 12345, laneId: 'hack', notebookId: 'nao-existe' },
      { id: 'ok-2', title: { toString: 'x' }, content: 'a'.repeat(2 * 1024 * 1024) },
      { id: '__proto__', title: 'proto' },
    ],
    __proto__: { polluted: true },
  };
  await page.locator('#arquivo-importar-dados').setInputFiles({ name: 'h.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(hostile)) });
  await waitAnnouncement(page, /Importado:/);
  await flushSave(page);
  const d = readData();
  const ids = d.notes.map((n) => n.id);
  expect(ids).not.toContain('../../etc/passwd');
  const n1 = d.notes.find((n) => n.id === 'ok-1');
  expect(n1.title.length).toBe(200);
  expect(n1.content).toBe('');
  expect(n1.laneId).toBe('todo');
  expect(n1.notebookId).toBe(null);
  expect(d.notes.find((n) => n.id === 'ok-2').content).toBe('');
  expect(await page.evaluate(() => ({}).polluted)).toBeUndefined();
});

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

test('SEG-08 código sem eval, Function, innerHTML, document.write nem requisições para fora', () => {
  const banned = [/\beval\s*\(/, /new\s+Function\s*\(/, /\.innerHTML\s*=/, /\.outerHTML\s*=/, /insertAdjacentHTML/, /document\.write/, /https?:\/\/(?!127\.0\.0\.1|localhost|www\.w3\.org|schemas\.openxmlformats|purl\.org)/];
  const found = [];
  for (const f of [...walk('src').filter((x) => x.endsWith('.js')), 'servidor.mjs']) {
    const lines = readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      for (const re of banned) if (re.test(line)) found.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  expect(found, found.join('\n')).toEqual([]);
  const srv = readFileSync('servidor.mjs', 'utf8');
  expect(srv).toContain("server.listen(PORT, '127.0.0.1'");
  expect(existsSync('dist/index.html')).toBe(true);
});

test('SEG-09 excluir sempre pergunta com Não como padrão', async ({ page }) => {
  seed({ folders: [{ id: 'f', name: 'P' }], notes: [{ title: 'N', folderId: 'f' }] });
  await openApp(page);
  await page.locator('a.cartao-titulo').focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('dialog[open]').getByRole('button', { name: 'Não' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.goto('/#/notas');
  await page.getByRole('tree').locator('[role="treeitem"][data-id="f:f"]').focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('dialog[open]').getByRole('button', { name: 'Não' })).toBeFocused();
  await page.keyboard.press('Escape');
  expect(JSON.parse(readFileSync(DATA_FILE, 'utf8')).notes.length).toBe(1);
});

test('SEG-ANX anexos: chave da sessão, caminhos com .. e programas recusados; HTML hostil só é baixado', async ({ page, request }) => {
  seed({ notes: [{ id: 'n1', title: 'Nota' }] });
  await openApp(page);
  const token = await page.evaluate(() => document.querySelector('meta[name="nww-token"]').content);
  const h = { 'X-NWW-Token': token };
  const url = (nota, nome) => `/api/anexos/arquivo?nota=${encodeURIComponent(nota)}&nome=${encodeURIComponent(nome)}`;
  expect((await request.get(url('n1', 'a.pdf'))).status()).toBe(403);
  for (const [nota, nome] of [['..', 'x.txt'], ['n1/../..', 'x.txt'], ['n1', '../x.txt'], ['n1', '..\\x.txt'], ['n1', '..'], ['n1', '.oculto'], ['n1', 'a.exe'], ['n1', 'a.JS'], ['n1', 'a.exe '], ['n1', 'a:b.txt'], ['', 'a.txt']]) {
    expect((await request.put(url(nota, nome), { headers: h, data: 'x' })).status(), `${nota} ${nome}`).toBe(400);
    expect((await request.get(url(nota, nome), { headers: h })).status(), `${nota} ${nome}`).toBe(400);
  }
  expect((await request.put(url('n1', 'mau.html'), { headers: h, data: '<script>alert(1)</script>' })).status()).toBe(204);
  const r = await request.get(url('n1', 'mau.html'), { headers: h });
  expect(r.headers()['content-type']).toBe('application/octet-stream');
  expect(r.headers()['content-disposition']).toBe('attachment');
  expect(r.headers()['content-security-policy']).toContain('sandbox');
  // Um caminho hostil escrito no .md não vira anexo.
  const n = await page.evaluate(() => { const s = window.__nww.store; s.updateNote('n1', { attachments: [{ dir: '..', file: 'servidor.mjs' }, { dir: 'n1', file: '../../x' }, { dir: 'n1', file: 'mau.html', name: '<img src=x onerror=alert(1)>.html', size: 1 }] }); return s.getNote('n1').attachments.length; });
  expect(n).toBe(1);
  let alerted = false;
  page.on('dialog', (d) => { alerted = true; d.dismiss(); });
  await page.goto('/#/nota/n1');
  await expect(page.locator('.anexo-nome')).toHaveText('<img src=x onerror=alert(1)>.html');
  expect(alerted).toBe(false);
});
