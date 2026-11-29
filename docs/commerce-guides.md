# Commerce guides: drawing shopping in a chat

How an app, ours or a builder's, draws each commerce moment in a taf's chat. These are the guides from the M1 book,
checked against the contract. [commerce.md](commerce.md) is the reference: the calls, who serves them, every
object, the rules and the refusal codes. This page says what to draw and what never to do, and names the contract
fields each guide rests on. Where the two differ, [`contracts/commerce-v1.json`](../contracts/commerce-v1.json) wins.

**What exists today is the contract and its example data** ([`contracts/commerce-v1-fixtures/`](../contracts/commerce-v1-fixtures/)).
No commerce route is served yet, and nothing here moves money.

Three rules hold on every screen:

- **The server's words are drawn as sent.** Every `words` and `label` (a shop line, a refusal, a next step, an
  approval, an order) is the server's own, in the search's locale, right to left included. The app formats amounts
  from `*_minor` and the currency's minor digits in the person's locale, and never converts a currency.
- **A shop's text is plain text** (`rules.untrusted_text`): titles, seller, shop name, returns and delivery words get
  no markup, no links and no rich text.
- **The app decides nothing** the server answers: estimates, states, retries and next steps come from the contract's
  fields, never from the app's own reading of them.

## 1. Showing products

- **Do:** draw each `product` as a card numbered by its `rank`. Show at most 8 cards at once, with "Show more" for the
  rest. Each card has one thumbnail from `thumb_ref` (through `GET /v1/thumbs/{thumb_ref}`, loaded lazily), the shop's
  domain (`shop.domain`), and the price in its own currency, with "from" when `price_from` is true.
- **Do:** show a "was" price only from `prior_30d_minor`, and a unit price only from `unit_price`. Without them, show
  neither.
- **Do:** on the product's detail, name the legal `seller` and the shop's `returns_policy`. When the shop didn't state
  them they're null (`rules.seller_unstated`): the seller row says "The shop didn't state who sells this"
  (`commerce.seller_unstated`), never blank and never guessed, and the returns row isn't drawn.
- **Never:** load a shop's image address (images are KIFF refs only), autoplay anything, or show video.

Fixtures: `results-cards.json`, `product-detail.json` (`seller_unstated`).

## 2. Showing each shop searched

- **Do:** one line per `shop_line`, live, with its `words`. Its `state` is one of `searching`, `found`, `none`,
  `slow`, `timed_out` or `stopped`, and `final` says it won't change.
- **Never:** draw `none` for a shop that timed out or was stopped. `none` is only a shop that answered with nothing.
- **A bot check** is `stopped` with `reason: bot_check`. It's final and never retried. Offer its `next_steps`
  (`open_in_your_chrome`, the person's own Chrome) with their `label`.

Fixture: `search-shop-lines.json`.

## 3. Waiting and late results

- **Do:** stop the typing indicator once the reply is written. Shops still searching keep their quiet line.
- **Do:** draw a `late` find as its own card below the others. For `kind: lower_price`, name the card it beats
  (`beats_product_id`) and that card's price (`was_minor`). A late find has no `rank`.
- **Never:** reorder or renumber a card already shown.

Fixture: `late-lower-price.json`.

## 4. Acknowledging the person

- **Do:** show the search's `ack` at once: one line, such as "checking 4 shops for a kettle", or the app's reaction,
  per its setting.
- **Never:** send repeated "still working" messages.

## 5. Picking a product

- **Do:** keep each shown card's `id` in the app, and resolve "the second one" against the cards on screen by `rank`.
- **Never:** start a new search to answer a pick.

## 6. Sending each link

- **Do:** open a product's `url` only through the chat-link rules ([chat.md](chat.md)): ask first, and name the real
  host and the full address.
- **Never:** open a link without asking, show a tracking redirect as the shop, or open an address that can't be
  decoded. tafs cloud drops a product whose `url` isn't on `shop.domain` (`rules.links`). If one arrives anyway, it
  isn't drawn.

Fixture: `product-detail.json` (the ask-first link sheet).

## 7. Showing the cart

- **Do:** draw the `cart`'s lines, delivery, discounts and total for its one shop and one currency, with its `words`.
- **While `total_is_estimate` is true:** mark the total as an estimate, and show delivery as not yet known when
  `delivery_minor` is null. **No Approve, and no maximum.**
- **Once planque's signed read arrives:** show the total that was checked ("Total checked on …", never a shop's
  signature), the most the card can hold (`max_hold_minor`), and when it expires (`expires_at`, 15 minutes at most).
  Any change is a new `version`.
- **The seller:** draw the cart's `seller`, or "The shop didn't state who sells this" (`commerce.seller_unstated`) when
  it's null. A null `returns_policy` isn't drawn.
- **Never:** mix shops or currencies in one cart, or show Approve on an estimate.

Fixtures: `cart-estimate.json`, `cart-priced.json`.

## 8. Checking out

- **Do:** draw the `checkout`'s approval as KIFF sends it. Draw **every key** of `approval.words` except the screen's
  own labels (`show_more`, `show_less`, `prompt`), `delivery` included, then ask for the fingerprint, or the
  security key's PIN and touch on a computer that has one. "Up to" always shows `max_hold_minor`.
- **Before signing,** the device hashes the words it drew (RFC 8785, SHA-256) and refuses if that differs from
  `words_sha256`. It signs KIFF's purchase answer ([purchases.md](purchases.md), the contract's `signing`), once.
- **A device that can't sign** (a computer paired without a security key, or a kind not in `approve_on`) draws every
  line, replaces `words.prompt` with "Approve on your phone", and never shows an Approve it can't honour.
- **No Approve,** so the screen never signs a line it doesn't show:
  - when a key of `approval.words` that isn't a label can't be drawn (not a string, or a row with a member the app
    doesn't know). A new string key is drawn, never dropped;
  - when there's no `delivery` line: KIFF signs the delivery address with the case;
  - when the shop charges in another currency than the Card's: tafs cloud refuses it with `currency_not_card` before
    any approval, and an app that gets one anyway shows no Approve;
  - when `card_currency` is missing: it's a required field, so the app fails closed, as for another currency.

  Each app's test is that every key in `approval.json`'s fixtures appears on its screen.
- **No stated seller** (`seller: null`): Approve is still allowed. The approval words then name no seller, only the
  shop's domain, and the app draws "The shop didn't state who sells this" (`commerce.seller_unstated`) where the seller
  would go. The guard is KIFF's merchant check at authorization (the `merchant` refusal), not page text. Fixture:
  `approval.json` `seller_unstated`.
- **Never:** count a typed "looks good" as approval, reuse an approval, or carry one over to a changed total. A
  changed total is a new case version, approved again.

Fixture: `approval.json`.

## 9. Taking the next step

- **Do:** go on after a sign-in or an approval without asking the person to type a confirmation.
- **Do:** keep a declined or refused approval's cart, so it can be tried again from its `next_steps`.

## 10. Bringing back a saved cart

- **Do:** show the saved cart at once, then price it again (`POST /v1/carts/{id}/price`) and draw the new `version`
  with its `words`.
- **Not in v1 yet:** the book shows each line as ready, changed (old and new price), needing an answer, or
  unavailable. A cart line carries no such state in the contract (`product_id`, `title`, `qty`, `unit_minor`), so
  until it does, the app draws the repriced cart as sent and never works out a line's state itself.
- **Never:** pay a saved cart at its old price. Only a fresh signed read opens a checkout (`rules.signed_total_root`).

## 11. Reading a refusal

- **Do:** act on the refusal's `code`, never its `words`. Say whether money moved, from `money` (`none`, `settled` or
  `unknown`), and offer each `next_steps` entry as a button with its `label`.
- **The codes:** `shop_bot_check`, `total_changed` (show `was_minor` and `now_minor`, approve the new total),
  `over_card_limit` (word `card_window` with the app's own `card.window.*` key, and show `limit_minor`),
  `approval_expired`, `pay_not_described`, `out_of_stock`, `currency_not_card` (refused before any approval is shown),
  `merchant` (the business charged isn't the case's shop), `payment_unknown` and `test_mode`.
- **Never:** buy again while `money` is `unknown`.

Fixture: `refusals.json`, one per code.

## 12. Receipts, returns and disputes

- **Do:** draw the `order`'s `words`, `timeline` and `bought_for` line ("sold by <shop>, bought for you by tafs") as
  sent. Say who charged (`charged_by`) and the statement name (`statement_name`). Route returns to the seller first
  (`returns_to`) and disputes to the card's issuer (`disputes_to`). When the order's `seller` is null, say
  "The shop didn't state who sells this" (`commerce.seller_unstated`), never a guessed name.
- **Keep the states apart,** as KIFF does: `state` (the case), `payment`, `order_state` (the shop's confirmation)
  and `reconciliation`. An authorization never means ordered, and the app never decides a case is finished.
- **An order id never authorizes by itself:** the order is read with the person's session (`rules.order_readers`).

Fixture: `orders.json`.

## 13. Searching from a photo

- **Do:** offer a photo search only if the person turned it on, with the first-use line that the photo is used once
  and not kept. Scale it down before sending. It's uploaded once to tafs cloud and deleted after the search.
- **Do:** when the photo is unclear, ask what to look for, as the fixture's `unclear` does; don't search on a
  guess. `photo_note` is the "used once, not kept" line.
- **Never:** keep the photo.

Fixture: `photo-search.json`.

## 14. Testing

- **Do:** test mode searches real shops and stops before payment. Every test-mode purchase ends with the `test_mode`
  refusal, and nothing is paid.
- **Do:** build and test every screen on the fixtures: placed, failed and late outcomes, every refusal, and the same
  screens in Japan (JPY, no minor digits) and in Arabic (right to left) in `regions.json`.

## Your Chrome

Results read in the person's own signed-in Chrome (`source: your_chrome`) may carry their personal data. They stay
in that person's account, are never shared or used to rank for others, and are logged by host and count only
(`rules.your_chrome`).
