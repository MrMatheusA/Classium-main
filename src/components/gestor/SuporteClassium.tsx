import { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, Plus, RefreshCw, Send } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';

const STATUS: Record<string, { label: string; tone: 'warning' | 'accent' | 'success' }> = {
  aberto: { label: 'Aberto', tone: 'warning' },
  em_andamento: { label: 'Em andamento', tone: 'accent' },
  resolvido: { label: 'Resolvido', tone: 'success' },
};
const fmt = (d?: string) =>
  d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

/** Portal Gestor · Suporte Classium: a escola abre chamados e acompanha as respostas da equipe do Classium. */
export function SuporteClassium() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState({ subject: '', message: '' });
  const [open, setOpen] = useState<any | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.rpc('classium_my_support_tickets');
    setLoading(false);
    if (err || !data?.success) return setError(data?.error || 'Não foi possível carregar os chamados.');
    setError(null);
    const list = data.items || [];
    setItems(list);
    setOpen((cur: any) => (cur ? list.find((t: any) => t.id === cur.id) || null : null));
  }, []);
  useEffect(() => {
    load();
    const ch = supabase
      .channel('suporte-escola')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_support_tickets' }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load]);

  const create = async () => {
    setBusy(true);
    setMsg(null);
    const { data, error: err } = await supabase.rpc('classium_open_support_ticket', { p_subject: form.subject, p_message: form.message, p_org: null });
    setBusy(false);
    if (err || !data?.success) return setMsg({ tone: 'danger', text: data?.error || 'Não foi possível abrir o chamado.' });
    setNewOpen(false);
    setForm({ subject: '', message: '' });
    setMsg({ tone: 'success', text: 'Chamado aberto. A equipe do Classium responde por aqui.' });
    load();
  };

  const sendReply = async () => {
    if (!open) return;
    setBusy(true);
    const { data, error: err } = await supabase.rpc('classium_support_reply', { p_ticket: open.id, p_text: reply });
    setBusy(false);
    if (err || !data?.success) return setMsg({ tone: 'danger', text: data?.error || 'Não foi possível enviar.' });
    setReply('');
    load();
  };

  return (
    <div className="space-y-5 text-left">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <LifeBuoy className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[17px] font-semibold text-[var(--text-heading)]">Suporte Classium</h2>
              <p className="text-[13px] text-[var(--text-muted)]">Dúvidas, problemas ou pedidos para a equipe do Classium.</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button icon={Plus} onClick={() => { setMsg(null); setNewOpen(true); }}>
              Abrir chamado
            </Button>
            <button type="button" onClick={load} aria-label="Atualizar" className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
              <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
            </button>
          </div>
        </div>
      </Card>

      {msg && !newOpen && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}

      {loading && !items.length ? (
        <Skeleton className="h-40" />
      ) : !items.length ? (
        <EmptyState icon={LifeBuoy} title="Nenhum chamado ainda" text="Quando precisar de ajuda, abra um chamado e acompanhe a resposta aqui." />
      ) : (
        <div className="space-y-2">
          {items.map((t) => (
            <button key={t.id} type="button" onClick={() => setOpen(t)} className="block w-full rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4 text-left hover:border-[var(--accent)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-heading)]">{t.subject}</span>
                <Badge tone={STATUS[t.status]?.tone || 'warning'}>{STATUS[t.status]?.label || t.status}</Badge>
              </div>
              <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                {(t.replies || []).length} resposta(s) · atualizado em {fmt(t.updated_at)}
              </p>
            </button>
          ))}
        </div>
      )}

      <Modal
        open={newOpen}
        onClose={() => !busy && setNewOpen(false)}
        size="md"
        title="Abrir chamado"
        footer={
          <>
            <Button variant="secondary" onClick={() => setNewOpen(false)}>
              Cancelar
            </Button>
            <Button icon={Send} loading={busy} disabled={!form.subject.trim() || !form.message.trim()} onClick={create}>
              Enviar
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Assunto" required>
            {(id) => <input id={id} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className={inputCls} />}
          </Field>
          <Field label="Mensagem" required hint="Conte o que aconteceu, em qual tela e, se puder, o nome do estudante ou da turma.">
            {(id) => <textarea id={id} rows={6} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className={cx(inputCls, 'resize-y')} />}
          </Field>
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        </div>
      </Modal>

      <Modal
        open={!!open}
        onClose={() => !busy && setOpen(null)}
        size="md"
        title={open?.subject || ''}
        subtitle={open ? `${STATUS[open.status]?.label || open.status} · aberto em ${fmt(open.created_at)}` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(null)}>
              Fechar
            </Button>
            <Button icon={Send} loading={busy} disabled={!reply.trim()} onClick={sendReply}>
              Responder
            </Button>
          </>
        }
      >
        {open && (
          <div className="space-y-3">
            <p className="whitespace-pre-line rounded-2xl bg-[var(--bg-card-alt)] p-3 text-[14px] text-[var(--text-body)]">{open.message}</p>
            {(open.replies || []).map((r: any, i: number) => (
              <div key={i} className={cx('rounded-2xl border p-3 text-[13px]', r.escola ? 'border-[var(--border)]' : 'border-[var(--accent)] bg-[var(--accent-soft)]')}>
                <p className="whitespace-pre-line text-[var(--text-body)]">{r.texto}</p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {r.escola ? r.por || 'Escola' : 'Equipe Classium'} · {fmt(r.em)}
                </p>
              </div>
            ))}
            <Field label="Sua resposta">
              {(id) => <textarea id={id} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} className={cx(inputCls, 'resize-y')} />}
            </Field>
            {msg?.tone === 'danger' && <Alert tone="danger">{msg.text}</Alert>}
          </div>
        )}
      </Modal>
    </div>
  );
}

export default SuporteClassium;