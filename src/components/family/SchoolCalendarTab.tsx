import { useEffect, useState } from 'react';
import { CalendarX2, Loader2 } from 'lucide-react';
import { EducaSharedCalendar } from '../common/EducaSharedCalendar';
import { usePlatform } from '../../context/PlatformContext';
import { supabase } from '../../lib/supabase';

/**
 * Portal da Família · Calendário escolar
 * Mostra o calendário da escola do filho selecionado (somente leitura).
 */
export function SchoolCalendarTab() {
  const { student, familyStudents, activeStudentId } = usePlatform() as any;
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      const activeId = activeStudentId || student?.id;
      const fromContext = (Array.isArray(familyStudents) ? familyStudents : []).find((s: any) => s?.id === activeId) || student;
      const ctxSchool = fromContext?.organization_id || fromContext?.school_id || fromContext?.schoolId;
      if (ctxSchool) {
        if (alive) {
          setSchoolId(ctxSchool);
          setLoading(false);
        }
        return;
      }
      // sem a escola no contexto: busca pelos filhos vinculados à conta
      const { data } = await supabase.rpc('classium_family_my_students');
      if (!alive) return;
      const kids: any[] = Array.isArray(data) ? data : [];
      const kid = kids.find((k) => (k.student_id || k.id) === activeId) || kids[0];
      setSchoolId(kid?.school_id || kid?.organization_id || null);
      setLoading(false);
    })().catch(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [activeStudentId, familyStudents, student]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-[14px] text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" /> Carregando o calendário…
      </div>
    );
  }

  if (!schoolId) {
    return (
      <div className="rounded-3xl border border-dashed border-[var(--border)] p-10 text-center">
        <CalendarX2 className="mx-auto h-10 w-10 text-[var(--text-muted)]" />
        <p className="mt-3 text-[15px] font-semibold text-[var(--text-heading)]">Nenhum estudante vinculado</p>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">Vincule seu filho em “Estudantes” para ver o calendário da escola dele.</p>
      </div>
    );
  }

  return (
    <div id="school-calendar-container" key={schoolId}>
      <EducaSharedCalendar role="family" selectedUnit={schoolId} />
    </div>
  );
}

export default SchoolCalendarTab;