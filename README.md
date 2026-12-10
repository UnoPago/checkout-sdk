# @unopago/checkout-sdk

A typed client for UnoPago Checkout: the four `/v1/checkout-sessions` REST
endpoints, the embeddable iframe, and the `checkout_session_*` webhook
signature.

The package has three independent entry points, so a runtime only pulls in
what it needs:

| Entry point                      | Runtime       | Wraps                                                       |
| -------------------------------- | ------------- | ----------------------------------------------------------- |
| `@unopago/checkout-sdk`          | Node (server) | `POST/GET /v1/checkout-sessions`, `GET` list, `POST` cancel |
| `@unopago/checkout-sdk/embed`    | Browser       | Mounting the iframe and the typed `postMessage` events      |
| `@unopago/checkout-sdk/webhooks` | Node (server) | `checkout_session_*` signature verification and payloads    |

## Install

```bash
npm install @unopago/checkout-sdk
```

It needs Node.js 20.19 or later on 20.x, or 22.12 or later; `/embed` runs in
the browser. It is an ES module that `require()` can also load on those
versions, and it ships its own TypeScript types. Changes are listed in
[CHANGELOG.md](./CHANGELOG.md).

## REST client

```ts
import { CheckoutClient } from "@unopago/checkout-sdk";

const apiKey = process.env.UNOPAGO_API_KEY;
if (!apiKey) throw new Error("UNOPAGO_API_KEY is not set");

const checkout = new CheckoutClient({ apiKey });

const session = await checkout.checkoutSessions.create({
  currency: "USD",
  items: [{ description: "Tuition", quantity: 1, amount: 25 }],
  externalId: "ORD-10293",
});

await checkout.checkoutSessions.get(session.id);
await checkout.checkoutSessions.list({ status: "PAID", page: 1 });
await checkout.checkoutSessions.cancel(session.id);
```

To pay vendors a part of the order, send `splits` (each an `amount` in the
session's `currency` for one of your vendors' ids; up to 10, each vendor once):

```ts
await checkout.checkoutSessions.create({
  currency: "USD",
  items: [{ description: "Combo 3", quantity: 1, amount: 12 }],
  splits: [{ vendor: "cm9x2k4q80001s6v1h3d7e2ab", amount: 9 }],
});
```

UnoPago pays each vendor its part and you keep the rest, paying UnoPago's fee
on the whole charge. A session with `splits` is paid by C2P or immediate debit
only, in one payment. Every session carries its `splits` back (empty when it
has none), each with the vendor's `externalId` and, once the session is `PAID`,
its `amountVes`: the bolívares UnoPago pays that vendor.

A platform acts for one of its connected accounts by passing the account's id
as `account`, in the last argument of any call. The SDK sends it as the
`UnoPago-Account` header, next to your own key:

```ts
const account = "cm3r42k8x0001ab12cd34ef56";

const order = await checkout.checkoutSessions.create(
  {
    currency: "VES",
    items: [{ description: "Combo 3", quantity: 1, amount: 480 }],
    applicationFeeAmount: 40,
  },
  { account },
);
await checkout.checkoutSessions.get(order.id, { account });
await checkout.checkoutSessions.list({ status: "PAID" }, { account });
```

Without `account`, a call acts on your own account. A session created as a
connected account is that account's: read or cancel it with the same
`account`.

On a connected account's session, `applicationFeeAmount` is your fee as the
platform, in the session's `currency`. The connected account pays it out of its
part, and UnoPago pays it to you in your own payout. A session with a fee is
paid by C2P or immediate debit only, in one payment. Every session carries its
`applicationFee` back (`null` when it has none), with its `amountVes` once the
session is `PAID`: the bolívares UnoPago pays you.

`CheckoutClientOptions`:

- `apiKey` (required): an API key from the console, under **Configuración →
  Llaves de API**.
- `baseUrl`: defaults to `https://api.unopago.com`; override it for staging or
  local development.
- `fetch`: defaults to the global `fetch`; inject one for tests or a custom
  runtime.

Responses are parsed with the SDK's own schemas, so a field the API removes or
retypes surfaces as a `ZodError` at the call site. A field the API adds is
stripped rather than exposed, so it does not reach the caller until the SDK's
types cover it.

### Errors

A non-2xx answer throws `CheckoutApiError`:

```ts
import { CheckoutApiError } from "@unopago/checkout-sdk";

try {
  await checkout.checkoutSessions.cancel(session.id);
} catch (error) {
  if (error instanceof CheckoutApiError) {
    error.status; // 409
    error.code; // "CONFLICT"
    error.message; // the API's Spanish copy
    error.errorCode; // "CHARGE_REJECTED", when the API sent data.errorCode
    error.issues?.[0]?.message; // field-level copy on a validation error
  }
}
```

`message` is the Spanish copy meant for the end user when the refusal is a
business rule; on a validation error it is the first `issues[].message`. A
network failure — no response at all — throws the underlying `fetch` error
unwrapped. The SDK does not retry, including on `429` or `5xx`: that is the
caller's decision.

## Embed helper

```ts
import { mountCheckoutEmbed } from "@unopago/checkout-sdk/embed";

const container = document.getElementById("checkout");
if (!container) throw new Error("missing #checkout");
if (!session.iframeUrl) {
  throw new Error("create the session with iframeAllowedOrigins");
}

const embed = mountCheckoutEmbed(container, {
  iframeUrl: session.iframeUrl, // from checkoutSessions.create(), server-side
  onReady: () => {},
  onSuccess: () => {
    // UX only — confirm server-side via the paid webhook or GET before fulfilling
  },
  onExpired: () => {
    // the session can no longer be paid: close the modal or create a new one
  },
  onCanceled: () => {},
});

// later
embed.unmount();
```

The helper:

1. Creates the `<iframe>` with `referrerpolicy="no-referrer"`, a sandbox that
   allows forms, scripts and the checkout's own origin, `width: 100%` and no
   border.
2. Attaches one `message` listener **before** the URL loads and trusts a message
   only when its `origin` is the iframe's origin, its `source` is the iframe
   itself, and it carries `source: "unopago-checkout"`.
3. Applies `resize` messages to the iframe's height automatically; `onResize`
   is there for callers with their own layout needs.
4. `unmount()` removes both the listener and the element, so an embed does not
   leak a listener.

The signed `iframeUrl` lives only in the helper's closure and in the iframe's
`src`. It is not removed from `src` — the checkout app has no database and
needs the signed payload there — so keep session TTLs short and don't log the
URL. `success` is a UI signal, never proof of payment.

`onExpired` and `onCanceled` tell the page that the session it shows is
`EXPIRED` or `CANCELED`, including when the iframe opens on a session that
already was. The checkout calls them when it reads the session and finds it
closed — when it loads, when the buyer returns to the tab, or when they try to
pay — not at the instant the status changes, so they can arrive late. Use them
to close a modal or offer a retry; on your server, rely on the
`checkout_session_expired` and `checkout_session_canceled` webhooks.

## Appearance

The checkout paints with your account's "Tema" settings. Send `appearance` to
change them for one session; each field left out keeps your account's:

```ts
const session = await checkout.checkoutSessions.create({
  currency: "USD",
  items: [{ description: "Tuition", quantity: 1, amount: 25 }],
  iframeAllowedOrigins: ["https://shop.example.com"],
  appearance: {
    mode: "dark",
    colorPrimary: "#0a7d4f",
    saturation: 30, // 0–100
    lightness: 97, // 0–100
    borderStyle: "rounded", // "square" | "soft" | "medium" | "rounded"
    showMerchantName: false, // the embedded checkout only
    showTotal: false, // the embedded checkout only
  },
});
```

`saturation` and `lightness` set how much the surfaces around `colorPrimary`
are tinted. The console's presets are a good start: Neutro (`0`/`98`), Suave
(`30`/`97`) and Intenso (`60`/`95`).
`showMerchantName` and `showTotal` show "Pagando a" with your name and the
total in the embedded checkout's header, and are `true` unless your account's
settings turned them off. With `showTotal: false` the pay button still shows the
amount; the hosted page always shows both. Unknown keys are refused with a
`400`, and the session returns what it was created with as `appearance`
(`null` without one).

## Webhook verification

```ts
import { verifyCheckoutWebhookSignature } from "@unopago/checkout-sdk/webhooks";

const secret = process.env.UNOPAGO_WEBHOOK_SECRET;
if (!secret) throw new Error("UNOPAGO_WEBHOOK_SECRET is not set");

app.post("/webhooks/unopago", express.raw({ type: "*/*" }), (req, res) => {
  let event: ReturnType<typeof verifyCheckoutWebhookSignature>;
  try {
    event = verifyCheckoutWebhookSignature({
      payload: req.body, // Buffer | string — the RAW body, before JSON.parse
      header: req.header("Webhook-Signature") ?? "",
      secret,
    });
  } catch {
    // InvalidWebhookSignatureError, SyntaxError or ZodError: reject the POST.
    return res.sendStatus(400);
  }

  if (!event.known) {
    // A future event type: acknowledge it and ignore it.
    return res.sendStatus(200);
  }

  // event.livemode: false when the event comes from a test environment,
  // where no real money moves. true when a delivery does not carry it.
  switch (event.eventType) {
    case "checkout_session_partially_paid":
      // a part was paid; the rest is still owed: event.data.checkoutSession
      // .total, .balance (in its currency), .payments
      break;
    case "checkout_session_paid":
      // event.data.checkoutSession.externalId, .invoiceId, .payments, ...
      // event.account: the connected account it happened in, when a
      // platform's "Cuentas conectadas" endpoint receives it; else undefined.
      break;
    case "checkout_session_expired":
    case "checkout_session_canceled":
      break;
    case "settlement_completed":
      // event.data.settlement.netAmount, .paymentIds: UnoPago paid the account
      // .vendor: set ({ id, externalId }) when it paid one of your vendors
      // instead; .totalSplits: what of your own payout's payments was theirs.
      // If you split orders, check .vendor before counting netAmount as
      // yours. .applicationFees: on your own payout as a platform, the fees
      // your connected accounts' sales owed you ({ account, paymentId,
      // amount }), part of netAmount.
      break;
    case "settlement_failed":
      // the payout could not be completed (the bank refused it, or UnoPago
      // could not confirm it); the money stays owed
      break;
    case "settlement_canceled":
      // never paid: event.data.settlement.paymentIds move to a later payout
      break;
  }

  res.sendStatus(200);
});
```

The verifier:

- Parses `t=...,v1=...`, recomputes `HMAC-SHA256(secret, "<t>.<rawBody>")` in
  hex, compares with `timingSafeEqual`, and rejects a `t` more than
  `toleranceSeconds` (default 300) away from now, past or future, to block
  replay.
- Returns a parsed, typed event, not just a boolean. An event type this SDK
  version does not know comes back with `known: false` and `data: unknown`
  instead of throwing, so an old SDK version survives a new event.
- Throws `InvalidWebhookSignatureError` on a bad signature, a malformed header
  or a stale or future timestamp, a `SyntaxError` when the body is not JSON,
  and a `ZodError` when it does not match the documented envelope.

Fulfil on the event type, never on which fields are set:
`checkout_session_paid` is the fulfilment signal. A session can be paid in
parts: each checkout payment that leaves part to pay sends
`checkout_session_partially_paid`, and the payment that closes the session
sends `checkout_session_paid`. A payment you record into its invoice from the
panel sends no checkout event of its own, but it is in `payments` and lowers
`balance`, and if it closes the invoice the session turns `PAID`. All four
events carry the full session in the same shape: your `externalId`, `total`
and `balance` (in the session's currency), and `payments`, every payment
applied to it, oldest first. A canceled session that was paid in part keeps
its `payments`: that money stays as your customer's credit. `paymentId`,
`paymentIds`, `amountPaid`, `amountRemaining`, `amount`, `ivaRate`,
`ivaAmount`, `ivaBreakdown` and `amountVes` are deprecated (`@deprecated` in
the types) and will be removed: each one's note says what to read instead. The session is read when the event is sent, so
re-read it before acting if ordering matters; webhooks are notifications, not
state.

## Versioning

The package follows [semantic versioning](https://semver.org):

- **Patch:** fixes and documentation.
- **Minor:** new methods, entry points, optional request fields, webhook event
  types, and response fields the API already sends.
- **Major:** removing or renaming an export or field, narrowing a type, making
  a request field required, or raising the minimum Node.js version.

## Development

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```
