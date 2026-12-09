import type { AttendanceStatus } from './models';

export interface AttendanceForStreak {
  fecha: string;
  estado: AttendanceStatus;
}

/** Cuenta faltas consecutivas por sesiones de clase, comenzando por la más reciente. */
export function countConsecutiveAbsences(records: AttendanceForStreak[]): number {
  const newestFirst = [...records].sort((a, b) => b.fecha.localeCompare(a.fecha));
  let count = 0;
  for (const record of newestFirst) {
    if (record.estado !== 'AUSENTE') break;
    count++;
  }
  return count;
}

export function requiresGuardianFollowUp(records: AttendanceForStreak[]): boolean {
  return countConsecutiveAbsences(records) >= 3;
}

export function hasMissedOneMonth(lastAttendanceDate: string | undefined, today = new Date()): boolean {
  if (!lastAttendanceDate) return false;
  const cutoff = new Date(today);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 1);
  return new Date(`${lastAttendanceDate}T00:00:00Z`) <= cutoff;
}
