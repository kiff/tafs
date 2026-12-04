/**
 * A pay's outcome, after the run (design/agentic-checkout.md §4.7, B1). A checkout pay can go through at the gateway
 * before the shop's order or the card's money settles, so the run that paid ends not knowing whether it bought. The
 * 5-minute sweep reads KIFF's word on each such pay, with ids only, at about +4 and +16 minutes after its run ended:
 * kiff/agents reads KIFF's route with the taf's own key (AgentsAPI.payOf), and KIFF answers from its purchase case.
 *
 * Each sweep reads a pay from +4 minutes until KIFF's word is settled, for a day at most, so a missed sweep or a failed
 * read loses nothing. A pay has three lines at most, each one conditional write (CoachStore.once), whose winner alone
 * acts:
 * - interim: KIFF's question to the owner or, from +16 with no settled word, "look in the Record", with no push;
 * - bought: done with the money only authorized, or with no money word yet, with a push. The reads go on, since an
 *   over-capture (differs) can only come when the shop captures, after the authorization;
 * - final: captured, differs or not bought, which also stops the reads. Captured after a bought line is "settled",
 *   with no second push for good news.
 * Each gives the chat the pay was made in one turn offered no tool at all (kiff/agents' no_tools), and the chat shows
 * the fixed line alone in that turn's place. A turn that doesn't start frees its claim, pushes nothing, and the next
 * sweep tries again. Nothing here retries, re-sends or re-opens a pay.
 */
import type { PayView, Run } from "./agents.js";
import { idSource } from "./runsource.js";
import { isCheckoutPay } from "./rules.js";
import type { Lang } from "./words/index.js";

/** The first read, after the run ended (its record's last change: a later write to it only moves the reads later). */
export const PAY_FIRST_MS = 4 * 60_000;
/** From here, a pay with no settled word is said once as "look in the Record", and the reads go on. */
export const PAY_LOOK_MS = 16 * 60_000;
/** The last read: past a day, a pay still unsettled is left to the Record and KIFF's own question. */
export const PAY_LAST_MS = 24 * 3600_000;
/** How long a pay's claims are kept: past the last read, with room. */
export const PAY_SEEN_KEPT_MS = 2 * 24 * 3600_000;

/** Which of §4.7's lines a pay's outcome is. */
export type PayLine = "captured" | "authorized" | "differs" | "bought" | "not_bought" | "not_bought_changed" | "asked" | "look" | "settled";

/** The lines every language has, in order. */
export const PAY_LINE_KINDS: readonly PayLine[] = ["captured", "authorized", "differs", "bought", "not_bought", "not_bought_changed", "asked", "look", "settled"];

/** Which of a pay's three claims a line takes: each is said once at most. */
export type PaySlot = "interim" | "bought" | "final";

/** What to do with a pay at a read: nothing yet, or say its line in its slot, with a push or not. */
export type PayStep = { act: false } | { act: true; line: PayLine; push: boolean; slot: PaySlot };

const PAY_STATUSES = new Set(["sending", "done", "refused_by_tool", "unknown"]);
const PAY_MONEY = new Set(["captured", "authorized", "differs"]);

/**
 * Every step a pay that bought nothing may name as where it ended (KIFF's contract.PayEndedStep, planque's payjob.Ended,
 * kiff/agents' kiff.PayEnded): the pay task's own two, before the browser worker runs, and the worker's steps before
 * anything is clicked. A step's name only, never a page's words. contracts/pay-ended.json is KIFF's list, copied byte
 * for byte, and payoutcome.test.ts holds this one equal to it.
 */
export const PAY_ENDED: ReadonlySet<string> = new Set([
  "card_unread", "card_not_this_case",
  "busy", "case_not_fillable", "no_pay_guard", "not_approved", "egress", "off_site", "chrome_missing", "profile_dir",
  "profile_sweep", "proxy", "core_dumps", "chrome_start", "attach", "open", "redirected", "checkout_differs", "address",
  "pay_control", "payment_frame", "fill", "read_again", "checkout_changed", "address_after_fill", "pay_control_changed", "arm",
]);

/** The steps that say the checkout wasn't the one approved by the time of the pay: the not_bought_changed line. */
export const PAY_ENDED_CHANGED: ReadonlySet<string> = new Set(["checkout_differs", "checkout_changed"]);

/**
 * KIFF's word as kiff/agents answered it, or no word when a status or money word isn't one of KIFF's. Why a pay bought
 * nothing (ended) is kept only on a refused pay and only as a step on PAY_ENDED: anything else is dropped, and the rest of
 * the word stands.
 */
export function payViewOf(view: PayView | undefined): PayView | undefined {
  if (!view || typeof view !== "object" || !PAY_STATUSES.has(view.status)) return undefined;
  if (view.money !== undefined && view.money !== null && !PAY_MONEY.has(view.money)) return undefined;
  const { ended, ...rest } = view;
  const step = view.status === "refused_by_tool" && typeof ended === "string" && PAY_ENDED.has(ended) ? ended : undefined;
  return { ...rest, asked: view.asked === true, money: view.money ?? undefined, ...(step ? { ended: step } : {}) };
}

/** Whether this sweep reads a pay whose run ended ageMs ago: every sweep from +4 minutes, for a day. */
export function readsNow(ageMs: number): boolean {
  return ageMs >= PAY_FIRST_MS && ageMs < PAY_LAST_MS;
}

/**
 * The step for KIFF's word on a pay, read ageMs after its run ended, when a bought line was said already (boughtSaid)
 * or not:
 * - captured, differs and not bought are final, said with a push; captured after a bought line is "settled", with none;
 *   not bought is not_bought_changed when the step it ended at says the checkout changed before the pay, else not_bought;
 * - authorized, or done with no money word, is the bought line, said with a push, and the reads go on;
 * - KIFF's question to the owner is said without one (KIFF's own reached the phones);
 * - with no settled word (sending, unknown with no question, or no word at all: a failed read, or KIFF has none),
 *   "look in the Record" is said from +16, also without one, and the reads go on until the word is settled.
 * Once a bought line is said, nothing interim is: the owner was told "Bought", and only the final word follows.
 */
export function payStep(raw: PayView | undefined, ageMs: number, boughtSaid = false): PayStep {
  const view = payViewOf(raw);
  if (view?.status === "done") {
    if (view.money === "captured") return boughtSaid ? { act: true, line: "settled", push: false, slot: "final" } : { act: true, line: "captured", push: true, slot: "final" };
    if (view.money === "differs") return { act: true, line: "differs", push: true, slot: "final" };
    return boughtSaid ? { act: false } : { act: true, line: view.money === "authorized" ? "authorized" : "bought", push: true, slot: "bought" };
  }
  if (view?.status === "refused_by_tool") {
    const changed = view.ended !== undefined && PAY_ENDED_CHANGED.has(view.ended);
    return { act: true, line: changed ? "not_bought_changed" : "not_bought", push: true, slot: "final" };
  }
  if (boughtSaid) return { act: false };
  if (view?.status === "unknown" && view.asked) return { act: true, line: "asked", push: false, slot: "interim" };
  return ageMs >= PAY_LOOK_MS ? { act: true, line: "look", push: false, slot: "interim" } : { act: false };
}

/**
 * A pay's keys in the store: each slot's claim, "bought" once its line is said, and "settled", which stops the reads; and
 * a taf's open pays, the runs whose pays the sweep still reads by id, whatever the taf's tools or how busy it is now.
 */
export const payKeys = {
  line: (tenant: string, proposal: string, slot: PaySlot) => `${tenant}#pay#${proposal}#${slot}`,
  bought: (tenant: string, proposal: string) => `${tenant}#pay#${proposal}#bought_said`,
  settled: (tenant: string, proposal: string) => `${tenant}#pay#${proposal}#settled`,
  open: (tenant: string, taf: string) => `${tenant}#payopen#${taf}`,
};

/** The run's checkout pays that went through at the gateway, each with KIFF's key for it and the checkout it paid. */
export function paysOf(run: Run): Array<{ proposal: string; input: unknown }> {
  return (run.done ?? []).filter((d) => d.invocation && isCheckoutPay({ tool: d.tool })).map((d) => ({ proposal: d.invocation!, input: d.input }));
}

/** The shop a pay paid, as its checkout's address names it (its host, without "www."); undefined when it names none. */
export function shopOf(input: unknown): string | undefined {
  const url = (input as { url?: unknown } | null)?.url;
  if (typeof url !== "string") return undefined;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return host || undefined;
  } catch {
    return undefined;
  }
}

/** §4.7's lines, in English: each language's are in PAY_LINES, and a language without its own reads English's. */
const EN: Record<PayLine, (shop: string) => string> = {
  captured: (shop) => `Bought: ${shop} took the order, and the payment went through. Its amount is in the Record.`,
  authorized: (shop) => `Bought: ${shop} took the order, and the payment is authorized on the card. Its amount is in the Record.`,
  differs: (shop) => `Check this payment: ${shop} took a payment that doesn't match what was authorized on the card. Its amount is in the Record. If it's wrong, your card's bank can help.`,
  bought: (shop) => `Bought: ${shop} took the order. Look in the Record for its payment.`,
  // Whatever the step, nothing was paid: never "didn't take the order", since the shop may never have been asked.
  not_bought: (shop) => `Not bought: nothing was paid to ${shop}.`,
  not_bought_changed: (shop) => `Not bought: the checkout at ${shop} changed before the pay, so nothing was paid.`,
  asked: (shop) => `I can't tell yet whether ${shop} took the order. Your phone asks you to confirm.`,
  look: (shop) => `I can't tell yet whether ${shop} took the order. Look in the Record for its outcome.`,
  settled: (shop) => `The payment went through: ${shop} received it. Its amount is in the Record.`,
};

/**
 * One language's lines, from a template per line where {s} is the shop. A line the language doesn't have yet reads
 * English's, as a language without its own does; the test holds every full language to its own.
 */
function lines(t: Partial<Record<PayLine, string>>): Record<PayLine, (shop: string) => string> {
  const out = { ...EN };
  for (const k of Object.keys(t) as PayLine[]) out[k] = (shop) => t[k]!.replace("{s}", () => shop);
  return out;
}

/** The lines by language, with the words for a shop the checkout doesn't name. */
export const PAY_LINES: Partial<Record<Lang, { lines: Record<PayLine, (shop: string) => string>; theShop: string }>> = {
  en: { lines: EN, theShop: "the shop" },
  de: {
    theShop: "der Shop",
    lines: lines({
      captured: "Gekauft: {s} hat die Bestellung angenommen, und die Zahlung ist durchgegangen. Den Betrag findest du im Protokoll.",
      authorized: "Gekauft: {s} hat die Bestellung angenommen, und die Zahlung ist auf der Karte autorisiert. Den Betrag findest du im Protokoll.",
      differs: "Prüfe diese Zahlung: {s} hat eine Zahlung eingezogen, die nicht zu dem passt, was auf der Karte autorisiert wurde. Den Betrag findest du im Protokoll. Wenn sie falsch ist, kann dir die Bank deiner Karte helfen.",
      bought: "Gekauft: {s} hat die Bestellung angenommen. Die Zahlung findest du im Protokoll.",
      not_bought: "Nicht gekauft: {s} hat keine Zahlung erhalten.",
      not_bought_changed: "Nicht gekauft: Der Checkout hat sich vor der Zahlung geändert, deshalb hat {s} keine Zahlung erhalten.",
      asked: "Ich kann noch nicht sagen, ob {s} die Bestellung angenommen hat. Dein Telefon bittet dich, sie zu bestätigen.",
      look: "Ich kann noch nicht sagen, ob {s} die Bestellung angenommen hat. Das Ergebnis findest du im Protokoll.",
      settled: "Zahlung durchgegangen: {s} hat sie erhalten. Den Betrag findest du im Protokoll.",
    }),
  },
  fr: {
    theShop: "la boutique",
    lines: lines({
      captured: "Acheté : {s} a accepté la commande, et le paiement est passé. Son montant figure dans le registre.",
      authorized: "Acheté : {s} a accepté la commande, et le paiement est autorisé sur la carte. Son montant figure dans le registre.",
      differs: "Vérifiez ce paiement : {s} a prélevé un paiement qui ne correspond pas à ce qui a été autorisé sur la carte. Son montant figure dans le registre. S'il est erroné, la banque de votre carte peut vous aider.",
      bought: "Acheté : {s} a accepté la commande. Consultez le registre pour son paiement.",
      not_bought: "Non acheté : {s} n'a reçu aucun paiement.",
      not_bought_changed: "Non acheté : la page de paiement a changé avant le paiement, donc {s} n'a reçu aucun paiement.",
      asked: "Je ne peux pas encore dire si {s} a accepté la commande. Votre téléphone vous demande de confirmer.",
      look: "Je ne peux pas encore dire si {s} a accepté la commande. Consultez le registre pour son résultat.",
      settled: "Paiement passé : {s} l'a reçu. Son montant figure dans le registre.",
    }),
  },
  es: {
    theShop: "la tienda",
    lines: lines({
      captured: "Comprado: {s} aceptó el pedido y el pago se completó. Su importe está en el registro.",
      authorized: "Comprado: {s} aceptó el pedido y el pago está autorizado en la tarjeta. Su importe está en el registro.",
      differs: "Revisa este pago: {s} cobró un pago que no coincide con lo autorizado en la tarjeta. Su importe está en el registro. Si es incorrecto, el banco de tu tarjeta puede ayudarte.",
      bought: "Comprado: {s} aceptó el pedido. Mira el pago en el registro.",
      not_bought: "No comprado: {s} no recibió ningún pago.",
      not_bought_changed: "No comprado: la página de pago cambió antes de pagar, así que {s} no recibió ningún pago.",
      asked: "Aún no puedo saber si {s} aceptó el pedido. Tu teléfono te pide que lo confirmes.",
      look: "Aún no puedo saber si {s} aceptó el pedido. Mira el resultado en el registro.",
      settled: "Pago completado: {s} lo recibió. Su importe está en el registro.",
    }),
  },
  it: {
    theShop: "il negozio",
    lines: lines({
      captured: "Acquistato: {s} ha accettato l'ordine e il pagamento è andato a buon fine. L'importo è nel registro.",
      authorized: "Acquistato: {s} ha accettato l'ordine e il pagamento è autorizzato sulla carta. L'importo è nel registro.",
      differs: "Controlla questo pagamento: {s} ha addebitato un pagamento che non corrisponde a quanto autorizzato sulla carta. L'importo è nel registro. Se è sbagliato, la banca della tua carta può aiutarti.",
      bought: "Acquistato: {s} ha accettato l'ordine. Cerca il pagamento nel registro.",
      not_bought: "Non acquistato: {s} non ha ricevuto alcun pagamento.",
      not_bought_changed: "Non acquistato: la pagina di pagamento è cambiata prima di pagare, quindi {s} non ha ricevuto alcun pagamento.",
      asked: "Non so ancora se {s} ha accettato l'ordine. Il tuo telefono ti chiede di confermare.",
      look: "Non so ancora se {s} ha accettato l'ordine. Cerca l'esito nel registro.",
      settled: "Pagamento andato a buon fine: {s} lo ha ricevuto. L'importo è nel registro.",
    }),
  },
  pt: {
    theShop: "a loja",
    lines: lines({
      captured: "Comprado: {s} aceitou a encomenda e o pagamento foi concluído. O valor está no registo.",
      authorized: "Comprado: {s} aceitou a encomenda e o pagamento está autorizado no cartão. O valor está no registo.",
      differs: "Verifique este pagamento: {s} cobrou um pagamento que não corresponde ao que foi autorizado no cartão. O valor está no registo. Se estiver errado, o banco do seu cartão pode ajudar.",
      bought: "Comprado: {s} aceitou a encomenda. Veja o pagamento no registo.",
      not_bought: "Não comprado: {s} não recebeu nenhum pagamento.",
      not_bought_changed: "Não comprado: a página de pagamento mudou antes de pagar, por isso {s} não recebeu nenhum pagamento.",
      asked: "Ainda não sei se {s} aceitou a encomenda. O seu telemóvel pede-lhe que confirme.",
      look: "Ainda não sei se {s} aceitou a encomenda. Veja o resultado no registo.",
      settled: "Pagamento concluído: {s} recebeu-o. O valor está no registo.",
    }),
  },
  "pt-BR": {
    theShop: "a loja",
    lines: lines({
      captured: "Comprado: {s} aceitou o pedido e o pagamento foi concluído. O valor está no registro.",
      authorized: "Comprado: {s} aceitou o pedido e o pagamento está autorizado no cartão. O valor está no registro.",
      differs: "Confira este pagamento: {s} cobrou um pagamento que não corresponde ao que foi autorizado no cartão. O valor está no registro. Se estiver errado, o banco do seu cartão pode ajudar.",
      bought: "Comprado: {s} aceitou o pedido. Veja o pagamento no registro.",
      not_bought: "Não comprado: {s} não recebeu nenhum pagamento.",
      not_bought_changed: "Não comprado: a página de pagamento mudou antes de pagar, então {s} não recebeu nenhum pagamento.",
      asked: "Ainda não sei se {s} aceitou o pedido. Seu celular pede que você confirme.",
      look: "Ainda não sei se {s} aceitou o pedido. Veja o resultado no registro.",
      settled: "Pagamento concluído: {s} o recebeu. O valor está no registro.",
    }),
  },
  nl: {
    theShop: "de winkel",
    lines: lines({
      captured: "Gekocht: {s} heeft de bestelling aangenomen en de betaling is gelukt. Het bedrag staat in het logboek.",
      authorized: "Gekocht: {s} heeft de bestelling aangenomen en de betaling is op de kaart geautoriseerd. Het bedrag staat in het logboek.",
      differs: "Controleer deze betaling: {s} heeft een betaling afgeschreven die niet overeenkomt met wat op de kaart is geautoriseerd. Het bedrag staat in het logboek. Klopt het niet, dan kan de bank van je kaart helpen.",
      bought: "Gekocht: {s} heeft de bestelling aangenomen. Kijk in het logboek voor de betaling.",
      not_bought: "Niet gekocht: {s} heeft geen betaling ontvangen.",
      not_bought_changed: "Niet gekocht: de afrekenpagina veranderde vóór de betaling, dus {s} heeft geen betaling ontvangen.",
      asked: "Ik weet nog niet of {s} de bestelling heeft aangenomen. Je telefoon vraagt je om te bevestigen.",
      look: "Ik weet nog niet of {s} de bestelling heeft aangenomen. Kijk in het logboek voor de uitkomst.",
      settled: "Betaling gelukt: {s} heeft die ontvangen. Het bedrag staat in het logboek.",
    }),
  },
  // The shop comes after "przez", so a past tense never takes its gender.
  pl: {
    theShop: "sklep",
    lines: lines({
      captured: "Kupione: zamówienie przyjęte przez {s}, płatność przeszła. Kwota jest w rejestrze.",
      authorized: "Kupione: zamówienie przyjęte przez {s}, płatność jest autoryzowana na karcie. Kwota jest w rejestrze.",
      differs: "Sprawdź tę płatność: płatność pobrana przez {s} nie zgadza się z tym, co autoryzowano na karcie. Kwota jest w rejestrze. Jeśli jest błędna, pomoże Ci bank Twojej karty.",
      bought: "Kupione: zamówienie przyjęte przez {s}. Płatność znajdziesz w rejestrze.",
      not_bought: "Nie kupiono: żadna płatność nie została pobrana przez {s}.",
      not_bought_changed: "Nie kupiono: strona płatności zmieniła się przed płatnością, więc żadna płatność nie została pobrana przez {s}.",
      asked: "Nie wiem jeszcze, czy zamówienie zostało przyjęte przez {s}. Twój telefon prosi Cię o potwierdzenie.",
      look: "Nie wiem jeszcze, czy zamówienie zostało przyjęte przez {s}. Wynik znajdziesz w rejestrze.",
      settled: "Płatność przeszła: pobrana przez {s}. Kwota jest w rejestrze.",
    }),
  },
  ko: {
    theShop: "상점",
    lines: lines({
      captured: "구매 완료: {s}에서 주문을 받았고 결제가 완료되었습니다. 금액은 기록에서 확인할 수 있습니다.",
      authorized: "구매 완료: {s}에서 주문을 받았고 카드에서 결제가 승인되었습니다. 금액은 기록에서 확인할 수 있습니다.",
      differs: "이 결제를 확인해 주세요: {s}에서 받은 결제가 카드에서 승인된 내용과 일치하지 않습니다. 금액은 기록에서 확인할 수 있습니다. 잘못된 경우 카드 발급 은행의 도움을 받을 수 있습니다.",
      bought: "구매 완료: {s}에서 주문을 받았습니다. 결제는 기록에서 확인해 주세요.",
      not_bought: "구매되지 않음: {s}에 결제된 금액이 없습니다.",
      not_bought_changed: "구매되지 않음: 결제 전에 결제 페이지가 바뀌어 {s}에 결제된 금액이 없습니다.",
      asked: "{s}에서 주문을 받았는지 아직 알 수 없습니다. 휴대폰에서 확인을 요청하고 있습니다.",
      look: "{s}에서 주문을 받았는지 아직 알 수 없습니다. 결과는 기록에서 확인해 주세요.",
      settled: "결제 완료: {s}에서 결제를 받았습니다. 금액은 기록에서 확인할 수 있습니다.",
    }),
  },
  ja: {
    theShop: "ショップ",
    lines: lines({
      captured: "購入済み：{s}が注文を受け付け、支払いが完了しました。金額は記録で確認できます。",
      authorized: "購入済み：{s}が注文を受け付け、カードで支払いが承認されました。金額は記録で確認できます。",
      differs: "この支払いを確認してください：{s}が、カードで承認された内容と一致しない支払いを受け取りました。金額は記録で確認できます。誤りがある場合は、カードの発行銀行に相談できます。",
      bought: "購入済み：{s}が注文を受け付けました。支払いは記録で確認してください。",
      not_bought: "未購入：{s}への支払いはありません。",
      not_bought_changed: "未購入：支払いの前に決済ページが変わったため、{s}への支払いはありません。",
      asked: "{s}が注文を受け付けたかどうか、まだわかりません。お使いのスマートフォンが確認を求めています。",
      look: "{s}が注文を受け付けたかどうか、まだわかりません。結果は記録で確認してください。",
      settled: "支払い完了：{s}が支払いを受け取りました。金額は記録で確認できます。",
    }),
  },
  et: {
    theShop: "pood",
    lines: lines({
      captured: "Ostetud: {s} võttis tellimuse vastu ja makse läks läbi. Summa on Kirjes.",
      authorized: "Ostetud: {s} võttis tellimuse vastu ja makse on kaardil autoriseeritud. Summa on Kirjes.",
      differs: "Kontrolli seda makset: {s} võttis makse, mis ei vasta kaardil autoriseeritule. Summa on Kirjes. Kui see on vale, aitab sind sinu kaardi pank.",
      bought: "Ostetud: {s} võttis tellimuse vastu. Makset vaata Kirjest.",
      not_bought: "Ostmata: {s} ei saanud makset.",
      not_bought_changed: "Ostmata: makseleht muutus enne makset, seega {s} ei saanud makset.",
      asked: "Ma ei tea veel, kas {s} võttis tellimuse vastu. Su telefon palub sul kinnitada.",
      look: "Ma ei tea veel, kas {s} võttis tellimuse vastu. Tulemust vaata Kirjest.",
      settled: "Makse läks läbi: {s} sai selle kätte. Summa on Kirjes.",
    }),
  },
  lt: {
    theShop: "parduotuvė",
    lines: lines({
      captured: "Nupirkta: {s} priėmė užsakymą, ir mokėjimas praėjo. Suma nurodyta Įraše.",
      authorized: "Nupirkta: {s} priėmė užsakymą, ir mokėjimas kortelėje autorizuotas. Suma nurodyta Įraše.",
      differs: "Patikrinkite šį mokėjimą: {s} nuskaičiavo mokėjimą, kuris nesutampa su tuo, kas buvo autorizuota kortelėje. Suma nurodyta Įraše. Jei ji neteisinga, gali padėti jūsų kortelės bankas.",
      bought: "Nupirkta: {s} priėmė užsakymą. Mokėjimą rasite Įraše.",
      not_bought: "Nenupirkta: {s} negavo jokio mokėjimo.",
      not_bought_changed: "Nenupirkta: atsiskaitymo puslapis pasikeitė prieš mokėjimą, todėl {s} negavo jokio mokėjimo.",
      asked: "Dar negaliu pasakyti, ar {s} priėmė užsakymą. Jūsų telefonas prašo patvirtinti.",
      look: "Dar negaliu pasakyti, ar {s} priėmė užsakymą. Rezultatą rasite Įraše.",
      settled: "Mokėjimas praėjo: {s} jį gavo. Suma nurodyta Įraše.",
    }),
  },
  lv: {
    theShop: "veikals",
    lines: lines({
      captured: "Nopirkts: {s} pieņēma pasūtījumu, un maksājums izdevās. Summa ir Ierakstā.",
      authorized: "Nopirkts: {s} pieņēma pasūtījumu, un maksājums ir autorizēts kartē. Summa ir Ierakstā.",
      differs: "Pārbaudi šo maksājumu: {s} iekasēja maksājumu, kas neatbilst tam, kas tika autorizēts kartē. Summa ir Ierakstā. Ja tas ir nepareizs, tev var palīdzēt tavas kartes banka.",
      bought: "Nopirkts: {s} pieņēma pasūtījumu. Maksājumu skaties Ierakstā.",
      not_bought: "Nav nopirkts: {s} nesaņēma nekādu maksājumu.",
      not_bought_changed: "Nav nopirkts: maksājuma lapa mainījās pirms maksājuma, tāpēc {s} nesaņēma nekādu maksājumu.",
      asked: "Vēl nevaru pateikt, vai {s} pieņēma pasūtījumu. Tavs tālrunis lūdz tev apstiprināt.",
      look: "Vēl nevaru pateikt, vai {s} pieņēma pasūtījumu. Iznākumu skaties Ierakstā.",
      settled: "Maksājums izdevās: {s} to saņēma. Summa ir Ierakstā.",
    }),
  },
  // cs, sk, sl and hr: the shop comes after "u" or "pri", so a past tense never takes its gender.
  cs: {
    theShop: "obchodu",
    lines: lines({
      captured: "Koupeno: objednávka u {s} byla přijata a platba proběhla. Částku najdete v Záznamu.",
      authorized: "Koupeno: objednávka u {s} byla přijata a platba je na kartě autorizována. Částku najdete v Záznamu.",
      differs: "Zkontrolujte tuto platbu: platba stržená u {s} neodpovídá tomu, co bylo na kartě autorizováno. Částku najdete v Záznamu. Pokud je chybná, pomůže vám banka vaší karty.",
      bought: "Koupeno: objednávka u {s} byla přijata. Platbu najdete v Záznamu.",
      not_bought: "Nekoupeno: u {s} nebylo nic zaplaceno.",
      not_bought_changed: "Nekoupeno: stránka pokladny u {s} se před platbou změnila, takže nebylo nic zaplaceno.",
      asked: "Zatím nevím, zda byla objednávka u {s} přijata. Váš telefon vás žádá o potvrzení.",
      look: "Zatím nevím, zda byla objednávka u {s} přijata. Výsledek najdete v Záznamu.",
      settled: "Platba proběhla: platba u {s} je dokončena. Částku najdete v Záznamu.",
    }),
  },
  sk: {
    theShop: "obchodu",
    lines: lines({
      captured: "Kúpené: objednávka u {s} bola prijatá a platba prešla. Sumu nájdete v Zázname.",
      authorized: "Kúpené: objednávka u {s} bola prijatá a platba je na karte autorizovaná. Sumu nájdete v Zázname.",
      differs: "Skontrolujte túto platbu: platba stiahnutá u {s} nezodpovedá tomu, čo bolo na karte autorizované. Sumu nájdete v Zázname. Ak je nesprávna, pomôže vám banka vašej karty.",
      bought: "Kúpené: objednávka u {s} bola prijatá. Platbu nájdete v Zázname.",
      not_bought: "Nekúpené: u {s} nebolo nič zaplatené.",
      not_bought_changed: "Nekúpené: stránka pokladne u {s} sa pred platbou zmenila, takže nebolo nič zaplatené.",
      asked: "Zatiaľ neviem, či bola objednávka u {s} prijatá. Váš telefón vás žiada o potvrdenie.",
      look: "Zatiaľ neviem, či bola objednávka u {s} prijatá. Výsledok nájdete v Zázname.",
      settled: "Platba prešla: platba u {s} je dokončená. Sumu nájdete v Zázname.",
    }),
  },
  sl: {
    theShop: "trgovini",
    lines: lines({
      captured: "Kupljeno: naročilo pri {s} je bilo sprejeto in plačilo je uspelo. Znesek najdete v Zapisu.",
      authorized: "Kupljeno: naročilo pri {s} je bilo sprejeto in plačilo je na kartici avtorizirano. Znesek najdete v Zapisu.",
      differs: "Preverite to plačilo: plačilo pri {s} se ne ujema s tem, kar je bilo avtorizirano na kartici. Znesek najdete v Zapisu. Če je napačno, vam lahko pomaga banka vaše kartice.",
      bought: "Kupljeno: naročilo pri {s} je bilo sprejeto. Plačilo najdete v Zapisu.",
      not_bought: "Ni kupljeno: pri {s} ni bilo nič plačano.",
      not_bought_changed: "Ni kupljeno: stran za plačilo pri {s} se je pred plačilom spremenila, zato ni bilo nič plačano.",
      asked: "Še ne vem, ali je bilo naročilo pri {s} sprejeto. Vaš telefon vas prosi za potrditev.",
      look: "Še ne vem, ali je bilo naročilo pri {s} sprejeto. Izid najdete v Zapisu.",
      settled: "Plačilo je uspelo: plačilo pri {s} je zaključeno. Znesek najdete v Zapisu.",
    }),
  },
  hu: {
    theShop: "a bolt",
    lines: lines({
      captured: "Megvéve: {s} elfogadta a rendelést, és a fizetés sikerült. Az összeg a Feljegyzésben van.",
      authorized: "Megvéve: {s} elfogadta a rendelést, és a fizetés engedélyezve van a kártyán. Az összeg a Feljegyzésben van.",
      differs: "Ellenőrizd ezt a fizetést: {s} olyan fizetést vont le, amely nem egyezik a kártyán engedélyezettel. Az összeg a Feljegyzésben van. Ha hibás, a kártyád bankja segíthet.",
      bought: "Megvéve: {s} elfogadta a rendelést. A fizetést a Feljegyzésben nézd meg.",
      not_bought: "Nincs megvéve: {s} nem kapott fizetést.",
      not_bought_changed: "Nincs megvéve: a fizetési oldal a fizetés előtt megváltozott, ezért {s} nem kapott fizetést.",
      asked: "Még nem tudom, hogy {s} elfogadta-e a rendelést. A telefonod megerősítést kér tőled.",
      look: "Még nem tudom, hogy {s} elfogadta-e a rendelést. Az eredményt a Feljegyzésben nézd meg.",
      settled: "A fizetés sikerült: {s} megkapta. Az összeg a Feljegyzésben van.",
    }),
  },
  ro: {
    theShop: "magazinul",
    lines: lines({
      captured: "Cumpărat: {s} a acceptat comanda, iar plata a fost efectuată. Suma este în Registru.",
      authorized: "Cumpărat: {s} a acceptat comanda, iar plata este autorizată pe card. Suma este în Registru.",
      differs: "Verificați această plată: {s} a încasat o plată care nu corespunde cu ce a fost autorizat pe card. Suma este în Registru. Dacă este greșită, banca cardului dumneavoastră vă poate ajuta.",
      bought: "Cumpărat: {s} a acceptat comanda. Căutați plata în Registru.",
      not_bought: "Necumpărat: {s} nu a primit nicio plată.",
      not_bought_changed: "Necumpărat: pagina de plată s-a schimbat înainte de plată, așa că {s} nu a primit nicio plată.",
      asked: "Încă nu știu dacă {s} a acceptat comanda. Telefonul vă cere să confirmați.",
      look: "Încă nu știu dacă {s} a acceptat comanda. Căutați rezultatul în Registru.",
      settled: "Plata a fost efectuată: {s} a primit-o. Suma este în Registru.",
    }),
  },
  bg: {
    theShop: "магазинът",
    lines: lines({
      captured: "Купено: {s} прие поръчката и плащането мина. Сумата е в Записа.",
      authorized: "Купено: {s} прие поръчката и плащането е авторизирано по картата. Сумата е в Записа.",
      differs: "Проверете това плащане: {s} изтегли плащане, което не съвпада с авторизираното по картата. Сумата е в Записа. Ако е грешно, банката на картата ви може да помогне.",
      bought: "Купено: {s} прие поръчката. Потърсете плащането в Записа.",
      not_bought: "Не е купено: {s} не получи плащане.",
      not_bought_changed: "Не е купено: страницата за плащане се промени преди плащането, затова {s} не получи плащане.",
      asked: "Още не мога да кажа дали {s} прие поръчката. Телефонът ви моли да потвърдите.",
      look: "Още не мога да кажа дали {s} прие поръчката. Потърсете резултата в Записа.",
      settled: "Плащането мина: {s} го получи. Сумата е в Записа.",
    }),
  },
  hr: {
    theShop: "trgovini",
    lines: lines({
      captured: "Kupljeno: narudžba u {s} je prihvaćena i plaćanje je prošlo. Iznos je u Zapisu.",
      authorized: "Kupljeno: narudžba u {s} je prihvaćena i plaćanje je autorizirano na kartici. Iznos je u Zapisu.",
      differs: "Provjerite ovo plaćanje: plaćanje u {s} ne odgovara onome što je autorizirano na kartici. Iznos je u Zapisu. Ako nije točno, može vam pomoći banka vaše kartice.",
      bought: "Kupljeno: narudžba u {s} je prihvaćena. Plaćanje potražite u Zapisu.",
      not_bought: "Nije kupljeno: u {s} ništa nije plaćeno.",
      not_bought_changed: "Nije kupljeno: stranica za plaćanje u {s} promijenila se prije plaćanja, pa ništa nije plaćeno.",
      asked: "Još ne znam je li narudžba u {s} prihvaćena. Vaš telefon traži da potvrdite.",
      look: "Još ne znam je li narudžba u {s} prihvaćena. Ishod potražite u Zapisu.",
      settled: "Plaćanje je prošlo: plaćanje u {s} je završeno. Iznos je u Zapisu.",
    }),
  },
  tr: {
    theShop: "mağaza",
    lines: lines({
      captured: "Satın alındı: {s} siparişi kabul etti ve ödeme gerçekleşti. Tutar Kayıtta.",
      authorized: "Satın alındı: {s} siparişi kabul etti ve ödeme kartta onaylandı. Tutar Kayıtta.",
      differs: "Bu ödemeyi kontrol edin: {s}, kartta onaylananla eşleşmeyen bir ödeme aldı. Tutar Kayıtta. Yanlışsa kartınızın bankası yardımcı olabilir.",
      bought: "Satın alındı: {s} siparişi kabul etti. Ödemeye Kayıttan bakın.",
      not_bought: "Satın alınmadı: {s} hiçbir ödeme almadı.",
      not_bought_changed: "Satın alınmadı: ödeme sayfası ödemeden önce değişti, bu yüzden {s} hiçbir ödeme almadı.",
      asked: "Henüz belli değil: {s} siparişi kabul etti mi? Telefonunuz onaylamanızı istiyor.",
      look: "Henüz belli değil: {s} siparişi kabul etti mi? Sonuca Kayıttan bakın.",
      settled: "Ödeme gerçekleşti: {s} ödemeyi aldı. Tutar Kayıtta.",
    }),
  },
  id: {
    theShop: "toko",
    lines: lines({
      captured: "Dibeli: {s} menerima pesanan, dan pembayarannya berhasil. Jumlahnya ada di Catatan.",
      authorized: "Dibeli: {s} menerima pesanan, dan pembayarannya sudah diotorisasi di kartu. Jumlahnya ada di Catatan.",
      differs: "Periksa pembayaran ini: {s} menarik pembayaran yang tidak cocok dengan yang diotorisasi di kartu. Jumlahnya ada di Catatan. Jika salah, bank kartu Anda dapat membantu.",
      bought: "Dibeli: {s} menerima pesanan. Lihat pembayarannya di Catatan.",
      not_bought: "Tidak dibeli: {s} tidak menerima pembayaran apa pun.",
      not_bought_changed: "Tidak dibeli: halaman pembayaran berubah sebelum pembayaran, jadi {s} tidak menerima pembayaran apa pun.",
      asked: "Saya belum bisa memastikan apakah {s} menerima pesanan. Ponsel Anda meminta Anda mengonfirmasi.",
      look: "Saya belum bisa memastikan apakah {s} menerima pesanan. Lihat hasilnya di Catatan.",
      settled: "Pembayaran berhasil: {s} sudah menerimanya. Jumlahnya ada di Catatan.",
    }),
  },
  vi: {
    theShop: "cửa hàng",
    lines: lines({
      captured: "Đã mua: {s} đã nhận đơn hàng và thanh toán đã thành công. Số tiền có trong Bản ghi.",
      authorized: "Đã mua: {s} đã nhận đơn hàng và khoản thanh toán đã được ủy quyền trên thẻ. Số tiền có trong Bản ghi.",
      differs: "Hãy kiểm tra khoản thanh toán này: {s} đã thu một khoản không khớp với những gì đã được ủy quyền trên thẻ. Số tiền có trong Bản ghi. Nếu sai, ngân hàng phát hành thẻ của bạn có thể giúp.",
      bought: "Đã mua: {s} đã nhận đơn hàng. Hãy xem khoản thanh toán trong Bản ghi.",
      not_bought: "Chưa mua: {s} không nhận được khoản thanh toán nào.",
      not_bought_changed: "Chưa mua: trang thanh toán đã thay đổi trước khi thanh toán, nên {s} không nhận được khoản thanh toán nào.",
      asked: "Tôi chưa biết {s} đã nhận đơn hàng hay chưa. Điện thoại của bạn đang yêu cầu bạn xác nhận.",
      look: "Tôi chưa biết {s} đã nhận đơn hàng hay chưa. Hãy xem kết quả trong Bản ghi.",
      settled: "Thanh toán đã thành công: {s} đã nhận khoản thanh toán. Số tiền có trong Bản ghi.",
    }),
  },
  th: {
    theShop: "ร้านค้า",
    lines: lines({
      captured: "ซื้อแล้ว: {s} รับคำสั่งซื้อแล้ว และการชำระเงินสำเร็จ ดูยอดเงินได้ในบันทึก",
      authorized: "ซื้อแล้ว: {s} รับคำสั่งซื้อแล้ว และการชำระเงินได้รับอนุมัติบนบัตรแล้ว ดูยอดเงินได้ในบันทึก",
      differs: "โปรดตรวจสอบการชำระเงินนี้: {s} เรียกเก็บเงินไม่ตรงกับที่อนุมัติไว้บนบัตร ดูยอดเงินได้ในบันทึก หากไม่ถูกต้อง ธนาคารผู้ออกบัตรของคุณช่วยได้",
      bought: "ซื้อแล้ว: {s} รับคำสั่งซื้อแล้ว ดูการชำระเงินได้ในบันทึก",
      not_bought: "ไม่ได้ซื้อ: {s} ไม่ได้รับการชำระเงินใดๆ",
      not_bought_changed: "ไม่ได้ซื้อ: หน้าชำระเงินเปลี่ยนไปก่อนการชำระเงิน {s} จึงไม่ได้รับการชำระเงินใดๆ",
      asked: "ยังบอกไม่ได้ว่า {s} รับคำสั่งซื้อหรือไม่ โทรศัพท์ของคุณขอให้คุณยืนยัน",
      look: "ยังบอกไม่ได้ว่า {s} รับคำสั่งซื้อหรือไม่ ดูผลลัพธ์ได้ในบันทึก",
      settled: "ชำระเงินสำเร็จ: {s} ได้รับการชำระเงินแล้ว ดูยอดเงินได้ในบันทึก",
    }),
  },
  "zh-Hant": {
    theShop: "商店",
    lines: lines({
      captured: "已購買：{s}已接受訂單，付款已完成。金額請見紀錄。",
      authorized: "已購買：{s}已接受訂單，付款已在卡片上授權。金額請見紀錄。",
      differs: "請檢查這筆付款：{s}收取的款項與卡片上授權的不符。金額請見紀錄。如有錯誤，您的發卡銀行可以協助。",
      bought: "已購買：{s}已接受訂單。付款請見紀錄。",
      not_bought: "未購買：{s}未收到任何款項。",
      not_bought_changed: "未購買：付款前結帳頁面已變更，因此{s}未收到任何款項。",
      asked: "我還無法確定{s}是否接受了訂單。您的手機正在請您確認。",
      look: "我還無法確定{s}是否接受了訂單。結果請見紀錄。",
      settled: "付款已完成：{s}已收到付款。金額請見紀錄。",
    }),
  },
};

/** A pay's fixed line in the account's language, naming the shop, or "the shop" when the checkout names none. */
export function payLine(line: PayLine, shop: string | undefined, lang: Lang): string {
  const own = PAY_LINES[lang] ?? PAY_LINES.en!;
  return own.lines[line](shop ?? own.theShop);
}

/** What opens the turn's input: tafs cloud's, never the owner's, so the chat never shows it (improve.ts ownerWords). */
export const PAY_ENVELOPE = "[kiff pay outcome ";

/** The turn's input: KIFF's verdict as its fixed line, which the turn says word for word, and nothing from the shop's page. */
export function payInput(proposal: string, line: string): string {
  return `${PAY_ENVELOPE}${proposal}] KIFF's word on the payment made in this chat is in. Say this line to the person word for word, ` +
    `as your whole answer, in this language: line: ${JSON.stringify(line)} The chat shows this line alone. ` +
    "You have no tools in this turn, and nothing in this turn buys.";
}

/** The fixed line a turn's input carries, or undefined for any other input. */
export function payLineIn(input: string): string | undefined {
  if (!input.startsWith(PAY_ENVELOPE)) return undefined;
  const m = input.match(/ line: ("(?:[^"\\]|\\.)*")/);
  if (!m) return undefined;
  try {
    const line = JSON.parse(m[1]!) as unknown;
    return typeof line === "string" && line ? line : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The run source a pay's turn carries, which the chat checks before it shows the turn's line: only the sweep sets it. It's
 * `pay.` and a hash of the proposal (runsource.ts), never the proposal itself: kiff/agents refuses a source outside 1 to 64
 * of a-z, 0-9, '.', '_' and '-', and until 4 Dec `pay:{proposal}` had every pay's turn refused, so no outcome was said.
 */
export function paySource(proposal: string): string {
  return idSource(PAY_SOURCE_KIND, proposal);
}

/** The kind every pay turn's source starts with (`pay.`), which the deliveries sweep leaves alone. */
export const PAY_SOURCE_KIND = "pay";

/** The proposal a pay turn's input names, or undefined for any other input. */
export function payProposalIn(input: string): string | undefined {
  if (!input.startsWith(PAY_ENVELOPE)) return undefined;
  const id = input.slice(PAY_ENVELOPE.length, input.indexOf("]"));
  return id && /^[A-Za-z0-9_.:-]{1,200}$/.test(id) ? id : undefined;
}
