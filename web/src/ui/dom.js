// The web's one way to draw: elements made one by one, words set as text. No markup from outside is ever parsed.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false || v === null) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat()) {
    if (c === undefined || c === null || c === false) continue;
    el.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return el;
}

const SVG = "http://www.w3.org/2000/svg";

/** A QR code as an SVG it builds itself, from `qrPath`'s one path. */
export function qrSVG(code, path, label) {
  const side = code.size + 8;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${side} ${side}`);
  svg.setAttribute("class", "qr");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  const bg = document.createElementNS(SVG, "rect");
  bg.setAttribute("width", side);
  bg.setAttribute("height", side);
  bg.setAttribute("fill", "#fff");
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", path);
  p.setAttribute("fill", "#000");
  svg.append(bg, p);
  return svg;
}

/** A line whose `{name}` holes are filled with elements (links), in the order the words put them. */
export function withLinks(text, parts) {
  const out = [];
  let rest = text;
  const re = /\{([a-z_]+)\}/;
  for (let m = re.exec(rest); m; m = re.exec(rest)) {
    out.push(rest.slice(0, m.index));
    out.push(parts[m[1]] ?? m[0]);
    rest = rest.slice(m.index + m[0].length);
  }
  out.push(rest);
  return out.filter((x) => x !== "");
}
