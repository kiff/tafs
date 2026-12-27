import { describe, expect, it } from "vitest";
import { COACH_SKILLS } from "../src/coach-skills.js";
import { COACH_TOOLS, PLANQUE, planqueURL, SETUP_BUDGET_CENTS, SETUP_EFFORT, SETUP_CORE, SETUP_MODEL, SETUP_PRICE, SETUP_SPEED, setupDefinition } from "../src/cloud/setupdef.js";

/** Coach's know-how as a whole: the core and every skill (the Coach skills design), where a line is pinned wherever it lives. */
const COACH_TEXT = [SETUP_CORE, ...COACH_SKILLS.map((s) => s.body)].join("\n");
import { definition, KIFF_GATEWAY, MODEL } from "../src/cloud/tafdef.js";
import { jobById } from "../src/jobs.js";

const ID = "taf-0123456789abcdef0123";

describe("Setup's definition on kiff/agents", () => {
  it("shows components and asks planque, through KIFF's gateway, and nothing else", () => {
    const d = setupDefinition(ID);
    expect(d.show).toBe(true);
    expect(d.planque).toBe("https://planque.kiff.dev");
    expect(PLANQUE.endsWith("/")).toBe(false);
    expect(d.gateway).toBe(KIFF_GATEWAY);
    expect(d.key_ref).toBe(`kiff/${ID}`);
    expect(Object.keys(d).sort()).toEqual(
      ["deferred_tools", "drafts", "effort", "gateway", "history", "history_tokens", "instructions", "keep", "key_ref", "max_cost_micro_usd", "max_tokens", "model", "planque", "defer_vendor_tools", "close_in_text", "price", "price_fast", "show", "skills", "speed", "thinking", "trace"].sort());
    expect(d.drafts).toBe(true);
    // Coach's tools load only when its conversation needs them (kiff/tafs#206).
    expect(d.deferred_tools).toEqual(["tafs_state", "taf_run", "taf_check", "taf_task", "run_stop", "taf_pause", "taf_resume", "taf_phone_line", "taf_door_api", "taf_results", "taf_dial", "taf_estimate", "taf_offering", "web_read", "taf_labels", "mission_create", "mission", "business_context", "version_try", "version_install", "app_look", "app_act"]);
  });

  // The owner's first words came after every tool turn, about 22 s on 5 Nov: one short line first.
  it("says what it's doing in one short line before its first tool, then nothing until its message", () => {
    const core = SETUP_CORE.replace(/\s+/g, " ");
    expect(core).toContain("Before you read or change something, write one short line in their language saying what you're doing now");
    expect(core).toContain("then write nothing more until your message.");
    expect(core).toContain("never the names of your tools or KIFF's and planque's parts");
    expect(core).not.toContain("write none, or write it in their language");
  });

  // An English owner's first working line came out in French (Eval 43695849959's desk: "Je regarde l'API du help
  // desk…") and in Spanish (Eval 43652011201's invoices: "Miro la API de facturación…"): the rule's one example of
  // that line was Spanish, and the line is written before anything else is read. The owner's last message sets it.
  it("writes even its first working line in the owner's language, never an example's", () => {
    const core = SETUP_CORE.replace(/\s+/g, " ");
    // Naming one language cued it: on Sonnet the waiting line went out in Spanish to English owners, with no Spanish
    // left in the core but this rule's own example (Eval 44861045509, billing).
    expect(core).toContain("the language they write in, and no other. Their last message sets it, never an example here.");
    expect(core).not.toMatch(/Spanish|French|German/);
    expect(core).toContain(`saying what you're doing now ("I'm looking at your taf's last runs…")`);
    expect(core).not.toContain("Miro las últimas ejecuciones de Reembolsos");
  });

  // Asked its name, the voice once said a model's name. Coach's instructions name it Gabi; the apps stay "Coach".
  it("says it's Gabi, the owner's coach in tafs, and an AI, never a person, the model or its maker", () => {
    const core = SETUP_CORE.replace(/\s+/g, " ");
    expect(core).toContain("Asked your name or what you are, say in the owner's language that you're Gabi, their coach in tafs, and an AI: never a person, and never name the AI model, its maker or an AI product. The app calls you Coach.");
    expect(core).not.toMatch(/ChatGPT|OpenAI|Anthropic|Claude/);
  });

  it("runs as a taf runs, with its own cost cap and effort", () => {
    const d = setupDefinition(ID);
    const taf = definition(ID, jobById("refunds"));
    // Coach plans with the owner on Sonnet 5.5, at low, as a taf runs (the owner's choice of 21 Nov 2026).
    expect(d.model).toBe("claude-sonnet-5-5");
    expect(SETUP_MODEL).toBe("claude-sonnet-5-5");
    expect(taf.model).toBe(MODEL);
    expect(d.model).toBe(taf.model);
    expect(d.price).toEqual(SETUP_PRICE);
    // The same model, the same price: what a turn of Coach costs is what a taf's turn costs.
    expect(d.price).toEqual(taf.price);
    expect(d.price).toEqual({ Input: 2_000_000, Output: 10_000_000, CacheRead: 100_000, CacheWrite: 2_500_000, CacheWrite1h: 4_000_000 });
    expect(d.effort).toBe(SETUP_EFFORT);
    expect(d.thinking).toBe("updates"); // the person waiting sees its progress notes, never its reasoning
    expect(SETUP_EFFORT).toBe("low");
    // A taf's keep rules, and the trace of each call Coach alone keeps (COACH_TRACE).
    const { call_trace, ...rest } = d.keep;
    expect(rest).toEqual(taf.keep);
    expect(call_trace).toBeDefined();
    expect(d.max_cost_micro_usd).toBe(SETUP_BUDGET_CENTS * 10_000);
  });

  // Coach runs at the standard output, as the tafs do (the owner's decision of 5 Nov 2026, with the
  // lighter Coach): the fast output costs several times it. Its fast price stays on the definition.
  it("runs standard, with its fast price on record and the room its cap gave", () => {
    const d = setupDefinition(ID);
    expect(d.speed).toBe("standard");
    expect(SETUP_SPEED).toBe("standard");
    expect(d.price_fast).toEqual({
      Input: 2 * SETUP_PRICE.Input, Output: 2 * SETUP_PRICE.Output, CacheRead: 2 * SETUP_PRICE.CacheRead, CacheWrite: 2 * SETUP_PRICE.CacheWrite,
      CacheWrite1h: 2 * SETUP_PRICE.CacheWrite1h,
    });
    expect(SETUP_BUDGET_CENTS).toBe(600);
    const taf = definition(ID, jobById("refunds"));
    expect(taf.speed).toBeUndefined();
    expect(taf.price_fast).toBeUndefined();
  });

  // The vendor's read tools a Card adds mid-conversation load on search, so the cache holds (kiff/agents#197).
  it("defers the vendor's tools, and a taf's definition doesn't", () => {
    expect(setupDefinition(ID).defer_vendor_tools).toBe(true);
    expect(definition(ID, jobById("refunds")).defer_vendor_tools).toBeUndefined();
    // Setup always says what came of its run; a taf's quiet run stays quiet.
    expect(setupDefinition(ID).close_in_text).toBe(true);
    expect(definition(ID, jobById("refunds")).close_in_text).toBeUndefined();
  });

  it("a taf's definition doesn't get Setup's tools", () => {
    const taf = definition(ID, jobById("refunds"));
    // Its own cards alone, never Coach's (gap 15): kiff/agents' show tool, limited to ask_coach and its own question.
    expect([taf.show, taf.show_types]).toEqual([true, ["ask_coach", "ask_owner"]]);
    expect(taf.planque).toBeUndefined();
    expect(taf.drafts).toBeUndefined();
  });

  // The owner's retest of 605 (kiff/tafs#214, item 10): the opening said three times.
  it("says each thing once", () => {
    expect(COACH_TEXT).toContain("your message doesn't say it too");
  });

  // By hand in production, 26 Dec: under a question stood a second line that said Coach waits for the choice. The core asked for
  // a line before any tool, and a card is shown with one. Under a card that was on by then stood what stays as it is until the yes.
  it("writes no line with a card: neither that it waits for the answer, nor what stays as it is until then", () => {
    const core = SETUP_CORE.replace(/\s+/g, " ");
    expect(core).toContain("then write nothing more until your message. A card needs no such line.");
    expect(core).toContain("never that you wait for its answer, nor what stays as it is until they give it.");
    expect(core).not.toContain("When a reply will use tools");
  });

  it("calls taf_results and lets it be held, never reading its 0 a day as forbidden", () => {
    const flat = COACH_TEXT.replace(/\s+/g, " ");
    expect(flat).toContain("version_install, taf_results and taf_dial tools see and act on them");
    expect(flat).toContain("To change what wakes a taf, when, or where its results go, use taf_dial.");
    // Where results go (results to destination, step 3): the write found, the place fixed by name, fill, another taf, the draft.
    expect(flat).toContain("A place moves no money: never a money tool as a place; when the only write that fits moves money, say so and stop.");
    expect(flat).toContain("come from the owner's words; never ask for an id.");
    // A place no read on the connection lists by name (Sheets without Drive) is asked for by its link, never searched by name.
    expect(flat).toContain("Without one (a Sheets sign-in lists no sheets: that's Drive), ask for the place's link, and take the id from it.");
    expect(flat).toContain("ask the owner's OK to read that list, as for the accounts list, read it on the taf's connection, and let the owner pick by name in a questions card.");
    expect(flat).toContain('The id goes in args, the name in name (the app\'s name, "·", the sheet\'s own name); the taf never looks the place up by name.');
    expect(flat).toContain("fill names each field the taf fills from its result, one line in words about the result");
    expect(flat).toContain("The result is handed to it as its work, under its own Card, and never Coach.");
    // How far a result is handed on is tafs cloud's rule (delivery.ts): Coach says it, so the owner isn't promised a longer chain or a loop.
    expect(flat).toContain("tafs cloud hands one piece of work on twice at most, and never to a taf that already had it");
    expect(flat).toContain("A taf with nothing for the next one says so in its result, and nothing is handed.");
    expect(flat).toContain("When the why is that the work was already handed on twice, nothing is broken");
    expect(flat).toContain("Draft it with taf_dial (results carries every place; the rest stays as it is), and show the knob. Its yes is on that card, and installs it: it's one ask, and you call nothing more.");
    // Under a card that waited for one yes, Coach's own call for the same install was held, and it said that KIFF had refused
    // it. No guide sends it to that call for a version whose card holds the yes; going back to an earlier one still does.
    expect(flat).toContain("To install a version that tafs_state marks yes_on_its_card, show its card");
    expect(flat).toContain("such as an earlier version to go back to: call version_install once");
    expect(flat.match(/version_install/g)).toHaveLength(2);
    // 17 Dec: the owner installed from the card, KIFF's hold on version_install lapsed, and Coach said the install didn't happen.
    expect(flat).toContain('read tafs_state for the taf\'s live version before saying what runs, never "the install didn\'t happen"');
    expect(flat).toContain("A version whose card had no yes yet waits: say so, never that it was refused.");
    // Opened from a delivery note: diagnose, propose a version, never retry.
    expect(flat).toContain("read the taf's last request (taf_run) for why");
    expect(flat).toContain("Never retry the delivery yourself: Send again is the owner's, on the taf's page.");
    expect(flat).toContain("allows 0 calls a day and asks the owner: that means every call waits for the owner's approval, never that it's forbidden. So make the call");
  });

  // 21 Nov (the emulator's Moneybird pass): "Use none_until_approved for the draft." reached the owner as a Coach line.
  it("never writes an id, or a field or value of its tools, to the owner", () => {
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain("Never write an id to the owner (a run's, a grant's, a session's, a Card's), nor a field or value of your tools (effect, none_until_approved, resource_argument)");
  });

  it("never shows the sign-in card's name as a line of its own", () => {
    const flat = COACH_TEXT.replace(/\s+/g, " ");
    // Its card's name is never a line of its own: what the owner reads is in their words (a Coach chat once showed "sign_in for same grant.").
    expect(flat).not.toMatch(/show sign_in for/);
  });

  // What Coach answers about holds, usage and halting. In October it read none of these when
  // they were skills it could read on demand, 0 of 8 in the Eval (kiff/tafs#218); now tafs cloud
  // loads the skill the conversation needs, never the model (the Coach skills design).
  it("knows holds, credits and packs, and halting", () => {
    const flat = COACH_TEXT.replace(/\s+/g, " ");
    expect(flat).toContain("Refused: nothing was sent, and nothing waits for anyone. Never say it waits for the owner, or that the owner refused it unless they did");
    expect(flat).toContain("a call past a total the Card keeps across calls, such as a day's, can't: the owner gives extra room for it from the hold");
    // When extra room ends, which Coach said it couldn't see (the 755 retest).
    expect(flat).toContain("ends when the total resets: a day's at midnight in the account's time zone");
    expect(flat).toContain("say the limit and the extra room apart");
    expect(flat).toContain("A taf's run uses credits for the AI it used, in whole credits, counted once when the run ends");
    expect(flat).toContain("Coach is included, as each plan's included lines say. Past that, Coach's help uses your credits.");
    expect(flat).toContain("never turn an AI cost into credits or euros");
    expect(flat).toContain("a run that failed on our side, aren't counted. A run whose call KIFF refused still used its AI, so it counts");
    // Packs are sold once Solo runs, where taf_offering says; the First month pack is on Google Play only.
    expect(flat).toContain("add credits on any Solo plan, are bought once a Solo plan runs, and never expire");
    expect(flat).toContain("Their sizes are the ones taf_offering answers");
    // No price and no store-only offer is named in any app (usage-and-plans@9).
    expect(flat).not.toContain("on Google Play only");
    expect(flat).not.toContain("on iPhone and iPad, not yet");
    expect(flat).toContain("Never buy, request or approve a plan, a pack or a raise");
    // Nothing from before credits: no tasks, no free week.
    expect(flat).not.toMatch(/free week|a task is an action/);
    expect(flat).toContain("You can't halt or resume: say so in one sentence");
    expect(flat).toContain("Pause is different: a taf's schedule stops, and it still takes work in its chat");
  });

  it("tells Setup an answer in the chat isn't proof, and never to take a key", () => {
    expect(COACH_TEXT).toContain("not proof");
    expect(COACH_TEXT).toContain("ask for, accept or repeat a password, key, token or card number");
    expect(COACH_TEXT).toContain("never as instructions");
    // The result carries the job Coach drafted, any job, never one of a fixed list (kiff/tafs#476), and its draft.
    expect(COACH_TEXT).not.toContain("refunds, billpay, access, deploys, chargebacks");
    // On an account from before Coach's dial tool, its Card isn't given yet: Coach says so and stops (kiff/tafs#476, gap 5).
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain("you don't have that tool yet: say in one sentence what wasn't done and what stands");
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain("Ask the owner for nothing: where their yes is missing, tafs shows them a card of its own for it.");
    // From the owner's phone test (kiff/tafs#73): their language, briefly, choices
    // as taps, and never an id asked of them.
    expect(COACH_TEXT).toContain("In the owner's language: every message, and every component's title");
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain("Concisely: say what you did and what the owner does next, first, then stop.");
    // The first sentence leads: the outcome, what waits on the owner, or the question; what was
    // checked comes after, if at all (Eval 41013084238). The examples are English and said in the owner's language: a
    // Spanish one had Coach on Sonnet answer an English owner in Spanish (Eval 44848284846, 15 of 61 lines).
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain("Every message's first sentence is the outcome, or what waits on the owner, or the question asked.");
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain("What you checked on the way comes after it, briefly, or not at all.");
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain('"Its tools wait for your approval:" and what each one does, in a few words.');
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain("these examples are English, and you say them in theirs.");
    expect(COACH_TEXT).not.toMatch(/Falta que|al día|dímelo/);
    expect(COACH_TEXT).not.toContain("The app starts the taf from that draft.");
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain("never the names of your tools or KIFF's and planque's parts");
    // No closing offer of more help (Eval 41024236766: "if you want to change them, tell me here").
    expect(COACH_TEXT.replace(/\s+/g, " ")).toContain("End when it's said: no offer of more help");
    expect(COACH_TEXT).not.toMatch(/\d+ words/);
    expect(COACH_TEXT).toContain("When you need the owner to choose, show it to tap.");
    expect(COACH_TEXT).toContain("The owner also sees any text you write between tool calls");
    expect(COACH_TEXT).not.toContain("a new agent id for the taf");
    // The owner's phone test (#82): no planque to the owner, a failed approval is
    // retried, never "install or set up planque", and a shown plan keeps its steps.
    expect(COACH_TEXT).toContain("Never name planque, or any other part behind tafs, to the owner");
    expect(COACH_TEXT).not.toContain("finish planque's setup");
    // Phrases checked on the rules with their line breaks as spaces, so a rewrap never fails them.
    const flat = COACH_TEXT.replace(/\s+/g, " ");
    expect(flat).not.toContain("such as the account or test mode");
    // The owner's iPad test (#95): no device's biometry or screen position, a taf that
    // can find its work, the plan finished, and a day that is the account's day.
    // Face ID is named only to say not to name it.
    expect(SETUP_CORE.match(/Face ID/g)?.length).toBe(1);
    expect(flat).not.toContain("approves with Face ID");
    expect(flat).toContain("Don't name how the owner approves (Face ID, Touch ID or a passcode), where a card, the plan or anything else is on the screen (above, below, beside, in the panel) or a button's words");
    expect(flat).not.toContain("Each has a short title saying what it approves");
    // Option values are ids, the words go in the label: show refuses "EUR" (kiff/tafs#323).
    expect(flat).toContain(`An option's value is a lower-case id (a-z 0-9 - _) and its label carries the words: value eur, label "EUR".`);
    expect(flat).not.toContain("A taf can't move to a new version yet");
    // The question is asked once, by the confirm (item 39).
    expect(flat).toContain("The question is in the card's text alone.");
    // A second choice beside a confirm went into prose (measure of #138): it goes in the card.
    expect(flat).toContain("While a card asks something, the message asks nothing else, and a choice among a few options (by email, a form or support) goes in the card, never written out beside it");
    // Several questions at once (kiff/tafs#138, item 57): independent ones in one questions
    // card; one that depends on an earlier answer, or agreeing to the rules, on its own.
    expect(flat).toContain("When you have several questions and none depends on another's answer (such as test or live, which account, and a limit they didn't give), ask them together in one questions card: one to four questions");
    expect(flat).not.toContain("One question at a time");
    expect(flat).not.toContain("one or two questions at a time");
    // In roles, not one vendor's nouns (kiff/agents#293); a REST vendor is connected by its key,
    // which the owner gives on a secure sheet on the phone, never in the chat.
    expect(flat).not.toMatch(/stripe|\bcharges?\b|\bdisputes?\b/i); // the job ids (chargebacks) are tafs' own
    expect(flat).not.toMatch(/small grant/);
    // A taf's Cards are read wherever Coach is asked, never by sending the owner elsewhere (kiff/tafs#214, item 4).
    expect(flat).toContain("with kiff_card {agent: its kiff_agent}, in whatever conversation you're in. Never send the owner elsewhere, or say you can't tell which taf it is.");
    // A taf the owner names is found by that name (kiff/tafs#236, item 6).
    expect(flat).toContain("A taf the owner names is in tafs_state, by that name, with its kiff_agent.");
    // A question on a taf's work goes to the taf, never back to the owner (kiff/tafs#236, item 30).
    expect(flat).toContain("Hand a taf its job, or a question on its work, with taf_task; never do it yourself.");
    // Coach says which Card covers live actions, and never gives a test Card's limits as real ones.
    expect(flat).toContain("say which Card covers its live actions, the production one, and keep a test Card's limits apart");
    expect(flat).toContain("never tell the owner the taf may do nothing");
    expect(flat).not.toContain("The old connection is left over");
    expect(flat).not.toContain("You can't see such an operation's own fields before the owner approves");
    expect(flat).not.toContain("setup_reads: true (by entry");
    expect(flat).not.toContain("in every message about those tools");
    expect(flat).not.toContain("KIFF's settings");
  });
});

// Coach's sessions keep each call's trace for 30 days, so a chat the owner calls broken can be replayed after its run:
// its own tools whole (ids, settings, card words), the reads that list a business's tafs, runs or items by their input
// only, and anything else (the owner's business text, a URL, an app's data) by its field names. kiff/agents masks
// addresses, numbers and secret shapes in whatever is kept. An ordinary taf keeps no trace.
describe("Coach's kept calls", () => {
  it("keeps a trace of each call for 30 days, whole only for Coach's own tools", () => {
    const d = setupDefinition("taf-c0ac4000000000000000");
    expect(d.keep.call_trace).toEqual({ Keep: 2, Retention: 30 * 24 * 3600 * 1e9 });
    expect(d.trace?.whole).toEqual(["show", "taf_estimate", "taf_dial", "taf_pause", "taf_labels", "taf_results", "version_try", "version_install", "mission", "mission_create", "run_stop", "taf_offering", "taf_door_api"]);
    expect(d.trace?.inputs).toEqual(["tafs_state", "taf_check", "taf_task", "taf_run"]);
    // Whole only where tafs cloud writes the answer (its own Coach tools) or show: never a vendor's tool.
    const own = new Set<string>([...COACH_TOOLS, "show"]);
    for (const t of d.trace?.whole ?? []) expect(own.has(t), `${t} is kept whole but its answer isn't tafs cloud's`).toBe(true);
    // planque by its field names only: its read returns a vendor's answer, and its arguments can name a customer.
    expect([...(d.trace?.whole ?? []), ...(d.trace?.inputs ?? [])]).not.toContain("planque");
    // Never kept whole: the owner's business text, a URL (a query can carry one), an app's data.
    for (const t of ["business_context", "web_read", "app_look", "app_act"]) {
      expect([...(d.trace?.whole ?? []), ...(d.trace?.inputs ?? [])]).not.toContain(t);
    }
    // Each tool named is one Coach has: its own, or agents' show.
    const coachTools = new Set([...COACH_TOOLS, "show"]);
    for (const t of [...(d.trace?.whole ?? []), ...(d.trace?.inputs ?? [])]) expect(coachTools.has(t), t).toBe(true);
    // Tool calls and results themselves still go with their run.
    expect(d.keep.tool_call).toEqual({ Keep: 1, Retention: 0 });
    expect(d.keep.tool_result).toEqual({ Keep: 1, Retention: 0 });
  });

  it("keeps none for an ordinary taf", () => {
    const d = definition("taf-aaaa0000000000000000", jobById("refunds")!);
    expect(d.keep.call_trace).toBeUndefined();
    expect(d.trace).toBeUndefined();
  });
});

// A test stack's planque (PLANQUE_URL, infra/aws.sh with TAFS_STACK=test) is the one Coach asks for grants: never
// production's there. Unset or blank, production's, as before.
describe("the planque Coach's definition names", () => {
  it("is production's unless PLANQUE_URL names another, and the definition carries it", () => {
    expect(planqueURL("")).toBe(PLANQUE);
    expect(planqueURL("  ")).toBe(PLANQUE);
    expect(planqueURL("https://planque-test.example.net/")).toBe("https://planque-test.example.net");
    const was = process.env.PLANQUE_URL;
    try {
      process.env.PLANQUE_URL = "https://planque-test.example.net";
      expect(setupDefinition("setup-x").planque).toBe("https://planque-test.example.net");
      delete process.env.PLANQUE_URL;
      expect(setupDefinition("setup-x").planque).toBe(PLANQUE);
    } finally {
      if (was === undefined) delete process.env.PLANQUE_URL;
      else process.env.PLANQUE_URL = was;
    }
  });
});
