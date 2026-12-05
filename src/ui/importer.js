// Notas Workflow Web - nota a partir de documento e Inserir documento (RF-20).
// Lê .docx, .pptx, .txt, .md, .html/.htm e .eml no navegador e devolve a marcação leve do
// editor. Mesmos limites do NotasWorkflowNVDA: 50 MB por arquivo; partes do zip até 100 MB
// (300 MB no total); XML com DTD recusado; nada é executado.

import { htmlToText, decodeEntities } from '../core/markup.js';
import { zipEntries, zipText } from '../core/zip.js';

const MAX_FILE = 50 * 1024 * 1024;

class ReadError extends Error {}

function decodeBytes(u8, charset) {
  if (u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) return new TextDecoder('utf-8').decode(u8.subarray(3));
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8.subarray(2));
  if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8.subarray(2));
  if (charset) {
    try { return new TextDecoder(charset).decode(u8); } catch { /* charset desconhecido */ }
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { return new TextDecoder('windows-1252').decode(u8); }
}

function parseXml(text) {
  if (/<!DOCTYPE/i.test(text.slice(0, 2000))) throw new ReadError('xml');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new ReadError('xml');
  return doc;
}

const byLocal = (el, name) => [...el.getElementsByTagNameNS('*', name)];
const child = (el, name) => [...el.children].filter((c) => c.localName === name);

// ---- .docx --------------------------------------------------------------------------------

function runsText(p) {
  let out = '';
  for (const r of byLocal(p, 'r')) {
    const rPr = child(r, 'rPr')[0];
    const on = (n) => rPr && child(rPr, n).some((x) => !['0', 'false'].includes(x.getAttributeNS(x.namespaceURI, 'val') || x.getAttribute('w:val')));
    let t = '';
    for (const c of r.children) {
      if (c.localName === 't') t += c.textContent;
      else if (c.localName === 'tab') t += ' ';
      else if (c.localName === 'br') t += ' ';
    }
    if (!t) continue;
    if (t.trim()) {
      const lead = t.match(/^\s*/)[0];
      const trail = t.match(/\s*$/)[0];
      let core = t.trim();
      if (on('strike') || on('dstrike')) core = `~~${core}~~`;
      if (on('i')) core = `*${core}*`;
      if (on('b')) core = `**${core}**`;
      t = lead + core + trail;
    }
    out += t;
  }
  return out.replace(/\*\*\*\*/g, '').replace(/~~~~/g, '');
}

async function readDocx(entries) {
  const xml = await zipText(entries, 'word/document.xml');
  if (!xml) throw new ReadError('docx');
  const doc = parseXml(xml);
  const numFmt = new Map();
  const numbering = await zipText(entries, 'word/numbering.xml');
  if (numbering) {
    const nd = parseXml(numbering);
    const abs = new Map();
    for (const a of byLocal(nd, 'abstractNum')) {
      const id = a.getAttribute('w:abstractNumId');
      const lvl0 = byLocal(a, 'lvl')[0];
      const fmt = lvl0 && byLocal(lvl0, 'numFmt')[0];
      abs.set(id, fmt ? fmt.getAttribute('w:val') : 'bullet');
    }
    for (const n of byLocal(nd, 'num')) {
      const a = byLocal(n, 'abstractNumId')[0];
      numFmt.set(n.getAttribute('w:numId'), a ? abs.get(a.getAttribute('w:val')) : 'bullet');
    }
  }
  const title = (() => {
    const core = byLocal(doc, 'p').find((p) => {
      const st = byLocal(p, 'pStyle')[0];
      return st && /^(title|t[ií]tulo)$/i.test(st.getAttribute('w:val'));
    });
    return core ? runsText(core).trim() : '';
  })();
  const lines = [];
  const body = byLocal(doc, 'body')[0];
  const counters = new Map();
  const walk = (el) => {
    for (const c of el.children) {
      if (c.localName === 'p') {
        const pPr = child(c, 'pPr')[0];
        const st = pPr && child(pPr, 'pStyle')[0];
        const style = st ? st.getAttribute('w:val') : '';
        const text = runsText(c).trim();
        if (!text) continue;
        const hm = /^(?:heading|t[ií]tulo|ttulo)\s*([1-6])$/i.exec(style.replace(/\s/g, '') ? style.replace(/(\D)(\d)$/, '$1 $2') : '');
        const numPr = pPr && child(pPr, 'numPr')[0];
        if (/^(title|t[ií]tulo)$/i.test(style)) lines.push(`# ${text}`);
        else if (hm) lines.push(`${'#'.repeat(Math.min(6, Number(hm[1]) + 1))} ${text}`);
        else if (numPr) {
          const idEl = child(numPr, 'numId')[0];
          const lvlEl = child(numPr, 'ilvl')[0];
          const id = idEl ? idEl.getAttribute('w:val') : '0';
          const lvl = lvlEl ? Number(lvlEl.getAttribute('w:val')) || 0 : 0;
          const indent = '  '.repeat(Math.min(lvl, 4));
          if ((numFmt.get(id) || 'bullet') === 'bullet') lines.push(`${indent}- ${text}`);
          else { const k = `${id}:${lvl}`; const n = (counters.get(k) || 0) + 1; counters.set(k, n); lines.push(`${indent}${n}. ${text}`); }
        } else lines.push(text);
      } else if (c.localName === 'tbl') {
        for (const tr of child(c, 'tr')) {
          const cells = child(tr, 'tc').map((tc) => byLocal(tc, 'p').map(runsText).join(' ').trim());
          if (cells.some(Boolean)) lines.push(cells.join(' | '));
        }
      } else if (c.localName === 'sdt' || c.localName === 'sdtContent') walk(c);
    }
  };
  if (body) walk(body);
  return { title, text: lines.join('\n') };
}

// ---- .pptx --------------------------------------------------------------------------------

function relsMap(xml) {
  const map = new Map();
  if (!xml) return map;
  for (const r of byLocal(parseXml(xml), 'Relationship')) map.set(r.getAttribute('Id'), { target: r.getAttribute('Target'), type: r.getAttribute('Type') || '' });
  return map;
}

function resolve(base, target) {
  const parts = base.split('/').slice(0, -1);
  for (const p of target.split('/')) {
    if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p);
  }
  return parts.join('/');
}

function shapeParagraphs(sp) {
  const body = byLocal(sp, 'txBody')[0];
  if (!body) return [];
  return child(body, 'p').map((p) => {
    const text = byLocal(p, 't').map((t) => t.textContent).join('').trim();
    const pPr = child(p, 'pPr')[0];
    const lvl = pPr ? Number(pPr.getAttribute('lvl')) || 0 : 0;
    const noBullet = pPr && child(pPr, 'buNone').length;
    return { text, lvl, bullet: !noBullet };
  }).filter((x) => x.text);
}

async function readPptx(entries) {
  const pres = await zipText(entries, 'ppt/presentation.xml');
  if (!pres) throw new ReadError('pptx');
  const rels = relsMap(await zipText(entries, 'ppt/_rels/presentation.xml.rels'));
  const ids = byLocal(parseXml(pres), 'sldId').map((s) => s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
  const lines = [];
  let firstTitle = '';
  let n = 0;
  for (const rid of ids) {
    const rel = rels.get(rid);
    if (!rel) continue;
    const path = resolve('ppt/presentation.xml', rel.target);
    const xml = await zipText(entries, path);
    if (!xml) continue;
    n += 1;
    const sd = parseXml(xml);
    let title = '';
    const bodyLines = [];
    for (const sp of byLocal(sd, 'sp')) {
      const ph = byLocal(sp, 'ph')[0];
      const type = ph ? ph.getAttribute('type') || 'body' : '';
      const paras = shapeParagraphs(sp);
      if (!paras.length) continue;
      if (type === 'title' || type === 'ctrTitle') { title = paras.map((p) => p.text).join(' '); continue; }
      for (const p of paras) bodyLines.push(ph && type !== 'subTitle' && p.bullet ? `${'  '.repeat(Math.min(p.lvl, 4))}- ${p.text}` : p.text);
    }
    for (const tbl of byLocal(sd, 'tbl')) {
      for (const tr of byLocal(tbl, 'tr')) bodyLines.push(byLocal(tr, 'tc').map((tc) => byLocal(tc, 't').map((t) => t.textContent).join('').trim()).join(' | '));
    }
    if (!firstTitle && title) firstTitle = title;
    lines.push(`## Slide ${n}${title ? `: ${title}` : ''}`, ...bodyLines);
    const srels = relsMap(await zipText(entries, resolve(path, `_rels/${path.split('/').pop()}.rels`)));
    for (const [, r] of srels) {
      if (!/notesSlide$/.test(r.type)) continue;
      const nxml = await zipText(entries, resolve(path, r.target));
      if (!nxml) continue;
      const notes = [];
      for (const sp of byLocal(parseXml(nxml), 'sp')) {
        const ph = byLocal(sp, 'ph')[0];
        if (ph && ph.getAttribute('type') === 'body') notes.push(...shapeParagraphs(sp).map((p) => p.text));
      }
      if (notes.length) lines.push('> Anotações do orador:', ...notes.map((t) => `> ${t}`));
    }
  }
  return { title: firstTitle, text: lines.join('\n') };
}

// ---- .eml ---------------------------------------------------------------------------------

function decodeWords(s) {
  return s.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, cs, enc, data) => {
    try {
      const bytes = enc.toUpperCase() === 'B'
        ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        : Uint8Array.from(data.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (m, hx) => String.fromCharCode(parseInt(hx, 16))), (c) => c.charCodeAt(0));
      return decodeBytes(bytes, cs.toLowerCase());
    } catch { return data; }
  }).replace(/\?=\s+=\?/g, '');
}

function parseHeaders(raw) {
  const headers = new Map();
  const unfolded = raw.replace(/\r?\n[ \t]+/g, ' ');
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) headers.set(line.slice(0, i).trim().toLowerCase(), decodeWords(line.slice(i + 1).trim()));
  }
  return headers;
}

function splitPart(text) {
  const m = /\r?\n\r?\n/.exec(text);
  if (!m) return { headers: parseHeaders(text), body: '' };
  return { headers: parseHeaders(text.slice(0, m.index)), body: text.slice(m.index + m[0].length) };
}

function partText(headers, body) {
  const ct = headers.get('content-type') || 'text/plain';
  const charset = (/charset="?([^";]+)"?/i.exec(ct) || [])[1];
  const enc = (headers.get('content-transfer-encoding') || '').toLowerCase();
  let bytes;
  if (enc === 'base64') {
    try { bytes = Uint8Array.from(atob(body.replace(/\s+/g, '')), (c) => c.charCodeAt(0)); } catch { bytes = new TextEncoder().encode(body); }
  } else if (enc === 'quoted-printable') {
    const s = body.replace(/=\r?\n/g, '');
    const arr = [];
    for (let i = 0; i < s.length; i += 1) {
      if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) { arr.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2; } else arr.push(s.charCodeAt(i) & 0xff);
    }
    bytes = Uint8Array.from(arr);
  } else bytes = Uint8Array.from(body, (c) => c.charCodeAt(0) & 0xff);
  return decodeBytes(bytes, charset && charset.toLowerCase());
}

function collectParts(headers, body, out) {
  const ct = headers.get('content-type') || 'text/plain';
  const boundary = (/boundary="?([^";]+)"?/i.exec(ct) || [])[1];
  if (/^multipart\//i.test(ct) && boundary) {
    const pieces = body.split(`--${boundary}`).slice(1);
    for (const piece of pieces) {
      if (piece.startsWith('--')) break;
      const p = splitPart(piece.replace(/^\r?\n/, ''));
      collectParts(p.headers, p.body, out);
    }
    return;
  }
  const disp = headers.get('content-disposition') || '';
  const name = (/filename="?([^";]+)"?/i.exec(disp) || /name="?([^";]+)"?/i.exec(ct) || [])[1];
  if (/attachment/i.test(disp) || (name && !/^text\//i.test(ct))) { out.attachments.push(name || 'anexo'); return; }
  if (/^text\/html/i.test(ct) && !out.html) out.html = partText(headers, body);
  else if (/^text\/plain/i.test(ct) && !out.plain) out.plain = partText(headers, body);
}

function readEml(raw) {
  const top = splitPart(raw);
  const out = { html: null, plain: null, attachments: [] };
  collectParts(top.headers, top.body, out);
  const lines = [];
  for (const [k, label] of [['from', 'De'], ['to', 'Para'], ['cc', 'Cc'], ['date', 'Data']]) {
    if (top.headers.get(k)) lines.push(`**${label}:** ${top.headers.get(k)}`);
  }
  if (out.attachments.length) lines.push(`**Anexos:** ${out.attachments.join(', ')}`);
  lines.push('---');
  const body = out.html ? htmlToText(out.html) : (out.plain || '').replace(/\r\n/g, '\n');
  lines.push(...body.split('\n').filter((l, i, a) => l.trim() || (i > 0 && a[i - 1].trim())));
  return { title: top.headers.get('subject') || '', text: lines.join('\n') };
}

// ---- entrada ------------------------------------------------------------------------------

export async function readDocument(file) {
  const name = file.name || 'documento';
  const ext = (/\.([^.]+)$/.exec(name) || [])[1];
  const lower = (ext || '').toLowerCase();
  if (file.size > MAX_FILE) throw new Error(`${name} tem mais de 50 MB e não foi lido.`);
  const supported = ['docx', 'pptx', 'txt', 'md', 'html', 'htm', 'eml'];
  if (!supported.includes(lower)) {
    throw new Error(`${name} não pode ser lido. Escolha um documento do Word (.docx), uma apresentação (.pptx), um texto (.txt ou .md), uma página (.html) ou um e-mail (.eml).`);
  }
  const u8 = new Uint8Array(await file.arrayBuffer());
  const baseTitle = name.replace(/\.[^.]+$/, '');
  let result;
  try {
    if (lower === 'docx') result = await readDocx(zipEntries(u8));
    else if (lower === 'pptx') result = await readPptx(zipEntries(u8));
    else if (lower === 'eml') result = readEml(new TextDecoder('latin1').decode(u8));
    else if (lower === 'html' || lower === 'htm') {
      const head = new TextDecoder('latin1').decode(u8.subarray(0, 2048));
      const cs = (/charset=["']?([\w-]+)/i.exec(head) || [])[1];
      const text = decodeBytes(u8, cs && cs.toLowerCase());
      const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
      result = { title: t ? decodeEntities(t[1]).trim() : '', text: htmlToText(text.replace(/<img\b[^>]*>/gi, '')) };
    } else {
      const text = decodeBytes(u8).replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/^\s*•\s*/, '- ')).join('\n');
      result = { title: '', text };
    }
  } catch (e) {
    if (e instanceof ReadError || /zip|xml/.test(e.message)) throw new Error(`Não foi possível ler ${name}: o arquivo está danificado ou protegido por senha.`);
    throw e;
  }
  const text = result.text.replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error(`${name} não tem texto.`);
  return { title: (result.title || baseTitle).slice(0, 200), text, name };
}
