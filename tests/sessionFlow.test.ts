import { describe, expect, it } from "vitest";
import { autoAuthDecision } from "../src/lib/guac/sessionFlow";

describe("autoAuthDecision", () => {
  it("valid cached token goes straight to hosts regardless of instance count", () => {
    expect(autoAuthDecision(1, "valid")).toBe("hosts");
    expect(autoAuthDecision(3, "valid")).toBe("hosts");
  });

  it("expired/missing/error probe with multiple instances goes to the picker (no unbidden TOTP)", () => {
    expect(autoAuthDecision(2, "expired")).toBe("pick");
    expect(autoAuthDecision(2, "none")).toBe("pick");
    expect(autoAuthDecision(2, "error")).toBe("pick");
  });

  it("single instance falls through to full interactive auth", () => {
    expect(autoAuthDecision(1, "expired")).toBe("full-auth");
    expect(autoAuthDecision(1, "none")).toBe("full-auth");
    expect(autoAuthDecision(0, "expired")).toBe("full-auth");
  });
});
