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
  const { ended, paid, ...rest } = view;
  const step = view.status === "refused_by_tool" && typeof ended === "string" && PAY_ENDED.has(ended) ? ended : undefined;
  // What was paid stands only beside a captured pay, and only as an object: paidLine checks each of its fields.
  const kept = view.money === "captured" && paid && typeof paid === "object" ? paid : undefined;
  return { ...rest, asked: view.asked === true, money: view.money ?? undefined, ...(step ? { ended: step } : {}), ...(kept ? { paid: kept } : {}) };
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
      captured: "Ostetud: {s} võttis tellimuse vastu ja makse läks läbi. Summa on Logis.",
      authorized: "Ostetud: {s} võttis tellimuse vastu ja makse on kaardil autoriseeritud. Summa on Logis.",
      differs: "Kontrolli seda makset: {s} võttis makse, mis ei vasta kaardil autoriseeritule. Summa on Logis. Kui see on vale, aitab sind sinu kaardi pank.",
      bought: "Ostetud: {s} võttis tellimuse vastu. Makset vaata Logist.",
      not_bought: "Ostmata: {s} ei saanud makset.",
      not_bought_changed: "Ostmata: makseleht muutus enne makset, seega {s} ei saanud makset.",
      asked: "Ma ei tea veel, kas {s} võttis tellimuse vastu. Su telefon palub sul kinnitada.",
      look: "Ma ei tea veel, kas {s} võttis tellimuse vastu. Tulemust vaata Logist.",
      settled: "Makse läks läbi: {s} sai selle kätte. Summa on Logis.",
    }),
  },
  lt: {
    theShop: "parduotuvė",
    lines: lines({
      captured: "Nupirkta: {s} priėmė užsakymą, ir mokėjimas praėjo. Suma nurodyta Žurnale.",
      authorized: "Nupirkta: {s} priėmė užsakymą, ir mokėjimas kortelėje autorizuotas. Suma nurodyta Žurnale.",
      differs: "Patikrinkite šį mokėjimą: {s} nuskaičiavo mokėjimą, kuris nesutampa su tuo, kas buvo autorizuota kortelėje. Suma nurodyta Žurnale. Jei ji neteisinga, gali padėti jūsų kortelės bankas.",
      bought: "Nupirkta: {s} priėmė užsakymą. Mokėjimą rasite Žurnale.",
      not_bought: "Nenupirkta: {s} negavo jokio mokėjimo.",
      not_bought_changed: "Nenupirkta: atsiskaitymo puslapis pasikeitė prieš mokėjimą, todėl {s} negavo jokio mokėjimo.",
      asked: "Dar negaliu pasakyti, ar {s} priėmė užsakymą. Jūsų telefonas prašo patvirtinti.",
      look: "Dar negaliu pasakyti, ar {s} priėmė užsakymą. Rezultatą rasite Žurnale.",
      settled: "Mokėjimas praėjo: {s} jį gavo. Suma nurodyta Žurnale.",
    }),
  },
  lv: {
    theShop: "veikals",
    lines: lines({
      captured: "Nopirkts: {s} pieņēma pasūtījumu, un maksājums izdevās. Summa ir Žurnālā.",
      authorized: "Nopirkts: {s} pieņēma pasūtījumu, un maksājums ir autorizēts kartē. Summa ir Žurnālā.",
      differs: "Pārbaudi šo maksājumu: {s} iekasēja maksājumu, kas neatbilst tam, kas tika autorizēts kartē. Summa ir Žurnālā. Ja tas ir nepareizs, tev var palīdzēt tavas kartes banka.",
      bought: "Nopirkts: {s} pieņēma pasūtījumu. Maksājumu skaties Žurnālā.",
      not_bought: "Nav nopirkts: {s} nesaņēma nekādu maksājumu.",
      not_bought_changed: "Nav nopirkts: maksājuma lapa mainījās pirms maksājuma, tāpēc {s} nesaņēma nekādu maksājumu.",
      asked: "Vēl nevaru pateikt, vai {s} pieņēma pasūtījumu. Tavs tālrunis lūdz tev apstiprināt.",
      look: "Vēl nevaru pateikt, vai {s} pieņēma pasūtījumu. Iznākumu skaties Žurnālā.",
      settled: "Maksājums izdevās: {s} to saņēma. Summa ir Žurnālā.",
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
      captured: "Kupljeno: naročilo pri {s} je bilo sprejeto in plačilo je uspelo. Znesek najdete v Dnevniku.",
      authorized: "Kupljeno: naročilo pri {s} je bilo sprejeto in plačilo je na kartici avtorizirano. Znesek najdete v Dnevniku.",
      differs: "Preverite to plačilo: plačilo pri {s} se ne ujema s tem, kar je bilo avtorizirano na kartici. Znesek najdete v Dnevniku. Če je napačno, vam lahko pomaga banka vaše kartice.",
      bought: "Kupljeno: naročilo pri {s} je bilo sprejeto. Plačilo najdete v Dnevniku.",
      not_bought: "Ni kupljeno: pri {s} ni bilo nič plačano.",
      not_bought_changed: "Ni kupljeno: stran za plačilo pri {s} se je pred plačilom spremenila, zato ni bilo nič plačano.",
      asked: "Še ne vem, ali je bilo naročilo pri {s} sprejeto. Vaš telefon vas prosi za potrditev.",
      look: "Še ne vem, ali je bilo naročilo pri {s} sprejeto. Izid najdete v Dnevniku.",
      settled: "Plačilo je uspelo: plačilo pri {s} je zaključeno. Znesek najdete v Dnevniku.",
    }),
  },
  hu: {
    theShop: "a bolt",
    lines: lines({
      captured: "Megvéve: {s} elfogadta a rendelést, és a fizetés sikerült. Az összeg a Naplóban van.",
      authorized: "Megvéve: {s} elfogadta a rendelést, és a fizetés engedélyezve van a kártyán. Az összeg a Naplóban van.",
      differs: "Ellenőrizd ezt a fizetést: {s} olyan fizetést vont le, amely nem egyezik a kártyán engedélyezettel. Az összeg a Naplóban van. Ha hibás, a kártyád bankja segíthet.",
      bought: "Megvéve: {s} elfogadta a rendelést. A fizetést a Naplóban nézd meg.",
      not_bought: "Nincs megvéve: {s} nem kapott fizetést.",
      not_bought_changed: "Nincs megvéve: a fizetési oldal a fizetés előtt megváltozott, ezért {s} nem kapott fizetést.",
      asked: "Még nem tudom, hogy {s} elfogadta-e a rendelést. A telefonod megerősítést kér tőled.",
      look: "Még nem tudom, hogy {s} elfogadta-e a rendelést. Az eredményt a Naplóban nézd meg.",
      settled: "A fizetés sikerült: {s} megkapta. Az összeg a Naplóban van.",
    }),
  },
  ro: {
    theShop: "magazinul",
    lines: lines({
      captured: "Cumpărat: {s} a acceptat comanda, iar plata a fost efectuată. Suma este în Jurnal.",
      authorized: "Cumpărat: {s} a acceptat comanda, iar plata este autorizată pe card. Suma este în Jurnal.",
      differs: "Verificați această plată: {s} a încasat o plată care nu corespunde cu ce a fost autorizat pe card. Suma este în Jurnal. Dacă este greșită, banca cardului dumneavoastră vă poate ajuta.",
      bought: "Cumpărat: {s} a acceptat comanda. Căutați plata în Jurnal.",
      not_bought: "Necumpărat: {s} nu a primit nicio plată.",
      not_bought_changed: "Necumpărat: pagina de plată s-a schimbat înainte de plată, așa că {s} nu a primit nicio plată.",
      asked: "Încă nu știu dacă {s} a acceptat comanda. Telefonul vă cere să confirmați.",
      look: "Încă nu știu dacă {s} a acceptat comanda. Căutați rezultatul în Jurnal.",
      settled: "Plata a fost efectuată: {s} a primit-o. Suma este în Jurnal.",
    }),
  },
  bg: {
    theShop: "магазинът",
    lines: lines({
      captured: "Купено: {s} прие поръчката и плащането мина. Сумата е в Дневника.",
      authorized: "Купено: {s} прие поръчката и плащането е авторизирано по картата. Сумата е в Дневника.",
      differs: "Проверете това плащане: {s} изтегли плащане, което не съвпада с авторизираното по картата. Сумата е в Дневника. Ако е грешно, банката на картата ви може да помогне.",
      bought: "Купено: {s} прие поръчката. Потърсете плащането в Дневника.",
      not_bought: "Не е купено: {s} не получи плащане.",
      not_bought_changed: "Не е купено: страницата за плащане се промени преди плащането, затова {s} не получи плащане.",
      asked: "Още не мога да кажа дали {s} прие поръчката. Телефонът ви моли да потвърдите.",
      look: "Още не мога да кажа дали {s} прие поръчката. Потърсете резултата в Дневника.",
      settled: "Плащането мина: {s} го получи. Сумата е в Дневника.",
    }),
  },
  hr: {
    theShop: "trgovini",
    lines: lines({
      captured: "Kupljeno: narudžba u {s} je prihvaćena i plaćanje je prošlo. Iznos je u Zapisniku.",
      authorized: "Kupljeno: narudžba u {s} je prihvaćena i plaćanje je autorizirano na kartici. Iznos je u Zapisniku.",
      differs: "Provjerite ovo plaćanje: plaćanje u {s} ne odgovara onome što je autorizirano na kartici. Iznos je u Zapisniku. Ako nije točno, može vam pomoći banka vaše kartice.",
      bought: "Kupljeno: narudžba u {s} je prihvaćena. Plaćanje potražite u Zapisniku.",
      not_bought: "Nije kupljeno: u {s} ništa nije plaćeno.",
      not_bought_changed: "Nije kupljeno: stranica za plaćanje u {s} promijenila se prije plaćanja, pa ništa nije plaćeno.",
      asked: "Još ne znam je li narudžba u {s} prihvaćena. Vaš telefon traži da potvrdite.",
      look: "Još ne znam je li narudžba u {s} prihvaćena. Ishod potražite u Zapisniku.",
      settled: "Plaćanje je prošlo: plaćanje u {s} je završeno. Iznos je u Zapisniku.",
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
      captured: "Đã mua: {s} đã nhận đơn hàng và thanh toán đã thành công. Số tiền có trong Sổ ghi.",
      authorized: "Đã mua: {s} đã nhận đơn hàng và khoản thanh toán đã được ủy quyền trên thẻ. Số tiền có trong Sổ ghi.",
      differs: "Hãy kiểm tra khoản thanh toán này: {s} đã thu một khoản không khớp với những gì đã được ủy quyền trên thẻ. Số tiền có trong Sổ ghi. Nếu sai, ngân hàng phát hành thẻ của bạn có thể giúp.",
      bought: "Đã mua: {s} đã nhận đơn hàng. Hãy xem khoản thanh toán trong Sổ ghi.",
      not_bought: "Chưa mua: {s} không nhận được khoản thanh toán nào.",
      not_bought_changed: "Chưa mua: trang thanh toán đã thay đổi trước khi thanh toán, nên {s} không nhận được khoản thanh toán nào.",
      asked: "Tôi chưa biết {s} đã nhận đơn hàng hay chưa. Điện thoại của bạn đang yêu cầu bạn xác nhận.",
      look: "Tôi chưa biết {s} đã nhận đơn hàng hay chưa. Hãy xem kết quả trong Sổ ghi.",
      settled: "Thanh toán đã thành công: {s} đã nhận khoản thanh toán. Số tiền có trong Sổ ghi.",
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
  ar: {
    theShop: "المتجر",
    lines: lines({
      captured: "تم الشراء: قبل {s} الطلب، وتم الدفع. تجد المبلغ في السجل.",
      authorized: "تم الشراء: قبل {s} الطلب، والدفع مُصرَّح به على البطاقة. تجد المبلغ في السجل.",
      differs: "تحقّق من هذا الدفع: أخذ {s} دفعة لا تطابق ما صُرِّح به على البطاقة. تجد المبلغ في السجل. إن كانت خاطئة، يمكن لبنك بطاقتك أن يساعدك.",
      bought: "تم الشراء: قبل {s} الطلب. ابحث عن دفعته في السجل.",
      not_bought: "لم يتم الشراء: لم يُدفع شيء إلى {s}.",
      not_bought_changed: "لم يتم الشراء: تغيّرت صفحة الدفع لدى {s} قبل الدفع، فلم يُدفع شيء.",
      asked: "لا أستطيع أن أعرف بعد إن كان {s} قد قبل الطلب. هاتفك يطلب منك التأكيد.",
      look: "لا أستطيع أن أعرف بعد إن كان {s} قد قبل الطلب. ابحث عن نتيجته في السجل.",
      settled: "تم الدفع: استلمه {s}. تجد المبلغ في السجل.",
    }),
  },
  el: {
    theShop: "κατάστημα",
    lines: lines({
      captured: "Αγοράστηκε: το {s} δέχτηκε την παραγγελία και η πληρωμή ολοκληρώθηκε. Το ποσό είναι στο Ιστορικό.",
      authorized: "Αγοράστηκε: το {s} δέχτηκε την παραγγελία και η πληρωμή είναι εγκεκριμένη στην κάρτα. Το ποσό είναι στο Ιστορικό.",
      differs: "Έλεγξε αυτή την πληρωμή: το {s} πήρε μια πληρωμή που δεν ταιριάζει με ό,τι εγκρίθηκε στην κάρτα. Το ποσό είναι στο Ιστορικό. Αν είναι λάθος, η τράπεζα της κάρτας σου μπορεί να βοηθήσει.",
      bought: "Αγοράστηκε: το {s} δέχτηκε την παραγγελία. Δες την πληρωμή στο Ιστορικό.",
      not_bought: "Δεν αγοράστηκε: δεν πληρώθηκε τίποτα στο {s}.",
      not_bought_changed: "Δεν αγοράστηκε: η σελίδα πληρωμής στο {s} άλλαξε πριν από την πληρωμή, οπότε δεν πληρώθηκε τίποτα.",
      asked: "Δεν μπορώ να πω ακόμη αν το {s} δέχτηκε την παραγγελία. Το τηλέφωνό σου σού ζητά να το επιβεβαιώσεις.",
      look: "Δεν μπορώ να πω ακόμη αν το {s} δέχτηκε την παραγγελία. Δες το αποτέλεσμα στο Ιστορικό.",
      settled: "Η πληρωμή ολοκληρώθηκε: το {s} την έλαβε. Το ποσό είναι στο Ιστορικό.",
    }),
  },
  "sr-Latn": {
    theShop: "prodavnice",
    lines: lines({
      captured: "Kupljeno: porudžbina kod {s} je prihvaćena i plaćanje je prošlo. Iznos je u Zapisniku.",
      authorized: "Kupljeno: porudžbina kod {s} je prihvaćena i plaćanje je odobreno na kartici. Iznos je u Zapisniku.",
      differs: "Proverite ovo plaćanje: kod {s} je naplaćen iznos koji se ne slaže sa onim što je odobreno na kartici. Iznos je u Zapisniku. Ako nije tačan, može vam pomoći banka vaše kartice.",
      bought: "Kupljeno: porudžbina kod {s} je prihvaćena. Plaćanje potražite u Zapisniku.",
      not_bought: "Nije kupljeno: kod {s} ništa nije plaćeno.",
      not_bought_changed: "Nije kupljeno: stranica za plaćanje kod {s} se promenila pre plaćanja, pa ništa nije plaćeno.",
      asked: "Još ne znam da li je porudžbina kod {s} prihvaćena. Telefon traži od vas da potvrdite.",
      look: "Još ne znam da li je porudžbina kod {s} prihvaćena. Ishod potražite u Zapisniku.",
      settled: "Plaćanje je prošlo: kod {s} je primljeno. Iznos je u Zapisniku.",
    }),
  },
  sq: {
    theShop: "dyqani",
    lines: lines({
      captured: "U ble: {s} e pranoi porosinë dhe pagesa u krye. Shumën e gjeni në Regjistër.",
      authorized: "U ble: {s} e pranoi porosinë dhe pagesa është e autorizuar në kartë. Shumën e gjeni në Regjistër.",
      differs: "Kontrolloni këtë pagesë: {s} mori një pagesë që nuk përputhet me atë që u autorizua në kartë. Shumën e gjeni në Regjistër. Nëse është e gabuar, banka e kartës suaj mund t'ju ndihmojë.",
      bought: "U ble: {s} e pranoi porosinë. Pagesën e gjeni në Regjistër.",
      not_bought: "Nuk u ble: {s} nuk mori asnjë pagesë.",
      not_bought_changed: "Nuk u ble: faqja e pagesës te {s} ndryshoi para pagesës, ndaj nuk u pagua asgjë.",
      asked: "Ende nuk mund ta them nëse {s} e pranoi porosinë. Telefoni juaj ju kërkon ta konfirmoni.",
      look: "Ende nuk mund ta them nëse {s} e pranoi porosinë. Rezultatin e gjeni në Regjistër.",
      settled: "Pagesa u krye: {s} e mori. Shumën e gjeni në Regjistër.",
    }),
  },
  ka: {
    theShop: "მაღაზია",
    lines: lines({
      captured: "ნაყიდია: {s} — შეკვეთა მიღებულია და გადახდა შესრულდა. თანხა ჩანაწერშია.",
      authorized: "ნაყიდია: {s} — შეკვეთა მიღებულია და გადახდა ბარათზე ავტორიზებულია. თანხა ჩანაწერშია.",
      differs: "შეამოწმეთ ეს გადახდა: {s} — აღებული თანხა არ ემთხვევა ბარათზე ავტორიზებულს. თანხა ჩანაწერშია. თუ არასწორია, თქვენი ბარათის ბანკი დაგეხმარებათ.",
      bought: "ნაყიდია: {s} — შეკვეთა მიღებულია. გადახდა ნახეთ ჩანაწერში.",
      not_bought: "არ არის ნაყიდი: {s} — არაფერი გადახდილა.",
      not_bought_changed: "არ არის ნაყიდი: {s} — გადახდის გვერდი გადახდამდე შეიცვალა, ამიტომ არაფერი გადახდილა.",
      asked: "ჯერ ვერ ვიტყვი, მიღებულია თუ არა შეკვეთა ({s}). თქვენი ტელეფონი გთხოვთ დაადასტუროთ.",
      look: "ჯერ ვერ ვიტყვი, მიღებულია თუ არა შეკვეთა ({s}). შედეგი ნახეთ ჩანაწერში.",
      settled: "გადახდა შესრულდა: {s} — მიღებულია. თანხა ჩანაწერშია.",
    }),
  },
  hy: {
    theShop: "խանութը",
    lines: lines({
      captured: "Գնված է՝ {s} — պատվերն ընդունված է, և վճարումն անցավ։ Գումարը Գրանցամատյանում է։",
      authorized: "Գնված է՝ {s} — պատվերն ընդունված է, և վճարումը թույլատրված է քարտի վրա։ Գումարը Գրանցամատյանում է։",
      differs: "Ստուգեք այս վճարումը՝ {s} — գանձված վճարումը չի համապատասխանում քարտի վրա թույլատրվածին։ Գումարը Գրանցամատյանում է։ Եթե այն սխալ է, ձեր քարտի բանկը կարող է օգնել։",
      bought: "Գնված է՝ {s} — պատվերն ընդունված է։ Վճարումը նայեք Գրանցամատյանում։",
      not_bought: "Չի գնվել՝ {s} — ոչինչ չի վճարվել։",
      not_bought_changed: "Չի գնվել՝ {s} — վճարման էջը փոխվեց վճարումից առաջ, ուստի ոչինչ չի վճարվել։",
      asked: "Դեռ չեմ կարող ասել՝ պատվերն ընդունվե՞լ է ({s})։ Ձեր հեռախոսը խնդրում է հաստատել։",
      look: "Դեռ չեմ կարող ասել՝ պատվերն ընդունվե՞լ է ({s})։ Արդյունքը նայեք Գրանցամատյանում։",
      settled: "Վճարումն անցավ՝ {s} — ստացված է։ Գումարը Գրանցամատյանում է։",
    }),
  },
  az: {
    theShop: "mağaza",
    lines: lines({
      captured: "Alındı: {s} sifarişi qəbul etdi və ödəniş keçdi. Məbləğ Qeydlərdədir.",
      authorized: "Alındı: {s} sifarişi qəbul etdi və ödəniş kartda təsdiqlənib. Məbləğ Qeydlərdədir.",
      differs: "Bu ödənişi yoxlayın: {s} kartda təsdiqlənənə uyğun gəlməyən bir ödəniş tutdu. Məbləğ Qeydlərdədir. Səhvdirsə, kartınızın bankı kömək edə bilər.",
      bought: "Alındı: {s} sifarişi qəbul etdi. Ödənişə Qeydlərdə baxın.",
      not_bought: "Alınmadı: {s} üçün heç nə ödənilmədi.",
      not_bought_changed: "Alınmadı: ödəniş səhifəsi ({s}) ödənişdən əvvəl dəyişdi, buna görə heç nə ödənilmədi.",
      asked: "Hələ deyə bilmirəm ki, {s} sifarişi qəbul edibmi. Telefonunuz sizdən təsdiq istəyir.",
      look: "Hələ deyə bilmirəm ki, {s} sifarişi qəbul edibmi. Nəticəyə Qeydlərdə baxın.",
      settled: "Ödəniş keçdi: {s} onu aldı. Məbləğ Qeydlərdədir.",
    }),
  },
  bn: {
    theShop: "দোকান",
    lines: lines({
      captured: "কেনা হয়েছে: {s} অর্ডারটি নিয়েছে, এবং পেমেন্ট হয়ে গেছে। পরিমাণটি রেকর্ড-এ আছে।",
      authorized: "কেনা হয়েছে: {s} অর্ডারটি নিয়েছে, এবং কার্ডে পেমেন্ট অনুমোদিত। পরিমাণটি রেকর্ড-এ আছে।",
      differs: "এই পেমেন্টটি দেখে নিন: {s} এমন একটি পেমেন্ট নিয়েছে যা কার্ডে অনুমোদিত অঙ্কের সঙ্গে মেলে না। পরিমাণটি রেকর্ড-এ আছে। ভুল হলে আপনার কার্ডের ব্যাংক সাহায্য করতে পারে।",
      bought: "কেনা হয়েছে: {s} অর্ডারটি নিয়েছে। পেমেন্টটি রেকর্ড-এ দেখুন।",
      not_bought: "কেনা হয়নি: কিছুই দেওয়া হয়নি ({s})।",
      not_bought_changed: "কেনা হয়নি: পেমেন্টের আগে চেকআউট বদলে গেছে ({s}), তাই কিছুই দেওয়া হয়নি।",
      asked: "{s} অর্ডারটি নিয়েছে কি না, এখনও বলতে পারছি না। আপনার ফোন আপনাকে নিশ্চিত করতে বলছে।",
      look: "{s} অর্ডারটি নিয়েছে কি না, এখনও বলতে পারছি না। ফলাফল রেকর্ড-এ দেখুন।",
      settled: "পেমেন্ট হয়ে গেছে: {s} এটি পেয়েছে। পরিমাণটি রেকর্ড-এ আছে।",
    }),
  },
  he: {
    theShop: "החנות",
    lines: lines({
      captured: "נקנה: {s} קיבלה את ההזמנה, והתשלום עבר. הסכום מופיע בתיעוד.",
      authorized: "נקנה: {s} קיבלה את ההזמנה, והתשלום מאושר בכרטיס. הסכום מופיע בתיעוד.",
      differs: "כדאי לבדוק את התשלום הזה: {s} גבתה תשלום שאינו תואם את מה שאושר בכרטיס. הסכום מופיע בתיעוד. אם הוא שגוי, הבנק של הכרטיס יכול לעזור.",
      bought: "נקנה: {s} קיבלה את ההזמנה. את התשלום אפשר לראות בתיעוד.",
      not_bought: "לא נקנה: שום תשלום לא הועבר אל {s}.",
      not_bought_changed: "לא נקנה: דף התשלום של {s} השתנה לפני התשלום, ולכן לא שולם דבר.",
      asked: "עדיין אי אפשר לדעת אם {s} קיבלה את ההזמנה. הטלפון מבקש לאשר.",
      look: "עדיין אי אפשר לדעת אם {s} קיבלה את ההזמנה. את התוצאה אפשר לראות בתיעוד.",
      settled: "התשלום עבר: {s} קיבלה אותו. הסכום מופיע בתיעוד.",
    }),
  },
  ca: {
    theShop: "la botiga",
    lines: lines({
      captured: "Comprat: {s} ha acceptat la comanda i el pagament s'ha fet. L'import és al Registre.",
      authorized: "Comprat: {s} ha acceptat la comanda i el pagament està autoritzat a la targeta. L'import és al Registre.",
      differs: "Revisa aquest pagament: {s} ha cobrat un pagament que no coincideix amb el que es va autoritzar a la targeta. L'import és al Registre. Si és incorrecte, el banc de la teva targeta et pot ajudar.",
      bought: "Comprat: {s} ha acceptat la comanda. Mira el pagament al Registre.",
      not_bought: "No comprat: no s'ha pagat res a {s}.",
      not_bought_changed: "No comprat: la pàgina de pagament de {s} ha canviat abans de pagar, així que no s'ha pagat res.",
      asked: "Encara no puc dir si {s} ha acceptat la comanda. El teu telèfon et demana que ho confirmis.",
      look: "Encara no puc dir si {s} ha acceptat la comanda. Mira el resultat al Registre.",
      settled: "Pagament fet: {s} l'ha rebut. L'import és al Registre.",
    }),
  },
  mk: {
    theShop: "продавницата",
    lines: lines({
      captured: "Купено: нарачката кај {s} е прифатена и плаќањето помина. Износот е во Записот.",
      authorized: "Купено: нарачката кај {s} е прифатена и плаќањето е одобрено на картичката. Износот е во Записот.",
      differs: "Проверете го ова плаќање: кај {s} е наплатено плаќање што не се совпаѓа со одобреното на картичката. Износот е во Записот. Ако е погрешен, банката на вашата картичка може да ви помогне.",
      bought: "Купено: нарачката кај {s} е прифатена. Плаќањето побарајте го во Записот.",
      not_bought: "Не е купено: кај {s} ништо не е платено.",
      not_bought_changed: "Не е купено: страницата за плаќање кај {s} се промени пред плаќањето, па ништо не е платено.",
      asked: "Сè уште не знам дали нарачката кај {s} е прифатена. Телефонот ве бара да потврдите.",
      look: "Сè уште не знам дали нарачката кај {s} е прифатена. Исходот побарајте го во Записот.",
      settled: "Плаќањето помина: кај {s} е примено. Износот е во Записот.",
    }),
  },
  mn: {
    theShop: "дэлгүүр",
    lines: lines({
      captured: "Худалдан авлаа: {s} захиалгыг хүлээн авч, төлбөр гүйцэтгэгдлээ. Дүн нь Бүртгэлд байна.",
      authorized: "Худалдан авлаа: {s} захиалгыг хүлээн авч, төлбөр картад зөвшөөрөгдсөн. Дүн нь Бүртгэлд байна.",
      differs: "Энэ төлбөрийг шалгана уу: {s} картад зөвшөөрсөнтэй таарахгүй төлбөр авсан. Дүн нь Бүртгэлд байна. Буруу бол таны картын банк туслах боломжтой.",
      bought: "Худалдан авлаа: {s} захиалгыг хүлээн авлаа. Төлбөрийг Бүртгэлээс харна уу.",
      not_bought: "Худалдан аваагүй: юу ч төлөөгүй ({s}).",
      not_bought_changed: "Худалдан аваагүй: төлөхөөс өмнө төлбөрийн хуудас өөрчлөгдсөн ({s}) тул юу ч төлөөгүй.",
      asked: "{s} захиалгыг хүлээн авсан эсэхийг одоохондоо хэлж чадахгүй байна. Таны утас баталгаажуулахыг хүсэж байна.",
      look: "{s} захиалгыг хүлээн авсан эсэхийг одоохондоо хэлж чадахгүй байна. Үр дүнг Бүртгэлээс харна уу.",
      settled: "Төлбөр гүйцэтгэгдлээ: {s} хүлээн авсан. Дүн нь Бүртгэлд байна.",
    }),
  },
  ne: {
    theShop: "पसल",
    lines: lines({
      captured: "किनियो: {s} ले अर्डर लियो, र भुक्तानी भयो। रकम अभिलेखमा छ।",
      authorized: "किनियो: {s} ले अर्डर लियो, र भुक्तानी कार्डमा स्वीकृत छ। रकम अभिलेखमा छ।",
      differs: "यो भुक्तानी जाँच्नुहोस्: {s} ले कार्डमा स्वीकृत भएसँग नमिल्ने भुक्तानी लियो। रकम अभिलेखमा छ। गलत भए तपाईंको कार्डको बैंकले मद्दत गर्न सक्छ।",
      bought: "किनियो: {s} ले अर्डर लियो। भुक्तानी अभिलेखमा हेर्नुहोस्।",
      not_bought: "किनिएन: {s} लाई केही तिरिएन।",
      not_bought_changed: "किनिएन: भुक्तानीअघि {s} को चेकआउट बदलियो, त्यसैले केही तिरिएन।",
      asked: "{s} ले अर्डर लियो कि लिएन, अझै भन्न सक्दिनँ। तपाईंको फोनले पुष्टि गर्न भनिरहेको छ।",
      look: "{s} ले अर्डर लियो कि लिएन, अझै भन्न सक्दिनँ। नतिजा अभिलेखमा हेर्नुहोस्।",
      settled: "भुक्तानी भयो: {s} ले पायो। रकम अभिलेखमा छ।",
    }),
  },
  km: {
    theShop: "ហាង",
    lines: lines({
      captured: "បានទិញ៖ {s} បានទទួលការបញ្ជាទិញ ហើយការទូទាត់បានជោគជ័យ។ ចំនួនទឹកប្រាក់មាននៅក្នុងកំណត់ត្រា។",
      authorized: "បានទិញ៖ {s} បានទទួលការបញ្ជាទិញ ហើយការទូទាត់ត្រូវបានអនុញ្ញាតលើកាត។ ចំនួនទឹកប្រាក់មាននៅក្នុងកំណត់ត្រា។",
      differs: "សូមពិនិត្យការទូទាត់នេះ៖ {s} បានយកការទូទាត់ដែលមិនត្រូវនឹងអ្វីដែលបានអនុញ្ញាតលើកាត។ ចំនួនទឹកប្រាក់មាននៅក្នុងកំណត់ត្រា។ ប្រសិនបើវាខុស ធនាគារនៃកាតរបស់អ្នកអាចជួយបាន។",
      bought: "បានទិញ៖ {s} បានទទួលការបញ្ជាទិញ។ សូមមើលការទូទាត់នៅក្នុងកំណត់ត្រា។",
      not_bought: "មិនបានទិញ៖ គ្មានអ្វីត្រូវបានបង់ទៅ {s} ទេ។",
      not_bought_changed: "មិនបានទិញ៖ ទំព័រទូទាត់នៅ {s} បានផ្លាស់ប្តូរមុនពេលបង់ ដូច្នេះគ្មានអ្វីត្រូវបានបង់ទេ។",
      asked: "ខ្ញុំមិនទាន់អាចប្រាប់បានថា {s} បានទទួលការបញ្ជាទិញឬនៅទេ។ ទូរសព្ទរបស់អ្នកកំពុងសុំឱ្យអ្នកបញ្ជាក់។",
      look: "ខ្ញុំមិនទាន់អាចប្រាប់បានថា {s} បានទទួលការបញ្ជាទិញឬនៅទេ។ សូមមើលលទ្ធផលនៅក្នុងកំណត់ត្រា។",
      settled: "ការទូទាត់បានជោគជ័យ៖ {s} បានទទួលវា។ ចំនួនទឹកប្រាក់មាននៅក្នុងកំណត់ត្រា។",
    }),
  },
  lo: {
    theShop: "ຮ້ານ",
    lines: lines({
      captured: "ຊື້ແລ້ວ: {s} ຮັບຄຳສັ່ງຊື້ແລ້ວ ແລະ ການຈ່າຍເງິນສຳເລັດ. ຈຳນວນເງິນຢູ່ໃນບັນທຶກ.",
      authorized: "ຊື້ແລ້ວ: {s} ຮັບຄຳສັ່ງຊື້ແລ້ວ ແລະ ການຈ່າຍເງິນໄດ້ຮັບອະນຸຍາດໃນບັດ. ຈຳນວນເງິນຢູ່ໃນບັນທຶກ.",
      differs: "ກະລຸນາກວດການຈ່າຍເງິນນີ້: {s} ເກັບເງິນທີ່ບໍ່ກົງກັບສິ່ງທີ່ໄດ້ຮັບອະນຸຍາດໃນບັດ. ຈຳນວນເງິນຢູ່ໃນບັນທຶກ. ຖ້າມັນຜິດ, ທະນາຄານຂອງບັດທ່ານສາມາດຊ່ວຍໄດ້.",
      bought: "ຊື້ແລ້ວ: {s} ຮັບຄຳສັ່ງຊື້ແລ້ວ. ເບິ່ງການຈ່າຍເງິນໃນບັນທຶກ.",
      not_bought: "ບໍ່ໄດ້ຊື້: ບໍ່ມີຫຍັງຖືກຈ່າຍໃຫ້ {s}.",
      not_bought_changed: "ບໍ່ໄດ້ຊື້: ໜ້າຈ່າຍເງິນຢູ່ {s} ປ່ຽນໄປກ່ອນການຈ່າຍ, ສະນັ້ນບໍ່ມີຫຍັງຖືກຈ່າຍ.",
      asked: "ຂ້ອຍຍັງບອກບໍ່ໄດ້ວ່າ {s} ຮັບຄຳສັ່ງຊື້ແລ້ວຫຼືບໍ່. ໂທລະສັບຂອງທ່ານຂໍໃຫ້ທ່ານຢືນຢັນ.",
      look: "ຂ້ອຍຍັງບອກບໍ່ໄດ້ວ່າ {s} ຮັບຄຳສັ່ງຊື້ແລ້ວຫຼືບໍ່. ເບິ່ງຜົນໃນບັນທຶກ.",
      settled: "ການຈ່າຍເງິນສຳເລັດ: {s} ໄດ້ຮັບແລ້ວ. ຈຳນວນເງິນຢູ່ໃນບັນທຶກ.",
    }),
  },
  tk: {
    theShop: "dükan",
    lines: lines({
      captured: "Satyn alyndy: {s} sargyty kabul etdi we töleg geçdi. Mukdary Ýazgyda.",
      authorized: "Satyn alyndy: {s} sargyty kabul etdi we töleg kartda tassyklandy. Mukdary Ýazgyda.",
      differs: "Bu tölegi barlaň: {s} kartda tassyklanana gabat gelmeýän töleg aldy. Mukdary Ýazgyda. Ýalňyş bolsa, kartyňyzyň banky kömek edip biler.",
      bought: "Satyn alyndy: {s} sargyty kabul etdi. Tölegi Ýazgyda görüň.",
      not_bought: "Satyn alynmady: {s} üçin hiç zat tölenmedi.",
      not_bought_changed: "Satyn alynmady: töleg sahypasy ({s}) tölegden öň üýtgedi, şonuň üçin hiç zat tölenmedi.",
      asked: "{s} sargyty kabul etdimi ýa-da ýok, entek aýdyp bilemok. Telefonyňyz sizden tassyklamagy soraýar.",
      look: "{s} sargyty kabul etdimi ýa-da ýok, entek aýdyp bilemok. Netijäni Ýazgyda görüň.",
      settled: "Töleg geçdi: {s} ony aldy. Mukdary Ýazgyda.",
    }),
  },
  hi: {
    theShop: "दुकान",
    lines: lines({
      captured: "खरीदा गया: {s} ने ऑर्डर ले लिया, और भुगतान हो गया। राशि रिकॉर्ड में है।",
      authorized: "खरीदा गया: {s} ने ऑर्डर ले लिया, और भुगतान कार्ड पर अधिकृत है। राशि रिकॉर्ड में है।",
      differs: "यह भुगतान जाँचें: {s} ने ऐसा भुगतान लिया जो कार्ड पर अधिकृत राशि से मेल नहीं खाता। राशि रिकॉर्ड में है। अगर यह गलत है, तो आपके कार्ड का बैंक मदद कर सकता है।",
      bought: "खरीदा गया: {s} ने ऑर्डर ले लिया। भुगतान रिकॉर्ड में देखें।",
      not_bought: "नहीं खरीदा गया: {s} को कुछ भी नहीं दिया गया।",
      not_bought_changed: "नहीं खरीदा गया: भुगतान से पहले {s} का चेकआउट बदल गया, इसलिए कुछ भी नहीं दिया गया।",
      asked: "मैं अभी नहीं बता सकता कि {s} ने ऑर्डर लिया या नहीं। आपका फ़ोन आपसे पुष्टि करने को कह रहा है।",
      look: "मैं अभी नहीं बता सकता कि {s} ने ऑर्डर लिया या नहीं। नतीजा रिकॉर्ड में देखें।",
      settled: "भुगतान हो गया: {s} को मिल गया। राशि रिकॉर्ड में है।",
    }),
  },
  ur: {
    theShop: "دکان",
    lines: lines({
      captured: "خرید لیا گیا: {s} نے آرڈر لے لیا، اور ادائیگی ہو گئی۔ رقم ریکارڈ میں ہے۔",
      authorized: "خرید لیا گیا: {s} نے آرڈر لے لیا، اور ادائیگی کارڈ پر منظور ہے۔ رقم ریکارڈ میں ہے۔",
      differs: "یہ ادائیگی چیک کریں: {s} نے ایسی ادائیگی لی جو کارڈ پر منظور شدہ سے میل نہیں کھاتی۔ رقم ریکارڈ میں ہے۔ اگر یہ غلط ہے تو آپ کے کارڈ کا بینک مدد کر سکتا ہے۔",
      bought: "خرید لیا گیا: {s} نے آرڈر لے لیا۔ ادائیگی ریکارڈ میں دیکھیں۔",
      not_bought: "نہیں خریدا گیا: {s} کو کچھ ادا نہیں کیا گیا۔",
      not_bought_changed: "نہیں خریدا گیا: ادائیگی سے پہلے {s} کا چیک آؤٹ بدل گیا، اس لیے کچھ ادا نہیں کیا گیا۔",
      asked: "میں ابھی نہیں بتا سکتا کہ {s} نے آرڈر لیا یا نہیں۔ آپ کا فون آپ سے تصدیق کرنے کو کہہ رہا ہے۔",
      look: "میں ابھی نہیں بتا سکتا کہ {s} نے آرڈر لیا یا نہیں۔ نتیجہ ریکارڈ میں دیکھیں۔",
      settled: "ادائیگی ہو گئی: {s} کو مل گئی۔ رقم ریکارڈ میں ہے۔",
    }),
  },
};

/**
 * A captured pay's two lines once KIFF says what was paid (`paid`: amount, scale, currency, shop): each is that language's
 * own captured or settled line with its last sentence, which sends to the Record for the amount, given as the amount
 * itself. {s} is the shop as KIFF names it and {a} the amount as the locale writes money; neither ever goes in a push.
 */
export const PAY_PAID_LINES: Partial<Record<Lang, { captured: string; settled: string }>> = {
  en: { captured: "Bought: {s} took the order, and the payment went through. Amount: {a}.", settled: "The payment went through: {s} received it. Amount: {a}." },
  de: { captured: "Gekauft: {s} hat die Bestellung angenommen, und die Zahlung ist durchgegangen. Betrag: {a}.", settled: "Zahlung durchgegangen: {s} hat sie erhalten. Betrag: {a}." },
  fr: { captured: "Acheté : {s} a accepté la commande, et le paiement est passé. Montant : {a}.", settled: "Paiement passé : {s} l'a reçu. Montant : {a}." },
  es: { captured: "Comprado: {s} aceptó el pedido y el pago se completó. Importe: {a}.", settled: "Pago completado: {s} lo recibió. Importe: {a}." },
  it: { captured: "Acquistato: {s} ha accettato l'ordine e il pagamento è andato a buon fine. Importo: {a}.", settled: "Pagamento andato a buon fine: {s} lo ha ricevuto. Importo: {a}." },
  pt: { captured: "Comprado: {s} aceitou a encomenda e o pagamento foi concluído. Valor: {a}.", settled: "Pagamento concluído: {s} recebeu-o. Valor: {a}." },
  "pt-BR": { captured: "Comprado: {s} aceitou o pedido e o pagamento foi concluído. Valor: {a}.", settled: "Pagamento concluído: {s} o recebeu. Valor: {a}." },
  nl: { captured: "Gekocht: {s} heeft de bestelling aangenomen en de betaling is gelukt. Bedrag: {a}.", settled: "Betaling gelukt: {s} heeft die ontvangen. Bedrag: {a}." },
  pl: { captured: "Kupione: zamówienie przyjęte przez {s}, płatność przeszła. Kwota: {a}.", settled: "Płatność przeszła: pobrana przez {s}. Kwota: {a}." },
  ko: { captured: "구매 완료: {s}에서 주문을 받았고 결제가 완료되었습니다. 금액: {a}.", settled: "결제 완료: {s}에서 결제를 받았습니다. 금액: {a}." },
  ja: { captured: "購入済み：{s}が注文を受け付け、支払いが完了しました。金額：{a}。", settled: "支払い完了：{s}が支払いを受け取りました。金額：{a}。" },
  et: { captured: "Ostetud: {s} võttis tellimuse vastu ja makse läks läbi. Summa: {a}.", settled: "Makse läks läbi: {s} sai selle kätte. Summa: {a}." },
  lt: { captured: "Nupirkta: {s} priėmė užsakymą, ir mokėjimas praėjo. Suma: {a}.", settled: "Mokėjimas praėjo: {s} jį gavo. Suma: {a}." },
  lv: { captured: "Nopirkts: {s} pieņēma pasūtījumu, un maksājums izdevās. Summa: {a}.", settled: "Maksājums izdevās: {s} to saņēma. Summa: {a}." },
  cs: { captured: "Koupeno: objednávka u {s} byla přijata a platba proběhla. Částka: {a}.", settled: "Platba proběhla: platba u {s} je dokončena. Částka: {a}." },
  sk: { captured: "Kúpené: objednávka u {s} bola prijatá a platba prešla. Suma: {a}.", settled: "Platba prešla: platba u {s} je dokončená. Suma: {a}." },
  sl: { captured: "Kupljeno: naročilo pri {s} je bilo sprejeto in plačilo je uspelo. Znesek: {a}.", settled: "Plačilo je uspelo: plačilo pri {s} je zaključeno. Znesek: {a}." },
  hu: { captured: "Megvéve: {s} elfogadta a rendelést, és a fizetés sikerült. Összeg: {a}.", settled: "A fizetés sikerült: {s} megkapta. Összeg: {a}." },
  ro: { captured: "Cumpărat: {s} a acceptat comanda, iar plata a fost efectuată. Suma: {a}.", settled: "Plata a fost efectuată: {s} a primit-o. Suma: {a}." },
  bg: { captured: "Купено: {s} прие поръчката и плащането мина. Сума: {a}.", settled: "Плащането мина: {s} го получи. Сума: {a}." },
  hr: { captured: "Kupljeno: narudžba u {s} je prihvaćena i plaćanje je prošlo. Iznos: {a}.", settled: "Plaćanje je prošlo: plaćanje u {s} je završeno. Iznos: {a}." },
  tr: { captured: "Satın alındı: {s} siparişi kabul etti ve ödeme gerçekleşti. Tutar: {a}.", settled: "Ödeme gerçekleşti: {s} ödemeyi aldı. Tutar: {a}." },
  id: { captured: "Dibeli: {s} menerima pesanan, dan pembayarannya berhasil. Jumlah: {a}.", settled: "Pembayaran berhasil: {s} sudah menerimanya. Jumlah: {a}." },
  vi: { captured: "Đã mua: {s} đã nhận đơn hàng và thanh toán đã thành công. Số tiền: {a}.", settled: "Thanh toán đã thành công: {s} đã nhận khoản thanh toán. Số tiền: {a}." },
  th: { captured: "ซื้อแล้ว: {s} รับคำสั่งซื้อแล้ว และการชำระเงินสำเร็จ ยอดเงิน: {a}", settled: "ชำระเงินสำเร็จ: {s} ได้รับการชำระเงินแล้ว ยอดเงิน: {a}" },
  "zh-Hant": { captured: "已購買：{s}已接受訂單，付款已完成。金額：{a}。", settled: "付款已完成：{s}已收到付款。金額：{a}。" },
  ar: { captured: "تم الشراء: قبل {s} الطلب، وتم الدفع. المبلغ: {a}.", settled: "تم الدفع: استلمه {s}. المبلغ: {a}." },
  el: { captured: "Αγοράστηκε: το {s} δέχτηκε την παραγγελία και η πληρωμή ολοκληρώθηκε. Ποσό: {a}.", settled: "Η πληρωμή ολοκληρώθηκε: το {s} την έλαβε. Ποσό: {a}." },
  "sr-Latn": { captured: "Kupljeno: porudžbina kod {s} je prihvaćena i plaćanje je prošlo. Iznos: {a}.", settled: "Plaćanje je prošlo: kod {s} je primljeno. Iznos: {a}." },
  sq: { captured: "U ble: {s} e pranoi porosinë dhe pagesa u krye. Shuma: {a}.", settled: "Pagesa u krye: {s} e mori. Shuma: {a}." },
  ka: { captured: "ნაყიდია: {s} — შეკვეთა მიღებულია და გადახდა შესრულდა. თანხა: {a}.", settled: "გადახდა შესრულდა: {s} — მიღებულია. თანხა: {a}." },
  hy: { captured: "Գնված է՝ {s} — պատվերն ընդունված է, և վճարումն անցավ։ Գումարը՝ {a}։", settled: "Վճարումն անցավ՝ {s} — ստացված է։ Գումարը՝ {a}։" },
  az: { captured: "Alındı: {s} sifarişi qəbul etdi və ödəniş keçdi. Məbləğ: {a}.", settled: "Ödəniş keçdi: {s} onu aldı. Məbləğ: {a}." },
  bn: { captured: "কেনা হয়েছে: {s} অর্ডারটি নিয়েছে, এবং পেমেন্ট হয়ে গেছে। পরিমাণ: {a}।", settled: "পেমেন্ট হয়ে গেছে: {s} এটি পেয়েছে। পরিমাণ: {a}।" },
  he: { captured: "נקנה: {s} קיבלה את ההזמנה, והתשלום עבר. הסכום: {a}.", settled: "התשלום עבר: {s} קיבלה אותו. הסכום: {a}." },
  ca: { captured: "Comprat: {s} ha acceptat la comanda i el pagament s'ha fet. Import: {a}.", settled: "Pagament fet: {s} l'ha rebut. Import: {a}." },
  mk: { captured: "Купено: нарачката кај {s} е прифатена и плаќањето помина. Износ: {a}.", settled: "Плаќањето помина: кај {s} е примено. Износ: {a}." },
  mn: { captured: "Худалдан авлаа: {s} захиалгыг хүлээн авч, төлбөр гүйцэтгэгдлээ. Дүн: {a}.", settled: "Төлбөр гүйцэтгэгдлээ: {s} хүлээн авсан. Дүн: {a}." },
  ne: { captured: "किनियो: {s} ले अर्डर लियो, र भुक्तानी भयो। रकम: {a}।", settled: "भुक्तानी भयो: {s} ले पायो। रकम: {a}।" },
  km: { captured: "បានទិញ៖ {s} បានទទួលការបញ្ជាទិញ ហើយការទូទាត់បានជោគជ័យ។ ចំនួនទឹកប្រាក់៖ {a}។", settled: "ការទូទាត់បានជោគជ័យ៖ {s} បានទទួលវា។ ចំនួនទឹកប្រាក់៖ {a}។" },
  lo: { captured: "ຊື້ແລ້ວ: {s} ຮັບຄຳສັ່ງຊື້ແລ້ວ ແລະ ການຈ່າຍເງິນສຳເລັດ. ຈຳນວນເງິນ: {a}.", settled: "ການຈ່າຍເງິນສຳເລັດ: {s} ໄດ້ຮັບແລ້ວ. ຈຳນວນເງິນ: {a}." },
  tk: { captured: "Satyn alyndy: {s} sargyty kabul etdi we töleg geçdi. Mukdary: {a}.", settled: "Töleg geçdi: {s} ony aldy. Mukdary: {a}." },
  hi: { captured: "खरीदा गया: {s} ने ऑर्डर ले लिया, और भुगतान हो गया। राशि: {a}।", settled: "भुगतान हो गया: {s} को मिल गया। राशि: {a}।" },
  ur: { captured: "خرید لیا گیا: {s} نے آرڈر لے لیا، اور ادائیگی ہو گئی۔ رقم: {a}۔", settled: "ادائیگی ہو گئی: {s} کو مل گئی۔ رقم: {a}۔" },
};

/** What KIFF says was paid, beside `money: "captured"` (kiff/agents' pay view): the amount in the currency's smallest unit. */
export type Paid = NonNullable<PayView["paid"]>;

/**
 * A captured pay's line with what was paid, in the person's language, or undefined where KIFF said nothing usable, so that
 * today's line stands. The shop's name is set apart in its own direction (U+2068…U+2069), so a name like "Pens & Co." keeps
 * its full stop where it belongs inside Arabic, Hebrew or Urdu; the amount is written by the language's own money format.
 */
export function paidLine(lang: Lang, kind: "captured" | "settled", paid: Paid | undefined): string | undefined {
  if (!paid || !Number.isSafeInteger(paid.amount) || paid.amount <= 0 || !Number.isInteger(paid.scale) || paid.scale < 0 || paid.scale > 4) return undefined;
  const shop = typeof paid.shop === "string" ? paid.shop.trim() : "";
  // A name with a character that draws nothing, breaks the line or turns its direction is not said: one could close its own
  // isolate (as kiff/agents' and KIFF's own checks drop it before it gets here).
  if (!shop || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(shop) || !/^[A-Z]{3}$/.test(paid.currency)) return undefined;
  let amount: string;
  try {
    // KIFF's decimals, never the format's own table: in sixteen currencies they differ, and the sum said would be rounded.
    amount = new Intl.NumberFormat(lang, { style: "currency", currency: paid.currency, minimumFractionDigits: paid.scale, maximumFractionDigits: paid.scale })
      .format(paid.amount / 10 ** paid.scale);
  } catch {
    return undefined;
  }
  const t = (PAY_PAID_LINES[lang] ?? PAY_PAID_LINES.en!)[kind];
  return t.replace("{s}", () => `\u2068${shop}\u2069`).replace("{a}", () => amount);
}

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
