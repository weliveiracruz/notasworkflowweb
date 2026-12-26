// Conferência da regressão e relatório de testes (REG-xx).
import test from 'node:test';
import assert from 'node:assert/strict';
import { listTests, compareTests, check, approved, isCode } from '../regressao.mjs';
import { withRound, reportMd, playwrightResults, unitFailures } from '../relatorio.mjs';

const F = 'tests/unit/x.test.mjs';
const one = (title, body = "{ ok(1); }", how = '') => `test${how}('${title}', () => ${body});\n`;
const T = (...src) => listTests(F, src.join(''));
const cmp = (a, b) => compareTests(T(...a), T(...b));
const ok = { completa: true, ok: true, passaram: 3, falharam: 0, inicio: '2026-12-26T12:00:00.000Z' };
const report = (more = {}) => ({ titulo: 'Teste', rodadas: [ok], causas: {}, retirados: {}, alterados: {}, ...more });
const run = (tests, files = ['src/core/a.js'], r = report()) => check({ files, tests, report: r });

test('REG-01 teste retirado: a conferência falha e mostra o nome', () => {
  const t = cmp([one('A-1 um'), one('A-2 dois')], [one('A-1 um'), one('B-9 outro', '{ z(); }')]);
  assert.deepEqual(t.gone.map((g) => g.title), ['A-2 dois']);
  assert.match(run(t).falhas.join('\n'), /“A-2 dois” não existe mais/);
});

test('REG-02 desligado com skip, fixme, todo ou {skip: true} conta como retirado', () => {
  for (const now of [one('A-1 um', undefined, '.skip'), one('A-1 um', undefined, '.fixme'), "test('A-1 um', { skip: true }, () => { ok(1); });\n", "test('A-1 um', { skip: 'motivo' }, () => {});\n", one('A-1 um', undefined, '.todo')]) {
    const t = cmp([one('A-1 um')], [now, one('B-1 novo', '{ b(); }')]);
    assert.equal(t.gone.length, 1, now);
    assert.match(run(t).falhas.join(), /foi desligado/);
  }
  assert.equal(cmp([one('A-1 um')], ["test('A-1 um', { skip: false }, () => { ok(1); });\n"]).gone.length, 0);
});

test('REG-03 retirado com motivo escrito: passa e aparece no relatório', () => {
  const t = cmp([one('A-1 um')], [one('B-1 novo', '{ b(); }')]);
  const r = report({ retirados: { 'A-1 um': 'O campo saiu, a pedido' } });
  assert.deepEqual(run(t, undefined, r).falhas, []);
  assert.match(reportMd(r, t), /- Retirado: A-1 um\. Motivo: O campo saiu, a pedido\./);
});

test('REG-04 só renomeado: pede o motivo e não conta como teste novo', () => {
  const byCode = cmp([one('FUN-A-01 antes')], [one('FUN-A-01 depois', '{ outra(); }')]);
  assert.deepEqual([byCode.added, byCode.gone[0].renamedTo], [[], 'FUN-A-01 depois']);
  const byBody = cmp([one('nome velho')], [one('nome novo')]);
  assert.deepEqual([byBody.added, byBody.gone[0].renamedTo], [[], 'nome novo']);
  const f = run(byCode).falhas.join('\n');
  assert.match(f, /parece ter virado “FUN-A-01 depois”/);
  assert.match(f, /nenhum teste novo entrou/);
});

test('REG-05 código mudado sem teste novo: falha', () => {
  const t = cmp([one('A-1 um')], [one('A-1 um')]);
  for (const f of ['src/core/a.js', 'src/css/app.css', 'build.mjs', 'static/servidor.mjs', 'tests/run-all.mjs']) assert.match(run(t, [f]).falhas.join(), /nenhum teste novo/, f);
});

test('REG-06 código mudado com teste novo e relatório aprovado: passa', () => {
  assert.deepEqual(run(cmp([one('A-1 um')], [one('A-1 um'), one('A-2 dois', '{ d(); }')])), { falhas: [], avisos: [] });
});

test('REG-07 só documentação mudada: passa, sem relatório nem teste', () => {
  const t = cmp([one('A-1 um')], [one('A-1 um')]);
  assert.deepEqual(check({ files: ['docs/SDD.md', 'CHANGELOG.md', 'static/manual.html', 'static/LEIA-ME.txt', 'reports/x.md'], tests: t, report: null }).falhas, []);
  assert.equal(isCode('src/index.html'), true);
});

const E = (teste) => ({ teste, erro: 'x' });
const bad = (at, ...names) => ({ completa: true, ok: false, passaram: 2, falharam: names.length, inicio: at, falhas: names.map(E) });

test('REG-08 uma rodada com falha e outra sem: as duas no relatório, na ordem, com causa e correção', () => {
  const r = report({ rodadas: [bad('2026-12-26T11:00:00.000Z', 'DES-29'), ok], causas: { 'DES-29': { causa: 'O modelo perdia campos.', de: 'programa', correcao: 'Parte do antigo.' } } });
  const md = reportMd(r);
  assert.match(md, /1\. .*2 passaram, 1 falhou\.\n2\. .*3 passaram\./);
  assert.match(md, /- \*\*DES-29\*\*\n {2}- Falhou na rodada 1\.\n {2}- Causa: erro do programa\. O modelo perdia campos\.\n {2}- Correção: Parte do antigo\.\n {2}- Passou na rodada 2\./);
  assert.match(md, /\*\*Passou:\*\* 3 testes/);
});

test('REG-09 o mesmo teste falhando duas vezes: as duas rodadas aparecem', () => {
  const md = reportMd(report({ rodadas: [bad('2026-12-26T10:00:00.000Z', 'A'), bad('2026-12-26T11:00:00.000Z', 'A', 'B')] }));
  assert.match(md, /\*\*A\*\*\n {2}- Falhou nas rodadas 1, 2\./);
  assert.match(md, /Falhas e correções \(2\)/);
  assert.match(md, /Ainda não passou\./);
  assert.match(md, /\*\*Não passou:\*\* 2 testes falharam/);
});

test('REG-10 passou só na segunda tentativa: aparece como instável', () => {
  const spec = (title, status, error) => ({ title, tests: [{ status, results: error ? [{ error: { message: `\u001b[31m${error}\u001b[0m\n\n  linha 2` } }] : [{}] }] });
  const got = playwrightResults({ suites: [{ specs: [spec('bom', 'expected')], suites: [{ specs: [spec('tremido', 'flaky', 'x'), spec('ruim', 'unexpected', 'Error: quebrou')] }] }] });
  assert.deepEqual(got, { falhas: [{ teste: 'ruim', erro: 'Error: quebrou linha 2' }], instaveis: ['tremido'] });
  assert.match(reportMd(report({ rodadas: [{ ...ok, instaveis: ['tremido'] }] })), /## Testes instáveis[\s\S]*- tremido/);
  assert.deepEqual(unitFailures("ok 1 - a\nnot ok 2 - B \\#\\# c\n  ---\n  error: 'deu ruim'\n  ...\n"), [{ teste: 'B ## c', erro: 'deu ruim' }]);
});

test('REG-11 bateria interrompida no meio não conta como aprovada', () => {
  const cut = { inicio: ok.inicio, completa: false, ok: false };
  assert.equal(approved(cut), false);
  const t = cmp([], [one('A-1 um')]);
  assert.match(run(t, undefined, report({ rodadas: [ok, cut] })).falhas.join(), /interrompida/);
  assert.match(run(t, undefined, report({ rodadas: [ok, bad(ok.inicio, 'A')] })).falhas.join(), /tem falhas/);
  assert.match(run(t, undefined, report({ rodadas: [] })).falhas.join(), /nenhuma rodada/);
  assert.match(run(t, undefined, null).falhas.join(), /Falta o relatório/);
  assert.match(reportMd(report({ rodadas: [cut] })), /\*\*Não vale:\*\*/);
});

test('REG-12 falha sem causa escrita e teste alterado sem motivo: avisa, sem reprovar', () => {
  const t = cmp([one('A-1 um')], [one('A-1 um', '{ ok(2); }'), one('A-2 dois', '{ d(); }')]);
  assert.deepEqual(t.changed, ['A-1 um']);
  const r = report({ rodadas: [bad(ok.inicio, 'A-1 um'), ok] });
  const c = run(t, undefined, r);
  assert.deepEqual(c.falhas, []);
  assert.deepEqual(c.avisos, ['Falta escrever a causa da falha de “A-1 um”.', 'O teste “A-1 um” mudou e falta escrever por quê.']);
  assert.match(reportMd(r, t), /ainda não escrita/);
});

test('REG-13 testes iguais em arquivos diferentes, crase, aspas e comentários com a palavra test', () => {
  const src = "// test('comentado' não\nconst x = regex.test('abc');\ntest(`com crase ${1}`, () => {});\ntest(\"com 'aspas'\", () => {});\ntest('igual', () => {});\n";
  assert.deepEqual(listTests(F, src).map((t) => t.title).filter((t) => !t.startsWith('comentado')), ['com crase ${1}', "com 'aspas'", 'igual']);
  const a = [...listTests('tests/a.test.mjs', one('igual')), ...listTests('tests/b.test.mjs', one('igual'))];
  assert.deepEqual(compareTests(a, a.slice(1)).gone.map((g) => g.title), ['igual'], 'um dos dois sumiu');
  assert.deepEqual(compareTests(a, a), { added: [], gone: [], changed: [] });
});

test('REG-14 relatório bom de ler: títulos na ordem, sem pular nível, listas curtas e sem tabela', () => {
  const md = reportMd(report({ naoTestado: ['NVDA no Edge'] }), { added: ['A-1 um'], gone: [], changed: [] });
  const levels = [...md.matchAll(/^(#+) /gm)].map((m) => m[1].length);
  assert.equal(levels[0], 1);
  assert.ok(levels.slice(1).every((l) => l === 2));
  assert.deepEqual([...md.matchAll(/^## (.*)$/gm)].map((m) => m[1]), ['Resultado final', 'Testes novos (1)', 'Rodadas', 'Falhas e correções (0)', 'Testes alterados ou retirados', 'O que não foi testado']);
  assert.doesNotMatch(md, /^\|/m);
  assert.match(md, /- NVDA no Edge/);
});

test('REG-15 rodada do GitHub entra na ordem do início e não se repete', () => {
  const at = (h) => ({ ...ok, inicio: `2026-12-26T${h}:00:00.000Z` });
  const r = report({ rodadas: [at('10'), at('12')] });
  const next = withRound(withRound(r, at('11')), at('11'));
  assert.deepEqual(next.rodadas.map((x) => x.inicio.slice(11, 13)), ['10', '11', '12']);
  assert.equal(r.rodadas.length, 2, 'o original não muda');
});
