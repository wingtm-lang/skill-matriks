import { parseFlexibleDate } from './ieCalculations';

/**
 * Export hasil Operator Search ke .xlsx (butuh paket "xlsx": npm install xlsx).
 * Satu baris per operator, memuat seluruh hasil yang lolos filter (bukan hanya yang tampil di layar).
 * Poin mesin, skill, total poin, dan masa kerja ditulis sebagai angka; DOJ sebagai tanggal asli.
 */

const toExcelSerial = (d: Date): number =>
  Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000);

const MACHINE_ORDER = ['LOCKSTITCH', 'OVERLOCK', 'FLATSEAM', 'SPECIAL', 'AUTOMATE', 'BUTTON_HOLE', 'BUTTON_SET'];
const MACHINE_LABEL: Record<string, string> = {
  LOCKSTITCH: 'Lockstitch',
  OVERLOCK: 'Overlock',
  FLATSEAM: 'Flatseam',
  SPECIAL: 'Special',
  AUTOMATE: 'Automate',
  BUTTON_HOLE: 'Button Hole',
  BUTTON_SET: 'Button Set',
};

export async function exportOperatorSearchXlsx(operators: any[], language: string, filename: string): Promise<void> {
  const XLSX = await import('xlsx');
  const id = language === 'id';

  const header: string[] = [
    'No',
    'NIK',
    id ? 'Nama' : 'Name',
    'Factory',
    'Line',
    id ? 'Tanggal Join (DOJ)' : 'Date of Join (DOJ)',
    id ? 'Masa Kerja (Bln)' : 'Tenure (Mo)',
    'Current Operation',
    ...MACHINE_ORDER.map((k) => MACHINE_LABEL[k]),
    'Skill',
    id ? 'Total Poin' : 'Total Points',
    'Grade',
  ];

  const aoa: (string | number)[][] = [header];
  operators.forEach((op, i) => {
    const doj = op.doj ? parseFlexibleDate(String(op.doj)) : null;
    const byCat: Record<string, number> = {};
    (op.machineBreakdown || []).forEach((m: any) => { byCat[m.category] = Number(m.points) || 0; });

    aoa.push([
      i + 1,
      String(op.nik || op.id || ''),
      String(op.name || ''),
      String(op.factory || ''),
      String(op.line || ''),
      doj && !isNaN(doj.getTime()) ? toExcelSerial(doj) : '',
      Number(op.tenureMonths) || 0,
      String(op.currentOperationDisplay && op.currentOperationDisplay !== '-' ? op.currentOperationDisplay : ''),
      ...MACHINE_ORDER.map((k) => byCat[k] || 0),
      Number(op.multiSkillCount) || 0,
      Number(op.totalPoints) || 0,
      String(op.gradeInfo?.label || (op.isHelper ? 'Helper' : '')),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const lastCol = header.length - 1;

  for (let r = 1; r < aoa.length; r++) {
    const c = ws[XLSX.utils.encode_cell({ r, c: 5 })];
    if (c && c.t === 'n') c.z = 'dd-mm-yyyy';
  }

  ws['!cols'] = [
    { wch: 6 }, { wch: 12 }, { wch: 30 }, { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 14 }, { wch: 34 },
    ...MACHINE_ORDER.map(() => ({ wch: 11 })),
    { wch: 8 }, { wch: 12 }, { wch: 11 },
  ];
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(aoa.length - 1, 0), c: lastCol } }) };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Operator Search');
  XLSX.writeFile(wb, filename);
}
