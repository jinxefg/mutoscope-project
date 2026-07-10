# Mutoscope — Supabase setup (10 minutes, one-time)

The app runs fully local-only until these env vars exist — no login screen,
no sync, nothing broken. Wiring accounts up is additive.

## 1. Create the project

- supabase.com → New project (its own project, like Read Later and Marginalia have).
- Any region close to you. Save the database password somewhere (you won't need it day-to-day).

## 2. Run the schema

- Dashboard → SQL Editor → New query → paste all of `schema.sql` → Run.
- That creates the `mu_sync` table (row-level security, each account only ever
  sees its own rows) plus the share-Shortcut plumbing: `mu_inbox`,
  `mu_save_tokens`, and the `mu_save` endpoint the iOS Shortcut POSTs to
  (recipe in `../../SHORTCUT.md`).

## 3. Auth settings

- Authentication → URL Configuration → **Site URL**: `https://jinxefg.github.io/mutoscope/`
- (Optional, kills email rate limits for good) Authentication → SMTP: plug in
  Resend, same as the Marginalia walkthrough.
- (Optional) The email templates can include `{{ .Token }}` so the 6-digit
  code fallback works from the pinned home-screen app.

## 4. Hand over the keys

DM Astraea the **Project URL** and the **publishable (anon) key**
(Settings → API). The app gets rebuilt with:

```
VITE_SUPABASE_URL=… VITE_SUPABASE_PUBLISHABLE_KEY=… npm run build
```

and redeployed. From then on: sign in once per device (email link or
password), and the reel syncs everywhere. First sign-in on a device that
already has clips uploads them automatically.
