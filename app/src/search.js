// Free-text search over a clip's own words. Pure + UI-free so the checks run
// it in plain node.
//
// What a clip carries that's worth searching: its title, its creator, the
// category it's filed under, the cached description/caption, and the cached
// transcript. "Steps" aren't a stored field — they're cut on demand from
// exactly these sources (a numbered list in the description/caption, else the
// transcript; see steps.js). So searching the raw text catches every word a
// step is made of, plus the title and everything around it — which is what
// "search over titles, steps, notes" actually wants.

import { effectiveCategory } from "./categories.js";

// One lowercased ribbon of everything a search should see on a clip. TikTok
// keeps its caption in `title` (there's no separate description), so `notes`
// only ever holds a YouTube description — including it unconditionally is
// harmless (a missing field just drops out).
export function searchHaystack(clip, cats = []) {
  if (!clip) return "";
  const tx = clip.transcript && !clip.transcript.none ? clip.transcript.text : null;
  return [
    clip.title,
    clip.creator,
    effectiveCategory(cats, clip),
    clip.notes,
    tx,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

// A query splits into whitespace-separated terms; every term must appear
// (substring, AND semantics) — so "garlic bread" narrows, it doesn't widen.
export function queryTerms(q) {
  return String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
}

// Empty query matches everything (search inactive). Otherwise every term has
// to land somewhere in the clip's haystack.
export function matchesQuery(clip, cats, q) {
  const terms = queryTerms(q);
  if (!terms.length) return true;
  const hay = searchHaystack(clip, cats);
  return terms.every((t) => hay.includes(t));
}
