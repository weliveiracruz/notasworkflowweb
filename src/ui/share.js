// Notas Workflow Web - Enviar por e-mail… e Copiar como texto formatado. A nota vai pela área de
// transferência (títulos, listas e tabelas), porque o link mailto: só leva texto simples e curto.
// A ferramenta nunca envia nada sozinha.

import { announce, announceError } from './announce.js';
import { copyRich } from './clipboard.js';
import { htmlToText } from '../core/markup.js';
import { richHtml, richHeading, richList } from '../core/rich-copy.js';

/** O que vai no e-mail: conteúdo e tarefas por escrito. null se a nota está vazia. */
export function noteForMail(note) {
  const tasks = (note.tasks || []).map((t) => `${t.done ? 'Concluída' : 'Aberta'}: ${t.text}`);
  const text = htmlToText(note.content || '').trim();
  if (!text && !tasks.length) return null;
  return {
    subject: note.title || 'Sem título',
    html: richHtml(note.content || '') + (tasks.length ? richHeading(2, 'Tarefas') + richList(tasks) : ''),
    text: [text, tasks.length ? `Tarefas\n${tasks.map((t) => `- ${t}`).join('\n')}` : ''].filter(Boolean).join('\n\n'),
  };
}

export const mailtoHref = (subject) => `mailto:?subject=${encodeURIComponent(subject)}`;

async function copy(note) {
  const m = noteForMail(note);
  if (!m) { announceError('A nota está vazia. Não há nada para copiar.'); return null; }
  if (!await copyRich(m.html, m.text)) { announceError('O navegador não deixou copiar a nota. O e-mail não foi aberto. Tente de novo.'); return null; }
  return m;
}

export async function copyNoteFlow(note) {
  if (await copy(note)) announce('Nota copiada com a formatação');
}

export async function mailNoteFlow(note) {
  const m = await copy(note);
  if (!m) return;
  announce('Nota copiada. Cole no corpo do e-mail.');
  const a = document.createElement('a');
  a.href = mailtoHref(m.subject);
  a.click();
}
