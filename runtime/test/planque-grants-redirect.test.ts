import { afterEach, describe, expect, it } from "vitest";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setupGrants } from "../src/cloud/taf-setup.js";
import { readGrants } from "../src/cloud/approval.js";

// Real fetch and real servers: planque's address either answers its grants or points elsewhere. The phone's signature
// must never reach the second server.
const PROOF = "t=2026-12-07T21:59:58.123Z,v1=MEUCIQ" + "A".repeat(88) + "==,d=dev_1";
const GRANT = { id: "gr_1", status: "connected", vendor: "Example", request: { agent: "ag_1", server: "https://mcp.example" } };
const servers: Server[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((s) => new Promise((done) => s.close(done)))); });

async function serve(handle: (url: string, res: import("node:http").ServerResponse) => void, seen?: IncomingHttpHeaders[]): Promise<string> {
  const s = createServer((req, res) => { seen?.push(req.headers); handle(req.url ?? "", res); });
  servers.push(s);
  await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

async function planque(status: 200 | 302 | 307 | 308) {
  const elsewhere: IncomingHttpHeaders[] = [];
  const away = await serve((_, res) => { res.end(JSON.stringify({ grants: [GRANT] })); }, elsewhere);
  const base = await serve((url, res) => {
    if (status !== 200) { res.writeHead(status, { location: `${away}${url}` }).end(); return; }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ grants: [GRANT] }));
  });
  return { base, elsewhere };
}

describe("planque's grants reads never follow a redirect", () => {
  for (const [name, read] of [
    ["setupGrants (a taf's Setup)", (base: string) => setupGrants(base, "t_acme", PROOF, fetch)],
    ["readGrants (approval cards)", (base: string) => readGrants(base, "t_acme", PROOF, fetch)],
  ] as const) {
    it(`${name}: reads planque's own answer, and refuses one that points elsewhere without sending the signature there`, async () => {
      const direct = await planque(200);
      expect(await read(direct.base)).toEqual([GRANT]);
      for (const status of [302, 307, 308] as const) {
        const moved = await planque(status);
        await expect(read(moved.base)).rejects.toThrow("Connected apps could not be read (planque redirected); try again");
        expect(moved.elsewhere, String(status)).toEqual([]);
      }
    });
  }
});
