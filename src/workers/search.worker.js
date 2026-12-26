// Notas Workflow Web - índice de busca num Web Worker: a digitação nunca trava.
// O índice é montado em lotes; uma busca feita antes de terminar recebe os resultados do
// que já foi indexado mais uma varredura simples do resto, marcada como parcial.
import { SearchIndex, terms, fold, searchText, excerpt, inComment } from '../core/search.js';
import { commentsHtml } from '../core/comments.js';
import { contentWithTasks } from '../core/model.js';

let index = new SearchIndex();
let pending = [];
let building = false;
let buildStart = 0;
const queue = [];
// Ceder a vez sem o atraso mínimo do setTimeout (4 ms a cada volta).
const channel = new MessageChannel();
let resume = null;
channel.port1.onmessage = () => { const f = resume; resume = null; if (f) f(); };
const soon = (f) => { resume = f; channel.port2.postMessage(0); };

function scanPending(q, limit) {
  const wanted = terms(q);
  if (!wanted.length) return [];
  const out = [];
  for (const n of pending) {
    const said = commentsHtml(n);
    const plain = searchText(contentWithTasks(n) + said);
    const hay = `${fold(n.title)} ${fold(plain)}`;
    let hits = 0;
    for (const t of wanted) if (hay.includes(t)) hits += 1;
    if (hits) out.push({ id: n.id, score: hits / wanted.length, titleHits: 0, updatedAt: n.updatedAt, plain, inComment: Boolean(said) && inComment(n.title, contentWithTasks(n), said, wanted) });
  }
  out.sort((a, b) => b.score - a.score || (b.updatedAt > a.updatedAt ? 1 : -1));
  return out.slice(0, limit).map((r) => ({ id: r.id, score: r.score, titleHits: 0, excerpt: excerpt(r.plain, q), ...(r.inComment ? { inComment: true } : {}) }));
}

function runQuery(msg) {
  const t = performance.now();
  const opts = { limit: msg.limit };
  if (msg.lanes) opts.lanes = new Set(msg.lanes);
  if (msg.places) opts.places = new Set(msg.places);
  let results = index.search(msg.q, opts);
  const partial = building;
  if (building && pending.length) {
    const extra = scanPending(msg.q, msg.limit || 100).filter((r) => !opts.lanes || pending.find((n) => n.id === r.id && opts.lanes.has(n.laneId)));
    results = [...results, ...extra].sort((a, b) => b.score - a.score).slice(0, msg.limit || 100);
  }
  self.postMessage({ type: 'result', id: msg.id, results, ms: performance.now() - t, partial });
}

function step() {
  const until = performance.now() + 50;
  index.bulk = true;
  while (pending.length && performance.now() < until) {
    const batch = pending.splice(0, 500);
    for (const n of batch) index.set(n);
  }
  index.bulk = false;
  if (pending.length) { soon(step); return; }
  index.vocab.sort();
  building = false;
  self.postMessage({ type: 'built', ms: performance.now() - buildStart, size: index.size });
  while (queue.length) handle(queue.shift());
  const gen = index.prefixBuilder(6);
  const more = () => {
    if (building) return;
    const r = gen.next();
    if (!r.done && !r.value) setTimeout(more, 0);
  };
  setTimeout(more, 0);
}


function handle(msg) {
  if (msg.type === 'set') { for (const n of msg.notes) index.set(n); return; }
  if (msg.type === 'remove') { for (const id of msg.ids) index.remove(id); return; }
  if (msg.type === 'query') runQuery(msg);
}

self.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type === 'build') {
    index = new SearchIndex();
    pending = msg.notes.slice();
    building = true;
    buildStart = performance.now();
    queue.length = 0;
    step();
    return;
  }
  // Durante a montagem, só a busca é respondida na hora; mudanças esperam o fim.
  if (building && msg.type !== 'query') { queue.push(msg); return; }
  handle(msg);
};
