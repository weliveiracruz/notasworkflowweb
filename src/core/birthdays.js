// Notas Workflow Web - aniversário das pessoas (sem DOM). Só dia e mês, "10/03": o ano nunca é
// guardado, para a ferramenta não mostrar a idade de ninguém. As datas usadas são as do computador.

import { daysBetween } from './model.js';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const WEEK = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const fold = (s) => s.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const two = (n) => String(n).padStart(2, '0');
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/** "10/3", "10-03", "10 de março" (com ou sem ano) → "10/03"; '' quando não é uma data. */
export function cleanBirthday(value) {
  const t = fold(String(value === null || value === undefined ? '' : value)).trim();
  let m = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(?:\d{2}|\d{4}))?$/.exec(t);
  let month = m ? Number(m[2]) : 0;
  if (!m) {
    m = /^(\d{1,2})[ºo°]?\s+(?:de\s+)?([a-z]{3,9})\.?(?:\s+(?:de\s+)?\d{4})?$/.exec(t);
    if (m) { const hits = MONTHS.filter((x) => fold(x) === m[2] || fold(x).slice(0, 3) === m[2]); month = hits.length ? MONTHS.indexOf(hits[0]) + 1 : 0; }
  }
  const day = m ? Number(m[1]) : 0;
  return month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN[month - 1] ? `${two(day)}/${two(month)}` : '';
}

/** "10/03" → "10 de março". */
export function birthdayLong(b) {
  const v = cleanBirthday(b);
  if (!v) return '';
  const [d, m] = v.split('/').map(Number);
  return `${d === 1 ? '1º' : d} de ${MONTHS[m - 1]}`;
}

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** O dia do aniversário naquele ano: "2027-03-10". 29/02 vale 28/02 nos anos comuns. */
export function birthdayIn(b, year) {
  const [d, m] = b.split('/').map(Number);
  return `${year}-${two(m)}-${two(m === 2 && d === 29 && !isLeap(year) ? 28 : d)}`;
}

const weekday = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const withDate = (p) => Boolean(p.birthday && !p.archivedAt);

/** O que identifica um lembrete descartado: a pessoa e o dia (a data mudou ou o ano virou: é outro). */
export const reminderKey = (r) => `${r.person.id}|${r.day}`;

/**
 * Lembretes de hoje ("AAAA-MM-DD"): da véspera até o próprio dia. Domingo e segunda-feira, desde a
 * sexta-feira de antes. dismissed: chaves já descartadas. Devolve [{person, day, left}], em ordem.
 */
export function birthdayReminders(people, today, dismissed = []) {
  const gone = new Set(dismissed);
  const year = Number(today.slice(0, 4));
  const out = [];
  for (const person of people.filter(withDate)) {
    for (const y of [year, year + 1]) {
      const day = birthdayIn(person.birthday, y);
      const left = daysBetween(today, day);
      const w = weekday(day);
      if (left < 0 || left > (w === 0 ? 2 : w === 1 ? 3 : 1)) continue;
      const r = { person, day, left };
      if (!gone.has(reminderKey(r))) out.push(r);
      break;
    }
  }
  return out.sort((a, b) => a.left - b.left || collator.compare(a.person.name, b.person.name));
}

/** "Amanhã, 10 de março, é aniversário de " (o nome vem depois, como link). */
export function reminderLead(r) {
  const [, m, d] = r.day.split('-');
  const when = r.left === 0 ? 'Hoje' : r.left === 1 ? 'Amanhã' : WEEK[weekday(r.day)].replace(/^./, (c) => c.toLocaleUpperCase('pt-BR'));
  return `${when}, ${birthdayLong(`${d}/${m}`)}, é aniversário de `;
}

/** Chaves descartadas que ainda servem (as de dias que já passaram saem). */
export const pruneDismissed = (list, today) => (Array.isArray(list) ? list : []).filter((k) => typeof k === 'string' && k.slice(k.lastIndexOf('|') + 1) >= today);

/** Aniversariantes ativos do mês de hoje, na ordem do dia: [{person, day, date: "10/03", today}]. */
export function birthdaysOfMonth(people, today) {
  const year = Number(today.slice(0, 4));
  return people.filter(withDate).map((person) => ({ person, day: birthdayIn(person.birthday, year) }))
    .filter((x) => x.day.slice(0, 7) === today.slice(0, 7))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : collator.compare(a.person.name, b.person.name)))
    .map((x) => ({ ...x, date: `${x.day.slice(8)}/${x.day.slice(5, 7)}`, today: x.day === today }));
}
