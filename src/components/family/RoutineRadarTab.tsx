import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle, RefreshCw, Scale, Volume2, VolumeX } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { supabase } from '../../lib/supabase';
import { playInfractionSound, playNotificationChime, isAudioMuted, setAudioMuted } from '../../utils/audioNotification';
import { FamilyAttendanceFrequencyPanel } from './FamilyAttendanceFrequencyPanel';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';

/**
 * Portal da Família › Radar de Rotina
 * Ocorrências do Diário de Bordo e saldo de pontos do trimestre, com a mesma pontuação
 * que a gestão define em Pedagógico › Radar Disciplinar. Atualiza sozinho quando o
 * professor registra algo.
 */

export type InfractionLevel = 'leve' | 'media' | 'gravissima';

interface Item {
  id: string;
  record_type: string;
  severity: string | null;
  is_positive: boolean;
  title: string;
  description: string;
  points: number;
  date: string;
  created_at: string;
  by: string | null;
  acknowledged: boolean;
  acknowledged_at: string | null;
  guardian_notes: string | null;
}

interface Data {
  quarter: number;
  year: number;
  settings: { base_points: number; leve: number; media: number; gravissima: number };
  score: { base: number; lost: number; balance: number };
  items: Item[];
}

const levelOf = (i: Item): InfractionLevel | 'elogio' => {
  if (i.is_positive) return 'elogio';
  const s = `${i.record_type} ${i.severity || ''}`.toLowerCase();
  if (s.includes('grav')) return 'gravissima';
  if (s.includes('medi') || s.includes('méd')) return 'media';
  return 'leve';
};
const LEVEL = {
  leve: { label: 'Leve', bg: '#E7F6EE', fg: '#127A4B', dot: '#16A34A' },
  media: { label: 'Média', bg: '#FEF4E6', fg: '#A15C07', dot: '#F59E0B' },
  gravissima: { label: 'Gravíssima', bg: '#FDECEC', fg: '#B42318', dot: '#DC2626' },
  elogio: { label: 'Elogio', bg: 'var(--accent-soft)', fg: 'var(--accent)', dot: 'var(--accent)' },
} as const;

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const fmtDate = (iso?: string | null) => {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
};
const currentQuarter = () => {
  const m = new Date().getMonth() + 1;
  return m <= 4 ? 1 : m <= 8 ? 2 : 3;
};

export function RoutineRadarTab() {
  const { student, students, activeStudentId, familyStudents } = usePlatform();
  const current: any = familyStudents?.find((s: any) => s.id === activeStudentId) || students?.find((s: any) => s.id === activeStudentId) || student || familyStudents?.[0] || null;
  const studentId: string | null = current?.id || null;
  const studentName: string = current?.name || current?.full_name || '';

  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [quarter, setQuarter] = useState(currentQuarter());
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | InfractionLevel | 'elogio' | 'pendente'>('all');
  const [soundOn, setSoundOn] = useState(!isAudioMuted());

  const [ackItem, setAckItem] = useState<Item | null>(null);
  const [ackNotes, setAckNotes] = useState('');
  const [ackAgree, setAckAgree] = useState(false);
  const [ackSaving, setAckSaving] = useState(false);
  const [ackError, setAckError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const reqRef = useRef(0);
  const load = useCallback(
    async (silent = false) => {
      if (!studentId) {
        setLoading(false);
        return;
      }
      const req = ++reqRef.current;
      if (!silent) setLoading(true);
      const { data: res, error: err } = await supabase.rpc('classium_family_conduct', { p_student: studentId, p_year: year, p_quarter: quarter });
      if (req !== reqRef.current) return;
      if (err || !res?.success) {
        const m = (err?.message || '').toLowerCase();
        setError(m.includes('could not find the function') ? 'O sistema da escola precisa de uma atualização para mostrar o Radar de Rotina. Avise a escola.' : res?.error || 'Não foi possível carregar os registros.');
      } else {
        setError(null);
        setData({
          quarter: res.quarter,
          year: res.year,
          settings: { base_points: Number(res.settings?.base_points) || 20, leve: Number(res.settings?.leve) || 0, media: Number(res.settings?.media) || 0, gravissima: Number(res.settings?.gravissima) || 0 },
          score: { base: Number(res.score?.base) || 20, lost: Number(res.score?.lost) || 0, balance: Number(res.score?.balance) || 0 },
          items: (res.items || []).map((i: any) => ({ ...i, points: Number(i.points) || 0 })),
        });
      }
      setLoading(false);
    },
    [studentId, year, quarter],
  );

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  // tempo real: novo registro do professor aparece na hora (com som, se ligado)
  useEffect(() => {
    if (!studentId) return;
    const ch = supabase
      .channel(`familia-radar-${studentId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'occurrences', filter: `student_id=eq.${studentId}` }, (payload) => {
        load(true);
        if (payload.eventType === 'INSERT') {
          const n: any = payload.new || {};
          const s = `${n.occurrence_type || ''} ${n.severity || ''}`.toLowerCase();
          if (n.is_positive) playNotificationChime('info');
          else playInfractionSound(s.includes('grav') ? 'gravissima' : s.includes('medi') || s.includes('méd') ? 'media' : 'leve');
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'classium_conduct_settings' }, () => load(true))
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [studentId, load]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const items = data?.items || [];
  const counts = useMemo(() => {
    const c = { leve: 0, media: 0, gravissima: 0, elogio: 0, pendente: 0 };
    items.forEach((i) => {
      c[levelOf(i)]++;
      if (!i.is_positive && !i.acknowledged) c.pendente++;
    });
    return c;
  }, [items]);
  const shown = items.filter((i) => (filter === 'all' ? true : filter === 'pendente' ? !i.is_positive && !i.acknowledged : levelOf(i) === filter));

  const base = data?.score.base || 20;
  const lost = Math.min(base, data?.score.lost || 0);
  const balance = data?.score.balance ?? base;
  const pct = base ? (lost / base) * 100 : 0;
  const m1 = base * 0.5;
  const m2 = base * 0.75;
  const milestone =
    lost >= base
      ? { tone: 'danger' as const, title: `Os ${fmt(base)} pontos do ${quarter}º trimestre acabaram`, text: 'A escola vai chamar a família para uma reunião com a direção.' }
      : lost >= m2
        ? { tone: 'danger' as const, title: `${fmt(lost)} pontos perdidos no ${quarter}º trimestre`, text: 'A coordenação vai convocar a família para conversar pessoalmente.' }
        : lost >= m1
          ? { tone: 'warning' as const, title: `${fmt(lost)} pontos perdidos no ${quarter}º trimestre`, text: 'Vale conversar com o estudante e, se precisar, com a coordenação.' }
          : null;

  const confirmAck = async () => {
    if (!ackItem) return;
    if (!ackAgree) {
      setAckError('Marque a declaração de ciência para confirmar.');
      return;
    }
    setAckSaving(true);
    setAckError(null);
    const { data: res, error: err } = await supabase.rpc('classium_family_acknowledge_occurrence', { p_occurrence_id: ackItem.id, p_notes: ackNotes.trim() || null });
    setAckSaving(false);
    if (err || !res?.success) {
      setAckError(res?.error || 'Não foi possível confirmar. Tente de novo.');
      return;
    }
    playNotificationChime('signature');
    setAckItem(null);
    setToast('Ciência registrada. A escola já vê a sua confirmação.');
    load(true);
  };

  if (!studentId) {
    return <EmptyState icon={BookOpen} title="Nenhum estudante vinculado" text="Quando a escola vincular o seu cadastro ao estudante, os registros aparecem aqui." />;
  }

  return (
    <div className="space-y-6 text-left">
      <Card>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <BookOpen className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[18px] font-semibold text-[var(--text-heading)]">Radar de Rotina</h2>
              <p className="text-[13px] text-[var(--text-muted)]">Conduta de {studentName || 'seu filho(a)'} registrada pelos professores no Diário de Bordo, em tempo real.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Trimestre" value={quarter} onChange={(e) => setQuarter(Number(e.target.value))} className={cx(inputCls, 'h-10 !w-auto py-0')}>
              {[1, 2, 3].map((q) => (
                <option key={q} value={q}>
                  {q}º trimestre
                </option>
              ))}
            </select>
            <select aria-label="Ano" value={year} onChange={(e) => setYear(Number(e.target.value))} className={cx(inputCls, 'h-10 !w-auto py-0')}>
              {[thisYear, thisYear - 1, thisYear - 2].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setAudioMuted(soundOn);
                setSoundOn(!soundOn);
              }}
              aria-label={soundOn ? 'Desligar som' : 'Ligar som'}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-heading)]"
            >
              {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button type="button" onClick={() => load()} aria-label="Atualizar" className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-heading)]">
              <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
            </button>
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}
      {milestone && (
        <Alert tone={milestone.tone} title={milestone.title}>
          {milestone.text}
        </Alert>
      )}

      <FamilyAttendanceFrequencyPanel studentId={studentId} studentName={studentName} academicYear={year} />

      {/* pontos */}
      <Card>
        <CardHeader icon={Scale} title={`Pontos de conduta · ${quarter}º trimestre de ${year}`} subtitle={`Cada trimestre começa com ${fmt(base)} pontos. As advertências descontam; elogios ficam no histórico.`} />
        {loading && !data ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-[var(--border)] p-4">
                <p className="text-[12px] font-semibold text-[var(--text-muted)]">Saldo atual</p>
                <p className="mt-1 font-serif text-[34px] font-semibold leading-none tabular-nums" style={{ color: balance >= base * 0.75 ? '#127A4B' : balance >= base * 0.5 ? '#A15C07' : '#B42318' }}>
                  {fmt(balance)}
                </p>
                <p className="mt-1 text-[12px] text-[var(--text-muted)]">de {fmt(base)} pontos</p>
              </div>
              <div className="rounded-2xl border border-[var(--border)] p-4">
                <p className="text-[12px] font-semibold text-[var(--text-muted)]">Pontos perdidos</p>
                <p className="mt-1 font-serif text-[34px] font-semibold leading-none tabular-nums text-[var(--text-heading)]">{fmt(lost)}</p>
                <p className="mt-1 text-[12px] text-[var(--text-muted)]">{lost === 0 ? 'Nenhum desconto no trimestre' : `${items.filter((i) => !i.is_positive).length} advertência(s)`}</p>
              </div>
              <div className="rounded-2xl border border-[var(--border)] p-4">
                <p className="text-[12px] font-semibold text-[var(--text-muted)]">Desconto por advertência</p>
                <ul className="mt-2 space-y-1 text-[13px]">
                  {(['leve', 'media', 'gravissima'] as const).map((k) => (
                    <li key={k} className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[var(--text-body)]">
                        <span className="h-2 w-2 rounded-full" style={{ background: LEVEL[k].dot }} /> {LEVEL[k].label}
                      </span>
                      <strong className="tabular-nums" style={{ color: LEVEL[k].fg }}>
                        −{fmt(data?.settings[k] ?? 0)}
                      </strong>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* marcos */}
            <div>
              <div className="mb-2 flex justify-between text-[12px] text-[var(--text-muted)]">
                <span>Marcos de aviso por pontos perdidos</span>
                <span className="tabular-nums">
                  {fmt(lost)} de {fmt(base)} ({Math.round(pct)}%)
                </span>
              </div>
              <div className="relative h-3 rounded-full bg-[var(--bg-card-alt)]">
                <div className="h-3 rounded-full transition-all duration-700" style={{ width: `${Math.max(2, pct)}%`, background: lost >= m2 ? '#DC2626' : lost >= m1 ? '#F59E0B' : '#16A34A' }} />
                <span className="absolute top-0 h-3 w-0.5 bg-[var(--border)]" style={{ left: '50%' }} />
                <span className="absolute top-0 h-3 w-0.5 bg-[var(--border)]" style={{ left: '75%' }} />
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {[
                  { at: m1, name: 'Atenção', text: 'Alinhamento com a equipe pedagógica.' },
                  { at: m2, name: 'Alerta', text: 'Convocação dos responsáveis para reunião.' },
                  { at: base, name: 'Aviso crítico', text: 'Encaminhamento para a direção.' },
                ].map((mk) => {
                  const hit = lost >= mk.at;
                  return (
                    <div key={mk.name} className={cx('rounded-xl border px-3 py-2 text-[12px]', hit ? 'border-transparent' : 'border-[var(--border)]')} style={hit ? { background: '#FDECEC', color: '#8A1C13' } : undefined}>
                      <p className="font-semibold">
                        {fmt(mk.at)} pontos · {mk.name}
                      </p>
                      <p className={hit ? '' : 'text-[var(--text-muted)]'}>{mk.text}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* diário de bordo */}
      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[var(--border)] p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-[17px] font-semibold text-[var(--text-heading)]">Diário de Bordo</h3>
            <p className="text-[13px] text-[var(--text-muted)]">Registros dos professores no {quarter}º trimestre</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', `Todos (${items.length})`],
                ['gravissima', `Gravíssimas (${counts.gravissima})`],
                ['media', `Médias (${counts.media})`],
                ['leve', `Leves (${counts.leve})`],
                ['elogio', `Elogios (${counts.elogio})`],
                ['pendente', `Aguardando ciência (${counts.pendente})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={cx('rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors', filter === id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-body)]')}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {loading && !data ? (
          <div className="p-5">
            <Skeleton className="h-32" />
          </div>
        ) : shown.length === 0 ? (
          <div className="p-5">
            <EmptyState compact icon={CheckCircle} title="Nenhum registro aqui" text={`Não há registros ${filter === 'all' ? '' : 'neste filtro '}no ${quarter}º trimestre de ${year}.`} />
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {shown.map((i) => {
              const lv = LEVEL[levelOf(i)];
              return (
                <li key={i.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold" style={{ background: lv.bg, color: lv.fg }}>
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: lv.dot }} />
                        {lv.label}
                        {!i.is_positive && i.points > 0 ? ` · −${fmt(i.points)}` : ''}
                      </span>
                      <span className="text-[12px] text-[var(--text-muted)]">{fmtDate(i.date)}</span>
                    </div>
                    <p className="font-semibold text-[var(--text-heading)]">{i.title}</p>
                    {i.description && <p className="text-[14px] leading-relaxed text-[var(--text-body)]">{i.description}</p>}
                    {i.by && <p className="text-[12px] text-[var(--text-muted)]">Registrado por {i.by}</p>}
                    {i.acknowledged && i.guardian_notes && <p className="rounded-xl bg-[var(--bg-card-alt)] px-3 py-2 text-[13px] text-[var(--text-body)]">Seu comentário: {i.guardian_notes}</p>}
                  </div>
                  <div className="shrink-0">
                    {i.is_positive ? null : i.acknowledged ? (
                      <Badge tone="success">Ciente em {fmtDate(i.acknowledged_at)}</Badge>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => {
                          setAckItem(i);
                          setAckNotes('');
                          setAckAgree(false);
                          setAckError(null);
                        }}
                      >
                        Confirmar ciência
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Modal
        open={!!ackItem}
        onClose={() => !ackSaving && setAckItem(null)}
        size="md"
        title="Confirmar ciência"
        subtitle={ackItem ? `${ackItem.title} · ${fmtDate(ackItem.date)}` : ''}
        footer={
          <>
            <Button variant="secondary" disabled={ackSaving} onClick={() => setAckItem(null)}>
              Cancelar
            </Button>
            <Button icon={CheckCircle} loading={ackSaving} onClick={confirmAck}>
              Confirmar
            </Button>
          </>
        }
      >
        {ackItem && (
          <div className="space-y-4">
            {ackError && <Alert tone="danger">{ackError}</Alert>}
            <p className="rounded-xl bg-[var(--bg-card-alt)] px-4 py-3 text-[14px] text-[var(--text-body)]">{ackItem.description || ackItem.title}</p>
            <Field label="Comentário para a escola (opcional)">
              {(id) => <textarea id={id} rows={3} value={ackNotes} onChange={(e) => setAckNotes(e.target.value)} placeholder="O que a família conversou ou combinou" className={cx(inputCls, 'resize-y')} />}
            </Field>
            <label className="flex items-start gap-2 text-[14px] text-[var(--text-body)]">
              <input type="checkbox" checked={ackAgree} onChange={(e) => setAckAgree(e.target.checked)} className="mt-1 h-4 w-4" />
              Li o registro e vou orientar o estudante conforme as regras da escola.
            </label>
          </div>
        )}
      </Modal>

      {toast && (
        <div className="fixed inset-x-0 bottom-6 z-[80] flex justify-center px-4">
          <div className="w-full max-w-lg shadow-[0_20px_50px_-20px_rgba(16,24,40,0.45)]">
            <Alert tone="success" action={<Button size="sm" variant="ghost" onClick={() => setToast(null)}>Fechar</Button>}>
              {toast}
            </Alert>
          </div>
        </div>
      )}
    </div>
  );
}

export default RoutineRadarTab;

/* tipos mantidos para quem já importava deste arquivo */
export interface ConductRecord {
  id: string;
  student_id: string;
  recorded_by_name?: string;
  record_type: InfractionLevel;
  title: string;
  description: string;
  recorded_at: string;
  signed_by_parent?: boolean;
  parent_notes?: string;
  signature_date?: string;
  points_deducted: number;
}
export interface MilestoneNotification {
  id: string;
  milestone: number;
  title: string;
  message: string;
  level: 'atencao' | 'alerta' | 'critico';
  created_at: string;
}
export interface QuarterlyScore {
  base_points: number;
  points_lost: number;
  current_balance: number;
  milestone_10: boolean;
  milestone_15: boolean;
  milestone_20: boolean;
  notifications: MilestoneNotification[];
}