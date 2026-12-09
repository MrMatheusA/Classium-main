/**
 * Imprime / salva em PDF um trecho da tela com TODAS as páginas.
 *
 * window.print() direto imprime a tela inteira: um modal com rolagem sai cortado
 * na primeira página. Aqui o conteúdo vai para um documento separado, sem limite
 * de altura, com os mesmos estilos do sistema.
 */
export function printElement(el: HTMLElement | null, title = 'Documento') {
  if (!el || typeof document === 'undefined') return;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    window.print();
    return;
  }

  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .filter((n) => !(n.textContent || '').includes('#print-area-rifas'))
    .map((n) => n.outerHTML)
    .join('\n');
  const safeTitle = title.replace(/[<>&"]/g, '');

  doc.open();
  doc.write(`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${safeTitle}</title>
<base href="${document.baseURI}" />
${styles}
<style>
  @page { size: A4; margin: 14mm 12mm; }
  html, body { background: #fff !important; color: #0f172a; height: auto !important; overflow: visible !important; margin: 0; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .classium-print-root { max-height: none !important; height: auto !important; overflow: visible !important; padding: 0 !important; }
  .classium-print-root > * { break-inside: avoid; page-break-inside: avoid; }
  .classium-print-root .print-allow-break { break-inside: auto; page-break-inside: auto; }
  .no-print { display: none !important; }
</style>
</head>
<body><div class="classium-print-root">${el.innerHTML}</div></body>
</html>`);
  doc.close();

  let printed = false;
  const go = () => {
    if (printed) return;
    printed = true;
    const w = iframe.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
    // remove depois que a janela de impressão fechar
    window.setTimeout(() => iframe.remove(), 60000);
    w.addEventListener?.('afterprint', () => window.setTimeout(() => iframe.remove(), 300));
  };
  iframe.onload = () => window.setTimeout(go, 150);
  // se os estilos demorarem, imprime mesmo assim
  window.setTimeout(go, 1500);
}