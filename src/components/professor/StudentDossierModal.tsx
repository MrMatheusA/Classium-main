import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Accessibility, AlertCircle, CalendarCheck, FileHeart, HeartHandshake, MessageSquareText,
  Phone, RefreshCw, Send, ShieldAlert, Star, User,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { conductRoutineRadarService } from '../../services/conductRoutineRadarService';
import { Alert, Avatar, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, Toggle, inputCls, cx } from '../ui/kit';

interface StudentDossierModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: {
    id: string;
    name: string;
    ra?: string;
    photoUrl?: string;
    points: number;
    attendanceRate?: string;
    attendance?: string;
  } | null;
  currentClass: {
    id: string;
    name: string;
    subject?: string;
    room?: string;
    shift?: string;
  } | null;
  teacherId: string;
  teacherName: string;
  onStudentUpdated?: (updatedStudent: any) => void;
}

interface Dossier {
  student: {
    id: string; name: string; registration_code?: string | null; birth_date?: string | null; photo_url?: string | null;
    status?: string | null; laudo: boolean; aee: boolean; wheelchair: boolean; disability_type?: string | null;
    dietary_info?: string | null; medical_notes?: string | null; uses_transport?: boolean;
  };
  class: { id: string; name?: string; shift?: string | null; room?: string | null } | null;
  guardians: { name?: string; relationship?: string; phone?: string; email?: string; is_primary?: boolean }[];
  attendance: { present: number; absent: number; justified: number; total: number; recent: { date: string; status: 'P' | 'F' | 'J' }[] };
  notes: { id: string; note: string; author?: string | null; created_at: string }[];
  conduct: {
    quarter: number; year: number;
    settings: { base_points: number; leve: number; media: number; gravissima: number };
    score: { base: number; lost: number; balance: number };
    items: { id: string; record_type: string; severity: string; is_positive: boolean; title: string; description: string; points: number; date: string; by?: string; acknowledged?: boolean }[];
  } | null;
}

type OccType = 'leve' | 'media' | 'gravissima' | 'elogio';

const fmt = (n: number) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const fmtDate = (d?: string | null) => {
  if (!d) return '—';
  const [y, m, day] = String(d).slice(0, 10).split('-');
  return y && m && day ? `${day}/${m}/${y}` : d;
};
const age = (d?: string | null) => {
  if (!d) return null;
  const b = new Date(`${String(d).slice(0, 10)}T12:00:00`);
  if (isNaN(b.getTime())) return null;
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
};
const STATUS_LABEL: Record<string, string> = { P: 'Presente', F: 'Falta', J: 'Falta justificada' };

export function StudentDossierModal({ isOpen, onClose, student, currentClass, teacherId, teacherName, onStudentUpdated }: StudentDossierModalProps) {
  const [tab, setTab] = useState<'ficha' | 'conduta' | 'ocorrencia'>('ficha');
  const [data, setData] = useState<Dossier | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [note, setNote] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteMsg, setNoteMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const [occType, setOccType] = useState<OccType>('leve');
  const [occDesc, setOccDesc] = useState('');
  const [occNotify, setOccNotify] = useState(true);
  const [occWhatsApp, setOccWhatsApp] = useState(false);
  const [occSaving, setOccSaving] = useState(false);
  const [occMsg, setOccMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!student?.id) return;
    setLoading(true);
    setLoadError(null);
    const { data: res, error } = await supabase.rpc('classium_student_dossier', { p_student: student.id });
    setLoading(false);
    if (error || !res?.success) {
      setLoadError(res?.error || 'Não foi possível abrir a ficha agora. Tente de novo.');
      setData(null);
      return;
    }
    setData(res as Dossier);
  }, [student?.id]);

  useEffect(() => {
    if (!isOpen || !student?.id) return;
    setTab('ficha');
    setNote('');
    setNoteMsg(null);
    setOccType('leve');
    setOccDesc('');
    setOccNotify(true);
    setOccWhatsApp(false);
    setOccMsg(null);
    load();
  }, [isOpen, student?.id, load]);

  // novas ocorrências deste estudante (de qualquer professor ou da gestão) atualizam a ficha
  useEffect(() => {
    if (!isOpen || !student?.id) return;
    const ch = supabase
      .channel(`dossier-${student.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'occurrences', filter: `student_id=eq.${student.id}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [isOpen, student?.id, load]);

  const cfg = data?.conduct?.settings;
  const types = useMemo(() => {
    if (!cfg) return [] as { value: OccType; label: string; points: number }[];
    return [
      { value: 'leve' as OccType, label: `Leve (−${fmt(cfg.leve)})`, points: Number(cfg.leve) },
      { value: 'media' as OccType, label: `Média (−${fmt(cfg.media)})`, points: Number(cfg.media) },
      { value: 'gravissima' as OccType, label: `Gravíssima (−${fmt(cfg.gravissima)})`, points: Number(cfg.gravissima) },
      { value: 'elogio' as OccType, label: 'Elogio', points: 0 },
    ];
  }, [cfg]);

  if (!isOpen || !student) return null;

  const s = data?.student;
  const score = data?.conduct?.score;
  const att = data?.attendance;
  const freq = att && att.total > 0 ? Math.round(((att.present + att.justified) / att.total) * 1000) / 10 : null;
  const className = data?.class?.name || currentClass?.name || '';
  const anos = age(s?.birth_date);

  const saveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    setNoteSaving(true);
    setNoteMsg(null);
    const { data: res, error } = await supabase.rpc('classium_add_student_note', {
      p_student: student.id,
      p_class: currentClass?.id || null,
      p_note: note.trim(),
    });
    setNoteSaving(false);
    if (error || !res?.success) {
      setNoteMsg({ tone: 'danger', text: res?.error || 'Não foi possível salvar. Tente de novo.' });
      return;
    }
    setNote('');
    setNoteMsg({ tone: 'success', text: 'Observação salva na ficha.' });
    load();
  };

  const saveOcc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!occDesc.trim()) return setOccMsg({ tone: 'danger', text: 'Descreva o que aconteceu.' });
    const t = types.find((x) => x.value === occType);
    if (!t) return;
    setOccSaving(true);
    setOccMsg(null);
    const isPositive = occType === 'elogio';
    const severity = occType === 'gravissima' ? 'Gravíssima' : occType === 'media' ? 'Média' : occType === 'elogio' ? 'Elogio' : 'Leve';
    const res = await conductRoutineRadarService.recordOccurrence({
      studentId: student.id,
      classId: currentClass?.id || data?.class?.id || '',
      teacherId: teacherId || undefined,
      recordType: occType,
      title: isPositive ? 'Elogio' : `Advertência ${severity.toLowerCase()}`,
      description: occDesc.trim(),
      recordedByName: teacherName,
      points: t.points,
      items: [],
      notifyFamily: occNotify,
      alertPedagogical: occType === 'gravissima',
    });
    if (!res.success) {
      setOccSaving(false);
      setOccMsg({ tone: 'danger', text: res.error || 'Não foi possível registrar agora. Nada foi descontado; tente de novo.' });
      return;
    }
    const base = Number(cfg?.base_points ?? score?.base ?? 0);
    const balance = typeof res.newBalance === 'number' ? res.newBalance : Math.max(0, Number(score?.balance ?? base) - t.points);

    let wa = '';
    if (occWhatsApp) {
      const r = await conductRoutineRadarService.sendOccurrenceWhatsApp({
        studentId: student.id,
        studentName: s?.name || student.name,
        isPositive,
        severity,
        items: [],
        note: occDesc.trim(),
        deduction: t.points,
        balance,
        base,
        recordedBy: teacherName,
      });
      wa = ` ${r.message}`;
    }
    setOccSaving(false);
    setOccDesc('');
    setOccMsg({ tone: 'success', text: (occNotify ? 'Registrado e família avisada no portal.' : 'Registrado.') + wa });
    onStudentUpdated?.({ ...student, points: balance });
    load();
  };

  const tabs = [
    { id: 'ficha' as const, label: 'Ficha', icon: User },
    { id: 'conduta' as const, label: 'Conduta e observações', icon: MessageSquareText },
    { id: 'ocorrencia' as const, label: 'Registrar ocorrência', icon: AlertCircle },
  ];

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="lg"
      icon={<User className="h-5 w-5" />}
      title={s?.name || student.name}
      subtitle={[className, s?.registration_code ? `Matrícula ${s.registration_code}` : ''].filter(Boolean).join(' · ') || 'Ficha do estudante'}
    >
      <div className="space-y-5">
        {loading && !data && (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}

        {loadError && (
          <Alert tone="danger" title="Ficha indisponível" action={<Button size="sm" variant="secondary" icon={RefreshCw} onClick={load}>Tentar de novo</Button>}>
            {loadError}
          </Alert>
        )}

        {data && s && (
          <>
            {/* resumo */}
            <div className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--bg-card-alt)] p-4 sm:flex-row sm:items-center">
              <Avatar name={s.name} src={s.photo_url || undefined} size={56} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {s.status && <Badge tone="neutral">{s.status}</Badge>}
                  {s.wheelchair && <Badge tone="accent"><Accessibility className="mr-1 inline h-3 w-3" />Cadeirante</Badge>}
                  {s.laudo && <Badge tone="warning"><FileHeart className="mr-1 inline h-3 w-3" />Laudo médico</Badge>}
                  {(s.aee || s.disability_type) && (
                    <Badge tone="warning"><HeartHandshake className="mr-1 inline h-3 w-3" />{s.disability_type || 'AEE'}</Badge>
                  )}
                </div>
                <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">
                  {[s.birth_date ? `Nascimento ${fmtDate(s.birth_date)}${anos !== null ? ` (${anos} anos)` : ''}` : '', data.class?.shift || '', data.class?.room ? `Sala ${data.class.room}` : '']
                    .filter(Boolean).join(' · ') || 'Dados do cadastro da escola'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:w-64">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-center">
                  <span className="block text-[11px] font-medium text-[var(--text-muted)]">Conduta</span>
                  <span className="text-[17px] font-bold tabular-nums text-[var(--text-heading)]">
                    {score ? `${fmt(score.balance)}` : '—'}
                    {score && <span className="text-[12px] font-medium text-[var(--text-muted)]"> / {fmt(score.base)}</span>}
                  </span>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-center">
                  <span className="block text-[11px] font-medium text-[var(--text-muted)]">Frequência</span>
                  <span className="text-[17px] font-bold tabular-nums text-[var(--text-heading)]">{freq !== null ? `${fmt(freq)}%` : '—'}</span>
                </div>
              </div>
            </div>

            {/* abas */}
            <div role="tablist" className="flex gap-1 overflow-x-auto rounded-2xl bg-[var(--bg-card-alt)] p-1">
              {tabs.map((t) => {
                const Icon = t.icon;
                const on = tab === t.id;
                return (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={on}
                    onClick={() => setTab(t.id)}
                    className={cx(
                      'flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-colors',
                      on ? 'bg-[var(--bg-card)] text-[var(--text-heading)] shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text-heading)]',
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {tab === 'ficha' && (
              <div className="grid gap-4 md:grid-cols-2">
                <Card padded>
                  <h3 className="mb-3 text-[13px] font-bold text-[var(--text-heading)]">Responsáveis</h3>
                  {data.guardians.length === 0 ? (
                    <p className="text-[13px] text-[var(--text-muted)]">Nenhum responsável vinculado no cadastro da escola.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {data.guardians.map((g, i) => (
                        <li key={i} className="flex items-start gap-2.5">
                          <Phone className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                          <div className="min-w-0 text-[13px]">
                            <p className="font-semibold text-[var(--text-heading)]">
                              {g.name || 'Responsável'}
                              {g.relationship && <span className="font-normal text-[var(--text-muted)]"> · {g.relationship}</span>}
                              {g.is_primary && <span className="ml-1.5 text-[11px] font-semibold text-[var(--accent)]">principal</span>}
                            </p>
                            <p className="tabular-nums text-[var(--text-muted)]">{g.phone || 'Sem telefone'}{g.email ? ` · ${g.email}` : ''}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card padded>
                  <h3 className="mb-3 text-[13px] font-bold text-[var(--text-heading)]">Saúde e inclusão</h3>
                  <dl className="space-y-2 text-[13px]">
                    <div className="flex justify-between gap-3"><dt className="text-[var(--text-muted)]">AEE</dt><dd className="font-medium text-[var(--text-heading)]">{s.aee ? 'Sim' : 'Não'}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Laudo médico</dt><dd className="font-medium text-[var(--text-heading)]">{s.laudo ? 'Sim' : 'Não'}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Cadeirante</dt><dd className="font-medium text-[var(--text-heading)]">{s.wheelchair ? 'Sim' : 'Não'}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Tipo de deficiência</dt><dd className="text-right font-medium text-[var(--text-heading)]">{s.disability_type || 'Não informado'}</dd></div>
                    <div><dt className="text-[var(--text-muted)]">Alimentação</dt><dd className="mt-0.5 text-[var(--text-body)]">{s.dietary_info || 'Nenhuma restrição registrada.'}</dd></div>
                    <div><dt className="text-[var(--text-muted)]">Observações médicas</dt><dd className="mt-0.5 text-[var(--text-body)]">{s.medical_notes || 'Nenhuma observação registrada.'}</dd></div>
                  </dl>
                </Card>

                <Card padded className="md:col-span-2">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-[13px] font-bold text-[var(--text-heading)]">Frequência em {new Date().getFullYear()}</h3>
                    {att && att.total > 0 && (
                      <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
                        {att.present} presenças · {att.absent} faltas · {att.justified} justificadas
                      </span>
                    )}
                  </div>
                  {!att || att.total === 0 ? (
                    <EmptyState compact icon={CalendarCheck} title="Sem chamadas registradas" text="A frequência aparece aqui assim que as chamadas forem lançadas." />
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {att.recent.map((r, i) => (
                        <span
                          key={i}
                          title={STATUS_LABEL[r.status]}
                          className={cx(
                            'rounded-lg border px-2 py-1 text-[11px] font-semibold tabular-nums',
                            r.status === 'P' && 'border-emerald-200 bg-emerald-50 text-emerald-700',
                            r.status === 'F' && 'border-rose-200 bg-rose-50 text-rose-700',
                            r.status === 'J' && 'border-amber-200 bg-amber-50 text-amber-700',
                          )}
                        >
                          {fmtDate(r.date).slice(0, 5)} · {r.status === 'P' ? 'P' : r.status === 'F' ? 'F' : 'FJ'}
                        </span>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            )}

            {tab === 'conduta' && (
              <div className="space-y-4">
                <Card padded>
                  <h3 className="mb-1 text-[13px] font-bold text-[var(--text-heading)]">
                    Ocorrências do {data.conduct?.quarter ?? ''}º trimestre
                  </h3>
                  <p className="mb-3 text-[12px] text-[var(--text-muted)]">Os mesmos registros que a família vê no Radar de Rotina.</p>
                  {!data.conduct || data.conduct.items.length === 0 ? (
                    <EmptyState compact icon={ShieldAlert} title="Nenhuma ocorrência no trimestre" text="Quando alguém registrar, aparece aqui na hora." />
                  ) : (
                    <ul className="space-y-2">
                      {data.conduct.items.map((o) => (
                        <li key={o.id} className="rounded-xl border border-[var(--border)] bg-[var(--bg-card-alt)] p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="flex items-center gap-2">
                              <Badge tone={o.is_positive ? 'success' : o.record_type === 'gravissima' ? 'danger' : 'warning'}>
                                {o.is_positive ? <><Star className="mr-1 inline h-3 w-3" />Elogio</> : o.severity}
                              </Badge>
                              {!o.is_positive && Number(o.points) > 0 && (
                                <span className="text-[12px] font-semibold tabular-nums text-rose-600">−{fmt(o.points)}</span>
                              )}
                            </span>
                            <span className="text-[12px] tabular-nums text-[var(--text-muted)]">{fmtDate(o.date)}{o.by ? ` · ${o.by}` : ''}</span>
                          </div>
                          {(o.description || o.title) && <p className="mt-1.5 text-[13px] text-[var(--text-body)]">{o.description || o.title}</p>}
                          {o.acknowledged && <p className="mt-1 text-[11px] font-semibold text-emerald-700">Família deu ciência</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card padded>
                  <h3 className="mb-3 text-[13px] font-bold text-[var(--text-heading)]">Observações dos professores</h3>
                  <form onSubmit={saveNote} className="space-y-2.5">
                    <Field label="Nova observação" hint="Fica na ficha para a equipe da escola. A família não recebe.">
                      {(id) => (
                        <textarea
                          id={id}
                          rows={3}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="Evolução do estudante, atitude em grupo, pontos de atenção..."
                          className={cx(inputCls, 'resize-none')}
                        />
                      )}
                    </Field>
                    {noteMsg && <Alert tone={noteMsg.tone}>{noteMsg.text}</Alert>}
                    <Button type="submit" size="sm" icon={Send} loading={noteSaving} disabled={!note.trim()}>Salvar observação</Button>
                  </form>
                  {data.notes.length > 0 && (
                    <ul className="mt-4 space-y-2 border-t border-[var(--border)] pt-4">
                      {data.notes.map((n) => (
                        <li key={n.id} className="rounded-xl bg-[var(--bg-card-alt)] p-3">
                          <p className="text-[13px] text-[var(--text-body)]">{n.note}</p>
                          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                            {n.author || 'Equipe'} · {new Date(n.created_at).toLocaleDateString('pt-BR')}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            )}

            {tab === 'ocorrencia' && (
              <Card padded>
                {!cfg ? (
                  <Alert tone="warning">A pontuação da escola não foi carregada. Feche e abra a ficha de novo.</Alert>
                ) : (
                  <form onSubmit={saveOcc} className="space-y-4">
                    <div>
                      <span className="mb-2 block text-[12px] font-semibold text-[var(--text-heading)]">Tipo</span>
                      <div className="flex flex-wrap gap-2">
                        {types.map((t) => (
                          <button
                            type="button"
                            key={t.value}
                            onClick={() => setOccType(t.value)}
                            aria-pressed={occType === t.value}
                            className={cx(
                              'rounded-xl border px-3 py-2 text-[13px] font-semibold transition-colors',
                              occType === t.value
                                ? t.value === 'elogio' ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-[var(--accent)] bg-[var(--accent-soft,rgba(0,0,0,0.04))] text-[var(--text-heading)]'
                                : 'border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-heading)]',
                            )}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-[12px] text-[var(--text-muted)]">
                        Pesos definidos pela gestão. Saldo depois do registro:{' '}
                        <strong className="tabular-nums text-[var(--text-heading)]">
                          {score ? fmt(Math.max(0, score.balance - (types.find((t) => t.value === occType)?.points ?? 0))) : '—'}
                        </strong>
                      </p>
                    </div>

                    <Field label="O que aconteceu" required>
                      {(id) => (
                        <textarea
                          id={id}
                          rows={3}
                          value={occDesc}
                          onChange={(e) => setOccDesc(e.target.value)}
                          placeholder="Descreva o ocorrido em sala para o diário e para a família"
                          className={cx(inputCls, 'resize-none')}
                        />
                      )}
                    </Field>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-4 rounded-2xl bg-[var(--bg-card-alt)] px-4 py-3">
                        <span className="text-[13px] text-[var(--text-body)]">Avisar a família no portal</span>
                        <Toggle checked={occNotify} onChange={setOccNotify} label="Avisar a família no portal" />
                      </div>
                      <div className="flex items-center justify-between gap-4 rounded-2xl bg-[var(--bg-card-alt)] px-4 py-3">
                        <span className="text-[13px] text-[var(--text-body)]">
                          WhatsApp da família
                          <span className="block text-[11px] text-[var(--text-muted)]">Envia só depois que o registro for gravado.</span>
                        </span>
                        <Toggle checked={occWhatsApp} onChange={setOccWhatsApp} label="WhatsApp da família" />
                      </div>
                    </div>

                    {occMsg && <Alert tone={occMsg.tone}>{occMsg.text}</Alert>}
                    <Button type="submit" icon={Send} loading={occSaving}>Registrar ocorrência</Button>
                  </form>
                )}
              </Card>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

export default StudentDossierModal;