/**
 * ============================================================================
 * KLASIFIKASI KATEGORI MESIN (satu aturan untuk semua parser)
 * ============================================================================
 * Nilai kolom Q (Machine Category) di sheet by_worker:
 *   MANUAL, AUTOMATE, BUTTON HOLE, BUTTON SET, FLATSEAM (COVERSTITCH), LOCKSTITCH, OVERLOCK, SPECIAL
 *
 * Aturan:
 *  - MANUAL   : operator dianggap HELPER. Baris MANUAL TIDAK PERNAH dihitung (poin 0, bukan skill mesin).
 *  - AUTOMATE : kategori ke-7 yang berdiri sendiri (kolom Automate, setelah Special).
 *  - Chainstitch/Kansai/Coverstitch -> FLATSEAM.  Bartack/Press -> SPECIAL.
 *  - Pencocokan memakai kata utuh (bukan potongan huruf), sehingga "BUTTON HOLE" tidak lagi
 *    dianggap OVERLOCK karena mengandung "OL".
 *  - Kategori kosong: ditebak dari nama mesin. Tidak dikenali sama sekali: SPECIAL (perilaku lama).
 * ============================================================================
 */

export type ScoredMachineField =
  | 'lockstitch'
  | 'overlock'
  | 'flatseam'
  | 'special'
  | 'buttonHole'
  | 'buttonSet'
  | 'automate';

/** Urutan kolom di Skill Matrix. Automate tepat setelah Special. */
export const SCORED_MACHINE_FIELDS: ScoredMachineField[] = [
  'lockstitch',
  'overlock',
  'flatseam',
  'special',
  'automate',
  'buttonHole',
  'buttonSet',
];

export type MachineClass = ScoredMachineField | 'manual';

const norm = (v: any): string =>
  String(v ?? '')
    .toUpperCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** true bila salah satu token muncul sebagai kata utuh di teks. */
function hasWord(text: string, tokens: string[]): boolean {
  return tokens.some((tok) => new RegExp(`(^|[^A-Z0-9])${tok.replace(/\s+/g, '\\s*')}([^A-Z0-9]|$)`).test(text));
}

function classifyText(text: string): MachineClass | null {
  if (!text) return null;
  if (hasWord(text, ['MANUAL'])) return 'manual';
  if (hasWord(text, ['AUTOMATE', 'AUTOMATIC', 'OTOMATIS'])) return 'automate';
  if (hasWord(text, ['BUTTON HOLE', 'BUTTONHOLE', 'BH', 'LUBANG KANCING'])) return 'buttonHole';
  if (hasWord(text, ['BUTTON SET', 'BUTTONSET', 'BS', 'PASANG KANCING'])) return 'buttonSet';
  if (hasWord(text, ['FLATSEAM', 'FLAT SEAM', 'COVERSTITCH', 'COVER STITCH', 'CHAINSTITCH', 'CHAIN STITCH', 'KANSAI', 'FS', 'KAM', 'CS'])) return 'flatseam';
  if (hasWord(text, ['SPECIAL', 'BARTACK', 'BAR TACK', 'PRESS', 'HEAT TRANSFER', 'SP', 'BT'])) return 'special';
  if (hasWord(text, ['LOCKSTITCH', 'SINGLE NEEDLE', '1NEEDLE', '1 NEEDLE', 'SN'])) return 'lockstitch';
  if (hasWord(text, ['OVERLOCK', 'OBRAS', '2NEEDLE', '2 NEEDLE', 'OL'])) return 'overlock';
  return null;
}

/** Kategori yang DIKENALI dari teks kategori (kolom Q); null bila tidak dikenali. */
export function recognizeMachineClass(rawCategory: any): MachineClass | null {
  return classifyText(norm(rawCategory));
}

/**
 * Tentukan kategori satu baris data.
 * @param rawCategory isi kolom Q (Machine Category)
 * @param machineName isi kolom H (Machine), dipakai bila kategori kosong
 * @returns 'manual' | nama field mesin. Tidak dikenali -> 'special' (perilaku lama).
 */
export function classifyMachine(rawCategory: any, machineName: any = ''): MachineClass {
  const cat = norm(rawCategory);
  if (cat) {
    const byCat = classifyText(cat);
    if (byCat) return byCat;
    return 'special';
  }
  const byName = classifyText(norm(machineName));
  return byName ?? 'special';
}

/** true bila baris ini MANUAL (helper): tidak boleh dihitung sebagai poin maupun skill. */
export function isManualCategory(rawCategory: any): boolean {
  return classifyText(norm(rawCategory)) === 'manual';
}
