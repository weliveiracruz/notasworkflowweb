// Notas Workflow Web - exportar como documento (RF-19): Word (.docx), Markdown e HTML.
// Documentos com títulos de verdade (estilos Título 1, 2…; h1, h2…), idioma pt-BR e
// nada vindo da internet. Nomes de arquivo limpos e sem repetição (RS-08).

import { tokenize, escapeHtml, escapeAttr, tableLines } from './markup.js';
import { laneName, LANE_IDS } from './model.js';
import { contentWithComments } from './comments.js';
import { formatDate, formatDateTime } from './dates.js';
import { makeZip } from './zip.js';

// ---- HTML da nota -> blocos ---------------------------------------------------------------

/** [{type:'h'|'p'|'li'|'quote'|'hr'|'code', level?, ordered?, depth?, runs:[{text,b,i,s,code}], text?}] */
export function blocksOf(html) {
  const blocks = [];
  let cur = null;
  const fmt = { b: 0, i: 0, s: 0, code: 0 };
  const lists = [];
  let quote = 0;
  let pre = null;
  let skip = 0;
  const SKIP = new Set(['script', 'style', 'template', 'head', 'title', 'iframe', 'object', 'noscript']);
  const start = (b) => { if (cur && (cur.runs.length || cur.type !== 'p')) blocks.push(cur); cur = b; };
  const end = () => { if (cur) { blocks.push(cur); cur = null; } };
  const ensure = () => { if (!cur) cur = { type: quote ? 'quote' : 'p', runs: [] }; };
  let tbl = null; // {type:'table', rows:[[{runs}]]} enquanto lê uma tabela
  let cell = null;
  let tdepth = 0;
  for (const tok of tokenize(html || '')) {
    if (tok.type === 'raw') continue;
    if (tbl && !skip) {
      // Dentro da tabela: linhas, células e o texto formatado de cada célula.
      const t = tok.name;
      if (tok.type === 'text') { if (cell) { const text = tok.text.replace(/[\r\n\t]+/g, ' '); if (text.trim() || cell.runs.length) cell.runs.push({ text, b: fmt.b > 0, i: fmt.i > 0, s: fmt.s > 0, code: fmt.code > 0 }); } continue; }
      const isStart = tok.type === 'start';
      if (t === 'table') { if (isStart && !tok.selfClosing) tdepth += 1; else if (!isStart) { if (tdepth) tdepth -= 1; else { blocks.push(tbl); tbl = null; cell = null; } } continue; }
      if (t === 'tr' && isStart && !tdepth) { tbl.rows.push([]); cell = null; continue; }
      if ((t === 'td' || t === 'th') && !tdepth) {
        if (isStart) {
          if (!tbl.rows.length) tbl.rows.push([]);
          cell = { runs: [], head: t === 'th' };
          const row = tbl.rows[tbl.rows.length - 1];
          row.push(cell);
          const span = Math.min(50, Math.max(1, parseInt(tok.attrs.colspan, 10) || 1));
          for (let k = 1; k < span; k += 1) row.push({ runs: [], head: cell.head });
        } else cell = null;
        continue;
      }
      if (!cell) continue;
      if (t === 'br' || ((t === 'p' || t === 'div' || t === 'li') && isStart && cell.runs.length)) { cell.runs.push({ text: '\n' }); continue; }
      if (t === 'strong' || t === 'b') fmt.b += isStart ? 1 : -1;
      else if (t === 'em' || t === 'i') fmt.i += isStart ? 1 : -1;
      else if (t === 's' || t === 'del' || t === 'strike') fmt.s += isStart ? 1 : -1;
      else if (t === 'code') fmt.code += isStart ? 1 : -1;
      for (const k of Object.keys(fmt)) fmt[k] = Math.max(0, fmt[k]);
      continue;
    }
    if (tok.type === 'start' && tok.name === 'table' && !skip && !pre) { end(); tbl = { type: 'table', rows: [] }; tdepth = 0; continue; }
    if (tok.type === 'text') {
      if (skip) continue;
      if (pre) { pre.text += tok.text; continue; }
      const text = tok.text.replace(/[\r\n\t]+/g, ' ');
      if (!text) continue;
      if (!cur && !text.trim()) continue;
      ensure();
      cur.runs.push({ text, b: fmt.b > 0, i: fmt.i > 0, s: fmt.s > 0, code: fmt.code > 0 });
      continue;
    }
    const t = tok.name;
    if (SKIP.has(t)) { if (tok.type === 'start' && !tok.selfClosing) skip += 1; else if (tok.type === 'end') skip = Math.max(0, skip - 1); continue; }
    if (skip) continue;
    const isStart = tok.type === 'start';
    if (/^h[1-6]$/.test(t)) { if (isStart) start({ type: 'h', level: Number(t[1]), runs: [] }); else end(); }
    else if (t === 'p' || t === 'div') {
      if (isStart) {
        const inLi = cur && cur.type === 'li' && !cur.runs.length;
        if (!inLi) start({ type: quote ? 'quote' : 'p', runs: [] });
      } else if (cur && cur.type !== 'li') end();
    } else if (t === 'ul' || t === 'ol') {
      if (isStart) { end(); lists.push({ ordered: t === 'ol', n: tok.attrs.start && /^\d{1,9}$/.test(tok.attrs.start) ? Number(tok.attrs.start) - 1 : 0 }); } else { end(); lists.pop(); }
    } else if (t === 'li') {
      if (isStart) { const l = lists[lists.length - 1] || { ordered: false, n: 0 }; l.n += 1; start({ type: 'li', ordered: l.ordered, number: l.n, depth: Math.max(0, lists.length - 1), runs: [] }); } else end();
    } else if (t === 'blockquote') { if (isStart) { end(); quote += 1; } else { end(); quote = Math.max(0, quote - 1); } }
    else if (t === 'hr') { end(); blocks.push({ type: 'hr', runs: [] }); }
    else if (t === 'pre') { if (isStart) { end(); pre = { type: 'code', text: '', runs: [] }; } else { blocks.push(pre); pre = null; } }
    else if (t === 'br') { ensure(); cur.runs.push({ text: '\n' }); }
    else if (t === 'strong' || t === 'b') fmt.b += isStart ? 1 : -1;
    else if (t === 'em' || t === 'i') fmt.i += isStart ? 1 : -1;
    else if (t === 's' || t === 'del' || t === 'strike') fmt.s += isStart ? 1 : -1;
    else if (t === 'code' && !pre) fmt.code += isStart ? 1 : -1;
    for (const k of Object.keys(fmt)) fmt[k] = Math.max(0, fmt[k]);
  }
  end();
  if (tbl) blocks.push(tbl);
  return blocks.map((b) => {
    if (b.type !== 'table') return b;
    // Linhas vazias fora; todas com o mesmo número de colunas; textos sem espaços nas pontas.
    const rows = b.rows.filter((r) => r.length);
    const cols = Math.max(0, ...rows.map((r) => r.length));
    for (const r of rows) while (r.length < cols) r.push({ runs: [], head: false });
    for (const r of rows) for (const c of r) { while (c.runs.length && c.runs[c.runs.length - 1].text === '\n') c.runs.pop(); }
    return { ...b, rows };
  }).filter((b) => b.type !== 'table' || b.rows.length).filter((b) => b.type !== 'p' || b.runs.some((r) => r.text.trim()) || true);
}

// ---- estrutura do documento ---------------------------------------------------------------

/** Seções a exportar. scope: {kind:'note'|'notebook'|'folder', id}. Devolve {title, kind, groups:[{heading, notes}]}. */
export function collect(store, scope) {
  const laneOrder = (notes) => LANE_IDS.flatMap((l) => notes.filter((n) => n.laneId === l));
  if (scope.kind === 'note') {
    const n = store.getNote(scope.id);
    return { title: n.title || 'Sem título', kind: 'note', groups: [{ heading: null, notes: [n] }] };
  }
  if (scope.kind === 'notebook') {
    const nb = store.getNotebook(scope.id);
    return { title: nb.name, label: 'Caderno', kind: 'notebook', groups: [{ heading: null, notes: laneOrder(store.notes.filter((n) => n.notebookId === nb.id)) }] };
  }
  const f = store.getFolder(scope.id);
  const groups = [];
  const direct = laneOrder(store.notes.filter((n) => n.folderId === f.id));
  if (direct.length) groups.push({ heading: 'Notas direto na pasta', notes: direct });
  for (const nb of store.notebooksIn(f.id)) {
    const notes = laneOrder(store.notes.filter((n) => n.notebookId === nb.id));
    if (notes.length) groups.push({ heading: nb.name, notes, folderName: nb.name });
  }
  return { title: f.name, label: 'Pasta', kind: 'folder', groups };
}

export function countNotes(doc) {
  return doc.groups.reduce((s, g) => s + g.notes.length, 0);
}

function metaLines(store, n, withPlace) {
  const lines = [`Status: ${laneName(n.laneId)}`];
  if (withPlace) { const p = store.placeLabel(n); lines.push(`Local: ${p}`); }
  lines.push(`Criada em ${formatDateTime(n.createdAt).replace(/^(hoje|ontem) às/, '$1 às')}; atualizada em ${formatDateTime(n.updatedAt).replace(/^(hoje|ontem) às/, '$1 às')}`);
  return lines;
}

// ---- Markdown -----------------------------------------------------------------------------

function mdRuns(runs) {
  return runs.map((r) => {
    let t = r.text;
    if (r.code) return `\`${t}\``;
    if (r.b) t = `**${t}**`;
    if (r.i) t = `*${t}*`;
    if (r.s) t = `~~${t}~~`;
    return t;
  }).join('').replace(/\n/g, '  \n');
}

function noteMd(store, n, level, withPlace) {
  const out = [`${'#'.repeat(level)} ${n.title || 'Sem título'}`, '', ...metaLines(store, n, withPlace).map((l) => `*${l}*  `), ''];
  for (const b of blocksOf(contentWithComments(n))) {
    if (b.type === 'h') out.push(`${'#'.repeat(Math.min(6, level + b.level))} ${mdRuns(b.runs)}`, '');
    else if (b.type === 'li') out.push(`${'  '.repeat(b.depth)}${b.ordered ? `${b.number}.` : '-'} ${mdRuns(b.runs)}`);
    else if (b.type === 'quote') out.push(`> ${mdRuns(b.runs)}`, '');
    else if (b.type === 'hr') out.push('---', '');
    else if (b.type === 'code') out.push('```', b.text, '```', '');
    else if (b.type === 'table') out.push(...tableLines(b.rows.map((r) => r.map((c) => mdRuns(c.runs).replace(/ {2}\n/g, '\n')))), '');
    else out.push(mdRuns(b.runs), '');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function toMarkdown(store, doc) {
  if (doc.kind === 'note') return `${noteMd(store, doc.groups[0].notes[0], 1, true)}\n`;
  const out = [`# ${doc.label} ${doc.title}`, '', `Exportado em ${formatDate(new Date().toISOString())} · ${countNotes(doc)} notas`, ''];
  for (const g of doc.groups) {
    const lvl = g.heading ? 3 : 2;
    if (g.heading) out.push(`## ${g.heading}`, '');
    for (const n of g.notes) out.push(noteMd(store, n, lvl, false), '');
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}

// ---- HTML ---------------------------------------------------------------------------------

function htmlRuns(runs) {
  return runs.map((r) => {
    let t = escapeHtml(r.text).replace(/\n/g, '<br>');
    if (r.code) return `<code>${t}</code>`;
    if (r.b) t = `<strong>${t}</strong>`;
    if (r.i) t = `<em>${t}</em>`;
    if (r.s) t = `<s>${t}</s>`;
    return t;
  }).join('');
}

function noteHtml(store, n, level, withPlace) {
  const out = [`<h${level}>${escapeHtml(n.title || 'Sem título')}</h${level}>`, `<p class="meta">${metaLines(store, n, withPlace).map(escapeHtml).join('<br>')}</p>`];
  let list = null;
  const closeList = () => { if (list) { out.push(list.ordered ? '</ol>' : '</ul>'); list = null; } };
  for (const b of blocksOf(contentWithComments(n))) {
    if (b.type === 'li') {
      if (!list || list.ordered !== b.ordered) { closeList(); list = { ordered: b.ordered }; out.push(b.ordered ? `<ol${b.number !== 1 ? ` start="${b.number}"` : ''}>` : '<ul>'); }
      out.push(`<li>${htmlRuns(b.runs)}</li>`);
      continue;
    }
    closeList();
    if (b.type === 'table') {
      const [head, ...body] = b.rows;
      out.push(`<table>\n<thead><tr>${head.map((c) => `<th scope="col">${htmlRuns(c.runs)}</th>`).join('')}</tr></thead>`
        + (body.length ? `\n<tbody>\n${body.map((r) => `<tr>${r.map((c) => `<td>${htmlRuns(c.runs)}</td>`).join('')}</tr>`).join('\n')}\n</tbody>` : '') + '\n</table>');
      continue;
    }
    if (b.type === 'h') { const l = Math.min(6, level + b.level); out.push(`<h${l}>${htmlRuns(b.runs)}</h${l}>`); }
    else if (b.type === 'quote') out.push(`<blockquote><p>${htmlRuns(b.runs)}</p></blockquote>`);
    else if (b.type === 'hr') out.push('<hr>');
    else if (b.type === 'code') out.push(`<pre><code>${escapeHtml(b.text)}</code></pre>`);
    else out.push(`<p>${htmlRuns(b.runs)}</p>`);
  }
  closeList();
  return out.join('\n');
}

export function toHtml(store, doc) {
  const title = doc.kind === 'note' ? doc.title : `${doc.label} ${doc.title}`;
  const body = [];
  if (doc.kind === 'note') body.push(noteHtml(store, doc.groups[0].notes[0], 1, true));
  else {
    body.push(`<h1>${escapeHtml(title)}</h1>`, `<p class="meta">Exportado em ${formatDate(new Date().toISOString())} · ${countNotes(doc)} notas</p>`);
    for (const g of doc.groups) {
      const lvl = g.heading ? 3 : 2;
      if (g.heading) body.push(`<h2>${escapeHtml(g.heading)}</h2>`);
      for (const n of g.notes) body.push(`<section>${noteHtml(store, n, lvl, false)}</section>`);
    }
  }
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.5;max-width:48rem;margin:2rem auto;padding:0 1rem;color:#000000}h1,h2,h3,h4{line-height:1.25}.meta{color:#4C4C4C}blockquote{border-left:4px solid #FF6200;margin-left:0;padding-left:1rem}pre{background:#F4F4F4;padding:.75rem;overflow:auto}</style>
</head>
<body>
<main>
${body.join('\n')}
</main>
</body>
</html>
`;
}

// ---- Word (.docx) -------------------------------------------------------------------------

function xmlEsc(s) {
  return escapeAttr(String(s)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}

function wRuns(runs) {
  return runs.map((r) => {
    const props = [r.b && '<w:b/>', r.i && '<w:i/>', r.s && '<w:strike/>', r.code && '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>'].filter(Boolean).join('');
    return r.text.split('\n').map((part, i) => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(part)}</w:t></w:r>`).join('');
  }).join('');
}

function wPara(style, inner, extra = '') {
  return `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>${inner}</w:p>`;
}

/** Tabela do Word: a primeira linha é o cabeçalho (repete em cada página e o leitor de tela a reconhece). */
function wTable(rows) {
  const cols = rows[0].length;
  const border = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="767676"/>`;
  const grid = Array.from({ length: cols }, () => `<w:gridCol w:w="${Math.floor(9000 / cols)}"/>`).join('');
  const tr = (r, head) => `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${r.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${Math.floor(9000 / cols)}" w:type="dxa"/></w:tcPr>${wPara('', wRuns(head ? c.runs.map((x) => ({ ...x, b: true })) : c.runs), '<w:spacing w:after="0"/>')}</w:tc>`).join('')}</w:tr>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows.map((r, i) => tr(r, i === 0)).join('')}</w:tbl>`;
}

function noteDocx(store, n, level, withPlace) {
  const out = [wPara(`Heading${level}`, wRuns([{ text: n.title || 'Sem título' }]))];
  for (const l of metaLines(store, n, withPlace)) out.push(wPara('Meta', wRuns([{ text: l }])));
  for (const b of blocksOf(contentWithComments(n))) {
    if (b.type === 'h') out.push(wPara(`Heading${Math.min(6, level + b.level)}`, wRuns(b.runs)));
    else if (b.type === 'li') out.push(wPara(b.ordered ? 'ListNumber' : 'ListBullet', wRuns(b.runs), `<w:numPr><w:ilvl w:val="${Math.min(8, b.depth)}"/><w:numId w:val="${b.ordered ? 2 : 1}"/></w:numPr>`));
    else if (b.type === 'quote') out.push(wPara('Quote', wRuns(b.runs)));
    else if (b.type === 'hr') out.push(wPara('', '', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="767676"/></w:pBdr>'));
    else if (b.type === 'code') out.push(...b.text.split('\n').map((line) => wPara('Code', wRuns([{ text: line }]))));
    else if (b.type === 'table') out.push(wTable(b.rows), wPara('', ''));
    else out.push(wPara('', wRuns(b.runs)));
  }
  return out.join('');
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="24"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
${[1, 2, 3, 4, 5, 6].map((l) => `<w:style w:type="paragraph" w:styleId="Heading${l}"><w:name w:val="heading ${l}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${l - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="000000"/><w:sz w:val="${[40, 32, 28, 26, 24, 24][l - 1]}"/></w:rPr></w:style>`).join('\n')}
<w:style w:type="paragraph" w:styleId="Meta"><w:name w:val="Meta"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="5C5C5C"/><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="ListNumber"><w:name w:val="List Number"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="FF6200"/></w:pBdr></w:pPr><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>
</w:styles>`;

const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="0">${Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${['•', '◦', '▪'][i % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('')}</w:abstractNum>
<w:abstractNum w:abstractNumId="1">${Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%${i + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('')}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

export function toDocx(store, doc) {
  const title = doc.kind === 'note' ? doc.title : `${doc.label} ${doc.title}`;
  const body = [];
  if (doc.kind === 'note') body.push(noteDocx(store, doc.groups[0].notes[0], 1, true));
  else {
    body.push(wPara('Heading1', wRuns([{ text: title }])), wPara('Meta', wRuns([{ text: `Exportado em ${formatDate(new Date().toISOString())} · ${countNotes(doc)} notas` }])));
    for (const g of doc.groups) {
      const lvl = g.heading ? 3 : 2;
      if (g.heading) body.push(wPara('Heading2', wRuns([{ text: g.heading }])));
      for (const n of g.notes) body.push(noteDocx(store, n, lvl, false));
    }
  }
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>` },
    { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>` },
    { name: 'word/styles.xml', data: STYLES },
    { name: 'word/numbering.xml', data: NUMBERING },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEsc(title)}</dc:title><dc:language>pt-BR</dc:language><dc:creator>Notas Workflow Web</dc:creator></cp:coreProperties>` },
  ];
  return makeZip(files);
}

// ---- nomes de arquivo ---------------------------------------------------------------------

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

export function safeName(name, used = new Set()) {
  let base = String(name || 'Sem título').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/[.\s]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Sem título';
  if (RESERVED.test(base)) base = `${base}_`;
  let candidate = base;
  let i = 2;
  while (used.has(candidate.toLowerCase())) { candidate = `${base} (${i})`; i += 1; }
  used.add(candidate.toLowerCase());
  return candidate;
}

/** Arquivo pronto: {name, blob} ou um .zip com um arquivo por nota. */
export function buildExport(store, scope, format, mode = 'single') {
  const doc = collect(store, scope);
  const ext = { docx: 'docx', md: 'md', html: 'html' }[format];
  const render = (d) => (format === 'docx' ? toDocx(store, d) : format === 'md' ? toMarkdown(store, d) : toHtml(store, d));
  const type = format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : format === 'md' ? 'text/markdown' : 'text/html';
  const count = countNotes(doc);
  if (mode === 'single' || doc.kind === 'note') {
    return { name: `${safeName(doc.kind === 'note' ? doc.title : doc.title)}.${ext}`, data: render(doc), type, count };
  }
  const used = new Set();
  const root = safeName(doc.title);
  const files = [];
  for (const g of doc.groups) {
    const dir = g.folderName ? `${root}/${safeName(g.folderName, new Set())}` : root;
    const names = new Set();
    for (const n of g.notes) {
      const single = { title: n.title || 'Sem título', kind: 'note', groups: [{ heading: null, notes: [n] }] };
      const fname = `${safeName(n.title, names)}.${ext}`;
      files.push({ name: `${dir}/${fname}`, data: render(single) });
      used.add(fname);
    }
  }
  return { name: `${root}.zip`, data: makeZip(files), type: 'application/zip', count, perNote: true };
}
