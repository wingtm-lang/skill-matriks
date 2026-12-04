import { GAS_WEB_APP_URL } from './ieCalculations';

export interface LatestStyleResult {
  ok: boolean; // false = gagal menghubungi server
  reason?: 'outdated' | 'network'; // outdated = Apps Script belum di-deploy versi terbaru
  styleNo: string; // kosong bila line belum punya data style
  date: string; // "yyyy-MM-dd" tanggal record terakhir, atau ""
}

/**
 * Style terakhir yang berjalan di sebuah line (record bertanggal paling akhir).
 * Hanya dipakai untuk mengisi otomatis kolom Style No saat tambah operator.
 * factoryCode / lineCode: kode seperti di sheet, mis. "2" dan "9".
 */
export async function fetchLatestStyle(factoryCode: string, lineCode: string): Promise<LatestStyleResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const url =
      `${GAS_WEB_APP_URL}?action=getLatestStyle` +
      `&factory=${encodeURIComponent(factoryCode)}&line=${encodeURIComponent(lineCode)}`;
    const res = await fetch(url, { signal: controller.signal });
    const json = JSON.parse(await res.text());
    if (json.status !== 'success') return { ok: false, reason: 'network', styleNo: '', date: '' };
    // Apps Script versi lama tidak mengenal aksi ini dan membalas data sheet penuh tanpa field "found"
    if (typeof json.found !== 'boolean') return { ok: false, reason: 'outdated', styleNo: '', date: '' };
    return { ok: true, styleNo: String(json.styleNo || ''), date: String(json.date || '') };
  } catch {
    return { ok: false, reason: 'network', styleNo: '', date: '' };
  } finally {
    clearTimeout(timer);
  }
}
