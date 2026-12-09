import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Copy, CreditCard, QrCode, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fmtBRL, fmtDate, PARTNER_KIND_LABEL, PARTNER_STATUS } from '../../services/platformAdmin.service';
import { Alert, Badge, Button, Card, Modal, Skeleton, cx } from '../ui/kit';

/**
 * Área do parceiro: situação do cadastro, plano e contratação (Pix ou cartão pela conta Asaas do Classium).
 * Aparece só para quem tem cadastro de parceiro com o mesmo e-mail da conta.
 */
export function PartnerSelfService({ emptyState }: { emptyState?: React.ReactNode } = {}) {
  const [data, setData] = useState<any | null>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [cycle, setCycle] = useState<'mensal' | 'anual'>('mensal');
  const [buy, setBuy] = useState<any | null>(null);
  const [billing, setBilling] = useState<'PIX' | 'CREDIT_CARD'>('PIX');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [charge, setCharge] = useState<any | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: me } = await supabase.rpc('classium_my_partner');
    setData(me?.success ? me : null);
    if (me?.partner && ['ativo', 'aprovado_oculto'].includes(me.partner.situacao)) {
      const { data: pl } = await supabase.rpc('classium_public_plans', { p_kind: me.partner.tipo, p_partner: me.partner.id });
      setPlans(pl?.items || []);
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <Skeleton className="h-24" />;
  const p = data?.partner;
  if (!p) return <>{emptyState ?? null}</>;

  const st = PARTNER_STATUS[p.situacao];
  const pending = (data?.cobrancas || []).find((c: any) => c.situacao === 'pendente');

  const checkout = async () => {
    if (!buy) return;
    setBusy(true);
    setError(null);
    const { data: s } = await supabase.auth.getSession();
    try {
      const r = await fetch('/api/partners/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token || ''}` },
        body: JSON.stringify({ plan_id: buy.id, cycle, billing_type: billing }),
      });
      const j = await r.json().catch(() => null);
      setBusy(false);
      if (!r.ok || !j?.success) return setError(j?.error || 'Não foi possível gerar a cobrança.');
      setCharge(j);
      load();
    } catch {
      setBusy(false);
      setError('O servidor não respondeu. Tente de novo.');
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-medium text-[var(--text-muted)]">Seu cadastro de parceiro</p>
          <p className="text-[16px] font-semibold text-[var(--text-heading)]">{p.nome}</p>
          <p className="text-[13px] text-[var(--text-muted)]">{[PARTNER_KIND_LABEL[p.tipo], p.categoria].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex items-center gap-2">
          {st && <Badge tone={st.tone}>{st.label}</Badge>}
          <button type="button" onClick={load} aria-label="Atualizar" className="rounded-full border border-[var(--border)] p-2 text-[var(--text-muted)]">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {['aguardando', 'revisao'].includes(p.situacao) && (
        <Alert tone="warning">
          {p.situacao === 'revisao' ? `A equipe do Classium pediu uma revisão: ${p.observacoes || 'confira seus dados e documentos.'}` : 'Seu cadastro está em análise. Você recebe o retorno pelo e-mail informado.'}
        </Alert>
      )}
      {['reprovado', 'suspenso', 'bloqueado'].includes(p.situacao) && p.observacoes && <Alert tone="danger">{p.observacoes}</Alert>}

      {p.assinatura?.situacao === 'ativa' && (
        <p className="mt-3 flex items-center gap-2 text-[14px] text-[var(--text-body)]">
          <BadgeCheck className="h-4 w-4 text-[#067647]" /> Plano <strong>{p.assinatura.plano}</strong> ativo até {fmtDate(p.assinatura.ate)}
        </p>
      )}

      {pending && (
        <div className="mt-3 rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] p-3 text-[13px] text-[#93370D]">
          Cobrança de {fmtBRL(pending.valor)} aguardando pagamento (vence {fmtDate(pending.vencimento)}).{' '}
          {pending.link && (
            <a href={pending.link} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
              Pagar agora
            </a>
          )}
          <span className="mt-1 block text-[12px]">O plano é liberado assim que o pagamento for confirmado.</span>
        </div>
      )}

      {(data?.pedidos || []).length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-[14px] font-semibold text-[var(--text-heading)]">Pedidos de contato recebidos</p>
          <ul className="max-h-64 space-y-2 overflow-y-auto">
            {data.pedidos.map((l: any) => (
              <li key={l.id} className="rounded-2xl bg-[var(--bg-card-alt)] p-3 text-[13px]">
                <p className="text-[var(--text-body)]">{l.mensagem}</p>
                <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                  {[l.nome, l.escola, l.contato].filter(Boolean).join(' · ')} · {fmtDate(l.em)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {['ativo', 'aprovado_oculto'].includes(p.situacao) && plans.length > 0 && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[14px] font-semibold text-[var(--text-heading)]">{p.assinatura?.situacao === 'ativa' ? 'Renovar ou trocar de plano' : 'Escolha um plano'}</p>
            <div className="inline-flex rounded-full bg-[var(--bg-card-alt)] p-1 text-[13px]">
              {(['mensal', 'anual'] as const).map((c) => (
                <button key={c} type="button" onClick={() => setCycle(c)} className={cx('rounded-full px-3 py-1 font-semibold', cycle === c ? 'bg-[var(--bg-card)] shadow-sm' : 'text-[var(--text-muted)]')}>
                  {c === 'mensal' ? 'Mensal' : 'Anual'}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((pl) => (
              <div key={pl.id} className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] p-4">
                <p className="text-[15px] font-semibold text-[var(--text-heading)]">{pl.name}</p>
                {pl.promo_label && cycle === 'mensal' && <Badge tone="accent">{pl.promo_label}</Badge>}
                <p className="font-serif text-[24px] font-semibold text-[var(--text-heading)]">
                  {fmtBRL(cycle === 'anual' ? pl.price_yearly : pl.price_monthly)}
                  <span className="text-[13px] font-normal text-[var(--text-muted)]">/{cycle === 'anual' ? 'ano' : 'mês'}</span>
                </p>
                {cycle === 'anual' && Number(pl.yearly_discount_pct) > 0 && <p className="text-[12px] text-[#067647]">{Number(pl.yearly_discount_pct)}% de desconto no anual</p>}
                <ul className="space-y-1 text-[13px] text-[var(--text-body)]">
                  {(pl.features || []).map((f: string, i: number) => (
                    <li key={i}>• {f}</li>
                  ))}
                </ul>
                <Button
                  className="mt-auto"
                  icon={CreditCard}
                  onClick={() => {
                    setError(null);
                    setCharge(null);
                    setBuy(pl);
                  }}
                >
                  Contratar
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal
        open={!!buy}
        onClose={() => !busy && setBuy(null)}
        size="md"
        title={charge ? 'Cobrança gerada' : `Contratar ${buy?.name || ''}`}
        subtitle={buy ? `${fmtBRL(cycle === 'anual' ? buy.price_yearly : buy.price_monthly)} · ${cycle}` : ''}
        footer={
          charge ? (
            <Button onClick={() => setBuy(null)}>Fechar</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setBuy(null)}>
                Cancelar
              </Button>
              <Button icon={billing === 'PIX' ? QrCode : CreditCard} loading={busy} onClick={checkout}>
                {billing === 'PIX' ? 'Gerar Pix' : 'Pagar com cartão'}
              </Button>
            </>
          )
        }
      >
        {charge ? (
          <div className="space-y-3 text-center">
            {charge.pix_qr && <img src={`data:image/png;base64,${charge.pix_qr}`} alt="QR Code Pix" className="mx-auto h-52 w-52" />}
            {charge.pix_payload && (
              <div className="flex gap-2">
                <input readOnly value={charge.pix_payload} className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card-alt)] px-3 py-2 text-[12px]" onFocus={(e) => e.currentTarget.select()} />
                <Button variant="secondary" icon={Copy} onClick={() => navigator.clipboard?.writeText(charge.pix_payload)}>
                  Copiar
                </Button>
              </div>
            )}
            {charge.invoice_url && (
              <a href={charge.invoice_url} target="_blank" rel="noopener noreferrer" className="inline-block font-semibold text-[var(--accent)] underline">
                {billing === 'CREDIT_CARD' ? 'Abrir a página segura de pagamento com cartão' : 'Abrir a cobrança'}
              </a>
            )}
            <p className="text-[12px] text-[var(--text-muted)]">O plano é liberado automaticamente quando o pagamento for confirmado. Vencimento: {fmtDate(charge.due_date)}.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[13px] font-medium text-[var(--text-heading)]">Forma de pagamento</p>
            <div className="grid grid-cols-2 gap-2">
              {(['PIX', 'CREDIT_CARD'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBilling(b)}
                  aria-pressed={billing === b}
                  className={cx('rounded-2xl border p-3 text-[14px] font-semibold', billing === b ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)]')}
                >
                  {b === 'PIX' ? 'Pix' : 'Cartão de crédito'}
                </button>
              ))}
            </div>
            {error && <Alert tone="danger">{error}</Alert>}
          </div>
        )}
      </Modal>
    </Card>
  );
}

export default PartnerSelfService;