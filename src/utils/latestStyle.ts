import { supabase } from './supabaseClient';

export interface LatestStyleResult {
  ok: boolean; // false = gagal menghubungi database
  reason?: 'outdated' | 'network';
  styleNo: string; // kosong bila line belum punya data style
  date: string; // "yyyy-MM-dd" tanggal record terakhir, atau ""
}

/**
 * Style terakhir yang berjalan di sebuah line (record bertanggal paling akhir).
 * Hanya dipakai untuk mengisi otomatis kolom Style No saat tambah operator.
 * factoryCode / lineCode: kode seperti di sheet, mis. "2" dan "9".
 */
export async function fetchLatestStyle(factoryCode: string, lineCode: string): Promise<LatestStyleResult> {
  const { data, error } = await supabase.rpc('latest_style', { p_factory: factoryCode, p_line: lineCode });
  if (error) return { ok: false, reason: 'network', styleNo: '', date: '' };
  const row = Array.isArray(data) ? data[0] : null;
  return { ok: true, styleNo: String(row?.style_no || ''), date: String(row?.work_date || '') };
}
