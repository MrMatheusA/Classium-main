import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, CheckCircle2, ChevronDown, ChevronUp, FileText, Megaphone, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { HorarioDoProfessor } from './professor/HorarioDoProfessor';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Modal, Skeleton, cx } from './ui/kit';

interface DashboardTabProps {
  teacherName?: string;
  teacherId?: string;
  teacherSubject?: string;
  counts?: {
    lessons: number;
    students: number;
    diarios: number;
    announcements: number;
    unreadNotifications: number;
  };
  onSelectClass?: (classId: string) => void;
  classes?: Record<string, any> | any[];
  selectedClass?: string;
  onLogout?: () => void;
}

interface StaffNotice {
  id: string;
  title: string;
  content: string;
  category?: string | null;
  priority?: string | null;
  sender_name?: string | null;
  sender_role?: string | null;
  sent: string;
  requires_ack: boolean;
  is_read: boolean;
  is_signed: boolean;
  attachment_url?: string | null;
  attachments: { name: string; url: string }[];
}

/** Texto do comunicado sem marcação HTML, mantendo as quebras de linha */
function plainText(value: string): string {
  if (!value) return '';
  if (!/<[a-z][\s\S]*>/i.test(value)) return value;
  const withBreaks = value.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6])>/gi, '\n');
  const doc = new DOMParser().parseFromString(withBreaks, 'text/html');
  return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

const isUrgent = (n: StaffNotice) => /urgent|alta|high|critic|crític/i.test(`${n.priority || ''} ${n.category || ''}`);

function formatWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? `Hoje, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

function StaffNoticesCard() {
  const [items, setItems] = useState<StaffNotice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [acking, setAcking] = useState(false);
  const [ackError, setAckError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const { data, error: err } = await supabase.rpc('classium_my_staff_communications', { p_limit: 50 });
    if (err || !data?.success) {
      const m = (err?.message || '').toLowerCase();
      setError(
        m.includes('classium_my_staff_communications') || m.includes('could not find the function')
          ? 'Os comunicados da escola ainda não estão disponíveis aqui. Avise a secretaria.'
          : data?.error || 'Não foi possível carregar os comunicados.',
      );
    } else {
      setError(null);
      setItems(Array.isArray(data.items) ? data.items : []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let alive = true;
    supabase.auth.getUser().then(({ data }) => {
      const uid = data?.user?.id;
      if (!alive || !uid) return;
      channel = supabase
        .channel(`docente-comunicados-${uid}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'communication_recipients', filter: `profile_id=eq.${uid}` }, () => load(true))
        .subscribe();
    });
    const onFocus = () => load(true);
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      window.removeEventListener('focus', onFocus);
      if (channel) supabase.removeChannel(channel);
    };
  }, [load]);

  const unread = items.filter((n) => !n.is_read).length;
  const pendingAck = items.filter((n) => n.requires_ack && !n.is_signed).length;
  const shown = expanded ? items : items.slice(0, 4);
  const current = useMemo(() => items.find((n) => n.id === openId) || null, [items, openId]);

  const mark = useCallback(async (id: string, signed: boolean) => {
    const { data, error: err } = await supabase.rpc('classium_staff_communication_mark', { p_communication_id: id, p_signed: signed });
    if (err || !data?.success) return data?.error || 'Não foi possível confirmar. Tente de novo.';
    setItems((list) => list.map((n) => (n.id === id ? { ...n, is_read: true, is_signed: n.is_signed || signed } : n)));
    return null;
  }, []);

  const openNotice = (n: StaffNotice) => {
    setOpenId(n.id);
    setAckError(null);
    if (!n.is_read) mark(n.id, false);
  };

  const confirmAck = async () => {
    if (!current) return;
    setAcking(true);
    setAckError(null);
    const err = await mark(current.id, true);
    setAcking(false);
    if (err) setAckError(err);
  };

  const attachments = current
    ? [...current.attachments, ...(current.attachment_url && !current.attachments.some((a) => a.url === current.attachment_url) ? [{ name: 'Anexo', url: current.attachment_url }] : [])]
    : [];

  return (
    <Card>
      <CardHeader
        icon={Megaphone}
        title="Comunicados da escola"
        subtitle={
          loading
            ? 'Carregando…'
            : items.length === 0
              ? 'Avisos enviados pela gestão para a equipe'
              : [unread ? `${unread} não lido(s)` : 'Tudo lido', pendingAck ? `${pendingAck} aguardando sua ciência` : ''].filter(Boolean).join(' · ')
        }
        action={
          <button
            type="button"
            aria-label="Atualizar comunicados"
            onClick={() => load()}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-card-alt)] hover:text-[var(--text-heading)]"
          >
            <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
          </button>
        }
      />

      {loading && items.length === 0 ? (
        <div className="space-y-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : error ? (
        <Alert tone="warning">{error}</Alert>
      ) : items.length === 0 ? (
        <EmptyState compact icon={Bell} title="Nenhum comunicado por enquanto" text="Quando a escola enviar um aviso para a equipe, ele aparece aqui." />
      ) : (
        <>
          <ul className="space-y-2">
            {shown.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => openNotice(n)}
                  className={cx(
                    'flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left transition-colors hover:border-[var(--accent)]',
                    n.is_read ? 'border-[var(--border)] bg-[var(--bg-card)]' : 'border-transparent bg-[var(--accent-soft)]',
                  )}
                >
                  <span
                    aria-hidden
                    className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: n.is_read ? 'transparent' : isUrgent(n) ? '#D92D20' : 'var(--accent)' }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={cx('truncate text-[14px] text-[var(--text-heading)]', n.is_read ? 'font-medium' : 'font-semibold')}>{n.title}</span>
                      {isUrgent(n) && <Badge tone="danger">Urgente</Badge>}
                      {n.requires_ack && (n.is_signed ? <Badge tone="success">Ciente</Badge> : <Badge tone="warning">Pede ciência</Badge>)}
                    </span>
                    <span className="mt-0.5 line-clamp-1 block text-[13px] text-[var(--text-muted)]">{plainText(n.content)}</span>
                  </span>
                  <span className="shrink-0 text-[12px] text-[var(--text-muted)]">{formatWhen(n.sent)}</span>
                </button>
              </li>
            ))}
          </ul>
          {items.length > 4 && (
            <div className="mt-3 flex justify-center">
              <Button size="sm" variant="ghost" icon={expanded ? ChevronUp : ChevronDown} onClick={() => setExpanded((v) => !v)}>
                {expanded ? 'Mostrar menos' : `Ver todos (${items.length})`}
              </Button>
            </div>
          )}
        </>
      )}

      <Modal
        open={!!current}
        onClose={() => setOpenId(null)}
        size="lg"
        title={current?.title || ''}
        subtitle={current ? [current.sender_name, current.sender_role, formatWhen(current.sent)].filter(Boolean).join(' · ') : ''}
        footer={
          current && (
            <>
              <Button variant="secondary" onClick={() => setOpenId(null)}>
                Fechar
              </Button>
              {current.requires_ack &&
                (current.is_signed ? (
                  <Button variant="secondary" icon={CheckCircle2} disabled>
                    Ciência confirmada
                  </Button>
                ) : (
                  <Button icon={CheckCircle2} loading={acking} onClick={confirmAck}>
                    Estou ciente
                  </Button>
                ))}
            </>
          )
        }
      >
        {current && (
          <div className="space-y-4">
            {ackError && <Alert tone="danger">{ackError}</Alert>}
            <p className="whitespace-pre-line text-[15px] leading-relaxed text-[var(--text-body)]">{plainText(current.content) || 'Sem texto.'}</p>
            {attachments.length > 0 && (
              <div className="space-y-2 border-t border-[var(--border)] pt-4">
                <p className="text-[13px] font-semibold text-[var(--text-heading)]">Anexos</p>
                {attachments.map((a, i) => (
                  <a
                    key={`${a.url}-${i}`}
                    href={a.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-[14px] text-[var(--text-heading)] hover:border-[var(--accent)]"
                  >
                    <FileText className="h-4 w-4 text-[var(--accent)]" />
                    <span className="truncate">{a.name || 'Arquivo'}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </Card>
  );
}

export function DashboardTab({ teacherName, teacherId, teacherSubject, onSelectClass, classes, selectedClass, onLogout }: DashboardTabProps) {
  return (
    <div className="space-y-6 animate-fade-in text-left">
      <StaffNoticesCard />
      <HorarioDoProfessor
        teacherId={teacherId}
        teacherName={teacherName}
        teacherSubject={teacherSubject}
        onSelectClass={onSelectClass}
        classes={classes}
        selectedClass={selectedClass}
        onLogout={onLogout}
      />
    </div>
  );
}