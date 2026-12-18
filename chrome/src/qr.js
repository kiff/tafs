// A QR code for the pairing (docs/chrome.md, "Pairing"): the side panel shows one, and the owner's phone scans it from
// inside tafs. ISO/IEC 18004, kept to what the pairing needs: alphanumeric or byte mode, error correction level M,
// versions 1 to 15, and the mask with the lowest penalty. No dependency, so the extension ships no code it didn't write.

/** Characters QR's alphanumeric mode carries, in its order. */
const ALNUM = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

// Level M, versions 1 to 15: error correction codewords per block, blocks, and all codewords. Up to 15 so a computer's
// KIFF pairing code (about 320 bytes, tafs on the web's) fits; the extension's own codes stay in the smaller versions.
const ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
const CODEWORDS = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655];
const MAX_VERSION = 15;

/** Alignment pattern centres for versions 2 to 15 (version 1 has none). */
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70]];

/**
 * The QR code for `text`, as `{size, dark(x, y)}`: `size` modules a side (without the quiet zone), `dark` true for a dark
 * module. Alphanumeric mode when every character is one of QR's 45, else byte mode (UTF-8). Throws when it doesn't fit in
 * version 15.
 */
export function qrCode(text) {
  const alnum = [...text].every((c) => ALNUM.includes(c));
  const bytes = alnum ? null : new TextEncoder().encode(text);
  let version = 0;
  for (let v = 1; v <= MAX_VERSION; v++) {
    if (dataBits(alnum, text, bytes) + headerBits(alnum) <= dataCodewords(v) * 8) {
      version = v;
      break;
    }
  }
  if (!version) throw new RangeError("qr: too long for a version 15 code");
  const codewords = withEcc(version, encode(version, alnum, text, bytes));
  const size = version * 4 + 17;
  const grid = { size, modules: blank(size), fixed: blank(size) };
  drawFixed(grid, version);
  drawData(grid, codewords);
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const tried = { size, modules: grid.modules.map((r) => r.slice()), fixed: grid.fixed };
    applyMask(tried, mask);
    drawFormat(tried, mask);
    const score = penalty(tried);
    if (!best || score < best.score) best = { score, modules: tried.modules };
  }
  const modules = best.modules;
  return { size, dark: (x, y) => modules[y][x] };
}

/**
 * The code as one SVG path (`d`), a unit square per dark module, offset by `quiet` modules on each side: the side panel
 * draws it as an `<svg>` it builds itself, so no markup from outside is ever parsed.
 */
export function qrPath(code, quiet = 4) {
  let d = "";
  for (let y = 0; y < code.size; y++) {
    for (let x = 0; x < code.size; x++) if (code.dark(x, y)) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  }
  return d;
}

function blank(size) {
  return Array.from({ length: size }, () => new Array(size).fill(false));
}

function headerBits(alnum) {
  // Mode (4 bits) and the character count: 9 bits (alphanumeric) or 8 (byte) for versions 1 to 9; 11 or 16 for 10.
  return 4 + (alnum ? 11 : 16);
}

function countBits(alnum, version) {
  return version <= 9 ? (alnum ? 9 : 8) : alnum ? 11 : 16;
}

function dataBits(alnum, text, bytes) {
  return alnum ? Math.floor(text.length / 2) * 11 + (text.length % 2) * 6 : bytes.length * 8;
}

function dataCodewords(version) {
  return CODEWORDS[version - 1] - ECC_PER_BLOCK[version - 1] * BLOCKS[version - 1];
}

function encode(version, alnum, text, bytes) {
  const bits = [];
  const put = (value, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  if (alnum) {
    put(0b0010, 4);
    put(text.length, countBits(true, version));
    for (let i = 0; i + 1 < text.length; i += 2) put(ALNUM.indexOf(text[i]) * 45 + ALNUM.indexOf(text[i + 1]), 11);
    if (text.length % 2) put(ALNUM.indexOf(text[text.length - 1]), 6);
  } else {
    put(0b0100, 4);
    put(bytes.length, countBits(false, version));
    for (const b of bytes) put(b, 8);
  }
  const capacity = dataCodewords(version) * 8;
  put(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; out.length < dataCodewords(version); pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

// GF(256) with QR's polynomial x^8 + x^4 + x^3 + x^2 + 1.
function gfMul(a, b) {
  let r = 0;
  for (let i = 7; i >= 0; i--) {
    r = (r << 1) ^ ((r >>> 7) * 0x11d);
    r ^= ((b >>> i) & 1) * a;
  }
  return r & 0xff;
}

function rsDivisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsRemainder(data, divisor) {
  const result = new Array(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    for (let i = 0; i < divisor.length; i++) result[i] ^= gfMul(divisor[i], factor);
  }
  return result;
}

/** The data split into the version's blocks, each with its error correction, interleaved as the standard places them. */
function withEcc(version, data) {
  const blocks = BLOCKS[version - 1];
  const eccLen = ECC_PER_BLOCK[version - 1];
  const raw = CODEWORDS[version - 1];
  const shortBlocks = blocks - (raw % blocks);
  const shortData = Math.floor(raw / blocks) - eccLen;
  const divisor = rsDivisor(eccLen);
  const parts = [];
  for (let i = 0, k = 0; i < blocks; i++) {
    const n = shortData + (i < shortBlocks ? 0 : 1);
    const d = data.slice(k, k + n);
    k += n;
    parts.push({ d, e: rsRemainder(d, divisor) });
  }
  const out = [];
  for (let i = 0; i <= shortData; i++) for (const p of parts) if (i < p.d.length) out.push(p.d[i]);
  for (let i = 0; i < eccLen; i++) for (const p of parts) out.push(p.e[i]);
  return out;
}

function set(grid, x, y, dark) {
  grid.modules[y][x] = dark;
  grid.fixed[y][x] = true;
}

function drawFixed(grid, version) {
  const { size } = grid;
  for (let i = 0; i < size; i++) {
    set(grid, 6, i, i % 2 === 0);
    set(grid, i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(grid, x, y, dist !== 2 && dist !== 4);
      }
    }
  }
  const align = ALIGN[version - 1];
  const last = align.length - 1;
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(grid, align[i] + dx, align[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  drawFormat(grid, 0);
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(grid, a, b, dark);
      set(grid, b, a, dark);
    }
  }
}

/** The format information for level M (its bits are 00) and `mask`, in both copies, and the dark module. */
function drawFormat(grid, mask) {
  const { size } = grid;
  const data = mask; // level M: 0b00 << 3 | mask
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(grid, 8, i, bit(i));
  set(grid, 8, 7, bit(6));
  set(grid, 8, 8, bit(7));
  set(grid, 7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(grid, 14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(grid, size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(grid, 8, size - 15 + i, bit(i));
  set(grid, 8, size - 8, true);
}

function drawData(grid, codewords) {
  const { size } = grid;
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!grid.fixed[y][x] && i < codewords.length * 8) {
          grid.modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function applyMask(grid, mask) {
  const flip = MASKS[mask];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) if (!grid.fixed[y][x] && flip(x, y)) grid.modules[y][x] = !grid.modules[y][x];
  }
}

/** The standard's penalty for a masked code (runs, 2×2 blocks, finder-like patterns, dark balance): lower reads better. */
function penalty(grid) {
  const { size, modules: m } = grid;
  let score = 0;
  const line = (get) => {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    const a = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const b = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (let i = 0; i + 11 <= size; i++) {
      let ma = true, mb = true;
      for (let k = 0; k < 11; k++) {
        const v = get(i + k) ? 1 : 0;
        if (v !== a[k]) ma = false;
        if (v !== b[k]) mb = false;
      }
      if (ma) score += 40;
      if (mb) score += 40;
    }
  };
  for (let y = 0; y < size; y++) line((x) => m[y][x]);
  for (let x = 0; x < size; x++) line((y) => m[y][x]);
  let dark = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (m[y][x]) dark++;
      if (x + 1 < size && y + 1 < size && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
    }
  }
  const total = size * size;
  score += Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}
