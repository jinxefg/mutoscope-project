# "Save to Mutoscope" — the iOS share-sheet Shortcut

Safari PWAs can't register as share-sheet targets on iOS, so a tiny Shortcut
does it instead. One-time setup, ~2 minutes, then Mutoscope shows up when you
tap Share inside YouTube or TikTok.

Needs the Supabase project to exist first (see `app/supabase/SETUP.md`) — the
Shortcut talks to the `mu_save` endpoint that `schema.sql` installs.

## Get your save token

1. Open Mutoscope (signed in) → account button → **Show my save token** → Copy.
   The token is a per-account secret; anyone holding it can drop URLs onto your
   shelf (and nothing else). Regenerating = delete your row in `mu_save_tokens`.

## Build the Shortcut (Shortcuts app)

1. **New Shortcut** → name it `Save to Mutoscope`.
2. Tap the ⓘ → enable **Show in Share Sheet**. Under "Share Sheet Types" keep
   **URLs** (and Text — TikTok sometimes shares text with the link inside).
3. Add action **Get Contents of URL**:
   - URL: `https://<PROJECT-REF>.supabase.co/rest/v1/rpc/mu_save`
   - Method: **POST**
   - Headers:
     - `apikey`: `<the publishable/anon key>`
     - `Content-Type`: `application/json`
   - Request Body (JSON):
     - `save_token`: `<your token>`
     - `url`: **Shortcut Input** (magic variable)
4. (Optional) Add **Show Notification**: "Saved to Mutoscope 🎞️".

## Use it

Inside YouTube/TikTok: **Share → Save to Mutoscope**. The clip lands on your
shelf (with title/thumbnail) the next time the app opens or syncs — the app
drains the inbox on every sync.

Fallback that always works, no setup: copy the link, open Mutoscope, and the
save sheet offers the copied link automatically.
