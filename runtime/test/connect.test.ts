import { describe, expect, it } from "vitest";
import { appConnections, appKey, type CatalogApp, ConnectError, listApps, oneRowPerApp, routeHolder, signedOutEntries, startApp } from "../src/cloud/connect.js";

const BASE = "https://planque.test";

function fake(status: number, body: unknown, seen: { url?: string; init?: RequestInit }[] = []) {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
}

describe("Connect apps", () => {
  it("lists planque's catalog with the person's session, keeping only what the apps draw", async () => {
    const seen: { url?: string; init?: RequestInit }[] = [];
    const got = await listApps(fake(200, { entries: [
      { entry: "notion@1", vendor: "Notion", title: "Notion", how: "oauth", state: "connected", grant: "g1", icon: "https://x/n.png", token: "never" },
      { entry: "holded@1", vendor: "Holded", title: "Holded", how: "key", state: "available", icon: "http://plain/no.png" },
      { entry: "../evil", title: "Bad", how: "oauth" },
      { entry: "nohow@1", title: "No how" },
    ], by_key: true }, seen), BASE, "t 1", "sess", "  no tion ");
    expect(seen[0]!.url).toBe("https://planque.test/v1/accounts/t%201/catalog?q=no%20tion");
    expect((seen[0]!.init!.headers as Record<string, string>).authorization).toBe("Bearer sess");
    expect(got).toEqual({ by_key: true, apps: [
      { entry: "notion@1", vendor: "Notion", title: "Notion", name: "Notion", icon: "https://x/n.png", how: "oauth", state: "connected", grant: "g1" },
      { entry: "holded@1", vendor: "Holded", title: "Holded", name: "Holded", how: "key", state: "available" },
    ] });
  });

  it("sends planque the person's language as a tag, and nothing that isn't one", async () => {
    const seen: { url?: string; init?: RequestInit }[] = [];
    await listApps(fake(200, { entries: [] }, seen), BASE, "t1", "s", "", { lang: "pt-BR" });
    await listApps(fake(200, { entries: [] }, seen), BASE, "t1", "s", "", { lang: "es&q=x" });
    await listApps(fake(200, { entries: [] }, seen), BASE, "t1", "s", "");
    expect(seen.map((s) => s.url)).toEqual([
      "https://planque.test/v1/accounts/t1/catalog?lang=pt-BR",
      "https://planque.test/v1/accounts/t1/catalog",
      "https://planque.test/v1/accounts/t1/catalog",
    ]);
  });

  it("keeps a proof (planque's proved) only with a date and a how, and its link only when https: on an entry and in the read's map", async () => {
    const link = "https://github.com/kiff/tafs/commit/3084c2a2";
    const got = await listApps(fake(200, { entries: [
      { entry: "connector:composio:typeform", vendor: "typeform", title: "Typeform", how: "oauth", proved: { at: "2026-11-16", how: "oauth", link } },
      { entry: "connector:composio:googlecalendar", vendor: "googlecalendar", title: "Google Calendar", how: "oauth", proved: { at: "2026-11-16", how: "oauth", link: "http://plain/no" } },
      { entry: "connector:composio:shopify", vendor: "shopify", title: "Shopify", how: "oauth", proved: { at: "not a date", how: "oauth" } },
      { entry: "connector:composio:gorgias", vendor: "gorgias", title: "Gorgias", how: "oauth", proved: { at: "2026-11-16" } },
      { entry: "connector:composio:zendesk", vendor: "zendesk", title: "Zendesk", how: "oauth", proved: "yes" },
    ], proved: { stripe: { at: "2026-11-13", how: "key", link }, typeform: { at: "2026-11-16", how: "oauth" }, "Not An App": { at: "2026-11-13", how: "key" }, github: { at: "2026-11-13", how: "magic" } } }), BASE, "t1", "s", "");
    const proved = Object.fromEntries(got.apps.map((a) => [a.vendor, a.proved]));
    expect(proved).toEqual({ typeform: { at: "2026-11-16", how: "oauth", link }, googlecalendar: { at: "2026-11-16", how: "oauth" }, shopify: undefined, gorgias: undefined, zendesk: undefined });
    expect(got.proved).toEqual({ stripe: { at: "2026-11-13", how: "key", link }, typeform: { at: "2026-11-16", how: "oauth" } });
  });

  it("puts the account's own connections first, then the apps whose name matches the search", async () => {
    const got = await listApps(fake(200, { entries: [
      { entry: "connector:composio:pylon_mcp", title: "Pylon MCP", how: "oauth" },
      { entry: "connector:composio:rootly", title: "Rootly", vendor: "Rootly", how: "oauth" },
      { entry: "connector:composio:slackbot", title: "Slackbot", how: "oauth" },
      { entry: "connector:composio:slack", title: "Slack", how: "oauth", state: "connected", grant: "g1" },
      { entry: "connector:composio:myslack", title: "Team MySlack", how: "oauth" },
      { entry: "connector:composio:stripe", title: "Stripe", how: "key", state: "needs_reconnect", grant: "g2" },
    ] }), BASE, "t1", "s", "slack");
    expect(got.apps.map((a) => a.title)).toEqual(["Stripe", "Slack", "Slackbot", "Team MySlack", "Pylon MCP", "Rootly"]);
    const plain = await listApps(fake(200, { entries: [
      { entry: "a@1", title: "0CodeKit", how: "oauth" },
      { entry: "b@1", title: "Notion", how: "oauth", state: "connected", grant: "g" },
      { entry: "c@1", title: "44API", how: "oauth" },
    ] }), BASE, "t1", "s", "");
    expect(plain.apps.map((a) => a.title)).toEqual(["Notion", "0CodeKit", "44API"]);
  });

  it("reads a reviewed entry as its app's name, the rest of its title under it", async () => {
    // As planque's catalog answers (deploy/catalog.json, vendor_catalog.go): a reviewed entry's vendor is the app's
    // name, a managed app's is its slug.
    const entries = [
      { entry: "connector:composio:gmail", vendor: "gmail", title: "Gmail", how: "oauth" },
      { entry: "connector:composio:zendesk", vendor: "zendesk", title: "Zendesk", how: "oauth" },
      { entry: "notion@1", vendor: "Notion", title: "Notion pages: reads, and drafts from notes", how: "key" },
      // Qonto, offered to no account: one to start isn't listed; one the account already has stays, to see and remove.
      { entry: "qonto-key@2", vendor: "Qonto", title: "Qonto invoicing: reads, and invoice drafts from quotes", how: "key" },
      { entry: "qonto-key@1", vendor: "Qonto", title: "Qonto invoicing, read only", how: "key", state: "connected", grant: "g1" },
      { entry: "browser", vendor: "Websites", title: "Use websites", how: "oauth" },
      { entry: "stripe", vendor: "Stripe", title: "Stripe", how: "oauth" },
    ];
    const got = await listApps(fake(200, { entries }), BASE, "t1", "s", "");
    const row = (entry: string) => got.apps.find((a) => a.entry === entry)!;
    expect(row("notion@1")).toMatchObject({ name: "Notion", subtitle: "Pages: reads, and drafts from notes",
      title: "Notion pages: reads, and drafts from notes" });
    expect(got.apps.some((a) => a.entry === "qonto-key@2")).toBe(false);
    expect(row("qonto-key@1")).toMatchObject({ name: "Qonto", subtitle: "Invoicing, read only" });
    // Negative: a managed app reads as its title, never its slug, with no subtitle repeating it.
    expect(row("connector:composio:gmail").name).toBe("Gmail");
    expect(row("connector:composio:gmail")).not.toHaveProperty("subtitle");
    expect(row("stripe")).toEqual(expect.objectContaining({ name: "Stripe" }));
    expect(row("stripe")).not.toHaveProperty("subtitle");
    // Negative: a title that doesn't start with the vendor is the name itself, not cut.
    expect(row("browser")).toMatchObject({ name: "Use websites" });
    expect(row("browser")).not.toHaveProperty("subtitle");
    // Discover's order is as before, by planque's title: the account's own, the first apps, then the rest.
    expect(got.apps.map((a) => a.entry)).toEqual(["qonto-key@1", "connector:composio:gmail", "stripe", "notion@1", "browser", "connector:composio:zendesk"]);
  });

  it("never cuts a managed app's title, nor a name that only starts with the vendor", async () => {
    const { displayName } = await import("../src/cloud/connect.js");
    expect(displayName("connector:composio:hubspot", "HubSpot", "HubSpot CRM")).toEqual({ name: "HubSpot CRM" });
    expect(displayName("githubapp@1", "GitHub", "GitHubapp")).toEqual({ name: "GitHubapp" });
    expect(displayName("github@1", "GitHub", "GitHub")).toEqual({ name: "GitHub" });
  });

  it("opens Discover on the first apps people connect, in apps.md's order, then the rest by name", async () => {
    // planque answers by entry id: alphabetical, its own Stripe and GitHub after every managed app.
    const entries = [
      { entry: "browser", vendor: "Browser", title: "Use websites", how: "oauth" },
      { entry: "connector:composio:agent_mail", vendor: "agent_mail", title: "Agent Mail", how: "oauth" },
      { entry: "connector:composio:airtable", vendor: "airtable", title: "Airtable", how: "oauth" },
      { entry: "connector:composio:ashby", vendor: "ashby", title: "Ashby", how: "oauth" },
      { entry: "connector:composio:bexio", vendor: "bexio", title: "bexio", how: "oauth" },
      { entry: "connector:composio:github", vendor: "github", title: "GitHub", how: "oauth" },
      { entry: "connector:composio:gmail", vendor: "gmail", title: "Gmail", how: "oauth" },
      { entry: "connector:composio:googlesheets", vendor: "googlesheets", title: "Google Sheets", how: "oauth" },
      { entry: "connector:composio:slack", vendor: "slack", title: "Slack", how: "oauth", state: "connected", grant: "g1" },
      { entry: "connector:composio:zendesk", vendor: "zendesk", title: "Zendesk", how: "oauth" },
      { entry: "qonto", vendor: "Qonto", title: "Qonto", how: "oauth" },
      { entry: "stripe", vendor: "Stripe", title: "Stripe", how: "oauth" },
    ];
    const got = await listApps(fake(200, { entries, provider: "composio" }), BASE, "t1", "s", "");
    // The account's own first (Slack, though it's a first app too), then Gmail, Google Sheets, Stripe, GitHub, Airtable
    // as apps.md lists them, then the rest by name, whatever its case. Qonto, offered to no account, isn't listed.
    expect(got.apps.map((a) => a.title)).toEqual(["Slack", "Gmail", "Google Sheets", "Stripe", "GitHub", "Airtable",
      "Agent Mail", "Ashby", "bexio", "Use websites", "Zendesk"]);
    // Negative: planque's alphabetical order is gone; Agent Mail no longer opens Discover.
    expect(got.apps.map((a) => a.title).slice(1, 4)).not.toEqual(["Agent Mail", "Airtable", "Ashby"]);
    expect(got.apps.findIndex((a) => a.title === "Gmail")).toBeLessThan(got.apps.findIndex((a) => a.title === "Agent Mail"));
    // Negative: a search keeps its relevance order, never moved by the first apps nor by name.
    const searched = await listApps(fake(200, { entries: [
      { entry: "connector:composio:zmail", vendor: "zmail", title: "Zmail", how: "oauth" },
      { entry: "connector:composio:agent_mail", vendor: "agent_mail", title: "Agent Mail", how: "oauth" },
      { entry: "connector:composio:gmail", vendor: "gmail", title: "Gmail", how: "oauth" },
      { entry: "connector:composio:mailchimp", vendor: "mailchimp", title: "Mailchimp", how: "oauth" },
    ] }), BASE, "t1", "s", "mail");
    expect(searched.apps.map((a) => a.title)).toEqual(["Mailchimp", "Zmail", "Agent Mail", "Gmail"]);
  });

  it("lists a managed provider's apps a page at a time, its entries as planque names them", async () => {
    const seen: { url?: string; init?: RequestInit }[] = [];
    const got = await listApps(fake(200, { entries: [
      { entry: "connector:composio:_1password", vendor: "_1password", title: "1Password", how: "oauth", state: "available" },
      { entry: "connector:composio:gmail", vendor: "gmail", title: "Gmail", how: "oauth", state: "connected", grant: "g9" },
      { entry: "connector:composio:own", vendor: "own", title: "Own app", how: "oauth", state: "needs_setup" },
    ], by_key: true, provider: "composio", next_cursor: "Y3Vyc29yOjE=", skipped: 2, partial: true }, seen), BASE, "t1", "sess", "", { provider: "composio", cursor: "Y3Vyc29yOjA=" });
    expect(seen[0]!.url).toBe("https://planque.test/v1/accounts/t1/catalog?provider=composio&cursor=Y3Vyc29yOjA%3D");
    expect(got.apps.map((a) => a.entry)).toEqual(["connector:composio:gmail", "connector:composio:_1password", "connector:composio:own"]);
    // An app that needs setting up by an operator is said so, as planque says it; a read with pages left says so too.
    expect(got.apps[2]).toMatchObject({ state: "needs_setup", words: "Needs setting up first. Ask tafs to enable it." });
    expect(got.apps[0]).not.toHaveProperty("words");
    expect(got).toMatchObject({ provider: "composio", next_cursor: "Y3Vyc29yOjE=", skipped: 2, partial: true });
    // The last page has no next cursor; a bad provider or cursor is never passed on.
    const last = await listApps(fake(200, { entries: [], by_key: true, provider: "composio", next_cursor: "" }, seen), BASE, "t1", "s", "", { provider: "../x", cursor: "a b" });
    expect(seen[1]!.url).toBe("https://planque.test/v1/accounts/t1/catalog");
    expect(last).toEqual({ apps: [], by_key: true, provider: "composio" });
    // Starting one sends its whole id, encoded.
    await startApp(fake(200, { grant: { id: "g" } }, seen), BASE, "t1", "s", "connector:composio:_1password", "a");
    expect(seen[2]!.url).toBe("https://planque.test/v1/accounts/t1/catalog/connector%3Acomposio%3A_1password/grants");
    // The taf's name goes with it, for the words the owner signs.
    await startApp(fake(200, { grant: { id: "g" } }, seen), BASE, "t1", "s", "notion@1", "a", "Refunds\n");
    expect(JSON.parse(String(seen[3]!.init!.body))).toEqual({ agent: "a", agent_name: "Refunds" });
    // Cut to 60 and never ending in a space; C1 controls go too (planque refuses both).
    await startApp(fake(200, { grant: { id: "g" } }, seen), BASE, "t1", "s", "notion@1", "a", `${"x".repeat(59)} tail\u0085`);
    expect(JSON.parse(String(seen[4]!.init!.body)).agent_name).toBe("x".repeat(59));
  });

  it("starts a connection for the taf's KIFF agent, and gives back the grant to approve", async () => {
    const seen: { url?: string; init?: RequestInit }[] = [];
    const got = await startApp(fake(200, { grant: { id: "g2", request: { profile: {} } }, needs_key: true }, seen), BASE, "t1", "sess", "holded@1", "agent-refunds");
    expect(seen[0]!.url).toBe("https://planque.test/v1/accounts/t1/catalog/holded%401/grants");
    expect(JSON.parse(String(seen[0]!.init!.body))).toEqual({ agent: "agent-refunds" });
    expect(got).toEqual({ grant: { id: "g2", request: { profile: {} } }, needs_key: true });
  });

  it("lists an entry that takes the owner's login with login: true, on a key entry only", async () => {
    const got = await listApps(fake(200, { entries: [
      { entry: "zendesk@1", vendor: "Zendesk", title: "Zendesk", how: "key", login: true },
      { entry: "holded@1", vendor: "Holded", title: "Holded", how: "key", login: "yes" },
      { entry: "notion@1", vendor: "Notion", title: "Notion", how: "oauth", login: true },
    ] }), BASE, "t1", "s", "");
    expect(Object.fromEntries(got.apps.map((a) => [a.vendor, a.login]))).toEqual({ Zendesk: true, Holded: undefined, Notion: undefined });
  });

  it("sends the owner's login with the grant request when given, and refuses one that isn't one email address", async () => {
    const seen: { url?: string; init?: RequestInit }[] = [];
    await startApp(fake(200, { grant: { id: "g" } }, seen), BASE, "t1", "s", "zendesk@1", "a", "Tickets", "ana.b+desk@shop.example.co");
    expect(JSON.parse(String(seen[0]!.init!.body))).toEqual({ agent: "a", agent_name: "Tickets", login: "ana.b+desk@shop.example.co" });
    // Without one, nothing is added: planque says when an entry needs it.
    await startApp(fake(200, { grant: { id: "g" } }, seen), BASE, "t1", "s", "zendesk@1", "a");
    expect(JSON.parse(String(seen[1]!.init!.body))).toEqual({ agent: "a" });
    for (const bad of ["", "ana", "ana@shop", "ana b@shop.example", "ana@shop.example/token", "ana:x@shop.example", "a@b.example,c@d.example", "ané@shop.example", `${"a".repeat(65)}@shop.example`, `a@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(63)}.${"e".repeat(63)}`]) {
      await expect(startApp(fake(200, { grant: { id: "g" } }, seen), BASE, "t1", "s", "zendesk@1", "a", undefined, bad)).rejects.toMatchObject({ status: 400 });
    }
    expect(seen).toHaveLength(2);
  });

  it("reads planque's hosted browser as offered, never as an app to connect", async () => {
    const got = await listApps(fake(200, { entries: [
      { entry: "browser", vendor: "Websites", title: "Use websites", how: "browser", state: "available" },
      { entry: "notion@1", vendor: "Notion", title: "Notion", how: "oauth", state: "available" },
    ], by_key: true }), BASE, "t1", "s", "");
    expect(got.apps.map((a) => a.entry)).toEqual(["notion@1"]);
    expect(got.browser).toBe(true);
    // An entry that only calls itself "browser" isn't planque's, and isn't listed either: it has no way to connect.
    const other = await listApps(fake(200, { entries: [{ entry: "browser", vendor: "B", title: "B", how: "key2", state: "available" }], by_key: true }), BASE, "t1", "s", "");
    expect(other).toEqual({ apps: [], by_key: true });
  });

  describe("one row per app", () => {
    const app = (entry: string, vendor: string, title: string, more: Partial<CatalogApp> = {}): CatalogApp =>
      ({ entry, vendor, title, name: title, how: "oauth", state: "available", ...more });

    it("names an app by its managed slug or its reviewed vendor, in letters and digits", () => {
      expect(appKey({ entry: "connector:composio:_1password", vendor: "_1password" })).toBe("1password");
      expect(appKey({ entry: "googlecalendar@2", vendor: "Google Calendar" })).toBe("googlecalendar");
      expect(appKey({ entry: "connector:composio:googlecalendar", vendor: "googlecalendar" })).toBe("googlecalendar");
    });

    it("chooses our own registered app when it's set up for the account, else the managed sign-in", () => {
      const own = app("notion@1", "Notion", "Notion", { subtitle: "Pages" });
      const managed = app("connector:p:notion", "notion", "Notion", { icon: "https://x/n.png" });
      const [row] = oneRowPerApp([managed, own]);
      expect(row).toMatchObject({ app: "notion", entry: "notion@1", route: "notion@1", subtitle: "Pages", icon: "https://x/n.png" });
      expect(row!.routes).toEqual([
        { entry: "notion@1", kind: "own", how: "oauth", state: "available", name: "Notion", subtitle: "Pages", holder: "tafs" },
        { entry: "connector:p:notion", kind: "managed", how: "oauth", state: "available", name: "Notion" },
      ]);
      // Our own app that needs setting up first isn't the route: the managed sign-in is, and the row says nothing of setup.
      const unset = oneRowPerApp([{ ...own, state: "needs_setup", words: "Needs setting up first. Ask tafs to enable it." }, managed])[0]!;
      expect(unset).toMatchObject({ entry: "connector:p:notion", state: "available" });
      expect(unset).not.toHaveProperty("words");
      expect(unset.routes.map((r) => r.state)).toEqual(["available", "needs_setup"]);
    });

    it("keeps a connection on the route it was made on, the strongest first, as planque ranks them", () => {
      const own = app("gmail@1", "Gmail", "Gmail");
      const managed = app("connector:p:gmail", "gmail", "Gmail", { state: "connected", grant: "g1" });
      expect(oneRowPerApp([own, managed])[0]).toMatchObject({ entry: "connector:p:gmail", state: "connected", grant: "g1" });
      // Two connections, one signed out: the row is the one to sign in again, never "Connected" (the owner's findings,
      // 18 Dec), and both are listed with their grants.
      const again = { ...own, state: "needs_reconnect" as const, grant: "g0" };
      for (const order of [[again, managed], [managed, again]]) {
        const row = oneRowPerApp(order)[0]!;
        expect(row).toMatchObject({ route: "gmail@1", state: "needs_reconnect", grant: "g0" });
        expect(row.routes.map((r) => [r.entry, r.grant])).toEqual([["gmail@1", "g0"], ["connector:p:gmail", "g1"]]);
      }
      // Between two the same, our own.
      expect(oneRowPerApp([{ ...managed }, { ...own, state: "connected", grant: "g2" }])[0]!.route).toBe("gmail@1");
    });

    // 18 Dec (the owner's findings): two Outlook connections on one route, one signed out, and planque's entry said
    // connected, so the row read "Connected". A live taf's grant to sign in again makes its entry one to sign in again.
    it("makes an entry one to sign in again when a taf's grant on it is, whatever the entry says", () => {
      const outlook = app("connector:p:outlook", "outlook", "Outlook", { state: "connected", grant: "g1" });
      const gmail = app("gmail@1", "Gmail", "Gmail", { state: "connected", grant: "g2" });
      const tafOf = (agent: string) => (agent === "rae" || agent === "max" ? { id: agent, name: agent } : undefined);
      const grants = [
        { id: "g1", entry: "connector:p:outlook", status: "connected", request: { agent: "rae" } },
        { id: "g9", entry: "connector:p:outlook", status: "needs_reconnect", request: { agent: "max" } },
        // A removed taf's grant changes nothing.
        { entry: "gmail@1", status: "needs_reconnect", request: { agent: "gone" } },
      ] as Parameters<typeof signedOutEntries>[1];
      const lifted = signedOutEntries([outlook, gmail], grants, tafOf);
      expect(lifted.map((a) => a.state)).toEqual(["needs_reconnect", "connected"]);
      // Its grant is the signed-out one, max's, never rae's still connected (19 Dec, the Android 200 read-back).
      expect(oneRowPerApp(lifted)[0]).toMatchObject({ app: "outlook", state: "needs_reconnect", grant: "g9" });
      // With the signed-out grant's id unread, the row names no grant: the app opens Connect apps with no sheet.
      const unnamed = signedOutEntries([outlook], grants.map((g) => ({ ...g, id: undefined })), tafOf);
      expect(unnamed[0]).toMatchObject({ state: "needs_reconnect" });
      expect(unnamed[0]!.grant).toBeUndefined();
      // Without the grants read, the entries are planque's.
      expect(signedOutEntries([outlook, gmail], undefined, tafOf)).toEqual([outlook, gmail]);
      // An app an operator has to set up stays so.
      expect(signedOutEntries([{ ...outlook, state: "needs_setup" }], grants, tafOf)[0]!.state).toBe("needs_setup");
    });

    // 28 Dec, by hand: two tafs signed out of Stripe, the row named neither, and Sign in again did nothing at all.
    it("names one connection where several tafs are signed out of an app, and the next once that one is back", () => {
      const stripe = app("connector:p:stripe", "stripe", "Stripe", { state: "connected", grant: "g1" });
      const tafOf = (agent: string) => (agent === "gone" ? undefined : { id: agent, name: agent });
      const of = (id: string, agent: string, status = "needs_reconnect") => ({ id, entry: "connector:p:stripe", status, request: { agent } });
      type Grants = Parameters<typeof signedOutEntries>[1];
      const row = (a: CatalogApp, ...grants: object[]) => signedOutEntries([a], grants as Grants, tafOf)[0]!;
      const works = of("g1", "rae", "connected"), removed = of("g0", "gone");
      const [two, three, four] = [of("g2", "max"), of("g3", "ana"), of("g4", "leo")];
      expect(row(stripe, works, removed, three, two)).toMatchObject({ state: "needs_reconnect", grant: "g2" });
      expect(row(stripe, works, removed, two, three)).toMatchObject({ grant: "g2" });
      // One by one, each is named in its turn, never one that works and never a removed taf's.
      expect(row(stripe, works, four, three, two)).toMatchObject({ grant: "g2" });
      expect(row(stripe, works, four, three, { ...two, status: "connected" })).toMatchObject({ grant: "g3" });
      expect(row(stripe, works, four, { ...three, status: "connected" }, { ...two, status: "connected" })).toMatchObject({ grant: "g4" });
      expect(row(stripe, works, removed)).toEqual(stripe);
      // With nothing connected planque names one itself: it stands where it's a taf's, and gives way where it's a removed one's.
      expect(row({ ...stripe, state: "needs_reconnect", grant: "g3" }, two, three)).toMatchObject({ state: "needs_reconnect", grant: "g3" });
      expect(row({ ...stripe, state: "needs_reconnect", grant: "g0" }, removed, three, two)).toMatchObject({ grant: "g2" });
      // On an account of several people, one whose taf this person manages comes before one that only somebody else may sign in for.
      const mine = (...ids: string[]) => signedOutEntries([{ ...stripe, state: "needs_reconnect", grant: "g2" }], [two, three, four] as Grants, tafOf, (agent) => ids.includes(agent))[0]!.grant;
      expect(mine("leo")).toBe("g4");
      expect(mine("max", "leo")).toBe("g2");
      expect(mine()).toBe("g2");
      // One whose id wasn't read is passed over for one that has it.
      expect(row(stripe, { ...two, id: undefined }, three)).toMatchObject({ grant: "g3" });
    });

    it("offers a sign-in first, before a key, whether or not a check proved the key", () => {
      const key = app("github-key@1", "GitHub", "GitHub", { how: "key" });
      const signIn = app("github@2", "GitHub", "GitHub");
      expect(oneRowPerApp([key, signIn])[0]!.route).toBe("github@2");
      const provedKey = { ...key, proved: { at: "2026-12-01T00:00:00Z", how: "key" as const } };
      expect(oneRowPerApp([provedKey, signIn])[0]!.route).toBe("github@2");
      // Our own key before a managed sign-in once did: the sign-in leads now, and the key is under it.
      const managed = app("connector:composio:github", "github", "GitHub");
      const ownKey = app("github@1", "GitHub", "GitHub", { how: "key" });
      expect(oneRowPerApp([ownKey, managed])[0]!.routes.map((r) => [r.entry, r.how])).toEqual([["connector:composio:github", "oauth"], ["github@1", "key"]]);
      // A connection the account has keeps its route: a connected key stays the row's route.
      expect(oneRowPerApp([{ ...ownKey, state: "connected", grant: "gk" }, managed])[0]!.route).toBe("github@1");
    });

    it("names who keeps each route's sign-in or key: tafs on our own, the provider on a managed one, nobody on a guess", () => {
      expect(routeHolder("github@1")).toBe("tafs");
      expect(routeHolder("connector:composio:github")).toBe("Composio");
      expect(routeHolder("connector:someone:github")).toBeUndefined();
      const row = oneRowPerApp([app("connector:composio:gmail", "gmail", "Gmail"), app("gmail@1", "Gmail", "Gmail")])[0]!;
      expect(row.routes.map((r) => r.holder)).toEqual(["tafs", "Composio"]);
    });

    it("lists an app's connections under the tafs they're for, by name, each with its route's holder", () => {
      const row = oneRowPerApp([app("connector:composio:gmail", "gmail", "Gmail", { state: "connected", grant: "g1" }), app("gmail@1", "Gmail", "Gmail")])[0]!;
      const tafs: Record<string, { id: string; name: string }> = { a1: { id: "t1", name: "Inbox" }, a2: { id: "t2", name: "Follow-ups" } };
      const grant = (id: string, agent: string, more: Record<string, unknown> = {}) =>
        ({ id, entry: "connector:composio:gmail", status: "connected", status_words: "Working", custody: "provider" as const, provider: "composio", request: { agent }, ...more });
      const got = appConnections(row, [
        grant("g1", "a1", { account_name: "  ana@acme.example ", since: "2026-11-20" }),
        grant("g2", "a2", { account_name: "sales@acme.example", since: "2026-11-21" }),
        grant("g3", "a2", { entry: "gmail@1", custody: "planque", provider: undefined, since: "2026-11-02" }),
        grant("g4", "hidden"), // a taf this person can't see: never named
        grant("g5", "a1", { status: "disconnected" }), // no live connection
        grant("g6", "a1", { entry: "notion@1" }), // another app's
      ], (agent) => tafs[agent]);
      expect(got).toEqual([
        { grant: "g3", taf: { id: "t2", name: "Follow-ups" }, route: { entry: "gmail@1", how: "oauth", holder: "tafs" }, health: { status: "connected", words: "Working" }, since: "2026-11-02" },
        { grant: "g2", taf: { id: "t2", name: "Follow-ups" }, account: "sales@acme.example", route: { entry: "connector:composio:gmail", how: "oauth", holder: "Composio" }, health: { status: "connected", words: "Working" }, since: "2026-11-21" },
        { grant: "g1", taf: { id: "t1", name: "Inbox" }, account: "ana@acme.example", route: { entry: "connector:composio:gmail", how: "oauth", holder: "Composio" }, health: { status: "connected", words: "Working" }, since: "2026-11-20" },
      ]);
      // A provider the data doesn't name keeps no holder, and a malformed day isn't passed on.
      const [odd] = appConnections(row, [grant("g7", "a1", { provider: "other", since: "20 Nov" })], (agent) => tafs[agent]);
      expect(odd!.route).not.toHaveProperty("holder");
      expect(odd).not.toHaveProperty("since");
      // A sign-in in the owner's own Chrome is kept by that Chrome alone: no holder, never the route's ("tafs" here).
      const [own] = appConnections(row, [grant("g8", "a1", { entry: "gmail@1", custody: "chrome", provider: undefined })], (agent) => tafs[agent]);
      expect(own!.route).not.toHaveProperty("holder");
    });

    it("keeps a direct Stripe connection on a later page that brings a managed Stripe connection too", () => {
      // planque lists its own Stripe on every page, as its reviewed entries: page 1 has it alone, a later page beside the
      // managed Stripe the account also connected. Both pages' rows keep the direct connection's route, so an app that
      // puts the later page's row in the earlier one's place never loses it.
      const direct = app("stripe", "Stripe", "Stripe", { state: "connected", grant: "g-direct" });
      const managed = app("connector:p:stripe", "stripe", "Stripe", { state: "connected", grant: "g-managed" });
      const page1 = oneRowPerApp([direct])[0]!;
      const page2 = oneRowPerApp([managed, direct])[0]!;
      for (const row of [page1, page2]) expect(row).toMatchObject({ app: "stripe", entry: "stripe", route: "stripe", state: "connected", grant: "g-direct" });
      expect(page2.routes.map((r) => [r.entry, r.kind, r.grant])).toEqual([["stripe", "own", "g-direct"], ["connector:p:stripe", "managed", "g-managed"]]);
    });

    it("keeps the page's order, each row where its app first stood, and leaves an app with one route as it was", () => {
      const rows = oneRowPerApp([app("connector:p:slack", "slack", "Slack"), app("notion@1", "Notion", "Notion"), app("connector:p:notion", "notion", "Notion")]);
      expect(rows.map((r) => [r.app, r.route, r.routes.length])).toEqual([["slack", "connector:p:slack", 1], ["notion", "notion@1", 2]]);
    });
  });

  it("says what went wrong in words, never planque's own", async () => {
    await expect(startApp(fake(404, "nope"), BASE, "t1", "s", "x@1", "a")).rejects.toMatchObject({ status: 404 });
    await expect(listApps(fake(403, "{}"), BASE, "t1", "s", "")).rejects.toMatchObject({ status: 403 });
    await expect(listApps(fake(500, "boom"), BASE, "t1", "s", "")).rejects.toBeInstanceOf(ConnectError);
    await expect(startApp(fake(200, {}), BASE, "t1", "s", "x@1", "a")).rejects.toMatchObject({ status: 502 });
    await expect(startApp(fake(200, {}), BASE, "t1", "s", "a/b", "a")).rejects.toMatchObject({ status: 404 });
  });
});
