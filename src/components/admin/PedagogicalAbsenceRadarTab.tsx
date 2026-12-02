import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, FileText, Phone, Printer, RefreshCw, RotateCcw, Search, Users, X } from 'lucide-react';
import { attendanceFrequencyService, AttendanceRadarItem } from '../../services/attendanceFrequencyService';
import { RealtimeService } from '../../services/RealtimeService';
import { PedagogicalCaseActionModal } from './PedagogicalCaseActionModal';
import { PedagogicalAttendanceReportModal } from './PedagogicalAttendanceReportModal';
import { Alert, Button, Card, EmptyState, Skeleton, cx, inputCls } from '../ui/kit';

export type MilestoneFilterType = 'all' | '16' | '32' | '48' | '54' | 'regular';

export interface PedagogicalAbsenceRadarTabProps {
  organizationId?: string;
  academicYear?: number;
  schoolName?: string;
}

/** Normaliza textos para busca sem diferenciar maiúsculas e acentos */
export function normalizeSearchText(text: string): string {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

/** Turno escrito de qualquer jeito → Manhã / Tarde / Noite / Integral */
export function shiftLabelOf(value?: string | null): string {
  const s = normalizeSearchText(value || '');
  if (!s) return 'Sem turno';
  if (s.includes('integ')) return 'Integral';
  if (s.includes('matut') || s.includes('manh') || s.startsWith('1')) return 'Manhã';
  if (s.includes('vesp') || s.includes('tard') || s.startsWith('2')) return 'Tarde';
  if (s.includes('not') || s.includes('noit') || s.startsWith('3')) return 'Noite';
  return value || 'Sem turno';
}

export interface RadarFilterCriteria {
  search?: string;
  shift?: string;
  className?: string;
  milestoneFilter?: MilestoneFilterType;
  caseStatus?: string;
}

/** Filtros acumulados: busca, turno, turma, marco (≥) e situação do caso */
export function filterRadarItems(items: AttendanceRadarItem[], criteria: RadarFilterCriteria): AttendanceRadarItem[] {
  const q = normalizeSearchText(criteria.search || '');
  const shift = criteria.shift || 'Todos';
  const cls = criteria.className || 'Todas';
  const m = criteria.milestoneFilter || 'all';
  const status = criteria.caseStatus || 'Todos';
  return items.filter((item) => {
    if (q && !normalizeSearchText(item.studentName).includes(q) && !normalizeSearchText(item.ra).includes(q)) return false;
    if (shift !== 'Todos' && shiftLabelOf(item.shift) !== shift) return false;
    if (cls !== 'Todas' && item.className !== cls) return false;
    if (m === 'regular' && item.totalAbsences >= 16) return false;
    if (m !== 'all' && m !== 'regular' && item.totalAbsences < Number(m)) return false;
    if (status !== 'Todos' && item.caseStatus !== status) return false;
    return true;
  });
}

const MILESTONES: { id: MilestoneFilterType; label: string; hint: string; min: number; bg: string; fg: string }[] = [
  { id: '16', label: '16 ou mais', hint: 'Atenção', min: 16, bg: '#FEF7D6', fg: '#8A6100' },
  { id: '32', label: '32 ou mais', hint: 'Alerta', min: 32, bg: '#FFEDD5', fg: '#9A3412' },
  { id: '48', label: '48 ou mais', hint: 'Crítico', min: 48, bg: '#FDECEC', fg: '#B42318' },
  { id: '54', label: '54 ou mais', hint: 'Avaliação pedagógica', min: 54, bg: '#F1E8FF', fg: '#5B21B6' },
];

const CASE_STATUS: Record<string, string> = {
  aberto: 'Caso aberto',
  em_acompanhamento: 'Em acompanhamento',
  relatorio_elaboracao: 'Relatório em elaboração',
  relatorio_revisado: 'Relatório revisado',
  encaminhamento_registrado: 'Encaminhamento registrado',
  concluido: 'Concluído',
};
const caseLabel = (s?: string) => (s && CASE_STATUS[s]) || (s ? s.replace(/_/g, ' ') : 'Sem acompanhamento');

function levelOf(total: number) {
  if (total >= 54) return MILESTONES[3];
  if (total >= 48) return MILESTONES[2];
  if (total >= 32) return MILESTONES[1];
  if (total >= 16) return MILESTONES[0];
  return { id: 'regular' as MilestoneFilterType, label: 'Menos de 16', hint: 'Frequência regular', min: 0, bg: '#E7F6EE', fg: '#127A4B' };
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function PedagogicalAbsenceRadarTab({ organizationId, academicYear, schoolName = '' }: PedagogicalAbsenceRadarTabProps) {
  const [year, setYear] = useState<number>(academicYear || new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<AttendanceRadarItem[]>([]);

  const [search, setSearch] = useState('');
  const [shift, setShift] = useState('Todos');
  const [cls, setCls] = useState('Todas');
  const [milestone, setMilestone] = useState<MilestoneFilterType>('all');
  const [status, setStatus] = useState('Todos');

  const [actionItem, setActionItem] = useState<AttendanceRadarItem | null>(null);
  const [reportItem, setReportItem] = useState<AttendanceRadarItem | null>(null);

  useEffect(() => {
    if (academicYear) setYear(academicYear);
  }, [academicYear]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await attendanceFrequencyService.getSchoolAttendanceRadar(organizationId, year);
      setItems(Array.isArray(data) ? data : []);
    } catch (e: any) {
      setError(e?.message && !/supabase|postgres|fetch|network/i.test(e.message) ? e.message : 'Não foi possível carregar as faltas. Tente de novo.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, year]);

  useEffect(() => {
    load();
    const unsub = RealtimeService.getInstance().subscribe('pedagogical_attendance_radar', { table: 'attendance' }, () => load());
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [load]);

  const shifts = useMemo(() => [...new Set(items.map((i) => shiftLabelOf(i.shift)))].sort(), [items]);
  const classes = useMemo(
    () => [...new Set(items.filter((i) => shift === 'Todos' || shiftLabelOf(i.shift) === shift).map((i) => i.className).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })),
    [items, shift],
  );
  useEffect(() => {
    if (cls !== 'Todas' && !classes.includes(cls)) setCls('Todas');
  }, [classes, cls]);

  // base dos contadores: turno/turma/busca aplicados, sem o marco (para os números dos botões não sumirem)
  const base = useMemo(() => filterRadarItems(items, { search, shift, className: cls, caseStatus: status }), [items, search, shift, cls, status]);
  const filtered = useMemo(
    () => filterRadarItems(base, { milestoneFilter: milestone }).sort((a, b) => b.totalAbsences - a.totalAbsences || a.studentName.localeCompare(b.studentName, 'pt-BR')),
    [base, milestone],
  );
  const totals = useMemo(() => {
    const sum = (list: AttendanceRadarItem[], k: 'totalAbsences' | 'justifiedCount' | 'unjustifiedCount') => list.reduce((a, i) => a + (Number(i[k]) || 0), 0);
    return {
      students: filtered.length,
      absences: sum(filtered, 'totalAbsences'),
      justified: sum(filtered, 'justifiedCount'),
      unjustified: sum(filtered, 'unjustifiedCount'),
      withAbsence: filtered.filter((i) => i.totalAbsences > 0).length,
    };
  }, [filtered]);
  const countAt = (min: number) => base.filter((i) => i.totalAbsences >= min).length;

  const hasFilters = search.trim() !== '' || shift !== 'Todos' || cls !== 'Todas' || milestone !== 'all' || status !== 'Todos';
  const reset = () => {
    setSearch('');
    setShift('Todos');
    setCls('Todas');
    setMilestone('all');
    setStatus('Todos');
  };

  const filterText = [
    shift !== 'Todos' ? `Turno: ${shift}` : '',
    cls !== 'Todas' ? `Turma: ${cls}` : '',
    milestone === 'regular' ? 'Menos de 16 faltas' : milestone !== 'all' ? `${milestone} ou mais faltas` : '',
    status !== 'Todos' ? `Situação: ${caseLabel(status)}` : '',
    search.trim() ? `Busca: "${search.trim()}"` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  /** PDF / impressão com todas as linhas (quebra em quantas páginas forem precisas, cabeçalho repetido) */
  const printList = () => {
    const w = window.open('', '_blank', 'width=1100,height=900');
    if (!w) return;
    const rows = filtered
      .map(
        (i, n) => `<tr>
          <td class="c">${n + 1}</td>
          <td><strong>${esc(i.studentName)}</strong>${i.ra ? `<br><small>Matrícula ${esc(i.ra)}</small>` : ''}</td>
          <td>${esc(i.className || '—')}<br><small>${esc(shiftLabelOf(i.shift))}</small></td>
          <td class="c b">${i.totalAbsences}</td>
          <td class="c">${i.justifiedCount ?? 0}</td>
          <td class="c">${i.unjustifiedCount ?? 0}</td>
          <td>${esc(levelOf(i.totalAbsences).hint)}</td>
          <td>${esc(caseLabel(i.caseStatus))}</td>
        </tr>`,
      )
      .join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Radar de faltas ${year}</title>
      <style>
        @page{size:A4 landscape;margin:12mm 10mm 14mm}
        body{font:11px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#101828;margin:0}
        header{border-bottom:2px solid #101828;padding-bottom:6px;margin-bottom:8px}
        h1{font-size:16px;margin:0}h2{font-size:13px;margin:2px 0 0;font-weight:600}
        p{margin:2px 0;color:#475467}
        .sum{display:flex;gap:18px;margin:6px 0 10px;font-size:12px}.sum b{font-size:14px;color:#101828}
        table{width:100%;border-collapse:collapse}
        thead{display:table-header-group}tfoot{display:table-footer-group}
        tr{page-break-inside:avoid;break-inside:avoid}
        th,td{border:1px solid #98A2B3;padding:4px 6px;text-align:left;vertical-align:top}
        th{background:#F2F4F7;font-size:10px;text-transform:uppercase;letter-spacing:.02em}
        td small{color:#475467}.c{text-align:center}.b{font-weight:700}
        tfoot td{background:#F9FAFB;font-weight:700}
      </style></head><body>
      <header>
        <h1>${esc(schoolName || 'Radar de faltas e ausências')}</h1>
        <h2>Radar de faltas e ausências · Ano letivo ${year}</h2>
        <p>${esc(filterText || 'Todos os estudantes')} · Emitido em ${new Date().toLocaleString('pt-BR')}</p>
      </header>
      <div class="sum">
        <span>Estudantes: <b>${totals.students}</b></span>
        <span>Total de faltas: <b>${totals.absences}</b></span>
        <span>Justificadas: <b>${totals.justified}</b></span>
        <span>Não justificadas: <b>${totals.unjustified}</b></span>
      </div>
      <table>
        <thead><tr><th class="c">#</th><th>Estudante</th><th>Turma / turno</th><th class="c">Faltas</th><th class="c">Justif.</th><th class="c">Não justif.</th><th>Marco</th><th>Acompanhamento</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="8" class="c">Nenhum estudante neste filtro.</td></tr>'}</tbody>
        <tfoot><tr><td colspan="3">Total (${totals.students} estudantes)</td><td class="c">${totals.absences}</td><td class="c">${totals.justified}</td><td class="c">${totals.unjustified}</td><td colspan="2"></td></tr></tfoot>
      </table>
      <p style="margin-top:8px">Os marcos indicam níveis de acompanhamento. Não representam, por si só, decisão de retenção nem envio de notificação.</p>
      <script>window.onload=function(){setTimeout(function(){window.print()},150)}</script>
      </body></html>`);
    w.document.close();
    w.focus();
  };

  return (
    <div className="space-y-6 text-left">
      <Card>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <CalendarDays className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[17px] font-semibold text-[var(--text-heading)]">Radar de faltas e ausências</h2>
              <p className="text-[13px] text-[var(--text-muted)]">Os marcos indicam níveis de acompanhamento. Não são decisão de retenção nem envio de notificação.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-11 items-center gap-1 rounded-full border border-[var(--border)] px-1">
              <button type="button" aria-label="Ano anterior" onClick={() => setYear((y) => y - 1)} className="rounded-full p-1.5 hover:bg-[var(--bg-card-alt)]">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[48px] text-center text-[14px] font-semibold tabular-nums text-[var(--text-heading)]">{year}</span>
              <button type="button" aria-label="Próximo ano" onClick={() => setYear((y) => y + 1)} className="rounded-full p-1.5 hover:bg-[var(--bg-card-alt)]">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <Button variant="secondary" icon={Printer} disabled={loading || filtered.length === 0} onClick={printList}>
              Imprimir / PDF
            </Button>
            <button
              type="button"
              aria-label="Atualizar"
              onClick={load}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-heading)]"
            >
              <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
            </button>
          </div>
        </div>
      </Card>

      {/* totais + marcos */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <button
          type="button"
          aria-pressed={milestone === 'all'}
          onClick={() => setMilestone('all')}
          className={cx('rounded-2xl border p-4 text-left transition-all', milestone === 'all' ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--accent)]')}
        >
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Estudantes na lista</p>
          <p className="mt-1 font-serif text-[28px] font-semibold leading-none tabular-nums text-[var(--text-heading)]">{loading ? '—' : base.length}</p>
          <p className="mt-1 text-[12px] text-[var(--text-muted)]">Ver todos</p>
        </button>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Total de faltas</p>
          <p className="mt-1 font-serif text-[28px] font-semibold leading-none tabular-nums text-[var(--text-heading)]">{loading ? '—' : totals.absences}</p>
          <p className="mt-1 text-[12px] text-[var(--text-muted)]">
            {totals.justified} justif. · {totals.unjustified} não justif.
          </p>
        </div>
        {MILESTONES.map((m) => {
          const active = milestone === m.id;
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={active}
              onClick={() => setMilestone(active ? 'all' : m.id)}
              className={cx('rounded-2xl border p-4 text-left transition-all', active ? 'shadow-[inset_0_0_0_2px_currentColor]' : 'hover:brightness-[0.98]')}
              style={{ background: m.bg, color: m.fg, borderColor: active ? m.fg : 'transparent' }}
            >
              <p className="text-[12px] font-semibold">{m.label} faltas</p>
              <p className="mt-1 font-serif text-[28px] font-semibold leading-none tabular-nums">{loading ? '—' : countAt(m.min)}</p>
              <p className="mt-1 text-[12px]">{m.hint}</p>
            </button>
          );
        })}
      </div>

      {/* filtros */}
      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative lg:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome ou matrícula" aria-label="Buscar estudante" className={cx(inputCls, 'h-11 pl-10')} />
          </div>
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <select aria-label="Turno" value={shift} onChange={(e) => setShift(e.target.value)} className={cx(inputCls, 'h-11 !w-auto py-0')}>
              <option value="Todos">Todos os turnos</option>
              {shifts.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select aria-label="Turma" value={cls} onChange={(e) => setCls(e.target.value)} className={cx(inputCls, 'h-11 !w-auto max-w-[220px] py-0')}>
              <option value="Todas">Todas as turmas</option>
              {classes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select aria-label="Marco" value={milestone} onChange={(e) => setMilestone(e.target.value as MilestoneFilterType)} className={cx(inputCls, 'h-11 !w-auto py-0')}>
              <option value="all">Todos os marcos</option>
              {MILESTONES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} faltas ({m.hint.toLowerCase()})
                </option>
              ))}
              <option value="regular">Menos de 16 faltas</option>
            </select>
            <select aria-label="Situação" value={status} onChange={(e) => setStatus(e.target.value)} className={cx(inputCls, 'h-11 !w-auto py-0')}>
              <option value="Todos">Todas as situações</option>
              {Object.entries(CASE_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {hasFilters && (
              <Button variant="ghost" size="sm" icon={RotateCcw} onClick={reset}>
                Limpar filtros
              </Button>
            )}
          </div>
        </div>
      </Card>

      {error && (
        <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={load}>Tentar de novo</Button>}>
          {error}
        </Alert>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3 text-[13px] text-[var(--text-muted)]">
          <span>
            <strong className="text-[var(--text-heading)]">{totals.students}</strong> estudante(s) · <strong className="text-[var(--text-heading)]">{totals.absences}</strong> faltas no total
            {filterText ? ` · ${filterText}` : ''}
          </span>
          {milestone !== 'all' && (
            <button type="button" onClick={() => setMilestone('all')} className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
              <X className="h-3.5 w-3.5" /> Tirar filtro do marco
            </button>
          )}
        </div>
        {loading ? (
          <div className="space-y-2 p-5">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-5">
            <EmptyState
              compact
              icon={Users}
              title={milestone !== 'all' && milestone !== 'regular' ? `Nenhum estudante com ${milestone} ou mais faltas` : 'Nenhum estudante neste filtro'}
              text={hasFilters ? 'Ajuste a busca, o turno, a turma ou o marco.' : 'As faltas aparecem aqui quando os professores fazem a chamada.'}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--bg-card-alt)] text-left text-[12px] text-[var(--text-muted)]">
                  <th className="px-5 py-3 font-semibold">Estudante</th>
                  <th className="px-3 py-3 font-semibold">Turma</th>
                  <th className="px-3 py-3 text-center font-semibold">Faltas</th>
                  <th className="px-3 py-3 text-center font-semibold">Justif.</th>
                  <th className="px-3 py-3 text-center font-semibold">Não justif.</th>
                  <th className="px-3 py-3 font-semibold">Marco</th>
                  <th className="px-3 py-3 font-semibold">Acompanhamento</th>
                  <th className="px-5 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filtered.map((i) => {
                  const lv = levelOf(i.totalAbsences);
                  return (
                    <tr key={i.studentId} className="hover:bg-[var(--bg-card-alt)]">
                      <td className="px-5 py-3">
                        <span className="block font-semibold text-[var(--text-heading)]">{i.studentName}</span>
                        {i.ra && <span className="text-[12px] text-[var(--text-muted)]">Matrícula {i.ra}</span>}
                      </td>
                      <td className="px-3 py-3">
                        <span className="block text-[var(--text-heading)]">{i.className || '—'}</span>
                        <span className="text-[12px] text-[var(--text-muted)]">{shiftLabelOf(i.shift)}</span>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span className="inline-block min-w-[40px] rounded-xl px-2 py-1 font-serif text-[16px] font-semibold tabular-nums" style={{ background: lv.bg, color: lv.fg }}>
                          {i.totalAbsences}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center tabular-nums text-[var(--text-body)]">{i.justifiedCount ?? 0}</td>
                      <td className="px-3 py-3 text-center tabular-nums text-[var(--text-body)]">{i.unjustifiedCount ?? 0}</td>
                      <td className="px-3 py-3">
                        <span className="inline-flex rounded-full px-2.5 py-1 text-[12px] font-semibold" style={{ background: lv.bg, color: lv.fg }}>
                          {lv.hint}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className="block text-[var(--text-heading)]">{caseLabel(i.caseStatus)}</span>
                        {i.responsibleStaff && <span className="text-[12px] text-[var(--text-muted)]">{i.responsibleStaff}</span>}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="secondary" icon={Phone} onClick={() => setActionItem(i)}>
                            Acompanhar
                          </Button>
                          <Button size="sm" variant="ghost" icon={FileText} aria-label={`Parecer de frequência de ${i.studentName}`} onClick={() => setReportItem(i)}>
                            Parecer
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[var(--border)] bg-[var(--bg-card-alt)] font-semibold text-[var(--text-heading)]">
                  <td className="px-5 py-3" colSpan={2}>
                    Total · {totals.students} estudante(s)
                  </td>
                  <td className="px-3 py-3 text-center tabular-nums">{totals.absences}</td>
                  <td className="px-3 py-3 text-center tabular-nums">{totals.justified}</td>
                  <td className="px-3 py-3 text-center tabular-nums">{totals.unjustified}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      {actionItem && (
        <PedagogicalCaseActionModal isOpen={Boolean(actionItem)} item={actionItem} onClose={() => setActionItem(null)} onSuccess={async () => load()} />
      )}
      {reportItem && <PedagogicalAttendanceReportModal isOpen={Boolean(reportItem)} item={reportItem} academicYear={year} onClose={() => setReportItem(null)} />}
    </div>
  );
}

export default PedagogicalAbsenceRadarTab;