# Commerce (v1 contract, fake data)

Shopping in a taf's chat: a search across shops that agreed, product cards, a cart per shop, a KIFF purchase case
approved with the person's fingerprint, and the order KIFF keeps. **What exists today is the contract and its example
data.** No route below is served yet, and nothing here moves money: the apps build every commerce screen on the
fixtures first.

Files: [`contracts/commerce-v1.json`](../contracts/commerce-v1.json) (the contract),
[`contracts/commerce-v1-fixtures/`](../contracts/commerce-v1-fixtures/) (example data, one file per screen),
`runtime/test/commerce-contract.test.ts` (holds every fixture to the contract).

## Who serves what

| Call | Served by |
|---|---|
| `POST /v1/searches`, `GET /v1/searches/{id}/events`, `GET /v1/products/{id}`, `GET /v1/thumbs/{thumb_ref}`, `POST /v1/carts`, `POST /v1/carts/{id}/price`, `GET /v1/shops` | tafs cloud |
| `POST /v1/checkouts`, `POST /v1/checkouts/{id}/approve`, `GET /v1/orders/{id}` | KIFF (its purchase cases, [purchases.md](purchases.md)); tafs cloud only relays them with the person's session |

The approve call carries the device's signed answer for the case digest; tafs cloud never vouches for it.

## The objects

`search`, `event` (`shop_line`, `product`, `late` or `done`), `product` with its `seller`, `delivery` and `unit_price`,
`cart`, `checkout`, `order`, `refusal` and `next_step`. Each field's type and enum is in the contract. The rules the test keeps:

- **Money** is an integer in minor units beside an ISO 4217 code. Currencies with three minor digits, or missing from
  the contract's table, are refused.
- **Country, currency and locale** are first-class on every search; every server word (`words`, `label`) is in the
  search's locale, right-to-left ones included.
- **Images** are KIFF refs only (`thumb_ref`, `image_refs`); the apps never load a shop's image address.
- **Products** name the legal `seller` (legal name, address, contact) and the shop's `returns_policy`. A "was" price
  only from the feed's `prior_30d_minor`; `unit_price` only where the feed has one.
- **Shop lines** end honestly: `none` only for a shop that answered with nothing, never for one that timed out or was
  stopped. A bot check is `stopped`, final, and offers the person's own Chrome; it is never retried. Each line and each
  refusal carries server `words`, and each next step a `label`.
- **Cards** keep their `rank` once shown. A late find has no rank and names the card it beats and that card's price.
- **Links** are the shop's own address; the app names the domain and the full address before opening.
- **A cart** is one shop and one currency; its total is lines plus delivery minus discounts. Until planque's signed
  read of the shop's checkout arrives, it's an estimate with no hash, no maximum and no Approve. Then `hash` is the
  KIFF case digest and `max_hold_minor` the case's `price.max`; it expires within 15 minutes. The words name what was
  checked ("Total checked on …"), never a shop signature.
- **The approval words** are KIFF's for the case (`purchase.json` `approval.words`), every key, `delivery` included;
  the contract adds `seller`, `returns`, `bought_for`, `card`, `statement` and `card_total`, asked of KIFF
  ([needs-from-kiff.md](needs-from-kiff.md), item 15) and optional until KIFF sends them.
- **A checkout** carries KIFF's approval words and their SHA-256 (RFC 8785), bound to the priced cart's digest and total,
  its `tenant` and `hold` (`exception_id`, `hold_version`), and `approve_on` (`phone_biometric`, `security_key`). Its
  `id` is the KIFF case id. The device signs KIFF's purchase answer (`contracts/purchase.json` `answer`: kiff.answer.v1's
  lines, then `purchase:<case_id>:<version>:<digest>`); the contract adds no signed format of its own. Before signing,
  the device hashes the words it drew (RFC 8785, SHA-256) and refuses if that differs from `words_sha256`. Binding the
  words into KIFF's answer is asked of KIFF ([needs-from-kiff.md](needs-from-kiff.md), item 14). A device that can't sign (a computer paired
  without a security key, or a kind not in `approve_on`) draws every line as sent, replaces `words.prompt` with its
  own "Approve on your phone" (shared words) and never shows an Approve it can't honour. A computer with a security
  key approves with the key's PIN and touch.
- **Card windows** travel as KIFF's ids (`calendar_day`, `week`, `month`, `rolling_24h`, `rolling_7d`, `rolling_1h`,
  `lifetime`); each app words them with its own `card.window.*` keys. `over_card_limit` carries `card_window` and
  `limit_minor`.
- **Unit price** is `{minor, currency, per: {qty, unit}}`, only from the shop's feed, never computed.
- **An order** keeps KIFF's states apart, exactly as `contracts/purchase.json` lists them: `state` (the case),
  `payment`, `order_state` and `reconciliation`. An authorization never means ordered. The app draws its `words`,
  `timeline` and "bought for you by tafs" line, and derives nothing.
- **A refusal** is acted on by `code`, never `words`: `shop_bot_check`, `total_changed`, `over_card_limit`,
  `approval_expired`, `pay_not_described`, `out_of_stock`, `currency_not_card`, `merchant`, `payment_unknown`, `test_mode`. While money is `unknown`,
  nothing is bought again.

## Rules every side keeps

The contract's `rules`, in short:

- **One signature root:** the only signed total in v1 is planque's `planque/checkout/v2` block. No shop-signed total
  is accepted until a shop key registry exists.
- **Shop text is plain text:** titles, seller, shop name, returns and delivery words come from a shop and are drawn
  without markup or links. Every `words` and `label` is the server's own.
- **Links:** a product whose `url` isn't on `shop.domain` (by registrable domain) is dropped, never sent.
- **Orders:** the person sees their own account's orders; a shop, if ever, only its own and only what it fulfils
  with. An order id never authorizes by itself.
- **Event streams** are bound to the session that started the search; resuming checks the session again.
- **Your Chrome:** results read in the person's own browser stay in their account, logged by host and count only.
- **An unstated seller or returns policy:** `seller` and `returns_policy` are null in v1 when the shop doesn't state
  them. A null seller says the shared `commerce.seller_unstated` line ("The shop didn't state who sells this"), never
  blank and never guessed; a null returns policy isn't drawn. Approve is still allowed: the guard is KIFF's merchant
  check at authorization (`merchant`), not page text.
- **The most the card can hold** (`max_hold_minor`, in `card_currency`): same currency, the total plus the case's price
  rule (`price_rule_up_to_minor`). The approval words always show it.
- **Another currency than the card's** isn't served in v1: KIFF makes the case and the card in the checkout's currency,
  so tafs cloud refuses it before approval with `currency_not_card`. `conversion` (estimate, fee, margin) is the shape
  for when KIFF's purchase contract carries the card's currency.

## The fixtures

All marked `example_data: true`, with made-up shops on `.example` domains.

| File | Screen |
|---|---|
| `search-shop-lines.json` | Search with shop lines: searching, found, slow, stopped by a bot check, timed out, none |
| `results-cards.json` | Results as three numbered cards |
| `late-lower-price.json` | A late lower price, and a late find that beats nothing |
| `product-detail.json` | Product detail, a product whose shop didn't state its seller, and the ask-first link sheet |
| `cart-estimate.json`, `cart-priced.json` | The cart while pricing, then signed |
| `approval.json` | Approve: phone and security key, a phone-only approval, a device that can't sign, a checkout with no stated seller, a shop in another currency than the card (not served yet), KIFF's answer built from it |
| `orders.json` | Every case state, with refunded and disputed money |
| `refusals.json` | One refusal per code |
| `photo-search.json` | Search from a photo, and the question when it's unclear |
| `regions.json` | The same screens in Japan (JPY, no minor digits) and in Arabic (right to left) |

## The products item (contract, no producer served yet)

A search can also be kept on the taf's record as a `products` item (contracts/taf-item.json, example in
contracts/items-products.json), drawn from the same example products as `results-cards.json`. It has no buy action.

- Each pick may carry `reason` and `trade_off` (the taf's own words, `by: taf`), `delivery` and `returns` (the shop's own
  words from a read of its page, `by: them`) and `read_at` (when that page was read). The preview may carry `left_out`,
  what the taf left out, in its own words. `ask` and `search_again` say which taf's chat they open and what is written in
  for the person to send; nothing on the card acts by itself.
- A `was` price is the shop's strikethrough: the same currency as the price and strictly above it.
- **The taf's own words can't hold a price** (`amountInText` in runtime/src/cloud/items.ts): the only prices on the card
  are the shop's. Refused: a number beside any currency sign (€, $, ¥…); beside a code or symbol of the preview's own
  currencies on either side ("EUR 379", "R$ 20", "20 TL", "20 ש״ח"); beside one of their names, in any of the apps' languages, only
  after it ("20 euros less", "o 20 korun", "20 złotych"); and beside a single CJK sign with the next word straight after
  ("2000円安い", "2만 원 저렴"). Before a number a name is an everyday word, so these pass: "Livre 2 jours plus tôt",
  "El peso 2,5 kg", "Garansi resmi Amerika 2 tahun", "Euro 6 emissions". So do words of a name that name the currency's
  country ("2 polskie sklepy", "3 British shops"), weight and everyday words ("a 5 pound lighter frame", "etwa 5 Pfund
  leichter", "2 sterling silver rings"), and a word joined to the next by a hyphen ("2 dollar-store brands"): a price in
  them is still caught by its sign, code or whole name. Each language's false friends are must-pass cases in
  runtime/test/items-products.test.ts, beside the amounts that must be caught.
- `update_item`'s input schema has no `oneOf`, `anyOf` or `allOf` at its top level, which a model provider refuses along
  with the whole request: "send `set`, `add_steps` or both" is the tool's own check and its description's words.

## Android (M1, on the example data)

`android/.../kiff/Commerce.kt` decodes every object with the app's own decoder; `views/CommerceViews.kt` draws the
screens; `CommerceContractTest` reads every fixture and `CommerceScreens` draws each screen on a phone
(pictures in `docs/screenshots/android/commerce/`, redrawn with `-PphoneScreenshots`).

- **Money** is written from `*_minor` at the contract's `minor_unit_digits`, which must agree with ISO 4217; a currency
  outside the table is never shown.
- **`approval.words` stay raw JSON**, so their hash is over the words as sent; Approve shows only when they hash to
  `words_sha256` and `approve_on` has `phone_biometric`, and every key is drawn: a row of `lines` or `charges` holds only
  `name`, `amount` and, when there is one, `quantity`, each as text (any other field, or a quantity that isn't text, means
  no Approve, as on the Mac). Otherwise the shared "Approve on your phone" line stands in its
  place. Approving signs KIFF's purchase answer (`CommerceCheckout.answerMessage`, the contract's vector); M1 calls no route.
- **A product is drawn only when its link is a clean https address on its shop's registrable domain** (the contract's
  `links` rule, the chat's own link checks). Opening it goes through the ask-first sheet.
- **A refusal is acted on by `code`** (the contract's ten, held to its `refusal_codes`); an unknown code is drawn by its
  words with no button.
- **The app's own lines** are `commerce.json`'s: "from …" on a price its options change, "was …" from `prior_30d_minor`
  (only when higher), the unit price ("… per 1 kg", `item` in words), "The shop didn't state who sells this" for a null
  seller (on the detail, and on the approval where its seller line would be), "Approve on your phone" where this phone
  can't approve, at most eight cards with "Show N more", "Still checking …" for the shops still answering, and Take a
  photo / Choose a photo. A missing `card_currency` offers no Approve, as another currency doesn't.
