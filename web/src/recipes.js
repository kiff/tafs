// The ready-made jobs tafs cloud lists while the account has no taf (`GET /v1/recipes`), read as the Mac's `Recipes`
// (tafs-macos docs/overview.md, "With no taf"), itself the iPad's `TafsCloud.Recipes`. Every word is tafs cloud's.

const trimmed = (v) => (typeof v === "string" ? v.trim() : "");
const words = (v) => (typeof v === "string" ? v : "");
const hex = (v) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

/** A logo only from tafs cloud's own path (`/v1/logos/` and 32 hex digits), as the Mac's `Apps.logoPath`. */
export const logoPath = (p) => (typeof p === "string" && /^\/v1\/logos\/[0-9a-f]{32}$/.test(p) ? p : undefined);

/**
 * The answer as drawn, or undefined when it doesn't read. As strict as the iPad: a category or job that doesn't read, a
 * job's `category`, `line` or `say` that isn't words, or a `shown` that isn't a flag fails the read. An app that doesn't
 * read is left out; a label that isn't words is "". Only `proved` and `sample` are trimmed, so `say` goes in Coach's box
 * as sent.
 */
export function readRecipes(answer) {
  if (!answer || typeof answer !== "object") return undefined;
  const optional = (o, k, ok) => o[k] === undefined || o[k] === null || ok(o[k]);
  if (!optional(answer, "categories", Array.isArray) || !optional(answer, "recipes", Array.isArray) || !optional(answer, "shown", (v) => typeof v === "boolean")) return undefined;
  const categories = [];
  for (const c of answer.categories ?? []) {
    if (!c || typeof c.id !== "string" || typeof c.title !== "string") return undefined;
    categories.push({ id: c.id, title: c.title, color: hex(c.color?.light) && hex(c.color?.dark) ? c.color.dark : undefined });
  }
  const recipes = [];
  for (const r of answer.recipes ?? []) {
    if (!r || typeof r.id !== "string" || typeof r.title !== "string") return undefined;
    if (!["category", "line", "say"].every((k) => optional(r, k, (v) => typeof v === "string"))) return undefined;
    const list = (v) => (Array.isArray(v) && v.every((x) => typeof x === "string") ? v : []);
    const headline = words(r.headline);
    recipes.push({
      id: r.id, title: r.title, category: r.category ?? "", line: r.line ?? "", say: r.say ?? "", headline, today: words(r.today),
      lead: headline.trim() ? headline : r.title,
      card: { allows: list(r.card?.allows), holds: list(r.card?.holds), never: list(r.card?.never) },
      apps: Array.isArray(r.apps) ? r.apps.filter((a) => a && typeof a.name === "string").map((a) => ({ name: a.name, logo: logoPath(a.logo) })) : [],
      proved: trimmed(r.proved), sample: trimmed(r.sample),
    });
  }
  const h = answer.home && typeof answer.home === "object" ? answer.home : undefined;
  const own = h?.own_words && typeof h.own_words === "object" ? { title: trimmed(h.own_words.title), line: trimmed(h.own_words.line) } : undefined;
  const ft = h?.first_taf && typeof h.first_taf === "object" ? { title: trimmed(h.first_taf.title), line: trimmed(h.first_taf.line), say: trimmed(h.first_taf.say) } : undefined;
  const home = h ? { shown: h.shown === true, words: words(h.words), ownWords: own?.title ? own : undefined, firstTaf: ft && ft.title && ft.line && ft.say ? ft : undefined } : undefined;
  const l = answer.labels && typeof answer.labels === "object" ? answer.labels : undefined;
  const labels = l ? { allows: words(l.allows), holds: words(l.holds), never: words(l.never), hand: words(l.hand) } : undefined;
  return { categories, recipes, shown: answer.shown ?? true, home, labels };
}

/** The categories with their jobs, in tafs cloud's order; a category with none is left out. */
export const byCategory = (r) => r.categories.map((category) => ({ category, recipes: r.recipes.filter((x) => x.category === category.id) })).filter((g) => g.recipes.length);

/** The groups under the category picked; picked one that's gone, or none, every group. */
export function groups(r, picked) {
  const all = byCategory(r);
  return picked && all.some((g) => g.category.id === picked) ? all.filter((g) => g.category.id === picked) : all;
}

/** Home lists the jobs: tafs cloud shows them, with the sheet's words, and a category with a job. */
export const listsRecipes = (r) => Boolean(r?.home?.shown && r.labels && byCategory(r).length);

/** tafs cloud's line for Home with no taf; undefined when it sent none. */
export const homeWords = (r) => r?.home?.words?.trim() || undefined;

/** A first taf to try, only while Home lists the jobs. */
export const firstTafCard = (r) => (listsRecipes(r) ? r.home.firstTaf : undefined);

/** A job's Card in zones, each under the sheet's word for it; an empty zone is left out. */
export const zones = (r, recipe) => ["allows", "holds", "never"].map((id) => ({ id, title: r.labels?.[id] ?? "", lines: recipe.card[id] })).filter((z) => z.lines.length);

/** The sheet's button: tafs cloud's `labels.hand`; undefined, no button. */
export const handWords = (r) => r?.labels?.hand?.trim() || undefined;

/** Who may use Coach, as the Mac's `Access.mayUseCoach`: KIFF's `use` for the Setup agent, else `members.manage`. */
export function mayUseCoach(access, capabilities) {
  const setup = access?.setup;
  if (setup) return setup.use;
  return Array.isArray(capabilities) && capabilities.includes("members.manage");
}

const said = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/**
 * The gallery (`GET /v1/recipes/gallery`, as `readGallery` kept it) as recipes, so it draws as the Overview's list does, as
 * the iPad's `Gallery.asRecipes`: read item by item, as the iPad's lenient read (a category or job that doesn't read is
 * left out, the rest stay), with its sheet's words, else `fallback`'s from `/v1/recipes`.
 */
export function galleryRecipes(gallery, fallback) {
  if (!gallery) return undefined;
  const categories = (gallery.categories ?? []).map((c) => readRecipes({ categories: [c] })?.categories[0]).filter(Boolean);
  const recipes = (gallery.recipes ?? []).map((r) => readRecipes({ recipes: [r] })?.recipes[0]).filter(Boolean);
  const labels = (gallery.labels && readRecipes({ labels: gallery.labels })?.labels) || fallback;
  return { categories, recipes, shown: true, home: undefined, labels };
}

/** The gallery's title: browsing, tafs cloud's "Explore jobs" where it sends it; else, and from + New, its title. */
export const galleryTitle = (gallery, browse) => (browse ? said(gallery?.words?.explore) : undefined) ?? said(gallery?.words?.title) ?? "";

/** A job's one button in the gallery: browsing, "Try it with Coach" (`words.try`); else the sheet's own (`labels.hand`). */
export const galleryHand = (gallery, browse, labels) => (browse ? said(gallery?.words?.try) : undefined) ?? said(labels?.hand);

/** The label over a job's sample; undefined when tafs cloud sends none. */
export const gallerySample = (gallery) => said(gallery?.words?.sample);

/** "Say it in your own words" and its line, only from + New, for someone who may use Coach, where tafs cloud sends it. */
export function galleryOwnWords(gallery, create, mayCoach) {
  const title = said(gallery?.words?.own_words);
  return create && mayCoach && title ? { title, line: said(gallery.words.own_words_line) ?? "" } : undefined;
}
