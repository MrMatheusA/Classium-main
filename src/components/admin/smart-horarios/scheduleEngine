/**
 * Montar Horário · motor da grade (sem dependências de tela)
 *
 * - generateSchedule: distribui as aulas de cada turma nos horários livres, sem
 *   colocar o mesmo professor em duas turmas ao mesmo tempo, respeitando os horários
 *   bloqueados e o tempo pedagógico de cada professor, o limite de aulas por dia e
 *   espalhando cada disciplina ao longo da semana.
 * - findConflicts: aponta choques e o que ainda falta, a qualquer momento.
 */

export interface EngineSlot {
  period: number; // número da aula (1, 2, 3…)
  start: string; // HH:MM
  end: string; // HH:MM
  label: string;
}

export interface SubjectLoad {
  id: string;
  subject: string;
  weekly: number;
  teacherId: string; // '' = sem professor definido
}

export interface GridCell {
  subject: string;
  teacherId: string;
  locked?: boolean;
}

/** classId → "dia-aula" → aula */
export type Allocations = Record<string, Record<string, GridCell>>;

export interface TeacherRules {
  blocked: string[]; // "dia-aula" em que o professor não pode
  tp: string[]; // "dia-aula" reservados para tempo pedagógico
  maxPerDay: number; // 0 = sem limite
}

export interface UnplacedLesson {
  classId: string;
  subject: string;
  teacherId: string;
  missing: number;
}

export interface Conflict {
  level: 'danger' | 'warning' | 'info';
  classId?: string;
  teacherId?: string;
  key?: string;
  message: string;
}

export const DAY_NAMES = ['', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export const cellKey = (day: number, period: number) => `${day}-${period}`;
export const parseKey = (key: string) => {
  const [d, p] = key.split('-').map(Number);
  return { day: d, period: p };
};

/** "6º Ano A" → "6A", "EF61C" → "EF61C", "1ª Série EM B" → "1EMB" */
export function defaultClassAbbr(name: string, code?: string | null): string {
  if (code && code.trim()) return code.trim().toUpperCase().slice(0, 8);
  const n = (name || '').trim();
  if (/^[A-Z0-9]{2,8}$/.test(n.replace(/\s/g, ''))) return n.replace(/\s/g, '');
  const cleaned = n
    .replace(/[ºª°]/g, '')
    .replace(/\b(ano|série|serie|turma)\b/gi, ' ')
    .replace(/\bensino\s+m[eé]dio\b/gi, 'EM')
    .replace(/\bfundamental\b/gi, 'EF')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (/^\d+$/.test(w) ? w : w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase()))
    .join('');
  return (cleaned || n.slice(0, 6)).slice(0, 8);
}

const SUBJECT_TAGS: Record<string, string> = {
  portugues: 'PORT', matematica: 'MAT', geografia: 'GEO', historia: 'HIST', ingles: 'ING', espanhol: 'ESP',
  artes: 'ARTE', arte: 'ARTE', 'educacao fisica': 'ED.F', 'ensino religioso': 'E.REL', ciencias: 'CIÊN',
  fisica: 'FÍS', quimica: 'QUÍM', biologia: 'BIO', filosofia: 'FILO', sociologia: 'SOC', literatura: 'LIT',
  redacao: 'RED', informatica: 'INFO', robotica: 'ROB', 'projeto de vida': 'P.VIDA',
};

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function defaultSubjectAbbr(subject: string): string {
  const k = norm(subject);
  if (SUBJECT_TAGS[k]) return SUBJECT_TAGS[k];
  const words = subject.trim().split(/\s+/).filter((w) => w.length > 2);
  if (words.length >= 2) return words.map((w) => w[0].toUpperCase()).join('.').slice(0, 6);
  return subject.trim().slice(0, 4).toUpperCase();
}

function teacherAvailable(rules: TeacherRules | undefined, key: string) {
  if (!rules) return true;
  return !rules.blocked.includes(key) && !rules.tp.includes(key);
}

/** Gera a grade. keepExisting = mantém as aulas já colocadas e só completa o que falta. */
export function generateSchedule(params: {
  classIds: string[];
  loads: Record<string, SubjectLoad[]>;
  slots: EngineSlot[];
  days: number[];
  teacherRules: Record<string, TeacherRules>;
  existing?: Allocations;
  keepExisting?: boolean;
}): { allocations: Allocations; unplaced: UnplacedLesson[] } {
  const { classIds, loads, slots, days, teacherRules } = params;
  const allocations: Allocations = {};
  const teacherBusy = new Map<string, Set<string>>();
  const teacherDay = new Map<string, Map<number, number>>();
  const subjDay = new Map<string, number>(); // classId|subject|day → n

  const markTeacher = (t: string, key: string) => {
    if (!t) return;
    if (!teacherBusy.has(t)) teacherBusy.set(t, new Set());
    teacherBusy.get(t)!.add(key);
    const { day } = parseKey(key);
    if (!teacherDay.has(t)) teacherDay.set(t, new Map());
    const m = teacherDay.get(t)!;
    m.set(day, (m.get(day) || 0) + 1);
  };
  const markSubj = (c: string, s: string, day: number) => {
    const k = `${c}|${norm(s)}|${day}`;
    subjDay.set(k, (subjDay.get(k) || 0) + 1);
  };

  // aulas que ficam (travadas ou "completar")
  for (const c of classIds) {
    allocations[c] = {};
    const ex = params.existing?.[c] || {};
    for (const [key, cell] of Object.entries(ex)) {
      if (!cell?.subject) continue;
      if (params.keepExisting || cell.locked) {
        allocations[c][key] = { ...cell };
        markTeacher(cell.teacherId, key);
        markSubj(c, cell.subject, parseKey(key).day);
      }
    }
  }

  // lista de aulas a colocar
  type Lesson = { classId: string; subject: string; teacherId: string; weekly: number };
  const lessons: Lesson[] = [];
  for (const c of classIds) {
    for (const l of loads[c] || []) {
      if (!l.subject?.trim() || !(l.weekly > 0)) continue;
      const already = Object.values(allocations[c]).filter((x) => norm(x.subject) === norm(l.subject) && (x.teacherId || '') === (l.teacherId || '')).length;
      for (let i = already; i < l.weekly; i++) lessons.push({ classId: c, subject: l.subject, teacherId: l.teacherId || '', weekly: l.weekly });
    }
  }

  const totalSlots = slots.length * days.length;
  const freeSlotsOfTeacher = (t: string) => {
    if (!t) return totalSlots;
    const r = teacherRules[t];
    return totalSlots - (r ? r.blocked.length + r.tp.length : 0);
  };
  const teacherLoad = new Map<string, number>();
  lessons.forEach((l) => l.teacherId && teacherLoad.set(l.teacherId, (teacherLoad.get(l.teacherId) || 0) + 1));

  // os mais difíceis primeiro: professor com menos folga, disciplina com mais aulas
  lessons.sort((a, b) => {
    const fa = freeSlotsOfTeacher(a.teacherId) - (teacherLoad.get(a.teacherId) || 0);
    const fb = freeSlotsOfTeacher(b.teacherId) - (teacherLoad.get(b.teacherId) || 0);
    if (fa !== fb) return fa - fb;
    if (a.weekly !== b.weekly) return b.weekly - a.weekly;
    return a.classId.localeCompare(b.classId) || a.subject.localeCompare(b.subject);
  });

  const unplacedMap = new Map<string, UnplacedLesson>();

  const tryPlace = (lesson: Lesson, perDayLimit: number): boolean => {
    const c = lesson.classId;
    const t = lesson.teacherId;
    const rules = t ? teacherRules[t] : undefined;
    // dias com menos aulas desta disciplina primeiro (espalha na semana)
    const orderedDays = [...days].sort((d1, d2) => {
      const a = subjDay.get(`${c}|${norm(lesson.subject)}|${d1}`) || 0;
      const b = subjDay.get(`${c}|${norm(lesson.subject)}|${d2}`) || 0;
      if (a !== b) return a - b;
      const ta = t ? teacherDay.get(t)?.get(d1) || 0 : 0;
      const tb = t ? teacherDay.get(t)?.get(d2) || 0 : 0;
      return ta - tb || d1 - d2;
    });
    for (const day of orderedDays) {
      if ((subjDay.get(`${c}|${norm(lesson.subject)}|${day}`) || 0) >= perDayLimit) continue;
      if (t && rules?.maxPerDay && (teacherDay.get(t)?.get(day) || 0) >= rules.maxPerDay) continue;
      for (const s of slots) {
        const key = cellKey(day, s.period);
        if (allocations[c][key]) continue;
        if (t && teacherBusy.get(t)?.has(key)) continue;
        if (t && !teacherAvailable(rules, key)) continue;
        allocations[c][key] = { subject: lesson.subject, teacherId: t };
        markTeacher(t, key);
        markSubj(c, lesson.subject, day);
        return true;
      }
    }
    return false;
  };

  const unmarkTeacher = (t: string, key: string) => {
    if (!t) return;
    teacherBusy.get(t)?.delete(key);
    const { day } = parseKey(key);
    const m = teacherDay.get(t);
    if (m) m.set(day, Math.max(0, (m.get(day) || 0) - 1));
  };
  const canTeacher = (t: string, key: string) => {
    if (!t) return true;
    if (teacherBusy.get(t)?.has(key)) return false;
    const r = teacherRules[t];
    if (!teacherAvailable(r, key)) return false;
    if (r?.maxPerDay && (teacherDay.get(t)?.get(parseKey(key).day) || 0) >= r.maxPerDay) return false;
    return true;
  };

  /** troca: abre espaço movendo outra aula da mesma turma para um horário vazio */
  const tryRepair = (lesson: Lesson): boolean => {
    const c = lesson.classId;
    const t = lesson.teacherId;
    const allKeys = days.flatMap((d) => slots.map((s) => cellKey(d, s.period)));
    const empty = allKeys.filter((k) => !allocations[c][k]);
    for (const e of empty) {
      for (const k of allKeys) {
        const y = allocations[c][k];
        if (!y || y.locked) continue;
        if (!canTeacher(t, k) && !(y.teacherId === t)) continue;
        // move Y de k para e
        unmarkTeacher(y.teacherId, k);
        if (!canTeacher(y.teacherId, e)) {
          markTeacher(y.teacherId, k);
          continue;
        }
        if (t && t !== y.teacherId && !canTeacher(t, k)) {
          markTeacher(y.teacherId, k);
          continue;
        }
        allocations[c][e] = y;
        markTeacher(y.teacherId, e);
        markSubj(c, y.subject, parseKey(e).day);
        allocations[c][k] = { subject: lesson.subject, teacherId: t };
        markTeacher(t, k);
        markSubj(c, lesson.subject, parseKey(k).day);
        return true;
      }
    }
    return false;
  };

  for (const lesson of lessons) {
    const base = Math.max(1, Math.ceil(lesson.weekly / Math.max(1, days.length)));
    if (tryPlace(lesson, base) || tryPlace(lesson, base + 1) || tryPlace(lesson, slots.length) || tryRepair(lesson)) continue;
    const k = `${lesson.classId}|${lesson.subject}|${lesson.teacherId}`;
    const u = unplacedMap.get(k) || { classId: lesson.classId, subject: lesson.subject, teacherId: lesson.teacherId, missing: 0 };
    u.missing++;
    unplacedMap.set(k, u);
  }

  return { allocations, unplaced: [...unplacedMap.values()] };
}

/** Choques e pendências da grade atual */
export function findConflicts(params: {
  classIds: string[];
  allocations: Allocations;
  loads: Record<string, SubjectLoad[]>;
  teacherRules: Record<string, TeacherRules>;
  className: (id: string) => string;
  teacherName: (id: string) => string;
  slotLabel: (key: string) => string;
}): Conflict[] {
  const { classIds, allocations, loads, teacherRules, className, teacherName, slotLabel } = params;
  const out: Conflict[] = [];
  const byTeacherKey = new Map<string, string[]>();
  const teacherDayCount = new Map<string, number>();

  for (const c of classIds) {
    for (const [key, cell] of Object.entries(allocations[c] || {})) {
      if (!cell?.teacherId) continue;
      const k = `${cell.teacherId}|${key}`;
      byTeacherKey.set(k, [...(byTeacherKey.get(k) || []), c]);
      const dk = `${cell.teacherId}|${parseKey(key).day}`;
      teacherDayCount.set(dk, (teacherDayCount.get(dk) || 0) + 1);
      const r = teacherRules[cell.teacherId];
      if (r?.blocked.includes(key)) {
        out.push({ level: 'warning', classId: c, teacherId: cell.teacherId, key, message: `${teacherName(cell.teacherId)} não pode em ${slotLabel(key)} e está em ${className(c)}.` });
      } else if (r?.tp.includes(key)) {
        out.push({ level: 'warning', classId: c, teacherId: cell.teacherId, key, message: `${slotLabel(key)} é tempo pedagógico de ${teacherName(cell.teacherId)}, mas tem aula em ${className(c)}.` });
      }
    }
  }

  byTeacherKey.forEach((cls, k) => {
    if (cls.length < 2) return;
    const [t, key] = [k.split('|')[0], k.split('|')[1]];
    out.push({ level: 'danger', teacherId: t, key, message: `${teacherName(t)} está em ${cls.map(className).join(' e ')} ao mesmo tempo (${slotLabel(key)}).` });
  });

  teacherDayCount.forEach((n, dk) => {
    const [t, d] = dk.split('|');
    const max = teacherRules[t]?.maxPerDay || 0;
    if (max && n > max) out.push({ level: 'warning', teacherId: t, message: `${teacherName(t)} tem ${n} aulas na ${DAY_NAMES[Number(d)].toLowerCase()} (limite ${max}).` });
  });

  for (const c of classIds) {
    for (const l of loads[c] || []) {
      if (!l.subject?.trim() || !(l.weekly > 0)) continue;
      const placed = Object.values(allocations[c] || {}).filter((x) => norm(x.subject) === norm(l.subject)).length;
      if (placed < l.weekly) out.push({ level: 'info', classId: c, message: `${className(c)}: ${l.subject} tem ${placed} de ${l.weekly} aulas na grade.` });
      else if (placed > l.weekly) out.push({ level: 'info', classId: c, message: `${className(c)}: ${l.subject} tem ${placed} aulas (o planejado é ${l.weekly}).` });
    }
  }

  const rank = { danger: 0, warning: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}