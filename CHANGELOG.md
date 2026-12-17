# @unopago/checkout-sdk

## 1.3.0

### Minor Changes

- Add `unit` to checkout session items, when the line's product is sold in one.

## 1.2.0

### Minor Changes

- Add `onExpired` and `onCanceled` to `mountCheckoutEmbed`, and the `expired` and `canceled` messages to `CheckoutEmbedMessage`: the checkout iframe now tells your page when the session it shows expired or was canceled, so you can close a modal or offer a retry. They are UI signals sent when the checkout next reads the session; keep relying on the `checkout_session_expired` and `checkout_session_canceled` webhooks on your server.
- Add `paymentIds` to checkout sessions: the payments applied to the session, oldest first, as the webhooks already carry them. A session's `amountVes` is deprecated and will be removed: while the session is `OPEN`, compute it as `amountRemaining` times `exchangeRate`. `exchangeRate` and `exchangeRateDate` are now the rate the session is being charged at: set while it is `OPEN` or `PROCESSING`, and `null` once it is final (`PAID`, `EXPIRED`, `CANCELED`, `FAILED`).
- Checkout sessions accept and return fractional line quantities.
- Add `total`, `balance`, `discounts`, `fees`, `payments` and `items[].discount` to checkout sessions and their webhooks, the order as an invoice shows it. Each payment carries the rate it was applied to the order at (`exchangeRate`, `exchangeRateDate`). Deprecate `amount`, `ivaRate`, `ivaAmount`, `ivaBreakdown`, `amountPaid`, `amountRemaining` and `paymentIds`: they keep their values until they are removed in a later major version.
- Add `livemode` to every webhook event: `false` when the event comes from a test environment, `true` otherwise. Deliveries without the field parse as `true`.

## 1.1.0

### Minor Changes

- Add `appearance` to checkout sessions: set one session's colour, surface saturation and lightness, corners, light or dark mode, and whether the embedded checkout shows your name and the total, over your account's settings. Sessions return it as `appearance`.
- With `automaticTax.enabled: false`, `taxes[].rate` must be `0.08`, `0.16` or `0.31` and a sent `taxes[].amount` within 0.02 of rate × the line's base, or the request gets a 400 that names the line, the amount sent and the one expected: a product split in two lines, one carrying the IVA of every unit and the other sent without `taxes`, is refused. `taxes[].amount` is now optional (request type `CheckoutItemTaxInput`), and the response's `items[].taxes[].amount` is the line's share of its rate's IVA. An expired session can now become paid: a bank payment the buyer started before it expired is applied to its order, and the session sends `checkout_session_paid` or `checkout_session_partially_paid` after `checkout_session_expired`. A product line keeps the price, `exento` and IVA rate it had when the session was created: the checkout page no longer re-prices it. `amount`, `amountPaid` and `amountRemaining` are read from the session's order, so a discount added to it after a first payment lowers `amount`. A webhook's `invoiceId` is set from the session's creation: it is the session's order, a `DRAFT` until its first payment, announced by `invoice_created` (usually with `customer: null`; read `status`) when the session is created, a store's once per checkout attempt; the first payment sends `invoice_updated` instead of `invoice_created`. `invoice_updated` carries `customerId` only: read the customer with `GET /v1/customers/{id}`. A draft whose session expires or is canceled gets no later event.
- Add `applicationFees` and `totalApplicationFees` to `settlement_*` webhook events: the fees a platform's connected accounts' sales owed it, in the payout that pays them.
- Add `applicationFeeAmount` to `checkoutSessions.create` and `applicationFee` to checkout sessions and their webhooks: a platform's fee on its connected account's session. `create` throws when the API ignored the fee.
- Add an `account` option to every `checkoutSessions` call (`create`, `get`, `list`, `cancel`): a platform passes one of its connected accounts' ids and the call acts on that account, sent as the `UnoPago-Account` header.

### Patch Changes

- Docs: `totalSplits` on a connected account's payout includes its platform's fee, and the README's webhook example names `applicationFees`.

## 1.0.1

### Patch Changes

- The package now includes `CHANGELOG.md`.

## 1.0.0

First public release.

- `@unopago/checkout-sdk`: `CheckoutClient` creates, reads, lists and cancels
  checkout sessions, with `splits` to pay vendors a part of an order, and
  throws `CheckoutApiError` on a non-2xx answer. The zod schemas it parses
  responses with are exported too.
- `@unopago/checkout-sdk/embed`: `mountCheckoutEmbed` mounts the checkout
  iframe and delivers its typed `ready`, `success` and `resize` messages.
- `@unopago/checkout-sdk/webhooks`: `verifyCheckoutWebhookSignature` checks a
  webhook's signature and timestamp and returns the typed event: the four
  `checkout_session_*` events and the three `settlement_*` events. An event
  type this version does not know comes back with `known: false` instead of
  throwing.
