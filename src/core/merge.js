// Notas Workflow Web - mesclagem entre computadores (pasta sincronizada pelo OneDrive).
// Regras: por ID fica a versão com updatedAt mais recente; exclusões viajam como marcas
// (deleted); a ordem das listas vem do lado que a mudou por último; quando a mesma nota
// mudou nos dois lados desde a última sincronização, a versão que perde vira uma cópia.

import { parseIso, nowIso, newId, TRASH_DAYS, TOMBSTONE_DAYS, cleanText, MAX_TITLE } from './model.js';


const KINDS = [['folders', 'folder'], ['notebooks', 'notebook'], ['notes', 'note'], ['people', 'person'], ['annotations', 'annotation']];

function stamp(x) {
  return parseIso(x && x.updatedAt) || 0;
}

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
        if (rs > ls) changedFromRemote = true;
        if ((key === 'notes' || key === 'annotations') && base && ls !== rs) {
          const b = base.get(id);
          const bs = b ? parseIso(b) || 0 : 0;
          const bothChanged = bs && ls !== bs && rs !== bs;
          const differs = key === 'notes' ? l.title !== r.title || l.content !== r.content : l.content !== r.content || l.date !== r.date;
          if (bothChanged && differs) {
            const loser = chosen === l ? r : l;
            const who = chosen === l ? (remoteDevice || r.updatedBy || 'outro computador') : (device || 'este computador');
            const copy = key === 'notes' ? {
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
            conflicts.push({ id, copyId: copy.id, winner: chosen === l ? 'local' : 'remote' });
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
  const liveIds = new Set([...out.notes, ...out.notebooks, ...out.folders, ...out.people, ...out.annotations].map((x) => x.id));
  out.trash = mergeTrash(local.trash, remote.trash, now, liveIds);
  const orderedAt = {};
  for (const [key] of KINDS) {
    const a = (local.orderedAt && local.orderedAt[key]) || '';
    const b = (remote.orderedAt && remote.orderedAt[key]) || '';
    const v = (parseIso(b) || 0) > (parseIso(a) || 0) ? b : a;
    if (v || key === 'folders' || key === 'notebooks' || key === 'notes') orderedAt[key] = v;
  }
  out.orderedAt = orderedAt;
  return { data: out, conflicts, changedFromRemote };
}

/** Importação: junta por ID e fica com a versão alterada por último (sem cópias de conflito). */
export function importInto(local, incoming, now = Date.now()) {
  const before = new Set([...local.notes, ...local.notebooks, ...local.folders].map((x) => x.id));
  const { data } = merge(local, { people: [], annotations: [], ...incoming, deleted: [], trash: [] }, { now });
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
      }
      local.notes[i] = r;
      touched.push(r.id);
      changed = true;
    } else if (base && rs !== ls) {
      const bs = parseIso(base.get(r.id)) || 0;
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
