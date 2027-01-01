/**
 * A taf's dial (the knob): what wakes it, when, and where its results go, with the face's word
 * for each and what tapping it does, all in tafs cloud's words. The apps draw them as they are
 * and compose none (docs/api.md, "The knob").
 */
import type { Schedule } from "./agents.js";
import type { ResultPlace } from "./handler.js";
import { canonical, triggerOnly, type Check, listsField, listsOf, plannedOf, type Trigger, triggerOf, wakeOf, triggerWords, placedWords, hasHour, hoursLang, onceOver, sameAppEvent } from "./triggers.js";
import { placeWords, type VendorPlace } from "./places.js";
import { timeIn } from "./work.js";
import { cardDayLine, placeOfZone } from "./zonetime.js";
import { everyWords, hasOwnWords, type Lang, plural, wordsIn } from "./words/index.js";

/** A version's dial as PUT takes it: its triggers, what a busy taf does, where results go. */
/** One step of the taf's recipe, as Coach wrote it: what it does, in order. `tool` is the KIFF tool it uses, when one. */
export interface Step { label: string; words: string; tool?: string }

export interface KnobSetting {
  wakes: Trigger[];
  busy: "skip" | "latest";
  results: Array<ResultPlace | VendorPlace>;
  /** Coach's recipe and the taf's purpose in a few words, for the What ring and the face. */
  what?: Step[];
  why?: string;
  /** The zone its hours were said in (IANA). Absent on one from before: the taf's schedule has it. */
  zone?: string;
  /**
   * The lists each of its schedules reads first (triggers.ts, `Check`), 1 to MAX_CHECKS: kept from version to version, applied
   * when the version goes live. Read with `listsOf`, since a version from before keeps its one list as `check`.
   */
  checks?: Check[];
  /** The one list of a version from before `checks`: read with `listsOf`, and never written. */
  check?: Check;
  /**
   * What a version ran with, written down as another one took its place, so going back to it brings that back. Nobody asked
   * for it as a change, so a version built on this one doesn't take it: its hours follow the live one's.
   */
  kept?: true;
  /** It ran with no check: the taf's own isn't taken for it. "asks" is one whose person is asked for each call of its read. */
  unchecked?: true | "asks";
}

/** Whether two dials do the same: what wakes the taf, when and where, what it reads first, and where its results go. */
export function sameDial(a: KnobSetting | undefined, b: KnobSetting | undefined): boolean {
  // An app event is the same one before and after planque's subscription is written on it.
  const does = (k: KnobSetting) => canonical({ wakes: k.wakes.map((t) => { const { subscription: _, ...own } = triggerOnly(t); return own; }), busy: k.busy, results: k.results, zone: k.zone ?? null, checks: listsOf(k).length ? listsOf(k) : null });
  return a === b || (!!a && !!b && does(a) === does(b));
}

/** One stop on a ring. */
export interface RingItem {
  id: string;
  kind: string;
  /** The word on the ring. */
  label: string;
  /** Its line, under the dial. */
  words: string;
  on: boolean;
  /** The face's big word when the stop is chosen. */
  state: string;
  /** What tapping the face does; absent when it does nothing for this stop. */
  tap?: string;
  /** The door a door's stop opens or closes (PATCH /v1/tafs/{id}/doors/{door}). */
  door?: string;
  /**
   * What the dial's OK (pressing the face) does on this stop, the same in both apps: open or close its door,
   * run the taf once, remove a follow-up, or open Coach. Absent: nothing.
   */
  ok?: "door" | "run" | "remove_follow_up" | "coach" | "approve";
  /**
   * An app event's subscription at planque: `needed` until the owner's phone approves it (the stop's `ok` is
   * `approve`), then `approved` with planque's subscription id.
   */
  approval?: { state: "needed" | "approved"; grant: string; event: string; config: Record<string, unknown>; subscription?: string };
  /** A door stop's look: its arc lit, dashed, grey while resting, or amber while a knock waits. */
  look?: "open" | "closed" | "resting" | "knock";
  /**
   * The stop's one choice, a few fixed values (the dial's − and +): `index` is the value now, and each
   * choice's `setting` is the whole PUT body that makes it, every other stop as it is.
   */
  size?: { label: string; index: number; choices: Array<{ label: string; setting: KnobSetting }> };
  /** A trigger's form exactly as PUT takes it; absent on run now and on a schedule the dial can't set. */
  trigger?: Trigger;
  /** The connection (planque's grant) a connected app's stop belongs to: the dial groups stops by it. */
  grant?: string;
  /** A follow-up's id, for DELETE /v1/tafs/{id}/follow-ups/{fid}, and when it fires. */
  follow_up?: string;
  expires?: string;
}

export interface Knob {
  version?: number;
  /** The dial change shown instead of the live dial, when asked for with ?version=N. */
  shown?: number;
  does: { label: string; line: string };
  /** The face's word when nothing is chosen: the taf's purpose, as Coach wrote it. */
  why: string;
  /**
   * The three rings, the same on every taf, inner to outer: When (`wakes`), What (`what`, the recipe in
   * order), Where (`results`). `when` is kept for older apps and isn't drawn on the dial.
   */
  rings: Array<{ key: "wakes" | "what" | "results"; name: string }>;
  what: Array<RingItem & { step: number; tool?: string }>;
  wakes: RingItem[];
  when: RingItem[];
  /** Each place, on or off; an action place also names its connection and action. */
  results: (Omit<RingItem, "kind"> & { place: ResultPlace | VendorPlace["place"]; grant?: string; action?: string; taf?: string })[];
  rim: { done: number; working: number; retrying: number; needs_you: number; line: string };
  /** Whether ⏻ applies: false for a taf that works from its chat, which has no schedule to pause (409). */
  can_pause: boolean;
  /**
   * Pause every start's ⓘ sheet, beside its button, in tafs cloud's words (the door sheets' shape): only where Pause
   * applies, and only in a language that has the sheet's words.
   */
  pause_sheet?: { title: string; sections: Array<{ heading: string; text: string }> };
  /**
   * The change waiting to go live, the same in both apps: the version Make it live switches to, and how many
   * stops it changes from the live dial (for "Make N changes live"). Null when nothing waits.
   */
  pending: null | { version: number; changes: number };
  /** A dial change waiting for the owner: its words, all of them and by ring, for Coach's card and the dial. */
  draft: null | {
    version: number; words: string[]; wakes: string[]; when: string[]; results: string[]; what: string[];
    /** The same lines by connection, for Coach's card: each connected app's, then This taf's (no `grant`). */
    groups: Array<{ grant?: string; name: string; wakes: string[]; what: string[]; results: string[] }>;
    /**
     * On a change to a taf that runs: the live version it was compared with. Its yes is for the two together, so a yes
     * is refused once another version is live.
     */
    against?: number;
    /** The two couldn't be compared: the card says so and offers Try again, never the yes (which is refused too). */
    unchecked?: true;
  };
  /** The shown version's dial as PUT takes it: a tap copies it, changes one thing and sends it back. */
  setting: KnobSetting;
  /**
   * The connections the dial's stops come from, in the order they first appear, for the chips under it
   * (All · each connection · This taf): a stop with no `grant` is the taf's own.
   */
  connections: Array<{ grant: string; name: string; wakes: number; results: number }>;
  /**
   * What the live version still waits on its owner for: each app event it wakes on that planque hasn't subscribed yet,
   * by its stop (`trigger`, as POST …/knob/subscriptions takes it). Coach shows one `app_event` card for each after an
   * install, and says the taf is live and listening only when none waits. Empty when nothing waits.
   */
  waits_on_owner: WaitOnOwner[];
}

/** One approval the live version waits on its owner for. */
export interface WaitOnOwner { kind: "app_event"; trigger: string; grant: string; event: string }

/** A taf's Slack door, as far as its wakes go: the connection and channel it listens on, and planque's subscription. */
export interface DoorHeard { kind: string; grant?: string; channel?: string; trigger?: string; open?: boolean }

/**
 * The taf's Slack door for this app event, if it has one: planque's door event for the door's kind of channel (a direct
 * message's `D…`, else a channel's), through the door's own connection, on its channel when the wake names one. That event
 * is subscribed for a door only (at install, or when the door is set up), never on its own: so it never waits on the
 * owner's approval, and it's heard once the door has planque's subscription (`trigger`).
 */
export function doorFor(t: Trigger, doors: readonly DoorHeard[] | undefined): DoorHeard | undefined {
  if (t.kind !== "app_event" || !t.event || !t.grant) return undefined;
  const named = [t.config?.channel, ...(Array.isArray(t.config?.channels) ? t.config.channels : [])].filter((c): c is string => typeof c === "string");
  return (doors ?? []).find((d) => d.kind === "slack" && !!d.channel && d.grant === t.grant
    && t.event === (d.channel.startsWith("D") ? SLACK_DOOR_EVENTS.direct : SLACK_DOOR_EVENTS.channel)
    && (named.length === 0 || named.includes(d.channel)));
}

/**
 * planque's subscription through which the taf's Slack door hears this event, while it hears: the door open, with its
 * subscription. A paused door, or one without its subscription, hears nothing, though its event still waits on no one.
 */
export function heardThrough(t: Trigger, doors: readonly DoorHeard[] | undefined): string | undefined {
  const door = doorFor(t, doors);
  return door && door.open !== false && door.trigger ? door.trigger : undefined;
}

/** planque's Slack bot events a Slack door listens through (doors/inbound.ts SLACK_DOOR_TRIGGERS). */
export const SLACK_DOOR_EVENTS = { channel: "SLACKBOT_CHANNEL_MESSAGE_RECEIVED", direct: "SLACKBOT_DIRECT_MESSAGE_RECEIVED" } as const;

/**
 * The live version's app events with no subscription yet, each by the stop id its dial gives it (`trg_event_N`, the
 * Nth app event of that version, as knobOf numbers them), so an app approves exactly the stop it reads. A Slack door's
 * event (doorFor) waits on no one: the door is set up, or repaired, never approved as an event.
 */
export function waitsOnOwner(live: KnobSetting | undefined, appEvents: Trigger[] | undefined, doors?: readonly DoorHeard[]): WaitOnOwner[] {
  const events = (live?.wakes ?? []).filter((t) => t.kind === "app_event");
  return events.flatMap((t, i) => subscriptionOf(t, appEvents) || doorFor(t, doors) ? []
    : [{ kind: "app_event" as const, trigger: `trg_event_${i + 1}`, grant: t.grant ?? "", event: t.event ?? "" }]);
}

/** planque's subscription for an app event, as recorded: the one lookup the dial's stop and `waits_on_owner` both read. */
function subscriptionOf(t: Trigger, appEvents: Trigger[] | undefined): string | undefined {
  return appEvents?.find((a) => a.subscription && sameAppEvent(a, t))?.subscription;
}

/** A door as the doors list gives it. */
export interface KnobDoor {
  id: string; label: string; open: boolean; words: { state: string; tap: string }; resting?: boolean; knocks?: number;
  /** Its messages that went unanswered while the tafs waited for credits, in the last 7 days, in words (doors/hold.ts). */
  unanswered?: string;
}

/** What a version changes beside its dial, as the two versions and their Cards are compared. */
export interface DraftChange {
  /** The versions, or their Cards, couldn't be read, so nothing may be said of what changes. */
  unchecked?: boolean;
  /** Compared, and what the taf may do is the same: no Card of its own, no source, browser or tool changed. */
  same?: boolean;
  /** Each way its Cards widen what the taf may do, in KIFF's words. */
  widens?: Array<{ kind: string; words: string }>;
  /** What it's told, whole, where that changes: its job's instructions, its owner's. Empty when they only go. */
  instructions?: string[];
  /** What it works from, and how it browses, by name: as it is now, and as it will be. */
  sources?: { was: string[]; will: string[] };
  browse?: { was: string[]; will: string[] };
  /** When it works, for a change made of words: its hours, and that they stay where they do. Said where no line of its own says it moves. */
  hours?: string;
}

export interface KnobInput {
  name: string;
  /** What it does, in one word ("Refund"), and in a line. */
  does: { label: string; line: string };
  unscheduled: boolean;
  /** Its person paused it: a schedule whose one day is over goes off by itself, and only this says that somebody did. */
  paused?: boolean;
  schedule?: Schedule;
  doors: KnobDoor[];
  /** Every place its results go now: tafs' own, an app's action, another taf (a setup's hand-off makes one with no version). */
  places: KnobSetting["results"];
  /** Today's requests by state, in the account's zone. */
  today: { done: number; working: number; retrying: number; needs_you: number };
  /** What it does when a trigger fires while it works. */
  busy?: "skip" | "latest";
  /** Whether the caller manages the taf, so When ends with "Add a door". */
  addDoor?: boolean;
  /** The follow-ups the taf set itself, waiting to fire. */
  followUps?: Schedule[];
  /** A newer version, made and not yet live: what waits for the owner's confirmation. No `setting`: it works as the live one does. */
  draft?: { version: number; setting?: KnobSetting };
  /** What that version changes beside its dial, compared with the live one. */
  change?: DraftChange;
  /** The taf's tools through KIFF, by tool, with KIFF's title: the recipe when Coach wrote none. */
  tools?: ReadonlyMap<string, string>;
  shown?: number;
  /** The live version's dial, when a tap or Coach's draft set it; else it's read from the schedule. */
  setting?: KnobSetting;
  /** The app events the taf wakes on, as applied, with planque's subscription once approved. */
  appEvents?: Trigger[];
  /** The taf's Slack doors, for the app events they hear (doorFor): read for every viewer, never shown. */
  heard?: DoorHeard[];
  /** By connection and event: those that went unanswered while the tafs waited for credits, in the last 7 days, in words. */
  unansweredEvents?: Array<{ grant: string; event: string; line: string }>;
  /** The live version's dial, whichever version is shown: what `waits_on_owner` reads. */
  live?: KnobSetting;
  version?: number;
  /** The person's days: what "today" is. The hours of its schedule are in the schedule's own zone. */
  zone: string;
  now: Date;
  /** The person's language (docs/languages.md): the dial's words are written in it. */
  lang?: Lang;
  /** The lists its schedules read first, as the taf keeps them (read with `listsOf`): when the live version's dial names none. */
  checks?: Check[];
  check?: Check;
  /** Whether its Card limits a day: the day starts in `zone`, said beside an hour that's in another. */
  limitsADay?: boolean;
}

/** A ring's short word for how often: "Every 15 min", or whole hours as hours ("Every 4 hours"). */
function everyLabel(lang: Lang, minutes: number): string {
  return minutes >= 60 && minutes % 60 === 0 ? everyWords(lang, minutes) : wordsIn(lang).dial_every_min(minutes);
}

/** The schedule in words, for the forms the dial sets; any other cron reads as "On a schedule". */
export function cronWords(cron: string, lang: Lang = "en"): { label: string; words: string } {
  const w = wordsIn(lang);
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) return { label: w.dial_schedule, words: w.dial_on_schedule };
  const [min, hour, dom, mon, dow] = f as [string, string, string, string, string];
  const at = (h: string, m: string) => `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
  const plain = (s: string) => /^\d{1,2}$/.test(s);
  const every = /^\*\/(\d+)$/.exec(min);
  if (every && hour === "*" && dom === "*" && mon === "*" && dow === "*") return { label: everyLabel(lang, Number(every[1])), words: everyWords(lang, Number(every[1])) };
  // Every hour: on the hour, a timed taf's commonest, or at a minute past it.
  if (min === "0" && hour === "*" && dom === "*" && mon === "*" && dow === "*") return { label: everyLabel(lang, 60), words: everyWords(lang, 60) };
  if (plain(min) && Number(min) < 60 && hour === "*" && dom === "*" && mon === "*" && dow === "*") return { label: everyLabel(lang, 60), words: w.dial_hourly_at(min.padStart(2, "0")) };
  // Several hours a day at one minute, every day.
  if (plain(min) && /^\d{1,2}(,\d{1,2})+$/.test(hour) && dom === "*" && mon === "*" && dow === "*") return { label: w.dial_schedule, words: w.dial_times_a_day(hour.split(",").map((h) => at(h, min))) };
  const between = /^(\d{1,2})-(\d{1,2})$/.exec(hour);
  if (every && between && dom === "*" && mon === "*") {
    if (dow === "1-5" || dow === "*") return { label: everyLabel(lang, Number(every[1])), words: w.dial_every_between(Number(every[1]), at(between[1]!, "0"), at(String(Number(between[2]) + 1), "0"), dow === "1-5") };
  }
  if (!plain(min) || !plain(hour) || mon !== "*") return { label: w.dial_schedule, words: w.dial_on_schedule };
  const t = at(hour, min);
  if (dom === "*" && dow === "*") return { label: t, words: w.dial_daily(t) };
  if (dom === "*" && dow === "1-5") return { label: w.dial_weekdays, words: w.dial_weekdays_at(t) };
  if (dom === "*" && /^[0-6](,[0-6])*$/.test(dow)) {
    const days = dow.split(",").map(Number);
    return { label: days.length === 1 ? w.dial_day_short(days[0]!) : w.dial_weekly, words: w.dial_days_at(days, t) };
  }
  if (plain(dom) && dow === "*") return { label: w.dial_monthly, words: w.dial_monthly_at(Number(dom), t) };
  return { label: w.dial_schedule, words: w.dial_on_schedule };
}

/** tafs' own places, in the person's language. A taf with no door has nobody to reply to: its results are in its chat. */
function placeOf(lang: Lang, hasDoor = true): Record<ResultPlace, { label: string; words: string }> {
  const w = wordsIn(lang);
  return {
    door_reply: { label: w.dial_place_sender, words: hasDoor ? w.dial_place_sender_words : w.dial_place_chat_words },
    app: { label: w.dial_place_you, words: w.dial_place_you_words },
    owner_email: { label: w.dial_place_email, words: w.dial_place_email_words },
  };
}

export function knobOf(input: KnobInput): Knob {
  // Stored wakes in a trigger's own form (triggerOnly): the stops and size choices hand them back, and the dial takes them.
  const clean = (s: KnobSetting): KnobSetting => ({ ...s, wakes: s.wakes.map((t) => triggerOnly(t)) });
  const k: KnobInput = { ...input, ...(input.setting ? { setting: clean(input.setting) } : {}), ...(input.draft ? { draft: { ...input.draft, ...(input.draft.setting ? { setting: clean(input.draft.setting) } : {}) } } : {}) };
  const lang = k.lang ?? "en";
  const w = wordsIn(lang);
  const hasDoor = k.doors.length > 0;
  const PLACE = placeOf(lang, hasDoor || opensDoor(k.setting));
  const time = (at: string) => timeIn(at, k.zone, k.now, lang);
  const own = k.schedule?.time_zone || "UTC";
  const wakes: RingItem[] = [];
  for (const d of k.doors) {
    wakes.push({ id: `door_${d.id}`, kind: "door", door: d.id, label: d.label, words: d.unanswered ? `${d.words.state} · ${d.unanswered}` : d.words.state, on: d.open,
      state: d.open ? w.dial_open : w.dial_closed, tap: d.words.tap, ok: "door",
      look: d.knocks ? "knock" : d.resting && d.open ? "resting" : d.open ? "open" : "closed" });
  }
  // The dial's triggers: as the live version set them, or the taf's own schedule read back.
  const fromSchedule = !k.unscheduled && k.schedule ? triggerOf(k.schedule, own) ?? wakeOf(k.schedule, own) : undefined;
  const timed = k.setting ? k.setting.wakes.filter((t) => t.kind === "schedule" || t.kind === "app_check") : [];
  // The taf's lists, unless the live version has none of its own and more than one timetable: that version was
  // written unchecked (applyKnob), so its schedules don't check first and the words don't say they do.
  const itsLists = k.setting ? listsOf(k.setting) : [];
  const tafs = listsOf(k);
  const checked = itsLists.length > 0 || (tafs.length > 0 && (!k.setting || takesChecks(k.setting, tafs)));
  if (!k.unscheduled && k.schedule && (!k.setting || timed.length)) {
    const s = k.schedule;
    const next = s.enabled && s.next ? w.dial_next(timeIn(s.next, own, k.now, hoursLang(lang))) : "";
    const stops = k.setting ? timed.map((t) => ({ trigger: t, ...wordsOf(t, lang, k.now) })) : [{ trigger: fromSchedule, ...(fromSchedule?.form === "once" ? wordsOf(fromSchedule, lang, k.now) : cronWords(s.cron ?? "", lang)) }];
    const paused = !s.enabled && (k.paused === true || !onceOver(s, k.now));
    for (const [i, t] of stops.entries()) {
      // The scheduler says when the taf's own schedule fires next; that's the first trigger's.
      const first = checked && t.trigger?.kind !== "app_check" ? ` · ${w.dial_checks_first}` : "";
      const day = i === 0 && k.limitsADay && own !== k.zone ? ` \u00b7 ${cardDayLine(k.zone, lang)}` : "";
      const place = (t.trigger && hasHour(t.trigger) ? ` \u00b7 ${placeOfZone(own, hoursLang(lang))}` : "") + day;
      const words = paused ? `${t.words}${w.dial_paused_after}${place}${first}` : `${t.words}${i === 0 ? next : ""}${place}${first}`;
      wakes.push({ id: i === 0 ? "trg_schedule" : `trg_${i + 1}`, kind: t.trigger?.kind === "app_check" ? "app_check" : "schedule", label: t.label, words,
        on: s.enabled, state: paused ? w.dial_paused : t.label, ...(t.trigger && t.trigger.form !== "cron" ? { trigger: t.trigger } : {}) });
    }
  }
  // Any connected app's event the live version wakes on: its own stop, named as the owner picked it.
  for (const [i, t] of (k.setting?.wakes ?? []).filter((x) => x.kind === "app_event").entries()) {
    const name = (t.name ?? t.event ?? "").slice(0, 100);
    // A Slack door's event is heard through the door's own subscription, while the door is open: nothing to approve, and
    // no tap that would ask planque for a subscription it gives a door only.
    const door = doorFor(t, k.heard);
    const subscription = subscriptionOf(t, k.appEvents) ?? heardThrough(t, k.heard);
    const approval = { state: subscription ? "approved" as const : "needed" as const, grant: t.grant ?? "", event: t.event ?? "", config: t.config ?? {},
      ...(subscription ? { subscription } : {}) };
    const unanswered = k.unansweredEvents?.find((u) => u.grant === t.grant && u.event === t.event)?.line;
    // "Wakes on …" only once planque's subscription is recorded: until then nothing comes from the app, so the stop is
    // named with what it waits for, never as listening (a Slack door drafted as an app event read "Wakes on Slack" deaf).
    // A Slack door's event that isn't heard has nothing to approve: it says Paused (the door closed) or Off (no
    // subscription yet), and the door's own line says what to do.
    const waits = !door ? w.dial_needs_approval : door.open === false ? w.dial_paused : w.dial_off;
    const said = subscription ? triggerWords(t, lang) : `${name.replace(/[\u0000-\u001f\u007f]+/g, " ") || w.dial_an_app_event} · ${waits}`;
    wakes.push({ id: `trg_event_${i + 1}`, kind: "app_event", ...(t.grant ? { grant: t.grant } : {}), label: name.split(" · ")[0] || name,
      words: unanswered ? `${said} · ${unanswered}` : said,
      on: !!subscription, state: subscription ? w.dial_on : waits, approval, ...(subscription || door ? {} : { ok: "approve" as const, tap: w.dial_approve_tap }), trigger: t });
  }
  for (const f of k.followUps ?? []) {
    const check = f.input.trim().replace(/\s+/g, " ");
    wakes.push({ id: `trg_${f.id}`, kind: "follow_up", follow_up: f.id, expires: f.at!, label: w.dial_follow_up, on: true, state: time(f.at!),
      words: w.dial_checks_again(time(f.at!), check.length > 120 ? `${check.slice(0, 119)}…` : check), tap: w.dial_follow_up_tap, ok: "remove_follow_up" });
  }
  wakes.push({ id: "run_now", kind: "run_now", label: w.from_run_now, words: w.dial_run_now_words, on: true, state: w.dial_now,
    ...(k.unscheduled ? {} : { tap: w.dial_run_tap, ok: "run" as const }) });
  // The last When stop, for the people who manage it: a new door is Coach's to set up.
  if (k.addDoor) wakes.push({ id: "add_door", kind: "add_door", label: w.dial_add_door, words: w.dial_add_door_words, on: true, state: w.dial_add, tap: w.dial_coach_tap, ok: "coach" });

  const when: RingItem[] = [];
  if (k.doors.some((d) => d.open)) when.push({ id: "when_arrivals", kind: "arrivals", label: w.dial_arrivals, words: w.dial_arrivals_words, on: true, state: w.dial_on });
  if (!k.unscheduled && k.schedule) {
    when.push({ id: "when_missed", kind: "missed", label: w.dial_if_missed, words: w.dial_missed_words, on: true, state: w.dial_once });
  }
  const busy = k.setting?.busy ?? k.busy ?? "skip";
  const latest = busy === "latest";
  when.push({ id: "when_busy", kind: "busy", label: w.dial_if_busy, words: latest ? w.dial_busy_latest : w.dial_busy_skip, on: true,
    state: latest ? w.dial_latest : w.dial_skip, tap: latest ? w.dial_tap_skip : w.dial_tap_latest });

  // Every place, on or off: turning one changes where results go, as the taf's next version. The last one on stays.
  const all = k.setting?.results ?? k.places;
  const places = all.filter((p): p is ResultPlace => typeof p === "string");
  const results: Knob["results"] = (Object.keys(PLACE) as ResultPlace[]).map((p) => {
    const on = places.includes(p);
    return { id: `res_${p}`, place: p, label: PLACE[p].label, words: PLACE[p].words, on, state: on ? w.dial_on : w.dial_off,
      ...(on && places.length === 1 ? {} : { tap: on ? w.dial_turn_stop(PLACE[p].words) : w.dial_turn_on(PLACE[p].words) }) };
  });
  // A connected app's action the taf calls itself, or another taf the result is handed to: turning it takes it
  // off; adding one is the picker's or Coach's draft.
  for (const [i, p] of all.filter((x): x is VendorPlace => typeof x !== "string").entries()) {
    const pw = placeWords(p, lang);
    const who = p.place === "taf" ? { taf: p.taf } : { grant: p.grant, action: p.action };
    results.push({ id: `res_${p.place}_${i + 1}`, place: p.place, ...who, ...pw, on: true, state: w.dial_on, tap: w.dial_turn_stop(pw.words) });
  }

  // The taf's dial as it runs, where no version kept one.
  const readBack: KnobSetting = {
    wakes: [...(k.doors.length ? [{ kind: "door" as const }] : []), ...(fromSchedule ? [fromSchedule] : [])],
    busy, results: k.places, ...(listsOf(k).length ? listsField(listsOf(k)) : {}),
  };
  const setting = k.setting ?? readBack;
  sizeStops(wakes, results, setting, lang);

  const t = k.today;
  const parts = [w.dial_done_today(t.done), ...(t.working ? [w.dial_working(t.working)] : []), ...(t.retrying ? [w.dial_retrying(t.retrying)] : []),
    ...(t.needs_you ? [w.dial_need_you(t.needs_you, plural(lang, t.needs_you))] : [])];
  return {
    ...(k.version !== undefined ? { version: k.version } : {}), ...(k.shown !== undefined ? { shown: k.shown } : {}),
    does: k.does, wakes, when, results,
    why: (k.setting?.why || k.does.label).slice(0, 60),
    rings: [{ key: "wakes", name: w.dial_ring_when }, { key: "what", name: w.dial_ring_what }, { key: "results", name: w.dial_ring_where }],
    what: whatOf(k, lang),
    rim: { ...t, line: parts.join(" · ") },
    can_pause: !k.unscheduled,
    ...(!k.unscheduled && hasOwnWords(lang, "sheet_pause_does") ? { pause_sheet: { title: w.sheet_pause_title, sections: [
      { heading: w.sheet_heading_does, text: w.sheet_pause_does(k.name) },
      { heading: w.sheet_pause_heading_not_stop, text: w.sheet_pause_not_stop },
      { heading: w.sheet_pause_heading_safe, text: w.sheet_pause_safe(k.name) },
    ] } } : {}),
    connections: connectionsOf(wakes, results),
    waits_on_owner: waitsOnOwner(k.live ?? (k.shown === undefined ? k.setting : undefined), k.appEvents, k.heard),
    draft: draftOf(k, k.live ? clean(k.live) : k.shown === undefined ? setting : readBack, own, lang),
    setting,
    pending: k.draft ? { version: k.draft.version, changes: Math.max(1, k.draft.setting ? changesOf(k.setting, k.draft.setting) : 0) } : null,
  };
}

/** How many stops a dial change changes: triggers, places and recipe steps added or removed, and If busy. */
function changesOf(live: KnobSetting | undefined, next: KnobSetting): number {
  const key = (x: unknown) => JSON.stringify(x);
  const diff = (a: unknown[], b: unknown[]) => {
    const as = a.map(key), bs = b.map(key);
    return Math.max(as.filter((x) => !bs.includes(x)).length, bs.filter((x) => !as.includes(x)).length);
  };
  if (!live) return diff([], next.wakes) + diff([], next.results) + diff([], next.what ?? []) + listsOf(next).length;
  return diff(live.wakes, next.wakes) + diff(live.results, next.results) + diff(live.what ?? [], next.what ?? []) + (live.busy !== next.busy ? 1 : 0)
    + diff(listsOf(live), listsOf(next));
}

/** Whether a dial wakes on a door. */
const opensDoor = (s: KnobSetting | undefined) => s?.wakes.some((t) => t.kind === "door") === true;

/** The waiting version as it's served: a taf that isn't running yet shows its whole dial, one that runs only what changes. */
function draftOf(k: KnobInput, live: KnobSetting, zone: string, lang: Lang): Knob["draft"] {
  if (!k.draft) return null;
  const { version, setting: next = live } = k.draft;
  const hasDoor = k.doors.length > 0 || opensDoor(next);
  if (k.version === undefined && !k.change?.unchecked) {
    return { version, words: settingWords(next, lang, hasDoor), ...ringWords(next, lang, hasDoor),
      what: (next.what ?? []).map((s, i) => `${i + 1} · ${s.label}: ${s.words}`), groups: groupsOf(next, lang, hasDoor) };
  }
  const w = wordsIn(lang);
  const title = w.knob_change_title(k.name);
  const said = k.change?.unchecked ? { wakes: [], what: [w.knob_change_unchecked], when: [], results: [] } : changedLines(k, live, next, zone, lang, hasDoor);
  // One group, headed by the taf it changes: every app draws a group's name and then its lines, and one that draws only
  // `words` reads the same lines under the same heading. Its busy line stands with when it runs, as in groupsOf.
  const group = { name: title, wakes: [...said.wakes, ...said.when], what: said.what, results: said.results };
  // `against` stands only for a comparison that was made.
  return { version, ...(k.change?.unchecked ? { unchecked: true as const } : k.version !== undefined ? { against: k.version } : {}),
    words: [title, ...group.wakes, ...group.what, ...group.results], ...said, groups: [group] };
}

/** One thing a dial says: what it is, for the comparison, and its line. */
interface Said { key: string; line: string }

/**
 * Only what differs between the live version and the waiting one, by ring. A line the live version doesn't have is marked
 * new, and what it replaces is said after it. Where something only goes, or moves, the ring is said as it will be, then as
 * it was. Each way KIFF says its Cards widen is marked as more than before.
 */
function changedLines(k: Pick<KnobInput, "change" | "tools">, live: KnobSetting, next: KnobSetting, zone: string, lang: Lang, hasDoor: boolean): { wakes: string[]; when: string[]; what: string[]; results: string[] } {
  const w = wordsIn(lang);
  const marked = (mark: string, line: string) => `${mark} · ${line}`;
  const changed = (was: Said[], will: Said[], none: string): string[] => {
    const has = (all: Said[], x: Said) => all.some((y) => y.key === x.key);
    const added = will.filter((x) => !has(was, x)), gone = was.filter((x) => !has(will, x));
    if (!added.length && !gone.length && was.every((x, i) => x.key === will[i]?.key)) return [];
    const now = added.length ? added.map((x) => marked(w.knob_mark_new, x.line)) : will.length ? will.map((x) => x.line) : [none];
    const before = (added.length ? gone : was).map((x) => x.line);
    return [...now, ...(before.length ? [w.knob_before(before.join("; "))] : [])];
  };
  const was = live.zone ?? zone, will = next.zone ?? was;
  const wakes = (s: KnobSetting, at: string): Said[] => s.wakes.map((t) => ({ key: stable(hasHour(t) ? [t, at] : t), line: placedWords(t, at, lang) }));
  // One line for each list it reads first, by its read's title where KIFF gives one.
  const checks = (s: KnobSetting): Said[] => listsOf(s).map((c) => {
    const title = k.tools?.get(c.tool);
    return { key: stable(c), line: title ? `${w.dial_checks_first}: ${title}` : w.dial_checks_first };
  });
  const steps = (s: KnobSetting): Said[] => (s.what ?? []).map((x, i) => ({ key: stable(x), line: `${i + 1} · ${x.label}: ${x.words}` }));
  const places = (s: KnobSetting): Said[] => s.results.map((p) => ({ key: typeof p === "string" ? p : stable({ ...p, name: undefined }), line: placeLine(p, lang, hasDoor) }));
  const busy = (s: KnobSetting): Said[] => [{ key: s.busy, line: s.busy === "latest" ? w.dial_busy_latest_line : w.dial_busy_skip_line }];
  const named = (x: { was: string[]; will: string[] } | undefined) => x ? changed(x.was.map((n) => ({ key: n, line: n })), x.will.map((n) => ({ key: n, line: n })), w.dial_off) : [];
  const c = k.change ?? {};
  const woken = changed(wakes(live, was), wakes(next, will), w.from_run_now);
  return {
    wakes: [...woken, ...changed(checks(live), checks(next), `${w.dial_check}: ${w.dial_off}`)],
    // Where nothing that wakes it moves, that is said too, if asked: Coach's own words may have named another hour.
    when: [...changed(busy(live), busy(next), ""), ...(c.hours && !woken.length ? [c.hours] : [])],
    what: [
      ...changed(steps(live), steps(next), w.dial_ask_coach_words), ...named(c.sources), ...named(c.browse),
      // Never summed up: the new instructions stand whole under the line that says they change.
      ...(c.instructions ? [w.version_rewords, ...c.instructions] : []),
      ...(c.widens ?? []).map((x) => marked(["action", "opens", "connection"].includes(x.kind) ? w.knob_mark_new : w.knob_mark_more, x.words)),
      ...(c.same ? [w.knob_allowed_same] : []),
    ],
    results: changed(places(live), places(next), w.dial_off),
  };
}

/**
 * A change with no dial of its own, as a version Coach improved a taf into has it: the same heading and the same lines as
 * the dial's (draftOf), for the card of the result that made it. `hours`: its own timetable beside the live version's, where
 * both are kept.
 */
export function changeWords(name: string, change: DraftChange, lang: Lang, hours?: { stands: KnobSetting; own: KnobSetting; zone: string }): string[] {
  const w = wordsIn(lang), title = w.knob_change_title(name);
  if (change.unchecked) return [title, w.knob_change_unchecked];
  const none: KnobSetting = { wakes: [], busy: "skip", results: [] };
  const said = changedLines({ change }, hours ? { ...none, ...timetable(hours.stands) } : none, hours ? { ...none, ...timetable(hours.own) } : none, hours?.zone ?? "UTC", lang, false);
  return [title, ...said.wakes, ...said.what, ...said.when];
}

/** What of a dial says when it works: its own hours and their place, never an app's event. */
const timetable = (s: KnobSetting): Pick<KnobSetting, "wakes" | "zone"> => ({ wakes: s.wakes.filter((t) => t.kind !== "app_event"), ...(s.zone ? { zone: s.zone } : {}) });

/** A value's JSON with its fields in one order, so two that say the same compare as the same. */
function stable(v: unknown): string {
  return JSON.stringify(v, (_, x: unknown) => x && typeof x === "object" && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x) ?? "";
}

/** One place's line: tafs' own by its words ("Replies to whoever wrote"), never its code (`door_reply`); another taf, an app by name. */
function placeLine(p: KnobSetting["results"][number], lang: Lang, hasDoor: boolean): string {
  const w = wordsIn(lang);
  if (typeof p === "string") return placeOf(lang, hasDoor)[p]?.words ?? w.dial_results_go(p);
  return p.place === "taf" ? w.dial_results_handed(p.name) : w.dial_results_go(p.name);
}

/** A dial change's lines by connection: a connected app's events and actions under it, everything else under This taf. */
function groupsOf(s: KnobSetting, lang: Lang = "en", hasDoor = true): NonNullable<Knob["draft"]>["groups"] {
  const w = wordsIn(lang);
  const by = new Map<string, NonNullable<Knob["draft"]>["groups"][number]>();
  const own = { name: w.dial_this_taf, wakes: [] as string[], what: [] as string[], results: [] as string[] };
  const of = (grant: string | undefined, name: string | undefined) => {
    if (!grant) return own;
    let g = by.get(grant);
    if (!g) by.set(grant, (g = { grant, name: (name ?? "").split(" · ")[0] || w.dial_app, wakes: [], what: [], results: [] }));
    return g;
  };
  for (const t of s.wakes) of(t.kind === "app_event" ? t.grant : undefined, t.name).wakes.push(checkedWords(t, listsOf(s).length > 0, s.zone, lang));
  for (const [i, w] of (s.what ?? []).entries()) own.what.push(`${i + 1} · ${w.label}: ${w.words}`);
  for (const p of s.results) {
    (typeof p !== "string" && p.place === "action" ? of(p.grant, p.name) : own).results.push(placeLine(p, lang, hasDoor));
  }
  own.wakes.push(s.busy === "latest" ? w.dial_busy_latest_line : w.dial_busy_skip_line);
  return [...by.values(), own];
}

const TIMES = ["07:00", "08:00", "09:00", "12:00", "17:00", "18:00"];
const EVERY = [15, 30, 60, 120, 240];

/**
 * Each stop's one size, from the dial's own forms, so both apps show the same few values: a schedule's time
 * or how often, and a result place on or off (the last place on stays on).
 */
function sizeStops(wakes: RingItem[], results: Knob["results"], s: KnobSetting, lang: Lang = "en"): void {
  const words = wordsIn(lang);
  const json = (x: unknown) => JSON.stringify(x);
  const withWake = (i: number, t: Trigger): KnobSetting => ({ ...s, wakes: s.wakes.map((x, j) => (j === i ? t : x)) });
  for (const w of wakes) {
    const i = w.trigger ? s.wakes.findIndex((x) => json(x) === json(w.trigger)) : -1;
    const t = i >= 0 ? s.wakes[i]! : undefined;
    if (!t || t.kind !== "schedule") continue;
    if (t.at && ["daily", "weekdays", "weekly", "monthly", "monthly_last_day"].includes(t.form ?? "")) {
      const values = [...new Set([...TIMES, t.at])].sort();
      w.size = { label: words.dial_time, index: values.indexOf(t.at), choices: values.map((v) => ({ label: v, setting: withWake(i, { ...t, at: v }) })) };
    } else if (t.form === "every" && t.every_minutes) {
      const values = [...new Set([...EVERY, t.every_minutes])].sort((a, b) => a - b);
      const say = (n: number) => everyWords(lang, n);
      w.size = { label: words.dial_how_often, index: values.indexOf(t.every_minutes), choices: values.map((v) => ({ label: say(v), setting: withWake(i, { ...t, every_minutes: v }) })) };
    }
  }
  // A vendor place is the same one by its connection and action, or by the taf it hands to.
  const same = (x: VendorPlace, p: Knob["results"][number]) => x.place === "taf" ? p.place === "taf" && x.taf === p.taf : p.place === "action" && x.grant === p.grant && x.action === p.action;
  const on = (p: Knob["results"][number]) => s.results.some((x) => (typeof x === "string" ? x === p.place : same(x, p)));
  for (const p of results) {
    const isOn = on(p);
    const without = s.results.filter((x) => (typeof x === "string" ? x !== p.place : !same(x, p)));
    if (isOn && !without.some((x) => typeof x === "string")) continue; // the last place tafs delivers stays on
    const added = isOn ? s.results : typeof p.place === "string" && p.place !== "action" && p.place !== "taf" ? [...s.results, p.place as ResultPlace] : s.results;
    w(p, isOn, without, added);
  }
  function w(p: Knob["results"][number], isOn: boolean, off: KnobSetting["results"], onSet: KnobSetting["results"]) {
    p.size = { label: words.dial_on_or_off, index: isOn ? 1 : 0, choices: [{ label: words.dial_off, setting: { ...s, results: off } }, { label: words.dial_on, setting: { ...s, results: onSet } }] };
  }
}

/** Only a saved recipe says what runs first. The order of connected tools says nothing about execution. */
function whatOf(k: KnobInput, lang: Lang = "en"): Knob["what"] {
  const w = wordsIn(lang);
  const steps: Step[] = k.setting?.what ?? [];
  if (!steps.length) return [{ id: "what_ask", kind: "step", step: 1, label: w.dial_ask_coach, words: w.dial_ask_coach_words, on: true, state: w.dial_ask, tap: w.dial_coach_tap, ok: "coach" }];
  return steps.map((s, i) => ({ id: `what_${i + 1}`, kind: "step", step: i + 1, label: s.label, words: s.words, on: true, state: w.dial_step(i + 1),
    ...(s.tool ? { tool: s.tool } : {}) }));
}

/** A recipe from a request: steps in order, each a short label and its line; an Error says what's wrong. */
export function recipeOf(v: unknown): Step[] {
  if (!Array.isArray(v)) throw new Error("what is the recipe: a list of steps, in order");
  const one = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
  return v.map((s) => {
    const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    const label = one(o.label, 24), words = one(o.words, 200), tool = one(o.tool, 128);
    if (!label) throw new Error("each step has a short label");
    return { label, words: words || label, ...(tool ? { tool } : {}) };
  });
}

/** The connections behind the dial's stops, each named by its stops' app ("HubSpot" of "HubSpot · new deal"). */
function connectionsOf(wakes: RingItem[], results: Knob["results"]): Knob["connections"] {
  const by = new Map<string, Knob["connections"][number]>();
  const add = (grant: string | undefined, label: string, ring: "wakes" | "results") => {
    if (!grant) return;
    const c = by.get(grant) ?? { grant, name: label, wakes: 0, results: 0 };
    c[ring]++;
    by.set(grant, c);
  };
  for (const w of wakes) add(w.grant, w.label, "wakes");
  for (const r of results) if (r.on) add(r.grant, r.label, "results");
  return [...by.values()];
}

/** What a dial change does, by ring, for the owner to confirm. */
export function ringWords(k: KnobSetting, lang: Lang = "en", hasDoor = true): { wakes: string[]; when: string[]; results: string[] } {
  const w = wordsIn(lang);
  return {
    wakes: k.wakes.map((t) => checkedWords(t, listsOf(k).length > 0, k.zone, lang)),
    when: [k.busy === "latest" ? w.dial_busy_latest_line : w.dial_busy_skip_line],
    // tafs' own places by their words, never their codes; an app's place by its name.
    results: k.results.map((p) => (typeof p === "string" ? (placeOf(lang, hasDoor)[p]?.words ?? w.dial_results_go(p)) : w.dial_results_go(p.name))),
  };
}

/** The same words in one list, as a dial change answers them (a version's note keeps them in English). */
export function settingWords(k: KnobSetting, lang: Lang = "en", hasDoor = true): string[] {
  const r = ringWords(k, lang, hasDoor);
  return [...r.wakes, ...r.when, ...r.results];
}

/** Whether a dial's triggers make one timetable, so its schedules can carry the lists (triggers.ts, plannedOf). */
function takesChecks(s: KnobSetting, checks: Check[]): boolean {
  try { plannedOf(s.wakes, s.busy, checks); return true; } catch { return false; }
}

/** A trigger's line, and that it checks first when it's a schedule of a taf with lists: "Weekdays at 09:00 · checks for new work first". */
function checkedWords(t: Trigger, checked: boolean, zone: string | undefined, lang: Lang = "en"): string {
  const words = placedWords(t, zone, lang);
  return checked && t.kind === "schedule" ? `${words} · ${wordsIn(lang).dial_checks_first}` : words;
}

/** A trigger's word on the ring and its line. */
function wordsOf(t: Trigger, lang: Lang, now: Date): { label: string; words: string } {
  const w = wordsIn(lang);
  if (t.kind === "app_check") return { label: w.dial_check, words: triggerWords(t, lang, now) };
  const label = t.form === "every" ? everyLabel(lang, t.every_minutes ?? 0) : t.form === "weekdays" ? w.dial_weekdays : t.form === "monthly" || t.form === "monthly_last_day" ? w.dial_monthly
    : t.form === "once" ? w.dial_once : t.form === "weekly" ? w.dial_weekly : t.form === "times_a_day" ? w.dial_n_a_day(t.times?.length ?? 0) : t.at ?? w.dial_schedule;
  return { label, words: triggerWords(t, lang, now) };
}

/** The calendar day of an instant in zone, as YYYY-MM-DD: what "today" means for the rim. */
export function dayIn(at: string, zone: string): string {
  try {
    let format = dayFormats.get(zone);
    if (!format) {
      format = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
      dayFormats.set(zone, format);
    }
    return format.format(new Date(at));
  } catch {
    return at.slice(0, 10);
  }
}

/** One day formatter per zone: making one is slow, and an export reads a day for each of thousands of calls. */
const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** What each job does, in one word, for the dial's face. */
export const DOES: Record<string, string> = { refunds: "Refund", billpay: "Pay bills", access: "Access", deploys: "Deploy", chargebacks: "Chargebacks" };
