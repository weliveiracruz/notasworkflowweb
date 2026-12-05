// Notas Workflow Web - lê e analisa o arquivo mudado por outro computador fora da tela
// principal e devolve só o que difere do que a página tem (stamps: id -> updatedAt).
import { sanitizeData, sanitizeNote, parseIso, nowIso } from '../core/model.js';

const FILE = 'notas-workflow-web.json';

self.onmessage = async (ev) => {
  const m = ev.data;
  const T = { start: performance.now() };
  try {
    let text;
    let stamp;
    if (m.kind === 'server') {
      const r = await fetch(`${m.origin}/api/dados`, { headers: { 'X-NWW-Token': m.token }, cache: 'no-store' });
      if (!r.ok) throw new Error(`status ${r.status}`);
      text = await r.text();
      stamp = { exists: true, mtime: Number(r.headers.get('X-Mtime')), size: Number(r.headers.get('X-Size')) };
    } else {
      const f = await (await m.dir.getFileHandle(FILE)).getFile();
      text = await f.text();
      stamp = { exists: true, mtime: f.lastModified, size: f.size };
    }
    T.read = performance.now() - T.start;
    const raw = JSON.parse(text);
    T.parse = performance.now() - T.start - T.read;
    // Valida pastas e cadernos; das notas, só as que diferem do que a página tem.
    const remote = sanitizeData({ ...raw, notes: [] });
    const stamps = new Map();
    for (const line of m.stamps.split('\n')) { const t = line.indexOf('\t'); if (t > 0) stamps.set(line.slice(0, t), line.slice(t + 1)); }
    const nbIds = new Set(remote.notebooks.map((n) => n.id));
    const fIds = new Set(remote.folders.map((f) => f.id));
    const now = nowIso();
    const rawNotes = Array.isArray(raw.notes) ? raw.notes : [];
    const notes = [];
    const order = [];
    for (const rn of rawNotes) {
      if (!rn || typeof rn !== 'object') continue;
      order.push(rn.id);
      if (stamps.get(rn.id) === rn.updatedAt) continue;
      const n = sanitizeNote(rn, now, nbIds, fIds);
      if (n) notes.push(n);
    }
    remote.notes = { length: rawNotes.length };
    const newer = (parseIso(remote.orderedAt.notes) || 0) > (parseIso(m.localOrderedAt) || 0);
    T.diff = performance.now() - T.start - T.read - T.parse;
    self.postMessage({
      timing: T,
      id: m.id,
      ok: true,
      stamp,
      remoteDevice: raw.app && raw.app.device ? String(raw.app.device).slice(0, 100) : '',
      remoteCount: rawNotes.length,
      order: newer ? order : null,
      orderedAtNotes: remote.orderedAt.notes || '',
      partial: { folders: remote.folders, notebooks: remote.notebooks, notes, deleted: remote.deleted, trash: remote.trash, orderedAt: { ...remote.orderedAt, notes: '' } },
    });
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, error: String(err && err.message) });
  }
};
