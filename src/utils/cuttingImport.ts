import { formatFactoryForSheet } from './ieCalculations';
import { CUTTING_PROCESSES, CuttingRow, latestRowPerNik } from './cuttingService';
import { CuttingText } from '../i18n/cuttingText';

/**
 * Template import (.xlsx):
 *   NIK | Nama | <Lalu>: 11 proses (referensi, tidak dibaca) | <Baru>: 11 proses (diisi 1-4)
 * Awalan kolom ("Lalu"/"Baru" atau "Previous"/"New") mengikuti bahasa saat template diunduh.
 * Saat import, kedua bahasa dikenali.
 * Butuh paket "xlsx":  npm install xlsx
 */

const EXTRA_BLANK_ROWS = 20;
const HEADER_SCAN_LIMIT = 15;
const NEW_PREFIXES = ['baru', 'new'];

export async function downloadCuttingTemplate(
  factoryName: string,
  monthLabel: string, // contoh "Jun 2026"
  fileMonthKey: string, // contoh "2026-06"
  allRows: CuttingRow[],
  tx: CuttingText
): Promise<void> {
  const XLSX = await import('xlsx');
  const factoryCode = formatFactoryForSheet(factoryName);

  const operators = latestRowPerNik(allRows.filter((r) => r.factory === factoryCode)).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  const header = [
    'NIK',
    tx.thName,
    ...CUTTING_PROCESSES.map((p) => `${tx.tplPrefixPrev}: ${p.label}`),
    ...CUTTING_PROCESSES.map((p) => `${tx.tplPrefixNew}: ${p.label}`),
  ];

  const blankNew = CUTTING_PROCESSES.map(() => '');
  const body: any[][] = operators.map((r) => [r.nik, r.name, ...r.scores, ...blankNew]);
  for (let i = 0; i < EXTRA_BLANK_ROWS; i++) {
    body.push(['', '', ...CUTTING_PROCESSES.map(() => ''), ...blankNew]);
  }

  const aoa: any[][] = [[tx.tplTitle(factoryName, monthLabel)], [tx.tplInstruction], header, ...body];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 12 }, { wch: 30 }, ...CUTTING_PROCESSES.map(() => ({ wch: 11 })), ...CUTTING_PROCESSES.map(() => ({ wch: 11 }))];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, tx.tplSheet);
  XLSX.writeFile(wb, `template-cutting-${factoryCode.toLowerCase()}-${fileMonthKey}.xlsx`);
}

export interface ParsedImportRow {
  line: number; // nomor baris di Excel
  nik: string;
  scores: number[];
}

export interface ParsedImport {
  rows: ParsedImportRow[];
  errors: string[];
  skippedBlank: number; // baris ber-NIK yang kolom "Baru"/"New"-nya kosong semua
}

function cellToText(v: any): string {
  if (v === null || v === undefined) return '';
  let s = String(v).trim();
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s;
}

export async function parseCuttingImport(file: File, tx: CuttingText): Promise<ParsedImport> {
  const XLSX = await import('xlsx');
  const errors: string[] = [];
  const rows: ParsedImportRow[] = [];
  let skippedBlank = 0;

  let aoa: any[][] = [];
  try {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true }) as any[][];
  } catch {
    return { rows, errors: [tx.impUnreadable], skippedBlank };
  }

  // cari baris header (sel pertama = "NIK")
  let headerIdx = -1;
  for (let i = 0; i < Math.min(aoa.length, HEADER_SCAN_LIMIT); i++) {
    if (cellToText(aoa[i]?.[0]).toUpperCase() === 'NIK') {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return { rows, errors: [tx.impHeaderMissing], skippedBlank };
  }

  const header = (aoa[headerIdx] || []).map((h) => cellToText(h).toLowerCase());
  const cols: number[] = [];
  for (const p of CUTTING_PROCESSES) {
    const idx = header.findIndex((h) => NEW_PREFIXES.some((pre) => h === `${pre}: ${p.label}`.toLowerCase()));
    if (idx === -1) {
      return { rows, errors: [tx.impColMissing(p.label)], skippedBlank };
    }
    cols.push(idx);
  }

  const seen = new Set<string>();

  for (let i = headerIdx + 1; i < aoa.length; i++) {
    const row = aoa[i] || [];
    const line = i + 1;
    const nik = cellToText(row[0]);
    const raw = cols.map((c) => row[c]);
    const filled = raw.filter((v) => cellToText(v) !== '');

    if (!nik && filled.length === 0) continue; // baris kosong
    if (!nik) {
      errors.push(tx.impNikEmpty(line));
      continue;
    }
    if (seen.has(nik)) {
      errors.push(tx.impNikDup(line, nik));
      continue;
    }
    seen.add(nik);

    if (filled.length === 0) {
      skippedBlank++;
      continue;
    }

    let rowOk = true;
    const scores: number[] = [];
    raw.forEach((v, k) => {
      const t = cellToText(v);
      const n = t === '' ? NaN : Number(t.replace(',', '.'));
      if (isNaN(n) || n % 1 !== 0 || n < 1 || n > 4) {
        rowOk = false;
        errors.push(tx.impCell(line, nik, CUTTING_PROCESSES[k].label, t));
      } else {
        scores.push(n);
      }
    });

    if (rowOk) rows.push({ line, nik, scores });
  }

  if (rows.length === 0 && errors.length === 0) {
    errors.push(tx.impNoValues);
  }
  return { rows, errors, skippedBlank };
}
