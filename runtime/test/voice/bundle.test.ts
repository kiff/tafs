import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The relay's image is built from runtime/src alone (Dockerfile.relay copies src, package.json and tsconfig.json): anything
// its bundle reads from outside them (the repo's vectors/, another top-level folder) builds in CI, where the whole repo is
// there, and fails in the registry. It happened once: tafs cloud's voice.ts took the text masker, which reads vectors/, and
// the relay imports voice.ts for its header name, so the relay's deploy failed at its build.
describe("the voice relay's bundle", () => {
  it("reads nothing from outside runtime/src and its packages, as the image builds it", async () => {
    const cwd = fileURLToPath(new URL("../..", import.meta.url));
    const out = await build({
      entryPoints: ["src/voice/main.ts"], absWorkingDir: cwd, bundle: true, platform: "node", target: "node22", format: "esm",
      write: false, metafile: true, logLevel: "silent",
    });
    const outside = Object.keys(out.metafile!.inputs).filter((p) => !p.startsWith("src/") && !p.startsWith("node_modules/"));
    expect(outside).toEqual([]);
  });
});
