// Notas Workflow Web - links entre notas (sem DOM). No .md, um link comum do Markdown com o id:
// [Reunião de kickoff](nota:id-da-nota). Na memória, <a href="nota:id">. Só este endereço existe:
// links da internet, javascript: e qualquer outro nunca viram link.

export const LINK_RE = /\[((?:\\.|[^\]\\\n])+)\]\(nota:([A-Za-z0-9_-]{1,64})\)/g;
const HREF_RE = /^nota:([A-Za-z0-9_-]{1,64})$/;

/** Id da nota de um endereço nota:…, ou null. */
export function linkTarget(href) {
  const m = HREF_RE.exec(typeof href === 'string' ? href : '');
  return m ? m[1] : null;
}
export const escapeLinkText = (t) => String(t).replace(/[\\[\]]/g, '\\$&');
export const unescapeLinkText = (t) => String(t).replace(/\\([\\[\]])/g, '$1');
export const noteLinkMd = (id, text) => `[${escapeLinkText(String(text).replace(/\s*\n\s*/g, ' ').trim() || 'Nota')}](nota:${id})`;

const cache = new WeakMap();
const CONTENT_RE = /<a href="nota:([A-Za-z0-9_-]{1,64})">/g;
const NONE = [];
/** Ids das notas citadas por esta, sem repetir, na ordem do texto. Guardado por versão da nota. */
export function linksOf(note) {
  if (!note) return NONE;
  let ids = cache.get(note);
  if (!ids) {
    const content = note.content || '';
    ids = !content.includes('"nota:') ? NONE : [...new Set([...content.matchAll(CONTENT_RE)].map((m) => m[1]))];
    cache.set(note, ids);
  }
  return ids;
}

/** Notas que citam esta. */
export const citedBy = (notes, id) => notes.filter((n) => n.id !== id && linksOf(n).includes(id));

/** Tira os links para uma nota, deixando o texto deles. */
export function unlink(md, id) {
  return md.replace(LINK_RE, (whole, text, target) => (target === id ? unescapeLinkText(text) : whole));
}
