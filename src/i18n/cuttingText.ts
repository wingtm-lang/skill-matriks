import { useLanguage } from './LanguageContext';

/**
 * Teks modul Cutting (Indonesia / Inggris).
 * Menambah bahasa lain: salin objek `en`, terjemahkan, lalu daftarkan di getCuttingText().
 * Catatan: pesan error dari Apps Script (mis. "NIK tidak ditemukan di date_of_join") tetap
 * berbahasa Indonesia karena dibuat di server.
 */
const id = {
  // ----- tab & umum -----
  tabMatrix: 'Matriks Skill',
  tabRanking: 'Ranking',
  tabInput: 'Input / Import',
  reload: 'Muat ulang',
  retry: 'Coba lagi',
  close: 'Tutup',
  cancel: 'Batal',
  loadingData: 'Memuat data...',
  editorNoFactory:
    'Akun editor Anda belum punya Default View factory spesifik, jadi belum bisa mengubah data. Hubungi admin master.',
  empty: (period: string, factory: string | null) =>
    `Belum ada penilaian cutting untuk ${period}${factory ? ` di ${factory}` : ''}.`,

  // ----- matriks -----
  kpiOperators: 'Operator',
  kpiTotalOperator: 'Total Operator',
  kpiPopulation: (factory: string) => `Populasi ${factory}`,
  kpiPeriod: 'Periode',
  kpiGrade: (g: string) => `Grade ${g}`,
  kpiOfTotal: 'dari total',
  kpiRangeTip: (range: string) => `Total nilai ${range}`,
  kpiAvgTotal: 'Rata-rata total',
  kpiAvgMastered: 'Rata-rata proses ≥2',
  matrixTitle: (period: string) => `Matriks Skill Cutting · ${period}`,
  searchPlaceholder: 'Cari nama / NIK',
  searchAria: 'Cari nama atau NIK',
  rowTitle: 'Klik untuk melihat tren',
  matrixNote: (period: string) =>
    `Hanya operator yang dinilai pada ${period} yang tampil. Operator resign disembunyikan. Klik baris untuk melihat tren.`,
  thNo: 'No',
  thNik: 'NIK',
  thName: 'Nama',
  thDoj: 'DOJ',
  thFactory: 'Factory',
  thTotal: 'Total',
  thMastered: 'Proses ≥2',
  thAverage: 'Rata-rata',
  thGrade: 'Grade',
  thRank: 'Rank',
  thMonth: 'Bulan',
  thTenure: 'Masa Kerja (Bln)',
  thSkill: 'Skill',
  thGradePoints: 'Grade (Poin)',
  pointsOf: (n: number) => `${n} Poin`,

  // ----- filter -----
  filterGrade: 'Grade',
  filterProcess: 'Proses',
  filterAllProcess: 'Semua proses',
  filterMinScore: 'Nilai ≥',
  filterReset: 'Reset filter',
  filterShowing: (shown: number, total: number) => `Menampilkan ${shown} dari ${total} operator`,
  filterNone: 'Tidak ada operator yang cocok dengan filter.',

  // ----- export XLSX -----
  exportButton: 'Export XLSX',
  exportTitle: 'Export XLSX Matriks Skill Cutting',
  exportSubtitle: 'Atur isi file sebelum diunduh.',
  exportScope: 'Cakupan periode',
  exportScopeMonth: (period: string) => `Bulan terpilih (${period})`,
  exportScopeAll: 'Semua riwayat penilaian',
  exportColumns: 'Kolom tambahan',
  exportIncludeDoj: 'Tanggal join (DOJ) dan masa kerja',
  exportIncludeSummary: 'Ringkasan (Total, Proses ≥2, Rata-rata, Grade)',
  exportPreview: (rows: number, operators: number) => `${rows} baris dari ${operators} operator akan diekspor.`,
  exportNoData: 'Tidak ada data untuk pilihan ini.',
  exportDownload: 'Unduh XLSX',
  exportFailed: (msg: string) => `Gagal membuat file: ${msg}. Pastikan paket 'xlsx' terpasang.`,

  // ----- ranking -----
  rankingTitle: (period: string) => `Ranking Cutting · ${period}`,
  scopeLabel: 'Cakupan',
  allFactories: 'Semua Factory',
  rankingNote: 'Urutan: total tertinggi. Nilai sama diurutkan dari tanggal join terlama.',

  // ----- tren -----
  trendMonth: 'Bulan',
  trendChartAria: 'Grafik tren total nilai per bulan',

  // ----- panel input -----
  factoryLabel: 'Factory',
  monthLabel: 'Bulan penilaian',
  modeForm: 'Form 1 Operator',
  modeImport: 'Import Excel',
  nikLabel: 'NIK Operator',
  nikPlaceholder: 'Contoh: 22102558',
  checkNik: 'Cek NIK',
  joinDate: 'Tanggal join',
  resignedBlocked: (name: string, date: string) => `${name} sudah resign (${date}), tidak bisa dinilai.`,
  scoreHeading: 'Nilai per proses (1 = dasar, 4 = terbaik)',
  totalLabel: 'Total',
  formFooter: (factory: string, period: string) =>
    `Disimpan untuk ${factory}, ${period}. Jika operator sudah dinilai bulan ini, Anda akan diminta konfirmasi menimpa.`,
  saveAssessment: 'Simpan Penilaian',
  downloadTemplate: (factory: string) => `Unduh Template (${factory})`,
  templateHint: (factory: string) =>
    `Template berisi operator aktif ${factory} beserta nilai terakhir. Isi kolom "Baru" dengan 1-4. Operator baru: isi NIK di baris kosong.`,
  templateFailed: (msg: string) => `Gagal membuat template: ${msg}. Pastikan paket 'xlsx' terpasang.`,
  chooseFile: 'Pilih file .xlsx yang sudah diisi',
  reading: 'Membaca file...',
  rejected: (n: number) => `File ditolak: ${n} kesalahan. Perbaiki lalu unggah ulang.`,
  moreErrors: (n: number) => `...dan ${n} lainnya.`,
  ready: (n: number, factory: string, period: string) => `${n} operator siap disimpan ke ${factory}, ${period}.`,
  skipped: (n: number) => `${n} baris dilewati karena kolom "Baru" kosong semua.`,
  serverValidates: 'Validasi NIK ke data karyawan dilakukan server saat menyimpan.',
  saveImport: 'Simpan Import',
  confirmTitle: 'Timpa penilaian yang sudah ada?',
  confirmBody: (dup: number, total: number, period: string) =>
    `${dup} dari ${total} operator sudah dinilai pada ${period}. Nilai lama pada baris tersebut akan diganti.`,
  confirmYes: 'Ya, Timpa',

  // ----- service -----
  errTimeout: 'Server tidak merespons (timeout).',
  errTimeoutSave: 'Server tidak merespons (timeout). Cek data sebelum menyimpan ulang.',
  errNetwork: 'Gagal terhubung ke server.',
  errInvalidJson: 'Respons server bukan JSON yang valid.',
  errLoad: 'Gagal memuat data cutting.',
  nikRequired: 'NIK wajib diisi.',
  nikNotFound: (nik: string) => `NIK ${nik} tidak ditemukan.`,
  saveOkDefault: 'Penilaian tersimpan.',
  saveFailDefault: 'Gagal menyimpan penilaian.',
  confirmDefault: 'Sebagian operator sudah dinilai pada bulan ini.',

  // ----- template & import (xlsx) -----
  tplSheet: 'Penilaian',
  tplPrefixPrev: 'Lalu',
  tplPrefixNew: 'Baru',
  tplTitle: (factory: string, period: string) => `Template Penilaian Cutting - ${factory} - ${period}`,
  tplInstruction:
    "Isi kolom 'Baru: ...' dengan nilai bulat 1-4. Kolom 'Lalu: ...' hanya referensi. Baris yang kolom 'Baru'-nya kosong semua dilewati. Operator baru: isi NIK di baris kosong.",
  impUnreadable: 'File tidak bisa dibaca. Pastikan formatnya .xlsx.',
  impHeaderMissing: "Header 'NIK' tidak ditemukan. Gunakan template terbaru dari tombol Unduh Template.",
  impColMissing: (label: string) => `Kolom 'Baru: ${label}' tidak ditemukan. Gunakan template terbaru.`,
  impNikEmpty: (line: number) => `Baris ${line}: NIK kosong tetapi ada nilai.`,
  impNikDup: (line: number, nik: string) => `Baris ${line} (NIK ${nik}): NIK ganda dalam file.`,
  impCell: (line: number, nik: string, label: string, value: string) =>
    `Baris ${line} (NIK ${nik}): '${label}' ${value === '' ? 'kosong' : `bernilai '${value}'`}, harus bilangan bulat 1-4.`,
  impNoValues: 'Tidak ada nilai baru yang terisi di file ini.',
};

export type CuttingText = typeof id;

const en: CuttingText = {
  tabMatrix: 'Skill Matrix',
  tabRanking: 'Ranking',
  tabInput: 'Input / Import',
  reload: 'Reload',
  retry: 'Try again',
  close: 'Close',
  cancel: 'Cancel',
  loadingData: 'Loading data...',
  editorNoFactory:
    'Your editor account has no specific Default View factory yet, so you cannot change data. Please contact the master admin.',
  empty: (period, factory) => `No cutting assessments for ${period}${factory ? ` in ${factory}` : ''} yet.`,

  kpiOperators: 'Operators',
  kpiTotalOperator: 'Total Operators',
  kpiPopulation: (factory) => `${factory} population`,
  kpiPeriod: 'Period',
  kpiGrade: (g) => `Grade ${g}`,
  kpiOfTotal: 'of total',
  kpiRangeTip: (range) => `Total score ${range}`,
  kpiAvgTotal: 'Average total',
  kpiAvgMastered: 'Avg processes ≥2',
  matrixTitle: (period) => `Cutting Skill Matrix · ${period}`,
  searchPlaceholder: 'Search name / NIK',
  searchAria: 'Search by name or NIK',
  rowTitle: 'Click to view trend',
  matrixNote: (period) =>
    `Only operators assessed in ${period} are shown. Resigned operators are hidden. Click a row to see the trend.`,
  thNo: 'No',
  thNik: 'NIK',
  thName: 'Name',
  thDoj: 'DOJ',
  thFactory: 'Factory',
  thTotal: 'Total',
  thMastered: 'Processes ≥2',
  thAverage: 'Average',
  thGrade: 'Grade',
  thRank: 'Rank',
  thMonth: 'Month',
  thTenure: 'Tenure (Mo)',
  thSkill: 'Skill',
  thGradePoints: 'Grade (Points)',
  pointsOf: (n) => `${n} Points`,

  filterGrade: 'Grade',
  filterProcess: 'Process',
  filterAllProcess: 'All processes',
  filterMinScore: 'Score ≥',
  filterReset: 'Reset filters',
  filterShowing: (shown, total) => `Showing ${shown} of ${total} operators`,
  filterNone: 'No operators match the filters.',

  exportButton: 'Export XLSX',
  exportTitle: 'Export Cutting Skill Matrix XLSX',
  exportSubtitle: 'Set the file contents before downloading.',
  exportScope: 'Period scope',
  exportScopeMonth: (period) => `Selected month (${period})`,
  exportScopeAll: 'All assessment history',
  exportColumns: 'Extra columns',
  exportIncludeDoj: 'Date of join (DOJ) and tenure',
  exportIncludeSummary: 'Summary (Total, Processes ≥2, Average, Grade)',
  exportPreview: (rows, operators) => `${rows} rows from ${operators} operators will be exported.`,
  exportNoData: 'No data for this selection.',
  exportDownload: 'Download XLSX',
  exportFailed: (msg) => `Failed to create file: ${msg}. Make sure the 'xlsx' package is installed.`,

  rankingTitle: (period) => `Cutting Ranking · ${period}`,
  scopeLabel: 'Scope',
  allFactories: 'All Factories',
  rankingNote: 'Order: highest total first. Ties are ordered by earliest date of join.',

  trendMonth: 'Month',
  trendChartAria: 'Chart of total score per month',

  factoryLabel: 'Factory',
  monthLabel: 'Assessment month',
  modeForm: 'Single Operator Form',
  modeImport: 'Excel Import',
  nikLabel: 'Operator NIK',
  nikPlaceholder: 'e.g. 22102558',
  checkNik: 'Check NIK',
  joinDate: 'Date of join',
  resignedBlocked: (name, date) => `${name} has resigned (${date}) and cannot be assessed.`,
  scoreHeading: 'Score per process (1 = basic, 4 = best)',
  totalLabel: 'Total',
  formFooter: (factory, period) =>
    `Saved for ${factory}, ${period}. If the operator is already assessed this month, you will be asked to confirm overwriting.`,
  saveAssessment: 'Save Assessment',
  downloadTemplate: (factory) => `Download Template (${factory})`,
  templateHint: (factory) =>
    `The template lists active ${factory} operators with their latest scores. Fill the "New" columns with 1-4. For new operators, enter the NIK in a blank row.`,
  templateFailed: (msg) => `Failed to create template: ${msg}. Make sure the 'xlsx' package is installed.`,
  chooseFile: 'Choose the filled .xlsx file',
  reading: 'Reading file...',
  rejected: (n) => `File rejected: ${n} errors. Fix them and upload again.`,
  moreErrors: (n) => `...and ${n} more.`,
  ready: (n, factory, period) => `${n} operators ready to be saved to ${factory}, ${period}.`,
  skipped: (n) => `${n} rows skipped because all "New" columns are empty.`,
  serverValidates: 'NIKs are validated against employee data by the server when saving.',
  saveImport: 'Save Import',
  confirmTitle: 'Overwrite existing assessments?',
  confirmBody: (dup, total, period) =>
    `${dup} of ${total} operators are already assessed in ${period}. Their previous scores will be replaced.`,
  confirmYes: 'Yes, Overwrite',

  errTimeout: 'The server did not respond (timeout).',
  errTimeoutSave: 'The server did not respond (timeout). Check the data before saving again.',
  errNetwork: 'Could not connect to the server.',
  errInvalidJson: 'The server response is not valid JSON.',
  errLoad: 'Failed to load cutting data.',
  nikRequired: 'NIK is required.',
  nikNotFound: (nik) => `NIK ${nik} was not found.`,
  saveOkDefault: 'Assessment saved.',
  saveFailDefault: 'Failed to save the assessment.',
  confirmDefault: 'Some operators are already assessed this month.',

  tplSheet: 'Assessment',
  tplPrefixPrev: 'Previous',
  tplPrefixNew: 'New',
  tplTitle: (factory, period) => `Cutting Assessment Template - ${factory} - ${period}`,
  tplInstruction:
    "Fill the 'New: ...' columns with whole numbers 1-4. 'Previous: ...' columns are reference only. Rows whose 'New' columns are all empty are skipped. For new operators, enter the NIK in a blank row.",
  impUnreadable: 'The file could not be read. Make sure it is an .xlsx file.',
  impHeaderMissing: "The 'NIK' header was not found. Use the latest template from the Download Template button.",
  impColMissing: (label) => `Column 'New: ${label}' was not found. Use the latest template.`,
  impNikEmpty: (line) => `Row ${line}: NIK is empty but scores are filled.`,
  impNikDup: (line, nik) => `Row ${line} (NIK ${nik}): duplicate NIK in the file.`,
  impCell: (line, nik, label, value) =>
    `Row ${line} (NIK ${nik}): '${label}' ${value === '' ? 'is empty' : `is '${value}'`}, must be a whole number 1-4.`,
  impNoValues: 'No new scores are filled in this file.',
};

export function getCuttingText(language: string): CuttingText {
  return language === 'id' ? id : en;
}

export function useCuttingText(): CuttingText {
  const { language } = useLanguage();
  return getCuttingText(language);
}
