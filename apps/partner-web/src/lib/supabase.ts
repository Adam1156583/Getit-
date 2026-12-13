import { createClient } from '@supabase/supabase-js';
import { Database } from '@getit/shared';

const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL?.trim() || 'https://zhfxoktchfrbjszkkngq.supabase.co';
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  'sb_publishable_ZukYmaz7Q9CZ_WTrsxYzrw_nqCJWcAb';

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
  },
});
