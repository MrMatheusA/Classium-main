import { supabase } from '../lib/supabase';

/** Painel Administrativo do Classium: todas as chamadas passam por funções seguras do banco. */

export type PartnerKind = 'autonomo' | 'empresa' | 'apoio';
export type PartnerAction = 'aprovar' | 'reprovar' | 'revisao' | 'suspender' | 'bloquear' | 'reativar' | 'publicar' | 'despublicar';
export type SchoolStatus = 'aguardando' | 'ativa' | 'suspensa' | 'bloqueada' | 'inativa' | 'arquivada';

export interface Res<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

async function call<T = any>(fn: string, args: Record<string, any> = {}): Promise<Res<T>> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    const m = (error.message || '').toLowerCase();
    if (m.includes('could not find the function')) return { ok: false, error: 'O banco ainda não tem o Painel Administrativo. Rode a parte 33 no SQL Editor.' };
    return { ok: false, error: 'Não foi possível concluir. Tente de novo.' };
  }
  if (data && typeof data === 'object' && (data as any).success === false) return { ok: false, error: (data as any).error || 'Não foi possível concluir.' };
  return { ok: true, data: data as T };
}

export const platformAdmin = {
  isAdmin: async () => {
    const { data } = await supabase.rpc('classium_is_platform_admin');
    return data === true;
  },
  refreshOverdue: () => supabase.rpc('classium_admin_refresh_overdue'),
  overview: () => call('classium_admin_overview'),
  schools: () => call<{ items: any[] }>('classium_admin_schools'),
  schoolDetail: (org: string) => call('classium_admin_school_detail', { p_org: org }),
  setSchoolStatus: (org: string, status: SchoolStatus, reason?: string) =>
    call('classium_admin_set_school_status', { p_org: org, p_status: status, p_reason: reason || null }),
  updateSchool: (org: string, p: Record<string, any>) => call('classium_admin_update_school', { p_org: org, p }),
  notifySchool: (org: string, title: string, body: string) => call('classium_admin_notify_school', { p_org: org, p_title: title, p_body: body }),
  partners: (kind?: PartnerKind | null) => call<{ items: any[] }>('classium_admin_partners', { p_kind: kind || null }),
  partnerAction: (id: string, action: PartnerAction, reason?: string) =>
    call('classium_admin_partner_action', { p_partner: id, p_action: action, p_reason: reason || null }),
  updatePartner: (id: string, p: Record<string, any>) => call('classium_admin_update_partner', { p_partner: id, p }),
  plans: () => call<{ items: any[] }>('classium_admin_plans'),
  savePlan: (p: Record<string, any>) => call('classium_admin_save_plan', { p }),
  planStatus: (id: string, status: 'ativo' | 'inativo' | 'arquivado') => call('classium_admin_plan_status', { p_plan: id, p_status: status }),
  subscriptions: () => call<{ items: any[] }>('classium_admin_subscriptions'),
  subscriptionAction: (id: string, action: 'cancelar' | 'suspender' | 'reativar' | 'beneficio', payload: Record<string, any> = {}) =>
    call('classium_admin_subscription_action', { p_sub: id, p_action: action, p_payload: payload }),
  finance: (year?: number) => call('classium_admin_finance', { p_year: year || null }),
  reports: () => call('classium_admin_reports'),
  support: (ticket?: string, reply?: string, status?: string) =>
    call<{ items: any[] }>('classium_admin_support', { p_ticket: ticket || null, p_reply: reply || null, p_status: status || null }),
  security: () => call('classium_admin_security'),
  member: (email: string, action: 'convidar' | 'revogar', role = 'admin') => call('classium_admin_member', { p_email: email, p_action: action, p_role: role }),
  settings: (p?: Record<string, any>) => call('classium_admin_settings', { p: p || null }),

  /** cobrança gerada pela administração (servidor do Classium + Asaas) */
  async chargePartner(partnerId: string, planId: string, cycle: 'mensal' | 'anual', billingType: 'PIX' | 'CREDIT_CARD'): Promise<Res<any>> {
    const { data: s } = await supabase.auth.getSession();
    const token = s.session?.access_token;
    if (!token) return { ok: false, error: 'Entre de novo no sistema.' };
    try {
      const r = await fetch(`/api/admin/partners/${encodeURIComponent(partnerId)}/charge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ plan_id: planId, cycle, billing_type: billingType }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) return { ok: false, error: j?.error || 'Não foi possível gerar a cobrança.' };
      return { ok: true, data: j };
    } catch {
      return { ok: false, error: 'O servidor não respondeu. Tente de novo.' };
    }
  },
};

export const fmtBRL = (n?: number | null) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtDate = (d?: string | null) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('pt-BR') : '—');
export const fmtDateTime = (d?: string | null) =>
  d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export const PARTNER_KIND_LABEL: Record<string, string> = {
  autonomo: 'Profissional autônomo',
  empresa: 'Empresa / instituição',
  apoio: 'Apoio e infraestrutura',
};

export const PARTNER_STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'accent' }> = {
  ativo: { label: 'Ativo', tone: 'success' },
  aprovado_oculto: { label: 'Aprovado (perfil oculto)', tone: 'accent' },
  aguardando: { label: 'Aguardando aprovação', tone: 'warning' },
  revisao: { label: 'Revisão de documentos', tone: 'warning' },
  reprovado: { label: 'Reprovado', tone: 'danger' },
  suspenso: { label: 'Suspenso', tone: 'danger' },
  bloqueado: { label: 'Bloqueado', tone: 'danger' },
  inativo: { label: 'Inativo', tone: 'neutral' },
};

export const SCHOOL_STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'accent' }> = {
  ativa: { label: 'Ativa', tone: 'success' },
  aguardando: { label: 'Aguardando aprovação', tone: 'warning' },
  suspensa: { label: 'Suspensa', tone: 'danger' },
  bloqueada: { label: 'Bloqueada', tone: 'danger' },
  inativa: { label: 'Inativa', tone: 'neutral' },
  arquivada: { label: 'Arquivada', tone: 'neutral' },
};

/** categorias dos parceiros (cadastro público, vitrines e painel) */
export const PARTNER_CATEGORIES: Record<PartnerKind, string[]> = {
  autonomo: [
    'Psicologia', 'Psicopedagogia', 'Fonoaudiologia', 'Terapia ocupacional', 'Neuropsicologia', 'Nutrição',
    'Reforço escolar', 'Aulas particulares', 'Música e artes', 'Esportes', 'Idiomas', 'Outra especialidade',
  ],
  empresa: [
    'Editoras', 'Cursos e capacitações', 'Tecnologia educacional', 'Saúde e bem-estar', 'Instituições de ensino',
    'Projetos sociais', 'Fornecedores educacionais',
  ],
  apoio: [
    'Reformas e Manutenção', 'Tecnologia e Conectividade', 'Logística e Transporte', 'Materiais Pedagógicos',
    'Mobiliário e Equipamentos', 'Limpeza e Conservação', 'Segurança e Acessibilidade', 'Alimentação e Cozinha Escolar',
    'Eventos e Projetos Educacionais', 'Outras Soluções para Escolas',
  ],
};