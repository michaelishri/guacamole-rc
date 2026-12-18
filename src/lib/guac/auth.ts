import { GuacApiError, scrubSecrets, TOTP_PARAMETER_NAME } from "./errors";
import { flattenTargets } from "./flatten";
import { logError, logInfo, logWarn } from "../log";
import type { GuacClient } from "./client";
import type { FlatTarget, TokenResponse } from "../../types";

/**
 * Authentication outcomes the UI state machine switches on.
 *
 * The server drives TOTP: a password-only attempt on a TOTP-protected
 * instance fails with INSUFFICIENT_CREDENTIALS + a GUAC_TOTP_CODE field,
 * and the retry simply adds `guac-totp=<code>` to the same form body
 * (same username/password). Enrollment (field carries a secret) is
 * completed by the UI presenting that material and retrying with a
 * code; REDIRECT fields (Duo/SSO) are diverted to the browser.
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
    logInfo(`attemptLogin OK username=${token.username}`);
    return { status: "ok", token };
  } catch (err) {
    const outcome = classify(err);
    logInfo(`attemptLogin outcome=${outcome.status} username=${username}`);
    return outcome;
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
    logInfo(`validateCachedToken OK username=${validated.username}`);
    return { status: "ok", token: validated };
  } catch (err) {
    const outcome = classify(err);
    logInfo(`validateCachedToken outcome=${outcome.status}`);
    return outcome;
  }
}

/**
 * Load connectable targets from EVERY data source available to the
 * session — not just the authenticating one. (The Guacamole webapp
 * does the same via getAvailableDataSources(); querying only the
 * authenticating provider returns zero hosts whenever connections
 * live under a different provider, e.g. LDAP auth + JDBC database.)
 *
 * A source that errors is logged and skipped if at least one other
 * source answered; if every source fails, the first error is thrown
 * so the UI can show a real failure instead of an empty list.
 */
export async function fetchTargets(
  client: GuacClient,
  token: TokenResponse,
): Promise<FlatTarget[]> {
  const sources = uniqueSources(token);
  logInfo(
    `fetchTargets username=${token.username} sources=[${sources.join(",")}]`,
  );
  const all: FlatTarget[] = [];
  const errors: unknown[] = [];
  let answered = 0;

  for (const dataSource of sources) {
    try {
      const [connections, groups] = await Promise.all([
        client.listConnections(token.authToken, dataSource),
        client
          .listConnectionGroups(token.authToken, dataSource)
          .catch((err) => {
            logWarn(
              `connectionGroups unavailable dataSource=${dataSource}`,
              err,
            );
            return [];
          }),
      ]);
      answered += 1;
      const flat = flattenTargets(connections, groups, dataSource);
      logInfo(
        `fetchTargets dataSource=${dataSource} connections=${connections.length} targets=${flat.length}`,
      );
      all.push(...flat);
    } catch (err) {
      errors.push(err);
      logError(`fetchTargets source failed dataSource=${dataSource}`, err);
    }
  }

  if (answered === 0 && errors.length) throw errors[0];
  logInfo(
    `fetchTargets total=${all.length} sourcesAnswered=${answered}/${sources.length}`,
  );
  return all;
}

export function uniqueSources(token: TokenResponse): string[] {
  const out: string[] = [];
  for (const ds of [token.dataSource, ...(token.availableDataSources ?? [])]) {
    if (ds && !out.includes(ds)) out.push(ds);
  }
  return out.length ? out : ["default"];
}
