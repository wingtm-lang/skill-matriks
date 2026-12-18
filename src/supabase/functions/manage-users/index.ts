// Edge Function: kelola akun. Hanya admin master yang boleh.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (success: boolean, message: string) =>
  new Response(JSON.stringify({ success, message }), { headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const { data: auth } = await db.auth.getUser(token);
    if (!auth.user) return reply(false, 'Silakan login ulang.');
    const { data: me } = await db.from('profiles').select('role').eq('id', auth.user.id).maybeSingle();
    if (me?.role !== 'admin master') return reply(false, 'Hanya admin master yang boleh mengelola pengguna.');

    const b = await req.json();
    const nik = String(b.nik || '').trim();
    if (!nik) return reply(false, 'NIK wajib diisi.');
    const email = `${nik.toLowerCase()}@users.winners.internal`;
    const fields = {
      nama: String(b.name || nik).trim(),
      role: b.role,
      departments: b.role === 'editor' ? b.departments : [],
      default_factory: b.defaultView || 'All Factory',
    };
    const { data: target } = await db.from('profiles').select('id, role').ilike('nik', nik).maybeSingle();

    if (b.action === 'create') {
      if (target) return reply(false, `NIK ${nik} sudah terdaftar.`);
      const { data, error } = await db.auth.admin.createUser({ email, password: String(b.password).trim(), email_confirm: true });
      if (error) return reply(false, error.message);
      const ins = await db.from('profiles').insert({ id: data.user.id, nik, ...fields });
      if (ins.error) {
        await db.auth.admin.deleteUser(data.user.id);
        return reply(false, ins.error.message);
      }
      return reply(true, `Pengguna ${fields.nama} (${nik}) berhasil ditambahkan.`);
    }

    if (!target) return reply(false, `NIK ${nik} tidak ditemukan.`);
    const self = target.id === auth.user.id;

    if (b.action === 'update') {
      if (self && b.role !== 'admin master') return reply(false, 'Tidak bisa menurunkan role akun sendiri.');
      const up = await db.from('profiles').update(fields).eq('id', target.id);
      if (up.error) return reply(false, up.error.message);
      if (b.password) {
        const pw = await db.auth.admin.updateUserById(target.id, { password: String(b.password).trim() });
        if (pw.error) return reply(false, pw.error.message);
      }
      return reply(true, `Data pengguna ${nik} berhasil diperbarui.`);
    }
    if (b.action === 'defaultView') {
      const up = await db.from('profiles').update({ default_factory: b.defaultView }).eq('id', target.id);
      return up.error ? reply(false, up.error.message) : reply(true, 'Tampilan default diperbarui.');
    }
    if (b.action === 'delete') {
      if (self) return reply(false, 'Tidak bisa menghapus akun sendiri.');
      const del = await db.auth.admin.deleteUser(target.id);
      return del.error ? reply(false, del.error.message) : reply(true, `Pengguna ${nik} dihapus.`);
    }
    return reply(false, 'Aksi tidak dikenali.');
  } catch (e) {
    return reply(false, String((e as Error).message || e));
  }
});
