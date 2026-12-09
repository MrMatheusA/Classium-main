import { useCallback, useEffect, useMemo, useState } from 'react';
import { Globe, Mail, MapPin, MessageCircle, Phone, Search, Send, Sparkles, Star, type LucideIcon } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { PARTNER_CATEGORIES, type PartnerKind } from '../../services/platformAdmin.service';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';

/** Vitrine de parceiros aprovados (usada no "Encontrar Especialista" e no "Apoio e Infraestrutura") */
export function PartnerShowcase({
  kind,
  portal,
  emptyText,
  requestLabel = 'Pedir contato',
  requestPlaceholder,
  categoryInfo,
  icon,
}: {
  kind: PartnerKind;
  portal: 'familia' | 'docente' | 'gestor';
  emptyText: string;
  requestLabel?: string;
  requestPlaceholder?: string;
  categoryInfo?: Record<string, string>;
  icon: LucideIcon;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cat, setCat] = useState('todas');
  const [search, setSearch] = useState('');
  const [req, setReq] = useState<any | null>(null);
  const [msg, setMsg] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [reqResult, setReqResult] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.rpc('classium_partner_showcase', { p_kind: kind, p_portal: portal });
    setLoading(false);
    if (err || !data?.success) return setError(data?.error || 'Não foi possível carregar agora.');
    setError(null);
    setItems(data.items || []);
  }, [kind, portal]);
  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    items.forEach((i) => (c[i.categoria] = (c[i.categoria] || 0) + 1));
    return c;
  }, [items]);

  const shown = items.filter(
    (i) =>
      (cat === 'todas' || i.categoria === cat) &&
      (!search.trim() || [i.nome, i.categoria, i.descricao, i.cidade, ...(i.servicos || [])].some((v) => String(v || '').toLowerCase().includes(search.trim().toLowerCase()))),
  );

  const sendReq = async () => {
    if (!req) return;
    setBusy(true);
    const { data, error: err } = await supabase.rpc('classium_partner_request', { p_partner: req.id, p_message: msg, p_contact: contact || null });
    setBusy(false);
    if (err || !data?.success) return setReqResult({ tone: 'danger', text: data?.error || 'Não foi possível enviar.' });
    setReqResult({ tone: 'success', text: 'Pedido enviado. O parceiro vai entrar em contato.' });
    setMsg('');
  };

  const Icon = icon;
  const categories = PARTNER_CATEGORIES[kind];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setCat('todas')}
          className={cx('rounded-full border px-3.5 py-1.5 text-[13px] font-semibold', cat === 'todas' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-body)]')}
        >
          Todas ({items.length})
        </button>
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCat(c)}
            title={categoryInfo?.[c]}
            className={cx('rounded-full border px-3.5 py-1.5 text-[13px] font-semibold', cat === c ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-body)]')}
          >
            {c}
            {counts[c] ? ` (${counts[c]})` : ''}
          </button>
        ))}
      </div>
      {cat !== 'todas' && categoryInfo?.[cat] && <p className="text-[13px] text-[var(--text-muted)]">{categoryInfo[cat]}</p>}

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome, serviço ou cidade" aria-label="Buscar" className={cx(inputCls, 'pl-9')} />
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {loading ? (
        <Skeleton className="h-48" />
      ) : !shown.length ? (
        <EmptyState icon={Icon} title="Nenhum parceiro aqui ainda" text={emptyText} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => (
            <Card key={p.id} className="flex flex-col gap-3">
              <div className="flex items-start gap-3">
                {p.foto ? (
                  <img src={p.foto} alt="" className="h-12 w-12 shrink-0 rounded-2xl object-cover" />
                ) : (
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[16px] font-semibold text-[var(--accent)]">
                    {(p.nome || '?').slice(0, 2).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[15px] font-semibold text-[var(--text-heading)]">
                    <span className="truncate">{p.nome}</span>
                    {p.destaque && <Star className="h-4 w-4 shrink-0 fill-[#F79009] text-[#F79009]" aria-label="Parceiro em destaque" />}
                  </p>
                  <Badge>{p.categoria}</Badge>
                </div>
              </div>
              {p.descricao && <p className="line-clamp-3 text-[13px] text-[var(--text-body)]">{p.descricao}</p>}
              {(p.servicos || []).length > 0 && (
                <ul className="flex flex-wrap gap-1">
                  {p.servicos.slice(0, 5).map((s: any, i: number) => (
                    <li key={i} className="rounded-full bg-[var(--bg-card-alt)] px-2 py-0.5 text-[11px] text-[var(--text-body)]">
                      {typeof s === 'string' ? s : s?.name || ''}
                    </li>
                  ))}
                </ul>
              )}
              <div className="space-y-1 text-[12px] text-[var(--text-muted)]">
                {(p.cidade || p.area_atendimento) && (
                  <p className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" /> {[p.cidade && `${p.cidade}${p.uf ? `/${p.uf}` : ''}`, p.area_atendimento].filter(Boolean).join(' · ')}
                  </p>
                )}
                {p.registro_profissional && <p>Registro: {p.registro_profissional}</p>}
              </div>
              <div className="mt-auto flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
                <Button size="sm" icon={Send} onClick={() => { setReq(p); setReqResult(null); }}>
                  {requestLabel}
                </Button>
                {p.telefone && (
                  <a
                    href={`https://wa.me/${String(p.telefone).replace(/\D/g, '').replace(/^(?!55)/, '55')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border)] px-3 text-[13px] font-semibold text-[var(--text-heading)] hover:border-[#128C4A]"
                  >
                    <MessageCircle className="h-4 w-4 text-[#128C4A]" /> WhatsApp
                  </a>
                )}
                {p.email && (
                  <a href={`mailto:${p.email}`} aria-label="E-mail" className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
                    <Mail className="h-4 w-4" />
                  </a>
                )}
                {p.site && (
                  <a href={/^https?:/.test(p.site) ? p.site : `https://${p.site}`} target="_blank" rel="noopener noreferrer" aria-label="Site" className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
                    <Globe className="h-4 w-4" />
                  </a>
                )}
                {p.telefone && (
                  <a href={`tel:${p.telefone}`} aria-label="Ligar" className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
                    <Phone className="h-4 w-4" />
                  </a>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={!!req}
        onClose={() => !busy && setReq(null)}
        size="md"
        title={`${requestLabel} · ${req?.nome || ''}`}
        subtitle={req?.categoria}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReq(null)}>
              Fechar
            </Button>
            {reqResult?.tone !== 'success' && (
              <Button icon={Send} loading={busy} disabled={!msg.trim()} onClick={sendReq}>
                Enviar
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-3">
          <Field label="O que você precisa" required>
            {(id) => <textarea id={id} rows={4} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={requestPlaceholder} className={cx(inputCls, 'resize-y')} />}
          </Field>
          <Field label="Telefone ou e-mail para retorno">
            {(id) => <input id={id} value={contact} onChange={(e) => setContact(e.target.value)} className={inputCls} />}
          </Field>
          {reqResult && <Alert tone={reqResult.tone}>{reqResult.text}</Alert>}
          <p className="flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
            <Sparkles className="h-3.5 w-3.5" /> O Classium só faz a ponte: a contratação é direto com o parceiro.
          </p>
        </div>
      </Modal>
    </div>
  );
}

export default PartnerShowcase;