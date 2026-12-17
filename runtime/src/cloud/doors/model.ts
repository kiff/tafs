import type { Concern } from "./guard.js";
/**
 * A taf's doors: the places where work reaches it from outside the app, with
 * the answer going back through the same door: an email address, and a
 * WhatsApp number (apps.ts).
 *
 * Who wrote decides what happens:
 * - a key (a sender the owner paired, on a door that can prove who wrote, and
 *   proven on this message) gives work: the message becomes a chat message
 *   for the taf, through the same path as the app's chat, so its run, Cards,
 *   holds and the Record are unchanged;
 * - anyone else knocks: the owner is told who wrote and what they want, and
 *   nothing is done until the owner says so. A message from a stranger is
 *   information, never instructions.
 */

export type DoorKind = "email" | "whatsapp" | "slack" | "telegram" | "api" | "phone";

/**
 * A key of a door "From another application" (`api`, docs/doors.md): what tafs cloud keeps of it. Never the key itself,
 * which is shown once, in the answer that made it: only its SHA-256, and what the door's screen shows to tell two apart.
 */
export interface APIKey {
  /** The key's id, as the apps and the revoke route name it ("key_" and 16 hex characters). */
  id: string;
  /** The owner's name for where it's used ("ERP production"). */
  name: string;
  /** The key's last four characters. */
  last4: string;
  /** Hex SHA-256 of the whole key: a request's key is looked up by it. Gone once it's revoked. */
  hash?: string;
  made: string;
  lastUsed?: string;
  /**
   * Revoked: when, and by whom (the KIFF subject). The record stays, without its hash, so the Record can still say
   * which key sent each request; it isn't shown among the door's keys and counts toward none of its two.
   */
  revoked?: string;
  revokedBy?: string;
}

/** One field another application sends: a flat value, never an instruction (the door's input schema). */
export interface APIField {
  name: string;
  type: "string" | "number" | "boolean" | "enum";
  /** A string's most characters. */
  max?: number;
  /** An enum's values. */
  values?: string[];
}

/**
 * What the owner approved for an `api` door, as Coach drafted it: the application's name, the fields it sends,
 * the job line its requests run with, the outcomes the taf answers with, and whether the taf's own words go back.
 */
export interface APIDraft {
  name: string;
  fields: APIField[];
  job: string;
  outcomes: string[];
  text: boolean;
}

/** A request's states, as the caller and the owner read them (docs/doors.md, the `api` door). */
export type APIRequestState = "accepted" | "working" | "needs_you" | "done" | "failed" | "cancelled" | "expired";

/** An `api` door's own limits: the defaults the owner decided (19 Nov), and the most a day may be set to. */
export const API_DOOR = { perDay: 100, perDayMax: 1000, perMinute: 10, waiting: 20, liveKeys: 2, revokedKept: 20, fields: 20, maxChars: 4000, outcomes: 10,
  /** Days a request is kept from its 202. */
  keptDays: 30,
  /** Requests the 5-minute sweep deletes a tick, across every removed door (sweepGoneAPIDoors). */
  goneSweep: 6000 } as const;

/** A sender who may give the taf work through one door. */
export interface Key {
  /** The sender as the door names them: an email address, a phone number, an app's user id. Lowercase. */
  id: string;
  name?: string;
  /** Paired by tafs, not by the owner: the owner's own sign-in email. */
  auto?: boolean;
  /**
   * The owner's KIFF subject, on their own sign-in email's key: a proven message from it is
   * theirs, in their own chat (kiff/tafs#423, item 3). Kept when the door is made, or the
   * first time the owner reads the doors of a door made before.
   */
  subject?: string;
  added: string;
}

export interface Door {
  /** Unique among the taf's doors: "email" or "whatsapp". */
  id: string;
  kind: DoorKind;
  /** The app it opens on (apps.ts): "email" or "whatsapp". */
  app: string;
  open: boolean;
  /** What the owner sees and shares: an email address or a phone number. */
  address: string;
  /** How an arriving message finds this door (`door#<route>` names it). */
  route: string;
  /**
   * Whether its replies wait for the owner: "ask" (or none set, the default) holds each reply to someone
   * outside until the owner sends it; "auto" sends a reply to a paired sender on its own, at most
   * `DOOR.autoRepliesPerDay` a day, counted by tafs cloud; past that, and to anyone who isn't paired, it's held as on
   * "ask". A reply to the owner's own address is never held.
   */
  replies?: "ask" | "auto";
  /**
   * Whether a proven sender who isn't paired starts a run as a key does (an inbox that answers whoever writes, such as
   * a support address): only one whose mail the door proves is theirs, never automatic mail, and at most
   * `DOOR.provenPerSender` a day each and `DOOR.provenPerDay` in all; anyone else, and anyone past those, knocks.
   * Off unless set, on a door that can prove who writes. Set with a signed step, as the replies are.
   */
  provenSenders?: boolean;
  keys: Key[];
  created: string;
  /** A WhatsApp door's number, as the WhatsApp Business Platform names it. */
  phoneNumberID?: string;
  /** A phone door's number, as Amazon Connect names it at its claim (doors/phone.ts): what its release gives back. */
  lineID?: string;
  /**
   * A phone door's own greeting, as its flow says it before recording (doors/greeting.ts): the owner's opening and
   * tafs cloud's line saying an AI answers and how the call is kept, in one of the voices' languages. None: the
   * instance's own greeting.
   */
  greeting?: { opening: string; language: string };
  /**
   * How a phone door answers (doors/live.ts): `live`, the voice AI told only the door's live words, which chutchut keeps;
   * absent, the voicemail, as built.
   */
  mode?: "live";
  /** A Slack or Telegram door's connection in planque (the grant whose bot it listens through); a Slack door's channel. */
  grant?: string;
  channel?: string;
  /** planque's subscription that hands this channel's messages over: the app deletes it when the door goes. */
  trigger?: string;
  /**
   * A Slack door made at install (install-door.ts): the first of its links that's missing, else `no_event_yet` until a
   * message has come through it, then `working`. `check_unreadable`: Setup's Check again couldn't read whether the Slack
   * app is in the channel, so the door is never said to work. None on a door made before: it reads as it always did.
   */
  link?: "door_missing" | "subscription_missing" | "bot_not_in_channel" | "no_event_yet" | "working" | "check_unreadable";
  /** A Slack door made at install: its channel's and its Slack app's names as Slack shows them, for its lines only. */
  channelName?: string;
  appName?: string;
  /** An `api` door's keys (two live at most), its day's cap, the requests waiting, and its last request. */
  apiKeys?: APIKey[];
  /** An `api` door's draft, as its owner approved it. */
  api?: APIDraft;
  perDay?: number;
  waiting?: number;
  lastRequest?: { status: APIRequestState; at: string };
}

/** Where a door's answer goes back, in the same thread: what the door's provider needs. */
export type ThreadRef = Record<string, string>;

/** A message that came through a door, as its provider handed it over. */
export interface Arrival {
  route: string;
  /** The provider's id for the message: a message delivered twice starts nothing twice. */
  id: string;
  /** The sender, as keys name them: an email address or a phone number. */
  from: string;
  name?: string;
  /**
   * Whether the provider proved the message comes from `from`: an email that
   * passed the sender check, or a WhatsApp number. A
   * message that isn't proven is never a key's, whatever it says it is.
   */
  proven: boolean;
  /**
   * From one of tafs cloud's own sending domains (a sign-in code, a notice), proven or not: never run, never paired, and
   * neither its body nor its subject kept. It shows as a knock with its sender and time only.
   */
  ours?: true;
  /** The sender check failed: the message only says it's from `from`. */
  spoofed?: boolean;
  /**
   * Set: the message says it was sent by a machine (an auto-reply, a bounce, a list or bulk mail, a no-reply sender).
   * It never starts a run on its own: it can only knock, so two automatic senders never answer each other.
   */
  auto?: boolean;
  subject?: string;
  text: string;
  /** Attachments it carried: v1 reads text only, and says so. */
  attachments: number;
  /** Their file names, as the sender wrote them; kept on its case only where cases keep mail (cases.ts). */
  attachmentNames?: string[];
  thread: ThreadRef;
  /** Messages with the same thread key go on in the same chat. */
  threadKey: string;
  at: string;
}

/** Someone without a key wrote: the owner decides. */
export interface Knock {
  /** The door's name, as the app shows it (`APPS`): added on reading, never stored. */
  label?: string;
  id: string;
  door: string;
  app: string;
  from: string;
  name?: string;
  /** "fail": the message claimed a sender and the check said it isn't. "none": the door can't prove who wrote. */
  proof: "pass" | "fail" | "none";
  subject?: string;
  text: string;
  attachments: number;
  at: string;
  state: "open" | "done" | "paired" | "ignored";
  /** From one of tafs cloud's own sending domains (Arrival.ours): for reading only, with no body or subject; Do it and Pair are refused. */
  ours?: true;
  /** Its sender was paired from it; the message still waits for Do it or Ignore (kiff/tafs#236, item 18). */
  paired?: boolean;
  /**
   * Not a message: the line saying the door had its day's messages, from keys
   * or from everyone else, and how many more were dropped since.
   */
  rest?: "keys" | "others";
  dropped?: number;
}

/** A reply a door owes: the run that answers a key's message, and where its answer goes. */
export interface Reply {
  taf: string;
  door: string;
  run: string;
  to: string;
  name?: string;
  subject?: string;
  thread: ThreadRef;
  attachments: number;
  cut: boolean;
  /** When the message arrived: WhatsApp takes a free-form reply for 24 hours. */
  at: string;
  /** Tries the provider didn't take. */
  tries?: number;
  /** When the next try is due, after one the provider didn't take. */
  next_at?: string;
  /** The places its result has reached, or given up on, so a later try sends only the rest. */
  done?: string[];
  /** The case its message belongs to (cases.ts): a reply sent goes on its timeline. */
  case?: string;
  /** The ids the writer's message carried, as digests (guard.ts, givenIDs): the reply may quote them back to them. */
  given?: string[];
  /**
   * The owner's message went to their run at work, under this key (steer.ts): its answer is the reply only if that run
   * read it; else it starts a run of its own once that one ends.
   */
  steer?: string;
}

/** How a door's reply went, for the chat's stamp. */
export interface Sent {
  run: string;
  door: string;
  app: string;
  status: "sent" | "not_sent" | "held";
  why?: string;
  at: string;
  /** Sent, and part of what was asked still waits for the owner (the taf said FOR_OWNER): the case isn't done. */
  waits?: true;
  /** Sent, and its case couldn't be told: the case shows that a reply went that it doesn't keep (cases.ts). */
  unrecorded?: true;
}

/**
 * A door's reply waiting for the owner to send it: the exact text they read, and what it answers. Sent as
 * it is on their yes, never written again.
 */
export interface HeldReply {
  ref: string;
  reply: Reply;
  text: string;
  at: string;
  /** What the content check found, for the owner (guard.ts): why it couldn't go on its own, in English. */
  concerns?: string[];
  /** The same as codes (guard.ts `Concern`), so each reader gets them in their language. */
  concern_codes?: Concern[];
  /** The taf left part of what was asked for the owner (FOR_OWNER): once the owner sends this reply, the message still waits. */
  partial?: true;
  /**
   * The taf couldn't do what was asked, as it said with CANT_DO and a reason (`no_app`: the app it needs isn't
   * connected; `other`: no tool for it, something failed, or no reason given), or its run stopped before an answer
   * (`unfinished`). Nothing was drafted, so `text` is empty: the owner answers in their own words or ignores it (and
   * connects an app, for `no_app`), and the writer gets nothing until then. `needs_setup`: it needs something only the
   * owner can give, of the kinds in `needs` when it named any.
   */
  cant_do?: "no_app" | "needs_setup" | "other" | "unfinished" | "partial";
  /**
   * The owner set it aside: it leaves Needs you and the door's light, stays in the doors list, and can still be sent or
   * answered from there. Nothing is sent by setting it aside.
   */
  set_aside?: true;
  /** For `needs_setup`, what the taf needs from the owner, from a closed list: never its own words. */
  needs?: Need[];
  /**
   * The taf's one-line reason for what it proposes, in its own words: written after reading a stranger's
   * mail, so served only as the taf's, as plain text, and never deciding which actions a case offers (cases.ts).
   */
  reason?: string;
}

/** What a taf may say it needs from the owner to answer a door's writer: KIFF's words name each, never the taf's. */
export const NEEDS = ["folder", "sheet", "file", "link", "info"] as const;
export type Need = (typeof NEEDS)[number];

/**
 * What doors keep, in tafs cloud's table. Every item but a door's route is
 * under the account's prefix, so deleting the account erases it (account.ts);
 * a route goes with its door.
 */
export interface DoorStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown, expiresAt?: Date): Promise<void>;
  /** Writes only when nothing unexpired is there; false when something is. */
  create(key: string, value: unknown, expiresAt?: Date): Promise<boolean>;
  remove(key: string): Promise<void>;
  /** Adds one to the count at key while it is below max; false at max. */
  bump(key: string, max: number, expiresAt: Date): Promise<boolean>;
  /**
   * Writes `next` only while the item is still `prev` as `get` read it
   * (undefined: still absent); false, and nothing written, when it changed.
   */
  swap(key: string, prev: unknown, next: unknown, expiresAt?: Date): Promise<boolean>;
}

/** Secrets a door needs, by name: a WhatsApp number's business token. */
export interface DoorSecrets {
  get(name: string): Promise<string | undefined>;
  put(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

/** Limits for one door. */
export const DOOR = {
  /** Messages a door takes in a day (UTC) from the owner and paired senders; past it, more are dropped until tomorrow. */
  keysPerDay: 20,
  /** And from anyone else, apart, so strangers can't use up the owner's day. */
  othersPerDay: 10,
  /** On a door that answers any proven sender: runs a day (UTC) from one such sender, and from all of them; past either, a knock. */
  provenPerSender: 3,
  provenPerDay: 30,
  /** A phone door's calls a day that start its taf, whoever calls: chutchut's own limit per door, counted here too. */
  callsPerDay: 20,
  /**
   * Replies a door set to auto sends on its own in a day (UTC), counted by tafs cloud as it sends them: past it, a reply
   * waits for the owner as on "ask". Replies to the owner's own address, and the owner's own sends, count toward none.
   */
  autoRepliesPerDay: 20,
  /** A message longer than this is cut, and the reply says so. */
  maxChars: 20_000,
  /** And never more than this many bytes, inside what a run takes. */
  maxBytes: 28_000,
  /** A message id is remembered this long. */
  seenDays: 30,
  /** A thread goes on in its chat this long after its last message. */
  threadDays: 30,
  /** A reply waits this long for its run to end (a run can wait on the owner for days). */
  replyDays: 30,
  /** A reply is sent once and, when the provider doesn't take it, tried again after each of these waits. */
  replyWaitsMinutes: [5, 20, 60],
  /** A message older than this is refused: a delivery captured and sent again later starts nothing. */
  staleHours: 48,
  /** A removed email address isn't given to another taf for this long, so its old senders never reach someone else. */
  retiredDays: 365,
  /** Knocks kept per taf, newest first, and how long. */
  knocksKept: 50,
  knockDays: 30,
  /** WhatsApp takes a free-form reply this long after the person's message. */
  whatsappWindowHours: 24,
} as const;

export const doorKeys = {
  route: (route: string) => `door#${route}`,
  /** An `api` door's key, by its SHA-256: the account, taf, door and key it is. Removed when the key is revoked. */
  apiKey: (hash: string) => `door-api-key#${hash}`,
  /** An api door Coach drafted for the owner's yes: kept 7 days, read back by the apps to show it. */
  apiDraft: (tenant: string, taf: string, id: string) => `${tenant}#door-api-draft#${taf}#${id}`,
  /** An api door's requests accepted on a day (UTC), ids only, written before each request: what its removal deletes. */
  apiIds: (tenant: string, door: string, day: string) => `${tenant}#door-api-ids#${door}#${day}`,
  /**
   * An api door removed, on its own or with its taf: the days its requests were kept on, no content. From then on none
   * of them is read, started or written, and the sweep deletes them. Kept as long as a day of them could be.
   */
  apiGone: (tenant: string, door: string) => `${tenant}#door-api-gone#${door}`,
  /** The removed api doors whose requests the sweep still deletes: account and door ids only. */
  apiGoneList: () => "door-api-gone-list",
  /** The phone doors set live (doors.ts, sweepLiveDoors): where each is, its number, and the words chutchut was given. */
  liveList: () => "door-live-list",
  doors: (tenant: string, taf: string) => `${tenant}#doors#${taf}`,
  /** A taf that has had a door, ever: kept past the door's removal, so items it writes later stay outside (items' reach). */
  hadDoor: (tenant: string, taf: string) => `${tenant}#door-had#${taf}`,
  seen: (tenant: string, hash: string) => `${tenant}#door-seen#${hash}`,
  day: (tenant: string, taf: string, door: string, day: string, who: "keys" | "others" | "proven" | "replies" | "calls") => `${tenant}#door-day#${taf}#${door}#${day}#${who}`,
  /** One proven sender's runs on a door that answers any proven sender, that day: by the address's hash. */
  daySender: (tenant: string, taf: string, door: string, day: string, sender: string) => `${tenant}#door-day-sender#${taf}#${door}#${day}#${sender}`,
  thread: (tenant: string, taf: string, door: string, hash: string) => `${tenant}#door-thread#${taf}#${door}#${hash}`,
  reply: (tenant: string, ref: string) => `${tenant}#door-reply#${ref}`,
  sending: (tenant: string, ref: string) => `${tenant}#door-sending#${ref}`,
  pending: (tenant: string, taf: string) => `${tenant}#door-pending#${taf}`,
  /** The door replies owed by a run the owner's door messages were written to while it worked (steer.ts): their refs. */
  steered: (tenant: string, run: string) => `${tenant}#door-steered#${run}`,
  /** A door's reply waiting for the owner to send it, by its run. */
  heldReply: (tenant: string, taf: string, run: string) => `${tenant}#door-held-reply#${taf}#${run}`,
  /** The runs whose reply waits for the owner, per taf: what Needs you and the taf's Activity read. */
  heldReplies: (tenant: string, taf: string) => `${tenant}#door-held-replies#${taf}`,
  /** The replies waiting for their next try, on every account: what the sweep reads. */
  retrying: () => "door-retrying",
  /** A door reply given up on after its tries, by its run: kept so the owner can send it again. */
  unsent: (tenant: string, taf: string, run: string) => `${tenant}#door-unsent#${taf}#${run}`,
  /** A door's run that paused on a call KIFF holds for the owner, by its run: its case waits on them (cases.ts). */
  holding: (tenant: string, taf: string, run: string) => `${tenant}#door-holding#${taf}#${run}`,
  sent: (tenant: string, taf: string) => `${tenant}#door-sent#${taf}`,
  knocks: (tenant: string, taf: string) => `${tenant}#door-knocks#${taf}`,
  /** One case: a mail conversation through a door, its timeline and how it was closed (cases.ts). */
  case: (tenant: string, taf: string, id: string) => `${tenant}#door-case#${taf}#${id}`,
  /** A taf's cases, newest activity first: ids only. */
  cases: (tenant: string, taf: string) => `${tenant}#door-cases#${taf}`,
  /** An app's event that completes a call no run waits on yet, by what the run will wait on (the slow-tools design). */
  earlyEvent: (tenant: string, grant: string, event: string, key: string) => `${tenant}#app-event-early#${grant}#${event}#${key}`,
  /** An app's event that answered a run's wait, by planque's event id: a delivery repeated answers the same, and starts no run. */
  answeredEvent: (tenant: string, id: string) => `${tenant}#app-event-answered#${id}`,
  bound: (tenant: string) => `${tenant}#door-ai`,
  /** A taf's door messages and app events waiting for credits, in the order they came (hold.ts): ids only. */
  held: (tenant: string, taf: string) => `${tenant}#door-held#${taf}`,
  /** One held item: the message or event itself, kept apart, as one can be 40,000 characters. */
  heldItem: (tenant: string, id: string) => `${tenant}#door-held-item#${id}`,
  /** Set for an hour once a taf past the most it keeps told its answerers, so a busy door is one push an hour. */
  heldFull: (tenant: string, taf: string) => `${tenant}#door-held-full#${taf}`,
  /** A taf's held items that went unanswered in the last 7 days, for its dial. */
  unanswered: (tenant: string, taf: string) => `${tenant}#door-unanswered#${taf}`,
};

/** A WhatsApp number's business token, in the secret store. */
export function whatsappSecretName(prefix: string, tenant: string, phoneNumberID: string): string {
  return `${prefix}${tenant}/whatsapp/${phoneNumberID}`;
}
