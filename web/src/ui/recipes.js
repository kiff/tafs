// The Overview with no taf (tafs-macos docs/overview.md, "With no taf"), ported from the iPad's `HomeRecipes`: tafs
// cloud's line, a first taf to try, "Say it in your own words", a chip per category, and each job led by the problem it
// ends, its line and its apps, on an edge in its category's colour; a job opens its sheet, whose one button hands it to
// Coach. With no job listed: the first Home for someone who may use Coach, else the empty line.

import { h } from "./dom.js";
import { groups, byCategory, homeWords, firstTafCard, listsRecipes, zones, handWords } from "../recipes.js";

// A category's colour, a `#RRGGBB` the reader checked: set through the element's style object, which `style-src 'self'`
// allows where a style attribute it would refuse.
const tinted = (el, prop, color) => {
  if (color) el.style[prop] = color;
  return el;
};

/** The no-taf part of the Overview. `picked`: the category chip chosen; `mayUseCoach`: Own words and the first taf. */
export function noTafView({ w, recipes, picked, mayUseCoach, onPick, onOpen, onOwnWords, onHowItWorks, onHandSay }) {
  if (listsRecipes(recipes)) {
    const parts = [];
    const first = mayUseCoach ? firstTafCard(recipes) : undefined;
    if (first) {
      parts.push(h("div", { class: "panel first-taf" }, h("h2", { class: "eyebrow" }, w("home.first_taf_try")),
        h("p", { class: "strong big" }, first.title), h("p", { class: "soft" }, first.line),
        h("button", { id: "first-taf", onclick: () => onHandSay?.(first.say) }, w("home.first_taf_coach"))));
    }
    const line = homeWords(recipes);
    if (line) parts.push(h("p", { class: "strong big" }, line));
    const own = recipes.home.ownWords;
    if (mayUseCoach && own) {
      parts.push(h("button", { class: "panel row-button", id: "own-words", onclick: onOwnWords },
        h("span", { class: "lines" }, h("span", { class: "strong" }, own.title), own.line ? h("span", { class: "soft" }, own.line) : null),
        h("span", { class: "soft", "aria-hidden": "true" }, "›")));
    }
    parts.push(...jobList({ recipes, picked, onPick, onOpen }));
    return h("div", { class: "no-taf" }, parts);
  }
  const cloud = homeWords(recipes);
  if (mayUseCoach) {
    // The first Home: tafs cloud's line, else "No tafs yet" and what Coach does; Ask Coach, and How tafs works.
    return h("div", { class: "no-taf" },
      h("div", { class: "panel" }, h("p", { class: "strong" }, cloud ?? w("home.no_tafs")), cloud ? null : h("p", { class: "soft" }, w("onboarding.home_lead"))),
      h("div", { class: "actions" }, h("button", { id: "first-home-coach", onclick: onOwnWords }, w("coach.ask")),
        onHowItWorks ? h("button", { class: "outline", id: "first-home-how", onclick: onHowItWorks }, w("onboarding.how_it_works")) : null));
  }
  // Anyone else: tafs cloud's empty line, whoever reads it, else the app's own, which says where shared tafs show.
  return h("div", { class: "panel empty" }, h("p", { class: "strong" }, cloud ?? w("home.no_tafs")), cloud ? null : h("p", { class: "soft" }, w("home.empty.shared")));
}

/** A chip per category (with more than one), then each job by category, led by the problem it ends, as the iPad's `HomeRecipes`. */
function jobList({ recipes, picked, onPick, onOpen }) {
  const parts = [];
  const all = byCategory(recipes);
  if (all.length > 1) {
    parts.push(h("div", { class: "chips", role: "group" }, all.map(({ category }) => {
      const on = picked === category.id;
      const chip = h("button", { class: "chip category", "data-category": category.id, "aria-pressed": on ? "true" : "false", onclick: () => onPick?.(on ? undefined : category.id) }, category.title);
      if (category.color) {
        chip.style.borderColor = category.color;
        if (on) { chip.style.backgroundColor = category.color; chip.style.color = "var(--ground)"; } else chip.style.color = category.color;
      }
      return chip;
    })));
  }
  for (const g of groups(recipes, picked)) {
    parts.push(h("h2", { class: "eyebrow" }, g.category.title));
    parts.push(h("ul", { class: "recipes" }, g.recipes.map((r) => h("li", {},
      tinted(h("button", { class: "panel recipe", "data-recipe": r.id, onclick: () => onOpen?.(r) },
        h("span", { class: "strong" }, r.lead),
        r.line ? h("span", { class: "soft" }, r.line) : null,
        r.apps.length ? h("span", { class: "apps" }, r.apps.map((a) => h("span", { class: "app" }, a.name))) : null), "borderInlineStartColor", g.category.color)))));
  }
  return parts;
}

/**
 * A job's sheet, as the iPad's `RecipeSheet`: what it ends and what that costs today, its Card in zones, where its proof
 * run passed, its sample, and one button that hands it to Coach (only for someone who may use Coach, with tafs cloud's
 * words for it). Escape or Close closes it.
 */
export function recipeSheet({ w, recipe, recipes, canHand, buttonWords, sampleLabel, onClose, onHand }) {
  const hand = canHand ? buttonWords ?? handWords(recipes) : undefined;
  return h("div", { class: "consent-screen recipe-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "recipe-title", "data-sheet": recipe.id,
    onkeydown: (e) => { if (e.key === "Escape") onClose(); } },
    h("div", { class: "sheet-top" }, h("button", { class: "quiet", id: "recipe-close", onclick: onClose }, w("common.close"))),
    h("h2", { id: "recipe-title" }, recipe.lead),
    recipe.line ? h("p", { class: "ink" }, recipe.line) : null,
    recipe.today ? h("p", {}, recipe.today) : null,
    zones(recipes, recipe).map((z) => h("div", { class: "panel zone", "data-zone": z.id }, z.title ? h("h3", { class: "eyebrow" }, z.title) : null, z.lines.map((l) => h("p", { class: "ink" }, l)))),
    recipe.proved ? h("p", { class: "ink strong proved" }, h("span", { "aria-hidden": "true" }, "✓ "), recipe.proved) : null,
    recipe.sample ? h("div", { class: "panel sample" }, sampleLabel ? h("h3", { class: "eyebrow" }, sampleLabel) : null, h("p", { class: "ink" }, recipe.sample)) : null,
    hand ? h("button", { class: "brand", id: "recipe-hand", onclick: onHand }, hand) : null);
}

/**
 * The gallery, as the iPad's `RecipeGallerySheet`: from + New (`create`), "Say it in your own words" first, then every job
 * under tafs cloud's "All jobs"; browsing (Explore jobs, See all jobs), the same jobs with nothing created until a job's
 * sheet hands it to Coach. Every word is tafs cloud's; Close or Escape closes it.
 */
export function galleryView({ w, title, all, ownWords, recipes, picked, onPick, onOpen, onOwnWords, onClose }) {
  return h("div", { class: "consent-screen gallery-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "gallery-title",
    onkeydown: (e) => { if (e.key === "Escape" && !document.querySelector(".recipe-sheet")) onClose(); } },
    h("header", { class: "top" }, h("h2", { id: "gallery-title" }, title),
      h("button", { class: "quiet", id: "gallery-close", type: "button", onclick: onClose }, w("common.close"))),
    ownWords ? h("button", { class: "panel row-button", id: "gallery-own-words", onclick: onOwnWords },
      h("span", { class: "lines" }, h("span", { class: "strong" }, ownWords.title), ownWords.line ? h("span", { class: "soft" }, ownWords.line) : null),
      h("span", { class: "soft", "aria-hidden": "true" }, "›")) : null,
    all ? h("h2", { class: "eyebrow" }, all) : null,
    h("div", { class: "gallery-jobs" }, jobList({ recipes, picked, onPick, onOpen })));
}
