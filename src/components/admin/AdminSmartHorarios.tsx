import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  GraduationCap,
  Info,
  Lock,
  Plus,
  Printer,
  Send,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  Wand2,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { resolveOrgId } from '../../services/tenant';
import { classScheduleService, STANDARD_DISCIPLINES } from '../../services/schedule/classScheduleService';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';
import { ConfirmModal, ModuleHeader, Segmented } from '../ui/ModuleParts';
import {
  Allocations,
  Conflict,
  DAY_NAMES,
  EngineSlot,
  GridCell,
  SubjectLoad,
  TeacherRules,
  UnplacedLesson,
  cellKey,
  defaultClassAbbr,
  defaultSubjectAbbr,
  findConflicts,
  generateSchedule,
} from './smart-horarios/scheduleEngine';

/* ------------------------------------------------------------------ */
/* Tipos e utilitários                                                 */
/* ------------------------------------------------------------------ */

const SHIFTS = [
  { key: '1º Turno (Matutino)', label: 'Manhã' },
  { key: '2º Turno (Vespertino)', label: 'Tarde' },
  { key: '3º Turno (Noturno)', label: 'Noite' },
];

type Tab = 'turmas' | 'professores' | 'grade' | 'publicar';
type GridView = 'turma' | 'professor' | 'geral';

interface ClassRow {
  id: string;
  name: string;
  code?: string | null;
  room?: string | null;
}

interface TeacherRow {
  id: string;
  name: string;
  subject?: string | null;
}

interface DraftData {
  days: number[];
  classAbbr: Record<string, string>;
  subjectAbbr: Record<string, string>;
  loads: Record<string, SubjectLoad[]>;
  teacherRules: Record<string, TeacherRules>;
  allocations: Allocations;
}

const EMPTY_DRAFT: DraftData = { days: [1, 2, 3, 4, 5], classAbbr: {}, subjectAbbr: {}, loads: {}, teacherRules: {}, allocations: {} };

function shiftKeyOf(value?: string | null): string | null {
  const s = (value || '').toLowerCase();
  if (!s) return null;
  if (s.includes('matut') || s.includes('manh') || s.startsWith('1')) return SHIFTS[0].key;
  if (s.includes('vesp') || s.includes('tard') || s.startsWith('2')) return SHIFTS[1].key;
  if (s.includes('not') || s.includes('noit') || s.startsWith('3')) return SHIFTS[2].key;
  return null;
}

const hhmm = (t?: string | null) => (t ? String(t).slice(0, 5) : '');
const overlaps = (a1: string, a2: string, b1: string, b2: string) => a1 < b2 && a2 > b1;
const uid = () => Math.random().toString(36).slice(2, 10);
const norm = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const firstName = (n?: string) => (n || '').trim().split(/\s+/)[0] || '';

const SUBJECT_COLORS = ['#DBEAFE', '#FEF3C7', '#DCFCE7', '#FCE7F3', '#EDE9FE', '#CFFAFE', '#FFE4E6', '#ECFCCB', '#FFEDD5', '#E0E7FF', '#F5F5F4', '#CCFBF1'];
function subjectColor(subject: string) {
  const known = STANDARD_DISCIPLINES.findIndex((d) => norm(d.name) === norm(subject));
  if (known >= 0) return SUBJECT_COLORS[known % SUBJECT_COLORS.length];
  let h = 0;
  for (const ch of norm(subject)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SUBJECT_COLORS[h % SUBJECT_COLORS.length];
}

/* ------------------------------------------------------------------ */
/* Componente                                                          */
/* ------------------------------------------------------------------ */

export default function AdminSmartHorarios() {
  const thisYear = new Date().getFullYear();

  const [orgId, setOrgId] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState('');
  const [year, setYear] = useState(thisYear);
  const [shiftKey, setShiftKey] = useState(SHIFTS[0].key);
  const [tab, setTab] = useState<Tab>('turmas');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [slots, setSlots] = useState<EngineSlot[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [classesNoShift, setClassesNoShift] = useState(0);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [disciplines, setDisciplines] = useState<string[]>([]);

  const [draft, setDraft] = useState<DraftData>(EMPTY_DRAFT);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [publishedInfo, setPublishedInfo] = useState<{ at: string; by?: string } | null>(null);

  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [gridView, setGridView] = useState<GridView>('turma');
  const [editCell, setEditCell] = useState<{ classId: string; key: string } | null>(null);
  const [cellSubject, setCellSubject] = useState('');
  const [cellTeacher, setCellTeacher] = useState('');
  const [cellLocked, setCellLocked] = useState(false);
  const [unplaced, setUnplaced] = useState<UnplacedLesson[] | null>(null);
  const [confirmGenerate, setConfirmGenerate] = useState<null | 'zero' | 'completar'>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishReport, setPublishReport] = useState<{ ok: string[]; failed: string[]; external: string[] } | null>(null);
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'danger' | 'info' } | null>(null);

  const updateDraft = useCallback((fn: (d: DraftData) => DraftData) => {
    setDraft((d) => fn(d));
    setDirty(true);
  }, []);

  /* ---------------- dados fixos da escola ---------------- */
  useEffect(() => {
    let alive = true;
    (async () => {
      const id = await resolveOrgId();
      if (!alive) return;
      if (!id) {
        setLoadError('Não foi possível identificar a escola. Saia e entre de novo.');
        setLoading(false);
        return;
      }
      setOrgId(id);
      const [header, tRes, discs] = await Promise.all([
        supabase.rpc('classium_school_header'),
        supabase.rpc('classium_school_teachers', { p_org: id }),
        classScheduleService.getDisciplines(id).catch(() => [] as { name: string }[]),
      ]);
      if (!alive) return;
      const o: any = header.data?.organization || {};
      setSchoolName(o.trade_name || o.name || '');
      setTeachers(
        (Array.isArray(tRes.data) ? tRes.data : [])
          .map((t: any) => ({ id: t.staff_id, name: t.name || '', subject: t.subject || null }))
          .filter((t: TeacherRow) => t.id && t.name),
      );
      const names = new Set<string>();
      discs.forEach((d) => d.name && names.add(d.name));
      STANDARD_DISCIPLINES.forEach((d) => d.name !== 'Outro' && names.add(d.name));
      setDisciplines([...names].sort((a, b) => a.localeCompare(b, 'pt-BR')));
    })().catch(() => alive && setLoadError('Não foi possível carregar os dados da escola.'));
    return () => {
      alive = false;
    };
  }, []);

  /* ---------------- dados do ano e turno ---------------- */
  useEffect(() => {
    if (!orgId) return;
    let alive = true;
    setLoading(true);
    setLoadError(null);
    setUnplaced(null);
    setPublishReport(null);
    (async () => {
      const [slotRows, classRes, draftRes] = await Promise.all([
        classScheduleService.getShiftTimeSlots(orgId, shiftKey, year),
        supabase.from('classes').select('*').eq('organization_id', orgId),
        supabase.rpc('classium_get_schedule_draft', { p_org: orgId, p_year: year, p_shift: shiftKey }),
      ]);
      if (!alive) return;

      setSlots(
        slotRows
          .filter((s) => s.slot_type === 'aula')
          .sort((a, b) => a.start_time.localeCompare(b.start_time))
          .map((s) => ({ period: Number(s.period_number), start: s.start_time, end: s.end_time, label: s.label || `${s.period_number}ª aula` })),
      );

      const active = ((classRes.data || []) as any[]).filter(
        (c) => !c.deleted_at && c.is_active !== false && !['inativa', 'inactive', 'encerrada'].includes(String(c.status || '').toLowerCase()),
      );
      const inShift = active.filter((c) => shiftKeyOf(c.shift) === shiftKey);
      setClassesNoShift(active.filter((c) => !shiftKeyOf(c.shift)).length);
      const rows: ClassRow[] = inShift
        .map((c) => ({ id: c.id, name: c.name || 'Turma', code: c.code || null, room: c.room || null }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
      setClasses(rows);
      setSelectedClassId((prev) => (rows.some((r) => r.id === prev) ? prev : rows[0]?.id || ''));

      if (draftRes.error) {
        const m = (draftRes.error.message || '').toLowerCase();
        setLoadError(
          m.includes('classium_get_schedule_draft') || m.includes('could not find the function')
            ? 'O sistema da escola precisa de uma atualização para salvar os horários. Avise o suporte.'
            : 'Não foi possível carregar o rascunho deste turno.',
        );
      }
      if (!draftRes.error && draftRes.data && draftRes.data.success === false) setLoadError(draftRes.data.error || 'Sem permissão para montar o horário.');
      const saved = draftRes.data?.draft || null;
      const data: DraftData = { ...EMPTY_DRAFT, ...(saved?.data || {}) };
      setDraft({
        days: Array.isArray(data.days) && data.days.length ? data.days : [1, 2, 3, 4, 5],
        classAbbr: data.classAbbr || {},
        subjectAbbr: data.subjectAbbr || {},
        loads: data.loads || {},
        teacherRules: data.teacherRules || {},
        allocations: data.allocations || {},
      });
      setPublishedInfo(saved?.published_at ? { at: saved.published_at, by: saved.published_by_name || undefined } : null);
      setSavedAt(saved?.updated_at || null);
      setSaveState(saved ? 'saved' : 'idle');
      setDirty(false);
      setLoading(false);
    })().catch((err) => {
      if (!alive) return;
      setLoadError(err?.message || 'Não foi possível carregar este turno.');
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [orgId, year, shiftKey]);

  /* ---------------- salvar rascunho (automático) ---------------- */
  const saveDraft = useCallback(
    async (published = false): Promise<boolean> => {
      if (!orgId) return false;
      setSaveState('saving');
      const { data, error } = await supabase.rpc('classium_save_schedule_draft', {
        p_org: orgId,
        p_year: year,
        p_shift: shiftKey,
        p_data: draft,
        p_published: published,
      });
      if (error || !data?.success) {
        setSaveState('error');
        return false;
      }
      setSaveState('saved');
      setSavedAt(data.draft?.updated_at || new Date().toISOString());
      if (data.draft?.published_at) setPublishedInfo({ at: data.draft.published_at, by: data.draft.published_by_name || undefined });
      setDirty(false);
      return true;
    },
    [orgId, year, shiftKey, draft],
  );

  const saveRef = useRef(saveDraft);
  saveRef.current = saveDraft;
  useEffect(() => {
    if (!dirty || loading) return;
    const t = window.setTimeout(() => saveRef.current(false), 1200);
    return () => window.clearTimeout(t);
  }, [draft, dirty, loading]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  /* ---------------- derivados ---------------- */
  const classIds = useMemo(() => classes.map((c) => c.id), [classes]);
  const className = useCallback((id: string) => classes.find((c) => c.id === id)?.name || 'Turma', [classes]);
  const classAbbr = useCallback(
    (id: string) => {
      const c = classes.find((x) => x.id === id);
      return draft.classAbbr[id] || (c ? defaultClassAbbr(c.name, c.code) : '');
    },
    [classes, draft.classAbbr],
  );
  const teacherName = useCallback((id: string) => teachers.find((t) => t.id === id)?.name || (id ? 'Professor' : 'Sem professor'), [teachers]);
  const subjAbbr = useCallback((s: string) => draft.subjectAbbr[s] || defaultSubjectAbbr(s), [draft.subjectAbbr]);
  const slotLabel = useCallback(
    (key: string) => {
      const [d, p] = key.split('-').map(Number);
      const s = slots.find((x) => x.period === p);
      return `${DAY_NAMES[d]?.toLowerCase() || ''}, ${s ? `${s.label} (${s.start})` : `${p}ª aula`}`;
    },
    [slots],
  );

  const conflicts: Conflict[] = useMemo(
    () => findConflicts({ classIds, allocations: draft.allocations, loads: draft.loads, teacherRules: draft.teacherRules, className, teacherName, slotLabel }),
    [classIds, draft.allocations, draft.loads, draft.teacherRules, className, teacherName, slotLabel],
  );
  const dangerCount = conflicts.filter((c) => c.level === 'danger').length;
  const capacity = slots.length * draft.days.length;
  const loadsOf = (id: string) => draft.loads[id] || [];
  const plannedOf = (id: string) => loadsOf(id).reduce((a, l) => a + (Number(l.weekly) || 0), 0);
  const placedOf = (id: string) => Object.keys(draft.allocations[id] || {}).length;
  const teacherLessons = (tid: string) => classIds.reduce((a, c) => a + loadsOf(c).filter((l) => l.teacherId === tid).reduce((x, l) => x + (Number(l.weekly) || 0), 0), 0);
  const subjectsInUse = useMemo(() => {
    const s = new Set<string>();
    classIds.forEach((c) => (draft.loads[c] || []).forEach((l) => l.subject?.trim() && s.add(l.subject.trim())));
    return [...s].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [classIds, draft.loads]);

  /* ---------------- ações: cargas ---------------- */
  const setLoads = (classId: string, fn: (l: SubjectLoad[]) => SubjectLoad[]) =>
    updateDraft((d) => ({ ...d, loads: { ...d.loads, [classId]: fn(d.loads[classId] || []) } }));

  const copyLoadsFrom = (fromId: string) => {
    if (!selectedClassId || !fromId) return;
    setLoads(selectedClassId, () => loadsOf(fromId).map((l) => ({ ...l, id: uid() })));
    setToast({ text: `Aulas copiadas de ${className(fromId)}. Ajuste os professores se forem outros.`, type: 'info' });
  };

  /* ---------------- ações: professor ---------------- */
  const rulesOf = (tid: string): TeacherRules => draft.teacherRules[tid] || { blocked: [], tp: [], maxPerDay: 0 };
  const cycleTeacherSlot = (tid: string, key: string) =>
    updateDraft((d) => {
      const r = d.teacherRules[tid] || { blocked: [], tp: [], maxPerDay: 0 };
      let blocked = r.blocked.filter((k) => k !== key);
      let tp = r.tp.filter((k) => k !== key);
      if (r.blocked.includes(key)) tp = [...tp, key]; // não pode → tempo pedagógico
      else if (r.tp.includes(key)) {
        /* tempo pedagógico → livre */
      } else blocked = [...blocked, key]; // livre → não pode
      return { ...d, teacherRules: { ...d.teacherRules, [tid]: { ...r, blocked, tp } } };
    });

  /* ---------------- ações: grade ---------------- */
  const runGenerate = (mode: 'zero' | 'completar') => {
    const res = generateSchedule({
      classIds,
      loads: draft.loads,
      slots,
      days: draft.days,
      teacherRules: draft.teacherRules,
      existing: draft.allocations,
      keepExisting: mode === 'completar',
    });
    updateDraft((d) => ({ ...d, allocations: res.allocations }));
    setUnplaced(res.unplaced);
    setConfirmGenerate(null);
    setTab('grade');
    const missing = res.unplaced.reduce((a, u) => a + u.missing, 0);
    setToast({
      text: missing === 0 ? 'Grade montada sem choques. Confira e ajuste o que quiser.' : `Grade montada. ${missing} aula(s) não couberam — veja a lista abaixo da grade.`,
      type: missing === 0 ? 'success' : 'info',
    });
  };

  const openCell = (classId: string, key: string) => {
    const cell = draft.allocations[classId]?.[key];
    setEditCell({ classId, key });
    setCellSubject(cell?.subject || '');
    setCellTeacher(cell?.teacherId || '');
    setCellLocked(!!cell?.locked);
  };
  const saveCell = () => {
    if (!editCell) return;
    const { classId, key } = editCell;
    updateDraft((d) => {
      const cls = { ...(d.allocations[classId] || {}) };
      if (!cellSubject.trim()) delete cls[key];
      else cls[key] = { subject: cellSubject.trim(), teacherId: cellTeacher, locked: cellLocked } as GridCell;
      return { ...d, allocations: { ...d.allocations, [classId]: cls } };
    });
    setEditCell(null);
  };
  const deleteCell = () => {
    if (!editCell) return;
    const { classId, key } = editCell;
    updateDraft((d) => {
      const cls = { ...(d.allocations[classId] || {}) };
      delete cls[key];
      return { ...d, allocations: { ...d.allocations, [classId]: cls } };
    });
    setEditCell(null);
  };
  const clearClass = (classId: string) =>
    updateDraft((d) => {
      const kept = Object.fromEntries(Object.entries(d.allocations[classId] || {}).filter(([, c]) => c.locked));
      return { ...d, allocations: { ...d.allocations, [classId]: kept } };
    });

  /* ---------------- publicar ---------------- */
  const publish = async () => {
    if (!orgId) return;
    setPublishing(true);
    setPublishReport(null);
    try {
      const targets = classes.filter((c) => placedOf(c.id) > 0);
      const slotByPeriod = new Map(slots.map((s) => [s.period, s]));

      // professor já dando aula em outro turno no mesmo horário
      const external: string[] = [];
      const ids = classIds.join(',');
      let otherQ = supabase.from('class_schedules').select('class_id, day_of_week, start_time, end_time, teacher_name').eq('organization_id', orgId);
      if (ids) otherQ = otherQ.not('class_id', 'in', `(${ids})`);
      const { data: others } = await otherQ;
      if (others && others.length) {
        const { data: allClasses } = await supabase.from('classes').select('id, name').eq('organization_id', orgId);
        const names = new Map(((allClasses || []) as any[]).map((c) => [c.id, c.name]));
        for (const c of targets) {
          for (const [key, cell] of Object.entries(draft.allocations[c.id] || {})) {
            if (!cell.teacherId) continue;
            const tName = norm(teacherName(cell.teacherId));
            const [d, p] = key.split('-').map(Number);
            const s = slotByPeriod.get(p);
            if (!s) continue;
            for (const o of others as any[]) {
              if (Number(o.day_of_week) !== d || norm(o.teacher_name || '') !== tName) continue;
              if (overlaps(s.start, s.end, hhmm(o.start_time), hhmm(o.end_time))) {
                external.push(`${teacherName(cell.teacherId)} já dá aula em ${names.get(o.class_id) || 'outra turma'} na ${DAY_NAMES[d].toLowerCase()} das ${hhmm(o.start_time)} às ${hhmm(o.end_time)} (grade publicada de outro turno).`);
              }
            }
          }
        }
      }
      if (external.length) {
        setPublishReport({ ok: [], failed: [], external: [...new Set(external)] });
        setConfirmPublish(false);
        return;
      }

      const ok: string[] = [];
      const failed: string[] = [];
      for (const c of targets) {
        const rows = Object.entries(draft.allocations[c.id] || {})
          .map(([key, cell]) => {
            const [d, p] = key.split('-').map(Number);
            const s = slotByPeriod.get(p);
            return s
              ? { day_of_week: d, period_number: p, start_time: s.start, end_time: s.end, discipline_name: cell.subject, teacher_name: cell.teacherId ? teacherName(cell.teacherId) : null, room: c.room || null }
              : null;
          })
          .filter(Boolean);
        const { data, error } = await supabase.rpc('classium_save_class_schedule', { p_class_id: c.id, p_rows: rows });
        if (error || !data?.success) failed.push(`${c.name}: ${data?.error || 'não foi possível gravar.'}`);
        else ok.push(c.name);
      }
      if (ok.length) {
        await saveDraft(true);
        window.dispatchEvent(new CustomEvent('classium_schedule_updated'));
      }
      setPublishReport({ ok, failed, external: [] });
      setConfirmPublish(false);
      setToast({
        text: failed.length === 0 ? `Grade publicada para ${ok.length} turma(s). Professores e famílias já veem no Horário de Aula.` : `${ok.length} turma(s) publicadas e ${failed.length} com erro.`,
        type: failed.length === 0 ? 'success' : 'danger',
      });
    } finally {
      setPublishing(false);
    }
  };

  /* ---------------- impressão ---------------- */
  const printGrid = () => {
    const el = document.getElementById('sh-print-grid');
    if (!el) return;
    const w = window.open('', '_blank', 'width=1100,height=800');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Horário</title>
      <style>@page{size:A4 landscape;margin:10mm}body{font:12px/1.35 system-ui,sans-serif;color:#101828}h2{font-size:16px;margin:0 0 2px}p{margin:0 0 10px;color:#475467}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #98A2B3;padding:6px;text-align:center;vertical-align:middle}th{background:#F2F4F7}
      td small{display:block;color:#475467}</style></head><body>${el.innerHTML}</body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };

  /* ---------------- tela ---------------- */
  const selectedClass = classes.find((c) => c.id === selectedClassId) || null;
  const shiftLabel = SHIFTS.find((s) => s.key === shiftKey)?.label || '';

  const header = (
    <ModuleHeader
      icon={CalendarClock}
      title="Montar horário"
      text={`${schoolName ? `${schoolName} · ` : ''}Monte a grade semanal das turmas sem choques de professor e publique no Horário de Aula.`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg-card)] px-1 py-0.5">
            <button type="button" aria-label="Ano anterior" onClick={() => setYear((y) => Math.max(2000, y - 1))} className="rounded-full p-1.5 hover:bg-[var(--bg-card-alt)]">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[48px] text-center text-[14px] font-semibold tabular-nums text-[var(--text-heading)]">{year}</span>
            <button type="button" aria-label="Próximo ano" onClick={() => setYear((y) => Math.min(2100, y + 1))} className="rounded-full p-1.5 hover:bg-[var(--bg-card-alt)]">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <select aria-label="Turno" value={shiftKey} onChange={(e) => setShiftKey(e.target.value)} className={cx(inputCls, 'h-10 !w-auto py-0')}>
            {SHIFTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <span className="text-[12px] text-[var(--text-muted)]">
            {saveState === 'saving'
              ? 'Salvando…'
              : saveState === 'error'
                ? 'Não salvou'
                : savedAt
                  ? `Salvo às ${new Date(savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                  : ''}
          </span>
          {saveState === 'error' && (
            <Button size="sm" variant="secondary" onClick={() => saveDraft(false)}>
              Tentar de novo
            </Button>
          )}
        </div>
      }
    />
  );

  if (loading) {
    return (
      <div className="space-y-6 text-left">
        {header}
        <Skeleton className="h-64" />
      </div>
    );
  }

  return (
    <div className="space-y-6 text-left">
      {header}

      {loadError && <Alert tone="danger">{loadError}</Alert>}

      {slots.length === 0 ? (
        <EmptyState
          icon={Clock}
          title={`Os horários da ${shiftLabel.toLowerCase()} ainda não foram cadastrados`}
          text="Cadastre o início e o fim de cada aula deste turno em Horário de Aula. Depois volte aqui para montar a grade."
        />
      ) : classes.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title={`Nenhuma turma no turno da ${shiftLabel.toLowerCase()}`}
          text={classesNoShift > 0 ? `${classesNoShift} turma(s) estão sem turno no cadastro. Defina o turno em Turmas para elas aparecerem aqui.` : 'Cadastre as turmas deste turno em Turmas.'}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented
              label="Etapa"
              value={tab}
              onChange={(v: Tab) => setTab(v)}
              items={[
                { id: 'turmas', label: '1. Turmas e aulas' },
                { id: 'professores', label: '2. Professores' },
                { id: 'grade', label: '3. Grade' },
                { id: 'publicar', label: '4. Publicar' },
              ]}
            />
            <div className="flex flex-wrap items-center gap-2">
              {publishedInfo ? (
                <Badge tone="success">
                  Publicado em {new Date(publishedInfo.at).toLocaleDateString('pt-BR')}
                  {publishedInfo.by ? ` por ${publishedInfo.by}` : ''}
                </Badge>
              ) : (
                <Badge tone="warning">Ainda não publicado</Badge>
              )}
              {dangerCount > 0 && <Badge tone="danger">{dangerCount} choque(s)</Badge>}
            </div>
          </div>

          {/* ---------------- 1. TURMAS E AULAS ---------------- */}
          {tab === 'turmas' && (
            <div className="grid items-start gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-4" padded={false}>
                <div className="p-5 pb-2">
                  <CardHeader icon={GraduationCap} title="Turmas" subtitle={`${classes.length} no turno · ${capacity} horários por semana`} />
                </div>
                <ul className="max-h-[560px] space-y-1 overflow-y-auto px-2 pb-3">
                  {classes.map((c) => {
                    const planned = plannedOf(c.id);
                    const active = c.id === selectedClassId;
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedClassId(c.id)}
                          className={cx('flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors', active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-card-alt)]')}
                        >
                          <span className="flex h-9 min-w-[44px] items-center justify-center rounded-xl bg-[var(--bg-card-alt)] px-2 text-[12px] font-bold text-[var(--text-heading)]">{classAbbr(c.id)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-semibold text-[var(--text-heading)]">{c.name}</span>
                            <span className={cx('block text-[12px]', planned > capacity ? 'text-[#B42318]' : 'text-[var(--text-muted)]')}>
                              {planned} de {capacity} aulas planejadas
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>

              <div className="space-y-6 lg:col-span-8">
                {selectedClass && (
                  <Card>
                    <CardHeader
                      icon={BookOpen}
                      title={selectedClass.name}
                      subtitle="Quantas aulas de cada disciplina por semana, e com qual professor"
                      action={
                        <select
                          aria-label="Copiar de outra turma"
                          value=""
                          onChange={(e) => copyLoadsFrom(e.target.value)}
                          className={cx(inputCls, 'h-9 !w-auto py-0 text-[13px]')}
                        >
                          <option value="">Copiar de outra turma…</option>
                          {classes
                            .filter((c) => c.id !== selectedClass.id && loadsOf(c.id).length > 0)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </select>
                      }
                    />

                    <div className="mb-4 grid gap-3 sm:grid-cols-[160px_1fr]">
                      <Field label="Abreviatura da turma" hint="Aparece na grade geral">
                        {(id) => (
                          <input
                            id={id}
                            value={draft.classAbbr[selectedClass.id] ?? defaultClassAbbr(selectedClass.name, selectedClass.code)}
                            maxLength={8}
                            onChange={(e) => updateDraft((d) => ({ ...d, classAbbr: { ...d.classAbbr, [selectedClass.id]: e.target.value.toUpperCase() } }))}
                            className={cx(inputCls, 'font-semibold uppercase')}
                          />
                        )}
                      </Field>
                    </div>

                    <datalist id="sh-disciplinas">
                      {disciplines.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>

                    {loadsOf(selectedClass.id).length === 0 ? (
                      <p className="rounded-2xl bg-[var(--bg-card-alt)] px-4 py-3 text-[13px] text-[var(--text-muted)]">Nenhuma disciplina ainda. Adicione abaixo ou copie de outra turma.</p>
                    ) : (
                      <div className="space-y-2">
                        <div className="hidden grid-cols-[1fr_90px_1fr_36px] gap-2 px-1 text-[12px] font-semibold text-[var(--text-muted)] sm:grid">
                          <span>Disciplina</span>
                          <span>Aulas/semana</span>
                          <span>Professor</span>
                          <span />
                        </div>
                        {loadsOf(selectedClass.id).map((l) => (
                          <div key={l.id} className="grid grid-cols-[1fr_90px] gap-2 sm:grid-cols-[1fr_90px_1fr_36px]">
                            <input
                              list="sh-disciplinas"
                              aria-label="Disciplina"
                              placeholder="Ex.: Matemática"
                              value={l.subject}
                              onChange={(e) => setLoads(selectedClass.id, (ls) => ls.map((x) => (x.id === l.id ? { ...x, subject: e.target.value } : x)))}
                              className={inputCls}
                            />
                            <input
                              type="number"
                              min={0}
                              max={capacity}
                              aria-label="Aulas por semana"
                              value={l.weekly}
                              onChange={(e) => setLoads(selectedClass.id, (ls) => ls.map((x) => (x.id === l.id ? { ...x, weekly: Math.max(0, Math.min(capacity, Number(e.target.value) || 0)) } : x)))}
                              className={cx(inputCls, 'tabular-nums')}
                            />
                            <select
                              aria-label="Professor"
                              value={l.teacherId}
                              onChange={(e) => setLoads(selectedClass.id, (ls) => ls.map((x) => (x.id === l.id ? { ...x, teacherId: e.target.value } : x)))}
                              className={inputCls}
                            >
                              <option value="">Sem professor definido</option>
                              {teachers.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                  {t.subject ? ` · ${t.subject}` : ''}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              aria-label="Remover disciplina"
                              onClick={() => setLoads(selectedClass.id, (ls) => ls.filter((x) => x.id !== l.id))}
                              className="flex h-11 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-card-alt)] hover:text-[#B42318]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
                      <Button size="sm" variant="secondary" icon={Plus} onClick={() => setLoads(selectedClass.id, (ls) => [...ls, { id: uid(), subject: '', weekly: 1, teacherId: '' }])}>
                        Adicionar disciplina
                      </Button>
                      <p className={cx('text-[13px] font-semibold', plannedOf(selectedClass.id) > capacity ? 'text-[#B42318]' : 'text-[var(--text-muted)]')}>
                        {plannedOf(selectedClass.id)} de {capacity} horários da semana
                        {plannedOf(selectedClass.id) > capacity ? ' · passou do limite' : ''}
                      </p>
                    </div>
                  </Card>
                )}

                <Card>
                  <CardHeader icon={Info} title="Dias e siglas" subtitle="Valem para todas as turmas deste turno" />
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      {[1, 2, 3, 4, 5, 6].map((d) => {
                        const on = draft.days.includes(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            aria-pressed={on}
                            onClick={() => updateDraft((x) => ({ ...x, days: on ? x.days.filter((y) => y !== d) : [...x.days, d].sort() }))}
                            className={cx('rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors', on ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-body)]')}
                          >
                            {DAY_NAMES[d]}
                          </button>
                        );
                      })}
                    </div>
                    {subjectsInUse.length > 0 && (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {subjectsInUse.map((s) => (
                          <label key={s} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-[13px]">
                            <span className="truncate text-[var(--text-heading)]">{s}</span>
                            <input
                              aria-label={`Sigla de ${s}`}
                              value={draft.subjectAbbr[s] ?? defaultSubjectAbbr(s)}
                              maxLength={7}
                              onChange={(e) => updateDraft((d) => ({ ...d, subjectAbbr: { ...d.subjectAbbr, [s]: e.target.value.toUpperCase() } }))}
                              className="w-20 rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-2 py-1 text-center font-semibold uppercase outline-none focus:border-[var(--accent)]"
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </Card>
              </div>
            </div>
          )}

          {/* ---------------- 2. PROFESSORES ---------------- */}
          {tab === 'professores' && (
            <div className="grid items-start gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-4" padded={false}>
                <div className="p-5 pb-2">
                  <CardHeader icon={Users} title="Professores" subtitle="Cadastrados em Funcionários como docentes" />
                </div>
                {teachers.length === 0 ? (
                  <p className="px-5 pb-5 text-[13px] text-[var(--text-muted)]">Nenhum professor cadastrado. Cadastre em Funcionários com o cargo de docente.</p>
                ) : (
                  <ul className="max-h-[560px] space-y-1 overflow-y-auto px-2 pb-3">
                    {teachers.map((t) => {
                      const r = rulesOf(t.id);
                      const active = t.id === selectedTeacherId;
                      return (
                        <li key={t.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedTeacherId(t.id)}
                            className={cx('flex w-full flex-col rounded-2xl px-3 py-2.5 text-left transition-colors', active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-card-alt)]')}
                          >
                            <span className="truncate text-[14px] font-semibold text-[var(--text-heading)]">{t.name}</span>
                            <span className="text-[12px] text-[var(--text-muted)]">
                              {[t.subject, `${teacherLessons(t.id)} aulas neste turno`, r.tp.length ? `${r.tp.length} TP` : ''].filter(Boolean).join(' · ')}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>

              <div className="lg:col-span-8">
                {!selectedTeacherId ? (
                  <EmptyState icon={Users} title="Escolha um professor" text="Marque os horários em que ele não pode e o tempo pedagógico (planejamento) da semana." />
                ) : (
                  <Card>
                    <CardHeader
                      icon={Clock}
                      title={teacherName(selectedTeacherId)}
                      subtitle="Clique no horário: 1º clique = não pode · 2º = tempo pedagógico · 3º = livre"
                    />
                    <div className="mb-4 grid gap-3 sm:grid-cols-[200px_1fr] sm:items-end">
                      <Field label="Máximo de aulas por dia" hint="0 = sem limite">
                        {(id) => (
                          <input
                            id={id}
                            type="number"
                            min={0}
                            max={slots.length}
                            value={rulesOf(selectedTeacherId).maxPerDay}
                            onChange={(e) =>
                              updateDraft((d) => ({
                                ...d,
                                teacherRules: { ...d.teacherRules, [selectedTeacherId]: { ...rulesOf(selectedTeacherId), maxPerDay: Math.max(0, Number(e.target.value) || 0) } },
                              }))
                            }
                            className={cx(inputCls, 'tabular-nums')}
                          />
                        )}
                      </Field>
                      <div className="flex flex-wrap gap-3 text-[12px] text-[var(--text-muted)]">
                        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-[var(--bg-card-alt)] ring-1 ring-[var(--border)]" /> Livre</span>
                        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-[#FDECEC] ring-1 ring-[#F5C2C0]" /> Não pode</span>
                        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-[#EDE9FE] ring-1 ring-[#C4B5FD]" /> Tempo pedagógico</span>
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[560px] border-separate border-spacing-1 text-[13px]">
                        <thead>
                          <tr>
                            <th className="w-28 text-left text-[12px] font-semibold text-[var(--text-muted)]">Aula</th>
                            {draft.days.map((d) => (
                              <th key={d} className="text-center text-[12px] font-semibold text-[var(--text-muted)]">
                                {DAY_NAMES[d]}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {slots.map((s) => (
                            <tr key={s.period}>
                              <td className="pr-2 text-[12px] text-[var(--text-muted)]">
                                <span className="block font-semibold text-[var(--text-heading)]">{s.label}</span>
                                {s.start}–{s.end}
                              </td>
                              {draft.days.map((d) => {
                                const key = cellKey(d, s.period);
                                const r = rulesOf(selectedTeacherId);
                                const state = r.blocked.includes(key) ? 'blocked' : r.tp.includes(key) ? 'tp' : 'free';
                                return (
                                  <td key={d}>
                                    <button
                                      type="button"
                                      onClick={() => cycleTeacherSlot(selectedTeacherId, key)}
                                      aria-label={`${DAY_NAMES[d]}, ${s.label}: ${state === 'blocked' ? 'não pode' : state === 'tp' ? 'tempo pedagógico' : 'livre'}`}
                                      className="h-11 w-full rounded-xl text-[12px] font-semibold transition-colors"
                                      style={
                                        state === 'blocked'
                                          ? { background: '#FDECEC', color: '#B42318', boxShadow: 'inset 0 0 0 1px #F5C2C0' }
                                          : state === 'tp'
                                            ? { background: '#EDE9FE', color: '#5B21B6', boxShadow: 'inset 0 0 0 1px #C4B5FD' }
                                            : { background: 'var(--bg-card-alt)', color: 'var(--text-muted)' }
                                      }
                                    >
                                      {state === 'blocked' ? 'Não pode' : state === 'tp' ? 'TP' : 'Livre'}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                )}
              </div>
            </div>
          )}

          {/* ---------------- 3. GRADE ---------------- */}
          {tab === 'grade' && (
            <div className="space-y-6">
              <Card>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <Segmented
                      label="Ver"
                      value={gridView}
                      onChange={(v: GridView) => setGridView(v)}
                      items={[
                        { id: 'turma', label: 'Por turma' },
                        { id: 'professor', label: 'Por professor' },
                        { id: 'geral', label: 'Geral' },
                      ]}
                    />
                    {gridView === 'turma' && (
                      <select aria-label="Turma" value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className={cx(inputCls, 'h-10 !w-auto py-0')}>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {gridView === 'professor' && (
                      <select aria-label="Professor" value={selectedTeacherId} onChange={(e) => setSelectedTeacherId(e.target.value)} className={cx(inputCls, 'h-10 !w-auto py-0')}>
                        <option value="">Escolha o professor</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" icon={Printer} onClick={printGrid}>
                      Imprimir
                    </Button>
                    <Button variant="secondary" icon={Wand2} onClick={() => setConfirmGenerate('completar')}>
                      Completar o que falta
                    </Button>
                    <Button icon={Sparkles} onClick={() => setConfirmGenerate('zero')}>
                      Gerar grade
                    </Button>
                  </div>
                </div>
              </Card>

              <Card padded={false} className="overflow-hidden">
                <div id="sh-print-grid" className="overflow-x-auto p-4">
                  {gridView !== 'geral' && (
                    <>
                      <h2 className="font-serif text-[18px] font-semibold text-[var(--text-heading)]">
                        {gridView === 'turma' ? selectedClass?.name || '' : teacherName(selectedTeacherId)}
                      </h2>
                      <p className="mb-3 text-[13px] text-[var(--text-muted)]">
                        {[schoolName, `Turno: ${shiftLabel}`, String(year)].filter(Boolean).join(' · ')}
                      </p>
                      <table className="w-full min-w-[640px] border-collapse text-[13px]">
                        <thead>
                          <tr>
                            <th className="w-28 border border-[var(--border)] bg-[var(--bg-card-alt)] p-2 text-left text-[12px] font-semibold text-[var(--text-muted)]">Aula</th>
                            {draft.days.map((d) => (
                              <th key={d} className="border border-[var(--border)] bg-[var(--bg-card-alt)] p-2 text-[12px] font-semibold text-[var(--text-heading)]">
                                {DAY_NAMES[d]}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {slots.map((s) => (
                            <tr key={s.period}>
                              <td className="border border-[var(--border)] p-2 text-[12px] text-[var(--text-muted)]">
                                <span className="block font-semibold text-[var(--text-heading)]">{s.label}</span>
                                {s.start}–{s.end}
                              </td>
                              {draft.days.map((d) => {
                                const key = cellKey(d, s.period);
                                if (gridView === 'turma') {
                                  const cell = selectedClass ? draft.allocations[selectedClass.id]?.[key] : undefined;
                                  const clash = cell?.teacherId && conflicts.some((c) => c.level === 'danger' && c.teacherId === cell.teacherId && c.key === key);
                                  return (
                                    <td key={d} className="border border-[var(--border)] p-1">
                                      <button
                                        type="button"
                                        onClick={() => selectedClass && openCell(selectedClass.id, key)}
                                        className={cx('flex h-14 w-full flex-col items-center justify-center rounded-lg px-1 text-center transition-shadow hover:shadow-[inset_0_0_0_2px_var(--accent)]', clash && 'shadow-[inset_0_0_0_2px_#D92D20]')}
                                        style={cell ? { background: subjectColor(cell.subject) } : undefined}
                                      >
                                        {cell ? (
                                          <>
                                            <span className="flex items-center gap-1 text-[13px] font-semibold text-[#101828]">
                                              {cell.locked && <Lock className="h-3 w-3" />}
                                              {cell.subject}
                                            </span>
                                            <small className="text-[11px] text-[#475467]">{cell.teacherId ? teacherName(cell.teacherId) : 'Sem professor'}</small>
                                          </>
                                        ) : (
                                          <span className="text-[12px] text-[var(--text-muted)]">—</span>
                                        )}
                                      </button>
                                    </td>
                                  );
                                }
                                // por professor
                                const found = classIds.map((cid) => ({ cid, cell: draft.allocations[cid]?.[key] })).filter((x) => x.cell && x.cell.teacherId === selectedTeacherId);
                                const r = rulesOf(selectedTeacherId);
                                const isTp = r.tp.includes(key);
                                return (
                                  <td key={d} className="border border-[var(--border)] p-1">
                                    <div
                                      className={cx('flex h-14 flex-col items-center justify-center rounded-lg px-1 text-center', found.length > 1 && 'shadow-[inset_0_0_0_2px_#D92D20]')}
                                      style={found[0] ? { background: subjectColor(found[0].cell!.subject) } : isTp ? { background: '#EDE9FE' } : undefined}
                                    >
                                      {found.length > 0 ? (
                                        found.map((f) => (
                                          <span key={f.cid} className="text-[12px] font-semibold text-[#101828]">
                                            {classAbbr(f.cid)} · {subjAbbr(f.cell!.subject)}
                                          </span>
                                        ))
                                      ) : isTp ? (
                                        <span className="text-[12px] font-semibold text-[#5B21B6]">Tempo pedagógico</span>
                                      ) : (
                                        <span className="text-[12px] text-[var(--text-muted)]">—</span>
                                      )}
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}

                  {gridView === 'geral' && (
                    <>
                      <h2 className="font-serif text-[18px] font-semibold text-[var(--text-heading)]">Horário geral · {shiftLabel}</h2>
                      <p className="mb-3 text-[13px] text-[var(--text-muted)]">{[schoolName, String(year)].filter(Boolean).join(' · ')}</p>
                      <table className="w-full border-collapse text-[11px]" style={{ minWidth: 120 + draft.days.length * slots.length * 52 }}>
                        <thead>
                          <tr>
                            <th rowSpan={2} className="border border-[var(--border)] bg-[var(--bg-card-alt)] p-1.5 text-left font-semibold">Turma</th>
                            {draft.days.map((d) => (
                              <th key={d} colSpan={slots.length} className="border border-[var(--border)] bg-[var(--bg-card-alt)] p-1.5 font-semibold text-[var(--text-heading)]">
                                {DAY_NAMES[d]}
                              </th>
                            ))}
                          </tr>
                          <tr>
                            {draft.days.flatMap((d) =>
                              slots.map((s) => (
                                <th key={`${d}-${s.period}`} className="border border-[var(--border)] bg-[var(--bg-card-alt)] p-1 font-medium text-[var(--text-muted)]">
                                  {s.period}ª
                                </th>
                              )),
                            )}
                          </tr>
                        </thead>
                        <tbody>
                          {classes.map((c) => (
                            <tr key={c.id}>
                              <td className="border border-[var(--border)] p-1.5 font-semibold text-[var(--text-heading)]" title={c.name}>
                                {classAbbr(c.id)}
                              </td>
                              {draft.days.flatMap((d) =>
                                slots.map((s) => {
                                  const key = cellKey(d, s.period);
                                  const cell = draft.allocations[c.id]?.[key];
                                  return (
                                    <td
                                      key={`${d}-${s.period}`}
                                      className="cursor-pointer border border-[var(--border)] p-0.5 text-center"
                                      onClick={() => openCell(c.id, key)}
                                      title={cell ? `${cell.subject} · ${teacherName(cell.teacherId)}` : 'Vazio'}
                                    >
                                      {cell ? (
                                        <div className="rounded px-0.5 py-1" style={{ background: subjectColor(cell.subject) }}>
                                          <span className="block font-semibold text-[#101828]">{subjAbbr(cell.subject)}</span>
                                          <small className="block text-[10px] text-[#475467]">{firstName(teacherName(cell.teacherId))}</small>
                                        </div>
                                      ) : (
                                        <span className="text-[var(--text-muted)]">·</span>
                                      )}
                                    </td>
                                  );
                                }),
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                </div>
                {gridView === 'turma' && selectedClass && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3 text-[13px] text-[var(--text-muted)]">
                    <span>
                      {placedOf(selectedClass.id)} de {plannedOf(selectedClass.id)} aulas planejadas na grade · clique numa aula para trocar, travar ou apagar
                    </span>
                    <Button size="sm" variant="ghost" icon={Eraser} onClick={() => clearClass(selectedClass.id)}>
                      Limpar turma (mantém as travadas)
                    </Button>
                  </div>
                )}
              </Card>

              {unplaced && unplaced.length > 0 && (
                <Alert tone="warning" title="Aulas que não couberam">
                  <ul className="mt-1 list-inside list-disc space-y-0.5">
                    {unplaced.map((u, i) => (
                      <li key={i}>
                        {className(u.classId)}: {u.missing} aula(s) de {u.subject}
                        {u.teacherId ? ` (${teacherName(u.teacherId)} sem horário livre)` : ''}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2">Libere horários do professor, diminua aulas no dia ou coloque à mão clicando num horário vazio.</p>
                </Alert>
              )}

              <ConflictList conflicts={conflicts} />
            </div>
          )}

          {/* ---------------- 4. PUBLICAR ---------------- */}
          {tab === 'publicar' && (
            <div className="grid items-start gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-7">
                <CardHeader icon={Send} title="Publicar no Horário de Aula" subtitle="A grade de cada turma substitui a que está no Horário de Aula" />
                <ul className="divide-y divide-[var(--border)] text-[14px]">
                  {classes.map((c) => {
                    const placed = placedOf(c.id);
                    const planned = plannedOf(c.id);
                    return (
                      <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                        <span className="font-medium text-[var(--text-heading)]">{c.name}</span>
                        {placed === 0 ? (
                          <Badge>Sem aulas — não será publicada</Badge>
                        ) : placed < planned ? (
                          <Badge tone="warning">
                            {placed} de {planned} aulas
                          </Badge>
                        ) : (
                          <Badge tone="success">{placed} aulas</Badge>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
                  <p className="text-[13px] text-[var(--text-muted)]">
                    {dangerCount > 0 ? 'Resolva os choques de professor antes de publicar.' : 'Professores e famílias passam a ver a grade nova assim que publicar.'}
                  </p>
                  <Button icon={Send} disabled={dangerCount > 0 || !classes.some((c) => placedOf(c.id) > 0)} onClick={() => setConfirmPublish(true)}>
                    Publicar grade
                  </Button>
                </div>
              </Card>

              <div className="space-y-4 lg:col-span-5">
                {publishReport?.external.length ? (
                  <Alert tone="danger" title="Choque com outro turno">
                    <ul className="mt-1 list-inside list-disc space-y-0.5">
                      {publishReport.external.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                    <p className="mt-2">Nada foi publicado. Ajuste a grade e tente de novo.</p>
                  </Alert>
                ) : null}
                {publishReport && (publishReport.ok.length > 0 || publishReport.failed.length > 0) && (
                  <Alert tone={publishReport.failed.length ? 'warning' : 'success'} title="Resultado da publicação">
                    {publishReport.ok.length > 0 && <p>Publicadas: {publishReport.ok.join(', ')}.</p>}
                    {publishReport.failed.length > 0 && (
                      <ul className="mt-1 list-inside list-disc">
                        {publishReport.failed.map((m, i) => (
                          <li key={i}>{m}</li>
                        ))}
                      </ul>
                    )}
                  </Alert>
                )}
                <ConflictList conflicts={conflicts} compact />
              </div>
            </div>
          )}
        </>
      )}

      {/* Editar aula */}
      <Modal
        open={!!editCell}
        onClose={() => setEditCell(null)}
        size="md"
        title={editCell ? `${className(editCell.classId)} · ${slotLabel(editCell.key)}` : ''}
        subtitle="Troque a disciplina ou o professor desta aula"
        footer={
          <>
            {editCell && draft.allocations[editCell.classId]?.[editCell.key] && (
              <Button
                variant="ghost"
                icon={Trash2}
                onClick={deleteCell}
              >
                Apagar aula
              </Button>
            )}
            <Button variant="secondary" onClick={() => setEditCell(null)}>
              Cancelar
            </Button>
            <Button icon={Check} onClick={saveCell}>
              Salvar
            </Button>
          </>
        }
      >
        {editCell && (
          <div className="space-y-4">
            <Field label="Disciplina">
              {(id) => (
                <input id={id} list="sh-disciplinas-modal" value={cellSubject} onChange={(e) => setCellSubject(e.target.value)} placeholder="Deixe vazio para apagar" className={inputCls} />
              )}
            </Field>
            <datalist id="sh-disciplinas-modal">
              {[...new Set([...loadsOf(editCell.classId).map((l) => l.subject).filter(Boolean), ...disciplines])].map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
            <Field label="Professor">
              {(id) => (
                <select id={id} value={cellTeacher} onChange={(e) => setCellTeacher(e.target.value)} className={inputCls}>
                  <option value="">Sem professor</option>
                  {teachers.map((t) => {
                    const busyElsewhere = classIds.some((cid) => cid !== editCell.classId && draft.allocations[cid]?.[editCell.key]?.teacherId === t.id);
                    const r = rulesOf(t.id);
                    const note = busyElsewhere ? ' — ocupado em outra turma' : r.blocked.includes(editCell.key) ? ' — não pode neste horário' : r.tp.includes(editCell.key) ? ' — tempo pedagógico' : '';
                    return (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {note}
                      </option>
                    );
                  })}
                </select>
              )}
            </Field>
            <label className="flex items-center gap-2 text-[14px] text-[var(--text-body)]">
              <input type="checkbox" checked={cellLocked} onChange={(e) => setCellLocked(e.target.checked)} className="h-4 w-4" />
              {cellLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
              Travar esta aula (o gerador não mexe nela)
            </label>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!confirmGenerate}
        onClose={() => setConfirmGenerate(null)}
        onConfirm={() => confirmGenerate && runGenerate(confirmGenerate)}
        title={confirmGenerate === 'zero' ? 'Gerar a grade do turno?' : 'Completar a grade?'}
        confirmLabel={confirmGenerate === 'zero' ? 'Gerar grade' : 'Completar'}
        icon={confirmGenerate === 'zero' ? Sparkles : Wand2}
        danger={false}
      >
        {confirmGenerate === 'zero'
          ? 'Monta de novo a grade de todas as turmas deste turno. As aulas travadas ficam onde estão; as outras são redistribuídas.'
          : 'Mantém todas as aulas que já estão na grade e coloca só as que faltam.'}
      </ConfirmModal>

      <ConfirmModal
        open={confirmPublish}
        onClose={() => !publishing && setConfirmPublish(false)}
        onConfirm={publish}
        loading={publishing}
        title="Publicar a grade?"
        confirmLabel="Publicar"
        icon={Send}
        danger={false}
      >
        A grade de {classes.filter((c) => placedOf(c.id) > 0).length} turma(s) da {shiftLabel.toLowerCase()} vai substituir a que está no Horário de Aula. Professores e famílias passam a ver a nova grade.
      </ConfirmModal>

      {toast && (
        <div className="fixed inset-x-0 bottom-6 z-[80] flex justify-center px-4">
          <div className="w-full max-w-lg shadow-[0_20px_50px_-20px_rgba(16,24,40,0.45)]">
            <Alert
              tone={toast.type}
              action={
                <Button size="sm" variant="ghost" onClick={() => setToast(null)}>
                  Fechar
                </Button>
              }
            >
              {toast.text}
            </Alert>
          </div>
        </div>
      )}
    </div>
  );
}

function ConflictList({ conflicts, compact = false }: { conflicts: Conflict[]; compact?: boolean }) {
  const shown = compact ? conflicts.filter((c) => c.level !== 'info') : conflicts;
  if (shown.length === 0) {
    return (
      <Alert tone="success" title="Sem choques">
        Nenhum professor está em duas turmas ao mesmo tempo{compact ? '.' : ' e todas as aulas planejadas estão na grade.'}
      </Alert>
    );
  }
  return (
    <Card>
      <CardHeader icon={AlertTriangle} title="O que conferir" subtitle={`${shown.length} ponto(s)`} />
      <ul className="max-h-72 space-y-1.5 overflow-y-auto text-[13px]">
        {shown.map((c, i) => (
          <li key={i} className="flex items-start gap-2">
            <span
              className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
              style={{ background: c.level === 'danger' ? '#D92D20' : c.level === 'warning' ? '#F79009' : 'var(--text-muted)' }}
              aria-hidden
            />
            <span className="text-[var(--text-body)]">{c.message}</span>
          </li>
        ))}
      </ul>
      {!compact && (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
          <Info className="h-3.5 w-3.5" /> Vermelho = choque (impede publicar) · laranja = regra do professor · cinza = aulas faltando
        </p>
      )}
    </Card>
  );
}