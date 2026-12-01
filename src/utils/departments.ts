import { Department } from '../types';
import { normalizeFactoryName } from './ieCalculations';

export type { Department };
export type BaseRole = 'viewer' | 'editor' | 'admin master';

export const DEPARTMENTS: { id: Department; label: string }[] = [
  { id: 'cutting', label: 'Cutting' },
  { id: 'sewing', label: 'Sewing' },
  { id: 'finishing', label: 'Finishing' },
  { id: 'qc', label: 'QC' },
  { id: 'mechanic', label: 'Mechanic' },
  { id: 'sample', label: 'Sample' },
];

const ALL_DEPARTMENT_IDS: Department[] = DEPARTMENTS.map((d) => d.id);

/**
 * Parse isi kolom AM (Log In Roles). Aturan sama dengan parseRole() di Apps Script:
 *  - "admin master" / "admin" / "super admin"  -> admin master (semua departemen)
 *  - "editor cutting, sewing"                  -> editor + daftar departemen
 *  - "editor" saja (akun lama)                 -> editor sewing
 *  - lainnya                                   -> viewer
 */
export function parseRoleString(raw: any): { role: BaseRole; departments: Department[] } {
  if (!raw) return { role: 'viewer', departments: [] };
  const str = String(raw).trim().toLowerCase();

  if (str.includes('master') || str === 'admin' || str === 'super admin' || str === 'superadmin') {
    return { role: 'admin master', departments: [...ALL_DEPARTMENT_IDS] };
  }

  if (str.includes('edit') || str === 'spv' || str === 'supervisor') {
    const depts = ALL_DEPARTMENT_IDS.filter((d) => str.includes(d));
    return { role: 'editor', departments: depts.length > 0 ? depts : ['sewing'] };
  }

  return { role: 'viewer', departments: [] };
}

/** Teks yang ditulis ke kolom AM, contoh: "editor cutting, sewing". */
export function formatRoleForSheet(role: BaseRole, departments: Department[] = []): string {
  if (role === 'admin master') return 'admin master';
  if (role === 'viewer') return 'viewer';
  const ordered = ALL_DEPARTMENT_IDS.filter((d) => departments.includes(d));
  return `editor ${(ordered.length > 0 ? ordered : ['sewing']).join(', ')}`;
}

export function isAllFactoryView(view?: string | null): boolean {
  return !view || /^all(\s*factory|\s*factories)?$/i.test(String(view).trim());
}

/**
 * Boleh mengubah data departemen tertentu?
 *  - admin master: selalu boleh
 *  - editor: harus memegang departemen itu DAN punya factory spesifik (restrictedFactory).
 *    Jika targetFactory diisi, harus sama dengan factory milik editor.
 *  - viewer: tidak boleh
 */
export function canEditDepartment(
  user: { role: BaseRole; departments?: Department[] } | null | undefined,
  dept: Department,
  restrictedFactory: string | null,
  targetFactory?: string | null
): boolean {
  if (!user) return false;
  if (user.role === 'admin master') return true;
  if (user.role !== 'editor') return false;
  if (!(user.departments || []).includes(dept)) return false;
  if (!restrictedFactory) return false;
  if (targetFactory && normalizeFactoryName(targetFactory) !== normalizeFactoryName(restrictedFactory)) {
    return false;
  }
  return true;
}
