// The category model Read Later settled on, kept pure so checks can run it:
// one bucket per clip, an editable {name,color} set, "Other" as the fixed
// fallback — rename cascades to clips, delete sends clips to Other.

export const OTHER = "Other";

// Gallery palette (build 9) — dusty, desaturated category colors that sit
// quietly beside colorful thumbnails instead of competing with them. The
// build-8 technicolor set (seafoam/cherry/sky/tangerine/gold) read "tropical"
// and busy; these are the muted cousins — ochre, sage, brick, slate-blue, clay.
export const DEFAULT_CATEGORIES = [
  { name: "Funny", color: "#BE924F" }, // dusty ochre
  { name: "Recipes", color: "#7F9E86" }, // sage
  { name: "Workout", color: "#BC6459" }, // muted brick
  { name: "With friends", color: "#657F99" }, // slate-blue
  { name: "Save forever", color: "#A98768" }, // clay
];

export const OTHER_COLOR = "#97978F";

// Synced category sets carry whatever palette they were born under — remap the
// known older hexes (brass-era AND the build-8 technicolor defaults) to their
// Gallery counterparts on load, so an existing shelf opens calm, not tropical.
// The Read Later palette-migration trick. Custom colors not in the map pass
// through untouched — a color the owner deliberately chose is theirs to keep.
export const RETRO_COLOR_MAP = {
  // build-8 technicolor defaults → Gallery muted
  "#E9B949": "#BE924F", // marquee gold → dusty ochre
  "#7CC6A2": "#7F9E86", // seafoam → sage
  "#E15B4E": "#BC6459", // cherry → muted brick
  "#6FABD2": "#657F99", // sky → slate-blue
  "#E98A4E": "#A98768", // tangerine → clay
  "#4FA3A5": "#657F99", // retro teal → slate-blue (no tropical teal)
  "#9BA84F": "#8E9560", // avocado → muted olive
  // brass-era (build 2) → Gallery muted
  "#C9A24B": "#BE924F", // brass → dusty ochre
  "#7D9B76": "#7F9E86", // sage enamel → sage
  "#B4533A": "#BC6459", // oxblood → muted brick
  "#5E8B8A": "#657F99", // teal enamel → slate-blue
  "#C77E4F": "#A98768", // burnt copper → clay
  "#A3803C": "#BE924F", // old gold swatch → dusty ochre
  "#8F9E5E": "#8E9560", // moss swatch → muted olive
  "#96694E": "#A98768", // leather swatch → clay
};

export function migrateCategoryColors(cats) {
  let changed = false;
  const next = cats.map((c) => {
    const to = RETRO_COLOR_MAP[c.color];
    if (to && to !== c.color) { changed = true; return { ...c, color: to }; }
    return c;
  });
  return changed ? next : cats;
}

export function allCategoryNames(cats) {
  return [...cats.map((c) => c.name), OTHER];
}

export function categoryColor(cats, name) {
  const hit = cats.find((c) => c.name === name);
  return hit ? hit.color : OTHER_COLOR;
}

export function isValidNewName(cats, name) {
  const n = (name || "").trim();
  if (!n || n.length > 24) return false;
  if (n.toLowerCase() === OTHER.toLowerCase()) return false;
  return !cats.some((c) => c.name.toLowerCase() === n.toLowerCase());
}

export function addCategory(cats, name, color) {
  if (!isValidNewName(cats, name)) return cats;
  return [...cats, { name: name.trim(), color }];
}

// Rename cascades into every clip carrying the old name.
export function renameCategory(cats, clips, from, to) {
  const t = (to || "").trim();
  if (from === OTHER || !isValidNewName(cats, t)) return { cats, clips };
  return {
    cats: cats.map((c) => (c.name === from ? { ...c, name: t } : c)),
    clips: clips.map((cl) => (cl.category === from ? { ...cl, category: t } : cl)),
  };
}

// Delete sends its clips to a destination the owner picked (Other by
// default) — nothing is ever orphaned or lost.
export function deleteCategoryTo(cats, clips, name, dest) {
  if (name === OTHER) return { cats, clips };
  const target =
    dest !== name && (dest === OTHER || cats.some((c) => c.name === dest)) ? dest : OTHER;
  return {
    cats: cats.filter((c) => c.name !== name),
    clips: clips.map((cl) => (cl.category === name ? { ...cl, category: target } : cl)),
  };
}

export function deleteCategory(cats, clips, name) {
  return deleteCategoryTo(cats, clips, name, OTHER);
}

// Reorder — the set's order IS the chip row's order, so it's the owner's.
// Nudge one step with the arrows (keyboard/a11y path)…
export function moveCategory(cats, name, dir) {
  const i = cats.findIndex((c) => c.name === name);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= cats.length) return cats;
  const next = [...cats];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// …or grab a category and drop it anywhere (the drag-to-arrange path). Lifts
// the item at `from` and slots it in at `to`, shifting the rest. Out-of-range
// or no-op moves return the original array untouched so the sync diff stays
// quiet when nothing actually moved.
export function reorderCategory(cats, from, to) {
  if (
    from === to ||
    from < 0 || from >= cats.length ||
    to < 0 || to >= cats.length
  ) return cats;
  const next = [...cats];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

// A clip whose category no longer exists renders as Other.
export function effectiveCategory(cats, clip) {
  return cats.some((c) => c.name === clip.category) ? clip.category : OTHER;
}
