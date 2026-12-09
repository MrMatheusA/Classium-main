import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Flag,
  Printer,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Shield,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { resolveOrgId } from '../../services/tenant';
import { conductRoutineRadarService } from '../../services/conductRoutineRadarService';
import { Alert, Avatar, Badge, Button, Card, CardHeader, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';
import { MetricStrip, Segmented } from '../ui/ModuleParts';

/**
 * Pedagógico › Radar Disciplinar
 * Lê as advertências e elogios lançados no Diário de Bordo (mesmo registro que vai para a
 * família) e mostra estudantes e turmas por faixa de volume. A pontuação de comportamento é a
 * mesma do Diário de Bordo e do Radar de Rotina da Família, e a gestão pode ajustar os valores.
 */

/* ------------------------------------------------------------------ */
/* Tipos                                                               */
/* ------------------------------------------------------------------ */

interface RClass {
  id: string;
  name: string;
  shift: string;
}
interface RStudent {
  id: string;
  name: string;
  class_id: string | null;
  registration: string;
  photo_url: string;
}
interface ROcc {
  id: string;
  student_id: string;
  class_id: string | null;
  date: string;
  quarter: number | null;
  is_positive: boolean;
  severity: string | null;
  points: number;
  title: string | null;
  description: string | null;
  by: string | null;
}
interface RAction {
  id: string;
  student_id: string | null;
  class_id: string | null;
  type: string;
  title: string | null;
  notes: string | null;
  date: string;
  by: string | null;
}
interface Cfg {
  base_points: number;
  leve: number;
  media: number;
  gravissima: number;
  custom?: boolean;
  updated_at?: string;
  updated_by_name?: string;
}

type ShiftId = 'all' | 'manha' | 'tarde' | 'noite' | 'sem';
type View = 'radar' | 'todos';

/* ------------------------------------------------------------------ */
/* Regras                                                              */
/* ------------------------------------------------------------------ */

/** Escala por volume de advertências no período (texto + cor; não é punição automática) */
export function bandOf(count: number) {
  if (count <= 0) return null;
  if (count <= 5) return { id: 'verde', label: 'Faixa inicial', range: '1 a 5', bg: '#E7F6EE', fg: '#127A4B', dot: '#16A34A' };
  if (count <= 10) return { id: 'amarelo', label: 'Atenção moderada', range: '6 a 10', bg: '#FEF7D6', fg: '#8A6100', dot: '#EAB308' };
  if (count <= 15) return { id: 'laranja', label: 'Alerta disciplinar', range: '11 a 15', bg: '#FFEDD5', fg: '#9A3412', dot: '#F97316' };
  if (count <= 20) return { id: 'vermelho', label: 'Crítico / urgente', range: '16 a 20', bg: '#FDECEC', fg: '#B42318', dot: '#DC2626' };
  return { id: 'roxo', label: 'Atenção máxima', range: 'acima de 20', bg: '#F1E8FF', fg: '#5B21B6', dot: '#7C3AED' };
}
const BANDS = [1, 6, 11, 16, 21].map((n) => bandOf(n)!);

const SHIFT_LABEL: Record<Exclude<ShiftId, 'all'>, string> = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite', sem: 'Sem turno' };
function shiftOf(value?: string | null): Exclude<ShiftId, 'all'> {
  const s = (value || '').toLowerCase();
  if (s.includes('matut') || s.includes('manh') || s.startsWith('1')) return 'manha';
  if (s.includes('vesp') || s.includes('tard') || s.startsWith('2')) return 'tarde';
  if (s.includes('not') || s.includes('noit') || s.startsWith('3')) return 'noite';
  return 'sem';
}

const quarterOfMonth = (m: number) => (m <= 4 ? 1 : m <= 8 ? 2 : 3);
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const ACTION_TYPES = [
  { id: 'conversa', label: 'Conversa com o estudante' },
  { id: 'contato_familia', label: 'Contato com a família' },
  { id: 'reuniao', label: 'Reunião com a família' },
  { id: 'encaminhamento', label: 'Encaminhamento (psicologia, saúde, rede de apoio)' },
  { id: 'intervencao', label: 'Outra intervenção pedagógica' },
];
const actionLabel = (t: string) =>
  t === 'projeto_coletivo' ? 'Projeto de convivência' : ACTION_TYPES.find((a) => a.id === t)?.label || 'Intervenção';

const norm = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const fmtDate = (iso: string) => {
  const [y, m, d] = (iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '—';
};
const fmtPts = (n: number) => (Math.round(n * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const sevTone = (sev?: string | null): 'success' | 'warning' | 'danger' | 'neutral' => {
  const s = norm(sev || '');
  if (s.includes('gravis') || s.includes('grave')) return 'danger';
  if (s.includes('medi')) return 'warning';
  if (s.includes('elogio')) return 'success';
  return 'neutral';
};

function BandBadge({ count }: { count: number }) {
  const b = bandOf(count);
  if (!b) return <Badge>Sem advertências</Badge>;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold" style={{ background: b.bg, color: b.fg }}>
      <Flag className="h-3 w-3" aria-hidden />
      {b.label}
    </span>
  );
}

/* ------------------------------------------------------------------ */

export function RadarDisciplinarTab({ organizationId }: { organizationId?: string }) {
  const thisYear = new Date().getFullYear();
  const [orgId, setOrgId] = useState<string | null>(null);
  const [year, setYear] = useState(thisYear);
  const [period, setPeriod] = useState<string>('ano'); // ano | t1 | t2 | t3 | m1..m12
  const [shift, setShift] = useState<ShiftId>('all');
  const [classId, setClassId] = useState('all');
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search);
  const [view, setView] = useState<View>('radar');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [classes, setClasses] = useState<RClass[]>([]);
  const [students, setStudents] = useState<RStudent[]>([]);
  const [occ, setOcc] = useState<ROcc[]>([]);
  const [actions, setActions] = useState<RAction[]>([]);
  const [cfg, setCfg] = useState<Cfg>({ base_points: 20, leve: 0.5, media: 1, gravissima: 2 });

  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [projectClassId, setProjectClassId] = useState<string | null>(null);
  const [showCfg, setShowCfg] = useState(false);
  const [showAllClasses, setShowAllClasses] = useState(false);

  /* ---------------- dados ---------------- */
  useEffect(() => {
    resolveOrgId(organizationId).then((id) => {
      if (id) setOrgId(id);
      else {
        setError('Não foi possível identificar a escola. Saia e entre de novo.');
        setLoading(false);
      }
    });
  }, [organizationId]);

  const load = useCallback(
    async (silent = false) => {
      if (!orgId) return;
      if (!silent) setLoading(true);
      const { data, error: err } = await supabase.rpc('classium_pedagogico_radar', { p_org: orgId, p_year: year });
      if (err || !data?.success) {
        const m = (err?.message || '').toLowerCase();
        setError(
          m.includes('classium_pedagogico_radar') || m.includes('could not find the function')
            ? 'O sistema da escola precisa de uma atualização para mostrar o Radar. Avise o suporte.'
            : data?.error || 'Não foi possível carregar o Radar.',
        );
      } else {
        setError(null);
        setClasses(data.classes || []);
        setStudents(data.students || []);
        setOcc((data.occurrences || []).map((o: any) => ({ ...o, points: Number(o.points) || 0, quarter: o.quarter ? Number(o.quarter) : null })));
        setActions(data.actions || []);
        if (data.settings) setCfg({ ...data.settings, base_points: Number(data.settings.base_points), leve: Number(data.settings.leve), media: Number(data.settings.media), gravissima: Number(data.settings.gravissima) });
      }
      setLoading(false);
    },
    [orgId, year],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!orgId) return;
    const ch = supabase
      .channel(`radar-disciplinar-${orgId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'occurrences', filter: `organization_id=eq.${orgId}` }, () => load(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'student_pedagogical_actions', filter: `organization_id=eq.${orgId}` }, () => load(true))
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [orgId, load]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  /* ---------------- período ---------------- */
  const inPeriod = useCallback(
    (o: ROcc) => {
      if (period === 'ano') return true;
      const m = Number((o.date || '').slice(5, 7));
      if (period.startsWith('t')) return (o.quarter || quarterOfMonth(m)) === Number(period.slice(1));
      return m === Number(period.slice(1));
    },
    [period],
  );
  const pointsQuarter = useMemo(() => {
    if (period.startsWith('t')) return Number(period.slice(1));
    if (period.startsWith('m')) return quarterOfMonth(Number(period.slice(1)));
    return year === thisYear ? quarterOfMonth(new Date().getMonth() + 1) : 3;
  }, [period, year, thisYear]);
  const periodLabel =
    period === 'ano' ? `Ano letivo ${year}` : period.startsWith('t') ? `${period.slice(1)}º trimestre de ${year}` : `${MONTHS[Number(period.slice(1)) - 1]} de ${year}`;

  /* ---------------- derivados ---------------- */
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const shiftsPresent = useMemo(() => {
    const s = new Set<Exclude<ShiftId, 'all'>>();
    classes.forEach((c) => s.add(shiftOf(c.shift)));
    return (['manha', 'tarde', 'noite', 'sem'] as const).filter((x) => s.has(x));
  }, [classes]);
  const classesInShift = useMemo(
    () => classes.filter((c) => shift === 'all' || shiftOf(c.shift) === shift).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true })),
    [classes, shift],
  );
  useEffect(() => {
    if (classId !== 'all' && !classesInShift.some((c) => c.id === classId)) setClassId('all');
  }, [classesInShift, classId]);

  const perStudent = useMemo(() => {
    const m = new Map<string, { adv: number; elog: number; lostQ: number; last: string }>();
    occ.forEach((o) => {
      if (!o.student_id) return;
      const e = m.get(o.student_id) || { adv: 0, elog: 0, lostQ: 0, last: '' };
      const qo = o.quarter || quarterOfMonth(Number((o.date || '').slice(5, 7)));
      if (!o.is_positive && qo === pointsQuarter) e.lostQ += o.points;
      if (inPeriod(o)) {
        if (o.is_positive) e.elog++;
        else {
          e.adv++;
          if (o.date > e.last) e.last = o.date;
        }
      }
      m.set(o.student_id, e);
    });
    return m;
  }, [occ, inPeriod, pointsQuarter]);

  const rows = useMemo(() => {
    const term = norm(q.trim());
    return students
      .map((s) => {
        const c = s.class_id ? classById.get(s.class_id) : undefined;
        const e = perStudent.get(s.id) || { adv: 0, elog: 0, lostQ: 0, last: '' };
        return { ...s, className: c?.name || 'Sem turma', shiftId: shiftOf(c?.shift), adv: e.adv, elog: e.elog, points: Math.max(0, cfg.base_points - e.lostQ), last: e.last };
      })
      .filter((r) => shift === 'all' || r.shiftId === shift)
      .filter((r) => classId === 'all' || r.class_id === classId)
      .filter((r) => !term || norm(r.name).includes(term) || norm(r.registration).includes(term) || norm(r.className).includes(term))
      .filter((r) => view === 'todos' || term || r.adv > 0)
      .sort((a, b) => b.adv - a.adv || a.points - b.points || a.name.localeCompare(b.name, 'pt-BR'));
  }, [students, classById, perStudent, cfg.base_points, shift, classId, q, view]);

  const classRows = useMemo(() => {
    return classesInShift
      .filter((c) => classId === 'all' || c.id === classId)
      .map((c) => {
        const ids = students.filter((s) => s.class_id === c.id).map((s) => s.id);
        const total = ids.reduce((a, id) => a + (perStudent.get(id)?.adv || 0), 0);
        const inRadar = ids.filter((id) => (perStudent.get(id)?.adv || 0) > 0).length;
        const projects = actions.filter((a) => a.class_id === c.id && a.type === 'projeto_coletivo').length;
        return { ...c, students: ids.length, total, inRadar, avg: ids.length ? total / ids.length : 0, projects };
      })
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
  }, [classesInShift, classId, students, perStudent, actions]);

  const scopeIds = useMemo(() => {
    const ids = new Set<string>();
    students.forEach((s) => {
      const c = s.class_id ? classById.get(s.class_id) : undefined;
      if ((shift === 'all' || shiftOf(c?.shift) === shift) && (classId === 'all' || s.class_id === classId)) ids.add(s.id);
    });
    return ids;
  }, [students, classById, shift, classId]);

  const totals = useMemo(() => {
    let adv = 0;
    let elog = 0;
    let inRadar = 0;
    let critical = 0;
    scopeIds.forEach((id) => {
      const e = perStudent.get(id);
      if (!e) return;
      adv += e.adv;
      elog += e.elog;
      if (e.adv > 0) inRadar++;
      if (e.adv > 15) critical++;
    });
    return { adv, elog, inRadar, critical };
  }, [scopeIds, perStudent]);

  /* ---------------- tela ---------------- */
  const visibleClasses = showAllClasses ? classRows : classRows.slice(0, 8);

  return (
    <div className="space-y-6 text-left">
      {/* filtros */}
      <Card>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <p className="mb-1.5 text-[13px] font-semibold text-[var(--text-heading)]">Ano letivo</p>
              <div className="flex h-11 items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-1">
                <button type="button" aria-label="Ano anterior" onClick={() => setYear((y) => Math.max(2000, y - 1))} className="rounded-lg p-1.5 hover:bg-[var(--bg-card-alt)]">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[48px] text-center text-[14px] font-semibold tabular-nums text-[var(--text-heading)]">{year}</span>
                <button type="button" aria-label="Próximo ano" onClick={() => setYear((y) => Math.min(2100, y + 1))} className="rounded-lg p-1.5 hover:bg-[var(--bg-card-alt)]">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-[var(--text-heading)]">Período</span>
              <select value={period} onChange={(e) => setPeriod(e.target.value)} className={cx(inputCls, 'h-11 !w-auto py-0')}>
                <option value="ano">Ano letivo inteiro</option>
                <option value="t1">1º trimestre</option>
                <option value="t2">2º trimestre</option>
                <option value="t3">3º trimestre</option>
                {MONTHS.map((m, i) => (
                  <option key={m} value={`m${i + 1}`}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-[var(--text-heading)]">Turno</span>
              <select value={shift} onChange={(e) => setShift(e.target.value as ShiftId)} className={cx(inputCls, 'h-11 !w-auto py-0')}>
                <option value="all">Todos os turnos</option>
                {shiftsPresent.map((s) => (
                  <option key={s} value={s}>
                    {SHIFT_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-[var(--text-heading)]">Turma</span>
              <select value={classId} onChange={(e) => setClassId(e.target.value)} className={cx(inputCls, 'h-11 !w-auto max-w-[220px] py-0')}>
                <option value="all">Todas as turmas</option>
                {classesInShift.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-[220px] flex-1">
              <span className="mb-1.5 block text-[13px] font-semibold text-[var(--text-heading)]">Buscar estudante</span>
              <span className="relative block">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input type="search" placeholder="Nome, matrícula ou turma" value={search} onChange={(e) => setSearch(e.target.value)} className={cx(inputCls, 'h-11 pl-10')} />
              </span>
            </label>
            <div className="flex gap-2">
              <Button variant="secondary" icon={Settings2} onClick={() => setShowCfg(true)}>
                Pontuação
              </Button>
              <button
                type="button"
                aria-label="Atualizar"
                onClick={() => load()}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-heading)]"
              >
                <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-muted)]">
            <span className="font-semibold text-[var(--text-heading)]">Faixas por advertências no período:</span>
            {BANDS.map((b) => (
              <span key={b.id} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold" style={{ background: b.bg, color: b.fg }}>
                <span className="h-2 w-2 rounded-full" style={{ background: b.dot }} aria-hidden />
                {b.range} · {b.label}
              </span>
            ))}
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      <MetricStrip
        items={[
          { label: 'Estudantes no Radar', value: totals.inRadar, icon: Activity, hint: 'Com 1 ou mais advertências' },
          { label: 'Advertências', value: totals.adv, icon: ShieldAlert, hint: periodLabel },
          { label: 'Elogios', value: totals.elog, icon: Award, tone: 'success', hint: periodLabel },
          { label: 'Crítico ou máximo', value: totals.critical, icon: AlertTriangle, tone: totals.critical > 0 ? 'danger' : 'neutral', hint: 'Mais de 15 advertências' },
        ]}
      />

      <div className="grid items-start gap-6 xl:grid-cols-12">
        {/* estudantes */}
        <Card padded={false} className="overflow-hidden xl:col-span-7">
          <div className="flex flex-col gap-3 border-b border-[var(--border)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <h2 className="text-[17px] font-semibold text-[var(--text-heading)]">Estudantes</h2>
              <p className="text-[13px] text-[var(--text-muted)]">
                {periodLabel} · pontos do {pointsQuarter}º trimestre (começa em {fmtPts(cfg.base_points)})
              </p>
            </div>
            <Segmented
              label="Mostrar"
              value={view}
              onChange={(v: View) => setView(v)}
              items={[
                { id: 'radar', label: 'No Radar' },
                { id: 'todos', label: 'Todos' },
              ]}
            />
          </div>
          {loading ? (
            <div className="space-y-2 p-5">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="p-5">
              <EmptyState
                compact
                icon={Shield}
                title={search ? 'Nenhum estudante encontrado' : 'Nenhuma advertência neste período'}
                text={search ? 'Confira o nome, a matrícula ou os filtros de turno e turma.' : 'Quando um professor registrar uma advertência no Diário de Bordo, o estudante aparece aqui. Use "Todos" para ver a turma inteira.'}
              />
            </div>
          ) : (
            <ul className="max-h-[720px] divide-y divide-[var(--border)] overflow-y-auto">
              {rows.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setStudentId(r.id)} className="flex w-full flex-col gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[var(--bg-card-alt)] sm:flex-row sm:items-center sm:px-6">
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                      {r.photo_url ? <img src={r.photo_url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" /> : <Avatar name={r.name} size={40} />}
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-[var(--text-heading)]">{r.name}</span>
                        <span className="block truncate text-[12px] text-[var(--text-muted)]">
                          {[r.className, r.shiftId !== 'sem' ? SHIFT_LABEL[r.shiftId] : '', r.registration ? `Matrícula ${r.registration}` : ''].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-wrap items-center gap-3">
                      <span className="text-right">
                        <span className="block font-serif text-[20px] font-semibold leading-none tabular-nums text-[var(--text-heading)]">{r.adv}</span>
                        <span className="text-[11px] text-[var(--text-muted)]">advert.</span>
                      </span>
                      <span className="text-right">
                        <span className={cx('block font-serif text-[20px] font-semibold leading-none tabular-nums', r.points <= cfg.base_points / 2 ? 'text-[#B42318]' : 'text-[var(--text-heading)]')}>
                          {fmtPts(r.points)}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">pontos</span>
                      </span>
                      <BandBadge count={r.adv} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* turmas */}
        <Card className="xl:col-span-5">
          <CardHeader icon={Users} title="Índice das turmas" subtitle={periodLabel} />
          {loading ? (
            <Skeleton className="h-48" />
          ) : classRows.length === 0 ? (
            <EmptyState compact icon={Users} title="Nenhuma turma neste filtro" />
          ) : (
            <>
              <ul className="space-y-2">
                {visibleClasses.map((c) => (
                  <li key={c.id} className="rounded-2xl border border-[var(--border)] p-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--text-heading)]">{c.name}</p>
                        <p className="text-[12px] text-[var(--text-muted)]">
                          {[shiftOf(c.shift) !== 'sem' ? SHIFT_LABEL[shiftOf(c.shift)] : '', `${c.students} estudantes`, `${c.inRadar} no Radar`].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <BandBadge count={c.total} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span className="text-[var(--text-body)]">
                        <strong className="tabular-nums text-[var(--text-heading)]">{c.total}</strong> advertências · média {c.avg.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} por estudante
                        {c.projects > 0 ? ` · ${c.projects} projeto(s)` : ''}
                      </span>
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => { setClassId(c.id); setView('todos'); }}>
                          Ver estudantes
                        </Button>
                        <Button size="sm" variant="secondary" icon={ClipboardList} onClick={() => setProjectClassId(c.id)}>
                          Projeto
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {classRows.length > 8 && (
                <div className="mt-3 text-center">
                  <Button size="sm" variant="ghost" onClick={() => setShowAllClasses((v) => !v)}>
                    {showAllClasses ? 'Mostrar menos' : `Ver todas as ${classRows.length} turmas`}
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      {studentId && orgId && (
        <StudentModal
          orgId={orgId}
          year={year}
          cfg={cfg}
          student={students.find((s) => s.id === studentId) || null}
          className={(() => {
            const s = students.find((x) => x.id === studentId);
            const c = s?.class_id ? classById.get(s.class_id) : undefined;
            return [c?.name, c ? (shiftOf(c.shift) !== 'sem' ? SHIFT_LABEL[shiftOf(c.shift)] : '') : ''].filter(Boolean).join(' · ');
          })()}
          occurrences={occ.filter((o) => o.student_id === studentId)}
          actions={actions.filter((a) => a.student_id === studentId)}
          onClose={() => setStudentId(null)}
          onSaved={(text) => {
            setToast({ text, tone: 'success' });
            load(true);
          }}
        />
      )}

      {projectClassId && orgId && (
        <ProjectModal
          orgId={orgId}
          cls={classById.get(projectClassId) || null}
          projects={actions.filter((a) => a.class_id === projectClassId && a.type === 'projeto_coletivo')}
          onClose={() => setProjectClassId(null)}
          onSaved={(text) => {
            setToast({ text, tone: 'success' });
            setProjectClassId(null);
            load(true);
          }}
        />
      )}

      {showCfg && orgId && (
        <SettingsModal
          orgId={orgId}
          year={year}
          cfg={cfg}
          onClose={() => setShowCfg(false)}
          onSaved={(next) => {
            setCfg(next);
            setShowCfg(false);
            setToast({ text: 'Pontuação salva. Vale para os próximos registros do Diário de Bordo.', tone: 'success' });
          }}
        />
      )}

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

/* ------------------------------------------------------------------ */
/* Ficha do estudante                                                  */
/* ------------------------------------------------------------------ */

function StudentModal({
  orgId,
  year,
  cfg,
  student,
  className,
  occurrences,
  actions,
  onClose,
  onSaved,
}: {
  orgId: string;
  year: number;
  cfg: Cfg;
  student: RStudent | null;
  className: string;
  occurrences: ROcc[];
  actions: RAction[];
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  // advertência lançada pela coordenação/direção no atendimento
  const [advLevel, setAdvLevel] = useState<'leve' | 'media' | 'gravissima' | 'elogio'>('leve');
  const [advText, setAdvText] = useState('');
  const [advFamily, setAdvFamily] = useState(true);
  const [advWhats, setAdvWhats] = useState(false);
  const [advSaving, setAdvSaving] = useState(false);
  const [advMsg, setAdvMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const [type, setType] = useState('conversa');
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const byQuarter = [1, 2, 3].map((qq) => {
    const list = occurrences.filter((o) => (o.quarter || quarterOfMonth(Number(o.date.slice(5, 7)))) === qq);
    const adv = list.filter((o) => !o.is_positive);
    return { q: qq, adv: adv.length, elog: list.length - adv.length, points: Math.max(0, cfg.base_points - adv.reduce((a, o) => a + o.points, 0)) };
  });
  const totalAdv = occurrences.filter((o) => !o.is_positive).length;
  const timeline = [
    ...occurrences.map((o) => ({ kind: 'occ' as const, date: o.date, o })),
    ...actions.map((a) => ({ kind: 'act' as const, date: a.date, a })),
  ].sort((x, y) => (y.date || '').localeCompare(x.date || ''));

  const save = async () => {
    if (!student) return;
    if (!notes.trim()) {
      setErr('Descreva o que foi feito.');
      return;
    }
    setSaving(true);
    setErr(null);
    const { data, error } = await supabase.rpc('classium_pedagogico_register_action', {
      p: { organization_id: orgId, student_id: student.id, action_type: type, title: actionLabel(type), notes: notes.trim(), action_date: date },
    });
    setSaving(false);
    if (error || !data?.success) {
      setErr(data?.error || 'Não foi possível registrar. Tente de novo.');
      return;
    }
    setNotes('');
    onSaved(`Intervenção registrada na ficha de ${student.name}.`);
  };

  const currentQ = (() => {
    const m = new Date().getMonth() + 1;
    return m <= 4 ? 1 : m <= 8 ? 2 : 3;
  })();
  const balanceNow = byQuarter.find((b) => b.q === currentQ)?.points ?? cfg.base_points;
  const advPoints = advLevel === 'elogio' ? 0 : Number(cfg[advLevel]) || 0;

  const saveAdvertencia = async () => {
    if (!student) return;
    if (!advText.trim()) {
      setAdvMsg({ tone: 'danger', text: 'Descreva o que aconteceu.' });
      return;
    }
    setAdvSaving(true);
    setAdvMsg(null);
    const severity = advLevel === 'gravissima' ? 'Gravíssima' : advLevel === 'media' ? 'Média' : advLevel === 'elogio' ? 'Elogio' : 'Leve';
    const res = await conductRoutineRadarService.recordOccurrence({
      studentId: student.id,
      classId: student.class_id || undefined,
      recordType: advLevel,
      title: advLevel === 'elogio' ? 'Elogio' : `Advertência ${severity.toLowerCase()}`,
      description: advText.trim(),
      points: advPoints,
      items: [],
      notifyFamily: advFamily,
      alertPedagogical: true,
    });
    if (!res.success) {
      setAdvSaving(false);
      setAdvMsg({ tone: 'danger', text: res.error || 'Não foi possível registrar. Nada foi descontado.' });
      return;
    }
    let wa = '';
    if (advWhats) {
      const r = await conductRoutineRadarService.sendOccurrenceWhatsApp({
        studentId: student.id,
        studentName: student.name,
        isPositive: advLevel === 'elogio',
        severity,
        items: [],
        note: advText.trim(),
        deduction: advPoints,
        balance: res.newBalance,
        base: cfg.base_points,
      });
      wa = ` ${r.message}`;
    }
    setAdvSaving(false);
    setAdvText('');
    setAdvMsg({ tone: 'success', text: `Registrado${advPoints ? `: −${fmtPts(advPoints)} ponto(s)` : ''}.${advFamily ? ' A família foi avisada no portal.' : ''}${wa}` });
    onSaved(`Registro lançado para ${student.name}.`);
  };

  const print = () => {
    const el = document.getElementById('ficha-radar-print');
    if (!el) return;
    const w = window.open('', '_blank', 'width=900,height=1000');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Ficha disciplinar</title>
      <style>@page{size:A4;margin:14mm}body{font:12px/1.5 system-ui,sans-serif;color:#101828}h2{font-size:17px;margin:0}p{margin:2px 0}
      table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #D0D5DD;padding:5px 7px;text-align:left;vertical-align:top}th{background:#F2F4F7}
      .no-print{display:none}</style></head><body>${el.innerHTML}</body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };

  return (
    <Modal
      open={!!student}
      onClose={onClose}
      size="lg"
      title={student?.name || ''}
      subtitle={[className, student?.registration ? `Matrícula ${student.registration}` : ''].filter(Boolean).join(' · ') || 'Ficha disciplinar'}
      footer={
        <>
          <Button variant="secondary" icon={Printer} onClick={print}>
            Imprimir ficha
          </Button>
          <Button onClick={onClose}>Fechar</Button>
        </>
      }
    >
      {student && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--border)] sm:grid-cols-4">
            {byQuarter.map((b) => (
              <div key={b.q} className="bg-[var(--bg-card)] px-4 py-3">
                <p className="text-[12px] text-[var(--text-muted)]">{b.q}º trimestre</p>
                <p className="font-serif text-[20px] font-semibold tabular-nums text-[var(--text-heading)]">{fmtPts(b.points)} pts</p>
                <p className="text-[12px] text-[var(--text-muted)]">
                  {b.adv} advert. · {b.elog} elogio(s)
                </p>
              </div>
            ))}
            <div className="bg-[var(--bg-card)] px-4 py-3">
              <p className="text-[12px] text-[var(--text-muted)]">No ano</p>
              <p className="font-serif text-[20px] font-semibold tabular-nums text-[var(--text-heading)]">{totalAdv}</p>
              <BandBadge count={totalAdv} />
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border)] p-4">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[14px] font-semibold text-[var(--text-heading)]">Lançar advertência ou elogio</p>
              <span className="text-[12px] text-[var(--text-muted)]">Saldo no {currentQ}º trimestre: {fmtPts(balanceNow)} de {fmtPts(cfg.base_points)}</span>
            </div>
            {advMsg && (
              <div className="mb-3">
                <Alert tone={advMsg.tone}>{advMsg.text}</Alert>
              </div>
            )}
            <div className="mb-3 flex flex-wrap gap-2">
              {(
                [
                  ['leve', `Leve −${fmtPts(cfg.leve)}`],
                  ['media', `Média −${fmtPts(cfg.media)}`],
                  ['gravissima', `Gravíssima −${fmtPts(cfg.gravissima)}`],
                  ['elogio', 'Elogio'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={advLevel === id}
                  onClick={() => setAdvLevel(id)}
                  className={cx('rounded-full border px-3 py-1.5 text-[13px] font-semibold', advLevel === id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-body)]')}
                >
                  {label}
                </button>
              ))}
            </div>
            <Field label="O que aconteceu" required>
              {(id) => <textarea id={id} rows={3} value={advText} onChange={(e) => setAdvText(e.target.value)} placeholder="Relato objetivo do atendimento" className={cx(inputCls, 'resize-y')} />}
            </Field>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-4 text-[13px] text-[var(--text-body)]">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={advFamily} onChange={(e) => setAdvFamily(e.target.checked)} className="h-4 w-4" /> Avisar a família no portal
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={advWhats} onChange={(e) => setAdvWhats(e.target.checked)} className="h-4 w-4" /> Enviar pelo WhatsApp
                </label>
              </div>
              <Button icon={ShieldAlert} loading={advSaving} variant={advLevel === 'gravissima' ? 'danger' : 'primary'} onClick={saveAdvertencia}>
                Registrar
              </Button>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border)] p-4">
            <p className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Registrar intervenção</p>
            {err && (
              <div className="mb-3">
                <Alert tone="danger">{err}</Alert>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
              <Field label="Tipo">
                {(id) => (
                  <select id={id} value={type} onChange={(e) => setType(e.target.value)} className={inputCls}>
                    {ACTION_TYPES.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Data">
                {(id) => <input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />}
              </Field>
            </div>
            <div className="mt-3">
              <Field label="O que foi feito e combinado" required>
                {(id) => <textarea id={id} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: conversa sobre os atrasos; combinado chegar às 7h20 e retorno na próxima semana." className={cx(inputCls, 'resize-y')} />}
              </Field>
            </div>
            <div className="mt-3 flex justify-end">
              <Button icon={Save} loading={saving} onClick={save}>
                Registrar
              </Button>
            </div>
          </div>

          <div id="ficha-radar-print">
            <div className="hidden print:block">
              <h2>{student.name}</h2>
              <p>{[className, student.registration ? `Matrícula ${student.registration}` : '', `Ano letivo ${year}`].filter(Boolean).join(' · ')}</p>
            </div>
            <p className="mb-2 text-[14px] font-semibold text-[var(--text-heading)]">Histórico de {year}</p>
            {timeline.length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)]">Nenhum registro neste ano.</p>
            ) : (
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] text-[var(--text-muted)]">
                    <th className="border-b border-[var(--border)] py-2 pr-3 font-semibold">Data</th>
                    <th className="border-b border-[var(--border)] py-2 pr-3 font-semibold">Registro</th>
                    <th className="border-b border-[var(--border)] py-2 font-semibold">Por</th>
                  </tr>
                </thead>
                <tbody>
                  {timeline.map((t) =>
                    t.kind === 'occ' ? (
                      <tr key={`o-${t.o.id}`} className="align-top">
                        <td className="whitespace-nowrap border-b border-[var(--border)] py-2 pr-3 tabular-nums">{fmtDate(t.o.date)}</td>
                        <td className="border-b border-[var(--border)] py-2 pr-3">
                          <span className="flex flex-wrap items-center gap-2">
                            <strong className="text-[var(--text-heading)]">{t.o.title || (t.o.is_positive ? 'Elogio' : 'Advertência')}</strong>
                            <Badge tone={t.o.is_positive ? 'success' : sevTone(t.o.severity)}>{t.o.is_positive ? 'Elogio' : t.o.severity || 'Advertência'}</Badge>
                            {!t.o.is_positive && t.o.points > 0 && <span className="text-[12px] text-[var(--text-muted)]">−{fmtPts(t.o.points)} pt</span>}
                          </span>
                          {t.o.description && <span className="mt-0.5 block text-[var(--text-body)]">{t.o.description}</span>}
                        </td>
                        <td className="border-b border-[var(--border)] py-2 text-[var(--text-muted)]">{t.o.by || '—'}</td>
                      </tr>
                    ) : (
                      <tr key={`a-${t.a.id}`} className="align-top">
                        <td className="whitespace-nowrap border-b border-[var(--border)] py-2 pr-3 tabular-nums">{fmtDate(t.a.date)}</td>
                        <td className="border-b border-[var(--border)] py-2 pr-3">
                          <span className="flex flex-wrap items-center gap-2">
                            <strong className="text-[var(--text-heading)]">{t.a.title || actionLabel(t.a.type)}</strong>
                            <Badge tone="accent">Intervenção</Badge>
                          </span>
                          {t.a.notes && <span className="mt-0.5 block text-[var(--text-body)]">{t.a.notes}</span>}
                        </td>
                        <td className="border-b border-[var(--border)] py-2 text-[var(--text-muted)]">{t.a.by || '—'}</td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Projeto de convivência da turma                                     */
/* ------------------------------------------------------------------ */

function ProjectModal({
  orgId,
  cls,
  projects,
  onClose,
  onSaved,
}: {
  orgId: string;
  cls: RClass | null;
  projects: RAction[];
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [strategy, setStrategy] = useState('');
  const [date, setDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (!cls) return;
    if (!title.trim()) {
      setErr('Dê um nome ao projeto.');
      return;
    }
    setSaving(true);
    setErr(null);
    const notes = [goal.trim() && `Objetivo: ${goal.trim()}`, strategy.trim() && `Como será feito: ${strategy.trim()}`].filter(Boolean).join('\n');
    const { data, error } = await supabase.rpc('classium_pedagogico_register_action', {
      p: { organization_id: orgId, class_id: cls.id, action_type: 'projeto_coletivo', title: title.trim(), notes: notes || null, action_date: date },
    });
    setSaving(false);
    if (error || !data?.success) {
      setErr(data?.error || 'Não foi possível salvar o projeto. Tente de novo.');
      return;
    }
    onSaved(`Projeto de convivência registrado para ${cls.name}.`);
  };

  return (
    <Modal
      open={!!cls}
      onClose={() => !saving && onClose()}
      size="md"
      title="Projeto de convivência"
      subtitle={cls?.name}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancelar
          </Button>
          <Button icon={Save} loading={saving} onClick={save}>
            Salvar projeto
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {err && <Alert tone="danger">{err}</Alert>}
        <Field label="Nome do projeto" required>
          {(id) => <input id={id} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Combinados da turma" className={inputCls} />}
        </Field>
        <Field label="Objetivo">
          {(id) => <textarea id={id} rows={2} value={goal} onChange={(e) => setGoal(e.target.value)} className={cx(inputCls, 'resize-y')} />}
        </Field>
        <Field label="Como será feito">
          {(id) => <textarea id={id} rows={3} value={strategy} onChange={(e) => setStrategy(e.target.value)} className={cx(inputCls, 'resize-y')} />}
        </Field>
        <Field label="Data de início">
          {(id) => <input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} className={cx(inputCls, 'sm:w-48')} />}
        </Field>
        {projects.length > 0 && (
          <div className="border-t border-[var(--border)] pt-4">
            <p className="mb-2 text-[13px] font-semibold text-[var(--text-heading)]">Projetos já registrados</p>
            <ul className="space-y-2 text-[13px]">
              {projects.map((p) => (
                <li key={p.id} className="rounded-xl bg-[var(--bg-card-alt)] px-3 py-2">
                  <strong className="text-[var(--text-heading)]">{p.title || 'Projeto'}</strong> · {fmtDate(p.date)}
                  {p.by ? ` · ${p.by}` : ''}
                  {p.notes && <span className="mt-0.5 block whitespace-pre-line text-[var(--text-body)]">{p.notes}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Pontuação                                                           */
/* ------------------------------------------------------------------ */

function SettingsModal({ orgId, year, cfg, onClose, onSaved }: { orgId: string; year: number; cfg: Cfg; onClose: () => void; onSaved: (c: Cfg) => void }) {
  const [base, setBase] = useState(String(cfg.base_points).replace('.', ','));
  const [leve, setLeve] = useState(String(cfg.leve).replace('.', ','));
  const [media, setMedia] = useState(String(cfg.media).replace('.', ','));
  const [grav, setGrav] = useState(String(cfg.gravissima).replace('.', ','));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const num = (v: string) => Number(v.replace(',', '.'));

  const save = async () => {
    const b = num(base);
    const l = num(leve);
    const m = num(media);
    const g = num(grav);
    if ([b, l, m, g].some((x) => !Number.isFinite(x))) {
      setErr('Preencha todos os valores com números.');
      return;
    }
    setSaving(true);
    setErr(null);
    const { data, error } = await supabase.rpc('classium_save_conduct_settings', { p_org: orgId, p_year: year, p_base: b, p_leve: l, p_media: m, p_gravissima: g });
    setSaving(false);
    if (error || !data?.success) {
      const msg = (error?.message || '').toLowerCase();
      setErr(msg.includes('could not find the function') ? 'O sistema da escola precisa de uma atualização. Avise o suporte.' : data?.error || 'Não foi possível salvar. Tente de novo.');
      return;
    }
    const s = data.settings;
    onSaved({ ...s, base_points: Number(s.base_points), leve: Number(s.leve), media: Number(s.media), gravissima: Number(s.gravissima) });
  };

  const fields: [string, string, (v: string) => void, string][] = [
    ['Pontos no início de cada trimestre', base, setBase, 'Cada estudante começa o trimestre com esse valor'],
    ['Desconto da advertência leve', leve, setLeve, 'Atrasos, falta de material, conversa paralela…'],
    ['Desconto da advertência média', media, setMedia, 'Celular sem autorização, linguagem imprópria…'],
    ['Desconto da advertência gravíssima', grav, setGrav, 'Agressão, bullying, saída sem autorização…'],
  ];

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      size="md"
      title="Pontuação de comportamento"
      subtitle={`Ano letivo ${year} · vale para o Diário de Bordo, o Radar e o Portal da Família`}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancelar
          </Button>
          <Button icon={Save} loading={saving} onClick={save}>
            Salvar pontuação
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {err && <Alert tone="danger">{err}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map(([label, value, set, hint]) => (
            <Field key={label} label={label} hint={hint}>
              {(id) => <input id={id} inputMode="decimal" value={value} onChange={(e) => set(e.target.value.replace(/[^\d.,]/g, ''))} className={cx(inputCls, 'tabular-nums')} />}
            </Field>
          ))}
        </div>
        <Alert tone="info">
          Os novos valores valem para os próximos registros. As advertências já lançadas mantêm o desconto que tinham.
          {cfg.custom && cfg.updated_by_name ? ` Última alteração: ${cfg.updated_by_name}${cfg.updated_at ? ` em ${new Date(cfg.updated_at).toLocaleDateString('pt-BR')}` : ''}.` : ''}
        </Alert>
      </div>
    </Modal>
  );
}

export default RadarDisciplinarTab;