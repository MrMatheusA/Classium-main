import { ArrowUpRight, BookOpen, NotebookPen, Star, Users } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, cx } from './ui/kit';
import { ModuleHeader } from './ui/ModuleParts';

export interface TeacherClassData {
  id: string;
  class_id?: string;
  name?: string;
  class_name?: string;
  subject?: string;
  subject_name?: string;
  studentsCount?: number;
  students_count?: number;
  room?: string;
  shift?: string;
  is_main?: boolean;
  isMain?: boolean;
  isReference?: boolean;
  students?: any[];
}

interface ClassesTabProps {
  classes?: TeacherClassData[];
  onSelectClass: (classId: string) => void;
  onSelectTab: (tabId: string) => void;
  selectedClass: string;
  substitutionInfo?: { className: string; shift: string; room: string } | null;
}

function shiftLabel(shift?: string) {
  const s = (shift || '').toLowerCase();
  if (s.includes('mat') || s.includes('manh')) return 'Manhã';
  if (s.includes('vesp') || s.includes('tard')) return 'Tarde';
  if (s.includes('not') || s.includes('noit')) return 'Noite';
  if (s.includes('int')) return 'Integral';
  return shift || '';
}

/**
 * Portal Docente · Minhas turmas
 * Só dados reais: as turmas em que o professor foi vinculado (em Funcionários ou em Turmas),
 * com a turma de referência primeiro e em destaque.
 */
export function ClassesTab({ classes = [], onSelectClass, onSelectTab, selectedClass, substitutionInfo }: ClassesTabProps) {
  const list = (classes || [])
    .filter(Boolean)
    .map((c) => ({
      id: c.class_id || c.id,
      name: c.class_name || c.name || 'Turma',
      subject: c.subject_name || c.subject || '',
      studentsCount: typeof c.students_count === 'number' ? c.students_count : typeof c.studentsCount === 'number' ? c.studentsCount : (c.students || []).length,
      room: c.room || '',
      shift: shiftLabel(c.shift),
      isReference: Boolean(c.isReference || c.is_main || c.isMain),
    }))
    .filter((c) => c.id)
    .sort((a, b) => Number(b.isReference) - Number(a.isReference) || a.name.localeCompare(b.name, 'pt-BR'));

  const totalStudents = list.reduce((acc, c) => acc + c.studentsCount, 0);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 pb-12 text-left">
      <ModuleHeader
        icon={Users}
        title="Minhas turmas"
        text={
          list.length === 0
            ? 'As turmas em que você dá aula aparecem aqui.'
            : `${list.length} ${list.length === 1 ? 'turma' : 'turmas'} · ${totalStudents} ${totalStudents === 1 ? 'estudante' : 'estudantes'}`
        }
      />

      {substitutionInfo && (
        <Alert tone="info">
          Você está substituindo em <strong>{substitutionInfo.className}</strong>
          {substitutionInfo.room ? ` · ${substitutionInfo.room}` : ''}. Os registros do diário vão para a coordenação e para o professor da turma.
        </Alert>
      )}

      {list.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Nenhuma turma vinculada"
          text="Peça à coordenação para vincular você às suas turmas em Funcionários (no painel da gestão)."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => {
            const active = selectedClass === c.id;
            return (
              <Card
                key={c.id}
                className={cx('flex flex-col gap-4 transition-shadow', active && 'ring-2 ring-[var(--accent)]', c.isReference && 'border-[var(--accent)]')}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                      <BookOpen className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate font-serif text-[20px] font-semibold leading-tight text-[var(--text-heading)]">{c.name}</h3>
                      <p className="truncate text-[13px] text-[var(--text-muted)]">{[c.subject, c.shift, c.room].filter(Boolean).join(' · ') || 'Turma'}</p>
                    </div>
                  </div>
                  {c.isReference && (
                    <Badge tone="accent">
                      <span className="inline-flex items-center gap-1">
                        <Star className="h-3 w-3" /> Referência
                      </span>
                    </Badge>
                  )}
                </div>

                <div className="rounded-2xl bg-[var(--bg-card-alt)] px-4 py-3">
                  <p className="text-[12px] text-[var(--text-muted)]">Estudantes</p>
                  <p className="font-serif text-[24px] font-semibold tabular-nums text-[var(--text-heading)]">{c.studentsCount}</p>
                </div>

                <div className="mt-auto flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={ArrowUpRight}
                    className="flex-1"
                    onClick={() => {
                      onSelectClass(c.id);
                      onSelectTab('seating');
                    }}
                  >
                    Mapa da sala
                  </Button>
                  <Button
                    size="sm"
                    icon={NotebookPen}
                    className="flex-1"
                    onClick={() => {
                      onSelectClass(c.id);
                      onSelectTab('occurrences');
                    }}
                  >
                    Diário de bordo
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}