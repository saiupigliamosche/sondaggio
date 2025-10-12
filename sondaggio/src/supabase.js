import { createClient } from "@supabase/supabase-js";

// *** INCOLLA I TUOI VALORI ***
const SUPABASE_URL = "https://gtfjnkcpdatkkdujemvq.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd0Zmpua2NwZGF0a2tkdWplbXZxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTg3ODU5MjMsImV4cCI6MjA3NDM2MTkyM30.o1AOD8vz1v6D0crywhdNiDgABxraOckT2CxKGwAWAeg";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true, // IMPORTANTISSIMO per gestire i callback
    flowType: "pkce",         // robusto anche per Safari/iOS
  },
});
