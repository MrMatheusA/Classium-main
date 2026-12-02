import React, { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { RifaPageData, RifaTicketBaseInfo } from '../../utils/generateRifaPages';
import { qrSvgPath } from '../../utils/qrCode';
import { buildPixPayload } from '../../utils/pixPayload';

/**
 * Lote de rifas para impressão.
 * Medidas em milímetros calculadas para cada papel: cada folha sai com exatamente
 * "rifas por folha" bilhetes, sem cortar nem empurrar bilhete para a folha seguinte.
 * O estilo de impressão vai junto (não depende de outras folhas de estilo).
 */

type Paper = 'a4' | 'a4_landscape' | 'carta' | 'oficio' | 'a5' | 'custom';

interface PrintableRifasBatchProps {
  pages: RifaPageData[];
  rifaInfo: RifaTicketBaseInfo & { pixCity?: string };
  rifasPorFolha: number;
  paperFormat?: Paper;
}

const PAPER: Record<Paper, { w: number; h: number; label: string }> = {
  a4: { w: 210, h: 297, label: 'A4' },
  a4_landscape: { w: 297, h: 210, label: 'A4 deitado' },
  carta: { w: 216, h: 279, label: 'Carta' },
  oficio: { w: 216, h: 330, label: 'Ofício' },
  a5: { w: 148, h: 210, label: 'A5' },
  custom: { w: 210, h: 297, label: 'A4' },
};

const THEMES: Record<string, { bg: string; border: string; accent: string; label: string }> = {
  Solidário: { bg: '#F0FDF4', border: '#6EE7B7', accent: '#047857', label: 'Ação solidária' },
  'Festa Junina': { bg: '#FFFBEB', border: '#FCD34D', accent: '#B45309', label: 'Arraial escolar' },
  'Dia das Mães': { bg: '#FDF2F8', border: '#F9A8D4', accent: '#BE185D', label: 'Dia das Mães' },
  'Dia dos Pais': { bg: '#EFF6FF', border: '#93C5FD', accent: '#1D4ED8', label: 'Dia dos Pais' },
  Natal: { bg: '#FEF2F2', border: '#FCA5A5', accent: '#B91C1C', label: 'Natal solidário' },
  Páscoa: { bg: '#FAF5FF', border: '#D8B4FE', accent: '#7E22CE', label: 'Páscoa' },
  Feiras: { bg: '#F0F9FF', border: '#7DD3FC', accent: '#0369A1', label: 'Feira escolar' },
  Eventos: { bg: '#FBFAF8', border: '#FBBF24', accent: '#B45309', label: 'Evento escolar' },
  Esportes: { bg: '#FFF7ED', border: '#FDBA74', accent: '#C2410C', label: 'Esportes' },
  Campanhas: { bg: '#F0FDFA', border: '#5EEAD4', accent: '#0F766E', label: 'Campanha' },
  Projetos: { bg: '#F8FAFC', border: '#BFDBFE', accent: '#1D4ED8', label: 'Projeto pedagógico' },
  Reuniões: { bg: '#F1F5F9', border: '#CBD5E1', accent: '#334155', label: 'Encontro' },
  Pedagógico: { bg: '#FDFBF7', border: '#FCD34D', accent: '#B45309', label: 'Pedagógico' },
  Segurança: { bg: '#FEFCE8', border: '#FACC15', accent: '#A16207', label: 'Segurança escolar' },
};

const money = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function layoutFor(paper: Paper, perSheet: number) {
  const p = PAPER[paper] || PAPER.a4;
  const landscape = p.w > p.h;
  const n = Math.max(1, perSheet);
  const margin = 8;
  const headerH = 5;
  const footerH = 4;
  const gap = 2;
  let cols = 1;
  if (landscape) cols = n <= 3 ? 1 : n <= 8 ? 2 : 3;
  else if (p.w < 160) cols = 1; // A5
  else cols = n <= 6 ? 1 : n <= 20 ? 2 : 3;
  cols = Math.min(cols, n);
  const rows = Math.ceil(n / cols);
  const usableW = p.w - margin * 2;
  const usableH = p.h - 0.6 - margin * 2 - headerH - footerH - gap * 2;
  const ticketW = (usableW - gap * (cols - 1)) / cols;
  const ticketH = (usableH - gap * (rows - 1)) / rows;
  // escala do texto conforme o tamanho do bilhete
  const scale = Math.max(0.72, Math.min(1.35, Math.min(ticketH / 50, ticketW / 110)));
  return { p, cols, rows, margin, headerH, footerH, gap, ticketW, ticketH, scale };
}

function PixQr({ payload, sizeMm }: { payload: string; sizeMm: number }) {
  const qr = useMemo(() => qrSvgPath(payload), [payload]);
  if (!qr) return null;
  return (
    <svg width={`${sizeMm}mm`} height={`${sizeMm}mm`} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" style={{ display: 'block', background: '#fff' }} aria-label="QR Code Pix">
      <rect width="100%" height="100%" fill="#fff" />
      <path d={qr.d} fill="#000" />
    </svg>
  );
}

export function PrintableRifasBatch({ pages, rifaInfo, rifasPorFolha, paperFormat = 'a4' }: PrintableRifasBatchProps) {
  const info: any = rifaInfo;
  const L = layoutFor(paperFormat, rifasPorFolha);
  const theme = THEMES[info.selectedArtTemplate] || THEMES['Solidário'];
  const digits = Math.max(3, String(info.totalQuantity || 0).length);
  const num = (n: number) => String(n).padStart(digits, '0');
  const school = (info.schoolName || '').trim();
  const pix = useMemo(
    () => (info.pixKey ? buildPixPayload({ key: info.pixKey, name: school || 'ESCOLA', city: info.pixCity, amount: Number(info.value) || 0, txid: info.auditId }) : ''),
    [info.pixKey, school, info.pixCity, info.value, info.auditId],
  );

  if (typeof document === 'undefined') return null;

  const s = L.scale;
  const pt = (v: number) => `${(v * s).toFixed(2)}pt`;
  const qrMm = Math.max(10, Math.min(22, L.ticketH * 0.42));
  const showImage = !!info.logoUrl && L.ticketH >= 34;
  const crop = info.showCropLines !== false;

  const css = `
    #print-area-rifas{display:none}
    @media print{
      @page{size:${L.p.w}mm ${L.p.h}mm;margin:0}
      html,body{margin:0!important;padding:0!important;background:#fff!important}
      body>*:not(#print-area-rifas){display:none!important}
      #print-area-rifas{display:block!important;visibility:visible!important;position:static!important}
      #print-area-rifas *{visibility:visible!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      .crf-page{page-break-after:always;break-after:page}
      .crf-page:last-child{page-break-after:auto;break-after:auto}
    }`;

  return createPortal(
    <div id="print-area-rifas" className="print-area-rifas-root" aria-hidden>
      <style>{css}</style>
      {pages.map((page) => (
        <div
          key={`page-${page.pageNumber}`}
          className="crf-page"
          style={{
            width: `${L.p.w}mm`,
            height: `${L.p.h - 0.6}mm`,
            padding: `${L.margin}mm`,
            boxSizing: 'border-box',
            overflow: 'hidden',
            background: '#fff',
            color: '#101828',
            fontFamily: 'system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif',
            display: 'flex',
            flexDirection: 'column',
            gap: `${L.gap}mm`,
          }}
        >
          <div style={{ height: `${L.headerH}mm`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '7pt', color: '#667085', borderBottom: '0.2mm solid #D0D5DD' }}>
            <span style={{ fontWeight: 700 }}>{school || info.title}</span>
            <span>
              Folha {page.pageNumber} de {page.totalPages} · bilhetes {page.startTicketFormatted} a {page.endTicketFormatted}
            </span>
          </div>

          <div
            style={{
              flex: 1,
              display: 'grid',
              gridTemplateColumns: `repeat(${L.cols}, ${L.ticketW}mm)`,
              gridAutoRows: `${L.ticketH}mm`,
              gap: `${L.gap}mm`,
              alignContent: 'start',
            }}
          >
            {page.tickets.map((t) => {
              const n = num(t);
              return (
                <div
                  key={t}
                  style={{
                    boxSizing: 'border-box',
                    height: `${L.ticketH}mm`,
                    border: crop ? '0.25mm dashed #98A2B3' : `0.3mm solid ${theme.border}`,
                    borderRadius: crop ? 0 : '2mm',
                    background: theme.bg,
                    display: 'flex',
                    overflow: 'hidden',
                    breakInside: 'avoid',
                    pageBreakInside: 'avoid',
                  }}
                >
                  {/* canhoto */}
                  <div
                    style={{
                      width: '31%',
                      padding: '1.8mm',
                      borderRight: '0.3mm dashed #667085',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      background: '#fff',
                      boxSizing: 'border-box',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: pt(6.5), fontWeight: 800 }}>
                        <span style={{ letterSpacing: '0.04em' }}>CANHOTO</span>
                        <span style={{ fontFamily: 'ui-monospace,Menlo,monospace', fontSize: pt(9) }}>Nº {n}</span>
                      </div>
                      <div style={{ marginTop: '1mm', fontSize: pt(6), lineHeight: 1.9, color: '#344054' }}>
                        <div>Nome: ____________________</div>
                        <div>Telefone: _________________</div>
                        <div>Vendedor: _________________</div>
                      </div>
                    </div>
                    <div style={{ fontSize: pt(6), color: '#475467', borderTop: '0.2mm solid #D0D5DD', paddingTop: '0.8mm' }}>
                      <div style={{ fontWeight: 700, color: '#101828' }}>{money(info.value)}</div>
                      {info.auditId && <div>Controle: {info.auditId}</div>}
                    </div>
                  </div>

                  {/* bilhete */}
                  <div style={{ flex: 1, padding: '1.8mm 2.2mm', display: 'flex', gap: '2mm', minWidth: 0, boxSizing: 'border-box' }}>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1.5mm', alignItems: 'flex-start' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: pt(5.8), fontWeight: 800, letterSpacing: '0.06em', color: theme.accent, textTransform: 'uppercase' }}>{theme.label}</div>
                            <div style={{ fontSize: pt(9), fontWeight: 800, lineHeight: 1.15, marginTop: '0.4mm', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' } as React.CSSProperties}>{info.title}</div>
                            {school && <div style={{ fontSize: pt(6.2), color: '#475467', marginTop: '0.3mm', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{school}</div>}
                          </div>
                          <span style={{ background: '#101828', color: '#fff', fontFamily: 'ui-monospace,Menlo,monospace', fontWeight: 800, fontSize: pt(9), padding: '0.6mm 1.6mm', borderRadius: '1mm', whiteSpace: 'nowrap' }}>Nº {n}</span>
                        </div>
                        {info.text && L.ticketH >= 30 && L.ticketW >= 80 && (
                          <div style={{ fontSize: pt(6.3), color: '#344054', lineHeight: 1.35, marginTop: '1mm', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: L.ticketH >= 55 ? 4 : 2, WebkitBoxOrient: 'vertical' } as React.CSSProperties}>{info.text}</div>
                        )}
                      </div>
                      <div style={{ fontSize: pt(6.6), marginTop: '1mm' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '2mm', background: '#fff', border: `0.25mm solid ${theme.border}`, borderRadius: '1mm', padding: '0.8mm 1.4mm', fontWeight: 700 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Prêmio: {info.prize}</span>
                          <span style={{ whiteSpace: 'nowrap' }}>{money(info.value)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '2mm', marginTop: '0.6mm', color: '#475467', fontSize: pt(6) }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Sorteio: {info.date}</span>
                          {info.sponsors && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Apoio: {info.sponsors}</span>}
                        </div>
                      </div>
                    </div>
                    {(pix || showImage) && (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.8mm', flexShrink: 0 }}>
                        {showImage && !pix && <img src={info.logoUrl} alt="" style={{ width: `${qrMm}mm`, height: `${qrMm}mm`, objectFit: 'cover', borderRadius: '1.5mm' }} />}
                        {pix && (
                          <>
                            <PixQr payload={pix} sizeMm={qrMm} />
                            <span style={{ fontSize: pt(5.5), fontWeight: 700, color: '#344054' }}>Pague com Pix</span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ height: `${L.footerH}mm`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '6.5pt', color: '#98A2B3', borderTop: '0.2mm solid #EAECF0' }}>
            <span>{crop ? 'Recorte nas linhas tracejadas' : ''}</span>
            <span>
              {PAPER[paperFormat]?.label || 'A4'} · {rifasPorFolha} por folha
            </span>
          </div>
        </div>
      ))}
    </div>,
    document.body,
  );
}

export default PrintableRifasBatch;