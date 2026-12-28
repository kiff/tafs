// The web's brand, as the iPad draws it: the tafs mascot (ios/Shared/Mascot.xcassets), a taf's still for its state in
// the sidebar (`TafRowMascot`), its initial on a rounded square everywhere else (`TafAvatar`), and the sidebar's icons.
// The images are the iPad's own, made small (web/assets, served beside the page). The iPad's icons are SF Symbols, which
// only Apple's platforms may draw; the web draws the apps' own line icons in their place, path for path from Android's
// drawables (android/app/src/main/res/drawable/ic_*.xml; icons.test.js keeps them equal).

import { h } from "./dom.js";
import { tafColorClass } from "./tafcolor.js";

const SVG = "http://www.w3.org/2000/svg";
const asset = (name) => new URL(`../../assets/${name}`, import.meta.url).href;

/** Every image the page draws, as served paths: the package ships each (web/scripts/package.mjs). */
export const ASSET_FILES = Object.freeze(["mascot.png", "mascot-idle.png", "mascot-working.png", "mascot-needs-you.png", "icon-64.png", "icon-180.png"]);

/** The tafs mascot (`Mascot`), decorative: the app's name is beside it. */
export const mascot = (size) => h("img", { class: "mascot-img", src: asset("mascot.png"), width: size, height: size, alt: "", draggable: "false" });

/** The still a taf's row draws for its state (`TafRowMascot.face`): working while it runs, needs you while it waits, else idle. */
export const face = (state) => (state === "working" ? "working" : state === "waiting" ? "needs-you" : "idle");

/** A taf's row in the sidebar (`TafRowMascot`): the mascot's still for its state, bare, at the row's size. */
export const tafMascot = (taf, size = 34) =>
  h("img", { class: "taf-mascot", src: asset(`mascot-${face(taf.state)}.png`), width: size, height: size, alt: "", draggable: "false", "data-face": face(taf.state) });

/** A taf's initial on its colour (`TafAvatar`): a rounded square, 0.3 of its side, the initial in the display face at half. */
export function tafAvatar(taf, size = 40) {
  const el = h("span", { class: `taf-avatar ${tafColorClass(taf.color)}`, "aria-hidden": "true" }, initial(taf.name));
  // Its size, any size, set through the element's style object, which the page's CSP (`style-src 'self'`) allows.
  Object.assign(el.style, { width: `${size}px`, height: `${size}px`, borderRadius: `${size * 0.3}px`, fontSize: `${size * 0.5}px` });
  return el;
}

/** The taf's initial, as `Taf.initial` (`String(name.prefix(1)).uppercased()`): its first character, a whole grapheme,
 *  capitalised by Unicode's own rules, not the page's language's. */
export const initial = (name) => {
  const text = String(name ?? "");
  const first = typeof Intl.Segmenter === "function" ? new Intl.Segmenter().segment(text)[Symbol.iterator]().next().value?.segment : [...text][0];
  return (first ?? "").toUpperCase();
};

/** The apps' line icons, path for path from Android's drawables, on their 24 × 24 grid. */
export const ICONS = Object.freeze({"bell": [{"d": "M6,16 V11 a6,6 0 0 1 12,0 v5 l1.5,2 h-15 z M10,20.5 a2,2 0 0 0 4,0", "w": 1.8, "fill": false}], "list": [{"d": "M8.5,7 h11.5 M8.5,12 h11.5 M8.5,17 h11.5 M4,7 h0.01 M4,12 h0.01 M4,17 h0.01", "w": 2.0, "fill": false}], "calendar": [{"d": "M5,6 H19 A1.5,1.5 0 0 1 20.5,7.5 V19 A1.5,1.5 0 0 1 19,20.5 H5 A1.5,1.5 0 0 1 3.5,19 V7.5 A1.5,1.5 0 0 1 5,6 Z M3.5,10.5 H20.5 M8,3.5 V7.5 M16,3.5 V7.5", "w": 2.0, "fill": false}], "chart": [{"d": "M5,19 V10 M10,19 V5 M15,19 V12 M20,19 V8 M3,19 H21", "w": 1.8, "fill": false}], "connect": [{"d": "M6,4 a2,2 0 1 0 0.01,0 z M18,16 a2,2 0 1 0 0.01,0 z M6,8 V11 a3,3 0 0 0 3,3 h6 a3,3 0 0 1 3,3", "w": 1.8, "fill": false}], "hand": [{"d": "M8,13 V5.5 a1.5,1.5 0 0 1 3,0 V11 M11,10 V4 a1.5,1.5 0 0 1 3,0 V11 M14,10 V5 a1.5,1.5 0 0 1 3,0 V12 M17,11 V8 a1.5,1.5 0 0 1 3,0 V15 a7,7 0 0 1 -7,7 h-1 a6,6 0 0 1 -5,-2.7 L3.7,15.6 a1.5,1.5 0 0 1 2.4,-1.8 L8,16", "w": 1.8, "fill": false}], "person": [{"d": "M12,12 a4,4 0 1 0 0,-8 a4,4 0 1 0 0,8 z M4.5,20 a7.5,6 0 0 1 15,0", "w": 1.8, "fill": false}], "sparkle": [{"d": "M12,3 C12.6,8.2 15.8,11.4 21,12 C15.8,12.6 12.6,15.8 12,21 C11.4,15.8 8.2,12.6 3,12 C8.2,11.4 11.4,8.2 12,3 Z", "w": 1.8, "fill": false}], "clock": [{"d": "M3,12 a9,9 0 1 0 18,0 a9,9 0 1 0 -18,0 M12,7 v5 l3,2", "w": 1.8, "fill": false}], "chevron": [{"d": "M9,5 L16,12 L9,19", "w": 2.4, "fill": false}], "back": [{"d": "M15,5 L8,12 L15,19", "w": 2.4, "fill": false}], "tick": [{"d": "M6,12.5 l4,4 8,-8.5", "w": 2.4, "fill": false}], "plane": [{"d": "M12,2.5 c1,0 1.5,1 1.5,2.5 v4.5 l7.5,4.5 v2 l-7.5,-2.5 v4 l2.5,2 v1.5 l-4,-1 -4,1 v-1.5 l2.5,-2 v-4 l-7.5,2.5 v-2 l7.5,-4.5 v-4.5 c0,-1.5 0.5,-2.5 1.5,-2.5 z", "w": 1.8, "fill": false}]});

/** One of the sidebar's icons, drawn in the text's colour, decorative. */
export function icon(name) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const p of ICONS[name] ?? []) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", p.d);
    if (p.fill) path.setAttribute("class", "icon-fill");
    else path.setAttribute("stroke-width", String(p.w));
    svg.append(path);
  }
  return svg;
}
