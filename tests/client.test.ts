import { describe, expect, it, vi } from "vitest";
import { GuacClient, parseKeyedList } from "../src/lib/guac/client";
import { GuacApiError } from "../src/lib/guac/errors";
import { attemptLoginWithTotpCode } from "../src/lib/guac/auth";

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Unauthorized",
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

describe("GuacClient.requestToken", () => {
  it("POSTs form-encoded credentials and returns the token payload", async () => {
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      expect(init?.headers).toMatchObject({ "Content-Type": "application/x-www-form-urlencoded" });
      const params = new URLSearchParams(init?.body as string);
      expect(params.get("username")).toBe("alice");
      expect(params.get("password")).toBe("p@ss word");
      return jsonResponse(200, { authToken: "ABC123", username: "alice", dataSource: "postgresql" });
    });
    const client = new GuacClient("https://guac.example.com/guacamole", fetchFn as never);
    await expect(client.requestToken({ username: "alice", password: "p@ss word" })).resolves.toEqual({
      authToken: "ABC123",
      username: "alice",
      dataSource: "postgresql",
      availableDataSources: ["postgresql"],
    });
    expect(fetchFn.mock.calls[0][0]).toBe("https://guac.example.com/guacamole/api/tokens");
  });

  it("surfaces INSUFFICIENT_CREDENTIALS with expected fields", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(401, {
        type: "INSUFFICIENT_CREDENTIALS",
        message: "A TOTP authentication code is required before login can continue",
        expected: [{ name: "guac-totp", type: "GUAC_TOTP_CODE" }],
      }),
    );
    const client = new GuacClient("https://guac.example.com", fetchFn as never);
    await expect(client.requestToken({ username: "a", password: "b" })).rejects.toMatchObject({
      name: "GuacApiError",
      type: "INSUFFICIENT_CREDENTIALS",
    });
    const err = await client.requestToken({ username: "a", password: "b" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GuacApiError);
    expect((err as GuacApiError).totpField()?.name).toBe("guac-totp");
  });

  it("parses availableDataSources from the token response", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(200, {
        authToken: "T",
        username: "alice",
        dataSource: "ldap",
        availableDataSources: ["ldap", "postgresql"],
      }),
    );
    const client = new GuacClient("https://guac.example.com", fetchFn as never);
    const token = await client.requestToken({ username: "alice", password: "pw" });
    expect(token.availableDataSources).toEqual(["ldap", "postgresql"]);
  });

  it("attemptLoginWithTotpCode adds guac-totp to the form body", async () => {
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const params = new URLSearchParams(init?.body as string);
      expect(params.get("guac-totp")).toBe("123456");
      expect(params.get("username")).toBe("alice");
      return jsonResponse(200, { authToken: "T", username: "alice", dataSource: "mysql" });
    });
    const client = new GuacClient("https://guac.example.com", fetchFn as never);
    const outcome = await attemptLoginWithTotpCode(client, "alice", "pw", " 123456 ");
    expect(outcome.status).toBe("ok");
  });
});

describe("parseKeyedList", () => {
  it("converts id-keyed objects and backfills identifier", () => {
    expect(parseKeyedList({ "1": { name: "a" }, "2": { identifier: "x", name: "b" } })).toEqual([
      { name: "a", identifier: "1" },
      { identifier: "x", name: "b" },
    ]);
  });
  it("passes arrays through and tolerates null", () => {
    expect(parseKeyedList([{ identifier: "9" }])).toEqual([{ identifier: "9" }]);
    expect(parseKeyedList(null)).toEqual([]);
  });
});
