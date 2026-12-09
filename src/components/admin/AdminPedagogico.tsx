import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { PedagogaReportsCenter } from './PedagogaReportsCenter';
import { pedagogicalReportsService } from '../../services/reports/pedagogicalReports.service';
import { activitiesService, ActivityRecord } from '../../services/activities/activities.service';
import { RealtimeService } from '../../services/RealtimeService';
import { TeacherSubstitutionsTab, SubstitutionBoard } from './TeacherSubstitutionsTab';
import { teacherSubstitutionsService } from '../../services/schedule/teacherSubstitutionsService';
import { 
  BookOpen, RefreshCw, Sparkles, BadgeCheck, X, 
  CheckCircle2, Clock, AlertTriangle, FileText, 
  UserCheck, Activity, School, PlusCircle, ShieldAlert,
  ChevronRight, Users, Info, Sparkle, Search, Download,
  Eye, FileDown, Layers, Filter, Check, ShieldCheck,
  CalendarDays
} from 'lucide-react';
import { ModuleHeader } from '../common/ModuleHeader';
import { ModulePills, ModuleTabItem } from '../common/ModulePills';
import { CategoryCard } from '../common/CategoryCard';
import { SyncStatusBar } from '../common/SyncStatusBar';
import { PedagogicalAbsenceRadarTab } from './PedagogicalAbsenceRadarTab';
import { RadarDisciplinarTab } from './RadarDisciplinarTab';
import { AtividadesProvasTab } from './AtividadesProvasTab';
import { isUuid, resolveOrgId } from '../../services/tenant';

export interface DisciplinaryStudent {
  id: string;
  name: string;
  grade: string;
  occurrencesCount: number;
  level: 'verde' | 'amarelo' | 'laranja' | 'vermelho' | 'roxo';
  colorHex: string;
  levelLabel: string;
  registrationCode?: string;
  monthlyEvolution?: { jan: number; fev: number; mar: number; abr: number; mai: number };
  actionsLog?: Array<{ date: string; title: string; type: string }>;
}

export interface ClassRadar {
  id?: string;
  grade: string;
  studentsCount: number;
  occurrencesCount: number;
  occurrencesPerStudent: number;
  trendPercentage: number;
  level: 'verde' | 'amarelo' | 'laranja' | 'vermelho' | 'roxo';
  colorHex?: string;
}

export interface AdminPedagogicoProps {
  organizationId?: string;
  schoolInfo?: any;
  currentUser?: any;
  profile?: any;
}

// Volume Color Rule:
// 1 a 5 advertências -> Verde (entra no Radar na 1ª advertência)
// 6 a 10 advertências -> Amarelo (#EAB308)
// 11 a 15 advertências -> Laranja (#F97316)
// 16 a 20 advertências -> Vermelho
// Acima de 20 advertências -> Roxo [Atenção Máxima]
export const getVolumeColorInfo = (count: number) => {
  if (count <= 5) {
    return {
      name: 'verde' as const,
      hex: '#22C55E',
      label: 'Faixa inicial (1-5 adv)',
      textClass: 'text-emerald-700',
      bgClass: 'bg-emerald-50',
      borderClass: 'border-emerald-200',
      badgeClass: 'bg-emerald-50 border-emerald-200',
      dotClass: 'bg-emerald-500'
    };
  }
  if (count <= 10) {
    return {
      name: 'amarelo' as const,
      hex: '#EAB308',
      label: 'Atenção Moderada (6-10 adv)',
      textClass: 'text-amber-700',
      bgClass: 'bg-amber-50',
      borderClass: 'border-amber-200',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      dotClass: 'bg-[var(--accent)]'
    };
  }
  if (count <= 15) {
    return {
      name: 'laranja' as const,
      hex: '#F97316',
      label: 'Alerta Disciplinar (11-15 adv)',
      textClass: 'text-orange-700',
      bgClass: 'bg-orange-50',
      borderClass: 'border-orange-200',
      badgeClass: 'bg-orange-50 border-orange-200',
      dotClass: 'bg-orange-500'
    };
  }
  if (count <= 20) {
    return {
      name: 'vermelho' as const,
      hex: '#DC2626',
      label: 'Crítico / Urgente (16-20 adv)',
      textClass: 'text-rose-700',
      bgClass: 'bg-rose-50',
      borderClass: 'border-rose-200',
      badgeClass: 'bg-rose-50 border-rose-200',
      dotClass: 'bg-rose-500'
    };
  }
  return {
    name: 'roxo' as const,
    hex: '#7C3AED',
    label: 'Atenção Máxima (>20 adv)',
    textClass: 'text-purple-700',
    bgClass: 'bg-purple-50',
    borderClass: 'border-purple-200',
    badgeClass: 'bg-purple-50 border-purple-200',
    dotClass: 'bg-purple-500'
  };
};

export function AdminPedagogico({ organizationId, schoolInfo, currentUser, profile }: AdminPedagogicoProps = {}) {
  // 1. Resolve active organization ID with strict multi-tenant isolation
  const [activeOrgId, setActiveOrgId] = useState<string>(
    organizationId || schoolInfo?.id || currentUser?.organization_id || currentUser?.organizationId || profile?.organization_id || ''
  );

  // escola do usuário logado (nunca uma escola de exemplo)
  useEffect(() => {
    if (isUuid(activeOrgId)) return;
    resolveOrgId().then((id) => id && setActiveOrgId(id));
  }, [activeOrgId]);

  const [loading, setLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Sub-aba ativa no Painel Pedagógico: Home, Radar Disciplinar, Radar Faltas, Relatórios, Atividades e Substituições
  const [activeTab, setActiveTab] = useState<'home' | 'radar' | 'radar-frequencia' | 'relatorios' | 'atividades' | 'substituicoes'>('home');
  const [pendingReportsCount, setPendingReportsCount] = useState<number>(0);
  const [totalReportsCount, setTotalReportsCount] = useState<number>(0);
  const [teachersCount, setTeachersCount] = useState<number>(0);
  const [studentsTotalCount, setStudentsTotalCount] = useState<number>(0);
  const [substitutionsSummary, setSubstitutionsSummary] = useState<{ total: number; confirmed: number; pending: number }>({
    total: 0,
    confirmed: 0,
    pending: 0
  });

  // DADOS DE ATIVIDADES PEDAGÓGICAS (CLASSIUM STUDIO)
  const [activitiesList, setActivitiesList] = useState<ActivityRecord[]>([]);
  const [loadingActivities, setLoadingActivities] = useState<boolean>(false);

  // Relógio do Sistema em Tempo Real
  const [currentTime, setCurrentTime] = useState<Date>(new Date());



  const [availableStudents, setAvailableStudents] = useState<any[]>([]);

  // DADOS DO RADAR PEDAGÓGICO
  const [disciplinaryList, setDisciplinaryList] = useState<DisciplinaryStudent[]>([]);

  // RADAR DAS TURMAS
  const [classRadarList, setClassRadarList] = useState<ClassRadar[]>([]);

  // Atualizador do Relógio em Tempo Real
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Formata data e hora para cabeçalho dinâmico (America/Sao_Paulo)
  const formattedClockDate = currentTime.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });
  const formattedClockTime = currentTime.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

  const getGreeting = () => {
    const hour = currentTime.getHours();
    if (hour < 12) return 'Bom dia, Gestor(a) Pedagógico(a)';
    if (hour < 18) return 'Boa tarde, Gestor(a) Pedagógico(a)';
    return 'Boa noite, Gestor(a) Pedagógico(a)';
  };

  // Carregar dados pedagógicos persistentes e isolados
  const loadPedagogicoData = useCallback(async () => {
    setLoading(true);
    try {
      if (!isUuid(activeOrgId)) return;

      // Dados da escola (estudantes, turmas e registros do Diário de Bordo do ano)
      try {
        let studentsQuery = supabase.from('students').select('*');
        let classesQuery = supabase.from('classes').select('*');
        let occurrencesQuery = supabase.from('occurrences').select('*').order('created_at', { ascending: false });

        if (activeOrgId) {
          studentsQuery = studentsQuery.eq('organization_id', activeOrgId);
          classesQuery = classesQuery.eq('organization_id', activeOrgId);
          occurrencesQuery = occurrencesQuery.eq('organization_id', activeOrgId);
        }

        const [stRes, clRes, occRes] = await Promise.all([
          studentsQuery.limit(5000),
          classesQuery.limit(1000),
          occurrencesQuery.limit(10000)
        ]);

        const dbStudents = stRes.data || [];
        const dbClasses = clRes.data || [];
        const dbOccurrences = occRes.data || [];

        setAvailableStudents(dbStudents);
        setStudentsTotalCount(dbStudents.length);


        // Recalculate local radar list to guarantee immediate reactive UI
        const occMap: Record<string, any[]> = {};
        const currentYear = new Date().getFullYear();
        dbOccurrences.forEach(occ => {
          const occYear = Number(occ.year) || new Date(occ.created_at).getFullYear();
          if (occ.is_positive || occYear !== currentYear || /cancelad/i.test(String(occ.status || ''))) return;
          if (occ.student_id) {
            if (!occMap[occ.student_id]) occMap[occ.student_id] = [];
            occMap[occ.student_id].push(occ);
          }
        });

        const localDisciplinary: DisciplinaryStudent[] = [];
        dbStudents.forEach(st => {
          const count = (occMap[st.id] || []).length;
          // entra no Radar a partir da 1ª advertência do ano
          if (count >= 1) {
            const colorInfo = getVolumeColorInfo(count);
            const targetClass = dbClasses.find(c => c.id === st.class_id);
            localDisciplinary.push({
              id: st.id,
              name: st.full_name || st.name || 'Estudante',
              grade: targetClass?.name || st.grade || 'Sem turma',
              occurrencesCount: count,
              level: colorInfo.name,
              colorHex: colorInfo.hex,
              levelLabel: colorInfo.label,
              registrationCode: st.registration_code || ''
            });
          }
        });

        localDisciplinary.sort((a, b) => b.occurrencesCount - a.occurrencesCount);
        setDisciplinaryList(localDisciplinary);

        // Recalculate class radar
        const targetClasses = dbClasses.length > 0 ? dbClasses : [];

        const localClassRadar: ClassRadar[] = targetClasses.map(c => {
          const classStudents = dbStudents.filter(s => s.class_id === c.id || s.grade === c.name || s.grade === c.grade);
          const classStudentIds = new Set(classStudents.map(s => s.id));
          const classOccs = dbOccurrences.filter(o => !o.is_positive && (Number(o.year) || new Date(o.created_at).getFullYear()) === currentYear && !/cancelad/i.test(String(o.status || '')) && (o.class_id === c.id || (o.student_id && classStudentIds.has(o.student_id))));
          const totalOccs = classOccs.length;
          const totalSts = Math.max(1, classStudents.length || 1);
          const colorInfo = getVolumeColorInfo(totalOccs);

          return {
            id: c.id,
            grade: c.name || c.grade || 'Turma',
            studentsCount: totalSts,
            occurrencesCount: totalOccs,
            occurrencesPerStudent: Number((totalOccs / totalSts).toFixed(2)),
            trendPercentage: 0,
            level: colorInfo.name,
            colorHex: colorInfo.hex
          };
        });

        localClassRadar.sort((a, b) => b.occurrencesCount - a.occurrencesCount);
        setClassRadarList(localClassRadar);
      } catch (err) {
        console.warn('[Pedagogico] Supabase direct query note:', err);
      }

      // Fetch pending reports count for Central de Relatórios badge
      try {
        const { reports } = await pedagogicalReportsService.getReports({
          organizationId: activeOrgId,
          status: 'all'
        });
        const reportsList = reports || [];
        const pending = reportsList.filter(r => r.status === 'pending_review' || r.status === 'em_revisao').length;
        setPendingReportsCount(pending);
        setTotalReportsCount(reportsList.length);
      } catch (err) {
        console.warn('[Pedagogico] Error loading reports count:', err);
      }

      // Load teachers count
      try {
        let teacherQuery = supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'teacher');
        
        if (activeOrgId) {
          teacherQuery = teacherQuery.eq('organization_id', activeOrgId);
        }

        const { count } = await teacherQuery;
        if (typeof count === 'number') {
          setTeachersCount(count);
        }
      } catch (tErr) {
        console.warn('[Pedagogico] Error loading teachers count:', tErr);
      }

      // Load Activities from Supabase / Express
      try {
        setLoadingActivities(true);
        const res = await activitiesService.getActivities(activeOrgId);
        if (res.success && res.activities) {
          setActivitiesList(res.activities);
        }
      } catch (actErr) {
        console.warn('[Pedagogico] Error loading activities:', actErr);
      } finally {
        setLoadingActivities(false);
      }

      // Quadros de substituição do ano (gravados na escola)
      try {
        setSubstitutionsSummary(await teacherSubstitutionsService.getSummary(activeOrgId));
      } catch (subErr) {
        console.warn('[Pedagogico] Error loading substitutions summary:', subErr);
      }

      setErrorMessage(null);
    } catch (e: any) {
      console.warn('[Pedagogico] Error loading backend data:', e);
      setErrorMessage(e?.message || 'Erro ao carregar dados pedagógicos.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId]);

  // Lifecycle Effect with Centralized Realtime & Event Subscriptions
  useEffect(() => {
    loadPedagogicoData();

    const realtimeService = RealtimeService.getInstance();
    const filter = activeOrgId ? `organization_id=eq.${activeOrgId}` : undefined;

    const unsubOccurrences = realtimeService.subscribe(
      `pedagogico_occurrences_${activeOrgId || 'global'}`,
      { table: 'occurrences', filter },
      () => loadPedagogicoData()
    );

    const unsubReports = realtimeService.subscribe(
      `pedagogico_reports_${activeOrgId || 'global'}`,
      { table: 'pedagogical_reports', filter },
      () => loadPedagogicoData()
    );

    const unsubStudents = realtimeService.subscribe(
      `pedagogico_students_${activeOrgId || 'global'}`,
      { table: 'students', filter },
      () => loadPedagogicoData()
    );

    const unsubClasses = realtimeService.subscribe(
      `pedagogico_classes_${activeOrgId || 'global'}`,
      { table: 'classes', filter },
      () => loadPedagogicoData()
    );

    const unsubActivities = realtimeService.subscribe(
      `pedagogico_activities_${activeOrgId || 'global'}`,
      { table: 'activities', filter },
      () => loadPedagogicoData()
    );

    const handleLocalSync = () => {
      loadPedagogicoData();
    };

    window.addEventListener('classium_pedagogico_updated', handleLocalSync);
    window.addEventListener('classium_occurrences_updated', handleLocalSync);
    window.addEventListener('classium_reports_updated', handleLocalSync);
    window.addEventListener('classium_activities_updated', handleLocalSync);
    window.addEventListener('classium_substitutions_updated', handleLocalSync);

    return () => {
      unsubOccurrences();
      unsubReports();
      unsubStudents();
      unsubClasses();
      unsubActivities();
      window.removeEventListener('classium_pedagogico_updated', handleLocalSync);
      window.removeEventListener('classium_occurrences_updated', handleLocalSync);
      window.removeEventListener('classium_reports_updated', handleLocalSync);
      window.removeEventListener('classium_activities_updated', handleLocalSync);
      window.removeEventListener('classium_substitutions_updated', handleLocalSync);
    };
  }, [activeOrgId, loadPedagogicoData]);

  // Dynamic Calculated Metrics for Main Dashboard
  const radarCriticalCount = useMemo(() => {
    return disciplinaryList.length;
  }, [disciplinaryList]);

  return (
    <div className="space-y-6 text-left animate-fade-in pb-12 font-sans">
      
      {/* CABEÇALHO UNIFICADO COM SAUDAÇÃO E STATUS MULTI-TENANT */}
      <ModuleHeader
        icon={BookOpen}
        moduleTag="CENTRAL DA GESTÃO PEDAGÓGICA • CLASSIUM"
        title={getGreeting()}
        description="Convivência, faltas, relatórios, atividades e substituições de professores em um só lugar."
        variant="gestor"
        actionButtons={
          <div className="flex items-center gap-2">
            <button
              onClick={() => loadPedagogicoData()}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border transition-all hover:brightness-110"
              style={{ borderColor: 'var(--sidebar-border)', background: 'var(--sidebar-bg-hover)', color: 'var(--sidebar-fg)' }}
              title="Atualizar"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        }
      />

      {/* FEEDBACK MESSAGES */}
      {errorMessage && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button onClick={() => setErrorMessage(null)} className="text-rose-600 hover:text-rose-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage(null)} className="text-emerald-600 hover:text-emerald-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* NAVEGAÇÃO DE SUB-ABAS PEDAGÓGICAS (PILLS) */}
      <ModulePills
        tabs={[
          { id: 'home', label: 'Painel Geral', icon: Sparkles },
          { 
            id: 'radar', 
            label: 'Radar Disciplinar', 
            icon: Activity, 
            badge: radarCriticalCount > 0 ? `${radarCriticalCount} no Radar` : null, 
            badgeColor: 'bg-amber-100 text-amber-900 border-amber-300' 
          },
          {
            id: 'radar-frequencia',
            label: 'Radar de Faltas e Ausências',
            icon: CalendarDays,
            badge: 'Assiduidade',
            badgeColor: 'bg-[var(--accent-soft)] text-[var(--text-heading)] border-[var(--border)]'
          },
          { 
            id: 'relatorios', 
            label: 'Central de Relatórios', 
            icon: FileText, 
            badge: pendingReportsCount > 0 ? `${pendingReportsCount} Pendentes` : `${totalReportsCount} Registrados`, 
            badgeColor: pendingReportsCount > 0 ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-[var(--bg-card-alt)] text-[var(--text-body)] border-[var(--border)]' 
          },
          {
            id: 'atividades',
            label: 'Atividades e Provas',
            icon: BookOpen,
            badge: activitiesList.filter((a: any) => a.review_status === 'enviada').length > 0 ? `${activitiesList.filter((a: any) => a.review_status === 'enviada').length} para analisar` : null,
            badgeColor: 'bg-[var(--accent-soft)] text-[var(--text-heading)] border-[var(--border)]'
          },
          {
            id: 'substituicoes',
            label: 'Substituição de Professores',
            icon: Users,
            badge: substitutionsSummary.total > 0 ? `${substitutionsSummary.total} ${substitutionsSummary.total === 1 ? 'Quadro' : 'Quadros'}` : 'Cobertura',
            badgeColor: 'bg-cyan-100 text-cyan-900 border-cyan-300'
          }
        ]}
        activeTab={activeTab}
        onChange={(tabId) => setActiveTab(tabId as any)}
      />

      {/* ========================================================= */}
      {/* ABA 1:  PAINEL GERAL (CARDS DE RESUMO E ACESSO RÁPIDO)   */}
      {/* ========================================================= */}
      {activeTab === 'home' && (
        <div className="space-y-6">
          
          {/* CARDS DE DESTAQUE PEDAGÓGICO (5 ÁREAS PRINCIPAIS) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            <CategoryCard
              title="Radar Disciplinar"
              description="Estudantes e turmas por volume de advertências do Diário de Bordo, com filtros por turno, turma e período."
              tag="CONVIVÊNCIA"
              icon={Activity}
              categoryColor="amber"
              metricLabel="Estudantes no Radar"
              statusBadge={`${disciplinaryList.length} Estudantes`}
              onClick={() => setActiveTab('radar')}
              showChevron
            />

            <CategoryCard
              title="Radar de Faltas e Ausências"
              description="Monitoramento preventivo de assiduidade nos marcos de 16, 32, 48 e 54 faltas com busca ativa."
              tag="ASSIDUIDADE ESCOLAR"
              icon={CalendarDays}
              categoryColor="blue"
              metricLabel="Acompanhamento Ativo"
              statusBadge="Marcos 16 • 32 • 48 • 54"
              onClick={() => setActiveTab('radar-frequencia')}
              showChevron
            />

            <CategoryCard
              title="Central de Relatórios"
              description="Relatórios e pareceres dos professores para revisar, homologar e assinar."
              tag="HOMOLOGAÇÃO OFICIAL"
              icon={FileText}
              categoryColor="emerald"
              metricLabel="Status de Homologação"
              statusBadge={`${pendingReportsCount} Pendentes • ${Math.max(0, totalReportsCount - pendingReportsCount)} Homologados`}
              onClick={() => setActiveTab('relatorios')}
              showChevron
            />

            <CategoryCard
              title="Atividades e Provas"
              description="Atividades e provas enviadas pelos professores para análise, aprovação ou ajustes."
              tag="CLASSIUM STUDIO"
              icon={BookOpen}
              categoryColor="indigo"
              metricLabel="Atividades cadastradas"
              statusBadge={`${activitiesList.filter((a: any) => a.review_status === 'enviada').length} aguardando análise • ${activitiesList.filter((a: any) => a.review_status === 'aprovada').length} aprovadas`}
              onClick={() => setActiveTab('atividades')}
              showChevron
            />

            <CategoryCard
              title="Substituição de Professores"
              description="Gestão unificada de disponibilidade docente, projetos, aulas residuais e quadros de substituição."
              tag="COBERTURA DE AULAS"
              icon={Users}
              categoryColor="cyan"
              metricLabel="Quadros de Substituição"
              statusBadge={
                substitutionsSummary.total > 0
                  ? `${substitutionsSummary.confirmed} Confirmados • ${substitutionsSummary.pending} Pendentes`
                  : 'Nenhum Quadro Ativo'
              }
              onClick={() => setActiveTab('substituicoes')}
              showChevron
            />
          </div>

          {/* PAINEL DE VISÃO GERAL DAS ESCALAS DO RADAR */}
          <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl md:rounded-3xl p-6 shadow-sm">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-heading)] mb-3 flex items-center gap-2">
              <Info className="w-4 h-4 text-[var(--text-heading)]" />
              Faixas do Radar Disciplinar (advertências no período)
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center text-xs">
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                <div className="font-mono font-semibold text-emerald-800 text-sm">1 a 5</div>
                <div className="text-[11px] text-emerald-900 font-bold mt-0.5">Verde</div>
                <div className="text-[10px] text-[var(--text-body)] mt-1">Faixa inicial · entra no Radar na 1ª</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
                <div className="font-mono font-semibold text-amber-800 text-sm">6 a 10</div>
                <div className="text-[11px] text-amber-900 font-bold mt-0.5">Amarelo</div>
                <div className="text-[10px] text-[var(--text-body)] mt-1">Atenção Moderada</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-orange-50 border border-orange-200">
                <div className="font-mono font-semibold text-orange-800 text-sm">11 a 15</div>
                <div className="text-[11px] text-orange-900 font-bold mt-0.5">Laranja</div>
                <div className="text-[10px] text-[var(--text-body)] mt-1">Alerta Disciplinar</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200">
                <div className="font-mono font-semibold text-rose-800 text-sm">16 a 20</div>
                <div className="text-[11px] text-rose-900 font-bold mt-0.5">Vermelho (#DC2626)</div>
                <div className="text-[10px] text-[var(--text-body)] mt-1">Crítico / Urgente</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-purple-50 border border-purple-200">
                <div className="font-mono font-semibold text-purple-800 text-sm">&gt; 20</div>
                <div className="text-[11px] text-purple-900 font-bold mt-0.5">Roxo (#7C3AED)</div>
                <div className="text-[10px] text-[var(--text-body)] mt-1">Atenção Máxima</div>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* ========================================================= */}
      {/* ABA 5:  SUBSTITUIÇÕES DE PROFESSORES                      */}
      {/* ========================================================= */}
      {activeTab === 'substituicoes' && (
        <TeacherSubstitutionsTab organizationId={activeOrgId} />
      )}

      {/* ========================================================= */}
      {/* ABA 2:  RADAR DISCIPLINAR                                 */}
      {/* ========================================================= */}
      {activeTab === 'radar' && <RadarDisciplinarTab organizationId={activeOrgId || undefined} />}

      {/* ========================================================= */}
      {/* ABA:  RADAR DE FALTAS E AUSÊNCIAS (FREQUÊNCIA ESCOLAR)   */}
      {/* ========================================================= */}
      {activeTab === 'radar-frequencia' && (
        <PedagogicalAbsenceRadarTab 
          organizationId={activeOrgId} 
          academicYear={new Date().getFullYear()}
          schoolName={schoolInfo?.trade_name || schoolInfo?.name || ''}
        />
      )}

      {/* ========================================================= */}
      {/* ABA 3:  CENTRAL DE RELATÓRIOS & PARECERES PEDAGÓGICOS   */}
      {/* ========================================================= */}
      {activeTab === 'relatorios' && (
        <PedagogaReportsCenter
          organizationId={activeOrgId}
          currentUser={currentUser}
          profile={profile}
        />
      )}

      {/* ABA 4: ATIVIDADES E PROVAS — enviadas pelos professores para análise */}
      {activeTab === 'atividades' && <AtividadesProvasTab organizationId={activeOrgId} />}

      {/* FOOTER INFORMATIVO MULTI-TENANT */}
      <SyncStatusBar
        text="Os dados se atualizam sozinhos quando professores registram algo."
        badgeText="Atualizado"
        onRefresh={() => loadPedagogicoData()}
        isLoading={loading}
      />

    </div>
  );
}