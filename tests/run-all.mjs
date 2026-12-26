// Notas Workflow Web - roda TODAS as suítes e grava o histórico (como o run_all.py do
// NotasWorkflowNVDA). Sai com erro se qualquer teste falhar: nenhuma versão passa assim.
// Uso: node tests/run-all.mjs [--rapido] [--nota "o que mudou"]
//   --rapido  pula o desempenho (para o gancho de pre-commit)
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { startRound, playwrightResults, unitFailures } from './relatorio.mjs';

const args = process.argv.slice(2);
const quick = args.includes('--rapido');
const noteIdx = args.indexOf('--nota');
const note = noteIdx !== -1 ? args[noteIdx + 1] : '';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const started = new Date();
const suites = [];
const falhas = []; // cada teste que falhou, para o relatório da alteração
const instaveis = [];
// A rodada já nasce anotada como incompleta: se for interrompida no meio, não vale.
const finishRound = quick ? () => {} : startRound(process.env.CI ? 'GitHub' : 'computador de desenvolvimento');

function run(name, cmd, cmdArgs, parse) {
  const t = Date.now();
  process.stdout.write(`\n== ${name} ==\n`);
  const r = spawnSync(cmd, cmdArgs, { encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' }, maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  const info = parse ? parse(out, r) : {};
  const ok = r.status === 0 && !info.failed;
  suites.push({ suite: name, ok, seconds: Math.round((Date.now() - t) / 100) / 10, ...info });
  process.stdout.write(`${ok ? 'OK' : 'FALHOU'} ${JSON.stringify(info)}\n`);
  if (!ok) process.stdout.write(out.split('\n').filter((l) => /✘|Error|not ok|fail|FALH/i.test(l)).slice(0, 40).join('\n') + '\n');
  if (!ok && info.details) process.stdout.write(`${info.details}\n`);
  return ok;
}

const nodeTest = (out) => {
  const pass = Number((/# pass (\d+)/.exec(out) || [])[1] || 0);
  const failed = Number((/# fail (\d+)/.exec(out) || [])[1] || 0);
  if (failed) falhas.push(...unitFailures(out));
  const cov = /all files\s*\|\s*([\d.]+)/.exec(out);
  const coreLines = out.split('\n').filter((l) => /src\/core\/\S+\.js|^\s*\S+\.js\s*\|/.test(l));
  return { passed: pass, failed, coverage: cov ? Number(cov[1]) : null, coreLines: coreLines.length };
};

const pw = (file) => () => {
  if (!existsSync(file)) return { failed: 1, note: 'sem relatório' };
  const j = JSON.parse(readFileSync(file, 'utf8'));
  const each = playwrightResults(j);
  falhas.push(...each.falhas);
  instaveis.push(...each.instaveis);
  if (!process.env.CI) falhas.push(...each.instaveis.map((teste) => ({ teste, erro: 'passou só na segunda tentativa' })));
  // No GitHub Actions, um teste que falha e passa na segunda tentativa (instabilidade da máquina,
  // como o Firefox demorar mais de 90 s para abrir a página) conta como aprovado e fica registrado.
  // Aqui no computador não há nova tentativa: qualquer falha reprova.
  const flaky = j.stats.flaky || 0;
  // Detalhe de cada falha (o GitHub mostra só o resumo no log): navegador, teste, mensagem e linha.
  const details = [];
  const strip = (t) => String(t || '').replace(/\x1b\[[0-9;]*m/g, '');
  const walk = (suite) => {
    for (const spec of suite.specs || []) for (const t of spec.tests || []) for (const r of t.results || []) {
      if (r.status === 'passed' || r.status === 'skipped' || !r.error) continue;
      details.push(`--- [${t.projectName}] ${spec.title} (tentativa ${r.retry + 1})\n${strip(r.error.message).split('\n').slice(0, 14).join('\n')}\n${strip(r.error.snippet).split('\n').filter((l) => l.startsWith('>')).join('\n')}`);
    }
    for (const s of suite.suites || []) walk(s);
  };
  for (const s of j.suites || []) walk(s);
  Object.defineProperty(j, 'details', { value: details.slice(0, 12).join('\n'), enumerable: false });
  if (process.env.CI && flaky) process.stdout.write(`Instável:\n${j.details}\n`);
  if (process.env.CI && flaky) return { passed: j.stats.expected + flaky, failed: j.stats.unexpected, skipped: j.stats.skipped, note: `${flaky} ${flaky === 1 ? 'teste passou' : 'testes passaram'} só na segunda tentativa` };
  const out = { passed: j.stats.expected, failed: j.stats.unexpected + flaky, skipped: j.stats.skipped };
  if (out.failed) Object.defineProperty(out, 'details', { value: j.details, enumerable: false });
  return out;
};

mkdirSync('reports', { recursive: true });
let all = true;
all = run('Build', process.execPath, ['build.mjs']) && all;
all = run('Unidade (UNI)', process.execPath, ['--test', '--experimental-test-coverage', '--test-coverage-include=src/core/**', ...readdirSync('tests/unit').filter((f) => f.endsWith('.test.mjs')).map((f) => `tests/unit/${f}`)], nodeTest) && all;
const unit = suites[suites.length - 1];
if (unit.coverage !== null && unit.coverage < 90) { unit.ok = false; unit.failed = (unit.failed || 0) + 1; unit.note = `cobertura ${unit.coverage}% < 90%`; all = false; }
for (const [name, dir] of [['Funcional (FUN)', 'tests/e2e'], ['Acessibilidade (ACE)', 'tests/a11y'], ['Segurança (SEG)', 'tests/security'], ...(quick ? [] : [['Desempenho (PERF)', 'tests/perf']])]) {
  const file = `reports/pw-${dir.split('/')[1]}.json`;
  rmSync(file, { force: true }); // o resultado de uma rodada antiga nunca conta nesta
  all = run(name, 'npx', ['playwright', 'test', dir], () => {
    return pw(file)();
  }) && all;
}
// O relatório JSON do Playwright vai para PLAYWRIGHT_JSON_OUTPUT_NAME; acima, lido por suíte.
all = run('Dependências (npm audit)', 'npm', ['audit', '--audit-level=high'], (out, r) => ({ failed: r.status === 0 ? 0 : 1, resumo: (/found (\d+) vulnerabilit\w*/.exec(out) || [])[0] || 'sem vulnerabilidades' })) && all;

const passaram = suites.reduce((n, s) => n + (s.passed || 0), 0);
const falharam = suites.reduce((n, s) => n + (s.failed || (s.ok ? 0 : 1)), 0);
const roundOf = (ok, extra = []) => ({ ok, passaram, falharam: ok ? 0 : falharam + extra.length, duracaoS: Math.round((Date.now() - started.getTime()) / 1000), falhas: [...falhas, ...extra], instaveis });
finishRound(roundOf(all));
// Por último: confere se nenhum teste sumiu, se há teste novo e se o relatório está em ordem.
if (!quick) {
  const said = [];
  const ok = run('Conferência da regressão (REG)', process.execPath, ['tests/regressao.mjs'], (out) => { said.push(...out.split('\n').filter((l) => /^(AVISO|FALHA|Comparado)/.test(l))); return {}; });
  if (ok) process.stdout.write(`${said.join('\n')}\n`); // com falha, run() já mostrou
  if (!ok && all) finishRound(roundOf(false, said.filter((l) => l.startsWith('FALHA')).map((l) => ({ teste: 'Conferência da regressão', erro: l }))));
  all = ok && all;
}

const record = {
  versao: pkg.version,
  inicio: started.toISOString(),
  duracaoS: Math.round((Date.now() - started.getTime()) / 1000),
  nota: note,
  rapido: quick,
  ok: all,
  suites,
  desempenho: existsSync('reports/desempenho.json') && !quick ? JSON.parse(readFileSync('reports/desempenho.json', 'utf8')) : undefined,
};
const histFile = 'reports/execucoes.json';
const hist = existsSync(histFile) ? JSON.parse(readFileSync(histFile, 'utf8')) : [];
hist.push(record);
writeFileSync(histFile, JSON.stringify(hist, null, 2));

const rows = suites.map((s) => `| ${s.suite} | ${s.ok ? 'OK' : '**FALHOU**'} | ${s.passed ?? '—'} | ${s.failed ?? 0} | ${s.seconds} s |${s.coverage != null ? ` cobertura ${s.coverage}%` : ''}${s.resumo ? ` ${s.resumo}` : ''}`);
writeFileSync('reports/ULTIMA-EXECUCAO.md', `# Última execução dos testes

Versão ${pkg.version} · ${started.toLocaleString('pt-BR')} · ${record.duracaoS} s · ${all ? '**todas as suítes passaram**' : '**HÁ FALHAS: a versão não pode ser liberada**'}${note ? `\n\nO que mudou: ${note}` : ''}

| Suíte | Resultado | Passaram | Falharam | Tempo | Observação
| --- | --- | --- | --- | --- | --- |
${rows.join('\n')}
`);
process.stdout.write(`\n${all ? 'TODAS AS SUÍTES PASSARAM' : 'HÁ FALHAS'} — reports/ULTIMA-EXECUCAO.md\n`);
process.exit(all ? 0 : 1);
