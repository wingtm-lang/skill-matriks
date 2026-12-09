import { Operator } from '../types';
import { MachineColumnType, getOperatorActiveMachineColumn, parseFlexibleDate } from './ieCalculations';

/**
 * ============================================================================
 * CURRENT OPERATION (terisolasi)
 * ============================================================================
 * Modul ini hanya membaca baris data MENTAH dan menghasilkan satu "snapshot" per NIK:
 * record dengan TANGGAL PALING AKHIR pada bulan yang dipilih (bukan data peak).
 *
 * Isolasi:
 *  - Tidak mengubah objek Operator, tidak dipakai oleh perhitungan poin, grade, total,
 *    jumlah multi-skill, filter, maupun ranking. Semua itu tetap memakai logika lama (peak).
 *  - Hasilnya HANYA dipakai untuk: teks kolom Current Operation dan penanda warna mesin aktif.
 *    Angka poin pada penanda mengikuti peak, kecuali CURRENT_OP_SHOW_LAST_RECORD_POINTS = true.
 *
 * Aturan pemilihan record per NIK:
 *  1. Dari semua baris bertanggal pada bulan & tahun terpilih, ambil yang tanggalnya paling akhir.
 *     Tanggal sama: baris yang muncul paling akhir di data menang.
 *  2. Jika NIK tidak punya baris di bulan itu, pakai baris terakhir sebelum bulan itu
 *     (fromSelectedMonth = false). Baris setelah bulan terpilih diabaikan.
 *  3. Baris tanpa process, mesin, maupun kategori mesin dilewati (tidak bisa jadi operasi aktif).
 * ============================================================================
 */

/**
 * false (aktif) = penanda mesin aktif menampilkan poin PEAK (sama dengan yang dipakai total poin),
 *                 hanya penempatan penanda dan teks Current Operation yang mengikuti record terakhir.
 *                 Angka di semua kolom mesin sehingga selalu sama dengan total.
 * true          = penanda menampilkan poin dari record terakhir (bisa lebih rendah dari peak,
 *                 sehingga jumlah kolom bisa berbeda dari total poin).
 */
export const CURRENT_OP_SHOW_LAST_RECORD_POINTS = false;

export interface CurrentOpSnapshot {
  nik: string;
  date: string; // tanggal record terakhir (teks asli dari data)
  process: string; // teks Current Operation (Kolom J); bila kosong dipakai nama mesin
  machine: string;
  machineCategory: string;
  styleNo: string;
  activeColumn: MachineColumnType | null; // kolom mesin yang ditandai
  points: number; // poin pada record terakhir tersebut (0 bila tidak ada)
  fromSelectedMonth: boolean; // false = bulan itu tidak punya record, memakai record terakhir sebelumnya
}

export function currentOpKey(op: { nik?: string; id?: string }): string {
  return String(op?.nik || op?.id || '').trim();
}

const cleanText = (v: any): string => {
  const s = String(v ?? '').trim();
  return s === '-' ? '' : s;
};

/** Tanggal -> angka yyyymmdd (tanpa jam). null bila tidak terbaca. */
function toDayKey(src: any): number | null {
  if (src === null || src === undefined) return null;

  const fromParts = (y: number, m: number, d: number): number | null =>
    y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? y * 10000 + m * 100 + d : null;

  if (src instanceof Date) {
    return isNaN(src.getTime()) ? null : fromParts(src.getFullYear(), src.getMonth() + 1, src.getDate());
  }

  const s = String(src).trim();
  if (!s || s === '-') return null;

  // ISO dari Apps Script (UTC) -> waktu Jakarta (+7 jam), sama dengan extractMonthAndYear
  if (s.includes('T') && (s.endsWith('Z') || s.includes('+'))) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      const j = new Date(d.getTime() + 7 * 3600 * 1000);
      return fromParts(j.getUTCFullYear(), j.getUTCMonth() + 1, j.getUTCDate());
    }
  }

  // Nomor seri tanggal Excel
  if (/^\d{5}$/.test(s)) {
    const serial = parseInt(s, 10);
    if (serial >= 30000 && serial <= 60000) {
      const e = new Date(Math.round((serial - 25569) * 86400 * 1000));
      return fromParts(e.getUTCFullYear(), e.getUTCMonth() + 1, e.getUTCDate());
    }
  }

  // yyyy-MM-dd, dd-MM-yyyy, dd-MMM-yy, dll. (dengan hari yang benar, tidak tertukar)
  const d = parseFlexibleDate(s);
  return d && !isNaN(d.getTime()) ? fromParts(d.getFullYear(), d.getMonth() + 1, d.getDate()) : null;
}

const toNumber = (v: any): number => {
  const n = Number(v);
  return isNaN(n) ? 0 : n;
};

function pointOfColumn(row: any, col: MachineColumnType | null): number {
  switch (col) {
    case 'LOCKSTITCH': return toNumber(row.lockstitch);
    case 'OVERLOCK': return toNumber(row.overlock);
    case 'FLATSEAM': return toNumber(row.flatseam);
    case 'SPECIAL': return toNumber(row.special);
    case 'AUTOMATE': return toNumber(row.automate);
    case 'BUTTON_HOLE': return toNumber(row.buttonHole);
    case 'BUTTON_SET': return toNumber(row.buttonSet);
    default: return 0;
  }
}

/**
 * Bangun peta NIK -> snapshot Current Operation untuk bulan & tahun terpilih.
 * rawOperators = baris data mentah (sebelum digabung per NIK), urut sesuai data sumber.
 */
export function buildCurrentOperationMap(
  rawOperators: Operator[],
  selectedMonth: number,
  selectedYear: number
): Map<string, CurrentOpSnapshot> {
  const monthStart = selectedYear * 10000 + selectedMonth * 100 + 1;
  const monthEnd = selectedYear * 10000 + selectedMonth * 100 + 31;

  type Pick = { row: any; key: number; idx: number };
  const inMonth = new Map<string, Pick>();
  const before = new Map<string, Pick>();

  const better = (cur: Pick | undefined, next: Pick) =>
    !cur || next.key > cur.key || (next.key === cur.key && next.idx > cur.idx);

  (rawOperators || []).forEach((row: any, idx) => {
    const nik = currentOpKey(row);
    if (!nik) return;

    // baris tanpa informasi operasi tidak bisa menjadi operasi aktif
    if (!cleanText(row.process || row.currentOperation) && !cleanText(row.machine || row.machineName) && !cleanText(row.machineCategory)) {
      return;
    }

    const key = toDayKey(row.date || row.recordDate || row.updatedAt);
    if (key === null) {
      // tanpa tanggal: hanya jadi cadangan paling bawah
      const pick: Pick = { row, key: 0, idx };
      if (better(before.get(nik), pick)) before.set(nik, pick);
      return;
    }
    if (key > monthEnd) return; // setelah bulan terpilih: abaikan

    const pick: Pick = { row, key, idx };
    if (key >= monthStart) {
      if (better(inMonth.get(nik), pick)) inMonth.set(nik, pick);
    } else if (better(before.get(nik), pick)) {
      before.set(nik, pick);
    }
  });

  const result = new Map<string, CurrentOpSnapshot>();
  const niks = new Set<string>([...inMonth.keys(), ...before.keys()]);

  niks.forEach((nik) => {
    const chosen = inMonth.get(nik) || before.get(nik)!;
    const fromSelectedMonth = inMonth.has(nik);
    const row = chosen.row;

    const process = cleanText(row.process || row.currentOperation);
    const machine = cleanText(row.machine || row.machineName);
    const machineCategory = cleanText(row.machineCategory);
    const activeColumn = getOperatorActiveMachineColumn(row as Operator);

    let pts = toNumber(row.points);
    if (!(pts > 0)) pts = pointOfColumn(row, activeColumn);
    pts = Math.min(3, Math.max(0, Math.round(pts)));

    result.set(nik, {
      nik,
      date: String(row.date || row.recordDate || row.updatedAt || ''),
      process: process || machine || '-',
      machine,
      machineCategory,
      styleNo: cleanText(row.styleNo),
      activeColumn,
      points: pts,
      fromSelectedMonth,
    });
  });

  return result;
}
