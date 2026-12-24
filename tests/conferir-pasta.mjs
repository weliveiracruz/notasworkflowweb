// Notas Workflow Web - confere uma pasta de dados de verdade SEM gravar nada: o que a versão atual
// escreveria de volta é igual ao que está no disco? E abrir cada texto no campo formatado o deixa
// igual? Mostra só contagens, nunca o conteúdo. Uso: node tests/conferir-pasta.mjs <pasta>
import { promises as fs } from 'node:fs';
import path from 'node:path';
import * as V from '../src/storage/vault-storage.js';
import { sanitizeData } from '../src/core/model.js';
import { NotesStore } from '../src/core/store.js';

const root = path.resolve(process.argv[2] || '.');
let rich = null;
try { rich = await import('../src/core/richdoc.js'); } catch { /* versão sem o editor formatado */ }
const { htmlToText } = await import('../src/core/markup.js');

class ReadOnly {
  constructor(format) { this.format = format; this.dir = path.join(root, format.dir); }
  async list() {
    const files = []; const dirs = [];
    const walk = async (dir, rel) => {
      let entries = [];
      try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.name.startsWith('.') || e.name.startsWith('~$')) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { dirs.push(r); await walk(path.join(dir, e.name), r); } else if (this.format.isFile(r.normalize('NFC'))) { const s = await fs.stat(path.join(dir, e.name)); files.push({ path: r, mtime: Math.floor(s.mtimeMs), size: s.size }); }
      }
    };
    await walk(this.dir, '');
    this.real = new Map(files.map((f) => [f.path.normalize('NFC'), f.path]));
    return { files, dirs };
  }
  async readMany(paths) { const out = new Map(); for (const p of paths) out.set(p, await fs.readFile(path.join(this.dir, this.real.get(p) || p), 'utf8')); return out; }
  async readLegacy() { return null; }
  async apply({ write, remove, removeDirs }) { this.plan = { write, remove, removeDirs }; return new Map(); }
}

const formats = [V.NOTES_FORMAT, V.PEOPLE_FORMAT, V.PROJECTS_FORMAT, V.TEMPLATES_FORMAT, V.CANDIDATES_FORMAT].filter(Boolean);
let bad = 0;
for (const format of formats) {
  const b = new ReadOnly(format);
  const s = new V.VaultStorage(b, { kind: 'teste', label: 'teste', format });
  const r = await s.load();
  if (!r) { console.log(`${format.dir}: pasta não existe`); continue; }
  const snap = new NotesStore(sanitizeData({ notes: [], ...r.data })).snapshot();
  await s.saveSnapshot(snap);
  const p = b.plan || { write: [], remove: [], removeDirs: [] };
  const news = p.write.filter((w) => !b.real.has(w.path)).length;
  console.log(`${format.dir}: ${b.real.size} arquivos; seriam mudados ${p.write.length - news}, criados ${news}, apagados ${p.remove.length}`);
  for (const w of p.write) console.log(`   ${b.real.has(w.path) ? 'mudaria' : 'criaria'}: ${/^_/.test(path.basename(w.path)) ? w.path.replace(/^.*\//, '…/') : '(um arquivo)'}`);
  if (rich) {
    let n = 0; let diff = 0;
    const texts = [...(r.data.notes || []).map((x) => x.content), ...(r.data.annotations || []).map((x) => x.content), ...(r.data.projects || []).map((x) => x.description), ...(r.data.projectNotes || []).map((x) => x.content)];
    for (const html of texts) { n += 1; const d = rich.docFromHtml(html); d.check(); if (rich.htmlFromDoc(d) !== html || htmlToText(rich.htmlFromDoc(d)) !== htmlToText(html)) diff += 1; }
    if (n) console.log(`   campo formatado: ${n} textos, ${diff} diferentes`);
    bad += diff;
  }
}
process.exitCode = bad ? 1 : 0;
