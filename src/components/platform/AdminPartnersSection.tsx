import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, CheckCircle2, CreditCard, Download, Eye, EyeOff, FileSearch, PauseCircle, PlayCircle, RefreshCw, Search, Users, XCircle } from 'lucide-react';
import {
  platformAdmin,
  fmtBRL,
  fmtDate,
  PARTNER_KIND_LABEL,
  PARTNER_STATUS,
  type PartnerAction,
  type PartnerKind,
} from '../../services/platformAdmin.service';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';
import { KV, ReasonModal, StatGrid, downloadCsv, useToast } from './AdminUi';

const ACTIONS: { id: PartnerAction; label: string; icon: any; danger?: boolean; reason?: boolean; when: (s: string) => boolean }[] = [
  { id: 'aprovar', label: 'Aprovar', icon: CheckCircle2, when: (s) => ['aguardando', 'revisao', 'reprovado'].includes(s) },
  { id: 'revisao', label: 'Pedir revisão de documentos', icon: FileSearch, reason: true, when: (s) => ['aguardando', 'ativo', 'aprovado_oculto'].includes(s) },
  { id: 'reprovar', label: 'Reprovar', icon: XCircle, danger: true, reason: true, when: (s) => ['aguardando', 'revisao'].includes(s) },
  { id: 'publicar', label: 'Ativar perfil público', icon: Eye, when: (s) => s === 'aprovado_oculto' },
  { id: 'despublicar', label: 'Ocultar perfil público', icon: EyeOff, when: (s) => s === 'ativo' },
  { id: 'suspender', label: 'Suspender', icon: PauseCircle, danger: true, reason: true, when: (s) => ['ativo', 'aprovado_oculto'].includes(s) },
  { id: 'bloquear', label: 'Bloquear', icon: Ban, danger: true, reason: true, when: (s) => !['bloqueado'].includes(s) },
  { id: 'reativar', label: 'Reativar', icon: PlayCircle, when: (s) => ['suspenso', 'bloqueado', 'inativo'].includes(s) },
];

/**
 * Parceiros da plataforma. kind = um tipo; approvals = só quem aguarda análise (todas as categorias).
 */
export function AdminPartnersSection({ kind, approvals }: { kind?: PartnerKind; approvals?: boolean }) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>(approvals ? 'pendentes' : 'todos');
  const [open, setOpen] = useState<any | null>(null);
  const [action, setAction] = useState<(typeof ACTIONS)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [chargeOpen, setChargeOpen] = useState(false);
  const [charge, setCharge] = useState({ plan: '', cycle: 'mensal' as 'mensal' | 'anual', billing: 'PIX' as 'PIX' | 'CREDIT_CARD' });
  const [chargeResult, setChargeResult] = useState<any | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const r = await platformAdmin.partners(approvals ? null : kind || null);
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Erro');
    setError(null);
    setItems(r.data?.items || []);
  }, [kind, approvals]);
  useEffect(() => {
    load();
    setStatus(approvals ? 'pendentes' : 'todos');
  }, [load, approvals]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { total: items.length, plano: 0, pendente_pag: 0 };
    items.forEach((i) => {
      c[i.situacao] = (c[i.situacao] || 0) + 1;
      if (i.assinatura?.situacao === 'ativa') c.plano++;
      if (i.pagamento_pendente) c.pendente_pag++;
    });
    return c;
  }, [items]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        (status === 'todos' ||
          (status === 'pendentes' ? ['aguardando', 'revisao'].includes(i.situacao) : status === 'com_plano' ? i.assinatura?.situacao === 'ativa' : status === 'pag_pendente' ? i.pagamento_pendente : i.situacao === status)) &&
        (!q || [i.nome, i.razao_social, i.documento, i.categoria, i.email, i.cidade].some((v) => String(v || '').toLowerCase().includes(q))),
    );
  }, [items, search, status]);

  const doAction = async (reason: string) => {
    if (!open || !action) return;
    setBusy(true);
    setActionError(null);
    const r = await platformAdmin.partnerAction(open.id, action.id, reason);
    setBusy(false);
    if (!r.ok) return setActionError(r.error || 'Erro');
    setAction(null);
    setOpen(null);
    toast.show(`${action.label}: feito.`);
    load();
  };

  const openCharge = async () => {
    setChargeResult(null);
    const r = await platformAdmin.plans();
    const list = (r.data?.items || []).filter((p: any) => p.status === 'ativo' && (!open?.tipo || (p.partner_kinds || []).includes(open.tipo)));
    setPlans(list);
    setCharge({ plan: list[0]?.id || '', cycle: 'mensal', billing: 'PIX' });
    setChargeOpen(true);
  };

  const doCharge = async () => {
    if (!open || !charge.plan) return;
    setBusy(true);
    const r = await platformAdmin.chargePartner(open.id, charge.plan, charge.cycle, charge.billing);
    setBusy(false);
    if (!r.ok) return toast.show(r.error || 'Erro', 'danger');
    setChargeResult(r.data);
    load();
  };

  const title = approvals ? 'Cadastros aguardando análise' : PARTNER_KIND_LABEL[kind || ''] || 'Parceiros';

  return (
    <div className="space-y-5">
      {toast.node}
      {!approvals && (
        <StatGrid
          items={[
            { label: 'Total cadastrados', value: counts.total, icon: Users, onClick: () => setStatus('todos') },
            { label: 'Ativos', value: counts.ativo || 0, tone: 'success', onClick: () => setStatus('ativo') },
            { label: 'Aguardando aprovação', value: (counts.aguardando || 0) + (counts.revisao || 0), tone: counts.aguardando ? 'warning' : 'neutral', onClick: () => setStatus('pendentes') },
            { label: 'Suspensos', value: counts.suspenso || 0, tone: counts.suspenso ? 'danger' : 'neutral', onClick: () => setStatus('suspenso') },
            { label: 'Bloqueados', value: counts.bloqueado || 0, tone: counts.bloqueado ? 'danger' : 'neutral', onClick: () => setStatus('bloqueado') },
            { label: 'Com plano ativo', value: counts.plano, onClick: () => setStatus('com_plano') },
            { label: 'Com pagamento pendente', value: counts.pendente_pag, tone: counts.pendente_pag ? 'warning' : 'neutral', onClick: () => setStatus('pag_pendente') },
          ]}
        />
      )}

      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h3 className="text-[15px] font-semibold text-[var(--text-heading)]">{title}</h3>
          <div className="flex flex-1 flex-wrap justify-end gap-2">
            <div className="relative min-w-[220px] flex-1 lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome, documento, categoria" aria-label="Buscar" className={cx(inputCls, 'pl-9')} />
            </div>
            {!approvals && (
              <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Situação" className={cx(inputCls, '!w-auto')}>
                <option value="todos">Todas as situações</option>
                <option value="pendentes">Aguardando análise</option>
                {Object.entries(PARTNER_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            )}
            <Button
              variant="secondary"
              icon={Download}
              disabled={!shown.length}
              onClick={() =>
                downloadCsv(
                  `parceiros-${kind || 'todos'}`,
                  shown.map((p) => ({ Nome: p.nome, Tipo: PARTNER_KIND_LABEL[p.tipo], Documento: p.documento, Categoria: p.categoria, Email: p.email, Telefone: p.telefone, Cidade: p.cidade, UF: p.uf, Situacao: PARTNER_STATUS[p.situacao]?.label, Plano: p.assinatura?.plano || '', Cadastro: fmtDate(p.created_at) })),
                )
              }
            >
              Exportar
            </Button>
            <button type="button" onClick={load} aria-label="Atualizar" className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
              <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
            </button>
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      {loading && !items.length ? (
        <Skeleton className="h-64" />
      ) : !shown.length ? (
        <EmptyState icon={Users} title={approvals ? 'Nenhum cadastro aguardando análise' : 'Nenhum parceiro neste filtro'} text="Os cadastros feitos na página inicial do Classium e no Encontrar Especialista aparecem aqui." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => (
            <Card key={p.id} className="flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={PARTNER_STATUS[p.situacao]?.tone || 'neutral'}>{PARTNER_STATUS[p.situacao]?.label || p.situacao}</Badge>
                  {(approvals || !kind) && <Badge>{PARTNER_KIND_LABEL[p.tipo] || p.tipo}</Badge>}
                  {p.assinatura?.situacao === 'ativa' && <Badge tone="accent">{p.assinatura.plano}</Badge>}
                </div>
                <p className="text-[15px] font-semibold text-[var(--text-heading)]">{p.nome}</p>
                <p className="text-[13px] text-[var(--text-muted)]">{[p.categoria, [p.cidade, p.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ')}</p>
                <p className="text-[12px] tabular-nums text-[var(--text-muted)]">
                  {p.documento_tipo || 'Doc.'} {p.documento || '—'} · {fmtDate(p.created_at)}
                </p>
              </div>
              <Button size="sm" variant="secondary" icon={Eye} onClick={() => setOpen(p)}>
                Ver cadastro
              </Button>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={!!open}
        onClose={() => setOpen(null)}
        size="lg"
        title={open?.nome || ''}
        subtitle={open ? `${PARTNER_KIND_LABEL[open.tipo] || ''} · ${PARTNER_STATUS[open.situacao]?.label || ''}` : ''}
        footer={
          open && (
            <div className="flex w-full flex-wrap justify-end gap-2">
              {['ativo', 'aprovado_oculto'].includes(open.situacao) && (
                <Button variant="secondary" icon={CreditCard} onClick={openCharge}>
                  Gerar cobrança
                </Button>
              )}
              {ACTIONS.filter((a) => a.when(open.situacao)).map((a) => (
                <Button key={a.id} size="sm" variant={a.danger ? 'danger' : a.id === 'aprovar' ? 'primary' : 'secondary'} icon={a.icon} onClick={() => { setActionError(null); setAction(a); }}>
                  {a.label}
                </Button>
              ))}
            </div>
          )
        }
      >
        {open && (
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <h3 className="mb-2 text-[13px] font-bold text-[var(--text-heading)]">Identificação e contato</h3>
              <dl>
                <KV label="Nome">{open.nome}</KV>
                {open.razao_social && <KV label="Razão social">{open.razao_social}</KV>}
                <KV label={open.documento_tipo || 'Documento'}>{open.documento}</KV>
                {open.registro_profissional && <KV label="Registro profissional">{open.registro_profissional}</KV>}
                {open.responsavel && <KV label="Responsável">{open.responsavel}</KV>}
                <KV label="E-mail">{open.email}</KV>
                <KV label="Telefone">{open.telefone}</KV>
                {open.site && <KV label="Site">{open.site}</KV>}
                <KV label="Cidade">{[open.cidade, open.uf].filter(Boolean).join(' / ') || '—'}</KV>
                {open.area_atendimento && <KV label="Área de atendimento">{open.area_atendimento}</KV>}
              </dl>
            </Card>
            <Card>
              <h3 className="mb-2 text-[13px] font-bold text-[var(--text-heading)]">Serviços e situação</h3>
              <dl>
                <KV label="Categoria">{open.categoria}</KV>
                <KV label="Perfil público">{open.perfil_publico ? 'Visível nos portais' : 'Oculto'}</KV>
                <KV label="Plano">{open.assinatura ? `${open.assinatura.plano} · ${open.assinatura.ciclo} · ${fmtBRL(open.assinatura.valor)}` : 'Sem plano'}</KV>
                {open.assinatura?.ate && <KV label="Válido até">{fmtDate(open.assinatura.ate)}</KV>}
                <KV label="Pagamento pendente">{open.pagamento_pendente ? 'Sim' : 'Não'}</KV>
              </dl>
              {open.descricao && <p className="mt-3 rounded-xl bg-[var(--bg-card-alt)] p-3 text-[13px] text-[var(--text-body)]">{open.descricao}</p>}
              {Array.isArray(open.servicos) && open.servicos.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {open.servicos.map((s: any, i: number) => (
                    <li key={i}>
                      <Badge>{typeof s === 'string' ? s : s?.name || s?.title || ''}</Badge>
                    </li>
                  ))}
                </ul>
              )}
              {Array.isArray(open.documentos) && open.documentos.length > 0 && (
                <div className="mt-3 space-y-1">
                  <p className="text-[12px] font-semibold text-[var(--text-heading)]">Documentos</p>
                  {open.documentos.map((d: any, i: number) => (
                    <a key={i} href={d.url || d} target="_blank" rel="noopener noreferrer" className="block truncate text-[12px] text-[var(--accent)] underline">
                      {d.name || d.title || `Documento ${i + 1}`}
                    </a>
                  ))}
                </div>
              )}
              {open.observacoes && <Alert tone="warning">Última observação: {open.observacoes}</Alert>}
            </Card>
          </div>
        )}
      </Modal>

      <ReasonModal
        open={!!action}
        title={action ? `${action.label}: ${open?.nome || ''}` : ''}
        text={action?.id === 'aprovar' ? 'Confira os documentos e as exigências da categoria antes de aprovar.' : undefined}
        confirmLabel={action?.label || ''}
        danger={action?.danger}
        requireReason={action?.reason}
        busy={busy}
        error={actionError}
        onClose={() => setAction(null)}
        onConfirm={doAction}
      />

      <Modal
        open={chargeOpen}
        onClose={() => !busy && setChargeOpen(false)}
        size="md"
        title="Gerar cobrança"
        subtitle={open?.nome}
        footer={
          chargeResult ? (
            <Button onClick={() => setChargeOpen(false)}>Fechar</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setChargeOpen(false)}>
                Cancelar
              </Button>
              <Button icon={CreditCard} loading={busy} disabled={!charge.plan} onClick={doCharge}>
                Gerar no Asaas
              </Button>
            </>
          )
        }
      >
        {chargeResult ? (
          <div className="space-y-3 text-[14px]">
            <Alert tone="success">
              Cobrança de {fmtBRL(chargeResult.amount)} criada ({chargeResult.plan_name}, {chargeResult.cycle}). Vence em {fmtDate(chargeResult.due_date)}.
            </Alert>
            {chargeResult.invoice_url && (
              <div className="space-y-1.5">
                <p className="text-[13px] font-semibold text-[var(--text-heading)]">Link para o parceiro pagar</p>
                <div className="flex gap-2">
                  <input readOnly value={chargeResult.invoice_url} className={inputCls} onFocus={(e) => e.currentTarget.select()} />
                  <Button variant="secondary" onClick={() => navigator.clipboard?.writeText(chargeResult.invoice_url)}>
                    Copiar
                  </Button>
                </div>
              </div>
            )}
            <p className="text-[12px] text-[var(--text-muted)]">O plano só é liberado quando o Asaas confirmar o pagamento.</p>
          </div>
        ) : plans.length === 0 ? (
          <Alert tone="warning">Nenhum plano ativo para este tipo de parceiro. Crie um plano em Planos.</Alert>
        ) : (
          <div className="space-y-3">
            <Field label="Plano">
              {(id) => (
                <select id={id} value={charge.plan} onChange={(e) => setCharge({ ...charge, plan: e.target.value })} className={inputCls}>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {fmtBRL(p.price_monthly)}/mês · {fmtBRL(p.price_yearly)}/ano
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Periodicidade">
                {(id) => (
                  <select id={id} value={charge.cycle} onChange={(e) => setCharge({ ...charge, cycle: e.target.value as any })} className={inputCls}>
                    <option value="mensal">Mensal</option>
                    <option value="anual">Anual</option>
                  </select>
                )}
              </Field>
              <Field label="Forma de pagamento">
                {(id) => (
                  <select id={id} value={charge.billing} onChange={(e) => setCharge({ ...charge, billing: e.target.value as any })} className={inputCls}>
                    <option value="PIX">Pix</option>
                    <option value="CREDIT_CARD">Cartão de crédito</option>
                  </select>
                )}
              </Field>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}