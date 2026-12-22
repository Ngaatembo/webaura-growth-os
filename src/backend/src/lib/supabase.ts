import { createClient, SupabaseClient } from '@supabase/supabase-js';

let supabaseClient: SupabaseClient | null = null;

export function getSupabaseClient(env: { SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string }): SupabaseClient {
  if (!supabaseClient) {
    supabaseClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return supabaseClient;
}

// Re-export for convenience
export const supabase = {
  from: (table: string) => getSupabaseClient({} as any).from(table),
  auth: getSupabaseClient({} as any).auth,
  rpc: (fn: string, params: any) => getSupabaseClient({} as any).rpc(fn, params),
  storage: getSupabaseClient({} as any).storage,
};