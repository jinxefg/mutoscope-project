// Steps & transcripts — the pure half of "turn a how-to clip into a checklist".
//
// Two sources, tried in order:
//   1. Structured text the creator wrote: a numbered/bulleted list inside the
//      YouTube description or the TikTok caption. Best quality — their words,
//      their order.
//   2. The video's own transcript (YouTube captions via the mu_transcript
//      RPC, auto-generated included). Auto captions have no punctuation, so
//      steps are cut at spoken sequence markers ("first", "then", "after
//      that"…) — rougher, and labeled as such in the UI.
//
// No model calls anywhere: extraction is deterministic, so the same clip
// always yields the same checklist (which is also what lets checked-off
// steps persist by index). UI-free — the checks run all of it in plain node.

// ── timedtext → transcript ───────────────────────────────────────────────────
// YouTube's caption format (timedtext format=3): <p t="ms" d="ms">text</p>,
// where ASR tracks nest word-level <s> children inside each <p>. Both shapes
// verified against live fetches 2026-07-12.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

// parseTimedtext(xml) → [{ t, text }] — one entry per caption line, t in ms.
// Empty lines and stage cues like [Music]/[Applause] are dropped: they're
// noise for both reading and step-cutting.
export function parseTimedtext(xml) {
  const out = [];
  if (!xml) return out;
  const re = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
  let m;
  while ((m = re.exec(String(xml)))) {
    const tAttr = m[1].match(/\bt="(\d+)"/);
    const text = decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (!text || /^\[[^\]]+\]$/.test(text)) continue;
    out.push({ t: tAttr ? Number(tAttr[1]) : 0, text });
  }
  return out;
}

// The whole transcript as readable text. Caption lines are display rows, not
// sentences — join with spaces so marker-cutting sees continuous speech.
// Capped so a cached transcript stays a reasonable sync payload.
export const TRANSCRIPT_CAP = 30000;

export function transcriptText(segments) {
  const joined = segments.map((s) => s.text).join(" ").replace(/\s+/g, " ").trim();
  if (joined.length <= TRANSCRIPT_CAP) return joined;
  const cut = joined.slice(0, TRANSCRIPT_CAP);
  return cut.slice(0, cut.lastIndexOf(" ")) + " …";
}

// ── structured text → steps ──────────────────────────────────────────────────
// Creators who write steps write them as lines: "1. flour", "Step 2 — fold",
// "- bake at 450". Take the numbered list when there is one (that IS the
// instructions block); fall back to bullets. Two matching lines minimum —
// one "1." is just a sentence that starts with a number.

const NUMBERED = /^\s*(?:step\s*)?(\d{1,2})\s*(?:[.):–—-]|️?⃣)\s*(.+)$/i;
const BULLET = /^\s*[-•*▪▸►➤✅✔️☑️]\s*(.+)$/u;
// Emoji keycap digits ("1️⃣ mix") — the ⃣ combining keycap.
const KEYCAP = /^\s*(\d)️?⃣\s*(.+)$/u;

function cleanStep(s) {
  const t = s.replace(/\s+/g, " ").trim();
  // A line that's only a link or only hashtags isn't a step.
  if (/^https?:\/\/\S+$/i.test(t)) return null;
  if (/^(#\w+[\s,]*)+$/.test(t)) return null;
  return t.length >= 2 ? t : null;
}

export function stepsFromStructured(text) {
  if (!text) return null;
  const lines = String(text).split(/\r?\n/);
  const numbered = [];
  const bullets = [];
  for (const line of lines) {
    const k = line.match(KEYCAP);
    const n = k || line.match(NUMBERED);
    if (n) {
      const step = cleanStep(n[2]);
      if (step) numbered.push({ n: Number(n[1]), step });
      continue;
    }
    const b = line.match(BULLET);
    if (b) {
      const step = cleanStep(b[1]);
      if (step) bullets.push(step);
    }
  }
  if (numbered.length >= 2) {
    // Keep the creator's order but trust position over their numerals —
    // descriptions restart numbering ("1. 2. 3." then "1. 2." for a second
    // list); a monotonic re-number reads cleaner than a duplicated "1".
    return numbered.map((x) => x.step);
  }
  if (bullets.length >= 2) return bullets;
  return null;
}

// ── transcript → steps ───────────────────────────────────────────────────────
// Auto captions arrive as one long unpunctuated ribbon, so sentence-splitting
// is off the table. Instead, cut wherever the speaker signposts a new step.
// Deliberately conservative: three real cuts minimum, otherwise no checklist
// (the transcript itself is still shown). "now" is excluded — in speech it's
// filler far more often than sequence.

const MARKERS =
  /\b(first(?:\s+(?:up|of\s+all|things?\s+first))?|start\s+(?:by|with|off\s+by)|begin\s+by|second(?:ly)?|third(?:ly)?|fourth|fifth|sixth|seventh|eighth|ninth|tenth|(?:and\s+|so\s+)?then|next(?:\s+up)?|after\s+that|once\s+(?:that(?:'s|\s+is)\s+done|you(?:'ve|\s+have))|finally|lastly|last\s+(?:but\s+not\s+least|step)|to\s+finish(?:\s+(?:up|off))?|step\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2}))\b/gi;

const STEP_MIN_CHARS = 12; // a cut shorter than this is marker noise, merge it forward
const STEP_MAX_CHARS = 160; // spoken steps ramble — trim at a word for the checklist
const MIN_STEPS = 3;
export const MAX_STEPS = 18;

function trimStep(s) {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= STEP_MAX_CHARS) return t;
  const cut = t.slice(0, STEP_MAX_CHARS);
  return cut.slice(0, cut.lastIndexOf(" ")) + "…";
}

export function stepsFromTranscript(text) {
  if (!text) return null;
  const t = String(text).replace(/\s+/g, " ").trim();
  const cuts = [];
  let m;
  MARKERS.lastIndex = 0;
  while ((m = MARKERS.exec(t))) cuts.push(m.index);
  if (cuts.length < MIN_STEPS) return null;
  // The preamble before the first marker is intro chatter, not a step.
  const chunks = [];
  for (let i = 0; i < cuts.length; i++) {
    const chunk = t.slice(cuts[i], cuts[i + 1] ?? t.length).trim();
    if (chunk.length < STEP_MIN_CHARS && chunks.length) {
      // "and then" immediately followed by "next" — glue the stub forward.
      continue;
    }
    if (chunk.length >= STEP_MIN_CHARS) chunks.push(trimStep(chunk));
  }
  if (chunks.length < MIN_STEPS) return null;
  return chunks.slice(0, MAX_STEPS);
}

// ── the one entry point the sheet calls ──────────────────────────────────────
// extractSteps({ description, caption, transcript }) →
//   { steps: [..], source: "description" | "caption" | "transcript" } | null
// Creator-written lists beat transcript cuts, always.
export function extractSteps({ description = null, caption = null, transcript = null } = {}) {
  const fromDesc = stepsFromStructured(description);
  if (fromDesc) return { steps: fromDesc, source: "description" };
  const fromCaption = stepsFromStructured(caption);
  if (fromCaption) return { steps: fromCaption, source: "caption" };
  const fromTranscript = stepsFromTranscript(transcript);
  if (fromTranscript) return { steps: fromTranscript, source: "transcript" };
  return null;
}

// Checklist as copy/send text — numbered, one per line.
export function formatSteps(steps) {
  return steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
}
