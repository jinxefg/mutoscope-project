// Supabase REMOVED — interim local-only mode (2026-12-09, Allysa's call).
//
// The whole fleet is moving OFF Supabase (its free-tier auto-pause kept taking
// the apps down). Until the PocketBase host is up, Mutoscope runs purely
// local — no sign-in, no sync, no friends feed, no server-side resolver calls.
// That's the path the app already took whenever the backend env vars were
// absent; this module just makes it unconditional so a deploy can't re-point
// at the dead host.
//
// syncConfigured is hard-false, so App.jsx never builds a sync engine, never
// renders the login screen, and never makes a Supabase call. Nothing here
// imports @supabase/supabase-js anymore.
//
// Reversing this is the PocketBase port (resolver RPCs become PB JS hook
// routes): see projects/pocketbase-migration/MUTOSCOPE-PORT.md. The merge
// engine in sync.js is untouched.

export const syncConfigured = false;
export const supabase = null;

// Server-side TikTok short-link resolve (was the mu_resolve RPC). It was always
// null-safe when signed out, and in local-only mode supabase is null so this
// just returns null — App.jsx then keeps its honest "Open on TikTok" fallback.
// The PocketBase port restores it as a JS hook route.
export async function resolveShortLink(_shortUrl) {
  return null;
}

// Raw auth errors are hostile — translate the ones people actually hit. Kept
// (pure, no dependency) so the dormant auth UI still compiles; unused while
// local-only.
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
