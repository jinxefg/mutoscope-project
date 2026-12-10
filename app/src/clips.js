// Clip link plumbing — pure functions first (parse, canonicalize, embed URLs),
// then the one async: metadata via oEmbed. Everything here is UI-free so the
// checks can exercise it in plain node.

export const PLATFORMS = {
  youtube: { label: "YouTube" },
  tiktok: { label: "TikTok" },
};

// A YouTube video id. TikTok ids are long digit runs.
const YT_ID = /^[A-Za-z0-9_-]{6,15}$/;

// parseClipUrl(url) → { platform, videoId, url, kind } | null
// kind: "short" (vertical clip) | "video" (a longer YouTube video). The URL
// shape decides — /shorts/ links are Shorts, watch/youtu.be/embed links are
// videos (oEmbed aspect refines the watch-link case at save time, since a
// Short can be shared in watch clothing; see kindFromMeta). TikTok is always
// a short, photo posts included. videoId may be null for TikTok short links
// (vm.tiktok.com/…, tiktok.com/t/…) — those only resolve through oEmbed,
// which follows the redirect server-side.
export function parseClipUrl(raw) {
  if (!raw) return null;
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname;

  // — YouTube —
  if (host === "youtu.be") {
    const id = path.slice(1).split("/")[0];
    if (YT_ID.test(id)) return ytClip(id, "video");
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    const shorts = path.match(/^\/shorts\/([^/?]+)/);
    if (shorts && YT_ID.test(shorts[1])) return ytClip(shorts[1], "short");
    const embed = path.match(/^\/(?:embed|live|v)\/([^/?]+)/);
    if (embed && YT_ID.test(embed[1])) return ytClip(embed[1], "video");
    const v = url.searchParams.get("v");
    if (v && YT_ID.test(v)) return ytClip(v, "video");
  }

  // — TikTok —
  // Photo/carousel posts share the video id space: player/v1 renders them
  // inline and oEmbed answers for them when asked in /video/ clothing
  // (verified live 2026-07-10 — asking about /photo/ itself gets a 400).
  if (host === "tiktok.com" || host === "m.tiktok.com") {
    const post = path.match(/^\/@[^/]+\/(?:video|photo)\/(\d+)/);
    if (post) {
      return {
        platform: "tiktok",
        videoId: post[1],
        url: `https://www.tiktok.com${path.match(/^\/@[^/]+\/(?:video|photo)\/\d+/)[0]}`,
        kind: "short",
      };
    }
    const short = path.match(/^\/t\/([A-Za-z0-9]+)/);
    if (short) return { platform: "tiktok", videoId: null, url: url.href, kind: "short" };
  }
  if (host === "vm.tiktok.com" || host === "vt.tiktok.com") {
    if (path.length > 1) return { platform: "tiktok", videoId: null, url: url.href, kind: "short" };
  }

  return null;
}

function ytClip(id, kind) {
  // The canonical URL keeps the kind legible — Shorts stay /shorts/, longer
  // videos stay watch?v= (v0 coerced everything to /shorts/, which erased
  // the distinction; the metadata-refresh pass reclassifies those saves).
  const url = kind === "short"
    ? `https://www.youtube.com/shorts/${id}`
    : `https://www.youtube.com/watch?v=${id}`;
  return { platform: "youtube", videoId: id, url, kind };
}

// Which shelf a saved clip lives on. Old saves (pre-kind) default to the
// shorts shelf — v0 was pitched shorts-first — until the metadata-refresh
// pass gets a real answer from the player aspect.
export function clipKind(clip) {
  if (clip.kind === "short" || clip.kind === "video") return clip.kind;
  if (clip.platform === "tiktok") return "short";
  return "short";
}

// Titles fetchClipMeta never filled — the save-time placeholder set. These
// clips get a metadata retry on app load instead of wearing the placeholder
// forever.
export function isPlaceholderTitle(title) {
  return !title || /^(YouTube Short|YouTube video|TikTok)$/.test(title);
}

// Decide a YouTube clip's kind from what we know: an explicit /shorts/ link
// is always a Short; otherwise trust the player aspect from oEmbed (portrait
// ⇒ Short), else fall back to what the URL shape said.
export function kindFromMeta(parsed, meta) {
  if (parsed.platform === "tiktok") return "short";
  if (parsed.kind === "short") return "short";
  if (meta && meta.kindHint) return meta.kindHint;
  return parsed.kind || "video";
}

// Find any parseable clip link inside free text (share sheets often hand us
// "check this out https://…").
export function findClipUrl(text) {
  if (!text) return null;
  const direct = parseClipUrl(text);
  if (direct) return direct;
  const m = String(text).match(/https?:\/\/\S+/g);
  if (!m) return null;
  for (const candidate of m) {
    const parsed = parseClipUrl(candidate.replace(/[)\]}.,;'"!?]+$/, ""));
    if (parsed) return parsed;
  }
  return null;
}

// Two saves of the same clip = one clip. Key: platform+videoId when the id
// is known (the canonical identity), else the exact URL. Duplicates crept in
// when overlapping inbox drains both claimed the same row ("it saves each
// video twice", 2026-07-11) — this pass heals shelves that already doubled,
// and keeps healing after cross-device sync unions two copies. Keeps the
// richest copy (real title beats placeholder, then thumb), fills its gaps
// from the losers (creator, watched state, a real category, notes), and
// keeps the earliest savedAt so age stays honest. Idempotent.
export function dedupeClips(list) {
  const key = (c) => (c.videoId ? `${c.platform}:${c.videoId}` : `u:${c.url}`);
  const groups = new Map();
  for (const c of list) {
    const k = key(c);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  let removed = 0;
  const out = [];
  for (const c of list) {
    const k = key(c);
    const g = groups.get(k);
    if (!g) continue; // group already emitted at its first position
    groups.delete(k);
    if (g.length === 1) { out.push(c); continue; }
    removed += g.length - 1;
    const score = (x) => (isPlaceholderTitle(x.title) ? 0 : 2) + (x.thumb ? 1 : 0);
    const keep = [...g].sort((a, b) =>
      score(b) - score(a) || new Date(a.savedAt || 0) - new Date(b.savedAt || 0))[0];
    const merged = { ...keep };
    for (const x of g) {
      if (x === keep) continue;
      if (isPlaceholderTitle(merged.title) && !isPlaceholderTitle(x.title)) merged.title = x.title;
      if (!merged.creator && x.creator) merged.creator = x.creator;
      if (!merged.thumb && x.thumb) merged.thumb = x.thumb;
      if (!merged.watchedAt && x.watchedAt) merged.watchedAt = x.watchedAt;
      if (!merged.pinnedAt && x.pinnedAt) merged.pinnedAt = x.pinnedAt;
      if (!merged.notes && x.notes) merged.notes = x.notes;
      if (!merged.transcript && x.transcript) merged.transcript = x.transcript;
      if (!merged.stepsDone && x.stepsDone) merged.stepsDone = x.stepsDone;
      if ((!merged.category || merged.category === "Other") && x.category && x.category !== "Other") {
        merged.category = x.category;
      }
      if (x.savedAt && (!merged.savedAt || x.savedAt < merged.savedAt)) merged.savedAt = x.savedAt;
    }
    out.push(merged);
  }
  return { clips: out, removed };
}

// — pinning & manual order on the shelf —
// The shelf's order IS the clips array order (saves prepend, so newest sits on
// top). Two owner controls layer on that: a pin floats a clip to the top of its
// shelf and keeps it there as new saves land below it; drag-to-arrange rewrites
// the saved order by hand. Both are pure here so the checks can run them.

// A pinned clip carries a pinnedAt stamp (truthy = pinned). The stamp keeps
// "when it was pinned" honest and leaves room for future sort tweaks; order
// among pins is still the array order, same as everything else.
export function isPinned(clip) {
  return !!(clip && clip.pinnedAt);
}

// Display order for one shelf's (already filtered) clips: pinned first, keeping
// their relative array order, then the rest in array order. Stable — equal-group
// clips never shuffle. Returns the same array ref when nothing is pinned, so an
// all-unpinned shelf causes no churn.
export function orderForShelf(list) {
  if (!list.some(isPinned)) return list;
  const pinned = [], rest = [];
  for (const c of list) (isPinned(c) ? pinned : rest).push(c);
  return [...pinned, ...rest];
}

// Toggle a clip's pin. Pinning stamps pinnedAt; unpinning drops the key entirely
// (so an unpinned clip is byte-identical to one that was never pinned — the sync
// diff stays quiet). Returns a new array only when something actually changed.
export function togglePin(clips, id, now = new Date().toISOString()) {
  let changed = false;
  const next = clips.map((c) => {
    if (c.id !== id) return c;
    changed = true;
    if (c.pinnedAt) {
      const { pinnedAt, ...rest } = c;
      return rest;
    }
    return { ...c, pinnedAt: now };
  });
  return changed ? next : clips;
}

// Drag-to-arrange on the shelf. `visibleIds` is the ordered id list the owner is
// looking at (already pinned-first); move the clip at `from` to `to`, and
// reflect it in the full array by rewriting ONLY the slots those visible clips
// occupy — clips hidden by a filter or living on the other shelf never move.
// Out-of-range / no-op returns the same array ref so the sync diff stays quiet.
export function reorderClips(clips, visibleIds, from, to) {
  if (
    from === to ||
    from < 0 || to < 0 ||
    from >= visibleIds.length || to >= visibleIds.length
  ) return clips;
  const ids = [...visibleIds];
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  const visible = new Set(visibleIds);
  const byId = new Map(clips.map((c) => [c.id, c]));
  let k = 0;
  return clips.map((c) => (visible.has(c.id) ? byId.get(ids[k++]) || c : c));
}

// One honest sentence about what an inbox drain just did — the Shortcut path
// used to be silent, so a working save and a swallowed one looked identical
// ("it acted like it worked but nothing showed up", 2026-07-11). Returns null
// only when there is truly nothing to report.
export function drainSummary({ added = 0, dupes = 0, unread = 0, sampleUrl = null } = {}) {
  const parts = [];
  if (added) parts.push(`${added} clip${added === 1 ? "" : "s"} arrived from your Shortcut`);
  if (dupes) parts.push(`${dupes} already on your shelf`);
  if (unread) {
    let tail = `${unread} link${unread === 1 ? "" : "s"} couldn't be read as a clip`;
    if (sampleUrl) {
      try { tail += ` (${new URL(sampleUrl).hostname})`; } catch { /* keep it short */ }
    }
    parts.push(tail);
  }
  return parts.length ? parts.join(" · ") : null;
}

// Embed player URLs — Option C, the official players, tuned for the pager:
// autoplay muted (browser policy requires muted autoplay anyway), looping,
// inline on iOS.
export function embedUrl(clip) {
  if (clip.platform === "youtube") {
    const p = new URLSearchParams({
      autoplay: "1",
      mute: "1",
      playsinline: "1",
      loop: "1",
      playlist: clip.videoId, // loop needs the playlist param
      rel: "0",
      modestbranding: "1",
    });
    return `https://www.youtube.com/embed/${clip.videoId}?${p}`;
  }
  if (clip.platform === "tiktok" && clip.videoId) {
    const p = new URLSearchParams({
      autoplay: "1",
      muted: "1",
      loop: "1",
      rel: "0",
    });
    return `https://www.tiktok.com/player/v1/${clip.videoId}?${p}`;
  }
  return null;
}

// YouTube thumbnails are derivable with no API at all.
export function fallbackThumb(parsed) {
  if (parsed.platform === "youtube" && parsed.videoId) {
    return `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`;
  }
  return null;
}

// Pull the numeric video id out of TikTok oEmbed html (short links resolve
// server-side inside the oEmbed provider, so this is how vm.tiktok.com links
// become playable).
export function tiktokIdFromHtml(html) {
  if (!html) return null;
  const m =
    String(html).match(/data-video-id="(\d+)"/) ||
    String(html).match(/\/video\/(\d+)/);
  return m ? m[1] : null;
}

// TikTok's oEmbed only answers for /video/ URLs — photo posts must be asked
// about in /video/ clothing (same id space, verified live 2026-07-10).
// YouTube gets the same treatment in reverse: noembed's YouTube matcher does
// not know /shorts/ paths at all ("no matching providers", verified live
// 2026-07-11 — the reason every v0/v2 Short saved with a placeholder title),
// so YouTube clips are always asked about in watch?v= clothing, which every
// provider answers for either kind of video.
export function oembedProbeUrl(parsed) {
  if (parsed.platform === "tiktok") return parsed.url.replace("/photo/", "/video/");
  if (parsed.platform === "youtube" && parsed.videoId) {
    return `https://www.youtube.com/watch?v=${parsed.videoId}`;
  }
  return parsed.url;
}

// — metadata —
// YouTube: its own oEmbed first — youtube.com/oembed sends CORS headers now
// (verified live 2026-07-11 against the github.io origin), so no proxy is
// needed — with noembed as the fallback. TikTok: noembed first, then
// TikTok's own endpoint (also CORS-friendly). Then the keyless YouTube
// thumbnail. A failed lookup never blocks a save: the clip keeps placeholder
// metadata, shows it honestly, and the refresh pass retries next run.
export async function fetchClipMeta(parsed, fetchFn = fetch) {
  const out = {
    title: null,
    creator: null,
    thumb: fallbackThumb(parsed),
    videoId: parsed.videoId,
    unavailable: false,
    kindHint: null, // "short" | "video" — read off the oEmbed player aspect
  };

  const tryJson = async (endpoint) => {
    const res = await fetchFn(endpoint);
    if (!res.ok) throw new Error(`http ${res.status}`);
    return res.json();
  };

  const probeUrl = oembedProbeUrl(parsed);
  const endpoints = parsed.platform === "youtube"
    ? [
        `https://www.youtube.com/oembed?url=${encodeURIComponent(probeUrl)}&format=json`,
        `https://noembed.com/embed?url=${encodeURIComponent(probeUrl)}`,
      ]
    : [
        `https://noembed.com/embed?url=${encodeURIComponent(probeUrl)}`,
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(probeUrl)}`,
      ];
  let data = null;
  for (const endpoint of endpoints) {
    try {
      data = await tryJson(endpoint);
      if (data && data.error) {
        // providers pass errors through — usually a dead/private video
        if (/not found|unavailable|private|removed/i.test(data.error)) out.unavailable = true;
        data = null;
      }
      if (data) break;
    } catch {
      data = null;
    }
  }

  if (data) {
    out.title = data.title || out.title;
    out.creator = data.author_name || out.creator;
    out.thumb = data.thumbnail_url || out.thumb;
    // Genuinely portrait player dims prove a Short. Landscape dims prove
    // NOTHING: YouTube's oEmbed reports a constant 200×113 player even for
    // real Shorts (verified live 2026-07-11), so landscape must never
    // reclassify anything.
    const w = Number(data.width), h = Number(data.height);
    if (w > 0 && h > 0 && h > w) out.kindHint = "short";
    if (parsed.platform === "tiktok" && !out.videoId) {
      out.videoId = tiktokIdFromHtml(data.html);
    }
  }
  return out;
}
