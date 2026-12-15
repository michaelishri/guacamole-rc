import { describe, expect, it } from "vitest";
import { normalizeBaseUrl } from "../src/lib/guac/url";

describe("normalizeBaseUrl", () => {
  it("keeps scheme + context path, strips trailing slash", () => {
    expect(normalizeBaseUrl("https://guac.example.com/guacamole/")).toBe(
      "https://guac.example.com/guacamole",
    );
  });

  it("adds https when the scheme is omitted", () => {
    expect(normalizeBaseUrl("guac.example.com")).toBe("https://guac.example.com");
    expect(normalizeBaseUrl("guac.example.com/guacamole")).toBe("https://guac.example.com/guacamole");
  });

  it("allows http for LAN/dev instances", () => {
    expect(normalizeBaseUrl("http://192.168.1.10:8080/guacamole")).toBe(
      "http://192.168.1.10:8080/guacamole",
    );
  });

  it("rejects empty, non-http(s), credentialed, and query/fragment URLs", () => {
    expect(() => normalizeBaseUrl("  ")).toThrow(/empty/);
    expect(() => normalizeBaseUrl("ftp://guac.example.com")).toThrow(/scheme/);
    expect(() => normalizeBaseUrl("https://user:pass@guac.example.com")).toThrow(/credentials/);
    expect(() => normalizeBaseUrl("https://guac.example.com/guacamole?x=1")).toThrow(/query/);
    expect(() => normalizeBaseUrl("https://guac.example.com/guacamole#frag")).toThrow(/query/);
  });
});
