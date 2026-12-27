// Notas Workflow Web - mesclagem entre computadores (pasta sincronizada pelo OneDrive).
// Regras: por ID fica a versão com updatedAt mais recente; exclusões viajam como marcas
// (deleted); a ordem das listas vem do lado que a mudou por último; quando a mesma nota
// mudou nos dois lados desde a última sincronização, a versão que perde vira uma cópia.

import { mergeAttachments } from './attachments.js';
import { mergeComments } from './comments.js';
import { mergeHistory } from './candidates.js';
import { mergeExtras } from './unknown.js';
import { mergeGrowth } from './expectations.js';
import { mergeAgenda } from './agenda.js';
import { parseIso, nowIso, newId, TRASH_DAYS, TOMBSTONE_DAYS, cleanText, MAX_TITLE, cleanTasks } from './model.js';


const KINDS = [['folders', 'folder'], ['notebooks', 'notebook'], ['notes', 'note'], ['people', 'person'], ['annotations', 'annotation'], ['squads', 'squad'], ['roles', 'role'], ['cargos', 'cargo'], ['levels', 'level'], ['companies', 'company'], ['projects', 'project'], ['projectNotes', 'projectNote'], ['releases', 'release'], ['sprints', 'sprint'], ['templates', 'template'], ['annotationTypes', 'annotationType'], ['projectNoteTypes', 'projectNoteType'], ['expectations', 'expectation'], ['candidates', 'candidate'], ['candidateProfiles', 'candidateProfile']];

function stamp(x) {
  return parseIso(x && x.updatedAt) || 0;
}

/** Tarefas da mesma nota mudadas nos dois computadores: fica a lista de quem venceu, mais as
 *  tarefas que só existem do outro lado (por texto). A marcação de quem venceu prevalece. */
export function mergeTasks(winner, loser) {
  const a = (winner && winner.tasks) || [];
  const b = (loser && loser.tasks) || [];
  if (!b.length) return a;
  const key = (t) => t.text.trim().toLocaleLowerCase('pt-BR');
  const have = new Set(a.map(key));
  const extra = b.filter((t) => !have.has(key(t)));
  return extra.length ? cleanTasks([...a, ...extra]) : a;
}

/** A nota vencedora com as tarefas juntadas, se as listas diferem. */
function withMergedTasks(winner, loser) {
  const tasks = mergeTasks(winner, loser);
  return tasks === (winner.tasks || []) ? winner : { ...winner, tasks };
}

/** A mesma nota mudada nos dois lados: tarefas, anexos, comentários e campos desconhecidos dos dois. */
const joinNote = (winner, loser) => mergeExtras(mergeComments(mergeAttachments(withMergedTasks(winner, loser), loser), loser), loser);

function mergeTombstones(a, b, now) {
  const map = new Map();
  for (const t of [...(a || []), ...(b || [])]) {
    const cur = map.get(t.id);
    if (!cur || (parseIso(t.deletedAt) || 0) > (parseIso(cur.deletedAt) || 0)) map.set(t.id, t);
  }
  const limit = now - TOMBSTONE_DAYS * 86400000;
  return [...map.values()].filter((t) => (parseIso(t.deletedAt) || 0) >= limit);
}

function mergeTrash(a, b, now, liveIds) {
  const map = new Map();
  for (const entry of [...(a || []), ...(b || [])]) {
    const key = entry.item.id;
    const cur = map.get(key);
    if (!cur || (parseIso(entry.deletedAt) || 0) > (parseIso(cur.deletedAt) || 0)) map.set(key, entry);
  }
  const limit = now - TRASH_DAYS * 86400000;
  return [...map.values()].filter((e) => (parseIso(e.deletedAt) || 0) >= limit && !liveIds.has(e.item.id));
}

/**
 * local, remote: dados válidos. base: Map id -> updatedAt na última leitura/gravação do arquivo
 * (ou null). device: nome deste computador. Devolve {data, conflicts, changedFromRemote}.
 */
export function merge(local, remote, { base = null, device = '', remoteDevice = '', now = Date.now() } = {}) {
  const tombs = mergeTombstones(local.deleted, remote.deleted, now);
  const deadAt = new Map(tombs.map((t) => [t.id, parseIso(t.deletedAt) || 0]));
  const out = { ...local, deleted: tombs };
  const conflicts = [];
  let changedFromRemote = false;

  for (const [key] of KINDS) {
    const lmap = new Map((local[key] || []).map((x) => [x.id, x]));
    const rmap = new Map((remote[key] || []).map((x) => [x.id, x]));
    const pick = new Map();
    const ids = new Set([...lmap.keys(), ...rmap.keys()]);
    for (const id of ids) {
      const l = lmap.get(id);
      const r = rmap.get(id);
      let chosen;
      if (l && r) {
        const ls = stamp(l);
        const rs = stamp(r);
        chosen = rs > ls ? r : l;
        const localWon = chosen === l; // chosen pode virar outro objeto, ao juntar o que é dos dois
        const other = localWon ? r : l;
        if (rs > ls) changedFromRemote = true;
        if ((key === 'notes' || key === 'people' || key === 'annotations' || key === 'projectNotes' || key === 'projects' || key === 'templates' || key === 'candidates') && base && ls !== rs) {
          const b = base.get(id);
          const bs = b ? parseIso(b) || 0 : 0;
          const bothChanged = bs && ls !== bs && rs !== bs;
          if (bothChanged) chosen = key === 'notes' ? joinNote(chosen, other) : mergeExtras(chosen, other);
          if (key === 'candidates' && bothChanged) chosen = mergeHistory(chosen, other);
          // Pessoa mudada nos dois: os assuntos e as situações dos dois ficam.
          if (key === 'people' && bothChanged) { chosen = mergeGrowth(mergeAgenda(chosen, other), other); }
          const differs = key === 'people' ? false : key === 'candidates' ? l.notes !== r.notes : key === 'notes' || key === 'templates' ? l.title !== r.title || l.content !== r.content
            : key === 'projects' ? l.title !== r.title || l.description !== r.description
              : l.content !== r.content || l.date !== r.date;
          if (bothChanged && differs) {
            const loser = other;
            const who = localWon ? (remoteDevice || r.updatedBy || 'outro computador') : (device || 'este computador');
            const copy = key === 'candidates' ? {
              ...loser, id: newId(), personId: null, stage: loser.stage === 'hired' ? 'approved' : loser.stage, name: cleanText(`${loser.name} (versão de ${who})`, MAX_TITLE), updatedAt: nowIso(now),
              history: undefined, // o dos dois já está no candidato que ficou
            } : key === 'notes' || key === 'projects' || key === 'templates' ? {
              ...loser,
              id: newId(),
              title: cleanText(`${loser.title} (versão de ${who})`, MAX_TITLE),
              updatedAt: nowIso(now),
            } : {
              // Anotação: a outra versão fica como mais uma anotação do mesmo dia, avisando de onde veio.
              ...loser,
              id: newId(),
              content: `${loser.content}<p><em>(versão de ${who})</em></p>`,
              updatedAt: nowIso(now),
            };
            conflicts.push({ id, copyId: copy.id, winner: localWon ? 'local' : 'remote' });
            pick.set(copy.id, copy);
          }
        }
      } else if (r) {
        chosen = r;
        // Nota nova vinda do outro computador, ou apagada aqui? A marca decide.
        changedFromRemote = true;
      } else {
        chosen = l;
      }
      const dead = deadAt.get(id);
      if (dead !== undefined && dead >= stamp(chosen)) {
        if (lmap.has(id)) changedFromRemote = changedFromRemote || !rmap.has(id);
        continue;
      }
      pick.set(id, chosen);
    }
    // Ordem: do lado que a mudou por último; itens que faltam vão para o fim, na ordem do outro lado.
    const lOrder = (local.orderedAt && local.orderedAt[key]) || '';
    const rOrder = (remote.orderedAt && remote.orderedAt[key]) || '';
    const rList = remote[key] || [];
    const lList = local[key] || [];
    const first = (parseIso(rOrder) || 0) > (parseIso(lOrder) || 0) ? rList : lList;
    const second = first === rList ? lList : rList;
    const ordered = [];
    const placed = new Set();
    for (const x of [...first, ...second]) {
      if (pick.has(x.id) && !placed.has(x.id)) { ordered.push(pick.get(x.id)); placed.add(x.id); }
    }
    for (const [id, x] of pick) if (!placed.has(id)) { ordered.push(x); placed.add(id); }
    out[key] = ordered;
  }

  // Referências que apontam para cadernos e pastas excluídos viram soltas.
  const folderIds = new Set(out.folders.map((f) => f.id));
  const notebookIds = new Set(out.notebooks.map((n) => n.id));
  out.notebooks = out.notebooks.map((nb) => (nb.folderId && !folderIds.has(nb.folderId) ? { ...nb, folderId: null } : nb));
  out.notes = out.notes.map((n) => {
    if (n.notebookId && !notebookIds.has(n.notebookId)) return { ...n, notebookId: null };
    if (n.folderId && !folderIds.has(n.folderId)) return { ...n, folderId: null };
    return n;
  });
  const liveIds = new Set(KINDS.flatMap(([k]) => out[k] || []).map((x) => x.id));
  out.trash = mergeTrash(local.trash, remote.trash, now, liveIds);
  const orderedAt = {};
  for (const [key] of KINDS) {
    const a = (local.orderedAt && local.orderedAt[key]) || '';
    const b = (remote.orderedAt && remote.orderedAt[key]) || '';
    const v = (parseIso(b) || 0) > (parseIso(a) || 0) ? b : a;
    if (v || key === 'folders' || key === 'notebooks' || key === 'notes') orderedAt[key] = v;
  }
  out.orderedAt = orderedAt;
  // O que esta versão não entende nunca muda aqui: vale o que a pasta tem agora.
  if (remote.unknown) out.unknown = remote.unknown;
  out.version = Math.max(local.version || 1, remote.version || 1);
  return { data: out, conflicts, changedFromRemote };
}

/** Importação: junta por ID e fica com a versão alterada por último (sem cópias de conflito). */
export function importInto(local, incoming, now = Date.now()) {
  const before = new Set([...local.notes, ...local.notebooks, ...local.folders].map((x) => x.id));
  const { data } = merge(local, { people: [], annotations: [], squads: [], roles: [], cargos: [], levels: [], companies: [], projects: [], projectNotes: [], releases: [], sprints: [], templates: [], annotationTypes: [], projectNoteTypes: [], expectations: [], candidates: [], candidateProfiles: [], ...incoming, deleted: [], trash: [] }, { now });
  // Importar só acrescenta: o que já estava guardado aqui continua.
  if (local.unknown || incoming.unknown) {
    data.unknown = { ...incoming.unknown };
    for (const [k, u] of Object.entries(local.unknown || {})) data.unknown[k] = { ...data.unknown[k], ...u };
  }
  data.version = local.version || 1;
  const counts = { notes: 0, notebooks: 0, folders: 0 };
  for (const [key] of KINDS.slice(0, 3)) {
    const inc = new Set(incoming[key].map((x) => x.id));
    counts[key] = data[key].filter((x) => inc.has(x.id) && !before.has(x.id)).length;
  }
  return { data, counts };
}

/**
 * Mescla só o que mudou no arquivo (vindo do Worker de sincronização), sem percorrer as
 * 100 mil notas: partial.notes traz só as notas cujo updatedAt é diferente do que está aqui.
 * Muda local no lugar. order: ids na ordem do arquivo, quando lá a ordem é mais nova.
 */
function few(n) {
  return n <= 2000;
}

export function applyPartial(local, partial, { base = null, device = '', remoteDevice = '', now = Date.now(), order = null, orderedAtNotes = '' } = {}) {
  const conflicts = [];
  const touched = [];
  let removed = false;
  let reordered = false;
  let changed = false;
  // Pastas, cadernos, Lixeira e marcas: listas pequenas, pela mesclagem completa.
  const places = merge(
    { ...local, notes: [] },
    { ...partial, notes: [] },
    { now },
  ).data;
  const tombs = places.deleted;
  const deadAt = new Map(tombs.map((t) => [t.id, parseIso(t.deletedAt) || 0]));
  const foldersChanged = places.folders.length !== local.folders.length || places.notebooks.length !== local.notebooks.length
    || places.folders.some((f, i) => f !== local.folders[i]) || places.notebooks.some((nb, i) => nb !== local.notebooks[i]);
  if (foldersChanged) changed = true;
  local.folders = places.folders;
  local.notebooks = places.notebooks;
  local.deleted = tombs;
  local.trash = places.trash;
  if (places.unknown) local.unknown = places.unknown;
  local.version = places.version;
  local.orderedAt = { ...places.orderedAt, notes: (local.orderedAt && local.orderedAt.notes) || '' };

  let pos = null;
  const byId = few(partial.notes.length) ? new Map(partial.notes.map((r) => [r.id, null])) : null;
  if (byId) for (let i = 0; i < local.notes.length; i += 1) { const id = local.notes[i].id; if (byId.has(id)) byId.set(id, i); }
  const position = (id) => {
    if (byId && byId.has(id)) { const v = byId.get(id); return v === null ? undefined : v; }
    if (!pos) { pos = new Map(); local.notes.forEach((n, i) => pos.set(n.id, i)); }
    return pos.get(id);
  };
  const add = [];
  for (const r of partial.notes) {
    const i = position(r.id);
    const l = i === undefined ? null : local.notes[i];
    const dead = deadAt.get(r.id);
    if (!l) {
      if (dead !== undefined && dead >= stamp(r)) continue;
      add.push(r);
      touched.push(r.id);
      changed = true;
      continue;
    }
    const ls = stamp(l);
    const rs = stamp(r);
    if (rs > ls) {
      if (base) {
        const bs = parseIso(base.get(r.id)) || 0;
        if (bs && ls !== bs && rs !== bs && (l.title !== r.title || l.content !== r.content)) {
          conflicts.push({ id: r.id, winner: 'remote' });
          add.push({ ...l, id: newId(), title: cleanText(`${l.title} (versão de ${device || 'este computador'})`, MAX_TITLE), updatedAt: nowIso(now) });
        }
        local.notes[i] = bs && ls !== bs && rs !== bs ? joinNote(r, l) : r;
      } else local.notes[i] = r;
      touched.push(r.id);
      changed = true;
    } else if (base && rs !== ls) {
      const bs = parseIso(base.get(r.id)) || 0;
      if (bs && ls !== bs && rs !== bs) {
        const m = joinNote(l, r);
        if (m !== l) { local.notes[i] = m; touched.push(r.id); changed = true; }
      }
      if (bs && ls !== bs && rs !== bs && (l.title !== r.title || l.content !== r.content)) {
        conflicts.push({ id: r.id, winner: 'local' });
        add.push({ ...r, id: newId(), title: cleanText(`${r.title} (versão de ${remoteDevice || r.updatedBy || 'outro computador'})`, MAX_TITLE), updatedAt: nowIso(now) });
      }
    }
  }
  // Notas excluídas no outro computador.
  const fresh = (partial.deleted || []).filter((t) => t.kind === 'note');
  if (fresh.length) {
    const kill = new Set();
    for (const t of fresh) {
      const i = position(t.id);
      if (i !== undefined && (parseIso(t.deletedAt) || 0) >= stamp(local.notes[i])) kill.add(t.id);
    }
    if (kill.size) { local.notes = local.notes.filter((n) => !kill.has(n.id)); changed = true; removed = true; pos = null; touched.push(...kill); }
  }
  if (add.length) { local.notes.push(...add); for (const n of add) touched.push(n.id); }
  // Referências a cadernos e pastas que não existem mais viram soltas.
  if (foldersChanged) {
    removed = true;
    const fIds = new Set(local.folders.map((f) => f.id));
    const nbIds = new Set(local.notebooks.map((n) => n.id));
    local.notes = local.notes.map((n) => {
      if (n.notebookId && !nbIds.has(n.notebookId)) return { ...n, notebookId: null };
      if (n.folderId && !fIds.has(n.folderId)) return { ...n, folderId: null };
      return n;
    });
  }
  if (order && (parseIso(orderedAtNotes) || 0) > (parseIso(local.orderedAt.notes) || 0)) {
    const at = new Map(order.map((id, i) => [id, i]));
    const big = order.length;
    local.notes = local.notes.map((n, i) => [n, at.has(n.id) ? at.get(n.id) : big + i]).sort((a, b) => a[1] - b[1]).map(([n]) => n);
    local.orderedAt.notes = orderedAtNotes;
    changed = true;
    reordered = true;
  }
  const live = [];
  if (!removed) {
    const want = new Set(touched);
    for (const r of partial.notes) if (want.has(r.id) && local.notes[position(r.id)] === r) live.push(r);
    for (const n of add) live.push(n);
  }
  return { data: local, conflicts, changedFromRemote: changed, touched: [...new Set(touched)], touchedNotes: live, removed, reordered };
}

/**
 * Depois de abrir pelo cache do navegador: aplica o que a pasta tem de diferente (res, de
 * diffLoad). O cache era o disco na última sessão, então a pasta vale, menos o que foi mudado
 * aqui desde a abertura (edited: ids do diário). Se uma nota mudou aqui e na pasta, fica a mais
 * recente e a outra vira cópia "(versão de …)", como na mesclagem entre computadores.
 */
export function applyRefresh(local, res, { edited = new Set(), device = '', now = Date.now() } = {}) {
  const conflicts = [];
  const touched = [];
  let changed = false;
  // Pastas, cadernos, pessoas, anotações, Lixeira e marcas: listas pequenas, pela mesclagem completa.
  const places = merge({ ...local, notes: [] }, { ...res.rest, notes: [] }, { now }).data;
  // Candidato mudado aqui desde a abertura e também na pasta: fica o histórico dos dois.
  const mine = new Map((local.candidates || []).filter((c) => edited.has(c.id)).map((c) => [c.id, c]));
  if (mine.size) {
    const theirs = new Map((res.rest.candidates || []).map((c) => [c.id, c]));
    places.candidates = places.candidates.map((c) => { const l = mine.get(c.id); const r = theirs.get(c.id); return l && r ? mergeHistory(c, c === l ? r : l) : c; });
  }
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  for (const k of ['folders', 'notebooks', 'people', 'annotations', 'squads', 'roles', 'cargos', 'levels', 'companies', 'projects', 'projectNotes', 'releases', 'sprints', 'templates', 'annotationTypes', 'projectNoteTypes', 'expectations', 'candidates', 'candidateProfiles']) {
    if (!same(places[k] || [], local[k] || [])) changed = true;
    local[k] = places[k] || [];
  }
  local.deleted = places.deleted;
  local.trash = places.trash;
  if (places.unknown) local.unknown = places.unknown;
  local.version = places.version;
  const localOrderAt = (local.orderedAt && local.orderedAt.notes) || '';
  local.orderedAt = { ...places.orderedAt, notes: localOrderAt };
  const deadAt = new Map(local.deleted.map((t) => [t.id, parseIso(t.deletedAt) || 0]));

  const pos = new Map();
  local.notes.forEach((n, i) => pos.set(n.id, i));
  const add = [];
  for (const r of res.changed) {
    const i = pos.get(r.id);
    if (i === undefined) {
      // Excluída aqui desde a abertura (ou já marcada como excluída): não volta.
      if (edited.has(r.id)) continue;
      const dead = deadAt.get(r.id);
      if (dead !== undefined && dead >= stamp(r)) continue;
      add.push(r);
      touched.push(r.id);
      changed = true;
      continue;
    }
    const l = local.notes[i];
    if (edited.has(r.id)) {
      const localWins = stamp(l) >= stamp(r);
      if (l.title !== r.title || l.content !== r.content) {
        const loser = localWins ? r : l;
        const who = localWins ? (res.remoteDevice || r.updatedBy || 'outro computador') : (device || 'este computador');
        conflicts.push({ id: r.id, winner: localWins ? 'local' : 'remote' });
        add.push({ ...loser, id: newId(), title: cleanText(`${loser.title} (versão de ${who})`, MAX_TITLE), updatedAt: nowIso(now) });
      }
      local.notes[i] = localWins ? joinNote(l, r) : joinNote(r, l);
    } else {
      local.notes[i] = r;
    }
    touched.push(r.id);
    changed = true;
  }
  // Sumiram da pasta (apagadas por fora): saem daqui, menos as mudadas aqui desde a abertura.
  const kill = new Set(res.removed.filter((id) => !edited.has(id) && pos.has(id)));
  if (kill.size) { local.notes = local.notes.filter((n) => !kill.has(n.id)); touched.push(...kill); changed = true; }
  if (add.length) { local.notes.push(...add); for (const n of add) touched.push(n.id); }
  // Ordem: a da pasta, se ninguém reordenou aqui depois da abertura.
  if (res.orderedAtNotes !== undefined && Array.isArray(res.order) && localOrderAt === res.cachedOrderedAt) {
    const at = new Map(res.order.map((id, i) => [id, i]));
    const big = res.order.length;
    const sorted = local.notes.map((n, i) => [n, at.has(n.id) ? at.get(n.id) : big + i]).sort((a, b) => a[1] - b[1]).map(([n]) => n);
    if (sorted.some((n, i) => n !== local.notes[i])) changed = true;
    local.notes = sorted;
    local.orderedAt.notes = res.orderedAtNotes;
  }
  // Referências a cadernos e pastas que não existem mais viram soltas.
  const fIds = new Set(local.folders.map((f) => f.id));
  const nbIds = new Set(local.notebooks.map((n) => n.id));
  local.notes = local.notes.map((n) => {
    if (n.notebookId && !nbIds.has(n.notebookId)) return { ...n, notebookId: null };
    if (n.folderId && !fIds.has(n.folderId)) return { ...n, folderId: null };
    return n;
  });
  return { data: local, conflicts, changed, touched: [...new Set(touched)] };
}
