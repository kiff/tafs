import type { MayDoBlock } from "../src/cloud/may-do.js";

/**
 * "What this taf may do" blocks as Coach writes them, with what the person typed for each, for the card's checks.
 */

/** A job that reads and searches on two shops and adds to the cart on one: every kind of line, in English. */
export const CABLE: MayDoBlock = {
  opened: [
    { category: "read", words: "find a USB-C cable" },
    { category: "search", words: "tell me the three best" },
    { category: "change", words: "add the best one to my cart" },
  ],
  sites: [{ host: "shop.example", mode: "act" }, { host: "compare.example", mode: "read" }],
  lines: [
    { kind: "goes_ahead", category: "read", text: "Opens product pages on shop.example and compare.example and reads them." },
    { kind: "asks_first", category: "search", text: "Asks you before searching on either shop." },
    { kind: "asks_first", category: "change", text: "Asks you before adding the cable to your cart on shop.example." },
    { kind: "hands_to_you", category: "sign_in", text: "Hands signing in to you." },
    { kind: "hands_to_you", category: "money", text: "Never pays: you check out yourself." },
    { kind: "cant", category: "send", text: "Can't send messages." },
    { kind: "cant", category: "data_leaving", text: "Can't send your details anywhere." },
  ],
};

/** The same kind of job in French, on read-only sites only: reading goes ahead, nothing acts. */
export const LIVRE: MayDoBlock = {
  opened: [{ category: "read", words: "trouve le prix de ce livre" }],
  sites: [{ host: "librairie.example", mode: "read" }],
  lines: [
    { kind: "goes_ahead", category: "read", text: "Ouvre les pages de librairie.example et les lit." },
    { kind: "hands_to_you", category: "sign_in", text: "Vous laisse vous connecter." },
    { kind: "hands_to_you", category: "money", text: "Ne paie jamais." },
    { kind: "cant", category: "search", text: "Ne cherche pas sur le site." },
    { kind: "cant", category: "change", text: "Ne modifie rien." },
    { kind: "cant", category: "send", text: "N'envoie rien." },
    { kind: "cant", category: "data_leaving", text: "Ne transmet pas vos données." },
  ],
};

export const APPROVAL = { type: "approval", id: "c1", title: "What this taf may do", grant: "g_1", draft: "d_1", waits: "owner" };

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export function edit(block: MayDoBlock, change: (b: Record<string, any>) => void): unknown {
  const b = clone(block) as unknown as Record<string, any>;
  change(b);
  return b;
}

/** What the person typed for CABLE and for LIVRE, holding each opened category's words, in other words around them. */
export const CABLE_SAID = "Can you find a USB-C cable for my laptop? Tell me the three best, then add the best one to my cart.";
export const LIVRE_SAID = "Bonjour, trouve le prix de ce livre sur librairie.example s'il te plaît.";
