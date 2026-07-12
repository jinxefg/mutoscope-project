// Steps & notes — the how-to half of a saved clip.
//
// TikTok captions ARE the oEmbed title, so they're already on the clip.
// YouTube descriptions live only on the watch page, which a browser can't
// read (no CORS) — the mu_meta RPC (supabase/schema.sql) fetches the page
// server-side and hands back title/author/description/kind.
//
// "Send to Read Later" works because both apps share one Supabase project,
// one origin, and one login: writing a row into rl_sync in Read Later's own
// item shape puts the steps on her Read Later shelf at its next sync. The
// shape below mirrors Read Later's text-save exactly (readlater/src/App.jsx).

// Everything takes the client as an argument so the checks can hand in fakes.

import { parseTimedtext, transcriptText } from "./steps.js";

export async function fetchVideoNotes(client, clip) {
  if (!client) return { status: "signed-out" };
  try {
    const { data, error } = await client.rpc("mu_meta", { clip_url: clip.url });
    if (error) {
      if (/could not find|does not exist|schema cache/i.test(error.message)) {
        return { status: "missing-rpc" };
      }
      if (/not signed in|jwt/i.test(error.message)) return { status: "signed-out" };
      return { status: "error", error: error.message };
    }
    if (!data || typeof data !== "object") return { status: "error", error: "empty answer" };
    return {
      status: "ok",
      notes: data.description || "",
      title: data.title || null,
      author: data.author || null,
      seconds: data.seconds != null ? Number(data.seconds) : null,
      kind: data.kind === "short" || data.kind === "video" ? data.kind : null,
    };
  } catch (e) {
    return { status: "error", error: e.message };
  }
}

// The video's transcript via the mu_transcript RPC (supabase/schema.sql) —
// YouTube only: caption URLs are origin-gated against browsers, and TikTok
// serves bot shells to server fetches, so there's no honest TikTok path at
// all (its caption is already on the clip as the title). Statuses mirror
// fetchVideoNotes so the sheet degrades the same way.
export async function fetchTranscript(client, clip) {
  if (clip.platform !== "youtube" || !clip.videoId) return { status: "unsupported" };
  if (!client) return { status: "signed-out" };
  try {
    const { data, error } = await client.rpc("mu_transcript", { video_id: clip.videoId });
    if (error) {
      if (/could not find|does not exist|schema cache/i.test(error.message)) {
        return { status: "missing-rpc" };
      }
      if (/not signed in|jwt/i.test(error.message)) return { status: "signed-out" };
      return { status: "error", error: error.message };
    }
    if (!data || typeof data !== "object") return { status: "error", error: "empty answer" };
    if (data.status !== "ok") return { status: "none" };
    const text = transcriptText(parseTimedtext(data.timedtext || ""));
    if (!text) return { status: "none" };
    return { status: "ok", lang: data.lang || null, auto: !!data.auto, text };
  } catch (e) {
    return { status: "error", error: e.message };
  }
}

// Build the Read Later item for a clip's steps — a text save, byte-for-byte
// the shape Read Later's own save sheet produces, with the clip link kept in
// both `source` and the text body so it stays traceable.
export function readLaterItem(clip, notes, now = new Date()) {
  const text = `${String(notes).trim()}\n\n— saved from Mutoscope\n${clip.url}`;
  const words = text.split(/\s+/).filter(Boolean).length;
  return {
    id: (now.getTime() + Math.random()).toString(36),
    raw: text,
    url: "",
    source: clip.url,
    title: clip.title || "Steps from a saved clip",
    byline: clip.creator || "",
    siteName: "Mutoscope",
    content: "",
    category: "Other",
    summary: String(notes).trim().slice(0, 200),
    savedAt: now.toISOString(),
    read: false,
    readTime: Math.max(1, Math.round(words / 200)),
    extracted: false,
    pendingExtract: false,
  };
}

export async function sendToReadLater(client, userId, clip, notes) {
  if (!client || !userId) throw new Error("not signed in");
  const item = readLaterItem(clip, notes);
  const { error } = await client.from("rl_sync").upsert({
    user_id: userId,
    collection: "items",
    id: item.id,
    data: item,
    deleted: false,
  });
  if (error) throw new Error(error.message);
  return item;
}
