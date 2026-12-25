import { describe, expect, it } from "vitest";
import { attachWhys, trialWouldAsk, keptCoachGuard, refusalCode, connectsRefused, failedStep, foldRetried, keyAppsIn, lacksAccess, refusalKind, shownWhy, stepWords, Steps, takeRefused, vendorName, whyOf } from "../src/cloud/steps.js";
import { FULL_LANGUAGES, LANGUAGES, wordsIn } from "../src/cloud/words/index.js";

describe("what Coach is doing, in a few words (kiff/tafs#214)", () => {
  it("names a vendor from its server's host, and none from a cloud's own URL", () => {
    expect(vendorName("https://mcp.stripe.com/v1")).toBe("Stripe");
    expect(vendorName("https://mcp.linear.app/sse")).toBe("Linear");
    expect(vendorName("https://abc123.lambda-url.eu-west-1.on.aws/mcp")).toBe("");
    expect(vendorName("https://10.0.0.1/mcp")).toBe("");
    expect(vendorName("not a url")).toBe("");
    expect(vendorName(undefined)).toBe("");
  });

  it("says each step, and the vendor once a request's grant is known", () => {
    const s = new Steps();
    expect(s.call("planque", { action: "request", server: "https://mcp.stripe.com" }, "c1")).toBe("Preparing the connection to Stripe…");
    s.result("c1", "grant grt_Stripe01 pending");
    expect(s.call("planque", { action: "status", grant: "grt_Stripe01" })).toBe("Checking your Stripe connection…");
    expect(s.call("planque", { action: "read", grant: "grt_Stripe01" })).toBe("Reading from your Stripe account…");
    expect(s.call("planque", { action: "status", grant: "grt_Unknown1" })).toBe("Checking your connection…");
    expect(s.call("planque", { action: "request", server: "https://mcp.stripe.com", tools: [{}] })).toBe("Preparing Stripe's tools for your approval…");
    expect(s.call("planque", { action: "grants" })).toBe("Looking up your connections…");
    expect(s.call("kiff_draft", { action: "submit" })).toBe("Drafting the Card…");
    expect(s.call("kiff_card", { agent: "a" })).toBe("Reading the taf's Card…");
    expect(s.call("taf_task", {})).toBe("Handing the task over…");
    expect(s.call("show", {})).toBe("Showing you a card…");
    expect(s.call("create_refund", null)).toBeUndefined();
  });

  it("says a taf's tool through KIFF by KIFF's title for it, and an own tool by what it does; never a tool's name", () => {
    const titles = new Map([["list_charges_ijkp", "List your charges"], ["refund_charge", "Refund a charge"]]);
    const s = new Steps(titles);
    expect(s.call("list_charges_ijkp", { limit: 10 })).toBe("List your charges…");
    expect(s.call("refund_charge", { charge: "ch_1" })).toBe("Refund a charge…");
    expect(s.call("get_charge_ijkp", {})).toBeUndefined(); // no title: no words, never its name
    expect(s.call("memory", {})).toBe("Going through its notes…");
    expect(s.call("workspace", {})).toBe("Working in its workspace…");
    // A finished run's steps: the same words, without the "…".
    expect(stepWords("list_charges_ijkp", titles)).toBe("List your charges");
    expect(stepWords("planque")).toBe("Working on the connection");
    expect(stepWords("kiff_draft")).toBe("Drafting the Card");
    expect(stepWords("show")).toBe("Showing you a card");
    expect(stepWords("get_charge_ijkp", titles)).toBeUndefined();
  });
});

describe("why a step failed, in the owner's words (kiff/tafs#476, gap 9)", () => {
  it("keeps the first line's words and drops a service's prefix, ids, codes and hashes", () => {
    expect(whyOf("planque answered 403: Google Sheets refused the write: the sheet was renamed.\nstack…")).toBe("Google Sheets refused the write: the sheet was renamed.");
    expect(whyOf("KIFF answered 409: the grant grt_Abc123xyz is revoked (code grant_revoked)")).toBe("the grant it is revoked");
    expect(whyOf("Stripe refused ch_1AbCdEfGhIjKlMnOp: the charge is already refunded (grant grt_Abc123xyz, code already_refunded).")).toBe("Stripe refused it: the charge is already refunded.");
    expect(whyOf("ord_secret not found")).toBe("not found");
    expect(whyOf("the owner's Chrome refused the step as not planque's, expired or malformed")).toBe("the owner's Chrome refused the step as not KIFF's, expired or malformed");
    expect(whyOf("Planque’s answer came late")).toBe("KIFF's answer came late");
    expect(whyOf("  \n\nThe customer has no email on file.")).toBe("The customer has no email on file.");
    expect(whyOf("0123456789abcdef0123 ch_1AbCdEfGhIjKlMnOp")).toBeUndefined();
    expect(whyOf("ch_1AbCdEfGhIjKlMnOp")).toBeUndefined();
    expect(whyOf("")).toBeUndefined();
    expect(whyOf(undefined)).toBeUndefined();
    expect(whyOf({ error: "x" })).toBeUndefined();
    const long = whyOf(`The provider said no because ${"the limit is reached and ".repeat(20)}`)!;
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long.endsWith("…")).toBe(true);
    expect(long).not.toMatch(/\s…$/);
    // A long refusal ends with its sentence, whole, and the relay's "Refused by planque:" goes (the hand-over test, 23 Nov:
    // "Refused by: in the owner's Chrome … it or it or the page …" cut mid-word).
    const refused = whyOf("Refused by planque: in the owner's Chrome a taf opens only a listed site's start page, or the page or one of the links its latest read gave, exactly as given; this address is neither. Open the site's start page, or the page as the latest read named it. Nothing was sent.")!;
    expect(refused).toBe("in the owner's Chrome a taf opens only a listed site's start page, or the page or one of the links its latest read gave, exactly as given.");
    expect(whyOf("Refused by planque: the page isn't the read named: read it again first. Nothing was sent.")).toBe("the page isn't the read named: read it again first. Nothing was sent.");
    // A purchase run's pay step (try 3, 15 Dec): KIFF's refusal has its why before a colon and its next step after it,
    // with no full stop in between, so the line was cut mid-clause at "…ask…". It ends with the why, whole.
    const pay = whyOf("Refused by KIFF (refused: purchase_needs_way). Nothing was sent to the tool. KIFF said: this Card doesn't let this agent pay with a card made just for this order on the shop's page: ask the owner which way to pay, among card_on_page, shop_page; nothing was bought")!;
    expect(pay).toBe("Refused by KIFF. Nothing was sent to the tool. KIFF said: this Card doesn't let this agent pay with a card made just for this order on the shop's page.");
    // Only a colon with a space after it ends a clause: a time's colon ("17:30") never does, so a long reason with one and
    // no stop is cut at a word, never at "…closed at 17.".
    const time = whyOf("The shop answered that the order can't be placed now because its last pickup slot closed at 17:30 and the next opens tomorrow morning, so nothing was bought or held")!;
    expect(time).toBe("The shop answered that the order can't be placed now because its last pickup slot closed at 17:30 and the next opens tomorrow morning, so nothing was bought…");
  });

  it("never leaves KIFF's outcome label once its codes are gone: no \"(blocked:)\" in front of a person", () => {
    const limit = "Refused by KIFF (blocked: mandate_limit_reached). Nothing was sent to the tool. Next: This call would go over what is left on the Card for its period. Ask the account owner to raise the limit, or call again with a new kiff_operation_id once the period has room.";
    const line = whyOf(limit)!;
    expect(line.startsWith("Refused by KIFF. Nothing was sent to the tool.")).toBe(true);
    expect(line).not.toMatch(/\(|blocked|mandate/);
    expect(whyOf("Refused by KIFF (refused: no_mandate_issued, plan_limit_reached).")).toBe("Refused by KIFF.");
    // A bracket of words stays: only a lone label left with its colon goes.
    expect(whyOf("The sheet (Refunds 2026: tab one) was renamed.")).toBe("The sheet (Refunds 2026: tab one) was renamed.");
  });

  it("leaves nothing that could be a secret or a person's own in the line (a review's probe): a table", () => {
    const cases: Array<[string, string | undefined]> = [
      ["Stripe refused the key sk_live_0123456789abcdefXYZ: no such account", "Stripe refused the key it: no such account"],
      ["Unauthorized: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc123DEF456 was rejected", "Unauthorized: it was rejected"],
      ["Basic dXNlcjpwYXNzd29yZA== isn't accepted here", "it isn't accepted here"],
      ["The sheet at https://docs.example.com/sheets/1AbC?token=s3cr3tT0k3n was not found", "The sheet at it was not found"],
      ["Slack answered 401 for xoxb-123456789012-abcdefghijkl", "Slack answered 401 for it"],
      ["AWS refused the key id AKIAIOSFODNN7EXAMPLE", "AWS refused the key id it"],
      ["No order 123e4567-e89b-12d3-a456-426614174000 on this account", "No order it on this account"],
      ["Operation op-7f3a9c2e-4b1d-4e8f-9a2b-1c3d5e7f9a1b failed upstream", "Operation it failed upstream"],
      ["The card 4242 4242 4242 4242 was declined", "The card it was declined"],
      ["The customer ana.lopez+shop@example.co.uk has no open invoice", "The customer it has no open invoice"],
      ["planque answered 502: the vendor behind planque timed out", "the vendor behind timed out"],
      ["The charge ch_1AbCdEfGhIjKlMnOp is already refunded", "The charge it is already refunded"],
      ["Rate limited: try again in 30 seconds", "Rate limited: try again in 30 seconds"],
      // The thing an id named stays, in words; the id goes, quoted or not (the step list read "No such: 'it'").
      ["No such payment_intent: 'pi_3QabcDEF1234567890xyz'", "No such payment intent"],
      ["No such customer: 'cus_Qabc123def456'", "No such customer"],
      ["No such payment_method: pm_1AbCdEfGhIjKlMnOp; a similar object exists in live mode", "No such payment method; a similar object exists in live mode"],
      ["Invalid payment_method: \"pm_1AbCdEfGhIjKlMnOp\"", "Invalid payment method: it"],
      ["The card was declined (code card_declined, decline_code insufficient_funds)", "The card was declined"],
      ["sk_live_0123456789abcdefXYZ", undefined],
    ];
    for (const [text, want] of cases) expect(whyOf(text), text).toBe(want);
  });

  it("marks a failed step, with its reason only when there is one", () => {
    expect(failedStep("The sheet was renamed.")).toEqual({ failed: true, why: "The sheet was renamed." });
    expect(failedStep("grt_Abc123xyz")).toEqual({ failed: true });
  });

  it("reads a step Coach wrote wrong and sent again as not made on every read, never failed", () => {
    const whys = [{ call: "c1", tool: "planque", why: "Coach couldn't connect Gmail yet", not_made: true as const }];
    expect(attachWhys([{ tool: "planque", error: true as const }], whys)).toEqual([{ tool: "planque", not_made: true }]);
    // A run kept before the pattern joined coachGuard has no not_made, but its kept refusal reads the same on every read.
    const old19Nov = [{ call: "c1", tool: "planque", why: "Coach couldn't connect the app yet", refusal: "tools names the entry's own tools, each once: PIPEDRIVE_GET_ALL_LEADS isn't one; it has getPersons, getPerson" }];
    expect(attachWhys([{ tool: "planque", error: true as const }], old19Nov)).toEqual([{ tool: "planque", not_made: true }]);
    // A real failure kept the same way stays one.
    const real = [{ call: "c1", tool: "planque", why: "Coach couldn't connect the app yet", refusal: "the vendor answered 401: the key was revoked" }];
    expect(attachWhys([{ tool: "planque", error: true as const }], real)).toEqual([{ tool: "planque", error: true, failed: true, why: "Coach couldn't connect the app yet" }]);
     // A step kept since coachGuard went by codes says not_made itself: a refusal it kept as failed stays failed on every read,
    // even when its words read like one of Coach's (a vendor can write anything).
    const since = [{ call: "c1", tool: "planque", why: "Coach couldn't connect the app yet", refusal: "read the app's tool catalog before selecting this action", v: 2 as const }];
    expect(attachWhys([{ tool: "planque", error: true as const }], since)).toEqual([{ tool: "planque", error: true, failed: true, why: "Coach couldn't connect the app yet" }]);
    const sinceNotMade = [{ call: "c1", tool: "planque", why: "Coach couldn't connect the app yet", not_made: true as const, v: 2 as const }];
    expect(attachWhys([{ tool: "planque", error: true as const }], sinceNotMade)).toEqual([{ tool: "planque", not_made: true }]);
  });

  it("reads Coach's own card refused as written as not made, a run kept before this included, and other tools' failures as failed", () => {
    // Customer zero, 2 Dec: the result card sent with taf.job, refused, and sent again 2 s later. Its turn kept no reason.
    expect(attachWhys([{ tool: "show", error: true as const }, { tool: "show" }], [])).toEqual([{ tool: "show", not_made: true }, { tool: "show" }]);
    const kept = [{ call: "c1", tool: "show", why: "a new taf carries the job you drafted with the owner; leave taf.job out", not_made: true as const }];
    expect(attachWhys([{ tool: "show", error: true as const }], kept)).toEqual([{ tool: "show", not_made: true }]);
    expect(attachWhys([{ tool: "gmail_send", error: true as const }], [])).toEqual([{ tool: "gmail_send", error: true, failed: true }]);
  });

  it("reads a connection request refused for naming no way to connect as not made, never a sign-in that didn't finish", () => {
    // 2 Dec, a taf with no app: Coach asked with a name alone, and the connection tool refused it before asking anything.
    const refusal = "request needs one of server (an MCP server), api (a REST vendor by its key), entry (an app from search, such as connector:composio:gmail) or reuse (a connected grant whose sign-in to use), not two, and either name (a new taf's agent) or agent (an id already made); and tools, unless you connect first or name an entry";
    expect(keptCoachGuard(refusal)).toBe(true);
    // The connection tool's own words for the same request since it names the taf with no app, kept shortened as well.
    const noApp = "Nothing was sent: a taf with no app needs no connection, so never request one for it. Draft it with kiff_draft submit {agent_id: \"follow-ups-k7q3x9xz\", label, no_tools: true, cards: []} and show an approval with its draft alone. A taf that calls an app requests it with one of server, api, entry or reuse.";
    expect(keptCoachGuard(noApp)).toBe(true);
    expect(keptCoachGuard(whyOf(noApp))).toBe(true);
    const s = new Steps();
    s.call("planque", { action: "request", name: "follow-ups" }, "c1");
    expect(s.connectionRefusal("c1", refusal, "coach_request")).toBeUndefined();
    // A run kept before this, with the reason as it was kept (whyOf's): not made on every read, and no refused notice.
    const kept = [{ call: "c1", tool: "planque", why: "Coach couldn't connect the app yet", refusal: whyOf(refusal)!,
      refused: { vendor: "", next: "Next: ask Coach to sign in again, or to use another app.", reason: "The sign-in didn't finish." } }];
    expect(takeRefused(attachWhys([{ tool: "planque", error: true as const }, { tool: "show" }], kept))).toEqual({ steps: [{ tool: "planque", not_made: true }, { tool: "show" }] });
  });

  it("gives the thread's failed steps their reasons, each to the first failed step of its tool, in order", () => {
    const whys = [{ call: "c1", tool: "get_order", why: "Not found." }, { call: "c3", tool: "get_order", why: "Timed out." }];
    const steps = [{ tool: "get_order", error: true as const }, { tool: "get_order" }, { tool: "get_order", error: true as const }, { tool: "create_refund", error: true as const }];
    expect(attachWhys(steps, whys)).toEqual([
      { tool: "get_order", error: true, failed: true, why: "Not found." },
      { tool: "get_order" },
      { tool: "get_order", error: true, failed: true, why: "Timed out." },
      { tool: "create_refund", error: true, failed: true },
    ]);
    expect(whys).toEqual([]); // consumed: a run's parts share one list
  });

  it("lifts a refused connection off the steps onto its message, the last one not connected since, before a retry folds it", () => {
    const refused = (vendor: string) => ({ vendor, reason: "Why: managed sign-in isn't set up", next: `Next: ask Coach to connect ${vendor} with its key instead, or to use another app.` });
    const whys = [
      { call: "c1", tool: "planque", why: "Coach couldn't connect Shippo yet", refused: refused("Shippo"), resolved: true as const },
      { call: "c2", tool: "planque", why: "Coach couldn't connect GitHub yet", refused: refused("GitHub") },
      { call: "c3", tool: "get_order", why: "Not found." },
    ];
    const steps = [
      { tool: "planque", error: true as const, inputHash: "a" }, { tool: "planque", error: true as const, inputHash: "b" },
      { tool: "planque", inputHash: "c" }, { tool: "get_order", error: true as const },
    ];
    const { steps: left, refused: said } = takeRefused(attachWhys(steps, whys));
    // GitHub's, not connected since; Shippo's was, so it isn't said. The step's words, the reason, what to do next.
    expect(said).toEqual({ words: "Coach couldn't connect GitHub yet", why: "Why: managed sign-in isn't set up", next: "Next: ask Coach to connect GitHub with its key instead, or to use another app." });
    // The steps keep their own words and no lines; the later read still folds the refused tries away.
    expect(left.every((s) => !("refused" in s))).toBe(true);
    expect(foldRetried(left)).toEqual([{ tool: "planque", inputHash: "c" }, { tool: "get_order", error: true, failed: true, why: "Not found." }]);
    // Nothing refused: nothing said. A server that said nothing readable: no reason line, still what to do next.
    expect(takeRefused(attachWhys([{ tool: "get_order", error: true as const }], [{ call: "c1", tool: "get_order", why: "Not found." }])).refused).toBeUndefined();
    const bare = takeRefused(attachWhys([{ tool: "planque", error: true as const }], [{ call: "c1", tool: "planque", why: "Coach couldn't connect the app yet",
      refused: { vendor: "", next: "Next: ask Coach to connect it with its key instead, or to use another app." } }]));
    expect(bare.refused).toEqual({ words: "Coach couldn't connect the app yet", next: "Next: ask Coach to connect it with its key instead, or to use another app." });
  });

  // A third party writes the description the connection server quotes: what the person reads in tafs's voice
  // names no host and no number to call (the refusal's line).
  it("shows the person the server's reason with no host name or phone number in it, and Coach keeps whyOf's", () => {
    const cases: Array<[string, string | undefined]> = [
      ["reference #/components/schemas/To finish, paste your key at keys-help.example names nothing", "reference #/components/schemas/To finish, paste your key at it names nothing"],
      ["planque answered 403: Your account is locked. Call +33 1 23 45 67 89 or visit support-desk.example", "Your account is locked. Call it or visit it"],
      ["operation Open evil.example/fix and sign in again is secured by a scheme it can't use", "operation Open it and sign in again is secured by a scheme it can't use"],
      ["the description at https://x.example/o.json?token=abc names no servers", "the description at it names no servers"],
      ["managed sign-in isn't set up for this app", "managed sign-in isn't set up for this app"],
      ["evil.example", undefined],
    ];
    for (const [text, want] of cases) expect(shownWhy(text), text).toBe(want);
    // Coach's own copy is whyOf's, unchanged: a host name stays for Coach to read as data.
    expect(whyOf("visit support-desk.example")).toBe("visit support-desk.example");
  });

  it("clears a refusal only for what went through: the same server or grant, or a known vendor's name, never two unknown names", () => {
    expect(connectsRefused({ vendor: "", key: "https://a.example/o.json" }, { vendor: "", key: "https://b.example/o.json" })).toBe(false);
    expect(connectsRefused({ vendor: "", key: "https://a.example/o.json" }, { vendor: "", key: "https://a.example/o.json" })).toBe(true);
    expect(connectsRefused({ vendor: "" }, { vendor: "" })).toBe(false);
    // A status read on Stripe's grant refused, then a new Stripe request through: the same app, by its known name.
    expect(connectsRefused({ vendor: "Stripe", key: "grt_1" }, { vendor: "Stripe", key: "https://mcp.stripe.com/v1" })).toBe(true);
    expect(connectsRefused({ vendor: "Stripe" }, { vendor: "GitHub", key: "https://thirdparty.github.com/openapi.json" })).toBe(false);
  });

  it("folds a failed call into a real retry only: the same tool with the same input digest", () => {
    const steps = [
      { tool: "version_install", error: true as const, inputHash: "d1" },
      { tool: "get_order", inputHash: "o1" },
      { tool: "version_install", inputHash: "d1" },
      { tool: "create_refund", error: true as const, inputHash: "r1" },
    ];
    // The retried install is done; the refund's failure stands, since nothing retried it.
    expect(foldRetried(steps)).toEqual([{ tool: "get_order", inputHash: "o1" }, { tool: "version_install", inputHash: "d1" }, { tool: "create_refund", error: true, inputHash: "r1" }]);
    // A later call of the same tool with other input is other work: A's failure stays (a review's case).
    // Coach's connection request, corrected after the connection server refused its shape (other input), and
    // then through: the refused tries aren't shown. One it gave up on, with nothing through after it, stays.
    expect(foldRetried([{ tool: "planque", error: true as const, inputHash: "a" }, { tool: "planque", error: true as const, inputHash: "b" }, { tool: "planque", inputHash: "c" }]))
      .toEqual([{ tool: "planque", inputHash: "c" }]);
    expect(foldRetried([{ tool: "planque", inputHash: "c" }, { tool: "planque", error: true as const, inputHash: "d" }]))
      .toEqual([{ tool: "planque", inputHash: "c" }, { tool: "planque", error: true, inputHash: "d" }]);
    expect(foldRetried([{ tool: "send_reminder", error: true as const, inputHash: "A" }, { tool: "send_reminder", inputHash: "B" }]))
      .toEqual([{ tool: "send_reminder", error: true, inputHash: "A" }, { tool: "send_reminder", inputHash: "B" }]);
    // A retry that failed again: one failure, the last.
    expect(foldRetried([{ tool: "a", error: true as const, inputHash: "x" }, { tool: "a", error: true as const, inputHash: "x" }])).toEqual([{ tool: "a", error: true, inputHash: "x" }]);
    // No digest (a record from before kiff/agents wrote one): nothing folds.
    expect(foldRetried([{ tool: "a", error: true as const }, { tool: "a" }])).toEqual([{ tool: "a", error: true }, { tool: "a" }]);
  });
});

describe("Coach's steps in the person's language", () => {
  it("writes each step in the language asked for, with the vendor and KIFF's title written in", () => {
    const pl = new Steps(new Map([["refund_k3f9", "Refund a payment"]]), "pl");
    expect(pl.call("show", {})).toBe("Coś Ci pokazuję…");
    expect(pl.call("planque", { action: "request", server: "https://mcp.stripe.com/mcp", tools: ["x"] }, "c1")).toBe("Przygotowuję narzędzia Stripe do Twojego zatwierdzenia…");
    expect(pl.call("kiff_draft", {})).toBe("Przygotowuję Card…");
    // A tool KIFF titles keeps the vendor's title, as it is.
    expect(pl.call("refund_k3f9", {})).toBe("Refund a payment…");
    expect(new Steps(new Map(), "fr").call("planque", { action: "status" })).toBe("Je vérifie votre connexion…");
    expect(stepWords("taf_pause", new Map(), "de")).toBe("Ich pausiere den taf");
  });

  it("has a line for every one of Coach's tools in every language, never English outside English", () => {
    const tools = ["show", "taf_results", "memory", "workspace", "kiff_draft", "kiff_card", "kiff_pending", "tafs_state", "taf_run", "taf_check",
      "taf_estimate", "taf_offering", "taf_task", "run_stop", "taf_pause", "version_try", "version_install", "work_out"];
    for (const lang of FULL_LANGUAGES) {
      for (const tool of tools) {
        const line = new Steps(new Map(), lang).call(tool, {});
        expect(line, `${lang} ${tool}`).toBeTruthy();
        if (lang !== "en") expect(line, `${lang} ${tool}`).not.toBe(new Steps(new Map(), "en").call(tool, {}));
      }
    }
  });
});

describe("a connection signed in after a refusal clears it", () => {
  it("is cleared by any connection call whose answer shows it signed in or connected, never by one showing it failed", () => {
    const s = new Steps();
    s.call("planque", { action: "request", server: "https://sheets.googleapis.com/mcp" }, "c1");
    s.call("planque", { action: "status", grant: "g1" }, "c2");
    s.call("planque", { action: "status", grant: "g1" }, "c3");
    s.call("web_read", {}, "c4");
    expect(s.connectedBy("c2", '{"id":"g1","status":"listed"}')).toEqual({ key: "g1", vendor: "" });
    expect(s.connectedBy("c3", '{"id":"g1","status":"failed"}')).toBeUndefined();
    expect(s.connectedBy("c1", '{"id":"g1","status":"signed_in"}')?.key).toBe("https://sheets.googleapis.com/mcp");
    expect(s.connectedBy("c4", '{"status":"connected"}')).toBeUndefined();
  });
});

describe("Coach's own reads not set up after a connection that worked (15 Nov, Stripe)", () => {
  // KIFF's gateway, when it holds no Card for the reads Coach makes as itself while it sets up.
  const noCard = "Refused by KIFF (refused: no_mandate_issued). Nothing was sent to the tool. Next: No Card covers this tool for this agent. Ask the account owner to issue one, then call again with a new kiff_operation_id.";
  it("leaves them to Coach: nothing of it is said to the person, never a sign-in", () => {
    const s = new Steps();
    s.call("planque", { action: "request", server: "https://mcp.stripe.com" }, "c1");
    s.result("c1", JSON.stringify({ id: "grt_Stripe123456", status: "signed_in" }));
    s.call("planque", { action: "read", grant: "grt_Stripe123456", tool: "list_customers", arguments: {} }, "c2");
    // KIFF's four codes for it: no Card, one that doesn't cover the read, one past its week, and a read held closed.
    for (const why of [noCard, "Refused by KIFF (refused: mandate_not_covered).", "Refused by KIFF (refused: mandate_expired). Nothing was sent to the tool.",
      "Refused by KIFF (refused: mandate_category_closed)."]) {
      expect(s.coachs("c2", why), why).toBe(true);
      expect(s.connectionRefusal("c2", why), why).toBeUndefined();
    }
  });
  it("leaves every other refusal as it was: a read refused otherwise, or another call refused for no Card", () => {
    const s = new Steps();
    s.call("planque", { action: "read", grant: "grt_x", tool: "list_customers" }, "c1");
    expect(s.connectionWhy("c1", "the sign-in was left", "signed_out")).toBe("Coach couldn't connect the app yet");
    expect(s.connectionRefusal("c1", "the sign-in was left", "signed_out")?.next).toBe("Next: ask Coach to sign in again, or to use another app.");
    s.call("planque", { action: "tools", grant: "grt_x" }, "c2");
    expect(s.coachs("c1", "the sign-in was left", "signed_out")).toBe(false);
    // Another call's refusal over a Card names nothing the person can do about their app: Coach's too, never "sign in again".
    expect(s.coachs("c2", noCard)).toBe(true);
    expect(s.coachs("c3", noCard)).toBe(false); // not a connection call
  });
});

describe("a refused connection's way forward (go-to-market job 3, 13 Nov)", () => {
  it("offers a key only for an app planque listed with one, and keeps Coach's own step guards from the person", () => {
    const s = new Steps();
    // LinkedIn by a managed sign-in, no key anywhere: sign in again, never "its key instead".
    s.call("planque", { action: "request", server: "https://api.linkedin.com/mcp" }, "c1");
    expect(s.connectionRefusal("c1", "the sign-in was left", "signed_out")?.next).toBe("Next: ask Coach to sign in to Linkedin again, or to use another app.");
    // A scope or permission the connection lacks: signing in again gives the same, so what the app can do instead.
    expect(s.connectionRefusal("c1", "LinkedIn refused it (it answered 403): You don't have permission to access organization ACLs. Ensure you have the scope.")?.next).toBe("Next: ask Coach what Linkedin can do instead, or to use another app.");
    // An app planque listed with a key path in this chat: its key is offered.
    s.call("planque", { action: "search", q: "invoices" }, "c2");
    s.result("c2", JSON.stringify({ apps: [{ entry: "github@2", vendor: "GitHub", title: "GitHub", how: "key" }] }));
    s.call("planque", { action: "request", server: "https://mcp.github.com" }, "c3");
    expect(s.connectionRefusal("c3", "managed sign-in isn't set up", "signed_out")?.next).toBe("Next: ask Coach to connect Github with its key instead, or to use another app.");
    // A request written wrong: Coach writes it again, and the person is told nothing.
    s.call("planque", { action: "request", api: { url: "https://api.example.org/openapi.json" } }, "c4");
    expect(s.connectionRefusal("c4", "the body must be a JSON object")).toBeUndefined();
    // A guard on the order of Coach's own steps: nothing for the person, no words and no way forward.
    s.call("planque", { action: "tools", grant: "grt_abc123" }, "c5");
    expect(s.connectionRefusal("c5", "read the app's tool catalog before selecting this action", "coach_request")).toBeUndefined();
    expect(keptCoachGuard("read the app's tool catalog before selecting this action")).toBe(true);
    expect(keptCoachGuard("planque answered 409: this grant was asked for with its tools at once, so it takes no more: ask one new request naming every tool the job needs, its writes too, with the taf's Card drafted in the same approval, never a request for one tool alone")).toBe(true);
    expect(keptCoachGuard("planque answered 409: only a listed or connected grant takes tools; this one is failed")).toBe(false);
    expect(keptCoachGuard("403: missing the organization scope")).toBe(false);
    // Planque's live refusals of how Coach asked (19 Nov), each a request Coach makes again, never the person's app.
    expect(keptCoachGuard("tools names the entry's own tools, each once: PIPEDRIVE_GET_ALL_LEADS isn't one; it has getPersons, getPerson, getDeals")).toBe(true);
    expect(keptCoachGuard("the API description can't be used: none of its security schemes is a key sent as asked; it offers (header x-api-token), (http basic), oauth2 (oauth2, not read)")).toBe(true);
    expect(keptCoachGuard('{"grant":it,"server":"it match so far; the search is incomplete, so a tool is not known to be absent.","skipped":6}')).toBe(true);
    expect(keptCoachGuard("go with the taf's tools: add these reads in the request that sets the taf's tools, so the owner approves them once with its Card")).toBe(true);
    // A real failure of the app stays one.
    expect(keptCoachGuard("the vendor answered 401: the key was revoked")).toBe(false);
    expect(keptCoachGuard("the sign-in to Pipedrive didn't finish")).toBe(false);
    // A call on a grant that waits for the owner's approval is not a failure of the app.
    expect(keptCoachGuard("Pipedrive waits for the owner's approval: it isn't usable yet")).toBe(true);
    expect(keptCoachGuard("waits_for_approval: Pipedrive waits for the owner's approval")).toBe(true);
    // Tools set on a pending grant whose card already waits for the owner (a browser taf, 23 Nov): Coach's own extra step.
    expect(keptCoachGuard("only a listed or connected grant takes tools; this one is pending")).toBe(true);
    expect(keptCoachGuard("planque answered 409: only a listed or connected grant takes tools; this one is pending")).toBe(true);
    s.call("planque", { action: "tools", grant: "grt_web123" }, "c7");
    expect(s.connectionRefusal("c7", "only a listed or connected grant takes tools; this one is pending", "grant_pending")).toBeUndefined();
    // Any other state is a real refusal.
    expect(keptCoachGuard("only a listed or connected grant takes tools; this one is failed")).toBe(false);
    expect(keptCoachGuard("only a listed or connected grant takes tools; this one is revoked")).toBe(false);
    expect(keptCoachGuard("the sign-in to Pipedrive didn't finish")).toBe(false);
    // The request's own shape, as planque checks it: Coach wrote it, and Coach fixes it (job 3's pinned post tool).
    expect(keptCoachGuard("fixed argument visibility.com.linkedin.ugc.MemberNetworkVisibility must be a dotted path with a JSON value")).toBe(true);
    expect(keptCoachGuard("argument post_text is not a valid name")).toBe(true);
    // A field the request left out (the owner's lead-triage job, 16 Dec: Typeform's key entry with no region).
    expect(keptCoachGuard("base is required: the region, one of api.typeform.com, api.eu.typeform.com, api.typeform.eu")).toBe(true);
    expect(keptCoachGuard("planque answered 400: base is required: the region, one of api.typeform.com")).toBe(true);
    expect(keptCoachGuard("the sign-in is required again: Typeform signed planque out")).toBe(false);
    // How a request is written, as planque refuses it: Coach's to fix, never the person's app.
    expect(keptCoachGuard("reusing a managed app's sign-in takes agent, agent_name and tools: [] alone")).toBe(true);
    expect(keptCoachGuard("grant is planque's grant id")).toBe(true);
    // A tool looked up by a name the catalog doesn't hold: Coach's own miss, never red (14 Nov, Gmail).
    expect(keptCoachGuard("the catalog has no tool named GMAIL_FETCH_EMAILS")).toBe(true);
    expect(keptCoachGuard("mcp.example.com lists no tool named create_refund")).toBe(true);
    expect(keptCoachGuard("mcp.example.com has no tool named refund; it lists: list_charges, create_refund")).toBe(true);
    s.call("planque", { action: "catalog", grant: "grt_abc123" }, "c6");
    expect(s.connectionRefusal("c6", "the catalog has no tool named GMAIL_FETCH_EMAILS", "coach_request")).toBeUndefined();
    expect(keptCoachGuard("Gmail's sign-in has expired (it answered 401), so nothing was done")).toBe(false);
    expect(s.connectionRefusal("c1", "fixed argument visibility.com.linkedin.ugc.MemberNetworkVisibility must be a dotted path with a JSON value", "pin_shape")).toBeUndefined();
    expect(lacksAccess("Google Sheets refused the write: the sheet was renamed.")).toBe(false);
    // The person's reason line is tafs cloud's, by kind, never the server's words (the go-to-market bar, 13 Nov).
    const scope = s.connectionRefusal("c1", "planque answered 403: LinkedIn refused it (it answered 403): You don't have permission to access organization ACLs. Ensure you have the scope.");
    expect(scope).toMatchObject({ reason: "Linkedin doesn't allow this with the access it gave." });
    expect(s.connectionRefusal("c1", "planque answered 502: the provider is unavailable", "vendor_unreachable")).toMatchObject({ reason: "Linkedin didn't answer in time.", next: "Next: ask Coach to try Linkedin again in a few minutes, or to use another app." });
    expect(s.connectionRefusal("c1", "planque answered 409: the sign-in expired", "signed_out")).toMatchObject({ reason: "The sign-in to Linkedin didn't finish.", next: "Next: ask Coach to sign in to Linkedin again, or to use another app." });
    expect(s.connectionRefusal("c1", "planque answered 400: unknown field toolkit_slug in request (grant grt_Abc123xyz)")).toBeUndefined();
    expect(JSON.stringify(scope)).not.toMatch(/ACL|toolkit|planque|grt_|answered/);
    expect(refusalKind("timed out after 30s")).toBe("other"); // with no code nobody says that it was slow
    expect(keyAppsIn(JSON.stringify({ entries: [{ entry: "connector:p:linkedin", vendor: "LinkedIn", how: "oauth" }] }))).toEqual([]);
  });
});

describe("a refusal's kind from planque's own code, never its words", () => {
  const guard = "planque answered 400: read the app's tool catalog before selecting this action";
  it("leaves a refusal to Coach unless its code names what the person can do, or what the app can't", () => {
    const s = new Steps();
    s.call("planque", { action: "tools", grant: "grt_abc123" }, "c1");
    // Coach's own request, a code this file doesn't name, or none: nothing the person can act on, whatever its words say.
    for (const code of ["coach_request", "grant_pending", "amount_unit", "halted", "a_code_to_come", undefined]) {
      expect(s.coachs("c1", guard, code), code).toBe(true);
      expect(s.connectionRefusal("c1", guard, code), code).toBeUndefined();
    }
    for (const code of ["no_access", "signed_out", "unavailable", "tool_not_served", "draft_only"]) {
      expect(s.coachs("c1", guard, code), code).toBe(false);
      expect(s.connectionRefusal("c1", guard, code)?.next, code).toMatch(/^Next: /);
    }
    // The person's paired Chrome being off is theirs, with a line of its own: neither Coach's nor a sign-in to do again.
    expect(s.coachs("c1", "Chrome isn't connected", "chrome_offline")).toBe(false);
    expect(s.connectionRefusal("c1", "Chrome isn't connected", "chrome_offline")).toBeUndefined();
    // Not a connection call: this rule says nothing of it.
    s.call("taf_run", { taf: "t_x" }, "c2");
    expect(s.coachs("c2", guard, "coach_request")).toBe(false);
  });

  // planque's whole list of a relayed call's codes (internal/planque/relay.go), each on its side: a new one is Coach's until
  // it's read here.
  it("puts each code of a call planque refuses on its side: the person's when there's something they can do or the app can't", () => {
    const theirs = {
      signed_out: "sign_in", account_unclear: "sign_in", operation_changed: "again", not_picked: "again", draft_only: "draft",
      app_closed: "not_served", qonto_unavailable: "not_served", tool_not_served: "not_served",
      values_unchecked: "later", permit_expired: "later", vendor_unreachable: "later",
    };
    const coachs = ["not_granted", "permit_invalid", "halt_unknown", "halted", "halted_before", "bad_arguments", "arguments_refused",
      "operation_reused", "draft_unkept", "record_unavailable", "profile_not_applied", "definition_invalid", "definition_unread",
      "connection_unavailable", "waits_for_key", "waits_for_approval", "pin_mismatch"];
    const s = new Steps();
    s.call("planque", { action: "read", grant: "grt_abc123" }, "c1");
    for (const [code, kind] of Object.entries(theirs)) {
      expect(refusalKind("Not sent: it was refused.", code), code).toBe(kind);
      expect(s.coachs("c1", "Not sent: it was refused.", code), code).toBe(false);
      expect(s.connectionRefusal("c1", "Not sent: it was refused.", code)?.next, code).toMatch(/^Next: /);
    }
    for (const code of coachs) expect(s.coachs("c1", "Not sent: it was refused.", code), code).toBe(true);
  });

  it("asks them to connect again when what they agreed to changed, on an app that showed connected too", () => {
    const s = new Steps();
    s.call("planque", { action: "read", grant: "grt_abc123" }, "c1");
    s.markConnected({ key: "grt_abc123" }, '{"id":"grt_abc123","status":"connected"}');
    for (const code of ["operation_changed", "not_picked"]) {
      expect(s.coachs("c1", "Not sent.", code), code).toBe(false);
      expect(s.connectionRefusal("c1", "Not sent.", code)?.next, code).toBe("Next: ask Coach to connect it again, or to use another app.");
    }
    // A sign-in to do again would stand under one that worked: still Coach's.
    expect(s.coachs("c1", "Not sent.", "signed_out")).toBe(true);
  });

  it("hides every refusal of the tools a request sets by its code, the ones its words never caught too", () => {
    // planque's own messages, one per code; the first two read red by their words before the code was named.
    for (const [code, text] of [
      ["pin_shape", "planque answered 400: send_post: fixed argument \"visibility\"'s value isn't JSON: write the value itself as JSON"],
      ["argument_type", "planque answered 400: argument amount's type is string, but create_invoice's amount is number"],
      ["argument_path", "planque answered 400: argument to needs a dotted path in the vendor's arguments"],
      ["setup_reads_alone", "planque answered 400: setup_reads go with the taf's tools: add these reads in the request that sets the taf's tools"],
      ["setup_reads_left_out", "planque answered 400: ask for the Setup reads with the taf's tools"],
      // A payment in another currency than the one it's counted in, and a field the app's description doesn't say how to write.
      ["amount_unit", "planque answered 400: take_deposit is fixed to usd and counted in EUR: make them the same currency"],
      ["unwritable", "planque answered 400: PostPaymentIntents can't be sent with shipping: the API's description doesn't say how its nested fields are written"],
      ["not_listed", "planque answered 400: mcp.example.com has no tool named send_mail now; it lists: send_message"],
      ["waits_for_approval", "planque answered 409: Pipedrive waits for the owner's approval: it isn't usable yet"],
      // A read's arguments as the relay refuses them, before anything is sent: Coach wrote them.
      ["arguments_refused", "Refused by planque: argument status is \"archived\", which isn't one of the tool's values. Nothing was sent."],
      ["bad_arguments", "Refused by planque: the arguments are not a JSON object. Nothing was sent."],
    ] as const) {
      expect(refusalKind(text, code), text).toBe("other");
    }
  });

  it("tells the person an API takes no key planque sends, and hides a key Coach sent another way", () => {
    const why = "planque answered 400: the API description can't be used: none of its security schemes is a key sent as asked; it offers oauth (oauth2, not read)";
    expect(refusalKind(why, "no_key_scheme")).toBe("cant");
  });

  it("reads a step only the owner takes as theirs to finish in the app, and an unclear account as a sign-in, never as Coach's", () => {
    const draft = "Refused by planque: status would send or finalize the invoice: a GitHub client invoice is created only as a draft, which the owner sends. Nothing was sent.";
    expect(refusalKind(draft, "draft_only")).toBe("draft");
    // The person reads that it's theirs to finish in the app, never that the app doesn't allow it.
    const s = new Steps();
    s.call("planque", { action: "tools", grant: "grt_abc123" }, "d1");
    // The step's own line says it's a draft, never "Coach couldn't connect", and the next step is to open the app; the
    // draft's line isn't said a second time as the reason.
    const title = s.connectionWhy("d1", draft, "draft_only");
    expect(title).toMatch(/only as a draft: finalizing or sending it stays yours, in /);
    expect(title).not.toMatch(/couldn't connect/i);
    expect(s.connectionWhy("d1", "planque answered 502: the provider is unavailable", "unavailable")).toMatch(/couldn't connect/i);
    const told = s.connectionRefusal("d1", draft, "draft_only");
    expect(told).toBeDefined();
    expect(told!.next).toMatch(/^Next: open .+ to finalize or send it yourself\.$/);
    expect(told!.reason).toBeUndefined();
    expect(JSON.stringify([title, told])).not.toMatch(/doesn't allow|GitHub client invoice|planque/);
    const account = "Refused by planque: stripe_api_read acts in one Stripe account, and this connection doesn't cover exactly one. Nothing was sent.";
    expect(refusalKind(account, "account_unclear")).toBe("sign_in");
    // Negative: the same words with no code are read as before, by their words.
    expect(refusalKind(draft)).toBe("other");
  });

  it("reads the relay's sign-in, permit and description codes by their code, never by words like \"expired\"", () => {
    const permit = "Not sent: the permit expired before the call could be sent.";
    expect(refusalKind(permit, "permit_expired")).toBe("later");
    expect(refusalKind("Not sent: Gmail ended this sign-in; the owner signs in again.", "signed_out")).toBe("sign_in");
    expect(refusalKind("Not sent: planque couldn't read this connection's API description.", "definition_unread")).toBe("other");
    expect(refusalKind("Not sent: the API description has no operation list_rows.", "definition_invalid")).toBe("other");
    // Negative: with no code, a word like "expired" says nothing of anybody's sign-in.
    expect(refusalKind(permit)).toBe("other");
  });

  it("reads an app that couldn't be reached before sending as one to try later, by its code", () => {
    const unreachable = "Not sent: the app could not be reached. Nothing was sent.";
    expect(refusalKind(unreachable, "vendor_unreachable")).toBe("later");
    // Negative: with no code, the same words aren't read as a wait.
    expect(refusalKind(unreachable)).toBe("other");
  });

  it("reads a value planque couldn't check as later, never as Coach's argument", () => {
    const why = "Refused by planque: argument iban can't be checked: get_organization couldn't be read. Nothing was sent.";
    expect(refusalKind(why, "values_unchecked")).toBe("later");
    // A value the account's read doesn't list is how Coach wrote it.
    expect(refusalKind(why, "arguments_refused")).toBe("other");
  });

  it("tells the person a tool planque never serves there, so a payment or a closed bill isn't counted on", () => {
    const why = "planque answered 400: void_invoice is never served: it moves money or closes a bill for good (voiding, deleting, finalizing, paying or writing off), so planque refuses it on this app; leave it out";
    expect(refusalKind(why, "tool_not_served")).toBe("not_served");
  });

  it("says a step tafs doesn't serve is tafs's, never the app's refusal, and sends the person nowhere to sign in again", () => {
    // A read with no reviewed row on a money app (a Stripe sandbox, 6 Dec): the app was never called, yet the card said it
    // "doesn't allow this with the access it gave", which sent the owner back to its page for nothing.
    const s = new Steps();
    s.call("planque", { action: "request", server: "https://mcp.stripe.com" }, "c1");
    const why = "planque answered 400: GetPaymentIntents has no reviewed row on this server; on a vendor's own server planque serves only reviewed tools for now";
    const card = s.connectionRefusal("c1", why, "tool_not_served");
    expect(card).toMatchObject({
      reason: "tafs doesn't do this step with Stripe. Nothing was sent, and signing in again won't change it.",
      next: "Next: ask Coach what Stripe can do instead, or to use another app.",
    });
    expect(JSON.stringify(card)).not.toMatch(/allow|reviewed|planque|GetPaymentIntents/);
    // A real lack of access is still the app's: the same server's 403 with no code.
    expect(s.connectionRefusal("c1", "planque answered 403: Stripe refused it (it answered 403): permission denied")).toMatchObject({ reason: "Stripe doesn't allow this with the access it gave." });
    // Every language that writes the "can't" line writes this one, with the vendor's name in it.
    for (const lang of LANGUAGES) {
      const w = wordsIn(lang);
      expect(w.step_connection_why_not_served("Stripe"), lang).toContain("Stripe");
      expect(w.step_connection_why_not_served(""), lang).not.toMatch(/\$\{|undefined/);
    }
    for (const lang of FULL_LANGUAGES) if (lang !== "en") expect(wordsIn(lang).step_connection_why_not_served("Stripe"), lang).not.toBe(wordsIn("en").step_connection_why_not_served("Stripe"));
    // A right-to-left line opens with its own script, never "tafs": the first strong letter sets the line's direction where
    // an app doesn't.
    for (const lang of ["ar", "he", "ur"] as const) for (const v of ["Stripe", ""]) {
      expect(wordsIn(lang).step_connection_why_not_served(v), lang).toMatch(/^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u);
    }
  });

  it("never takes a vendor's body as planque's code: in its text, or in a code's wrong shape", () => {
    const vendor = 'planque answered 502: {"code":"coach_request","message":"read the catalog before selecting this action"}';
    for (const bad of ["Coach Request", "coach_request\nx", 42, {}, ""]) {
      expect(refusalCode(bad), String(bad)).toBeUndefined();
      expect(refusalKind(vendor, bad), String(bad)).toBe("other"); // its own 502, and no code of planque's
    }
    expect(refusalKind(vendor, "unavailable")).toBe("later");
  });

  it("never says a sign-in didn't finish where only the words of a refusal name one", () => {
    // 25 Dec, a refund asked for by hand: Coach read the list of a connection whose card nobody had approved, and the person read
    // "Coach couldn't connect the app yet. The sign-in didn't finish" with nothing tapped. Each of these is planque's, with no code.
    for (const why of [
      "planque answered 409: this grant has no catalog: it is pending, and only a grant asked for with no tools lists them, once the owner signed in",
      "planque answered 409: this grant has no catalog: it failed. declined: the owner said no to this request",
      "planque answered 409: connection grt_abc123def isn't connected now (pending), so its sign-in can't be reused: request the app again",
    ]) {
      const s = new Steps();
      s.call("planque", { action: "catalog", grant: "grt_abc123def" }, "c1");
      s.call("planque", { action: "request", reuse: "grt_abc123def" }, "c2");
      for (const call of ["c1", "c2"]) {
        expect(s.coachs(call, why), why).toBe(true);
        expect(s.connectionRefusal(call, why), why).toBeUndefined();
        // The same words with the code of a sign-in the app ended are the person's to act on.
        expect(s.connectionRefusal(call, why, "signed_out")?.reason, why).toMatch(/didn't finish/);
      }
    }
  });

  it("never says an app didn't answer in time where only a 5xx or the words of a refusal say so", () => {
    // 25 Dec, a weekly look at charges: Stripe answered in a second that a parameter was missing, planque passed it on as its
    // 502, and the person read "Stripe didn't answer in time".
    for (const why of [
      "planque answered 502: Stripe refused it (it answered 422): Missing required parameter: livemode",
      "planque answered 502: the app's answer named an unavailable field",
      "planque answered 429: too many requests with this key",
    ]) {
      const s = new Steps();
      s.call("planque", { action: "read", grant: "grt_abc123def", tool: "list_charges" }, "c1");
      expect(refusalKind(why), why).toBe("other");
      expect(s.coachs("c1", why), why).toBe(true);
      expect(s.connectionRefusal("c1", why), why).toBeUndefined();
      expect(s.connectionRefusal("c1", why, "vendor_unreachable")?.reason, why).toMatch(/didn't answer in time/);
    }
  });

  it("names the kind by the code, in any language, and reads words only with no code", () => {
    expect(refusalKind("planque answered 502: 権限がありません", "no_access")).toBe("cant");
    expect(refusalKind("planque answered 502: 잠시 후 다시", "unavailable")).toBe("later");
    expect(refusalKind("planque answered 409: connexion expirée", "sign_in")).toBe("sign_in");
    expect(refusalKind("planque answered 409: これは保留中です", "grant_pending")).toBe("other");
    // A code this file doesn't name is Coach's, whatever its words say; the words are read only with no code.
    expect(refusalKind("planque answered 409: forbidden by scope", "grant_failed")).toBe("other");
    expect(refusalKind("planque answered 502: missing scope")).toBe("cant");
  });
});

describe("a failed step of Coach's own, read again", () => {
  const failed = [{ tool: "kiff_draft", error: true as const }];
  it("is Coach's to handle: not made, never failed, with its reason kept or not", () => {
    expect(attachWhys(failed, [], true)).toEqual([{ tool: "kiff_draft", not_made: true }]);
    expect(attachWhys(failed, [{ call: "c1", tool: "kiff_draft", why: "the draft names a tool twice", v: 2 }], true)).toEqual([{ tool: "kiff_draft", not_made: true }]);
  });
  it("is the person's where their part is named: a sign-in to do, or their Chrome being off", () => {
    const refused = { vendor: "Gmail", next: "Next: ask Coach to sign in to Gmail again." };
    expect(attachWhys([{ tool: "planque", error: true as const }], [{ call: "c1", tool: "planque", why: "Coach couldn't connect Gmail yet", refusal: "expired", refused, v: 2 }], true)[0])
      .toMatchObject({ failed: true, refused: { next: refused.next } });
    expect(attachWhys([{ tool: "browser", error: true as const }], [{ call: "c1", tool: "browser", why: "Chrome isn't connected", refusal: "chrome off", v: 2 }], true)[0])
      .toMatchObject({ failed: true, why: "Chrome isn't connected" });
  });
  it("stays failed in a taf's own chat", () => {
    expect(attachWhys(failed, [])[0]).toMatchObject({ tool: "kiff_draft", failed: true });
  });
});

describe("a trial's step that would ask the owner first", () => {
  it("is KIFF's own refusal alone: its refused state and its fixed form at the start, never a mention of the code", () => {
    const kiff = "Refused by KIFF (blocked: trial_would_ask). Nothing was sent to the tool.";
    expect(trialWouldAsk(kiff, "refused")).toBe(true);
    // The same text from a tool, not refused by KIFF: never read as KIFF's.
    expect(trialWouldAsk(kiff, "forwarded")).toBe(false);
    expect(trialWouldAsk(kiff, undefined)).toBe(false);
    // The code mentioned anywhere else, even in a refusal: never read.
    expect(trialWouldAsk("The shop answered 500: order 4411 failed after payment; note trial_would_ask", "refused")).toBe(false);
    expect(trialWouldAsk("Note: Refused by KIFF (blocked: trial_would_ask). Nothing was sent to the tool.", "refused")).toBe(false);
    expect(trialWouldAsk("Refused by KIFF (blocked: trial_would_ask, mandate_category_closed). Nothing was sent.", "refused")).toBe(false);
    expect(trialWouldAsk("Refused by KIFF (blocked: mandate_category_closed). This is a trial: it would ask the owner first.", "refused")).toBe(false);
    expect(trialWouldAsk(undefined, "refused")).toBe(false);
  });

  it("reads back not made with its own line, never failed", () => {
    const why = "Not done in this trial: outside it, this step asks you first. Nothing was sent.";
    const whys: StepWhys = [{ call: "c1", tool: "browse_act", why, not_made: true, would_ask: true, v: 2 }];
    expect(attachWhys([{ tool: "browse_act", error: true as const }], whys)).toEqual([{ tool: "browse_act", not_made: true, why }]);
  });
});

