import { z } from "zod";

/**
 * The session's status:
 *
 * - `OPEN` until the buyer pays.
 * - `PROCESSING` while a bank charge is confirmed: it becomes `PAID`, or goes
 *   back to `OPEN` (`EXPIRED` if past `expiresAt`) when the bank rejects it.
 * - `PAID`, `EXPIRED` and `CANCELED` are final.
 * - `FAILED` is reserved and not used today.
 */
export const checkoutSessionStatusSchema = z.enum([
  "OPEN",
  "PROCESSING",
  "PAID",
  "FAILED",
  "EXPIRED",
  "CANCELED",
]);

export type CheckoutSessionStatus = z.infer<typeof checkoutSessionStatusSchema>;

/** The currencies a session can be created in. */
export const checkoutCurrencySchema = z.enum(["VES", "USD", "EUR"]);

export type CheckoutCurrency = z.infer<typeof checkoutCurrencySchema>;

/**
 * A fee on a session's order: its IVA (`IVA`), the IGTF of a payment in
 * foreign currency (`IGTF`) and a processing fee the buyer paid
 * (`PROCESSING_FEE`).
 */
export const checkoutFeeTypeSchema = z.enum(["IGTF", "IVA", "PROCESSING_FEE"]);

export type CheckoutFeeType = z.infer<typeof checkoutFeeTypeSchema>;

/** How a payment applied to a session's order was made. */
export const checkoutPaymentMethodSchema = z.enum([
  "BANK_TRANSFER",
  "ZELLE",
  "C2P",
  "IMMEDIATE_DEBIT",
  "P2P",
  "CASH",
  "POS",
  "CUSTOMER_CREDIT",
  "STRIPE_ACH",
  "STRIPE_CARD",
  "DEBIT_CARD",
  "PAYROLL",
  "BINANCE_PAY",
  "LEDGER_FEE",
]);

export type CheckoutPaymentMethod = z.infer<typeof checkoutPaymentMethodSchema>;

/** A JSON value, as `metadata` accepts it. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * A line's IVA as a session answers it, when `automaticTax.enabled` is
 * `false`. `amount` is the line's share of the order's IVA at `rate`: the IVA
 * is kept per rate, and shared back over the lines at that rate, a leftover
 * cent going to the line whose share was cut the most. The shares of a rate
 * always add up to its entry in `ivaBreakdown`.
 */
export const checkoutItemTaxSchema = z.object({
  type: z.literal("IVA"),
  /** The rate: `0.16`, `0.08`. A whole percent on new sessions. */
  rate: z.number(),
  /** The line's share of the IVA at `rate`. */
  amount: z.number(),
});

export type CheckoutItemTax = z.infer<typeof checkoutItemTaxSchema>;

/**
 * The IVA you send for a whole line, for a session with
 * `automaticTax.enabled: false`. Send `amount` on every taxed line or on none;
 * a session that mixes them is refused with a 400.
 */
export type CheckoutItemTaxInput = {
  type: "IVA";
  /**
   * The rate: `0.08`, `0.16` or `0.31`. Any other, like `0.12` or `0.075`,
   * is refused with a 400.
   */
  rate: number;
  /**
   * The line's IVA, at most 2 decimal places, within `0.02` of `rate` ×
   * `amount` × `quantity`; further off is refused with a 400. Sent: the
   * session charges the sum of your amounts per rate, to the cent. Left out:
   * UnoPago computes the IVA per rate, `rate` × the rate's base, rounded once.
   */
  amount?: number;
};

/**
 * The unit a line's `quantity` is in, when its product has one — `null` for
 * a product with no unit set, and absent on an API from before this field
 * existed.
 */
export const checkoutSessionItemUnitSchema = z
  .object({
    name: z.string(),
    category: z.enum(["COUNT", "WEIGHT", "VOLUME", "LENGTH"]),
    fiscalCode: z.string().nullable(),
  })
  .nullable();

/** One line as the session froze it. */
export const checkoutSessionItemSchema = z.object({
  /** The catalogue product the line was created from, if any. */
  productId: z.string().nullable(),
  description: z.string(),
  quantity: z.number().positive(),
  /** The net unit price, in `currency`. */
  amount: z.number(),
  /** Whether the line is exempt from IVA. */
  exento: z.boolean(),
  /**
   * What the line's own discount takes off it, in `currency`; 0 when it has
   * none. An API from before it existed does not send it: read as 0.
   */
  discount: z.number().default(0),
  /**
   * The line's IVA when `automaticTax.enabled` is `false`: the rate you sent,
   * and the line's share of the IVA at that rate (see `CheckoutItemTax`).
   * Always empty when UnoPago computes it.
   */
  taxes: z.array(checkoutItemTaxSchema),
  unit: checkoutSessionItemUnitSchema.optional(),
});

export type CheckoutSessionItem = z.infer<typeof checkoutSessionItemSchema>;

/** A vendor's part of a session's order. */
export type CheckoutSessionSplit = {
  /** The vendor's id. */
  vendor: string;
  /** Your own id for the vendor, when it has one. */
  externalId: string | null;
  /** The vendor's part of the order, in the session's `currency`. */
  amount: number;
  /**
   * The same part in bolívares, at the rate of the payment that paid the
   * session: what UnoPago pays the vendor. `null` until the session is `PAID`.
   */
  amountVes: number | null;
};

/** A discount on the whole order, not on one line. */
export type CheckoutSessionDiscount = {
  description: string;
  /** What it takes off the order, in the session's `currency`. */
  amount: number;
};

/** A fee on the order, per IVA rate or per type. */
export type CheckoutSessionFee = {
  type: CheckoutFeeType;
  /** Its rate: `0.16` for IVA, `0.03` for IGTF. */
  rate: number;
  /** The amount the rate applies to, in the session's `currency`. */
  rateBase: number;
  /** The fee, in the session's `currency`. */
  amount: number;
};

/** A payment applied to the session's order. */
export type CheckoutSessionPayment = {
  /** The payment's id, as `payment_received` carries it. */
  id: string;
  method: CheckoutPaymentMethod;
  /** What the payment took, in its own `currency`. */
  amount: number;
  /** The payment's own currency, which can differ from the session's. */
  currency: CheckoutCurrency;
  /** The day of the payment, ISO 8601. */
  transactionDate: string;
  /** The bank's or Binance's reference, when it has one. */
  referenceCode: string | null;
  /**
   * What it paid of this order, in the session's `currency`, the fees it
   * added (an IGTF) included. The payments' `amountApplied` add up to `total`
   * less `balance`.
   */
  amountApplied: number;
  /**
   * The rate the payment was applied to this order at. When the payment or
   * the session is in `VES`, bolívares per unit of the other currency: the BCV
   * rate, as the session's `exchangeRate` (365 for Bs 10,950 paid on a $30
   * order). Between `USD` and `EUR`, units of the session's `currency` per one
   * of the payment's. Converting `amount` with it (divided for a payment in
   * `VES`, multiplied otherwise) gives `amountApplied` when the payment paid
   * only this order and added no fee. `null` when the payment is in the
   * session's `currency`.
   */
  exchangeRate: number | null;
  /**
   * The date of the BCV publication `exchangeRate` comes from, ISO 8601, or
   * the payment's day in UTC when no publication backs it (a rate of 1
   * between dollars and euros on an order priced at reference). `null` when
   * `exchangeRate` is.
   */
  exchangeRateDate: string | null;
};

/** A platform's fee on its connected account's session. */
export type CheckoutSessionApplicationFee = {
  /** The platform's fee, in the session's `currency`. */
  amount: number;
  /**
   * The same fee in bolívares, at the rate of the payment that paid the
   * session: what UnoPago pays the platform. `null` until the session is
   * `PAID`.
   */
  amountVes: number | null;
};

/**
 * A session's own look in the checkout. Each field left out keeps what your
 * account set in its "Tema" settings.
 */
export type CheckoutAppearance = {
  /** Light or dark surfaces. */
  mode?: "light" | "dark";
  /** The primary colour, `#RRGGBB`. */
  colorPrimary?: string;
  /**
   * How much the surfaces around the colour are tinted, an integer from 0 to
   * 100. With `lightness`, the console's presets are Neutro (0/98), Suave
   * (30/97) and Intenso (60/95).
   */
  saturation?: number;
  /** How light the surfaces are, an integer from 0 to 100. See `saturation`. */
  lightness?: number;
  /** The corners, from `square` to `rounded`. */
  borderStyle?: "square" | "soft" | "medium" | "rounded";
  /** Shows "Pagando a" and your name in the embedded checkout; `true` unless your account turned it off. */
  showMerchantName?: boolean;
  /** Shows the total in the embedded checkout's header; `true` unless your account turned it off. The pay button always shows the amount. */
  showTotal?: boolean;
};

export const checkoutAppearanceSchema = z.object({
  mode: z.enum(["light", "dark"]).optional(),
  colorPrimary: z.string().optional(),
  saturation: z.number().optional(),
  lightness: z.number().optional(),
  borderStyle: z.enum(["square", "soft", "medium", "rounded"]).optional(),
  showMerchantName: z.boolean().optional(),
  showTotal: z.boolean().optional(),
}) satisfies z.ZodType<CheckoutAppearance>;

/**
 * The session fields both the REST endpoints and the `checkout_session_*`
 * webhook payloads carry. Dates are ISO 8601 strings on the wire; amounts are
 * decimal numbers in the currency's main unit (`25.5` is 25.50).
 */
export type CheckoutSessionBase = {
  /** The session id. */
  id: string;
  /** Your id for this session, when one was sent. */
  externalId: string | null;
  /** The session's status. See {@link CheckoutSessionStatus}. */
  status: CheckoutSessionStatus;
  /**
   * Whether UnoPago computed the IVA from your account's settings. `false`
   * when the session was created with your own IVA per line: see
   * `items[].taxes`.
   */
  automaticTax: { enabled: boolean };
  /**
   * What is sold. A product line carries its product's price and `exento` as
   * they were when the session was created: a later change to the product
   * never reaches it. Without `automaticTax`, a line without `taxes` is
   * `exento: true`.
   */
  items: CheckoutSessionItem[];
  /** The items' net total, before discounts and IVA. */
  subtotal: number;
  /**
   * Everything the order costs, in `currency`: `subtotal`, less the
   * discounts (each line's `discount` and `discounts`), plus every entry of
   * `fees`. It grows when a payment adds a fee: a $25 order paid with a
   * Binance Pay of 25.75 ends at 25.75. To check the order against yours,
   * compare `subtotal` and read `fees`, not `total`.
   */
  total: number;
  /**
   * What is still owed, in `currency`: `total` less what the `payments`
   * applied, never below 0, whatever the `status`: read `status` to know
   * whether it can still be paid. While the session is `OPEN`, the bolívares
   * left to pay are `balance` times `exchangeRate`, rounded to 2 decimals
   * (`balance` itself for `VES`).
   */
  balance: number;
  /**
   * The order's own discounts that apply: one you add to the order after a
   * first payment, or the difference a payment closed within your payment
   * tolerance. A line's own discount is on the line. Empty when there are
   * none.
   */
  discounts: CheckoutSessionDiscount[];
  /**
   * Every fee on the order: its IVA, one per rate, and the fees a payment
   * added, one per type. Empty when there are none. Replaces `ivaRate`,
   * `ivaAmount` and `ivaBreakdown`.
   */
  fees: CheckoutSessionFee[];
  /**
   * The payments applied to the session's order, oldest first: one per part
   * of a session paid in parts, and a payment recorded into the order outside
   * the checkout too. Empty until a first payment.
   */
  payments: CheckoutSessionPayment[];
  /**
   * @deprecated Use the `IVA` entries of `fees`.
   *
   * The general IVA rate (`0.16`) when the session carries IVA: a product
   * line is taxed at its product's own rate, which may be another one, and
   * every other non-`exento` line at this one. `null` when the account applies
   * none. Without
   * `automaticTax`, the rate your lines' `taxes` share, or `null` when no line
   * has any or they use more than one: `ivaBreakdown` lists them.
   */
  ivaRate: number | null;
  /**
   * @deprecated Use the `IVA` entries of `fees`.
   *
   * The IVA the buyer pays: `ivaRate` on the non-`exento` items, or without
   * `automaticTax`, per rate, the sum of the `taxes[].amount` you sent, or
   * `rate` × the rate's base when you sent none.
   */
  ivaAmount: number;
  /**
   * @deprecated Use the `IVA` entries of `fees`, which carry the same rows.
   *
   * `ivaAmount` per rate, each with its taxable base, highest rate first.
   * Empty when no IVA applies.
   */
  ivaBreakdown: { rate: number; rateBase: number; amount: number }[];
  /**
   * @deprecated Use `total`, which also counts the fees a payment adds.
   *
   * What the buyer pays, in `currency`: `subtotal + ivaAmount`, less any
   * discount you add to the order after a first payment.
   */
  amount: number;
  /** The session's currency. */
  currency: CheckoutCurrency;
  /**
   * @deprecated Will be removed. While the session is `OPEN`, compute it
   * instead: `balance` times `exchangeRate`, rounded to 2 decimals (`balance`
   * itself for `VES`); on a partly paid session the result can differ by
   * cents from what the checkout charges. What each payment charged is on the
   * payment: see `payments`.
   *
   * What the buyer pays in bolívares: `amount` times the rate it was quoted
   * at, which `exchangeRate` shows only while the session is `OPEN` or
   * `PROCESSING`. While the session is `OPEN` it follows today's BCV rate, so
   * read it again rather than keeping the value from create. Once a payment
   * claims the session it is what that payment charges; once it closes it
   * stays at the rate of the day it closed. Equal to `amount` for `VES`.
   */
  amountVes: number;
  /**
   * Bolívares per unit of `currency`: the rate the session is being charged
   * at. While it is `OPEN`, the rate a payment made now is charged at; while
   * it is `PROCESSING`, the rate of the charge in flight. `null` for `VES`,
   * and `null` once the session is final (`PAID`, `EXPIRED`, `CANCELED`,
   * `FAILED`): a session paid in parts has no single rate. Each payment's
   * rate is its `exchangeRate` in `payments`.
   */
  exchangeRate: number | null;
  /**
   * The BCV rate's date, ISO 8601. `null` for `VES`, and `null` once the
   * session is final, as `exchangeRate`.
   */
  exchangeRateDate: string | null;
  /**
   * @deprecated Use `balance`: what was paid is `total` less `balance`, which
   * also counts the fees each payment added, and each payment is in
   * `payments`.
   *
   * What the session has been paid so far, in `currency`, on `amount` (fees
   * not included). A session can be paid in parts; a payment recorded into its
   * invoice outside the checkout counts too, and a canceled session still
   * counts what it was paid.
   */
  amountPaid: number;
  /**
   * @deprecated Use `balance`.
   *
   * `amount` minus `amountPaid`, never below 0, whatever the `status`: read
   * `status` to know whether it can still be paid.
   */
  amountRemaining: number;
  /**
   * @deprecated Use `payments`, whose `id`s these are.
   *
   * The payments applied to the session's order, oldest first, the ids
   * `payment_received` carries: one per part of a session paid in parts, and
   * a payment recorded into its order outside the checkout too. Empty until a
   * first payment.
   */
  paymentIds: string[];
  /**
   * The parts of the order owed to vendors: the `splits` the session was
   * created with, in no particular order. Empty for a session without them.
   */
  splits: CheckoutSessionSplit[];
  /**
   * The fee a platform charges on its connected account's session: the
   * `applicationFeeAmount` it was created with. `null` for a session without
   * one.
   */
  applicationFee: CheckoutSessionApplicationFee | null;
  /** A reference shown to the buyer, when one was sent. */
  reference: string | null;
  /** A description shown to the buyer, when one was sent. */
  description: string | null;
  /** The buyer's name, when one was sent. */
  buyerName: string | null;
  /** The buyer's email, when one was sent. */
  buyerEmail: string | null;
  /** When the buyer paid, ISO 8601. `null` until the session is `PAID`. */
  paidAt: string | null;
  /** When the session expires and can no longer be paid, ISO 8601. */
  expiresAt: string;
  /** Creation time, ISO 8601. */
  createdAt: string;
  /** Last update time, ISO 8601. */
  updatedAt: string;
};

export const checkoutSessionBaseSchema = z.object({
  id: z.string(),
  externalId: z.string().nullable(),
  status: checkoutSessionStatusSchema,
  automaticTax: z.object({ enabled: z.boolean() }),
  items: z.array(checkoutSessionItemSchema),
  subtotal: z.number(),
  total: z.number(),
  balance: z.number(),
  // An API or a webhook from before these lists existed does not send them:
  // read as none, so this version works against both.
  discounts: z
    .array(z.object({ description: z.string(), amount: z.number() }))
    .default([]),
  fees: z
    .array(
      z.object({
        type: checkoutFeeTypeSchema,
        rate: z.number(),
        rateBase: z.number(),
        amount: z.number(),
      }),
    )
    .default([]),
  payments: z
    .array(
      z.object({
        id: z.string(),
        method: checkoutPaymentMethodSchema,
        amount: z.number(),
        currency: checkoutCurrencySchema,
        transactionDate: z.iso.datetime(),
        referenceCode: z.string().nullable(),
        amountApplied: z.number(),
        exchangeRate: z.number().nullable(),
        exchangeRateDate: z.iso.datetime().nullable(),
      }),
    )
    .default([]),
  ivaRate: z.number().nullable(),
  ivaAmount: z.number(),
  ivaBreakdown: z.array(
    z.object({
      rate: z.number(),
      rateBase: z.number(),
      amount: z.number(),
    }),
  ),
  amount: z.number(),
  currency: checkoutCurrencySchema,
  amountVes: z.number(),
  exchangeRate: z.number().nullable(),
  exchangeRateDate: z.iso.datetime().nullable(),
  amountPaid: z.number(),
  amountRemaining: z.number(),
  // An API from before `paymentIds` was on the session does not send it: read
  // as none, so this version works against both.
  paymentIds: z.array(z.string()).default([]),
  // An API or a webhook from before `splits` existed does not send it: read
  // as none, so this version works against both.
  splits: z
    .array(
      z.object({
        vendor: z.string(),
        externalId: z.string().nullable(),
        amount: z.number(),
        amountVes: z.number().nullable(),
      }),
    )
    .default([]),
  // Likewise from before `applicationFeeAmount`: read as no fee.
  applicationFee: z
    .object({ amount: z.number(), amountVes: z.number().nullable() })
    .nullable()
    .default(null),
  reference: z.string().nullable(),
  description: z.string().nullable(),
  buyerName: z.string().nullable(),
  buyerEmail: z.string().nullable(),
  paidAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
}) satisfies z.ZodType<CheckoutSessionBase>;

/**
 * The session as the REST endpoints return it: the common fields plus the two
 * token-derived URLs.
 */
export type CheckoutSession = CheckoutSessionBase & {
  /**
   * The hosted checkout page. Send the buyer here, or use `iframeUrl` to embed
   * the form on your site.
   */
  url: string;
  /**
   * A form-only version of the checkout, for an `<iframe>` on one of the
   * origins sent in `iframeAllowedOrigins`. `null` when the session has no
   * allowlist. The URL is signed: don't change it.
   */
  iframeUrl: string | null;
  /** The `appearance` the session was created with; `null` without one. */
  appearance: CheckoutAppearance | null;
};

export const checkoutSessionSchema = checkoutSessionBaseSchema.extend({
  url: z.url(),
  iframeUrl: z.url().nullable(),
  // An API from before `appearance` existed does not send it: read as none.
  appearance: checkoutAppearanceSchema.nullable().default(null),
}) satisfies z.ZodType<CheckoutSession>;

/** One line a `create` call sends. The server prices it; the total is never an input. */
export type CheckoutSessionItemInput = {
  /**
   * The line's description. Required when the line has no `productId`; a line
   * with one takes the product's description when this is left out.
   */
  description?: string;
  /** A catalogue product. Its price and `exento` are taken when left out. */
  productId?: string;
  /** How many units. */
  quantity: number;
  /**
   * The net unit price, in `currency`. Required when the line has no
   * `productId`.
   */
  amount?: number;
  /**
   * Whether the line is exempt from IVA. Only accepted with `automaticTax`
   * left out or enabled.
   */
  exento?: boolean;
  /**
   * The IVA for the line, for a session with `automaticTax.enabled: false`.
   * At most one entry; a line without it is exempt.
   */
  taxes?: CheckoutItemTaxInput[];
};

/** The body of `checkoutSessions.create`. */
export type CheckoutSessionCreateInput = {
  /**
   * Your id for this session. Sending the same `externalId` again returns the
   * existing session instead of creating another; with different items (a
   * line's IVA `rate` included, and the IVA per rate), `automaticTax`,
   * currency, iframe origins, `appearance`, `splits` or `applicationFeeAmount`
   * it is refused with `409 CONFLICT`. How the IVA of a rate is split over its lines is not
   * compared. Once a payment has issued the session's order, its items and
   * IVA are no longer compared, since staff may have edited the order.
   */
  externalId?: string;
  /**
   * A `USD` or `EUR` total is converted to bolívares at the day's BCV rate;
   * the buyer always pays in bolívares.
   */
  currency: CheckoutCurrency;
  /**
   * Who computes the IVA. Left out or `true`: UnoPago adds IVA to the
   * non-`exento` lines, a product line at its product's rate and any other at
   * 16 %. `false`: you send each line's IVA in
   * `items[].taxes`, and the order can't be fiscally printed or emitted.
   */
  automaticTax?: { enabled: boolean };
  /** What is sold. */
  items: CheckoutSessionItemInput[];
  /** Shown to the buyer on the checkout page. */
  reference?: string;
  /** Shown to the buyer on the checkout page. */
  description?: string;
  /** Prefills the payment form. */
  buyerName?: string;
  /** Prefills the payment form. */
  buyerEmail?: string;
  /** The buyer's cédula or RIF (e.g. `V12345678`); prefills the payment form. */
  buyerNationalId?: string;
  /** The phone affiliated to the buyer's bank; prefills the payment form. */
  buyerPhoneNumber?: string;
  /** The buyer's bank code (e.g. `0105`); prefills the payment form. */
  buyerBankCode?: string;
  /** Your own data, stored with the session. */
  metadata?: Record<string, JsonValue>;
  /** Where the buyer is sent after paying. */
  successUrl?: string;
  /** The checkout page's way back whenever the session isn't `PAID`. */
  cancelUrl?: string;
  /**
   * The origins allowed to frame `iframeUrl`, e.g. `https://shop.example.com`.
   * Exact origins only (scheme + host + optional port), at most 10. Send it and
   * the response carries a signed `iframeUrl`.
   */
  iframeAllowedOrigins?: string[];
  /**
   * The session's own look in the checkout, over your account's. Unknown keys
   * are refused with a 400. Part of the idempotent `externalId` check.
   */
  appearance?: CheckoutAppearance;
  /**
   * The parts of the order you owe to vendors, each an `amount` in `currency`
   * for a `vendor` id. Up to 10, each vendor once. UnoPago pays every vendor
   * its part and you keep the rest, paying UnoPago's fee on the whole charge.
   * A session with `splits` is paid by C2P or immediate debit only, in one
   * payment; the buyer is shown nothing about them.
   */
  splits?: { vendor: string; amount: number }[];
  /**
   * Your fee as a platform on this order, in `currency`: at least `0.01`, at
   * most 2 decimals. Only on a connected account's session, created with your
   * key and `UnoPago-Account`; on any other it is refused with a 400. The
   * connected account pays it out of its part, and UnoPago pays it to you in
   * your own payout. A session with a fee is paid by C2P or immediate debit
   * only, in one payment; the buyer is shown nothing about it.
   */
  applicationFeeAmount?: number;
  /**
   * Minutes until the session expires. An integer from 5 to 1,440; defaults to
   * 30.
   */
  expiresInMinutes?: number;
};

/** The query of `checkoutSessions.list`. */
export type CheckoutSessionListInput = {
  /** Only sessions in this status. */
  status?: CheckoutSessionStatus;
  /** The page, from 1. Defaults to 1. */
  page?: number;
  /** The page size. Defaults to 25, at most 100. */
  pageSize?: number;
};

/** One page of sessions. */
export type CheckoutSessionList = {
  results: CheckoutSession[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export const checkoutSessionListSchema = z.object({
  results: z.array(checkoutSessionSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  totalPages: z.number().int(),
}) satisfies z.ZodType<CheckoutSessionList>;
