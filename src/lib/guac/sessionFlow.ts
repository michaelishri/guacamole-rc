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
