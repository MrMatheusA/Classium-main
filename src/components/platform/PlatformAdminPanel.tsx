import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  Building2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  HardHat,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  Menu,
  Receipt,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Tag,
  UserRound,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { platformAdmin, fmtBRL, fmtDate, PARTNER_KIND_LABEL, PARTNER_STATUS, SCHOOL_STATUS } from '../../services/platformAdmin.service';
import { Alert, Badge, Button, Card, EmptyState, Skeleton, cx } from '../ui/kit';
import { StatGrid } from './AdminUi';
import { AdminSchoolsSection } from './AdminSchoolsSection';
import { AdminPartnersSection } from './AdminPartnersSection';
import { AdminPlansSection, AdminSubscriptionsSection } from './AdminPlansSection';
import { AdminFinanceSection, AdminReportsSection } from './AdminFinanceSection';
import { AdminSecuritySection, AdminSettingsSection, AdminSupportSection } from './AdminSecuritySection';

type SectionId =
  | 'geral'
  | 'escolas'
  | 'parceiros-autonomos'
  | 'parceiros-empresas'
  | 'parceiros-apoio'
  | 'planos'
  | 'assinaturas'
  | 'financeiro'
  | 'aprovacoes'
  | 'relatorios'
  | 'suporte'
  | 'seguranca'
  | 'configuracoes';

interface NavItem {
  id: SectionId;
  label: string;
  icon: LucideIcon;
  children?: { id: SectionId; label: string; icon: LucideIcon }[];
}

const NAV: NavItem[] = [
  { id: 'geral', label: 'Painel Geral', icon: LayoutDashboard },
  { id: 'escolas', label: 'Escolas', icon: Building2 },
  {
    id: 'parceiros-autonomos',
    label: 'Parceiros',
    icon: Users,
    children: [
      { id: 'parceiros-autonomos', label: 'Profissionais autônomos', icon: UserRound },
      { id: 'parceiros-empresas', label: 'Empresas e instituições', icon: Briefcase },
      { id: 'parceiros-apoio', label: 'Apoio e infraestrutura', icon: HardHat },
    ],
  },
  { id: 'planos', label: 'Planos', icon: Tag },
  { id: 'assinaturas', label: 'Assinaturas', icon: CreditCard },
  { id: 'financeiro', label: 'Financeiro', icon: Wallet },
  { id: 'aprovacoes', label: 'Aprovações', icon: CheckSquare },
  { id: 'relatorios', label: 'Relatórios', icon: BarChart3 },
  { id: 'suporte', label: 'Suporte', icon: LifeBuoy },
  { id: 'seguranca', label: 'Segurança e Auditoria', icon: ShieldCheck },
  { id: 'configuracoes', label: 'Configurações', icon: Settings2 },
];

const TITLES: Record<SectionId, string> = {
  geral: 'Painel Geral',
  escolas: 'Escolas',
  'parceiros-autonomos': 'Profissionais autônomos',
  'parceiros-empresas': 'Empresas e instituições',
  'parceiros-apoio': 'Apoio e infraestrutura',
  planos: 'Planos',
  assinaturas: 'Assinaturas',
  financeiro: 'Financeiro',
  aprovacoes: 'Aprovações',
  relatorios: 'Relatórios',
  suporte: 'Suporte',
  seguranca: 'Segurança e Auditoria',
  configuracoes: 'Configurações',
};

const COLLAPSE_KEY = 'classium.admin.nav.collapsed';

/**
 * Painel Administrativo do Classium: central de comando da plataforma.
 * Só administradores da plataforma (cadastro em platform_members) entram.
 */
export function PlatformAdminPanel() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [section, setSection] = useState<SectionId>('geral');
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    platformAdmin.isAdmin().then(setAllowed);
  }, []);

  const toggleCollapse = () => {
    setCollapsed((v) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, v ? '0' : '1');
      } catch {
        /* sem armazenamento: só nesta sessão */
      }
      return !v;
    });
  };

  const go = (id: SectionId) => {
    setSection(id);
    setMobileOpen(false);
  };

  if (allowed === null) return <div className="p-6"><Skeleton className="h-64" /></div>;
  if (!allowed) {
    return (
      <div className="p-6">
        <EmptyState icon={Lock} title="Acesso restrito" text="Este painel é só para a administração do Classium." />
      </div>
    );
  }

  const nav = (
    <nav aria-label="Painel administrativo" className="space-y-0.5">
      {NAV.map((item) => {
        const Icon = item.icon;
        const active = item.children ? item.children.some((c) => c.id === section) : section === item.id;
        return (
          <div key={item.label}>
            <button
              type="button"
              onClick={() => go(item.id)}
              title={collapsed ? item.label : undefined}
              aria-current={active && !item.children ? 'page' : undefined}
              className={cx(
                'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] font-medium transition-colors',
                active ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--text-body)] hover:bg-[var(--bg-card-alt)] hover:text-[var(--text-heading)]',
                collapsed && 'justify-center px-0',
              )}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
            {item.children && !collapsed && (
              <div className="ml-5 mt-0.5 space-y-0.5 border-l border-[var(--border)] pl-2">
                {item.children.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => go(c.id)}
                    aria-current={section === c.id ? 'page' : undefined}
                    className={cx(
                      'block w-full rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors',
                      section === c.id ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--text-heading)]',
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-full">
      {/* menu lateral (recolhível) */}
      <aside
        className={cx(
          'sticky top-0 hidden h-[calc(100vh-0px)] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-card)] p-3 transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[68px]' : 'w-64',
        )}
      >
        <div className={cx('mb-4 flex items-center gap-2 px-2 pt-1', collapsed && 'justify-center px-0')}>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate font-serif text-[17px] font-semibold text-[var(--text-heading)]">Administração</p>
              <p className="text-[11px] text-[var(--text-muted)]">Classium · plataforma</p>
            </div>
          )}
          <button
            type="button"
            onClick={toggleCollapse}
            aria-label={collapsed ? 'Abrir menu' : 'Recolher menu'}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-card-alt)]"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{nav}</div>
      </aside>

      {/* menu no celular */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <button type="button" aria-label="Fechar menu" className="absolute inset-0 bg-black/30" onClick={() => setMobileOpen(false)} />
          <div className="relative h-full w-72 overflow-y-auto bg-[var(--bg-card)] p-4 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <p className="font-serif text-[17px] font-semibold text-[var(--text-heading)]">Administração</p>
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Fechar" className="rounded-lg p-1.5 text-[var(--text-muted)]">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
          </div>
        </div>
      )}

      <main className="min-w-0 flex-1 space-y-5 p-4 sm:p-6">
        <header className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menu"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text-body)] lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <h1 className="font-serif text-[26px] font-semibold leading-tight text-[var(--text-heading)]">{TITLES[section]}</h1>
            <p className="text-[13px] text-[var(--text-muted)]">Painel Administrativo do Classium</p>
          </div>
        </header>

        {section === 'geral' && <OverviewSection onGo={go} />}
        {section === 'escolas' && <AdminSchoolsSection />}
        {section === 'parceiros-autonomos' && <AdminPartnersSection key="autonomo" kind="autonomo" />}
        {section === 'parceiros-empresas' && <AdminPartnersSection key="empresa" kind="empresa" />}
        {section === 'parceiros-apoio' && <AdminPartnersSection key="apoio" kind="apoio" />}
        {section === 'planos' && <AdminPlansSection />}
        {section === 'assinaturas' && <AdminSubscriptionsSection />}
        {section === 'financeiro' && <AdminFinanceSection />}
        {section === 'aprovacoes' && <ApprovalsSection />}
        {section === 'relatorios' && <AdminReportsSection />}
        {section === 'suporte' && <AdminSupportSection />}
        {section === 'seguranca' && <AdminSecuritySection />}
        {section === 'configuracoes' && <AdminSettingsSection />}
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Painel Geral                                                        */
/* ------------------------------------------------------------------ */
function OverviewSection({ onGo }: { onGo: (id: SectionId) => void }) {
  const [d, setD] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    await platformAdmin.refreshOverdue();
    const r = await platformAdmin.overview();
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Erro');
    setError(null);
    setD(r.data);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (loading && !d) return <Skeleton className="h-64" />;
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!d) return null;

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" icon={RefreshCw} onClick={load}>
          Atualizar
        </Button>
      </div>
      <StatGrid
        items={[
          { label: 'Escolas ativas', value: d.escolas_ativas, icon: Building2, onClick: () => onGo('escolas') },
          { label: 'Profissionais autônomos ativos', value: d.autonomos_ativos, icon: UserRound, onClick: () => onGo('parceiros-autonomos') },
          { label: 'Empresas e instituições ativas', value: d.empresas_ativas, icon: Briefcase, onClick: () => onGo('parceiros-empresas') },
          { label: 'Apoio e infraestrutura ativos', value: d.apoio_ativos, icon: HardHat, onClick: () => onGo('parceiros-apoio') },
          { label: 'Cadastros aguardando aprovação', value: Number(d.escolas_aguardando) + Number(d.parceiros_aguardando), tone: Number(d.escolas_aguardando) + Number(d.parceiros_aguardando) ? 'warning' : 'neutral', icon: CheckSquare, onClick: () => onGo('aprovacoes') },
          { label: 'Contas suspensas ou bloqueadas', value: Number(d.escolas_suspensas_bloqueadas) + Number(d.parceiros_suspensos_bloqueados), tone: Number(d.escolas_suspensas_bloqueadas) + Number(d.parceiros_suspensos_bloqueados) ? 'danger' : 'neutral', icon: Lock },
          { label: 'Assinaturas ativas', value: d.assinaturas_ativas, icon: CreditCard, onClick: () => onGo('assinaturas') },
          { label: 'Receita recebida no mês (líquida)', value: fmtBRL(d.receita_recebida_mes), tone: 'success', icon: Wallet, onClick: () => onGo('financeiro') },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Cadastros recentes</h3>
          {(d.recentes || []).length === 0 ? (
            <p className="text-[13px] text-[var(--text-muted)]">Nenhum cadastro ainda.</p>
          ) : (
            <ul className="space-y-2">
              {d.recentes.slice(0, 8).map((r: any) => {
                const st = r.tipo === 'escola' ? SCHOOL_STATUS[r.situacao] : PARTNER_STATUS[r.situacao];
                return (
                  <li key={`${r.tipo}-${r.id}`} className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-[var(--text-heading)]">{r.nome}</span>
                      <span className="text-[12px] text-[var(--text-muted)]">{r.tipo === 'escola' ? 'Escola' : PARTNER_KIND_LABEL[r.tipo]} · {fmtDate(r.created_at)}</span>
                    </span>
                    {st && <Badge tone={st.tone}>{st.label}</Badge>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card>
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Pendências</h3>
          <ul className="space-y-2 text-[13px]">
            <li className="flex justify-between">
              <button type="button" className="text-left text-[var(--text-body)] hover:text-[var(--accent)]" onClick={() => onGo('aprovacoes')}>
                Escolas aguardando aprovação
              </button>
              <strong className="tabular-nums">{d.escolas_aguardando}</strong>
            </li>
            <li className="flex justify-between">
              <button type="button" className="text-left text-[var(--text-body)] hover:text-[var(--accent)]" onClick={() => onGo('aprovacoes')}>
                Parceiros aguardando análise
              </button>
              <strong className="tabular-nums">{d.parceiros_aguardando}</strong>
            </li>
            <li className="flex justify-between">
              <button type="button" className="text-left text-[var(--text-body)] hover:text-[var(--accent)]" onClick={() => onGo('financeiro')}>
                Pagamentos pendentes
              </button>
              <strong className="tabular-nums">{d.pagamentos_pendentes}</strong>
            </li>
            <li className="flex justify-between">
              <button type="button" className="text-left text-[var(--text-body)] hover:text-[var(--accent)]" onClick={() => onGo('financeiro')}>
                Pagamentos atrasados
              </button>
              <strong className={cx('tabular-nums', d.pagamentos_atrasados > 0 && 'text-[#B42318]')}>{d.pagamentos_atrasados}</strong>
            </li>
          </ul>
        </Card>
        <Card>
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Assinaturas próximas do vencimento</h3>
          {(d.vencendo || []).length === 0 ? (
            <p className="text-[13px] text-[var(--text-muted)]">Nenhuma nos próximos 10 dias.</p>
          ) : (
            <ul className="space-y-2 text-[13px]">
              {d.vencendo.map((v: any) => (
                <li key={v.id} className="flex justify-between gap-2">
                  <span className="truncate">
                    {v.parceiro} · {v.plano}
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--text-muted)]">{fmtDate(v.ate)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <p className="flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
        <Receipt className="h-3.5 w-3.5" /> Receita total recebida (líquida): {fmtBRL(d.receita_recebida_total)}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Aprovações: escolas e parceiros aguardando                          */
/* ------------------------------------------------------------------ */
function ApprovalsSection() {
  const [tab, setTab] = useState<'parceiros' | 'escolas'>('parceiros');
  return (
    <div className="space-y-5">
      <div role="tablist" className="inline-flex gap-1 rounded-2xl bg-[var(--bg-card-alt)] p-1">
        {[
          { id: 'parceiros' as const, label: 'Parceiros' },
          { id: 'escolas' as const, label: 'Escolas' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cx(
              'rounded-xl px-4 py-2 text-[13px] font-semibold transition-colors',
              tab === t.id ? 'bg-[var(--bg-card)] text-[var(--text-heading)] shadow-sm' : 'text-[var(--text-muted)]',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'parceiros' ? <AdminPartnersSection approvals /> : <PendingSchools />}
    </div>
  );
}

function PendingSchools() {
  // abre direto nas escolas que aguardam aprovação
  return <AdminSchoolsSection initialStatus="aguardando" />;
}

export default PlatformAdminPanel;