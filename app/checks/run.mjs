// Mutoscope behavioral checks — pure modules first, then the real built
// bundle booted in jsdom (network stubbed). Run from app/: node checks/run.mjs
// (jsdom is symlinked into node_modules from the Read Later tree.)

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { JSDOM } from "jsdom";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const ok = (name, cond) => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
};

// ── 1. clips.js — parsing & embeds ───────────────────────────────────────────
console.log("clips.js");
const clips = await import(join(APP, "src/clips.js"));
{
  const p = clips.parseClipUrl;
  ok("yt shorts url", p("https://www.youtube.com/shorts/abc123XYZ_-")?.videoId === "abc123XYZ_-");
  ok("yt watch url", p("https://www.youtube.com/watch?v=dQw4w9WgXcQ")?.videoId === "dQw4w9WgXcQ");
  ok("youtu.be url", p("https://youtu.be/dQw4w9WgXcQ")?.platform === "youtube");
  ok("m.youtube url", p("https://m.youtube.com/shorts/dQw4w9WgXcQ")?.videoId === "dQw4w9WgXcQ");
  const tt = p("https://www.tiktok.com/@zachking/video/6768504823336815877");
  ok("tiktok video url", tt?.platform === "tiktok" && tt?.videoId === "6768504823336815877");
  const ph = p("https://www.tiktok.com/@hollowtales13/photo/7642051900778548510?_r=1&_t=xyz");
  ok("tiktok photo post parses (same id space)", ph?.videoId === "7642051900778548510" && ph?.url.endsWith("/photo/7642051900778548510"));
  ok("photo posts probe oEmbed in /video/ clothing", clips.oembedProbeUrl(ph).endsWith("/video/7642051900778548510"));
  ok("video urls probe unchanged", clips.oembedProbeUrl(tt) === tt.url);
  ok("tiktok short link → null id", p("https://vm.tiktok.com/ZMabc123/")?.videoId === null);
  ok("tiktok /t/ link", p("https://www.tiktok.com/t/ZTabc123/")?.platform === "tiktok");
  ok("resolved redirect reparses to a playable clip",
    p("https://www.tiktok.com/@hollowtales13/photo/7642051900778548510?_r=1&_t=ZT-97u")?.videoId === "7642051900778548510");
  ok("garbage rejected", p("https://example.com/watch?v=nope") === null && p("not a url") === null);
  ok("instagram rejected (parked)", p("https://www.instagram.com/reel/xyz/") === null);
  ok("find url in share text", clips.findClipUrl("check this https://youtu.be/dQw4w9WgXcQ !")?.videoId === "dQw4w9WgXcQ");
  const yem = clips.embedUrl({ platform: "youtube", videoId: "abc123XYZ" });
  ok("yt embed loops muted", yem.includes("/embed/abc123XYZ") && yem.includes("mute=1") && yem.includes("playlist=abc123XYZ"));
  const tem = clips.embedUrl({ platform: "tiktok", videoId: "42" });
  ok("tiktok official player", tem.includes("tiktok.com/player/v1/42"));
  ok("no embed without id", clips.embedUrl({ platform: "tiktok", videoId: null }) === null);
  ok("yt thumb keyless", clips.fallbackThumb({ platform: "youtube", videoId: "x1y2z3w4" })?.includes("i.ytimg.com/vi/x1y2z3w4"));
  ok("tiktok id from oembed html", clips.tiktokIdFromHtml('<blockquote data-video-id="777">…</blockquote>') === "777");

  // — kinds: shorts vs longer videos —
  const watch = p("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  ok("watch link is a video, url stays watch?v=", watch.kind === "video" && watch.url.includes("/watch?v=dQw4w9WgXcQ"));
  ok("shorts link is a short, url stays /shorts/", (() => {
    const sh = p("https://www.youtube.com/shorts/abc123XYZ_-");
    return sh.kind === "short" && sh.url.includes("/shorts/");
  })());
  ok("youtu.be defaults to video", p("https://youtu.be/dQw4w9WgXcQ").kind === "video");
  ok("tiktok is always a short (photos too)",
    p("https://www.tiktok.com/@u/video/123").kind === "short" &&
    p("https://www.tiktok.com/@u/photo/123").kind === "short" &&
    p("https://vm.tiktok.com/Zab1/").kind === "short");
  ok("clipKind: old kindless saves default to the shorts shelf",
    clips.clipKind({ platform: "youtube" }) === "short" && clips.clipKind({ platform: "tiktok" }) === "short");
  ok("clipKind honors an explicit kind", clips.clipKind({ platform: "youtube", kind: "video" }) === "video");
  ok("placeholder titles flagged for refresh",
    clips.isPlaceholderTitle("YouTube Short") && clips.isPlaceholderTitle("TikTok") &&
    clips.isPlaceholderTitle(null) && !clips.isPlaceholderTitle("How to laminate dough"));
  ok("kindFromMeta: /shorts/ link beats a landscape hint",
    clips.kindFromMeta({ platform: "youtube", kind: "short" }, { kindHint: "video" }) === "short");
  ok("kindFromMeta: portrait player reclassifies a watch link",
    clips.kindFromMeta({ platform: "youtube", kind: "video" }, { kindHint: "short" }) === "short");
  ok("kindFromMeta: no hint trusts the url shape",
    clips.kindFromMeta({ platform: "youtube", kind: "video" }, { kindHint: null }) === "video");
}
{
  // fetchClipMeta with a stubbed fetch: YouTube asks its own oEmbed first.
  const stub = async (url) => ({
    ok: true,
    json: async () => url.includes("youtube.com/oembed")
      ? { title: "A Short", author_name: "Creator", thumbnail_url: "https://t/x.jpg" }
      : { title: "tt", author_name: "who", html: '<a href="https://www.tiktok.com/@u/video/999">x</a>' },
  });
  let asked = [];
  const spyStub = async (url) => { asked.push(url); return stub(url); };
  const m = await clips.fetchClipMeta({ platform: "youtube", videoId: "abc123def45", url: "https://www.youtube.com/shorts/abc123def45" }, spyStub);
  ok("meta via youtube's own oembed", m.title === "A Short" && m.creator === "Creator");
  ok("youtube asked first, in watch clothing (noembed rejects /shorts/)",
    asked[0].includes("youtube.com/oembed") && decodeURIComponent(asked[0]).includes("watch?v=abc123def45"));
  const failStub = async () => { throw new Error("offline"); };
  const m2 = await clips.fetchClipMeta({ platform: "youtube", videoId: "abc", url: "u" }, failStub);
  ok("meta failure keeps yt thumb", m2.title === null && m2.thumb?.includes("i.ytimg.com"));
  const shortStub = async (url) => ({
    ok: true,
    json: async () => url.includes("noembed")
      ? { error: "no matching providers found" }
      : { title: "resolved", author_name: "a", html: '<x data-video-id="123456">', thumbnail_url: "t" },
  });
  const m3 = await clips.fetchClipMeta({ platform: "tiktok", videoId: null, url: "https://vm.tiktok.com/Z/" }, shortStub);
  ok("tiktok short link resolves via oembed", m3.videoId === "123456" && m3.title === "resolved");

  // The oEmbed player aspect is the kind hint.
  const dimStub = (w, h) => async () => ({ ok: true, json: async () => ({ title: "t", width: w, height: h }) });
  const port = await clips.fetchClipMeta({ platform: "youtube", videoId: "a", url: "u" }, dimStub(200, 356));
  ok("portrait player hints short", port.kindHint === "short");
  const land = await clips.fetchClipMeta({ platform: "youtube", videoId: "a", url: "u" }, dimStub(480, 270));
  ok("landscape dims prove nothing (yt reports 200×113 even for Shorts)", land.kindHint === null);
  const sq = await clips.fetchClipMeta({ platform: "youtube", videoId: "a", url: "u" }, dimStub(100, 100));
  ok("square/missing dims hint nothing", sq.kindHint === null);

  // — drainSummary: the Shortcut drain must never finish silently —
  const d = clips.drainSummary;
  ok("drain: nothing → null", d({}) === null && d() === null);
  ok("drain: arrivals counted", d({ added: 2 }) === "2 clips arrived from your Shortcut");
  ok("drain: singular clip", d({ added: 1 }) === "1 clip arrived from your Shortcut");
  ok("drain: duplicate named", d({ dupes: 1 }) === "1 already on your shelf");
  ok("drain: unreadable link names the host",
    d({ unread: 1, sampleUrl: "https://example.com/x" }).includes("couldn't be read as a clip") &&
    d({ unread: 1, sampleUrl: "https://example.com/x" }).includes("example.com"));
  ok("drain: unparseable sample url still reports", d({ unread: 2, sampleUrl: "::" }) === "2 links couldn't be read as a clip");
  ok("drain: mixed outcomes joined",
    d({ added: 1, dupes: 1 }).includes("arrived from your Shortcut") &&
    d({ added: 1, dupes: 1 }).includes("1 already on your shelf"));

  // — dedupeClips: overlapping drains doubled shelves; the sweep heals them —
  const dd = clips.dedupeClips;
  const mk = (over) => ({
    id: "x", url: "https://www.tiktok.com/@u/video/9", platform: "tiktok", videoId: "9",
    title: "TikTok", creator: null, thumb: null, category: "Other",
    savedAt: "2026-07-11T16:00:00Z", watchedAt: null, ...over,
  });
  ok("dedupe: clean shelf untouched", (() => {
    const r = dd([mk({ id: "a" }), mk({ id: "b", videoId: "10", url: "u2" })]);
    return r.removed === 0 && r.clips.length === 2;
  })());
  ok("dedupe: same videoId collapses even with different urls", (() => {
    const r = dd([mk({ id: "a", url: "https://www.tiktok.com/t/Zshort/" }), mk({ id: "b" })]);
    return r.removed === 1 && r.clips.length === 1;
  })());
  ok("dedupe: richest copy wins (real title over placeholder)", (() => {
    const r = dd([mk({ id: "a" }), mk({ id: "b", title: "Real Name", thumb: "t.jpg" })]);
    return r.clips[0].id === "b" && r.clips[0].title === "Real Name";
  })());
  ok("dedupe: watched state and earliest save survive the merge", (() => {
    const r = dd([
      mk({ id: "a", title: "Real", watchedAt: null, savedAt: "2026-07-11T16:00:00Z" }),
      mk({ id: "b", watchedAt: "2026-07-11T16:05:00Z", savedAt: "2026-07-10T12:00:00Z" }),
    ]);
    return r.clips[0].watchedAt === "2026-07-11T16:05:00Z" && r.clips[0].savedAt === "2026-07-10T12:00:00Z";
  })());
  ok("dedupe: a real category beats Other", (() => {
    const r = dd([mk({ id: "a", title: "Real" }), mk({ id: "b", category: "Recipes" })]);
    return r.clips[0].category === "Recipes";
  })());
  ok("dedupe: null-id clips key by url (different urls stay separate)", (() => {
    const r = dd([
      mk({ id: "a", videoId: null, url: "https://www.tiktok.com/t/Zaaa/" }),
      mk({ id: "b", videoId: null, url: "https://www.tiktok.com/t/Zbbb/" }),
    ]);
    return r.removed === 0 && r.clips.length === 2;
  })());
  ok("dedupe: idempotent", (() => {
    const once = dd([mk({ id: "a" }), mk({ id: "b" }), mk({ id: "c" })]);
    const twice = dd(once.clips);
    return once.removed === 2 && twice.removed === 0;
  })());
  ok("dedupe: a pin survives the merge (keep gains the loser's pinnedAt)", (() => {
    const r = dd([mk({ id: "a", title: "Real" }), mk({ id: "b", pinnedAt: "2026-12-10T00:00:00Z" })]);
    return r.clips.length === 1 && r.clips[0].pinnedAt === "2026-12-10T00:00:00Z";
  })());

  // — pin to top + drag-to-arrange: the shelf's two owner controls —
  const C = (id, over = {}) => ({ id, title: id, ...over });
  ok("isPinned reads the stamp", clips.isPinned(C("p", { pinnedAt: "2026-12-10T00:00:00Z" }))
    && !clips.isPinned(C("u")) && !clips.isPinned(null));
  ok("togglePin: stamps an unpinned clip, keeps the array shape", (() => {
    const next = clips.togglePin([C("a"), C("b")], "b", "2026-12-10T00:00:00Z");
    return next[1].pinnedAt === "2026-12-10T00:00:00Z" && next.length === 2 && next[0].id === "a";
  })());
  ok("togglePin: unpinning drops the key entirely (byte-identical to never-pinned)", (() => {
    const next = clips.togglePin([C("a", { pinnedAt: "2026-12-10T00:00:00Z" })], "a");
    return !("pinnedAt" in next[0]);
  })());
  ok("togglePin: unknown id is a quiet no-op (same array ref)", (() => {
    const arr = [C("a"), C("b")];
    return clips.togglePin(arr, "ghost") === arr;
  })());
  ok("orderForShelf: pinned float to the top, each group keeps its order", (() => {
    const list = [C("u1"), C("p1", { pinnedAt: "t2" }), C("u2"), C("p2", { pinnedAt: "t1" })];
    const o = clips.orderForShelf(list);
    return o.map((c) => c.id).join(",") === "p1,p2,u1,u2";
  })());
  ok("orderForShelf: an all-unpinned shelf returns the same ref (no churn)", (() => {
    const list = [C("a"), C("b")];
    return clips.orderForShelf(list) === list;
  })());
  ok("reorderClips: drag within the visible list rewrites saved order", (() => {
    const all = [C("a"), C("b"), C("c")];
    const r = clips.reorderClips(all, ["a", "b", "c"], 0, 2);
    return r.map((c) => c.id).join(",") === "b,c,a";
  })());
  ok("reorderClips: clips hidden by a filter never move (only visible slots rewrite)", (() => {
    // array: a(hidden) b c d(hidden); visible = [b, d? no] — visible b,c reorder, a & d stay put.
    const all = [C("a"), C("b"), C("c"), C("d")];
    const r = clips.reorderClips(all, ["b", "c"], 0, 1); // swap b and c, a/d fixed
    return r.map((c) => c.id).join(",") === "a,c,b,d";
  })());
  ok("reorderClips: visible order maps onto the slots it occupies, in array order", (() => {
    // interleaved: pinned p sits at index 0, unpinned u1,u2 after; visible display order [p,u1,u2]
    const all = [C("p", { pinnedAt: "t" }), C("u1"), C("u2")];
    const r = clips.reorderClips(all, ["p", "u1", "u2"], 1, 2); // move u1 after u2
    return r.map((c) => c.id).join(",") === "p,u2,u1" && clips.orderForShelf(r).map((c) => c.id).join(",") === "p,u2,u1";
  })());
  ok("reorderClips: no-op / out-of-range returns the same ref (quiet sync)", (() => {
    const all = [C("a"), C("b")];
    return clips.reorderClips(all, ["a", "b"], 1, 1) === all
      && clips.reorderClips(all, ["a", "b"], 0, 5) === all
      && clips.reorderClips(all, ["a", "b"], -1, 0) === all;
  })());
}

// ── 2. categories.js — one bucket per clip ───────────────────────────────────
console.log("categories.js");
const cat = await import(join(APP, "src/categories.js"));
{
  const cats = cat.DEFAULT_CATEGORIES;
  const clipsArr = [{ id: "1", category: "Funny" }, { id: "2", category: "Recipes" }];
  const r = cat.renameCategory(cats, clipsArr, "Funny", "Comedy");
  ok("rename cascades to clips", r.cats.some((c) => c.name === "Comedy") && r.clips[0].category === "Comedy");
  const d = cat.deleteCategory(cats, clipsArr, "Recipes");
  ok("delete sends clips to Other", !d.cats.some((c) => c.name === "Recipes") && d.clips[1].category === cat.OTHER);
  const d2 = cat.deleteCategoryTo(cats, clipsArr, "Recipes", "Funny");
  ok("delete can send clips to a chosen category", !d2.cats.some((c) => c.name === "Recipes") && d2.clips[1].category === "Funny");
  const d3 = cat.deleteCategoryTo(cats, clipsArr, "Recipes", "Ghost");
  ok("bogus destination falls back to Other", d3.clips[1].category === cat.OTHER);
  ok("Other is fixed", cat.deleteCategory(cats, clipsArr, "Other").cats.length === cats.length);
  const mv = cat.moveCategory(cats, "Recipes", -1);
  ok("move up swaps neighbors", mv[0].name === "Recipes" && mv[1].name === "Funny");
  ok("move past the edge is a no-op", cat.moveCategory(cats, "Funny", -1) === cats
    && cat.moveCategory(cats, cats[cats.length - 1].name, 1) === cats);
  // reorderCategory — the drag-to-arrange primitive: lift from, drop at to.
  const ro = cat.reorderCategory(cats, 0, 2);
  ok("drag down: item slots in at the target, rest shift up",
    ro[2].name === cats[0].name && ro[0].name === cats[1].name && ro[1].name === cats[2].name);
  const ru = cat.reorderCategory(cats, 3, 1);
  ok("drag up: item slots in at the target, rest shift down",
    ru[1].name === cats[3].name && ru[2].name === cats[1].name && ru[3].name === cats[2].name);
  ok("drag to same slot / out of range is a quiet no-op (same ref, no sync churn)",
    cat.reorderCategory(cats, 1, 1) === cats && cat.reorderCategory(cats, 0, 9) === cats
    && cat.reorderCategory(cats, -1, 2) === cats);
  ok("reorder preserves the whole set (nothing lost or duplicated)",
    ro.length === cats.length && new Set(ro.map((c) => c.name)).size === cats.length);
  ok("dupes/Other rejected as new names", !cat.isValidNewName(cats, "funny") && !cat.isValidNewName(cats, "other"));
  ok("orphan category renders as Other", cat.effectiveCategory(cats, { category: "Ghost" }) === cat.OTHER);

  // Brass-era colors migrate to the retro map; custom hexes pass through.
  const old = [{ name: "Funny", color: "#C9A24B" }, { name: "Mine", color: "#123456" }];
  const mig = cat.migrateCategoryColors(old);
  ok("brass-era colors remap to Gallery muted", mig[0].color === "#BE924F");
  ok("custom colors untouched", mig[1].color === "#123456");
  ok("already-retro set returns the same array", cat.migrateCategoryColors(mig) === mig);
}

// ── 2b. handoff.js — steps & the Read Later bridge ──────────────────────────
console.log("handoff.js");
const handoff = await import(join(APP, "src/handoff.js"));
{
  const clip = { id: "x", url: "https://www.youtube.com/watch?v=abc123def45", title: "Bread at home", creator: "baker", platform: "youtube" };
  const item = handoff.readLaterItem(clip, "Step 1: flour.\nStep 2: water.", new Date("2026-07-11T12:00:00Z"));
  ok("read later item is a text save (raw, no url)", item.raw.startsWith("Step 1") && item.url === "" && item.content === "");
  ok("item carries the clip's title/creator/link", item.title === "Bread at home" && item.byline === "baker" && item.source === clip.url && item.raw.includes(clip.url));
  ok("item shape matches Read Later's save sheet", ["id","raw","url","source","title","byline","siteName","content","category","summary","savedAt","read","readTime","extracted","pendingExtract"].every((k) => k in item));
  ok("files under Other, unread, real readTime", item.category === "Other" && item.read === false && item.readTime >= 1);

  // sendToReadLater writes one rl_sync row in the engine's shape.
  let row = null;
  const fake = { from: (t) => ({ upsert: async (r) => { row = { table: t, ...r }; return { error: null }; } }) };
  await handoff.sendToReadLater(fake, "user-1", clip, "the steps");
  ok("row lands in rl_sync as an items upsert", row.table === "rl_sync" && row.collection === "items" && row.user_id === "user-1" && row.deleted === false && row.data.raw.includes("the steps"));

  const boom = { from: () => ({ upsert: async () => ({ error: { message: "nope" } }) }) };
  const failed = await handoff.sendToReadLater(boom, "u", clip, "x").then(() => false, () => true);
  ok("upsert failure surfaces as a throw", failed);

  // fetchVideoNotes maps RPC outcomes honestly.
  const okClient = { rpc: async () => ({ data: { description: "mix it", title: "T", author: "A", seconds: "62", kind: "short" }, error: null }) };
  const good = await handoff.fetchVideoNotes(okClient, clip);
  ok("notes fetch returns description + kind", good.status === "ok" && good.notes === "mix it" && good.kind === "short" && good.seconds === 62);
  const noRpc = { rpc: async () => ({ data: null, error: { message: "Could not find the function public.mu_meta in the schema cache" } }) };
  ok("missing RPC reported as missing-rpc", (await handoff.fetchVideoNotes(noRpc, clip)).status === "missing-rpc");
  const signedOut = { rpc: async () => ({ data: null, error: { message: "not signed in" } }) };
  ok("signed-out reported as signed-out", (await handoff.fetchVideoNotes(signedOut, clip)).status === "signed-out");
  ok("no client is signed-out too", (await handoff.fetchVideoNotes(null, clip)).status === "signed-out");

  // fetchTranscript: YouTube-only, and maps the RPC's shape through parse.
  const yt = { id: "y", platform: "youtube", videoId: "dQw4w9WgXcQ" };
  const txClient = { rpc: async () => ({ data: { status: "ok", lang: "en", auto: true, timedtext: '<p t="0">first</p><p t="900">then this</p>' }, error: null }) };
  const tx = await handoff.fetchTranscript(txClient, yt);
  ok("transcript fetch parses timedtext to text", tx.status === "ok" && tx.auto === true && tx.text === "first then this");
  ok("tiktok transcript is unsupported (no honest server path)", (await handoff.fetchTranscript(txClient, { platform: "tiktok", videoId: "1" })).status === "unsupported");
  ok("youtube clip with no videoId is unsupported", (await handoff.fetchTranscript(txClient, { platform: "youtube" })).status === "unsupported");
  const txNone = { rpc: async () => ({ data: { status: "none" }, error: null }) };
  ok("no-captions answer reported as none", (await handoff.fetchTranscript(txNone, yt)).status === "none");
  const txNoRpc = { rpc: async () => ({ data: null, error: { message: "Could not find the function public.mu_transcript in the schema cache" } }) };
  ok("missing transcript RPC reported as missing-rpc", (await handoff.fetchTranscript(txNoRpc, yt)).status === "missing-rpc");
  ok("transcript with no client is signed-out", (await handoff.fetchTranscript(null, yt)).status === "signed-out");
}

// ── 2b-steps. steps.js — turning a clip into a checklist ─────────────────────
console.log("steps.js");
const steps = await import(join(APP, "src/steps.js"));
{
  // decodeEntities + timedtext parsing (the transcript ingest path).
  ok("entities decode (named, dec, hex)", steps.decodeEntities("a &amp; b &#39;c&#39; &#x2764;") === "a & b 'c' ❤");
  const seg = steps.parseTimedtext('<p t="0" d="900">first up</p><p t="900">[Music]</p><p t="1800">then fold</p>');
  ok("timedtext drops [Music]-style cues + empties", seg.length === 2 && seg[0].t === 0 && seg[1].text === "then fold");
  const asr = steps.parseTimedtext('<p t="0"><s>then</s><s> mix</s></p>');
  ok("asr word-nested <s> children flatten to a line", asr[0].text === "then mix");
  ok("transcript text joins lines with spaces", steps.transcriptText(seg) === "first up then fold");

  // structured extraction — creator-written lists win.
  const numbered = steps.stepsFromStructured("Ingredients\n1. flour\n2. water\n3. bake at 450\nlink https://x.com");
  ok("numbered list → ordered steps", numbered && numbered.length === 3 && numbered[0] === "flour" && numbered[2] === "bake at 450");
  ok("a lone '1.' is not a list", steps.stepsFromStructured("1. just one thing here") === null);
  const keycap = steps.stepsFromStructured("1️⃣ mix\n2️⃣ fold\n3️⃣ rest");
  ok("emoji keycap digits parse as steps", keycap && keycap.length === 3 && keycap[1] === "fold");
  const bullets = steps.stepsFromStructured("- soak beans\n- drain\n- simmer");
  ok("bullets fall through when no numbers", bullets && bullets.length === 3 && bullets[0] === "soak beans");
  ok("link-only / hashtag-only lines aren't steps", steps.stepsFromStructured("1. #food #recipe\n2. https://x.com") === null);

  // transcript cutting — conservative, marker-driven.
  const ribbon = "welcome back today were making bread first mix the flour and water then let it rest for an hour after that fold it gently and finally bake at 450 until golden";
  const cut = steps.stepsFromTranscript(ribbon);
  ok("transcript cuts at spoken markers (≥3)", cut && cut.length >= 3 && cut[0].startsWith("first"));
  ok("too few markers → no checklist", steps.stepsFromTranscript("just talking with no signposts at all here") === null);

  // extractSteps precedence: description > caption > transcript.
  const both = steps.extractSteps({ description: "1. knead\n2. proof", transcript: ribbon });
  ok("description beats transcript", both.source === "description" && both.steps[0] === "knead");
  const capOnly = steps.extractSteps({ caption: "1. mix\n2. bake", transcript: ribbon });
  ok("caption used when no description", capOnly.source === "caption");
  const txOnly = steps.extractSteps({ description: "no list here just prose", transcript: ribbon });
  ok("transcript is the fallback source", txOnly.source === "transcript");
  ok("nothing extractable → null", steps.extractSteps({ description: "just a sentence", transcript: null }) === null);

  ok("formatSteps numbers one per line", steps.formatSteps(["a", "b"]) === "1. a\n2. b");
}

// ── 2b-search. search.js — free text over a clip's own words ─────────────────
console.log("search.js");
const search = await import(join(APP, "src/search.js"));
{
  const CATS = [{ name: "Recipes", color: "#000" }, { name: "Workout", color: "#111" }];
  const yt = {
    platform: "youtube", title: "No-Knead Sourdough", creator: "Bread Ahead",
    category: "Recipes", notes: "1. mix flour and water\n2. fold\n3. bake at 450",
    transcript: { lang: "en", auto: true, text: "welcome back today we proof the dough overnight" },
  };
  const tt = { platform: "tiktok", title: "10-minute ab burner 🔥", creator: "@fitlys", category: "Workout" };

  ok("haystack folds title/creator/category/notes/transcript, lowercased", (() => {
    const h = search.searchHaystack(yt, CATS);
    return h.includes("sourdough") && h.includes("bread ahead") && h.includes("recipes")
      && h.includes("bake at 450") && h.includes("proof the dough") && h === h.toLowerCase();
  })());
  ok("empty query matches everything (search inactive)", search.matchesQuery(yt, CATS, "") && search.matchesQuery(tt, CATS, "  "));
  ok("title match", search.matchesQuery(yt, CATS, "sourdough"));
  ok("step/description word match (steps are cut from notes)", search.matchesQuery(yt, CATS, "fold") && search.matchesQuery(yt, CATS, "450"));
  ok("transcript word match", search.matchesQuery(yt, CATS, "overnight"));
  ok("creator match", search.matchesQuery(yt, CATS, "bread ahead"));
  ok("category match", search.matchesQuery(tt, CATS, "workout"));
  ok("case-insensitive", search.matchesQuery(yt, CATS, "SOURDOUGH"));
  ok("multi-term is AND, not OR", search.matchesQuery(yt, CATS, "flour water") && !search.matchesQuery(yt, CATS, "flour trampoline"));
  ok("tiktok caption lives in title and is searchable", search.matchesQuery(tt, CATS, "burner"));
  ok("no false positive across clips", !search.matchesQuery(tt, CATS, "sourdough"));
  ok("effaced category (deleted) reads as Other, not the stale name", (() => {
    const orphan = { ...tt, category: "Ghost" };
    return search.matchesQuery(orphan, CATS, "other") && !search.matchesQuery(orphan, CATS, "ghost");
  })());
  ok("empty answer transcript ({none}) contributes nothing, doesn't crash", (() => {
    const c = { platform: "youtube", title: "quiet clip", transcript: { none: true } };
    return search.matchesQuery(c, CATS, "quiet") && !search.matchesQuery(c, CATS, "none");
  })());
  ok("missing fields don't throw (fieldless clip is just its Other bucket)",
    search.searchHaystack({}, CATS) === "other" && search.searchHaystack(null) === "");
}

// ── 2c. friends.js — usernames, requests, sharing ────────────────────────────
console.log("friends.js");
const friends = await import(join(APP, "src/friends.js"));
{
  const n = friends.normalizeHandle;
  ok("handles lowercase + trim", n("  Lys_Jinx ") === "lys_jinx");
  ok("bad handles rejected", n("ab") === null && n("has space") === null && n("waaaaaaaaaaaaaaytoolong") === null && n("dash-no") === null && n("") === null);

  const fat = friends.shareableClip({
    url: "https://www.youtube.com/shorts/abcabcabc", platform: "youtube", videoId: "abcabcabc",
    kind: "short", title: "T".repeat(999), creator: "c", thumb: "https://i.ytimg.com/x.jpg",
    notes: "n".repeat(99999), watchedAt: "2026-07-11T00:00:00Z", category: "Recipes", id: "local-id",
  });
  ok("share payload caps title and notes", fat.title.length === 300 && fat.notes.length === 8000);
  ok("share payload drops local-only fields", !("watchedAt" in fat) && !("category" in fat) && !("id" in fat));
  ok("non-https thumb dropped", friends.shareableClip({ url: "u", platform: "tiktok", thumb: "javascript:x" }).thumb === null);

  const share = {
    id: "sh1", from_username: "donny",
    clip: { url: "https://www.youtube.com/shorts/abcabcabc", videoId: "abcabcabc", kind: "short", title: "Bread Trick", creator: "baker", thumb: "https://t/x.jpg", notes: "1. fold" },
  };
  const got = friends.clipFromShare(share, "new-id", "Other", new Date("2026-07-11T20:00:00Z"));
  ok("share becomes a fresh shelf clip", got.id === "new-id" && got.savedAt === "2026-07-11T20:00:00.000Z" && got.watchedAt === null && got.category === "Other");
  ok("share keeps title, steps, and provenance", got.title === "Bread Trick" && got.notes === "1. fold" && got.sharedBy === "donny");
  ok("malformed share url → null, never a dead card", friends.clipFromShare({ from_username: "x", clip: { url: "https://example.com/nope" } }, "i") === null);
  ok("kind survives the trip", friends.clipFromShare({ from_username: "x", clip: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", kind: "video" } }, "i").kind === "video");

  // RPC wrappers map every outcome to an honest status.
  const rpcOk = (data) => ({ rpc: async () => ({ data, error: null }) });
  const rpcErr = (message) => ({ rpc: async () => ({ data: null, error: { message } }) });
  const soc = await friends.fetchSocial(rpcOk({ username: "lys", friends: [], incoming: [], outgoing: [], blocked: [] }));
  ok("social snapshot round-trips", soc.status === "ok" && soc.username === "lys" && Array.isArray(soc.incoming));
  ok("missing tables read as not-installed", (await friends.fetchSocial(rpcErr("Could not find the function public.mu_social in the schema cache"))).status === "not-installed");
  ok("jwt errors read as signed-out", (await friends.fetchSocial(rpcErr("JWT expired"))).status === "signed-out");
  ok("no client is signed-out", (await friends.fetchSocial(null)).status === "signed-out");
  ok("request statuses pass through", (await friends.sendFriendRequest(rpcOk("accepted"), "pal")).status === "accepted");
  ok("invalid handle never leaves the device", (await friends.sendFriendRequest(rpcOk("sent"), "no way")).status === "invalid");
  let sent = null;
  const spy = { rpc: async (fn, args) => { sent = { fn, args }; return { data: "sent", error: null }; } };
  const r = await friends.shareClip(spy, "friend-1", { url: "https://www.tiktok.com/@u/video/9", platform: "tiktok", videoId: "9", title: "t", notes: "steps" }, "  try this  ");
  ok("shareClip sends a capped payload to the right friend",
    r.status === "ok" && sent.fn === "mu_share_clip" && sent.args.to_id === "friend-1" &&
    sent.args.clip.notes === "steps" && sent.args.message === "try this");
  ok("share to a stranger surfaces as its status", (await friends.shareClip(rpcOk("not-friends"), "x", { url: "u" })).status === "not-friends");
}

// ── 3. The real bundle in jsdom ──────────────────────────────────────────────
console.log("bundle (jsdom)");
const distDir = join(APP, "dist", "assets");
const bundleFile = readdirSync(distDir).find((f) => f.endsWith(".js"));
const bundle = readFileSync(join(distDir, bundleFile), "utf8");
// (bare "supabase.co" appears inside the library itself — a real baked key
// would be a project subdomain or a publishable/JWT key)
const keysBaked = /[a-z0-9]{15,}\.supabase\.co/.test(bundle) || /sb_publishable_[A-Za-z0-9_-]{10,}/.test(bundle) || /eyJ[A-Za-z0-9_-]{60,}\./.test(bundle);
console.log(keysBaked ? "  (keyed build — auth screen expected at boot)" : "  (keyless build — local-only)");
ok("official players only", bundle.includes("tiktok.com/player/v1/") && bundle.includes("youtube.com/embed/"));
ok("build stamp present", bundle.includes("mutoscope build 9"));
ok("gallery palette baked, flipbook kraft+tangerine gone",
  bundle.includes("#F1F1EF") && bundle.includes("#50657F") &&
  !bundle.includes("#EDE4D3") && !bundle.includes("#F06A28"));
ok("safe-area spacers baked (notch + home indicator)",
  bundle.includes("safe-area-inset-top") && bundle.includes("safe-area-inset-bottom"));
ok("shortcut drain reports itself", bundle.includes("arrived from your Shortcut"));
ok("duplicate sweep baked", bundle.includes("tidied") && bundle.includes("duplicate save"));
ok("friends SQL ships in-app (Copy the SQL path)",
  bundle.includes("create table if not exists public.mu_usernames") &&
  bundle.includes("mu_share_clip"));
ok("shared-with-you strip baked", bundle.includes("Shared with you"));

async function boot({ search = "", preload = null, skipLogin = true, fetchStub = null } = {}) {
  const dom = new JSDOM(`<!doctype html><html><body><div id="root"></div></body></html>`, {
    url: "https://jinxefg.github.io/mutoscope/" + search,
    runScripts: "outside-only", pretendToBeVisual: true,
  });
  const { window } = dom;
  window.__MUTO_DWELL_MS = 50;
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.IntersectionObserver = class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} };
  window.indexedDB = undefined; // force the localStorage fallback path
  window.fetch = fetchStub || (async () => ({ ok: false, status: 599, json: async () => ({}) }));
  window.navigator.clipboard || Object.defineProperty(window.navigator, "clipboard", { value: { readText: async () => "" } });
  // A keyed bundle boots to the sign-in screen — the shelf flows below all
  // test the skipped-login path (the Read Later harness pattern).
  if (keysBaked && skipLogin) window.localStorage.setItem("mu_skip_login", "1");
  if (preload) for (const [k, v] of Object.entries(preload)) window.localStorage.setItem(k, v);
  window.eval(bundle);
  await new Promise((r) => setTimeout(r, 120));
  return { dom, window, doc: window.document };
}

{
  const { doc } = await boot();
  ok("boots to the empty reel", doc.body.textContent.includes("The reel is empty"));
  ok("marquee renders", doc.body.textContent.includes("Mutoscope"));
}

if (keysBaked) {
  // Fresh boot, no skip flag: the sign-in screen owns the door, and the
  // skip link opens the local-only shelf.
  const { doc } = await boot({ skipLogin: false });
  ok("keyed build boots to sign-in", doc.body.textContent.includes("login link"));
  const skip = [...doc.querySelectorAll("button")].find((b) => b.textContent.includes("Skip for now"));
  ok("skip link offered", !!skip);
  skip.click();
  await new Promise((r) => setTimeout(r, 80));
  ok("skip lands on the local shelf", doc.body.textContent.includes("The reel is empty"));
} else {
  const { doc } = await boot({ skipLogin: false });
  ok("no auth screen without keys", !doc.body.textContent.includes("login link"));
}

{
  // Pin to top — two shorts on one shelf; pinning the lower one floats it up.
  const seed = JSON.stringify([
    { id: "a", url: "https://www.youtube.com/shorts/aaaaaaaaa", platform: "youtube", videoId: "aaaaaaaaa", title: "Alpha", creator: "c1", thumb: null, category: "Funny", savedAt: "2026-12-09T00:00:00Z", watchedAt: null },
    { id: "b", url: "https://www.youtube.com/shorts/bbbbbbbbb", platform: "youtube", videoId: "bbbbbbbbb", title: "Bravo", creator: "c2", thumb: null, category: "Funny", savedAt: "2026-12-08T00:00:00Z", watchedAt: null },
  ]);
  const { doc, window } = await boot({ preload: { mu_clips: seed } });
  const cardOrder = () => [...doc.querySelectorAll("button")]
    .map((b) => b.getAttribute("aria-label") || "")
    .filter((l) => l.startsWith("Watch "))
    .map((l) => l.replace(/^Watch /, "").replace(/\s*\($/, "").trim());
  ok("shelf starts in saved order (Alpha over Bravo)", cardOrder()[0].startsWith("Alpha"));
  const pinBtns = [...doc.querySelectorAll("button")].filter((b) => b.getAttribute("aria-label") === "Pin to top");
  ok("each card carries a pin control", pinBtns.length === 2);
  pinBtns[1].click(); // pin Bravo
  await new Promise((r) => setTimeout(r, 70));
  ok("pinning floats the clip to the top of the shelf", cardOrder()[0].startsWith("Bravo"));
  ok("pinned card flips to an unpin control", [...doc.querySelectorAll("button")].some((b) => b.getAttribute("aria-label") === "Unpin from top"));
  ok("pin persisted to storage", (() => {
    const saved = JSON.parse(window.localStorage.getItem("mu_clips") || "[]");
    return !!saved.find((c) => c.id === "b")?.pinnedAt && !saved.find((c) => c.id === "a")?.pinnedAt;
  })());
  // Arrange sheet opens and lists the shelf.
  const arrangeBtn = [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Arrange this shelf");
  ok("arrange button offered with 2+ clips", !!arrangeBtn);
  arrangeBtn.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("arrange sheet opens on the current shelf", doc.body.textContent.includes("Arrange Shorts"));
  // Unpin from inside the sheet puts Bravo back below Alpha.
  const unpinInSheet = [...doc.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || "").startsWith("Unpin Bravo"));
  ok("sheet row carries an unpin control", !!unpinInSheet);
  unpinInSheet.click();
  await new Promise((r) => setTimeout(r, 70));
  ok("unpinning drops the clip back into saved order", (() => {
    const saved = JSON.parse(window.localStorage.getItem("mu_clips") || "[]");
    return !saved.find((c) => c.id === "b")?.pinnedAt;
  })());
}

{
  // Seed two clips, one watched — shelf, filters, unwatched toggle.
  const seed = JSON.stringify([
    { id: "a", url: "https://www.youtube.com/shorts/aaaaaaaaa", platform: "youtube", videoId: "aaaaaaaaa", title: "First", creator: "c1", thumb: null, category: "Funny", savedAt: "2026-07-09T00:00:00Z", watchedAt: null },
    { id: "b", url: "https://www.tiktok.com/@u/video/123", platform: "tiktok", videoId: "123", title: "Second", creator: "c2", thumb: null, category: "Recipes", savedAt: "2026-07-08T00:00:00Z", watchedAt: "2026-07-09T01:00:00Z" },
  ]);
  const { doc, window } = await boot({ preload: { mu_clips: seed } });
  ok("seeded shelf shows both", doc.body.textContent.includes("First") && doc.body.textContent.includes("Second"));

  const chips = [...doc.querySelectorAll("button")];
  const unwatched = chips.find((b) => b.textContent.trim() === "Unwatched");
  ok("unwatched toggle exists", !!unwatched);
  unwatched.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("unwatched filter hides watched, deletes nothing", doc.body.textContent.includes("First") && !doc.body.textContent.includes("Second"));
  unwatched.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("toggle back — watched clip still on the shelf", doc.body.textContent.includes("Second"));

  const funny = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Funny");
  funny.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("category filter narrows", doc.body.textContent.includes("First") && !doc.body.textContent.includes("Second"));

  // Open swipe mode from the card; dwell 50ms marks watched.
  const card = [...doc.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || "").startsWith("Watch First"));
  ok("clip card is tappable", !!card);
  card.click();
  await new Promise((r) => setTimeout(r, 80));
  const iframe = doc.querySelector("iframe");
  ok("swipe mode plays the official embed", !!iframe && iframe.src.includes("youtube.com/embed/aaaaaaaaa"));
  await new Promise((r) => setTimeout(r, 120));
  const stored = JSON.parse(window.localStorage.getItem("mu_clips"));
  ok("dwell marks watched (soft badge, clip stays)", !!stored.find((c) => c.id === "a").watchedAt && stored.length === 2);

  // Delete from the pager → undo restores.
  const del = [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Delete clip");
  del.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("delete removes the clip", JSON.parse(window.localStorage.getItem("mu_clips")).length === 1);
  const undo = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Undo");
  ok("undo toast appears", !!undo);
  undo.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("undo restores the clip", JSON.parse(window.localStorage.getItem("mu_clips")).length === 2);
}

{
  // Search: two shorts + one video, so we can prove it narrows within a
  // shelf AND points across the split (Shorts and Videos never mix).
  const seed = JSON.stringify([
    { id: "s1", url: "https://www.youtube.com/shorts/aaaaaaaaa", platform: "youtube", videoId: "aaaaaaaaa", kind: "short", title: "Sourdough bread", creator: "c1", category: "Recipes", notes: "1. mix flour\n2. fold the dough", savedAt: "2026-07-09T00:00:00Z" },
    { id: "s2", url: "https://www.youtube.com/shorts/ccccccccc", platform: "youtube", videoId: "ccccccccc", kind: "short", title: "Cat compilation", creator: "c2", category: "Funny", savedAt: "2026-07-08T00:00:00Z" },
    { id: "v1", url: "https://www.youtube.com/watch?v=bbbbbbbbb", platform: "youtube", videoId: "bbbbbbbbb", kind: "video", title: "Trampoline workout", creator: "c3", category: "Workout", savedAt: "2026-07-07T00:00:00Z" },
  ]);
  const { doc, window } = await boot({ preload: { mu_clips: seed } });
  const setVal = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, v);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  const searchBtn = [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Search");
  ok("search button in the header", !!searchBtn);
  searchBtn.click();
  await new Promise((r) => setTimeout(r, 40));
  const box = [...doc.querySelectorAll("input")].find((i) => (i.placeholder || "").startsWith("Search titles"));
  ok("search field opens", !!box);

  setVal(box, "dough");
  await new Promise((r) => setTimeout(r, 60));
  ok("search hits the step/description text, narrows within the shelf",
    doc.body.textContent.includes("Sourdough bread") && !doc.body.textContent.includes("Cat compilation"));

  setVal(box, "trampoline");
  await new Promise((r) => setTimeout(r, 60));
  ok("no match on this shelf → 'No matches' with a cross-shelf pointer",
    doc.body.textContent.includes("No matches") && doc.body.textContent.includes("1 on Videos"));
  ok("shelf tabs badge live match counts while searching",
    doc.body.textContent.includes("Shorts · 0") && doc.body.textContent.includes("Videos · 1"));

  // Switch to the Videos shelf → the match is right there.
  const vTab = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("Videos"));
  vTab.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("the pointed-to shelf holds the match", doc.body.textContent.includes("Trampoline workout"));

  // Clearing restores the full shelf and drops the badges back to totals.
  const clearBtn = [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Clear search");
  ok("clear button present with a query", !!clearBtn);
  clearBtn.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("clearing restores the shelf", doc.body.textContent.includes("Trampoline workout") && doc.body.textContent.includes("Videos · 1"));
}

{
  // Share-target boot: ?url=… lands in the save sheet, prefilled.
  const { doc } = await boot({ search: "?url=https%3A%2F%2Fwww.youtube.com%2Fshorts%2FdQw4w9WgXcQ" });
  const input = doc.querySelector("input[inputmode='url']");
  ok("share target prefills the save sheet", !!input && input.value.includes("dQw4w9WgXcQ"));
  ok("share url cleaned from the address", !doc.defaultView.location.search);
}

{
  // Save flow with metadata stubbed at the network edge.
  const { doc, window } = await boot();
  window.fetch = async (url) => ({
    ok: true, status: 200,
    json: async () => ({ title: "Stubbed Short", author_name: "someone", thumbnail_url: "https://t/x.jpg" }),
  });
  [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Save a clip").click();
  await new Promise((r) => setTimeout(r, 60));
  const input = doc.querySelector("input[inputmode='url']");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, "https://www.youtube.com/shorts/dQw4w9WgXcQ");
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  const saveBtn = [...doc.querySelectorAll("button")].find((b) => b.textContent.includes("Save to the shelf"));
  ok("save enabled once parsed", !!saveBtn && !saveBtn.disabled);
  saveBtn.click();
  await new Promise((r) => setTimeout(r, 150));
  const stored = JSON.parse(window.localStorage.getItem("mu_clips") || "[]");
  ok("clip saved with fetched metadata", stored.length === 1 && stored[0].title === "Stubbed Short" && stored[0].videoId === "dQw4w9WgXcQ");
  ok("shelf shows the new clip", doc.body.textContent.includes("Stubbed Short"));
}

{
  // Manage Categories: reachable from the filter bar, reorders, and delete
  // asks where the orphaned clips go.
  const seed = JSON.stringify([
    { id: "a", url: "https://www.youtube.com/shorts/aaaaaaaaa", platform: "youtube", videoId: "aaaaaaaaa", title: "First", creator: "c1", thumb: null, category: "Funny", savedAt: "2026-07-09T00:00:00Z", watchedAt: null },
    { id: "b", url: "https://www.tiktok.com/@u/video/123", platform: "tiktok", videoId: "123", title: "Second", creator: "c2", thumb: null, category: "Recipes", savedAt: "2026-07-08T00:00:00Z", watchedAt: null },
  ]);
  const { doc, window } = await boot({ preload: { mu_clips: seed } });
  const find = (label) => [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label);
  const tick = () => new Promise((r) => setTimeout(r, 80));

  find("Edit categories").click();
  await tick();
  ok("manager opens from the filter bar", doc.body.textContent.includes("Edit categories"));

  find("Move Recipes up").click();
  await tick();
  let cats = JSON.parse(window.localStorage.getItem("mu_categories"));
  ok("reorder persists (Recipes now first)", cats[0].name === "Recipes" && cats[1].name === "Funny");
  ok("chip row follows the custom order", (() => {
    const texts = [...doc.querySelectorAll("button")].map((b) => b.textContent.trim());
    return texts.indexOf("Recipes") < texts.indexOf("Funny");
  })());

  find("Delete Recipes").click();
  await tick();
  ok("occupied delete asks for a destination", doc.body.textContent.includes("where should they go?"));
  ok("clip untouched while it asks", JSON.parse(window.localStorage.getItem("mu_clips")).find((c) => c.id === "b").category === "Recipes");
  // Two "Funny" buttons exist now (filter chip + destination chip); the
  // manager overlay renders after the shelf, so the destination chip is last.
  const dest = [...doc.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Funny").pop();
  dest.click();
  await tick();
  cats = JSON.parse(window.localStorage.getItem("mu_categories"));
  const movedClip = JSON.parse(window.localStorage.getItem("mu_clips")).find((c) => c.id === "b");
  ok("delete moves clips to the chosen category", !cats.some((c) => c.name === "Recipes") && movedClip.category === "Funny");

  find("Delete Workout").click();
  await tick();
  cats = JSON.parse(window.localStorage.getItem("mu_categories"));
  ok("empty category deletes without asking", !cats.some((c) => c.name === "Workout") && !doc.body.textContent.includes("where should they go?"));
}

{
  // Shelves: shorts and videos never mix; the tabs carry counts.
  const seed = JSON.stringify([
    { id: "s1", url: "https://www.youtube.com/shorts/aaaaaaaaa", platform: "youtube", videoId: "aaaaaaaaa", kind: "short", title: "A Short One", creator: "c1", thumb: null, category: "Funny", savedAt: "2026-07-09T00:00:00Z", watchedAt: null },
    { id: "v1", url: "https://www.youtube.com/watch?v=bbbbbbbbb", platform: "youtube", videoId: "bbbbbbbbb", kind: "video", title: "A Long One", creator: "c2", thumb: null, category: "Funny", savedAt: "2026-07-08T00:00:00Z", watchedAt: null },
    { id: "t1", url: "https://www.tiktok.com/@u/video/123", platform: "tiktok", videoId: "123", kind: "short", title: "Caption with steps: 1. mix 2. bake", creator: "c3", thumb: null, category: "Recipes", savedAt: "2026-07-07T00:00:00Z", watchedAt: null },
  ]);
  const { doc, window } = await boot({ preload: { mu_clips: seed } });
  const tick = () => new Promise((r) => setTimeout(r, 80));
  const btn = (t) => [...doc.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(t));

  ok("shelf tabs render with counts", !!btn("Shorts · 2") && !!btn("Videos · 1"));
  ok("shorts shelf shows only shorts", doc.body.textContent.includes("A Short One") && !doc.body.textContent.includes("A Long One"));

  btn("Videos · 1").click();
  await tick();
  ok("videos shelf shows only the video", doc.body.textContent.includes("A Long One") && !doc.body.textContent.includes("A Short One"));
  ok("shelf pick persists", window.localStorage.getItem("mu_shelf") === "video");

  const feed = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("Watch"));
  feed.click();
  await tick();
  const iframe = doc.querySelector("iframe");
  ok("videos feed plays only videos", !!iframe && iframe.src.includes("embed/bbbbbbbbb"));
  [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Close").click();
  await tick();

  btn("Shorts · 2").click();
  await tick();
  ok("back on the shorts shelf", doc.body.textContent.includes("A Short One"));

  // Steps & notes: a TikTok's caption is already the notes.
  const notesBtns = [...doc.querySelectorAll("button")].filter((b) => b.getAttribute("aria-label") === "Steps & notes");
  ok("cards carry a steps button", notesBtns.length >= 2);
  // Cards render in savedAt order — the TikTok is the second short.
  notesBtns[1].click();
  await tick();
  ok("notes sheet opens with the caption", doc.body.textContent.includes("Steps & notes") && doc.body.textContent.includes("1. mix 2. bake"));
  const copyBtn = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Copy");
  ok("caption is copyable", !!copyBtn);
  ok("send to read later hidden while signed out", !doc.body.textContent.includes("Send to Read Later"));
}

{
  // Saving a watch link files it on the Videos shelf.
  const { doc, window } = await boot();
  window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ title: "A Documentary", author_name: "pbs", width: 480, height: 270 }) });
  [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Save a clip").click();
  await new Promise((r) => setTimeout(r, 60));
  const input = doc.querySelector("input[inputmode='url']");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  ok("save sheet announces the Videos shelf", doc.body.textContent.includes("YouTube video — shelves with Videos"));
  [...doc.querySelectorAll("button")].find((b) => b.textContent.includes("Save to the shelf")).click();
  await new Promise((r) => setTimeout(r, 150));
  const stored = JSON.parse(window.localStorage.getItem("mu_clips") || "[]");
  ok("watch link saved as kind video, watch url kept", stored.length === 1 && stored[0].kind === "video" && stored[0].url.includes("watch?v="));
}

{
  // The metadata-refresh pass: a kindless build-2 save with a placeholder
  // title gets a real title and files itself by the player aspect.
  const seed = JSON.stringify([
    { id: "old1", url: "https://www.youtube.com/shorts/ccccccccc", platform: "youtube", videoId: "ccccccccc", title: "YouTube Short", creator: null, thumb: null, category: "Other", savedAt: "2026-07-10T00:00:00Z", watchedAt: null },
  ]);
  const { window } = await boot({
    preload: { mu_clips: seed },
    fetchStub: async () => ({ ok: true, status: 200, json: async () => ({ title: "Real Title At Last", author_name: "maker", width: 480, height: 270 }) }),
  });
  await new Promise((r) => setTimeout(r, 400));
  const stored = JSON.parse(window.localStorage.getItem("mu_clips"));
  ok("refresh pass fills the real title", stored[0].title === "Real Title At Last");
  ok("refresh pass files old shorts-coerced saves as shorts", stored[0].kind === "short");
}

{
  // A shelf the old drain doubled tidies itself at boot and says so.
  const seed = JSON.stringify([
    { id: "d1", url: "https://www.tiktok.com/@u/video/777", platform: "tiktok", videoId: "777", title: "Real Title", creator: "c", thumb: "t.jpg", category: "Recipes", savedAt: "2026-07-11T16:00:00Z", watchedAt: null, kind: "short" },
    { id: "d2", url: "https://www.tiktok.com/@u/video/777", platform: "tiktok", videoId: "777", title: "TikTok", creator: null, thumb: null, category: "Other", savedAt: "2026-07-11T16:00:30Z", watchedAt: null, kind: "short" },
  ]);
  const { window, doc } = await boot({ preload: { mu_clips: seed } });
  await new Promise((r) => setTimeout(r, 300));
  const stored = JSON.parse(window.localStorage.getItem("mu_clips"));
  ok("boot sweep collapses doubled saves", stored.length === 1 && stored[0].title === "Real Title");
  ok("sweep announces itself", doc.body.textContent.includes("tidied 1 duplicate save"));
}

// ── 4. Friends & sharing, signed in — the real bundle with a seeded session ──
// The Read Later password-harness pattern: plant a stored Supabase session in
// localStorage and answer the client's REST calls at the fetch edge, so the
// signed-in surfaces (friends button, shares strip, both sheets) run for real.
if (keysBaked) {
  console.log("friends & sharing (signed in, jsdom)");
  const REF = bundle.match(/([a-z0-9]{15,})\.supabase\.co/)[1];
  const ME = "00000000-0000-4000-8000-000000000001";
  const DONNY = "00000000-0000-4000-8000-000000000002";
  const NEWPAL = "00000000-0000-4000-8000-000000000003";
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jwt = b64({ alg: "HS256", typ: "JWT" }) + "." +
    b64({ sub: ME, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 86400 }) + ".sig";
  const sessionSeed = JSON.stringify({
    access_token: jwt, refresh_token: "rt", token_type: "bearer",
    expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400,
    user: { id: ME, aud: "authenticated", email: "lys@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-07-01T00:00:00Z" },
  });

  // Route table + call log; unmatched REST answers empty.
  const makeStub = (routes) => {
    const calls = [];
    const stub = async (url, opts = {}) => {
      const u = String(url);
      const method = (opts.method || "GET").toUpperCase();
      let body = null;
      try { body = opts.body ? JSON.parse(opts.body) : null; } catch { /* not json */ }
      calls.push({ url: u, method, body });
      const hit = routes.find((r) => u.includes(r.match) && (!r.method || r.method === method));
      const data = hit ? (typeof hit.data === "function" ? hit.data({ url: u, method, body }) : hit.data) : [];
      const status = (hit && hit.status) || 200;
      return {
        ok: status < 300, status, statusText: String(status),
        headers: { get: () => null },
        text: async () => JSON.stringify(data),
        json: async () => data,
      };
    };
    return { stub, calls };
  };

  const SOCIAL = {
    username: "lys",
    friends: [{ id: DONNY, username: "donny" }],
    incoming: [{ id: NEWPAL, username: "newpal" }],
    outgoing: [],
    blocked: [],
  };
  const SHARE_ROW = {
    id: "sh1", from_user: DONNY, from_username: "donny",
    clip: {
      url: "https://www.youtube.com/shorts/abcabcabc", platform: "youtube", videoId: "abcabcabc",
      kind: "short", title: "Shared Bread Trick", creator: "baker", thumb: null, notes: "1. fold the dough",
    },
    message: "try this one", created_at: "2026-07-11T19:00:00Z",
  };
  const tick = (ms = 100) => new Promise((r) => setTimeout(r, ms));

  {
    // Inbox + badge + save-to-shelf.
    const { stub, calls } = makeStub([
      { match: "/rpc/mu_social", data: SOCIAL },
      { match: "/mu_shares", method: "GET", data: [SHARE_ROW] },
      { match: "/mu_shares", method: "DELETE", data: [] },
      { match: "/mu_sync", data: [] },
      { match: "/mu_inbox", data: [] },
    ]);
    const { doc, window } = await boot({
      preload: { [`sb-${REF}-auth-token`]: sessionSeed },
      skipLogin: false, fetchStub: stub,
    });
    await tick(400);
    const friendsBtn = [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Friends");
    ok("friends button renders signed in", !!friendsBtn);
    ok("badge counts shares + requests", !!friendsBtn && friendsBtn.textContent.trim() === "2");
    ok("shared-with-you strip shows the drop-off",
      doc.body.textContent.includes("Shared with you · 1") &&
      doc.body.textContent.includes("Shared Bread Trick") &&
      doc.body.textContent.includes("from @donny") &&
      doc.body.textContent.includes("try this one"));

    [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Save to shelf").click();
    await tick(150);
    const stored = JSON.parse(window.localStorage.getItem("mu_clips") || "[]");
    ok("save lands the clip on the shelf with steps + provenance",
      stored.length === 1 && stored[0].title === "Shared Bread Trick" &&
      stored[0].notes === "1. fold the dough" && stored[0].sharedBy === "donny" && !stored[0].watchedAt);
    ok("saved share is cleared from the server inbox",
      calls.some((c) => c.method === "DELETE" && c.url.includes("mu_shares") && c.url.includes("sh1")));
    ok("strip empties once handled", !doc.body.textContent.includes("Shared with you"));
    ok("save announces itself", doc.body.textContent.includes("on your shelf"));

    // Friends sheet: state renders, accept fires the RPC.
    friendsBtn.click();
    await tick();
    ok("sheet shows my handle", doc.body.textContent.includes("You're") && doc.body.textContent.includes("@lys"));
    ok("incoming request waits with actions",
      doc.body.textContent.includes("Waiting on you") && doc.body.textContent.includes("@newpal"));
    ok("friend listed", doc.body.textContent.includes("@donny"));
    [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Accept").click();
    await tick(150);
    const acceptCall = calls.find((c) => c.url.includes("mu_friend_respond"));
    ok("accept calls the RPC with the right verdict",
      !!acceptCall && acceptCall.body.other === NEWPAL && acceptCall.body.verdict === "accept");
  }

  {
    // Share a shelf clip to a friend: card button → sheet → capped RPC call.
    const seed = JSON.stringify([{
      id: "mine1", url: "https://www.tiktok.com/@u/video/777", platform: "tiktok", videoId: "777",
      kind: "short", title: "My Pasta Clip", creator: "cook", thumb: null, category: "Recipes",
      savedAt: "2026-07-10T00:00:00Z", watchedAt: null, notes: "boil, then toss",
    }]);
    const { stub, calls } = makeStub([
      { match: "/rpc/mu_social", data: SOCIAL },
      { match: "/rpc/mu_share_clip", data: "sent" },
      { match: "/mu_shares", method: "GET", data: [] },
      { match: "/mu_sync", data: [] },
      { match: "/mu_inbox", data: [] },
    ]);
    const { doc, window } = await boot({
      preload: { [`sb-${REF}-auth-token`]: sessionSeed, mu_clips: seed },
      skipLogin: false, fetchStub: stub,
    });
    await tick(400);
    const shareBtn = [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Send to a friend");
    ok("clip cards carry a share button when signed in", !!shareBtn);
    shareBtn.click();
    await tick();
    ok("share sheet opens on the clip", doc.body.textContent.includes("Send to a friend") && doc.body.textContent.includes("My Pasta Clip"));
    [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "@donny").click();
    await tick(60);
    const noteInput = [...doc.querySelectorAll("input")].find((i) => (i.placeholder || "").startsWith("Say something"));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(noteInput, "dinner idea");
    noteInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    await tick(60);
    [...doc.querySelectorAll("button")].find((b) => b.textContent.includes("Send to @donny")).click();
    await tick(150);
    const call = calls.find((c) => c.url.includes("mu_share_clip"));
    ok("send fires mu_share_clip at the picked friend",
      !!call && call.body.to_id === DONNY && call.body.message === "dinner idea");
    ok("payload is the capped share shape, steps included",
      !!call && call.body.clip.url === "https://www.tiktok.com/@u/video/777" &&
      call.body.clip.notes === "boil, then toss" && !("category" in call.body.clip) && !("id" in call.body.clip));
    ok("sheet confirms the send", doc.body.textContent.includes("waiting on @donny"));
  }

  {
    // The SQL paste not run yet: every social call 404s → honest setup card.
    const noFn = { status: 404, data: { code: "PGRST202", message: "Could not find the function public.mu_social in the schema cache" } };
    const { stub } = makeStub([
      { match: "/rpc/mu_social", ...noFn },
      { match: "/mu_shares", method: "GET", ...noFn },
      { match: "/mu_sync", data: [] },
      { match: "/mu_inbox", data: [] },
    ]);
    const { doc } = await boot({
      preload: { [`sb-${REF}-auth-token`]: sessionSeed },
      skipLogin: false, fetchStub: stub,
    });
    await tick(400);
    [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Friends").click();
    await tick();
    ok("uninstalled friends reads as one honest paste",
      doc.body.textContent.includes("isn't installed yet") && doc.body.textContent.includes("Copy the SQL"));
    ok("no strip, no badge, no crash", !doc.body.textContent.includes("Shared with you"));
  }

  {
    // No handle claimed yet → claim flow, normalized on the way out.
    const { stub, calls } = makeStub([
      { match: "/rpc/mu_claim_username", data: "lys_jinx" },
      { match: "/rpc/mu_social", data: { ...SOCIAL, username: null, friends: [], incoming: [] } },
      { match: "/mu_shares", method: "GET", data: [] },
      { match: "/mu_sync", data: [] },
      { match: "/mu_inbox", data: [] },
    ]);
    const { doc, window } = await boot({
      preload: { [`sb-${REF}-auth-token`]: sessionSeed },
      skipLogin: false, fetchStub: stub,
    });
    await tick(400);
    [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Friends").click();
    await tick();
    ok("no handle yet → claim flow leads", doc.body.textContent.includes("Pick a handle"));
    const input = [...doc.querySelectorAll("input")].find((i) => i.placeholder === "your_handle");
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(input, "  Lys_Jinx ");
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    await tick(60);
    [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Claim it").click();
    await tick(150);
    const claim = calls.find((c) => c.url.includes("mu_claim_username"));
    ok("claim normalizes the handle before it leaves", !!claim && claim.body.handle === "lys_jinx");
    ok("claim confirms in place", doc.body.textContent.includes("You're @lys_jinx"));
  }
}

console.log(`\n${passed}/${passed + failed} checks passed`);
// Explicit exit either way: a keyed bundle's supabase client leaves
// auth-refresh timers alive in the jsdom windows, and node would hang.
process.exit(failed ? 1 : 0);
