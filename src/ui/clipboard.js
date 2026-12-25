// Notas Workflow Web - copia HTML e texto simples juntos: o Word e o Outlook usam o HTML; os
// outros programas, o texto. Devolve false quando o navegador não deixa copiar.

export async function copyRich(html, text) {
  try {
    if (navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      })]);
      return true;
    }
  } catch { /* tenta do outro jeito */ }
  // Sem a API nova (ou sem permissão): o comando de copiar, com o conteúdo posto no evento.
  let done = false;
  const put = (e) => { e.preventDefault(); e.clipboardData.setData('text/html', html); e.clipboardData.setData('text/plain', text); done = true; };
  document.addEventListener('copy', put, { capture: true, once: true });
  try { done = document.execCommand('copy') && done; } catch { done = false; }
  document.removeEventListener('copy', put, { capture: true });
  return done;
}
