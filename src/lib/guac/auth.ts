import { GuacApiError, scrubSecrets, TOTP_PARAMETER_NAME } from "./errors";
import { flattenTargets } from "./flatten";
import type { GuacClient } from "./client";
import type { FlatTarget, TokenResponse } from "../../types";

/**
 * Authentication outcomes the UI state machine switches on.
 *
 * The server drives TOTP: a password-only attempt on a TOTP-protected
 * instance fails with INSUFFICIENT_CREDENTIALS + a GUAC_TOTP_CODE field,
 * and the retry simply adds `guac-totp=<code>` to the same form body
 * (same username/password). Enrollment (field carries a secret) and
 * REDIRECT fields (Duo/SSO) are diverted to the browser instead.
 */
export type LoginOutcome =
  | { status: "ok"; token: TokenResponse }
  | { status: "needs-totp"; error: GuacApiError }
  | { status: "enrollment-required"; error: GuacApiError }
  | { status: "redirect"; error: GuacApiError; url: string }
  | { status: "invalid"; error: GuacApiError }
  | { status: "error"; error: Error };

function classify(error: unknown): LoginOutcome {
  if (error instanceof GuacApiError) {
    const redirect = error.redirectField();
    if (error.isInsufficientCredentials && redirect) {
      return { status: "redirect", error, url: redirect.redirectUrl as string };
    }
    if (error.isInsufficientCredentials && error.totpField()) {
      return error.isTotpEnrollment()
        ? { status: "enrollment-required", error }
        : { status: "needs-totp", error };
    }
    if (error.isInvalidCredentials) return { status: "invalid", error };
    return { status: "error", error: new Error(scrubSecrets(error.message)) };
  }
  return {
    status: "error",
    error: error instanceof Error ? error : new Error(String(error)),
  };
}

/**
 * One login attempt. `extra` carries second-step params on retry
 * (currently just the TOTP code).
 */
export async function attemptLogin(
  client: GuacClient,
  username: string,
  password: string,
  extra: Record<string, string> = {},
): Promise<LoginOutcome> {
  try {
    const token = await client.requestToken({ username, password, ...extra });
    return { status: "ok", token };
  } catch (err) {
    return classify(err);
  }
}

export async function attemptLoginWithTotpCode(
  client: GuacClient,
  username: string,
  password: string,
  code: string,
): Promise<LoginOutcome> {
  return attemptLogin(client, username, password, {
    [TOTP_PARAMETER_NAME]: code.trim(),
  });
}

/** Exchange a cached token for a validated session (webapp re-auth flow). */
export async function validateCachedToken(
  client: GuacClient,
  token: string,
): Promise<LoginOutcome> {
  try {
    const validated = await client.reauthenticate(token);
    return { status: "ok", token: validated };
  } catch (err) {
    return classify(err);
  }
}

export async function fetchTargets(
  client: GuacClient,
  token: string,
  dataSource: string,
): Promise<FlatTarget[]> {
  const [connections, groups] = await Promise.all([
    client.listConnections(token, dataSource),
    client.listConnectionGroups(token, dataSource).catch(() => []),
  ]);
  return flattenTargets(connections, groups, dataSource);
}
