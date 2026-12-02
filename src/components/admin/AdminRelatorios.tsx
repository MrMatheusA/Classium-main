import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarCheck, ChevronLeft, ChevronRight, Eye, FileText, IdCard, Printer, RefreshCw, ShieldAlert, TrendingUp, Users, type LucideIcon } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { useChartTheme } from '../../theme/PanelThemeContext';
import { supabase } from '../../lib/supabase';
import { resolveOrgId } from '../../services/tenant';
import { Alert, Button, Card, CardHeader, EmptyState, Field, Modal, Skeleton, cx, inputCls, EASE } from '../ui/kit';

/**
 * Relatórios do Gestor
 * Tudo vem do que já está lançado na escola: chamada dos professores (frequência) e
 * Diário de Bordo (convivência). Sem números de exemplo.
 */

type ReportType = 'frequencia' | 'disciplinar' | 'ficha';

const REPORT_TYPES: { id: ReportType; label: string; description: string; icon: LucideIcon; needsStudent?: boolean }[] = [
  { id: 'frequencia', label: 'Frequência', description: 'Presenças, faltas e faltas justificadas da turma ou do estudante no ano.', icon: CalendarCheck },
  { id: 'disciplinar', label: 'Acompanhamento disciplinar', description: 'Advertências e elogios do Diário de Bordo, com a pontuação de comportamento.', icon: ShieldAlert },
  { id: 'ficha', label: 'Ficha do estudante', description: 'Resumo de um estudante: dados, frequência e convivência por trimestre.', icon: IdCard, needsStudent: true },
];

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

interface RClass {
  id: string;
  name: string;
  shift: string;
  reference_teacher_name?: string | null;
}
interface RStudent {
  id: string;
  name: string;
  class_id: string | null;
  registration: string;
  birth_date?: string | null;
}
interface RAtt {
  student_id: string;
  present: number;
  absent: number;
  justified: number;
  total: number;
}
interface ROcc {
  id: string;
  student_id: string;
  date: string;
  is_positive: boolean;
  severity: string | null;
  points: number;
  title: string | null;
  description: string | null;
  by: string | null;
}
interface ReportData {
  classes: RClass[];
  students: RStudent[];
  attendance: RAtt[];
  attendance_by_month: { month: number; present: number; absent: number; justified: number }[];
  occurrences: ROcc[];
  settings: { base_points: number };
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmtDate = (iso?: string | null) => {
  const [y, m, d] = (iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '—';
};
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 1000) / 10}%`.replace('.', ',') : '—');
const fmtPts = (n: number) => (Math.round(n * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const quarterOf = (iso: string) => {
  const m = Number(iso.slice(5, 7));
  return m <= 4 ? 1 : m <= 8 ? 2 : 3;
};
const shiftLabel = (v?: string | null) => {
  const s = (v || '').toLowerCase();
  if (s.includes('matut') || s.includes('manh') || s.startsWith('1')) return 'Manhã';
  if (s.includes('vesp') || s.includes('tard') || s.startsWith('2')) return 'Tarde';
  if (s.includes('not') || s.includes('noit') || s.startsWith('3')) return 'Noite';
  if (s.includes('integ')) return 'Integral';
  return '';
};

export function AdminRelatorios() {
  const { schoolInfo } = usePlatform();
  const chart = useChartTheme();
  const thisYear = new Date().getFullYear();

  const [orgId, setOrgId] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState<string>(schoolInfo?.name || '');
  const [year, setYear] = useState(thisYear);
  const [type, setType] = useState<ReportType>('frequencia');
  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');

  const [all, setAll] = useState<ReportData | null>(null); // escola inteira (gráficos e listas)
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<ReportData | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    resolveOrgId().then((id) => {
      if (id) setOrgId(id);
      else {
        setError('Não foi possível identificar a escola. Saia e entre de novo.');
        setLoading(false);
      }
    });
    supabase.rpc('classium_school_header').then(({ data }) => {
      const o: any = data?.organization || {};
      if (o.trade_name || o.name) setSchoolName(o.trade_name || o.name);
    });
  }, []);

  const fetchData = useCallback(
    async (cls?: string, st?: string): Promise<{ data?: ReportData; error?: string }> => {
      if (!orgId) return { error: 'Escola não identificada.' };
      const { data, error: err } = await supabase.rpc('classium_report_data', { p_org: orgId, p_year: year, p_class: cls || null, p_student: st || null });
      if (err || !data?.success) {
        const m = (err?.message || '').toLowerCase();
        return { error: m.includes('could not find the function') ? 'O sistema da escola precisa de uma atualização para os relatórios. Avise o suporte.' : data?.error || 'Não foi possível carregar os dados.' };
      }
      return {
        data: {
          ...data,
          occurrences: (data.occurrences || []).map((o: any) => ({ ...o, points: Number(o.points) || 0 })),
          settings: { base_points: Number(data.settings?.base_points) || 20 },
        },
      };
    },
    [orgId, year],
  );

  const loadAll = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    const r = await fetchData();
    if (r.error) setError(r.error);
    else {
      setError(null);
      setAll(r.data!);
    }
    setLoading(false);
  }, [orgId, fetchData]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const classes = all?.classes || [];
  const studentsOfClass = useMemo(() => (all?.students || []).filter((s) => !classId || s.class_id === classId), [all, classId]);
  useEffect(() => {
    if (studentId && !studentsOfClass.some((s) => s.id === studentId)) setStudentId('');
  }, [studentsOfClass, studentId]);

  const meta = REPORT_TYPES.find((r) => r.id === type)!;
  const selectedClass = classes.find((c) => c.id === classId) || null;
  const selectedStudent = (all?.students || []).find((s) => s.id === studentId) || null;
  const canGenerate = meta.needsStudent ? !!studentId : true;

  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canGenerate) return;
    setDocLoading(true);
    setDocError(null);
    const r = await fetchData(classId, studentId);
    setDocLoading(false);
    if (r.error) {
      setDocError(r.error);
      return;
    }
    setDoc(r.data!);
    setPreviewOpen(true);
  };

  /* ---------------- gráficos (escola, turma ou estudante escolhidos) ---------------- */
  const chartScope = useMemo(() => {
    if (!all) return null;
    const ids = new Set((all.students || []).filter((s) => (!classId || s.class_id === classId) && (!studentId || s.id === studentId)).map((s) => s.id));
    const occ = all.occurrences.filter((o) => !classId && !studentId ? true : ids.has(o.student_id));
    const conv = MONTHS.map((name, i) => ({
      name,
      Advertências: occ.filter((o) => !o.is_positive && Number(o.date.slice(5, 7)) === i + 1).length,
      Elogios: occ.filter((o) => o.is_positive && Number(o.date.slice(5, 7)) === i + 1).length,
    }));
    return { conv, hasConv: occ.length > 0 };
  }, [all, classId, studentId]);

  // frequência por mês respeitando o filtro: usa a escola inteira, ou busca da turma/estudante
  const [attMonth, setAttMonth] = useState<ReportData['attendance_by_month']>([]);
  useEffect(() => {
    if (!orgId) return;
    if (!classId && !studentId) {
      setAttMonth(all?.attendance_by_month || []);
      return;
    }
    let alive = true;
    fetchData(classId, studentId).then((r) => alive && setAttMonth(r.data?.attendance_by_month || []));
    return () => {
      alive = false;
    };
  }, [orgId, classId, studentId, all, fetchData]);
  const freqChart = MONTHS.map((name, i) => {
    const m = attMonth.find((x) => x.month === i + 1);
    const total = m ? m.present + m.absent + m.justified : 0;
    return { name, 'Presença (%)': total ? Math.round((m!.present / total) * 1000) / 10 : null };
  }).filter((x) => x['Presença (%)'] !== null);

  /* ---------------- documento ---------------- */
  const scopeLabel = selectedStudent ? selectedStudent.name : selectedClass ? selectedClass.name : 'Escola inteira';

  const buildDocHtml = (d: ReportData) => {
    const classById = new Map(d.classes.map((c) => [c.id, c]));
    const attBy = new Map(d.attendance.map((a) => [a.student_id, a]));
    const header = `<header><div><h1>${esc(schoolName || 'Escola')}</h1><p>${esc(meta.label)} · Ano letivo ${year}</p></div>
      <div class="r"><p>${esc(selectedClass?.name || (selectedStudent ? classById.get(selectedStudent.class_id || '')?.name || '' : 'Todas as turmas'))}</p><p>Emitido em ${new Date().toLocaleDateString('pt-BR')}</p></div></header>
      <h2>${esc(meta.label)}</h2><p class="sub">${esc(scopeLabel)}</p>`;
    const sig = `<div class="sig"><div>Coordenação pedagógica</div><div>Secretaria escolar</div></div>`;

    if (type === 'frequencia') {
      const rows = d.students
        .map((s) => ({ s, a: attBy.get(s.id) || { present: 0, absent: 0, justified: 0, total: 0 } }))
        .map(
          ({ s, a }, i) => `<tr><td class="c">${i + 1}</td><td>${esc(s.name)}${s.registration ? `<br><small>Matrícula ${esc(s.registration)}</small>` : ''}</td>
            <td>${esc(classById.get(s.class_id || '')?.name || '—')}</td><td class="c">${a.total}</td><td class="c">${a.present}</td><td class="c">${a.absent}</td><td class="c">${a.justified}</td><td class="c b">${pct(a.present, a.total)}</td></tr>`,
        )
        .join('');
      const t = d.attendance.reduce((acc, a) => ({ p: acc.p + a.present, f: acc.f + a.absent, j: acc.j + a.justified, n: acc.n + a.total }), { p: 0, f: 0, j: 0, n: 0 });
      return `${header}<table><thead><tr><th class="c">#</th><th>Estudante</th><th>Turma</th><th class="c">Registros</th><th class="c">Presenças</th><th class="c">Faltas</th><th class="c">Justificadas</th><th class="c">Presença</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="8" class="c">Nenhum estudante.</td></tr>'}</tbody>
        <tfoot><tr><td colspan="3">Total</td><td class="c">${t.n}</td><td class="c">${t.p}</td><td class="c">${t.f}</td><td class="c">${t.j}</td><td class="c">${pct(t.p, t.n)}</td></tr></tfoot></table>
        ${t.n === 0 ? '<p class="sub">Ainda não há chamada registrada pelos professores neste ano.</p>' : ''}${sig}`;
    }

    if (type === 'disciplinar') {
      const base = d.settings.base_points;
      const q = year === thisYear ? quarterOf(new Date().toISOString().slice(0, 10)) : 3;
      const per = d.students.map((s) => {
        const list = d.occurrences.filter((o) => o.student_id === s.id);
        const adv = list.filter((o) => !o.is_positive);
        const lostQ = adv.filter((o) => quarterOf(o.date) === q).reduce((a, o) => a + o.points, 0);
        return { s, adv: adv.length, elog: list.length - adv.length, grav: adv.filter((o) => /grav/i.test(o.severity || '')).length, pts: Math.max(0, base - lostQ), list };
      });
      const summary = per
        .map(
          (p, i) => `<tr><td class="c">${i + 1}</td><td>${esc(p.s.name)}</td><td>${esc(classById.get(p.s.class_id || '')?.name || '—')}</td><td class="c">${p.adv}</td><td class="c">${p.grav}</td><td class="c">${p.elog}</td><td class="c b">${fmtPts(p.pts)}</td></tr>`,
        )
        .join('');
      const detail = d.occurrences
        .slice()
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((o) => {
          const s = d.students.find((x) => x.id === o.student_id);
          return `<tr><td>${fmtDate(o.date)}</td>${selectedStudent ? '' : `<td>${esc(s?.name || '')}</td>`}<td>${o.is_positive ? 'Elogio' : esc(o.severity || 'Advertência')}</td><td><strong>${esc(o.title || '')}</strong>${o.description ? ` — ${esc(o.description)}` : ''}</td><td class="c">${o.is_positive ? '—' : `−${fmtPts(o.points)}`}</td><td>${esc(o.by || '')}</td></tr>`;
        })
        .join('');
      return `${header}<h3>Resumo por estudante (pontos do ${q}º trimestre, base ${fmtPts(base)})</h3>
        <table><thead><tr><th class="c">#</th><th>Estudante</th><th>Turma</th><th class="c">Advertências</th><th class="c">Gravíssimas</th><th class="c">Elogios</th><th class="c">Pontos</th></tr></thead><tbody>${summary || '<tr><td colspan="7" class="c">Nenhum estudante.</td></tr>'}</tbody></table>
        <h3>Registros do ano</h3>
        <table><thead><tr><th>Data</th>${selectedStudent ? '' : '<th>Estudante</th>'}<th>Tipo</th><th>Registro</th><th class="c">Pontos</th><th>Por</th></tr></thead><tbody>${detail || `<tr><td colspan="${selectedStudent ? 5 : 6}" class="c">Nenhum registro no Diário de Bordo neste ano.</td></tr>`}</tbody></table>${sig}`;
    }

    // ficha
    const s = d.students[0];
    if (!s) return `${header}<p>Estudante não encontrado.</p>`;
    const a = attBy.get(s.id) || { present: 0, absent: 0, justified: 0, total: 0 };
    const base = d.settings.base_points;
    const quarters = [1, 2, 3]
      .map((q) => {
        const list = d.occurrences.filter((o) => quarterOf(o.date) === q);
        const adv = list.filter((o) => !o.is_positive);
        return `<tr><td>${q}º trimestre</td><td class="c">${adv.length}</td><td class="c">${list.length - adv.length}</td><td class="c b">${fmtPts(Math.max(0, base - adv.reduce((x, o) => x + o.points, 0)))}</td></tr>`;
      })
      .join('');
    const last = d.occurrences
      .slice(-15)
      .reverse()
      .map((o) => `<tr><td>${fmtDate(o.date)}</td><td>${o.is_positive ? 'Elogio' : esc(o.severity || 'Advertência')}</td><td>${esc(o.title || '')}${o.description ? ` — ${esc(o.description)}` : ''}</td><td>${esc(o.by || '')}</td></tr>`)
      .join('');
    const cls = classById.get(s.class_id || '');
    return `${header}
      <table class="kv"><tbody>
        <tr><th>Estudante</th><td>${esc(s.name)}</td><th>Matrícula</th><td>${esc(s.registration || '—')}</td></tr>
        <tr><th>Turma</th><td>${esc(cls?.name || '—')}</td><th>Turno</th><td>${esc(shiftLabel(cls?.shift) || '—')}</td></tr>
        <tr><th>Nascimento</th><td>${fmtDate(s.birth_date)}</td><th>Professor(a) referência</th><td>${esc(cls?.reference_teacher_name || '—')}</td></tr>
      </tbody></table>
      <h3>Frequência</h3>
      <table><thead><tr><th class="c">Registros</th><th class="c">Presenças</th><th class="c">Faltas</th><th class="c">Justificadas</th><th class="c">Presença</th></tr></thead>
      <tbody><tr><td class="c">${a.total}</td><td class="c">${a.present}</td><td class="c">${a.absent}</td><td class="c">${a.justified}</td><td class="c b">${pct(a.present, a.total)}</td></tr></tbody></table>
      <h3>Convivência por trimestre</h3>
      <table><thead><tr><th>Período</th><th class="c">Advertências</th><th class="c">Elogios</th><th class="c">Pontos (base ${fmtPts(base)})</th></tr></thead><tbody>${quarters}</tbody></table>
      <h3>Últimos registros do Diário de Bordo</h3>
      <table><thead><tr><th>Data</th><th>Tipo</th><th>Registro</th><th>Por</th></tr></thead><tbody>${last || '<tr><td colspan="4" class="c">Nenhum registro neste ano.</td></tr>'}</tbody></table>${sig}`;
  };

  const print = () => {
    if (!doc) return;
    const w = window.open('', '_blank', 'width=1000,height=900');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(meta.label)}</title>
      <style>@page{size:A4;margin:14mm 12mm}
      body{font:11.5px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1B2230;margin:0}
      header{display:flex;justify-content:space-between;gap:16px;border-bottom:2px solid #1B2230;padding-bottom:8px}
      h1{font-size:16px;margin:0}h2{text-align:center;font-size:15px;margin:16px 0 2px;text-transform:uppercase;letter-spacing:.05em}
      h3{font-size:12.5px;margin:16px 0 6px;padding:4px 6px;background:#F2F4F7}
      p{margin:2px 0}.r{text-align:right;color:#667085}.sub{text-align:center;color:#475467;margin-bottom:10px}
      table{width:100%;border-collapse:collapse;margin-top:4px}thead{display:table-header-group}tfoot{display:table-footer-group}tr{break-inside:avoid}
      th,td{border:1px solid #98A2B3;padding:4px 6px;text-align:left;vertical-align:top}th{background:#F9FAFB;font-size:10.5px}
      .kv th{width:18%}.c{text-align:center}.b{font-weight:700}small{color:#667085}tfoot td{font-weight:700;background:#F9FAFB}
      .sig{display:flex;justify-content:space-around;margin-top:56px}.sig div{border-top:1px solid #98A2B3;width:220px;text-align:center;padding-top:4px;color:#667085}
      </style></head><body>${buildDocHtml(doc)}<script>window.onload=function(){setTimeout(function(){window.print()},150)}</script></body></html>`);
    w.document.close();
    w.focus();
  };

  return (
    <div className="space-y-6 text-left">
      <Card>
        <CardHeader
          icon={FileText}
          title="Emitir relatório"
          subtitle="Com os dados lançados pelos professores (chamada e Diário de Bordo). O documento abre pronto para imprimir ou salvar em PDF."
          action={
            <div className="flex h-10 items-center gap-1 rounded-full border border-[var(--border)] px-1">
              <button type="button" aria-label="Ano anterior" onClick={() => setYear((y) => y - 1)} className="rounded-full p-1.5 hover:bg-[var(--bg-card-alt)]">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[44px] text-center text-[14px] font-semibold tabular-nums text-[var(--text-heading)]">{year}</span>
              <button type="button" aria-label="Próximo ano" onClick={() => setYear((y) => y + 1)} className="rounded-full p-1.5 hover:bg-[var(--bg-card-alt)]">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          }
        />

        <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Tipo de relatório">
          {REPORT_TYPES.map((r, i) => {
            const active = r.id === type;
            const Icon = r.icon;
            return (
              <motion.button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setType(r.id)}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: i * 0.05, ease: EASE }}
                className={cx('rounded-3xl border p-4 text-left transition-all', active ? 'border-[var(--accent)]' : 'border-[var(--border)] hover:border-[var(--accent)]')}
                style={{ background: active ? 'var(--accent-soft)' : 'var(--bg-card)' }}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl" style={active ? { background: 'var(--accent)', color: 'var(--accent-fg)' } : { background: 'var(--bg-card-alt)', color: 'var(--accent)' }}>
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <p className="mt-3 text-[15px] font-semibold text-[var(--text-heading)]">{r.label}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">{r.description}</p>
              </motion.button>
            );
          })}
        </div>

        {error && (
          <div className="mt-4">
            <Alert tone="danger">{error}</Alert>
          </div>
        )}

        <form onSubmit={generate} className="mt-5 grid items-end gap-4 border-t border-[var(--border)] pt-5 md:grid-cols-[1fr_1.4fr_auto]">
          <Field label="Turma">
            {(id) => (
              <select id={id} value={classId} onChange={(e) => setClassId(e.target.value)} className={inputCls} disabled={loading}>
                <option value="">Todas as turmas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {shiftLabel(c.shift) ? ` · ${shiftLabel(c.shift)}` : ''}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={meta.needsStudent ? 'Estudante' : 'Estudante (opcional)'} required={meta.needsStudent}>
            {(id) => (
              <select id={id} value={studentId} onChange={(e) => setStudentId(e.target.value)} className={inputCls} disabled={loading}>
                <option value="">{meta.needsStudent ? 'Escolha o estudante' : 'Turma inteira'}</option>
                {studentsOfClass.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.registration ? ` · ${s.registration}` : ''}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Button type="submit" icon={Eye} loading={docLoading} disabled={!canGenerate || loading}>
            Visualizar
          </Button>
        </form>
        {docError && (
          <div className="mt-3">
            <Alert tone="danger">{docError}</Alert>
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            icon={TrendingUp}
            title="Frequência"
            subtitle={`Presença por mês · ${scopeLabel} · ${year}`}
            action={
              <button type="button" aria-label="Atualizar" onClick={loadAll} className="rounded-full p-2 text-[var(--text-muted)] hover:bg-[var(--bg-card-alt)]">
                <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
              </button>
            }
          />
          {loading ? (
            <Skeleton className="h-64" />
          ) : freqChart.length === 0 ? (
            <EmptyState compact icon={CalendarCheck} title="Sem chamada registrada" text="O gráfico aparece quando os professores fizerem a chamada das turmas." />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={freqChart} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke={chart.grid} vertical={false} />
                  <XAxis dataKey="name" {...chart.axis} />
                  <YAxis domain={[0, 100]} {...chart.axis} />
                  <Tooltip {...chart.tooltip} />
                  <Line type="monotone" dataKey="Presença (%)" stroke={chart.accent} strokeWidth={2.5} dot={{ r: 3, fill: chart.accent }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader icon={Users} title="Convivência" subtitle={`Advertências e elogios por mês · ${scopeLabel}`} />
          {loading ? (
            <Skeleton className="h-64" />
          ) : !chartScope?.hasConv ? (
            <EmptyState compact icon={ShieldAlert} title="Sem registros no Diário de Bordo" text="O gráfico aparece quando os professores registrarem advertências ou elogios." />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartScope.conv} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={4}>
                  <CartesianGrid stroke={chart.grid} vertical={false} />
                  <XAxis dataKey="name" {...chart.axis} />
                  <YAxis allowDecimals={false} {...chart.axis} />
                  <Tooltip {...chart.tooltip} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: chart.muted }} />
                  <Bar dataKey="Elogios" fill={chart.accent} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Advertências" fill={chart.danger} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={previewOpen && !!doc}
        onClose={() => setPreviewOpen(false)}
        size="lg"
        title={meta.label}
        subtitle={`${scopeLabel} · ${year}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPreviewOpen(false)}>
              Fechar
            </Button>
            <Button icon={Printer} onClick={print}>
              Imprimir / PDF
            </Button>
          </>
        }
      >
        {doc && (
          <div className="rounded-2xl bg-[var(--bg-card-alt)] p-3 sm:p-5">
            <iframe title="Prévia do relatório" className="h-[60vh] w-full rounded-xl bg-white" srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>
              body{font:12px/1.45 system-ui,sans-serif;color:#1B2230;margin:24px}header{display:flex;justify-content:space-between;border-bottom:2px solid #1B2230;padding-bottom:8px}
              h1{font-size:16px;margin:0}h2{text-align:center;font-size:15px;margin:16px 0 2px;text-transform:uppercase}h3{font-size:12.5px;margin:16px 0 6px;padding:4px 6px;background:#F2F4F7}
              p{margin:2px 0}.r{text-align:right;color:#667085}.sub{text-align:center;color:#475467;margin-bottom:10px}table{width:100%;border-collapse:collapse}
              th,td{border:1px solid #98A2B3;padding:4px 6px;text-align:left;vertical-align:top}th{background:#F9FAFB}.c{text-align:center}.b{font-weight:700}small{color:#667085}
              tfoot td{font-weight:700;background:#F9FAFB}.sig{display:flex;justify-content:space-around;margin-top:48px}.sig div{border-top:1px solid #98A2B3;width:200px;text-align:center;padding-top:4px;color:#667085}
              </style></head><body>${buildDocHtml(doc)}</body></html>`} />
          </div>
        )}
      </Modal>
    </div>
  );
}

export default AdminRelatorios;