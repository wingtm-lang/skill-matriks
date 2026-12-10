import { useLanguage } from './LanguageContext';

/**
 * Teks menu Riwayat Style (Indonesia / Inggris).
 * Menambah bahasa lain: salin objek `en`, terjemahkan, lalu daftarkan di getStyleHistoryText().
 * Pesan error yang dibuat Apps Script tetap berbahasa Indonesia.
 */
const id = {
  menu: 'Riwayat Style',
  title: (factory: string, line: string) => `Riwayat Style · ${factory} • ${line}`,
  subtitle: 'Style yang pernah berjalan di line ini, beserta proses, operator, pcs tertinggi, dan efisiensi.',
  searchPlaceholder: 'Cari no style',
  searchAria: 'Cari nomor style',
  exportAll: 'Export Excel',
  exportStyle: 'Export style ini',
  reload: 'Muat ulang',
  retry: 'Coba lagi',
  close: 'Tutup',
  loading: 'Memuat riwayat style...',
  summaryCount: (n: number, total: number) => (n === total ? `${total} style pernah berjalan` : `Menampilkan ${n} dari ${total} style`),
  noData: (factory: string, line: string) => `Belum ada riwayat style di ${factory} • ${line}.`,
  noMatch: 'Tidak ada style yang cocok dengan pencarian.',

  // tabel style
  thStyle: 'No Style',
  thPeriod: 'Tanggal Jalan',
  thDays: 'Hari',
  thProcesses: 'Proses',
  thOperators: 'Operator',
  thAvgEff: 'Rata-rata Efisiensi',
  avgTip: 'Rata-rata Production Rate semua record style ini (hanya record dengan rate > 0).',
  expandAria: (style: string) => `Buka atau tutup detail style ${style}`,

  // tabel proses
  thProcess: 'Proses',
  thMachine: 'Mesin',
  thOperator: 'Operator',
  thMaxPcs: 'Max Pcs',
  thEff: 'Efisiensi',
  pcsTip: 'Pcs tertinggi dalam satu hari',
  effTip: (points: number) => `Efisiensi tertinggi sepanjang waktu · ${points} Poin`,
  onDate: (date: string) => `pada ${date}`,
  lastRun: (date: string) => `terakhir jalan ${date}`,
  clickOperator: 'Klik untuk melihat detail operator',

  // detail operator
  opDetail: 'Detail Operator',
  opGradePoints: 'Grade (Poin)',
  opPoints: (n: number) => `${n} Poin`,
  opSkills: 'Skill',
  opTenure: 'Masa Kerja',
  opMonths: (n: number) => `${n} bln`,
  opNoGrade: 'Data poin operator tidak tersedia pada periode yang dipilih.',
  opHistory: 'Riwayat seluruh line',
  thLine: 'Line',
  lineCurrentTip: 'Line yang sedang dilihat',
  lineOtherTip: (factory: string, line: string) => `Dikerjakan di line lain: ${factory} • ${line}`,
  lineLegend: 'Pil kuning = dikerjakan di line lain',
  opMachines: 'Poin per mesin',
  opNoMachines: 'Belum ada poin mesin',
  opCurrentOp: 'Current Operation',
  opCurrentDate: (date: string) => `data terakhir ${date}`,
  opHistoryLoading: 'Memuat riwayat...',
  opNoHistory: 'Belum ada riwayat style untuk operator ini di line ini.',
  opTotalOf: (n: number, max: number) => `${n} / ${max} Poin`,

  // error
  errTimeout: 'Server tidak merespons (timeout).',
  errNetwork: 'Gagal terhubung ke server.',
  errInvalidJson: 'Respons server bukan JSON yang valid.',
  errLoad: 'Gagal memuat riwayat style.',
  errOutdated: 'Apps Script belum versi terbaru (aksi getStyleHistory belum ada). Deploy New version, lalu muat ulang.',
  errOutdatedOp: 'Apps Script belum versi terbaru (aksi getOperatorHistory belum ada). Deploy New version, lalu coba lagi.',
  exportFailed: (msg: string) => `Gagal membuat file: ${msg}. Pastikan paket 'xlsx' terpasang.`,

  // file Excel
  sheetSummary: 'Ringkasan Style',
  sheetDetail: 'Detail Proses',
  xFirst: 'Tanggal Pertama',
  xLast: 'Tanggal Terakhir',
  xAvgEff: 'Rata-rata Efisiensi (%)',
  xNik: 'NIK',
  xMaxPcsDate: 'Tanggal Max Pcs',
  xMaxEff: 'Efisiensi Max (%)',
};

export type StyleHistoryText = typeof id;

const en: StyleHistoryText = {
  menu: 'Style History',
  title: (factory, line) => `Style History · ${factory} • ${line}`,
  subtitle: 'Styles that have run on this line, with their processes, operators, highest pcs, and efficiency.',
  searchPlaceholder: 'Search style no',
  searchAria: 'Search style number',
  exportAll: 'Export Excel',
  exportStyle: 'Export this style',
  reload: 'Reload',
  retry: 'Try again',
  close: 'Close',
  loading: 'Loading style history...',
  summaryCount: (n, total) => (n === total ? `${total} styles have run` : `Showing ${n} of ${total} styles`),
  noData: (factory, line) => `No style history in ${factory} • ${line} yet.`,
  noMatch: 'No styles match your search.',

  thStyle: 'Style No',
  thPeriod: 'Run Dates',
  thDays: 'Days',
  thProcesses: 'Processes',
  thOperators: 'Operators',
  thAvgEff: 'Avg Efficiency',
  avgTip: 'Average Production Rate of all records of this style (only records with rate > 0).',
  expandAria: (style) => `Toggle details of style ${style}`,

  thProcess: 'Process',
  thMachine: 'Machine',
  thOperator: 'Operator',
  thMaxPcs: 'Max Pcs',
  thEff: 'Efficiency',
  pcsTip: 'Highest pcs in a single day',
  effTip: (points) => `All-time highest efficiency · ${points} Points`,
  onDate: (date) => `on ${date}`,
  lastRun: (date) => `last run ${date}`,
  clickOperator: 'Click to view operator details',

  opDetail: 'Operator Details',
  opGradePoints: 'Grade (Points)',
  opPoints: (n) => `${n} Points`,
  opSkills: 'Skills',
  opTenure: 'Tenure',
  opMonths: (n) => `${n} mo`,
  opNoGrade: 'Operator point data is not available for the selected period.',
  opHistory: 'History across all lines',
  thLine: 'Line',
  lineCurrentTip: 'The line currently being viewed',
  lineOtherTip: (factory, line) => `Worked on another line: ${factory} • ${line}`,
  lineLegend: 'Yellow pill = worked on another line',
  opMachines: 'Points per machine',
  opNoMachines: 'No machine points yet',
  opCurrentOp: 'Current Operation',
  opCurrentDate: (date) => `last record ${date}`,
  opHistoryLoading: 'Loading history...',
  opNoHistory: 'No style history for this operator on this line yet.',
  opTotalOf: (n, max) => `${n} / ${max} Points`,

  errTimeout: 'The server did not respond (timeout).',
  errNetwork: 'Could not connect to the server.',
  errInvalidJson: 'The server response is not valid JSON.',
  errLoad: 'Failed to load style history.',
  errOutdated: 'Apps Script is not the latest version (getStyleHistory is missing). Deploy a New version and reload.',
  errOutdatedOp: 'Apps Script is not the latest version (getOperatorHistory is missing). Deploy a New version and try again.',
  exportFailed: (msg) => `Failed to create file: ${msg}. Make sure the 'xlsx' package is installed.`,

  sheetSummary: 'Style Summary',
  sheetDetail: 'Process Detail',
  xFirst: 'First Date',
  xLast: 'Last Date',
  xAvgEff: 'Avg Efficiency (%)',
  xNik: 'NIK',
  xMaxPcsDate: 'Max Pcs Date',
  xMaxEff: 'Max Efficiency (%)',
};

export function getStyleHistoryText(language: string): StyleHistoryText {
  return language === 'id' ? id : en;
}

export function useStyleHistoryText(): StyleHistoryText {
  const { language } = useLanguage();
  return getStyleHistoryText(language);
}
