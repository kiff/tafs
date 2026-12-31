import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// contracts/flows/welcome.json: when an app shows the first-run welcome, one file every app runs. tafs cloud's part is its
// answer (contracts/welcome.json, written from its own handler), so here the file is held to that answer: every answer
// tafs cloud gives is one of the file's cases, and the file's decision follows `welcome.show` alone. The decision itself is
// each app's, run by its own runner from its pin.
type Answer = { status: number; body: unknown } | "offline" | "late";
type Read = { id: string; given: { answer: Answer; same_session: boolean }; expect: { next: "celebrate" | "app" | "nothing" } };
type LetsGo = { id: string; given: { answer: Answer }; expect: { sends: { method: string; path: string; body: unknown }; sheet_closes: boolean } };
type Start = { id: string; given: { account_load: string; answer: Answer; same_session: boolean }; expect: { next: Read["expect"]["next"]; decided_before_account_load: boolean } };
type Open = { id: string; question: string };
type Said = { title: string; body: string[]; note?: { title: string; body: string } };
type Way = { words?: string; to: string; read?: string };
type Page = Partial<Said> & { id: string; when: string; on?: Record<string, Said>; back?: string; leave: Way; go: Way; other?: Way; chat?: { from: string; words: string }[] };
type Step = { id: string; title: string; body?: string[]; list?: { words: string; with?: Record<string, string> }[]; check?: { words: string; with: string[] }; back?: string; leave?: Way; go?: Way; waits?: { words?: string; to: string }; waited?: { words: string; with: string } };
type Guide = { opened_by: string; device: { phone_signs: string[]; here: string[] }; read_just_now: { leaves_out: string }; steps: Step[] };
type Yes = { id: string; given: { answer?: Answer; tapped?: string }; expect: { shows?: boolean; sends?: { method: string; path: string; body: unknown } | null; goes_on?: boolean } };
type FirstCard = { id: string; given: { tafs_approved: number; yes_read: boolean; no_card?: boolean }; expect: { shows: boolean; goes_to?: string } };
const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;
const flow = read<{ flow: string; pages: { order: Page[]; why: { words: string; opens: string }; cant_sign: { words: string; phone_added: string; none: string }; guide: Guide }; first_card: FirstCard[]; decided_within_ms: number; reads: Read[]; lets_go: LetsGo[]; starts: Start[]; yes: Yes[]; open: Open[] }>("../../contracts/flows/welcome.json");
const cloud = read<{ cases: { name: string; method: string; path: string; sent?: unknown; status: number; body: unknown }[] }>("../../contracts/welcome.json");

// The rule as the file writes it: the welcome only for a 200 whose `welcome.show` is exactly true, in time, for the same session.
const decided = (answer: Answer, sameSession: boolean): Read["expect"]["next"] => {
  if (!sameSession) return "nothing";
  if (typeof answer === "string" || answer.status !== 200) return "app";
  const welcome = (answer.body as { welcome?: unknown } | null)?.welcome;
  return typeof welcome === "object" && welcome !== null && (welcome as { show?: unknown }).show === true ? "celebrate" : "app";
};
// Only "seen", read whole, hides what a fingerprint says (welcome.ts, yesOf).
const yesShows = (answer: Answer): boolean => typeof answer === "string" || answer.status !== 200 || (answer.body as { yes?: { show?: unknown } } | null)?.yes?.show !== false;
const same = (a: Answer, status: number, body: unknown) => typeof a !== "string" && a.status === status && JSON.stringify(a.body) === JSON.stringify(body);

describe("contracts/flows/welcome.json, held to tafs cloud's answers", () => {
  it("is the welcome flow, and every case has an id of its own", () => {
    expect(flow.flow).toBe("welcome");
    const ids = [...flow.reads, ...flow.lets_go, ...flow.starts, ...flow.yes, ...flow.first_card, ...flow.open].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has a read case for every answer tafs cloud gives the read", () => {
    const gets = cloud.cases.filter((c) => c.method === "GET");
    expect(gets.length).toBeGreaterThan(0);
    const welcome = (body: unknown) => (body as { welcome: unknown }).welcome;
    for (const c of gets) {
      expect(flow.reads.some((r) => typeof r.given.answer !== "string" && r.given.same_session && same({ ...r.given.answer, body: welcome(r.given.answer.body) }, c.status, welcome(c.body))), c.name).toBe(true);
      const yes = flow.yes.filter((y) => y.given.answer && same(y.given.answer, c.status, c.body));
      for (const y of yes) expect(y.expect.shows, c.name).toBe(yesShows(y.given.answer!));
    }
    expect(gets.some((c) => flow.yes.some((y) => y.expect.shows === false && y.given.answer && same(y.given.answer, c.status, c.body)))).toBe(true);
  });

  it("has a Let's go case for every answer tafs cloud gives it, each sending what tafs cloud takes", () => {
    for (const c of cloud.cases.filter((c) => c.method === "POST" && c.sent === undefined)) {
      expect(flow.lets_go.some((l) => same(l.given.answer, c.status, c.body)), c.name).toBe(true);
    }
    for (const l of flow.lets_go) {
      expect(l.expect.sends, l.id).toEqual({ method: "POST", path: cloud.cases[0].path, body: {} });
      expect(l.expect.sheet_closes, l.id).toBe(true);
    }
  });

  for (const r of [...flow.reads, ...flow.starts]) {
    it(`${r.id}: ${r.expect.next}, as \`welcome.show\` alone decides`, () => expect(r.expect.next).toBe(decided(r.given.answer, r.given.same_session)));
  }

  it("shows the welcome in one case only, and opens nothing for a session that has ended", () => {
    expect(flow.reads.filter((r) => r.expect.next === "celebrate").length).toBe(1);
    expect(flow.reads.some((r) => !r.given.same_session && r.expect.next === "nothing")).toBe(true);
  });

  it("says how long every app waits, one number, and a late answer opens the app", () => {
    expect(flow.decided_within_ms).toBe(2000);
    expect(flow.reads.filter((r) => r.given.answer === "late").map((r) => r.expect.next)).toEqual(["app"]);
  });

  it("starts the read before the account's load", () => {
    for (const s of flow.starts) expect(s.expect.decided_before_account_load, s.id).toBe(true);
  });

  it("leaves the open cases to the file: each names its question", () => {
    for (const o of flow.open) expect(o.question.length, o.id).toBeGreaterThan(0);
  });

  for (const y of flow.yes.filter((y) => y.given.answer)) {
    it(`${y.id}: what a fingerprint says ${y.expect.shows ? "shows" : "is read already"}`, () => expect(y.expect.shows).toBe(yesShows(y.given.answer!)));
  }

  it("keeps it read as tafs cloud takes it, and only when they go on", () => {
    const sent = cloud.cases.find((c) => c.method === "POST" && c.sent !== undefined)!;
    const sends = flow.yes.filter((y) => y.expect.sends);
    expect(sends.map((y) => y.given.tapped)).toEqual(["go"]);
    expect(sends[0]!.expect.sends).toEqual({ method: "POST", path: sent.path, body: sent.sent });
  });

  it("shows the Card of their first taf whatever they've read, and says what a fingerprint does only once", () => {
    const go = flow.pages.order.find((p) => p.id === "card")!.go;
    // Every pair of the two facts has its case, so an app can't guess one.
    const withCard = flow.first_card.filter((c) => !c.given.no_card);
    expect(new Set(withCard.map((c) => `${c.given.tafs_approved > 0} ${c.given.yes_read}`)).size).toBe(4);
    // A draft with no Card to issue (KIFF's no_tools) has no Card to show, first taf or not.
    const noCard = flow.first_card.filter((c) => c.given.no_card);
    expect(noCard.length).toBeGreaterThan(0);
    for (const c of noCard) expect(c.expect, c.id).toEqual({ shows: false, goes_to: "approve" });
    for (const c of withCard) {
      const first = c.given.tafs_approved === 0;
      expect(c.expect, c.id).toEqual(first ? { shows: true, goes_to: c.given.yes_read ? go.read : go.to } : { shows: false });
    }
  });

  it("hands a yes to the phone from a device that can't sign, and opens the guide only when there's none", () => {
    const { words, phone_added, none } = flow.pages.cant_sign;
    expect({ words, phone_added, none }).toEqual({ words: "phone", phone_added: "approve", none: "guide" });
  });

  it("draws the guide from the file: its steps in their order, each way out, and every word one the apps have", () => {
    const { guide } = flow.pages;
    const ids = guide.steps.map((s) => s.id);
    expect(guide.opened_by).toBe("cant_sign.none");
    expect(flow.pages.cant_sign.none).toBe("guide");
    expect(guide.device.phone_signs).toEqual(["yes", "phone", "add", "done"]);
    expect(guide.device.here).toEqual(["yes", "here", "done"]);
    // No step is written that no device shows, and none is shown that isn't written.
    expect(new Set([...guide.device.phone_signs, ...guide.device.here])).toEqual(new Set(ids));
    expect(ids).toContain(guide.read_just_now.leaves_out);
    for (const s of guide.steps) {
      const last = s.id === "done";
      // Later is on every step but the last, and approves nothing; each other step goes on by a button or by what it waits for.
      expect(s.leave?.to, s.id).toBe(last ? undefined : "back");
      expect([s.go?.to, s.waits?.to].filter(Boolean), s.id).toEqual([last ? "approve" : "next"]);
      if (s.back) expect(ids.indexOf(s.back), s.id).toBeLessThan(ids.indexOf(s.id));
    }
    const strings: Record<string, string> = Object.assign({}, ...readdirSync(new URL("../../app/strings/en/", import.meta.url)).map((f) => read<Record<string, string>>(`../../app/strings/en/${f}`)));
    const words = guide.steps.flatMap((s) => [s.title, ...(s.body ?? []), ...(s.list ?? []).flatMap((l) => [l.words, ...Object.values(l.with ?? {})]), s.check?.words, s.leave?.words, s.go?.words, s.waits?.words, s.waited?.words].filter((w): w is string => w !== undefined));
    for (const w of words) expect(strings[w], w).toBeTruthy();
    // What a line leaves open is what the file says it's filled with.
    const holes = (w: string) => [...strings[w]!.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const l of guide.steps.flatMap((s) => s.list ?? [])) expect(holes(l.words), l.words).toEqual(Object.keys(l.with ?? {}).sort());
    // Whoever adds a phone compares the code on both: the step with the pairing code always shows it.
    expect(guide.steps.filter((s) => s.check).map((s) => s.id)).toEqual(["add"]);
    const check = guide.steps.find((s) => s.id === "add")!.check!;
    expect(check.words).toBe("pair.check_code_lead");
    expect(holes(check.words)).toEqual(check.with);
    const waited = guide.steps.at(-1)!.waited!;
    expect(holes(waited.words)).toEqual([waited.with]);
  });

  it("asks for a fingerprint last: a taf, Coach, their own Card, then what a fingerprint says", () => {
    const pages = flow.pages.order;
    expect(pages.map((p) => p.id)).toEqual(["taf", "coach_page", "card", "yes"]);
    expect(pages.filter((p) => p.when === "signed_in").map((p) => p.id)).toEqual(["taf", "coach_page"]);
    // Only the last page leads to an approval, or the Card's once that page is read, and every other way out leads to a page, to Coach or back.
    const ways = pages.flatMap((p) => [p.leave, p.go, ...(p.other ? [p.other] : [])].map((w) => ({ from: p.id, ...w })));
    expect(ways.filter((w) => w.to === "approve").map((w) => w.from)).toEqual(["yes"]);
    for (const w of ways) expect(["coach", "back", "approve", ...pages.map((p) => p.id)], w.from).toContain(w.to);
    expect(pages.filter((p) => p.go.read ?? p.leave.read ?? p.other?.read).map((p) => [p.id, p.go.read])).toEqual([["card", "approve"]]);
    expect(flow.pages.why.opens).toBe("yes");
    // Each kind of device has its own words, whole.
    const yes = pages.find((p) => p.id === "yes")!;
    expect(Object.keys(yes.on!)).toEqual(["phone", "computer", "key"]);
    for (const said of [...pages.filter((p) => !p.on), ...Object.values(yes.on!)]) {
      expect(said.title).toMatch(/^welcome\./);
      expect(said.body!.length).toBeGreaterThan(0);
    }
    for (const said of Object.values(yes.on!)) expect(said.note?.title && said.note.body).toBeTruthy();
  });
});
