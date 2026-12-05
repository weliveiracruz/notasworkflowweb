// Notas Workflow Web - datas no formato brasileiro, horário local, 24 horas.

import { parseIso } from './model.js';

const pad = (n) => String(n).padStart(2, '0');

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "05/12/2026" */
export function formatDate(iso) {
  const t = parseIso(iso);
  if (t === null) return '';
  const d = new Date(t);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** "14:07" */
export function formatTime(iso) {
  const t = parseIso(iso);
  if (t === null) return '';
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Sempre com a data completa: "05/12/2026 às 14:07". */
export function formatFullDateTime(iso) {
  const t = parseIso(iso);
  if (t === null) return '';
  return `${formatDate(iso)} às ${formatTime(iso)}`;
}

/** "hoje às 14:07", "ontem às 09:15" ou "05/12/2026 às 14:07". */
export function formatDateTime(iso, now = Date.now()) {
  const t = parseIso(iso);
  if (t === null) return '';
  const d = new Date(t);
  const today = new Date(now);
  const yesterday = new Date(now - 86400000);
  let day = formatDate(iso);
  if (sameDay(d, today)) day = 'hoje';
  else if (sameDay(d, yesterday)) day = 'ontem';
  return `${day} às ${formatTime(iso)}`;
}

/** "Atualizada hoje às 14:07" / "Atualizada em 05/12/2026 às 14:07". */
export function updatedLabel(iso, now = Date.now(), word = 'Atualizada') {
  const txt = formatDateTime(iso, now);
  if (!txt) return '';
  return /^(hoje|ontem)/.test(txt) ? `${word} ${txt}` : `${word} em ${txt}`;
}
