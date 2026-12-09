import { useCallback, useEffect, useMemo, useState } from 'react';
import { LifeBuoy, RefreshCw, Save, Search, ShieldCheck, UserMinus, UserPlus } from 'lucide-react';
import { platformAdmin, fmtDateTime } from '../../services/platformAdmin.service';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, Toggle, cx, inputCls } from '../ui/kit';
import { ReasonModal, useToast } from './AdminUi';

/* ------------------------------------------------------------------ */
/* Suporte                                                             */
/* ------------------------------------------------------------------ */
const TICKET: Record<string, { label: string; tone: 'warning' | 'accent' | 'success' }> = {
  aberto: { label: 'Aberto', tone: 'warning' },
  em_andamento: { label: 'Em andamento', tone: 'accent' },
  resolvido: { label: 'Resolvido', tone: 'success' },
};

export function AdminSupportSection() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<any | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('abertos');

  const load = useCallback(async (ticket?: string, text?: string, status?: string) => {
    setLoading(true);
    const r = await platformAdmin.support(ticket, text, status);
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Erro');
    setError(null);
    const list = r.data?.items || [];
    setItems(list);
    if (ticket) setOpen(list.find((t: any) => t.id === ticket) || null);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const send = async (status?: string) => {
    if (!open) return;
    setBusy(true);
    await load(open.id, reply, status);
    setBusy(false);
    setReply('');
  };

  const shown = items.filter((t) => (filter === 'abertos' ? t.status !== 'resolvido' : filter === 'todos' ? true : t.status === filter));

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[var(--text-heading)]">Suporte</h3>
            <p className="text-[13px] text-[var(--text-muted)]">Chamados abertos por escolas e parceiros.</p>
          </div>
          <div className="flex gap-2">
            <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Situação" className={cx(inputCls, '!w-auto')}>
              <option value="abertos">Em aberto</option>
              <option value="resolvido">Resolvidos</option>
              <option value="todos">Todos</option>
            </select>
            <button type="button" onClick={() => load()} aria-label="Atualizar" className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
              <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
            </button>
          </div>
        </div>
      </Card>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !items.length ? (
        <Skeleton className="h-48" />
      ) : !shown.length ? (
        <EmptyState icon={LifeBuoy} title="Nenhum chamado" />
      ) : (
        <div className="space-y-2">
          {shown.map((t) => (
            <button key={t.id} type="button" onClick={() => setOpen(t)} className="block w-full rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4 text-left hover:border-[var(--accent)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-heading)]">{t.subject}</span>
                <Badge tone={TICKET[t.status]?.tone || 'warning'}>{TICKET[t.status]?.label || t.status}</Badge>
              </div>
              <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                {[t.opened_by_name, t.escola].filter(Boolean).join(' · ')} · {fmtDateTime(t.updated_at)}
              </p>
            </button>
          ))}
        </div>
      )}
      <Modal
        open={!!open}
        onClose={() => !busy && setOpen(null)}
        size="md"
        title={open?.subject || ''}
        subtitle={open ? [open.opened_by_name, open.escola].filter(Boolean).join(' · ') : ''}
        footer={
          open && (
            <>
              {open.status !== 'resolvido' && (
                <Button variant="secondary" loading={busy} onClick={() => send('resolvido')}>
                  Marcar como resolvido
                </Button>
              )}
              <Button loading={busy} disabled={!reply.trim()} onClick={() => send()}>
                Responder
              </Button>
            </>
          )
        }
      >
        {open && (
          <div className="space-y-3">
            <p className="whitespace-pre-line rounded-2xl bg-[var(--bg-card-alt)] p-3 text-[14px] text-[var(--text-body)]">{open.message}</p>
            {(open.replies || []).map((r: any, i: number) => (
              <div key={i} className="rounded-2xl border border-[var(--border)] p-3 text-[13px]">
                <p className="whitespace-pre-line text-[var(--text-body)]">{r.texto}</p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {r.por || 'Administração'} · {fmtDateTime(r.em)}
                </p>
              </div>
            ))}
            <Field label="Resposta">
              {(id) => <textarea id={id} rows={4} value={reply} onChange={(e) => setReply(e.target.value)} className={cx(inputCls, 'resize-y')} />}
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Segurança e auditoria                                               */
/* ------------------------------------------------------------------ */
export function AdminSecuritySection() {
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ email: string; role: string } | null>(null);
  const [revoke, setRevoke] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [actError, setActError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const r = await platformAdmin.security();
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Erro');
    setError(null);
    setData(r.data);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const doInvite = async () => {
    if (!invite) return;
    setBusy(true);
    setActError(null);
    const r = await platformAdmin.member(invite.email, 'convidar', invite.role);
    setBusy(false);
    if (!r.ok) return setActError(r.error || 'Erro');
    setInvite(null);
    toast.show('Acesso administrativo concedido.');
    load();
  };
  const doRevoke = async () => {
    if (!revoke) return;
    setBusy(true);
    setActError(null);
    const r = await platformAdmin.member(revoke.email, 'revogar');
    setBusy(false);
    if (!r.ok) return setActError(r.error || 'Erro');
    setRevoke(null);
    toast.show('Acesso revogado e sessões encerradas.');
    load();
  };

  const audit = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.auditoria || []).filter((a: any) => !q || [a.actor_name, a.action, a.entity_type, a.entity_name].some((v) => String(v || '').toLowerCase().includes(q)));
  }, [data, search]);

  if (loading && !data) return <Skeleton className="h-64" />;

  return (
    <div className="space-y-5">
      {toast.node}
      {error && <Alert tone="danger">{error}</Alert>}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[var(--text-heading)]">Administradores da plataforma</h3>
            <p className="text-[13px] text-[var(--text-muted)]">Quem acessa este painel. Ao revogar, as sessões abertas da pessoa são encerradas.</p>
          </div>
          <Button icon={UserPlus} onClick={() => { setActError(null); setInvite({ email: '', role: 'admin' }); }}>
            Dar acesso
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead className="text-[12px] text-[var(--text-muted)]">
              <tr>
                <th className="py-2 pr-3 font-semibold">Pessoa</th>
                <th className="py-2 pr-3 font-semibold">Perfil</th>
                <th className="py-2 pr-3 font-semibold">Último acesso</th>
                <th className="py-2 pr-3 font-semibold">Verificação em 2 etapas</th>
                <th className="py-2 pr-3 font-semibold">Situação</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {(data?.membros || []).map((m: any) => (
                <tr key={m.user_id}>
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-[var(--text-heading)]">{m.nome || '—'}</p>
                    <p className="text-[12px] text-[var(--text-muted)]">{m.email}</p>
                  </td>
                  <td className="py-2.5 pr-3 capitalize">{m.papel}</td>
                  <td className="py-2.5 pr-3 tabular-nums">{fmtDateTime(m.ultimo_acesso)}</td>
                  <td className="py-2.5 pr-3">{m.mfa === undefined ? '—' : m.mfa ? <Badge tone="success">Ativa</Badge> : <Badge tone="warning">Desligada</Badge>}</td>
                  <td className="py-2.5 pr-3">{m.ativo ? <Badge tone="success">Ativo</Badge> : <Badge>Revogado</Badge>}</td>
                  <td className="py-2.5 text-right">
                    {m.ativo && m.email && (
                      <Button size="sm" variant="ghost" icon={UserMinus} onClick={() => { setActError(null); setRevoke(m); }}>
                        Revogar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-[var(--text-heading)]">
            <ShieldCheck className="h-4 w-4" /> Auditoria
          </h3>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Pessoa, ação ou cadastro" aria-label="Buscar na auditoria" className={cx(inputCls, '!w-64 pl-9')} />
          </div>
        </div>
        {!audit.length ? (
          <p className="text-[13px] text-[var(--text-muted)]">Nenhuma operação registrada.</p>
        ) : (
          <ul className="max-h-[480px] divide-y divide-[var(--border)] overflow-y-auto text-[13px]">
            {audit.map((a: any) => (
              <li key={a.id} className="py-2.5">
                <p className="text-[var(--text-heading)]">
                  <strong>{a.actor_name || 'Administração'}</strong> · {a.action} · {a.entity_type}
                  {a.entity_name ? `: ${a.entity_name}` : ''}
                </p>
                <p className="text-[12px] text-[var(--text-muted)]">
                  {fmtDateTime(a.created_at)}
                  {a.details?.motivo ? ` · Motivo: ${a.details.motivo}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal
        open={!!invite}
        onClose={() => !busy && setInvite(null)}
        size="sm"
        title="Dar acesso administrativo"
        subtitle="A pessoa precisa ter conta no Classium"
        footer={
          <>
            <Button variant="secondary" onClick={() => setInvite(null)}>
              Cancelar
            </Button>
            <Button icon={UserPlus} loading={busy} disabled={!invite?.email.trim()} onClick={doInvite}>
              Dar acesso
            </Button>
          </>
        }
      >
        {invite && (
          <div className="space-y-3">
            <Field label="E-mail da conta" required>
              {(id) => <input id={id} type="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} className={inputCls} />}
            </Field>
            <Field label="Perfil">
              {(id) => (
                <select id={id} value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })} className={inputCls}>
                  <option value="admin">Administrador</option>
                  <option value="financeiro">Financeiro</option>
                  <option value="suporte">Suporte</option>
                  <option value="aprovacoes">Aprovações</option>
                </select>
              )}
            </Field>
            {actError && <Alert tone="danger">{actError}</Alert>}
          </div>
        )}
      </Modal>

      <ReasonModal
        open={!!revoke}
        title={`Revogar acesso de ${revoke?.nome || revoke?.email || ''}?`}
        text="A pessoa perde o acesso a este painel e as sessões abertas são encerradas."
        confirmLabel="Revogar"
        danger
        busy={busy}
        error={actError}
        onClose={() => setRevoke(null)}
        onConfirm={doRevoke}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Configurações                                                        */
/* ------------------------------------------------------------------ */
export function AdminSettingsSection() {
  const [s, setS] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    platformAdmin.settings().then((r) => {
      setLoading(false);
      if (!r.ok) return setError(r.error || 'Erro');
      setS((r.data as any)?.settings || {});
    });
  }, []);

  const save = async () => {
    setBusy(true);
    const r = await platformAdmin.settings({
      suporte_email: s.suporte_email || '',
      suporte_whatsapp: s.suporte_whatsapp || '',
      admin_whatsapp: s.admin_whatsapp || '',
      avisar_pagamentos: s.avisar_pagamentos !== false,
      cadastro_parceiros_aberto: s.cadastro_parceiros_aberto !== false,
    });
    setBusy(false);
    if (!r.ok) return toast.show(r.error || 'Erro', 'danger');
    toast.show('Configurações salvas.');
  };

  if (loading) return <Skeleton className="h-48" />;
  return (
    <div className="space-y-5">
      {toast.node}
      {error && <Alert tone="danger">{error}</Alert>}
      <Card>
        <h3 className="mb-4 text-[15px] font-semibold text-[var(--text-heading)]">Configurações da plataforma</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="E-mail do suporte">
            {(id) => <input id={id} type="email" value={s.suporte_email || ''} onChange={(e) => setS({ ...s, suporte_email: e.target.value })} className={inputCls} />}
          </Field>
          <Field label="WhatsApp do suporte">
            {(id) => <input id={id} value={s.suporte_whatsapp || ''} onChange={(e) => setS({ ...s, suporte_whatsapp: e.target.value })} className={inputCls} />}
          </Field>
          <Field label="WhatsApp do administrador" hint="Recebe o aviso de cada pagamento confirmado pelo Asaas.">
            {(id) => <input id={id} value={s.admin_whatsapp || ''} onChange={(e) => setS({ ...s, admin_whatsapp: e.target.value })} placeholder="(82) 99999-0000" className={inputCls} />}
          </Field>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--bg-card-alt)] px-4 py-3 text-[13px]">
              <span>Avisar pagamentos no WhatsApp</span>
              <Toggle label="Avisar pagamentos no WhatsApp" checked={s.avisar_pagamentos !== false} onChange={(v) => setS({ ...s, avisar_pagamentos: v })} />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--bg-card-alt)] px-4 py-3 text-[13px]">
              <span>Cadastro de parceiros aberto</span>
              <Toggle label="Cadastro de parceiros aberto" checked={s.cadastro_parceiros_aberto !== false} onChange={(v) => setS({ ...s, cadastro_parceiros_aberto: v })} />
            </div>
          </div>
        </div>
        <div className="mt-5 rounded-2xl border border-[var(--border)] p-4 text-[13px] text-[var(--text-body)]">
          <p className="font-semibold text-[var(--text-heading)]">Cobrança (Asaas)</p>
          <p className="mt-1">
            A chave da conta Asaas fica guardada só no servidor do Classium. Para as confirmações de pagamento chegarem, cadastre no Asaas este endereço de
            notificação: <code className="rounded bg-[var(--bg-card-alt)] px-1">{typeof window !== 'undefined' ? window.location.origin : ''}/api/asaas/webhook</code>
          </p>
        </div>
        <div className="mt-5 flex justify-end">
          <Button icon={Save} loading={busy} onClick={save}>
            Salvar
          </Button>
        </div>
      </Card>
    </div>
  );
}