import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, Clock, Eye, FileText, MessageSquare, Printer, RefreshCw, Search, Undo2, User } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { resolveOrgId, isUuid } from '../../services/tenant';
import {
  activityReviewService,
  ACTIVITY_REVIEW_LABEL,
  type ActivityForReview,
  type ActivityReviewStatus,
} from '../../services/activities/activityReview.service.ts';
import { exportToWord } from '../studio/ExportManager';
import { printElement } from '../../utils/printElement';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';
import { MetricStrip, Segmented } from '../ui/ModuleParts';

type Filter = 'enviada' | 'aprovada' | 'devolvida' | 'all';

const TONE: Record<ActivityReviewStatus, 'warning' | 'success' | 'danger'> = {
  enviada: 'warning',
  aprovada: 'success',
  devolvida: 'danger',
};

const fmtDate = (d?: string | null) =>
  d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

/**
 * Atividades e Provas (Pedagógico): o professor envia pelo Estúdio do Portal Docente,
 * a coordenação analisa, aprova ou devolve com orientações. O professor é avisado no portal.
 */
export function AtividadesProvasTab({ organizationId }: { organizationId?: string | null }) {
  const [orgId, setOrgId] = useState<string | null>(isUuid(organizationId || '') ? (organizationId as string) : null);
  const [items, setItems] = useState<ActivityForReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('enviada');
  const [search, setSearch] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('all');

  const [selected, setSelected] = useState<ActivityForReview | null>(null);
  const [withAnswers, setWithAnswers] = useState(true);
  const [returnOpen, setReturnOpen] = useState(false);
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null);
  const printRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!orgId) resolveOrgId(organizationId || undefined).then((id) => id && setOrgId(id));
  }, [organizationId, orgId]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    const r = await activityReviewService.list(orgId);
    setError(r.error || null);
    setItems(r.items);
    setLoading(false);
  }, [orgId]);

  useEffect(() => {
    if (!orgId) return;
    load();
    const ch = supabase
      .channel(`activities-review-${orgId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'activities', filter: `organization_id=eq.${orgId}` }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [orgId, load]);

  const stats = useMemo(
    () => ({
      total: items.length,
      enviada: items.filter((i) => i.review_status === 'enviada').length,
      aprovada: items.filter((i) => i.review_status === 'aprovada').length,
      devolvida: items.filter((i) => i.review_status === 'devolvida').length,
    }),
    [items],
  );

  const teachers = useMemo(
    () => [...new Set(items.map((i) => i.teacher_display).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [items],
  );

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        (filter === 'all' || i.review_status === filter) &&
        (teacherFilter === 'all' || i.teacher_display === teacherFilter) &&
        (!q || [i.title, i.subject, i.grade, i.topic, i.class_name, i.teacher_display, i.bncc_code].some((v) => (v || '').toLowerCase().includes(q))),
    );
  }, [items, filter, teacherFilter, search]);

  const openItem = (i: ActivityForReview) => {
    setSelected(i);
    setWithAnswers(true);
    setActionError(null);
    setComments('');
  };

  const decide = async (status: 'aprovada' | 'devolvida') => {
    if (!selected) return;
    if (status === 'devolvida' && !comments.trim()) {
      setActionError('Escreva as orientações para o professor.');
      return;
    }
    setBusy(true);
    setActionError(null);
    const r = await activityReviewService.review(selected.id, status, comments.trim() || undefined);
    setBusy(false);
    if (!r.success) {
      setActionError(r.error || 'Não foi possível concluir.');
      return;
    }
    setReturnOpen(false);
    setSelected(null);
    setComments('');
    setToast({
      text:
        status === 'aprovada'
          ? `Atividade aprovada.${r.notified ? ' O professor recebeu o aviso no portal.' : ''}`
          : `Atividade devolvida com as orientações.${r.notified ? ' O professor recebeu o aviso no portal.' : ''}`,
      tone: 'success',
    });
    load();
  };

  const questions: any[] = selected?.document_payload?.questions || [];

  return (
    <div className="space-y-6 text-left">
      {toast && (
        <Alert tone={toast.tone} action={<Button size="sm" variant="ghost" onClick={() => setToast(null)}>Fechar</Button>}>
          {toast.text}
        </Alert>
      )}

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <BookOpen className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[17px] font-semibold text-[var(--text-heading)]">Atividades e provas</h2>
              <p className="text-[13px] text-[var(--text-muted)]">
                Enviadas pelos professores pelo Estúdio do Portal Docente para análise. Aprove ou devolva com orientações.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Atualizar"
            onClick={load}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-heading)]"
          >
            <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
          </button>
        </div>
      </Card>

      <MetricStrip
        items={[
          { label: 'Recebidas', value: stats.total, icon: FileText },
          { label: 'Aguardando análise', value: stats.enviada, icon: Clock, tone: stats.enviada ? 'warning' : 'neutral' },
          { label: 'Aprovadas', value: stats.aprovada, icon: CheckCircle2, tone: 'success' },
          { label: 'Devolvidas', value: stats.devolvida, icon: Undo2, tone: stats.devolvida ? 'danger' : 'neutral' },
        ]}
      />

      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <Segmented
            label="Situação"
            value={filter}
            onChange={(v: Filter) => setFilter(v)}
            items={[
              { id: 'enviada', label: 'Aguardando', count: stats.enviada },
              { id: 'aprovada', label: 'Aprovadas', count: stats.aprovada },
              { id: 'devolvida', label: 'Devolvidas', count: stats.devolvida },
              { id: 'all', label: 'Todas', count: stats.total },
            ]}
          />
          <div className="flex flex-wrap gap-2">
            {teachers.length > 1 && (
              <select aria-label="Professor" value={teacherFilter} onChange={(e) => setTeacherFilter(e.target.value)} className={cx(inputCls, 'h-10 !w-auto py-0')}>
                <option value="all">Todos os professores</option>
                {teachers.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Título, disciplina, turma ou BNCC"
                aria-label="Buscar"
                className={cx(inputCls, 'h-10 !w-64 pl-9')}
              />
            </div>
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      {loading && items.length === 0 ? (
        <Skeleton className="h-48" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={filter === 'enviada' ? 'Nenhuma atividade aguardando análise' : 'Nenhuma atividade neste filtro'}
          text="No Portal Docente, o professor abre o Estúdio e clica em “Enviar ao pedagógico”. A atividade aparece aqui na hora."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((a) => (
            <Card key={a.id} className="flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={TONE[a.review_status]}>{ACTIVITY_REVIEW_LABEL[a.review_status]}</Badge>
                  {a.doc_type && <Badge>{a.doc_type}</Badge>}
                </div>
                <p className="text-[15px] font-semibold leading-snug text-[var(--text-heading)]">{a.title}</p>
                <p className="text-[13px] text-[var(--text-muted)]">
                  {[a.subject, a.grade, a.class_name].filter(Boolean).join(' · ')}
                </p>
                <p className="flex items-center gap-1.5 text-[13px] text-[var(--text-body)]">
                  <User className="h-3.5 w-3.5" /> {a.teacher_display || 'Professor'}
                </p>
                {a.review_note && (
                  <p className="flex items-start gap-1.5 rounded-xl bg-[var(--bg-card-alt)] px-3 py-2 text-[12px] text-[var(--text-body)]">
                    <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {a.review_note}
                  </p>
                )}
                {a.review_status === 'devolvida' && a.review_comments && (
                  <p className="rounded-xl bg-[#FDECEC] px-3 py-2 text-[12px] text-[#8A1C13]">Orientação: {a.review_comments}</p>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                <span className="text-[11px] text-[var(--text-muted)]">Enviada em {fmtDate(a.submitted_at)}</span>
                <Button size="sm" icon={Eye} onClick={() => openItem(a)}>
                  {a.review_status === 'enviada' ? 'Analisar' : 'Abrir'}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={!!selected}
        onClose={() => !busy && setSelected(null)}
        size="lg"
        title={selected?.title || ''}
        subtitle={selected ? [selected.subject, selected.grade, selected.class_name, selected.teacher_display && `Prof. ${selected.teacher_display}`].filter(Boolean).join(' · ') : ''}
        footer={
          selected && (
            <>
              <Button variant="secondary" icon={Printer} onClick={() => printElement(printRef.current, selected.title)}>
                Imprimir / PDF
              </Button>
              {selected.document_payload && (
                <Button variant="ghost" icon={FileText} onClick={() => exportToWord(selected.document_payload, withAnswers)}>
                  Word
                </Button>
              )}
              {selected.review_status !== 'devolvida' && (
                <Button variant="danger" icon={Undo2} disabled={busy} onClick={() => setReturnOpen(true)}>
                  Devolver
                </Button>
              )}
              {selected.review_status !== 'aprovada' && (
                <Button icon={CheckCircle2} loading={busy && !returnOpen} onClick={() => decide('aprovada')}>
                  Aprovar
                </Button>
              )}
            </>
          )
        }
      >
        {selected && (
          <div className="space-y-4">
            {actionError && !returnOpen && <Alert tone="danger">{actionError}</Alert>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={TONE[selected.review_status]}>{ACTIVITY_REVIEW_LABEL[selected.review_status]}</Badge>
                {selected.reviewed_by_name && selected.review_status !== 'enviada' && (
                  <span className="text-[12px] text-[var(--text-muted)]">
                    por {selected.reviewed_by_name} em {fmtDate(selected.reviewed_at)}
                  </span>
                )}
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-[var(--text-body)]">
                <input type="checkbox" checked={withAnswers} onChange={(e) => setWithAnswers(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
                Mostrar gabarito
              </label>
            </div>

            <div ref={printRef} className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-5 text-[#0f172a]">
              <div className="border-b border-slate-200 pb-3">
                <p className="text-[15px] font-bold">{selected.header_data?.schoolName || ''}</p>
                <p className="text-[16px] font-semibold">{selected.title}</p>
                <p className="mt-1 text-[12px] text-slate-600">
                  {[
                    selected.subject && `Disciplina: ${selected.subject}`,
                    selected.grade && `Ano: ${selected.grade}`,
                    selected.class_name && `Turma: ${selected.class_name}`,
                    selected.teacher_display && `Professor(a): ${selected.teacher_display}`,
                    selected.estimated_time_minutes && `Tempo: ${selected.estimated_time_minutes} min`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {selected.instructions && (
                <p className="rounded-xl bg-slate-50 p-3 text-[13px]">
                  <strong>Instruções:</strong> {selected.instructions}
                </p>
              )}
              {questions.length === 0 ? (
                <p className="text-[13px] text-slate-600">Esta atividade não tem questões estruturadas. Abra no Word para ver o documento.</p>
              ) : (
                questions.map((q, idx) => (
                  <div key={q.id || idx} className="space-y-2 rounded-xl border border-slate-200 p-4">
                    <p className="text-[12px] font-semibold text-slate-500">
                      Questão {idx + 1}
                      {q.type ? ` · ${q.type}` : ''}
                    </p>
                    <p className="text-[14px] leading-relaxed">{q.text}</p>
                    {q.imageUrl && <img src={q.imageUrl} alt={q.imageCaption || `Imagem da questão ${idx + 1}`} className="max-h-48 rounded-lg" />}
                    {Array.isArray(q.options) && q.options.length > 0 && (
                      <ul className="space-y-1 pl-1 text-[13px]">
                        {q.options.map((o: string, i: number) => (
                          <li key={i}>{/^[A-Ea-e][).]/.test(o) ? o : `${String.fromCharCode(65 + i)}) ${o}`}</li>
                        ))}
                      </ul>
                    )}
                    {withAnswers && q.answer && (
                      <p className="rounded-lg bg-emerald-50 p-2.5 text-[12px] text-emerald-900">
                        <strong>Gabarito:</strong> {q.answer}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={returnOpen}
        onClose={() => !busy && setReturnOpen(false)}
        size="md"
        title="Devolver para ajustes"
        subtitle="O professor recebe as orientações no Portal Docente"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setReturnOpen(false)}>
              Cancelar
            </Button>
            <Button variant="danger" icon={Undo2} loading={busy} onClick={() => decide('devolvida')}>
              Devolver
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {actionError && <Alert tone="danger">{actionError}</Alert>}
          <Field label="Orientações para o professor" required>
            {(id) => (
              <textarea
                id={id}
                rows={5}
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder="O que precisa ser ajustado, questão por questão"
                className={cx(inputCls, 'resize-y')}
              />
            )}
          </Field>
        </div>
      </Modal>
    </div>
  );
}

export default AtividadesProvasTab;