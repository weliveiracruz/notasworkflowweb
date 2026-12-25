// Enviar por e-mail (EML-*).
import test from 'node:test';
import assert from 'node:assert/strict';
import { noteForMail, mailtoHref } from '../../src/ui/share.js';
import { textToHtml } from '../../src/core/markup.js';

test('EML-01 conteúdo formatado com estilo em cada marca e tarefas por escrito; sem status, local, etiquetas e vencimento', () => {
  const m = noteForMail({ title: 'Ata & decisões', content: textToHtml('## Decisões\n\n- um\n- dois\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n**forte** <b>'), tasks: [{ text: 'Ligar <hoje>', done: true }, { text: 'Escrever', done: false }], laneId: 'blocked', dueDate: '2026-12-24', tags: ['sigilo'] });
  assert.match(m.html, /<h2 style="[^"]+">Decisões<\/h2>/);
  assert.match(m.html, /<ul style="[^"]+"><li>um<\/li><li>dois<\/li><\/ul>/);
  assert.match(m.html, /<th scope="col" style="[^"]+">A<\/th>/);
  assert.match(m.html, /<strong>forte<\/strong>/);
  assert.match(m.html, /<li>Concluída: Ligar &lt;hoje&gt;<\/li><li>Aberta: Escrever<\/li>/);
  assert.doesNotMatch(m.html, /Bloqueado|sigilo|2026|class=|<style/);
  assert.match(m.text, /Tarefas\n- Concluída: Ligar <hoje>\n- Aberta: Escrever$/);
});

test('EML-02 assunto com acentos e & chega inteiro; nota vazia não vai', () => {
  assert.equal(new URL(mailtoHref('Ação & reação? 100%')).searchParams.get('subject'), 'Ação & reação? 100%');
  assert.equal(noteForMail({ title: 'x', content: '<p> </p>', tasks: [] }), null);
});
