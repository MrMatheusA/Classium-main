import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, Download, Edit3, Eye, FileText, MessageSquare, Printer, RefreshCw, RotateCcw, Search, Trash2, Undo2, User } from 'lucide-react';
import { pedagogicalReportsService, PedagogicalReportRecord, REPORT_STATUS_LABEL } from '../../services/reports/pedagogicalReports.service';
import { supabase } from '../../lib/supabase';
import { resolveOrgId, isUuid } from '../../services/tenant';
import { sanitizeHtml } from '../../utils/sanitize';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';
import { ConfirmModal, MetricStrip, Segmented } from '../ui/ModuleParts';

interface PedagogaReportsCenterProps {
  organizationId?: string;
  currentUser?: any;
  profile?: any;
}

type Filter = 'all' | 'pending' | 'approved' | 'rejected';

const STATUS_TONE: Record<string, 'warning' | 'success' | 'danger' | 'neutral' | 'accent'> = {
  pending_review: 'warning',
  em_revisao: 'warning',
  approved: 'success',
  rejected: 'danger',
  archived: 'neutral',
  rascunho: 'neutral',
};
const isPending = (s?: string) => s === 'pending_review' || s === 'em_revisao';
const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const PURPOSE_LABEL: Record<string, string> = {
  clinica: 'Encaminhamento clínico',
  inclusao_aee: 'Inclusão / AEE',
  pedagogico: 'Pedagógico',
  indicadores_atencao: 'Indicadores de atenção',
  indicadores_comunicacao: 'Indicadores de comunicação',
  familia: 'Família',
  saude: 'Saúde',
  secretaria: 'Secretaria',
  conselho_tutelar: 'Conselho Tutelar',
  cras: 'CRAS',
  creas: 'CREAS',
  conselho_classe: 'Conselho de classe',
};

/** Documento A4 (mesmo HTML na tela, na impressão e no Word) */
function documentHtml(rep: PedagogicalReportRecord, schoolName: string) {
  const row = (l: string, v?: string) => `<td><strong>${l}:</strong> ${esc(v || '—')}</td>`;
  return `
    <div class="head"><h1>${esc(schoolName || 'Escola')}</h1><p>Coordenação pedagógica</p></div>
    <h2>${esc(rep.title || 'Relatório pedagógico')}</h2>
    <p class="sub">${esc(PURPOSE_LABEL[rep.purpose] || rep.purpose || '')}${rep.specialist_target ? ` · Destinatário: ${esc(rep.specialist_target)}` : ''}</p>
    <table class="info">
      <tr>${row('Estudante', rep.student_name)}${row('Matrícula', rep.student_registration)}</tr>
      <tr>${row('Turma', rep.student_class)}${row('Frequência', rep.attendance_rate)}</tr>
      <tr>${row('Professor(a)', rep.teacher_name)}${row('Data', fmtDate(rep.submitted_at || rep.created_at))}</tr>
    </table>
    <div class="content">${sanitizeHtml(rep.report_content || '')}</div>
    <p class="legal">Documento de finalidade educacional, baseado em observações no contexto escolar. Não constitui diagnóstico clínico, avaliação psicológica ou laudo médico. Informações protegidas pela LGPD (Lei nº 13.709/2018).</p>
    <div class="sig">
      <div><strong>${esc(rep.teacher_name || '')}</strong><br>Professor(a)</div>
      <div><strong>${esc(rep.status === 'approved' ? rep.pedagogue_name || '' : '')}</strong><br>Coordenação pedagógica</div>
      <div><strong>${esc(rep.director_name && !/^dire(ç|c)ão/i.test(rep.director_name) ? rep.director_name : '')}</strong><br>Direção</div>
    </div>`;
}
const DOC_CSS = `body{font:11pt/1.5 Arial,Helvetica,sans-serif;color:#111;margin:0}
  .head{text-align:center;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:12px}.head h1{font-size:14pt;margin:0;text-transform:uppercase}.head p{margin:2px 0;color:#555}
  h2{font-size:12.5pt;text-align:center;margin:10px 0 2px;text-transform:uppercase}.sub{text-align:center;color:#555;margin:0 0 10px}
  .info{width:100%;border-collapse:collapse;margin-bottom:12px}.info td{border:1px solid #bbb;padding:5px 7px;font-size:10pt}
  .content h3{font-size:11pt;border-bottom:1px solid #ccc;padding-bottom:2px;margin:14px 0 6px}.content p{margin:0 0 8px;text-align:justify}
  .legal{font-size:8.5pt;color:#555;border:1px solid #ddd;padding:6px;margin-top:14px}
  .sig{display:flex;justify-content:space-between;gap:16px;margin-top:48px}.sig div{flex:1;border-top:1px solid #111;padding-top:4px;text-align:center;font-size:9pt}`;

export function PedagogaReportsCenter({ organizationId }: PedagogaReportsCenterProps) {
  const [orgId, setOrgId] = useState<string | null>(isUuid(organizationId) ? organizationId : null);
  const [schoolName, setSchoolName] = useState('');
  const [reports, setReports] = useState<PedagogicalReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('pending');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');

  const [selected, setSelected] = useState<PedagogicalReportRecord | null>(null);
  const [editing, setEditing] = useState(false);
  const [editHtml, setEditHtml] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!orgId) resolveOrgId(organizationId).then((id) => id && setOrgId(id));
    supabase.rpc('classium_school_header').then(({ data }) => {
      const o: any = data?.organization || {};
      setSchoolName(o.trade_name || o.name || '');
    });
  }, [organizationId, orgId]);

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    const r = await pedagogicalReportsService.getReports({ organizationId: orgId });
    if (r.error) setError(r.error);
    else setError(null);
    setReports(r.reports);
    setLoading(false);
  }, [orgId]);

  useEffect(() => {
    if (!orgId) return;
    load();
    const unsub = pedagogicalReportsService.subscribeToReports(orgId, load);
    window.addEventListener('classium_reports_updated', load);
    return () => {
      unsub();
      window.removeEventListener('classium_reports_updated', load);
    };
  }, [orgId, load]);

  const stats = useMemo(
    () => ({
      total: reports.length,
      pending: reports.filter((r) => isPending(r.status)).length,
      approved: reports.filter((r) => r.status === 'approved').length,
      rejected: reports.filter((r) => r.status === 'rejected').length,
    }),
    [reports],
  );
  const classes = useMemo(() => [...new Set(reports.map((r) => r.student_class).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })), [reports]);
  const shown = useMemo(() => {
    const q = search.toLowerCase().trim();
    return reports.filter(
      (r) =>
        (filter === 'all' || (filter === 'pending' ? isPending(r.status) : r.status === filter)) &&
        (classFilter === 'all' || r.student_class === classFilter) &&
        (!q || [r.student_name, r.title, r.teacher_name, r.student_class].some((v) => (v || '').toLowerCase().includes(q))),
    );
  }, [reports, filter, classFilter, search]);

  // seleção para excluir (só o que está visível com os filtros)
  const shownIds = useMemo(() => shown.map((r) => r.id), [shown]);
  const allChecked = shownIds.length > 0 && shownIds.every((id) => checked.has(id));
  const someChecked = shownIds.some((id) => checked.has(id));
  const toggleCheck = (id: string) =>
    setChecked((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAll = () =>
    setChecked((prev) => {
      const n = new Set(prev);
      if (allChecked) shownIds.forEach((id) => n.delete(id));
      else shownIds.forEach((id) => n.add(id));
      return n;
    });
  useEffect(() => {
    setChecked((prev) => {
      const ids = new Set(reports.map((r) => r.id));
      const n = new Set(Array.from(prev).filter((id) => ids.has(id)));
      return n.size === prev.size ? prev : n;
    });
  }, [reports]);

  const deleteChecked = async () => {
    if (!orgId || checked.size === 0) return;
    setDeleting(true);
    const { data, error: err } = await supabase.rpc('classium_delete_pedagogical_reports', { p_org: orgId, p_ids: Array.from(checked) });
    setDeleting(false);
    if (err || !data?.success) {
      setToast({ text: data?.error || 'Não foi possível excluir. Nada foi apagado; tente de novo.', tone: 'danger' });
      return;
    }
    setConfirmDelete(false);
    setChecked(new Set());
    setToast({ text: `${data.deleted} ${data.deleted === 1 ? 'relatório excluído' : 'relatórios excluídos'}.`, tone: 'success' });
    load();
  };

  const open = (r: PedagogicalReportRecord) => {
    setSelected(r);
    setEditing(false);
    setEditHtml(r.report_content || '');
    setActionError(null);
  };

  const review = async (status: 'approved' | 'rejected') => {
    if (!selected) return;
    if (status === 'rejected' && !comments.trim()) {
      setActionError('Escreva as orientações para o professor.');
      return;
    }
    setBusy(true);
    setActionError(null);
    const r = await pedagogicalReportsService.reviewReport(selected.id, { status, comments: comments.trim() || undefined });
    setBusy(false);
    if (!r.success) {
      setActionError(r.error || 'Não foi possível concluir.');
      return;
    }
    setRejectOpen(false);
    setComments('');
    setSelected(r.report || null);
    setToast({ text: status === 'approved' ? 'Relatório aprovado. O professor recebeu o aviso no portal.' : 'Relatório devolvido com as orientações. O professor recebeu o aviso no portal.', tone: 'success' });
    load();
  };

  const saveEdits = async () => {
    if (!selected) return;
    setBusy(true);
    setActionError(null);
    const r = await pedagogicalReportsService.updateReport(selected.id, { report_content: editHtml });
    setBusy(false);
    if (!r.success) {
      setActionError(r.error || 'Não foi possível salvar.');
      return;
    }
    setSelected(r.report || { ...selected, report_content: editHtml });
    setEditing(false);
    setToast({ text: 'Alterações salvas no relatório.', tone: 'success' });
  };

  const print = (rep: PedagogicalReportRecord) => {
    const w = window.open('', '_blank', 'width=900,height=1000');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(rep.title)}</title><style>@page{size:A4;margin:18mm 16mm}${DOC_CSS}</style></head>
      <body>${documentHtml(rep, schoolName)}<script>window.onload=function(){setTimeout(function(){window.print()},150)}</script></body></html>`);
    w.document.close();
    w.focus();
  };

  const exportDoc = (rep: PedagogicalReportRecord) => {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(rep.title)}</title><style>body{margin:20mm}${DOC_CSS}.sig{display:table;width:100%}.sig div{display:table-cell;width:33%}</style></head><body>${documentHtml(rep, schoolName)}</body></html>`;
    const blob = new Blob(['﻿', html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(rep.title || 'Relatorio').replace(/\s+/g, '_')}_${(rep.student_name || '').replace(/\s+/g, '_')}.doc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 text-left">
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <FileText className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[17px] font-semibold text-[var(--text-heading)]">Central de relatórios</h2>
              <p className="text-[13px] text-[var(--text-muted)]">Relatórios e pareceres enviados pelos professores para revisar, aprovar ou devolver com orientações.</p>
            </div>
          </div>
          <button type="button" aria-label="Atualizar" onClick={load} className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-heading)]">
            <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
          </button>
        </div>
      </Card>

      <MetricStrip
        items={[
          { label: 'Recebidos', value: stats.total, icon: FileText },
          { label: 'Aguardando revisão', value: stats.pending, icon: Clock, tone: stats.pending ? 'warning' : 'neutral' },
          { label: 'Aprovados', value: stats.approved, icon: CheckCircle2, tone: 'success' },
          { label: 'Devolvidos', value: stats.rejected, icon: Undo2, tone: stats.rejected ? 'danger' : 'neutral' },
        ]}
      />

      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <Segmented
            label="Situação"
            value={filter}
            onChange={(v: Filter) => setFilter(v)}
            items={[
              { id: 'pending', label: 'Aguardando', count: stats.pending },
              { id: 'approved', label: 'Aprovados', count: stats.approved },
              { id: 'rejected', label: 'Devolvidos', count: stats.rejected },
              { id: 'all', label: 'Todos', count: stats.total },
            ]}
          />
          <div className="flex flex-wrap gap-2">
            {classes.length > 0 && (
              <select aria-label="Turma" value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className={cx(inputCls, 'h-10 !w-auto py-0')}>
                <option value="all">Todas as turmas</option>
                {classes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Estudante, professor ou título" aria-label="Buscar" className={cx(inputCls, 'h-10 !w-64 pl-9')} />
            </div>
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      {loading ? (
        <Skeleton className="h-48" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={filter === 'pending' ? 'Nenhum relatório aguardando revisão' : 'Nenhum relatório neste filtro'}
          text="Quando um professor enviar um relatório pela Central de Relatórios do Portal Docente, ele aparece aqui."
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-2.5">
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-semibold text-[var(--text-heading)]">
              <input
                type="checkbox"
                checked={allChecked}
                ref={(el) => {
                  if (el) el.indeterminate = !allChecked && someChecked;
                }}
                onChange={toggleAll}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              {checked.size > 0 ? `${checked.size} selecionado(s)` : 'Selecionar todos'}
            </label>
            {checked.size > 0 && (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => setChecked(new Set())}>
                  Desmarcar
                </Button>
                <Button size="sm" variant="danger" icon={Trash2} onClick={() => setConfirmDelete(true)}>
                  Excluir selecionados
                </Button>
              </div>
            )}
          </div>
          {shown.map((r) => (
            <Card key={r.id} className={cx(checked.has(r.id) && 'ring-2 ring-[var(--accent)]')}>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                <input
                  type="checkbox"
                  aria-label={`Selecionar ${r.title || 'relatório'} de ${r.student_name}`}
                  checked={checked.has(r.id)}
                  onChange={() => toggleCheck(r.id)}
                  className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent)]"
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={STATUS_TONE[r.status] || 'neutral'}>{REPORT_STATUS_LABEL[r.status] || r.status}</Badge>
                    <span className="text-[12px] text-[var(--text-muted)]">Enviado em {fmtDate(r.submitted_at || r.created_at)}</span>
                    {r.purpose && <span className="text-[12px] text-[var(--text-muted)]">· {PURPOSE_LABEL[r.purpose] || r.purpose}</span>}
                  </div>
                  <p className="truncate text-[16px] font-semibold text-[var(--text-heading)]">{r.title || 'Relatório'}</p>
                  <p className="flex flex-wrap items-center gap-x-3 text-[13px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-heading)]">
                      <User className="h-3.5 w-3.5" /> {r.student_name}
                    </span>
                    {r.student_class && <span>{r.student_class}</span>}
                    {r.teacher_name && <span>Professor(a): {r.teacher_name}</span>}
                  </p>
                  {r.status === 'rejected' && r.comments && (
                    <p className="mt-1 flex items-start gap-1.5 rounded-xl bg-[#FDECEC] px-3 py-2 text-[13px] text-[#8A1C13]">
                      <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {r.comments}
                    </p>
                  )}
                </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button size="sm" icon={Eye} onClick={() => open(r)}>
                    {isPending(r.status) ? 'Revisar' : 'Abrir'}
                  </Button>
                  <Button size="sm" variant="secondary" icon={Printer} onClick={() => print(r)}>
                    Imprimir
                  </Button>
                  <Button size="sm" variant="ghost" icon={Download} onClick={() => exportDoc(r)}>
                    Word
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ConfirmModal
        open={confirmDelete}
        onClose={() => !deleting && setConfirmDelete(false)}
        onConfirm={deleteChecked}
        loading={deleting}
        title={`Excluir ${checked.size} ${checked.size === 1 ? 'relatório' : 'relatórios'}?`}
        confirmLabel="Excluir selecionados"
      >
        Os relatórios selecionados saem da Central de Relatórios e do Portal Docente. Não dá para desfazer.
      </ConfirmModal>

      <Modal
        open={!!selected}
        onClose={() => !busy && setSelected(null)}
        size="lg"
        title={selected?.title || ''}
        subtitle={selected ? [selected.student_name, selected.student_class, selected.teacher_name && `Prof. ${selected.teacher_name}`].filter(Boolean).join(' · ') : ''}
        footer={
          selected && (
            <>
              <Button variant="ghost" icon={Printer} onClick={() => print(selected)}>
                Imprimir
              </Button>
              {editing ? (
                <>
                  <Button variant="secondary" onClick={() => setEditing(false)}>
                    Cancelar edição
                  </Button>
                  <Button loading={busy} onClick={saveEdits}>
                    Salvar texto
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="secondary" icon={Edit3} onClick={() => setEditing(true)}>
                    Editar texto
                  </Button>
                  {selected.status !== 'rejected' && (
                    <Button variant="danger" icon={RotateCcw} disabled={busy} onClick={() => setRejectOpen(true)}>
                      Devolver
                    </Button>
                  )}
                  {selected.status !== 'approved' && (
                    <Button icon={CheckCircle2} loading={busy && !rejectOpen} onClick={() => review('approved')}>
                      Aprovar
                    </Button>
                  )}
                </>
              )}
            </>
          )
        }
      >
        {selected && (
          <div className="space-y-4">
            {actionError && !rejectOpen && <Alert tone="danger">{actionError}</Alert>}
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <Badge tone={STATUS_TONE[selected.status] || 'neutral'}>{REPORT_STATUS_LABEL[selected.status] || selected.status}</Badge>
              {selected.reviewed_at && selected.pedagogue_name && (
                <span className="text-[var(--text-muted)]">
                  Revisado por {selected.pedagogue_name} em {fmtDate(selected.reviewed_at)}
                </span>
              )}
            </div>
            {editing ? (
              <div
                contentEditable
                suppressContentEditableWarning
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(selected.report_content || '') }}
                onInput={(e) => setEditHtml((e.currentTarget as HTMLDivElement).innerHTML)}
                className="min-h-[420px] rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 text-[14px] leading-relaxed text-[var(--text-body)] outline-none focus:border-[var(--accent)]"
              />
            ) : (
              <iframe
                title="Documento"
                className="h-[60vh] w-full rounded-xl border border-[var(--border)] bg-white"
                srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>body{padding:28px}${DOC_CSS}</style></head><body>${documentHtml(selected, schoolName)}</body></html>`}
              />
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={rejectOpen}
        onClose={() => !busy && setRejectOpen(false)}
        size="md"
        title="Devolver para o professor"
        subtitle="O professor recebe as orientações no portal e pode corrigir e reenviar."
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setRejectOpen(false)}>
              Cancelar
            </Button>
            <Button variant="danger" icon={RotateCcw} loading={busy} onClick={() => review('rejected')}>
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
                placeholder="Ex.: detalhar as estratégias usadas no 2º bimestre e revisar o parágrafo sobre atenção."
                className={cx(inputCls, 'resize-y')}
              />
            )}
          </Field>
        </div>
      </Modal>

      {toast && (
        <div className="fixed inset-x-0 bottom-6 z-[80] flex justify-center px-4">
          <div className="w-full max-w-lg shadow-[0_20px_50px_-20px_rgba(16,24,40,0.45)]">
            <Alert tone={toast.tone} action={<Button size="sm" variant="ghost" onClick={() => setToast(null)}>Fechar</Button>}>
              {toast.text}
            </Alert>
          </div>
        </div>
      )}
    </div>
  );
}

export default PedagogaReportsCenter;