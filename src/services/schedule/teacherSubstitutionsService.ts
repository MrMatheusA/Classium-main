import { supabase } from '../../lib/supabase';

/**
 * Substituição de professores (Pedagógico)
 * Tudo é gravado na escola pelas funções seguras do banco. Sem dados de exemplo e sem cópia no navegador.
 */

export interface AvailabilityEntry {
  staff_id: string;
  name: string;
  subject?: string | null;
  origin: string; // Projeto | Aula residual | Aula remanescente | Banco de horas | Outra
  notes?: string | null;
}

export interface AvailabilityPeriod {
  period: number;
  start: string;
  end: string;
}

export interface AvailabilityData {
  periods: AvailabilityPeriod[];
  cells: Record<string, AvailabilityEntry[]>; // "dia-aula" → professores
  validity?: string;
}

export interface BoardItem {
  period: number;
  start: string;
  end: string;
  class_id: string | null;
  class_name: string;
  substitute_staff_id: string | null;
  substitute_name: string;
  applies: boolean;
}

export interface SubstitutionBoardRow {
  id: string;
  organization_id: string;
  absent_staff_id: string | null;
  absent_name: string;
  subject: string | null;
  board_date: string;
  shift_key: string;
  notes: string | null;
  items: BoardItem[];
  status: 'rascunho' | 'confirmada' | 'realizada' | 'cancelada';
  created_by_name?: string | null;
  confirmed_at?: string | null;
  confirmed_by_name?: string | null;
  notified_count?: number;
  created_at?: string;
  updated_at?: string;
}

type Res<T> = { ok: true; data: T; error?: undefined } | { ok: false; error: string; data?: undefined };

function fail(error: any, data: any, fallback: string): { ok: false; error: string; data?: undefined } {
  const m = String(error?.message || '').toLowerCase();
  if (m.includes('could not find the function') || m.includes('does not exist')) {
    return { ok: false, error: 'O sistema da escola precisa de uma atualização para a substituição. Avise o suporte.' };
  }
  return { ok: false, error: data?.error || fallback };
}

export const teacherSubstitutionsService = {
  async getAvailability(organizationId: string, year: number, shiftKey: string): Promise<Res<{ data: AvailabilityData | null; updated_at?: string; updated_by_name?: string }>> {
    const { data, error } = await supabase.rpc('classium_get_substitution_availability', { p_org: organizationId, p_year: year, p_shift: shiftKey });
    if (error || !data?.success) return fail(error, data, 'Não foi possível carregar o quadro de disponibilidade.');
    const a = data.availability;
    return { ok: true, data: { data: a?.data || null, updated_at: a?.updated_at, updated_by_name: a?.updated_by_name } };
  },

  async saveAvailability(organizationId: string, year: number, shiftKey: string, payload: AvailabilityData): Promise<Res<{ updated_at: string }>> {
    const { data, error } = await supabase.rpc('classium_save_substitution_availability', { p_org: organizationId, p_year: year, p_shift: shiftKey, p_data: payload });
    if (error || !data?.success) return fail(error, data, 'Não foi possível salvar o quadro. Tente de novo.');
    window.dispatchEvent(new CustomEvent('classium_substitutions_updated'));
    return { ok: true, data: { updated_at: data.availability?.updated_at } };
  },

  async getBoards(organizationId: string, year?: number): Promise<Res<SubstitutionBoardRow[]>> {
    const { data, error } = await supabase.rpc('classium_substitution_boards', { p_org: organizationId, p_year: year ?? null });
    if (error || !data?.success) return fail(error, data, 'Não foi possível carregar os quadros de substituição.');
    return { ok: true, data: (data.items || []) as SubstitutionBoardRow[] };
  },

  async saveBoard(board: Partial<SubstitutionBoardRow> & { organization_id: string; status: 'rascunho' | 'confirmada'; notify?: boolean }): Promise<Res<{ board: SubstitutionBoardRow; notified: number }>> {
    const { data, error } = await supabase.rpc('classium_save_substitution_board', { p: board });
    if (error || !data?.success) return fail(error, data, 'Não foi possível salvar o quadro. Tente de novo.');
    window.dispatchEvent(new CustomEvent('classium_substitutions_updated'));
    return { ok: true, data: { board: data.board, notified: Number(data.notified) || 0 } };
  },

  async boardAction(boardId: string, action: 'cancelada' | 'realizada' | 'rascunho' | 'excluir'): Promise<Res<true>> {
    const { data, error } = await supabase.rpc('classium_substitution_board_action', { p_id: boardId, p_action: action });
    if (error || !data?.success) return fail(error, data, 'Não foi possível concluir. Tente de novo.');
    window.dispatchEvent(new CustomEvent('classium_substitutions_updated'));
    return { ok: true, data: true };
  },

  /** Resumo para o Painel Geral do Pedagógico (ano atual) */
  async getSummary(organizationId: string): Promise<{ total: number; confirmed: number; pending: number }> {
    const r = await this.getBoards(organizationId, new Date().getFullYear());
    if (!r.ok) return { total: 0, confirmed: 0, pending: 0 };
    const active = r.data.filter((b) => b.status !== 'cancelada');
    return {
      total: active.length,
      confirmed: active.filter((b) => b.status === 'confirmada' || b.status === 'realizada').length,
      pending: active.filter((b) => b.status === 'rascunho').length,
    };
  },
};

export default teacherSubstitutionsService;