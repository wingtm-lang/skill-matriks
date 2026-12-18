import { AuthUser, UserAccount, Department } from "../types";
import { parseRoleString, isAllFactoryView } from "./departments";
import { supabase, nikToEmail } from "./supabaseClient";

const AUTH_USER_KEY = "WINNERS_AUTH_USER_V2";
type Role = 'viewer' | 'editor' | 'admin master';
type Result = { success: boolean; message: string };

export function normalizeRole(rawRole: any): Role {
  return parseRoleString(rawRole).role;
}

export function resolveDepartments(rawRole: any, explicit?: any): Department[] {
  const parsed = parseRoleString(rawRole);
  if (parsed.role !== 'editor') return parsed.departments;
  if (Array.isArray(explicit) && explicit.length > 0) return explicit as Department[];
  return parsed.departments;
}

const toAccount = (p: any): UserAccount => ({
  nik: p.nik,
  name: p.nama || p.nik,
  role: normalizeRole(p.role),
  departments: resolveDepartments(p.role, p.departments),
  defaultView: p.default_factory || 'All Factory',
});

// Data ini hanya untuk tampilan. Hak akses sebenarnya dicek di database (RLS).
export function getStoredAuthUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && parsed.nik ? (parsed as AuthUser) : null;
  } catch {
    return null;
  }
}

export function setStoredAuthUser(user: AuthUser | null): void {
  try {
    if (user) localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(AUTH_USER_KEY);
  } catch (e) {
    console.warn("Gagal menyimpan sesi", e);
  }
}

export function clearStoredAuthUser(): void {
  setStoredAuthUser(null);
  supabase.auth.signOut();
}

export async function authenticateUser(
  nikInput: string,
  passwordInput: string
): Promise<{ success: boolean; user?: AuthUser; message?: string }> {
  const nik = String(nikInput || "").trim();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: nikToEmail(nik),
    password: String(passwordInput || "").trim(),
  });
  if (error || !data.user) return { success: false, message: "NIK atau Password salah." };

  const { data: profile } = await supabase.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
  if (!profile) {
    await supabase.auth.signOut();
    return { success: false, message: "Akun belum punya profil. Hubungi admin master." };
  }
  const user = toAccount(profile) as AuthUser;
  setStoredAuthUser(user);
  return { success: true, user };
}

export async function fetchUsersList(): Promise<UserAccount[]> {
  const { data, error } = await supabase.from('profiles').select('*').order('nama');
  if (error) throw new Error(error.message);
  return (data || []).map(toAccount);
}

async function manageUsers(body: Record<string, unknown>): Promise<Result> {
  const { data, error } = await supabase.functions.invoke('manage-users', { body });
  if (error) return { success: false, message: error.message };
  return data as Result;
}

interface UserInput {
  nik: string;
  name: string;
  password?: string;
  role: Role;
  departments?: Department[];
  defaultView?: string;
}

function checkUser(u: UserInput): string {
  if (!u.nik.trim()) return "NIK wajib diisi.";
  if (!u.name.trim()) return "Nama / Log In Profile wajib diisi.";
  if (u.password && u.password.trim().length < 6) return "Password minimal 6 karakter.";
  if (u.role === 'editor' && !(u.departments || []).length) return "Editor wajib dipilihkan minimal satu departemen.";
  if (u.role === 'editor' && isAllFactoryView(u.defaultView)) return "Editor wajib punya Tampilan Default factory spesifik (bukan All Factory).";
  return "";
}

export async function addNewUser(user: UserInput & { password: string }): Promise<Result> {
  const message = checkUser(user) || (user.password.trim() ? "" : "Password wajib diisi.");
  return message ? { success: false, message } : manageUsers({ action: 'create', ...user });
}

export async function updateUserAccount(user: UserInput): Promise<Result> {
  const message = checkUser(user);
  return message ? { success: false, message } : manageUsers({ action: 'update', ...user });
}

export async function updateUserDefaultView(nik: string, defaultView: string): Promise<Result> {
  const res = await manageUsers({ action: 'defaultView', nik, defaultView });
  const me = getStoredAuthUser();
  if (res.success && me && me.nik.toLowerCase() === nik.trim().toLowerCase()) {
    setStoredAuthUser({ ...me, defaultView });
  }
  return res;
}

export async function deleteUser(nik: string): Promise<Result> {
  return manageUsers({ action: 'delete', nik });
}

export async function changePassword(nik: string, oldPassword: string, newPassword: string): Promise<Result> {
  if (newPassword.trim().length < 6) return { success: false, message: "Password baru minimal 6 karakter." };
  const check = await supabase.auth.signInWithPassword({ email: nikToEmail(nik), password: oldPassword.trim() });
  if (check.error) return { success: false, message: "Password saat ini salah." };
  const { error } = await supabase.auth.updateUser({ password: newPassword.trim() });
  return error
    ? { success: false, message: error.message }
    : { success: true, message: "Password berhasil diubah." };
}
