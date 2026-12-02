import { supabase } from '../lib/supabase';

export interface ConductRecordPayload {
  studentId: string;
  classId?: string;
  teacherId?: string;
  organizationId?: string;
  schoolId?: string;
  academicYearId?: string;
  termNumber?: number;
  recordType: 'leve' | 'media' | 'gravissima' | 'elogio';
  severity?: string;
  title: string;
  description: string;
  actionsTaken?: string;
  actionTaken?: string;
  occurrenceDate?: string;
  quarter?: number;
  year?: number;
  recordedByName?: string;
  idempotencyKey?: string;
  /** soma dos descontos dos itens marcados (a tela calcula) */
  points?: number;
  /** itens marcados (advertências/elogios) */
  items?: string[];
  notifyFamily?: boolean;
  alertPedagogical?: boolean;
}

export interface ConductRecordResult {
  success: boolean;
  occurrenceId?: string;
  conductRecordId?: string;
  studentId?: string;
  studentName?: string;
  severity?: string;
  pointsDeducted?: number;
  balanceBefore?: number;
  newBalance?: number;
  pointsLost?: number;
  milestone10Triggered?: boolean;
  milestone15Triggered?: boolean;
  milestone20Triggered?: boolean;
  message?: string;
  error?: string;
}

export interface QuarterlyConductScore {
  basePoints: number;
  pointsLost: number;
  currentBalance: number;
  milestone10: boolean;
  milestone15: boolean;
  milestone20: boolean;
  totalLeve?: number;
  totalMedia?: number;
  totalGravissima?: number;
  totalElogio?: number;
}

export interface ConductMovement {
  id: string;
  studentId: string;
  year: number;
  quarter: number;
  movementType: string;
  severity?: string;
  pointsApplied: number;
  balanceBefore: number;
  balanceAfter: number;
  reason: string;
  createdBy?: string;
  createdAt: string;
}

export interface FamilyConductOccurrence {
  id: string;
  studentId: string;
  studentName?: string;
  recordedByName: string;
  recordType: 'leve' | 'media' | 'gravissima' | 'elogio';
  severity: string;
  title: string;
  description: string;
  pointsDeducted: number;
  isPositive: boolean;
  isUrgent: boolean;
  occurrenceDate: string;
  quarter: number;
  year: number;
  guardianAcknowledged: boolean;
  guardianAcknowledgedAt?: string;
  guardianNotes?: string;
  status: string;
  createdAt: string;
}

export interface PedagogicalStudentRadarItem {
  id: string;
  name: string;
  grade: string;
  occurrencesCount: number;
  level: 'verde' | 'amarelo' | 'laranja' | 'vermelho' | 'roxo';
  colorHex: string;
  levelLabel: string;
  registrationCode?: string;
  lastOccurrenceDate?: string;
  pointsLost?: number;
  currentBalance?: number;
}

export interface PedagogicalClassRadarItem {
  id: string;
  name: string;
  grade: string;
  studentsCount: number;
  occurrencesCount: number;
  occurrencesPerStudent: number;
  level: 'verde' | 'amarelo' | 'laranja' | 'vermelho' | 'roxo';
  colorHex: string;
  hasActiveIntervention?: boolean;
}

/**
 * 1. Registra ocorrência de conduta (advertência ou elogio).
 * Tudo é gravado de uma vez por uma função segura do banco: a ocorrência, a nova
 * pontuação e, se pedido, o aviso para a família. Se falhar, nada é descontado
 * e o erro volta para a tela (nunca mostra "registrado" sem ter gravado).
 */
export async function createConductOccurrence(payload: ConductRecordPayload): Promise<ConductRecordResult> {
  const idempotencyKey = payload.idempotencyKey || `occ_${payload.studentId}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  try {
    const { data, error } = await supabase.rpc('classium_record_occurrence', {
      p: {
        student_id: payload.studentId,
        class_id: payload.classId || null,
        teacher_id: payload.teacherId || null,
        record_type: payload.recordType,
        title: payload.title,
        description: payload.description,
        points: payload.points ?? null,
        items: payload.items || [],
        notify_family: payload.notifyFamily ?? true,
        alert_pedagogical: payload.alertPedagogical ?? true,
        recorded_by_name: payload.recordedByName || null,
        idempotency_key: idempotencyKey,
      },
    });

    if (error) {
      const m = (error.message || '').toLowerCase();
      if (m.includes('classium_record_occurrence') || m.includes('could not find the function')) {
        return { success: false, error: 'O sistema da escola precisa de uma atualização para registrar no diário. Avise o suporte.' };
      }
      return { success: false, error: 'Não foi possível registrar. Nada foi descontado; tente de novo.' };
    }
    if (!data?.success) {
      if (data?.detail) console.error('[createConductOccurrence]', data.detail);
      return { success: false, error: data?.error || 'Não foi possível registrar. Nada foi descontado; tente de novo.' };
    }

    return {
      success: true,
      occurrenceId: data.occurrence_id,
      studentId: payload.studentId,
      pointsDeducted: Number(data.points_deducted ?? 0),
      pointsLost: Number(data.points_lost ?? 0),
      newBalance: Number(data.new_balance ?? 20),
      message: data.duplicate ? 'Este registro já tinha sido gravado.' : undefined,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Não foi possível registrar. Nada foi descontado; tente de novo.' };
  }
}

/**
 * 2. Consulta Saldo de Conduta do Estudante
 */
export async function getStudentConductScore(studentId: string, quarter: number = 1, year: number = 2026): Promise<QuarterlyConductScore> {
  let score: QuarterlyConductScore = {
    basePoints: 20.0,
    pointsLost: 0.0,
    currentBalance: 20.0,
    milestone10: false,
    milestone15: false,
    milestone20: false,
    totalLeve: 0,
    totalMedia: 0,
    totalGravissima: 0,
    totalElogio: 0
  };

  try {
    const { data: scoreData } = await supabase
      .from('student_conduct_quarterly_scores')
      .select('*')
      .eq('student_id', studentId)
      .eq('quarter', quarter)
      .eq('year', year)
      .maybeSingle();

    if (scoreData) {
      score.basePoints = Number(scoreData.base_points) || 20.0;
      score.pointsLost = Number(scoreData.points_lost) || 0.0;
      score.currentBalance = Number(scoreData.current_balance) || 20.0;
      score.milestone10 = Boolean(scoreData.milestone_10_notified);
      score.milestone15 = Boolean(scoreData.milestone_15_notified);
      score.milestone20 = Boolean(scoreData.milestone_20_notified);
    }

    // Busca contadores de ocorrências
    const { data: occs } = await supabase
      .from('occurrences')
      .select('severity, is_positive, points_deducted')
      .eq('student_id', studentId)
      .eq('quarter', quarter)
      .eq('year', year);

    if (occs && Array.isArray(occs)) {
      let l = 0, m = 0, g = 0, e = 0, calcLost = 0;
      occs.forEach((o: any) => {
        if (o.is_positive || o.severity === 'Elogio') e++;
        else if (o.severity === 'Gravíssima') { g++; calcLost += Number(o.points_deducted || 2.0); }
        else if (o.severity === 'Média') { m++; calcLost += Number(o.points_deducted || 1.0); }
        else { l++; calcLost += Number(o.points_deducted || 0.5); }
      });

      score.totalLeve = l;
      score.totalMedia = m;
      score.totalGravissima = g;
      score.totalElogio = e;

      if (!scoreData || score.pointsLost !== calcLost) {
        score.pointsLost = calcLost;
        score.currentBalance = Math.max(0, 20.0 - calcLost);
        score.milestone10 = calcLost >= 10.0;
        score.milestone15 = calcLost >= 15.0;
        score.milestone20 = calcLost >= 20.0;
      }
    }
  } catch (err) {
    console.warn('[getStudentConductScore] error:', err);
  }

  return score;
}

/**
 * 3. Consulta Movimentos de Pontos de Conduta
 */
export async function getStudentConductMovements(studentId: string, quarter: number = 1, year: number = 2026): Promise<ConductMovement[]> {
  try {
    const { data, error } = await supabase
      .from('student_conduct_movements')
      .select('*')
      .eq('student_id', studentId)
      .eq('quarter', quarter)
      .eq('year', year)
      .order('created_at', { ascending: false });

    if (error || !data) return [];

    return data.map((m: any) => ({
      id: m.id,
      studentId: m.student_id,
      year: m.year,
      quarter: m.quarter,
      movementType: m.movement_type,
      severity: m.severity,
      pointsApplied: Number(m.points_applied || m.points_amount || 0),
      balanceBefore: Number(m.balance_before || m.previous_score || 20.0),
      balanceAfter: Number(m.balance_after || m.new_score || 20.0),
      reason: m.reason || '',
      createdBy: m.created_by,
      createdAt: m.created_at
    }));
  } catch (err) {
    console.warn('[getStudentConductMovements] error:', err);
    return [];
  }
}

/**
 * 4. Consulta Ocorrências e Histórico do Diário de Bordo
 */
export async function getStudentConductRecords(studentId: string, quarter?: number, year: number = 2026): Promise<FamilyConductOccurrence[]> {
  try {
    let query = supabase
      .from('occurrences')
      .select('*')
      .eq('student_id', studentId)
      .or('status.eq.Homologada,status.eq.Compartilhada,status.eq.Publicada')
      .order('occurrence_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (quarter) {
      query = query.eq('quarter', quarter);
    }
    if (year) {
      query = query.eq('year', year);
    }

    const { data, error } = await query;
    if (error || !data) return [];

    return data.map((o: any) => ({
      id: o.id,
      studentId: o.student_id,
      recordedByName: o.recorded_by_name || 'Coordenação Pedagógica',
      recordType: (o.occurrence_type || o.record_type || 'leve') as any,
      severity: o.severity || 'Leve',
      title: o.title || 'Registro de Conduta',
      description: o.description || '',
      pointsDeducted: Number(o.points_deducted) || 0.0,
      isPositive: Boolean(o.is_positive),
      isUrgent: Boolean(o.is_urgent),
      occurrenceDate: o.occurrence_date || o.created_at,
      quarter: Number(o.quarter) || 1,
      year: Number(o.year) || 2026,
      guardianAcknowledged: Boolean(o.guardian_acknowledged),
      guardianAcknowledgedAt: o.guardian_acknowledged_at,
      guardianNotes: o.guardian_notes,
      status: o.status || 'Registrada',
      createdAt: o.created_at
    }));
  } catch (err) {
    console.warn('[getStudentConductRecords] error:', err);
    return [];
  }
}

/**
 * 5. Consulta Estudantes Vinculados ao Responsável Autenticado
 */
export async function getFamilyStudents(userId?: string): Promise<any[]> {
  try {
    let targetUserId = userId;
    if (!targetUserId) {
      const { data: { user } } = await supabase.auth.getUser();
      targetUserId = user?.id;
    }

    if (!targetUserId) return [];

    // Busca guardiões vinculados a este auth user
    const { data: guardianRows } = await supabase
      .from('guardians')
      .select('id')
      .eq('user_id', targetUserId);

    const guardianIds = guardianRows?.map((g: any) => g.id) || [];
    guardianIds.push(targetUserId);

    // Consulta vínculos em student_responsible_links
    const { data: links } = await supabase
      .from('student_responsible_links')
      .select('student_id, students(*)')
      .in('guardian_id', guardianIds);

    if (links && links.length > 0) {
      return links.map((l: any) => l.students).filter(Boolean);
    }

    // Fallback: consulta direta em students vinculados ao user_id
    const { data: directStudents } = await supabase
      .from('students')
      .select('*')
      .eq('user_id', targetUserId);

    return directStudents || [];
  } catch (err) {
    console.warn('[getFamilyStudents] error:', err);
    return [];
  }
}

/**
 * 6. Subscreve a atualizações Realtime de Conduta
 */
export function subscribeToConductRealtime(options: {
  studentId?: string;
  onUpdate: () => void;
}) {
  const channelName = `conduct-sub-${options.studentId || 'all'}-${Date.now()}`;
  const filter = options.studentId ? `student_id=eq.${options.studentId}` : undefined;

  const channel = supabase
    .channel(channelName)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'occurrences', filter }, () => options.onUpdate())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'student_conduct_records', filter }, () => options.onUpdate())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'student_conduct_quarterly_scores', filter }, () => options.onUpdate())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'student_conduct_scores', filter }, () => options.onUpdate())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'student_conduct_movements', filter }, () => options.onUpdate())
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * 7. Consulta Período / Trimestre Letivo Atual
 */
export function getCurrentAcademicTerm(): { quarter: number; year: number; termName: string } {
  const now = new Date();
  const month = now.getMonth() + 1; // 1 to 12
  const year = now.getFullYear();

  let quarter = 1;
  let termName = '1º Trimestre';

  if (month >= 5 && month <= 8) {
    quarter = 2;
    termName = '2º Trimestre';
  } else if (month >= 9) {
    quarter = 3;
    termName = '3º Trimestre';
  }

  return { quarter, year, termName };
}

/**
 * Objeto unificado com suporte retrocompatível
 */
export const conductRoutineRadarService = {
  recordOccurrence: createConductOccurrence,
  fetchStudentConductData: async (studentId: string, quarter: number = 1, year: number = 2026) => {
    const score = await getStudentConductScore(studentId, quarter, year);
    const occurrences = await getStudentConductRecords(studentId, quarter, year);
    return { score, occurrences };
  },
  getConductMovements: getStudentConductMovements,
  getFamilyStudents,
  subscribeToConductRealtime,
  getCurrentAcademicTerm,

  async acknowledgeConductRecord(occurrenceId: string, notes?: string, guardianName: string = 'Responsável Legal'): Promise<boolean> {
    try {
      const { data, error } = await supabase.rpc('fn_acknowledge_student_conduct', {
        p_occurrence_id: occurrenceId,
        p_guardian_notes: notes || null,
        p_guardian_name: guardianName
      });

      if (error) {
        console.error('[acknowledgeConductRecord] RPC error:', error);
        return false;
      }
      return true;
    } catch (e) {
      console.error('[acknowledgeConductRecord] Failed to invoke fn_acknowledge_student_conduct RPC:', e);
      return false;
    }
  },

  async saveClassInterventionProject(classId: string, title: string, goal: string, strategy: string): Promise<boolean> {
    try {
      const { error } = await supabase.from('class_conduct_interventions').insert([{
        class_id: classId,
        title,
        goal,
        strategy,
        status: 'Em Andamento',
        created_at: new Date().toISOString()
      }]);
      return !error;
    } catch (e) {
      console.error('Error saving class intervention:', e);
      return false;
    }
  },

  async saveStudentPedagogicalAction(studentId: string, actionType: 'conversa' | 'reuniao' | 'intervencao', notes: string): Promise<boolean> {
    try {
      const { error } = await supabase.from('student_pedagogical_actions').insert([{
        student_id: studentId,
        action_type: actionType,
        notes,
        created_at: new Date().toISOString()
      }]);
      return !error;
    } catch (e) {
      console.error('Error saving student action:', e);
      return false;
    }
  }
};