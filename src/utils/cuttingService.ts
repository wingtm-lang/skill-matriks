import { GAS_WEB_APP_URL, formatFactoryForSheet } from './ieCalculations';
import { CuttingText } from '../i18n/cuttingText';

// ---------- KONSTANTA ----------
export const CUTTING_PROCESSES: { key: string; label: string; short: string }[] = [
  { key: 'sponging', label: 'Sponging / Rilex', short: 'Sponging' },
  { key: 'camLectra', label: 'CAM Lectra', short: 'CAM Lectra' },
  { key: 'potongManual', label: 'Potong Manual', short: 'Potong Manual' },
  { key: 'bandKnife', label: 'Band Knife', short: 'Band Knife' },
  { key: 'settingPanel', label: 'Setting Panel', short: 'Setting Panel' },
  { key: 'marker', label: 'Marker', short: 'Marker' },
  { key: 'spreading', label: 'Spreading', short: 'Spreading' },
  { key: 'numbering', label: 'Numbering', short: 'Numbering' },
  { key: 'gantiReject', label: 'Ganti Reject', short: 'Ganti Reject' },
  { key: 'loading', label: 'Loading', short: 'Loading' },
  { key: 'binding', label: 'Binding', short: 'Binding' },
];

export const CUTTING_FACTORY_OPTIONS = ['Factory 1', 'Factory 2', 'Factory 3A', 'Factory 3B'];

/** Proses dianggap dikuasai jika nilai >= angka ini (sama dengan kolom R di sheet). */
export const MASTERED_MIN_SCORE = 2;

export type CuttingGrade = 'A' | 'B' | 'C' | 'D';

export const CUTTING_GRADE_RANGES: Record<CuttingGrade, string> = {
  A: '32-44',
  B: '20-31',
  C: '12-19',
  D: '≤ 11',
};

export const CUTTING_GRADE_BADGE: Record<CuttingGrade, string> = {
  A: 'bg-[#047857] text-white border border-[#065F46]',
  B: 'bg-[#0284c7] text-white border border-[#0369a1]',
  C: 'bg-[#d97706] text-white border border-[#b45309]',
  D: 'bg-[#be123c] text-white border border-[#9f1239]',
};

export const CUTTING_SCORE_CELL: Record<number, string> = {
  1: 'bg-slate-100 text-slate-500',
  2: 'bg-sky-100 text-sky-800',
  3: 'bg-teal-100 text-teal-800',
  4: 'bg-emerald-600 text-white',
};

export function gradeFromTotal(total: number): CuttingGrade {
  if (total >= 32) return 'A';
  if (total >= 20) return 'B';
  if (total >= 12) return 'C';
  return 'D';
}

// ---------- TIPE ----------
export interface CuttingRow {
  rowNumber: number;
  factory: string; // "1", "2", "3A", "3B"
  month: string; // "yyyy-MM"
  nik: string;
  name: string;
  doj: string; // "yyyy-MM-dd" atau ""
  tenureMonths: number | null; // masa kerja (bulan penuh) sampai bulan penilaian
  scores: number[]; // 11 nilai, urutan sama dengan CUTTING_PROCESSES
  total: number;
  masteredCount: number;
  average: number;
  grade: CuttingGrade;
}

export interface CuttingLookupData {
  nik: string;
  name: string;
  dojISO: string;
  isResigned: boolean;
  resignISO: string;
}

export type SaveResult =
  | { status: 'success'; message: string; inserted: number; overwritten: number }
  | {
      status: 'confirm_overwrite';
      message: string;
      duplicates: { nik: string; name: string; rowNumber: number }[];
      totalRows: number;
    }
  | { status: 'error'; message: string; errors?: string[] };

// ---------- HELPER BULAN & TANGGAL ----------
export function monthKey(month: number, year: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function splitMonthKey(key: string): { month: number; year: number } {
  const [y, m] = key.split('-');
  return { month: parseInt(m, 10), year: parseInt(y, 10) };
}

/** "yyyy-MM-dd" -> "dd-MM-yyyy". Selain itu dikembalikan apa adanya, kosong jadi "-". */
export function isoToDisplay(iso: string | null | undefined): string {
  if (!iso) return '-';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(iso);
}

export function factoryDisplayName(code: string): string {
  const c = String(code || '').trim().toUpperCase();
  return c ? `Factory ${c}` : '-';
}

// ---------- KOMUNIKASI KE APPS SCRIPT ----------
async function gasRequest(tx: CuttingText, url: string, init?: RequestInit, timeoutMs = 25000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(tx.errInvalidJson);
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ambil seluruh riwayat penilaian cutting (operator resign sudah disaring oleh server).
 * scopeFactory: nama factory ("Factory 3A") atau null / "All Factory" untuk semua.
 * Melempar Error dengan pesan yang sudah diterjemahkan.
 */
export async function fetchCuttingRows(scopeFactory: string | null | undefined, tx: CuttingText): Promise<CuttingRow[]> {
  const isAll = !scopeFactory || /^all(\s*factory|\s*factories)?$/i.test(scopeFactory.trim());
  const factoryParam = isAll ? 'all' : formatFactoryForSheet(scopeFactory as string);
  try {
    const result = await gasRequest(
      tx,
      `${GAS_WEB_APP_URL}?action=getCutting&factory=${encodeURIComponent(factoryParam)}`
    );
    if (result.status !== 'success' || !Array.isArray(result.rows)) {
      throw new Error(result.message || tx.errLoad);
    }
    return result.rows as CuttingRow[];
  } catch (err: any) {
    throw new Error(err?.name === 'AbortError' ? tx.errTimeout : err?.message || tx.errLoad);
  }
}

/** Validasi NIK ke sheet date_of_join (nama + tanggal join). */
export async function lookupCuttingOperator(
  nik: string,
  tx: CuttingText
): Promise<{ ok: true; data: CuttingLookupData } | { ok: false; message: string }> {
  const clean = String(nik || '').trim();
  if (!clean) return { ok: false, message: tx.nikRequired };
  try {
    const result = await gasRequest(
      tx,
      `${GAS_WEB_APP_URL}?action=lookupDateOfJoin&nik=${encodeURIComponent(clean)}`,
      undefined,
      15000
    );
    if (result.status === 'success' && result.found && result.data) {
      const d = result.data;
      return {
        ok: true,
        data: {
          nik: String(d.nik || clean),
          name: String(d.name || '').toUpperCase(),
          dojISO: String(d.dojISO || ''),
          isResigned: Boolean(d.isResigned),
          resignISO: String(d.resignISO || ''),
        },
      };
    }
    return { ok: false, message: result.message || tx.nikNotFound(clean) };
  } catch (err: any) {
    return { ok: false, message: err?.name === 'AbortError' ? tx.errTimeout : err?.message || tx.errNetwork };
  }
}

/**
 * Simpan penilaian (form 1 operator atau import banyak baris) lewat POST.
 * Server memvalidasi semua baris; satu salah = seluruhnya ditolak.
 * Jika ada NIK + bulan yang sudah ada dan overwrite=false -> status "confirm_overwrite".
 */
export async function saveCuttingScores(
  args: {
    factory: string; // "Factory 1" dst.
    month: string; // "yyyy-MM"
    rows: { nik: string; scores: number[] }[];
    overwrite?: boolean;
  },
  tx: CuttingText
): Promise<SaveResult> {
  try {
    const result = await gasRequest(
      tx,
      GAS_WEB_APP_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'saveCutting',
          factory: formatFactoryForSheet(args.factory),
          month: args.month,
          rows: args.rows,
          overwrite: Boolean(args.overwrite),
        }),
      },
      60000
    );
    if (result.status === 'success') {
      return {
        status: 'success',
        message: result.message || tx.saveOkDefault,
        inserted: Number(result.inserted || 0),
        overwritten: Number(result.overwritten || 0),
      };
    }
    if (result.status === 'confirm_overwrite') {
      return {
        status: 'confirm_overwrite',
        message: result.message || tx.confirmDefault,
        duplicates: Array.isArray(result.duplicates) ? result.duplicates : [],
        totalRows: Number(result.totalRows || 0),
      };
    }
    return {
      status: 'error',
      message: result.message || tx.saveFailDefault,
      errors: Array.isArray(result.errors) ? result.errors : undefined,
    };
  } catch (err: any) {
    return {
      status: 'error',
      message: err?.name === 'AbortError' ? tx.errTimeoutSave : err?.message || tx.errNetwork,
    };
  }
}

// ---------- OLAH DATA ----------
/** Penilaian terakhir per NIK (bulan terbaru). */
export function latestRowPerNik(rows: CuttingRow[]): CuttingRow[] {
  const map = new Map<string, CuttingRow>();
  rows.forEach((r) => {
    const cur = map.get(r.nik);
    if (!cur || r.month > cur.month || (r.month === cur.month && r.rowNumber > cur.rowNumber)) {
      map.set(r.nik, r);
    }
  });
  return Array.from(map.values());
}

/** Ranking: total tertinggi dulu; nilai sama -> DOJ terlama; lalu NIK. */
export function rankRows(rows: CuttingRow[]): CuttingRow[] {
  return [...rows].sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    const da = a.doj || '9999-12-31';
    const db = b.doj || '9999-12-31';
    if (da !== db) return da < db ? -1 : 1;
    return a.nik.localeCompare(b.nik, undefined, { numeric: true });
  });
}
