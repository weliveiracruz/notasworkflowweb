// Pastas de dados na memória para os testes do que a versão não conhece: uma comum, gravada por
// esta versão, e a mesma depois de usada por uma versão mais nova, inventada.
import assert from 'node:assert/strict';
import { NotesStore } from '../../src/core/store.js';
import { sanitizeData } from '../../src/core/model.js';
import { VaultSet } from '../../src/storage/vault-storage.js';
import { extrasHash } from '../../src/core/unknown.js';
import { hash } from '../../src/core/hash.js';

/** Uma pasta de dados na memória. files: Map "area/caminho" -> {text, mtime}. */
export class Disk {
  constructor(files = new Map()) { this.files = files; this.tick = 1766650000000; }

  copy() { return new Disk(new Map([...this.files].map(([p, f]) => [p, { ...f }]))); }

  put(p, text) { this.tick += 1000; this.files.set(p, { text, mtime: this.tick }); }

  edit(p, fn) { const before = this.text(p); const after = fn(before); assert.notEqual(after, before, `edição sem efeito em ${p}`); this.put(p, after); }

  text(p) { const f = this.files.get(p); assert.ok(f, `falta ${p}`); return f.text; }

  dump() { return Object.fromEntries([...this.files].map(([p, f]) => [p, f.text]).sort()); }

  find(re) { const p = [...this.files.keys()].find((x) => re.test(x)); assert.ok(p, `nenhum arquivo ${re}`); return p; }

  backend(area) {
    const disk = this;
    const base = `${area}/`;
    return {
      async list() {
        const files = [...disk.files].filter(([p]) => p.startsWith(base)).map(([p, f]) => ({ path: p.slice(base.length), mtime: f.mtime, size: f.text.length }));
        const dirs = new Set();
        for (const f of files) { const parts = f.path.split('/'); for (let i = 1; i < parts.length; i += 1) dirs.add(parts.slice(0, i).join('/')); }
        return { files, dirs: [...dirs] };
      },
      async readMany(paths) { return new Map(paths.map((p) => [p, disk.text(base + p)])); },
      async readLegacy() { return null; },
      async apply({ write, remove }) {
        const stats = new Map();
        for (const p of remove) disk.files.delete(base + p);
        for (const w of write) { disk.put(base + w.path, w.text); const f = disk.files.get(base + w.path); stats.set(w.path, { mtime: f.mtime, size: f.text.length }); }
        return stats;
      },
    };
  }

  set() {
    return new VaultSet({ kind: 'teste', label: 'teste', notesBackend: this.backend('notas'), peopleBackend: this.backend('pessoas'), projectsBackend: this.backend('projetos'), templatesBackend: this.backend('modelos'), candidatesBackend: this.backend('candidatos') });
  }
}

export async function open(disk) {
  const storage = disk.set();
  const r = await storage.load();
  let t = 1766700000000;
  const store = new NotesStore(r ? sanitizeData(r.data) : undefined, { device: 'antigo', clock: () => { t += 1000; return t; } });
  return { storage, store, save: async () => { await storage.saveSnapshot(store.snapshot()); return storage.lastWrite; } };
}

/** Uma pasta completa, gravada por esta versão. */
export async function base() {
  const disk = new Disk();
  const s = await open(disk);
  const { store } = s;
  const folder = store.createFolder('Trabalho').id;
  const nb = store.createNotebook('Projeto X', folder);
  const target = store.createNote({ title: 'Decisão', content: '<p>alvo</p>' });
  const note = store.createNote({ title: 'Ata', content: `<h2>Pauta</h2><p>Ver <a href="nota:${target.id}">Decisão</a></p>`, tasks: [{ text: 'ligar', done: false }], notebookId: nb.id });
  store.addAttachments(note.id, [{ dir: note.id, file: 'plano.xlsx', name: 'plano.xlsx', size: 10, addedAt: '2026-12-20T10:00:00.000Z' }]);
  const { person } = store.createPerson({ name: 'Ana', cargo: 'Engenheiro', nivel: 'Pleno', squad: 'CX' });
  const { item: c } = store.createCargo({ name: 'Engenheiro', newChildren: ['Pleno', 'Sênior'] });
  store.createSquad({ name: 'CX', newChildren: ['Dev'] });
  const pleno = store.catalogByName('levels', 'Pleno');
  store.addExpectation(c.id, pleno.id, 'Entrega sozinho');
  store.createAnnotation(person.id, { date: '2026-12-20', content: '<p>foi bem</p>', type: 'Elogio' });
  store.createType('people', 'Conquista');
  store.addTopic(person.id, 'Férias', '2026-12-20');
  const { project } = store.createProject({ title: 'Portal', description: '<p>descrição</p>', release: 'R1', sprint: 'S1' });
  store.createProjectNote(project.id, { date: '2026-12-20', content: '<p>risco</p>', type: 'Risco' });
  store.createType('projects', 'Marco');
  store.createProfile('QA');
  store.createCandidate({ name: 'Bia', profile: 'QA' });
  store.saveAsTemplate(note.id, { name: 'Ata padrão' });
  await s.save();
  return { disk, ids: { note: note.id, target: target.id, person: person.id, project: project.id } };
}

export const HEAD = ['cliente: "Cartões \\"Black\\""', 'marcos:\n  - kickoff\n  - "go-live"', '# feito pela versão 3', 'ação: vale também'];
/** Põe campos novos num .md, com a verificação que a versão mais nova escreveria. */
export function future(text, { head = HEAD, values = [], body = null } = {}) {
  let t = text;
  for (const [f, raw] of values) {
    t = new RegExp(`^${f}: .*$`, 'm').test(t) ? t.replace(new RegExp(`^${f}: .*$`, 'm'), `${f}: ${raw}`) : t.replace(/^verificacao: /m, `${f}: ${raw}\nverificacao: `);
  }
  if (body) t = `${t.trimEnd()}\n\n${body}\n`;
  const x = { head, values: values.map(([f, raw]) => ({ f, raw })), ...(body ? { after: body } : {}) };
  // Campos em outra ordem, no alto: não é o lugar em que esta versão os escreveria.
  return t.replace(/^---\n/, `---\n${head.join('\n')}${head.length ? '\n' : ''}`).replace(/^(verificacao: .*)$/m, `$1\nverificacao_extras: ${extrasHash(x)}`);
}

/** A mesma pasta depois de usada por uma versão mais nova. */
export async function futureDisk() {
  const { disk, ids } = await base();
  const F = {
    note: disk.find(/Ata\.md$/), target: 'notas/Decisão.md', folder: 'notas/Trabalho/_pasta.md', notebook: 'notas/Trabalho/Projeto X/_caderno.md',
    person: 'pessoas/Ana/_pessoa.md', annotation: disk.find(/^pessoas\/Ana\/2026/), project: 'projetos/Portal/_projeto.md', projectNote: disk.find(/^projetos\/Portal\/2026/),
    template: 'modelos/Ata padrão.md', candidate: 'candidatos/Bia.md',
  };
  disk.edit(F.note, (t) => future(t));
  disk.edit(F.target, (t) => future(t, { values: [['status', 'Em revisão'], ['vence_em', 'trimestre-1']] }));
  disk.edit(F.folder, (t) => future(t, { body: 'Texto da pasta.' }));
  disk.edit(F.notebook, (t) => future(t));
  disk.edit(F.person, (t) => future(t, { values: [['tipo_pessoa', 'fornecedor']], body: '## Metas\n\n- certificação\n\nTexto livre.' }));
  disk.edit(F.annotation, (t) => future(t));
  disk.edit(F.project, (t) => future(t, { values: [['prioridade', 'urgentissima'], ['impacto', '"enorme"']] }));
  disk.edit(F.projectNote, (t) => future(t));
  disk.edit(F.template, (t) => future(t));
  disk.edit(F.candidate, (t) => future(t, { values: [['etapa', 'teste-pratico']] }));
  const h = (parts) => extrasLine(parts);
  const mark = (name) => (t) => t.replace(new RegExp(`^((?:- |## )${name} <!-- .*?verificacao: \\w+) -->$`, 'm'), (_, a) => `${a}; cor: azul; dono: Ana; verificacao_extras: ${h(['cor: azul', 'dono: Ana'])} -->`);
  disk.edit('pessoas/_squads.md', mark('CX'));
  disk.edit('pessoas/_squads.md', (t) => `${t}\n### Observação do squad\nlinha solta\n`);
  disk.edit('pessoas/_papeis.md', mark('Dev'));
  disk.edit('pessoas/_cargos.md', mark('Engenheiro'));
  disk.edit('pessoas/_niveis.md', mark('Pleno'));
  disk.edit('pessoas/_tipos.md', mark('Conquista'));
  disk.edit('pessoas/_tipos.md', (t) => t.replace('\n- ', '\nprefácio\n\n- ').replace(/(- Conquista .*)/, '$1\n\n## Grupo novo\n\ntexto do grupo'));
  disk.edit('pessoas/_expectativas.md', mark('Entrega sozinho'));
  disk.edit('pessoas/_expectativas.md', (t) => t.replace(/^(## Engenheiro <!-- id: [\w-]+) -->$/m, '$1; trilha: técnica -->'));
  disk.edit('projetos/_releases.md', mark('R1'));
  disk.edit('projetos/_sprints.md', mark('S1'));
  disk.edit('projetos/_tipos.md', mark('Marco'));
  disk.edit('candidatos/_perfis.md', mark('QA'));
  for (const a of ['notas', 'pessoas', 'projetos', 'modelos', 'candidatos']) {
    disk.edit(`${a}/_controle.json`, (t) => {
      const c = JSON.parse(t);
      return JSON.stringify({ regras: [{ se: 'x' }], ...c, versao: 9, excluidas: [{ id: 'z1', kind: 'coisaNova', deletedAt: '2026-12-20T10:00:00.000Z' }, ...c.excluidas], ...(a === 'modelos' ? {} : { lixeira: [{ kind: 'coisaNova', item: { id: 'z2', x: 1 }, deletedAt: '2026-12-20T10:00:00.000Z' }, ...c.lixeira] }), ...(c.ordem ? { ordem: { ...c.ordem, quadros: ['q1'] } } : {}) });
    });
    disk.put(`${a}/_novidade.md`, '# Lista nova\n\n- x\n');
  }
  disk.put('notas/_quadros/Q1.md', 'quadro');
  disk.put('lembretes/a.md', 'pasta nova');
  return { disk, ids, F };
}
export function extrasLine(parts) { return hash(parts.join('\u0001')); }

export const diffOf = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
export const keepsHead = (text) => { for (const b of HEAD) assert.ok(text.includes(`\n${b}\n`), `perdeu ${b}\n${text}`); };
