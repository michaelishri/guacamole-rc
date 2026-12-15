import { describe, expect, it, vi } from "vitest";
import { fetchTargets, uniqueSources } from "../src/lib/guac/auth";
import { GuacClient } from "../src/lib/guac/client";
import type { TokenResponse } from "../src/types";

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Server Error",
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

const token: TokenResponse = {
  authToken: "T",
  username: "alice",
  dataSource: "ldap",
  availableDataSources: ["ldap", "postgresql"],
};

/**
 * Regression test for "No hosts returned" after login: the authenticating
 * provider (ldap) exposes no connections, while another available source
 * (postgresql) holds them all. The webapp-equivalent behavior is to query
 * every availableDataSources entry, not just token.dataSource.
 */
describe("fetchTargets across data sources", () => {
  it("merges targets from all availableDataSources, tagging each with its source", async () => {
    const fetchFn = vi.fn(async (url: string) => {
      const ds = /\/data\/([^/]+)\//.exec(url)?.[1];
      if (url.endsWith("/connections")) {
        if (ds === "postgresql") {
          return jsonResponse(200, {
            "5": { identifier: "5", name: "db-01", parentIdentifier: "10", protocol: "ssh" },
          });
        }
        return jsonResponse(200, {});
      }
      if (url.endsWith("/connectionGroups")) {
        if (ds === "postgresql") {
          return jsonResponse(200, {
            "10": { identifier: "10", name: "Prod", parentIdentifier: "ROOT", type: "ORGANIZATIONAL" },
          });
        }
        return jsonResponse(200, {});
      }
      return jsonResponse(404, { type: "NOT_FOUND", message: "nope" });
    });
    const client = new GuacClient("https://guac.example.com", fetchFn as never);
    const targets = await fetchTargets(client, token);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({
      id: "5",
      name: "db-01",
      dataSource: "postgresql",
      groupPath: "Prod",
    });
  });

  it("throws when every source fails, so the UI shows an error instead of an empty list", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(500, { type: "INTERNAL_ERROR", message: "boom" }),
    );
    const client = new GuacClient("https://guac.example.com", fetchFn as never);
    await expect(fetchTargets(client, token)).rejects.toMatchObject({ status: 500 });
  });

  it("uniqueSources dedupes and always includes the primary source", () => {
    expect(uniqueSources(token)).toEqual(["ldap", "postgresql"]);
    expect(
      uniqueSources({ ...token, availableDataSources: ["postgresql", "postgresql"] }),
    ).toEqual(["ldap", "postgresql"]);
    expect(uniqueSources({ ...token, availableDataSources: [] })).toEqual(["ldap"]);
  });
});
