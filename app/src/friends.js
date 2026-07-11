// Friends & sharing — the client half of supabase/friends.sql.
//
// The shape ("the first way", 2026-07-11): sharing is fire-and-forget into a
// friend's inbox — no feeds, no following. Everything social goes through
// security-definer RPCs; the only direct table access is the recipient
// reading/clearing their own mu_shares inbox under RLS.
//
// Every function takes the client as an argument so the checks can hand in
// fakes, and every outcome is a status string — the UI never has to parse a
// raw Postgres error.

import { parseClipUrl } from "./clips.js";

export const HANDLE_RULE = "3–20 characters: lowercase letters, numbers, underscores.";

// Handles are lowercase by construction — what you type is what they see.
export function normalizeHandle(raw) {
  const h = String(raw || "").trim().toLowerCase();
  return /^[a-z0-9_]{3,20}$/.test(h) ? h : null;
}

// One honest status for the failure modes every call shares: the SQL paste
// not run yet, signed out, or a real error.
function failureStatus(error) {
  const msg = (error && error.message) || "";
  if (/could not find|does not exist|schema cache/i.test(msg)) return { status: "not-installed" };
  if (/not signed in|jwt/i.test(msg)) return { status: "signed-out" };
  return { status: "error", error: msg || "something went wrong" };
}

// The whole social state in one call: {username, friends, incoming, outgoing,
// blocked} — each list is [{id, username}].
export async function fetchSocial(client) {
  if (!client) return { status: "signed-out" };
  try {
    const { data, error } = await client.rpc("mu_social");
    if (error) return failureStatus(error);
    if (!data || typeof data !== "object") return { status: "error", error: "empty answer" };
    return {
      status: "ok",
      username: data.username || null,
      friends: data.friends || [],
      incoming: data.incoming || [],
      outgoing: data.outgoing || [],
      blocked: data.blocked || [],
    };
  } catch (e) {
    return failureStatus(e);
  }
}

export async function claimUsername(client, handle) {
  if (!client) return { status: "signed-out" };
  const h = normalizeHandle(handle);
  if (!h) return { status: "invalid" };
  try {
    const { data, error } = await client.rpc("mu_claim_username", { handle: h });
    if (error) return failureStatus(error);
    if (data === "taken" || data === "invalid") return { status: data };
    return { status: "ok", username: data };
  } catch (e) {
    return failureStatus(e);
  }
}

// status: sent / accepted / already / pending / not-found / self /
// no-username / you-blocked / invalid / not-installed / signed-out / error
export async function sendFriendRequest(client, handle) {
  if (!client) return { status: "signed-out" };
  const h = normalizeHandle(handle);
  if (!h) return { status: "invalid" };
  try {
    const { data, error } = await client.rpc("mu_friend_request", { handle: h });
    if (error) return failureStatus(error);
    return { status: data };
  } catch (e) {
    return failureStatus(e);
  }
}

// verdict: accept / decline / cancel / unfriend / block / unblock
export async function respondFriend(client, otherId, verdict) {
  if (!client) return { status: "signed-out" };
  try {
    const { error } = await client.rpc("mu_friend_respond", { other: otherId, verdict });
    if (error) return failureStatus(error);
    return { status: "ok" };
  } catch (e) {
    return failureStatus(e);
  }
}

export async function shareClip(client, friendId, clip, message = null) {
  if (!client) return { status: "signed-out" };
  try {
    const { data, error } = await client.rpc("mu_share_clip", {
      to_id: friendId,
      clip: shareableClip(clip),
      message: message && message.trim() ? message.trim().slice(0, 500) : null,
    });
    if (error) return failureStatus(error);
    return { status: data === "sent" ? "ok" : data };
  } catch (e) {
    return failureStatus(e);
  }
}

// Your inbox of shared clips, oldest first (they save in arrival order).
export async function fetchShares(client, userId) {
  if (!client || !userId) return { status: "signed-out" };
  try {
    const { data, error } = await client
      .from("mu_shares")
      .select("id,from_user,from_username,clip,message,created_at")
      .eq("to_user", userId)
      .order("created_at", { ascending: true })
      .limit(100);
    if (error) return failureStatus(error);
    return { status: "ok", shares: data || [] };
  } catch (e) {
    return failureStatus(e);
  }
}

// Clearing a share is the recipient's own delete under RLS — used both for
// dismiss and after a save lands on the shelf.
export async function clearShare(client, shareId) {
  if (!client) return { status: "signed-out" };
  try {
    const { error } = await client.from("mu_shares").delete().eq("id", shareId);
    if (error) return failureStatus(error);
    return { status: "ok" };
  } catch (e) {
    return failureStatus(e);
  }
}

// What travels when a clip is shared — just enough to land on the friend's
// shelf fully dressed (title, thumb, the how-to notes), capped so no payload
// can balloon past the RPC's 20KB gate.
export function shareableClip(clip) {
  const s = (v, n) => (typeof v === "string" && v.trim() ? v.slice(0, n) : null);
  return {
    url: String(clip.url || "").slice(0, 2048),
    platform: clip.platform === "tiktok" ? "tiktok" : "youtube",
    videoId: clip.videoId || null,
    kind: clip.kind === "video" ? "video" : "short",
    title: s(clip.title, 300),
    creator: s(clip.creator, 120),
    thumb: /^https:\/\//.test(clip.thumb || "") ? clip.thumb.slice(0, 600) : null,
    notes: s(clip.notes, 8000),
  };
}

// A received share becomes a clip on MY shelf: fresh id, fresh savedAt,
// unwatched, filed under the given category. The URL is re-parsed here so a
// malformed payload can never plant an unplayable card — null means the
// share couldn't be read as a clip.
export function clipFromShare(share, id, category = "Other", now = new Date()) {
  const c = (share && share.clip) || {};
  const hit = parseClipUrl(c.url);
  if (!hit) return null;
  return {
    id,
    url: hit.url,
    platform: hit.platform,
    videoId: c.videoId || hit.videoId,
    kind: c.kind === "video" || c.kind === "short" ? c.kind : hit.kind,
    title: c.title || (hit.platform === "tiktok" ? "TikTok" : hit.kind === "video" ? "YouTube video" : "YouTube Short"),
    creator: c.creator || null,
    thumb: c.thumb || null,
    unavailable: false,
    category,
    savedAt: now.toISOString(),
    watchedAt: null,
    ...(c.notes ? { notes: c.notes } : {}),
    sharedBy: share.from_username || null,
  };
}
