// Notas Workflow Web - busca sem acentos e sem maiúsculas, com índice invertido (sem DOM).
// Cada termo encontra palavras que COMEÇAM com ele ("relat" encontra "relatório"); frases
// entre aspas são conferidas no texto. Pontuação igual à do NotasWorkflowNVDA: termos
// encontrados / termos da busca; desempate pelos termos no título e pela alteração mais recente.

import { decodeEntities } from './markup.js';
import { parseIso, contentWithTasks } from './model.js';
import { commentsHtml } from './comments.js';

const SKIP_RE = /<(script|style|template|noscript|iframe|object|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const TAG_RE = /<[^>]*>/g;

/** Palavras do HTML da nota para a busca (rápido: só tira as marcas). */
const HAS_SKIP_RE = /<(?:script|style|template|noscript|iframe|object|head|title)\b/i;

export function searchText(content) {
  if (!content) return '';
  let t = content;
  if (t.includes('<')) {
    if (HAS_SKIP_RE.test(t)) t = t.replace(SKIP_RE, ' ');
    t = t.replace(TAG_RE, ' ');
  }
  if (t.includes('&')) t = decodeEntities(t);
  return t;
}

export const MAX_RESULTS = 100;
export const EXCERPT_LENGTH = 120;
export const MAX_QUERY = 200;

const MARKS_RE = /\p{M}+/gu;
const SPACES_RE = /\s+/g;
const WORD_RE = /[a-z0-9\u00aa-\uffff]+/g;

/** Minúsculas e sem acentos: "Ação" -> "acao". */
// Letras acentuadas mais comuns -> letra base (bem mais rápido que normalize em textos longos).
const FOLD_MAP = (() => {
  const m = new Map();
  for (let c = 0xc0; c <= 0x24f; c += 1) {
    const ch = String.fromCharCode(c);
    const base = ch.normalize('NFD').replace(MARKS_RE, '');
    if (base !== ch && base.length === 1) m.set(ch, base);
  }
  return m;
})();
const ACCENT_RE = /[\u00c0-\u024f]/g;
const OTHER_RE = /[\u0250-\uffff]/;

export function fold(text) {
  let s = String(text || '').toLowerCase();
  s = s.replace(ACCENT_RE, (ch) => FOLD_MAP.get(ch) || ch);
  if (OTHER_RE.test(s)) s = s.normalize('NFD').replace(MARKS_RE, '');
  return s;
}

function foldWithMap(text) {
  const folded = fold(text);
  if (folded.length === text.length) return { folded, map: null };
  let out = '';
  const map = [];
  let i = 0;
  for (const ch of text) {
    const f = fold(ch);
    out += f;
    for (let k = 0; k < f.length; k += 1) map.push(i);
    i += ch.length;
  }
  return { folded: out, map };
}

export function words(folded) {
  return folded.match(WORD_RE) || [];
}

/** Termos da busca: palavras soltas e frases entre aspas. */
export function terms(query) {
  const q = fold(String(query || '').slice(0, MAX_QUERY));
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(q))) {
    const phrase = m[1] !== undefined;
    const raw = (phrase ? m[1] : m[2]).replace(SPACES_RE, ' ').trim();
    const w = words(raw);
    if (!w.length) continue;
    if (phrase && w.length > 1) { const t = w.join(' '); if (!out.includes(t)) out.push(t); }
    else for (const x of w) if (!out.includes(x)) out.push(x);
  }
  return out;
}

/** Trecho de até 120 caracteres em volta do primeiro termo, com as posições dos termos. */
export function excerpt(plain, query, maxLen = EXCERPT_LENGTH) {
  const text = plain.replace(SPACES_RE, ' ').trim();
  const wanted = terms(query);
  const { folded, map } = foldWithMap(text);
  const toOrig = (i) => (map ? (i < map.length ? map[i] : text.length) : i);
  let first = -1;
  for (const t of wanted) {
    const i = folded.indexOf(t);
    if (i !== -1 && (first === -1 || i < first)) first = i;
  }
  let start = 0;
  let end = Math.min(text.length, maxLen);
  if (first !== -1) {
    const at = toOrig(first);
    start = Math.max(0, at - 40);
    end = Math.min(text.length, start + maxLen);
  }
  const slice = text.slice(start, end);
  const marks = [];
  const fs = foldWithMap(slice);
  const sOrig = (i) => (fs.map ? (i < fs.map.length ? fs.map[i] : slice.length) : i);
  for (const t of wanted) {
    let from = 0;
    let i;
    while ((i = fs.folded.indexOf(t, from)) !== -1) {
      marks.push([sOrig(i), sOrig(i + t.length)]);
      from = i + t.length;
    }
  }
  marks.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const mk of marks) {
    const last = merged[merged.length - 1];
    if (last && mk[0] <= last[1]) last[1] = Math.max(last[1], mk[1]);
    else merged.push([...mk]);
  }
  const pre = start > 0 ? '…' : '';
  const post = end < text.length ? '…' : '';
  return { text: pre + slice + post, marks: merged.map(([a, b]) => [a + pre.length, b + pre.length]) };
}

/** Algum termo está nos comentários e não está no título nem no resto da nota? (texto em HTML) */
export function inComment(title, main, said, wanted) {
  const hit = (text, ws, t) => (t.includes(' ') ? text.includes(t) : ws.some((w) => w.startsWith(t)));
  const plain = (html) => fold(searchText(html)).replace(SPACES_RE, ' ');
  const c = plain(said);
  const cw = words(c);
  const found = wanted.filter((t) => hit(c, cw, t));
  if (!found.length) return false;
  const m = `${fold(title || '')} \u0001 ${plain(main)}`;
  const mw = words(m);
  return found.some((t) => !hit(m, mw, t));
}

/** Os k índices com maior chave (sem ordenar todos): seleção rápida. */
function quickTop(order, keys, k) {
  let lo = 0;
  let hi = order.length - 1;
  const want = k - 1;
  while (lo < hi) {
    const pivot = keys[order[(lo + hi) >>> 1]];
    let i = lo;
    let j = hi;
    while (i <= j) {
      while (keys[order[i]] > pivot) i += 1;
      while (keys[order[j]] < pivot) j -= 1;
      if (i <= j) { const t = order[i]; order[i] = order[j]; order[j] = t; i += 1; j -= 1; }
    }
    if (want <= j) hi = j; else if (want >= i) lo = i; else break;
  }
  return Array.from(order.subarray(0, k));
}

function lowerBound(arr, x) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < x) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Índice: palavra -> documentos. Uma nota alterada ganha um documento novo e o antigo é
 * marcado como morto (compactado de vez em quando), sem custo de remoção nas listas. */
export class SearchIndex {
  constructor() {
    this.docs = [];          // [{id, alive, ...}]
    this.byId = new Map();   // id -> índice do documento vivo
    this.postings = new Map(); // palavra -> [índices]
    this.vocab = [];         // palavras em ordem (busca por prefixo)
    this.dead = 0;
    this.mark = new Int32Array(1024);
    this.gen = 0;
    this.upd = new Float64Array(1024);
    this.live = new Uint8Array(1024);
    this.prefixLists = new Map();
  }

  track(idx, doc) {
    if (idx >= this.upd.length) {
      const n = Math.max(idx + 1, this.upd.length * 2);
      const u = new Float64Array(n); u.set(this.upd); this.upd = u;
      const l = new Uint8Array(n); l.set(this.live); this.live = l;
    }
    this.upd[idx] = doc.updated / 1000;
    this.live[idx] = doc.alive ? 1 : 0;
  }

  get entries() {
    const m = new Map();
    for (const [id, i] of this.byId) m.set(id, this.docs[i]);
    return m;
  }

  get size() {
    return this.byId.size;
  }

  set(raw) {
    // As tarefas e os comentários entram na busca junto do conteúdo.
    const base = raw.tasks && raw.tasks.length ? contentWithTasks(raw) : raw.content;
    const said = commentsHtml(raw);
    const note = base === raw.content && !said ? raw : { ...raw, content: (base || '') + said };
    // Onde os comentários começam, para dizer "em comentário" nos resultados (null: não há nenhum).
    const split = said ? (base || '').length : null;
    const cur = this.byId.has(note.id) ? this.docs[this.byId.get(note.id)] : null;
    if (cur && cur.split === split && cur.title === note.title && cur.content === note.content && cur.updatedAt === note.updatedAt
      && cur.laneId === note.laneId && cur.notebookId === note.notebookId && cur.folderId === note.folderId) return;
    const sameText = cur && cur.content === note.content && cur.title === note.title;
    // Espaços são normalizados só no trecho mostrado (excerpt), não aqui.
    const plain = cur && cur.content === note.content ? cur.plain : searchText(note.content || '');
    const titleF = sameText ? cur.titleF : fold(note.title || '').replace(SPACES_RE, ' ');
    const folded = sameText ? null : fold(plain);
    const doc = {
      id: note.id, title: note.title, content: note.content, plain, titleF, folded: folded === null ? cur.folded : folded,
      updatedAt: note.updatedAt, updated: Date.parse(note.updatedAt) || parseIso(note.updatedAt) || 0,
      laneId: note.laneId, notebookId: note.notebookId, folderId: note.folderId, alive: true, split,
    };
    const idx = this.docs.length;
    if (cur && sameText) {
      // Só status, local ou data mudaram: reaproveita as listas trocando o documento no lugar.
      const at = this.byId.get(note.id);
      this.docs[at] = doc;
      this.track(at, doc);
      return;
    }
    if (cur) { cur.alive = false; this.live[this.byId.get(note.id)] = 0; this.dead += 1; }
    this.docs.push(doc);
    this.track(idx, doc);
    this.byId.set(note.id, idx);
    this.indexWords(idx, words(titleF));
    this.indexWords(idx, words(folded));
    if (this.dead > 5000 && this.dead > this.byId.size * 0.25) this.compact();
  }

  /** Cada palavra entra uma vez por nota (a lista termina com este documento se já entrou);
   * os prefixos de 1 e 2 letras ganham listas prontas, para a busca letra a letra. */
  indexWords(idx, ws) {
    const P = this.prefixLists;
    for (let k = 0; k < ws.length; k += 1) {
      const w = ws[k];
      let list = this.postings.get(w);
      if (!list) {
        list = [idx];
        this.postings.set(w, list);
        if (this.bulk) this.vocab.push(w); else this.vocab.splice(lowerBound(this.vocab, w), 0, w);
      } else if (list[list.length - 1] === idx) continue;
      else list.push(idx);
      if (!this.prefixReady) continue;
      const p1 = w[0];
      let l1 = P.get(p1);
      if (!l1) { l1 = []; P.set(p1, l1); }
      if (l1[l1.length - 1] !== idx) l1.push(idx);
      if (w.length > 1) {
        const p2 = w.slice(0, 2);
        let l2 = P.get(p2);
        if (!l2) { l2 = []; P.set(p2, l2); }
        if (l2[l2.length - 1] !== idx) l2.push(idx);
      }
    }
  }

  /** Listas por prefixo de 1 e 2 letras, montadas depois do índice (busca letra a letra),
   * em fatias: cada next() trabalha um pouco e devolve done quando terminar. */
  *prefixBuilder(sliceMs = 15) {
    const P = new Map();
    let until = performance.now() + sliceMs;
    for (let d = 0; d < this.docs.length; d += 1) {
      const doc = this.docs[d];
      if (doc.alive) {
        for (const ws of [words(doc.titleF), words(doc.folded)]) {
          for (let k = 0; k < ws.length; k += 1) {
            const w = ws[k];
            for (const key of w.length > 1 ? [w[0], w.slice(0, 2)] : [w[0]]) {
              let l = P.get(key);
              if (!l) { l = []; P.set(key, l); }
              if (l[l.length - 1] !== d) l.push(d);
            }
          }
        }
      }
      if (performance.now() > until) { yield false; until = performance.now() + sliceMs; }
    }
    this.prefixLists = P;
    this.prefixReady = true;
    yield true;
  }

  buildPrefixLists() {
    for (const done of this.prefixBuilder(1e9)) if (done) break;
  }

  /** Texto sem acentos da nota, para conferir frases (calculado só quando preciso). */
  hayOf(d) {
    const doc = this.docs[d];
    if (doc.hay === undefined) doc.hay = `${doc.titleF} \u0001 ${doc.folded}`;
    return doc.hay;
  }

  /** Frase no título ou no texto (sem montar um texto novo). */
  hasPhrase(d, t) {
    const doc = this.docs[d];
    return doc.titleF.includes(t) || doc.folded.includes(t);
  }

  remove(id) {
    if (!this.byId.has(id)) return;
    this.docs[this.byId.get(id)].alive = false;
    this.live[this.byId.get(id)] = 0;
    this.byId.delete(id);
    this.dead += 1;
  }

  build(notes) {
    const keep = new Set();
    // Reconstrução completa: mais rápida que atualizar uma a uma.
    if (!this.byId.size) {
      this.bulk = true;
      for (const n of notes) this.set(n);
      this.bulk = false;
      this.vocab.sort();
      this.buildPrefixLists();
      return;
    }
    for (const n of notes) { this.set(n); keep.add(n.id); }
    for (const id of [...this.byId.keys()]) if (!keep.has(id)) this.remove(id);
  }

  compact() {
    const alive = this.docs.filter((d) => d.alive);
    this.docs = [];
    this.byId = new Map();
    this.postings = new Map();
    this.vocab = [];
    this.dead = 0;
    this.prefixLists = new Map();
    const hadPrefix = this.prefixReady;
    this.prefixReady = false;
    this.bulk = true;
    for (const d of alive) {
      const idx = this.docs.length;
      this.docs.push(d);
      this.track(idx, d);
      this.byId.set(d.id, idx);
      this.indexWords(idx, words(d.titleF));
      this.indexWords(idx, words(d.folded));
    }
    this.bulk = false;
    this.vocab.sort();
    if (hadPrefix) this.buildPrefixLists();
  }

  /** Documentos com alguma palavra que começa com prefix (cada um uma vez). */
  matching(prefix, gen, mark, out) {
    // Prefixos de 1 e 2 letras têm listas prontas (cada nota uma vez, em ordem).
    if (prefix.length <= 2 && this.prefixReady) {
      const list = this.prefixLists.get(prefix);
      if (list) for (let k = 0; k < list.length; k += 1) { const d = list[k]; if (mark[d] !== gen) { mark[d] = gen; out.push(d); } }
      return;
    }
    this.collect(prefix, gen, mark, out);
  }

  collect(prefix, gen, mark, out) {
    let i = lowerBound(this.vocab, prefix);
    while (i < this.vocab.length && this.vocab[i].startsWith(prefix)) {
      const list = this.postings.get(this.vocab[i]);
      for (let k = 0; k < list.length; k += 1) {
        const d = list[k];
        if (mark[d] !== gen) { mark[d] = gen; out.push(d); }
      }
      i += 1;
    }
  }

  /** [{id, score, titleHits, excerpt}] dos melhores primeiro.
   * options: {limit, lanes: Set|null, places: Set|null (ids de caderno/pasta; 'loose' para soltas)} */
  search(query, options = {}) {
    const wanted = terms(query);
    if (!wanted.length) return [];
    const limit = options.limit || MAX_RESULTS;
    const lanes = options.lanes || null;
    const places = options.places || null;
    const size = Math.max(this.docs.length * 2, 1024);
    if (this.mark.length < this.docs.length) this.mark = new Int32Array(size);
    if (!this.counts || this.counts.length < this.docs.length) { this.counts = new Uint8Array(size); this.tcounts = new Uint8Array(size); }
    const counts = this.counts;
    const tcounts = this.tcounts;
    const touched = [];
    for (const t of wanted) {
      this.gen += 1;
      const found = [];
      const parts = t.split(' ');
      if (parts.length === 1) this.matching(t, this.gen, this.mark, found);
      else {
        // frase: candidatos pela palavra mais longa, conferidos no texto
        const longest = parts.reduce((a, b) => (b.length > a.length ? b : a));
        const cand = [];
        this.matching(longest, this.gen, this.mark, cand);
        for (const d of cand) if (this.hasPhrase(d, t)) found.push(d);
      }
      for (let k = 0; k < found.length; k += 1) {
        const d = found[k];
        if (counts[d] === 0) touched.push(d);
        counts[d] += 1;
      }
      this.gen += 1;
    }
    // Termos no título: conferidos só nos candidatos.
    const n = wanted.length;
    const keys = new Float64Array(touched.length);
    const ids = new Int32Array(touched.length);
    let m = 0;
    for (let k = 0; k < touched.length; k += 1) {
      const d = touched[k];
      const h = counts[d];
      counts[d] = 0;
      if (!this.live[d]) continue;
      if (lanes || places) {
        const e = this.docs[d];
        if (lanes && !lanes.has(e.laneId)) continue;
        if (places && !(places.has(e.notebookId) || places.has(e.folderId) || (places.has('loose') && !e.notebookId && !e.folderId))) continue;
      }
      // chave única: acertos e data (maior = melhor)
      keys[m] = h * 4398046511104 + this.upd[d];
      ids[m] = d;
      m += 1;
    }
    // Seleciona os melhores por acertos e data; o título desempata dentro deles.
    const order = new Int32Array(m);
    for (let i = 0; i < m; i += 1) order[i] = i;
    const take = Math.min(m, limit * 4);
    const top = m > take ? quickTop(order, keys, take) : Array.from(order);
    const scored = top.map((i) => {
      const e = this.docs[ids[i]];
      const tw = e.titleWordsCache || (e.titleWordsCache = words(e.titleF));
      let th = 0;
      for (const t of wanted) {
        if (t.includes(' ')) { if (e.titleF.includes(t)) th += 1; } else if (tw.some((w) => w.startsWith(t))) th += 1;
      }
      return { e, score: Math.round(keys[i] / 4398046511104) / n, titleHits: th, updated: e.updated };
    });
    scored.sort((a, b) => b.score - a.score || b.titleHits - a.titleHits || b.updated - a.updated);
    void tcounts;
    return scored.slice(0, limit).map((r) => ({ id: r.e.id, score: r.score, titleHits: r.titleHits, updated: r.updated, excerpt: excerpt(r.e.plain, query), ...(r.e.split !== null && inComment(r.e.title, r.e.content.slice(0, r.e.split), r.e.content.slice(r.e.split), wanted) ? { inComment: true } : {}) }));
  }
}
