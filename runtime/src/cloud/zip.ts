/**
 * A .zip written with Node's own zlib, for a person's data download (docs/data.md, "Download my data"): no dependency, one
 * file at a time, each deflated (or stored when deflating doesn't shrink it). Names are UTF-8 (the flag set), dates are
 * the download's own, and nothing is read back: it only writes. Zip64 isn't written, so a download is held under 4 GiB and
 * 65,535 files, which a person's data never reaches; past either it throws rather than write a broken file.
 */
import { crc32, deflateRawSync } from "node:zlib";

export interface ZipEntry {
  /** The path inside the zip, with "/" between folders: never absolute, never "..". */
  name: string;
  data: Uint8Array | string;
}

const MAX = 0xffffffff;

/** The DOS date and time a zip keeps for each file. */
function dosTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getUTCFullYear());
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

/** A path safe to unpack: relative, "/" between parts, no empty, "." or ".." part, no control character. */
export function safeName(name: string): boolean {
  if (!name || name.startsWith("/") || name.includes("\\") || /[\u0000-\u001f\u007f]/.test(name)) return false;
  return name.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/** The zip's bytes, from its files in order. */
export function zip(entries: readonly ZipEntry[], at: Date = new Date()): Buffer {
  if (entries.length > 0xffff) throw new Error("zip: more than 65,535 files");
  const { time, date } = dosTime(at);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  const seen = new Set<string>();
  let offset = 0;
  for (const e of entries) {
    if (!safeName(e.name)) throw new Error(`zip: not a safe name: ${JSON.stringify(e.name)}`);
    if (seen.has(e.name)) throw new Error(`zip: twice: ${e.name}`);
    seen.add(e.name);
    const raw = typeof e.data === "string" ? Buffer.from(e.data, "utf8") : Buffer.from(e.data);
    const deflated = deflateRawSync(raw);
    const stored = deflated.length >= raw.length;
    const body = stored ? raw : deflated;
    const name = Buffer.from(e.name, "utf8");
    const crc = crc32(raw) >>> 0;
    if (raw.length > MAX || body.length > MAX || offset > MAX) throw new Error("zip: past 4 GiB");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
