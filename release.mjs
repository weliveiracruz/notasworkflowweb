// Notas Workflow Web - gera o pacote da versão. Roda TODAS as suítes antes e se recusa a
// gerar o pacote se algum teste falhar (como o build.py --release do NotasWorkflowNVDA).
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { makeZip } from './src/core/zip.js';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const r = spawnSync(process.execPath, ['tests/run-all.mjs', '--nota', `release ${pkg.version}`], { stdio: 'inherit' });
if (r.status !== 0) {
  process.stderr.write('\nHá testes falhando: o pacote NÃO foi gerado. Registre em reports/PROBLEMAS-<versão>.md, corrija e rode de novo.\n');
  process.exit(1);
}
const hist = JSON.parse(readFileSync('reports/execucoes.json', 'utf8'));
const last = hist[hist.length - 1];
const perf = last.desempenho || {};
const perfRows = Object.entries(perf).filter(([k]) => /^\d+$/.test(k)).map(([n, v]) => `| ${Number(n).toLocaleString('pt-BR')} notas | ${Math.round(v.abrirMs)} ms | ${Math.round(v.indiceMs)} ms | ${v.buscaP95Ms.toFixed(1)} ms | ${v.buscaDigitandoP95Ms.toFixed(1)} ms | ${v.maiorTarefaMs} ms | ${Math.round(v.gravarTotalMs)} ms | ${v.statusP95Ms.toFixed(1)} ms | ${Math.round(v.mesclarMs)} ms | ${Math.round(v.memoriaMB)} MB |`);
writeFileSync(`reports/RELATORIO-TESTES-${pkg.version}.md`, `# Relatório de testes — Notas Workflow Web ${pkg.version}

Execução de ${new Date(last.inicio).toLocaleString('pt-BR')}, ${last.duracaoS} s. Resultado: **${last.ok ? 'todas as suítes passaram' : 'falhas'}**.

| Suíte | Resultado | Passaram | Falharam |
| --- | --- | --- | --- |
${last.suites.map((s) => `| ${s.suite} | ${s.ok ? 'OK' : 'FALHOU'} | ${s.passed ?? '—'} | ${s.failed ?? 0} |`).join('\n')}

## Desempenho (mediana de ${(perf['10000'] || {}).execucoes || 3} execuções)

| Massa | Abrir | Índice | Busca p95 | Busca digitando p95 | Maior tarefa digitando | Gravar | Mudar status p95 | Mesclar | Memória |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${perfRows.join('\n')}
`);
const files = [];
for (const f of readdirSync('dist')) files.push({ name: `NotasWorkflowWeb/${f}`, data: new Uint8Array(readFileSync(path.join('dist', f))) });
writeFileSync(`NotasWorkflowWeb-${pkg.version}.zip`, makeZip(files));
process.stdout.write(`\nPacote NotasWorkflowWeb-${pkg.version}.zip gerado. Relatório: reports/RELATORIO-TESTES-${pkg.version}.md\n`);
