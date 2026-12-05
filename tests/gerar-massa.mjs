// Gera uma massa de notas para os testes de desempenho (mesma escala do NotasWorkflowNVDA:
// 100 mil notas em 80 cadernos e 12 pastas). Uso: node tests/gerar-massa.mjs 100000 [arquivo]
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const WORDS = ('relatório reunião cliente projeto entrega orçamento revisão pesquisa indicador experiência '
  + 'canal digital aplicativo atendimento ação plano meta prazo time squad backlog sprint qualidade teste '
  + 'acessibilidade leitor tela navegação teclado busca nota caderno pasta status bloqueio aprovação '
  + 'documento apresentação contrato fornecedor métrica jornada satisfação pagamento cartão conta').split(' ');

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export function generate(n, seed = 42, now = Date.now()) {
  const r = rng(seed);
  const pick = () => WORDS[Math.floor(r() * WORDS.length)];
  const sentence = (k) => Array.from({ length: k }, pick).join(' ');
  const iso = (t) => new Date(t).toISOString();
  const folders = Array.from({ length: 12 }, (_, i) => ({ id: `f${i}`, name: `Pasta ${i + 1} ${pick()}`, color: '#FF9500', createdAt: iso(now - 9e9), updatedAt: iso(now - 9e9) }));
  const notebooks = Array.from({ length: 80 }, (_, i) => ({ id: `nb${i}`, name: `Caderno ${i + 1} ${pick()}`, folderId: i < 60 ? `f${i % 12}` : null, color: '#007AFF', createdAt: iso(now - 9e9), updatedAt: iso(now - 9e9) }));
  const lanes = ['todo', 'todo', 'inprogress', 'blocked', 'done', 'done'];
  const notes = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const at = now - Math.floor(r() * 400) * 86400000 - i;
    const lane = lanes[Math.floor(r() * lanes.length)];
    const where = r();
    const paras = 1 + Math.floor(r() * 4);
    let content = `<h2>${sentence(3)}</h2>`;
    for (let p = 0; p < paras; p += 1) content += `<p>${sentence(12 + Math.floor(r() * 20))}</p>`;
    if (r() < 0.4) content += `<ul><li><p>${sentence(5)}</p></li><li><p>${sentence(6)}</p></li></ul>`;
    notes[i] = {
      id: `n${i}`,
      title: `${sentence(2 + Math.floor(r() * 4))} ${i}`,
      content,
      tags: [],
      laneId: lane,
      notebookId: where < 0.8 ? `nb${Math.floor(r() * 80)}` : null,
      folderId: where >= 0.8 && where < 0.9 ? `f${Math.floor(r() * 12)}` : null,
      createdAt: iso(at),
      updatedAt: iso(at),
      completedAt: lane === 'done' ? iso(at) : null,
      updatedBy: '',
    };
  }
  return { format: 'notas-workflow', version: 1, savedAt: iso(now - 1000), folders, notebooks, notes, deleted: [], trash: [] };
}

if (process.argv[1] && process.argv[1].endsWith('gerar-massa.mjs')) {
  const n = Number(process.argv[2] || 100000);
  const out = process.argv[3] || 'tests/.dados/notas-workflow-web.json';
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(generate(n)));
  process.stdout.write(`${n} notas em ${out}\n`);
}
