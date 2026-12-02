import { supabase } from '../../lib/supabase';
import { RealtimeService } from '../RealtimeService';
import { isUuid, resolveOrgId } from '../tenant';

const realtimeService = RealtimeService.getInstance();

export interface PedagogicalReportRecord {
  id: string;
  organization_id: string;
  student_id: string;
  student_name: string;
  student_class: string;
  student_age?: number;
  student_registration?: string;
  attendance_rate?: string;

  teacher_id?: string;
  teacher_name?: string;

  pedagogue_id?: string;
  pedagogue_name?: string;
  director_name?: string;

  title: string;
  report_type: string;
  purpose: string;
  specialist_target?: string;

  report_content: string;
  structured_content?: any;

  status: 'rascunho' | 'pending_review' | 'em_revisao' | 'approved' | 'rejected' | 'archived';
  comments?: string;
  version?: string;

  created_at: string;
  updated_at: string;
  submitted_at?: string;
  reviewed_at?: string;
}

export const REPORT_STATUS_LABEL: Record<string, string> = {
  rascunho: 'Rascunho',
  pending_review: 'Aguardando revisão',
  em_revisao: 'Em revisão',
  approved: 'Aprovado',
  rejected: 'Devolvido para ajustes',
  archived: 'Arquivado',
};

function friendly(error: any, data: any, fallback: string): string {
  const m = String(error?.message || '').toLowerCase();
  if (m.includes('could not find the function')) return 'O sistema da escola precisa de uma atualização para os relatórios. Avise o suporte.';
  return data?.error || fallback;
}

function notify(id?: string, status?: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('classium_reports_updated', { detail: { id, status } }));
  window.dispatchEvent(new CustomEvent('classium_pedagogico_updated'));
}

/**
 * Central de Relatórios: tudo pelas funções seguras do banco.
 * Professor vê os próprios (mine: true); coordenação vê os enviados de toda a escola.
 */
class PedagogicalReportsService {
  async getReports(params: {
    organizationId?: string;
    status?: string;
    studentId?: string;
    teacherId?: string;
    search?: string;
    mine?: boolean;
  }): Promise<{ reports: PedagogicalReportRecord[]; error?: string }> {
    const org = await resolveOrgId(isUuid(params.organizationId) ? params.organizationId : null);
    if (!org) return { reports: [], error: 'Não foi possível identificar a escola.' };
    const { data, error } = await supabase.rpc('classium_pedagogical_reports', { p_org: org, p_scope: params.mine ? 'mine' : 'all' });
    if (error || !data?.success) return { reports: [], error: friendly(error, data, 'Não foi possível carregar os relatórios.') };
    let list = (data.items || []) as PedagogicalReportRecord[];
    if (params.status && params.status !== 'all') {
      list = params.status === 'pending' ? list.filter((r) => r.status === 'pending_review' || r.status === 'em_revisao') : list.filter((r) => r.status === params.status);
    }
    if (params.studentId) list = list.filter((r) => String(r.student_id) === String(params.studentId));
    if (params.search) {
      const q = params.search.toLowerCase();
      list = list.filter((r) => [r.student_name, r.title, r.teacher_name, r.student_class].some((v) => (v || '').toLowerCase().includes(q)));
    }
    return { reports: list };
  }

  /** Cria (ou atualiza, se o id já existir). O id provisório da tela é ignorado. */
  async createReport(payload: Partial<PedagogicalReportRecord>): Promise<{ report?: PedagogicalReportRecord; success: boolean; error?: string }> {
    return this.save(payload);
  }

  async updateReport(id: string, payload: Partial<PedagogicalReportRecord>): Promise<{ report?: PedagogicalReportRecord; success: boolean; error?: string }> {
    return this.save({ ...payload, id });
  }

  async submitToPedagoga(id: string, payload?: Partial<PedagogicalReportRecord>): Promise<{ report?: PedagogicalReportRecord; success: boolean; error?: string }> {
    return this.save({ ...(payload || {}), id }, true);
  }

  private async save(payload: Partial<PedagogicalReportRecord>, submit = false): Promise<{ report?: PedagogicalReportRecord; success: boolean; error?: string }> {
    const org = await resolveOrgId(isUuid(payload.organization_id) ? payload.organization_id : null);
    if (!org) return { success: false, error: 'Não foi possível identificar a escola.' };
    const { created_at, updated_at, ...rest } = payload as any;
    void created_at;
    void updated_at;
    const { data, error } = await supabase.rpc('classium_save_pedagogical_report', { p: { ...rest, organization_id: org, submit } });
    if (error || !data?.success) return { success: false, error: friendly(error, data, 'Não foi possível salvar o relatório. Tente de novo.') };
    notify(data.report?.id, data.report?.status);
    return { success: true, report: data.report };
  }

  async reviewReport(
    id: string,
    reviewData: { status: 'approved' | 'rejected' | 'archived'; comments?: string; pedagogueName?: string; pedagogueId?: string },
  ): Promise<{ success: boolean; report?: PedagogicalReportRecord; error?: string }> {
    const { data, error } = await supabase.rpc('classium_review_pedagogical_report', { p_id: id, p_status: reviewData.status, p_comments: reviewData.comments || null });
    if (error || !data?.success) return { success: false, error: friendly(error, data, 'Não foi possível concluir a revisão. Tente de novo.') };
    notify(id, reviewData.status);
    return { success: true, report: data.report };
  }

  subscribeToReports(organizationId: string, callback: () => void): () => void {
    return realtimeService.subscribe(
      `pedagogical_reports_${organizationId || 'global'}`,
      { table: 'pedagogical_reports', filter: isUuid(organizationId) ? `organization_id=eq.${organizationId}` : undefined },
      () => callback(),
    );
  }
}

export const pedagogicalReportsService = new PedagogicalReportsService();