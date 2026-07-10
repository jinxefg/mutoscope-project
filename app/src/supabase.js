// Supabase client — auth + cross-device sync live behind these two env vars.
// When the vars are absent the app runs local-only: no login screen, no sync,
// zero code changes needed to turn it on later (the Read Later pattern).
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const syncConfigured = Boolean(url && key);

export const supabase = syncConfigured
  ? createClient(url, key, {
      auth: {
        // Magic-link redirects land with tokens in the URL hash —
        // detectSessionInUrl picks them up and stores the session.
        // supabase-js defaults to the implicit flow, which is the one that
        // survives phone-mail-app link opens (the Marginalia lesson).
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

// Server-side short-link resolve (mu_resolve in schema.sql): TikTok share
// links (/t/…, vm.…) redirect to the canonical post URL, but browsers can't
// read a cross-origin redirect and TikTok's oEmbed 400s on the short form —
// only a server hop can follow it. Returns the resolved URL string, or null
// when the RPC isn't installed / errors / we're signed out (the app then
// keeps the honest "Open on TikTok" fallback it has today).
export async function resolveShortLink(shortUrl) {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc("mu_resolve", { short_url: shortUrl });
    if (error || typeof data !== "string" || !data || data === shortUrl) return null;
    return data;
  } catch {
    return null;
  }
}

// Raw Supabase auth errors are hostile ("email rate limit exceeded") —
// translate the ones people actually hit.
export function friendlyAuthError(error) {
  const msg = (error && error.message) || "Something went wrong.";
  if (/rate limit/i.test(msg))
    return "Email limit reached for now — wait a bit, or sign in with your password instead.";
  if (/invalid login credentials/i.test(msg))
    return "Email or password didn't match.";
  if (/at least 6/i.test(msg) || /password should be/i.test(msg))
    return "Password needs at least 6 characters.";
  if (/network|fetch/i.test(msg))
    return "Couldn't reach the server — check your connection and try again.";
  return msg;
}
