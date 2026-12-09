import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Gift, History, Pencil, PauseCircle, PlayCircle, Plus, RefreshCw, Search, Tag, XCircle } from 'lucide-react';
import { platformAdmin, fmtBRL, fmtDate, fmtDateTime, PARTNER_KIND_LABEL } from '../../services/platformAdmin.service';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';
import { KV, ReasonModal, StatGrid, useToast } from './AdminUi';

const PORTALS = [
  { id: 'gestor', label: 'Gestor' },
  { id: 'docente', label: 'Docente' },
  { id: 'familia', label: 'Família' },
];
const KINDS = ['autonomo', 'empresa', 'apoio'];

const emptyPlan = {
  id: '',
  name: '',
  description: '',
  price_monthly: '',
  yearly_discount_pct: '15',
  price_yearly: '',
  features: '',
  limits: '',
  promo_price_monthly: '',
  promo_label: '',
  promo_until: '',
  portals: ['gestor', 'docente', 'familia'],
  partner_kinds: ['autonomo', 'empresa', 'apoio'],
  restricted_to: '',
  sort_order: '0',
};

/* ------------------------------------------------------------------ */
/* Planos                                                              */
/* ------------------------------------------------------------------ */
export function AdminPlansSection() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<typeof emptyPlan | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<any | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const r = await platformAdmin.plans();
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Erro');
    setError(null);
    setItems(r.data?.items || []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const edit = (p?: any) => {
    setFormError(null);
    if (!p) return setForm({ ...emptyPlan });
    setForm({
      id: p.id,
      name: p.name || '',
      description: p.description || '',
      price_monthly: String(p.price_monthly ?? ''),
      yearly_discount_pct: String(p.yearly_discount_pct ?? '0'),
      price_yearly: String(p.price_yearly ?? ''),
      features: (p.features || []).join('\n'),
      limits: Object.entries(p.limits || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n'),
      promo_price_monthly: p.promo_price_monthly != null ? String(p.promo_price_monthly) : '',
      promo_label: p.promo_label || '',
      promo_until: p.promo_until || '',
      portals: p.portals || [],
      partner_kinds: p.partner_kinds || [],
      restricted_to: (p.restricted_to || []).join(', '),
      sort_order: String(p.sort_order ?? 0),
    });
  };

  const monthly = Number(String(form?.price_monthly || '').replace(',', '.')) || 0;
  const disc = Number(String(form?.yearly_discount_pct || '').replace(',', '.')) || 0;
  const yearlyAuto = Math.round(monthly * 12 * (1 - disc / 100) * 100) / 100;

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setFormError(null);
    const limits: Record<string, any> = {};
    form.limits
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .forEach((l) => {
        const [k, ...v] = l.split(':');
        const val = v.join(':').trim();
        if (k.trim()) limits[k.trim()] = /^\d+$/.test(val) ? Number(val) : val;
      });
    const r = await platformAdmin.savePlan({
      id: form.id || null,
      name: form.name,
      description: form.description,
      price_monthly: String(form.price_monthly).replace(',', '.'),
      yearly_discount_pct: String(form.yearly_discount_pct).replace(',', '.'),
      price_yearly: form.price_yearly ? String(form.price_yearly).replace(',', '.') : null,
      features: form.features.split('\n').map((f) => f.trim()).filter(Boolean),
      limits,
      promo_price_monthly: form.promo_price_monthly ? String(form.promo_price_monthly).replace(',', '.') : null,
      promo_label: form.promo_label,
      promo_until: form.promo_until || null,
      portals: form.portals,
      partner_kinds: form.partner_kinds,
      restricted_to: form.restricted_to.split(/[,\s]+/).filter(Boolean),
      sort_order: form.sort_order,
    });
    setBusy(false);
    if (!r.ok) return setFormError(r.error || 'Erro');
    setForm(null);
    toast.show('Plano salvo.');
    load();
  };

  const setStatus = async (p: any, status: 'ativo' | 'inativo' | 'arquivado') => {
    const r = await platformAdmin.planStatus(p.id, status);
    if (!r.ok) return toast.show(r.error || 'Erro', 'danger');
    toast.show(`Plano ${status}.`);
    load();
  };

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div className="space-y-5">
      {toast.node}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[var(--text-heading)]">Planos para parceiros</h3>
            <p className="text-[13px] text-[var(--text-muted)]">Mensal e anual com desconto anual configurável. O valor cobrado é sempre o do banco, nunca o da tela.</p>
          </div>
          <div className="flex gap-2">
            <Button icon={Plus} onClick={() => edit()}>
              Novo plano
            </Button>
            <button type="button" onClick={load} aria-label="Atualizar" className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
              <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
            </button>
          </div>
        </div>
      </Card>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !items.length ? (
        <Skeleton className="h-56" />
      ) : !items.length ? (
        <EmptyState icon={Tag} title="Nenhum plano criado" text="Crie o primeiro plano para os parceiros contratarem." action={<Button icon={Plus} onClick={() => edit()}>Novo plano</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((p) => {
            const promoOn = p.promo_price_monthly != null && (!p.promo_until || new Date(`${p.promo_until}T23:59:59`) >= new Date());
            return (
              <Card key={p.id} className={cx('flex flex-col gap-3', p.status !== 'ativo' && 'opacity-70')}>
                {/* prévia do card comercial */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[17px] font-semibold text-[var(--text-heading)]">{p.name}</p>
                    {p.description && <p className="text-[13px] text-[var(--text-muted)]">{p.description}</p>}
                  </div>
                  <Badge tone={p.status === 'ativo' ? 'success' : p.status === 'inativo' ? 'warning' : 'neutral'}>{p.status}</Badge>
                </div>
                <div>
                  {promoOn ? (
                    <>
                      <p className="text-[13px] text-[var(--text-muted)] line-through">{fmtBRL(p.price_monthly)}/mês</p>
                      <p className="font-serif text-[28px] font-semibold text-[var(--text-heading)]">
                        {fmtBRL(p.promo_price_monthly)}
                        <span className="text-[14px] font-normal text-[var(--text-muted)]">/mês</span>
                      </p>
                      {p.promo_label && <Badge tone="accent">{p.promo_label}{p.promo_until ? ` até ${fmtDate(p.promo_until)}` : ''}</Badge>}
                    </>
                  ) : (
                    <p className="font-serif text-[28px] font-semibold text-[var(--text-heading)]">
                      {fmtBRL(p.price_monthly)}
                      <span className="text-[14px] font-normal text-[var(--text-muted)]">/mês</span>
                    </p>
                  )}
                  <p className="text-[13px] text-[var(--text-body)]">
                    ou {fmtBRL(p.price_yearly)}/ano {Number(p.yearly_discount_pct) > 0 && `(${Number(p.yearly_discount_pct)}% de desconto)`}
                  </p>
                </div>
                {(p.features || []).length > 0 && (
                  <ul className="space-y-1 text-[13px] text-[var(--text-body)]">
                    {p.features.map((f: string, i: number) => (
                      <li key={i}>• {f}</li>
                    ))}
                  </ul>
                )}
                <p className="text-[12px] text-[var(--text-muted)]">
                  Portais: {(p.portals || []).join(', ')} · Para: {(p.partner_kinds || []).map((k: string) => PARTNER_KIND_LABEL[k]).join(', ')}
                  {(p.restricted_to || []).length > 0 && ` · liberado para ${p.restricted_to.length} parceiro(s)`}
                </p>
                <p className="text-[12px] font-semibold text-[var(--text-heading)]">{p.assinantes} assinante(s) ativo(s)</p>
                <div className="mt-auto flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
                  <Button size="sm" variant="secondary" icon={Pencil} onClick={() => edit(p)}>
                    Editar
                  </Button>
                  {p.status === 'ativo' ? (
                    <Button size="sm" variant="ghost" icon={PauseCircle} onClick={() => setStatus(p, 'inativo')}>
                      Desativar
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" icon={PlayCircle} onClick={() => setStatus(p, 'ativo')}>
                      Ativar
                    </Button>
                  )}
                  {p.status !== 'arquivado' && (
                    <Button size="sm" variant="ghost" icon={Archive} onClick={() => setStatus(p, 'arquivado')}>
                      Arquivar
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" icon={History} onClick={() => setHistory(p)}>
                    Histórico
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={!!form}
        onClose={() => !busy && setForm(null)}
        size="lg"
        title={form?.id ? 'Editar plano' : 'Novo plano'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)}>
              Cancelar
            </Button>
            <Button loading={busy} onClick={save}>
              Salvar plano
            </Button>
          </>
        }
      >
        {form && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome" required>
              {(id) => <input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} />}
            </Field>
            <Field label="Ordem de exibição">
              {(id) => <input id={id} type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} className={inputCls} />}
            </Field>
            <div className="sm:col-span-2">
              <Field label="Descrição">
                {(id) => <input id={id} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} />}
              </Field>
            </div>
            <Field label="Preço mensal (R$)" required>
              {(id) => <input id={id} inputMode="decimal" value={form.price_monthly} onChange={(e) => setForm({ ...form, price_monthly: e.target.value })} className={inputCls} />}
            </Field>
            <Field label="Desconto anual (%)">
              {(id) => <input id={id} inputMode="decimal" value={form.yearly_discount_pct} onChange={(e) => setForm({ ...form, yearly_discount_pct: e.target.value })} className={inputCls} />}
            </Field>
            <Field label="Preço anual (R$)" hint={`Deixe vazio para usar ${fmtBRL(yearlyAuto)} (12 meses com o desconto).`}>
              {(id) => <input id={id} inputMode="decimal" value={form.price_yearly} onChange={(e) => setForm({ ...form, price_yearly: e.target.value })} className={inputCls} />}
            </Field>
            <div />
            <Field label="Recursos e benefícios" hint="Um por linha">
              {(id) => <textarea id={id} rows={4} value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} className={cx(inputCls, 'resize-y')} />}
            </Field>
            <Field label="Limites" hint="Um por linha, ex.: anuncios: 3">
              {(id) => <textarea id={id} rows={4} value={form.limits} onChange={(e) => setForm({ ...form, limits: e.target.value })} className={cx(inputCls, 'resize-y')} />}
            </Field>
            <Field label="Preço promocional mensal (R$)">
              {(id) => <input id={id} inputMode="decimal" value={form.promo_price_monthly} onChange={(e) => setForm({ ...form, promo_price_monthly: e.target.value })} className={inputCls} />}
            </Field>
            <Field label="Promoção válida até">
              {(id) => <input id={id} type="date" value={form.promo_until} onChange={(e) => setForm({ ...form, promo_until: e.target.value })} className={inputCls} />}
            </Field>
            <div className="sm:col-span-2">
              <Field label="Texto da promoção">
                {(id) => <input id={id} value={form.promo_label} onChange={(e) => setForm({ ...form, promo_label: e.target.value })} placeholder="Ex.: Lançamento" className={inputCls} />}
              </Field>
            </div>
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium text-[var(--text-heading)]">Portais em que aparece</legend>
              <div className="flex flex-wrap gap-2">
                {PORTALS.map((p) => (
                  <label key={p.id} className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 py-1.5 text-[13px]">
                    <input type="checkbox" checked={form.portals.includes(p.id)} onChange={() => setForm({ ...form, portals: toggle(form.portals, p.id) })} />
                    {p.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium text-[var(--text-heading)]">Tipos de parceiro</legend>
              <div className="flex flex-wrap gap-2">
                {KINDS.map((k) => (
                  <label key={k} className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 py-1.5 text-[13px]">
                    <input type="checkbox" checked={form.partner_kinds.includes(k)} onChange={() => setForm({ ...form, partner_kinds: toggle(form.partner_kinds, k) })} />
                    {PARTNER_KIND_LABEL[k]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="sm:col-span-2">
              <Field label="Liberar só para parceiros específicos (opcional)" hint="Cole os códigos dos parceiros separados por vírgula. Vazio = todos.">
                {(id) => <input id={id} value={form.restricted_to} onChange={(e) => setForm({ ...form, restricted_to: e.target.value })} className={inputCls} />}
              </Field>
            </div>
            {formError && (
              <div className="sm:col-span-2">
                <Alert tone="danger">{formError}</Alert>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={!!history} onClose={() => setHistory(null)} size="md" title={`Histórico · ${history?.name || ''}`}>
        {history && (history.historico || []).length === 0 ? (
          <p className="text-[13px] text-[var(--text-muted)]">Sem alterações registradas.</p>
        ) : (
          <ul className="space-y-2 text-[13px]">
            {(history?.historico || []).map((h: any, i: number) => (
              <li key={i} className="rounded-xl bg-[var(--bg-card-alt)] p-3">
                <p className="font-semibold text-[var(--text-heading)]">
                  {h.antes ? 'Editado' : 'Criado'} por {h.por || 'administração'} · {fmtDateTime(h.em)}
                </p>
                {h.antes && (
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Mensal {fmtBRL(h.antes.price_monthly)} → {fmtBRL(h.depois?.price_monthly)} · Anual {fmtBRL(h.antes.price_yearly)} → {fmtBRL(h.depois?.price_yearly)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Assinaturas                                                         */
/* ------------------------------------------------------------------ */
const SUB_STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  ativa: { label: 'Ativa', tone: 'success' },
  pendente: { label: 'Aguardando pagamento', tone: 'warning' },
  vencida: { label: 'Vencida', tone: 'danger' },
  suspensa: { label: 'Suspensa', tone: 'danger' },
  cancelada: { label: 'Cancelada', tone: 'neutral' },
};

export function AdminSubscriptionsSection() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('todas');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<any | null>(null);
  const [act, setAct] = useState<null | 'cancelar' | 'suspender' | 'reativar'>(null);
  const [benefit, setBenefit] = useState<{ ate: string; motivo: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [actError, setActError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    await platformAdmin.refreshOverdue();
    const r = await platformAdmin.subscriptions();
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Erro');
    setError(null);
    setItems(r.data?.items || []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const year = new Date().getFullYear();
  const c = useMemo(
    () => ({
      ativas: items.filter((i) => i.situacao === 'ativa').length,
      mensais: items.filter((i) => i.situacao === 'ativa' && i.cycle === 'mensal').length,
      anuais: items.filter((i) => i.situacao === 'ativa' && i.cycle === 'anual').length,
      novas: items.filter((i) => !i.is_renewal && i.started_at && new Date(i.started_at).getFullYear() === year).length,
      renovacoes: items.filter((i) => i.is_renewal && new Date(i.created_at).getFullYear() === year).length,
      canceladas: items.filter((i) => i.situacao === 'cancelada').length,
      vencidas: items.filter((i) => i.situacao === 'vencida').length,
      suspensas: items.filter((i) => i.situacao === 'suspensa').length,
    }),
    [items, year],
  );

  const shown = items.filter(
    (i) =>
      (filter === 'todas' || i.situacao === filter || (filter === 'mensal' && i.cycle === 'mensal' && i.situacao === 'ativa') || (filter === 'anual' && i.cycle === 'anual' && i.situacao === 'ativa')) &&
      (!search.trim() || [i.parceiro, i.plano, i.parceiro_email].some((v) => String(v || '').toLowerCase().includes(search.trim().toLowerCase()))),
  );

  const run = async (action: 'cancelar' | 'suspender' | 'reativar' | 'beneficio', payload: Record<string, any> = {}) => {
    if (!open) return;
    setBusy(true);
    setActError(null);
    const r = await platformAdmin.subscriptionAction(open.id, action, payload);
    setBusy(false);
    if (!r.ok) return setActError(r.error || 'Erro');
    setAct(null);
    setBenefit(null);
    setOpen(null);
    toast.show('Assinatura atualizada.');
    load();
  };

  return (
    <div className="space-y-5">
      {toast.node}
      <StatGrid
        items={[
          { label: 'Assinaturas ativas', value: c.ativas, tone: 'success', onClick: () => setFilter('ativa') },
          { label: 'Mensais', value: c.mensais, onClick: () => setFilter('mensal') },
          { label: 'Anuais', value: c.anuais, onClick: () => setFilter('anual') },
          { label: `Novas em ${year}`, value: c.novas },
          { label: `Renovações em ${year}`, value: c.renovacoes },
          { label: 'Cancelamentos', value: c.canceladas, onClick: () => setFilter('cancelada') },
          { label: 'Vencidas', value: c.vencidas, tone: c.vencidas ? 'danger' : 'neutral', onClick: () => setFilter('vencida') },
          { label: 'Suspensas', value: c.suspensas, tone: c.suspensas ? 'danger' : 'neutral', onClick: () => setFilter('suspensa') },
        ]}
      />
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Parceiro ou plano" aria-label="Buscar" className={cx(inputCls, 'pl-9')} />
          </div>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Situação" className={cx(inputCls, '!w-auto')}>
            <option value="todas">Todas</option>
            {Object.entries(SUB_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
            <option value="mensal">Ativas mensais</option>
            <option value="anual">Ativas anuais</option>
          </select>
          <button type="button" onClick={load} aria-label="Atualizar" className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
            <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
          </button>
        </div>
      </Card>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !items.length ? (
        <Skeleton className="h-56" />
      ) : !shown.length ? (
        <EmptyState icon={Tag} title="Nenhuma assinatura neste filtro" text="Quando um parceiro contratar um plano, a assinatura aparece aqui." />
      ) : (
        <Card padded={false} className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-[13px]">
              <thead className="bg-[var(--bg-card-alt)] text-[12px] text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Parceiro</th>
                  <th className="px-4 py-3 font-semibold">Plano</th>
                  <th className="px-4 py-3 font-semibold">Ciclo</th>
                  <th className="px-4 py-3 text-right font-semibold">Valor</th>
                  <th className="px-4 py-3 font-semibold">Válida até</th>
                  <th className="px-4 py-3 font-semibold">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {shown.map((s) => (
                  <tr key={s.id} className="cursor-pointer hover:bg-[var(--bg-card-alt)]" onClick={() => setOpen(s)}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[var(--text-heading)]">{s.parceiro}</p>
                      <p className="text-[12px] text-[var(--text-muted)]">{PARTNER_KIND_LABEL[s.parceiro_tipo] || ''}</p>
                    </td>
                    <td className="px-4 py-3">{s.plano}</td>
                    <td className="px-4 py-3 capitalize">{s.cycle}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{fmtBRL(s.price)}</td>
                    <td className="px-4 py-3 tabular-nums">{fmtDate(s.current_period_end)}</td>
                    <td className="px-4 py-3">
                      <Badge tone={SUB_STATUS[s.situacao]?.tone || 'neutral'}>{SUB_STATUS[s.situacao]?.label || s.situacao}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={!!open && !act && !benefit}
        onClose={() => setOpen(null)}
        size="lg"
        title={open?.parceiro || ''}
        subtitle={open ? `${open.plano} · ${open.cycle}` : ''}
        footer={
          open && (
            <div className="flex w-full flex-wrap justify-end gap-2">
              <Button variant="secondary" icon={Gift} onClick={() => setBenefit({ ate: '', motivo: '' })}>
                Conceder benefício
              </Button>
              {open.situacao === 'ativa' && (
                <Button variant="secondary" icon={PauseCircle} onClick={() => setAct('suspender')}>
                  Suspender benefícios
                </Button>
              )}
              {['suspensa', 'vencida'].includes(open.situacao) && (
                <Button variant="secondary" icon={PlayCircle} onClick={() => setAct('reativar')}>
                  Reativar
                </Button>
              )}
              {open.situacao !== 'cancelada' && (
                <Button variant="danger" icon={XCircle} onClick={() => setAct('cancelar')}>
                  Cancelar
                </Button>
              )}
            </div>
          )
        }
      >
        {open && (
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <dl>
                <KV label="Parceiro">{open.parceiro}</KV>
                <KV label="E-mail">{open.parceiro_email}</KV>
                <KV label="Plano">{open.plano}</KV>
                <KV label="Valor">{`${fmtBRL(open.price)} / ${open.cycle === 'anual' ? 'ano' : 'mês'}`}</KV>
                <KV label="Situação">{SUB_STATUS[open.situacao]?.label}</KV>
                <KV label="Início">{fmtDate(open.started_at)}</KV>
                <KV label="Válida até">{fmtDate(open.current_period_end)}</KV>
                {open.discount_note && <KV label="Desconto / benefício">{open.discount_note}</KV>}
                {open.benefit_until && <KV label="Benefício até">{fmtDate(open.benefit_until)}</KV>}
                {open.cancel_reason && <KV label="Motivo do cancelamento">{open.cancel_reason}</KV>}
                <KV label="Cliente no Asaas">{open.asaas_customer_id || '—'}</KV>
              </dl>
            </Card>
            <Card>
              <h3 className="mb-2 text-[13px] font-bold text-[var(--text-heading)]">Cobranças</h3>
              {(open.cobrancas || []).length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)]">Nenhuma cobrança.</p>
              ) : (
                <ul className="space-y-2 text-[13px]">
                  {open.cobrancas.map((i: any) => (
                    <li key={i.id} className="rounded-xl bg-[var(--bg-card-alt)] p-3">
                      <div className="flex justify-between gap-2">
                        <strong className="tabular-nums text-[var(--text-heading)]">{fmtBRL(i.valor)}</strong>
                        <Badge tone={i.situacao === 'pago' ? 'success' : i.situacao === 'pendente' ? 'warning' : 'danger'}>{i.situacao}</Badge>
                      </div>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Vence {fmtDate(i.vencimento)}
                        {i.pago_em ? ` · pago ${fmtDate(i.pago_em)}` : ''} · {i.forma === 'CREDIT_CARD' ? 'Cartão' : i.forma === 'PIX' ? 'Pix' : i.forma || '—'}
                        {i.asaas ? ` · Asaas ${i.asaas}` : ''}
                      </p>
                      {i.link && (
                        <a href={i.link} target="_blank" rel="noopener noreferrer" className="text-[12px] text-[var(--accent)] underline">
                          Abrir cobrança
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </Modal>

      <ReasonModal
        open={!!act}
        title={act === 'cancelar' ? 'Cancelar assinatura' : act === 'suspender' ? 'Suspender benefícios' : 'Reativar assinatura'}
        text={act === 'reativar' ? 'Use depois da regularização do pagamento.' : undefined}
        confirmLabel={act === 'cancelar' ? 'Cancelar assinatura' : act === 'suspender' ? 'Suspender' : 'Reativar'}
        danger={act !== 'reativar'}
        requireReason={act === 'cancelar'}
        busy={busy}
        error={actError}
        onClose={() => setAct(null)}
        onConfirm={(reason) => act && run(act, { motivo: reason })}
      />

      <Modal
        open={!!benefit}
        onClose={() => !busy && setBenefit(null)}
        size="sm"
        title="Conceder benefício promocional"
        footer={
          <>
            <Button variant="secondary" onClick={() => setBenefit(null)}>
              Cancelar
            </Button>
            <Button icon={Gift} loading={busy} disabled={!benefit?.ate} onClick={() => benefit && run('beneficio', benefit)}>
              Conceder
            </Button>
          </>
        }
      >
        {benefit && (
          <div className="space-y-3">
            <Field label="Benefícios liberados até" required>
              {(id) => <input id={id} type="date" value={benefit.ate} onChange={(e) => setBenefit({ ...benefit, ate: e.target.value })} className={inputCls} />}
            </Field>
            <Field label="Motivo">
              {(id) => <input id={id} value={benefit.motivo} onChange={(e) => setBenefit({ ...benefit, motivo: e.target.value })} placeholder="Ex.: parceiro fundador" className={inputCls} />}
            </Field>
            {actError && <Alert tone="danger">{actError}</Alert>}
          </div>
        )}
      </Modal>
    </div>
  );
}