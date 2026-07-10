// The category model Read Later settled on, kept pure so checks can run it:
// one bucket per clip, an editable {name,color} set, "Other" as the fixed
// fallback — rename cascades to clips, delete sends clips to Other.

export const OTHER = "Other";

// Enamel jewel tones on brass — the penny-arcade card colors.
export const DEFAULT_CATEGORIES = [
  { name: "Funny", color: "#C9A24B" }, // brass
  { name: "Recipes", color: "#7D9B76" }, // sage enamel
  { name: "Workout", color: "#B4533A" }, // oxblood
  { name: "With friends", color: "#5E8B8A" }, // teal enamel
  { name: "Save forever", color: "#C77E4F" }, // burnt copper
];

export const OTHER_COLOR = "#8A7B63";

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
export function moveCategory(cats, name, dir) {
  const i = cats.findIndex((c) => c.name === name);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= cats.length) return cats;
  const next = [...cats];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// A clip whose category no longer exists renders as Other.
export function effectiveCategory(cats, clip) {
  return cats.some((c) => c.name === clip.category) ? clip.category : OTHER;
}
