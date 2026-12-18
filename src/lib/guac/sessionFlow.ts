/**
 * Auto-auth decision for opening Connect to Host.
 *
 * On open we only silently try the cached token for the preferred
 * instance. If that token is usable we go straight to the host list;
 * if not, with multiple instances configured the user must pick one
 * explicitly first (the picker) — TOTP/password prompts are never
 * sprung on the user for an instance they didn't choose. With a
 * single instance there is no choice to make, so fall through to
 * the full interactive auth immediately.
 */
export type TokenProbeOutcome = "valid" | "expired" | "none" | "error";

export type AutoAuthDecision = "hosts" | "pick" | "full-auth";

export function autoAuthDecision(
  instanceCount: number,
  probe: TokenProbeOutcome,
): AutoAuthDecision {
  if (probe === "valid") return "hosts";
  if (instanceCount <= 1) return "full-auth";
  return "pick";
}

/**
 * Monotonic intent generation for the Connect auth state machine.
 *
 * Every user intent (pick instance, switch dropdown, switch away)
 * begins a new generation. Async continuations capture their
 * generation and must check `isCurrent` after each await before
 * mutating UI state or storage — otherwise a slow sign-in attempt
 * for instance A can resolve after the user switched to B and
 * resurrect A's TOTP prompt (mislabelled, with A's credentials
 * submitted to B). Stale generations are dropped silently.
 */
export class SessionIntentTracker {
  private generation = 0;

  /** Begin a new intent; returns its generation id. */
  begin(): number {
    this.generation += 1;
    return this.generation;
  }

  /** Invalidate any in-flight intent without starting a new session. */
  invalidate(): number {
    return this.begin();
  }

  current(): number {
    return this.generation;
  }

  isCurrent(gen: number): boolean {
    return gen === this.generation;
  }
}
