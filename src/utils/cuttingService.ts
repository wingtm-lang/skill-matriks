import { formatFactoryForSheet } from './ieCalculations';
import { supabase } from './supabaseClient';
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

// ---------- KOMUNIKASI KE SUPABASE ----------
const PAGE = 1000; // batas baris per permintaan Supabase
const todayWIB = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

const toCuttingRow = (r: any): CuttingRow => ({
  rowNumber: Number(r.id),
  factory: String(r.factory || '').toUpperCase(),
  month: String(r.month || '').slice(0, 7),
  nik: String(r.nik),
  name: String(r.nama || '').toUpperCase(),
  doj: r.date_of_join || '',
  tenureMonths: r.date_of_join ? Number(r.masa_kerja_bln) : null,
  scores: [
    r.sponging, r.cam_lectra, r.potong_manual, r.band_knife, r.setting_panel, r.marker,
    r.spreading, r.numbering, r.ganti_reject, r.loading, r.binding,
  ].map(Number),
  total: Number(r.total),
  masteredCount: Number(r.jumlah_proses_2),
  average: Number(r.rata_rata),
  grade: r.grade as CuttingGrade,
});

/**
 * Ambil seluruh riwayat penilaian cutting (operator resign sudah disaring oleh database).
 * scopeFactory: nama factory ("Factory 3A") atau null / "All Factory" untuk semua.
 * Melempar Error dengan pesan yang sudah diterjemahkan.
 */
export async function fetchCuttingRows(scopeFactory: string | null | undefined, tx: CuttingText): Promise<CuttingRow[]> {
  const isAll = !scopeFactory || /^all(\s*factory|\s*factories)?$/i.test(scopeFactory.trim());
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from('v_cutting_skill').select('*').order('id');
    if (!isAll) q = q.eq('factory', formatFactoryForSheet(scopeFactory as string));
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(error.message || tx.errLoad);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows.map(toCuttingRow);
}

/** Validasi NIK ke tabel karyawan (nama + tanggal join). */
export async function lookupCuttingOperator(
  nik: string,
  tx: CuttingText
): Promise<{ ok: true; data: CuttingLookupData } | { ok: false; message: string }> {
  const clean = String(nik || '').trim();
  if (!clean) return { ok: false, message: tx.nikRequired };
  const { data, error } = await supabase.from('workers').select('*').eq('nik', clean).maybeSingle();
  if (error) return { ok: false, message: error.message || tx.errNetwork };
  if (!data) return { ok: false, message: tx.nikNotFound(clean) };
  const resignISO = data.date_of_resign || '';
  return {
    ok: true,
    data: {
      nik: data.nik,
      name: String(data.nama || '').toUpperCase(),
      dojISO: data.date_of_join || '',
      isResigned: !!resignISO && resignISO <= todayWIB(),
      resignISO,
    },
  };
}

/**
 * Simpan penilaian (form 1 operator atau import banyak baris).
 * Database memvalidasi semua baris; satu salah = seluruhnya ditolak.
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
  const { data, error } = await supabase.rpc('save_cutting', {
    p_factory: formatFactoryForSheet(args.factory),
    p_month: args.month,
    p_rows: args.rows,
    p_overwrite: Boolean(args.overwrite),
  });
  if (error) {
    const denied = /row-level security|permission denied/i.test(error.message);
    return {
      status: 'error',
      message: denied ? 'Anda tidak berhak menyimpan penilaian untuk factory ini.' : error.message || tx.errNetwork,
    };
  }
  const result: any = data || {};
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
