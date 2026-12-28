// Notas Workflow Web - Pessoas como arquivos .md na pasta "pessoas" (ao lado de "notas", sem DOM).
//
//   pessoas/
//     _controle.json              exclusões e Lixeira das anotações
//     _squads.md _papeis.md       squads (com os papéis de cada um) e papéis
//     _cargos.md _niveis.md       cargos (com os níveis de cada um) e níveis (catalog-files.js)
//     Ana Souza/                  uma pasta por pessoa
//       _pessoa.md                cadastro (id, nome, cargo, nível, papel, squad, cadernos…)
//       2026-12-15 a1b2c3.md      uma anotação (data do dia escolhido + começo do id)
//
// Mesmas regras das notas: o campo "verificacao" mostra que o arquivo mudou fora da ferramenta
// (a data de atualização avança e a mesclagem fica com a versão de fora); renomear a pasta muda
// o nome da pessoa; arquivo apagado por fora vira marca de exclusão.

import { textToHtml, htmlToText } from './markup.js';
import { hash, nfc, nameKey, safeName, parseFrontMatter } from './vault.js';
import { headExtras, attachExtras, withExtras, bodyExtras, splitControl, joinControl, areaUnknown, foreignLines, withForeign, versionOf } from './unknown.js';
import { isValidId, parseIso, MAX_CONTENT } from './model.js';
import { isDay, sanitizePerson, sanitizeAnnotation, personKindToFile, personKindKnown, DEFAULT_PERSON_KIND } from './people.js';
import { cleanBirthday } from './birthdays.js';
import { growthToFile, growthFromFile, growthCheck, hasGrowth, expectationsFile, readExpectationsFile, EXPECTATIONS_FILE, cleanNextLevel, nextLevelName } from './expectations.js';
import { agendaText, parseAgenda, agendaCheck } from './agenda.js';
import { typesFile, readTypesFile, TYPES_FILE } from './annotation-types.js';
import { buildCatalogFiles, readCatalogFiles, CATALOG_FILES, CATALOG_FILE_NAMES } from './catalog-files.js';

export const PEOPLE_DIR = 'pessoas';
export const PEOPLE_CONTROL = '_controle.json';
export const PEOPLE_BACKUP = '_copia-de-seguranca.json';
export const PERSON_MARKER = '_pessoa.md';
const NO_DATE = '2000-01-01T00:00:00.000Z';

const q = (s) => JSON.stringify(String(s || ''));
const split = (p) => { const i = p.lastIndexOf('/'); return i === -1 ? ['', p] : [p.slice(0, i), p.slice(i + 1)]; };
const isoOr = (v, fallback) => { const t = parseIso(typeof v === 'string' ? v.trim() : v); return t === null ? fallback : new Date(t).toISOString(); };
const isoAfter = (stored, mtime) => new Date(Math.max((parseIso(stored) || 0) + 1, Number(mtime) || 0)).toISOString();

const PERSON_KEYS = new Set(['tipo', 'id', 'nome', 'tipo_pessoa', 'cargo', 'nivel', 'papel', 'squad', 'empresa', 'cadernos', 'expectativas', 'arquivada', 'criada', 'atualizada', 'aniversario', 'proximo_nivel']);
const PERSON_ENUMS = { tipo_pessoa: ['kind', personKindKnown], aniversario: ['birthday', (v) => cleanBirthday(v) !== ''], proximo_nivel: ['nextLevel', (v) => cleanNextLevel(v) !== ''] };
const PERSON_TEXT = /^Cadastro de “.*Notas Workflow/;
const AGENDA_SECTION = /^##\s+pr[oó]xima conversa\s*$/i;
const NOTE_KEYS = new Set(['tipo', 'id', 'pessoa', 'data', 'tipo_anotacao', 'criada', 'atualizada', 'alterada_por']);
const NOTE_ENUMS = { data: ['date', isDay] };
/** Até que nível de título cada lista usa. */
const LEVELS = { [CATALOG_FILES.squads]: 2, [CATALOG_FILES.cargos]: 2, [EXPECTATIONS_FILE]: 3 };

const hasKind = (p) => Boolean(p.kind && p.kind !== DEFAULT_PERSON_KIND);

function personCheck(p) {
  // Empresa (quando preenchida) e tipo (quando não é Time) só entram se existirem: os arquivos de antes deles continuam com a mesma verificação.
  return hash(['pessoa', p.name, p.cargo, p.nivel, p.papel, p.squad, p.notebookIds.join(','), p.archivedAt || '', ...(p.empresa ? [p.empresa] : []), ...(hasKind(p) ? [`tipo ${p.kind}`] : []), ...agendaCheck(p.agenda), ...growthCheck(p.growth)].join('\u0001'));
}

function annotationCheck(a, body) {
  return hash(['anotacao', a.personId, a.date, body, ...(a.type ? [`tipo ${a.type}`] : [])].join('\u0001'));
}

const fileCache = new WeakMap();

export function personFile(p) {
  let f = fileCache.get(p);
  if (f !== undefined) return f;
  const x = p.extras || {};
  f = withExtras([
    '---',
    'tipo: pessoa',
    `id: ${p.id}`,
    `nome: ${q(p.name)}`,
    ...(hasKind(p) ? [`tipo_pessoa: ${personKindToFile(p.kind)}`] : []),
    `cargo: ${q(p.cargo)}`,
    `nivel: ${q(p.nivel)}`,
    `papel: ${q(p.papel)}`,
    `squad: ${q(p.squad)}`,
    `empresa: ${q(p.empresa)}`,
    ...(p.birthday ? [`aniversario: ${p.birthday}`] : []), // fora de "verificacao": ver ADDED em unknown.js
    `cadernos: ${JSON.stringify(p.notebookIds)}`,
    ...(hasGrowth(p.growth) ? [`expectativas: ${growthToFile(p.growth)}`] : []),
    ...(p.nextLevel ? [`proximo_nivel: ${nextLevelName(p.nextLevel)}`] : []), // também fora de "verificacao"
    `arquivada: ${p.archivedAt || '""'}`,
    `criada: ${p.createdAt}`,
    `atualizada: ${p.updatedAt}`,
    `verificacao: ${personCheck(p)}`,
    '---',
    '',
    `Cadastro de “${p.name}” no Notas Workflow. Não apague este arquivo: as anotações ficam nesta pasta, uma por arquivo.`,
    '',
    ...(x.before ? [x.before, ''] : []),
    ...(p.agenda && p.agenda.length ? [agendaText(p.agenda), ''] : []),
    ...(x.after ? [x.after, ''] : []),
  ].join('\n'), p);
  fileCache.set(p, f);
  return f;
}

const bodyCache = new WeakMap();
const annBody = (a) => { let b = bodyCache.get(a); if (b === undefined) { b = htmlToText(a.content || '').replace(/\r\n?/g, '\n'); bodyCache.set(a, b); } return b; };

export function annotationFile(a) {
  let f = fileCache.get(a);
  if (f !== undefined) return f;
  const body = annBody(a);
  const lines = [
    '---',
    'tipo: anotacao',
    `id: ${a.id}`,
    `pessoa: ${a.personId}`,
    `data: ${a.date}`,
    ...(a.type ? [`tipo_anotacao: ${q(a.type)}`] : []),
    `criada: ${a.createdAt}`,
    `atualizada: ${a.updatedAt}`,
  ];
  if (a.updatedBy) lines.push(`alterada_por: ${q(a.updatedBy)}`);
  lines.push(`verificacao: ${annotationCheck(a, body)}`, '---', '');
  f = withExtras(`${lines.join('\n')}\n${body}\n`, a);
  fileCache.set(a, f);
  return f;
}

/** Nome do arquivo da anotação: "2026-12-15 a1b2c3.md" (a data primeiro, para a pasta ficar em ordem). */
export function annotationName(a) {
  const short = String(a.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'nota';
  return `${a.date} ${short}.md`;
}

/** Onde cada pessoa e anotação fica. prev: Map id -> caminho (para não renomear à toa). */
export function buildPeopleLayout(snap, prev = new Map()) {
  const files = new Map();
  const dirs = new Set();
  const pathById = new Map();
  const taken = new Set([nameKey(PEOPLE_CONTROL), nameKey(PEOPLE_BACKUP)]);
  const fits = (base, name) => {
    const want = safeName(name, 'Sem nome');
    if (nfc(base) === want) return true;
    const m = /^(.*) \((\d+)\)$/.exec(nfc(base));
    return Boolean(m && m[1] === want);
  };
  const later = [];
  for (const p of snap.people || []) {
    const old = prev.get(p.id);
    if (old && !old.includes('/') && fits(old, p.name) && !taken.has(nameKey(old))) {
      taken.add(nameKey(old));
      pathById.set(p.id, nfc(old));
    } else later.push(p);
  }
  for (const p of later) {
    const want = safeName(p.name, 'Sem nome');
    let base = want;
    for (let n = 2; taken.has(nameKey(base)); n += 1) base = `${want} (${n})`;
    taken.add(nameKey(base));
    pathById.set(p.id, base);
  }
  const hashes = new Map();
  for (const p of snap.people || []) {
    const dir = pathById.get(p.id);
    dirs.add(dir);
    const f = `${dir}/${PERSON_MARKER}`;
    files.set(f, personFile(p));
    hashes.set(f, hash(files.get(f)));
  }
  for (const a of snap.annotations || []) {
    const dir = pathById.get(a.personId);
    if (!dir) continue; // pessoa que não existe mais: a anotação fica só nos dados
    const old = prev.get(a.id);
    let path = `${dir}/${annotationName(a)}`;
    if (old && split(old)[0] === dir && split(old)[1].startsWith(a.date)) path = old;
    while (files.has(path)) path = path.replace(/\.md$/, '-.md');
    pathById.set(a.id, path);
    files.set(path, annotationFile(a));
    hashes.set(path, hash(files.get(path)));
  }
  // Squads, papéis, cargos e níveis: um .md para cada lista.
  for (const [name, text] of buildCatalogFiles(snap)) { files.set(name, text); hashes.set(name, hash(text)); }
  // Tipos de anotação: só existe depois da primeira mudança na lista.
  const types = typesFile('people', snap.annotationTypes);
  if (types) { files.set(TYPES_FILE, types); hashes.set(TYPES_FILE, hash(types)); }
  const expect = expectationsFile(snap);
  if (expect) { files.set(EXPECTATIONS_FILE, expect); hashes.set(EXPECTATIONS_FILE, hash(expect)); }
  const unknown = (snap.unknown || {})[PEOPLE_DIR] || {};
  for (const [name, list] of Object.entries(unknown.lines || {})) {
    if (!files.has(name)) continue;
    files.set(name, withForeign(files.get(name), list));
    hashes.set(name, hash(files.get(name)));
  }
  const control = joinControl({ formato: 'notas-workflow-pessoas', versao: versionOf(snap), excluidas: snap.deleted || [], lixeira: snap.trash || [] }, unknown);
  files.set(PEOPLE_CONTROL, `${JSON.stringify(control, null, 1)}\n`);
  hashes.set(PEOPLE_CONTROL, hash(files.get(PEOPLE_CONTROL)));
  return { files, hashes, dirs, pathById };
}

/**
 * Lê as pessoas e anotações. files: [{path, mtime, text}] relativos à pasta pessoas.
 * prev: {personIds, annotationIds, pathById} da última leitura (para saber o que sumiu).
 */
export function readPeople({ files, dirs = [], control = null, prev = null, now = Date.now() }) {
  const byPath = new Map(files.map((f) => [nfc(f.path), f]));
  const nowIso = new Date(now).toISOString();
  const people = [];
  const annotations = [];
  const pathById = new Map();
  const used = new Set();
  const personDirs = new Set(dirs.map(nfc).filter((d) => !d.includes('/')));
  for (const p of byPath.keys()) if (p.includes('/')) personDirs.add(p.split('/')[0]);
  const dirPerson = new Map();
  const takeId = (want, path, prefix) => {
    if (isValidId(want) && !used.has(want)) { used.add(want); return want; }
    let id = `${prefix}-${hash(nameKey(path))}`;
    while (used.has(id)) id = `${prefix}-${hash(id)}`;
    used.add(id);
    return id;
  };
  for (const dir of [...personDirs].sort()) {
    const marker = byPath.get(`${dir}/${PERSON_MARKER}`);
    const { meta, body } = marker ? parseFrontMatter(marker.text) : { meta: {}, body: '' };
    const id = takeId(meta.id, dir, 'pe');
    const storedName = typeof meta.nome === 'string' ? meta.nome : '';
    const fits = storedName && (safeName(storedName, 'Sem nome') === dir || new RegExp(`^${safeName(storedName, 'Sem nome').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(\\d+\\)$`).test(dir));
    const raw = {
      id,
      name: fits ? storedName : dir,
      kind: meta.tipo_pessoa,
      cargo: meta.cargo || '',
      nivel: meta.nivel || '',
      papel: meta.papel || '',
      squad: meta.squad || '',
      empresa: meta.empresa || '',
      notebookIds: Array.isArray(meta.cadernos) ? meta.cadernos : [],
      archivedAt: meta.arquivada ? meta.arquivada : null,
      birthday: meta.aniversario,
      nextLevel: meta.proximo_nivel,
      growth: growthFromFile(meta.expectativas),
      agenda: parseAgenda(body, marker ? new Date(Number(marker.mtime) || now).toISOString().slice(0, 10) : ''),
      createdAt: isoOr(meta.criada, NO_DATE),
      updatedAt: isoOr(meta.atualizada, isoOr(meta.criada, NO_DATE)),
    };
    const person = sanitizePerson(raw, nowIso);
    if (!person) continue;
    const found = marker ? { ...headExtras(marker.text, PERSON_KEYS, PERSON_ENUMS), ...bodyExtras(body, PERSON_TEXT, AGENDA_SECTION) } : {};
    const other = attachExtras(person, found, meta, personFile);
    if (marker && (other || meta.verificacao !== personCheck(person))) person.updatedAt = isoAfter(person.updatedAt, marker.mtime);
    people.push(person);
    dirPerson.set(dir, person.id);
    pathById.set(person.id, dir);
  }
  const notePaths = [...byPath.keys()].filter((p) => p.includes('/') && /\.md$/i.test(p) && split(p)[1] !== PERSON_MARKER).sort();
  for (const path of notePaths) {
    const f = byPath.get(path);
    const personId = dirPerson.get(path.split('/')[0]);
    if (!personId) continue;
    const { meta, body, hasMeta } = parseFrontMatter(f.text);
    const id = takeId(meta.id, path, 'an');
    const fileDay = /^(\d{4}-\d{2}-\d{2})/.exec(split(path)[1]);
    const mtimeIso = new Date(Number(f.mtime) || now).toISOString();
    const date = isDay(meta.data) ? meta.data : fileDay && isDay(fileDay[1]) ? fileDay[1] : mtimeIso.slice(0, 10);
    const a = sanitizeAnnotation({
      id,
      personId,
      date,
      type: meta.tipo_anotacao,
      content: body ? textToHtml(body).slice(0, MAX_CONTENT) : '',
      createdAt: isoOr(meta.criada, hasMeta ? NO_DATE : mtimeIso),
      updatedAt: isoOr(meta.atualizada, hasMeta ? isoOr(meta.criada, NO_DATE) : mtimeIso),
      updatedBy: typeof meta.alterada_por === 'string' ? meta.alterada_por : '',
    }, nowIso);
    if (!a) continue;
    const written = htmlToText(a.content);
    const other = attachExtras(a, headExtras(f.text, NOTE_KEYS, NOTE_ENUMS), meta, annotationFile);
    if (hasMeta && (other || (meta.verificacao !== annotationCheck(a, body) && meta.verificacao !== annotationCheck(a, written)))) a.updatedAt = isoAfter(a.updatedAt, f.mtime);
    annotations.push(a);
    pathById.set(a.id, path);
  }
  const { ctl, unknown } = splitControl(control, ['excluidas', 'lixeira']);
  const lines = {};
  for (const [p, f] of byPath) if (!p.includes('/')) lines[p] = foreignLines(f.text, LEVELS[p] || 1);
  const deleted = Array.isArray(ctl.excluidas) ? [...ctl.excluidas] : [];
  const trash = Array.isArray(ctl.lixeira) ? ctl.lixeira : [];
  const vanished = [];
  if (prev) {
    const dead = new Set(deleted.map((t) => t && t.id));
    for (const [kind, set, list] of [['annotation', prev.annotationIds, annotations], ['person', prev.personIds, people]]) {
      if (!set || !set.size) continue;
      const present = new Set(list.map((x) => x.id));
      const gone = [...set].filter((id) => !present.has(id) && !dead.has(id));
      if (gone.length > 20 && gone.length > set.size * 0.5) continue;
      for (const id of gone) { vanished.push({ id, kind }); deleted.push({ id, kind, deletedAt: nowIso }); }
    }
  }
  // Os quatro arquivos de cadastro (na raiz de pessoas/).
  const catFiles = new Map();
  for (const [p, f] of byPath) if (CATALOG_FILE_NAMES.has(p)) catFiles.set(p, f);
  const cat = readCatalogFiles(catFiles, { prev: prev && prev.catalogs ? prev.catalogs : null, now });
  const dead = new Set(deleted.map((t) => t && t.id));
  for (const t of cat.deleted) if (!dead.has(t.id)) { deleted.push(t); vanished.push({ id: t.id, kind: t.kind }); }
  const types = readTypesFile('people', byPath.get(TYPES_FILE), { prev: prev && prev.types ? prev.types : null, now });
  for (const t of types.deleted) if (!dead.has(t.id)) { deleted.push(t); vanished.push({ id: t.id, kind: t.kind }); }
  const expect = readExpectationsFile(byPath.get(EXPECTATIONS_FILE), { cargos: cat.data.cargos, levels: cat.data.levels, prev: prev && prev.expectations ? prev.expectations : null, now });
  for (const t of expect.deleted) if (!dead.has(t.id)) { deleted.push(t); vanished.push({ id: t.id, kind: t.kind }); }
  return { data: { people, annotations, ...cat.data, annotationTypes: types.list, expectations: expect.list, deleted, trash, unknown: areaUnknown(PEOPLE_DIR, unknown, lines) }, pathById, vanished };
}

/** Ids que podem ter o arquivo apagado (excluídos, na Lixeira ou que mudaram de lugar). */
export function removablePeopleIds(snap) {
  const ids = new Set((snap.deleted || []).map((t) => t.id));
  for (const e of snap.trash || []) if (e && e.item) ids.add(e.item.id);
  for (const x of [...(snap.people || []), ...(snap.annotations || [])]) ids.add(x.id);
  return ids;
}
