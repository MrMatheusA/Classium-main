import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, MapPin, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Skeleton, cx } from '../ui/kit';

interface Lesson {
  class_id: string;
  class_name: string | null;
  shift: string | null;
  day_of_week: number;
  period_number: number | null;
  start_time: string | null;
  end_time: string | null;
  discipline: string | null;
  room: string | null;
}

const DAYS = [
  { n: 1, short: 'Seg', long: 'Segunda' },
  { n: 2, short: 'Ter', long: 'Terça' },
  { n: 3, short: 'Qua', long: 'Quarta' },
  { n: 4, short: 'Qui', long: 'Quinta' },
  { n: 5, short: 'Sex', long: 'Sexta' },
];

const toMin = (t?: string | null) => {
  if (!t) return 0;
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/**
 * Grade semanal oficial do professor: vem direto do que a gestão publicou em
 * Montar Horário (grade por professor). Atualiza sozinha quando a gestão publica de novo.
 */
export function TeacherWeeklyGrid({ onSelectClass }: { onSelectClass?: (classId: string) => void }) {
  const [items, setItems] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.rpc('classium_my_teaching_schedule', {});
    setLoading(false);
    if (err || !data?.success) {
      setError(data?.error || 'Não foi possível carregar sua grade agora.');
      return;
    }
    setError(null);
    setItems((data.items || []) as Lesson[]);
  }, []);

  useEffect(() => {
    load();
    const ch = supabase
      .channel('teacher-weekly-grid')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'class_schedules' }, () => load())
      .subscribe();
    const t = window.setInterval(() => setNow(new Date()), 60000);
    return () => {
      supabase.removeChannel(ch);
      window.clearInterval(t);
    };
  }, [load]);

  // linhas = horários distintos (início–fim)
  const rows = useMemo(() => {
    const m = new Map<string, { start: string; end: string; period: number | null }>();
    items.forEach((l) => {
      const key = `${l.start_time || ''}-${l.end_time || ''}`;
      if (!m.has(key)) m.set(key, { start: l.start_time || '', end: l.end_time || '', period: l.period_number });
    });
    return Array.from(m.values()).sort((a, b) => toMin(a.start) - toMin(b.start));
  }, [items]);

  const cell = (day: number, start: string, end: string) => items.filter((l) => l.day_of_week === day && (l.start_time || '') === start && (l.end_time || '') === end);

  const today = now.getDay();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const todayLessons = items.filter((l) => l.day_of_week === today).sort((a, b) => toMin(a.start_time) - toMin(b.start_time));
  const current = todayLessons.find((l) => toMin(l.start_time) <= nowMin && nowMin < toMin(l.end_time));
  const next = todayLessons.find((l) => toMin(l.start_time) > nowMin);
  const totalWeek = items.length;
  const classesCount = new Set(items.map((l) => l.class_id)).size;

  return (
    <Card>
      <CardHeader
        icon={CalendarClock}
        title="Minha grade semanal"
        subtitle="Horário oficial publicado pela gestão em Montar Horário"
        action={
          <button
            type="button"
            onClick={load}
            aria-label="Atualizar grade"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-heading)]"
          >
            <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
          </button>
        }
      />

      {loading && items.length === 0 ? (
        <Skeleton className="h-48" />
      ) : error ? (
        <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={load}>Tentar de novo</Button>}>
          {error}
        </Alert>
      ) : items.length === 0 ? (
        <EmptyState
          compact
          icon={CalendarClock}
          title="Sua grade ainda não foi publicada"
          text="Quando a gestão publicar o horário em Montar Horário com o seu nome, ele aparece aqui automaticamente."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-2xl bg-[var(--bg-card-alt)] px-4 py-3">
              <p className="text-[12px] text-[var(--text-muted)]">Agora</p>
              <p className="truncate text-[14px] font-semibold text-[var(--text-heading)]">
                {current ? `${current.class_name} · ${current.discipline || ''}` : 'Sem aula neste horário'}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--bg-card-alt)] px-4 py-3">
              <p className="text-[12px] text-[var(--text-muted)]">Próxima aula hoje</p>
              <p className="truncate text-[14px] font-semibold text-[var(--text-heading)]">
                {next ? `${next.start_time} · ${next.class_name}` : 'Nenhuma'}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--bg-card-alt)] px-4 py-3">
              <p className="text-[12px] text-[var(--text-muted)]">Na semana</p>
              <p className="text-[14px] font-semibold tabular-nums text-[var(--text-heading)]">
                {totalWeek} aulas · {classesCount} {classesCount === 1 ? 'turma' : 'turmas'}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
            <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-[var(--bg-card-alt)]">
                  <th className="w-24 px-3 py-2.5 text-[12px] font-semibold text-[var(--text-muted)]">Horário</th>
                  {DAYS.map((d) => (
                    <th
                      key={d.n}
                      className={cx('px-3 py-2.5 text-[12px] font-semibold', d.n === today ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]')}
                    >
                      {d.long}
                      {d.n === today && <span className="ml-1.5 rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px]">hoje</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.start}-${r.end}`} className="border-t border-[var(--border)]">
                    <td className="whitespace-nowrap px-3 py-2 align-top text-[12px] tabular-nums text-[var(--text-muted)]">
                      {r.start}
                      <span className="block">{r.end}</span>
                    </td>
                    {DAYS.map((d) => {
                      const ls = cell(d.n, r.start, r.end);
                      const live = d.n === today && toMin(r.start) <= nowMin && nowMin < toMin(r.end);
                      return (
                        <td key={d.n} className={cx('px-1.5 py-1.5 align-top', d.n === today && 'bg-[var(--accent-soft)]/40')}>
                          {ls.map((l, i) => (
                            <button
                              key={`${l.class_id}-${i}`}
                              type="button"
                              onClick={() => onSelectClass?.(l.class_id)}
                              className={cx(
                                'mb-1 block w-full rounded-xl border px-2.5 py-1.5 text-left transition-colors',
                                live ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--accent)]',
                              )}
                              title="Abrir a turma"
                            >
                              <span className="block truncate text-[13px] font-semibold text-[var(--text-heading)]">{l.class_name || 'Turma'}</span>
                              <span className="block truncate text-[12px] text-[var(--text-body)]">{l.discipline || ''}</span>
                              {l.room && (
                                <span className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                                  <MapPin className="h-3 w-3" /> {l.room}
                                </span>
                              )}
                            </button>
                          ))}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {current && <Badge tone="accent">Em aula agora: {current.class_name} ({current.start_time}–{current.end_time})</Badge>}
        </div>
      )}
    </Card>
  );
}

export default TeacherWeeklyGrid;