import { supabase } from '../../lib/supabase';
import {
  destinatariosDosEstudantes,
  enviarWhatsApp,
  type WhatsAppDestinatario,
  type WhatsAppOrigem,
} from './clarixzapService';

/**
 * WhatsApp para muitas famílias de uma vez, sem disparar tudo junto.
 *
 * Até 100 números: sai na hora.
 * Acima disso: divide em partes. Para várias turmas / toda a escola, uma turma por minuto
 * (turma com mais de 100 números vira mais de uma parte); para o resto, 100 por minuto.
 * A primeira parte sai na hora; as outras ficam agendadas no banco e saem uma por minuto.
 */

export const WHATSAPP_POR_MINUTO = 100;

export type AlvoPublico = 'student' | 'class' | 'multi' | 'all';

export interface PublicoWhatsApp {
  targetType: AlvoPublico;
  selectedStudent?: { id: string } | null;
  selectedClassId?: string;
  selectedClassIds?: string[];
}

export interface ParteEnvio {
  rotulo: string;
  destinatarios: WhatsAppDestinatario[];
}

export interface PlanoWhatsApp {
  total: number;
  partes: ParteEnvio[];
  escalonado: boolean;
  /** minutos até a última parte sair */
  minutos: number;
  /** estudantes do público sem nenhum celular de responsável */
  semCelular: number;
}

type Estudante = Record<string, any> & { id: string; class_id?: string; class_name?: string };

export function estudantesDoPublico<T extends Estudante>(students: T[], p: PublicoWhatsApp): T[] {
  const list = Array.isArray(students) ? students.filter(Boolean) : [];
  if (p.targetType === 'student') return p.selectedStudent ? list.filter((s) => s.id === p.selectedStudent!.id) : [];
  if (p.targetType === 'class') return p.selectedClassId ? list.filter((s) => s.class_id === p.selectedClassId) : [];
  if (p.targetType === 'multi') {
    const ids = new Set(p.selectedClassIds || []);
    return list.filter((s) => s.class_id && ids.has(s.class_id));
  }
  return list;
}

const fatiar = <T,>(arr: T[], n: number) => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

export function planejarWhatsApp(
  students: Estudante[],
  publico: PublicoWhatsApp,
  classes: { id: string; name: string }[] = [],
): PlanoWhatsApp {
  const alvo = estudantesDoPublico(students, publico);
  const vistos = new Set<string>();
  let semCelular = 0;

  // destinatários por turma, sem repetir número entre turmas (irmãos em turmas diferentes)
  const porTurma = new Map<string, { rotulo: string; dest: WhatsAppDestinatario[] }>();
  const nomeTurma = new Map(classes.map((c) => [c.id, c.name]));
  for (const s of alvo) {
    const dest = destinatariosDosEstudantes([s]).filter((d) => !vistos.has(d.telefone));
    if (destinatariosDosEstudantes([s]).length === 0) semCelular++;
    dest.forEach((d) => vistos.add(d.telefone));
    const key = s.class_id || 'sem-turma';
    const g = porTurma.get(key) || { rotulo: nomeTurma.get(key) || s.class_name || 'Sem turma', dest: [] };
    g.dest.push(...dest);
    porTurma.set(key, g);
  }

  const todos = Array.from(porTurma.values()).flatMap((g) => g.dest);
  const total = todos.length;

  if (total <= WHATSAPP_POR_MINUTO) {
    return { total, partes: total ? [{ rotulo: 'Envio único', destinatarios: todos }] : [], escalonado: false, minutos: 0, semCelular };
  }

  let partes: ParteEnvio[];
  if (publico.targetType === 'multi' || publico.targetType === 'all') {
    partes = Array.from(porTurma.values())
      .filter((g) => g.dest.length > 0)
      .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR', { numeric: true }))
      .flatMap((g) => {
        const f = fatiar(g.dest, WHATSAPP_POR_MINUTO);
        return f.map((d, i) => ({ rotulo: f.length > 1 ? `${g.rotulo} (${i + 1}/${f.length})` : g.rotulo, destinatarios: d }));
      });
  } else {
    const f = fatiar(todos, WHATSAPP_POR_MINUTO);
    partes = f.map((d, i) => ({ rotulo: `Parte ${i + 1} de ${f.length}`, destinatarios: d }));
  }
  return { total, partes, escalonado: partes.length > 1, minutos: Math.max(0, partes.length - 1), semCelular };
}

export function horaTermino(minutos: number) {
  const d = new Date(Date.now() + minutos * 60000);
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export interface ResultadoWhatsAppMassa {
  ok: boolean;
  texto: string;
}

/** Envia seguindo o plano. Só chame depois que o comunicado foi gravado. */
export async function enviarWhatsAppMassa(params: {
  plano: PlanoWhatsApp;
  texto: string;
  origem: WhatsAppOrigem;
  organizationId?: string | null;
  announcementId?: string | null;
}): Promise<ResultadoWhatsAppMassa> {
  const { plano } = params;
  if (!plano.total) return { ok: false, texto: 'Nenhum responsável com celular cadastrado neste público.' };

  const [primeira, ...resto] = plano.partes;
  const r = await enviarWhatsApp({
    texto: params.texto,
    destinatarios: primeira.destinatarios,
    origem: params.origem,
    organizationId: params.organizationId,
    announcementId: params.announcementId,
  });
  if (r.error) return { ok: false, texto: r.error };

  const d = r.data!;
  const agora =
    d.enviados > 0 && d.falhas === 0 ? `${d.enviados} enviada(s)`
      : d.enviados > 0 ? `${d.enviados} enviada(s), ${d.falhas} com falha`
        : `${d.na_fila} na fila`;

  if (!resto.length) {
    if (d.enviados === 0 && d.na_fila === 0) return { ok: false, texto: 'O WhatsApp não aceitou o envio. Confira os números dos responsáveis.' };
    return { ok: true, texto: `WhatsApp: ${agora}.` };
  }

  if (!params.organizationId) {
    return { ok: false, texto: `WhatsApp: primeira parte ${agora}, mas a escola não foi identificada para agendar o resto. Envie de novo para as turmas que faltaram.` };
  }

  const { data, error } = await supabase.rpc('classium_whatsapp_agendar', {
    p_org: params.organizationId,
    p_texto: params.texto,
    p_origem: params.origem,
    p_announcement_id: params.announcementId || null,
    p_lotes: resto.map((p) => ({ rotulo: p.rotulo, destinatarios: p.destinatarios })),
    p_inicio_min: 1,
  });
  if (error || !data?.success) {
    return {
      ok: false,
      texto: `WhatsApp: primeira parte ${agora}. As outras ${resto.length} partes não foram agendadas: ${data?.error || 'tente de novo em instantes.'}`,
    };
  }
  return {
    ok: true,
    texto: `WhatsApp em ${plano.partes.length} partes: a primeira saiu agora (${agora}) e as outras saem uma por minuto até as ${horaTermino(resto.length)}. Acompanhe em Envios.`,
  };
}

/** Partes agendadas que já chegaram na hora (usado enquanto a tela de Comunicados está aberta). */
export async function processarWhatsAppAgendado() {
  const { data } = await supabase.rpc('classium_whatsapp_processar_agendados');
  return data as { success: boolean; processados: number } | null;
}

export interface GrupoAgendado {
  grupo_id: string;
  origem: string;
  texto: string;
  announcement_id?: string | null;
  partes: number;
  quantidade: number;
  enviadas: number;
  falhas: number;
  pendentes: number;
  canceladas: number;
  proxima?: string | null;
  termina_em?: string | null;
  criado_em: string;
}

export async function listarWhatsAppAgendado(orgId: string): Promise<GrupoAgendado[]> {
  const { data, error } = await supabase.rpc('classium_whatsapp_agendamentos', { p_org: orgId });
  if (error || !data?.success) return [];
  return data.items || [];
}

export async function cancelarWhatsAppAgendado(grupoId: string): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabase.rpc('classium_whatsapp_cancelar_agendamento', { p_grupo: grupoId });
  if (error || !data?.success) return { ok: false, error: data?.error || 'Não foi possível cancelar.' };
  return { ok: true };
}