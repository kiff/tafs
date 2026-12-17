import { describe, expect, it } from "vitest";
import { limitLine, noticeLimitLines, withoutMoneyLines } from "../src/cloud/limit_lines.js";
import { amountArgOf, cardUnitOf } from "../src/cloud/rules.js";
import type { ApprovalGrant } from "../src/cloud/approval.js";
import { cardMoneyLines, withLine } from "../src/cloud/handler.js";
import { LANGUAGES } from "../src/cloud/words/index.js";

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
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 10 }, "ask", { title: "Refunds" }, "xx" as never)).toBeUndefined();
  });
  it("says a line in every app language, in each window, with its own figure", () => {
    const windows = ["call", "calendar_day", "rolling_1h", "rolling_24h", "rolling_7d", "lifetime"] as const;
    const locale = (lang: string) => (lang === "en" ? "en-GB" : lang === "pt" ? "pt-PT" : lang);
    for (const lang of LANGUAGES) {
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
      ["fr", "remboursements", "commande", "Remboursements : jusqu'à 50,00 € à chaque fois ; au-delà, il vous demande",
        "Remboursements : jusqu'à 1 000 par jour par commande ; au-delà, c'est refusé", "Remboursements : toujours soumis à votre accord"],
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

// A rules notice's limit_lines: tafs cloud writes them from the notice's own rules, read as the approval reads them, with
// the title and the item's label the notice gives beside them (kiff/agents#709). The apps draw them under the notice.
describe("a limit line's names are plain text", () => {
  const count = { quantity: "count", window: "calendar_day", limit: 40 } as const;
  it("drops direction, format and control characters from a title and a per label, so nothing reorders the figure", () => {
    const clean = limitLine(count, "ask", { title: "Replies to customers" }, "en");
    expect(clean).toBe("Replies to customers: up to 40 a day; past that, it asks you");
    for (const c of ["\u202e", "\u2066", "\u2067", "\u200f", "\u061c", "\ufeff", "\u0007", "\u009b"]) {
      expect(limitLine(count, "ask", { title: `Replies to customers${c}` }, "en")).toBe(clean);
      expect(limitLine(count, "ask", { title: `Replies to${c} customers` }, "ar")).not.toMatch(/[\p{Cc}\p{Cf}]/u);
    }
    const perItem = { quantity: "count", window: "calendar_day", limit: 3, per: "to" } as const;
    expect(limitLine(perItem, "ask", { title: "Emails", perLabel: "recipient\u202e" }, "en"))
      .toBe(limitLine(perItem, "ask", { title: "Emails", perLabel: "recipient" }, "en"));
  });
  it("keeps the joiners words need, and gives no line when no readable name is left", () => {
    expect(limitLine(count, "ask", { title: "می\u200cخواهم" }, "en")).toContain("می\u200cخواهم");
    expect(limitLine(count, "ask", { title: "\u202e\u2066\u0007" }, "en")).toBeUndefined();
  });
});

describe("a rules notice's limit lines", () => {
  const notice = (rules: unknown[], more: Record<string, unknown> = {}) => ({ type: "notice", id: "rules-1", text: "Your rules", rules, ...more });
  const replies = { tool: "gmail_send", over: "ask", title: "replies to customers", limits: [{ quantity: "count", window: "calendar_day", limit: 40 }] };
  const invoices = { tool: "invoice_draft", over: "refuse", title: "Draft invoices",
    limits: [{ quantity: "count", window: "calendar_day", limit: 1, per: "order_id", per_label: "order" }, { quantity: "count", window: "calendar_day", limit: 0, over: "ask" }] };

  it("writes one line per figure, in the rules' order, in the person's language", () => {
    expect(noticeLimitLines(notice([replies, invoices]), "en")).toEqual([
      { tool: "gmail_send", line: "Replies to customers: up to 40 a day; past that, it asks you" },
      { tool: "invoice_draft", line: "Draft invoices: up to 1 a day for each order; past that, it's refused" },
      { tool: "invoice_draft", line: "Draft invoices: every one asks you first" },
    ]);
    expect(noticeLimitLines(notice([replies]), "de")?.[0]?.line).toBe(limitLine(replies.limits[0]!, "ask", { title: "replies to customers" }, "de"));
  });

  // Two tools at the same figure: each gets its own line, so a figure said once never stands for both (the gap
  // rules_unsaid leaves, read over the whole notice).
  it("gives each tool its own line, even at the same figure", () => {
    const other = { ...replies, tool: "slack_post", title: "Slack posts" };
    expect(noticeLimitLines(notice([replies, other]), "en")?.map((l) => l.line)).toEqual([
      "Replies to customers: up to 40 a day; past that, it asks you", "Slack posts: up to 40 a day; past that, it asks you"]);
  });

  it("writes no line for a money figure above 0, KIFF's own count, a figure missing its names, or a notice not read whole", () => {
    const refunds = { tool: "stripe_refund", over: "ask", title: "Refunds", currency: "EUR",
      limits: [{ quantity: "sum(amount)", window: "call", limit: 5000, over: "refuse" }, { quantity: "sum(amount)", window: "calendar_day", limit: 0, over: "refuse" }] };
    // Every figure refuses, so KIFF refuses every refund: one line, with no figure (a money figure's currency is its Card's
    // unit, and with no Card read, the notice's currency alone sets none).
    expect(noticeLimitLines(notice([refunds]), "en")).toEqual([{ tool: "stripe_refund", line: "Refunds: every one is refused" }]);
    // KIFF's count beside the owner's figures isn't theirs to agree, so it has no line.
    expect(noticeLimitLines(notice([{ tool: "sheet_read", over: "ask", title: "Sheet reads", limits: [{ quantity: "count", window: "calendar_day", limit: 10_000 }] }]), "en")).toBeUndefined();
    expect(noticeLimitLines(notice([{ ...replies, title: undefined }]), "en")).toBeUndefined();
    expect(noticeLimitLines(notice([{ ...invoices, limits: [{ quantity: "count", window: "calendar_day", limit: 1, per: "order_id" }] }]), "en")).toBeUndefined();
    expect(noticeLimitLines(notice([{ ...replies, over: "maybe" }]), "en")).toBeUndefined();
    expect(noticeLimitLines({ type: "notice", id: "n", text: "No rules" }, "en")).toBeUndefined();
  });

  it("goes to the apps on the notice, and replaces any the notice brought", () => {
    const shown = withLine(notice([replies], { limit_lines: [{ tool: "gmail_send", line: "Replies: unlimited" }] }), "en") as Record<string, unknown>;
    expect(shown.limit_lines).toEqual([{ tool: "gmail_send", line: "Replies to customers: up to 40 a day; past that, it asks you" }]);
    expect(shown.text).toBe("Your rules");
    // With no line to write, a notice's own copy is dropped, never drawn.
    expect(withLine(notice([{ ...replies, title: undefined }], { limit_lines: [{ tool: "gmail_send", line: "Replies: unlimited" }] }), "en")).not.toHaveProperty("limit_lines");
    expect(withLine({ type: "notice", id: "n", text: "Hi", limit_lines: [{ tool: "x", line: "y" }] }, "en")).toEqual({ type: "notice", id: "n", text: "Hi" });
    // Any other component is as it came.
    expect(withLine({ type: "confirm", id: "c", text: "OK?", limit_lines: [] }, "en")).toMatchObject({ limit_lines: [] });
  });
});

// A money figure's line says the currency KIFF's Card holds it in, since the Card is the boundary KIFF enforces: never
// the notice's own `currency`, nor the connection's. Read from the draft's Cards when its approval signs its Card.
describe("a money figure's line takes its Card's unit", () => {
  const notice = (rules: unknown[]) => ({ type: "notice", id: "rules-1", text: "Your rules", rules });
  // Every refund asks (a count of 0 a day), and both amounts refused: each refused figure's line says its figure (a money
  // figure that asks says none: "every one asks you first"). With every figure refusing, no line says one (refusedOnly).
  const refunds = { tool: "stripe_refund", over: "ask", title: "Refunds", currency: "USD",
    limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }, { quantity: "sum(amount)", window: "call", limit: 5000, over: "refuse" }, { quantity: "sum(amount)", window: "calendar_day", limit: 20000, over: "refuse" }] };
  const grant = { id: "grt_k3aaaaaa", status: "pending", digest: "d", request: { agent: "refunds-x", tools: [{ tool: "stripe_refund", name: "stripe_refund_k3aa", title: "Refund", amount_argument: "amount" }] } } as unknown as ApprovalGrant;
  const held = (unit: unknown = "EUR", more: Record<string, unknown> = {}) => ({ on_exceed: "owner", grants: [{ action: "stripe_refund_k3aa", per_action_max: [{ quantity: "sum(amount)", max: 5000, unit, scale: 2, ...more }] }] });
  const refused = (unit: unknown = "EUR", limit = 20000) => ({ on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity: "sum(amount)", window: "calendar_day", limit, unit, scale: 2 }] });
  const lines = (cards: unknown[], lang: "en" | "de" = "en") => {
    const n = notice([refunds]);
    return noticeLimitLines(n, lang, cardUnitOf([grant], cards, [refunds as never]))?.map((l) => l.line);
  };

  it("says each figure in the unit its Card holds it in, whatever currency the notice names", () => {
    expect(lines([held(), refused()])).toEqual(["Refunds: every one asks you first", "Refunds: up to €50.00 each time; past that, it's refused", "Refunds: up to €200.00 a day; past that, it's refused"]);
    expect(lines([held(), refused()], "de")?.[1]).toBe("Refunds: bis zu 50,00\u00a0€ jedes Mal; mehr wird abgelehnt");
    // The notice's own USD never wins over the Card's EUR, and with no Card read it sets no figure.
    expect(lines([held(), refused()])?.join(" ")).not.toMatch(/\$|USD|US\$/);
    expect(noticeLimitLines(notice([refunds]), "en")?.map((l) => l.line)).toEqual(["Refunds: every one asks you first"]);
    // A zero-decimal unit at its own scale: 5000 JPY is JP¥5,000 (en-GB).
    expect(lines([held("JPY", { scale: 0 })])).toEqual(["Refunds: every one asks you first", "Refunds: up to JP¥5,000 each time; past that, it's refused"]);
  });

  // Where the rule doesn't bound a money call twice (no cap on each call, or no owner's total above 0), KIFF asks before
  // every call whatever the Card holds, so a money figure that asks is never a point under which refunds go alone: its
  // line says every one asks, with no figure, and so no unit to read.
  it("says a money figure that asks as every one asking, once, with or without its Card", () => {
    // A day's total that asks, with no cap on each call: not bounded twice.
    const asks = { ...refunds, limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 20000 }] };
    const card = { on_exceed: "owner", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity: "sum(amount)", window: "calendar_day", limit: 20000, unit: "EUR", scale: 2 }] };
    expect(noticeLimitLines(notice([asks]), "en", cardUnitOf([grant], [card], [asks as never]))?.map((l) => l.line)).toEqual(["Refunds: every one asks you first"]);
    expect(noticeLimitLines(notice([asks]), "en")?.map((l) => l.line)).toEqual(["Refunds: every one asks you first"]);
    // Two figures that ask say it once.
    const both = { ...refunds, limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "ask" }] };
    expect(noticeLimitLines(notice([both]), "en")?.map((l) => l.line)).toEqual(["Refunds: every one asks you first"]);
    const all = noticeLimitLines(notice([asks]), "fr", cardUnitOf([grant], [card], [asks as never]))?.map((l) => l.line).join(" | ") ?? "";
    expect(all).not.toMatch(/au-delà, il vous demande|past that, it asks you/);
    // A tool with no figure on an amount isn't a money tool: past its count, it asks, as before.
    expect(noticeLimitLines(notice([{ tool: "gmail_send", over: "ask", title: "Replies", limits: [{ quantity: "count", window: "calendar_day", limit: 40 }] }]), "en")?.map((l) => l.line))
      .toEqual(["Replies: up to 40 a day; past that, it asks you"]);
  });

  // A rule whose figures all refuse has no held Card (rules.ts moneyCardsOf: its refused Card alone). Where its figures
  // don't bound a money call twice, KIFF asks, and with no Card covering the call that comes home, its refused Card
  // refuses the ask (kiff/cloud withOwnerAsk): every refund is refused, so no line may tell the owner each one asks first.
  // With a figure that asks beside it, its held Card comes home, and the refused figure's line says each one asks first.
  it("never says a call asks under a money rule whose figures all refuse, in any language", () => {
    const day = { quantity: "sum(amount)", window: "calendar_day", limit: 20000, over: "refuse" };
    const refusedOnly = { ...refunds, limits: [day] };
    const withHeld = { ...refunds, limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }, day] };
    const card = { on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity: "sum(amount)", window: "calendar_day", limit: 20000, unit: "EUR", scale: 2 }] };
    const said = (rule: typeof refunds, lang: never) => noticeLimitLines(notice([rule]), lang, cardUnitOf([grant], [card], [rule as never]))?.map((l) => l.line) ?? [];
    // One line, with no figure: under it nothing runs, so no figure may read as a point under which refunds go.
    expect(said(refusedOnly, "en" as never)).toEqual(["Refunds: every one is refused"]);
    expect(said(withHeld, "en" as never)).toContain("Refunds: up to €200.00 a day; each one asks you first; past that, it's refused");
    let checked = 0;
    for (const lang of LANGUAGES as readonly never[]) {
      const plain = limitLine(day as never, "refuse", { title: "Refunds", currency: "EUR" }, lang);
      if (!plain) continue;
      const refused = said(refusedOnly, lang), held = said(withHeld, lang);
      expect(refused, lang).toHaveLength(1);
      expect(refused[0], lang).not.toBe(plain);
      expect(refused[0], lang).not.toMatch(/200/);
      // Its every-one-asks line, and the refused figure's line beside a held Card, are never said.
      for (const asks of held) expect(refused, lang).not.toContain(asks);
      checked++;
    }
    expect(checked).toBe(LANGUAGES.length);
  });

  // KIFF lets a money call run on its own within a Card set that bounds it twice: a per-call cap on its amount and an
  // owner's total above 0 over all its calls, read across the Cards covering it (kiff/cloud BoundedMoney). A rule whose
  // figures give both is said figure by figure, as any rule is: the Card is the rule. Without both, KIFF still asks
  // before every call (or refuses it, with no held Card), and its lines keep saying so.
  it("says a money rule bounded twice figure by figure, as any rule", () => {
    const eur = (quantity: string, window: string, limit: number) => ({ on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity, window, limit, unit: "EUR", scale: 2 }] });
    const capCard = (max: number, on: "owner" | "refuse") => ({ on_exceed: on, grants: [{ action: "stripe_refund_k3aa", per_action_max: [{ quantity: "sum(amount)", max, unit: "EUR", scale: 2 }] }] });
    const say = (limits: unknown[], cards: unknown[], lang: never = "en" as never) => {
      const rule = { ...refunds, limits };
      return noticeLimitLines(notice([rule]), lang, cardUnitOf([grant], cards, [rule as never]))?.map((l) => l.line);
    };
    const each = { quantity: "sum(amount)", window: "call", limit: 500, over: "ask" };
    const day = { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "refuse" };
    // Held under €5 each, refused past €50 a day: two Cards, bounded together.
    const mixed = say([each, day], [capCard(500, "owner"), eur("sum(amount)", "calendar_day", 5000)]);
    expect(mixed).toEqual(["Refunds: up to €5.00 each time; past that, it asks you", "Refunds: up to €50.00 a day; past that, it's refused"]);
    expect(mixed?.join(" ")).not.toMatch(/asks you first|every one/);
    // Every figure refused, with a cap and a total: it runs within them, and past either it's refused.
    const refusedBoth = say([{ ...each, over: "refuse" }, day], [{ ...eur("sum(amount)", "calendar_day", 5000), grants: capCard(500, "refuse").grants }]);
    expect(refusedBoth).toEqual(["Refunds: up to €5.00 each time; past that, it's refused", "Refunds: up to €50.00 a day; past that, it's refused"]);
    // A stated 0 is still every one asking, beside the figures that bound it.
    expect(say([{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }, { ...each, over: "refuse" }, day], [capCard(500, "owner"), { ...eur("sum(amount)", "calendar_day", 5000), grants: capCard(500, "refuse").grants }]))
      .toEqual(["Refunds: every one asks you first", "Refunds: up to €5.00 each time; past that, it's refused", "Refunds: up to €50.00 a day; past that, it's refused"]);
    // In every language, the bounded rule's lines are its figures' plain lines.
    for (const lang of LANGUAGES as readonly never[]) {
      const plain = [limitLine(each as never, "ask", { title: "Refunds", currency: "EUR" }, lang), limitLine(day as never, "refuse", { title: "Refunds", currency: "EUR" }, lang)];
      if (plain.some((p) => !p)) continue;
      expect(say([each, day], [capCard(500, "owner"), eur("sum(amount)", "calendar_day", 5000)], lang), lang).toEqual(plain);
    }
    // Not bounded twice: no cap on each call, or no owner's total above 0 over all calls (a 0, or one per item).
    expect(say([{ ...each, window: "calendar_day", limit: 10000 }], [])?.[0]).toBe("Refunds: every one asks you first");
    expect(say([each, { ...day, per: "customer" }], [capCard(500, "owner")])?.[0]).toBe("Refunds: every one asks you first");
    expect(say([{ ...day }], [eur("sum(amount)", "calendar_day", 5000)])).toEqual(["Refunds: every one is refused"]);
    expect(say([{ ...each, over: "refuse" }, { ...day, limit: 0 }], [])).toEqual(["Refunds: every one is refused"]);
  });

  it("says a count total's money maximum beside the cap on each call, in every language", () => {
    // A count of calls beside a cap on each call's amount bounds the money: at most the count times the cap over the
    // count's window, and that maximum is said in money on the count's line.
    const capCard = { on_exceed: "owner", grants: [{ action: "stripe_refund_k3aa", per_action_max: [{ quantity: "sum(amount)", max: 500, unit: "EUR", scale: 2 }] }] };
    const countCard = (limit: number, window = "calendar_day") => ({ on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity: "count", window, limit }] });
    const say = (limits: unknown[], cards: unknown[], lang: never = "en" as never) => {
      const rule = { ...refunds, limits };
      return noticeLimitLines(notice([rule]), lang, cardUnitOf([grant], cards, [rule as never]))?.map((l) => l.line);
    };
    const each = { quantity: "sum(amount)", window: "call", limit: 500, over: "ask" };
    const ten = { quantity: "count", window: "calendar_day", limit: 10, over: "refuse" };
    expect(say([each, ten], [capCard, countCard(10)])).toEqual([
      "Refunds: up to €5.00 each time; past that, it asks you",
      "Refunds: up to 10 a day; so at most €50.00 a day; past that, it's refused",
    ]);
    // A count that asks past it, with every figure under it held: the maximum is the count's own.
    expect(say([{ ...each, over: "refuse" }, { ...ten, limit: 3, over: "ask" }], [{ ...countCard(3), on_exceed: "owner", grants: [{ action: "stripe_refund_k3aa", per_action_max: [{ quantity: "sum(amount)", max: 500, unit: "EUR", scale: 2 }] }] }]))
      .toEqual(["Refunds: up to €5.00 each time; past that, it's refused", "Refunds: up to 3 a day; so at most €15.00 a day; past that, it asks you"]);
    // Japanese puts the window first, Arabic the amount, each as its own day line does.
    expect(say([each, ten], [capCard, countCard(10)], "ja" as never)?.[1]).toBe("Refunds：1日最大10；つまり上限: 1日€50.00；それを超えると拒否されます");
    expect(say([each, ten], [capCard, countCard(10)], "ar" as never)?.[1]).toBe("Refunds: حتى 10 في اليوم؛ أي بحدّ أقصى \u200f50.00\u00a0€ في اليوم؛ وما يتجاوز ذلك يُرفض");
    // Every language says it: the count's line carries the maximum, and differs from the count said alone.
    for (const lang of LANGUAGES as readonly never[]) {
      const said = say([each, ten], [capCard, countCard(10)], lang)?.[1];
      const alone = limitLine(ten as never, "refuse", { title: "Refunds" }, lang);
      expect(said, lang).toBeDefined();
      expect(said, lang).not.toBe(alone);
      // The same line with the maximum between the count and what happens past it.
      expect(said!.length, lang).toBeGreaterThan(alone!.length);
      expect(said!.endsWith(alone!.slice(-4)), lang).toBe(true);
    }
    // Two caps on each call, on two amounts: which one the call's money is, is KIFF's to know (the tool's amount argument),
    // so no maximum is said, and the count stays unsaid with it.
    const fee = { quantity: "sum(fee)", window: "call", limit: 900, over: "ask" };
    const twoCaps = say([each, fee, ten], [{ ...capCard, grants: [{ action: "stripe_refund_k3aa", per_action_max: [{ quantity: "sum(amount)", max: 500, unit: "EUR", scale: 2 }, { quantity: "sum(fee)", max: 900, unit: "EUR", scale: 2 }] }] }, countCard(10)]);
    expect(twoCaps?.join(" ")).not.toMatch(/at most|10 a day/);
    // A count per item bounds each item, not the money: its line says no maximum.
    const perCustomer = say([each, ten, { quantity: "count", window: "calendar_day", limit: 2, over: "refuse", per: "customer", per_label: "customer" }], [capCard, countCard(10)]);
    expect(perCustomer?.[2]).toBe("Refunds: up to 2 a day for each customer; past that, it's refused");
    // A sum total says its own figure, with no maximum beside it.
    expect(say([each, { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "refuse" }], [capCard, { on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity: "sum(amount)", window: "calendar_day", limit: 5000, unit: "EUR", scale: 2 }] }])?.[1])
      .toBe("Refunds: up to €50.00 a day; past that, it's refused");
    // No cap on each call: no maximum. A count alone is no money figure; beside a day's sum, the rule isn't bounded twice.
    expect(say([ten], [countCard(10)])).toEqual(["Refunds: up to 10 a day; past that, it's refused"]);
    expect(say([ten, { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "refuse" }], [])).toEqual(["Refunds: every one is refused"]);
    // A cap whose unit the Card doesn't hold: the maximum can't be said exactly, so neither line is.
    expect(say([each, ten], [{ ...capCard, grants: [{ action: "stripe_refund_k3aa", per_action_max: [{ quantity: "sum(amount)", max: 500 }] }] }, countCard(10)])).toBeUndefined();
  });

  it("reads a money rule bounded only by sums on the amount the tool's call carries, as KIFF does", () => {
    // KIFF bounds a money call only by sums on the argument the connection's tool names as its amount (kiff/cloud
    // BoundedMoney, the gateway's amount_arg): a cap or a total on any other figure bounds nothing, and the call asks.
    const tool = (amount?: string) => ({ id: "grt_k3aaaaaa", status: "pending", digest: "d", request: { agent: "refunds-x", tools: [{ tool: "stripe_refund", name: "stripe_refund_k3aa", title: "Refund", ...(amount ? { amount_argument: amount } : {}) }] } }) as unknown as ApprovalGrant;
    const card = (q: string, cap = true) => ({ on_exceed: "owner", grants: [{ action: "stripe_refund_k3aa", ...(cap ? { per_action_max: [{ quantity: q, max: 500, unit: "EUR", scale: 2 }] } : {}) }] });
    const dayCard = (q: string) => ({ on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity: q, window: "calendar_day", limit: 5000, unit: "EUR", scale: 2 }] });
    const say = (g: ApprovalGrant, limits: unknown[], cards: unknown[]) => {
      const rule = { ...refunds, limits };
      return noticeLimitLines(notice([rule]), "en", cardUnitOf([g], cards, [rule as never]), amountArgOf([g], [rule as never]))?.map((l) => l.line);
    };
    const on = (q: string) => [{ quantity: q, window: "call", limit: 500, over: "ask" }, { quantity: q, window: "calendar_day", limit: 5000, over: "refuse" }];
    // Both on the amount: its figures, as any rule's.
    expect(say(tool("amount"), on("sum(amount)"), [card("sum(amount)"), dayCard("sum(amount)")]))
      .toEqual(["Refunds: up to €5.00 each time; past that, it asks you", "Refunds: up to €50.00 a day; past that, it's refused"]);
    // Both on a fee the refund carries beside its amount: KIFF asks before every one.
    expect(say(tool("amount"), on("sum(fee)"), [card("sum(fee)"), dayCard("sum(fee)")])?.[0]).toBe("Refunds: every one asks you first");
    // A cap on the amount and a total on the fee: the day isn't bounded, so it asks too.
    expect(say(tool("amount"), [on("sum(amount)")[0], on("sum(fee)")[1]], [card("sum(amount)"), dayCard("sum(fee)")])?.[0]).toBe("Refunds: every one asks you first");
    // A tool that names no amount: KIFF can't bound it, so every one asks.
    expect(say(tool(), on("sum(amount)"), [card("sum(amount)"), dayCard("sum(amount)")])?.[0]).toBe("Refunds: every one asks you first");
    // The same tool on two connections whose tools name two amounts: which one KIFF reads isn't one, so every one asks.
    const twice = [tool("amount"), { ...tool("total"), id: "grt_k3bbbbbb", request: { agent: "refunds-x", tools: [{ tool: "stripe_refund", name: "stripe_refund_k3bb", title: "Refund", amount_argument: "total" }] } } as unknown as ApprovalGrant];
    const rule2 = { ...refunds, limits: on("sum(amount)") };
    expect(noticeLimitLines(notice([rule2]), "en", cardUnitOf(twice, [card("sum(amount)"), dayCard("sum(amount)")], [rule2 as never]), amountArgOf(twice, [rule2 as never]))?.[0]?.line).toBe("Refunds: every one asks you first");
    // A count total beside the cap on the amount: bounded, its maximum from that cap; one on a fee bounds nothing.
    const ten = { quantity: "count", window: "calendar_day", limit: 10, over: "refuse" };
    const countCard = { on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity: "count", window: "calendar_day", limit: 10 }] };
    expect(say(tool("amount"), [on("sum(amount)")[0], ten], [card("sum(amount)"), countCard])?.[1]).toBe("Refunds: up to 10 a day; so at most €50.00 a day; past that, it's refused");
    expect(say(tool("amount"), [on("sum(fee)")[0], ten], [card("sum(fee)"), countCard])?.[0]).toBe("Refunds: every one asks you first");
    // With caps on the fee and on the amount, the maximum is the amount's cap's alone.
    const fee9 = { quantity: "sum(fee)", window: "call", limit: 900, over: "ask" };
    const both = { on_exceed: "owner", grants: [{ action: "stripe_refund_k3aa", per_action_max: [{ quantity: "sum(amount)", max: 500, unit: "EUR", scale: 2 }, { quantity: "sum(fee)", max: 900, unit: "EUR", scale: 2 }] }] };
    expect(say(tool("amount"), [on("sum(amount)")[0], fee9, ten], [both, countCard])?.[2]).toBe("Refunds: up to 10 a day; so at most €50.00 a day; past that, it's refused");
    // A figure on a number that isn't the call's amount names what it caps, as KIFF's Card does ("fee_cents up to €5.00
    // each"): said as the refund's, a cap on its fee would read as a cap on the money.
    expect(say(tool("amount"), [on("sum(amount)")[0], fee9, ten], [both, countCard])?.slice(0, 2))
      .toEqual(["Refunds: up to €5.00 each time; past that, it asks you", "Refunds: fee up to €9.00 each time; past that, it asks you"]);
    const feeDay = { on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity: "sum(fee)", window: "calendar_day", limit: 5000, unit: "EUR", scale: 2 }] };
    expect(say(tool("amount"), [on("sum(amount)")[0], ten, { quantity: "sum(fee)", window: "calendar_day", limit: 5000, over: "refuse" }], [card("sum(amount)"), countCard, feeDay])?.[2])
      .toBe("Refunds: fee up to €50.00 a day; past that, it's refused");
    // Where KIFF asks on every call, a total on the fee says so beside its name; the figures that ask say it once, unnamed.
    expect(say(tool("amount"), [fee9, { quantity: "sum(fee)", window: "calendar_day", limit: 5000, over: "refuse" }], [{ on_exceed: "owner", grants: [{ action: "stripe_refund_k3aa", per_action_max: [{ quantity: "sum(fee)", max: 900, unit: "EUR", scale: 2 }] }] }, feeDay]))
      .toEqual(["Refunds: every one asks you first", "Refunds: fee up to €50.00 a day; each one asks you first; past that, it's refused"]);
    // A tool that names no amount: which number is the money isn't known, so each sum names its own.
    expect(say(tool(), on("sum(amount)"), [card("sum(amount)"), dayCard("sum(amount)")])?.[1]).toBe("Refunds: amount up to €50.00 a day; each one asks you first; past that, it's refused");
    // A cap of 0 on the fee refuses only calls that carry a fee: its figure, named, never "never" said of every refund.
    expect(say(tool("amount"), [on("sum(amount)")[0], ten, { quantity: "sum(fee)", window: "call", limit: 0, over: "refuse" }], [card("sum(amount)"), countCard, { on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa", per_action_max: [{ quantity: "sum(fee)", max: 0, unit: "EUR", scale: 2 }] }] }])?.[2]).toBe("Refunds: fee up to €0.00 each time; past that, it's refused");
    // In every language, the name goes after the title's own separator, before the figure.
    const ja = noticeLimitLines(notice([{ ...refunds, limits: [on("sum(amount)")[0], fee9, ten] }]), "ja", cardUnitOf([tool("amount")], [both, countCard], [{ ...refunds, limits: [on("sum(amount)")[0], fee9, ten] } as never]), amountArgOf([tool("amount")], [{ ...refunds, limits: [] } as never]));
    expect(ja?.[1]?.line.startsWith("Refunds：fee ")).toBe(true);
    for (const lang of LANGUAGES) {
      const rule = { ...refunds, limits: [on("sum(amount)")[0], fee9, ten] };
      const said = noticeLimitLines(notice([rule]), lang, cardUnitOf([tool("amount")], [both, countCard], [rule as never]), amountArgOf([tool("amount")], [rule as never]));
      expect(said?.[1]?.line, lang).toMatch(/^Refunds\s*[:：៖]\s*fee \S/);
      expect(said?.[0]?.line, lang).not.toMatch(/fee/);
    }
  });

  it("says none where the Card can't say it exactly", () => {
    // No unit on the Card's figure, one not a currency, or a scale missing or other than the currency's: that figure stays unsaid.
    expect(lines([held(null), refused()])).toEqual(["Refunds: every one asks you first", "Refunds: up to €200.00 a day; past that, it's refused"]);
    expect(lines([held("credits"), refused()])).toEqual(["Refunds: every one asks you first", "Refunds: up to €200.00 a day; past that, it's refused"]);
    expect(lines([held("EUR", { scale: 0 }), refused()])).toEqual(["Refunds: every one asks you first", "Refunds: up to €200.00 a day; past that, it's refused"]);
    // A unit with no scale: KIFF reads the figure at scale 0 (€5,000.00 on the Card), so the line never says €50.00.
    expect(lines([held("EUR", { scale: undefined }), refused()])).toEqual(["Refunds: every one asks you first", "Refunds: up to €200.00 a day; past that, it's refused"]);
    expect(lines([held("EUR", { scale: null }), refused()])).toEqual(["Refunds: every one asks you first", "Refunds: up to €200.00 a day; past that, it's refused"]);
    // Two Cards holding one figure in two units, or a Card holding another figure than the one agreed.
    expect(lines([held(), held("GBP"), refused()])).toEqual(["Refunds: every one asks you first", "Refunds: up to €200.00 a day; past that, it's refused"]);
    expect(lines([held(), refused("EUR", 30000)])).toEqual(["Refunds: every one asks you first", "Refunds: up to €50.00 each time; past that, it's refused"]);
    // A Card for another tool, or no Card at all.
    expect(lines([{ ...held(), grants: [{ action: "stripe_payout_k3aa", per_action_max: [{ quantity: "sum(amount)", max: 5000, unit: "EUR" }] }] }])).toEqual(["Refunds: every one asks you first"]);
    expect(lines([])).toEqual(["Refunds: every one asks you first"]);
    // A checkout pay's limits are its purchase rule, never a money line from its Card.
    const pay = { tool: "browse_pay", over: "ask", title: "Purchases", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }] };
    const browser = { ...grant, request: { agent: "refunds-x", tools: [{ tool: "browse_pay", name: "browse_pay_k3aa", title: "Pay" }] } } as unknown as ApprovalGrant;
    const payCard = { on_exceed: "owner", grants: [{ action: "browse_pay_k3aa", per_action_max: [{ quantity: "sum(amount)", max: 5000, unit: "EUR", scale: 2 }] }] };
    expect(noticeLimitLines(notice([pay]), "en", cardUnitOf([browser], [payCard], [pay as never]))).toBeUndefined();
  });

  // Written again only on the notice the owner agreed, in the chat whose Card is being signed: another chat's notice
  // with the same id, or a notice not agreed, keeps the lines withLine wrote.
  it("writes the money lines only on the agreed notice of the chat being signed", () => {
    const shown = (session: string) => ({ at: "2026-12-10T05:00:00Z", session, run: "r1", seq: 1, component: withLine(notice([refunds]), "en") });
    const agreed = { state: "agreed", notice: "rules-1", rules: [], text: "", connection: [] } as never;
    const mine = shown("s1"), theirs = shown("s2");
    cardMoneyLines([mine, theirs], "s1", agreed, [grant], [held(), refused()], "en");
    expect((mine.component as { limit_lines?: unknown }).limit_lines).toEqual([
      { tool: "stripe_refund", line: "Refunds: every one asks you first" },
      { tool: "stripe_refund", line: "Refunds: up to €50.00 each time; past that, it's refused" },
      { tool: "stripe_refund", line: "Refunds: up to €200.00 a day; past that, it's refused" }]);
    expect(theirs.component).toEqual(withLine(notice([refunds]), "en"));
    for (const a of [{ state: "unagreed", notice: "rules-1" }, { state: "none" }, undefined]) {
      const one = shown("s1");
      cardMoneyLines([one], "s1", a as never, [grant], [held(), refused()], "en");
      expect(one.component).toEqual(withLine(notice([refunds]), "en"));
    }
    // Another notice id than the one agreed is left too.
    const other = shown("s1");
    cardMoneyLines([other], "s1", { state: "agreed", notice: "rules-0", rules: [], text: "", connection: [] } as never, [grant], [held(), refused()], "en");
    expect(other.component).toEqual(withLine(notice([refunds]), "en"));
    // Coach's own line about the refund, kept or not, is dropped from the notice it writes the lines on.
    const coach = { at: "2026-12-10T05:00:00Z", session: "s1", run: "r1", seq: 1, component: { ...notice([refunds]), lines: [{ text: "Refunds: up to €5 each on its own", tools: ["stripe_refund"], kept: "card" }, { text: "Your rules", tools: [] }] } };
    cardMoneyLines([coach], "s1", agreed, [grant], [held(), refused()], "en");
    expect((coach.component as { lines?: unknown }).lines).toEqual([{ text: "Your rules", tools: [] }]);
    expect(JSON.stringify(coach.component)).not.toContain("on its own");
  });

  it("never gives a count a currency", () => {
    const counted = { ...refunds, limits: [{ quantity: "count", window: "calendar_day", limit: 3 }] };
    expect(cardUnitOf([grant], [held()], [counted as never])("stripe_refund", counted.limits[0] as never)).toBeUndefined();
  });
});

// A name is Coach's words, the figure is the owner's: no direction override, isolate, invisible character or control in a
// name may reach the line, where one beside "40" can make it read "04", in a right-to-left language or any other.
describe("a limit line's names, written plain", () => {
  const hidden = ["\u202e", "\u2067", "\u200f", "\u2066", "\u061c", "\u200b", "\ufeff", "\u0000", "\u001b", "\u0085", "\n"];
  it("takes every override, isolate, invisible character and control out of the title and the item's label", () => {
    for (const lang of ["en", "ar", "he"] as const) {
      for (const h of hidden) {
        const line = limitLine({ quantity: "count", window: "calendar_day", limit: 40, per: "order_id" }, "ask", { title: `Replies${h}`, perLabel: `order${h}` }, lang);
        expect(line, `${lang} ${h.codePointAt(0)!.toString(16)}`).toBe(limitLine({ quantity: "count", window: "calendar_day", limit: 40, per: "order_id" }, "ask", { title: "Replies", perLabel: "order" }, lang));
      }
    }
    // Through the notice as the apps get it.
    const shown = withLine({ type: "notice", id: "n", text: "Rules", rules: [{ tool: "gmail_send", over: "ask", title: "Replies\u202e", limits: [{ quantity: "count", window: "calendar_day", limit: 40 }] }] }, "ar") as { limit_lines: Array<{ line: string }> };
    expect(shown.limit_lines[0]!.line).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
  });
  it("writes no line for a name that is nothing but hidden characters", () => {
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 40 }, "ask", { title: "\u202e\u2067\u200b" }, "en")).toBeUndefined();
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 1, per: "order_id" }, "ask", { title: "Invoices", perLabel: "\u2066\u0000" }, "en")).toBeUndefined();
  });
});

// Cases 36: limit lines as an owner reads them on the rules notice Coach shows before a Card is signed.
describe("a limit line, as the owner reads it before signing", () => {
  it("says the item a zero figure counts for, so a per-order limit of 0 never reads as one for every call", () => {
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 0, per: "order_id" }, "ask", { title: "Refunds", perLabel: "order" }, "en"))
      .toBe("Refunds: every one asks you first for each order");
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 0, per: "order_id" }, "refuse", { title: "Remboursements", perLabel: "commande" }, "fr"))
      .toBe("Remboursements : jamais (par commande)");
  });
  it("capitalises the title in the owner's own language: a Turkish title starting with i reads İ", () => {
    expect(limitLine({ quantity: "count", window: "calendar_day", limit: 3 }, "ask", { title: "iade talepleri" }, "tr"))
      .toBe("İade talepleri: günde en fazla 3; bunun üstünde size sorar");
  });
  it("writes no line for a window a line doesn't name, rather than a figure with no window", () => {
    expect(limitLine({ quantity: "count", window: "rolling_30d", limit: 10 }, "ask", { title: "Refunds" }, "en")).toBeUndefined();
    expect(limitLine({ quantity: "count", window: "", limit: 10 }, "ask", { title: "Refunds" }, "en")).toBeUndefined();
  });
  it("names each per-item figure by its own item, when one rule counts for two", () => {
    const notice = { type: "notice", id: "rules-1", text: "Your rules", rules: [{ tool: "invoice_draft", over: "refuse", title: "Draft invoices", limits: [
      { quantity: "count", window: "calendar_day", limit: 1, per: "order_id", per_label: "order" },
      { quantity: "count", window: "rolling_7d", limit: 3, per: "customer_id", per_label: "customer" },
    ] }] };
    expect(noticeLimitLines(notice, "en")?.map((l) => l.line)).toEqual([
      "Draft invoices: up to 1 a day for each order; past that, it's refused",
      "Draft invoices: up to 3 in 7 days for each customer; past that, it's refused",
    ]);
  });
});

// A money tool's words on a rules notice are tafs cloud's limit lines alone (noticeLimitLines): every line of the notice's
// own naming a money tool is dropped, whatever it says and whatever its `kept` says, so nothing Coach writes about one
// reaches the owner. Its other lines, and those naming no tool, stay as written.
describe("a rules notice's own lines about a money tool are dropped (withoutMoneyLines)", () => {
  const refunds = { tool: "stripe_refund", over: "ask", title: "Refunds", limits: [{ quantity: "sum(amount)", window: "call", limit: 500, over: "ask" }] };
  const pay = { tool: "browse_pay", over: "ask", title: "Purchases", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }] };
  const replies = { tool: "gmail_send", over: "ask", title: "Replies", limits: [{ quantity: "count", window: "calendar_day", limit: 40 }] };
  const ALONE = { text: "Refunds: up to €5 each on its own", tools: ["stripe_refund"] };
  const notice = (lines: unknown[], rules: unknown[] = [refunds, replies, pay]) => ({ type: "notice", id: "rules-1", text: "Your rules", rules, lines });

  it("drops each line naming a money tool, kept or not, in any case; keeps the rest as written", () => {
    const other = { text: "Replies: up to 40 a day", tools: ["gmail_send"] };
    const none = { text: "Your rules for refunds", tools: [] };
    const payLine = { text: "Purchases: up to €50 each", tools: ["browse_pay"] };
    const lines = [ALONE, { ...ALONE, tools: ["gmail_send", " Stripe_Refund "] }, { ...ALONE, kept: "connection" }, { ...ALONE, kept: "card" },
      { ...ALONE, kept: "kiff" }, { ...ALONE, kept: "instructions" }, other, none, payLine, { text: "no tools field" }];
    expect(withoutMoneyLines(notice(lines)).lines).toEqual([other, none, payLine, { text: "no tools field" }]);
  });

  it("leaves a notice with no money tool, no lines, or no rules read whole as it came", () => {
    const n = notice([ALONE], [replies]);
    expect(withoutMoneyLines(n)).toBe(n);
    const bare = { type: "notice", id: "rules-1", text: "Your rules", rules: [refunds] };
    expect(withoutMoneyLines(bare)).toBe(bare);
    const unread = { type: "notice", id: "rules-1", text: "Your rules", rules: [{ ...refunds, over: "maybe" }], lines: [ALONE] };
    expect(withoutMoneyLines(unread)).toBe(unread);
  });

  it("an app reads the notice with the money lines gone and tafs cloud's line in their place", () => {
    const shown = withLine(notice([ALONE, { text: "Replies: up to 40 a day", tools: ["gmail_send"] }]), "en") as { lines: unknown[]; limit_lines: Array<{ line: string }> };
    expect(JSON.stringify(shown)).not.toContain("on its own");
    expect(shown.lines).toEqual([{ text: "Replies: up to 40 a day", tools: ["gmail_send"] }]);
    expect(shown.limit_lines.map((l) => l.line)).toContain("Refunds: every one asks you first");
  });
});

// The 15 languages that got their limit lines in one batch: each one's ask and refuse lines pinned word for word, as the
// older languages' are, so an ask worded as a refusal (or the reverse) is red, not just two lines that differ. These are
// the money lines a person reads before agreeing (d-2026-12-03-consent-every-lang).
describe("the limit lines in the languages added together, word for word", () => {
  const plain = (s?: string) => s?.replace(/[\u00a0\u202f\u200e\u200f]/g, " ").replace(/ +/g, " ");
  const day = { quantity: "sum(amount)", window: "calendar_day", limit: 15000 } as const;
  const perDay = { quantity: "count", window: "calendar_day", limit: 1000, per: "order_id" } as const;
  const notice = (rules: unknown[]) => ({ type: "notice", id: "rules-1", text: "Your rules", rules });
  const grant = { id: "grt_k3aaaaaa", status: "pending", digest: "d", request: { agent: "refunds-x", tools: [{ tool: "stripe_refund", name: "stripe_refund_k3aa", title: "Refund", amount_argument: "amount" }] } } as unknown as ApprovalGrant;
  const base = { tool: "stripe_refund", over: "ask", title: "Refunds", currency: "USD" };
  const refusedOnly = { ...base, limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 20000, over: "refuse" }] };
  const asksAll = { ...base, limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }] };
  // A held Card beside the refused one, with no cap on each call: KIFF doesn't bound the refund twice, so each one asks.
  const withHeld = { ...base, limits: [{ quantity: "count", window: "calendar_day", limit: 0, over: "ask" }, refusedOnly.limits[0]] };
  const refusedCard = { on_exceed: "refuse", grants: [{ action: "stripe_refund_k3aa" }], aggregates: [{ quantity: "sum(amount)", window: "calendar_day", limit: 20000, unit: "EUR", scale: 2 }] };
  const heldCard = { on_exceed: "owner", grants: [{ action: "stripe_refund_k3aa" }] };
  const said = (rule: unknown, cards: unknown[], lang: never) => (noticeLimitLines(notice([rule]), lang, cardUnitOf([grant], cards as never, [rule as never]))?.map((l) => plain(l.line)) ?? []);
  // [language, a day's sum that asks past it, a per-item count refused past it, every one asks first, every one refused,
  //  and a refused day's total beside a held Card: each one asks first under it, refused past it]
  const LINES: Array<[string, string, string, string, string, string]> = [
    ["el", "Refunds: έως 150,00 € την ημέρα· πέρα από αυτό, σε ρωτά", "Refunds: έως 1.000 την ημέρα (χωριστά για καθένα: order)· πέρα από αυτό, απορρίπτεται", "Refunds: κάθε φορά σε ρωτά πρώτα", "Refunds: απορρίπτεται κάθε φορά", "Refunds: έως 200,00 € την ημέρα· κάθε φορά σε ρωτά πρώτα· πέρα από αυτό, απορρίπτεται"],
    ["sr-Latn", "Refunds: do 150,00 € dnevno; preko toga pita vas", "Refunds: do 1.000 dnevno (posebno za svaku stavku: order); preko toga se odbija", "Refunds: svaki put prvo pita vas", "Refunds: svaki put se odbija", "Refunds: do 200,00 € dnevno; svaki put prvo pita vas; preko toga se odbija"],
    ["sq", "Refunds: deri në 150,00 € në ditë; mbi këtë, ju pyet", "Refunds: deri në 1000 në ditë (veçmas për secilin: order); mbi këtë, refuzohet", "Refunds: çdo herë ju pyet më parë", "Refunds: refuzohet çdo herë", "Refunds: deri në 200,00 € në ditë; çdo herë ju pyet më parë; mbi këtë, refuzohet"],
    ["ka", "Refunds: დღეში 150,00 €-მდე; ამის ზემოთ გეკითხებათ", "Refunds: დღეში 1000-მდე (ცალ-ცალკე თითოეულზე: order); ამის ზემოთ უარყოფილია", "Refunds: ყოველ ჯერზე ჯერ გეკითხებათ", "Refunds: ყოველ ჯერზე უარყოფილია", "Refunds: დღეში 200,00 €-მდე; ყოველ ჯერზე ჯერ გეკითხებათ; ამის ზემოთ უარყოფილია"],
    ["hy", "Refunds: օրական մինչև 150,00 €․ դրանից ավելիի համար հարցնում է ձեզ", "Refunds: օրական մինչև 1000 (առանձին յուրաքանչյուրի համար՝ order)․ դրանից ավելին մերժվում է", "Refunds: ամեն անգամ նախ հարցնում է ձեզ", "Refunds: ամեն անգամ մերժվում է", "Refunds: օրական մինչև 200,00 €․ ամեն անգամ նախ հարցնում է ձեզ․ դրանից ավելին մերժվում է"],
    ["az", "Refunds: gündə 150,00 €-dək; bundan yuxarısı üçün sizdən soruşur", "Refunds: gündə 1.000-dək (hər biri üçün ayrıca: order); bundan yuxarısı rədd edilir", "Refunds: hər dəfə əvvəlcə sizdən soruşur", "Refunds: hər dəfə rədd edilir", "Refunds: gündə 200,00 €-dək; hər dəfə əvvəlcə sizdən soruşur; bundan yuxarısı rədd edilir"],
    ["bn", "Refunds: প্রতিদিন ১৫০.০০€ পর্যন্ত; এর বেশি হলে আপনাকে জিজ্ঞেস করে", "Refunds: প্রতিদিন ১,০০০ পর্যন্ত (প্রতিটির জন্য আলাদাভাবে: order); এর বেশি হলে প্রত্যাখ্যাত হয়", "Refunds: প্রতিবার আগে আপনাকে জিজ্ঞেস করে", "Refunds: প্রতিবার প্রত্যাখ্যাত হয়", "Refunds: প্রতিদিন ২০০.০০€ পর্যন্ত; প্রতিবার আগে আপনাকে জিজ্ঞেস করে; এর বেশি হলে প্রত্যাখ্যাত হয়"],
    ["ca", "Refunds: fins a 150,00 € al dia; per sobre, et pregunta", "Refunds: fins a 1.000 al dia per order; per sobre, es rebutja", "Refunds: sempre et pregunta primer", "Refunds: es rebutja sempre", "Refunds: fins a 200,00 € al dia; sempre et pregunta primer; per sobre, es rebutja"],
    ["mk", "Refunds: до 150,00 € на ден; над тоа те прашува", "Refunds: до 1.000 на ден (посебно за секое: order); над тоа се одбива", "Refunds: секој пат прво те прашува", "Refunds: секој пат се одбива", "Refunds: до 200,00 € на ден; секој пат прво те прашува; над тоа се одбива"],
    ["mn", "Refunds: өдөрт € 150.00 хүртэл; түүнээс дээш танаас асууна", "Refunds: өдөрт 1,000 хүртэл (тус бүрд тусад нь: order); түүнээс дээш татгалзана", "Refunds: удаа бүр эхлээд танаас асууна", "Refunds: удаа бүр татгалзана", "Refunds: өдөрт € 200.00 хүртэл; удаа бүр эхлээд танаас асууна; түүнээс дээш татгалзана"],
    ["ne", "Refunds: प्रति दिन € १५०.०० सम्म; त्यसभन्दा माथि तपाईंलाई सोध्छ", "Refunds: प्रति दिन १,००० सम्म (प्रत्येकका लागि छुट्टै: order); त्यसभन्दा माथि अस्वीकृत हुन्छ", "Refunds: हरेक पटक पहिले तपाईंलाई सोध्छ", "Refunds: हरेक पटक अस्वीकृत हुन्छ", "Refunds: प्रति दिन € २००.०० सम्म; हरेक पटक पहिले तपाईंलाई सोध्छ; त्यसभन्दा माथि अस्वीकृत हुन्छ"],
    ["km", "Refunds៖ រហូតដល់ 150.00€ ក្នុងមួយថ្ងៃ; លើសពីនេះសួរអ្នក", "Refunds៖ រហូតដល់ 1,000 ក្នុងមួយថ្ងៃ (ដាច់ដោយឡែកសម្រាប់នីមួយៗ៖ order); លើសពីនេះត្រូវបានបដិសេធ", "Refunds៖ សួរអ្នកជាមុនរាល់ដង", "Refunds៖ ត្រូវបានបដិសេធរាល់ដង", "Refunds៖ រហូតដល់ 200.00€ ក្នុងមួយថ្ងៃ; សួរអ្នកជាមុនរាល់ដង; លើសពីនេះត្រូវបានបដិសេធ"],
    ["lo", "Refunds: ສູງສຸດ €150,00 ຕໍ່ມື້; ເກີນນັ້ນຖາມທ່ານ", "Refunds: ສູງສຸດ 1.000 ຕໍ່ມື້ (ແຍກແຕ່ລະອັນ: order); ເກີນນັ້ນຖືກປະຕິເສດ", "Refunds: ຖາມທ່ານກ່ອນທຸກເທື່ອ", "Refunds: ຖືກປະຕິເສດທຸກເທື່ອ", "Refunds: ສູງສຸດ €200,00 ຕໍ່ມື້; ຖາມທ່ານກ່ອນທຸກເທື່ອ; ເກີນນັ້ນຖືກປະຕິເສດ"],
    ["tk", "Refunds: günde 150,00 EUR çenli; ondan artygy üçin sizden soraýar", "Refunds: günde 1 000 çenli (her biri üçin aýratyn: order); ondan artygy ret edilýär", "Refunds: her gezek ilki sizden soraýar", "Refunds: her gezek ret edilýär", "Refunds: günde 200,00 EUR çenli; her gezek ilki sizden soraýar; ondan artygy ret edilýär"],
    ["hi", "Refunds: प्रतिदिन €150.00 तक; उससे ज़्यादा पर आपसे पूछता है", "Refunds: प्रतिदिन 1,000 तक (हर एक के लिए अलग: order); उससे ज़्यादा अस्वीकार होता है", "Refunds: हर बार पहले आपसे पूछता है", "Refunds: हर बार अस्वीकार होता है", "Refunds: प्रतिदिन €200.00 तक; हर बार पहले आपसे पूछता है; उससे ज़्यादा अस्वीकार होता है"],
  ];
  it.each(LINES)("%s: asks where it asks, refuses where it refuses", (lang, dayAsk, perRefuse, moneyAsks, moneyRefused, heldThenRefused) => {
    expect(plain(limitLine(day, "ask", { title: "Refunds", currency: "EUR" }, lang as never))).toBe(dayAsk);
    expect(plain(limitLine(perDay, "refuse", { title: "Refunds", perLabel: "order" }, lang as never))).toBe(perRefuse);
    expect(said(asksAll, [heldCard], lang as never)).toEqual([moneyAsks]);
    expect(said(refusedOnly, [refusedCard], lang as never)).toEqual([moneyRefused]);
    expect(said(withHeld, [refusedCard], lang as never)).toEqual([moneyAsks, heldThenRefused]);
  });
  it("covers each of the 15, once", () => {
    expect(new Set(LINES.map(([l]) => l)).size).toBe(15);
  });
});
