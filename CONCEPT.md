# Mutoscope — Concept

> Home: `projects/mutoscope/` (renamed from `projects/shortform/` when the name landed, 2026-07-10).
> Status: **Build 3 LIVE at https://jinxefg.github.io/mutoscope/ (2026-07-11): retro palette, Shorts/Videos shelves, real titles, Steps → Read Later.**
> App in `app/`; accounts/sync/share-Shortcut code shipped but dormant until her Supabase
> project exists (`app/supabase/SETUP.md`); GitHub repo pending her creation (PAT 403).
> The name: the 1895 flip-card machine — one viewer, cranking through short looping films. It IS this app, 130 years early. Availability pass was search-level only; full trademark diligence before any domain/store spend.

## The pitch

A private shelf for short-form video. You find a Short or a TikTok worth keeping, share
or paste the link, and it's saved — thumbnail, title, creator, category. When you want to
watch, you don't get a list of links that bounce you into other apps: you get a full-screen
**swipe-through feed of your own saved clips**, playing inline through each platform's
official embed player. No sign-in, no login walls, no "open in app?" nags. Your feed,
your categories, nobody's algorithm.

## Why it's its own app (not a read-later mode)

Allysa's own framing, 2026-07-10, and it's the whole thesis:

> "Read later is about stuff I have already chosen to save is my hang up. This concept is
> finding things to save and also a different media."

Read Later is a **library** — things already chosen, and the job is not losing them.
This is a **discovery surface** — the job is finding and resurfacing things worth watching,
in a medium (video, swipe, watch) with a completely different gesture language than
articles-you-tap-into. Folding a discovery feed into a library app makes both worse:
the library gets noisy, the feed feels trapped in a filing cabinet. Different verb,
different media, own app. (Reversible call — folding it into Read Later someday is far
easier than ripping a bolted-on mode back out.)

They still share DNA under the hood: save-a-link, categorize, sync. The bones are proven.

## Locked decisions

| Date | Decision | Decider |
|---|---|---|
| 2026-07-10 | Own app, not a Read Later mode | Allysa ("It will be its own app" — reaffirmed after her library-vs-discovery insight) |
| 2026-07-10 | Playback = Option C, official embed players (not browser handoff, not raw webview) | Allysa ("lets go with C") |
| 2026-07-10 | v0 platforms: YouTube Shorts + TikTok. **Instagram parked** — Meta hard-walls logged-out embeds; no seamless path exists for anyone | Allysa ("Lets not worry about instagram right now") |
| 2026-07-10 | Two first-class surfaces: swipe-through viewing AND a categorize layer for finding things | Allysa |
| carried | Categories = **one bucket per clip**, not multi-tag | Design lesson from Read Later, Allysa 2026-07-09 ("she prefers one bucket per thing") |
| 2026-07-10 | Name = **Mutoscope** | Allysa ("I love Mutoscope.") |
| 2026-07-10 | Stack = **React + Vite + Supabase PWA** (Read Later playbook, not Flutter) | Allysa ("I like your lean for the stack confirm") |
| 2026-07-10 | **Watched = soft signal, never a mover/deleter.** Dwell (played to near-end) marks a "watched" badge; watched clips stay in place. Optional **unwatched filter** = a private catch-up feed. Nothing auto-sinks or auto-vanishes. | Allysa ("lets do your take") |
| 2026-07-10 | **Shelf-until-deleted.** No auto-archive. Delete is the only removal — kept frictionless (one-swipe). Junk solved by *easy removal*, not an algorithm. Optional periodic "tidy" pass (oldest never-watched → keep/toss) if the shelf gets big. Resurface/shuffle mode **parked**. | Allysa ("lets do your take") |
| 2026-07-10 | **Accounts in v0** (not local-first-first). Supabase Auth, reusing the Read Later / Marginalia pattern: magic link + password + Google; **Apple parked** (needs the $99 acct she's skipping). | Allysa ("we need an account setup") |
| 2026-07-11 | **Shorts and longer Videos are separate shelves, never mixed.** `kind` on every clip; /shorts/ links = Shorts, watch/youtu.be = Videos; TikTok always a short. Manual shelf override in the notes sheet (classification is honest, not psychic). | Allysa ("break it into shorts and videos... not mixed in with shorts") |
| 2026-07-11 | **Retro palette, no brown.** Deep-teal ink + marquee gold + technicolor pops replaced the brass-on-brown v0 look. | Allysa ("more retro colors. Not so much brown") |
| 2026-07-11 | **Steps & notes per clip.** TikTok captions inline; YouTube descriptions via `mu_meta` RPC (server-side, one paste). "Send to Read Later" writes the steps into `rl_sync` in Read Later's own item shape — same Supabase project, same login, so it lands on her other shelf. | Allysa ("transcription of steps... sent to read later or opened") |

## Product shape

**Capture** — the goal (Allysa, 2026-07-10): hit *Share* inside YouTube/TikTok and pick
Mutoscope, link saved. Metadata (title, creator, thumbnail) auto-grabbed via each platform's
public oEmbed endpoint — keyless for both. Saving asks one thing at most: the category
(default sticks, zero-friction rule).

**The iOS reality (she's on iPhone — this is the sharp edge).** Safari PWAs do **not**
support Web Share Target, so a pinned PWA can't just *appear* in the YouTube/TikTok share
sheet the way an Android PWA can. Three honest options, best first:
- **iOS Shortcut** (recommended): a one-time-installed Shortcut that shows up in the share
  sheet as "Save to Mutoscope," takes the shared URL, and POSTs it to a tiny Supabase
  endpoint (or deep-links the app). This is the closest thing to the native dream on iOS —
  real share-sheet entry, ~30s setup, no app store. We ship the Shortcut + a "tap to install."
- **Copy-link → open app → auto-paste** (fallback): app reads the clipboard on focus and
  offers "Save this?" Works everywhere, one extra tap.
- Android PWA `share_target` is the real thing and we keep it — so if she ever uses Android
  it's seamless there.

**The shelf** — browse view: thumbnail grid grouped/filtered by category, newest first.
This is the "easier to look for" half. Search by title/creator later.

**Swipe mode** — the signature surface. Tap any clip (or a category, or "all") and you're
in a full-screen vertical pager: one clip per screen, swipe up for the next, playing
inline via the official players. Filter first, then swipe — "show me my recipe saves"
becomes a private little feed of exactly that.

**Categorize** — single category per clip, editable set with rename-cascade and
delete-to-Other (the exact model Read Later settled on). Quick-recategorize from the
card and from swipe mode without leaving the feed.

## Visual theme (homage — Allysa, 2026-07-10)

The name is an homage; the **look is too.** The app dresses as the 1895 machine: brass-and-
enamel penny-arcade palette, a flip-card/crank motif for transitions, an old-cinema/reel
texture — a keepsake-shelf feel, not a sterile feed. Restraint is the rule: theming is
*chrome and accents*, never the video surface itself (clips play in their own players, full
and clean). Loading/empty/watched states are the natural home for the crank-and-flip charm.
Detailed art direction is a v0-polish task; direction locked now.

## Platform reality (what makes "seamless" true)

- **YouTube Shorts** — IFrame Player API. Genuinely gold: inline playback, no login,
  programmatic play/pause/cue, real events. Zero drama.
- **TikTok** — official embed player (`tiktok.com/player/v1/<id>`) with autoplay/mute/loop
  params and postMessage events, plus keyless oEmbed for metadata. Plays logged-out.
  Occasional cosmetic nag, no wall.
- **Instagram Reels** — parked. For the record: Meta requires app review + tokens for real
  embeds and hard-walls logged-out viewers regardless. If it ever joins, it's thumbnail +
  tap-out-to-IG, clearly labeled as the rough edge. Data model keeps a `platform` field so
  adding it later is additive, not surgery.

**The honest expectation to set:** "seamless" here means *no login walls, no app-bounce,
plays in place.* It will not be native-TikTok-instant between swipes — their app preloads
raw video streams; we're waking an embed player per clip. Mitigations that get it close:
preload the next/previous players offscreen, thumbnail-first with a crossfade when the
player's ready, mute-first autoplay (browser policy requires it anyway — tap once to
unmute). A half-beat of spinner on a fast swipe is the physics of embeds. Worth saying
out loud now, not after v0.

**Link-rot truth:** we save links, not videos (ToS — non-negotiable). If a creator deletes
a clip or a platform kills an embed, that save dies. The shelf should show dead embeds
honestly (thumbnail stays, "no longer available" label) rather than pretending.

## Stack — my recommendation, and it breaks the Marginalia pattern

**React + Vite + Supabase PWA — the Read Later playbook, not the Flutter one.** Reasoning:

The entire viewing surface of this app is third-party iframes. On the web, iframes are
first-class citizens — the swipe pager is CSS scroll-snap + the two player APIs, done. In
Flutter, every embed lives behind platform webviews (`HtmlElementView` on web), and a
swipe-feed-of-webviews is exactly where Flutter gets janky and fights you. Marginalia's
playbook won because its UI is native widgets; this app's UI is *other people's players*,
and the web is their home turf. Bonus: Read Later's share-target capture, IndexedDB
storage, category manager, and Supabase sync engine port almost verbatim.

Same deployment ritual as everything else: PWA pinned to her homescreen, GitHub Pages or
Vercel, Supabase account sync when it earns it (v0 can start local-first like Read Later did).

## Landscape (why this is worth building anyway)

Save-and-organize apps for short-form video exist: **Dewey** (TikTok favorites export,
tags/folders), **Stasht**, **Tagmentia** (links + notes + categories), **PickTok** /
**SaveTok**, **CentralSave**. Every one of them is organize-then-bounce: they file your
links and *open them back in the source app*. None owns the thing Allysa actually asked
for — **watching inside the app, seamlessly, as a swipe feed of your own saves.** That's
the gap, and (from the Option C work) we know exactly why it's open: most builders stop at
"store the URL" because doing playback right splits per-platform. We already did that
homework. The organize layer is table stakes; the *viewing ritual* is the product.

## The name (SETTLED: Mutoscope — Allysa, 2026-07-10)

Shortlist as delivered, availability search-level only (full trademark diligence before any
domain/store spend, Marginalia-style). She picked **Mutoscope** — the deep cut:

| Name | The case | Availability (search-level) |
|---|---|---|
| **Shortshelf** ⭐ my rec | Coined compound, says exactly what it is — a shelf of shorts. Warm, say-able, app-store-searchable. And it's already our metaphor: "you built the shelf, their player sits in it." | **Clean.** Only furniture listings anywhere — zero software collisions found. |
| **Mutoscope** | The deep cut (Marginalia lane): the 1895 flip-card machine — one viewer, cranking through short looping films. It *is* this app, 130 years early. | **Clean.** Trademark long dead, no modern app found. Costs: a mouthful, reads "mute-o," needs its story told. |

Killed by the availability pass (so the shortlist is honest): Zoetrope (live video-software
co. + Coppola's American Zoetrope), Matinee (live movie-tracker app), Spool (live video
editor), Clipshelf (live clipboard app), Bijou (live streaming app + an adult studio owning
the search results), Vignette (crowded), Flicknest (live TV site + media agency), Shortlist
(crowded + adjacent watch-list app), Flipbook (Flipboard), Shortstack (live marketing platform).

## Open before v0 (the gates)

1. ~~**The name**~~ — **CLOSED 2026-07-10: Mutoscope** (Allysa's pick; channel + dir rename +
   status board done same day).
2. ~~**Concept read-back**~~ — **CLOSED 2026-07-10.** Both soft questions answered ("lets do
   your take"): watched = soft badge + optional unwatched filter (never a mover/deleter),
   and everything lives on the shelf until deleted (no auto-archive). New v0 requirements
   added same day: accounts (Supabase Auth) + share-from-app capture (iOS Shortcut path).
3. ~~**Stack confirm**~~ — **CLOSED 2026-07-10: React + Vite + Supabase PWA** (Allysa
   confirmed my lean). Read Later's capture/storage/category/sync port near-verbatim.

## Decisions log

- 2026-07-10 — Concept committed to paper after her "Yes please!"; own-app call hers, made
  twice (once fast, once after sitting with the wobble — the second one's the real one).
- 2026-07-10 — Name shortlist delivered: Shortshelf (rec) / Mutoscope; eight candidates
  killed by search-level availability.
- 2026-07-10 — **Watched/junk model settled** ("lets do your take"): watched is a soft badge
  + optional unwatched filter, shelf-until-deleted, junk solved by frictionless delete (not an
  algorithm); resurface/shuffle parked. **Accounts pulled into v0** (Supabase Auth, her existing
  pattern). **Share-from-app** requested — flagged the iOS Web-Share-Target wall (she's on
  iPhone) and proposed the iOS Shortcut path as the seamless answer; awaiting her nod on it.
- 2026-07-10 — **Retro theme = homage too** (Allysa: "retro themed as homage too"). Visual
  identity dresses as the 1895 machine (brass penny-arcade palette, flip-card/crank motif,
  reel texture); theming stays on chrome/accents, never the video surface. Art direction is
  a v0-polish task; direction locked now.
- 2026-07-10 — **Named Mutoscope** (Allysa: "I love Mutoscope."). She took the deep cut over
  my Shortshelf rec — the story-forward name won. Dir renamed `shortform/` → `mutoscope/`,
  #mutoscope-project channel + pinned status board spun up. Availability remains
  search-level only: full trademark diligence (Marginalia-style) before any domain/store spend.
- 2026-07-11 — **Friends & sharing shaped and green-lit** (Allysa: "Let's do it. I like the
  first way better."). The first way = **fire-and-forget share-to-a-friend**: usernames
  (claimed handles), friend requests (send/accept/decline/block), and dropping a saved clip
  — steps attached — into a friend's inbox, where it waits in a "Shared with you" strip
  until saved or dismissed. Privacy default: **friends only**; strangers can't send you
  anything. The follow/feed model was explicitly deferred — that's a different app. Built
  as build 5: `supabase/friends.sql` (one idempotent paste) + `src/friends.js` + the
  Friends/Share sheets. Same message queued: auto-extracted steps + transcriptions, search,
  manually-sorted collections, pin-to-top + reorder, dark mode + safe-area polish.
- 2026-07-12 — **Auto-extracted steps + transcriptions shipped** (Allysa: "Yeah let's do
  it!" — the first queued item, pulled to the front). Build 6. The Steps & notes sheet
  becomes three layers: **Steps** (a numbered, checkable checklist), **Transcript**, and
  the raw **Description/Caption** as before. Extraction is **deterministic — no model
  calls** (`src/steps.js`), which is what lets checked-off steps persist by index and ride
  sync. Source precedence: the creator's own numbered/bulleted list in the description or
  caption wins; else the video's transcript, cut at spoken sequence markers ("first",
  "then", "after that"…) and labelled rough. Checked steps persist keyed to their source
  so a recipe survives closing the app mid-bake. Transcripts are **YouTube-only**: browser
  caption URLs are origin-gated (the 2025 change that broke client-side readers) and TikTok
  serves bot shells, so a new `mu_transcript` RPC fetches captions server-side via the
  InnerTube ANDROID player endpoint (verified live 2026-07-12) and caches them on the clip.
  Degrades honestly: until the one-block `mu_transcript` paste lands, the Transcript layer
  says so; the description/caption Steps path needs nothing new (`mu_meta` already pasted).
  Folded in the queued **password-box fix** — the always-open password input now collapses
  behind a quiet "Set/Change password" link, matching Marginalia. Checks 139 → 161.
