# Mutoscope 🎞️

A private shelf for short-form video. Save YouTube Shorts and TikToks worth
keeping; watch them as a full-screen swipe feed of your own saves, playing
inline through each platform's official embed player. Your feed, your
categories, nobody's algorithm.

Named for the 1895 flip-card machine — one viewer, cranking through short
looping films. The look is an homage too: brass-and-enamel chrome around
clean, untouched players.

## Layout

- `CONCEPT.md` — the product concept + every locked decision (start here)
- `SHORTCUT.md` — the iOS share-sheet Shortcut recipe
- `app/` — the React + Vite PWA
  - `src/clips.js` — link parsing, embed URLs, oEmbed metadata
  - `src/categories.js` — one-bucket-per-clip category model
  - `src/friends.js` — usernames, friend requests, clip sharing (client half)
  - `src/storage.js` — IndexedDB (localStorage fallback)
  - `src/sync.js` — Supabase sync engine (fingerprint diffs, tombstones, LWW)
  - `src/supabase.js` — env-gated client; without keys the app is local-only
  - `supabase/schema.sql` — sync table + Shortcut save endpoint
  - `supabase/friends.sql` — the friends system (one idempotent paste)
  - `supabase/SETUP.md` — the 10-minute Supabase walkthrough

## Run it

```
cd app
npm install
npm run dev        # local
npm run build      # production build (add VITE_SUPABASE_* to enable accounts)
node checks/run.mjs  # behavioral checks
```

Deployed as a PWA at https://jinxefg.github.io/mutoscope/ — pin to the
home screen.

## v0 truths

- **Shelf, not feed** — nothing auto-vanishes; delete is the only remover (with undo).
- **Watched = soft badge** after a clip holds the screen ~8s; optional
  "Unwatched" filter. Never a mover or a deleter.
- **Links, not videos** (ToS) — dead clips are shown honestly, never hidden.
- **Instagram parked** — Meta walls off logged-out embeds; the data model keeps
  a `platform` field so adding it later is additive.
- **Sharing is fire-and-forget, friends-only** (build 5) — claim a handle,
  friend someone by theirs, drop a clip (steps attached) into their inbox; it
  waits in their "Shared with you" strip until they save or dismiss it. No
  feeds, no following — that would be a different app.
