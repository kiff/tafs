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

`search`, `event` (`shop_line`, `product`, `late` or `done`), `product` with its `terms`, `cart`, `checkout`, `order`,
`refusal` and `next_step`. Each field's type and enum is in the contract. The rules the test keeps:

- **Money** is an integer in minor units beside an ISO 4217 code. Currencies with three minor digits are refused in v1.
- **Shop lines** end honestly: `none` only for a shop that answered with nothing, never for one that timed out or was
  stopped. A bot check is `stopped`, final, and offers the person's own Chrome; it is never retried.
- **Cards** keep their `rank` once shown. A late find has no rank and names the card it beats and that card's price.
- **Links** are the shop's own address; the app names the domain and the full address before opening.
- **A cart** is one shop and one currency; its total is lines plus delivery minus discounts. Until the shop signs, it's
  an estimate with no hash, no maximum and no Approve. Signed, `hash` is the KIFF case digest and `max_hold_minor` the
  case's `price.max`; it expires within 15 minutes.
- **A checkout** carries KIFF's approval words and their SHA-256 (RFC 8785), bound to the priced cart's digest and total.
- **An order** uses KIFF's case, money and order states exactly as `contracts/purchase.json` lists them; the app draws
  its `words` and `timeline` and derives nothing.
- **A refusal** is acted on by `code`, never `words`: `shop_bot_check`, `total_changed`, `over_card_limit`,
  `approval_expired`, `pay_not_described`, `out_of_stock`, `payment_unknown`, `test_mode`. While money is `unknown`,
  nothing is bought again.

## The fixtures

All marked `example_data: true`, with made-up shops on `.example` domains.

| File | Screen |
|---|---|
| `search-shop-lines.json` | Search with shop lines: searching, found, slow, stopped by a bot check, timed out, none |
| `results-cards.json` | Results as three numbered cards |
| `late-lower-price.json` | A late lower price, and a late find that beats nothing |
| `product-detail.json` | Product detail, and the ask-first link sheet |
| `cart-estimate.json`, `cart-priced.json` | The cart while pricing, then signed |
| `approval.json` | Approve with fingerprint |
| `orders.json` | Every case state, with refunded and disputed money |
| `refusals.json` | One refusal per code |
| `photo-search.json` | Search from a photo, and the question when it's unclear |
