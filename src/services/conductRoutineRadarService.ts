import { supabase } from '../lib/supabase';
import { enviarWhatsApp, normalizarTelefoneBR } from './whatsapp/clarixzapService';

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
      newBalance: data.new_balance != null ? Number(data.new_balance) : undefined,
      message: data.duplicate ? 'Este registro já tinha sido gravado.' : undefined,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Não foi possível registrar. Nada foi descontado; tente de novo.' };
  }
}

/** Dados de conduta do estudante no trimestre (função segura do banco; mesma pontuação da gestão) */
async function familyConduct(studentId: string, quarter?: number, year?: number): Promise<any | null> {
  const { data, error } = await supabase.rpc('classium_family_conduct', {
    p_student: studentId,
    p_year: year ?? new Date().getFullYear(),
    p_quarter: quarter ?? getCurrentAcademicTerm().quarter,
  });
  if (error || !data?.success) {
    if (error) console.warn('[classium_family_conduct]', error.message);
    return null;
  }
  return data;
}

/**
 * 2. Consulta Saldo de Conduta do Estudante
 */
export async function getStudentConductScore(studentId: string, quarter?: number, year?: number): Promise<QuarterlyConductScore> {
  const data = await familyConduct(studentId, quarter, year);
  const base = Number(data?.score?.base) || 20;
  const lost = Number(data?.score?.lost) || 0;
  const items: any[] = data?.items || [];
  const lv = (i: any) => `${i.record_type} ${i.severity || ''}`.toLowerCase();
  return {
    basePoints: base,
    pointsLost: lost,
    currentBalance: Math.max(0, base - lost),
    milestone10: lost >= base * 0.5,
    milestone15: lost >= base * 0.75,
    milestone20: lost >= base,
    totalLeve: items.filter((i) => !i.is_positive && !/grav|medi|méd/.test(lv(i))).length,
    totalMedia: items.filter((i) => !i.is_positive && /medi|méd/.test(lv(i))).length,
    totalGravissima: items.filter((i) => !i.is_positive && /grav/.test(lv(i))).length,
    totalElogio: items.filter((i) => i.is_positive).length,
  };
}

/**
 * 3. Consulta Movimentos de Pontos de Conduta
 */
export async function getStudentConductMovements(studentId: string, quarter: number = getCurrentAcademicTerm().quarter, year: number = new Date().getFullYear()): Promise<ConductMovement[]> {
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
 * 4. Consulta Ocorrências e Histórico do Diário de Bordo (o que a família vê)
 */
export async function getStudentConductRecords(studentId: string, quarter?: number, year?: number): Promise<FamilyConductOccurrence[]> {
  const data = await familyConduct(studentId, quarter, year);
  if (!data) return [];
  return (data.items || []).map((o: any) => ({
    id: o.id,
    studentId,
    recordedByName: o.by || '',
    recordType: (o.is_positive ? 'elogio' : o.record_type || 'leve') as any,
    severity: o.severity || (o.is_positive ? 'Elogio' : 'Leve'),
    title: o.title || 'Registro de conduta',
    description: o.description || '',
    pointsDeducted: Number(o.points) || 0,
    isPositive: Boolean(o.is_positive),
    isUrgent: /grav/i.test(`${o.record_type} ${o.severity}`),
    occurrenceDate: o.date || o.created_at,
    quarter: Number(data.quarter),
    year: Number(data.year),
    guardianAcknowledged: Boolean(o.acknowledged),
    guardianAcknowledgedAt: o.acknowledged_at || undefined,
    guardianNotes: o.guardian_notes || undefined,
    status: 'Compartilhada',
    createdAt: o.created_at,
  }));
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
 * Envia o registro do Diário de Bordo para o WhatsApp dos responsáveis (ClarixZap).
 * Só é chamado quando quem registrou marcou "Enviar também pelo WhatsApp", e depois de gravado.
 */
export async function sendOccurrenceWhatsApp(params: {
  studentId: string;
  studentName: string;
  isPositive: boolean;
  severity: string;
  items: string[];
  note?: string;
  deduction: number;
  balance?: number;
  base?: number;
  recordedBy?: string;
}): Promise<{ ok: boolean; sent: number; message: string }> {
  const [{ data: phones }, { data: header }] = await Promise.all([
    supabase.rpc('classium_student_guardian_phones', { p_student: params.studentId }),
    supabase.rpc('classium_school_header'),
  ]);
  const list: any[] = phones?.success ? phones.items || [] : [];
  const destinatarios = list
    .map((p) => ({ telefone: normalizarTelefoneBR(p.telefone) || '', nome: p.nome || null, guardian_id: p.guardian_id || null, student_id: params.studentId }))
    .filter((d) => d.telefone);
  if (!destinatarios.length) return { ok: false, sent: 0, message: 'Nenhum responsável com celular cadastrado para este estudante.' };

  const org: any = header?.organization || {};
  const school = org.trade_name || org.name || '';
  const fmt = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const hoje = new Date().toLocaleDateString('pt-BR');
  const linhas = [
    school ? `*${school}*` : '',
    params.isPositive ? `⭐ *Elogio no Diário de Bordo* · ${hoje}` : `📋 *Registro no Diário de Bordo* · ${hoje}`,
    `Estudante: ${params.studentName}`,
    params.isPositive ? '' : `Advertência: ${params.severity}`,
    params.items.length ? `${params.isPositive ? 'Motivo' : 'O que aconteceu'}: ${params.items.join('; ')}` : '',
    params.note ? `Observação: ${params.note}` : '',
    !params.isPositive && params.deduction > 0
      ? `Pontos: −${fmt(params.deduction)}${typeof params.balance === 'number' ? ` (saldo ${fmt(params.balance)}${params.base ? ` de ${fmt(params.base)}` : ''})` : ''}`
      : '',
    params.recordedBy ? `Registrado por: ${params.recordedBy}` : '',
    'Confira e confirme a ciência no Portal da Família.',
  ].filter(Boolean);

  const res = await enviarWhatsApp({ texto: linhas.join('\n'), destinatarios, origem: 'manual', organizationId: org.id || null });
  if (res.error || !res.data) return { ok: false, sent: 0, message: res.error || 'Não foi possível enviar pelo WhatsApp.' };
  const sent = res.data.enviados + res.data.na_fila;
  return {
    ok: res.data.falhas === 0,
    sent,
    message: res.data.falhas ? `WhatsApp: ${res.data.enviados} enviado(s), ${res.data.falhas} com falha.` : `WhatsApp enviado para ${sent} responsável(is).`,
  };
}

/**
 * Objeto unificado com suporte retrocompatível
 */
export const conductRoutineRadarService = {
  recordOccurrence: createConductOccurrence,
  sendOccurrenceWhatsApp,
  fetchStudentConductData: async (studentId: string, quarter?: number, year?: number) => {
    const score = await getStudentConductScore(studentId, quarter, year);
    const occurrences = await getStudentConductRecords(studentId, quarter, year);
    return { score, occurrences };
  },
  getConductMovements: getStudentConductMovements,
  getFamilyStudents,
  subscribeToConductRealtime,
  getCurrentAcademicTerm,

  async acknowledgeConductRecord(occurrenceId: string, notes?: string, _guardianName?: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('classium_family_acknowledge_occurrence', { p_occurrence_id: occurrenceId, p_notes: notes || null });
    if (error || !data?.success) {
      console.error('[acknowledgeConductRecord]', error?.message || data?.error);
      return false;
    }
    return true;
  },

  /** Telefones dos responsáveis de um estudante (para enviar a ocorrência pelo WhatsApp) */
  async getGuardianPhones(studentId: string): Promise<{ telefone: string; nome?: string | null; guardian_id?: string | null; student_id?: string | null }[]> {
    const { data, error } = await supabase.rpc('classium_student_guardian_phones', { p_student: studentId });
    if (error || !data?.success) return [];
    return data.items || [];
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