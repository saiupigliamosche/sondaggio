// src/supabase.js
import { createClient } from "@supabase/supabase-js";

// === CREDENZIALI DEL TUO PROGETTO ===
const SUPABASE_URL = "https://gtfjnkcpdatkkdujemvq.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd0Zmpua2NwZGF0a2tkdWplbXZxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTg3ODU5MjMsImV4cCI6MjA3NDM2MTkyM30.o1AOD8vz1v6D0crywhdNiDgABxraOckT2CxKGwAWAeg";

// Per la Realtime e l’auth sul link pubblico
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,           // mantieni la sessione tra refresh
    autoRefreshToken: true,
    detectSessionInUrl: true,       // serve per il magic link
  },
  realtime: { params: { eventsPerSecond: 3 } },
});