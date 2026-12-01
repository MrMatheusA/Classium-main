import { useCallback, useEffect, useState, type ElementType } from 'react';
import { ChevronLeft, ChevronRight, Download, FileText, ImageIcon, Loader2, RotateCw, Utensils, ZoomIn, ZoomOut } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { supabase } from '../../lib/supabase';
import { menuService, ActiveMenuDocument } from '../../services/menuService';
import CardapioDocumentViewer from '../cardapio/CardapioDocumentViewer';
import { Alert, Badge, Card, EmptyState, cx } from '../ui/kit';

/*
 * Portal da Família · Cardápio
 * Mostra os cardápios que a escola do filho publicou no mês (pode ter mais de
 * um: desjejum, lanche, almoço...). Atualiza sozinho quando a escola publica.
 */

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const NOW = new Date();

export function FoodMenuTab() {
  const { student } = usePlatform() as any;

  const [year, setYear] = useState<number>(NOW.getFullYear());
  const [monthIndex, setMonthIndex] = useState<number>(NOW.getMonth());
  const [schoolId, setSchoolId] = useState<string | undefined>(undefined);
  const [docs, setDocs] = useState<ActiveMenuDocument[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);

  // escola do filho selecionado
  useEffect(() => {
    let cancel = false;
    supabase.rpc('classium_family_my_students').then(({ data }) => {
      if (cancel) return;
      const list = Array.isArray(data) ? (data as any[]) : [];
      const child = list.find((c) => c.student_id === student?.id) || list[0];
      setSchoolId(child?.school_id || undefined);
    });
    return () => {
      cancel = true;
    };
  }, [student?.id]);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const list = (await menuService.getMenuDocumentsForMonth(year, monthIndex + 1, schoolId)).filter((d) => d.is_published !== false);
        setDocs(list);
        setActiveId((prev) => (list.some((d) => d.id === prev) ? prev : list[0]?.id || ''));
      } catch (err: any) {
        setDocs([]);
        setError(err?.message || 'Não foi possível carregar o cardápio. Tente de novo.');
      } finally {
        setLoading(false);
      }
    },
    [year, monthIndex, schoolId],
  );

  useEffect(() => {
    load();
    const unsubscribe = menuService.subscribeToMenuChanges(year, monthIndex + 1, () => load(true), schoolId);
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [load, year, monthIndex, schoolId]);

  const active = docs.find((d) => d.id === activeId) || docs[0];
  const isPdf = (d?: ActiveMenuDocument) => !!d && (d.file_type === 'pdf' || (d.file_url || '').toLowerCase().includes('.pdf'));
  const period = `${MONTHS[monthIndex].toLowerCase()} de ${year}`;

  const resetView = () => {
    setZoom(100);
    setRotation(0);
  };

  return (
    <div className="space-y-5 text-left">
      <Card>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl text-[var(--accent)]" style={{ background: 'var(--accent-soft)' }}>
              <Utensils className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[20px] font-semibold text-[var(--text-heading)]">Cardápio da escola</h2>
              <p className="text-[13px] text-[var(--text-muted)]">Publicado pela escola. Atualiza sozinho quando sair um novo.</p>
            </div>
          </div>
          <div className="inline-flex w-max items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg-card-alt)] p-1">
            <RoundBtn label="Ano anterior" onClick={() => setYear((y) => y - 1)} icon={ChevronLeft} />
            <span className="px-2 text-[14px] font-semibold tabular-nums text-[var(--text-heading)]">{year}</span>
            <RoundBtn label="Próximo ano" onClick={() => setYear((y) => y + 1)} icon={ChevronRight} />
          </div>
        </div>

        <div role="radiogroup" aria-label="Mês" className="-mx-1 mt-4 flex gap-1 overflow-x-auto border-t border-[var(--border)] px-1 pt-4">
          {MONTHS.map((m, i) => {
            const on = i === monthIndex;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setMonthIndex(i);
                  resetView();
                }}
                className={cx('h-9 shrink-0 rounded-full px-3 text-[13px] font-semibold transition-colors', on ? '' : 'text-[var(--text-muted)] hover:bg-[var(--bg-card-alt)] hover:text-[var(--text-heading)]')}
                style={on ? { background: 'var(--accent)', color: 'var(--accent-fg)' } : undefined}
              >
                {m.slice(0, 3)}
              </button>
            );
          })}
        </div>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      <Card padded={false} className="overflow-hidden">
        {loading ? (
          <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
            <Loader2 className="h-7 w-7 animate-spin" style={{ color: 'var(--accent)' }} />
            <span className="text-[13px]">Carregando o cardápio de {period}…</span>
          </div>
        ) : !active ? (
          <div className="p-6">
            <EmptyState icon={Utensils} title={`Nenhum cardápio em ${period}`} text="Quando a escola publicar, ele aparece aqui na hora." />
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row">
            {docs.length > 1 && (
              <aside className="flex gap-2 overflow-x-auto border-b border-[var(--border)] p-3 lg:w-56 lg:flex-col lg:overflow-y-auto lg:border-b-0 lg:border-r">
                {docs.map((d) => {
                  const on = d.id === active.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setActiveId(d.id);
                        resetView();
                      }}
                      aria-pressed={on}
                      className={cx(
                        'flex min-w-[160px] items-center gap-2 rounded-xl border p-2 text-left transition-colors lg:min-w-0',
                        on ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)] hover:border-[var(--accent)]',
                      )}
                    >
                      {d.thumbnail_url || !isPdf(d) ? (
                        <img src={d.thumbnail_url || d.file_url} alt="" className="h-12 w-10 shrink-0 rounded-md border border-[var(--border)] object-cover" />
                      ) : (
                        <span className="flex h-12 w-10 shrink-0 items-center justify-center rounded-md border border-[var(--border)] text-[var(--text-muted)]">
                          <FileText className="h-4 w-4" />
                        </span>
                      )}
                      <span className="min-w-0 truncate text-[12px] font-medium text-[var(--text-heading)]">{d.title}</span>
                    </button>
                  );
                })}
              </aside>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--accent)]" style={{ background: 'var(--accent-soft)' }}>
                    {isPdf(active) ? <FileText className="h-[18px] w-[18px]" /> : <ImageIcon className="h-[18px] w-[18px]" />}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold text-[var(--text-heading)]">{active.title}</p>
                    <p className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-muted)]">
                      {active.published_at && <span>Publicado em {new Date(active.published_at).toLocaleDateString('pt-BR')}</span>}
                      {active.nutritionist_name && (
                        <Badge>
                          {active.nutritionist_name}
                          {active.nutritionist_crn ? ` · ${active.nutritionist_crn}` : ''}
                        </Badge>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <RoundBtn label="Diminuir" icon={ZoomOut} onClick={() => setZoom((z) => Math.max(50, z - 20))} />
                  <button type="button" onClick={resetView} className="h-9 min-w-[56px] rounded-full text-[13px] font-semibold tabular-nums text-[var(--text-heading)] hover:bg-[var(--bg-card-alt)]">
                    {zoom}%
                  </button>
                  <RoundBtn label="Aumentar" icon={ZoomIn} onClick={() => setZoom((z) => Math.min(250, z + 20))} />
                  <RoundBtn label="Girar" icon={RotateCw} onClick={() => setRotation((r) => (r + 90) % 360)} />
                  <a
                    href={active.file_url}
                    target="_blank"
                    rel="noreferrer"
                    download
                    className="ml-1 inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border)] px-3 text-[13px] font-semibold text-[var(--text-heading)] hover:border-[var(--accent)]"
                  >
                    <Download className="h-4 w-4" /> Baixar
                  </a>
                </div>
              </div>
              <div className="flex min-h-[520px] items-center justify-center bg-[var(--bg-card-alt)] p-3">
                <CardapioDocumentViewer
                  fileUrl={active.file_url}
                  fileType={active.file_type || 'pdf'}
                  fileName={active.file_name || active.title}
                  zoom={zoom}
                  rotation={rotation}
                  onZoomChange={setZoom}
                  onRotationChange={setRotation}
                  hideControls={true}
                />
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function RoundBtn({ label, icon: Icon, onClick }: { label: string; icon: ElementType; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-card)] hover:text-[var(--text-heading)]"
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

export default FoodMenuTab;