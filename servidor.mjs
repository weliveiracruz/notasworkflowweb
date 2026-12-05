#!/usr/bin/env node
// Notas Workflow Web - servidor local opcional (decisão D-01 B).
// Serve a ferramenta e lê/grava o .json da mesma pasta. Sem dependências.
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

async function handleApi(req, res, route) {
  if (req.headers['x-nww-token'] !== TOKEN) return send(res, 403, 'token');
  const origin = req.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${PORT}` && origin !== `http://localhost:${PORT}`) return send(res, 403, 'origem');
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
    const route = new URL(req.url, `http://127.0.0.1:${PORT}`).pathname;
    if (route.startsWith('/api/')) return await handleApi(req, res, route);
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
  process.stdout.write(`Notas Workflow Web: ${url}\nDados: ${path.join(DATA_DIR, DATA)}\nFeche esta janela para encerrar.\n`);
  if (!args.includes('--nao-abrir')) {
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const cmdArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    try { spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true }).unref(); } catch { /* sem navegador */ }
  }
});
