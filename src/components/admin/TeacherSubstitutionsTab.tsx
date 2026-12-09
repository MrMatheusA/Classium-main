import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Send,
  Trash2,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { resolveOrgId } from '../../services/tenant';
import { classScheduleService } from '../../services/schedule/classScheduleService';
import {
  AvailabilityData,
  AvailabilityEntry,
  AvailabilityPeriod,
  BoardItem,
  SubstitutionBoardRow,
  teacherSubstitutionsService,
} from '../../services/schedule/teacherSubstitutionsService';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';
import { ConfirmModal, Segmented } from '../ui/ModuleParts';
import { enviarWhatsApp, formatarTelefoneBR, normalizarTelefoneBR } from '../../services/whatsapp/clarixzapService';

/**
 * Pedagógico › Substituição de professores
 * 1. Quadro de disponibilidade (professores de projeto / aula residual por dia e horário)
 * 2. Quadros de substituição (professor ausente → turmas e substitutos)
 * Professores, turmas, horários e grade vêm do cadastro da escola. Nada de exemplo.
 */

interface TeacherSubstitutionsTabProps {
  organizationId?: string;
}

/** Mantido para quem importa o tipo */
export type SubstitutionBoard = SubstitutionBoardRow;

const SHIFTS = [
  { key: '1º Turno (Matutino)', label: 'Manhã' },
  { key: '2º Turno (Vespertino)', label: 'Tarde' },
  { key: '3º Turno (Noturno)', label: 'Noite' },
];
const shiftLabel = (k: string) => SHIFTS.find((s) => s.key === k)?.label || k;
function shiftKeyOf(value?: string | null): string | null {
  const s = (value || '').toLowerCase();
  if (!s) return null;
  if (s.includes('matut') || s.includes('manh') || s.startsWith('1')) return SHIFTS[0].key;
  if (s.includes('vesp') || s.includes('tard') || s.startsWith('2')) return SHIFTS[1].key;
  if (s.includes('not') || s.includes('noit') || s.startsWith('3')) return SHIFTS[2].key;
  return null;
}

const DAYS = [
  { n: 1, label: 'Segunda' },
  { n: 2, label: 'Terça' },
  { n: 3, label: 'Quarta' },
  { n: 4, label: 'Quinta' },
  { n: 5, label: 'Sexta' },
];
const ORIGINS = ['Projeto', 'Aula residual', 'Aula remanescente', 'Banco de horas', 'Outra'];

interface Teacher {
  id: string;
  name: string;
  subject: string | null;
}
interface SchoolClass {
  id: string;
  name: string;
  shiftKey: string | null;
}
interface Lesson {
  class_id: string;
  day: number;
  period: number;
  start: string;
  end: string;
  subject: string;
  teacher: string;
}

const norm = (s?: string | null) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^(prof(a|\.|essora|essor)?\.?\s+)/, '').trim();
const hhmm = (t?: string | null) => (t ? String(t).slice(0, 5) : '');
const overlaps = (a1: string, a2: string, b1: string, b2: string) => !!a1 && !!a2 && !!b1 && !!b2 && a1 < b2 && a2 > b1;
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const weekdayOf = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d).getDay() : 0;
};
const fmtDate = (iso: string) => {
  const [y, m, d] = (iso || '').slice(0, 10).split('-');
  return y ? `${d}/${m}/${y}` : '—';
};
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'accent' }> = {
  rascunho: { label: 'Rascunho', tone: 'warning' },
  confirmada: { label: 'Confirmado', tone: 'success' },
  realizada: { label: 'Realizado', tone: 'accent' },
  cancelada: { label: 'Cancelado', tone: 'danger' },
};

function openPrint(title: string, body: string, landscape = false) {
  const w = window.open('', '_blank', 'width=1100,height=900');
  if (!w) return;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
    <style>@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:12mm}
    body{font:12px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#101828;margin:0}
    .head{text-align:center;border-bottom:2px solid #101828;padding-bottom:6px;margin-bottom:10px}
    h1{font-size:16px;margin:0;text-transform:uppercase}h2{font-size:14px;margin:4px 0 0}p{margin:3px 0}
    table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{break-inside:avoid}
    th,td{border:1px solid #667085;padding:6px;vertical-align:top;text-align:left}th{background:#F2F4F7}
    .c{text-align:center}.muted{color:#667085}.na{color:#98A2B3;font-style:italic}ul{margin:0;padding-left:16px}
    .sig{display:flex;justify-content:space-around;margin-top:56px}.sig div{border-top:1px solid #101828;width:220px;text-align:center;padding-top:4px}
    </style></head><body>${body}<script>window.onload=function(){setTimeout(function(){window.print()},150)}</script></body></html>`);
  w.document.close();
  w.focus();
}

/* ------------------------------------------------------------------ */

export function TeacherSubstitutionsTab({ organizationId }: TeacherSubstitutionsTabProps) {
  const thisYear = new Date().getFullYear();
  const [orgId, setOrgId] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState('');
  const [year, setYear] = useState(thisYear);
  const [shiftKey, setShiftKey] = useState(SHIFTS[0].key);
  const [view, setView] = useState<'disponibilidade' | 'quadros'>('disponibilidade');

  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [baseError, setBaseError] = useState<string | null>(null);

  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'danger' | 'info' } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  /* ---------------- dados da escola ---------------- */
  useEffect(() => {
    let alive = true;
    (async () => {
      const id = await resolveOrgId(organizationId);
      if (!alive) return;
      if (!id) {
        setBaseError('Não foi possível identificar a escola. Saia e entre de novo.');
        return;
      }
      setOrgId(id);
      const [header, tRes, cRes, sRes] = await Promise.all([
        supabase.rpc('classium_school_header'),
        supabase.rpc('classium_school_teachers', { p_org: id }),
        supabase.from('classes').select('*').eq('organization_id', id),
        supabase.from('class_schedules').select('class_id, day_of_week, period_number, start_time, end_time, discipline_name, teacher_name').eq('organization_id', id),
      ]);
      if (!alive) return;
      const o: any = header.data?.organization || {};
      setSchoolName(o.trade_name || o.name || '');
      setTeachers(
        (Array.isArray(tRes.data) ? tRes.data : [])
          .map((t: any) => ({ id: t.staff_id, name: t.name || '', subject: t.subject || null }))
          .filter((t: Teacher) => t.id && t.name),
      );
      setClasses(
        ((cRes.data || []) as any[])
          .filter((c) => !c.deleted_at)
          .map((c) => ({ id: c.id, name: c.name || 'Turma', shiftKey: shiftKeyOf(c.shift) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true })),
      );
      setLessons(
        ((sRes.data || []) as any[]).map((r) => ({
          class_id: r.class_id,
          day: Number(r.day_of_week),
          period: Number(r.period_number),
          start: hhmm(r.start_time),
          end: hhmm(r.end_time),
          subject: r.discipline_name || '',
          teacher: r.teacher_name || '',
        })),
      );
    })().catch(() => alive && setBaseError('Não foi possível carregar os dados da escola.'));
    return () => {
      alive = false;
    };
  }, [organizationId]);

  const className = useCallback((id: string | null) => classes.find((c) => c.id === id)?.name || '', [classes]);

  /** Em que turma o professor dá aula neste dia/horário (pela grade do Horário de Aula) */
  const busyAt = useCallback(
    (teacherName: string, day: number, start: string, end: string, ignoreClassId?: string | null) => {
      const t = norm(teacherName);
      if (!t) return null;
      const l = lessons.find((x) => x.day === day && norm(x.teacher) === t && overlaps(start, end, x.start, x.end) && x.class_id !== ignoreClassId);
      return l ? className(l.class_id) || 'outra turma' : null;
    },
    [lessons, className],
  );

  return (
    <div className="space-y-6 text-left">
      <Card>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <Users className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[17px] font-semibold text-[var(--text-heading)]">Substituição de professores</h2>
              <p className="text-[13px] text-[var(--text-muted)]">Professores disponíveis por horário e quadros para cobrir as ausências.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-11 items-center gap-1 rounded-full border border-[var(--border)] px-1">
              <button type="button" aria-label="Ano anterior" onClick={() => setYear((y) => Math.max(2000, y - 1))} className="rounded-full p-1.5 hover:bg-[var(--bg-card-alt)]">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[48px] text-center text-[14px] font-semibold tabular-nums text-[var(--text-heading)]">{year}</span>
              <button type="button" aria-label="Próximo ano" onClick={() => setYear((y) => Math.min(2100, y + 1))} className="rounded-full p-1.5 hover:bg-[var(--bg-card-alt)]">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <select aria-label="Turno" value={shiftKey} onChange={(e) => setShiftKey(e.target.value)} className={cx(inputCls, 'h-11 !w-auto py-0')}>
              {SHIFTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4">
          <Segmented
            label="Parte"
            value={view}
            onChange={(v: 'disponibilidade' | 'quadros') => setView(v)}
            items={[
              { id: 'disponibilidade', label: 'Quadro de disponibilidade' },
              { id: 'quadros', label: 'Quadros de substituição' },
            ]}
          />
        </div>
      </Card>

      {baseError && <Alert tone="danger">{baseError}</Alert>}

      {orgId && view === 'disponibilidade' && (
        <AvailabilityBoard
          orgId={orgId}
          year={year}
          shiftKey={shiftKey}
          schoolName={schoolName}
          teachers={teachers}
          busyAt={busyAt}
          onToast={setToast}
        />
      )}
      {orgId && view === 'quadros' && (
        <BoardsView
          orgId={orgId}
          year={year}
          shiftKey={shiftKey}
          schoolName={schoolName}
          teachers={teachers}
          classes={classes}
          lessons={lessons}
          busyAt={busyAt}
          onToast={setToast}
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
/* 1. Quadro de disponibilidade                                        */
/* ------------------------------------------------------------------ */

function AvailabilityBoard({
  orgId,
  year,
  shiftKey,
  schoolName,
  teachers,
  busyAt,
  onToast,
}: {
  orgId: string;
  year: number;
  shiftKey: string;
  schoolName: string;
  teachers: Teacher[];
  busyAt: (name: string, day: number, start: string, end: string) => string | null;
  onToast: (t: { text: string; tone: 'success' | 'danger' | 'info' }) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AvailabilityData>({ periods: [], cells: {} });
  const [shiftPeriods, setShiftPeriods] = useState<AvailabilityPeriod[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedInfo, setSavedInfo] = useState<string | null>(null);
  const [editTimes, setEditTimes] = useState(false);
  const [addCell, setAddCell] = useState<{ day: number; period: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDirty(false);
    setEditTimes(false);
    const [slots, res] = await Promise.all([
      classScheduleService.getShiftTimeSlots(orgId, shiftKey, year).catch(() => []),
      teacherSubstitutionsService.getAvailability(orgId, year, shiftKey),
    ]);
    const fromShift = (slots as any[])
      .filter((s) => s.slot_type === 'aula')
      .sort((a, b) => a.start_time.localeCompare(b.start_time))
      .map((s, i) => ({ period: Number(s.period_number) || i + 1, start: s.start_time, end: s.end_time }));
    setShiftPeriods(fromShift);
    if (!res.ok) {
      setError(res.error);
      setData({ periods: fromShift, cells: {} });
    } else {
      const saved = res.data.data;
      setData({
        periods: saved?.periods?.length ? saved.periods : fromShift.length ? fromShift : [1, 2, 3, 4, 5].map((p) => ({ period: p, start: '', end: '' })),
        cells: saved?.cells || {},
        validity: saved?.validity || '',
      });
      setSavedInfo(res.data.updated_at ? `Salvo em ${new Date(res.data.updated_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}${res.data.updated_by_name ? ` por ${res.data.updated_by_name}` : ''}` : null);
    }
    setLoading(false);
  }, [orgId, year, shiftKey]);

  useEffect(() => {
    load();
  }, [load]);

  const change = (fn: (d: AvailabilityData) => AvailabilityData) => {
    setData((d) => fn(d));
    setDirty(true);
  };

  const save = async () => {
    const bad = data.periods.find((p) => (p.start && p.end && p.start >= p.end) || (!p.start && p.end) || (p.start && !p.end));
    if (bad) {
      onToast({ text: `Confira o horário da ${bad.period}ª aula: o início precisa ser antes do fim.`, tone: 'danger' });
      return;
    }
    setSaving(true);
    const res = await teacherSubstitutionsService.saveAvailability(orgId, year, shiftKey, data);
    setSaving(false);
    if (!res.ok) {
      onToast({ text: res.error, tone: 'danger' });
      return;
    }
    setDirty(false);
    setEditTimes(false);
    setSavedInfo(`Salvo em ${new Date(res.data.updated_at || Date.now()).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`);
    onToast({ text: 'Quadro de disponibilidade salvo.', tone: 'success' });
  };

  const removeEntry = (key: string, staffId: string) =>
    change((d) => ({ ...d, cells: { ...d.cells, [key]: (d.cells[key] || []).filter((e) => e.staff_id !== staffId) } }));

  const print = () => {
    const head = `<div class="head"><h1>${esc(schoolName || 'Escola')}</h1><h2>Lista de projeto / substituição e aulas residuais</h2>
      <p>Turno: ${esc(shiftLabel(shiftKey))} · Ano letivo ${year}${data.validity ? ` · Vigência: ${esc(data.validity)}` : ''}</p></div>`;
    const rows = data.periods
      .map(
        (p) => `<tr><th>${p.period}º horário${p.start ? `<br><span class="muted">${esc(p.start)}–${esc(p.end)}</span>` : ''}</th>${DAYS.map((d) => {
          const list = data.cells[`${d.n}-${p.period}`] || [];
          return `<td>${list.length ? `<ul>${list.map((e) => `<li><strong>${esc(e.name)}</strong>${e.subject ? ` · ${esc(e.subject)}` : ''}<br><span class="muted">${esc(e.origin)}${e.notes ? ` · ${esc(e.notes)}` : ''}</span></li>`).join('')}</ul>` : '<span class="na">—</span>'}</td>`;
        }).join('')}</tr>`,
      )
      .join('');
    openPrint('Quadro de disponibilidade', `${head}<table><thead><tr><th style="width:110px">Horário</th>${DAYS.map((d) => `<th>${d.label}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`, true);
  };

  const addEntry = (e: AvailabilityEntry) => {
    if (!addCell) return;
    const key = `${addCell.day}-${addCell.period}`;
    change((d) => ({ ...d, cells: { ...d.cells, [key]: [...(d.cells[key] || []), e] } }));
    setAddCell(null);
  };

  if (loading) return <Skeleton className="h-72" />;

  return (
    <Card padded={false} className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[var(--border)] p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="text-[17px] font-semibold text-[var(--text-heading)]">
            Lista de projeto / substituição · {shiftLabel(shiftKey)} · {year}
          </h3>
          <p className="text-[13px] text-[var(--text-muted)]">{dirty ? 'Alterações ainda não salvas' : savedInfo || 'Ainda não salvo neste ano e turno'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={editTimes ? Check : Pencil} onClick={() => setEditTimes((v) => !v)}>
            {editTimes ? 'Concluir horários' : 'Editar horários'}
          </Button>
          <Button variant="secondary" icon={Printer} onClick={print}>
            Imprimir quadro
          </Button>
          <Button icon={Save} loading={saving} disabled={!dirty} onClick={save}>
            Salvar quadro
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-5 pb-0">
          <Alert tone="danger">{error}</Alert>
        </div>
      )}
      {shiftPeriods.length === 0 && (
        <div className="p-5 pb-0">
          <Alert tone="info">Os horários deste turno ainda não foram cadastrados em Horário de Aula. Use "Editar horários" para digitar o início e o fim de cada aula.</Alert>
        </div>
      )}

      {editTimes && (
        <div className="flex flex-wrap items-end gap-3 border-b border-[var(--border)] bg-[var(--bg-card-alt)] px-5 py-4 sm:px-6">
          <Field label="Vigência (aparece na impressão)">
            {(id) => <input id={id} value={data.validity || ''} placeholder="Ex.: 2º semestre" onChange={(e) => change((d) => ({ ...d, validity: e.target.value }))} className={cx(inputCls, 'sm:w-64')} />}
          </Field>
          <Button
            variant="secondary"
            size="sm"
            icon={Plus}
            onClick={() => change((d) => ({ ...d, periods: [...d.periods, { period: (d.periods.reduce((m, p) => Math.max(m, p.period), 0) || 0) + 1, start: '', end: '' }] }))}
          >
            Adicionar horário
          </Button>
          {shiftPeriods.length > 0 && (
            <Button variant="ghost" size="sm" icon={RefreshCw} onClick={() => change((d) => ({ ...d, periods: shiftPeriods }))}>
              Usar os horários do Horário de Aula
            </Button>
          )}
        </div>
      )}

      <div className="overflow-x-auto p-4 sm:p-5">
        <table className="w-full min-w-[900px] border-collapse text-[13px]">
          <thead>
            <tr>
              <th className="w-36 border border-[var(--border)] bg-[var(--bg-card-alt)] p-2 text-left text-[12px] font-semibold text-[var(--text-muted)]">Horário</th>
              {DAYS.map((d) => (
                <th key={d.n} className="border border-[var(--border)] bg-[var(--bg-card-alt)] p-2 text-[12px] font-semibold text-[var(--text-heading)]">
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.periods.map((p, idx) => (
              <tr key={p.period}>
                <td className="border border-[var(--border)] p-2 align-top">
                  <span className="block font-semibold text-[var(--text-heading)]">{p.period}º horário</span>
                  {editTimes ? (
                    <div className="mt-1 space-y-1">
                      <input
                        type="time"
                        aria-label={`Início do ${p.period}º horário`}
                        value={p.start}
                        onChange={(e) => change((d) => ({ ...d, periods: d.periods.map((x, i) => (i === idx ? { ...x, start: e.target.value } : x)) }))}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-2 py-1 text-[13px]"
                      />
                      <input
                        type="time"
                        aria-label={`Fim do ${p.period}º horário`}
                        value={p.end}
                        onChange={(e) => change((d) => ({ ...d, periods: d.periods.map((x, i) => (i === idx ? { ...x, end: e.target.value } : x)) }))}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-2 py-1 text-[13px]"
                      />
                      <button
                        type="button"
                        onClick={() => change((d) => ({ ...d, periods: d.periods.filter((_, i) => i !== idx) }))}
                        className="text-[12px] font-semibold text-[#B42318]"
                      >
                        Remover horário
                      </button>
                    </div>
                  ) : (
                    <span className="text-[12px] text-[var(--text-muted)]">{p.start ? `${p.start}–${p.end}` : 'Sem horário'}</span>
                  )}
                </td>
                {DAYS.map((d) => {
                  const key = `${d.n}-${p.period}`;
                  const list = data.cells[key] || [];
                  return (
                    <td key={d.n} className="border border-[var(--border)] p-1.5 align-top">
                      <div className="space-y-1">
                        {list.map((e) => (
                          <div key={e.staff_id} className="group flex items-start justify-between gap-1 rounded-lg bg-[var(--accent-soft)] px-2 py-1.5">
                            <span className="min-w-0">
                              <span className="block truncate text-[12px] font-semibold text-[var(--text-heading)]">{e.name}</span>
                              <span className="block truncate text-[11px] text-[var(--text-muted)]">
                                {[e.subject, e.origin].filter(Boolean).join(' · ')}
                              </span>
                              {e.notes && <span className="block text-[11px] text-[var(--text-muted)]">{e.notes}</span>}
                            </span>
                            <button type="button" aria-label={`Tirar ${e.name}`} onClick={() => removeEntry(key, e.staff_id)} className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:text-[#B42318]">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => setAddCell({ day: d.n, period: p.period })}
                          className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border)] py-1.5 text-[12px] font-semibold text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <Plus className="h-3.5 w-3.5" /> Professor
                        </button>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {addCell && (
        <AddAvailabilityModal
          cell={addCell}
          period={data.periods.find((p) => p.period === addCell.period)!}
          teachers={teachers}
          already={(data.cells[`${addCell.day}-${addCell.period}`] || []).map((e) => e.staff_id)}
          busyAt={busyAt}
          onClose={() => setAddCell(null)}
          onAdd={addEntry}
        />
      )}
    </Card>
  );
}

function AddAvailabilityModal({
  cell,
  period,
  teachers,
  already,
  busyAt,
  onClose,
  onAdd,
}: {
  cell: { day: number; period: number };
  period: AvailabilityPeriod;
  teachers: Teacher[];
  already: string[];
  busyAt: (name: string, day: number, start: string, end: string) => string | null;
  onClose: () => void;
  onAdd: (e: AvailabilityEntry) => void;
}) {
  const [staffId, setStaffId] = useState('');
  const [origin, setOrigin] = useState(ORIGINS[0]);
  const [notes, setNotes] = useState('');
  const t = teachers.find((x) => x.id === staffId);
  const busy = t && period ? busyAt(t.name, cell.day, period.start, period.end) : null;

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Adicionar professor"
      subtitle={`${DAYS.find((d) => d.n === cell.day)?.label} · ${cell.period}º horário${period?.start ? ` (${period.start}–${period.end})` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button icon={Plus} disabled={!t || !!busy} onClick={() => t && onAdd({ staff_id: t.id, name: t.name, subject: t.subject, origin, notes: notes.trim() || null })}>
            Adicionar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {teachers.length === 0 && <Alert tone="info">Nenhum professor cadastrado. Cadastre em Funcionários com o cargo de docente.</Alert>}
        <Field label="Professor" required>
          {(id) => (
            <select id={id} value={staffId} onChange={(e) => setStaffId(e.target.value)} className={inputCls}>
              <option value="">Escolha o professor</option>
              {teachers.map((x) => {
                const b = period ? busyAt(x.name, cell.day, period.start, period.end) : null;
                const dup = already.includes(x.id);
                return (
                  <option key={x.id} value={x.id} disabled={dup || !!b}>
                    {x.name}
                    {x.subject ? ` · ${x.subject}` : ''}
                    {dup ? ' — já está neste horário' : b ? ` — dá aula em ${b}` : ''}
                  </option>
                );
              })}
            </select>
          )}
        </Field>
        {busy && <Alert tone="warning">{t?.name} já dá aula em {busy} neste horário (Horário de Aula).</Alert>}
        <Field label="Origem">
          {(id) => (
            <select id={id} value={origin} onChange={(e) => setOrigin(e.target.value)} className={inputCls}>
              {ORIGINS.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Observação">
          {(id) => <input id={id} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" className={inputCls} />}
        </Field>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* 2. Quadros de substituição                                          */
/* ------------------------------------------------------------------ */

function BoardsView({
  orgId,
  year,
  shiftKey,
  schoolName,
  teachers,
  classes,
  lessons,
  busyAt,
  onToast,
}: {
  orgId: string;
  year: number;
  shiftKey: string;
  schoolName: string;
  teachers: Teacher[];
  classes: SchoolClass[];
  lessons: Lesson[];
  busyAt: (name: string, day: number, start: string, end: string, ignoreClassId?: string | null) => string | null;
  onToast: (t: { text: string; tone: 'success' | 'danger' | 'info' }) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [boards, setBoards] = useState<SubstitutionBoardRow[]>([]);
  const [filter, setFilter] = useState<'todos' | 'rascunho' | 'confirmada' | 'cancelada'>('todos');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<SubstitutionBoardRow | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SubstitutionBoardRow | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [whatsBoard, setWhatsBoard] = useState<SubstitutionBoardRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await teacherSubstitutionsService.getBoards(orgId, year);
    if (!r.ok) setError(r.error);
    else {
      setError(null);
      setBoards(r.data);
    }
    setLoading(false);
  }, [orgId, year]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel(`substitution-boards-${orgId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'substitution_boards', filter: `organization_id=eq.${orgId}` }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load, orgId]);

  const shown = useMemo(() => {
    const q = norm(search);
    return boards
      .filter((b) => filter === 'todos' || b.status === filter)
      .filter((b) => !q || norm(b.absent_name).includes(q) || norm(b.subject).includes(q) || b.items.some((i) => norm(i.substitute_name).includes(q) || norm(i.class_name).includes(q)));
  }, [boards, filter, search]);

  const printBoard = (b: SubstitutionBoardRow) => {
    const items = [...b.items].sort((x, y) => x.period - y.period);
    const rows = items
      .map(
        (i) => `<tr><td>${i.applies ? esc(i.class_name || '—') : '<span class="na">Não se aplica</span>'}</td>
        <td>${i.period}º horário${i.start ? ` (${esc(i.start)}–${esc(i.end)})` : ''}</td>
        <td>${i.applies ? (i.substitute_name ? `<strong>${esc(i.substitute_name)}</strong>` : '<strong style="color:#B42318">Sem substituto</strong>') : '<span class="na">Não se aplica</span>'}</td></tr>`,
      )
      .join('');
    openPrint(
      'Quadro de substituição',
      `<div class="head"><h1>${esc(schoolName || 'Escola')}</h1><h2>Quadro de substituição</h2></div>
       <p><strong>Professor ausente:</strong> ${esc(b.absent_name)}${b.subject ? ` &nbsp;|&nbsp; <strong>Disciplina:</strong> ${esc(b.subject)}` : ''}</p>
       <p><strong>Data:</strong> ${fmtDate(b.board_date)} &nbsp;—&nbsp; <strong>Turno:</strong> ${esc(shiftLabel(b.shift_key))}</p>
       ${b.notes ? `<p><strong>Observação:</strong> ${esc(b.notes)}</p>` : ''}
       <table style="margin-top:10px"><thead><tr><th>Turma</th><th>Horário</th><th>Professor substituto</th></tr></thead><tbody>${rows}</tbody></table>
       <div class="sig"><div>Coordenação pedagógica</div><div>Direção</div></div>`,
    );
  };

  const doAction = async (b: SubstitutionBoardRow, action: 'cancelada' | 'excluir') => {
    setBusyAction(true);
    const r = await teacherSubstitutionsService.boardAction(b.id, action);
    setBusyAction(false);
    setConfirmDelete(null);
    if (!r.ok) onToast({ text: r.error, tone: 'danger' });
    else {
      onToast({ text: action === 'excluir' ? 'Quadro excluído.' : 'Quadro cancelado.', tone: 'success' });
      load();
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label="Situação"
              value={filter}
              onChange={(v: typeof filter) => setFilter(v)}
              items={[
                { id: 'todos', label: 'Todos', count: boards.length },
                { id: 'rascunho', label: 'Rascunhos', count: boards.filter((b) => b.status === 'rascunho').length },
                { id: 'confirmada', label: 'Confirmados', count: boards.filter((b) => b.status === 'confirmada').length },
                { id: 'cancelada', label: 'Cancelados', count: boards.filter((b) => b.status === 'cancelada').length },
              ]}
            />
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Professor ou turma" aria-label="Buscar quadro" className={cx(inputCls, 'h-10 !w-60 pl-9')} />
            </div>
          </div>
          <Button icon={Plus} onClick={() => setEditing('new')}>
            Criar quadro de substituição
          </Button>
        </div>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      {loading ? (
        <Skeleton className="h-48" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={UserX}
          title={boards.length === 0 ? `Nenhum quadro em ${year}` : 'Nenhum quadro neste filtro'}
          text="Crie um quadro quando um professor faltar. As aulas dele no dia aparecem sozinhas pela grade do Horário de Aula."
          action={
            <Button icon={Plus} onClick={() => setEditing('new')}>
              Criar quadro
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {shown.map((b) => {
            const applies = b.items.filter((i) => i.applies);
            const missing = applies.filter((i) => !i.substitute_name).length;
            const st = STATUS[b.status] || STATUS.rascunho;
            return (
              <Card key={b.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[16px] font-semibold text-[var(--text-heading)]">{b.absent_name}</p>
                    <p className="text-[13px] text-[var(--text-muted)]">
                      {[b.subject, `${fmtDate(b.board_date)} · ${DAYS.find((d) => d.n === weekdayOf(b.board_date))?.label || ''}`, shiftLabel(b.shift_key)].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </div>
                <ul className="mt-3 space-y-1 text-[13px]">
                  {applies.length === 0 ? (
                    <li className="text-[var(--text-muted)]">Nenhuma aula para cobrir.</li>
                  ) : (
                    applies
                      .sort((x, y) => x.period - y.period)
                      .map((i) => (
                        <li key={`${i.period}-${i.class_id}`} className="flex justify-between gap-2">
                          <span className="text-[var(--text-body)]">
                            {i.period}º · {i.class_name}
                            {i.start ? ` (${i.start})` : ''}
                          </span>
                          <span className={cx('truncate font-semibold', i.substitute_name ? 'text-[var(--text-heading)]' : 'text-[#B42318]')}>{i.substitute_name || 'Sem substituto'}</span>
                        </li>
                      ))
                  )}
                </ul>
                <p className="mt-3 text-[12px] text-[var(--text-muted)]">
                  {b.status === 'confirmada' && b.confirmed_at
                    ? `Confirmado em ${new Date(b.confirmed_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}${b.confirmed_by_name ? ` por ${b.confirmed_by_name}` : ''} · ${b.notified_count || 0} professor(es) avisados no portal`
                    : missing > 0
                      ? `${missing} aula(s) sem substituto`
                      : b.created_by_name
                        ? `Criado por ${b.created_by_name}`
                        : ''}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
                  {b.status !== 'cancelada' && (
                    <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditing(b)}>
                      {b.status === 'rascunho' ? 'Continuar' : 'Editar'}
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" icon={Printer} onClick={() => printBoard(b)}>
                    Imprimir
                  </Button>
                  {b.status === 'confirmada' && (
                    <Button size="sm" variant="secondary" icon={MessageCircle} onClick={() => setWhatsBoard(b)}>
                      WhatsApp
                    </Button>
                  )}
                  {b.status !== 'cancelada' && (
                    <Button size="sm" variant="ghost" icon={X} disabled={busyAction} onClick={() => doAction(b, 'cancelada')}>
                      Cancelar
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setConfirmDelete(b)}>
                    Excluir
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {editing && (
        <BoardEditor
          orgId={orgId}
          initial={editing === 'new' ? null : editing}
          defaultShift={shiftKey}
          year={year}
          teachers={teachers}
          classes={classes}
          lessons={lessons}
          boards={boards}
          busyAt={busyAt}
          onClose={() => setEditing(null)}
          onSaved={(b, notified) => {
            setEditing(null);
            onToast({
              text: b.status === 'confirmada' ? `Quadro confirmado. ${notified} professor(es) receberam o aviso no Portal Docente.` : 'Rascunho salvo.',
              tone: 'success',
            });
            load();
            // confirmado: oferece mandar o quadro no WhatsApp de cada substituto
            if (b.status === 'confirmada') setWhatsBoard(b);
          }}
        />
      )}

      <SubstitutionWhatsAppModal board={whatsBoard} orgId={orgId} onClose={() => setWhatsBoard(null)} onToast={onToast} />

      <ConfirmModal
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && doAction(confirmDelete, 'excluir')}
        loading={busyAction}
        title="Excluir o quadro?"
        confirmLabel="Excluir"
        icon={Trash2}
      >
        O quadro de {confirmDelete?.absent_name} ({confirmDelete ? fmtDate(confirmDelete.board_date) : ''}) será apagado. Os avisos já enviados aos professores continuam nos comunicados.
      </ConfirmModal>
    </div>
  );
}

function BoardEditor({
  orgId,
  initial,
  defaultShift,
  year,
  teachers,
  classes,
  lessons,
  boards,
  busyAt,
  onClose,
  onSaved,
}: {
  orgId: string;
  initial: SubstitutionBoardRow | null;
  defaultShift: string;
  year: number;
  teachers: Teacher[];
  classes: SchoolClass[];
  lessons: Lesson[];
  boards: SubstitutionBoardRow[];
  busyAt: (name: string, day: number, start: string, end: string, ignoreClassId?: string | null) => string | null;
  onClose: () => void;
  onSaved: (b: SubstitutionBoardRow, notified: number) => void;
}) {
  const defaultDate = (() => {
    const t = todayISO();
    return Number(t.slice(0, 4)) === year ? t : `${year}-02-01`;
  })();
  const [absentId, setAbsentId] = useState(initial?.absent_staff_id || '');
  const [absentName, setAbsentName] = useState(initial?.absent_name || '');
  const [subject, setSubject] = useState(initial?.subject || '');
  const [date, setDate] = useState(initial?.board_date || defaultDate);
  const [shift, setShift] = useState(initial?.shift_key || defaultShift);
  const [notes, setNotes] = useState(initial?.notes || '');
  const [items, setItems] = useState<BoardItem[]>(initial?.items || []);
  const [slots, setSlots] = useState<AvailabilityPeriod[]>([]);
  const [avail, setAvail] = useState<AvailabilityData | null>(null);
  const [saving, setSaving] = useState<'rascunho' | 'confirmada' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [touchedItems, setTouchedItems] = useState(!!initial);

  const day = weekdayOf(date);
  const weekend = day === 0 || day === 6;

  // horários e disponibilidade do turno escolhido
  useEffect(() => {
    let alive = true;
    const y = Number(date.slice(0, 4)) || year;
    Promise.all([classScheduleService.getShiftTimeSlots(orgId, shift, y).catch(() => []), teacherSubstitutionsService.getAvailability(orgId, y, shift)]).then(([s, a]) => {
      if (!alive) return;
      const saved = a.ok ? a.data.data : null;
      const fromShift = (s as any[])
        .filter((x) => x.slot_type === 'aula')
        .sort((p, q) => p.start_time.localeCompare(q.start_time))
        .map((x, i) => ({ period: Number(x.period_number) || i + 1, start: x.start_time, end: x.end_time }));
      setSlots(saved?.periods?.length ? saved.periods : fromShift);
      setAvail(saved);
    });
    return () => {
      alive = false;
    };
  }, [orgId, shift, date, year]);

  /** Aulas do ausente no dia (grade do Horário de Aula) → linhas do quadro */
  const buildItems = useCallback(() => {
    const name = norm(absentName);
    const mine = lessons.filter((l) => l.day === day && norm(l.teacher) === name && (classes.find((c) => c.id === l.class_id)?.shiftKey || shift) === shift);
    const periods = slots.length ? slots : [...new Set(mine.map((l) => l.period))].sort((a, b) => a - b).map((p) => ({ period: p, start: mine.find((l) => l.period === p)?.start || '', end: mine.find((l) => l.period === p)?.end || '' }));
    const out: BoardItem[] = [];
    periods.forEach((p) => {
      const found = mine.filter((l) => l.period === p.period || overlaps(p.start, p.end, l.start, l.end));
      if (found.length === 0) out.push({ period: p.period, start: p.start, end: p.end, class_id: null, class_name: '', substitute_staff_id: null, substitute_name: '', applies: false });
      found.forEach((l) =>
        out.push({ period: p.period, start: p.start || l.start, end: p.end || l.end, class_id: l.class_id, class_name: classes.find((c) => c.id === l.class_id)?.name || 'Turma', substitute_staff_id: null, substitute_name: '', applies: true }),
      );
    });
    return out;
  }, [absentName, lessons, day, classes, shift, slots]);

  useEffect(() => {
    if (touchedItems || !absentName || weekend) return;
    setItems(buildItems());
  }, [buildItems, absentName, weekend, touchedItems]);

  const lessonsFound = items.filter((i) => i.applies).length;

  const setItem = (idx: number, patch: Partial<BoardItem>) => {
    setTouchedItems(true);
    setItems((list) => list.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
  };

  /** Substituto já escalado em outro quadro confirmado no mesmo dia e horário */
  const usedElsewhere = (staffId: string, it: BoardItem) =>
    boards.some(
      (b) =>
        b.id !== initial?.id &&
        b.status === 'confirmada' &&
        b.board_date === date &&
        b.items.some((x) => x.applies && x.substitute_staff_id === staffId && overlaps(x.start, x.end, it.start, it.end)),
    );

  const optionInfo = (t: Teacher, it: BoardItem, idx: number) => {
    if (t.id === absentId || norm(t.name) === norm(absentName)) return { disabled: true, note: ' — é o professor ausente' };
    const b = it.start && it.end ? busyAt(t.name, day, it.start, it.end) : null;
    if (b) return { disabled: true, note: ` — dá aula em ${b}` };
    if (items.some((x, i) => i !== idx && x.applies && x.substitute_staff_id === t.id && overlaps(x.start, x.end, it.start, it.end))) return { disabled: true, note: ' — já cobre outra turma neste horário' };
    if (usedElsewhere(t.id, it)) return { disabled: true, note: ' — já escalado em outro quadro' };
    const inAvail = avail?.cells?.[`${day}-${it.period}`]?.find((e) => e.staff_id === t.id);
    return { disabled: false, note: inAvail ? ` — disponível (${inAvail.origin.toLowerCase()})` : '' };
  };

  const save = async (status: 'rascunho' | 'confirmada') => {
    setErr(null);
    if (!absentName.trim()) return setErr('Escolha o professor ausente.');
    if (!date) return setErr('Escolha a data.');
    if (weekend) return setErr('A data escolhida cai no fim de semana.');
    const bad = items.find((i) => i.applies && (!i.class_name.trim() || (i.start && i.end && i.start >= i.end)));
    if (bad) return setErr(`Confira a linha do ${bad.period}º horário: falta a turma ou o horário está errado.`);
    setSaving(status);
    const r = await teacherSubstitutionsService.saveBoard({
      id: initial?.id,
      organization_id: orgId,
      absent_staff_id: absentId || null,
      absent_name: absentName.trim(),
      subject: subject.trim() || null,
      board_date: date,
      shift_key: shift,
      notes: notes.trim() || null,
      items,
      status,
      notify: true,
    });
    setSaving(null);
    if (!r.ok) return setErr(r.error);
    onSaved(r.data.board, r.data.notified);
  };

  const copyText = () => {
    const lines = items
      .filter((i) => i.applies)
      .sort((a, b) => a.period - b.period)
      .map((i) => `${i.period}º horário${i.start ? ` (${i.start}–${i.end})` : ''} · ${i.class_name} · ${i.substitute_name || 'sem substituto'}`);
    const txt = `Quadro de substituição\nProfessor ausente: ${absentName}${subject ? ` (${subject})` : ''}\nData: ${fmtDate(date)} · ${shiftLabel(shift)}\n\n${lines.join('\n')}${notes ? `\n\nObs.: ${notes}` : ''}`;
    navigator.clipboard?.writeText(txt).catch(() => undefined);
  };

  const classesOfShift = classes.filter((c) => !c.shiftKey || c.shiftKey === shift);

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      size="lg"
      title={initial ? 'Quadro de substituição' : 'Novo quadro de substituição'}
      subtitle="As aulas do professor no dia vêm da grade do Horário de Aula"
      footer={
        <>
          <Button variant="ghost" icon={Copy} onClick={copyText} disabled={lessonsFound === 0}>
            Copiar texto
          </Button>
          <Button variant="secondary" disabled={!!saving} loading={saving === 'rascunho'} onClick={() => save('rascunho')}>
            Salvar rascunho
          </Button>
          <Button icon={Send} disabled={!!saving} loading={saving === 'confirmada'} onClick={() => save('confirmada')}>
            Confirmar e avisar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {err && <Alert tone="danger">{err}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Professor ausente" required>
            {(id) => (
              <select
                id={id}
                value={absentId}
                onChange={(e) => {
                  const t = teachers.find((x) => x.id === e.target.value);
                  setAbsentId(e.target.value);
                  setAbsentName(t?.name || '');
                  if (t?.subject && !subject) setSubject(t.subject);
                  setTouchedItems(false);
                }}
                className={inputCls}
              >
                <option value="">{absentName && !absentId ? absentName : 'Escolha o professor'}</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.subject ? ` · ${t.subject}` : ''}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Disciplina">
            {(id) => <input id={id} value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls} />}
          </Field>
          <Field label="Data" required hint={weekend ? 'Esta data é sábado ou domingo.' : DAYS.find((d) => d.n === day)?.label}>
            {(id) => (
              <input
                id={id}
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setTouchedItems(false);
                }}
                className={inputCls}
              />
            )}
          </Field>
          <Field label="Turno">
            {(id) => (
              <select
                id={id}
                value={shift}
                onChange={(e) => {
                  setShift(e.target.value);
                  setTouchedItems(false);
                }}
                className={inputCls}
              >
                {SHIFTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <Field label="Observação interna">
          {(id) => <input id={id} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: atestado médico, curso, licença" className={inputCls} />}
        </Field>

        <div className="rounded-2xl border border-[var(--border)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
            <p className="text-[14px] font-semibold text-[var(--text-heading)]">
              Turmas e substitutos{absentName ? ` · ${lessonsFound} aula(s) para cobrir` : ''}
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" icon={RefreshCw} disabled={!absentName || weekend} onClick={() => { setTouchedItems(false); setItems(buildItems()); }}>
                Recarregar aulas
              </Button>
              <Button
                size="sm"
                variant="secondary"
                icon={Plus}
                onClick={() => {
                  setTouchedItems(true);
                  setItems((l) => [...l, { period: (l.reduce((m, x) => Math.max(m, x.period), 0) || 0) + 1, start: '', end: '', class_id: null, class_name: '', substitute_staff_id: null, substitute_name: '', applies: true }]);
                }}
              >
                Linha
              </Button>
            </div>
          </div>
          {!absentName ? (
            <p className="px-4 py-6 text-center text-[13px] text-[var(--text-muted)]">Escolha o professor ausente para carregar as aulas dele no dia.</p>
          ) : items.length === 0 ? (
            <p className="px-4 py-6 text-center text-[13px] text-[var(--text-muted)]">
              {weekend ? 'Escolha um dia de segunda a sexta.' : 'Nenhuma aula deste professor encontrada no Horário de Aula para este dia e turno. Use "Linha" para incluir à mão.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] text-[var(--text-muted)]">
                    <th className="px-3 py-2 font-semibold">Horário</th>
                    <th className="px-3 py-2 font-semibold">Turma</th>
                    <th className="px-3 py-2 font-semibold">Professor substituto</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => (
                    <tr key={idx} className={cx('border-t border-[var(--border)] align-top', !it.applies && 'opacity-60')}>
                      <td className="px-3 py-2">
                        <span className="block font-semibold text-[var(--text-heading)]">{it.period}º horário</span>
                        <div className="mt-1 flex items-center gap-1">
                          <input type="time" aria-label="Início" value={it.start} onChange={(e) => setItem(idx, { start: e.target.value })} className="w-[92px] rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-1.5 py-1 text-[12px]" />
                          <span className="text-[var(--text-muted)]">–</span>
                          <input type="time" aria-label="Fim" value={it.end} onChange={(e) => setItem(idx, { end: e.target.value })} className="w-[92px] rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-1.5 py-1 text-[12px]" />
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        {it.applies ? (
                          <select
                            aria-label="Turma"
                            value={it.class_id || ''}
                            onChange={(e) => setItem(idx, { class_id: e.target.value || null, class_name: classes.find((c) => c.id === e.target.value)?.name || '' })}
                            className={cx(inputCls, 'py-1.5')}
                          >
                            <option value="">{it.class_name && !it.class_id ? it.class_name : 'Escolha a turma'}</option>
                            {classesOfShift.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="italic text-[var(--text-muted)]">Não se aplica</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {it.applies ? (
                          <select
                            aria-label="Substituto"
                            value={it.substitute_staff_id || ''}
                            onChange={(e) => {
                              const t = teachers.find((x) => x.id === e.target.value);
                              setItem(idx, { substitute_staff_id: t?.id || null, substitute_name: t?.name || '' });
                            }}
                            className={cx(inputCls, 'py-1.5', !it.substitute_staff_id && 'border-[#F5C2C0] bg-[#FFF8F7]')}
                          >
                            <option value="">Sem substituto</option>
                            {teachers.map((t) => {
                              const info = optionInfo(t, it, idx);
                              return (
                                <option key={t.id} value={t.id} disabled={info.disabled && t.id !== it.substitute_staff_id}>
                                  {t.name}
                                  {info.note}
                                </option>
                              );
                            })}
                          </select>
                        ) : (
                          <span className="italic text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setItem(idx, { applies: !it.applies })}
                            className="rounded-lg px-2 py-1 text-[12px] font-semibold text-[var(--text-muted)] hover:bg-[var(--bg-card-alt)]"
                          >
                            {it.applies ? 'Não se aplica' : 'Tem aula'}
                          </button>
                          <button
                            type="button"
                            aria-label="Remover linha"
                            onClick={() => {
                              setTouchedItems(true);
                              setItems((l) => l.filter((_, i) => i !== idx));
                            }}
                            className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[#B42318]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="flex items-start gap-2 text-[12px] text-[var(--text-muted)]">
          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Só aparecem liberados os professores que não dão aula naquele horário. "Confirmar e avisar" envia o quadro para cada substituto nos Comunicados do Portal Docente. A grade regular não muda.
        </p>
      </div>
    </Modal>
  );
}

export default TeacherSubstitutionsTab;


/* ------------------------------------------------------------------ */
/* Quadro no WhatsApp de cada professor substituto                     */
/* ------------------------------------------------------------------ */

interface SubContact {
  staff_id: string;
  nome: string | null;
  telefone: string | null;
  aulas: { period: string; start?: string | null; end?: string | null; class_name?: string | null }[];
}

function SubstitutionWhatsAppModal({
  board,
  orgId,
  onClose,
  onToast,
}: {
  board: SubstitutionBoardRow | null;
  orgId: string;
  onClose: () => void;
  onToast: (t: { text: string; tone: 'success' | 'danger' | 'info' }) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [school, setSchool] = useState('');
  const [info, setInfo] = useState<{ absent_name: string; subject?: string | null; board_date: string; shift_key: string; notes?: string | null } | null>(null);
  const [contacts, setContacts] = useState<SubContact[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Record<string, { ok: boolean; text: string }>>({});

  useEffect(() => {
    if (!board) return;
    let alive = true;
    setLoading(true);
    setError(null);
    setResult({});
    supabase.rpc('classium_substitution_board_contacts', { p_board: board.id }).then(({ data, error: err }) => {
      if (!alive) return;
      setLoading(false);
      if (err || !data?.success) {
        setError(data?.error || 'Não foi possível carregar os contatos dos substitutos.');
        return;
      }
      setSchool(data.school || '');
      setInfo(data.board);
      const list: SubContact[] = data.substitutes || [];
      setContacts(list);
      setSelected(new Set(list.filter((c) => normalizarTelefoneBR(c.telefone)).map((c) => c.staff_id)));
    });
    return () => {
      alive = false;
    };
  }, [board]);

  const dateBR = (d?: string) => {
    if (!d) return '';
    const [y, m, day] = d.slice(0, 10).split('-');
    return `${day}/${m}/${y}`;
  };

  const textFor = (c: SubContact) =>
    [
      school ? `*${school}*` : '',
      `🔁 *Quadro de substituição · ${dateBR(info?.board_date)}*`,
      `Olá, ${(c.nome || 'professor(a)').split(' ')[0]}! Você vai cobrir as aulas de ${info?.absent_name || 'um colega'}${info?.subject ? ` (${info.subject})` : ''}.`,
      info?.shift_key ? `Turno: ${info.shift_key}` : '',
      c.aulas.map((a) => `• ${a.period}º horário${a.start ? ` · ${a.start}${a.end ? `–${a.end}` : ''}` : ''} · ${a.class_name || ''}`).join('\n'),
      info?.notes ? `Observação: ${info.notes}` : '',
      'O quadro completo está no Portal Docente.',
    ]
      .filter(Boolean)
      .join('\n\n');

  const send = async () => {
    const list = contacts.filter((c) => selected.has(c.staff_id) && normalizarTelefoneBR(c.telefone));
    if (!list.length) return;
    setSending(true);
    const out: Record<string, { ok: boolean; text: string }> = {};
    for (const c of list) {
      const tel = normalizarTelefoneBR(c.telefone)!;
      const r = await enviarWhatsApp({
        texto: textFor(c),
        destinatarios: [{ telefone: tel, nome: c.nome }],
        origem: 'manual',
        organizationId: orgId,
      });
      if (r.error) out[c.staff_id] = { ok: false, text: r.error };
      else if (r.data && (r.data.enviados > 0 || r.data.na_fila > 0) && r.data.falhas === 0)
        out[c.staff_id] = { ok: true, text: r.data.enviados > 0 ? 'Enviado' : 'Na fila' };
      else out[c.staff_id] = { ok: false, text: 'Não aceito. Confira o número.' };
      setResult({ ...out });
    }
    setSending(false);
    const ok = Object.values(out).filter((x) => x.ok).length;
    onToast({
      text: ok === list.length ? `Quadro enviado no WhatsApp de ${ok} professor(es).` : `WhatsApp: ${ok} de ${list.length} enviados. Veja os que falharam.`,
      tone: ok === list.length ? 'success' : 'danger',
    });
  };

  const withPhone = contacts.filter((c) => normalizarTelefoneBR(c.telefone));
  const nSel = contacts.filter((c) => selected.has(c.staff_id) && normalizarTelefoneBR(c.telefone)).length;

  return (
    <Modal
      open={!!board}
      onClose={() => !sending && onClose()}
      size="md"
      title="Enviar o quadro pelo WhatsApp"
      subtitle={info ? `${info.absent_name} · ${dateBR(info.board_date)}` : 'Professores substitutos'}
      icon={<MessageCircle className="h-5 w-5" />}
      footer={
        <>
          <Button variant="secondary" disabled={sending} onClick={onClose}>
            {Object.keys(result).length ? 'Fechar' : 'Agora não'}
          </Button>
          <Button icon={Send} loading={sending} disabled={!nSel || loading} onClick={send}>
            Enviar para {nSel} {nSel === 1 ? 'professor' : 'professores'}
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : contacts.length === 0 ? (
        <Alert tone="warning">Este quadro não tem professores substitutos cadastrados na equipe.</Alert>
      ) : (
        <div className="space-y-3">
          <p className="text-[13px] text-[var(--text-muted)]">
            Cada professor recebe só as aulas dele. O aviso no Portal Docente já foi enviado.
          </p>
          <ul className="space-y-2">
            {contacts.map((c) => {
              const tel = normalizarTelefoneBR(c.telefone);
              const r = result[c.staff_id];
              return (
                <li key={c.staff_id}>
                  <label className={cx('flex items-start gap-3 rounded-2xl border border-[var(--border)] p-3', tel ? 'cursor-pointer' : 'opacity-70')}>
                    <input
                      type="checkbox"
                      disabled={!tel || sending}
                      checked={!!tel && selected.has(c.staff_id)}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const n = new Set(prev);
                          if (e.target.checked) n.add(c.staff_id);
                          else n.delete(c.staff_id);
                          return n;
                        })
                      }
                      className="mt-1 h-4 w-4 accent-[var(--accent)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold text-[var(--text-heading)]">{c.nome || 'Professor'}</span>
                        {r && <Badge tone={r.ok ? 'success' : 'danger'}>{r.text}</Badge>}
                      </span>
                      <span className="block text-[12px] tabular-nums text-[var(--text-muted)]">
                        {tel ? formatarTelefoneBR(tel) : 'Sem celular no cadastro da equipe'}
                      </span>
                      <span className="mt-1 block text-[12px] text-[var(--text-body)]">
                        {c.aulas.map((a) => `${a.period}º ${a.class_name || ''}`).join(' · ')}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {withPhone.length < contacts.length && (
            <p className="text-[12px] text-[#A15C07]">Para quem está sem celular, cadastre o telefone em Equipe e envie de novo.</p>
          )}
        </div>
      )}
    </Modal>
  );
}