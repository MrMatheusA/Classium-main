import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { usePlatform } from '../context/PlatformContext';
import { useAuth } from '../hooks/useAuth';
import { ChevronRight, CornerDownLeft, LayoutGrid, Search, ShieldAlert, X } from 'lucide-react';

import { AdminDashboardHome } from './admin/AdminDashboardHome';
import { AdminPedagogico } from './admin/AdminPedagogico';
import { AdminFinanceiro } from './admin/AdminFinanceiro';
import { AdminOutros } from './admin/AdminOutros';
import { CommunicationEditor } from './admin/CommunicationEditor';
import { AdminEstudantes } from './admin/AdminEstudantes';
import { AdminRadarRotina } from './admin/AdminRadarRotina';
import { AdminSecretaria } from './admin/AdminSecretaria';
import { AdminRelatorios } from './admin/AdminRelatorios';
import { AdminHorarioAula } from './admin/AdminHorarioAula';
import { EducaIntelligenceCenter } from './admin/EducaIntelligenceCenter';
import { SuperIaCenter } from './admin/SuperIaCenter';
import { ClassiumIntegrationHub } from './admin/EducaPlusIntegrationHub';
import { AdminTransporte } from './admin/AdminTransporte';
import { AdminGestaoParceiros } from './admin/AdminGestaoParceiros';
import { ApoioInfraestrutura } from './gestor/ApoioInfraestrutura';
import { SuporteClassium } from './gestor/SuporteClassium';
import { AdminFuncionarios } from './admin/AdminFuncionarios';
import AdminSmartHorarios from './admin/AdminSmartHorarios';
import { ErrorBoundary } from './common/ErrorBoundary';
import { Button, Card, EmptyState, Page, EASE } from './ui/kit';

/** Módulos do painel: nome, grupo e uma linha do que fazem */
const MODULES: Record<string, { label: string; group: string; description: string }> = {
  dashboard: { label: 'Visão geral', group: 'Gestão', description: 'Matrículas, frequência, financeiro e indicadores da escola.' },
  instituicao: { label: 'Dados da escola', group: 'Gestão', description: 'Razão social, CNPJ, endereço e equipe gestora.' },
  pessoas: { label: 'Alunos', group: 'Secretaria', description: 'Cadastro, documentos, matrículas e prontuário dos alunos.' },
  'secretaria-tab': { label: 'Secretaria', group: 'Secretaria', description: 'Requerimentos, transferências e processos.' },
  documentos: { label: 'Documentos', group: 'Secretaria', description: 'Históricos, declarações e certidões emitidas.' },
  pedagogico: { label: 'Pedagógico', group: 'Pedagógico', description: 'Planos de aula, BNCC e acompanhamento das turmas.' },
  'horario-aula': { label: 'Grade de horários', group: 'Pedagógico', description: 'Professores por turma, sala e disciplina.' },
  'smart-horarios': { label: 'Horários automáticos', group: 'Pedagógico', description: 'Monta a grade respeitando as restrições dos professores.' },
  intelligence_center: { label: 'Inteligência pedagógica', group: 'Pedagógico', description: 'Alertas de rendimento e de risco de evasão.' },
  relatorios: { label: 'Relatórios', group: 'Pedagógico', description: 'Relatórios gerenciais, acadêmicos e para órgãos oficiais.' },
  'diario-disciplinar': { label: 'Diário disciplinar', group: 'Convivência', description: 'Ocorrências, advertências e acompanhamento.' },
  'radar-rotina': { label: 'Rotina escolar', group: 'Convivência', description: 'Entradas, saídas, intervalos e merenda do dia.' },
  'portaria-qrcode': { label: 'Portaria', group: 'Convivência', description: 'Entrada de visitantes e responsáveis por QR Code.' },
  'achados-perdidos': { label: 'Achados e perdidos', group: 'Convivência', description: 'Itens encontrados na escola e devoluções.' },
  comunicacao: { label: 'Comunicação', group: 'Relacionamento', description: 'Comunicados para famílias, professores e equipe.' },
  agenda: { label: 'Calendário', group: 'Relacionamento', description: 'Feriados, conselhos de classe, reuniões e eventos.' },
  financeiro: { label: 'Financeiro', group: 'Administrativo', description: 'Mensalidades, cobrança, fluxo de caixa e DRE.' },
  transporte: { label: 'Transporte', group: 'Administrativo', description: 'Rotas, veículos, motoristas e paradas.' },
  alimentacao: { label: 'Alimentação', group: 'Administrativo', description: 'Cardápios, estoque e restrições alimentares.' },
  'gestao-parceiros': { label: 'Parceiros', group: 'Administrativo', description: 'Convênios, fornecedores e contratos.' },
  comercial: { label: 'Comercial', group: 'Administrativo', description: 'Captação de alunos e campanhas de matrícula.' },
  ia: { label: 'Apoio e Infraestrutura', group: 'Rede', description: 'Empresas, soluções e serviços para a estrutura da escola.' },
  funcionarios: { label: 'Funcionários', group: 'Equipe', description: 'Professores e equipe: cadastro, acesso ao sistema e turmas.' },
  'suporte-classium': { label: 'Suporte Classium', group: 'Rede', description: 'Chamados para a equipe do Classium.' },
  super_ia_center: { label: 'Assistente IA', group: 'Equipe', description: 'Geração de materiais e apoio pedagógico com IA.' },
  integration_hub: { label: 'Integrações', group: 'Configurações', description: 'Catracas, sistemas externos e parceiros.' },
  configuracoes: { label: 'Configurações', group: 'Configurações', description: 'Privacidade (LGPD), termos e parâmetros da escola.' },
};

/** Abas antigas que saíram do painel */
const REMOVED_TABS = ['supabase_center'];

export function AdminDashboard() {
  const { activeAdminTab, setActiveAdminTab, schoolInfo, permissionMatrix, addAuditLog } = usePlatform();
  const { user, role, organizationId } = useAuth();

  // dados de demonstração só quando ninguém está logado
  const demoMode = !user;
  const [selectedUnit, setSelectedUnit] = useState<string>('sede');
  const [paletteOpen, setPaletteOpen] = useState(false);

  // quem chegar numa aba removida volta para a visão geral
  useEffect(() => {
    if (REMOVED_TABS.includes(activeAdminTab)) setActiveAdminTab('dashboard');
  }, [activeAdminTab, setActiveAdminTab]);

  /* ---------- permissões por perfil (matriz da plataforma) ---------- */
  const isTabPermitted = useCallback(
    (tab: string) => {
      if (role === 'admin') return true;
      if (!role) return false;
      const tree = permissionMatrix?.[role];
      if (!tree) return true;

      const aliases: Record<string, string[]> = {
        dashboard: ['dash'],
        instituicao: ['inst', 'institu'],
        pessoas: ['estud', 'estudante'],
        pedagogico: ['pedag', 'pedagóg'],
        comunicacao: ['comun', 'comunica'],
        agenda: ['cal', 'calend', 'agenda'],
        'horario-aula': ['horar', 'horário', 'grade'],
        transporte: ['transp', 'transport'],
        alimentacao: ['alim', 'alimenta'],
        'achados-perdidos': ['achad', 'achado'],
        'portaria-qrcode': ['port', 'portaria'],
        ia: ['carr', 'carreira'],
        funcionarios: ['func', 'funcion'],
        financeiro: ['fin', 'financ'],
        relatorios: ['relat', 'relatór'],
        'radar-rotina': ['radar'],
        configuracoes: ['config', 'configur'],
      };

      type Node = { id: string; label: string; visible: boolean; children?: Node[] };
      const find = (nodes: Node[]): boolean | null => {
        for (const node of nodes) {
          const id = node.id.toLowerCase();
          const lbl = node.label.toLowerCase();
          const hit = node.id === tab || node.id.endsWith(tab) || (aliases[tab] ?? []).some((a) => id.includes(a) || lbl.includes(a));
          if (hit) return node.visible;
          if (node.children) {
            const r = find(node.children);
            if (r !== null) return r;
          }
        }
        return null;
      };
      const found = find(tree as Node[]);
      return found ?? true;
    },
    [role, permissionMatrix],
  );

  const hasAccess = isTabPermitted(activeAdminTab);

  useEffect(() => {
    if (!hasAccess && addAuditLog) {
      addAuditLog({
        action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
        module: activeAdminTab,
        details: `Tentativa de abrir o módulo ${activeAdminTab} sem permissão (perfil ${role || 'sem perfil'}).`,
      });
    }
  }, [hasAccess, activeAdminTab, role, addAuditLog]);

  const meta = MODULES[activeAdminTab] ?? { label: 'Módulo', group: 'Gestão', description: '' };

  return (
    <Page>
      {/* Cabeçalho do módulo */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <nav aria-label="Você está em" className="flex items-center gap-1.5 text-[13px] text-[var(--text-muted)]">
            <span className="truncate">{schoolInfo?.name || 'Sua escola'}</span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            <span>{meta.group}</span>
          </nav>
          <motion.h1
            key={activeAdminTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE }}
            className="mt-1 font-serif text-[30px] font-semibold leading-tight tracking-[-0.015em] text-[var(--text-heading)] sm:text-[34px]"
          >
            {meta.label}
          </motion.h1>
          {meta.description && <p className="mt-1 text-[15px] text-[var(--text-muted)]">{meta.description}</p>}
        </div>
        <Button variant="secondary" icon={LayoutGrid} onClick={() => setPaletteOpen(true)}>
          Ir para módulo
        </Button>
      </div>

      {/* Conteúdo */}
      <ErrorBoundary>
        {!hasAccess ? (
          <Card>
            <EmptyState
              icon={ShieldAlert}
              title="Este módulo não está liberado para o seu perfil"
              text={`Peça à gestão da escola para liberar "${meta.label}" para você.`}
              action={<Button onClick={() => setActiveAdminTab('dashboard')}>Voltar para a visão geral</Button>}
            />
          </Card>
        ) : (
          <motion.div key={activeAdminTab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE }} className="space-y-6">
            {(activeAdminTab === 'dashboard' || activeAdminTab === 'instituicao') && <AdminDashboardHome demoMode={demoMode} selectedUnit={selectedUnit} />}
            {activeAdminTab === 'intelligence_center' && <EducaIntelligenceCenter />}
            {activeAdminTab === 'integration_hub' && <ClassiumIntegrationHub />}
            {activeAdminTab === 'super_ia_center' && <SuperIaCenter />}
            {activeAdminTab === 'pessoas' && <AdminEstudantes />}
            {activeAdminTab === 'funcionarios' && <AdminFuncionarios />}
            {activeAdminTab === 'pedagogico' && <AdminPedagogico organizationId={organizationId || undefined} schoolInfo={schoolInfo} />}
            {activeAdminTab === 'relatorios' && <AdminRelatorios />}
            {activeAdminTab === 'documentos' && <AdminSecretaria initialView="documentos" />}
            {activeAdminTab === 'secretaria-tab' && <AdminSecretaria initialView="secretaria" />}
            {activeAdminTab === 'diario-disciplinar' && <AdminRadarRotina initialSubTab="disciplina" />}
            {activeAdminTab === 'radar-rotina' && <AdminRadarRotina />}
            {activeAdminTab === 'financeiro' && <AdminFinanceiro />}
            {activeAdminTab === 'horario-aula' && <AdminHorarioAula />}
            {activeAdminTab === 'smart-horarios' && <AdminSmartHorarios />}
            {activeAdminTab === 'comunicacao' && <CommunicationEditor />}
            {activeAdminTab === 'transporte' && <AdminTransporte selectedUnit={selectedUnit} />}
            {(activeAdminTab === 'gestao-parceiros' || activeAdminTab === 'comercial') && <AdminGestaoParceiros />}
            {/* antigo "Carreira e Benefícios": agora vitrine de Apoio e Infraestrutura */}
            {activeAdminTab === 'ia' && <ApoioInfraestrutura />}
            {activeAdminTab === 'suporte-classium' && <SuporteClassium />}
            {['agenda', 'alimentacao', 'configuracoes', 'achados-perdidos', 'portaria-qrcode'].includes(activeAdminTab) && (
              <AdminOutros tab={activeAdminTab} demoMode={demoMode} selectedUnit={selectedUnit} setSelectedUnit={setSelectedUnit} />
            )}
          </motion.div>
        )}
      </ErrorBoundary>

      <ModulePalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onPick={(tab) => {
          setActiveAdminTab(tab);
          setPaletteOpen(false);
        }}
        isAllowed={isTabPermitted}
        current={activeAdminTab}
      />
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Seletor de módulos (busca + teclado)                                */
/* ------------------------------------------------------------------ */

function ModulePalette({
  open,
  onClose,
  onPick,
  isAllowed,
  current,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (tab: string) => void;
  isAllowed: (tab: string) => boolean;
  current: string;
}) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    // nome do módulo vale mais que grupo, que vale mais que descrição
    const score = (m: { label: string; group: string; description: string }) => {
      if (!q) return 1;
      const label = m.label.toLowerCase();
      if (label.startsWith(q)) return 4;
      if (label.includes(q)) return 3;
      if (m.group.toLowerCase().includes(q)) return 2;
      if (m.description.toLowerCase().includes(q)) return 1;
      return 0;
    };
    return Object.entries(MODULES)
      .filter(([id]) => isAllowed(id))
      .map(([id, m]) => [id, m, score(m)] as const)
      .filter(([, , s]) => s > 0)
      .sort((a, b) => b[2] - a[2])
      .map(([id, m]) => [id, m] as const);
  }, [query, isAllowed]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => setCursor(0), [query]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === 'Enter' && results[cursor]) {
      onPick(results[cursor][0]);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[12vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <button aria-label="Fechar" onClick={onClose} className="absolute inset-0 cursor-default bg-[#0B1220]/50 backdrop-blur-sm" />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Ir para módulo"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: EASE }}
            onKeyDown={onKeyDown}
            className="relative w-full max-w-xl overflow-hidden rounded-3xl bg-[var(--bg-card)] shadow-[0_40px_100px_-30px_rgba(0,0,0,0.5)]"
          >
            <div className="flex items-center gap-3 border-b border-[var(--border)] px-5">
              <Search className="h-5 w-5 shrink-0 text-[var(--text-muted)]" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar módulo: alunos, financeiro, horários…"
                className="h-14 flex-1 bg-transparent text-[15px] text-[var(--text-heading)] outline-none placeholder:text-[var(--text-muted)]"
                role="combobox"
                aria-expanded="true"
                aria-controls="module-results"
              />
              <button onClick={onClose} aria-label="Fechar" className="rounded-full p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-card-alt)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul id="module-results" role="listbox" className="max-h-[52vh] overflow-y-auto p-2">
              {results.length === 0 ? (
                <li className="px-4 py-10 text-center text-[14px] text-[var(--text-muted)]">Nenhum módulo com esse nome.</li>
              ) : (
                results.map(([id, m], i) => {
                  const active = i === cursor;
                  return (
                    <li key={id} role="option" aria-selected={active}>
                      <button
                        type="button"
                        onMouseEnter={() => setCursor(i)}
                        onClick={() => onPick(id)}
                        className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition-colors"
                        style={active ? { background: 'var(--accent-soft)' } : undefined}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="text-[14px] font-semibold text-[var(--text-heading)]">{m.label}</span>
                            <span className="text-[12px] text-[var(--text-muted)]">{m.group}</span>
                            {id === current && <span className="text-[11px] font-semibold text-[var(--accent)]">aberto</span>}
                          </span>
                          <span className="block truncate text-[13px] text-[var(--text-muted)]">{m.description}</span>
                        </span>
                        {active && <CornerDownLeft className="h-4 w-4 shrink-0 text-[var(--accent)]" />}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
            <div className="flex items-center gap-4 border-t border-[var(--border)] px-5 py-2.5 text-[12px] text-[var(--text-muted)]">
              <span>↑ ↓ para navegar</span>
              <span>Enter para abrir</span>
              <span>Esc para fechar</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}