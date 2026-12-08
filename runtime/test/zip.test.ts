import { describe, expect, it } from "vitest";
import { crc32, inflateRawSync } from "node:zlib";
import { safeName, zip } from "../src/cloud/zip.js";

/** Reads a zip back from its central directory: each file's name, bytes and the CRC the zip says. */
function unzip(buf: Buffer): Array<{ name: string; data: Buffer; crcOk: boolean; utf8: boolean }> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50);
    const flags = buf.readUInt16LE(at + 8), method = buf.readUInt16LE(at + 10), crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 20), nameLen = buf.readUInt16LE(at + 28), local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const localNameLen = buf.readUInt16LE(local + 26), extra = buf.readUInt16LE(local + 28);
    const body = buf.subarray(local + 30 + localNameLen + extra, local + 30 + localNameLen + extra + size);
    const data = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    out.push({ name, data, crcOk: (crc32(data) >>> 0) === crc, utf8: (flags & 0x0800) !== 0 });
    at += 46 + nameLen;
  }
  return out;
}

describe("a person's data download as a zip", () => {
  it("writes each file whole, deflated or stored, with UTF-8 names, and reads back exactly", () => {
    const big = "the same line again\n".repeat(500);
    const tiny = new Uint8Array([1, 2, 3]);
    const out = unzip(zip([
      { name: "README.txt", data: "What each folder is." },
      { name: "tafs/chats/Café reminder.txt", data: big },
      { name: "tafs/files/Rae/raw.bin", data: tiny },
    ], new Date("2026-12-07T21:30:00Z")));
    expect(out.map((f) => f.name)).toEqual(["README.txt", "tafs/chats/Café reminder.txt", "tafs/files/Rae/raw.bin"]);
    expect(out[1]!.data.toString("utf8")).toBe(big);
    expect([...out[2]!.data]).toEqual([1, 2, 3]);
    expect(out.every((f) => f.crcOk && f.utf8)).toBe(true);
  });

  it("refuses a name that could unpack outside its folder, and a name twice", () => {
    for (const bad of ["", "/etc/passwd", "../up.txt", "tafs/../../up.txt", "tafs//x", "tafs/./x", "a\\b.txt", "tab\there"]) {
      expect(safeName(bad), bad).toBe(false);
      expect(() => zip([{ name: bad, data: "x" }]), bad).toThrow(/not a safe name/);
    }
    expect(() => zip([{ name: "a.txt", data: "1" }, { name: "a.txt", data: "2" }])).toThrow(/twice/);
    expect(safeName("tafs/chats/Rae.json")).toBe(true);
  });

  it("is an empty zip with no files", () => {
    expect(unzip(zip([]))).toEqual([]);
  });
});
