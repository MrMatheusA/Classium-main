import { supabase } from '../lib/supabase';
import { integrationHub } from '../lib/integrationHub';
import { resolveOrgId, friendlyDbError, isUuid } from './tenant';

/**
 * Portaria · autorizações de saída
 *
 * Toda gravação passa por funções seguras do banco (classium_pickup_*):
 *  • a família só gera autorização para o próprio filho;
 *  • só a equipe da escola confere, libera ou recusa um código;
 *  • nada aparece como "feito" na tela antes de estar gravado.
 */

export type PickupStatus = 'pending' | 'used' | 'expired' | 'cancelled' | 'denied' | 'ativo' | 'usado' | 'expirado' | 'cancelado' | 'recusado';

export interface PickupStudent {
  id: string;
  name: string;
  grade?: string;
  room?: string;
  photo_url?: string;
  avatar_url?: string;
}

export interface PickupAuthorizationData {
  id: string;
  organization_id?: string;
  school_id?: string;
  token_code: string;
  status: PickupStatus;
  /** venceu o horário limite sem ser usada */
  expired: boolean;
  authorization_date: string;
  valid_from?: string;
  valid_until: string;
  retiree_name: string;
  retiree_cpf?: string;
  retiree_phone?: string;
  retiree_relationship?: string;
  reason?: string;
  observations?: string;
  students_payload: PickupStudent[];
  guardian_name?: string;
  issued_by_school?: boolean;
  validated_at?: string;
  validated_by?: string;
  portaria_name?: string;
  rejection_reason?: string;
  created_at?: string;
}

export interface GateAccessLogData {
  id: string;
  organization_id?: string;
  school_id?: string;
  student_id?: string;
  token_code?: string;
  access_type?: 'exit' | 'entry';
  access_method?: 'qr_code' | 'manual';
  access_time: string;
  portaria_name: string;
  inspector_name: string;
  student_name: string;
  student_grade?: string;
  picker_name: string;
  picker_cpf?: string;
  picker_relation?: string;
  result: 'LIBERADO' | 'RECUSADO';
  is_granted: boolean;
  reason?: string;
  created_at?: string;
}

export interface PortariaData {
  id: string;
  organization_id?: string;
  school_id?: string;
  name: string;
  location?: string;
  is_active: boolean;
}

export interface InspectorData {
  id: string;
  organization_id?: string;
  school_id?: string;
  name: string;
  role?: string;
  portaria_id?: string;
  is_active: boolean;
}

export interface GateMetricsData {
  authorizedToday: number;
  pendingTokens: number;
  refusedToday: number;
  activePortariaName: string;
  activeInspectorName: string;
}

type Result = { success: boolean; error?: string };

/** Esconde o meio do CPF (***.456.789-**) */
export function maskCpfDisplay(rawCpf?: string | null): string {
  if (!rawCpf) return 'Não informado';
  const clean = rawCpf.replace(/\D/g, '');
  if (clean.length === 11) return `***.${clean.slice(3, 6)}.${clean.slice(6, 9)}-**`;
  return 'Não informado';
}

/** Mantido por compatibilidade: o código agora é gerado pelo banco. */
export function generateCryptographicToken(): string {
  return '';
}

export function isPendingStatus(status?: string) {
  return status === 'pending' || status === 'ativo';
}

/** "Hoje às 17:30", "05/12 às 17:30" */
export function formatValidUntil(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay ? `hoje às ${time}` : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${time}`;
}

function toBrDate(v?: string | null) {
  if (!v) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
}

function mapAuth(row: any): PickupAuthorizationData {
  let students: PickupStudent[] = Array.isArray(row?.students_payload) ? row.students_payload : [];
  if (students.length === 0 && Array.isArray(row?.pickup_authorization_students)) {
    students = row.pickup_authorization_students
      .filter((ps: any) => ps.students)
      .map((ps: any) => ({
        id: ps.students.id,
        name: ps.students.full_name || ps.students.name || '',
        photo_url: ps.students.photo_url || ps.students.avatar_url || undefined,
      }));
  }
  const expired = row?.expired != null ? Boolean(row.expired) : !!row?.valid_until && new Date(row.valid_until).getTime() < Date.now();

  return {
    id: row.id,
    organization_id: row.organization_id || undefined,
    school_id: row.school_id || row.organization_id || undefined,
    token_code: row.token_code || '',
    status: (row.status || 'pending') as PickupStatus,
    expired: isPendingStatus(row.status) && expired,
    authorization_date: toBrDate(row.authorization_date || row.created_at),
    valid_from: row.valid_from || undefined,
    valid_until: row.valid_until || '',
    retiree_name: row.retiree_name || '',
    retiree_cpf: row.retiree_cpf || undefined,
    retiree_phone: row.retiree_phone || undefined,
    retiree_relationship: row.retiree_relationship || undefined,
    reason: row.reason || undefined,
    observations: row.observations || undefined,
    students_payload: students.filter((s) => s && s.name),
    guardian_name: row.guardian_name || undefined,
    issued_by_school: !!row.issued_by_school,
    validated_at: row.validated_at || undefined,
    validated_by: row.validated_by || undefined,
    portaria_name: row.portaria_name || undefined,
    rejection_reason: row.rejection_reason || undefined,
    created_at: row.created_at || undefined,
  };
}

function rpcError(error: any, data: any, fallback: string) {
  if (error) return friendlyDbError(error.message, fallback);
  if (!data?.success) return data?.error || fallback;
  return null;
}

export class AccessControlService {
  /** Postos de portaria cadastrados pela escola */
  static async getPortarias(schoolId?: string): Promise<PortariaData[]> {
    const orgId = await resolveOrgId(schoolId);
    if (!orgId) return [];
    const { data, error } = await supabase
      .from('portarias')
      .select('*')
      .eq('organization_id', orgId)
      .eq('is_active', true)
      .order('name', { ascending: true });
    if (error) throw new Error(friendlyDbError(error.message, 'Não foi possível carregar os postos de portaria.'));
    return (data || []) as PortariaData[];
  }

  static async createPortaria(input: { name: string; location?: string; schoolId?: string }): Promise<PortariaData> {
    const name = input.name.trim();
    if (!name) throw new Error('Informe o nome do posto.');
    const orgId = await resolveOrgId(input.schoolId);
    if (!orgId) throw new Error('Não foi possível identificar a escola. Saia e entre de novo.');

    const { data, error } = await supabase
      .from('portarias')
      .insert([{ organization_id: orgId, school_id: orgId, name, location: input.location?.trim() || null, is_active: true }])
      .select()
      .single();
    if (error || !data) throw new Error(friendlyDbError(error?.message, 'Não foi possível cadastrar o posto.'));
    return data as PortariaData;
  }

  /** Pessoas cadastradas para a portaria (pode estar vazio: a tela usa o nome de quem está logado) */
  static async getInspectors(schoolId?: string, portariaId?: string): Promise<InspectorData[]> {
    const orgId = await resolveOrgId(schoolId);
    if (!orgId) return [];
    let query = supabase.from('inspectors').select('*').eq('organization_id', orgId).eq('is_active', true).order('name', { ascending: true });
    if (isUuid(portariaId)) query = query.or(`portaria_id.eq.${portariaId},portaria_id.is.null`);
    const { data, error } = await query;
    if (error) return [];
    return (data || []) as InspectorData[];
  }

  static async getMetrics(schoolId?: string): Promise<GateMetricsData> {
    const empty: GateMetricsData = { authorizedToday: 0, pendingTokens: 0, refusedToday: 0, activePortariaName: '', activeInspectorName: '' };
    const orgId = await resolveOrgId(schoolId);
    if (!orgId) return empty;

    const start = new Date();
    start.setHours(0, 0, 0, 0);

    const [{ data: logs }, { count }] = await Promise.all([
      supabase.from('gate_access_logs').select('result, is_granted').eq('organization_id', orgId).gte('access_time', start.toISOString()),
      supabase
        .from('pickup_authorizations')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .in('status', ['pending', 'ativo'])
        .gte('valid_until', new Date().toISOString()),
    ]);

    let authorizedToday = 0;
    let refusedToday = 0;
    (logs || []).forEach((l: any) => {
      if (l.result === 'LIBERADO' || l.is_granted === true) authorizedToday++;
      else refusedToday++;
    });

    return { ...empty, authorizedToday, refusedToday, pendingTokens: count || 0 };
  }

  /**
   * Autorizações da escola (equipe).
   * status: 'all' | 'pending' | 'used' | 'cancelled'
   */
  static async getAuthorizations(schoolId?: string, status?: string): Promise<PickupAuthorizationData[]> {
    const orgId = await resolveOrgId(schoolId);
    if (!orgId) return [];
    let query = supabase.from('pickup_authorizations').select('*').eq('organization_id', orgId).order('created_at', { ascending: false }).limit(200);
    if (status === 'pending') query = query.in('status', ['pending', 'ativo']);
    else if (status === 'used') query = query.in('status', ['used', 'usado']);
    else if (status === 'cancelled') query = query.in('status', ['cancelled', 'cancelado', 'denied', 'recusado']);
    const { data, error } = await query;
    if (error) throw new Error(friendlyDbError(error.message, 'Não foi possível carregar as autorizações.'));
    return (data || []).map(mapAuth);
  }

  /** Autorizações dos filhos de quem está logado (Portal da Família) */
  static async getMyFamilyAuthorizations(): Promise<PickupAuthorizationData[]> {
    const { data, error } = await supabase.from('pickup_authorizations').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) throw new Error(friendlyDbError(error.message, 'Não foi possível carregar as autorizações.'));
    return (data || []).map(mapAuth);
  }

  /** Mantido por compatibilidade com telas antigas */
  static mapDbToAuth(row: any): PickupAuthorizationData {
    return mapAuth(row);
  }

  /** Portaria confere o código (digitado ou lido pelo leitor de QR) */
  static async getAuthorizationByToken(tokenCode: string, _schoolId?: string): Promise<PickupAuthorizationData | null> {
    const token = (tokenCode || '').trim().toUpperCase();
    if (!token) return null;
    const { data, error } = await supabase.rpc('classium_pickup_by_token', { p_token: token });
    if (error) throw new Error(friendlyDbError(error.message, 'Não foi possível conferir o código.'));
    if (!data?.success || !data.authorization) return null;
    return mapAuth(data.authorization);
  }

  /** Família (ou secretaria) gera a autorização. O código é criado pelo banco. */
  static async createAuthorization(payload: {
    studentIds: string[];
    studentsData?: Array<{ id: string; name: string; grade?: string; photoUrl?: string }>;
    retireeName: string;
    retireeCpf?: string;
    retireePhone?: string;
    retireeRelationship?: string;
    authorizationDate?: string;
    /** data e hora em ISO (com fuso) */
    validUntil: string;
    reason?: string;
    observations?: string;
    guardianProfileId?: string;
    guardianName?: string;
    schoolId?: string;
  }): Promise<{ success: boolean; data?: PickupAuthorizationData; tokenCode?: string; error?: string }> {
    const ids = (payload.studentIds || []).filter(isUuid);
    if (ids.length === 0) return { success: false, error: 'Escolha o estudante.' };

    const { data, error } = await supabase.rpc('classium_pickup_create', {
      p_student_ids: ids,
      p_retiree_name: payload.retireeName?.trim() || '',
      p_retiree_cpf: payload.retireeCpf || null,
      p_retiree_phone: payload.retireePhone || null,
      p_retiree_relationship: payload.retireeRelationship || null,
      p_valid_until: payload.validUntil || null,
      p_reason: payload.reason || null,
      p_observations: payload.observations || null,
    });

    const err = rpcError(error, data, 'Não foi possível gerar a autorização. Tente de novo.');
    if (err) return { success: false, error: err };

    integrationHub.publishEvent?.({
      type: 'ItemCreated',
      moduleSource: 'Familia',
      targetScope: { targetType: 'all', targetName: 'Portaria' },
      entity: 'portaria',
      action: 'Nova autorização de saída',
      title: 'Nova autorização de saída',
      description: `Quem vai buscar: ${payload.retireeName}`,
      user: { name: payload.guardianName || 'Responsável', role: 'Família' },
    } as any);

    return { success: true, tokenCode: data.token_code, data: data.authorization ? mapAuth(data.authorization) : undefined };
  }

  /** Portaria libera (APPROVE) ou recusa (REJECT) a saída */
  static async validateAndConfirmPickup(payload: {
    tokenCode: string;
    inspectorName?: string;
    portariaName?: string;
    action?: 'APPROVE' | 'REJECT';
    rejectionReason?: string;
    schoolId?: string;
  }): Promise<{ success: boolean; result?: 'LIBERADO' | 'RECUSADO'; message: string; data?: any; error?: string }> {
    const { data, error } = await supabase.rpc('classium_pickup_decide', {
      p_token: (payload.tokenCode || '').trim().toUpperCase(),
      p_action: payload.action || 'APPROVE',
      p_reason: payload.rejectionReason || null,
      p_portaria: payload.portariaName || null,
      p_inspector: payload.inspectorName || null,
    });

    const err = rpcError(error, data, 'Não foi possível registrar. Tente de novo.');
    if (err) return { success: false, message: err, error: err };

    integrationHub.publishEvent?.({
      type: data.result === 'LIBERADO' ? 'Confirmed' : 'ItemUpdated',
      moduleSource: 'Gestor',
      targetScope: { targetType: 'all', targetName: 'Família' },
      entity: 'portaria',
      action: data.result === 'LIBERADO' ? 'Saída liberada' : 'Saída recusada',
      title: data.result === 'LIBERADO' ? `Saída liberada: ${data.student_name || ''}` : 'Saída recusada',
      description: data.result === 'LIBERADO' ? `Buscado por ${data.picker_name || ''}.` : `Motivo: ${payload.rejectionReason || ''}`,
      user: { name: payload.inspectorName || 'Portaria', role: 'Portaria' },
    } as any);

    return { success: true, result: data.result, message: data.message, data };
  }

  /** Cancela enquanto não foi usada (família ou escola) */
  static async cancelAuthorization(id: string): Promise<Result> {
    if (!isUuid(id)) return { success: false, error: 'Autorização inválida. Atualize a tela.' };
    const { data, error } = await supabase.rpc('classium_pickup_cancel', { p_id: id });
    const err = rpcError(error, data, 'Não foi possível cancelar. Tente de novo.');
    if (err) return { success: false, error: err };
    return { success: true };
  }

  /** Histórico da portaria (equipe) */
  static async getAuditLogs(schoolId?: string, filter?: { result?: string; search?: string }): Promise<GateAccessLogData[]> {
    const orgId = await resolveOrgId(schoolId);
    if (!orgId) return [];
    let query = supabase.from('gate_access_logs').select('*').eq('organization_id', orgId).order('access_time', { ascending: false }).limit(200);
    if (filter?.result && filter.result !== 'all') query = query.eq('result', filter.result);
    const { data, error } = await query;
    if (error) throw new Error(friendlyDbError(error.message, 'Não foi possível carregar o histórico.'));

    let logs: GateAccessLogData[] = (data || []).map((d: any) => ({
      id: d.id,
      organization_id: d.organization_id,
      school_id: d.school_id,
      student_id: d.student_id,
      token_code: d.token_code,
      access_type: d.access_type,
      access_method: d.access_method,
      access_time: d.access_time ? new Date(d.access_time).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '',
      portaria_name: d.portaria_name || '',
      inspector_name: d.inspector_name || '',
      student_name: d.student_name || '',
      student_grade: d.student_grade || '',
      picker_name: d.picker_name || '',
      picker_cpf: d.picker_cpf || undefined,
      picker_relation: d.picker_relation || '',
      result: d.result === 'RECUSADO' || d.is_granted === false ? 'RECUSADO' : 'LIBERADO',
      is_granted: d.result !== 'RECUSADO' && d.is_granted !== false,
      reason: d.reason || undefined,
      created_at: d.created_at,
    }));

    if (filter?.search) {
      const s = filter.search.toLowerCase().trim();
      logs = logs.filter((l) => [l.student_name, l.picker_name, l.token_code, l.inspector_name, l.picker_cpf].some((v) => (v || '').toLowerCase().includes(s)));
    }
    return logs;
  }

  /** Apaga histórico com mais de N dias (equipe) */
  static async purgeOldLogs(_schoolId?: string, daysToKeep = 30): Promise<{ success: boolean; deletedCount?: number; message?: string }> {
    const { data, error } = await supabase.rpc('classium_gate_purge', { p_days: daysToKeep });
    const err = rpcError(error, data, 'Não foi possível apagar os registros antigos.');
    if (err) throw new Error(err);
    const n = Number(data.deleted_count || 0);
    return {
      success: true,
      deletedCount: n,
      message: n === 0 ? `Nenhum registro com mais de ${daysToKeep} dias.` : `${n} registro(s) com mais de ${daysToKeep} dias apagado(s).`,
    };
  }

  /** Atualiza a tela quando algo muda na portaria */
  static subscribeToGateChanges(callback: () => void, schoolId?: string) {
    const channel = supabase
      .channel(`gate_control_rt_${schoolId || 'me'}_${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pickup_authorizations' }, () => callback())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gate_access_logs' }, () => callback())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'portarias' }, () => callback())
      .subscribe();

    const unsubHub = integrationHub.subscribe((e: any) => {
      if (e?.entity === 'portaria') callback();
    });

    return () => {
      supabase.removeChannel(channel);
      unsubHub();
    };
  }
}