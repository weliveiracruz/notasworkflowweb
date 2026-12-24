#!/usr/bin/env node
// Notas Workflow Web - servidor local opcional (decisão D-01 B).
// Serve a ferramenta e lê/grava as notas (arquivos .md na pasta "notas"). Sem dependências.
// O .json antigo (notas-workflow-web.json) só é lido, uma vez, para virar arquivos .md.
// Só aceita conexões de 127.0.0.1, confere Host e Origin e exige um token por sessão.
// Uso: node servidor.mjs [--porta 4810] [--nao-abrir]

import http from 'node:http';
import { promises as fs, createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = 'notas-workflow-web.json';
const MAX_BYTES = 200 * 1024 * 1024;
const args = process.argv.slice(2);
const argPort = args.indexOf('--porta');
const PORT = argPort !== -1 ? Number(args[argPort + 1]) : Number(process.env.NWW_PORT || 4810);
const DATA_DIR = process.env.NWW_DATA_DIR ? path.resolve(process.env.NWW_DATA_DIR) : ROOT;
const TOKEN = crypto.randomBytes(24).toString('hex');
const VAULT = path.join(DATA_DIR, 'notas');
// Áreas com arquivos .md: as notas, as pessoas (cadastro e anotações), os projetos e os modelos de nota, lado a lado.
const AREAS = { notas: VAULT, pessoas: path.join(DATA_DIR, 'pessoas'), projetos: path.join(DATA_DIR, 'projetos'), modelos: path.join(DATA_DIR, 'modelos'), candidatos: path.join(DATA_DIR, 'candidatos') };
const areaOf = (name) => {
  if (name === undefined || name === null || name === '') return 'notas';
  if (!Object.hasOwn(AREAS, name)) throw Object.assign(new Error('área'), { status: 400 });
  return name;
};
const VAULT_CONTROL = '_controle.json';
const VAULT_BACKUP = '_copia-de-seguranca.json';

// Arquivos estáticos que podem ser servidos (lista fixa: nenhum caminho vem da requisição).
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/manual.html': ['manual.html', 'text/html; charset=utf-8'],
  '/catalogo.html': ['catalogo.html', 'text/html; charset=utf-8'],
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'no-store',
};

function send(res, status, body = '', type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, ...SECURITY_HEADERS, ...extra });
  res.end(body);
}

function allowedHost(host) {
  return host === `127.0.0.1:${PORT}` || host === `localhost:${PORT}`;
}

async function stat(name) {
  try {
    const s = await fs.stat(path.join(DATA_DIR, name));
    return { exists: true, mtime: Math.floor(s.mtimeMs), size: s.size };
  } catch {
    return { exists: false, mtime: 0, size: 0 };
  }
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('grande demais'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function atomicWrite(name, text) {
  const target = path.join(DATA_DIR, name);
  const tmp = `${target}.tmp`;
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, target);
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}


// ---- notas em arquivos .md ----------------------------------------------------------------

/** Caminho dentro da pasta notas, ou erro (nada de .., caminhos absolutos ou arquivos ocultos). */
function vaultPath(rel, { dir = false, area = 'notas' } = {}) {
  const ROOT_DIR = AREAS[area];
  if (typeof rel !== 'string' || !rel || rel.length > 1000 || /[\\\0]/.test(rel)) throw Object.assign(new Error('caminho'), { status: 400 });
  const parts = rel.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.') || p.length > 255)) throw Object.assign(new Error('caminho'), { status: 400 });
  const name = parts[parts.length - 1];
  if (!dir && !(name.toLowerCase().endsWith('.md') || (parts.length === 1 && name === VAULT_CONTROL))) throw Object.assign(new Error('tipo'), { status: 400 });
  // Em pessoas/: só um nível de pastas (uma por pessoa); na raiz, o controle e os quatro
  // arquivos de cadastro (squads, papéis, cargos e níveis).
  const PEOPLE_ROOT = new Set([VAULT_CONTROL, '_squads.md', '_papeis.md', '_cargos.md', '_niveis.md', '_empresas.md', '_tipos.md', '_expectativas.md']);
  if (area === 'pessoas' && (dir ? parts.length > 1 : parts.length > 2 || (parts.length === 1 && !PEOPLE_ROOT.has(name)))) throw Object.assign(new Error('caminho'), { status: 400 });
  // Em projetos/: o mesmo, com o controle e as listas de releases e sprints na raiz.
  const PROJECTS_ROOT = new Set([VAULT_CONTROL, '_releases.md', '_sprints.md', '_tipos.md']);
  if (area === 'projetos' && (dir ? parts.length > 1 : parts.length > 2 || (parts.length === 1 && !PROJECTS_ROOT.has(name)))) throw Object.assign(new Error('caminho'), { status: 400 });
  // Em modelos/ e candidatos/: só arquivos na raiz.
  if ((area === 'modelos' || area === 'candidatos') && (dir || parts.length > 1)) throw Object.assign(new Error('caminho'), { status: 400 });
  const full = path.join(ROOT_DIR, ...parts);
  if (!full.startsWith(ROOT_DIR + path.sep)) throw Object.assign(new Error('caminho'), { status: 400 });
  return full;
}

async function walkVault(area = 'notas') {
  const files = [];
  const dirs = [];
  const walk = async (abs, rel, depth) => {
    let entries;
    try { entries = await fs.readdir(abs, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name.startsWith('~$')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const a = path.join(abs, e.name);
      if (e.isDirectory()) {
        if (depth < 6) { dirs.push(r); await walk(a, r, depth + 1); }
      } else if (e.isFile() && (e.name.toLowerCase().endsWith('.md') || (!rel && e.name === VAULT_CONTROL))) {
        try { const s = await fs.stat(a); files.push({ path: r, mtime: Math.floor(s.mtimeMs), size: s.size }); } catch { /* sumiu */ }
      }
    }
  };
  await walk(AREAS[area], '', 1);
  return { files, dirs };
}

async function vaultWrite(full, text) {
  await fs.mkdir(path.dirname(full), { recursive: true });
  const tmp = path.join(path.dirname(full), `.${path.basename(full)}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, full);
  const s = await fs.stat(full);
  return { mtime: Math.floor(s.mtimeMs), size: s.size };
}

async function handleVault(req, res, route, query) {
  // Identificação da pasta de dados (hash do caminho, sem revelar o caminho): a página usa para
  // saber que o cache de arquivos do navegador é desta pasta.
  if (route === '/api/vault/pasta' && req.method === 'GET') {
    return send(res, 200, JSON.stringify({ id: crypto.createHash('sha256').update(`nww\u0000${DATA_DIR}`).digest('hex').slice(0, 32) }), 'application/json');
  }
  if (route === '/api/vault/lista' && req.method === 'GET') {
    return send(res, 200, JSON.stringify(await walkVault(areaOf(query.get('area')))), 'application/json');
  }
  if (route === '/api/vault/ler' && req.method === 'POST') {
    const body = JSON.parse(await readBody(req, 1024 * 1024 * 8));
    const area = areaOf(body.area);
    const textos = {};
    for (const rel of Array.isArray(body.caminhos) ? body.caminhos.slice(0, 1000) : []) {
      try { textos[rel] = await fs.readFile(vaultPath(rel, { area }), 'utf8'); } catch (e) { if (e.status) throw e; }
    }
    return send(res, 200, JSON.stringify({ textos }), 'application/json');
  }
  if (route === '/api/vault/gravar' && req.method === 'POST') {
    const body = JSON.parse(await readBody(req, MAX_BYTES));
    const area = areaOf(body.area);
    const arquivos = {};
    const pastasMantidas = [];
    for (const rel of Array.isArray(body.apagar) ? body.apagar : []) {
      try { await fs.unlink(vaultPath(rel, { area })); } catch (e) { if (e.status) throw e; }
    }
    for (const w of Array.isArray(body.gravar) ? body.gravar : []) {
      if (!w || typeof w.texto !== 'string') continue;
      arquivos[w.caminho] = await vaultWrite(vaultPath(w.caminho, { area }), w.texto);
    }
    for (const rel of Array.isArray(body.apagarPastas) ? body.apagarPastas : []) {
      const full = vaultPath(rel, { dir: true, area });
      try {
        const entries = await fs.readdir(full);
        if (entries.every((n) => n.startsWith('.'))) await fs.rm(full, { recursive: true, force: true });
        else pastasMantidas.push(rel);
      } catch { /* já não existe */ }
    }
    return send(res, 200, JSON.stringify({ arquivos, pastasMantidas }), 'application/json');
  }
  if (route === '/api/vault/copia' && req.method === 'PUT') {
    const text = await readBody(req, MAX_BYTES);
    JSON.parse(text);
    await vaultWrite(path.join(AREAS[areaOf(query.get('area'))], VAULT_BACKUP), text);
    return send(res, 204);
  }
  if (route === '/api/vault/copia' && req.method === 'GET') {
    try { return send(res, 200, await fs.readFile(path.join(AREAS[areaOf(query.get('area'))], VAULT_BACKUP), 'utf8'), 'application/json; charset=utf-8'); } catch (e) { if (e.status) throw e; return send(res, 404, ''); }
  }
  return send(res, 404, '');
}

// ---- anexos das notas (pasta anexos/, uma subpasta por nota) -------------------------------------

const ATTACHMENTS = path.join(DATA_DIR, 'anexos');
const MAX_ATTACHMENT = 50 * 1024 * 1024;
// Programas e scripts são recusados aqui também, não só na página.
const BLOCKED = /\.(exe|bat|cmd|com|msi|msp|msu|msix|appx|scr|pif|js|jse|mjs|vbs|vbe|ws|wsf|wsh|wsc|ps1|psm1|psd1|hta|jar|jnlp|lnk|url|scf|reg|cpl|inf|ins|isp|dll|sys|drv|ocx|gadget|msc|application|sh|bash|zsh|command|app|dmg|pkg|deb|rpm|apk|scpt|scptd|workflow|action|py|pyw|rb|pl|php)[.\s]*$/i;

function attachmentPath(dir, file = null) {
  const bad = () => { throw Object.assign(new Error('caminho'), { status: 400 }); };
  if (typeof dir !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(dir)) bad();
  if (file === null) return path.join(ATTACHMENTS, dir);
  // eslint-disable-next-line no-control-regex
  if (typeof file !== 'string' || !file || file.length > 255 || /[\\/:\u0000-\u001f]/.test(file) || file.startsWith('.') || BLOCKED.test(file)) bad();
  const full = path.join(ATTACHMENTS, dir, file);
  if (path.dirname(full) !== path.join(ATTACHMENTS, dir)) bad();
  return full;
}

async function handleAttachments(req, res, route, query) {
  if (route === '/api/anexos/pastas' && req.method === 'GET') {
    let list = [];
    try { list = (await fs.readdir(ATTACHMENTS, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name); } catch { /* ainda não existe */ }
    return send(res, 200, JSON.stringify(list), 'application/json');
  }
  if (route === '/api/anexos/lista' && req.method === 'GET') {
    const dir = query.get('nota');
    const full = attachmentPath(dir);
    const out = [];
    try {
      for (const e of await fs.readdir(full, { withFileTypes: true })) {
        if (!e.isFile() || e.name.startsWith('.')) continue;
        const s = await fs.stat(path.join(full, e.name));
        out.push({ dir, file: e.name.normalize('NFC'), size: s.size, mtime: Math.floor(s.mtimeMs) });
      }
    } catch { /* sem anexos */ }
    return send(res, 200, JSON.stringify(out), 'application/json');
  }
  if (route !== '/api/anexos/arquivo') return send(res, 404, '');
  const full = attachmentPath(query.get('nota'), query.get('nome'));
  if (req.method === 'GET') {
    let s;
    try { s = await fs.lstat(full); } catch { return send(res, 404, ''); }
    if (!s.isFile()) return send(res, 404, '');
    // Sempre como arquivo para baixar: nunca como página.
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Length': String(s.size), 'Content-Disposition': 'attachment', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    createReadStream(full).pipe(res);
    return undefined;
  }
  if (req.method === 'PUT') {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_ATTACHMENT) throw Object.assign(new Error('grande demais'), { status: 413 });
      chunks.push(chunk);
    }
    await fs.mkdir(path.dirname(full), { recursive: true });
    const tmp = path.join(path.dirname(full), `.${crypto.randomBytes(6).toString('hex')}.tmp`);
    await fs.writeFile(tmp, Buffer.concat(chunks));
    await fs.rename(tmp, full);
    return send(res, 204);
  }
  if (req.method === 'DELETE') {
    try { await fs.unlink(full); } catch { /* já não existe */ }
    try { await fs.rmdir(path.dirname(full)); } catch { /* ainda tem arquivos */ }
    return send(res, 204);
  }
  return send(res, 404, '');
}

async function handleApi(req, res, route, query) {
  if (req.headers['x-nww-token'] !== TOKEN) return send(res, 403, 'token');
  const origin = req.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${PORT}` && origin !== `http://localhost:${PORT}`) return send(res, 403, 'origem');
  if (route.startsWith('/api/vault/')) return handleVault(req, res, route, query);
  if (route.startsWith('/api/anexos/')) return handleAttachments(req, res, route, query);
  if (route === '/api/stat' && req.method === 'GET') {
    return send(res, 200, JSON.stringify(await stat(DATA)), 'application/json');
  }
  if (route === '/api/dados' && req.method === 'GET') {
    const s = await stat(DATA);
    if (!s.exists) return send(res, 404, '');
    if (s.size > MAX_BYTES) return send(res, 413, '');
    // Envia o arquivo em partes, sem montar um texto de 60 MB na memória.
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': String(s.size), 'X-Mtime': String(s.mtime), 'X-Size': String(s.size), ...SECURITY_HEADERS });
    createReadStream(path.join(DATA_DIR, DATA)).pipe(res);
    return undefined;
  }
  if (route === '/api/dados' && req.method === 'PUT') {
    const text = await readBody(req, MAX_BYTES);
    JSON.parse(text); // nunca grava algo que não seja JSON
    await atomicWrite(DATA, text);
    return send(res, 200, JSON.stringify(await stat(DATA)), 'application/json');
  }
  if (route === '/api/backup' && req.method === 'POST') {
    const s = await stat(DATA);
    if (s.exists) await fs.copyFile(path.join(DATA_DIR, DATA), path.join(DATA_DIR, `${DATA}.bak`));
    return send(res, 204);
  }
  if (route === '/api/backup' && req.method === 'GET') {
    const s = await stat(`${DATA}.bak`);
    if (!s.exists) return send(res, 404, '');
    return send(res, 200, await fs.readFile(path.join(DATA_DIR, `${DATA}.bak`), 'utf8'), 'application/json; charset=utf-8');
  }
  if (route === '/api/corrompido' && req.method === 'POST') {
    const s = await stat(DATA);
    const name = `notas-workflow-web.corrupt-${stamp()}.json`;
    if (s.exists) await fs.rename(path.join(DATA_DIR, DATA), path.join(DATA_DIR, name));
    return send(res, 200, JSON.stringify({ name }), 'application/json');
  }
  return send(res, 404, '');
}

const server = http.createServer(async (req, res) => {
  try {
    if (!allowedHost(req.headers.host)) return send(res, 403, 'host');
    const remote = req.socket.remoteAddress;
    if (remote !== '127.0.0.1' && remote !== '::ffff:127.0.0.1' && remote !== '::1') return send(res, 403, 'remoto');
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const route = url.pathname;
    if (route.startsWith('/api/')) return await handleApi(req, res, route, url.searchParams);
    const entry = STATIC[route];
    if (!entry || req.method !== 'GET') return send(res, 404, 'não encontrado');
    let body = await fs.readFile(path.join(ROOT, entry[0]), 'utf8');
    if (entry[0] === 'index.html') {
      body = body.replace('<meta name="nww-token" content="">', `<meta name="nww-token" content="${TOKEN}">`);
    }
    return send(res, 200, body, entry[1]);
  } catch (e) {
    return send(res, e.status || 500, e.status ? e.message : 'erro');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}/`;
  process.stdout.write(`Notas Workflow Web: ${url}\nNotas: ${VAULT}\nFeche esta janela para encerrar.\n`);
  if (!args.includes('--nao-abrir')) {
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const cmdArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    try { spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true }).unref(); } catch { /* sem navegador */ }
  }
});
