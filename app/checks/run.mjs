// Mutoscope behavioral checks — pure modules first, then the real built
// bundle booted in jsdom (network stubbed). Run from app/: node checks/run.mjs
// (jsdom is symlinked into node_modules from the Read Later tree.)

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { JSDOM } from "jsdom";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const ok = (name, cond) => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
};

// ── 1. clips.js — parsing & embeds ───────────────────────────────────────────
console.log("clips.js");
const clips = await import(join(APP, "src/clips.js"));
{
  const p = clips.parseClipUrl;
  ok("yt shorts url", p("https://www.youtube.com/shorts/abc123XYZ_-")?.videoId === "abc123XYZ_-");
  ok("yt watch url", p("https://www.youtube.com/watch?v=dQw4w9WgXcQ")?.videoId === "dQw4w9WgXcQ");
  ok("youtu.be url", p("https://youtu.be/dQw4w9WgXcQ")?.platform === "youtube");
  ok("m.youtube url", p("https://m.youtube.com/shorts/dQw4w9WgXcQ")?.videoId === "dQw4w9WgXcQ");
  const tt = p("https://www.tiktok.com/@zachking/video/6768504823336815877");
  ok("tiktok video url", tt?.platform === "tiktok" && tt?.videoId === "6768504823336815877");
  ok("tiktok short link → null id", p("https://vm.tiktok.com/ZMabc123/")?.videoId === null);
  ok("tiktok /t/ link", p("https://www.tiktok.com/t/ZTabc123/")?.platform === "tiktok");
  ok("garbage rejected", p("https://example.com/watch?v=nope") === null && p("not a url") === null);
  ok("instagram rejected (parked)", p("https://www.instagram.com/reel/xyz/") === null);
  ok("find url in share text", clips.findClipUrl("check this https://youtu.be/dQw4w9WgXcQ !")?.videoId === "dQw4w9WgXcQ");
  const yem = clips.embedUrl({ platform: "youtube", videoId: "abc123XYZ" });
  ok("yt embed loops muted", yem.includes("/embed/abc123XYZ") && yem.includes("mute=1") && yem.includes("playlist=abc123XYZ"));
  const tem = clips.embedUrl({ platform: "tiktok", videoId: "42" });
  ok("tiktok official player", tem.includes("tiktok.com/player/v1/42"));
  ok("no embed without id", clips.embedUrl({ platform: "tiktok", videoId: null }) === null);
  ok("yt thumb keyless", clips.fallbackThumb({ platform: "youtube", videoId: "x1y2z3w4" })?.includes("i.ytimg.com/vi/x1y2z3w4"));
  ok("tiktok id from oembed html", clips.tiktokIdFromHtml('<blockquote data-video-id="777">…</blockquote>') === "777");
}
{
  // fetchClipMeta with a stubbed fetch: noembed answers for YouTube.
  const stub = async (url) => ({
    ok: true,
    json: async () => url.includes("noembed")
      ? { title: "A Short", author_name: "Creator", thumbnail_url: "https://t/x.jpg" }
      : { title: "tt", author_name: "who", html: '<a href="https://www.tiktok.com/@u/video/999">x</a>' },
  });
  const m = await clips.fetchClipMeta({ platform: "youtube", videoId: "abc", url: "https://youtu.be/abc" }, stub);
  ok("meta via noembed", m.title === "A Short" && m.creator === "Creator");
  const failStub = async () => { throw new Error("offline"); };
  const m2 = await clips.fetchClipMeta({ platform: "youtube", videoId: "abc", url: "u" }, failStub);
  ok("meta failure keeps yt thumb", m2.title === null && m2.thumb?.includes("i.ytimg.com"));
  const shortStub = async (url) => ({
    ok: true,
    json: async () => url.includes("noembed")
      ? { error: "no matching providers found" }
      : { title: "resolved", author_name: "a", html: '<x data-video-id="123456">', thumbnail_url: "t" },
  });
  const m3 = await clips.fetchClipMeta({ platform: "tiktok", videoId: null, url: "https://vm.tiktok.com/Z/" }, shortStub);
  ok("tiktok short link resolves via oembed", m3.videoId === "123456" && m3.title === "resolved");
}

// ── 2. categories.js — one bucket per clip ───────────────────────────────────
console.log("categories.js");
const cat = await import(join(APP, "src/categories.js"));
{
  const cats = cat.DEFAULT_CATEGORIES;
  const clipsArr = [{ id: "1", category: "Funny" }, { id: "2", category: "Recipes" }];
  const r = cat.renameCategory(cats, clipsArr, "Funny", "Comedy");
  ok("rename cascades to clips", r.cats.some((c) => c.name === "Comedy") && r.clips[0].category === "Comedy");
  const d = cat.deleteCategory(cats, clipsArr, "Recipes");
  ok("delete sends clips to Other", !d.cats.some((c) => c.name === "Recipes") && d.clips[1].category === cat.OTHER);
  ok("Other is fixed", cat.deleteCategory(cats, clipsArr, "Other").cats.length === cats.length);
  ok("dupes/Other rejected as new names", !cat.isValidNewName(cats, "funny") && !cat.isValidNewName(cats, "other"));
  ok("orphan category renders as Other", cat.effectiveCategory(cats, { category: "Ghost" }) === cat.OTHER);
}

// ── 3. The real bundle in jsdom ──────────────────────────────────────────────
console.log("bundle (jsdom)");
const distDir = join(APP, "dist", "assets");
const bundleFile = readdirSync(distDir).find((f) => f.endsWith(".js"));
const bundle = readFileSync(join(distDir, bundleFile), "utf8");
// (bare "supabase.co" appears inside the library itself — a real baked key
// would be a project subdomain or a JWT)
ok("no Supabase keys baked in", !/[a-z0-9]{15,}\.supabase\.co/.test(bundle) && !/eyJ[A-Za-z0-9_-]{20,}/.test(bundle));
ok("official players only", bundle.includes("tiktok.com/player/v1/") && bundle.includes("youtube.com/embed/"));

async function boot({ search = "", preload = null } = {}) {
  const dom = new JSDOM(`<!doctype html><html><body><div id="root"></div></body></html>`, {
    url: "https://jinxefg.github.io/mutoscope/" + search,
    runScripts: "outside-only", pretendToBeVisual: true,
  });
  const { window } = dom;
  window.__MUTO_DWELL_MS = 50;
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.IntersectionObserver = class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} };
  window.indexedDB = undefined; // force the localStorage fallback path
  window.fetch = async () => ({ ok: false, status: 599, json: async () => ({}) });
  window.navigator.clipboard || Object.defineProperty(window.navigator, "clipboard", { value: { readText: async () => "" } });
  if (preload) for (const [k, v] of Object.entries(preload)) window.localStorage.setItem(k, v);
  window.eval(bundle);
  await new Promise((r) => setTimeout(r, 120));
  return { dom, window, doc: window.document };
}

{
  const { doc } = await boot();
  ok("boots to the empty reel", doc.body.textContent.includes("The reel is empty"));
  ok("marquee renders", doc.body.textContent.includes("Mutoscope"));
  ok("no auth screen without keys", !doc.body.textContent.includes("login link"));
}

{
  // Seed two clips, one watched — shelf, filters, unwatched toggle.
  const seed = JSON.stringify([
    { id: "a", url: "https://www.youtube.com/shorts/aaaaaaaaa", platform: "youtube", videoId: "aaaaaaaaa", title: "First", creator: "c1", thumb: null, category: "Funny", savedAt: "2026-07-09T00:00:00Z", watchedAt: null },
    { id: "b", url: "https://www.tiktok.com/@u/video/123", platform: "tiktok", videoId: "123", title: "Second", creator: "c2", thumb: null, category: "Recipes", savedAt: "2026-07-08T00:00:00Z", watchedAt: "2026-07-09T01:00:00Z" },
  ]);
  const { doc, window } = await boot({ preload: { mu_clips: seed } });
  ok("seeded shelf shows both", doc.body.textContent.includes("First") && doc.body.textContent.includes("Second"));

  const chips = [...doc.querySelectorAll("button")];
  const unwatched = chips.find((b) => b.textContent.trim() === "Unwatched");
  ok("unwatched toggle exists", !!unwatched);
  unwatched.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("unwatched filter hides watched, deletes nothing", doc.body.textContent.includes("First") && !doc.body.textContent.includes("Second"));
  unwatched.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("toggle back — watched clip still on the shelf", doc.body.textContent.includes("Second"));

  const funny = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Funny");
  funny.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("category filter narrows", doc.body.textContent.includes("First") && !doc.body.textContent.includes("Second"));

  // Open swipe mode from the card; dwell 50ms marks watched.
  const card = [...doc.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || "").startsWith("Watch First"));
  ok("clip card is tappable", !!card);
  card.click();
  await new Promise((r) => setTimeout(r, 80));
  const iframe = doc.querySelector("iframe");
  ok("swipe mode plays the official embed", !!iframe && iframe.src.includes("youtube.com/embed/aaaaaaaaa"));
  await new Promise((r) => setTimeout(r, 120));
  const stored = JSON.parse(window.localStorage.getItem("mu_clips"));
  ok("dwell marks watched (soft badge, clip stays)", !!stored.find((c) => c.id === "a").watchedAt && stored.length === 2);

  // Delete from the pager → undo restores.
  const del = [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Delete clip");
  del.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("delete removes the clip", JSON.parse(window.localStorage.getItem("mu_clips")).length === 1);
  const undo = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Undo");
  ok("undo toast appears", !!undo);
  undo.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("undo restores the clip", JSON.parse(window.localStorage.getItem("mu_clips")).length === 2);
}

{
  // Share-target boot: ?url=… lands in the save sheet, prefilled.
  const { doc } = await boot({ search: "?url=https%3A%2F%2Fwww.youtube.com%2Fshorts%2FdQw4w9WgXcQ" });
  const input = doc.querySelector("input[inputmode='url']");
  ok("share target prefills the save sheet", !!input && input.value.includes("dQw4w9WgXcQ"));
  ok("share url cleaned from the address", !doc.defaultView.location.search);
}

{
  // Save flow with metadata stubbed at the network edge.
  const { doc, window } = await boot();
  window.fetch = async (url) => ({
    ok: true, status: 200,
    json: async () => ({ title: "Stubbed Short", author_name: "someone", thumbnail_url: "https://t/x.jpg" }),
  });
  [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Save a clip").click();
  await new Promise((r) => setTimeout(r, 60));
  const input = doc.querySelector("input[inputmode='url']");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, "https://www.youtube.com/shorts/dQw4w9WgXcQ");
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  const saveBtn = [...doc.querySelectorAll("button")].find((b) => b.textContent.includes("Save to the shelf"));
  ok("save enabled once parsed", !!saveBtn && !saveBtn.disabled);
  saveBtn.click();
  await new Promise((r) => setTimeout(r, 150));
  const stored = JSON.parse(window.localStorage.getItem("mu_clips") || "[]");
  ok("clip saved with fetched metadata", stored.length === 1 && stored[0].title === "Stubbed Short" && stored[0].videoId === "dQw4w9WgXcQ");
  ok("shelf shows the new clip", doc.body.textContent.includes("Stubbed Short"));
}

console.log(`\n${passed}/${passed + failed} checks passed`);
if (failed) process.exit(1);
