import { describe, expect, test } from "vitest";
import { CheckoutClient, type CheckoutFetch } from "../client";
import { CheckoutApiError } from "../errors";
import type { CheckoutSessionCreateInput } from "../types";
import {
  CHECKOUT_SESSION_ID,
  checkoutSessionFixture,
  checkoutSessionListFixture,
} from "./fixtures";

type FetchCall = { url: string; init: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function textResponse(body: string, status: number): Response {
  return new Response(body, { status });
}

function recordingFetch(respond: () => Response | Promise<Response>): {
  fetch: CheckoutFetch;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return respond();
    },
  };
}

function singleCall(calls: FetchCall[]): FetchCall {
  expect(calls).toHaveLength(1);
  const call = calls[0];
  if (!call) throw new Error("expected one fetch call");
  return call;
}

function header(init: RequestInit, name: string): string | null {
  return new Headers(init.headers).get(name);
}

describe("CheckoutClient", () => {
  const createInput: CheckoutSessionCreateInput = {
    currency: "USD",
    items: [{ description: "Tuition", quantity: 1, amount: 25 }],
    externalId: "ORD-10293",
  };

  test("create POSTs the body and parses the session", async () => {
    const { fetch, calls } = recordingFetch(() =>
      jsonResponse(checkoutSessionFixture),
    );
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const session = await client.checkoutSessions.create(createInput);

    expect(session).toEqual(checkoutSessionFixture);
    const call = singleCall(calls);
    expect(call.url).toBe("https://api.unopago.com/v1/checkout-sessions");
    expect(call.init.method).toBe("POST");
    expect(header(call.init, "authorization")).toBe("Bearer sk_test");
    expect(header(call.init, "accept")).toBe("application/json");
    expect(header(call.init, "content-type")).toBe("application/json");
    const body = call.init.body;
    if (typeof body !== "string") {
      throw new Error("expected the body to be a JSON string");
    }
    expect(JSON.parse(body)).toEqual(createInput);
  });

  test("create sends the splits as given", async () => {
    const { fetch, calls } = recordingFetch(() =>
      jsonResponse(checkoutSessionFixture),
    );
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });
    const splits = [{ vendor: "cm9x2k4q80001s6v1h3d7e2ab", amount: 9 }];

    const session = await client.checkoutSessions.create({
      ...createInput,
      splits,
    });

    expect(session.splits).toEqual(checkoutSessionFixture.splits);
    const body = singleCall(calls).init.body;
    if (typeof body !== "string") {
      throw new Error("expected the body to be a JSON string");
    }
    expect(JSON.parse(body)).toEqual({ ...createInput, splits });
  });

  // An API deployed before `splits` existed ignores the field: paid, that
  // session would leave everything to the account.
  test("create refuses a session the API created without the splits sent", async () => {
    const { splits: _splits, ...withoutSplits } = checkoutSessionFixture;
    const { fetch } = recordingFetch(() => jsonResponse(withoutSplits));
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    await expect(
      client.checkoutSessions.create({
        ...createInput,
        splits: [{ vendor: "cm9x2k4q80001s6v1h3d7e2ab", amount: 9 }],
      }),
    ).rejects.toThrow(
      `The API created session ${CHECKOUT_SESSION_ID} without its splits`,
    );
    // Nothing to refuse when none were sent.
    await expect(
      client.checkoutSessions.create({ ...createInput, splits: [] }),
    ).resolves.toMatchObject({ splits: [] });
  });

  // An API deployed before `splits` existed: the session has none.
  test("a session the API sends without splits is read as having none", async () => {
    const { splits: _splits, ...withoutSplits } = checkoutSessionFixture;
    const { fetch } = recordingFetch(() => jsonResponse(withoutSplits));
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const session = await client.checkoutSessions.get(CHECKOUT_SESSION_ID);

    expect(session.splits).toEqual([]);
  });

  // An API deployed before `applicationFeeAmount`: the session has no fee.
  test("a session the API sends without applicationFee is read as having none", async () => {
    const { applicationFee: _fee, ...withoutFee } = checkoutSessionFixture;
    const { fetch } = recordingFetch(() => jsonResponse(withoutFee));
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const session = await client.checkoutSessions.get(CHECKOUT_SESSION_ID);

    expect(session.applicationFee).toBeNull();
  });

  // An API deployed before `paymentIds` on the session: it has none.
  test("a session the API sends without paymentIds is read as having none", async () => {
    const { paymentIds: _paymentIds, ...withoutPaymentIds } =
      checkoutSessionFixture;
    const { fetch } = recordingFetch(() => jsonResponse(withoutPaymentIds));
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const session = await client.checkoutSessions.get(CHECKOUT_SESSION_ID);

    expect(session.paymentIds).toEqual([]);
  });

  // An API deployed before the order's discounts, fees and payments.
  test("a session the API sends without discounts, fees or payments is read as having none", async () => {
    const {
      discounts: _discounts,
      fees: _fees,
      payments: _payments,
      ...withoutLists
    } = checkoutSessionFixture;
    const items = withoutLists.items.map(
      ({ discount: _discount, ...item }) => item,
    );
    const { fetch } = recordingFetch(() =>
      jsonResponse({ ...withoutLists, items }),
    );
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const session = await client.checkoutSessions.get(CHECKOUT_SESSION_ID);

    expect(session.discounts).toEqual([]);
    expect(session.fees).toEqual([]);
    expect(session.payments).toEqual([]);
    expect(session.items[0]?.discount).toBe(0);
  });

  test("create sends the platform's fee as given", async () => {
    const { fetch, calls } = recordingFetch(() =>
      jsonResponse(checkoutSessionFixture),
    );
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const session = await client.checkoutSessions.create({
      ...createInput,
      applicationFeeAmount: 1,
    });

    expect(session.applicationFee).toEqual({ amount: 1, amountVes: null });
    const body = singleCall(calls).init.body;
    if (typeof body !== "string") {
      throw new Error("expected the body to be a JSON string");
    }
    expect(JSON.parse(body)).toEqual({
      ...createInput,
      applicationFeeAmount: 1,
    });
  });

  // An API deployed before `applicationFeeAmount` existed ignores the field:
  // paid, that session would pay the platform nothing.
  test("create refuses a session the API created without the fee sent", async () => {
    const { applicationFee: _fee, ...withoutFee } = checkoutSessionFixture;
    const { fetch } = recordingFetch(() => jsonResponse(withoutFee));
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    await expect(
      client.checkoutSessions.create({
        ...createInput,
        applicationFeeAmount: 1,
      }),
    ).rejects.toThrow(
      `The API created session ${CHECKOUT_SESSION_ID} without its applicationFeeAmount`,
    );
    // Nothing to refuse when none was sent.
    await expect(
      client.checkoutSessions.create(createInput),
    ).resolves.toMatchObject({ applicationFee: null });
  });

  test("get sends the id in the path and no body", async () => {
    const { fetch, calls } = recordingFetch(() =>
      jsonResponse(checkoutSessionFixture),
    );
    const client = new CheckoutClient({
      apiKey: "sk_test",
      baseUrl: "https://api.example.com/",
      fetch,
    });

    await client.checkoutSessions.get(CHECKOUT_SESSION_ID);

    const call = singleCall(calls);
    expect(call.url).toBe(
      `https://api.example.com/v1/checkout-sessions/${CHECKOUT_SESSION_ID}`,
    );
    expect(call.init.method).toBe("GET");
    expect(call.init.body).toBeUndefined();
    expect(header(call.init, "content-type")).toBeNull();
  });

  test("list sends only the filters that were given", async () => {
    const { fetch, calls } = recordingFetch(() =>
      jsonResponse(checkoutSessionListFixture),
    );
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    await client.checkoutSessions.list({
      status: "PAID",
      page: 2,
      pageSize: 50,
    });

    const call = singleCall(calls);
    expect(call.url).toBe(
      "https://api.unopago.com/v1/checkout-sessions?status=PAID&page=2&pageSize=50",
    );
    expect(call.init.method).toBe("GET");
  });

  test("list without filters sends no query string", async () => {
    const { fetch, calls } = recordingFetch(() =>
      jsonResponse(checkoutSessionListFixture),
    );
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    await client.checkoutSessions.list();

    expect(singleCall(calls).url).toBe(
      "https://api.unopago.com/v1/checkout-sessions",
    );
  });

  test("cancel POSTs to the cancel path with no body", async () => {
    const { fetch, calls } = recordingFetch(() =>
      jsonResponse(checkoutSessionFixture),
    );
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    await client.checkoutSessions.cancel(CHECKOUT_SESSION_ID);

    const call = singleCall(calls);
    expect(call.url).toBe(
      `https://api.unopago.com/v1/checkout-sessions/${CHECKOUT_SESSION_ID}/cancel`,
    );
    expect(call.init.method).toBe("POST");
    expect(call.init.body).toBeUndefined();
    expect(header(call.init, "content-type")).toBeNull();
  });

  describe("as a connected account", () => {
    const CONNECTED_ACCOUNT_ID = "cm3r42k8x0001ab12cd34ef56";

    /** Each call, with the response its schema reads. */
    const calls = [
      {
        name: "create",
        response: checkoutSessionFixture,
        run: (client: CheckoutClient, account?: string) =>
          client.checkoutSessions.create(createInput, { account }),
      },
      {
        name: "get",
        response: checkoutSessionFixture,
        run: (client: CheckoutClient, account?: string) =>
          client.checkoutSessions.get(CHECKOUT_SESSION_ID, { account }),
      },
      {
        name: "list",
        response: checkoutSessionListFixture,
        run: (client: CheckoutClient, account?: string) =>
          client.checkoutSessions.list({ status: "PAID" }, { account }),
      },
      {
        name: "cancel",
        response: checkoutSessionFixture,
        run: (client: CheckoutClient, account?: string) =>
          client.checkoutSessions.cancel(CHECKOUT_SESSION_ID, { account }),
      },
    ];

    test.each(calls)(
      "$name sends account as UnoPago-Account, next to your key",
      async ({ response, run }) => {
        const { fetch, calls: sent } = recordingFetch(() =>
          jsonResponse(response),
        );
        const client = new CheckoutClient({ apiKey: "sk_test", fetch });

        await run(client, CONNECTED_ACCOUNT_ID);

        const { init } = singleCall(sent);
        expect(header(init, "UnoPago-Account")).toBe(CONNECTED_ACCOUNT_ID);
        expect(header(init, "authorization")).toBe("Bearer sk_test");
      },
    );

    test.each(calls)(
      "$name without account sends no UnoPago-Account",
      async ({ response, run }) => {
        const { fetch, calls: sent } = recordingFetch(() =>
          jsonResponse(response),
        );
        const client = new CheckoutClient({ apiKey: "sk_test", fetch });

        await run(client);

        expect(header(singleCall(sent).init, "UnoPago-Account")).toBeNull();
      },
    );

    // Left out, the header would act on your own account; sent empty, the API
    // refuses it as not one of yours.
    test("an empty account is still sent, never dropped", async () => {
      const { fetch, calls: sent } = recordingFetch(() =>
        jsonResponse(checkoutSessionFixture),
      );
      const client = new CheckoutClient({ apiKey: "sk_test", fetch });

      await client.checkoutSessions.create(createInput, { account: "" });

      expect(header(singleCall(sent).init, "UnoPago-Account")).toBe("");
    });
  });

  test("rejects a baseUrl that would send the key in clear", () => {
    expect(
      () =>
        new CheckoutClient({
          apiKey: "sk_test",
          baseUrl: "http://api.unopago.com",
        }),
    ).toThrow(/https/);
    expect(
      () => new CheckoutClient({ apiKey: "sk_test", baseUrl: "not a url" }),
    ).toThrow(/absolute URL/);
  });

  test("allows http on loopback for local development", async () => {
    const { fetch, calls } = recordingFetch(() =>
      jsonResponse(checkoutSessionFixture),
    );
    const client = new CheckoutClient({
      apiKey: "sk_test",
      baseUrl: "http://localhost:4000/",
      fetch,
    });

    await client.checkoutSessions.get(CHECKOUT_SESSION_ID);

    expect(singleCall(calls).url).toBe(
      `http://localhost:4000/v1/checkout-sessions/${CHECKOUT_SESSION_ID}`,
    );
  });

  test("maps the REST error envelope into CheckoutApiError", async () => {
    const body = {
      message: "La sesión ya no se puede cancelar.",
      code: "CONFLICT",
      data: { code: "CONFLICT", httpStatus: 409, errorCode: "CHARGE_REJECTED" },
    };
    const { fetch } = recordingFetch(() => jsonResponse(body, 409));
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const error = await client.checkoutSessions
      .cancel(CHECKOUT_SESSION_ID)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(CheckoutApiError);
    expect(error).toMatchObject({
      status: 409,
      code: "CONFLICT",
      errorCode: "CHARGE_REJECTED",
      message: "La sesión ya no se puede cancelar.",
      issues: null,
    });
  });

  test("a validation issue's message takes precedence over the envelope's", async () => {
    const body = {
      message: "La validación de los datos de entrada falló",
      code: "BAD_REQUEST",
      issues: [
        { message: "Teléfono inválido", path: ["phone"] },
        { message: "Monto inválido", path: ["amount"] },
      ],
    };
    const { fetch } = recordingFetch(() => jsonResponse(body, 400));
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const error = await client.checkoutSessions
      .create(createInput)
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      status: 400,
      code: "BAD_REQUEST",
      message: "Teléfono inválido",
      issues: body.issues,
    });
  });

  test("a malformed field does not discard the rest of the error envelope", async () => {
    const body = {
      message: "La validación de los datos de entrada falló",
      code: "BAD_REQUEST",
      data: null,
      issues: [{ message: 42 }],
    };
    const { fetch } = recordingFetch(() => jsonResponse(body, 400));
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const error = await client.checkoutSessions
      .create(createInput)
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      status: 400,
      code: "BAD_REQUEST",
      errorCode: null,
      message: "La validación de los datos de entrada falló",
      issues: null,
    });
  });

  test("a non-JSON error body falls back to the status", async () => {
    const { fetch } = recordingFetch(() => textResponse("Bad gateway", 502));
    const client = new CheckoutClient({ apiKey: "sk_test", fetch });

    const error = await client.checkoutSessions
      .get(CHECKOUT_SESSION_ID)
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      status: 502,
      code: null,
      errorCode: null,
      message: "UnoPago API request failed with status 502",
      issues: null,
    });
  });

  test("a network failure is thrown unwrapped", async () => {
    const failure = new TypeError("fetch failed");
    const client = new CheckoutClient({
      apiKey: "sk_test",
      fetch: async () => {
        throw failure;
      },
    });

    await expect(client.checkoutSessions.get(CHECKOUT_SESSION_ID)).rejects.toBe(
      failure,
    );
  });
});
