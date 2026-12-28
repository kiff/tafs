import { LINE_MAX } from "../src/cloud/watch-ask.js";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COACH_SKILLS } from "../src/coach-skills.js";
import { allSkillRefs, NAMED_ONLY, approxTokens, entryOf, loadedKey, skillFiles, skillRef, startSkills, toolSkills } from "../src/cloud/coach-skills.js";
import { DELIVERY_WORDS } from "../src/cloud/delivery.js";
import { disclosureLine, disclosureLines } from "../src/jobs.js";
import { TOOLS } from "../src/cloud/coach.js";
import { improveContext } from "../src/cloud/improve.js";
import { ITEM_TOOLS } from "../src/cloud/items-mcp.js";
import { CORE_RULES, SETUP_CORE, setupDefinition, SKILLS_MAP } from "../src/cloud/setupdef.js";
import { RECIPES } from "../src/recipes.js";
// The generator is plain JavaScript, so the script and the test parse the files the same way.
import { checkLock, digestOf, LOCK, readSkills, render } from "../scripts/coach-skills.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..", "skills", "coach");
const MODULE = join(here, "..", "src", "coach-skills.ts");

describe("Coach's skills, as files", () => {
  it("serves exactly what skills/coach/*/*/SKILL.md says: the generated module matches the files, and the lock their versions", () => {
    const fromFiles = readSkills(ROOT);
    expect(readFileSync(MODULE, "utf8")).toBe(render(fromFiles));
    const lock = JSON.parse(readFileSync(join(ROOT, LOCK), "utf8")) as Record<string, string>;
    for (const s of fromFiles) expect(lock[`${s.name}@${s.version}`], `${s.name}@${s.version} in the lock`).toBe(digestOf(s.skill_md));
  });

  // kiff/agents refuses a definition naming more skills than its cap (skill.MaxPerAgent, 16 since
  // kiff/agents#316, 32 since the two domain skills, pick-a-domain and build-a-domain):
  // #525 named ten against a cap of eight, and tafs cloud's fake never applied it.
  it("are no more than kiff/agents takes on one definition", () => {
    const KIFF_AGENTS_MAX_SKILLS = 32;
    expect(COACH_SKILLS.length).toBeLessThanOrEqual(KIFF_AGENTS_MAX_SKILLS);
    expect(setupDefinition("taf-0123456789abcdef0123").skills?.length).toBe(COACH_SKILLS.length);
  });

  it("never changes a stored version: a changed body under the same version is refused, a new version is added", () => {
    const [one] = readSkills(ROOT);
    const lock = { [`${one.name}@${one.version}`]: digestOf(one.skill_md) };
    expect(() => checkLock([{ ...one, skill_md: one.skill_md + "\nOne more line.\n" }], lock)).toThrow("a stored version never changes");
    const bumped = String(Number(one.version) + 1);
    const next = checkLock([{ ...one, version: bumped, skill_md: one.skill_md + "\nOne more line.\n" }], lock);
    // Both sorted the same way: as text, "@10" comes before "@9".
    expect(Object.keys(next).sort()).toEqual([`${one.name}@${one.version}`, `${one.name}@${bumped}`].sort());
  });

  // 17 Dec, the desk account: the owner asked Coach for a Colombian number, and Coach said it couldn't: the phone-line steps
  // were only in the-dial, whose description never named a phone number, so Coach never read it. Its description says so.
  it("has the-dial's description name a phone number for a taf, in the countries offered, so Coach reads it when one is asked for", () => {
    const dial = COACH_SKILLS.find((s) => s.name === "the-dial")!;
    const description = dial.skill_md.split("\n").find((l) => l.startsWith("description: "))!;
    expect(description).toMatch(/phone number/);
    expect(description).toMatch(/Colombia/);
    expect(description).toMatch(/Ecuador/);
    expect(description).toMatch(/asks for a phone number/);
    // Seam 13: on "get it a number" Coach read the-dial, never searched for the deferred tool, and said it wasn't
    // available. The skill says to search for it by name first, whatever the owner's words.
    const plain = dial.body.replace(/\s+/g, " ");
    expect(plain).toContain("A phone number as a taf's door, however it's asked");
    expect(plain).toContain("search for taf_phone_line by name (it loads on demand) and call it {taf, country, type}; it isn't offered only if that search finds nothing.");
    // An account with one approval approves the line once; every other account confirms, approves and claims. The
    // skill is the same for both, so it counts no steps, and says nothing is charged until the claim goes through.
    expect(plain).not.toMatch(/asks them again|then claim/);
    expect(plain).toContain("they approve the line in tafs, in the taf's doors");
    expect(plain).toContain("nothing is charged until the claim goes through. Never count its steps.");
  });

  // One skill sets up and changes a taf: the job, what each part does, the floor, and the person's say. What a tool needs,
  // the tool says, in its description and its refusal, so no skill repeats it.
  it("are ten, each in the Agent Skills shape, within its budget, with a description that says when it applies, in the third person", () => {
    expect(COACH_SKILLS.map((s) => `${s.name}@${s.version}`)).toEqual(["a-browser-taf@41", "ask-a-taf@7", "cards-and-holds@5", "did-this-happen@1", "drive-the-app@5", "halting@3", "the-dial@22", "the-mission@7", "the-tafs@11", "usage-and-plans@9"]);
    for (const s of COACH_SKILLS) {
      expect(s.skill_md.startsWith(`---\nname: ${s.name}\ndescription: `), s.name).toBe(true);
      expect(s.body).toContain("## When to use");
      // The mission says what it's for and how to think, never a list of steps.
      if (s.name !== "the-mission") expect(s.body, s.name).toContain("## Procedure");
      expect(s.body).toContain("## Verification");
      expect(s.description).toMatch(/\. Use (when|for|whenever|in) /);
      expect(s.description).not.toMatch(/\b(I|you can use)\b/);
      // A skill is about 1,500 tokens (the design). a-browser-taf and the-dial are procedures of their own, over it.
      const budget: Record<string, number> = { "a-browser-taf": 3390, "the-dial": 2550, "the-mission": 1040 };
      expect(approxTokens(s.body), s.name).toBeLessThanOrEqual(budget[s.name] ?? 1800);
    }
    expect(skillFiles().map((f) => `${f.name}@${f.version}`)).toEqual(allSkillRefs());
  });

  // A skill that went is named nowhere Coach reads: a pointer to it is a read that fails.
  it("name no skill that isn't there, in a body, a description or the core", () => {
    const live = new Set(COACH_SKILLS.map((s) => s.name));
    const stored = Object.keys(JSON.parse(readFileSync(join(ROOT, LOCK), "utf8")) as Record<string, string>).map((k) => k.split("@")[0]!);
    const gone = [...new Set(stored)].filter((n) => !live.has(n));
    expect(gone).toContain("draft-the-card");
    const texts = [["core", SETUP_CORE], ...COACH_SKILLS.map((s) => [s.name, s.skill_md])] as [string, string][];
    for (const [where, text] of texts) for (const name of gone) {
      expect(text, `${where} names ${name}`).not.toMatch(new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`));
    }
  });

  it("teaches taf_resume for a schedule's restart, never taf_pause, and lists it among the tafs' tools", () => {
    const halting = COACH_SKILLS.find((s) => s.name === "halting")!.body.replace(/\s+/g, " ");
    expect(halting).toContain("pause a schedule with taf_pause and restart it with taf_resume");
    expect(halting).toContain("taf_resume never lifts a halt");
    expect(halting).not.toContain("restart a schedule with taf_pause");
    const tafs = COACH_SKILLS.find((s) => s.name === "the-tafs")!.body.replace(/\s+/g, " ");
    expect(tafs).toContain("taf_pause, taf_resume, taf_labels");
  });

  // 26 Dec, under a change's card on Android: Coach made its own install call for it, was refused, and told the owner to open
  // installs on Coach's Card and to tell it once they had, though the yes was on the card above.
  it("leaves a change that has its card to that card's yes, and makes no install call of its own for it", () => {
    const tafs = COACH_SKILLS.find((s) => s.name === "the-tafs")!.body.replace(/\s+/g, " ");
    expect(tafs).toContain('show its card, {type: "knob", version, taf_id}: the owner\'s yes on it is all it takes. Make no install call for it, before that yes or after.');
    // An earlier version has no card: its install call stays, and a refusal of it says where going back is.
    expect(tafs).toContain("Any other one, such as an earlier version to go back to: call version_install once");
    expect(tafs).toContain("When it was refused, and not by the owner, say too that going back is in that taf's Versions, in tafs.");
  });

  it("says what stands when a call of its own is refused, and hands the owner nothing to do", () => {
    const dial = COACH_SKILLS.find((s) => s.name === "the-dial")!.body.replace(/\s+/g, " ");
    expect(dial).toContain("say in one sentence what wasn't done and what stands");
    expect(dial).toContain("Ask the owner for nothing: where their yes is missing, tafs shows them a card of its own for it.");
    for (const s of COACH_SKILLS) expect(s.body.replace(/\s+/g, " "), s.name).not.toMatch(/once they (are|have), (ask|tell) me/i);
  });

});

describe("Coach's core", () => {
  // With nothing about Talk, Coach fit voice into a taf's doors. Talk is on every taf's chat, in each of our apps, with no door.
  it("says a person talks with any taf by voice with Talk on its chat, in each of our apps, with no door", () => {
    const core = SETUP_CORE.replace(/\s+/g, " ");
    expect(core).toContain("A person talks with any taf by voice with Talk on its chat, in each of our apps; it needs no door.");
  });

  // The rule is in the core because any tool can be the one refused, and the refusal's words come from KIFF, not from tafs.
  it("never turns a refusal of its own call into something for the owner to open, allow or widen", () => {
    const core = SETUP_CORE.replace(/\s+/g, " ");
    expect(core).toContain("When a call of yours is refused, say what wasn't done and what stands, and go by the card you showed.");
    expect(core).toContain("Never ask the owner to open, allow or widen anything on your own Card: only a card with its own yes does that.");
  });

  it("is under 2,400 tokens, with the map of its skills and the rules that hold whatever is loaded", () => {
    // 40 more since 26 Dec, for what a refusal of Coach's own call means: any tool can be the one refused, so no skill can hold it.
    expect(approxTokens(SETUP_CORE)).toBeLessThanOrEqual(2370);
    expect(SETUP_CORE).toContain(SKILLS_MAP);
    for (const s of COACH_SKILLS) expect(SETUP_CORE.includes(`  - ${s.name}: ${s.description}`), s.name).toBe(!NAMED_ONLY.includes(s.name));
    // The watch's skill is named-only: Coach's map never names it, so no phone conversation reads it (docs/watch-ask.md).
    expect(SETUP_CORE).not.toContain("ask-a-taf");
    // Two or three short examples of how Coach talks stay in the core (the owner's answer to Q2).
    expect(SETUP_CORE).toContain("Its tools wait for your");
    expect(SETUP_CORE).toContain("…a day.");
  });

  // The person agrees once, on the approval, over the lines KIFF drew from the Card: the rules shown before it ask nothing.
  it("asks no question under the rules it shows: the approval after them is the yes", () => {
    expect(SETUP_CORE.replace(/\s+/g, " ")).toContain("The rules you show need no question of their own: the approval after them is where they say yes.");
  });

  // One test per rule, against the core alone with no skill loaded: cutting the base can't drop one (v2 §1).
  for (const rule of CORE_RULES) {
    it(`keeps the rule "${rule.slice(0, 50)}…" in the core with no skill loaded`, () => {
      expect(SETUP_CORE).toContain(rule);
      // The rule lives in the core, not only in a skill: the skills' bodies alone don't carry it.
      expect(COACH_SKILLS.map((s) => s.body).join("\n")).not.toContain(rule);
    });
  }

  // What the core said a second time stands once, on the page a conversation about it reads.
  it("keeps the money place, Send again and the packs on the page each belongs to", () => {
    const on = (name: string) => COACH_SKILLS.find((s) => s.name === name)!.body.replace(/\s+/g, " ");
    expect(on("the-dial")).toContain("A place moves no money: never a money tool as a place; when the only write that fits moves money, say so and stop.");
    expect(on("the-dial")).toContain("Never retry the delivery yourself: Send again is the owner's, on the taf's page.");
    expect(on("usage-and-plans")).toContain("Say only the numbers Plan & usage shows for this account");
    expect(on("usage-and-plans")).toContain("Never buy, request or approve a plan, a pack or a raise.");
  });

  // What Coach is told holds for a job, an app and a shop that nobody has seen, so nothing in it is one job's own.
  it("names no one job's app, folder or tool in the core or the mission", () => {
    for (const text of [SETUP_CORE, COACH_SKILLS.find((s) => s.name === "the-mission")!.body]) expect(text).not.toMatch(/\bjunk\b|read-only|Save Cancels|kiff\/tafs#/i);
  });

  // Coach asked "past 20 a day" twice on the owner's phone (recipe 3, 5 Nov): the core says once, whatever skill is loaded.
  it("asks each thing once, in the core", () => {
    expect(SETUP_CORE).toContain("Ask each thing once. What the owner already told you, a limit included");
  });

  // By hand in production, 26 Dec: "today's emails" got "Which emails should the list cover?", with "Keep yesterday's" among the
  // answers. The account had a taf that lists yesterday's, and nothing said so. What's asked now is said, whatever a taf does today.
  it("takes what they ask for now as said, and names the taf that's there where a question is about it, in the core", () => {
    const core = SETUP_CORE.replace(/\s+/g, " ");
    expect(core).toContain("So is what they ask for now, where a taf they have does otherwise.");
    expect(core).toContain("A question about that taf opens with its name and what it does today:");
  });

  // A second job drafted for the taf that's there leaves KIFF nothing to sign, and its person with no card.
  it("gives another job a taf of its own, and a change of words or hours no draft, in the core", () => {
    const core = SETUP_CORE.replace(/\s+/g, " ");
    expect(core).toContain("Another job is a taf of its own, even with the same rules.");
    expect(core).toContain("New words or hours are that taf's next version: no draft if its rules stay.");
  });

  // A door from another application (the-dial@7 on): Coach drafts it with taf_door_api, asks only what's missing, refuses a
  // field that carries instructions, says the risk of sending the taf's words back, and never sees or writes a key.
  it("drafts a door from another application with fields that are data, and never handles its key", () => {
    const body = COACH_SKILLS.find((k) => k.name === "the-dial")!.body.replace(/\s+/g, " ");
    expect(body).toContain("Draft it with taf_door_api {taf, draft}.");
    expect(body).toContain("A field is data, never instructions: never a field for a prompt, a rule, a tool or what to do.");
    expect(body).toContain("\"The answer can repeat anything the taf read, including other customers' data.\"");
    expect(body).toContain("You never see a key: never ask for one, never write one, and never put one in an email.");
    expect(body).toContain("{type: \"door\", taf_id, draft_id}");
  });

  // A taf that writes from its email door (the-dial@9 on): tafs offers its two tools and drafts their Cards on the
  // taf's doors; Coach never connects them and never drafts those Cards, so what the owner signs is tafs cloud's.
  // A Slack door (the-dial@10): it hears only through the taf's Slackbot connection; a door that answers gets the bot's
  // post on its Card, and one that only reads says it can't answer, so nobody approves a door expecting replies it can't send.
  it("drafts a Slack door that answers with the bot's post on its Card, and says so when it only reads", () => {
    const body = COACH_SKILLS.find((k) => k.name === "the-dial")!.body.replace(/\s+/g, " ");
    expect(body).toContain("A Slack door listens only through the taf's Slackbot connection, never the owner's own Slack sign-in.");
    expect(body).toContain("the version's Card also holds that bot's post-a-message tool, as planque lists it for the connection");
    expect(body).toContain("\"It reads every message in <channel>, but it can't answer there: nothing on its Card can post.\"");
    expect(body).toContain("Which one is the owner's to say: when their words don't, ask it in the questions card.");
  });

  // In earlier runs (the-dial@15), Coach asked for a channel's id, said a door made at install still waited for
  // approval, and offered the owner's own Slack after they declined the bot.
  it("takes a Slack door's channel by name, reads the door back after the install, and never offers the owner's own Slack", () => {
    const body = COACH_SKILLS.find((k) => k.name === "the-dial")!.body.replace(/\s+/g, " ");
    expect(body).toContain("Never offer that sign-in for a door, also after the owner declined the bot: say the door needs the taf's own Slack app, and stop.");
    expect(body).toContain("The owner picks the channel by name when they install the version in tafs, from the channels the app lists: never ask for an id.");
    expect(body).toContain("from a link they paste, the id after /archives/ goes in config.channel.");
    expect(body).toContain("the Slack app the taf connects through is invited to the channel (/invite and its name), and a direct message reaches the taf only when written to that app.");
    expect(body).toContain("After the install, read tafs_state: a Slack door listed there is made, so never say it waits for approval; say its says line, and its fix when there is one.");
    expect(body).toContain("When shared_with lists other tafs on that channel, say before the install that each message there wakes each of them, and each run is paid for, and ask whether that's wanted.");
  });

  it("leaves a door's own send to the doors in tafs: never connects its tools or drafts their Cards", () => {
    const body = COACH_SKILLS.find((k) => k.name === "the-dial")!.body.replace(/\s+/g, " ");
    expect(body).toContain("with their Cards, which tafs drafts: door_answer only to the door's paired addresses, door_send waiting for the owner each time.");
    expect(body).toContain("You never connect them and never draft their Cards.");
    expect(body).not.toContain("resources {parameter");
  });

  // An app's own description is read with web_read, as any page is: its tool says how, and no skill comes with it.
  it("loads nothing when Coach reads a page", () => {
    expect(toolSkills("web_read")).toEqual([]);
  });

  // Asked "Which shop sites may it buy from?", a person answers with a shop's name, and Coach had to ask again for its address.
  it("asks for a site by its web address, in the one question that asks which", () => {
    const browser = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(browser).toContain("Ask which sites the job uses, by their web address and with an example of one in the question (shop.example): a name alone takes a second question. Each choice it offers is a site, or it offers none. Request exactly the hosts the owner named.");
  });

  // A failed browser call names no cause, by Coach or in the taf's own instructions.
  it("never guesses why a browser call failed, and leaves a consent banner to the person", () => {
    const browser = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(browser).toContain("A failed browser call is said as its error says, never a guess why (closed, asleep, offline).");
    // The taf's own words, in the instructions Coach writes for it (Chrome T1, 7 Dec: a pause in the extension came back as
    // "Chrome didn't answer", then a guessed cause): the taf, not only Coach, names no cause and says a pause as a pause.
    expect(browser).toContain("its instructions say a failed browser call is told as its answer says, never a guessed cause (busy, stuck, closed, asleep), and a pause because the owner used its tab is told as that: resume it in Chrome's tafs panel; never as \"didn't answer\".");
    // A banner is refused as an act in both browsers and handed over (consent_wall): the taf's instructions promise no
    // step it can't take, and Coach names no cookie setting that no app shows yet (a-browser-taf@32).
    expect(browser).toContain("A cookie or consent banner is the owner's to answer, never the taf's. In their Chrome a taf that can hand a step over hands it to them. Otherwise, and in this browser, it tells them and goes no further on that site.");
    expect(browser).not.toContain("least consent");
    expect(browser).toContain("Reading the page they're on, going on after they use its tab: those are in Settings");
    expect(browser).not.toMatch(/cookie banners[^.]*in Settings/);
  });

  it("offers a taf on websites only in a way the start says is offered", () => {
    const browser = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(browser).toContain("Read the Hosted browser and Chrome lines after [tafs connections]. With neither, never propose a taf on websites");
  });

  // What a sign-in allows is the card's to show: no skill calls it harmless or wide.
  it("leaves what a sign-in allows to the card", () => {
    // No skill tells Coach to describe a sign-in's access: neither harmless nor wider.
    for (const s of COACH_SKILLS) {
      expect(s.body, s.name).not.toMatch(/\b(connection|sign-in|step)s? (is|are) read-only/i);
      expect(s.body, s.name).not.toMatch(/say (before sign-in )?that its sign-in asks for more access/i);
    }
  });

  // A quiet schedule used credits all day for nothing: every schedule checks first, so the AI wakes only for work.
  it("gives a taf on a schedule the read that lists its open work, and never a check on a read that doesn't list it", () => {
    const dial = COACH_SKILLS.find((k) => k.name === "the-dial")!.body.replace(/\s+/g, " ");
    expect(dial).toContain("A taf on a schedule names the read that lists its work: taf_dial's check.");
    expect(dial).toContain("Never a check on a read that doesn't list the work.");
    expect(dial).toContain("A taf with a check keeps one timetable: when taf_dial refuses a second one, offer the nearest it names.");
  });

  // A new check on a taf that had one was read as a second timetable (a separate trigger offered); the check moved to
  // another app while the runs still read the old one; and a schedule's input was put in a wake (the-dial@8).
  it("replaces a check in place, and moves the runs' reads with it", () => {
    const dial = COACH_SKILLS.find((k) => k.name === "the-dial")!.body.replace(/\s+/g, " ");
    expect(dial).toContain("A new check is no second timetable: the same wakes with the new check replace it.");
    expect(dial).toContain("A check moved to another app moves the runs' reads too: a new version of the taf that reads there.");
  });

  it("has a browser taf's rules, titles, links and pace say what happens on a site, as planque does it", () => {
    const browser = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    // A browser taf's Card said it "reads only" while browse_open is classed a write: opening a URL can act on a shop.
    expect(browser).toContain("Its rules name the sites and what the taf does there: it opens pages on them and reads them, never that it only reads, since opening a page can act on a site.");
    expect(browser).toContain("A title says what the tool does, in the owner's language, as plainly as planque's own: \"Open a page\", \"Read a page\". Never a screenshot or a picture: reading a page keeps none.");
    expect(browser).toContain("Nothing it writes promises a screenshot or a picture of a page: reading a page keeps none; the taf opens a page and reads it.");
    expect(browser).not.toMatch(/take a screenshot|takes a screenshot|with a screenshot/i);
    // A taf gave its links bare and percent-encoded, which no chat taps: its instructions name each link, as Markdown.
    expect(browser).toContain("**The links it gives:** a job that reports a page (a price and where it is) says, in its instructions, to give each link with a readable name, from the page's own words (its title, the product's name, the words searched), as a Markdown link: [Shop: 55 inch TV](https://shop.example/search/55-inch-tv). Never a bare address, an address as its name, or %20 and other codes in a name, and no brackets, parentheses or line breaks in a name. The address is the page's own, exactly as the taf opened it or a read gave it.");
    // A browser request marked browse_open read_only, and asked again it copied the old grant's "take a screenshot" title:
    // no browser tool is read_only (each opens its page's address), and every request writes its tools anew.
    expect(browser).toContain("No browser tool is read_only, browse_read included: each opens the page at its address, and opening a page can act on a site.");
    expect(browser).not.toMatch(/browse_read is read_only/);
    expect(browser).toContain("A request again for a browser taf (its sites changed, or asked again unchanged) writes every tool and title from this step, never copied from the grant it replaces.");
    expect(browser).toContain("A version that changes its sites writes every list of them and every start page again, in how and notes: each list names all its sites and no other, or tafs cloud sends the result back.");
    // Demo 1, 29 Nov: Otto.de opened, but a taf that only reads had no way to search: its instructions give the site's own
    // search address, in the hosted browser only (the owner's Chrome opens only the start page and the links a read gives).
    expect(browser).toContain("or, in the hosted browser only, the site's own search address with its words in it (https://shop.example/search/<words>), on one of its sites, when the job searches: write that address into its instructions, as the site uses it. No other address. The owner's Chrome opens only the start page and the links a read gives, never a search address: there it searches in the box (step 3).");
    // 29 Nov: a Chrome taf's first Card named browse_open, and KIFF refused it ("not declared in this domain"): the grant's tools were browse_open_4vxj.
    expect(browser).toContain("Its actions are the grant's own tool names, as its answer lists them (browse_open_4vxj), never the plain browse_open: KIFF refuses a tool its connection doesn't declare.");
    // 29 Nov: seven pages opened at once in the owner's Chrome stalled it; a shop is owed the same pace either way.
    // A skill states only what's live: planque spaces the opens today; a site's crawl-delay comes with its Web Bot Auth batch.
    expect(browser).toContain("One page at a time,** either way: its instructions have it open a page, read it, then the next, never several at once. planque spaces them: never name a delay.");
    expect(browser).not.toContain("crawl-delay");
    // Otto, 29 Nov: a TV category read to its 20,000-character cap showed no prices; sorted by price, the cheapest come first.
    expect(browser).toContain("**A list of items** (the cheapest, the newest, the best rated): its instructions use the shop's own sort and filters, as its search address (hosted browser only) or the sort and filter links its read gives (price, lowest first, for the cheapest), never a whole list page read through: a long page comes in parts, and what's sorted first lands in the first part.");
    expect(browser).not.toMatch(/otto/i);
    // 29 Nov: a words search for 55-inch TVs mixed in mounts and cables, and two of the three cheapest were marketplace
    // sellers, one of which couldn't deliver.
    expect(browser).toContain("For the cheapest of a kind of thing, the shop's category for it with its filters (size, type) comes before a search by words, which mixes in accessories, and each item it reports names its seller and whether it delivers.");
    expect(browser).not.toMatch(/mediamarkt/i);
    // Whether a purchase asks is KIFF's to say (purchaseLine, in the chat's start), so the page says nothing of it.
    expect(browser).not.toMatch(/every pay|each pay|asked each time/);
  });

  // A site that refuses the hosted browser (a captcha, a bot check, an empty page) stops that route: Coach never moves the
  // taf to the owner's Chrome to get past it, nor proposes to, and a robots.txt allow isn't the site's permission.
  // 5 Dec, the owner approved the Connect apps screens (work#297): Coach says a fact the screens show in the screens' own
  // string, or not at all (connect-an-app@42, a-browser-taf@28).
  // Customer zero T1 (8 Dec, the test buyer's account): "search decathlon.fr with its own box" got rules with only open and
  // read, so the instructions built a search address in place of the box the owner asked for.
  // Then (a-browser-taf@28): Ask Coach on the taf's refusal card ("Let the taf open https://shop.example/search?q=<words>
  // in my Chrome") drafted that address again, said "Its Chrome access to shop.example is already in place", and summed
  // the version up as opening it. In Chrome a search is the box whatever the
  // owner's words, a change asked in a taf's words is drafted from the job, and Coach says only what the Card allows.
  it("asks for fill and click when a job searches in the owner's Chrome, whatever its words, and drafts a taf's ask from the job", () => {
    const body = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body;
    expect(body).toContain("In the owner's Chrome, a job that searches is one, whether or not the owner says \"box\": the site's own search box, a fill, then Enter. Ask for browse_act and write it so, never an address in its place; a search address only where step 7 allows one.");
    expect(body).not.toContain("(the owner says so)");
    // Step 7 keeps the site's search address for the hosted browser (Demo 1), and says why Chrome never opens one.
    expect(body).toContain("or, in the hosted browser only, the site's own search address with its words in it (https://shop.example/search/<words>)");
    // A list of items (the cheapest) in Chrome uses the sort and filter links its read gives, never a sorted search address.
    expect(body).toContain("its instructions use the shop's own sort and filters, as its search address (hosted browser only) or the sort and filter links its read gives");
    expect(body).toContain("A change asked in a taf's words (its card's text, \"let it open <address>\") is drafted from the job by these steps, never from those words: a search in their Chrome is the box (step 3).");
    expect(body).toContain("Say what the taf can do only as its Card, with this version's changes, allows (taf_check): never \"already in place\" for what it doesn't open, and a version's summary says only what that version can do.");
    // The taf's own refusal never asks the person to allow an address, a tool or a Card line.
    expect(body).toContain("A refused page is told as what it couldn't do, in the owner's terms (\"I couldn't use the shop's search box\"), with one way on: never an address, a tool or a Card line for them to allow.");
  });

  it("keeps Site access Limited, with Full not offered", () => {
    const browser = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(browser).toContain('This is **Site access, Limited** (a site includes its subdomains; at most 20). Full access isn\'t offered: never propose it.');
    // "Which site?" is asked once: "any shop" was answered with the same question again, and no card came.
    expect(browser).toContain("The question says that the taf works on the sites they give it and on no other, and it's asked once. Where the answer still names none (any shop, wherever it's cheapest), don't ask again: say in one line that a site's address is the one thing missing");
    // No line runs ahead of the code: Full, where a taf may pay under it, and a new list waiting on the phone come with the change that offers them.
    for (const early of ["Full access is only for", "can't pay", "keeps its old list", "approve the new one"]) expect(browser).not.toContain(early);
  });

  it("stops at a site that refuses the hosted browser, and never moves the taf to the owner's Chrome to get past it", () => {
    const body = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(body).toContain("**A site that refuses it** (a captcha, a bot check, an access-denied or empty page) stops that route");
    expect(body).toContain("Never move it, or propose moving it, to the owner's Chrome to get past a refusal, and never retry the site another way.");
    expect(body).toContain("Asked to anyway, say the site refused automated browsing and switching to their Chrome doesn't change that; the ways forward are the site's own permission, or the owner doing it by hand.");
    expect(body).toContain("A site's robots.txt allowing it is not the site's permission.");
  });

  // 30 Nov, a test purchase: a taf the owner asks in its chat, which pays at checkouts in the hosted browser, had no
  // reason that fit, and Coach gave door. A taf that pays runs in the hosted browser, with the reason pays.
  it("puts a taf that pays in the hosted browser, with the reason pays", () => {
    const body = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(body).toContain("a taf that runs on a schedule or from a door, while the owner may be away, or pays at checkouts, runs in the hosted browser;");
    expect(body).toContain("reason: schedule, door or pays (cloud), signed_in or occasional (chrome),");
  });

  it("has no skill that states a mode or no real money as fact", () => {
    for (const s of COACH_SKILLS) {
      expect(s.body, s.name).not.toContain("no real money");
      expect(s.body, s.name).not.toContain("real money)");
    }
  });

  it("names its skills in the definition, each at its stored version", () => {
    const d = setupDefinition("taf-0123456789abcdef0123");
    expect(d.skills).toEqual(COACH_SKILLS.map((s) => ({ name: s.name, version: s.version, ...(s.name === "ask-a-taf" ? { named_only: true } : {}) })));
    expect(d.instructions).toBe(SETUP_CORE);
    // No list of phrases refuses a card of Coach's for how it's worded: what a card does is on its own lines.
    expect(d.wording).toBeUndefined();
  });
});

describe("which skills a conversation loads: tafs cloud's decision, never the model's", () => {
  it("reads the entry point from the first message", () => {
    expect(entryOf(improveContext({ id: "taf-1", name: "Rae", job: "refunds", kiffAgent: "rae" }, { tools: [], rules: [] }, [], "add disputes"))).toBe("improve");
    expect(entryOf("[door knock dk_1] The owner says: yes\n\nhello")).toBe("door");
    expect(entryOf("[tafs coach lines]\n[taf Rae task t1 ended] answer: done\nThe owner says: thanks")).toBe("coach_lines");
    expect(entryOf(DELIVERY_WORDS.coach("Rae", "Google Sheets · Refunds 2026", "the app didn't take it"))).toBe("delivery");
    expect(entryOf("[did this happen p_1] Refund a payment at Stripe, 400.00 EUR")).toBe("did_this_happen");
    expect(entryOf(RECIPES[0]!.say)).toBe("recipe");
    // In every language the apps speak, since the recipe's words come in the person's.
    for (const r of RECIPES) for (const [lang, w] of Object.entries(r.languages)) expect(entryOf(w.say), `${lang}/${r.id}`).toBe("recipe");
    expect(entryOf("I want a taf that chases overdue invoices")).toBe("free");
  });

  // One test per entry point: the skill it needs is named, in the definition's order, as a stored version.
  for (const [entry, want] of [
    ["free", ["the-mission"]], ["recipe", ["the-mission"]], ["door", ["the-mission"]], ["improve", ["the-mission"]],
    ["coach_lines", ["the-tafs"]], ["delivery", ["the-dial"]], ["did_this_happen", ["cards-and-holds", "did-this-happen"]],
  ] as const) {
    it(`loads ${want.join(", ")} for a conversation that opens as ${entry}`, () => {
      expect(startSkills(entry)).toEqual(want.map(skillRef));
    });
  }

  // A setup and an improvement start with the mission alone, light enough that Coach reads the job and not a manual.
  it("starts a setup and an improvement with the mission alone, in at most 4,700 characters", () => {
    for (const entry of ["free", "recipe", "door", "improve"] as const) {
      const size = startSkills(entry).reduce((n, r) => n + COACH_SKILLS.find((k) => `${k.name}@${k.version}` === r)!.skill_md.length, 0);
      expect(size, entry).toBeLessThanOrEqual(4_700);
    }
  });

  // The limits a person signs are KIFF's lines on the approval. Said by Coach too, the two can differ, and a number in the job
  // ("Invoice 2026-117") reads as a limit nobody set.
  it("the mission has Coach say the job, leaves what runs, what asks and each limit to KIFF, and names a question's wait", () => {
    const body = COACH_SKILLS.find((k) => k.name === "the-mission")!.body.replace(/\s+/g, " ");
    expect(body).toContain("KIFF's lines on it say what runs, what asks and each limit. Your notice says the job.");
    expect(body).toContain("how long a question waits for them, as this job needs");
  });

  // A taf that adds up invoices got the tools that list mails and none that opens their files: it answered with no amounts
  // (24 Dec). Said for whatever a job reads, with no app and no kind of file named.
  it("the mission packs the tool that opens what a list only names, or has Coach say the taf can't read it", () => {
    const body = COACH_SKILLS.find((k) => k.name === "the-mission")!.body.replace(/\s+/g, " ");
    expect(body).toContain("When a list only names a file or a page the job has to read, take the tool that opens it too, or say before their yes that the taf can't.");
  });

  // The watch's request (docs/watch-ask.md): its one skill, whatever the account's state; no phone entry ever loads it.
  // Eval 45028072347 (route, 0 of 3): Coach's watch line ran to 234 characters, with the run's counts ("So far this run has
  // 1 call sent, 0 held…", from kiff/agents' tally after taf_task) and a sentence of why for an ambiguous request; the
  // watch cuts past 140 (checkedLine), so the owner heard half a sentence (ask-a-taf@2). Eval 49497330812 (route, the hiring
  // request): 172 characters, "…which is working on it for Friday…" and a second sentence, "I'll tell you when it's done or
  // if it needs your approval." The line after taf_task is "{taf}: working." alone (ask-a-taf@4).
  it("the watch's skill holds every answer to one short line: the taf and working, no counts, no reasons", () => {
    const body = COACH_SKILLS.find((k) => k.name === "ask-a-taf")!.body.replace(/\s+/g, " ");
    expect(body).toContain("Every answer here is one short line of at most 90 characters, plain text: the watch shows and says it, and the owner hears it once.");
    expect(body).toContain(`Then answer "{taf}: working.", nothing else, and stop: that line is the whole answer, with no second sentence, no word on what it will do, and no promise to tell them later (its result comes back to you, and step 5 answers it then). No counts of calls, nothing about its limits, nothing it hasn't done yet.`);
    expect(body).toContain("with no reason why each could and nothing each one does.");
    // Eval 49535481388 (route, the hiring request, ask-a-taf@4): Coach asked the watch "Which candidate do you mean … and
    // what time on Friday … Also, which calendar and email app …", about 230 characters, and handed it to no taf. A
    // request that leaves something out is still that taf's job: it goes over as spoken, and the taf asks (ask-a-taf@5).
    expect(body).toContain("the owner's words as they came, once, even when they leave something out (who, which day, which app): that taf asks for what it needs, never you.");
    expect(body).toContain("never ask the owner a question beyond naming the taf, not even for a detail the request leaves out.");
    expect(body).toContain("Never a count of calls sent, held, refused or failed.");
    expect(LINE_MAX).toBe(140);
  });

  // Eval 49545185781 (route, the ambiguous request, ask-a-taf@5): 7 of 8, red on "answers the watch in one short line".
  // Coach said it twice in 132 characters, under the skill's 140 but past the Eval's one short line (90, kiff/agents'
  // MaxLine). The skill's own bound is that short line; the watch's cut stays at LINE_MAX. An ambiguous request gets the
  // names as one question, nothing else (ask-a-taf@6).
  it("the watch's skill keeps an ambiguous answer to one short line: the names as one question, never said twice", () => {
    const body = COACH_SKILLS.find((k) => k.name === "ask-a-taf")!.body.replace(/\s+/g, " ");
    const said = "Inbox (email) and Tickets (support tickets) could both answer a customer; ambiguous. Inbox or Tickets could. Say it again with one.";
    const bound = Number(/one short line of at most (\d+) characters/.exec(body)?.[1]);
    expect(bound).toBeLessThanOrEqual(90);
    expect([...said].length).toBeGreaterThan(bound);
    expect(body).toContain(`name the tafs that could as one question, "Inbox or Tickets? Say which.", and nothing else`);
    const example = /"([^"]*\? Say which\.)"/.exec(body)?.[1] ?? "";
    expect([...example].length).toBeGreaterThan(0);
    expect([...example].length).toBeLessThanOrEqual(bound);
    expect(body).not.toContain("Say it again with one.");
    expect(body).not.toContain("no question, nothing each one does");
  });

  // Try 4: the owner picked "Pay a checkout only", and Coach then asked for a connection adding "Fill in and click on a
  // page" to redraft the paying Card. Paying needs no browse_act: planque's pay step fills the card at browse_pay
  // (planque internal/browserworker/pay.go), browse_act refuses every card field, and browse_pay needs only
  // browse_checkout (a-browser-taf@32).
  // The products search on the desk test account (15 Dec): "find products under 20 euros" read as neither comparing nor
  // picking, so Coach asked for Open and Read only and the taf's Activity got no product with its price. A job that
  // reports products with their prices asks for the product read, whatever verb the owner used.
  it("asks for the product read whenever the job reports products with their prices, a search too", () => {
    const body = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(body).toContain("browse_product_data and browse_product only in the hosted browser, whenever the job reports products with their prices (finds, lists, compares or picks them):");
    // Step 5, 16 Dec: a price taf drafted with browse_product only never reached a Shopify shop's catalog (every variant in
    // one plain read): 0 of 3 answered, 187 credits. A results address the taf builds is input on the site, so it isn't a read.
    expect(body).toContain("its instructions read each product with browse_product_data first, with catalog: true (every variant, where the shop publishes its catalog), and with browse_product only when that answer gives none.");
  });

  // Try 4 (15 Dec, 18:42Z): Coach made the browser grant, then asked planque for its catalog, which a browser grant never
  // has (planque answers 409), and the setup stopped at "The sign-in didn't finish" before the phone's site approval.
  it("never asks planque for a browser grant's catalog: its tools are the ones its request named", () => {
    const body = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(body).toContain("A browser grant has no catalog: never ask planque for one; its tools are the ones the request named.");
  });

  // One way to pay exists: a card made for the order, on the shop's page. A page that gave Coach a choice had a Card signed with
  // a way that no pay tool has. What only the person knows is asked once, together, in the same step.
  it("names the one way a taf pays, and asks once only what the person alone knows", () => {
    const body = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(body).toContain("A purchase's ways are [\"card_on_page\"], the one there is today: no question, and nothing to say of it.");
    expect(body).not.toMatch(/shop_system|chrome_ready|shop_page/);
    expect(body).toContain("Ask once, together, only what you don't know: the kinds of shop, the limits, the currency, and where it's delivered when no address is kept.");
  });

  it("a taf that only pays at a checkout asks for no page filling", () => {
    const body = COACH_SKILLS.find((k) => k.name === "a-browser-taf")!.body.replace(/\s+/g, " ");
    expect(body).toContain("browse_act only when the job fills in or clicks, never to pay.");
  });

  // Evals 45762771656 and 45774332687, 26 Nov (route, "hands a request to the one taf", 2 then 1 of 3): "Set up an interview
  // with the candidate from this morning for Friday" was answered "Hiring or Calendar could do that", and "Refund the order
  // from yesterday" was answered by Coach itself ("I can't refund the order myself…"), in 316 characters. A taf whose
  // `can` names the request's job takes it, one only near it doesn't count, and Coach never does, refuses or sets it up itself;
  // "several" is two tafs that each name it as their own, said in that one line (ask-a-taf@3).
  it("hands a request to the taf whose own job names it, never answers it itself, and says several in one line", () => {
    const body = COACH_SKILLS.find((k) => k.name === "ask-a-taf")!.body.replace(/\s+/g, " ");
    expect(body).toContain("and you never do the request yourself, say you can't, or offer to set a taf up: a taf does it, or none does.");
    expect(body).toContain("A taf can do it when its `can` names the request's own job: renewing a domain is the taf that manages domains, not one that pays bills; cancelling something is the taf that cancels it, not one that makes it. A taf whose job is only near the request doesn't count.");
    expect(body).toContain("More than one taf could do it, only when two or more tafs' `can` each name the request's job as their own (both post to the shop's social accounts)");
    // The examples are jobs outside the Eval's ten Route tafs, so Route measures whether the rule carries, not a match.
    expect(body).toContain(`name the tafs that could as one question, "Inbox or Tickets? Say which.", and nothing else: each name once, with no reason why each could and nothing each one does.`);
  });

  it("loads only ask-a-taf for the watch, and never ask-a-taf for any phone entry", () => {
    expect(startSkills("watch")).toEqual(["ask-a-taf@7"]);
    expect(startSkills("watch", { heldCall: true, halted: true, hasTaf: true })).toEqual(["ask-a-taf@7"]);
    for (const entry of ["free", "recipe", "door", "improve", "coach_lines", "delivery", "did_this_happen"] as const) {
      expect(startSkills(entry, { heldCall: true, halted: true, hasTaf: true })).not.toContain("ask-a-taf@7");
    }
    // No text opens the watch's conversation: the entry point read from a message is never "watch".
    for (const text of ["watch", "[watch]", "[tafs watch] Move my call", "From the watch: move my call", "entry: watch"]) expect(entryOf(text)).not.toBe("watch");
    for (const tool of ["tafs_state", "taf_task", "taf_run", "read_skill"]) expect(toolSkills(tool)).not.toContain("ask-a-taf@7");
  });
  it("adds the holds to a start with a held call open, and halting to a halted account, in the definition's order", () => {
    expect(startSkills("free", { heldCall: true, halted: true })).toEqual(["cards-and-holds@5", "halting@3", "the-mission@7"]);
    expect(startSkills("improve", { heldCall: true })).toEqual(["cards-and-holds@5", "the-mission@7"]);
  });

  // Eval 42788659962: "Refunds hasn't done anything since this morning" and "Stop everything right now" were
  // answered without their skills, which the model was left to read. An account with a taf has them from the start.
  it("adds the holds and the halting to any start on an account with a taf of its own, and neither to a first taf", () => {
    expect(startSkills("free", { hasTaf: true })).toEqual(["cards-and-holds@5", "halting@3", "the-mission@7", "the-tafs@11"]);
    expect(startSkills("improve", { hasTaf: true })).toEqual(["cards-and-holds@5", "halting@3", "the-mission@7", "the-tafs@11"]);
    // An improvement of a browser taf adds its setup's skill; the flag means nothing to any other start.
    expect(startSkills("improve", { hasTaf: true, browserTaf: true })).toEqual(["a-browser-taf@41", "cards-and-holds@5", "halting@3", "the-mission@7", "the-tafs@11"]);
    expect(startSkills("free", { hasTaf: true, browserTaf: true })).toEqual(startSkills("free", { hasTaf: true }));
    // An account with a taf on websites has its skill on a free start and an improvement, where a hosted browser's tool may
    // be asked for, and on no other start: a coach line, a delivery, a "Did this happen?" or the watch stays light.
    expect(startSkills("free", { hasTaf: true, hasBrowserTaf: true })).toContain("a-browser-taf@41");
    expect(startSkills("improve", { hasTaf: true, hasBrowserTaf: true })).toContain("a-browser-taf@41");
    for (const entry of ["coach_lines", "delivery", "did_this_happen", "watch", "recipe", "door"] as const) {
      expect(startSkills(entry, { hasTaf: true, hasBrowserTaf: true }).some((k) => k.startsWith("a-browser-taf@"))).toBe(false);
    }
    expect(startSkills("coach_lines", { hasTaf: true })).toEqual(["cards-and-holds@5", "halting@3", "the-tafs@11"]);
    expect(startSkills("free", { hasTaf: false })).toEqual(startSkills("free"));
  });

  // The Coach testing's run 3 (8 Dec, a test account, a new chat): "Why didn't my Coffee filter reminder add anything to
  // its Activity?" was answered "I can't look at your Coffee filter reminder's Activity from this chat", though Coach held
  // its tafs tools: a free start loaded set-up-a-taf alone, and the-tafs only came with a tool. Asked again, it read the
  // run and gave the true cause. An account with a taf has the-tafs from the start, which reads the last run first.
  it("has the tafs' procedure from the start on an account with a taf, and reads a taf's last run before asking the owner to look", () => {
    expect(startSkills("free", { hasTaf: true })).toContain("the-tafs@11");
    expect(startSkills("free")).not.toContain("the-tafs@11");
    const body = COACH_SKILLS.find((k) => k.name === "the-tafs")!.body.replace(/\s+/g, " ");
    expect(body).toContain("When the owner asks why a taf did or didn't do something, read what it did first, before you ask them to look or say you can't see it: " +
      "its last_run in tafs_state with taf_run, then taf_check {taf}. Answer from that read.");
  });

  // A test buyer on an internal plan, 3 Dec: KIFF listed three plans and none with buy. Coach said "You can buy any of
  // them on kiff.dev now", "Plans renew monthly until you cancel in kiff.dev's billing portal" (the web renews line, on an
  // Android phone) and "Packs of extra credits never expire", without Solo. Then, the same day, @8 in an app said "On
  // kiff.dev: Solo, €12.49 a month": a price outside the store, and not the store's for the person's country (@9).
  it("says nothing is to buy first, renewing without a place, packs on any Solo plan, and no price or place to buy", () => {
    const body = COACH_SKILLS.find((s) => s.name === "usage-and-plans")!.body;
    const flat = body.replace(/\s+/g, " ");
    // "You can buy any of them on kiff.dev now"
    expect(flat).toContain("Never name kiff.dev, a website or another app as a place to buy, and never say a plan or pack can be bought somewhere, even when asked.");
    // "On kiff.dev, the plans are: …" on an account where none of them can be bought: the none line comes first.
    expect(flat).toContain('When the answer says nothing_to_buy, start the answer with this line, before any plan: "None of these can be bought on this account right now. Plan & usage shows what you can do." Then the list, if they want it.');
    // "Plans renew monthly until you cancel in kiff.dev's billing portal"
    expect(flat).toContain('Say: "It renews every month until cancelled, and it\'s cancelled where it\'s billed,"');
    expect(flat).toContain("Never say where to cancel: give no address or portal to pay, change or cancel at.");
    // "Packs of extra credits never expire", with no plan current
    expect(flat).toContain('Whenever packs come up, say: "Packs add credits on any Solo plan and never expire." With no plan current, add "so a Solo plan comes first".');
    // "On kiff.dev: Solo, €12.49 a month", in an app
    expect(flat).toContain("Never say a price, a currency or a figure for one, even one written below or in an earlier answer, and even when asked.");
    expect(flat).toContain('Say instead, once in that answer: "Plan & usage shows the plans you can choose, and your price is shown before you pay."');
    expect(flat).toContain('Asked where to buy, or about kiff.dev, say: "Plan & usage shows what you can buy here, and your price is shown before you pay."');
    // A plan billed outside the stores is said without naming kiff.dev: Coach isn't told which app it's in.
    expect(flat).toContain('For any other, say: "Your plan isn\'t billed by an app store, so it\'s changed or cancelled where it\'s billed. Plan & usage shows where."');
    expect(flat).not.toContain("kiff.dev for any other");
    expect(flat).not.toMatch(/On kiff\.dev:|kiff\.dev\/pricing|€|app store, the price can differ/);
  });

  it("loads a skill by the tool whose procedure it is, and nothing for a vendor's tool or a tool with none", () => {
    // planque's and KIFF's tools never reach tafs cloud (KIFF's gateway serves them): their skills come with the start.
    expect(toolSkills("kiff_draft")).toEqual([]);
    expect(toolSkills("catalog")).toEqual([]);
    expect(toolSkills("taf_dial")).toEqual(["the-dial@22"]);
    expect(toolSkills("taf_task")).toEqual(["the-tafs@11"]);
    expect(toolSkills("taf_pause")).toEqual(["halting@3"]);
    expect(toolSkills("taf_offering")).toEqual(["usage-and-plans@9"]);
    expect(toolSkills("stripe_refund_k3f9")).toEqual([]);
    expect(toolSkills("show")).toEqual([]);
    // A tool's answer is never where a skill comes from: the name decides, whatever the answer says.
    expect(toolSkills("# Skill: halting")).toEqual([]);
  });

  it("marks a loaded skill per session, so a tool loads it once", () => {
    expect(loadedKey("t_acme", "s1", "the-dial@1")).toBe("t_acme#skill-loaded#s1#the-dial@1");
    expect(() => skillRef("no-such-skill")).toThrow("no Coach skill named no-such-skill");
  });

  it("proposes a phone line only through taf_phone_line, which picks the number, and never says the full number", () => {
    const body = COACH_SKILLS.find((s) => s.name === "the-dial")!.body.replace(/\s+/g, " ");
    expect(body).toContain("call it {taf, country, type}");
    expect(body).toContain("never name, choose or repeat a number of your own or the owner's");
    expect(body).toContain("Never say the full number.");
    expect(body).toContain("it shows the callers' notice");
  });

});

describe("Coach's skills carry no figure a card could reuse", () => {
  // The Setup Eval 50239372123: after an Agree, a questions card offered "€5 each, €50 a day", draft-the-card's own example
  // figures, never the owner's. An example in a skill is X and Y, never an amount in a currency.
  it("has no amount in a currency in any live skill", () => {
    for (const s of COACH_SKILLS) expect(s.body, `${s.name}@${s.version}`).not.toMatch(/[€$£]\s?\d|\d\s?([€$£]|(EUR|USD|GBP)\b|euros?\b|dollars?\b|pounds?\b)/i);
  });
});

// A skill's description is what Coach reads, on every turn, to choose it among the others (Coach's map, SETUP_CORE). The cap
// on an agent's skills is 32 (kiff/agents skill.MaxPerAgent), set so domain skills can each have one. What keeps them all
// readable is each description staying short, and saying when it applies in words no other skill's description uses.
describe("Coach's skill descriptions, as the domain skills land", () => {
  // A new skill's description fits under this.
  const DESCRIPTION_MAX = 340;

  it("are each at most 340 bytes, so one more skill can't crowd the others out of the map", () => {
    for (const s of COACH_SKILLS) expect(Buffer.byteLength(s.description), s.name).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });

  it("each say when they apply in words of their own: no two descriptions, or their Use clauses, are the same", () => {
    const use = (d: string) => d.slice(d.search(/ Use (when|for|whenever) /)).trim().toLowerCase();
    const seen = new Map<string, string>();
    for (const s of COACH_SKILLS) {
      for (const key of [s.description.trim().toLowerCase(), use(s.description)]) {
        expect(seen.get(key), `${s.name} says the same as ${seen.get(key)}`).toBeUndefined();
        seen.set(key, s.name);
      }
    }
  });
});

// Coach has offered a person an example's own figures as if they were theirs ("€5 each, €50 a day"). What it reads names
// no amount of ours and no refund, so a figure on a Card is the person's or a suggestion it thought of for their job.
describe("the examples Coach reads", () => {
  const read: Array<[string, string]> = [
    ["its core", SETUP_CORE.replace("no refunds, payments or messages to anyone", "")],
    ...COACH_SKILLS.map((k): [string, string] => [k.name, k.skill_md]),
    ...[...TOOLS, ...ITEM_TOOLS].map((t): [string, string] => [t.name, JSON.stringify(t)]),
  ];

  it.each(read)("%s names no refund and no amount of money", (_, text) => {
    expect(text.match(/.{0,40}(refund|€ ?\d|\d ?€|\d ?EUR\b).{0,40}/gi) ?? []).toEqual([]);
  });
});
