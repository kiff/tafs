// The iPad's illustrations (ios/Tafs/Design/Illustrations.swift), drawn as SVG on the same grids, shape for shape. Colours
// come from app.css's classes (the page's CSP keeps inline styles out), so light and dark follow the Theme. Decorative:
// hidden from assistive tech, as the iPad's `Board` is.

const SVG = "http://www.w3.org/2000/svg";
// Theme.brand, topLeading → bottomTrailing.
const BRAND = ["#B35C00", "#E8003A", "#2A64F5"];
// Each drawing's gradients get ids of their own, so two drawings on one page never paint with each other's.
let drawn = 0;

function el(tag, attrs) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function brand(id, x1, y1, x2, y2) {
  const g = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1, y1, x2, y2 });
  BRAND.forEach((c, i) => g.append(el("stop", { offset: i / (BRAND.length - 1), "stop-color": c })));
  return g;
}

// A card's ground, lifted off the screen (`sheet`): panel, radius 22, the iPad's shadow (in app.css).
const sheet = (x, y, w, h) => el("rect", { class: "art-sheet", x, y, width: w, height: h, rx: 22 });
// A line of a card, as a bar, never its words (`bar`): ink at an opacity.
const bar = (x, y, w, opacity) => el("rect", { class: "art-ink", x, y, width: w, height: 10, rx: 5, "fill-opacity": opacity });

/** Board 10, the Overview's header (`Illustration.overview`): 860 × 480, shown at most 340 wide. */
export function overviewArt() {
  const svg = el("svg", { class: "art overview-art", viewBox: "0 0 860 480", "aria-hidden": "true", focusable: "false" });
  const n = ++drawn;
  const defs = el("defs", {});
  defs.append(brand(`art-ring-${n}`, 140, 69, 260, 189), brand(`art-mark-${n}`, 42, 332, 80, 370));
  svg.append(defs);

  // The ring: a faint full circle, and the brand's sweep over 68% of it from the top.
  svg.append(sheet(20, 20, 360, 260));
  const ring = { cx: 200, cy: 129, r: 60 };
  svg.append(el("circle", { ...ring, class: "art-stroke-ink", fill: "none", "stroke-width": 16, "stroke-opacity": 0.07 }));
  const around = 2 * Math.PI * ring.r;
  svg.append(el("circle", { ...ring, fill: "none", stroke: `url(#art-ring-${n})`, "stroke-width": 16, "stroke-linecap": "round",
    "stroke-dasharray": `${(around * 0.68).toFixed(2)} ${around.toFixed(2)}`, transform: `rotate(-90 ${ring.cx} ${ring.cy})` }));
  svg.append(bar(130, 226, 140, 0.15));

  // The gentle rise: a title bar, the area under the line, the line, and a dot on it.
  svg.append(sheet(410, 20, 430, 260), bar(438, 48, 120, 0.8));
  const rise = "M0 130 C50 120 70 80 120 92 C170 104 200 40 250 60 C300 80 330 20 374 26";
  const g = el("g", { transform: "translate(438 82)" });
  g.append(el("path", { class: "art-amber", d: `${rise} L374 160 L0 160 Z`, "fill-opacity": 0.12 }));
  g.append(el("path", { class: "art-stroke-amber", d: rise, fill: "none", "stroke-width": 6, "stroke-linecap": "round" }));
  g.append(el("circle", { class: "art-amber-text", cx: 250, cy: 60, r: 10 }));
  svg.append(g);

  // Three cards in a row: a badge and two lines each (`tile`).
  const tile = (x, badge, first, second) => {
    svg.append(sheet(x, 310, 260, 150), badge, bar(x + 22, 390, first, 0.75), bar(x + 22, 410, second, 0.15));
  };
  tile(20, el("rect", { x: 42, y: 332, width: 38, height: 38, rx: 12, fill: `url(#art-mark-${n})` }), 140, 100);
  tile(300, el("circle", { class: "art-ok", cx: 341, cy: 351, r: 19 }), 120, 150);
  tile(580, el("circle", { class: "art-coach", cx: 621, cy: 351, r: 19, "fill-opacity": 0.85 }), 130, 90);
  return svg;
}

/** Board 6, nothing waiting (`Illustration.nothingWaiting`): 380 × 325, shown at most 200 wide, above Needs you's empty words. */
export function nothingWaitingArt() {
  const svg = el("svg", { class: "art nothing-art", viewBox: "0 0 380 325", "aria-hidden": "true", focusable: "false" });
  // The soft amber glow behind it (`halo`), a card, and the tick on the ok circle above it.
  svg.append(el("circle", { class: "art-amber", cx: 185, cy: 160, r: 150, "fill-opacity": 0.16 }));
  svg.append(el("rect", { class: "art-sheet", x: 55, y: 160, width: 260, height: 150, rx: 26 }));
  svg.append(el("circle", { class: "art-ok art-ok-glow", cx: 185, cy: 100, r: 40 }));
  // `Tick` on its 24 grid, in a 40 square at (165, 80).
  const at = (x, y) => `${(165 + (x * 40) / 24).toFixed(2)} ${(80 + (y * 40) / 24).toFixed(2)}`;
  svg.append(el("path", { class: "art-stroke-on-fill", d: `M${at(5, 12.5)} L${at(9.5, 17)} L${at(19, 7.5)}`, fill: "none", "stroke-width": 5, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  svg.append(bar(115, 240, 140, 0.12), bar(140, 262, 90, 0.08));
  svg.append(el("circle", { class: "art-amber-text", cx: 353, cy: 98, r: 8, "fill-opacity": 0.4 }));
  svg.append(el("circle", { class: "art-coach", cx: 19, cy: 216, r: 6, "fill-opacity": 0.35 }));
  svg.append(el("circle", { class: "art-pink", cx: 365, cy: 265, r: 5, "fill-opacity": 0.35 }));
  return svg;
}

/** Board 1, first run (`Illustration.firstRun`): a card opening, sparkles round it. 380 × 335, shown at most 200 wide. */
export function firstRunArt() {
  const n = ++drawn;
  const svg = el("svg", { class: "art first-run-art", viewBox: "0 0 380 335", "aria-hidden": "true", focusable: "false" });
  const defs = el("defs", {});
  defs.append(brand(`art-mark-${n}`, 114, 64, 166, 116));
  svg.append(defs);
  svg.append(el("circle", { class: "art-amber", cx: 190, cy: 160, r: 150, "fill-opacity": 0.16 }));
  svg.append(el("rect", { class: "art-sheet", x: 90, y: 40, width: 200, height: 250, rx: 22 }));
  svg.append(el("rect", { x: 114, y: 64, width: 52, height: 52, rx: 12, fill: `url(#art-mark-${n})` }));
  svg.append(bar(114, 138, 120, 0.85), bar(114, 160, 90, 0.18), bar(114, 182, 140, 0.18));
  svg.append(el("rect", { class: "art-amber", x: 114, y: 232, width: 152, height: 40, rx: 20 }));
  svg.append(el("circle", { class: "art-amber-text", cx: 19, cy: 29, r: 9, "fill-opacity": 0.6 }));
  svg.append(el("rect", { class: "art-coach", x: 350, y: 60, width: 16, height: 16, rx: 4, "fill-opacity": 0.55, transform: "rotate(20 358 68)" }));
  svg.append(el("rect", { class: "art-pink", x: 30, y: 310, width: 14, height: 14, rx: 4, "fill-opacity": 0.5, transform: "rotate(-15 37 317)" }));
  svg.append(el("circle", { class: "art-amber-text", cx: 340, cy: 330, r: 10, "fill-opacity": 0.35 }));
  return svg;
}
