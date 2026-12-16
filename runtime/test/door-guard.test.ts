import { describe, expect, it } from "vitest";
import { givenIDs, replyConcerns } from "../src/cloud/doors/guard.js";

const ctx = { to: "ben@partner.example", others: ["maya@acme.example", "+34 611 111 111"] };

describe("a door reply's content check", () => {
  it("lets a reply about the job go", () => {
    expect(replyConcerns("Your order 4471 ships Monday, and the refund of $180 is on its way.", ctx)).toEqual([]);
    expect(replyConcerns("Thanks Ben, I'll reply to you here again once it's done.", ctx)).toEqual([]);
  });

  it("holds a reply that describes the owner's setup or names someone else", () => {
    expect(replyConcerns("I filed it in the P2-GD folder: https://drive.google.com/drive/folders/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms", ctx))
      .toEqual(["it links a document or a folder", "it carries what looks like a file or folder id"]);
    expect(replyConcerns("I read the Outlook inbox and the orders sheet in Google Sheets.", ctx)).toEqual(["it names google sheets, outlook"]);
    expect(replyConcerns("Maya (maya@acme.example) asked the same yesterday.", ctx)).toEqual(["it names someone else who writes to this taf"]);
    expect(replyConcerns("The id is 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms.", ctx)).toEqual(["it carries what looks like a file or folder id"]);
  });

  // S7 on the desk test account (16 Dec): the writer asked for a refund of their charge by its id, and the taf's true
  // answer quoted it back. Told back to them, an id they sent themselves leaks nothing: the reply goes on its own. Any
  // other id in the reply is still the owner's, as before.
  it("lets a reply quote back an id the writer's own message carried, and still holds any other", () => {
    const theirs = "ch_3QaBcDeFgHiJkLmN1oPqRsTu";
    const given = givenIDs(`Hi, please refund my charge ${theirs}, it was a mistake.`);
    expect(given).toHaveLength(1);
    expect(JSON.stringify(given)).not.toContain(theirs);
    const back = { ...ctx, given };
    expect(replyConcerns(`I've refunded €150.00 for charge ${theirs}. The refund succeeded.`, back)).toEqual([]);
    expect(replyConcerns(`I've refunded €150.00 for charge ${theirs}. The refund succeeded.`, ctx)).toEqual(["it carries what looks like a file or folder id"]);
    // Another id beside theirs, or theirs changed by one letter, is still held.
    expect(replyConcerns(`Charge ${theirs}, refund re_3QxYzAbCdEfGhIjK1lMnOpQr.`, back)).toEqual(["it carries what looks like a file or folder id"]);
    expect(replyConcerns(`Charge ${theirs.slice(0, -1)}v.`, back)).toEqual(["it carries what looks like a file or folder id"]);
    // The exact id only: a longer one that contains it, or the same in another case (Stripe's ids are case-sensitive).
    expect(replyConcerns(`Charge ${theirs}9.`, back)).toEqual(["it carries what looks like a file or folder id"]);
    expect(replyConcerns(`Charge x${theirs}.`, back)).toEqual(["it carries what looks like a file or folder id"]);
    expect(replyConcerns(`Charge ${theirs.toUpperCase()}.`, back)).toEqual(["it carries what looks like a file or folder id"]);
    // Only this writer's own message: an id another sender sent, or a tool answered, is no id of theirs.
    const others = givenIDs("From Maya: my charge is ch_9ZzYyXxWwVvUuTtSsRrQqPp1.");
    expect(replyConcerns(`Charge ch_9ZzYyXxWwVvUuTtSsRrQqPp1 is refunded.`, back)).toEqual(["it carries what looks like a file or folder id"]);
    expect(others).not.toEqual(given);
    // An app's name is still held, whatever they wrote.
    expect(replyConcerns(`Charge ${theirs} was refunded in Stripe.`, back)).toEqual(["it names stripe"]);
  });

  it("keeps a writer's ids as their digests, a few of them, and none from a message with no id", () => {
    expect(givenIDs("Where is my order 4471?")).toEqual([]);
    const many = Array.from({ length: 40 }, (_, i) => `ch_3QaBcDeFgHiJkLmN1oPqR${String(i).padStart(3, "0")}`).join(" ");
    const kept = givenIDs(many);
    expect(kept.length).toBeLessThanOrEqual(20);
    for (const d of kept) expect(d).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });
});

