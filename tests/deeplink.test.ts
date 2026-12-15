import { describe, expect, it } from "vitest";
import {
  buildClientUrl,
  buildHomeUrl,
  decodeClientIdentifier,
  encodeClientIdentifier,
} from "../src/lib/guac/deeplink";

describe("client identifier encoding (mirrors Guacamole ClientIdentifier.js)", () => {
  // Known vectors: base64url-unpadded(`${id}\0${type}\0${dataSource}`)
  it("encodes connection ids", () => {
    expect(encodeClientIdentifier({ id: "1", type: "c", dataSource: "postgresql" })).toBe(
      "MQBjAHBvc3RncmVzcWw",
    );
    expect(encodeClientIdentifier({ id: "42", type: "c", dataSource: "mysql" })).toBe("NDIAYwBteXNxbA");
  });

  it("encodes connection-group ids", () => {
    expect(encodeClientIdentifier({ id: "7", type: "g", dataSource: "postgresql" })).toBe(
      "NwBnAHBvc3RncmVzcWw",
    );
  });

  it("round-trips", () => {
    const target = { id: "web-01", type: "c", dataSource: "postgresql" };
    expect(decodeClientIdentifier(encodeClientIdentifier(target))).toEqual(target);
  });

  it("rejects garbage on decode", () => {
    expect(decodeClientIdentifier("!!!")).toBeNull();
    expect(decodeClientIdentifier("aGVsbG8")).toBeNull(); // "hello" has no separators
  });
});

describe("URL building", () => {
  it("builds client deep links with token query + hash route", () => {
    expect(
      buildClientUrl("https://guac.example.com/guacamole", "tok123", {
        id: "1",
        type: "c",
        dataSource: "postgresql",
      }),
    ).toBe("https://guac.example.com/guacamole/?token=tok123#/client/MQBjAHBvc3RncmVzcWw");
  });

  it("strips trailing slashes and encodes the token", () => {
    expect(buildHomeUrl("https://guac.example.com/")).toBe("https://guac.example.com/");
    expect(buildHomeUrl("https://guac.example.com/guacamole/", "a b+c")).toBe(
      "https://guac.example.com/guacamole/?token=a%20b%2Bc",
    );
  });
});
