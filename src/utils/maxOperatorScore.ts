import { SCORED_MACHINE_FIELDS } from './machineCategory';

/** Batas poin satu kategori mesin (sama dengan aturan di jendela Operator Point Rating System). */
export const MAX_POINT_PER_MACHINE = 3;

/**
 * Skor maksimal seorang operator = jumlah kategori mesin yang dinilai x poin maksimal per mesin.
 * Kategori: Lockstitch, Overlock, Flatseam, Special, Automate, Button Hole, Button Set = 7 x 3 = 21.
 * (MANUAL tidak dihitung: itu helper.)
 */
export const MAX_OPERATOR_SCORE: number = SCORED_MACHINE_FIELDS.length * MAX_POINT_PER_MACHINE;
