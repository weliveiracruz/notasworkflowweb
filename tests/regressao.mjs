// Conferência da regressão: compara esta branch com o ponto em que ela saiu da main.
//   - teste que sumiu ou foi desligado precisa de um motivo escrito;
//   - código mudado precisa de teste novo;
//   - toda alteração de código tem um relatório em reports/alteracoes/, com a última rodada aprovada.
// Uso: node tests/regressao.mjs   (também é o último passo de tests/run-all.mjs)
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPORTS = 'reports/alteracoes';
const TEST_FILE = /^tests\/.*\.(test|spec)\.mjs$/;
/** Início de um teste: test('…'), test.skip("…"), it(`…`). describe não é teste. */
const TEST_RE = /(^|[^\w.$])(test|it)((?:\.(?:skip|fixme|only|todo|fail|slow))?)\(\s*(['"`])((?:\\.|(?!\4)[^\\])*)\4/g;
const codeOf = (title) => (/^[A-ZÀ-Ý]{2,}(?:-[A-ZÀ-Ý0-9]+)*-?\d*[a-z]?(?=[\s:/])/.exec(title) || [''])[0];

/** Testes de um arquivo: [{file, title, off, body}]. off: desligado (skip, fixme, todo ou {skip: true}). */
export function listTests(file, text) {
  const src = String(text);
  const marks = [...src.matchAll(TEST_RE)];
  return marks.map((m, i) => {
    const at = m.index + m[1].length;
    const body = src.slice(at + m[0].length - m[1].length, i + 1 < marks.length ? marks[i + 1].index : src.length).trim();
    const off = /skip|fixme|todo/.test(m[3]) || /^,\s*\{[^}]*\b(?:skip|todo)\s*:(?!\s*false)/.test(body);
    return { file, title: m[5].replace(/\\(.)/g, '$1'), off, body };
  });
}

/**
 * O que mudou nos testes. Devolve {added, gone: [{title, renamedTo?, off?}], changed}.
 * Renomeado (mesmo código ou mesmo corpo): conta como sumido e não conta como novo.
 */
export function compareTests(before, after) {
  const key = (t) => t.title;
  const left = new Map();
  for (const t of after.filter((x) => !x.off)) left.set(key(t), [...(left.get(key(t)) || []), t]);
  const gone = [];
  const changed = [];
  for (const t of before.filter((x) => !x.off)) {
    const same = left.get(key(t)) || [];
    const hit = same.findIndex((x) => x.file === t.file) !== -1 ? same.findIndex((x) => x.file === t.file) : 0;
    if (!same.length) { gone.push({ title: t.title, file: t.file, body: t.body, off: after.some((x) => x.off && x.title === t.title) }); continue; }
    const [now] = same.splice(hit, 1);
    if (now.body !== t.body) changed.push(t.title);
  }
  const added = [...left.values()].flat();
  for (const g of gone) {
    if (g.off) continue;
    const code = codeOf(g.title);
    const i = added.findIndex((x) => (code && codeOf(x.title) === code) || (x.file === g.file && x.body === g.body));
    if (i !== -1) { g.renamedTo = added[i].title; added.splice(i, 1); }
  }
  return { added: added.map((t) => t.title), gone: gone.map(({ body, ...g }) => g), changed };
}

/** Só texto e documentação não pedem teste novo; o resto do que vira a ferramenta, sim. */
export const isCode = (f) => (/^(src|static)\//.test(f) || f === 'build.mjs' || /^tests\/(run-all|regressao|relatorio)\.mjs$/.test(f)) && !/\.(md|txt)$/.test(f) && f !== 'static/manual.html';

/** Rodadas aprovadas: completas e sem falha. Interrompida não conta. */
export const approved = (round) => Boolean(round && round.completa && round.ok);

/** Junta tudo. report: o relatório da alteração (objeto) ou null. Devolve {falhas, avisos}.
 *  main: na própria main quem vale é a bateria que está rodando, e não a última rodada anotada. */
export function check({ files, tests, report, main = false }) {
  const falhas = [];
  const avisos = [];
  const reasons = (report && report.retirados) || {};
  for (const g of tests.gone) {
    if (reasons[g.title]) continue;
    const how = g.off ? 'foi desligado' : g.renamedTo ? `sumiu; parece ter virado “${g.renamedTo}”` : 'não existe mais';
    falhas.push(`O teste “${g.title}” ${how}. Volte o teste ou escreva o motivo em "retirados", no relatório.`);
  }
  if (files.some(isCode)) {
    if (!tests.added.length) falhas.push('O código mudou e nenhum teste novo entrou.');
    if (!report) falhas.push(`Falta o relatório da alteração em ${REPORTS}/.`);
    else {
      const last = (report.rodadas || []).at(-1);
      if (main) { /* a bateria desta execução decide */ } else if (!last) falhas.push('O relatório não tem nenhuma rodada de testes.');
      else if (!approved(last)) falhas.push(last.completa ? 'A última rodada do relatório tem falhas.' : 'A última rodada do relatório foi interrompida.');
    }
  }
  if (report) {
    const why = report.causas || {};
    for (const t of new Set((report.rodadas || []).flatMap((r) => (r.falhas || []).map((f) => f.teste)))) if (!why[t]) avisos.push(`Falta escrever a causa da falha de “${t}”.`);
    for (const t of tests.changed) if (!(report.alterados || {})[t]) avisos.push(`O teste “${t}” mudou e falta escrever por quê.`);
  }
  return { falhas, avisos };
}

// ---- git -----------------------------------------------------------------------------------------

const git = (...args) => { const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }); return r.status === 0 ? r.stdout : null; };
const lines = (s) => (s || '').split('\n').filter(Boolean);

/** O ponto em que a branch saiu da main; na própria main, o commit anterior. null: sem histórico. */
export function basePoint() {
  const head = (git('rev-parse', 'HEAD') || '').trim();
  for (const ref of ['origin/main', 'main']) {
    const base = (git('merge-base', 'HEAD', ref) || '').trim();
    if (base && base !== head) return base;
  }
  const dirty = lines(git('status', '--porcelain')).length > 0;
  const prev = (git('rev-parse', '--verify', '--quiet', 'HEAD^1') || '').trim();
  return dirty && !process.env.CI ? head || null : prev || null;
}
/** Arquivos diferentes da base, inclusive os ainda não gravados no git. */
export const changedFiles = (base) => [...new Set([...lines(git('-c', 'core.quotepath=off', 'diff', '--name-only', '--no-renames', base)), ...lines(git('-c', 'core.quotepath=off', 'ls-files', '--others', '--exclude-standard'))])].sort();

function testsAt(base) {
  const names = lines(git('-c', 'core.quotepath=off', 'ls-tree', '-r', '--name-only', base, 'tests/')).filter((f) => TEST_FILE.test(f));
  return names.flatMap((f) => listTests(f, git('show', `${base}:${f}`)));
}
function testsNow(dir = 'tests') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name.startsWith('.') || e.name === 'fixtures' ? [] : testsNow(p);
    return TEST_FILE.test(p) ? listTests(p, readFileSync(p, 'utf8')) : [];
  });
}
/** O relatório desta alteração: o .json de reports/alteracoes que entrou ou mudou nela. */
export function reportFile(files) {
  return files.filter((f) => f.startsWith(`${REPORTS}/`) && f.endsWith('.json') && existsSync(f)).at(-1) || null;
}
/** Tudo o que a conferência precisa, a partir do git. null: não há com o que comparar. */
export function gather() {
  const base = basePoint();
  if (!base) return null;
  const files = changedFiles(base);
  const file = reportFile(files);
  return { base, files, tests: compareTests(testsAt(base), testsNow()), file, report: file ? JSON.parse(readFileSync(file, 'utf8')) : null };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const g = gather();
  if (!g) {
    console.log('FALHA: sem o histórico do git não dá para comparar com a main (no GitHub, use fetch-depth: 0).');
    process.exit(process.env.CI ? 1 : 0);
  }
  const branch = process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || (git('rev-parse', '--abbrev-ref', 'HEAD') || '').trim();
  const { falhas, avisos } = check({ ...g, main: branch === 'main' });
  console.log(`Comparado com ${g.base.slice(0, 7)}: ${g.tests.added.length} testes novos, ${g.tests.gone.length} retirados, ${g.tests.changed.length} alterados.`);
  for (const a of avisos) console.log(`AVISO: ${a}`);
  for (const f of falhas) console.log(`FALHA: ${f}`);
  process.exit(falhas.length ? 1 : 0);
}
