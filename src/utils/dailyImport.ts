import { supabase } from './supabaseClient';

/**
 * Impor data harian sewing dari file Excel per factory per hari (format laporan produksi):
 *   Line | Table | Date | Worker Code | Worker | Machine | Style No | Process | Meta | Production | (%)
 * - Nomor Line ditulis satu kali per blok line, di baris mana pun dalam blok itu (awal atau tengah);
 *   baris lain di blok itu kosong. Blok diakhiri baris "Avg" di kolom Line. Parser mencari nomor itu per blok.
 * - Baris "Avg" (per table / per line) dan "Total" dilewati.
 * - Factory tidak ada di dalam file; ditebak dari nama file (mis. "F3A-2026-12-16.xlsx") dan dikonfirmasi pengguna.
 * Butuh paket "xlsx".
 */

export interface DailyRow {
  rn: number; // nomor baris di Excel
  line: string;
  tbl: string;
  nik: string;
  machine: string;
  style: string;
  process: string;
  meta: number;
  production: number;
  rate: number | null;
}

export interface ParsedDaily {
  rows: DailyRow[];
  date: string | null; // yyyy-MM-dd (satu tanggal di dalam file)
  issues: string[]; // masalah format; bila ada, jangan disimpan
  lineCount: number;
  totalProduction: number;
  avgRate: number; // total production / total meta
}

export interface FileNameHint {
  factory: string | null; // "1" | "2" | "3A" | "3B"
  date: string | null;
}

export function hintFromFileName(name: string): FileNameHint {
  const m = String(name || '').match(/(?:^|[^A-Za-z0-9])F?(3A|3B|1|2)[-_ ](\d{4}-\d{2}-\d{2})/i);
  return m ? { factory: m[1].toUpperCase(), date: m[2] } : { factory: null, date: null };
}

const norm = (v: any) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

function cellText(v: any): string {
  if (v === null || v === undefined) return '';
  let s = String(v).trim();
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s;
}

function toNumber(v: any): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const n = Number(String(v).trim().replace(/\s/g, '').replace(',', '.'));
  return isFinite(n) ? n : null;
}

function toIsoDate(v: any): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    // nomor seri tanggal Excel
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

const HEADERS: Record<string, string[]> = {
  line: ['line'],
  table: ['table'],
  date: ['date', 'tanggal'],
  nik: ['worker code', 'nik'],
  name: ['worker', 'nama'],
  machine: ['machine', 'mesin'],
  style: ['style no', 'style'],
  process: ['process', 'proses'],
  meta: ['meta', 'target'],
  production: ['production', 'produksi'],
  rate: ['(%)', '%', 'rate', 'efficiency'],
};

export function parseDailyAoa(aoa: any[][]): ParsedDaily {
  const issues: string[] = [];
  const rows: DailyRow[] = [];

  // cari baris header
  let hIdx = -1;
  for (let i = 0; i < Math.min(aoa.length, 15); i++) {
    const cells = (aoa[i] || []).map(norm);
    if (cells.includes('line') && (cells.includes('worker code') || cells.includes('nik'))) {
      hIdx = i;
      break;
    }
  }
  if (hIdx === -1) {
    return { rows, date: null, issues: ['Header tidak ditemukan. Kolom yang dibutuhkan: Line, Table, Date, Worker Code, Machine, Style No, Process, Meta, Production.'], lineCount: 0, totalProduction: 0, avgRate: 0 };
  }

  const header = (aoa[hIdx] || []).map(norm);
  const col: Record<string, number> = {};
  for (const [key, names] of Object.entries(HEADERS)) {
    col[key] = header.findIndex((h) => names.includes(h));
  }
  const required = ['line', 'table', 'nik', 'machine', 'style', 'process', 'meta', 'production'];
  const missing = required.filter((k) => col[k] === -1);
  if (missing.length) {
    return { rows, date: null, issues: [`Kolom tidak ditemukan: ${missing.join(', ')}`], lineCount: 0, totalProduction: 0, avgRate: 0 };
  }

  // Tentukan Line tiap baris: blok = rangkaian baris sampai baris "Avg"/"Total" di kolom Line.
  const lineOfRow = new Map<number, string>();
  {
    let start = hIdx + 1;
    const flush = (end: number) => {
      // baris start..end-1
      const nums: { i: number; v: string }[] = [];
      for (let i = start; i < end; i++) {
        const a = cellText((aoa[i] || [])[col.line]);
        if (/^\d{1,2}$/.test(a)) nums.push({ i, v: String(parseInt(a, 10)) });
      }
      const distinct = Array.from(new Set(nums.map((n) => n.v)));
      if (distinct.length === 1) {
        for (let i = start; i < end; i++) lineOfRow.set(i, distinct[0]);
      } else if (distinct.length > 1) {
        // Line ditulis di tiap awal line tanpa baris Avg pemisah: isi ke bawah
        let cur = '';
        for (let i = start; i < end; i++) {
          const n = nums.find((x) => x.i === i);
          if (n) cur = n.v;
          if (cur) lineOfRow.set(i, cur);
        }
      }
    };
    for (let i = hIdx + 1; i < aoa.length; i++) {
      const a = cellText((aoa[i] || [])[col.line]).toLowerCase();
      if (a === 'avg' || a === 'total') {
        flush(i);
        start = i + 1;
      }
    }
    flush(aoa.length);
  }

  let line = '';
  let table = '';
  const dates = new Set<string>();
  const lines = new Set<string>();
  let sumMeta = 0;
  let sumProd = 0;

  for (let i = hIdx + 1; i < aoa.length; i++) {
    const r = aoa[i] || [];
    const rn = i + 1;
    const a = cellText(r[col.line]);
    const t = cellText(r[col.table]);
    const nik = cellText(r[col.nik]);

    if (a.toLowerCase() === 'avg' || a.toLowerCase() === 'total') continue; // ringkasan line / total
    if (a && !/^\d{1,2}$/.test(a)) {
      issues.push(`Baris ${rn}: nilai Line "${a}" tidak dikenali`);
      continue;
    }
    const newLine = lineOfRow.get(i) || '';
    if (newLine !== line) table = '';
    line = newLine;
    if (t.toLowerCase() === 'avg') continue; // rata-rata per table
    if (!nik) {
      // baris kosong atau baris tanpa NIK
      const hasData = [col.machine, col.style, col.process, col.meta, col.production].some((c) => cellText(r[c]) !== '');
      if (hasData) issues.push(`Baris ${rn}: NIK kosong`);
      continue;
    }
    if (t) table = t;
    if (!line) {
      issues.push(`Baris ${rn}: nomor Line tidak ditemukan pada blok baris ini`);
      continue;
    }

    const meta = toNumber(r[col.meta]);
    const production = toNumber(r[col.production]);
    if (meta === null || production === null) {
      issues.push(`Baris ${rn}: Meta/Production bukan angka (NIK ${nik})`);
      continue;
    }
    const d = col.date >= 0 ? toIsoDate(r[col.date]) : null;
    if (d) dates.add(d);

    rows.push({
      rn,
      line,
      tbl: table,
      nik,
      machine: cellText(r[col.machine]),
      style: cellText(r[col.style]),
      process: cellText(r[col.process]).toUpperCase(),
      meta,
      production,
      rate: col.rate >= 0 ? toNumber(r[col.rate]) : null,
    });
    lines.add(line);
    sumMeta += meta;
    sumProd += production;
  }

  if (rows.length === 0 && issues.length === 0) issues.push('Tidak ada baris data operator.');
  if (dates.size > 1) issues.push(`File berisi lebih dari satu tanggal (${Array.from(dates).sort().join(', ')}). Unggah satu file per hari.`);

  return {
    rows,
    date: dates.size === 1 ? Array.from(dates)[0] : null,
    issues,
    lineCount: lines.size,
    totalProduction: sumProd,
    avgRate: sumMeta > 0 ? Math.round((sumProd / sumMeta) * 10000) / 100 : 0,
  };
}

export async function parseDailyFile(file: File): Promise<ParsedDaily> {
  const XLSX = await import('xlsx');
  try {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true }) as any[][];
    return parseDailyAoa(aoa);
  } catch {
    return { rows: [], date: null, issues: ['File tidak bisa dibaca. Gunakan file .xlsx.'], lineCount: 0, totalProduction: 0, avgRate: 0 };
  }
}

export interface ImportResult {
  ok: boolean;
  committed: boolean;
  rows: number;
  existing: number;
  deleted: number;
  inserted: number;
  updated: number;
  new_rows: number; // baris file yang belum ada di database
  changed_rows: number; // baris file yang ada di database tetapi isinya berbeda
  same_rows: number; // baris file yang sama persis dengan database
  kept_rows: number; // baris lama yang tidak ada di file (dibiarkan)
  error_count: number;
  warning_count: number;
  errors: string[];
  warnings: string[];
}

/** commit=false: hanya memeriksa. commit=true: menyimpan bila tidak ada error. */
export async function importDaily(
  factory: string,
  date: string,
  rows: DailyRow[],
  commit: boolean,
  replace: boolean
): Promise<{ result?: ImportResult; error?: string }> {
  const { data, error } = await supabase.rpc('import_daily_performance', {
    p_factory: factory,
    p_date: date,
    p_rows: rows,
    p_commit: commit,
    p_replace: replace,
  });
  if (error) return { error: error.message };
  return { result: data as ImportResult };
}

export interface FactoryStatus {
  factory: string;
  last_date: string | null;
  rows_last_date?: number | string | null;
}

/** Tanggal data terakhir tiap factory (1, 2, 3A, 3B). */
export async function loadImportStatus(): Promise<{ data?: FactoryStatus[]; error?: string }> {
  const { data, error } = await supabase.rpc('daily_import_status');
  if (error) return { error: error.message };
  return { data: (data || []) as FactoryStatus[] };
}
