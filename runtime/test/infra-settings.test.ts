import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// infra/settings.tsv says of each setting whether the server people use and the one tries are made on have it alike, and
// infra/settings.sh says which ones aren't.
const infra = new URL("../../infra/", import.meta.url).pathname;
const script = readFileSync(join(infra, "aws.sh"), "utf8");
const rows = readFileSync(join(infra, "settings.tsv"), "utf8").trim().split("\n").filter((l) => !l.startsWith("#")).map((l) => l.split("\t"));
const named = rows.map(([name]) => name!);

/** Every setting tafs cloud reads. src/voice is the relay's, which has its own; AWS_ is what Lambda sets by itself. */
function read(): string[] {
  const src = new URL("../src/", import.meta.url).pathname;
  const out = new Set<string>();
  for (const f of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!f.endsWith(".ts") || f.startsWith("voice/")) continue;
    for (const m of readFileSync(join(src, f), "utf8").matchAll(/\benv(?:\.|\[["'])([A-Z][A-Z0-9_]+)|\bneed\("([A-Z][A-Z0-9_]+)"\)/g)) out.add((m[1] ?? m[2])!);
  }
  return [...out].filter((n) => !n.startsWith("AWS_"));
}

/** Every setting infra/aws.sh puts on the functions. */
const written = new Set([
  ...[...script.matchAll(/\nfor v in ([A-Z0-9_ ]+); do/g)].flatMap((m) => m[1]!.split(" ")),
  ...[...script.matchAll(/[,{]([A-Z][A-Z0-9_]+)=/g)].map((m) => m[1]!),
]);

describe("infra/settings.tsv", () => {
  it("says of each setting, once, whether both servers have it", () => {
    expect(read().length).toBeGreaterThan(40);
    expect(read().filter((n) => !named.includes(n)), "read by the code, and not in infra/settings.tsv").toEqual([]);
    expect(named.filter((n) => !read().includes(n) && n !== "NODE_OPTIONS"), "in infra/settings.tsv, and read by nothing").toEqual([]);
    expect(named).toEqual([...new Set(named)].sort());
    for (const [name, kind, why] of rows) expect(kind === "same" ? !why : (kind === "each" || kind === "own") && !!why, `${name}: same, or each or own with why`).toBe(true);
  });

  // A run writes the functions' whole environment, so a setting the script doesn't name is gone after it.
  it("has no setting that a run of infra/aws.sh would drop", () => {
    expect(named.filter((n) => !written.has(n))).toEqual([]);
    expect(script).toMatch(/\nENV="Variables=\{.*\$KEPT_ENV\$FLAGS_ENV\}"\n/);
  });

  // The stream has no front door before it: with the key asked for, each of its calls would be said to have come past one.
  it("gives the front door's key to the function behind the door alone, and every other setting to both", () => {
    const line = script.match(/\nSTREAM_ENV=.*\n/)?.[0] ?? "";
    const stream = (door: string) => {
      const r = spawnSync("bash", ["-c", `${line}\nprintf %s "$STREAM_ENV"`], { encoding: "utf8", env: { PATH: process.env.PATH, FRONT_DOOR_ENV: door, ENV: `Variables={A=1${door},B=2}` } });
      return r.stdout;
    };
    expect(stream(",FRONT_DOOR_SECRET_ID=one/door,FRONT_DOOR_SECRET_REGION=eu-west-1")).toBe("Variables={A=1,B=2}");
    expect(stream("")).toBe("Variables={A=1,B=2}");
    const [main, ofStream] = script.split("\nSFN=");
    expect(main!.match(/--environment "\$ENV"/g)).toHaveLength(3);
    expect(ofStream!.match(/--environment "\$\w+"/g)).toEqual(['--environment "$STREAM_ENV"', '--environment "$STREAM_ENV"']);
  });
});

describe("infra/settings.sh", () => {
  const dir = mkdtempSync(join(tmpdir(), "settings-"));
  const kept = join(dir, "kept");
  writeFileSync(join(dir, "aws"), `#!/bin/sh
case "$*" in
  "--region eu-west-1 lambda get-function-configuration --function-name $FN "*) printf '%s' "$MAIN" ;;
  "--region eu-west-1 lambda get-function-configuration --function-name $FN-stream "*) printf '%s' "$STREAM" ;;
  *) echo "not a reading of this stack: $*" >&2; exit 1 ;;
esac
`);
  chmodSync(join(dir, "aws"), 0o755);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const run = (stack: string, fn: string, main: object | "", stream: object) => {
    const r = spawnSync("bash", [join(infra, "settings.sh")], { encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, TAFS_SETTINGS_DIR: kept,
      TAFS_STACK: stack, FN: fn, MAIN: main && JSON.stringify(main), STREAM: JSON.stringify(stream) } });
    expect(r.status, r.stderr).toBe(0);
    return r.stderr;
  };

  it("says what isn't alike, each function beside its own, by name, and shows and keeps no value", () => {
    const main = { TAFS_CHAT_STATE_LINES: "on", TAFS_DOOR_STEER: "on", NAMES_TABLE: "one-table", TAFS_TEST_TENANTS: "one-tenant" };
    const stream = { TAFS_CHAT_STATE_LINES: "on", NAMES_TABLE: "one-table" };
    expect(run("", "tafs-cloud", main, stream).match(/when the other server is read/g)).toHaveLength(2);
    const out = run("test", "tafs-cloud-test", { TAFS_DOOR_STEER: "off", NAMES_TABLE: "two-table", TAFS_NEW: "x" }, stream);
    expect(out).toContain("TAFS_CHAT_STATE_LINES: missing here, beside production");
    expect(out).toContain("TAFS_DOOR_STEER: another value, beside production");
    expect(out).toContain("TAFS_NEW is set here");
    expect(out.match(/alike beside production/g)).toHaveLength(1);
    expect(out).not.toMatch(/NAMES_TABLE|TAFS_TEST_TENANTS|-table|one-tenant/);
    expect(run("test", "tafs-cloud-test", main, stream).match(/alike beside production/g)).toHaveLength(2);
    // One that can't be read stops nothing, and is said.
    const failed = run("", "tafs-cloud", "", stream);
    expect(failed).toContain("couldn't be compared");
    expect(failed).toContain("alike beside test");
    for (const fn of ["tafs-cloud", "tafs-cloud-stream"]) for (const stack of ["production", "test"]) {
      const f = join(kept, fn, `${stack}.json`);
      expect(statSync(f).mode & 0o777).toBe(0o600);
      expect(readFileSync(f, "utf8")).not.toMatch(/-table|one-tenant|TAFS_TEST_TENANTS/);
    }
  });

  it("takes a switch that's on for a list of accounts as off for everybody, and says so", () => {
    const listed = { TAFS_CHAT_STATE_LINES: "on", TAFS_CHAT_STATE_LINES_TENANTS: "one-tenant" };
    expect(run("", "tafs-cloud", listed, {})).toContain("TAFS_CHAT_STATE_LINES is on here for a list of accounts alone");
    // Off for people there, so a server without it is alike, and one with it on for everybody isn't.
    expect(run("test", "tafs-cloud-test", {}, {}).match(/alike beside production/g)).toHaveLength(2);
    const out = run("test", "tafs-cloud-test", { TAFS_CHAT_STATE_LINES: "on" }, {});
    expect(out).toContain("TAFS_CHAT_STATE_LINES: missing there, beside production");
    expect(out).not.toMatch(/for a list|one-tenant/);
    expect(run("", "tafs-cloud", listed, {})).toContain("TAFS_CHAT_STATE_LINES: missing here, beside test");
  });

  it("is read by a run of infra/aws.sh once both functions have what it wrote", () => {
    const at = script.indexOf('\nbash "$(dirname "$0")/settings.sh"\n');
    expect(at).toBeGreaterThan(script.lastIndexOf('--environment "$ENV"'));
    expect(script.lastIndexOf('--environment "$ENV"')).toBeGreaterThan(0);
  });
});
