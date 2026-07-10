# Mutoscope — real-device test links

Links captured from Allysa's actual iPhone to verify against, not desktop guesses.

## Short links (the class that breaks in-browser — needs the server-side `mu_resolve` RPC)

- `https://www.tiktok.com/t/ZTSVjH3jD/` — Allysa's iPhone Safari, 2026-07-10. Saved but no playable id (flip-card + "Open on TikTok" fallback). This is the canonical short-link regression case.

## What live probing established (2026-07-10)

- The `/t/` link 301-redirects to `https://www.tiktok.com/@hollowtales13/photo/7642051900778548510` — it's a **photo/carousel post**, not a video.
- TikTok's oEmbed **rejects every short-link form** (`/t/…` and `vm.…` both 400) — resolving them client-side is impossible (browsers can't read cross-origin redirects). Hence `mu_resolve` in `app/supabase/schema.sql`.
- TikTok's oEmbed **rejects `/photo/` URLs but answers the same id framed as `/video/`** — full title/author/thumbnail. `oembedProbeUrl()` does the reframing.
- `player/v1/<photo id>` renders the photo carousel inline (verified in headless Chrome) — playback needs no special-casing.

## Expected behavior after the fix

- Canonical `/photo/` links: save + play like videos (client-side only, no server).
- Short links: once `mu_resolve` is installed and the user is signed in, stuck clips repair automatically on app load → real thumbnail + inline playback.
