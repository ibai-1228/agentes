import type { SupabaseClient } from '@supabase/supabase-js';
import { isNative } from '../platform';

import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from '../config';

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || PUBLIC_SUPABASE_URL;
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || PUBLIC_SUPABASE_ANON_KEY;

export const cloudConfigured = Boolean(url && key && !url.includes('TU-PROYECTO'));

let client: Promise<SupabaseClient> | null = null;

/** Carga supabase-js solo cuando hace falta (el modo local no lo descarga). */
export function getSupabase(): Promise<SupabaseClient> {
  if (!cloudConfigured) return Promise.reject(new Error('Supabase no configurado'));
  if (!client) {
    client = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(url!, key!, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          // En Capacitor/Tauri no hay redirecciones de URL: usamos email + contraseña / código.
          detectSessionInUrl: !isNative,
          storageKey: 'pixel-workers-auth',
        },
        realtime: { params: { eventsPerSecond: 20 } },
      }),
    );
  }
  return client;
}
