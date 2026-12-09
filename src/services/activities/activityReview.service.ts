import { supabase } from '../../lib/supabase';

/** Análise de atividades e provas pelo pedagógico (funções seguras do banco) */

export type ActivityReviewStatus = 'enviada' | 'aprovada' | 'devolvida';

export const ACTIVITY_REVIEW_LABEL: Record<ActivityReviewStatus, string> = {
  enviada: 'Aguardando análise',
  aprovada: 'Aprovada',
  devolvida: 'Devolvida para ajustes',
};

export interface ActivityForReview {
  id: string;
  organization_id: string;
  title: string;
  subject?: string;
  grade?: string;
  topic?: string;
  doc_type?: string;
  difficulty?: string;
  bncc_code?: string;
  question_count?: number;
  estimated_time_minutes?: number;
  instructions?: string;
  header_data?: any;
  document_payload?: any;
  class_id?: string | null;
  class_name?: string | null;
  teacher_display?: string | null;
  review_status: ActivityReviewStatus;
  review_note?: string | null;
  review_comments?: string | null;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  reviewed_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

const friendly = (error: any, data: any, fallback: string) => {
  const m = String(error?.message || '').toLowerCase();
  if (m.includes('could not find the function')) return 'O sistema da escola precisa de uma atualização para a análise de atividades. Avise o suporte.';
  return data?.error || fallback;
};

export const activityReviewService = {
  async submit(activityId: string, note?: string): Promise<{ success: boolean; error?: string }> {
    const { data, error } = await supabase.rpc('classium_submit_activity_for_review', { p_activity: activityId, p_note: note || null });
    if (error || !data?.success) return { success: false, error: friendly(error, data, 'Não foi possível enviar ao pedagógico. Tente de novo.') };
    return { success: true };
  },

  async list(orgId: string): Promise<{ items: ActivityForReview[]; error?: string }> {
    const { data, error } = await supabase.rpc('classium_activities_for_review', { p_org: orgId });
    if (error || !data?.success) return { items: [], error: friendly(error, data, 'Não foi possível carregar as atividades.') };
    return { items: (data.items || []) as ActivityForReview[] };
  },

  async review(activityId: string, status: 'aprovada' | 'devolvida', comments?: string): Promise<{ success: boolean; error?: string; notified?: boolean }> {
    const { data, error } = await supabase.rpc('classium_review_activity', { p_activity: activityId, p_status: status, p_comments: comments || null });
    if (error || !data?.success) return { success: false, error: friendly(error, data, 'Não foi possível concluir a análise.') };
    return { success: true, notified: !!data.notified };
  },
};