// The category model Read Later settled on, kept pure so checks can run it:
// one bucket per clip, an editable {name,color} set, "Other" as the fixed
// fallback — rename cascades to clips, delete sends clips to Other.

export const OTHER = "Other";

// Retro technicolor on teal — marquee gold, seafoam, cherry, sky, tangerine.
export const DEFAULT_CATEGORIES = [
  { name: "Funny", color: "#E9B949" }, // marquee gold
  { name: "Recipes", color: "#7CC6A2" }, // seafoam
  { name: "Workout", color: "#E15B4E" }, // cherry
  { name: "With friends", color: "#6FABD2" }, // sky
  { name: "Save forever", color: "#E98A4E" }, // tangerine
];

export const OTHER_COLOR = "#A8A08C";

// Build-2 shelves carry the old brass-era colors in their synced category
// set — remap those exact hexes to their retro counterparts on load, the
// Read Later palette-migration trick. Custom colors that aren't in the map
// pass through untouched.
export const RETRO_COLOR_MAP = {
  "#C9A24B": "#E9B949", // brass → marquee gold
  "#7D9B76": "#7CC6A2", // sage enamel → seafoam
  "#B4533A": "#E15B4E", // oxblood → cherry
  "#5E8B8A": "#4FA3A5", // teal enamel → retro teal
  "#C77E4F": "#E98A4E", // burnt copper → tangerine
  "#A3803C": "#E9B949", // old gold swatch → marquee gold
  "#8F9E5E": "#9BA84F", // moss swatch → avocado
  "#96694E": "#E98A4E", // leather swatch → tangerine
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
