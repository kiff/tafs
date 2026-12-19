// The iPad's illustrations (ios/Tafs/Design/Illustrations.swift), drawn as SVG on the same grids, shape for shape. Colours
// come from app.css's classes (the page's CSP keeps inline styles out), so light and dark follow the Theme. Decorative:
// hidden from assistive tech, as the iPad's `Board` is.

const SVG = "http://www.w3.org/2000/svg";
// Theme.brand, topLeading → bottomTrailing.
const BRAND = ["#B35C00", "#E8003A", "#2A64F5"];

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
  const defs = el("defs", {});
  defs.append(brand("art-ring", 140, 69, 260, 189), brand("art-mark", 42, 332, 80, 370));
  svg.append(defs);

  // The ring: a faint full circle, and the brand's sweep over 68% of it from the top.
  svg.append(sheet(20, 20, 360, 260));
  const ring = { cx: 200, cy: 129, r: 60 };
  svg.append(el("circle", { ...ring, class: "art-stroke-ink", fill: "none", "stroke-width": 16, "stroke-opacity": 0.07 }));
  const around = 2 * Math.PI * ring.r;
  svg.append(el("circle", { ...ring, fill: "none", stroke: "url(#art-ring)", "stroke-width": 16, "stroke-linecap": "round",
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
  tile(20, el("rect", { x: 42, y: 332, width: 38, height: 38, rx: 12, fill: "url(#art-mark)" }), 140, 100);
  tile(300, el("circle", { class: "art-ok", cx: 341, cy: 351, r: 19 }), 120, 150);
  tile(580, el("circle", { class: "art-coach", cx: 621, cy: 351, r: 19, "fill-opacity": 0.85 }), 130, 90);
  return svg;
}
