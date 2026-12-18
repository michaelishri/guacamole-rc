import { describe, expect, it } from "vitest";
import {
  autoAuthDecision,
  SessionIntentTracker,
} from "../src/lib/guac/sessionFlow";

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

describe("SessionIntentTracker", () => {
  it("only the latest begun generation is current (the instance-switch race)", () => {
    const tracker = new SessionIntentTracker();
    const genA = tracker.begin();
    expect(tracker.isCurrent(genA)).toBe(true);
    // User switches to instance B before A's attempt resolves.
    const genB = tracker.begin();
    expect(tracker.isCurrent(genB)).toBe(true);
    expect(tracker.isCurrent(genA)).toBe(false);
  });

  it("invalidate supersedes in-flight generations (Switch Instance)", () => {
    const tracker = new SessionIntentTracker();
    const gen = tracker.begin();
    tracker.invalidate();
    expect(tracker.isCurrent(gen)).toBe(false);
    expect(tracker.current()).toBe(gen + 1);
  });

  it("generations are monotonic", () => {
    const tracker = new SessionIntentTracker();
    const a = tracker.begin();
    const b = tracker.begin();
    const c = tracker.invalidate();
    expect(b).toBe(a + 1);
    expect(c).toBe(b + 1);
  });
});
