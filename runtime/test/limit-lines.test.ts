import { describe, expect, it } from "vitest";
import { limitLine } from "../src/cloud/limit_lines.js";
import { FULL_LANGUAGES, WHOLE_PARTIAL_LANGUAGES } from "../src/cloud/words/index.js";

describe("limit lines from the agreed figures", () => {
  const refunds = { title: "Refunds", currency: "EUR" };
  it("says a sum in the connection's currency, by its own decimals", () => {
    expect(limitLine({ quantity: "sum(amount)", window: "call", limit: 5000 }, "ask", refunds, "en")).toBe("Refunds: up to €50.00 each time; past that, it asks you");
    expect(limitLine({ quantity: "sum(amount)", window: "calendar_day", limit: 20000, over: "refuse" }, "ask", refunds, "en"))
      .toBe("Refunds: up to €200.00 a day; past that, it's refused");
    expect(limitLine({ quantity: "sum(amount)", window: "call", limit: 5000 }, "ask", { title: "Refunds", currency: "JPY" }, "en")).toBe("Refunds: up to JP¥5,000 each time; past that, it asks you");
  });
  it("reads a figure at the currency's ISO exponent, never at Intl's display precision", () => {
    // Intl shows IDR and COP with no decimals; ISO and Stripe count them in hundredths.
    const plain = (s?: string) => s?.replace(/\u00a0/g, " ");
    expect(plain(limitLine({ quantity: "sum(amount)", window: "call", limit: 500000 }, "ask", { title: "Refunds", currency: "IDR" }, "en"))).toBe("Refunds: up to IDR 5,000.00 each time; past that, it asks you");
    expect(plain(limitLine({ quantity: "sum(amount)", window: "call", limit: 5000 }, "ask", { title: "Refunds", currency: "KWD" }, "en"))).toBe("Refunds: up to KWD 5.000 each time; past that, it asks you");
    // A currency Stripe treats as a special case, or one in no list, gets no line rather than a guessed scale.
    expect(limitLine({ quantity: "sum(amount)", window: "call", limit: 500000 }, "ask", { title: "Refunds", currency: "HUF" }, "en")).toBeUndefined();
    expect(limitLine({ quantity: "sum(amount)", window: "call", limit: 5000 }, "ask", { title: "Refunds", currency: "XYZ" }, "en")).toBeUndefined();
  });
  it("says a count, a per-item figure and a limit of 0", () => {
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 1000 }, "ask", { title: "replies to customers" }, "en"))
      .toBe("Replies to customers: up to 1,000 a day; past that, it asks you");
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 1, per: "order_id" }, "refuse", { title: "Draft invoices", perLabel: "order" }, "en"))
      .toBe("Draft invoices: up to 1 a day for each order; past that, it's refused");
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 0 }, "ask", { title: "Refunds" }, "en")).toBe("Refunds: every one asks you first");
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 0 }, "refuse", { title: "Refunds" }, "en")).toBe("Refunds: never");
  });
  it("writes no line it can't say exactly", () => {
    // No currency, or one that isn't ISO: the money figure stays with the notice's own check.
    expect(limitLine({ quantity: "sum(amount)", window: "call", limit: 5000 }, "ask", { title: "Refunds" }, "en")).toBeUndefined();
    expect(limitLine({ quantity: "sum(amount)", window: "call", limit: 5000 }, "ask", { title: "Refunds", currency: "euro" }, "en")).toBeUndefined();
    // A per-item figure with no item named, no title, and a language without its words.
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 1, per: "order_id" }, "ask", { title: "Draft invoices" }, "en")).toBeUndefined();
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 10 }, "ask", { title: " " }, "en")).toBeUndefined();
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 10 }, "ask", { title: "Refunds" }, "km")).toBeUndefined();
  });
  it("says a line in every language whose tafs cloud lines are all written, in each window, with its own figure", () => {
    const windows = ["call", "calendar_day", "rolling_1h", "rolling_24h", "rolling_7d", "lifetime"] as const;
    const locale = (lang: string) => (lang === "en" ? "en-GB" : lang === "pt" ? "pt-PT" : lang);
    for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES]) {
      const money = new Intl.NumberFormat(locale(lang), { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(150);
      const lines = new Set<string>();
      for (const window of windows) {
        const ask = limitLine({ quantity: "sum(amount)", window, limit: 15000 }, "ask", { title: "Refunds", currency: "EUR" }, lang);
        const refuse = limitLine({ quantity: "sum(amount)", window, limit: 15000 }, "refuse", { title: "Refunds", currency: "EUR" }, lang);
        expect(ask, `${lang} ${window}`).toBeDefined();
        expect(ask!.startsWith("Refunds"), `${lang} ${window}`).toBe(true);
        expect(ask, `${lang} ${window}`).toContain(money);
        expect(ask, `${lang} ${window}`).not.toMatch(/undefined/);
        expect(refuse, `${lang} ${window}`).not.toBe(ask);
        lines.add(ask!);
      }
      // Each window said in its own words: none reads as another.
      expect(lines.size, lang).toBe(windows.length);
      const per = limitLine({ quantity: "count", window: "calendar_day", limit: 1, per: "order_id" }, "ask", { title: "Refunds", perLabel: "ORDER" }, lang);
      expect(per, lang).toContain("ORDER");
      const ask0 = limitLine({ quantity: "count", window: "calendar_day", limit: 0 }, "ask", { title: "Refunds" }, lang);
      const refuse0 = limitLine({ quantity: "count", window: "calendar_day", limit: 0 }, "refuse", { title: "Refunds" }, lang);
      expect(ask0, lang).toBeDefined();
      expect(refuse0, lang).toBeDefined();
      expect(ask0, lang).not.toBe(refuse0);
    }
  });
  it("says the lines in the other languages' own order and marks", () => {
    const plain = (s?: string) => s?.replace(/[\u00a0\u202f\u200e\u200f]/g, " ").replace(/ +/g, " ");
    const day = { quantity: "sum(amount)", window: "calendar_day", limit: 15000 } as const;
    const perDay = { quantity: "count", window: "calendar_day", limit: 1000, per: "order_id" } as const;
    expect(plain(limitLine(day, "ask", { title: "返金", currency: "EUR" }, "ja"))).toBe("返金：1日最大€150.00；それを超えるとあなたに確認します");
    expect(plain(limitLine(perDay, "refuse", { title: "返金", perLabel: "注文" }, "ja"))).toBe("返金：1日最大1,000（注文ごと）；それを超えると拒否されます");
    expect(plain(limitLine(day, "ask", { title: "退款", currency: "EUR" }, "zh-Hant"))).toBe("退款：每天最多 €150.00；超過即先詢問您");
    expect(plain(limitLine(day, "ask", { title: "İadeler", currency: "EUR" }, "tr"))).toBe("İadeler: günde en fazla €150,00; bunun üstünde size sorar");
    expect(plain(limitLine(perDay, "refuse", { title: "İadeler", perLabel: "sipariş" }, "tr"))).toBe("İadeler: günde en fazla 1.000 (her biri için ayrı: sipariş); bunun üstü reddedilir");
    expect(plain(limitLine(day, "ask", { title: "환불", currency: "EUR" }, "ko"))).toBe("환불: 하루 최대 €150.00; 그 이상은 나에게 물음");
    expect(plain(limitLine(perDay, "refuse", { title: "المبالغ المستردة", perLabel: "طلب" }, "ar"))).toBe("المبالغ المستردة: حتى 1,000 في اليوم لكل طلب؛ وما يتجاوز ذلك يُرفض");
    expect(plain(limitLine(perDay, "ask", { title: "החזרים", perLabel: "הזמנה" }, "he"))).toBe("החזרים: עד 1,000 ביום לכל הזמנה; מעבר לזה, שואל אותך");
  });
  it("says the lines in the eight languages and pt-BR, in each one's number format", () => {
    const plain = (s?: string) => s?.replace(/[\u00a0\u202f]/g, " ");
    const sum = { quantity: "sum(amount)", window: "call", limit: 5000 } as const;
    const perDay = { quantity: "count", window: "calendar_day", limit: 1000, per: "order_id" } as const;
    const zero = { quantity: "count", window: "calendar_day", limit: 0 } as const;
    const cases: [Parameters<typeof limitLine>[3], string, string, string, string, string][] = [
      ["de", "Rückerstattungen", "Bestellung", "Rückerstattungen: bis zu 50,00 € jedes Mal; für mehr fragt er dich",
        "Rückerstattungen: bis zu 1.000 pro Tag pro Bestellung; mehr wird abgelehnt", "Rückerstattungen: fragt dich jedes Mal zuerst"],
      ["fr", "remboursements", "commande", "Remboursements : jusqu'à 50,00 € à chaque fois; au-delà, il vous demande",
        "Remboursements : jusqu'à 1 000 par jour par commande; au-delà, c'est refusé", "Remboursements : toujours soumis à votre accord"],
      ["es", "Reembolsos", "pedido", "Reembolsos: hasta 50,00 € cada vez; por encima, te lo pregunta",
        "Reembolsos: hasta 1000 al día por pedido; por encima, se rechaza", "Reembolsos: siempre te lo pregunta antes"],
      ["it", "Rimborsi", "ordine", "Rimborsi: fino a 50,00 € ogni volta; oltre, chiede a te",
        "Rimborsi: fino a 1000 al giorno per ordine; oltre, viene rifiutato", "Rimborsi: chiede sempre prima a te"],
      ["pt", "Reembolsos", "encomenda", "Reembolsos: até 50,00 € de cada vez; acima disso, pergunta-lhe",
        "Reembolsos: até 1000 por dia por encomenda; acima disso, é recusado", "Reembolsos: pergunta-lhe sempre antes"],
      ["pt-BR", "Reembolsos", "pedido", "Reembolsos: até € 50,00 de cada vez; acima disso, pergunta a você",
        "Reembolsos: até 1.000 por dia por pedido; acima disso, é recusado", "Reembolsos: sempre pergunta a você antes"],
      ["nl", "Terugbetalingen", "bestelling", "Terugbetalingen: tot € 50,00 per keer; daarboven vraagt het je",
        "Terugbetalingen: tot 1.000 per dag per bestelling; daarboven wordt het geweigerd", "Terugbetalingen: vraagt het je altijd eerst"],
      ["pl", "Zwroty", "zamówienie", "Zwroty: do 50,00 € za każdym razem; powyżej tej granicy pyta Ciebie",
        "Zwroty: do 1000 dziennie (osobno dla każdej pozycji: zamówienie); powyżej tej granicy jest odrzucane", "Zwroty: zawsze najpierw pyta Ciebie"],
    ];
    for (const [lang, title, perLabel, money, count, none] of cases) {
      expect(plain(limitLine(sum, "ask", { title, currency: "EUR" }, lang))).toBe(money);
      expect(plain(limitLine(perDay, "refuse", { title, perLabel }, lang))).toBe(count);
      expect(plain(limitLine(zero, "ask", { title }, lang))).toBe(none);
    }
  });
});
