// Notas Workflow Web - gera a ferramenta num único index.html (funciona aberto direto do
// disco, file://, onde o navegador não carrega módulos separados). Uso: node build.mjs
import { build } from 'esbuild';
import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, 'dist');

const sha = (s) => `'sha256-${crypto.createHash('sha256').update(s, 'utf8').digest('base64')}'`;

export async function buildAll() {
  await fs.mkdir(OUT, { recursive: true });
  const worker = await build({
    entryPoints: [path.join(ROOT, 'src/workers/search.worker.js')],
    bundle: true, format: 'iife', write: false, minify: true, target: ['chrome110', 'safari16', 'firefox115'],
  });
  const workerCode = worker.outputFiles[0].text;
  const sync = await build({
    entryPoints: [path.join(ROOT, 'src/workers/sync.worker.js')],
    bundle: true, format: 'iife', write: false, minify: true, target: ['chrome110', 'safari16', 'firefox115'],
  });
  const syncCode = sync.outputFiles[0].text;
  const vault = await build({
    entryPoints: [path.join(ROOT, 'src/workers/vault.worker.js')],
    bundle: true, format: 'iife', write: false, minify: true, target: ['chrome110', 'safari16', 'firefox115'],
  });
  const vaultCode = vault.outputFiles[0].text;
  const app = await build({
    entryPoints: [path.join(ROOT, 'src/ui/main.js')],
    bundle: true, format: 'iife', write: false, minify: true, target: ['chrome110', 'safari16', 'firefox115'],
    define: { __SEARCH_WORKER_CODE__: JSON.stringify(workerCode), __SYNC_WORKER_CODE__: JSON.stringify(syncCode), __VAULT_WORKER_CODE__: JSON.stringify(vaultCode) },
    legalComments: 'none',
  });
  const js = app.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const css = `${await fs.readFile(path.join(ROOT, 'src/css/tokens.css'), 'utf8')}\n${await fs.readFile(path.join(ROOT, 'src/css/app.css'), 'utf8')}`;
  const csp = [
    "default-src 'none'",
    `script-src ${sha(js)}`,
    `style-src ${sha(css)}`,
    "worker-src blob:",
    "connect-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  let html = await fs.readFile(path.join(ROOT, 'src/index.html'), 'utf8');
  html = html.replace('__CSP__', csp).replace('<style>__CSS__</style>', () => `<style>${css}</style>`).replace('<script>__JS__</script>', () => `<script>${js}</script>`);
  await fs.writeFile(path.join(OUT, 'index.html'), html);
  await fs.copyFile(path.join(ROOT, 'servidor.mjs'), path.join(OUT, 'servidor.mjs'));
  for (const f of ['manual.html', 'Abrir Notas.command', 'Abrir Notas.cmd', 'LEIA-ME.txt']) {
    try { await fs.copyFile(path.join(ROOT, 'static', f), path.join(OUT, f)); } catch { /* ainda não existe */ }
  }
  try { await fs.chmod(path.join(OUT, 'Abrir Notas.command'), 0o755); } catch { /* sem o arquivo */ }
  return { bytes: Buffer.byteLength(html), js: js.length, css: css.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await buildAll();
  process.stdout.write(`dist/index.html: ${(r.bytes / 1024).toFixed(1)} KB\n`);
}
