import { createClient } from '@supabase/supabase-js';

// @ts-ignore - disediakan Vite
const url: string = import.meta.env.VITE_SUPABASE_URL;
// @ts-ignore - anon/publishable key, memang boleh ada di browser (dilindungi RLS)
const anonKey: string = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(url, anonKey);

export const nikToEmail = (nik: string) => `${String(nik).trim().toLowerCase()}@users.winners.internal`;
