import { afterEach, describe, expect, it, vi } from "vitest";
import { stackURL } from "../src/cloud/kiff.js";

// The test stack names its own KIFF (infra/aws.sh with TAFS_STACK=test); production sets neither, and goes by the code's.
describe("KIFF's addresses are this stack's own", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("takes a stack's own address, trimmed of its last slashes, and production's where none is set", () => {
    expect(stackURL(undefined, "https://api.kiff.dev")).toBe("https://api.kiff.dev");
    expect(stackURL("  ", "https://api.kiff.dev")).toBe("https://api.kiff.dev");
    expect(stackURL(" https://api.kiff-test.example.net// ", "https://api.kiff.dev")).toBe("https://api.kiff-test.example.net");
  });

  it("sends every call to KIFF, its gateway and a taf's tools to the test KIFF where the stack names it", async () => {
    vi.stubEnv("KIFF_API_URL", "https://api.kiff-test.example.net");
    vi.stubEnv("KIFF_GATEWAY_URL", "https://mcp.kiff-test.example.net/");
    vi.resetModules();
    const kiff = await import("../src/cloud/kiff.js");
    const tafdef = await import("../src/cloud/tafdef.js");
    expect([kiff.KIFF_API, kiff.KIFF_GATEWAY_API, tafdef.KIFF_GATEWAY]).toEqual(
      ["https://api.kiff-test.example.net", "https://mcp.kiff-test.example.net", "https://mcp.kiff-test.example.net/mcp"]);
  });

  it("goes by production's where the stack names none", async () => {
    vi.stubEnv("KIFF_API_URL", "");
    vi.stubEnv("KIFF_GATEWAY_URL", "");
    vi.resetModules();
    const kiff = await import("../src/cloud/kiff.js");
    const tafdef = await import("../src/cloud/tafdef.js");
    expect([kiff.KIFF_API, kiff.KIFF_GATEWAY_API, tafdef.KIFF_GATEWAY]).toEqual(["https://api.kiff.dev", "https://mcp.kiff.dev", "https://mcp.kiff.dev/mcp"]);
  });
});
