import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

// Don't throw at module load time — the app renders a helpful error state
// instead of crashing the entire module graph (which breaks SSR and dev HMR).
export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = supabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false },
      realtime: { params: { eventsPerSecond: 10 } },
    })
  : // Dummy client so imports don't crash; supabaseConfigured guard prevents
    // any actual calls when credentials are missing.
    createClient('https://placeholder.supabase.co', 'placeholder', {
      auth: { persistSession: false },
    });

export type ProxUser = {
  id: string;
  name: string;
  role: string;
  lat: number | null;
  lng: number | null;
  last_seen: string;
};

export type ProxMessage = {
  id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  created_at: string;
};
