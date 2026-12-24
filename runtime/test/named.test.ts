import { describe, expect, it } from "vitest";
import { nameKey, namedIn } from "../src/cloud/named.js";

const names = (text: string, ...tafs: string[]) => namedIn([text], tafs.map((name) => ({ name }))).map((t) => t.name);

describe("which tafs' names stand in what a person wrote", () => {
  it("tells one of two near names from the other", () => {
    const both = ["Mails à répondre ce soir", "Mails à répondre du soir"];
    expect(names("Dans « mails à répondre du  soir », ajoute l'expéditeur.", ...both)).toEqual(["Mails à répondre du soir"]);
    expect(names("Mets-les ensemble : Mails à répondre ce soir et Mails à répondre du soir", ...both)).toEqual(both);
    expect(names("Change celui du soir", ...both)).toEqual([]);
  });

  it("never finds a name in the middle of a word, or inside another's longer name", () => {
    expect(names("change my evening emails", "Mails")).toEqual([]);
    expect(names("change Mails: say who sent them", "Mails")).toEqual(["Mails"]);
    expect(names("change Mails to answer", "Mails", "Mails to answer")).toEqual(["Mails to answer"]);
    // Named on its own as well, it's named.
    expect(names("change Mails to answer, and Mails too", "Mails", "Mails to answer")).toEqual(["Mails", "Mails to answer"]);
  });

  it("finds one in a script with no spaces, with an accent typed apart, and past a phone's apostrophe", () => {
    expect(names("毎週月曜の請求書まとめを金曜にして", "請求書まとめ", "領収書まとめ")).toEqual(["請求書まとめ"]);
    expect(names("change Résumé".normalize("NFD"), "Résumé")).toEqual(["Résumé"]);
    expect(names("Change « Suivi d’équipe »", "Suivi d'équipe")).toEqual(["Suivi d'équipe"]);
    expect(nameKey("  Two \n words ")).toBe("two words");
  });

  it("names two tafs of one name both, and nothing for no words or an empty name", () => {
    expect(names("change Mails", "Mails", "mails")).toEqual(["Mails", "mails"]);
    expect(namedIn([], [{ name: "Mails" }])).toEqual([]);
    expect(names("anything", " ")).toEqual([]);
  });
});
