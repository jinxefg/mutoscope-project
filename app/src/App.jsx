import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  parseClipUrl, findClipUrl, embedUrl, fetchClipMeta, fallbackThumb, PLATFORMS,
  clipKind, isPlaceholderTitle, kindFromMeta, drainSummary, dedupeClips,
  isPinned, orderForShelf, togglePin, reorderClips,
} from "./clips.js";
import {
  DEFAULT_CATEGORIES, OTHER, OTHER_COLOR, allCategoryNames, categoryColor,
  addCategory, renameCategory, deleteCategoryTo, moveCategory, reorderCategory, effectiveCategory, isValidNewName,
  migrateCategoryColors,
} from "./categories.js";
import { loadClips, saveClips, loadCategories, saveCategories, loadKV, saveKV } from "./storage.js";
import { supabase, syncConfigured, friendlyAuthError, resolveShortLink } from "./supabase.js";
import { fetchVideoNotes, fetchTranscript, sendToReadLater } from "./handoff.js";
import { extractSteps, formatSteps } from "./steps.js";
import { matchesQuery } from "./search.js";
import {
  HANDLE_RULE, fetchSocial, claimUsername, sendFriendRequest, respondFriend,
  shareClip, fetchShares, clearShare, clipFromShare,
} from "./friends.js";
import FRIENDS_SQL from "../supabase/friends.sql?raw";
import { createSyncEngine } from "./sync.js";

// ── Gallery palette (build 9) — quiet neutral paper, cool ink, one calm slate
//    accent. Replaces build-8 Flipbook (kraft+tangerine), which Allysa called
//    "tropical in color" and too busy: "the array of videos will be massively
//    colorful enough … it shouldn't be overwhelming to look at when you open."
//    So the app is now a gallery WALL, not a decoration — a low-saturation,
//    near-monochrome canvas that steps back and lets the video thumbnails be
//    the color. Warm kraft → neutral paper, hot tangerine → recessive slate,
//    cinema red → muted brick. The flip-card FORM (rounded tactile cards,
//    the wordmark "o") carries over; only the color cooled and quieted down.
//    Key names kept from the old palette so the whole app re-themes from this
//    one object (`brass` keys the accent, `cream` keys the foreground — names
//    kept to avoid renaming ~20 call sites). Theming lives on the chrome,
//    never on the video surface (the one hard art rule): anything drawn OVER a
//    poster or the player sits on a dark scrim, so it uses ONMEDIA. ─────────
const P = {
  bg: "#F1F1EF",        // page — soft neutral paper (faint cool-gray, no sand)
  surface: "#FFFFFF",   // cards / sheets — clean paper
  surfaceHi: "#FFFFFF",  // inputs / elevated surfaces
  border: "#E6E6E2",    // hairline — low-contrast, calm
  brass: "#50657F",     // brand accent — muted slate (recessive, non-tropical)
  brassSoft: "rgba(80,101,127,0.14)",
  cream: "#24272D",     // primary foreground — cool neutral ink (name kept)
  muted: "#787C84",     // secondary text — neutral cool gray
  mutedDeep: "#9CA0A8", // dimmest text / captions (lighter = more recessed)
  danger: "#BE564B",    // destructive — muted brick (was neon cinema red)
  onAccent: "#FFFFFF",  // text/icon sitting on a slate (brass) or danger fill
  onCat: "#FFFFFF",     // text on a FILLED category chip (muted colors read mid)
};
// Light text/icons over the dark poster + player scrim — theme-independent, by
// the art rule the video surface stays neutral so its overlays stay light.
const ONMEDIA = "#ECEDEF";
// Rounded, friendly type to match Flipbook. iOS PWA → native SF Pro Rounded
// (ui-rounded) first, zero network cost; Nunito as a cross-platform fallback.
const SANS = "ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, -apple-system, sans-serif";
const SERIF = "ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, -apple-system, sans-serif"; // wordmark + titles

// iOS PWA safe areas — index.html sets viewport-fit=cover, so we own the
// notch strip and the home-indicator strip. Every edge-pinned surface pads
// by these (the same treatment Read Later's header and sheets got).
const SAFE_TOP = "env(safe-area-inset-top, 0px)";
const SAFE_BOTTOM = "env(safe-area-inset-bottom, 0px)";

// ── Tiny icon kit (inline SVG paths, stroke style) ──────────────────────────
const ICONS = {
  plus: "M12 5v14M5 12h14",
  x: "M6 6l12 12M18 6L6 18",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6",
  play: "M8 5.5v13l11-6.5z",
  pencil: "M4 20l4-1L20 7l-3-3L5 16l-1 4z",
  check: "M5 13l4 4L19 7",
  sync: "M21 12a9 9 0 01-15.5 6.2M3 12a9 9 0 0115.5-6.2M18.5 2v4h-4M5.5 22v-4h4",
  eye: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z",
  out: "M14 4h6v6M20 4L10 14M18 13v6H5V6h6",
  up: "M12 19V5M5 12l7-7 7 7",
  down: "M12 5v14M5 12l7 7 7-7",
  notes: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  people: "M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-3.9 3.1-6 7-6s7 2.1 7 6M16.5 3.6a4 4 0 010 6.8M22 21c0-3-1.6-4.8-4.2-5.6",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4.35-4.35",
  grip: "M5 9h14M5 15h14",
  pin: "M8 3h8l-1.5 6 3 3v2H6.5v-2l3-3L8 3zM12 16v6",
};
function Ico({ d, color = P.cream, size = 20, width = 1.8 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d={d} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function Spin({ size = 15, color = P.bg }) {
  return (
    <span style={{
      width: size, height: size, border: `2px solid ${color}`, borderTopColor: "transparent",
      borderRadius: "50%", display: "inline-block", animation: "spin 0.8s linear infinite",
    }} />
  );
}

function timeAgo(iso) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso)) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ── The flip-card fan — Mutoscope's empty-state signature ───────────────────
function FlipCards({ size = 96 }) {
  const card = (rot, x, o) => (
    <g transform={`translate(${x} 20) rotate(${rot} 30 60)`} opacity={o}>
      <rect x="8" y="14" width="44" height="66" rx="5" fill={P.surfaceHi} stroke={P.brass} strokeWidth="1.6" />
      <rect x="15" y="24" width="30" height="34" rx="3" fill={P.brassSoft} stroke={P.border} />
      <path d="M26 37l10 6-10 6z" fill={P.brass} />
    </g>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="62" r="54" fill="none" stroke={P.border} strokeWidth="2" />
      <circle cx="60" cy="62" r="47" fill="none" stroke={P.brass} strokeWidth="1" opacity="0.5" />
      {card(-16, 8, 0.45)}
      {card(0, 26, 0.7)}
      {card(16, 44, 1)}
    </svg>
  );
}

// ── Auth ─────────────────────────────────────────────────────────────────────
function AuthScreen({ onSkip }) {
  const [stage, setStage] = useState("email"); // email | code | password
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const validEmail = () => /^\S+@\S+\.\S+$/.test(email.trim());

  const sendLink = async () => {
    if (!validEmail()) { setErr("That doesn't look like an email address."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin + window.location.pathname },
    });
    setBusy(false);
    if (error) { setErr(friendlyAuthError(error)); return; }
    setStage("code");
  };

  const verify = async () => {
    if (!code.trim()) { setErr("Type the code from the email."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    setBusy(false);
    if (error) setErr(/expired|invalid/i.test(error.message) ? "That code didn't work — check it or resend." : friendlyAuthError(error));
  };

  const signInPassword = async () => {
    if (!validEmail()) { setErr("That doesn't look like an email address."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setErr(friendlyAuthError(error));
  };

  const inp = {
    width: "100%", background: P.surface, border: `1px solid ${P.border}`,
    borderRadius: 10, padding: "13px 14px", color: P.cream, fontSize: 16,
    boxSizing: "border-box", fontFamily: "inherit", marginTop: 10,
  };
  const btn = (disabled) => ({
    marginTop: 12, width: "100%", padding: "14px 0", borderRadius: 12, border: "none",
    background: disabled ? P.border : P.brass, color: disabled ? P.muted : P.bg,
    fontWeight: 700, fontSize: 15, cursor: disabled ? "default" : "pointer",
    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
  });
  const linkBtn = {
    background: "none", border: "none", color: P.muted, fontSize: 13,
    cursor: "pointer", padding: 6, textDecoration: "underline",
    textDecorationColor: P.border, fontFamily: "inherit",
  };

  return (
    <div style={{
      background: P.bg, minHeight: "100dvh", color: P.cream, fontFamily: SANS,
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      padding: `calc(${SAFE_TOP} + 24px) 20px calc(${SAFE_BOTTOM} + 24px)`,
    }}>
      <FlipCards size={84} />
      <div style={{ width: "100%", maxWidth: 380, marginTop: 18 }}>
        <h1 style={{ margin: "0 0 6px", fontSize: 28, fontFamily: SERIF, color: P.brass, textAlign: "center", letterSpacing: "0.5px" }}>
          Mutoscope
        </h1>
        <p style={{ color: P.muted, fontSize: 14, lineHeight: 1.6, margin: "0 0 22px", textAlign: "center" }}>
          {stage === "code"
            ? <>Check <span style={{ color: P.cream }}>{email.trim()}</span> — tap the link, or type the 6-digit code here.</>
            : "Sign in and your reel follows you across devices."}
        </p>

        {stage === "email" && (
          <>
            <input type="email" autoComplete="email" inputMode="email" value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && sendLink()}
              placeholder="you@example.com" style={inp} />
            <button onClick={sendLink} disabled={busy} style={btn(busy)}>
              {busy ? <><Spin /> Sending…</> : "Email me a login link"}
            </button>
            <div style={{ textAlign: "center", marginTop: 10 }}>
              <button onClick={() => { setStage("password"); setErr(""); }} style={linkBtn}>
                Sign in with a password instead
              </button>
            </div>
          </>
        )}

        {stage === "code" && (
          <>
            <input inputMode="numeric" autoComplete="one-time-code" value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && verify()}
              placeholder="6-digit code" style={{ ...inp, letterSpacing: "0.15em" }} />
            <button onClick={verify} disabled={busy} style={btn(busy)}>
              {busy ? <><Spin /> Checking…</> : "Sign in"}
            </button>
            <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 12 }}>
              <button onClick={sendLink} disabled={busy} style={linkBtn}>Resend email</button>
              <button onClick={() => { setStage("email"); setCode(""); setErr(""); }} style={linkBtn}>Different email</button>
            </div>
          </>
        )}

        {stage === "password" && (
          <>
            <input type="email" autoComplete="email" inputMode="email" value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com" style={inp} />
            <input type="password" autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && signInPassword()}
              placeholder="Password" style={inp} />
            <button onClick={signInPassword} disabled={busy} style={btn(busy)}>
              {busy ? <><Spin /> Signing in…</> : "Sign in"}
            </button>
            <div style={{ textAlign: "center", marginTop: 10 }}>
              <button onClick={() => { setStage("email"); setErr(""); }} style={linkBtn}>
                Email me a link instead
              </button>
            </div>
          </>
        )}

        {err && <p style={{ color: P.danger, fontSize: 13, margin: "12px 0 0", lineHeight: 1.5 }}>{err}</p>}

        <div style={{ textAlign: "center", marginTop: 30 }}>
          <button onClick={onSkip} style={{ ...linkBtn, color: P.mutedDeep }}>
            Skip for now — keep everything on this device only
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Account sheet ────────────────────────────────────────────────────────────
function AccountSheet({ email, syncState, onSyncNow, onSignOut, onClose }) {
  const [pw, setPw] = useState("");
  const [pwMsg, setPwMsg] = useState(null); // {ok, text}
  // The password box collapses behind a quiet link, and stays collapsed once
  // a password exists (the Marginalia treatment — an open input forever was
  // the thing that looked off next to the other apps).
  const [pwOpen, setPwOpen] = useState(false);
  const [pwSet, setPwSet] = useState(() => {
    try { return localStorage.getItem("mu_pw_set") === "1"; } catch { return false; }
  });
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState(null);
  const [tokenErr, setTokenErr] = useState("");
  const [copied, setCopied] = useState(false);

  const fetchToken = async () => {
    setTokenErr("");
    const { data, error } = await supabase.rpc("mu_save_token");
    if (error) {
      setTokenErr(/could not find|does not exist|schema cache/i.test(error.message)
        ? "The save-token function isn't installed yet — run supabase/schema.sql first."
        : friendlyAuthError(error));
    } else setToken(data);
  };
  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  };

  const status = syncState.status === "syncing" ? "Syncing…"
    : syncState.status === "error" ? `Sync failed: ${syncState.error}`
    : syncState.at ? `Synced ${timeAgo(syncState.at)} ago`
    : "Waiting for first sync";

  const setPassword = async () => {
    setBusy(true); setPwMsg(null);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setPwMsg({ ok: false, text: friendlyAuthError(error) });
    else {
      setPwMsg({ ok: true, text: "Password set — any device can sign in with it now." });
      setPw("");
      setPwOpen(false);
      setPwSet(true);
      try { localStorage.setItem("mu_pw_set", "1"); } catch { /* ignore */ }
    }
  };

  const rowBtn = {
    width: "100%", padding: "13px 0", borderRadius: 12, border: `1px solid ${P.border}`,
    background: P.surfaceHi, color: P.cream, fontWeight: 600, fontSize: 14, cursor: "pointer",
    fontFamily: "inherit",
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 120,
      display: "flex", flexDirection: "column", justifyContent: "flex-end",
    }} onClick={onClose}>
      <div style={{ background: P.surface, borderRadius: "22px 22px 0 0", padding: `20px 20px calc(${SAFE_BOTTOM} + 42px)`, borderTop: `1px solid ${P.border}` }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 18px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <span style={{ fontWeight: 700, fontSize: 17, fontFamily: SERIF, color: P.brass }}>Account</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>

        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
          <span style={{
            width: 40, height: 40, borderRadius: 12, background: P.brassSoft,
            display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
          }}>
            <Ico d={ICONS.user} color={P.brass} size={20} />
          </span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 600, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{email}</span>
            <span style={{ display: "block", color: syncState.status === "error" ? P.danger : P.muted, fontSize: 13, marginTop: 2 }}>{status}</span>
          </span>
        </div>

        <button onClick={onSyncNow} disabled={syncState.status === "syncing"} style={rowBtn}>Sync now</button>

        {pwOpen ? (
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <input type="password" autoComplete="new-password" value={pw} placeholder="New password (6+)"
              onChange={(e) => setPw(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && pw.length >= 6 && setPassword()}
              style={{
                flex: 1, background: P.surfaceHi, border: `1px solid ${P.border}`, borderRadius: 12,
                padding: "0 13px", color: P.cream, fontSize: 14, fontFamily: "inherit",
              }} />
            <button onClick={setPassword} disabled={busy || pw.length < 6}
              style={{ ...rowBtn, width: "auto", padding: "13px 16px", opacity: busy || pw.length < 6 ? 0.6 : 1 }}>
              {busy ? "…" : "Set password"}
            </button>
          </div>
        ) : (
          <button onClick={() => { setPwOpen(true); setPwMsg(null); }} style={{
            background: "none", border: "none", cursor: "pointer", color: P.muted,
            fontSize: 12.5, padding: "10px 0 0", fontFamily: "inherit", textDecoration: "underline",
          }}>
            {pwSet ? "Change password" : "Set a password — sign in without email codes"}
          </button>
        )}
        {pwMsg && <p style={{ color: pwMsg.ok ? P.brass : P.danger, fontSize: 12.5, margin: "8px 0 0" }}>{pwMsg.text}</p>}

        <div style={{ margin: "16px 0 0", padding: 14, borderRadius: 12, border: `1px dashed ${P.border}` }}>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: P.cream }}>Share from YouTube & TikTok</p>
          <p style={{ margin: "6px 0 10px", color: P.muted, fontSize: 12.5, lineHeight: 1.55 }}>
            Install the “Save to Mutoscope” Shortcut (SHORTCUT.md in the repo) and give it this save
            token — the share sheet then drops clips straight onto your shelf.
          </p>
          {token ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <code style={{
                flex: 1, background: P.bg, border: `1px solid ${P.border}`, borderRadius: 8,
                padding: "8px 10px", color: P.brass, fontSize: 12, overflowWrap: "anywhere",
              }}>{token}</code>
              <button onClick={copyToken} style={{ ...rowBtn, width: "auto", padding: "10px 14px" }}>
                {copied ? "Copied ✓" : "Copy"}
              </button>
            </div>
          ) : (
            <button onClick={fetchToken} disabled={busy} style={{
              ...rowBtn, background: P.brassSoft, color: P.brass, border: `1px solid ${P.brass}55`,
            }}>Show my save token</button>
          )}
          {tokenErr && <p style={{ color: P.danger, fontSize: 12.5, margin: "8px 0 0" }}>{tokenErr}</p>}
        </div>

        <button onClick={onSignOut} style={{ ...rowBtn, marginTop: 14, background: "transparent", color: P.danger }}>Sign out</button>
        <p style={{ color: P.mutedDeep, fontSize: 12, margin: "13px 0 0", lineHeight: 1.5 }}>
          Signing out keeps your clips on this device — they just stop syncing until you sign back in.
        </p>
      </div>
    </div>
  );
}

// ── Friends sheet ────────────────────────────────────────────────────────────
// Claim a handle, add friends by theirs, act on requests. Sharing is
// fire-and-forget into a friend's inbox — no feeds, no following — and the
// friends-only privacy default is enforced in the RPCs; this sheet is just
// the door. Every state is honest: the SQL paste not run yet (with the SQL
// itself one Copy away), no handle claimed, nothing pending.
const REQUEST_COPY = {
  sent: { ok: true, text: "Request sent — it'll wait in their Friends sheet." },
  accepted: { ok: true, text: "You're friends — they'd already asked you." },
  already: { ok: true, text: "Already friends." },
  pending: { ok: false, text: "Your request is already waiting on them." },
  "not-found": { ok: false, text: "No one goes by that handle." },
  self: { ok: false, text: "That's you." },
  "no-username": { ok: false, text: "Claim your own handle first." },
  "you-blocked": { ok: false, text: "You blocked them — unblock below to reconnect." },
  invalid: { ok: false, text: HANDLE_RULE },
  "not-installed": { ok: false, text: "Friends isn't installed yet — see above." },
  "signed-out": { ok: false, text: "Sign in first." },
  taken: { ok: false, text: "That handle is taken — try another." },
  error: { ok: false, text: "Something went wrong — try again." },
};

function FriendsSheet({ social, onClaim, onRequest, onRespond, onClose }) {
  const [handle, setHandle] = useState("");
  const [addName, setAddName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // {ok, text}
  const [removing, setRemoving] = useState(null); // friend id awaiting confirm
  const [sqlCopied, setSqlCopied] = useState(false);

  const say = (status) => setMsg(REQUEST_COPY[status] || REQUEST_COPY.error);

  const claim = async () => {
    setBusy(true); setMsg(null);
    const r = await onClaim(handle);
    setBusy(false);
    if (r.status === "ok") { setHandle(""); setMsg({ ok: true, text: `You're @${r.username} — friends find you by it.` }); }
    else say(r.status);
  };
  const request = async () => {
    setBusy(true); setMsg(null);
    const r = await onRequest(addName);
    setBusy(false);
    if (r.status === "sent" || r.status === "accepted") setAddName("");
    say(r.status);
  };
  const act = async (id, verdict) => {
    setBusy(true); setMsg(null);
    await onRespond(id, verdict);
    setBusy(false);
    setRemoving(null);
  };
  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(FRIENDS_SQL);
      setSqlCopied(true);
      setTimeout(() => setSqlCopied(false), 1600);
    } catch { /* ignore */ }
  };

  const inp = {
    flex: 1, background: P.surfaceHi, border: `1px solid ${P.border}`, borderRadius: 10,
    padding: "11px 12px", color: P.cream, fontSize: 14, fontFamily: "inherit", minWidth: 0,
  };
  const goBtn = (disabled) => ({
    background: disabled ? P.border : P.brass, color: disabled ? P.muted : P.bg,
    border: "none", borderRadius: 10, padding: "0 16px", fontWeight: 700,
    fontSize: 13.5, cursor: disabled ? "default" : "pointer", fontFamily: "inherit",
  });
  const tinyBtn = (color, filled) => ({
    background: filled ? color : "transparent", border: `1px solid ${color}`,
    color: filled ? P.onAccent : color, borderRadius: 999, padding: "5px 12px",
    fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", flexShrink: 0,
  });
  const section = (label) => (
    <p style={{ margin: "16px 0 4px", color: P.mutedDeep, fontSize: 11.5, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>{label}</p>
  );
  const personRow = (p, actions) => (
    <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 0", borderBottom: `1px solid ${P.border}` }}>
      <span style={{ flex: 1, fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>@{p.username}</span>
      {actions}
    </div>
  );

  const ready = social && social.status === "ok";

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 125,
      display: "flex", flexDirection: "column", justifyContent: "flex-end", fontFamily: SANS,
    }} onClick={onClose}>
      <div style={{
        background: P.surface, borderRadius: "22px 22px 0 0", borderTop: `1px solid ${P.border}`,
        padding: `20px 20px calc(${SAFE_BOTTOM} + 40px)`, maxHeight: "82dvh", overflowY: "auto",
      }} onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 18px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <span style={{ fontWeight: 700, fontSize: 17, fontFamily: SERIF, color: P.brass }}>Friends</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>

        {!social && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: P.muted, fontSize: 13.5, padding: "14px 0" }}>
            <Spin color={P.brass} /> Checking the projector room…
          </div>
        )}

        {social && social.status === "not-installed" && (
          <div style={{ padding: 14, borderRadius: 12, border: `1px dashed ${P.border}` }}>
            <p style={{ margin: 0, color: P.cream, fontSize: 13.5, lineHeight: 1.6 }}>
              Friends isn&apos;t installed yet — it&apos;s one SQL paste
              (<code style={{ color: P.brass }}>supabase/friends.sql</code>, self-contained and safe to re-run).
            </p>
            <p style={{ margin: "8px 0 12px", color: P.muted, fontSize: 12.5, lineHeight: 1.6 }}>
              Copy it here, then: Supabase → SQL Editor → New query → paste → Run.
            </p>
            <button onClick={copySql} style={{
              width: "100%", padding: "12px 0", borderRadius: 12, cursor: "pointer",
              background: P.brassSoft, color: P.brass, border: `1px solid ${P.brass}55`,
              fontWeight: 700, fontSize: 13.5, fontFamily: "inherit",
            }}>{sqlCopied ? "Copied ✓" : "Copy the SQL"}</button>
          </div>
        )}

        {social && social.status === "error" && (
          <p style={{ color: P.danger, fontSize: 13, margin: "8px 0", lineHeight: 1.6 }}>
            Couldn&apos;t load your friends{social.error ? ` — ${social.error}` : ""}. Close and reopen to retry.
          </p>
        )}

        {ready && !social.username && (
          <>
            <p style={{ margin: "0 0 10px", color: P.muted, fontSize: 13.5, lineHeight: 1.6 }}>
              Pick a handle — it&apos;s how friends find you. {HANDLE_RULE}
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <input value={handle} placeholder="your_handle" maxLength={20} autoCapitalize="none"
                onChange={(e) => setHandle(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !busy && claim()}
                style={inp} />
              <button onClick={claim} disabled={busy || !handle.trim()} style={goBtn(busy || !handle.trim())}>
                {busy ? "…" : "Claim it"}
              </button>
            </div>
          </>
        )}

        {ready && social.username && (
          <>
            <p style={{ margin: "0 0 2px", fontSize: 14.5 }}>
              You&apos;re <span style={{ color: P.brass, fontWeight: 700 }}>@{social.username}</span>
              <span style={{ color: P.mutedDeep, fontSize: 12.5 }}> — friends add you by it.</span>
            </p>

            {section("Add a friend")}
            <div style={{ display: "flex", gap: 8 }}>
              <input value={addName} placeholder="their_handle" maxLength={20} autoCapitalize="none"
                onChange={(e) => setAddName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !busy && request()}
                style={inp} />
              <button onClick={request} disabled={busy || !addName.trim()} style={goBtn(busy || !addName.trim())}>
                {busy ? "…" : "Ask"}
              </button>
            </div>

            {social.incoming.length > 0 && (
              <>
                {section("Waiting on you")}
                {social.incoming.map((p) => personRow(p, (
                  <>
                    <button onClick={() => act(p.id, "accept")} style={tinyBtn(P.brass, true)}>Accept</button>
                    <button onClick={() => act(p.id, "decline")} style={tinyBtn(P.muted)}>Decline</button>
                    <button onClick={() => act(p.id, "block")} style={tinyBtn(P.danger)}>Block</button>
                  </>
                )))}
              </>
            )}

            {social.outgoing.length > 0 && (
              <>
                {section("Asked, not answered yet")}
                {social.outgoing.map((p) => personRow(p, (
                  <button onClick={() => act(p.id, "cancel")} style={tinyBtn(P.muted)}>Cancel</button>
                )))}
              </>
            )}

            {section(`Friends${social.friends.length ? ` · ${social.friends.length}` : ""}`)}
            {social.friends.length === 0 && (
              <p style={{ margin: "6px 0 0", color: P.muted, fontSize: 13, lineHeight: 1.6 }}>
                No friends yet — ask one by handle above, and clips you share land straight on each other&apos;s shelves.
              </p>
            )}
            {social.friends.map((p) => personRow(p, removing === p.id ? (
              <>
                <button onClick={() => act(p.id, "unfriend")} style={tinyBtn(P.danger, true)}>Remove</button>
                <button onClick={() => setRemoving(null)} style={tinyBtn(P.muted)}>Keep</button>
              </>
            ) : (
              <button onClick={() => setRemoving(p.id)} aria-label={`Remove @${p.username}`}
                style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
                <Ico d={ICONS.x} color={P.mutedDeep} size={14} />
              </button>
            )))}

            {social.blocked.length > 0 && (
              <>
                {section("Blocked")}
                {social.blocked.map((p) => personRow(p, (
                  <button onClick={() => act(p.id, "unblock")} style={tinyBtn(P.muted)}>Unblock</button>
                )))}
              </>
            )}
          </>
        )}

        {msg && <p style={{ color: msg.ok ? P.brass : P.danger, fontSize: 13, margin: "12px 0 0", lineHeight: 1.5 }}>{msg.text}</p>}
      </div>
    </div>
  );
}

// ── Share sheet — send one clip to one friend ────────────────────────────────
function ShareSheet({ clip, social, onSend, onOpenFriends, onClose }) {
  const [friendId, setFriendId] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // {ok, text}

  const ready = social && social.status === "ok";
  const friends = ready ? social.friends : [];
  const picked = friends.find((f) => f.id === friendId) || null;

  const send = async () => {
    if (!picked) return;
    setBusy(true); setResult(null);
    const r = await onSend(picked.id, note);
    setBusy(false);
    if (r.status === "ok") setResult({ ok: true, text: `Sent — it's waiting on @${picked.username}'s shelf.` });
    else if (r.status === "not-friends") setResult({ ok: false, text: "You two aren't friends anymore." });
    else if (r.status === "mailbox-full") setResult({ ok: false, text: "Their inbox is full of your clips — let them catch up first." });
    else if (r.status === "not-installed") setResult({ ok: false, text: "Friends isn't installed yet — open the Friends sheet for the one-paste setup." });
    else setResult({ ok: false, text: "Couldn't send it — try again in a moment." });
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.78)", zIndex: 148,
      display: "flex", flexDirection: "column", justifyContent: "flex-end", fontFamily: SANS,
    }} onClick={onClose}>
      <div style={{ background: P.surface, borderRadius: "22px 22px 0 0", padding: `20px 20px calc(${SAFE_BOTTOM} + 40px)`, borderTop: `1px solid ${P.border}` }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 16px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <span style={{ fontWeight: 700, fontSize: 17, fontFamily: SERIF, color: P.brass }}>Send to a friend</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>
        <p style={{ margin: "0 0 14px", color: P.muted, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {clip.creator ? `${clip.creator} · ` : ""}{clip.title}
        </p>

        {!ready || friends.length === 0 ? (
          <>
            <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "6px 0 14px" }}>
              {social && social.status === "not-installed"
                ? "Friends isn't installed yet — it's one SQL paste, and the Friends sheet has it ready to copy."
                : "No friends on the reel yet — add one by their handle and this clip is one tap from their shelf."}
            </p>
            <button onClick={onOpenFriends} style={{
              width: "100%", padding: "13px 0", borderRadius: 12, border: "none",
              background: P.brass, color: P.onAccent, fontWeight: 700, fontSize: 14,
              cursor: "pointer", fontFamily: "inherit",
            }}>Open Friends</button>
          </>
        ) : result && result.ok ? (
          <p style={{ color: P.brass, fontSize: 14, margin: "10px 0 0", lineHeight: 1.6 }}>{result.text}</p>
        ) : (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {friends.map((f) => {
                const active = friendId === f.id;
                return (
                  <button key={f.id} onClick={() => setFriendId(active ? null : f.id)} style={{
                    background: active ? P.brass : P.brassSoft, border: `1px solid ${P.brass}${active ? "" : "55"}`,
                    color: active ? P.onAccent : P.brass, borderRadius: 999, padding: "8px 16px",
                    fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                  }}>@{f.username}</button>
                );
              })}
            </div>
            <input value={note} placeholder="Say something with it (optional)" maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !busy && picked && send()}
              style={{
                width: "100%", boxSizing: "border-box", marginTop: 12,
                background: P.surfaceHi, border: `1px solid ${P.border}`, borderRadius: 10,
                padding: "11px 12px", color: P.cream, fontSize: 14, fontFamily: "inherit",
              }} />
            <button onClick={send} disabled={busy || !picked} style={{
              marginTop: 12, width: "100%", padding: "14px 0", borderRadius: 12, border: "none",
              background: busy || !picked ? P.border : P.brass, color: busy || !picked ? P.muted : P.bg,
              fontWeight: 700, fontSize: 15, cursor: busy || !picked ? "default" : "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontFamily: "inherit",
            }}>
              {busy ? <><Spin /> Sending…</> : picked ? `Send to @${picked.username}` : "Pick a friend"}
            </button>
            {result && !result.ok && <p style={{ color: P.danger, fontSize: 13, margin: "10px 0 0" }}>{result.text}</p>}
          </>
        )}
      </div>
    </div>
  );
}

// ── Shared-with-you strip — the incoming clip inbox ──────────────────────────
// Fire-and-forget landing pad: each card is a clip a friend dropped off. Save
// files it on your shelf (with their steps attached); dismiss lets it go.
// Either way the row leaves the server — nothing lingers.
function ShareCard({ share, onSave, onDismiss }) {
  const c = share.clip || {};
  return (
    <div style={{
      background: P.surface, border: `1px solid ${P.brass}44`, borderRadius: 14,
      padding: 10, width: 232, flexShrink: 0, display: "flex", flexDirection: "column", gap: 8,
    }}>
      <div style={{ display: "flex", gap: 10 }}>
        {c.thumb ? (
          <img src={c.thumb} alt="" loading="lazy"
            style={{ width: 56, height: 56, borderRadius: 9, objectFit: "cover", flexShrink: 0, background: P.surfaceHi }} />
        ) : (
          <span style={{
            width: 56, height: 56, borderRadius: 9, background: P.surfaceHi, flexShrink: 0,
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <FlipCards size={40} />
          </span>
        )}
        <span style={{ minWidth: 0 }}>
          <span style={{
            display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
            fontSize: 12.5, fontWeight: 600, lineHeight: 1.35, color: P.cream,
          }}>{c.title || "A clip"}</span>
          <span style={{ display: "block", color: P.brass, fontSize: 11.5, marginTop: 3 }}>
            from @{share.from_username}
          </span>
        </span>
      </div>
      {share.message && (
        <p style={{
          margin: 0, color: P.muted, fontSize: 12, fontStyle: "italic", lineHeight: 1.45,
          display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
        }}>“{share.message}”</p>
      )}
      <div style={{ display: "flex", gap: 7 }}>
        <button onClick={onSave} style={{
          flex: 1, padding: "9px 0", borderRadius: 10, border: "none", background: P.brass,
          color: P.onAccent, fontWeight: 700, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit",
        }}>Save to shelf</button>
        <button onClick={onDismiss} aria-label={`Dismiss @${share.from_username}'s clip`} style={{
          padding: "9px 12px", borderRadius: 10, border: `1px solid ${P.border}`, background: "transparent",
          color: P.muted, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit",
        }}>
          <Ico d={ICONS.x} color={P.muted} size={13} />
        </button>
      </div>
    </div>
  );
}

// ── Category pieces ──────────────────────────────────────────────────────────
function CatPill({ name, color, onClick, small }) {
  return (
    <button onClick={onClick} style={{
      background: `${color}26`, border: `1px solid ${color}66`, color,
      borderRadius: 999, padding: small ? "3px 10px" : "5px 12px",
      fontSize: small ? 11.5 : 12.5, fontWeight: 600, cursor: onClick ? "pointer" : "default",
      fontFamily: "inherit", whiteSpace: "nowrap",
    }}>{name}</button>
  );
}

function CategoryPickerSheet({ cats, current, onPick, onManage, onClose }) {
  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 140,
      display: "flex", flexDirection: "column", justifyContent: "flex-end",
    }} onClick={onClose}>
      <div style={{ background: P.surface, borderRadius: "22px 22px 0 0", padding: `20px 20px calc(${SAFE_BOTTOM} + 40px)`, borderTop: `1px solid ${P.border}` }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 16px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <span style={{ fontWeight: 700, fontSize: 16, fontFamily: SERIF, color: P.brass }}>Category</span>
          <button onClick={onManage} style={{
            background: "none", border: "none", color: P.muted, fontSize: 13, cursor: "pointer",
            display: "flex", alignItems: "center", gap: 5, fontFamily: "inherit",
          }}>
            <Ico d={ICONS.pencil} color={P.muted} size={14} /> Edit
          </button>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {allCategoryNames(cats).map((name) => {
            const color = categoryColor(cats, name);
            const active = name === current;
            return (
              <button key={name} onClick={() => onPick(name)} style={{
                background: active ? color : `${color}22`, border: `1px solid ${color}`,
                color: active ? P.onCat : color, borderRadius: 999, padding: "8px 16px",
                fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              }}>{name}</button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Gallery swatches (build 9) — dusty, desaturated custom-category colors to
// match the quiet canvas. Muted cousins of the old technicolor set, all mid-
// tone so near-white chip text stays readable. No neon, no tropical brights.
const SWATCHES = ["#BE924F", "#7F9E86", "#BC6459", "#657F99", "#A98768", "#8E9560", "#9A7FA0", "#A97E8E"];

function CategoryManager({ cats, counts, onChange, onClose }) {
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(SWATCHES[1]);
  const [renaming, setRenaming] = useState(null); // {from, value}
  const [deleting, setDeleting] = useState(null); // category name awaiting a destination
  const [dragIdx, setDragIdx] = useState(null); // row currently grabbed by its grip

  // Delete never loses a clip: empty categories go quietly, occupied ones
  // first ask where their clips should live.
  const askDelete = (name) => {
    if ((counts[name] || 0) === 0) onChange("deleteTo", name, OTHER);
    else setDeleting(name);
  };

  // Drag-to-arrange. The grip captures the pointer, so every move/up for that
  // finger (or mouse) routes back here even as it travels over sibling rows.
  // On each move we find the row the pointer is over and, if it's a new slot,
  // splice the grabbed category there live — the list reflows under the finger.
  // The grabbed index follows the item to its new home so the next move is
  // measured from where it actually sits. Reorder state is the synced `cats`
  // array, so the new order persists + rides Supabase just like a rename.
  const rowRefs = useRef([]);
  const dragRef = useRef(null); // current grabbed index, for the move closure
  const onGripDown = (e, i) => {
    e.preventDefault();
    dragRef.current = i;
    setDragIdx(i);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* older engines */ }
  };
  const onGripMove = (e) => {
    const from = dragRef.current;
    if (from == null) return;
    const y = e.clientY;
    let to = from;
    for (let k = 0; k < cats.length; k++) {
      const el = rowRefs.current[k];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) { to = k; break; }
      if (k === 0 && y < r.top) { to = 0; break; }
      if (k === cats.length - 1 && y > r.bottom) { to = cats.length - 1; }
    }
    if (to !== from) {
      onChange("reorder", from, to);
      dragRef.current = to;
      setDragIdx(to);
    }
  };
  const onGripUp = () => { dragRef.current = null; setDragIdx(null); };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", zIndex: 150,
      display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
    }} onClick={onClose}>
      <div style={{
        background: P.surface, borderRadius: 18, padding: 20, width: "100%", maxWidth: 400,
        border: `1px solid ${P.border}`, maxHeight: "80dvh", overflowY: "auto",
      }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <span style={{ fontWeight: 700, fontSize: 16, fontFamily: SERIF, color: P.brass }}>Edit categories</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>

        {cats.length > 1 && (
          <p style={{ margin: "0 0 10px", fontSize: 12, color: P.mutedDeep, display: "flex", alignItems: "center", gap: 6 }}>
            <Ico d={ICONS.grip} color={P.mutedDeep} size={14} /> Drag to arrange — this is the order your shelf uses.
          </p>
        )}

        {cats.map((c, i) => (
          <div key={c.name} ref={(el) => (rowRefs.current[i] = el)}
            style={{ borderBottom: dragIdx === i ? "1px solid transparent" : `1px solid ${P.border}` }}>
            <div style={{
              display: "flex", alignItems: "center", gap: 8, padding: "8px 0",
              borderRadius: 10, transition: "background 0.12s",
              ...(dragIdx === i ? { background: P.surfaceHi, boxShadow: "0 3px 12px rgba(0,0,0,0.4)" } : null),
            }}>
              {!(renaming && renaming.from === c.name) && (
                <button
                  onPointerDown={(e) => onGripDown(e, i)}
                  onPointerMove={onGripMove}
                  onPointerUp={onGripUp}
                  onPointerCancel={onGripUp}
                  aria-label={`Drag ${c.name} to reorder`}
                  style={{
                    background: "none", border: "none", padding: "4px 2px", marginLeft: -2,
                    cursor: dragIdx === i ? "grabbing" : "grab", touchAction: "none",
                    flexShrink: 0, display: "flex", alignItems: "center",
                  }}>
                  <Ico d={ICONS.grip} color={dragIdx === i ? P.brass : P.mutedDeep} size={16} />
                </button>
              )}
              <span style={{ width: 14, height: 14, borderRadius: 4, background: c.color, flexShrink: 0 }} />
              {renaming && renaming.from === c.name ? (
                <>
                  <input autoFocus value={renaming.value}
                    onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                    onKeyDown={(e) => e.key === "Enter" && (onChange("rename", c.name, renaming.value), setRenaming(null))}
                    style={{
                      flex: 1, background: P.surfaceHi, border: `1px solid ${P.border}`, borderRadius: 8,
                      padding: "7px 10px", color: P.cream, fontSize: 14, fontFamily: "inherit",
                    }} />
                  <button onClick={() => { onChange("rename", c.name, renaming.value); setRenaming(null); }}
                    style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
                    <Ico d={ICONS.check} color={P.brass} size={17} />
                  </button>
                </>
              ) : (
                <>
                  <span style={{ flex: 1, fontSize: 14.5 }}>
                    {c.name}
                    {(counts[c.name] || 0) > 0 && (
                      <span style={{ color: P.mutedDeep, fontSize: 12, marginLeft: 6 }}>{counts[c.name]}</span>
                    )}
                  </span>
                  <button onClick={() => onChange("move", c.name, -1)} disabled={i === 0}
                    style={{ background: "none", border: "none", cursor: i === 0 ? "default" : "pointer", padding: 4, opacity: i === 0 ? 0.25 : 1 }}
                    aria-label={`Move ${c.name} up`}>
                    <Ico d={ICONS.up} color={P.muted} size={15} />
                  </button>
                  <button onClick={() => onChange("move", c.name, 1)} disabled={i === cats.length - 1}
                    style={{ background: "none", border: "none", cursor: i === cats.length - 1 ? "default" : "pointer", padding: 4, opacity: i === cats.length - 1 ? 0.25 : 1 }}
                    aria-label={`Move ${c.name} down`}>
                    <Ico d={ICONS.down} color={P.muted} size={15} />
                  </button>
                  <button onClick={() => setRenaming({ from: c.name, value: c.name })}
                    style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }} aria-label={`Rename ${c.name}`}>
                    <Ico d={ICONS.pencil} color={P.muted} size={16} />
                  </button>
                  <button onClick={() => askDelete(c.name)}
                    style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }} aria-label={`Delete ${c.name}`}>
                    <Ico d={ICONS.trash} color={P.danger} size={16} />
                  </button>
                </>
              )}
            </div>
            {deleting === c.name && (
              <div style={{
                margin: "0 0 10px", padding: 12, borderRadius: 10,
                background: P.surfaceHi, border: `1px solid ${P.border}`,
              }}>
                <p style={{ margin: "0 0 9px", fontSize: 13, color: P.muted, lineHeight: 1.5 }}>
                  {counts[c.name]} clip{counts[c.name] === 1 ? "" : "s"} shelved under “{c.name}” — where should they go?
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {allCategoryNames(cats).filter((n) => n !== c.name).map((n) => (
                    <button key={n} onClick={() => { onChange("deleteTo", c.name, n); setDeleting(null); }}
                      style={{
                        background: `${categoryColor(cats, n)}22`, border: `1px solid ${categoryColor(cats, n)}`,
                        color: categoryColor(cats, n), borderRadius: 999, padding: "6px 13px",
                        fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                      }}>{n}</button>
                  ))}
                  <button onClick={() => setDeleting(null)} style={{
                    background: "none", border: `1px solid ${P.border}`, color: P.muted,
                    borderRadius: 999, padding: "6px 13px", fontSize: 12.5, cursor: "pointer", fontFamily: "inherit",
                  }}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        ))}
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", opacity: 0.75 }}>
          <span style={{ width: 14, height: 14, borderRadius: 4, background: OTHER_COLOR, flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 14.5 }}>{OTHER}</span>
          <span style={{ fontSize: 11.5, color: P.mutedDeep }}>always here</span>
        </div>

        <div style={{ marginTop: 14 }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
            {SWATCHES.map((c) => (
              <button key={c} onClick={() => setNewColor(c)} aria-label={`color ${c}`} style={{
                width: 24, height: 24, borderRadius: 7, background: c, cursor: "pointer",
                border: newColor === c ? `2px solid ${P.cream}` : `2px solid transparent`,
              }} />
            ))}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={newName} placeholder="New category" maxLength={24}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && isValidNewName(cats, newName) && (onChange("add", newName, newColor), setNewName(""))}
              style={{
                flex: 1, background: P.surfaceHi, border: `1px solid ${P.border}`, borderRadius: 10,
                padding: "10px 12px", color: P.cream, fontSize: 14, fontFamily: "inherit",
              }} />
            <button disabled={!isValidNewName(cats, newName)}
              onClick={() => { onChange("add", newName, newColor); setNewName(""); }}
              style={{
                background: isValidNewName(cats, newName) ? P.brass : P.border,
                color: isValidNewName(cats, newName) ? P.bg : P.muted,
                border: "none", borderRadius: 10, padding: "0 16px", fontWeight: 700,
                fontSize: 14, cursor: "pointer", fontFamily: "inherit",
              }}>Add</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Arrange sheet — pin & hand-order the current shelf ───────────────────────
// Lists the shelf you're looking at (pinned first), each row draggable by its
// grip. Pins are the sticky top: drag only reorders within a clip's own group
// (pinned among pinned, the rest among the rest) so nothing snaps back under a
// pin. The pin toggle moves a clip between the two groups. Arrows are the
// keyboard/a11y path. Reorder + pin both persist + ride sync like any edit.
function ArrangeSheet({ clips, cats, shelfLabel, onReorder, onTogglePin, onClose }) {
  const [dragIdx, setDragIdx] = useState(null);
  const rowRefs = useRef([]);
  const dragRef = useRef(null);
  const pinnedCount = clips.filter(isPinned).length;
  // The contiguous group [lo, hi) a row belongs to — pins up top, rest below.
  const groupBounds = (i) => (i < pinnedCount ? [0, pinnedCount] : [pinnedCount, clips.length]);

  const onGripDown = (e, i) => {
    e.preventDefault();
    dragRef.current = i;
    setDragIdx(i);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* older engines */ }
  };
  const onGripMove = (e) => {
    const from = dragRef.current;
    if (from == null) return;
    const [lo, hi] = groupBounds(from);
    const y = e.clientY;
    let to = from;
    for (let k = lo; k < hi; k++) {
      const el = rowRefs.current[k];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) { to = k; break; }
      if (k === lo && y < r.top) { to = lo; break; }
      if (k === hi - 1 && y > r.bottom) { to = hi - 1; }
    }
    if (to !== from) {
      onReorder(from, to);
      dragRef.current = to;
      setDragIdx(to);
    }
  };
  const onGripUp = () => { dragRef.current = null; setDragIdx(null); };
  // Arrow nudge, clamped to the row's own group.
  const nudge = (i, dir) => {
    const [lo, hi] = groupBounds(i);
    const j = i + dir;
    if (j >= lo && j < hi) onReorder(i, j);
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", zIndex: 150,
      display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
    }} onClick={onClose}>
      <div style={{
        background: P.surface, borderRadius: 18, padding: 20, width: "100%", maxWidth: 440,
        border: `1px solid ${P.border}`, maxHeight: "82dvh", overflowY: "auto",
      }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <span style={{ fontWeight: 700, fontSize: 16, fontFamily: SERIF, color: P.brass }}>Arrange {shelfLabel}</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>
        <p style={{ margin: "0 0 12px", fontSize: 12, color: P.mutedDeep, display: "flex", alignItems: "center", gap: 6 }}>
          <Ico d={ICONS.grip} color={P.mutedDeep} size={14} /> Drag to reorder · tap the pin to float a clip to the top.
        </p>

        {clips.map((c, i) => {
          const pinned = isPinned(c);
          const [lo, hi] = groupBounds(i);
          const cat = effectiveCategory(cats, c);
          return (
            <div key={c.id} ref={(el) => (rowRefs.current[i] = el)}
              style={{
                borderTop: i === pinnedCount && pinnedCount > 0 && clips.length > pinnedCount
                  ? `1px dashed ${P.border}` : "none",
              }}>
              <div style={{
                display: "flex", alignItems: "center", gap: 10, padding: "7px 0",
                borderRadius: 10, transition: "background 0.12s",
                ...(dragIdx === i ? { background: P.surfaceHi, boxShadow: "0 3px 12px rgba(0,0,0,0.4)" } : null),
              }}>
                <button
                  onPointerDown={(e) => onGripDown(e, i)}
                  onPointerMove={onGripMove}
                  onPointerUp={onGripUp}
                  onPointerCancel={onGripUp}
                  aria-label={`Drag ${c.title} to reorder`}
                  style={{
                    background: "none", border: "none", padding: "4px 2px", marginLeft: -2,
                    cursor: dragIdx === i ? "grabbing" : "grab", touchAction: "none",
                    flexShrink: 0, display: "flex", alignItems: "center",
                  }}>
                  <Ico d={ICONS.grip} color={dragIdx === i ? P.brass : P.mutedDeep} size={16} />
                </button>
                <span style={{
                  width: 40, height: 40, borderRadius: 8, flexShrink: 0, overflow: "hidden",
                  background: P.surfaceHi, border: `1px solid ${P.border}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                }}>
                  {c.thumb
                    ? <img src={c.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    : <Ico d={ICONS.play} color={P.mutedDeep} size={16} />}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{
                    display: "block", fontSize: 13.5, lineHeight: 1.3, overflow: "hidden",
                    textOverflow: "ellipsis", whiteSpace: "nowrap",
                  }}>{c.title}</span>
                  <span style={{ fontSize: 11, color: categoryColor(cats, cat) }}>{cat}</span>
                </span>
                <button onClick={() => nudge(i, -1)} disabled={i === lo}
                  style={{ background: "none", border: "none", cursor: i === lo ? "default" : "pointer", padding: 4, opacity: i === lo ? 0.25 : 1 }}
                  aria-label={`Move ${c.title} up`}>
                  <Ico d={ICONS.up} color={P.muted} size={15} />
                </button>
                <button onClick={() => nudge(i, 1)} disabled={i === hi - 1}
                  style={{ background: "none", border: "none", cursor: i === hi - 1 ? "default" : "pointer", padding: 4, opacity: i === hi - 1 ? 0.25 : 1 }}
                  aria-label={`Move ${c.title} down`}>
                  <Ico d={ICONS.down} color={P.muted} size={15} />
                </button>
                <button onClick={() => onTogglePin(c.id)} aria-label={pinned ? `Unpin ${c.title}` : `Pin ${c.title} to top`} aria-pressed={pinned}
                  style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
                  <Ico d={ICONS.pin} color={pinned ? P.brass : P.mutedDeep} size={16} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Save sheet ───────────────────────────────────────────────────────────────
function SaveSheet({ cats, defaultCat, prefill, onSave, onClose }) {
  const [url, setUrl] = useState(prefill || "");
  const [cat, setCat] = useState(defaultCat);
  const [kindPick, setKindPick] = useState(null); // null = trust the link
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const triedClipboard = useRef(false);

  const parsed = useMemo(() => findClipUrl(url), [url]);

  // The sheet opened from a tap — that user gesture lets us peek at the
  // clipboard and prefill a copied link (the always-works capture path).
  useEffect(() => {
    if (prefill || triedClipboard.current || !navigator.clipboard?.readText) return;
    triedClipboard.current = true;
    navigator.clipboard.readText().then((text) => {
      if (!text) return;
      const hit = findClipUrl(text);
      if (hit) setUrl(text.trim());
    }).catch(() => {});
  }, [prefill]);

  const save = async () => {
    if (!parsed) { setErr("Paste a YouTube Shorts or TikTok link."); return; }
    setBusy(true); setErr("");
    let meta = { title: null, creator: null, thumb: fallbackThumb(parsed), videoId: parsed.videoId, unavailable: false, kindHint: null };
    try { meta = await fetchClipMeta(parsed); } catch { /* placeholder metadata is fine */ }
    const kind = parsed.platform === "tiktok" ? "short" : (kindPick || kindFromMeta(parsed, meta));
    onSave({
      id: uid(),
      url: parsed.url,
      platform: parsed.platform,
      videoId: meta.videoId || parsed.videoId,
      kind,
      title: meta.title || (parsed.platform === "tiktok" ? "TikTok" : kind === "video" ? "YouTube video" : "YouTube Short"),
      creator: meta.creator || null,
      thumb: meta.thumb || null,
      unavailable: !!meta.unavailable,
      category: cat,
      savedAt: new Date().toISOString(),
      watchedAt: null,
    });
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 130,
      display: "flex", flexDirection: "column", justifyContent: "flex-end",
    }} onClick={onClose}>
      <div style={{ background: P.surface, borderRadius: "22px 22px 0 0", padding: `20px 20px calc(${SAFE_BOTTOM} + 40px)`, borderTop: `1px solid ${P.border}` }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 16px" }} />
        <span style={{ fontWeight: 700, fontSize: 16, fontFamily: SERIF, color: P.brass, display: "block", marginBottom: 12 }}>
          Save a clip
        </span>
        <input autoFocus={!prefill} inputMode="url" value={url} placeholder="Paste a YouTube or TikTok link"
          onChange={(e) => { setUrl(e.target.value); setErr(""); }}
          onKeyDown={(e) => e.key === "Enter" && save()}
          style={{
            width: "100%", background: P.surfaceHi, border: `1px solid ${parsed ? P.brass : P.border}`,
            borderRadius: 10, padding: "13px 14px", color: P.cream, fontSize: 15,
            boxSizing: "border-box", fontFamily: "inherit",
          }} />
        {url && !parsed && (
          <p style={{ color: P.muted, fontSize: 12.5, margin: "8px 0 0" }}>
            Not a clip link yet — YouTube links (Shorts or full videos) and TikTok links work here. (Instagram is parked: Meta walls off logged-out embeds.)
          </p>
        )}
        {parsed && (
          <p style={{ color: P.brass, fontSize: 12.5, margin: "8px 0 0", display: "flex", alignItems: "center", gap: 6 }}>
            <Ico d={ICONS.check} color={P.brass} size={13} />
            {parsed.platform === "tiktok" ? "TikTok clip"
              : (kindPick || parsed.kind) === "video" ? "YouTube video — shelves with Videos"
              : "YouTube Short — shelves with Shorts"}
          </p>
        )}
        {parsed && parsed.platform === "youtube" && (
          <div style={{ display: "flex", gap: 7, marginTop: 10, alignItems: "center" }}>
            <span style={{ color: P.mutedDeep, fontSize: 12 }}>Shelf:</span>
            {[["short", "Shorts"], ["video", "Videos"]].map(([k, label]) => {
              const active = (kindPick || parsed.kind) === k;
              return (
                <button key={k} onClick={() => setKindPick(k)} style={{
                  background: active ? P.brassSoft : "transparent", border: `1px solid ${active ? P.brass : P.border}`,
                  color: active ? P.brass : P.muted, borderRadius: 999, padding: "4px 12px",
                  fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                }}>{label}</button>
              );
            })}
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 7, margin: "14px 0 0" }}>
          {allCategoryNames(cats).map((name) => {
            const color = categoryColor(cats, name);
            const active = name === cat;
            return (
              <button key={name} onClick={() => setCat(name)} style={{
                background: active ? color : `${color}22`, border: `1px solid ${color}`,
                color: active ? P.bg : color, borderRadius: 999, padding: "6px 13px",
                fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              }}>{name}</button>
            );
          })}
        </div>

        <button onClick={save} disabled={busy || !parsed} style={{
          marginTop: 16, width: "100%", padding: "14px 0", borderRadius: 12, border: "none",
          background: busy || !parsed ? P.border : P.brass, color: busy || !parsed ? P.muted : P.bg,
          fontWeight: 700, fontSize: 15, cursor: busy || !parsed ? "default" : "pointer",
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontFamily: "inherit",
        }}>
          {busy ? <><Spin /> Fetching the card…</> : "Save to the shelf"}
        </button>
        {err && <p style={{ color: P.danger, fontSize: 13, margin: "10px 0 0" }}>{err}</p>}
      </div>
    </div>
  );
}

// ── Clip card (shelf) ────────────────────────────────────────────────────────
function ClipCard({ clip, cats, wide, pinned, onOpen, onDelete, onRecat, onNotes, onShare, onTogglePin }) {
  const [imgDead, setImgDead] = useState(false);
  const cat = effectiveCategory(cats, clip);
  return (
    <div style={{
      background: P.surface, borderRadius: 18, overflow: "hidden",
      border: `1px solid ${pinned ? `${P.brass}66` : P.border}`, position: "relative",
      // Flipbook: a stacked flip-card feel — a hard offset edge + a soft lift.
      boxShadow: "0 5px 0 rgba(43,37,32,0.08), 0 10px 18px rgba(43,37,32,0.08)",
    }}>
      <button onClick={onOpen} aria-label={`Watch ${clip.title}`} style={{
        display: "block", width: "100%", padding: 0, border: "none", cursor: "pointer",
        background: P.surfaceHi, position: "relative", aspectRatio: wide ? "16/9" : "9/13", overflow: "hidden",
      }}>
        {clip.thumb && !imgDead ? (
          <img src={clip.thumb} alt="" loading="lazy" onError={() => setImgDead(true)}
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        ) : (
          <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <FlipCards size={64} />
          </span>
        )}
        <span style={{
          position: "absolute", inset: 0, background: "linear-gradient(180deg, transparent 55%, rgba(6,15,16,0.85))",
        }} />
        <span style={{
          position: "absolute", left: "50%", top: "44%", transform: "translate(-50%,-50%)",
          width: 42, height: 42, borderRadius: "50%", background: "rgba(6,15,16,0.55)",
          border: `1.5px solid ${P.brass}`, display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <Ico d={ICONS.play} color={P.brass} size={20} />
        </span>
        {pinned && (
          <span title="Pinned to top" style={{
            position: "absolute", top: 8, left: 8, background: "rgba(6,15,16,0.7)",
            borderRadius: 999, padding: "3px 8px", display: "flex", alignItems: "center", gap: 4,
            border: `1px solid ${P.brass}88`,
          }}>
            <Ico d={ICONS.pin} color={P.brass} size={12} />
          </span>
        )}
        {clip.unavailable && (
          <span style={{
            position: "absolute", top: pinned ? 38 : 8, left: 8, background: "rgba(6,15,16,0.8)", color: P.muted,
            fontSize: 10.5, padding: "3px 8px", borderRadius: 6, border: `1px solid ${P.border}`,
          }}>no longer available</span>
        )}
        {clip.watchedAt && (
          <span title="Watched" style={{
            position: "absolute", top: 8, right: 8, background: "rgba(6,15,16,0.7)",
            borderRadius: 999, padding: "3px 8px", display: "flex", alignItems: "center", gap: 4,
            border: `1px solid ${P.brass}55`,
          }}>
            <Ico d={ICONS.eye} color={P.brass} size={12} />
          </span>
        )}
        <span style={{
          position: "absolute", left: 10, right: 10, bottom: 8, textAlign: "left",
          color: ONMEDIA, fontSize: 12.5, fontWeight: 600, lineHeight: 1.35,
          display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
        }}>{clip.title}</span>
      </button>
      <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 10px" }}>
        <CatPill small name={cat} color={categoryColor(cats, cat)} onClick={onRecat} />
        <span style={{ flex: 1, color: P.mutedDeep, fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {clip.creator || PLATFORMS[clip.platform].label}{clip.sharedBy ? ` · from @${clip.sharedBy}` : ""}
        </span>
        {onTogglePin && (
          <button onClick={onTogglePin} aria-label={pinned ? "Unpin from top" : "Pin to top"} aria-pressed={pinned}
            style={{ background: "none", border: "none", cursor: "pointer", padding: 3 }}>
            <Ico d={ICONS.pin} color={pinned ? P.brass : P.mutedDeep} size={15} />
          </button>
        )}
        {onShare && (
          <button onClick={onShare} aria-label="Send to a friend" style={{ background: "none", border: "none", cursor: "pointer", padding: 3 }}>
            <Ico d={ICONS.send} color={P.mutedDeep} size={14} />
          </button>
        )}
        <button onClick={onNotes} aria-label="Steps & notes" style={{ background: "none", border: "none", cursor: "pointer", padding: 3 }}>
          <Ico d={ICONS.notes} color={P.mutedDeep} size={15} />
        </button>
        <button onClick={onDelete} aria-label="Delete clip" style={{ background: "none", border: "none", cursor: "pointer", padding: 3 }}>
          <Ico d={ICONS.trash} color={P.mutedDeep} size={15} />
        </button>
      </div>
    </div>
  );
}

// ── Swipe pager — the signature surface ──────────────────────────────────────
// Stay on a clip this long and it earns the badge. Overridable so the checks
// don't have to wait eight real seconds.
const WATCH_DWELL_MS =
  (typeof window !== "undefined" && window.__MUTO_DWELL_MS) || 8000;

function SwipePager({ clips, cats, startIndex, onWatched, onDelete, onRecat, onManage, onNotes, onShare, onClose }) {
  const [active, setActive] = useState(startIndex);
  const [pickerFor, setPickerFor] = useState(null);
  const containerRef = useRef(null);
  const slideRefs = useRef([]);

  // Scroll the starting clip into place before paint.
  useEffect(() => {
    const el = slideRefs.current[startIndex];
    if (el) el.scrollIntoView({ block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track which slide owns the screen.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio >= 0.6) {
            const idx = Number(e.target.dataset.idx);
            setActive(idx);
          }
        }
      },
      { root: container, threshold: 0.6 }
    );
    slideRefs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [clips.length]);

  // Watched = a soft signal: the clip actually held the screen for a while.
  // Never a mover, never a deleter — it just earns a quiet badge.
  useEffect(() => {
    const clip = clips[active];
    if (!clip || clip.watchedAt) return;
    const t = setTimeout(() => onWatched(clip.id), WATCH_DWELL_MS);
    return () => clearTimeout(t);
  }, [active, clips, onWatched]);

  // Lock the shelf's scroll while the pager owns the screen.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!clips.length) return null;
  const current = clips[Math.min(active, clips.length - 1)];

  return (
    <div style={{ position: "fixed", inset: 0, background: "#000", zIndex: 110 }}>
      <div ref={containerRef} style={{
        height: "100dvh", overflowY: "auto", scrollSnapType: "y mandatory",
        overscrollBehavior: "contain",
      }}>
        {clips.map((clip, i) => {
          const near = Math.abs(i - active) <= 1;
          const src = near ? embedUrl(clip) : null;
          return (
            <div key={clip.id} data-idx={i} ref={(el) => (slideRefs.current[i] = el)}
              style={{
                height: "100dvh", scrollSnapAlign: "start", scrollSnapStop: "always",
                position: "relative", display: "flex", alignItems: "center", justifyContent: "center",
                background: "#000",
                // Keep the video clear of the camera notch and the home
                // indicator — the slide's own black shows through the strips.
                padding: `${SAFE_TOP} 0 ${SAFE_BOTTOM}`,
              }}>
              {src ? (
                <iframe title={clip.title} src={src} allowFullScreen
                  allow="autoplay; encrypted-media; picture-in-picture; web-share"
                  style={{ width: "100%", height: "100%", border: "none", display: "block" }} />
              ) : near && clip.platform === "tiktok" && !clip.videoId ? (
                <div style={{ textAlign: "center", color: P.muted, padding: 30, fontFamily: SANS }}>
                  <FlipCards size={72} />
                  <p style={{ fontSize: 14, lineHeight: 1.6, maxWidth: 260, margin: "14px auto 0" }}>
                    This TikTok link never resolved to a playable id. Signed-in shelves repair these automatically.
                  </p>
                  <a href={clip.url} target="_blank" rel="noreferrer" style={{
                    color: P.brass, fontSize: 14, display: "inline-flex", alignItems: "center", gap: 6, marginTop: 10,
                  }}>
                    Open on TikTok <Ico d={ICONS.out} color={P.brass} size={14} />
                  </a>
                </div>
              ) : (
                clip.thumb && <img src={clip.thumb} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", opacity: 0.5 }} />
              )}
            </div>
          );
        })}
      </div>

      {/* Chrome — brass on black, wrapped around the players, never over them */}
      <div style={{
        position: "fixed", top: 0, left: 0, right: 0, padding: `calc(${SAFE_TOP} + 12px) 14px 12px`,
        display: "flex", alignItems: "center", justifyContent: "space-between",
        pointerEvents: "none", fontFamily: SANS,
      }}>
        <span style={{
          color: P.brass, fontSize: 12.5, fontWeight: 700, background: "rgba(6,15,16,0.65)",
          padding: "5px 11px", borderRadius: 999, border: `1px solid ${P.brass}44`,
        }}>{active + 1} / {clips.length}</span>
        <button onClick={onClose} aria-label="Close" style={{
          pointerEvents: "auto", background: "rgba(6,15,16,0.65)", border: `1px solid ${P.brass}44`,
          borderRadius: 999, width: 34, height: 34, cursor: "pointer",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <Ico d={ICONS.x} color={ONMEDIA} size={16} />
        </button>
      </div>

      <div style={{
        position: "fixed", left: 0, right: 0, bottom: 0, padding: `10px 14px calc(${SAFE_BOTTOM} + 26px)`,
        display: "flex", alignItems: "center", gap: 8, fontFamily: SANS,
        background: "linear-gradient(180deg, transparent, rgba(0,0,0,0.55))", pointerEvents: "none",
      }}>
        <span style={{ pointerEvents: "auto" }}>
          <CatPill small name={effectiveCategory(cats, current)}
            color={categoryColor(cats, effectiveCategory(cats, current))}
            onClick={() => setPickerFor(current.id)} />
        </span>
        <span style={{
          flex: 1, color: ONMEDIA, fontSize: 12.5, overflow: "hidden",
          textOverflow: "ellipsis", whiteSpace: "nowrap", textShadow: "0 1px 3px rgba(0,0,0,0.8)",
        }}>
          {current.creator ? `${current.creator} · ` : ""}{current.title}
          {current.watchedAt && <span style={{ color: P.brass }}> · watched</span>}
        </span>
        {onShare && (
          <button onClick={() => onShare(current.id)} aria-label="Send to a friend" style={{
            pointerEvents: "auto", background: "rgba(6,15,16,0.65)", border: `1px solid ${P.brass}44`,
            borderRadius: 999, width: 34, height: 34, cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
          }}>
            <Ico d={ICONS.send} color={P.brass} size={14} />
          </button>
        )}
        <button onClick={() => onNotes(current.id)} aria-label="Steps & notes" style={{
          pointerEvents: "auto", background: "rgba(6,15,16,0.65)", border: `1px solid ${P.brass}44`,
          borderRadius: 999, width: 34, height: 34, cursor: "pointer",
          display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        }}>
          <Ico d={ICONS.notes} color={P.brass} size={15} />
        </button>
        <button onClick={() => onDelete(current.id)} aria-label="Delete clip" style={{
          pointerEvents: "auto", background: "rgba(6,15,16,0.65)", border: `1px solid ${P.border}`,
          borderRadius: 999, width: 34, height: 34, cursor: "pointer",
          display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        }}>
          <Ico d={ICONS.trash} color={P.danger} size={15} />
        </button>
      </div>

      {pickerFor && (
        <CategoryPickerSheet cats={cats} current={effectiveCategory(cats, current)}
          onPick={(name) => { onRecat(pickerFor, name); setPickerFor(null); }}
          onManage={() => { setPickerFor(null); onManage(); }} onClose={() => setPickerFor(null)} />
      )}
    </div>
  );
}

// ── Steps & notes sheet ──────────────────────────────────────────────────────
// The how-to companion, now in three layers:
//   Steps — a numbered checklist pulled from whatever the clip offers, best
//     source first: the creator's own numbered/bulleted list in the YouTube
//     description or TikTok caption, else cut from the video's transcript at
//     spoken sequence markers. Checked-off steps persist on the clip (and
//     ride sync), so a recipe survives closing the app mid-bake.
//   Transcript — the video's captions (auto-generated included), fetched
//     server-side by the mu_transcript RPC and cached on the clip. YouTube
//     only: TikTok exposes no captions anywhere a server can honestly reach.
//   Description / Caption — the raw text, exactly as before.
// Both RPCs live in schema.sql; until the paste lands the sheet says so
// honestly. Copy and Send-to-Read-Later act on whichever layer is showing.
const READ_LATER_URL = "https://jinxefg.github.io/read-later/";

function NotesSheet({ clip, session, onCache, onSetKind, onClose }) {
  const isTikTok = clip.platform === "tiktok";
  const cached = isTikTok ? (clip.title || "") : (clip.notes != null ? clip.notes : null);
  const [state, setState] = useState(() =>
    cached != null ? { status: "ok", notes: cached } : { status: "loading" });
  const cachedTx = clip.transcript || null; // {lang, auto, text} | {none: true}
  const [txState, setTxState] = useState(() =>
    isTikTok ? { status: "unsupported" }
      : cachedTx ? (cachedTx.none ? { status: "none" } : { status: "ok", ...cachedTx })
      : { status: "idle" });
  const [view, setViewState] = useState(null); // null until steps settle, then "steps" | "transcript" | "notes"
  const [sendState, setSendState] = useState("idle"); // idle | busy | sent | failed
  const [copied, setCopied] = useState(false);
  const dead = useRef(false);
  useEffect(() => () => { dead.current = true; }, []);

  useEffect(() => {
    if (cached != null) return;
    if (!session || !supabase) { setState({ status: "signed-out" }); return; }
    (async () => {
      const res = await fetchVideoNotes(supabase, clip);
      if (dead.current) return;
      if (res.status === "ok") {
        setState({ status: "ok", notes: res.notes });
        onCache(clip.id, { notes: res.notes, ...(res.kind ? { kind: res.kind } : {}) });
      } else setState(res);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notes = state.status === "ok" ? state.notes : "";
  const txText = txState.status === "ok" ? txState.text : null;
  const extracted = useMemo(() => extractSteps({
    description: isTikTok ? null : notes,
    caption: isTikTok ? notes : null,
    transcript: txText,
  }), [isTikTok, notes, txText]);

  const loadTranscript = useCallback(async () => {
    setTxState({ status: "loading" });
    const res = await fetchTranscript(supabase, clip);
    if (dead.current) return;
    setTxState(res);
    if (res.status === "ok") {
      onCache(clip.id, { transcript: { lang: res.lang, auto: res.auto, text: res.text } });
    } else if (res.status === "none") {
      // remember the empty answer so the sheet doesn't re-ask every open —
      // "Check again" below re-asks on purpose (captions appear over time)
      onCache(clip.id, { transcript: { none: true } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.id, clip.videoId]);

  // The magic path: description settled without a creator-written list →
  // go get the transcript unprompted, so opening the sheet on a how-to
  // lands on a checklist, not a button.
  useEffect(() => {
    if (isTikTok || txState.status !== "idle") return;
    if (state.status === "loading") return;
    if (extracted && extracted.source !== "transcript") return;
    if (!session || !supabase) return;
    loadTranscript();
  }, [isTikTok, txState.status, state.status, extracted, session, loadTranscript]);

  // Land on steps the moment there are steps, otherwise on the raw text —
  // untouched, this follows the transcript arriving; one tap and the user
  // drives instead.
  const shownView = view || (extracted ? "steps" : "notes");

  // Checked steps persist keyed to their source — if a better source shows
  // up later (description → transcript never happens, but transcript →
  // description can after a paste), stale checks don't misalign.
  const done = clip.stepsDone && extracted && clip.stepsDone.src === extracted.source
    ? clip.stepsDone.done : [];
  const toggleStep = (i) => {
    if (!extracted) return;
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i];
    onCache(clip.id, { stepsDone: { src: extracted.source, done: next } });
  };

  const copyText = shownView === "steps" && extracted ? formatSteps(extracted.steps)
    : shownView === "transcript" ? (txText || "")
    : notes;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  };
  const send = async () => {
    setSendState("busy");
    try {
      await sendToReadLater(supabase, session.user.id, clip, copyText);
      setSendState("sent");
    } catch {
      setSendState("failed");
    }
  };

  const sourceLine = !extracted ? null
    : extracted.source === "description" ? "From the creator's description"
    : extracted.source === "caption" ? "From the caption"
    : `Cut from the ${txState.auto ? "auto-generated " : ""}transcript — rough edges expected`;

  const actBtn = (primary) => ({
    flex: 1, padding: "12px 0", borderRadius: 12, cursor: "pointer",
    background: primary ? P.brass : P.surfaceHi, color: primary ? P.onAccent : P.cream,
    border: primary ? "none" : `1px solid ${P.border}`,
    fontWeight: 700, fontSize: 13.5, fontFamily: "inherit",
    display: "flex", alignItems: "center", justifyContent: "center", gap: 7,
  });

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.78)", zIndex: 145,
      display: "flex", flexDirection: "column", justifyContent: "flex-end", fontFamily: SANS,
    }} onClick={onClose}>
      <div style={{ background: P.surface, borderRadius: "22px 22px 0 0", padding: `20px 20px calc(${SAFE_BOTTOM} + 40px)`, borderTop: `1px solid ${P.border}` }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 16px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <span style={{ fontWeight: 700, fontSize: 17, fontFamily: SERIF, color: P.brass }}>Steps & notes</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>
        <p style={{ margin: "0 0 12px", color: P.muted, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {clip.creator ? `${clip.creator} · ` : ""}{clip.title}
        </p>

        {/* layer chips — only choices that exist get a chip */}
        <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
          {[
            ["steps", "Steps", !!extracted],
            ["transcript", "Transcript", !isTikTok],
            ["notes", isTikTok ? "Caption" : "Description", true],
          ].filter(([, , show]) => show).map(([key, label]) => {
            const active = shownView === key;
            return (
              <button key={key} onClick={() => setViewState(key)} style={{
                background: active ? P.brassSoft : "transparent",
                border: `1px solid ${active ? P.brass : P.border}`,
                color: active ? P.brass : P.muted, borderRadius: 999, padding: "5px 12px",
                fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              }}>{label}</button>
            );
          })}
        </div>

        {state.status === "loading" && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: P.muted, fontSize: 13.5, padding: "18px 0" }}>
            <Spin color={P.brass} /> Fetching the description…
          </div>
        )}

        {shownView === "steps" && extracted && (
          <>
            <p style={{ margin: "0 0 8px", color: P.mutedDeep, fontSize: 11.5 }}>{sourceLine}</p>
            <div style={{
              background: P.bg, border: `1px solid ${P.border}`, borderRadius: 12,
              padding: "8px 6px", maxHeight: "42dvh", overflowY: "auto",
            }}>
              {extracted.steps.map((s, i) => {
                const checked = done.includes(i);
                return (
                  <button key={i} onClick={() => toggleStep(i)} style={{
                    display: "flex", gap: 10, alignItems: "flex-start", width: "100%",
                    background: "none", border: "none", cursor: "pointer", textAlign: "left",
                    padding: "7px 9px", fontFamily: "inherit",
                  }}>
                    <span aria-hidden style={{
                      width: 20, height: 20, borderRadius: 999, flexShrink: 0, marginTop: 1,
                      border: `1.5px solid ${checked ? P.brass : P.border}`,
                      background: checked ? P.brassSoft : "transparent",
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}>
                      {checked && <Ico d={ICONS.check} color={P.brass} size={12} />}
                    </span>
                    <span style={{
                      color: checked ? P.mutedDeep : P.cream, fontSize: 13.5, lineHeight: 1.55,
                      textDecoration: checked ? "line-through" : "none", overflowWrap: "break-word", minWidth: 0,
                    }}>
                      <span style={{ color: P.brass, fontWeight: 700, marginRight: 6 }}>{i + 1}.</span>{s}
                    </span>
                  </button>
                );
              })}
            </div>
            {done.length > 0 && (
              <button onClick={() => onCache(clip.id, { stepsDone: null })} style={{
                background: "none", border: "none", cursor: "pointer", color: P.mutedDeep,
                fontSize: 11.5, padding: "6px 0 0", fontFamily: "inherit", textDecoration: "underline",
              }}>
                Uncheck all ({done.length}/{extracted.steps.length} done)
              </button>
            )}
          </>
        )}

        {shownView === "transcript" && (
          txState.status === "ok" ? (
            <>
              {txState.auto && (
                <p style={{ margin: "0 0 8px", color: P.mutedDeep, fontSize: 11.5 }}>
                  Auto-generated captions — punctuation is YouTube&apos;s problem, not yours
                </p>
              )}
              <div style={{
                background: P.bg, border: `1px solid ${P.border}`, borderRadius: 12,
                padding: "14px 15px", maxHeight: "42dvh", overflowY: "auto",
                color: P.cream, fontSize: 13.5, lineHeight: 1.65, whiteSpace: "pre-wrap",
                overflowWrap: "break-word",
              }}>{txState.text}</div>
            </>
          ) : txState.status === "loading" ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, color: P.muted, fontSize: 13.5, padding: "18px 0" }}>
              <Spin color={P.brass} /> Fetching the transcript…
            </div>
          ) : txState.status === "none" ? (
            <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "10px 0" }}>
              No captions on this video yet — YouTube usually auto-generates them within a day of upload.{" "}
              <button onClick={loadTranscript} style={{
                background: "none", border: "none", cursor: "pointer", color: P.brass,
                fontSize: 13, padding: 0, fontFamily: "inherit", textDecoration: "underline",
              }}>Check again</button>
            </p>
          ) : txState.status === "missing-rpc" ? (
            <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "10px 0" }}>
              Transcript fetch isn&apos;t installed yet — it&apos;s the <code style={{ color: P.brass }}>mu_transcript</code> block
              in <code style={{ color: P.brass }}>schema.sql</code>, the same one paste as <code style={{ color: P.brass }}>mu_meta</code>.
            </p>
          ) : txState.status === "signed-out" ? (
            <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "10px 0" }}>
              Sign in to fetch transcripts — the lookup runs through your account.
            </p>
          ) : txState.status === "error" ? (
            <p style={{ color: P.danger, fontSize: 13, lineHeight: 1.6, margin: "10px 0" }}>
              Couldn&apos;t fetch the transcript{txState.error ? ` — ${txState.error}` : ""}.{" "}
              <button onClick={loadTranscript} style={{
                background: "none", border: "none", cursor: "pointer", color: P.brass,
                fontSize: 13, padding: 0, fontFamily: "inherit", textDecoration: "underline",
              }}>Try again</button>
            </p>
          ) : (
            <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "10px 0" }}>
              <button onClick={loadTranscript} style={{
                background: "none", border: "none", cursor: "pointer", color: P.brass,
                fontSize: 13.5, padding: 0, fontFamily: "inherit", textDecoration: "underline",
              }}>Fetch the transcript</button>
            </p>
          )
        )}

        {shownView === "notes" && state.status === "ok" && (
          notes.trim() ? (
            <div style={{
              background: P.bg, border: `1px solid ${P.border}`, borderRadius: 12,
              padding: "14px 15px", maxHeight: "42dvh", overflowY: "auto",
              color: P.cream, fontSize: 13.5, lineHeight: 1.65, whiteSpace: "pre-wrap",
              overflowWrap: "break-word",
            }}>{notes.trim()}</div>
          ) : (
            <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "10px 0" }}>
              {isTikTok ? "This TikTok was saved without a caption." : "No description on this one."}
            </p>
          )
        )}

        {shownView === "notes" && state.status === "missing-rpc" && (
          <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "10px 0" }}>
            Description fetch isn&apos;t installed yet — it&apos;s the <code style={{ color: P.brass }}>mu_meta</code> block
            at the end of <code style={{ color: P.brass }}>schema.sql</code>, one paste in the Supabase SQL editor.
          </p>
        )}
        {shownView === "notes" && state.status === "signed-out" && (
          <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "10px 0" }}>
            Sign in to fetch YouTube descriptions — the lookup runs through your account.
          </p>
        )}
        {shownView === "notes" && state.status === "error" && (
          <p style={{ color: P.danger, fontSize: 13, lineHeight: 1.6, margin: "10px 0" }}>
            Couldn&apos;t fetch the description{state.error ? ` — ${state.error}` : ""}.
          </p>
        )}

        {copyText.trim() && (
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button onClick={copy} style={actBtn(false)}>{copied ? "Copied ✓" : "Copy"}</button>
            {session && sendState !== "sent" && (
              <button onClick={send} disabled={sendState === "busy"} style={actBtn(true)}>
                {sendState === "busy" ? <><Spin /> Sending…</> : "Send to Read Later"}
              </button>
            )}
            {session && sendState === "sent" && (
              <a href={READ_LATER_URL} target="_blank" rel="noreferrer" style={{ ...actBtn(true), textDecoration: "none" }}>
                On your Read Later shelf ✓
              </a>
            )}
          </div>
        )}
        {sendState === "failed" && (
          <p style={{ color: P.danger, fontSize: 12.5, margin: "8px 0 0" }}>
            Couldn&apos;t reach Read Later&apos;s shelf — try again in a moment.
          </p>
        )}

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 14 }}>
          <a href={clip.url} target="_blank" rel="noreferrer" style={{
            color: P.mutedDeep, fontSize: 12.5, display: "inline-flex", alignItems: "center",
            gap: 6, textDecoration: "none",
          }}>
            Open on {PLATFORMS[clip.platform].label} <Ico d={ICONS.out} color={P.mutedDeep} size={13} />
          </a>
          {clip.platform === "youtube" && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ color: P.mutedDeep, fontSize: 11.5 }}>Shelf:</span>
              {[["short", "Shorts"], ["video", "Videos"]].map(([k, label]) => {
                const active = clipKind(clip) === k;
                return (
                  <button key={k} onClick={() => onSetKind(clip.id, k)} style={{
                    background: active ? P.brassSoft : "transparent",
                    border: `1px solid ${active ? P.brass : P.border}`,
                    color: active ? P.brass : P.muted, borderRadius: 999, padding: "3px 10px",
                    fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                  }}>{label}</button>
                );
              })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// ── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [clips, setClips] = useState([]);
  const [cats, setCats] = useState(DEFAULT_CATEGORIES);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState("All");
  const [unwatchedOnly, setUnwatchedOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef(null);
  // Shorts and longer videos are separate shelves — never mixed (Allysa,
  // 2026-07-11). The pick survives a relaunch.
  const [shelf, setShelfState] = useState(() => {
    try { return localStorage.getItem("mu_shelf") === "video" ? "video" : "short"; } catch { return "short"; }
  });
  const setShelf = (k) => {
    setShelfState(k);
    try { localStorage.setItem("mu_shelf", k); } catch { /* ignore */ }
  };
  const [notesFor, setNotesFor] = useState(null); // clip id whose steps sheet is open
  const [showAdd, setShowAdd] = useState(false);
  const [prefill, setPrefill] = useState("");
  // Default sticks — the zero-friction rule — and survives a relaunch.
  const [lastCat, setLastCatState] = useState(() => {
    try { return localStorage.getItem("mu_last_cat") || OTHER; } catch { return OTHER; }
  });
  const setLastCat = (name) => {
    setLastCatState(name);
    try { localStorage.setItem("mu_last_cat", name); } catch { /* ignore */ }
  };
  const [managingCats, setManagingCats] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [pickerFor, setPickerFor] = useState(null); // clip id being recategorized from the shelf
  const [swipe, setSwipe] = useState(null); // {ids, startIndex} — snapshot so the feed can't reshuffle underfoot
  const [undo, setUndo] = useState(null); // {clip, at}
  const [inboxNote, setInboxNote] = useState(null); // what the last Shortcut drain did
  const [session, setSession] = useState(null);
  const [authSkipped, setAuthSkipped] = useState(() => localStorage.getItem("mu_skip_login") === "1");
  const [showAccount, setShowAccount] = useState(false);
  const [syncState, setSyncState] = useState({ status: "idle", at: null, error: null });
  const [social, setSocial] = useState(null); // fetchSocial result, null while loading
  const [shares, setShares] = useState([]); // clips friends dropped off, oldest first
  const [showFriends, setShowFriends] = useState(false);
  const [shareFor, setShareFor] = useState(null); // clip id being sent to a friend
  const engineRef = useRef(null);
  const stateRef = useRef({ clips: [], cats: DEFAULT_CATEGORIES });
  stateRef.current = { clips, cats };

  // — load —
  useEffect(() => {
    (async () => {
      const [cl, ca] = await Promise.all([loadClips(), loadCategories()]);
      setClips(cl);
      if (ca) setCats(migrateCategoryColors(ca));
      setLoaded(true);
    })();
  }, []);

  // — persist —
  useEffect(() => { if (loaded) saveClips(clips); }, [clips, loaded]);
  useEffect(() => { if (loaded) saveCategories(cats); }, [cats, loaded]);

  // — share target / ?add= deep link (Android share sheet; iOS Shortcut) —
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const shared = [q.get("add"), q.get("url"), q.get("text"), q.get("title")].filter(Boolean).join(" ");
    if (!shared) return;
    const hit = findClipUrl(shared);
    if (hit) { setPrefill(hit.url); setShowAdd(true); }
    window.history.replaceState({}, "", window.location.pathname);
  }, []);

  // — auth session —
  useEffect(() => {
    if (!syncConfigured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // — Shortcut inbox drain —
  // URLs the iOS Shortcut dropped into mu_inbox while we were away become real
  // clips here (metadata fetched client-side), then their inbox rows go away.
  // Harmless no-op until schema.sql's inbox tables exist. Every drained row
  // is accounted for in a toast — a save the Shortcut said "worked" must
  // never vanish without the shelf saying what became of it.
  const drainBusy = useRef(false);
  const drainInbox = useCallback(async (uidVal) => {
    if (!supabase || !uidVal || drainBusy.current) return;
    drainBusy.current = true;
    try {
      const { data, error } = await supabase
        .from("mu_inbox").select("id,url").eq("user_id", uidVal)
        .order("created_at", { ascending: true }).limit(50);
      if (error || !data || !data.length) return;
      const added = [];
      let dupes = 0, unread = 0, sampleUrl = null;
      for (const row of data) {
        // Claim the row BEFORE any slow work — the delete is the lock. iOS
        // fires visibilitychange repeatedly on resume, and a second device
        // can be draining the same inbox: whoever's delete lands first owns
        // the row; everyone else gets zero rows back and skips. (Deleting
        // after the metadata fetch left a seconds-wide window where two
        // drains both saw the row — every Shortcut save landed twice.)
        const claim = await supabase.from("mu_inbox").delete().eq("id", row.id).select("id");
        if (claim.error || !claim.data || !claim.data.length) continue;
        let hit = findClipUrl(row.url);
        // TikTok share links (tiktok.com/t/…, vm.…) carry no playable id —
        // resolve to the canonical /video|photo/ URL up front when mu_resolve
        // is installed, so dedupe and metadata see the real clip. Resolve
        // failure keeps the short link; the per-run repair pass retries.
        if (hit && hit.platform === "tiktok" && !hit.videoId) {
          const resolved = await resolveShortLink(hit.url);
          const canon = resolved ? parseClipUrl(resolved) : null;
          if (canon && canon.videoId) hit = canon;
        }
        if (hit) {
          const already = stateRef.current.clips.concat(added).some((c) =>
            c.url === hit.url || (hit.videoId && c.videoId === hit.videoId && c.platform === hit.platform));
          if (already) {
            dupes++;
          } else {
            let meta = { title: null, creator: null, thumb: fallbackThumb(hit), videoId: hit.videoId, unavailable: false };
            try { meta = await fetchClipMeta(hit); } catch { /* placeholder metadata is fine */ }
            added.push({
              id: uid(), url: hit.url, platform: hit.platform,
              videoId: meta.videoId || hit.videoId,
              kind: kindFromMeta(hit, meta),
              title: meta.title || (hit.platform === "tiktok" ? "TikTok"
                : kindFromMeta(hit, meta) === "video" ? "YouTube video" : "YouTube Short"),
              creator: meta.creator || null, thumb: meta.thumb || null,
              unavailable: !!meta.unavailable, category: OTHER,
              savedAt: new Date().toISOString(), watchedAt: null,
            });
          }
        } else {
          unread++;
          if (!sampleUrl) sampleUrl = row.url;
        }
      }
      if (added.length) setClips((cl) => [...added, ...cl]);
      const note = drainSummary({ added: added.length, dupes, unread, sampleUrl });
      if (note) setInboxNote(note);
    } catch { /* inbox not installed yet — schema.sql pending */ }
    finally { drainBusy.current = false; }
  }, []);

  // — duplicate sweep —
  // Heals shelves the pre-claim drain already doubled, and keeps healing if
  // cross-device sync ever unions two copies of one clip. Idempotent, so the
  // re-render it causes passes straight through.
  useEffect(() => {
    if (!loaded || !clips.length) return;
    const { clips: cleaned, removed } = dedupeClips(clips);
    if (!removed) return;
    setClips(cleaned);
    setInboxNote(`tidied ${removed} duplicate save${removed === 1 ? "" : "s"}`);
  }, [clips, loaded]);

  // — friends & shares —
  // One social snapshot powers the Friends sheet, the header badge, and the
  // share sheet; the shares inbox is the fire-and-forget landing pad. Both
  // refresh on the same beats as sync (load, visibility, after actions).
  const refreshSocial = useCallback(async (uidVal) => {
    if (!supabase || !uidVal) return;
    const soc = await fetchSocial(supabase);
    setSocial(soc);
    if (soc.status !== "ok") { setShares([]); return; }
    const sh = await fetchShares(supabase, uidVal);
    setShares(sh.status === "ok" ? sh.shares : []);
  }, []);

  useEffect(() => {
    if (!syncConfigured || !session || !loaded) { setSocial(null); setShares([]); return; }
    refreshSocial(session.user.id);
  }, [session, loaded, refreshSocial]);

  // — sync engine —
  const runFullSync = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || engine.busy) return;
    setSyncState((s) => ({ ...s, status: "syncing", error: null }));
    try {
      const res = await engine.fullSync(stateRef.current);
      if (res && res.changed) {
        setClips(res.state.clips);
        if (res.state.cats) setCats(res.state.cats);
      }
      setSyncState({ status: "idle", at: new Date().toISOString(), error: null });
      const s = await supabase.auth.getSession();
      const uidVal = s && s.data.session ? s.data.session.user.id : null;
      drainInbox(uidVal);
      refreshSocial(uidVal);
    } catch (e) {
      setSyncState((s) => ({ ...s, status: "error", error: e.message }));
    }
  }, [drainInbox, refreshSocial]);

  useEffect(() => {
    if (!syncConfigured || !session || !loaded) { engineRef.current = null; return; }
    engineRef.current = createSyncEngine(supabase, session.user.id, { load: loadKV, save: saveKV });
    runFullSync();
    const onVisible = () => document.visibilityState === "visible" && runFullSync();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [session, loaded, runFullSync]);

  // Debounced push after edits.
  useEffect(() => {
    if (!engineRef.current || !loaded) return;
    const t = setTimeout(() => {
      const engine = engineRef.current;
      if (!engine || engine.busy) return;
      engine.pushChanges(stateRef.current)
        .then(() => setSyncState((s) => (s.status === "error" ? s : { ...s, at: new Date().toISOString() })))
        .catch((e) => setSyncState((s) => ({ ...s, status: "error", error: e.message })));
    }, 1500);
    return () => clearTimeout(t);
  }, [clips, cats, loaded]);

  // — mutations —
  const addClip = (clip) => {
    setClips((cl) => [clip, ...cl.filter((c) => c.url !== clip.url)]);
    setLastCat(clip.category);
    setShowAdd(false);
    setPrefill("");
  };
  const removeClip = (id) => {
    const clip = clips.find((c) => c.id === id);
    setClips((cl) => cl.filter((c) => c.id !== id));
    if (swipe) {
      const ids = swipe.ids.filter((x) => x !== id);
      if (!ids.length) setSwipe(null);
      else setSwipe({ ...swipe, ids });
    }
    if (clip) setUndo({ clip, at: Date.now() });
  };
  const undoDelete = () => {
    if (undo) setClips((cl) => [undo.clip, ...cl]);
    setUndo(null);
  };
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);
  useEffect(() => {
    if (!inboxNote) return;
    const t = setTimeout(() => setInboxNote(null), 9000);
    return () => clearTimeout(t);
  }, [inboxNote]);

  // — friends actions —
  const claimHandle = async (h) => {
    const r = await claimUsername(supabase, h);
    if (r.status === "ok" && session) refreshSocial(session.user.id);
    return r;
  };
  const requestFriend = async (h) => {
    const r = await sendFriendRequest(supabase, h);
    if ((r.status === "sent" || r.status === "accepted") && session) refreshSocial(session.user.id);
    return r;
  };
  const respondToFriend = async (id, verdict) => {
    const r = await respondFriend(supabase, id, verdict);
    if (session) refreshSocial(session.user.id);
    return r;
  };
  const saveShare = async (share) => {
    setShares((s) => s.filter((x) => x.id !== share.id));
    clearShare(supabase, share.id);
    const clip = clipFromShare(share, uid(), OTHER);
    if (!clip) { setInboxNote(`@${share.from_username}'s share couldn't be read as a clip`); return; }
    setClips((cl) => [clip, ...cl]); // already-on-shelf copies merge in the duplicate sweep
    setInboxNote(`saved — @${share.from_username}'s clip is on your shelf`);
  };
  const dismissShare = (share) => {
    setShares((s) => s.filter((x) => x.id !== share.id));
    clearShare(supabase, share.id);
  };

  const recatClip = (id, name) => {
    setClips((cl) => cl.map((c) => (c.id === id ? { ...c, category: name } : c)));
    setLastCat(name);
    setPickerFor(null);
  };
  const markWatched = useCallback((id) => {
    setClips((cl) => cl.map((c) => (c.id === id && !c.watchedAt ? { ...c, watchedAt: new Date().toISOString() } : c)));
  }, []);

  // Anything the sheet fetches or the user checks off is worth keeping on
  // the clip (it all rides sync): descriptions, transcripts, checked steps —
  // and a description's canonical page knows the clip's true kind, so the
  // patch may carry that too.
  const patchClip = useCallback((id, patch) => {
    setClips((cl) => cl.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }, []);

  // — metadata refresh —
  // Two debts one pass pays: saves whose oEmbed lookup failed wear their
  // placeholder title forever, and build-2 clips predate the shorts/videos
  // split (no kind, URLs coerced to /shorts/). One bounded retry per app run
  // fills real titles and files each clip on its true shelf via the player
  // aspect. No network answer still files the clip (shorts by default) so
  // the pass never spins on the same clip within a run.
  const refreshTried = useRef(new Set());
  useEffect(() => {
    if (!loaded) return;
    const stale = clips
      .filter((c) => c.videoId && !refreshTried.current.has(c.id) &&
        (isPlaceholderTitle(c.title) || !c.kind))
      .slice(0, 12);
    if (!stale.length) return;
    stale.forEach((c) => refreshTried.current.add(c.id));
    (async () => {
      for (const clip of stale) {
        const parsed = parseClipUrl(clip.url);
        let meta = null;
        if (parsed) {
          try { meta = await fetchClipMeta(parsed); } catch { meta = null; }
        }
        setClips((cl) => cl.map((c) => {
          if (c.id !== clip.id) return c;
          const kind = c.kind ||
            (c.platform === "tiktok" ? "short" : (meta && meta.kindHint) || clipKind(c));
          return {
            ...c,
            kind,
            title: meta && meta.title ? meta.title : c.title,
            creator: (meta && meta.creator) || c.creator,
            thumb: (meta && meta.thumb) || c.thumb,
          };
        }));
      }
    })();
  }, [clips, loaded]);

  // — short-link repair —
  // TikTok share links saved without a playable id (tiktok.com/t/…, vm.…)
  // get one repair attempt per app run: the mu_resolve RPC follows the
  // redirect server-side, then metadata is refetched for the canonical URL.
  // Signed-out, RPC-not-installed, or resolve failure all leave the clip
  // exactly as honest as it was.
  const resolveTried = useRef(new Set());
  useEffect(() => {
    if (!loaded || !session || !syncConfigured) return;
    const stuck = clips
      .filter((c) => c.platform === "tiktok" && !c.videoId && !resolveTried.current.has(c.id))
      .slice(0, 10);
    if (!stuck.length) return;
    stuck.forEach((c) => resolveTried.current.add(c.id));
    (async () => {
      for (const clip of stuck) {
        const resolved = await resolveShortLink(clip.url);
        const hit = resolved ? parseClipUrl(resolved) : null;
        if (!hit || !hit.videoId) continue;
        let meta = { title: null, creator: null, thumb: fallbackThumb(hit), videoId: hit.videoId, unavailable: false };
        try { meta = await fetchClipMeta(hit); } catch { /* canonical id alone already fixes playback */ }
        setClips((cl) => cl.map((c) => (c.id === clip.id ? {
          ...c, url: hit.url, videoId: hit.videoId,
          title: meta.title || c.title, creator: meta.creator || c.creator,
          thumb: meta.thumb || c.thumb, unavailable: !!meta.unavailable,
        } : c)));
      }
    })();
  }, [clips, loaded, session]);

  const changeCats = (op, a, b) => {
    if (op === "add") setCats((c) => addCategory(c, a, b));
    if (op === "move") setCats((c) => moveCategory(c, a, b));
    if (op === "reorder") setCats((c) => reorderCategory(c, a, b));
    if (op === "rename") {
      const res = renameCategory(cats, clips, a, b);
      setCats(res.cats); setClips(res.clips);
      if (filter === a) setFilter(res.cats.some((c) => c.name === b.trim()) ? b.trim() : "All");
    }
    if (op === "deleteTo") {
      const res = deleteCategoryTo(cats, clips, a, b);
      setCats(res.cats); setClips(res.clips);
      if (filter === a) setFilter("All");
    }
  };

  const catCounts = useMemo(() => {
    const m = {};
    for (const c of clips) {
      const name = effectiveCategory(cats, c);
      m[name] = (m[name] || 0) + 1;
    }
    return m;
  }, [clips, cats]);

  // — filtering —
  const q = query.trim();
  const anyFilter = filter !== "All" || unwatchedOnly || q !== "";
  // Everything but the shelf split — the shared narrowing that both shelves'
  // counts and the visible list run through.
  const passesFilters = useCallback((c) => {
    if (filter !== "All" && effectiveCategory(cats, c) !== filter) return false;
    if (unwatchedOnly && c.watchedAt) return false;
    if (q && !matchesQuery(c, cats, q)) return false;
    return true;
  }, [cats, filter, unwatchedOnly, q]);

  // Raw totals per shelf — drives the empty-shelf copy below.
  const shelfCounts = useMemo(() => {
    const m = { short: 0, video: 0 };
    for (const c of clips) m[clipKind(c)]++;
    return m;
  }, [clips]);

  // What the shelf tabs badge: totals normally, live match counts once
  // anything's narrowing — so the tabs tell you the clip you're hunting is on
  // the *other* shelf (Shorts and Videos never mix, so search must point
  // across the split rather than reach across it).
  const shelfBadges = useMemo(() => {
    if (!anyFilter) return shelfCounts;
    const m = { short: 0, video: 0 };
    for (const c of clips) if (passesFilters(c)) m[clipKind(c)]++;
    return m;
  }, [clips, anyFilter, passesFilters, shelfCounts]);

  const filtered = useMemo(
    () => clips.filter((c) => clipKind(c) === shelf && passesFilters(c)),
    [clips, shelf, passesFilters],
  );
  // Pinned clips float to the top of the shelf; the grid, the swipe feed, and
  // the Arrange sheet all read this one ordered view so they never disagree.
  const shelfClips = useMemo(() => orderForShelf(filtered), [filtered]);

  // Pin/unpin a clip (auto-persists via the clips effect + rides sync).
  const togglePinClip = (id) => setClips((cl) => togglePin(cl, id));
  // Hand-order the shelf: a reorder of what's visible, written back into the
  // full array so hidden/other-shelf clips never move.
  const reorderShelf = (from, to) =>
    setClips((cl) => reorderClips(cl, shelfClips.map((c) => c.id), from, to));

  const openSwipe = (clipId) => {
    const ids = shelfClips.map((c) => c.id);
    const startIndex = Math.max(0, ids.indexOf(clipId));
    if (ids.length) setSwipe({ ids, startIndex });
  };
  const swipeClips = useMemo(() => {
    if (!swipe) return [];
    const byId = new Map(clips.map((c) => [c.id, c]));
    return swipe.ids.map((id) => byId.get(id)).filter(Boolean);
  }, [swipe, clips]);

  // — render —
  if (!loaded) {
    return (
      <div style={{
        background: P.bg, minHeight: "100dvh", display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center", gap: 16, color: P.muted, fontFamily: SANS,
      }}>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        <FlipCards size={72} />
        <span style={{ fontSize: 14 }}>Cranking up…</span>
      </div>
    );
  }

  if (syncConfigured && !session && !authSkipped) {
    return (
      <>
        <style>{`*{box-sizing:border-box}input{outline:none}input::placeholder{color:${P.mutedDeep}}@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        <AuthScreen onSkip={() => { localStorage.setItem("mu_skip_login", "1"); setAuthSkipped(true); }} />
      </>
    );
  }

  const chip = (label, active, color, onClick) => (
    <button key={label} onClick={onClick} style={{
      background: active ? (color || P.brass) : "transparent",
      border: `1px solid ${active ? (color || P.brass) : P.border}`,
      color: active ? P.bg : (color || P.muted),
      borderRadius: 999, padding: "7px 14px", fontSize: 13, fontWeight: 700,
      cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit", flexShrink: 0,
    }}>{label}</button>
  );

  return (
    <div style={{ background: P.bg, minHeight: "100dvh", color: P.cream, fontFamily: SANS }}>
      <style>{`
        *{box-sizing:border-box}
        input{outline:none}
        input::placeholder{color:${P.mutedDeep}}
        @keyframes spin{to{transform:rotate(360deg)}}
        ::-webkit-scrollbar{display:none}
        body{margin:0;background:${P.bg}}
      `}</style>

      {/* Header */}
      <header style={{
        padding: `calc(${SAFE_TOP} + 18px) 18px 0`, display: "flex", alignItems: "center", gap: 10,
        maxWidth: 720, margin: "0 auto",
      }}>
        <h1 style={{ margin: 0, fontSize: 25, fontFamily: SERIF, fontWeight: 900, color: P.cream, letterSpacing: "-0.4px", flex: 1 }}>
          Mut<span style={{ color: P.brass }}>o</span>scope
        </h1>
        {syncConfigured && session && (
          <button onClick={() => setShowFriends(true)} aria-label="Friends" style={{
            background: P.surface, border: `1px solid ${P.border}`, borderRadius: 12,
            width: 38, height: 38, cursor: "pointer", display: "flex", alignItems: "center",
            justifyContent: "center", position: "relative",
          }}>
            <Ico d={ICONS.people} color={P.muted} size={19} />
            {(shares.length + (social && social.status === "ok" ? social.incoming.length : 0)) > 0 && (
              <span style={{
                position: "absolute", top: -5, right: -5, minWidth: 17, height: 17, borderRadius: 9,
                background: P.brass, color: P.onAccent, fontSize: 10.5, fontWeight: 800,
                display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px",
              }}>{shares.length + (social && social.status === "ok" ? social.incoming.length : 0)}</span>
            )}
          </button>
        )}
        {syncConfigured && (
          <button onClick={() => (session ? setShowAccount(true) : (localStorage.removeItem("mu_skip_login"), setAuthSkipped(false)))}
            aria-label="Account" style={{
              background: P.surface, border: `1px solid ${P.border}`, borderRadius: 12,
              width: 38, height: 38, cursor: "pointer", display: "flex", alignItems: "center",
              justifyContent: "center", position: "relative",
            }}>
            <Ico d={ICONS.user} color={session ? P.brass : P.muted} size={18} />
            {session && <span style={{ position: "absolute", top: 6, right: 6, width: 6, height: 6, borderRadius: 3, background: P.brass }} />}
          </button>
        )}
        <button onClick={() => {
          const next = !(searchOpen || q);
          setSearchOpen(next);
          if (!next) setQuery("");
          else requestAnimationFrame(() => searchRef.current && searchRef.current.focus());
        }} aria-label="Search" style={{
          background: (searchOpen || q) ? P.brassSoft : P.surface,
          border: `1px solid ${(searchOpen || q) ? P.brass : P.border}`, borderRadius: 12,
          width: 38, height: 38, cursor: "pointer", display: "flex", alignItems: "center",
          justifyContent: "center",
        }}>
          <Ico d={ICONS.search} color={(searchOpen || q) ? P.brass : P.muted} size={18} />
        </button>
        <button onClick={() => setShowAdd(true)} aria-label="Save a clip" style={{
          background: P.brass, border: "none", borderRadius: 12, width: 38, height: 38,
          cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <Ico d={ICONS.plus} color={P.onAccent} size={19} width={2.4} />
        </button>
      </header>

      {/* Shared with you — clips friends dropped off, waiting for a verdict */}
      {shares.length > 0 && (
        <div style={{ padding: "14px 18px 0", maxWidth: 720, margin: "0 auto" }}>
          <p style={{ margin: "0 0 8px", fontFamily: SERIF, fontSize: 14.5, color: P.brass }}>
            Shared with you · {shares.length}
          </p>
          <div style={{ display: "flex", gap: 10, overflowX: "auto", paddingBottom: 4 }}>
            {shares.map((sh) => (
              <ShareCard key={sh.id} share={sh}
                onSave={() => saveShare(sh)} onDismiss={() => dismissShare(sh)} />
            ))}
          </div>
        </div>
      )}

      {/* Shelf switch — Shorts and longer Videos are separate shelves */}
      <div style={{ display: "flex", gap: 8, padding: "14px 18px 0", maxWidth: 720, margin: "0 auto" }}>
        {[["short", "Shorts"], ["video", "Videos"]].map(([k, label]) => {
          const active = shelf === k;
          return (
            <button key={k} onClick={() => setShelf(k)} style={{
              flex: 1, padding: "10px 0", borderRadius: 12, cursor: "pointer",
              background: active ? P.brassSoft : "transparent",
              border: `1px solid ${active ? P.brass : P.border}`,
              color: active ? P.brass : P.muted, fontWeight: 700, fontSize: 14.5,
              fontFamily: SERIF, letterSpacing: "0.5px",
            }}>{label}{(anyFilter || shelfBadges[k]) ? ` · ${shelfBadges[k]}` : ""}</button>
          );
        })}
      </div>

      {/* Search — free text over titles, the description/caption a step is cut
          from, the transcript, creator, and category. Opens from the header. */}
      {(searchOpen || q) && (
        <div style={{ padding: "12px 18px 0", maxWidth: 720, margin: "0 auto" }}>
          <div style={{
            display: "flex", alignItems: "center", gap: 9, background: P.surface,
            border: `1px solid ${q ? P.brass : P.border}`, borderRadius: 12, padding: "0 12px",
          }}>
            <Ico d={ICONS.search} color={q ? P.brass : P.mutedDeep} size={17} />
            <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); setSearchOpen(false); } }}
              placeholder="Search titles, steps, transcripts…" autoCapitalize="none"
              autoCorrect="off" spellCheck={false} style={{
                flex: 1, background: "transparent", border: "none", color: P.cream,
                fontSize: 15, fontFamily: "inherit", padding: "11px 0",
              }} />
            {q && (
              <button onClick={() => { setQuery(""); searchRef.current && searchRef.current.focus(); }}
                aria-label="Clear search" style={{
                  background: "none", border: "none", cursor: "pointer", padding: 3, display: "flex",
                }}>
                <Ico d={ICONS.x} color={P.muted} size={15} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter bar — always visible, the "easier to look for" half */}
      <div style={{
        display: "flex", gap: 7, overflowX: "auto", padding: "10px 18px 4px",
        maxWidth: 720, margin: "0 auto",
      }}>
        {chip("All", filter === "All", null, () => setFilter("All"))}
        {allCategoryNames(cats).map((name) =>
          chip(name, filter === name, categoryColor(cats, name), () => setFilter(filter === name ? "All" : name))
        )}
        <span style={{ width: 1, background: P.border, margin: "4px 3px", flexShrink: 0 }} />
        {chip("Unwatched", unwatchedOnly, null, () => setUnwatchedOnly(!unwatchedOnly))}
        {filtered.length > 1 && (
          <button onClick={() => setArranging(true)} aria-label="Arrange this shelf" style={{
            background: "transparent", border: `1px solid ${P.border}`, borderRadius: 999,
            padding: "7px 11px", cursor: "pointer", flexShrink: 0, display: "flex", alignItems: "center",
          }}>
            <Ico d={ICONS.grip} color={P.muted} size={13} />
          </button>
        )}
        <button onClick={() => setManagingCats(true)} aria-label="Edit categories" style={{
          background: "transparent", border: `1px solid ${P.border}`, borderRadius: 999,
          padding: "7px 11px", cursor: "pointer", flexShrink: 0, display: "flex", alignItems: "center",
        }}>
          <Ico d={ICONS.pencil} color={P.muted} size={13} />
        </button>
      </div>

      {/* Shelf */}
      <main style={{ padding: `12px 18px calc(${SAFE_BOTTOM} + 90px)`, maxWidth: 720, margin: "0 auto" }}>
        {filtered.length === 0 ? (
          <div style={{ textAlign: "center", padding: "64px 20px", color: P.muted }}>
            <FlipCards />
            <p style={{ fontFamily: SERIF, fontSize: 18, color: P.cream, margin: "18px 0 6px" }}>
              {clips.length === 0 ? "The reel is empty" : q ? "No matches" : "Nothing here"}
            </p>
            <p style={{ fontSize: 13.5, lineHeight: 1.6, maxWidth: 280, margin: "0 auto" }}>
              {clips.length === 0
                ? "Save a Short or a TikTok worth keeping and it lands on this shelf — your feed, your categories, nobody's algorithm."
                : q
                  ? (shelfBadges[shelf === "video" ? "short" : "video"] > 0
                    ? `Nothing on the ${shelf === "video" ? "Videos" : "Shorts"} shelf — but ${shelfBadges[shelf === "video" ? "short" : "video"]} on ${shelf === "video" ? "Shorts" : "Videos"}. Tap over to see ${shelfBadges[shelf === "video" ? "short" : "video"] === 1 ? "it" : "them"}.`
                    : `Nothing matches “${q}” — searched titles, steps, transcripts, creators, and categories.`)
                : unwatchedOnly ? "Everything in this view has been watched."
                : shelfCounts[shelf] === 0
                  ? (shelf === "video"
                    ? "No longer videos yet — save a regular YouTube link and it shelves here, apart from your shorts."
                    : "No shorts yet — YouTube Shorts and TikToks live on this shelf.")
                  : "No clips in this category yet."}
            </p>
            {clips.length === 0 && (
              <button onClick={() => setShowAdd(true)} style={{
                marginTop: 18, background: P.brass, color: P.onAccent, border: "none", borderRadius: 12,
                padding: "12px 22px", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "inherit",
              }}>Save your first clip</button>
            )}
          </div>
        ) : (
          <div style={{
            display: "grid", gap: 12,
            gridTemplateColumns: shelf === "video"
              ? "repeat(auto-fill, minmax(220px, 1fr))"
              : "repeat(auto-fill, minmax(150px, 1fr))",
          }}>
            {shelfClips.map((clip) => (
              <ClipCard key={clip.id} clip={clip} cats={cats} wide={shelf === "video"}
                pinned={isPinned(clip)}
                onOpen={() => openSwipe(clip.id)}
                onDelete={() => removeClip(clip.id)}
                onRecat={() => setPickerFor(clip.id)}
                onNotes={() => setNotesFor(clip.id)}
                onTogglePin={() => togglePinClip(clip.id)}
                onShare={session ? () => setShareFor(clip.id) : null} />
            ))}
          </div>
        )}
      </main>

      {/* Crank it — enter the feed on whatever's filtered */}
      {shelfClips.length > 0 && (
        <button onClick={() => openSwipe(shelfClips[0].id)} style={{
          position: "fixed", bottom: `calc(${SAFE_BOTTOM} + 22px)`, left: "50%", transform: "translateX(-50%)",
          background: P.brass, color: P.onAccent, border: `2px solid ${P.cream}`, borderRadius: 999,
          padding: "12px 24px", fontWeight: 800, fontSize: 14.5, cursor: "pointer",
          display: "flex", alignItems: "center", gap: 8, fontFamily: "inherit",
          boxShadow: "0 6px 0 rgba(43,37,32,0.22), 0 12px 22px rgba(43,37,32,0.18)", zIndex: 100,
        }}>
          <Ico d={ICONS.play} color={P.onAccent} size={16} /> Watch{filter !== "All" ? ` · ${filter}` : ""}{unwatchedOnly ? " · unwatched" : ""}{q ? " · search" : ""}
        </button>
      )}

      {/* Undo toast */}
      {undo && (
        <div style={{
          position: "fixed", bottom: `calc(${SAFE_BOTTOM} + 80px)`, left: "50%", transform: "translateX(-50%)",
          background: P.surfaceHi, border: `1px solid ${P.border}`, borderRadius: 12,
          padding: "10px 14px", display: "flex", alignItems: "center", gap: 12, zIndex: 105,
          boxShadow: "0 6px 20px rgba(0,0,0,0.5)",
        }}>
          <span style={{ fontSize: 13, color: P.muted }}>Clip removed</span>
          <button onClick={undoDelete} style={{
            background: "none", border: "none", color: P.brass, fontWeight: 700,
            fontSize: 13, cursor: "pointer", fontFamily: "inherit",
          }}>Undo</button>
        </div>
      )}

      {/* Shortcut drain toast — what just arrived (or didn't, and why) */}
      {inboxNote && (
        <div style={{
          position: "fixed", bottom: `calc(${SAFE_BOTTOM} + ${undo ? 130 : 80}px)`, left: "50%",
          transform: "translateX(-50%)", width: "max-content", maxWidth: "calc(100vw - 36px)",
          background: P.surfaceHi, border: `1px solid ${P.brass}55`, borderRadius: 12,
          padding: "10px 14px", display: "flex", alignItems: "center", gap: 12, zIndex: 106,
          boxShadow: "0 6px 20px rgba(0,0,0,0.5)",
        }}>
          <span style={{ fontSize: 13, color: P.cream }}>🎞️ {inboxNote}</span>
          <button onClick={() => setInboxNote(null)} aria-label="Dismiss" style={{
            background: "none", border: "none", cursor: "pointer", padding: 2, display: "flex",
          }}>
            <Ico d={ICONS.x} color={P.muted} size={14} />
          </button>
        </div>
      )}

      {/* Sheets & overlays */}
      {showAdd && (
        <SaveSheet cats={cats} defaultCat={lastCat} prefill={prefill}
          onSave={addClip} onClose={() => { setShowAdd(false); setPrefill(""); }} />
      )}
      {pickerFor && (
        <CategoryPickerSheet cats={cats}
          current={effectiveCategory(cats, clips.find((c) => c.id === pickerFor) || {})}
          onPick={(name) => recatClip(pickerFor, name)}
          onManage={() => { setPickerFor(null); setManagingCats(true); }}
          onClose={() => setPickerFor(null)} />
      )}
      {managingCats && <CategoryManager cats={cats} counts={catCounts} onChange={changeCats} onClose={() => setManagingCats(false)} />}
      {arranging && shelfClips.length > 1 && (
        <ArrangeSheet clips={shelfClips} cats={cats}
          shelfLabel={shelf === "video" ? "Videos" : "Shorts"}
          onReorder={reorderShelf} onTogglePin={togglePinClip}
          onClose={() => setArranging(false)} />
      )}
      {swipe && swipeClips.length > 0 && (
        <SwipePager clips={swipeClips} cats={cats}
          startIndex={Math.min(swipe.startIndex, swipeClips.length - 1)}
          onWatched={markWatched} onDelete={removeClip} onRecat={recatClip}
          onManage={() => setManagingCats(true)}
          onNotes={(id) => setNotesFor(id)}
          onShare={session ? (id) => setShareFor(id) : null}
          onClose={() => setSwipe(null)} />
      )}
      {notesFor && (() => {
        const c = clips.find((x) => x.id === notesFor);
        return c ? (
          <NotesSheet clip={c} session={session} onCache={patchClip}
            onSetKind={(id, k) => setClips((cl) => cl.map((x) => (x.id === id ? { ...x, kind: k } : x)))}
            onClose={() => setNotesFor(null)} />
        ) : null;
      })()}
      {showAccount && session && (
        <AccountSheet email={session.user.email} syncState={syncState}
          onSyncNow={runFullSync}
          onSignOut={async () => { await supabase.auth.signOut(); setShowAccount(false); }}
          onClose={() => setShowAccount(false)} />
      )}
      {showFriends && session && (
        <FriendsSheet social={social}
          onClaim={claimHandle} onRequest={requestFriend} onRespond={respondToFriend}
          onClose={() => setShowFriends(false)} />
      )}
      {shareFor && session && (() => {
        const c = clips.find((x) => x.id === shareFor);
        return c ? (
          <ShareSheet clip={c} social={social}
            onSend={(fid, msg) => shareClip(supabase, fid, c, msg)}
            onOpenFriends={() => { setShareFor(null); setShowFriends(true); }}
            onClose={() => setShareFor(null)} />
        ) : null;
      })()}
    </div>
  );
}
