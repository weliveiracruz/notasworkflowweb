// Relatório de testes de uma alteração. As rodadas são anotadas por tests/run-all.mjs, em
// reports/alteracoes/<data>-<branch>.json; a causa e a correção de cada falha são escritas à mão
// no mesmo arquivo, e este módulo monta o .md para ler (e para resumir na nota).
//
// {titulo, branch, rodadas: [{inicio, fim, versao, onde, completa, ok, passaram, falharam, duracaoS,
//   falhas: [{teste, erro}], instaveis: [teste]}],
//  causas: {teste: {causa, de: 'programa' | 'teste' | 'máquina', correcao}},
//  retirados: {teste: motivo}, alterados: {teste: motivo}, naoTestado: [texto]}
//
// Uso: node tests/relatorio.mjs                    (refaz o .md da alteração atual)
//      node tests/relatorio.mjs --rodada '<json>'  (anota uma rodada do GitHub, da linha RODADA do log)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { REPORTS, approved, gather } from './regressao.mjs';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const when = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const minutes = (s) => (s < 90 ? `${s} segundos` : `${Math.round(s / 60)} minutos`);
const item = (text) => `- ${text}`;
const FROM = { programa: 'erro do programa', teste: 'erro do próprio teste', 'máquina': 'máquina lenta, sem erro' };

/** O relatório em Markdown: títulos na ordem e listas curtas, sem tabela. */
export function reportMd(r, tests = { added: [], gone: [], changed: [] }) {
  const rounds = r.rodadas || [];
  const last = rounds.at(-1);
  const out = [`# Relatório de testes: ${r.titulo || r.branch}`, '', '## Resultado final', ''];
  if (!last) out.push('Nenhuma rodada de testes ainda.');
  else {
    out.push(item(approved(last) ? `**Passou:** ${plural(last.passaram, 'teste', 'testes')}, nenhuma falha.` : last.completa ? `**Não passou:** ${plural(last.falharam, 'teste falhou', 'testes falharam')}, ${last.passaram} passaram.` : '**Não vale:** a última rodada foi interrompida.'));
    out.push(item(`Rodada ${rounds.length}, em ${when(last.inicio)}${last.duracaoS ? `, ${minutes(last.duracaoS)}` : ''}${last.onde ? `, ${last.onde}` : ''}.`));
    if (last.versao) out.push(item(`Versão do código: ${last.versao}.`));
  }
  out.push('', `## Testes novos (${tests.added.length})`, '', ...(tests.added.length ? tests.added.map(item) : ['Nenhum.']));
  out.push('', '## Rodadas', '', ...rounds.map((x, i) => `${i + 1}. ${when(x.inicio)}: ${!x.completa ? 'interrompida, não conta' : x.falharam ? `${x.passaram} passaram, ${x.falharam} ${x.falharam === 1 ? 'falhou' : 'falharam'}` : `${x.passaram} passaram`}${(x.instaveis || []).length ? `, ${plural(x.instaveis.length, 'instável', 'instáveis')}` : ''}${x.onde ? ` (${x.onde})` : ''}.`));

  const story = new Map();
  rounds.forEach((x, i) => { for (const f of x.falhas || []) story.set(f.teste, [...(story.get(f.teste) || []), i]); });
  out.push('', `## Falhas e correções (${story.size})`, '');
  if (!story.size) out.push('Nenhuma falha.');
  for (const [name, at] of story) {
    const c = (r.causas || {})[name];
    const next = rounds.findIndex((x, i) => i > at.at(-1) && x.completa && !(x.falhas || []).some((f) => f.teste === name));
    out.push(item(`**${name}**`),
      `  - Falhou ${at.length === 1 ? 'na rodada' : 'nas rodadas'} ${at.map((i) => i + 1).join(', ')}.`,
      `  - Causa: ${c && c.causa ? `${FROM[c.de] || c.de || 'sem classificação'}. ${c.causa}` : 'ainda não escrita.'}`,
      `  - Correção: ${c && c.correcao ? c.correcao : 'ainda não escrita.'}`,
      `  - ${next === -1 ? 'Ainda não passou.' : `Passou na rodada ${next + 1}.`}`);
  }
  const shaky = [...new Set(rounds.flatMap((x) => x.instaveis || []))];
  if (shaky.length) out.push('', '## Testes instáveis', '', 'Falharam e passaram na segunda tentativa. Não contam como aprovados de primeira.', '', ...shaky.map(item));
  const why = (map, t) => (map || {})[t] || 'motivo ainda não escrito';
  out.push('', '## Testes alterados ou retirados', '');
  const odd = [...tests.gone.map((g) => `${g.off ? 'Desligado' : g.renamedTo ? 'Renomeado' : 'Retirado'}: ${g.title}. Motivo: ${why(r.retirados, g.title)}`), ...tests.changed.map((t) => `Alterado: ${t}. Motivo: ${why(r.alterados, t)}`)];
  out.push(...(odd.length ? odd.map((t) => item(/[.!?]$/.test(t) ? t : `${t}.`)) : ['Nenhum.']));
  out.push('', '## O que não foi testado', '', ...((r.naoTestado || []).length ? r.naoTestado.map(item) : ['Nada anotado.']), '');
  return out.join('\n');
}

/** O relatório com mais uma rodada, na ordem do início; a mesma rodada não entra duas vezes. */
export function withRound(r, round) {
  const others = (r.rodadas || []).filter((x) => x.inicio !== round.inicio);
  return { ...r, rodadas: [...others, round].sort((a, b) => (a.inicio < b.inicio ? -1 : 1)) };
}

/** Resultado de uma suíte do Playwright: {falhas: [{teste, erro}], instaveis: [teste]}. */
export function playwrightResults(json) {
  const falhas = [];
  const instaveis = [];
  const clean = (t) => String(t || '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2).join(' ');
  const walk = (s) => {
    for (const spec of s.specs || []) for (const t of spec.tests || []) {
      if (t.status === 'flaky') instaveis.push(spec.title);
      else if (t.status === 'unexpected') falhas.push({ teste: spec.title, erro: clean(((t.results || []).find((x) => x.error) || { error: {} }).error.message) });
    }
    for (const x of s.suites || []) walk(x);
  };
  for (const s of json.suites || []) walk(s);
  return { falhas, instaveis };
}
/** Falhas da suíte de unidade, pela saída TAP do node --test. */
export const unitFailures = (out) => [...String(out).matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => ({ teste: m[1].replace(/\\#/g, '#'), erro: (/error: (?:\|-\n\s*)?'?(.*?)'?$/m.exec(String(out).slice(m.index)) || ['', ''])[1] }));

// ---- a alteração atual -------------------------------------------------------------------------------

const git = (...a) => { const r = spawnSync('git', a, { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : ''; };
const branchName = () => process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || git('rev-parse', '--abbrev-ref', 'HEAD');
const save = (file, r, tests) => { writeFileSync(file, `${JSON.stringify(r, null, 2)}\n`); writeFileSync(file.replace(/\.json$/, '.md'), reportMd(r, tests)); };

/**
 * Anota uma rodada: chamada no começo (ainda incompleta) e no fim. Na main, ou sem git, não anota.
 * Devolve finish(resultado), que também refaz o .md.
 */
export function startRound(onde) {
  const g = gather();
  const branch = branchName();
  if (!g || branch === 'main' || branch === 'HEAD') return () => {};
  mkdirSync(REPORTS, { recursive: true });
  const file = g.file || `${REPORTS}/${new Date().toISOString().slice(0, 10)}-${branch.replace(/[^\w.-]+/g, '-')}.json`;
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { titulo: branch, branch, rodadas: [], causas: {}, retirados: {}, alterados: {}, naoTestado: [] });
  const r = read();
  const inicio = new Date().toISOString();
  const dirty = git('status', '--porcelain', '--', 'src', 'tests', 'static', 'build.mjs') !== '';
  r.rodadas.push({ inicio, versao: `${git('rev-parse', '--short', 'HEAD')}${dirty ? ' com mudanças ainda não gravadas' : ''}`, onde, completa: false, ok: false });
  save(file, r, g.tests);
  return (result) => {
    const now = read(); // a causa pode ter sido escrita durante a rodada
    const i = now.rodadas.findIndex((x) => x.inicio === inicio);
    if (i === -1) return;
    now.rodadas[i] = { ...now.rodadas[i], fim: new Date().toISOString(), completa: true, ...result };
    if (process.env.CI) console.log(`RODADA ${JSON.stringify(now.rodadas[i])}`);
    save(file, now, (gather() || g).tests);
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const g = gather();
  if (!g || !g.file) { console.log('Nenhum relatório nesta alteração.'); process.exit(1); }
  const at = process.argv.indexOf('--rodada');
  save(g.file, at === -1 ? g.report : withRound(g.report, JSON.parse(process.argv[at + 1])), g.tests);
  console.log(g.file.replace(/\.json$/, '.md'));
}
