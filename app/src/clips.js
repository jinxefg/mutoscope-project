// Clip link plumbing — pure functions first (parse, canonicalize, embed URLs),
// then the one async: metadata via oEmbed. Everything here is UI-free so the
// checks can exercise it in plain node.

export const PLATFORMS = {
  youtube: { label: "YouTube" },
  tiktok: { label: "TikTok" },
};

// A YouTube video id. TikTok ids are long digit runs.
const YT_ID = /^[A-Za-z0-9_-]{6,15}$/;

// parseClipUrl(url) → { platform, videoId, url } | null
// videoId may be null for TikTok short links (vm.tiktok.com/…, tiktok.com/t/…)
// — those only resolve through oEmbed, which follows the redirect server-side.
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
    if (YT_ID.test(id)) return ytClip(id);
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    const shorts = path.match(/^\/shorts\/([^/?]+)/);
    if (shorts && YT_ID.test(shorts[1])) return ytClip(shorts[1]);
    const embed = path.match(/^\/(?:embed|live|v)\/([^/?]+)/);
    if (embed && YT_ID.test(embed[1])) return ytClip(embed[1]);
    const v = url.searchParams.get("v");
    if (v && YT_ID.test(v)) return ytClip(v);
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
      };
    }
    const short = path.match(/^\/t\/([A-Za-z0-9]+)/);
    if (short) return { platform: "tiktok", videoId: null, url: url.href };
  }
  if (host === "vm.tiktok.com" || host === "vt.tiktok.com") {
    if (path.length > 1) return { platform: "tiktok", videoId: null, url: url.href };
  }

  return null;
}

function ytClip(id) {
  return { platform: "youtube", videoId: id, url: `https://www.youtube.com/shorts/${id}` };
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
export function oembedProbeUrl(parsed) {
  if (parsed.platform === "tiktok") return parsed.url.replace("/photo/", "/video/");
  return parsed.url;
}

// — metadata —
// noembed.com first (adds CORS to both providers' oEmbed), then TikTok's own
// endpoint (it sends CORS headers), then the keyless YouTube thumbnail. A
// failed lookup never blocks a save: the clip keeps placeholder metadata and
// the shelf shows it honestly.
export async function fetchClipMeta(parsed, fetchFn = fetch) {
  const out = {
    title: null,
    creator: null,
    thumb: fallbackThumb(parsed),
    videoId: parsed.videoId,
    unavailable: false,
  };

  const tryJson = async (endpoint) => {
    const res = await fetchFn(endpoint);
    if (!res.ok) throw new Error(`http ${res.status}`);
    return res.json();
  };

  const probeUrl = oembedProbeUrl(parsed);
  let data = null;
  try {
    data = await tryJson(`https://noembed.com/embed?url=${encodeURIComponent(probeUrl)}`);
    if (data && data.error) {
      // noembed passes provider errors through — usually a dead/private video
      if (/not found|unavailable|private|removed/i.test(data.error)) out.unavailable = true;
      data = null;
    }
  } catch {
    data = null;
  }

  if (!data && parsed.platform === "tiktok") {
    try {
      data = await tryJson(`https://www.tiktok.com/oembed?url=${encodeURIComponent(probeUrl)}`);
    } catch {
      data = null;
    }
  }

  if (data) {
    out.title = data.title || out.title;
    out.creator = data.author_name || out.creator;
    out.thumb = data.thumbnail_url || out.thumb;
    if (parsed.platform === "tiktok" && !out.videoId) {
      out.videoId = tiktokIdFromHtml(data.html);
    }
  }
  return out;
}
