// Notas Workflow Web - Próxima conversa: os assuntos do one-on-one de cada pessoa. Sem DOM.
// Ficam na própria pessoa (person.agenda, só quando há algum) e, no _pessoa.md, numa seção
// "## Próxima conversa" com "- [ ] assunto", que dá para editar por fora.

import { cleanText, MAX_TASK, MAX_TASKS } from './model.js';
import { cleanMeta, metaParts } from './unknown.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const key = (t) => t.text.trim().toLocaleLowerCase('pt-BR');
const META_KEYS = new Set(['desde', 'adiado']);
export const AGENDA_TITLE = '## Próxima conversa';

/** Assuntos válidos: [{text, done, since, later}]; later: conversas encerradas sem ser marcado. */
export function cleanAgenda(raw) {
  const out = [];
  for (const t of Array.isArray(raw) ? raw : []) {
    if (!t || typeof t !== 'object') continue;
    const text = cleanText(t.text, MAX_TASK).replace(/<!--|-->/g, ' ').trim();
    if (!text) continue;
    const later = Number.isInteger(t.later) && t.later > 0 ? Math.min(t.later, 999) : 0;
    out.push({ text, done: t.done === true, since: typeof t.since === 'string' && DAY.test(t.since) ? t.since : '', ...(later ? { later } : {}), ...(cleanMeta(t.meta).length ? { meta: cleanMeta(t.meta) } : {}) });
    if (out.length >= MAX_TASKS) break;
  }
  return out;
}

export function agendaText(agenda) {
  if (!agenda || !agenda.length) return '';
  return [AGENDA_TITLE, '', ...agenda.map((t) => {
    const meta = [t.since ? `desde: ${t.since}` : '', t.later ? `adiado: ${t.later}` : '', ...(t.meta || [])].filter(Boolean).join('; ');
    return `- [${t.done ? 'x' : ' '}] ${t.text}${meta ? ` <!-- ${meta} -->` : ''}`;
  })].join('\n');
}

/** Lê a seção do corpo do _pessoa.md. fileDay: dia para as linhas escritas por fora, sem data. */
export function parseAgenda(body, fileDay = '') {
  const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^##\s+pr[oó]xima conversa\s*$/i.test(l.trim()));
  if (start === -1) return [];
  const items = [];
  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (/^#{1,6}\s/.test(line)) break;
    const m = /^[-*+]\s+(?:\[([ xX])\]\s*)?(.*)$/.exec(line);
    if (!m) continue;
    const c = /<!--([\s\S]*?)-->\s*$/.exec(m[2]);
    const since = c && /desde:\s*(\d{4}-\d{2}-\d{2})/.exec(c[1]);
    const later = c && /adiado:\s*(\d+)/.exec(c[1]);
    items.push({ text: c ? m[2].slice(0, c.index) : m[2], done: /x/i.test(m[1] || ''), since: since ? since[1] : fileDay, later: later ? Number(later[1]) : 0, meta: c ? metaParts(c[1], META_KEYS) : [] });
  }
  return cleanAgenda(items);
}

/** O que os assuntos dizem, para a verificação do arquivo (nada quando não há assuntos). */
export const agendaCheck = (agenda) => (agenda && agenda.length ? [`agenda ${agenda.map((t) => `${t.done ? 'x' : '-'}${t.text}|${t.since}|${t.later || 0}`).join('\u0002')}`] : []);

/** A mesma pessoa mudada nos dois computadores: ficam os assuntos dos dois (por texto). */
export function mergeAgenda(winner, loser) {
  const a = winner.agenda || [];
  const have = new Set(a.map(key));
  const extra = (loser.agenda || []).filter((t) => !have.has(key(t)));
  return extra.length ? { ...winner, agenda: cleanAgenda([...a, ...extra]) } : winner;
}

export const openTopics = (person) => ((person && person.agenda) || []).filter((t) => !t.done).length;

export function installAgenda(Store, StoreError) {
  const P = Store.prototype;

  function put(store, id, agenda) {
    const cur = store.getPerson(id);
    if (!cur) throw new StoreError('Pessoa não encontrada.');
    const next = { ...cur, updatedAt: store.now() };
    if (agenda.length) next.agenda = cleanAgenda(agenda); else delete next.agenda;
    return store.replacePerson(next);
  }
  const listOf = (store, id) => { const p = store.getPerson(id); if (!p) throw new StoreError('Pessoa não encontrada.'); return p.agenda || []; };
  /** Desfaz só o que esta ação mudou: volta a lista de antes. */
  const undoable = (store, id, label, before) => store.pushUndo(label, () => put(store, id, before));

  P.addTopic = function addTopic(personId, text, today) {
    const clean = cleanText(text, MAX_TASK);
    if (!clean) throw new StoreError('Digite o assunto.');
    const list = listOf(this, personId);
    if (list.length >= MAX_TASKS) throw new StoreError(`Cada pessoa pode ter até ${MAX_TASKS} assuntos.`);
    put(this, personId, [...list, { text: clean, done: false, since: today }]);
    undoable(this, personId, `Assunto removido: ${clean}`, list);
    return clean;
  };
  P.renameTopic = function renameTopic(personId, i, text) {
    const clean = cleanText(text, MAX_TASK);
    if (!clean) throw new StoreError('O assunto não pode ficar vazio.');
    const list = listOf(this, personId);
    if (!list[i] || list[i].text === clean) return;
    put(this, personId, list.map((t, k) => (k === i ? { ...t, text: clean } : t)));
    undoable(this, personId, `Assunto voltou para ${list[i].text}`, list);
  };
  P.toggleTopic = function toggleTopic(personId, i, done) {
    const list = listOf(this, personId);
    if (!list[i] || list[i].done === done) return;
    put(this, personId, list.map((t, k) => (k === i ? { ...t, done } : t)));
    undoable(this, personId, done ? `Assunto reaberto: ${list[i].text}` : `Assunto conversado: ${list[i].text}`, list);
  };
  P.deleteTopic = function deleteTopic(personId, i) {
    const list = listOf(this, personId);
    if (!list[i]) return null;
    put(this, personId, list.filter((_, k) => k !== i));
    undoable(this, personId, `Assunto ${list[i].text} voltou`, list);
    return list[i];
  };
  P.moveTopic = function moveTopic(personId, i, step) {
    const list = listOf(this, personId);
    const to = i + step;
    if (!list[i] || to < 0 || to >= list.length) return -1;
    const next = [...list];
    next.splice(to, 0, next.splice(i, 1)[0]);
    put(this, personId, next);
    undoable(this, personId, 'Ordem dos assuntos voltou', list);
    return to;
  };

  /** Encerra a conversa: cria a anotação, tira os marcados e conta mais um adiamento nos outros. */
  P.closeTalk = function closeTalk(personId, { date, content, type = '' }) {
    const list = listOf(this, personId);
    const rest = list.filter((t) => !t.done).map((t) => ({ ...t, later: (t.later || 0) + 1 }));
    const annotation = this.createAnnotation(personId, { date, content, type });
    put(this, personId, rest);
    this.pushUndo('Conversa reaberta: os assuntos voltaram e a anotação foi para a Lixeira', () => {
      if (this.getAnnotation(annotation.id)) { this.deleteAnnotation(annotation.id); this.undoStack.pop(); }
      // Os assuntos incluídos depois de encerrar continuam.
      const now = listOf(this, personId);
      const known = new Set(list.map(key));
      put(this, personId, [...list, ...now.filter((t) => !known.has(key(t)))]);
    });
    return { annotation, left: rest.length };
  };
}
