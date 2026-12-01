import { CUTTING_PROCESSES, CuttingRow, factoryDisplayName } from './cuttingService';
import { CuttingText } from '../i18n/cuttingText';

/**
 * Export matriks skill cutting ke file .xlsx (butuh paket "xlsx": npm install xlsx).
 * Nilai proses, Total, Proses >=2, dan Rata-rata ditulis sebagai angka; DOJ sebagai tanggal asli
 * (format dd-mm-yyyy); NIK dan Bulan sebagai teks agar tidak diubah Excel.
 */
export interface CuttingXlsxOptions {
  includeDoj: boolean;
  includeSummary: boolean;
}

// "yyyy-MM-dd" -> nomor seri tanggal Excel (tidak terpengaruh zona waktu)
function isoToExcelSerial(iso: string): number | null {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000);
}

export async function downloadCuttingXlsx(
  rows: CuttingRow[],
  opts: CuttingXlsxOptions,
  tx: CuttingText,
  filename: string
): Promise<void> {
  const XLSX = await import('xlsx');

  const header: string[] = [tx.thFactory, tx.thMonth, tx.thNik, tx.thName];
  if (opts.includeDoj) header.push(tx.thDoj, tx.thTenure);
  CUTTING_PROCESSES.forEach((p) => header.push(p.label));
  if (opts.includeSummary) header.push(tx.thTotal, tx.thMastered, tx.thAverage, tx.thGrade);

  const aoa: (string | number)[][] = [header];
  rows.forEach((r) => {
    const cells: (string | number)[] = [factoryDisplayName(r.factory), r.month, r.nik, r.name];
    if (opts.includeDoj) {
      const serial = isoToExcelSerial(r.doj);
      cells.push(serial === null ? '' : serial, r.tenureMonths === null || r.tenureMonths === undefined ? '' : r.tenureMonths);
    }
    r.scores.forEach((s) => cells.push(s));
    if (opts.includeSummary) cells.push(r.total, r.masteredCount, r.average, r.grade);
    aoa.push(cells);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const lastCol = header.length - 1;
  const dojCol = opts.includeDoj ? 4 : -1;
  const avgCol = opts.includeSummary ? lastCol - 1 : -1;

  // format sel tanggal dan rata-rata
  for (let i = 1; i < aoa.length; i++) {
    if (dojCol >= 0) {
      const c = ws[XLSX.utils.encode_cell({ r: i, c: dojCol })];
      if (c && c.t === 'n') c.z = 'dd-mm-yyyy';
    }
    if (avgCol >= 0) {
      const c = ws[XLSX.utils.encode_cell({ r: i, c: avgCol })];
      if (c) c.z = '0.00';
    }
  }

  const widths: { wch: number }[] = [{ wch: 11 }, { wch: 9 }, { wch: 11 }, { wch: 30 }];
  if (opts.includeDoj) widths.push({ wch: 12 }, { wch: 15 });
  CUTTING_PROCESSES.forEach(() => widths.push({ wch: 13 }));
  if (opts.includeSummary) widths.push({ wch: 8 }, { wch: 11 }, { wch: 10 }, { wch: 8 });
  ws['!cols'] = widths;
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: lastCol } }) };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Skill Matrix');
  XLSX.writeFile(wb, filename);
}
