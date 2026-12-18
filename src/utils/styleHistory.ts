import { formatFactoryForSheet } from './ieCalculations';
import { supabase } from './supabaseClient';
import { StyleHistoryText } from '../i18n/styleHistoryText';

/**
 * Riwayat style per line. Data dihitung database (fungsi style_history) langsung dari
 * tabel worker_performance, terpisah dari data operator di aplikasi, jadi tidak memengaruhi perhitungan lain.
 */

export interface StyleHistoryItem {
  process: string;
  machine: string;
  nik: string;
  name: string;
  maxPcs: number; // pcs tertinggi dalam satu hari
  maxPcsDate: string; // "yyyy-MM-dd" atau ""
  lastDate?: string; // tanggal terakhir menjalankan proses ini ("yyyy-MM-dd"); kosong bila Apps Script versi lama
  maxEff: number; // efisiensi (Production Rate %) tertinggi sepanjang waktu
}

export interface StyleHistoryStyle {
  styleNo: string;
  firstDate: string;
  lastDate: string;
  days: number;
  processCount: number;
  operatorCount: number;
  avgEfficiency: number;
  records: number;
  items: StyleHistoryItem[];
}

export interface StyleHistoryData {
  factory: string;
  line: string;
  rowCount: number;
  styles: StyleHistoryStyle[];
}

/** Batas poin yang sama dengan rumus POIN di sheet (0 / 1-60 / 61-89 / 90+). */
export function efficiencyPoints(rate: number): 0 | 1 | 2 | 3 {
  if (!rate || isNaN(rate) || rate <= 0) return 0;
  if (rate < 61) return 1;
  if (rate < 90) return 2;
  return 3;
}

export const EFF_BADGE: Record<0 | 1 | 2 | 3, string> = {
  0: 'bg-slate-100 text-slate-700 border-slate-300',
  1: 'bg-amber-100 text-amber-800 border-amber-300',
  2: 'bg-sky-100 text-sky-800 border-sky-300',
  3: 'bg-emerald-100 text-emerald-800 border-emerald-300',
};

export function lineCodeOf(lineName: string): string {
  const m = String(lineName || '').match(/\d+/);
  return m ? String(parseInt(m[0], 10)) : String(lineName || '').trim();
}

const PAGE = 1000; // batas baris per permintaan Supabase

// Baca hasil fungsi database per halaman (urutan hasil sudah pasti)
async function rpcAll(fn: string, args: Record<string, unknown>): Promise<any[]> {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.rpc(fn, args).range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

export async function fetchStyleHistory(
  factoryName: string,
  lineName: string,
  tx: StyleHistoryText
): Promise<StyleHistoryData> {
  const factory = formatFactoryForSheet(factoryName);
  const line = lineCodeOf(lineName);
  let rows: any[];
  try {
    rows = await rpcAll('style_history', { p_factory: factory, p_line: line });
  } catch (err: any) {
    throw new Error(err?.message || tx.errLoad);
  }
  const map = new Map<string, StyleHistoryStyle>();
  rows.forEach((r) => {
    let st = map.get(r.style_no);
    if (!st) {
      st = {
        styleNo: r.style_no,
        firstDate: r.first_date || '',
        lastDate: r.style_last_date || '',
        days: Number(r.days),
        processCount: Number(r.process_count),
        operatorCount: Number(r.operator_count),
        avgEfficiency: Number(r.avg_efficiency),
        records: 0,
        items: [],
      };
      map.set(r.style_no, st);
    }
    st.items.push({
      process: r.process,
      machine: r.machine || '',
      nik: r.nik,
      name: String(r.nama || '').toUpperCase(),
      maxPcs: Math.round(Number(r.max_pcs)),
      maxPcsDate: r.max_pcs_date || '',
      lastDate: r.last_date || '',
      maxEff: Number(r.max_eff),
    });
    st.records = st.items.length;
  });
  return { factory, line, rowCount: rows.length, styles: Array.from(map.values()) };
}

// Cache di memori (5 menit) dipakai bersama menu Riwayat Style dan jendela detail operator di Skill Matrix
const HISTORY_TTL_MS = 5 * 60 * 1000;
const historyCache = new Map<string, { at: number; data: StyleHistoryData }>();

export async function fetchStyleHistoryCached(
  factoryName: string,
  lineName: string,
  tx: StyleHistoryText,
  force = false
): Promise<StyleHistoryData> {
  const key = `${formatFactoryForSheet(factoryName)}|${lineCodeOf(lineName)}`;
  const hit = historyCache.get(key);
  if (!force && hit && Date.now() - hit.at < HISTORY_TTL_MS) return hit.data;
  const data = await fetchStyleHistory(factoryName, lineName, tx);
  historyCache.set(key, { at: Date.now(), data });
  return data;
}

/** Semua (style, proses) yang pernah dikerjakan satu NIK pada data line ini, yang berjalan paling baru di atas. */
export function operatorHistoryRows(
  data: StyleHistoryData | null | undefined,
  nik: string
): { styleNo: string; item: StyleHistoryItem }[] {
  const rows: { styleNo: string; item: StyleHistoryItem }[] = [];
  (data?.styles || []).forEach((s) =>
    s.items.forEach((it) => {
      if (it.nik === nik) rows.push({ styleNo: s.styleNo, item: it });
    })
  );
  // Terbaru di atas: urut menurut tanggal terakhir berjalan (cadangan: tanggal pcs tertinggi), lalu style dan proses
  const dateOf = (it: StyleHistoryItem) => it.lastDate || it.maxPcsDate || '';
  return rows.sort((a, b) => {
    const da = dateOf(a.item);
    const db = dateOf(b.item);
    if (da !== db) return da < db ? 1 : -1;
    return (
      a.styleNo.localeCompare(b.styleNo, undefined, { numeric: true }) || a.item.process.localeCompare(b.item.process)
    );
  });
}

// ---------- Riwayat satu operator di SEMUA line (fungsi operator_history) ----------
export interface OperatorHistoryItem {
  factory: string; // "1", "2", "3A", "3B"
  line: string; // "9"
  styleNo: string;
  process: string;
  machine: string;
  maxPcs: number;
  maxPcsDate: string;
  lastDate?: string;
  maxEff: number;
}

export interface OperatorHistoryData {
  nik: string;
  name: string;
  rowCount: number;
  items: OperatorHistoryItem[];
}

/** Satu baris tabel riwayat operator. factory/line boleh kosong (data riwayat per line). */
export interface OperatorHistoryRow {
  styleNo: string;
  item: {
    process: string;
    machine: string;
    maxPcs: number;
    maxPcsDate: string;
    lastDate?: string;
    maxEff: number;
    factory?: string;
    line?: string;
  };
}

const opHistoryCache = new Map<string, { at: number; promise: Promise<OperatorHistoryData> }>();

/**
 * Riwayat seluruh line untuk satu NIK. Hasil (dan permintaan yang sedang berjalan) di-cache 5 menit,
 * jadi membuka operator yang sama lagi, atau mengarahkan kursor lebih dulu (prefetch), langsung cepat.
 */
export function fetchOperatorHistory(nik: string, tx: StyleHistoryText, force = false): Promise<OperatorHistoryData> {
  const key = String(nik || '').trim();
  const hit = opHistoryCache.get(key);
  if (!force && hit && Date.now() - hit.at < HISTORY_TTL_MS) return hit.promise;

  const promise = (async (): Promise<OperatorHistoryData> => {
    let rows: any[];
    try {
      rows = await rpcAll('operator_history', { p_nik: key });
    } catch (err: any) {
      throw new Error(err?.message || tx.errLoad);
    }
    const sheetNama = await supabase.from('workers').select('nama').eq('nik', key).maybeSingle();
    return {
      nik: key,
      name: String(sheetNama.data?.nama || '').toUpperCase(),
      rowCount: rows.length,
      items: rows.map((r) => ({
        factory: r.factory,
        line: r.line,
        styleNo: r.style_no,
        process: r.process,
        machine: r.machine || '',
        maxPcs: Math.round(Number(r.max_pcs)),
        maxPcsDate: r.max_pcs_date || '',
        lastDate: r.last_date || '',
        maxEff: Number(r.max_eff),
      })),
    };
  })();

  opHistoryCache.set(key, { at: Date.now(), promise });
  promise.catch(() => opHistoryCache.delete(key)); // jangan simpan kegagalan
  return promise;
}

/** Muat riwayat di latar belakang (mis. saat kursor di atas nama operator). Kegagalan diabaikan. */
export function prefetchOperatorHistory(nik: string, tx: StyleHistoryText): void {
  fetchOperatorHistory(nik, tx).catch(() => undefined);
}

/** Baris tabel dari data riwayat operator, yang berjalan paling baru di atas. */
export function operatorHistoryToRows(data: OperatorHistoryData | null | undefined): OperatorHistoryRow[] {
  const rows: OperatorHistoryRow[] = (data?.items || []).map((it) => ({ styleNo: it.styleNo, item: it }));
  const dateOf = (r: OperatorHistoryRow) => r.item.lastDate || r.item.maxPcsDate || '';
  return rows.sort((a, b) => {
    const da = dateOf(a);
    const db = dateOf(b);
    if (da !== db) return da < db ? 1 : -1;
    return a.styleNo.localeCompare(b.styleNo, undefined, { numeric: true }) || a.item.process.localeCompare(b.item.process);
  });
}

// "yyyy-MM-dd" -> nomor seri tanggal Excel (tidak terpengaruh zona waktu)
function isoToExcelSerial(iso: string): number | '' {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000);
}

/**
 * Export ke Excel (.xlsx): sheet "Ringkasan Style" dan "Detail Proses".
 * onlyStyleNo diisi = hanya style itu. Butuh paket "xlsx": npm install xlsx
 */
export async function exportStyleHistoryXlsx(
  styles: StyleHistoryStyle[],
  tx: StyleHistoryText,
  filename: string,
  onlyStyleNo?: string
): Promise<void> {
  const XLSX = await import('xlsx');
  const list = onlyStyleNo ? styles.filter((s) => s.styleNo === onlyStyleNo) : styles;

  const summary: (string | number)[][] = [
    [tx.thStyle, tx.xFirst, tx.xLast, tx.thDays, tx.thProcesses, tx.thOperators, tx.xAvgEff],
  ];
  list.forEach((s) =>
    summary.push([s.styleNo, isoToExcelSerial(s.firstDate), isoToExcelSerial(s.lastDate), s.days, s.processCount, s.operatorCount, s.avgEfficiency])
  );

  const detail: (string | number)[][] = [
    [tx.thStyle, tx.thProcess, tx.thMachine, tx.xNik, tx.thOperator, tx.thMaxPcs, tx.xMaxPcsDate, tx.xMaxEff],
  ];
  list.forEach((s) =>
    s.items.forEach((it) =>
      detail.push([s.styleNo, it.process, it.machine, it.nik, it.name, it.maxPcs, isoToExcelSerial(it.maxPcsDate), it.maxEff])
    )
  );

  const ws1 = XLSX.utils.aoa_to_sheet(summary);
  const ws2 = XLSX.utils.aoa_to_sheet(detail);

  const fmt = (ws: any, col: number, rows: number, z: string) => {
    for (let r = 1; r <= rows; r++) {
      const c = ws[XLSX.utils.encode_cell({ r, c: col })];
      if (c && c.t === 'n') c.z = z;
    }
  };
  fmt(ws1, 1, summary.length - 1, 'dd-mm-yyyy');
  fmt(ws1, 2, summary.length - 1, 'dd-mm-yyyy');
  fmt(ws1, 6, summary.length - 1, '0.0');
  fmt(ws2, 6, detail.length - 1, 'dd-mm-yyyy');
  fmt(ws2, 7, detail.length - 1, '0.0');

  ws1['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 20 }];
  ws2['!cols'] = [{ wch: 18 }, { wch: 28 }, { wch: 26 }, { wch: 11 }, { wch: 28 }, { wch: 10 }, { wch: 16 }, { wch: 16 }];
  ws1['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(summary.length - 1, 0), c: 6 } }) };
  ws2['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(detail.length - 1, 0), c: 7 } }) };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, tx.sheetSummary);
  XLSX.utils.book_append_sheet(wb, ws2, tx.sheetDetail);
  XLSX.writeFile(wb, filename);
}
