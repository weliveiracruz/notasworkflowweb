// Notas Workflow Web - squads, papéis, cargos e níveis como quatro arquivos .md na pasta
// pessoas, legíveis e editáveis num editor de texto:
//
//   pessoas/_squads.md   cada "## Nome" é um squad; cada "- Papel" embaixo dele, um papel dele
//   pessoas/_papeis.md   cada "- Nome" é um papel
//   pessoas/_cargos.md   cada "## Nome" é um cargo; cada "- Nível" embaixo dele, em ordem
//   pessoas/_niveis.md   cada "- Nome" é um nível
//
// Cada item leva, no fim da linha, um comentário (não aparece na visualização do Markdown)
// com id, data de atualização e verificação. Linha nova sem comentário vira item novo (com id
// tirado do nome, o mesmo em todos os computadores); linha mudada fora da ferramenta ganha
// data nova; linha apagada vira exclusão. Papel ou nível citado num squad ou cargo e que não
// está na lista é criado.

import { hash } from './vault.js';
import { lineTail, attachLine } from './unknown.js';
import { isValidId, parseIso, cleanText, MAX_NAME } from './model.js';

export const CATALOG_FILES = {
  squads: '_squads.md',
  roles: '_papeis.md',
  cargos: '_cargos.md',
  levels: '_niveis.md',
  companies: '_empresas.md',
};
export const CATALOG_FILE_NAMES = new Set(Object.values(CATALOG_FILES));

const KINDS = {
  squads: { title: 'Squads', kind: 'squad', prefix: 'sq', children: 'roles', link: 'roleIds', help: 'Cada "## " é um squad. Cada "- " embaixo dele é um papel desse squad (os papéis ficam em _papeis.md).' },
  roles: { title: 'Papéis', kind: 'role', prefix: 'pa', help: 'Cada "- " é um papel. Os papéis podem ser usados em vários squads.' },
  cargos: { title: 'Cargos', kind: 'cargo', prefix: 'ca', children: 'levels', link: 'levelIds', help: 'Cada "## " é um cargo. Cada "- " embaixo dele é um nível desse cargo, em ordem (os níveis ficam em _niveis.md).' },
  levels: { title: 'Níveis', kind: 'level', prefix: 'ni', help: 'Cada "- " é um nível. Os níveis podem ser usados em vários cargos.' },
  companies: { title: 'Empresas', kind: 'company', prefix: 'em', help: 'Cada "- " é uma empresa, para o campo Empresa das pessoas.' },
};

const fold = (s) => String(s).trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
// O nome não pode abrir nem fechar um comentário (o resto da linha seria lido errado).
const lineName = (s) => cleanText(String(s).replace(/<!--|-->/g, ' '), MAX_NAME);
const isoOr = (v, fallback) => { const t = parseIso(typeof v === 'string' ? v.trim() : v); return t === null ? fallback : new Date(t).toISOString(); };
const isoAfter = (stored, mtime) => new Date(Math.max((parseIso(stored) || 0) + 1, Number(mtime) || 0)).toISOString();

/** Verificação do que a linha (e os filhos dela) diz. */
function check(key, name, childNames = []) {
  return hash([key, name, ...childNames].join('\u0001'));
}

function meta(item, key, childNames) {
  return `<!-- id: ${item.id}; atualizado: ${item.updatedAt}; criado: ${item.createdAt}; verificacao: ${check(key, item.name, childNames)}${lineTail(item)} -->`;
}

/** Os quatro arquivos, a partir dos dados. */
export function buildCatalogFiles(snap) {
  const out = new Map();
  const byId = (key) => new Map((snap[key] || []).map((x) => [x.id, x]));
  for (const [key, spec] of Object.entries(KINDS)) {
    const list = snap[key] || [];
    const lines = [`# ${spec.title}`, '', `<!-- Notas Workflow: ${spec.help} Pode editar aqui; o comentário no fim de cada linha identifica o item. -->`, ''];
    if (spec.children) {
      const all = byId(spec.children);
      for (const item of list) {
        const names = (item[spec.link] || []).map((id) => all.get(id)).filter(Boolean).map((c) => lineName(c.name));
        lines.push(`## ${lineName(item.name)} ${meta(item, key, names)}`);
        const kids = (item.extras && item.extras.kids) || {};
        for (const n of names) lines.push(`- ${n}${kids[n] ? ` ${kids[n]}` : ''}`);
        lines.push('');
      }
    } else {
      for (const item of list) lines.push(`- ${lineName(item.name)} ${meta(item, key, [])}`);
      if (list.length) lines.push('');
    }
    out.set(CATALOG_FILES[key], `${lines.join('\n').replace(/\n+$/, '')}\n`);
  }
  return out;
}

function parseMeta(text) {
  const m = /<!--([\s\S]*?)-->\s*$/.exec(text);
  const fields = {};
  if (m) for (const part of m[1].split(';')) { const i = part.indexOf(':'); if (i > 0) fields[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return { name: lineName(m ? text.slice(0, m.index) : text), fields, hasMeta: Boolean(m), comment: m ? m[1] : '' };
}

/** Lê uma lista simples (papéis, níveis) ou com filhos (squads, cargos). */
function parseFile(key, text) {
  const spec = KINDS[key];
  const items = [];
  let cur = null;
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (spec.children && /^##\s+/.test(line)) {
      const p = parseMeta(line.replace(/^##\s+/, ''));
      cur = p.name ? { ...p, children: [] } : null;
      if (cur) items.push(cur);
    } else if (/^[-*+]\s+/.test(line)) {
      const p = parseMeta(line.replace(/^[-*+]\s+/, ''));
      if (!p.name) continue;
      if (spec.children) { if (cur) { cur.children.push(p.name); if (p.hasMeta) cur.kids = { ...cur.kids, [p.name]: `<!--${p.comment}-->` }; } } else items.push(p);
    }
  }
  return items;
}

/**
 * Lê os quatro arquivos. files: Map(nome -> {text, mtime}); os que não existem ficam de fora
 * (e não geram exclusões). prev: {squads, roles, cargos, levels} = Set de ids da última leitura.
 * Devolve {data: {squads, roles, cargos, levels}, deleted: [marcas], present: Set(chaves lidas)}.
 */
export function readCatalogFiles(files, { prev = null, now = Date.now() } = {}) {
  const nowIso = new Date(now).toISOString();
  const data = { squads: [], roles: [], cargos: [], levels: [], companies: [] };
  const present = new Set();
  const used = new Set();
  const byName = { roles: new Map(), levels: new Map(), companies: new Map() };

  const make = (key, p, mtime, childNames = []) => {
    const spec = KINDS[key];
    let id = isValidId(p.fields.id) && !used.has(p.fields.id) ? p.fields.id : `${spec.prefix}-${hash(fold(p.name))}`;
    while (used.has(id)) id = `${spec.prefix}-${hash(id)}`;
    used.add(id);
    const fileTime = new Date(Number(mtime) || now).toISOString();
    const createdAt = isoOr(p.fields.criado, isoOr(p.fields.atualizado, fileTime));
    let updatedAt = isoOr(p.fields.atualizado, fileTime);
    const item = { id, name: p.name };
    const other = attachLine(item, p.comment, p.fields, p.kids);
    // Mudado fora da ferramenta (ou linha nova): data nova, para valer na mesclagem.
    if (!p.hasMeta) updatedAt = fileTime;
    else if (other || p.fields.verificacao !== check(key, p.name, childNames)) updatedAt = isoAfter(updatedAt, mtime);
    return { ...item, createdAt, updatedAt };
  };

  // Primeiro as listas simples (papéis e níveis), para os squads e cargos acharem os filhos.
  for (const key of ['roles', 'levels', 'companies']) {
    const f = files.get(CATALOG_FILES[key]);
    if (!f) continue;
    present.add(key);
    for (const p of parseFile(key, f.text)) {
      if (byName[key].has(fold(p.name))) continue; // nome repetido: fica o primeiro
      const item = make(key, p, f.mtime);
      data[key].push(item);
      byName[key].set(fold(item.name), item);
    }
  }
  for (const key of ['squads', 'cargos']) {
    const spec = KINDS[key];
    const f = files.get(CATALOG_FILES[key]);
    if (!f) continue;
    present.add(key);
    const seen = new Set();
    for (const p of parseFile(key, f.text)) {
      if (seen.has(fold(p.name))) continue;
      seen.add(fold(p.name));
      const item = make(key, p, f.mtime, p.children);
      const ids = [];
      for (const n of p.children) {
        let child = byName[spec.children].get(fold(n));
        if (!child) {
          // Citado aqui e ausente da lista: o papel (ou nível) é criado.
          child = make(spec.children, { name: n, fields: {}, hasMeta: false }, f.mtime);
          data[spec.children].push(child);
          byName[spec.children].set(fold(n), child);
        }
        if (!ids.includes(child.id)) ids.push(child.id);
      }
      item[spec.link] = ids;
      data[key].push(item);
    }
  }

  // Linha apagada por fora: exclusão (só de arquivos lidos; não quando quase tudo some de vez).
  const deleted = [];
  if (prev) {
    for (const key of present) {
      const before = prev[key];
      if (!before || !before.size) continue;
      const now_ = new Set(data[key].map((x) => x.id));
      const gone = [...before].filter((id) => !now_.has(id));
      if (gone.length > 20 && gone.length > before.size * 0.5) continue;
      for (const id of gone) deleted.push({ id, kind: KINDS[key].kind, deletedAt: nowIso });
    }
  }
  return { data, deleted, present };
}
