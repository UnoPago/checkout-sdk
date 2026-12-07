import { z } from "zod";
import { checkoutSessionBaseSchema, type CheckoutSessionBase } from "./types";

/** Where UnoPago created the session. */
export const checkoutSessionProviderSchema = z.enum([
  "API",
  "SHOPIFY",
  "STOREFRONT",
]);

export type CheckoutSessionProvider = z.infer<
  typeof checkoutSessionProviderSchema
>;

/**
 * The session as a `checkout_session_*` webhook carries it: the REST session
 * without `url`, `iframeUrl` and `appearance`, plus the webhook-only fields.
 */
export type CheckoutSessionWebhookPayload = CheckoutSessionBase & {
  /** Where UnoPago created the session. */
  provider: CheckoutSessionProvider;
  /**
   * The session's order, written as a `DRAFT` when the session is created
   * (`invoice_created` announces it) and issued to the payer by its first
   * payment. `null` only for a session created before drafts, until its first
   * payment.
   */
  invoiceId: string | null;
  /**
   * The payments applied to its invoice, oldest first, the ids
   * `payment_received` carries: one per part of a session paid in parts, and
   * a payment recorded into its invoice outside the checkout too. Empty until
   * a first payment.
   */
  paymentIds: string[];
  /**
   * @deprecated Will be removed: use `paymentIds`. The payment that closed a
   * paid session, `null` until it is paid in full.
   */
  paymentId: string | null;
  /**
   * `true` when the session belongs to a test environment, where no real
   * money moves. Its events carry `livemode: false`.
   */
  test: boolean;
};

export const checkoutSessionWebhookPayloadSchema =
  checkoutSessionBaseSchema.extend({
    provider: checkoutSessionProviderSchema,
    invoiceId: z.string().nullable(),
    paymentIds: z.array(z.string()),
    paymentId: z.string().nullable(),
    test: z.boolean(),
  }) satisfies z.ZodType<CheckoutSessionWebhookPayload>;

const checkoutSessionWebhookDataSchema = z.object({
  checkoutSession: checkoutSessionWebhookPayloadSchema,
});

/**
 * The connected account an event happened in, on the webhooks a platform's
 * "Cuentas conectadas" endpoints receive. Absent on an account's own events.
 */
const connectedAccountSchema = z.string().optional();

/**
 * `false` when the event comes from a test environment, where no real money
 * moves. Deliveries from before the field existed are all live.
 */
const livemodeSchema = z.boolean().default(true);

/**
 * The envelope every UnoPago webhook shares. `createdAt` is ISO 8601. The
 * typed events below narrow `eventType` and `data`.
 */
export const checkoutWebhookEnvelopeSchema = z.object({
  id: z.string(),
  eventType: z.string(),
  account: connectedAccountSchema,
  livemode: livemodeSchema,
  createdAt: z.iso.datetime(),
  data: z.unknown(),
});

export type CheckoutWebhookEnvelope = z.infer<
  typeof checkoutWebhookEnvelopeSchema
>;

/** A session turned `PAID`: its last payment closed its invoice. */
export const checkoutSessionPaidEventSchema = z.object({
  id: z.string(),
  eventType: z.literal("checkout_session_paid"),
  account: connectedAccountSchema,
  livemode: livemodeSchema,
  createdAt: z.iso.datetime(),
  data: checkoutSessionWebhookDataSchema,
});

export type CheckoutSessionPaidEvent = z.infer<
  typeof checkoutSessionPaidEventSchema
>;

/**
 * A payment paid part of a session and left the rest to pay: one per such
 * payment, with the session still `OPEN`. The payment that closes it sends
 * `checkout_session_paid` instead. The session is read when the event is sent,
 * so a late delivery can already show it `PAID`: trust `eventType`.
 */
export const checkoutSessionPartiallyPaidEventSchema = z.object({
  id: z.string(),
  eventType: z.literal("checkout_session_partially_paid"),
  account: connectedAccountSchema,
  livemode: livemodeSchema,
  createdAt: z.iso.datetime(),
  data: checkoutSessionWebhookDataSchema,
});

export type CheckoutSessionPartiallyPaidEvent = z.infer<
  typeof checkoutSessionPartiallyPaidEventSchema
>;

/**
 * An `OPEN` session passed `expiresAt`, or a late bank rejection expired it.
 * A payment the buyer started before can still be confirmed afterwards: the
 * session then sends `checkout_session_paid` or `_partially_paid`.
 */
export const checkoutSessionExpiredEventSchema = z.object({
  id: z.string(),
  eventType: z.literal("checkout_session_expired"),
  account: connectedAccountSchema,
  livemode: livemodeSchema,
  createdAt: z.iso.datetime(),
  data: checkoutSessionWebhookDataSchema,
});

export type CheckoutSessionExpiredEvent = z.infer<
  typeof checkoutSessionExpiredEventSchema
>;

/** The merchant API or a storefront canceled an `OPEN` session. */
export const checkoutSessionCanceledEventSchema = z.object({
  id: z.string(),
  eventType: z.literal("checkout_session_canceled"),
  account: connectedAccountSchema,
  livemode: livemodeSchema,
  createdAt: z.iso.datetime(),
  data: checkoutSessionWebhookDataSchema,
});

export type CheckoutSessionCanceledEvent = z.infer<
  typeof checkoutSessionCanceledEventSchema
>;

/**
 * A payout of what UnoPago collected for the account. Amounts are bolívares,
 * as decimal strings; `paymentIds` are the payments it covers, the ids
 * `payment_received` carries.
 *
 * `totalSplits` is the part of those payments owed to vendors and, on a
 * connected account's payout, to its platform, so `netAmount` is
 * `totalAmount − totalFees − totalSplits`. A payout to one of
 * your vendors carries `vendor` (`null` on your own): UnoPago does not notify
 * a vendor, these events are how you learn what became of its payout.
 *
 * A platform's own payout can carry the fees its connected accounts' sales
 * owed it: `applicationFees`, each with the connected account and its payment,
 * and `totalApplicationFees`, which `totalAmount` and `netAmount` include.
 */
export const settlementWebhookPayloadSchema = z.object({
  id: z.string(),
  status: z.enum(["COMPLETED", "FAILED", "CANCELED"]),
  currency: z.literal("VES"),
  totalAmount: z.string(),
  totalFees: z.string(),
  // An event from before these two existed carries neither: no split, and
  // the account's own payout.
  totalSplits: z.string().default("0"),
  netAmount: z.string(),
  vendor: z
    .object({ id: z.string(), externalId: z.string().nullable() })
    .nullable()
    .default(null),
  paymentCount: z.number().int(),
  paymentIds: z.array(z.string()),
  // An event from before platform fees carries neither: none.
  applicationFees: z
    .array(
      z.object({
        account: z.string(),
        paymentId: z.string(),
        amount: z.string(),
      }),
    )
    .default([]),
  totalApplicationFees: z.string().default("0"),
  processingBank: z.string(),
  bankReference: z.string().nullable(),
  bankAccount: z
    .object({ bankCode: z.string(), accountNumberLast4: z.string() })
    .nullable(),
  processedAt: z.iso.datetime().nullable(),
});

export type SettlementWebhookPayload = z.infer<
  typeof settlementWebhookPayloadSchema
>;

const settlementWebhookDataSchema = z.object({
  settlement: settlementWebhookPayloadSchema,
});

/** UnoPago paid out to the account's bank account. */
export const settlementCompletedEventSchema = z.object({
  id: z.string(),
  eventType: z.literal("settlement_completed"),
  account: connectedAccountSchema,
  livemode: livemodeSchema,
  createdAt: z.iso.datetime(),
  data: settlementWebhookDataSchema,
});

export type SettlementCompletedEvent = z.infer<
  typeof settlementCompletedEventSchema
>;

/**
 * A payout could not be completed (the bank refused it, or UnoPago could not
 * confirm it); the money stays owed.
 */
export const settlementFailedEventSchema = z.object({
  id: z.string(),
  eventType: z.literal("settlement_failed"),
  account: connectedAccountSchema,
  livemode: livemodeSchema,
  createdAt: z.iso.datetime(),
  data: settlementWebhookDataSchema,
});

export type SettlementFailedEvent = z.infer<typeof settlementFailedEventSchema>;

/**
 * A payout UnoPago canceled before sending it (the bank refused it, or it was
 * held to review its payments): it will never be paid. `paymentIds` are paid
 * in a later payout once UnoPago clears them.
 */
export const settlementCanceledEventSchema = z.object({
  id: z.string(),
  eventType: z.literal("settlement_canceled"),
  account: connectedAccountSchema,
  livemode: livemodeSchema,
  createdAt: z.iso.datetime(),
  data: settlementWebhookDataSchema,
});

export type SettlementCanceledEvent = z.infer<
  typeof settlementCanceledEventSchema
>;

export type KnownCheckoutWebhookEvent =
  | (CheckoutSessionPaidEvent & { known: true })
  | (CheckoutSessionPartiallyPaidEvent & { known: true })
  | (CheckoutSessionExpiredEvent & { known: true })
  | (CheckoutSessionCanceledEvent & { known: true })
  | (SettlementCompletedEvent & { known: true })
  | (SettlementFailedEvent & { known: true })
  | (SettlementCanceledEvent & { known: true });

/**
 * An event type this SDK version does not know. It parses instead of throwing
 * so a merchant on an old SDK version does not hard-fail on a new event.
 */
export type UnknownCheckoutWebhookEvent = CheckoutWebhookEnvelope & {
  known: false;
};

export type CheckoutWebhookEvent =
  | KnownCheckoutWebhookEvent
  | UnknownCheckoutWebhookEvent;
