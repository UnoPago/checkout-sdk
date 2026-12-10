import type { z } from "zod";
import { checkoutApiErrorFromResponse } from "./errors";
import { isLoopbackHost } from "./hosts";
import {
  checkoutSessionListSchema,
  checkoutSessionSchema,
  type CheckoutSession,
  type CheckoutSessionCreateInput,
  type CheckoutSessionList,
  type CheckoutSessionListInput,
} from "./types";

/** Where the public API lives. Override it for staging or local development. */
export const DEFAULT_CHECKOUT_API_BASE_URL = "https://api.unopago.com";

/**
 * The subset of `fetch` the client uses. Inject one for tests or for a runtime
 * whose global `fetch` is not the one you want.
 */
export type CheckoutFetch = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

export type CheckoutClientOptions = {
  /** An API key from the console, under **Configuración → Llaves de API**. */
  apiKey: string;
  /** Defaults to {@link DEFAULT_CHECKOUT_API_BASE_URL}. */
  baseUrl?: string;
  /** Defaults to the global `fetch`. */
  fetch?: CheckoutFetch;
};

/** What every `checkoutSessions` call also takes. */
export type CheckoutRequestOptions = {
  /**
   * The id of one of your connected accounts: the call acts on that account,
   * as if with its own key (the `UnoPago-Account` header). Omit it to act on
   * your own account.
   */
  account?: string;
};

type CheckoutClientConfig = {
  apiKey: string;
  baseUrl: string;
  fetch: CheckoutFetch;
};

type RequestOptions = {
  method: "GET" | "POST";
  path: string;
  body?: unknown;
  account: string | undefined;
};

/** Throws for a base URL that would send the API key in clear. */
function assertSafeBaseUrl(baseUrl: string): void {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error(`baseUrl must be an absolute URL, got ${baseUrl}`);
  }
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && isLoopbackHost(url.hostname))
  ) {
    throw new Error(
      `baseUrl must use https (http is allowed only for loopback hosts), got ${url.protocol}`,
    );
  }
}

/** The four `/v1/checkout-sessions` endpoints. */
export class CheckoutClient {
  readonly checkoutSessions: CheckoutSessionsResource;

  constructor(options: CheckoutClientOptions) {
    const baseUrl = (options.baseUrl ?? DEFAULT_CHECKOUT_API_BASE_URL).replace(
      /\/+$/,
      "",
    );
    assertSafeBaseUrl(baseUrl);

    this.checkoutSessions = new CheckoutSessionsResource({
      apiKey: options.apiKey,
      baseUrl,
      fetch: options.fetch ?? fetch,
    });
  }
}

/** One JSON parse, with `undefined` for a body that is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

class CheckoutSessionsResource {
  constructor(private readonly config: CheckoutClientConfig) {}

  /**
   * Creates a session, or returns the existing one when `externalId` was sent
   * before.
   */
  async create(
    input: CheckoutSessionCreateInput,
    options: CheckoutRequestOptions = {},
  ): Promise<CheckoutSession> {
    const session = await this.request(
      {
        method: "POST",
        path: "/v1/checkout-sessions",
        body: input,
        account: options.account,
      },
      checkoutSessionSchema,
    );
    // An API from before `splits` existed ignores the field and creates a
    // plain session: paid, it would leave everything to the account and
    // nothing to its vendors. The API of this version refuses instead.
    if (
      input.splits !== undefined &&
      input.splits.length > 0 &&
      session.splits.length === 0
    ) {
      throw new Error(
        `The API created session ${session.id} without its splits: it does not support \`splits\` yet. Cancel the session; a payment would not be split.`,
      );
    }
    // Likewise from before `applicationFeeAmount`: paid, the connected account
    // would keep the whole charge and the platform get no fee.
    if (
      input.applicationFeeAmount !== undefined &&
      session.applicationFee === null
    ) {
      throw new Error(
        `The API created session ${session.id} without its applicationFeeAmount: it does not support \`applicationFeeAmount\` yet. Cancel the session; a payment would not pay your fee.`,
      );
    }
    return session;
  }

  /** One of the account's public-API sessions. */
  get(
    id: string,
    options: CheckoutRequestOptions = {},
  ): Promise<CheckoutSession> {
    return this.request(
      { method: "GET", path: this.sessionPath(id), account: options.account },
      checkoutSessionSchema,
    );
  }

  /** One page of sessions, newest first. */
  list(
    input: CheckoutSessionListInput = {},
    options: CheckoutRequestOptions = {},
  ): Promise<CheckoutSessionList> {
    const query = new URLSearchParams();
    if (input.status !== undefined) query.set("status", input.status);
    if (input.page !== undefined) query.set("page", String(input.page));
    if (input.pageSize !== undefined) {
      query.set("pageSize", String(input.pageSize));
    }
    const search = query.toString();
    return this.request(
      {
        method: "GET",
        path: `/v1/checkout-sessions${search ? `?${search}` : ""}`,
        account: options.account,
      },
      checkoutSessionListSchema,
    );
  }

  /**
   * Cancels an open session. A second cancel returns the already-canceled
   * session and changes nothing.
   */
  cancel(
    id: string,
    options: CheckoutRequestOptions = {},
  ): Promise<CheckoutSession> {
    return this.request(
      {
        method: "POST",
        path: `${this.sessionPath(id)}/cancel`,
        account: options.account,
      },
      checkoutSessionSchema,
    );
  }

  private sessionPath(id: string): string {
    return `/v1/checkout-sessions/${encodeURIComponent(id)}`;
  }

  private async request<T>(
    options: RequestOptions,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.config.apiKey}`,
      accept: "application/json",
    };
    // Sent whenever given, even empty: the API refuses an id that is not one
    // of your connected accounts, where leaving the header out would act on
    // your own account instead.
    if (options.account !== undefined) {
      headers["unopago-account"] = options.account;
    }
    const init: RequestInit = { method: options.method, headers };
    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }

    const response = await this.config.fetch(
      `${this.config.baseUrl}${options.path}`,
      init,
    );
    const text = await response.text();
    const body = text.length === 0 ? undefined : parseJson(text);

    if (!response.ok) {
      throw checkoutApiErrorFromResponse(response, body);
    }
    return schema.parse(body);
  }
}
