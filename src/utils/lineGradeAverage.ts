import { Operator } from '../types';
import { getGradeFromTotalPoints, getOperatorTotalPoints } from './ieCalculations';

/**
 * Rata-rata poin grade operator per line (Average Line Operator Grade Point).
 *
 * Definisi:
 *  - Poin tiap operator = getOperatorTotalPoints (total poin seluruh mesin, sama dengan penentu grade di Skill Matrix).
 *  - Rata-rata = jumlah poin / jumlah operator pada line itu.
 *  - Satu orang dihitung sekali (per NIK); operator RESIGNED tidak dihitung.
 *  - Grade rata-rata ditentukan dari rata-rata yang dibulatkan, dengan batas grade yang sama
 *    (S > 13, A 8-13, B 4-7, C 1-3, Helper 0).
 */

/** true = Helper (poin 0) ikut dihitung sebagai 0 poin; false = Helper dikeluarkan dari rata-rata. */
export const INCLUDE_HELPER_IN_LINE_AVERAGE = true;

export interface LineGradeAverage {
  average: number; // rata-rata poin (belum dibulatkan)
  operatorCount: number; // jumlah operator yang dihitung
  gradeLetter: string; // S / A / B / C / H
  gradeLabel: string; // "Grade A" dst.
  cssBadge: string;
}

/** Grade (huruf + gaya badge) untuk sebuah rata-rata poin; rata-rata dibulatkan dulu. */
export function describeLineAverage(average: number): { gradeLetter: string; gradeLabel: string; cssBadge: string } {
  const grade = getGradeFromTotalPoints(Math.round(average), !(average > 0));
  return { gradeLetter: grade.letter, gradeLabel: grade.label, cssBadge: grade.cssBadge };
}

export function calcLineAverageGradePoints(operators: Operator[]): LineGradeAverage {
  const perNik = new Map<string, number>();

  (operators || []).forEach((op) => {
    if (String(op.status || '').toUpperCase() === 'RESIGNED') return;
    const key = String(op.nik || op.id || '').trim();
    if (!key) return;
    const pts = getOperatorTotalPoints(op);
    if (!INCLUDE_HELPER_IN_LINE_AVERAGE && pts <= 0) return;
    perNik.set(key, Math.max(perNik.get(key) ?? 0, pts));
  });

  const count = perNik.size;
  let sum = 0;
  perNik.forEach((p) => { sum += p; });
  const average = count > 0 ? sum / count : 0;

  return { average, operatorCount: count, ...describeLineAverage(average) };
}
