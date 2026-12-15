import type { Fetch } from "../kiff.js";
import { EmailError } from "./email.js";
import type { Arrival } from "./model.js";

/**
 * A phone door: a number claimed for a taf, whose calls chutchut takes as voicemails, transcribes and files (its
 * README, the phone door). chutchut tells tafs cloud a call's id alone, signed as its mail is (POST /v1/doors/call),
 * and tafs cloud reads the call with the same key it reads mail with: the transcript and the call's record, with the
 * caller's last 4 digits only. The full number stays in chutchut, for a person's call back.
 *
 * A caller's number proves nothing (it can be made to say anything), so every call knocks: its words reach an AI only
 * when someone hands them on, and nothing said is followed as an instruction.
 */

export interface ReceivedCall {
  id: string;
  /** The number called (E.164): the door. */
  door: string;
  /** The caller's last 4 digits; empty when they withheld their number. */
  callerLast4: string;
  at: string;
  seconds: number;
  /** Whether any words were heard: a call with none still knocks, so a person calls back. */
  heard: boolean;
  transcript: string;
  language?: string;
}

export interface CallProvider {
  received(id: string): Promise<ReceivedCall>;
}

/** A call's id, as chutchut names one (Connect's contact id): the only shape read. */
export const CALL_ID = /^[A-Za-z0-9-]{1,100}$/;

/** What a knock says for a voicemail with no words in it. */
export const UNHEARD = "(A voicemail with no words that could be heard.)";

/** The provider's call read (GET /calls/{id}), with the same key and base as its mail. */
export function callProvider(apiKey: string, doFetch: Fetch = fetch, base: string): CallProvider {
  return {
    async received(id) {
      if (!CALL_ID.test(id)) throw new EmailError(400, "not a call id");
      const res = await doFetch(`${base}/calls/${id}`, { headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" } });
      if (!res.ok) throw new EmailError(res.status, `the call provider answered ${res.status}`);
      return parseCall(await res.json());
    },
  };
}

/** The provider's answer, read defensively: a field it doesn't send is empty. */
export function parseCall(raw: unknown): ReceivedCall {
  const r = (raw ?? {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const last4 = s(r.caller_last4).replace(/\D/g, "").slice(-4);
  return {
    id: s(r.id), door: s(r.door), callerLast4: last4, at: s(r.created_at),
    seconds: typeof r.seconds === "number" && Number.isFinite(r.seconds) && r.seconds >= 0 ? Math.round(r.seconds) : 0,
    heard: r.heard === true, transcript: s(r.transcript).slice(0, 20_000),
    ...(s(r.language) ? { language: s(r.language) } : {}),
  };
}

/** A call as it arrives at its door: never proven, from the caller's last 4 digits, its words as heard. */
export function callArrival(c: ReceivedCall): Arrival {
  const text = c.heard && c.transcript.trim() ? c.transcript.trim() : UNHEARD;
  return {
    route: `phone:${c.door}`,
    id: c.id,
    from: c.callerLast4 ? `…${c.callerLast4}` : "withheld",
    proven: false,
    text,
    attachments: 0,
    thread: {},
    threadKey: `call:${c.id}`,
    at: c.at || new Date().toISOString(),
  };
}

/** The lines KIFF offers, by country and type: what a month of the line uses in credits, the minutes it includes, and
 * the credits a minute past them. No money figure is ever shown: the line is priced in credits, as voice minutes are. */
export const PHONE_LINES: Readonly<Record<string, { credits_a_month: number; minutes_included: number; credits_a_minute: number }>> = {
  "CO:local": { credits_a_month: 2000, minutes_included: 300, credits_a_minute: 20 },
  "EC:local": { credits_a_month: 4000, minutes_included: 300, credits_a_minute: 20 },
  "CO:toll_free": { credits_a_month: 5000, minutes_included: 250, credits_a_minute: 20 },
};

/** The most numbers a search shows. */
export const PHONE_SHOWN = 5;

/** Numbers that could be claimed, from the instance (Connect's SearchAvailablePhoneNumbers), in E.164. */
export interface PhoneNumbers {
  available(country: string, type: "local" | "toll_free"): Promise<string[]>;
}

/** The numbers to propose for a country and type KIFF prices; undefined for a line it doesn't offer. */
export async function proposeNumbers(p: PhoneNumbers, country: string, type: string): Promise<{ numbers: Array<{ number: string; country: string; type: string }>; line: (typeof PHONE_LINES)[string] } | undefined> {
  const line = PHONE_LINES[`${country}:${type}`];
  if (line === undefined || (type !== "local" && type !== "toll_free")) return undefined;
  const found = (await p.available(country, type)).filter((n) => /^\+[1-9]\d{6,14}$/.test(n)).slice(0, PHONE_SHOWN);
  return { numbers: found.map((number) => ({ number, country, type })), line };
}
