import { GuacApiError, scrubSecrets } from "./guac/errors";

/**
 * Dev-console logging for `npm run dev`.
 *
 * Raycast surfaces console.log/warn/error in the terminal running the
 * dev command (and in ~/.raycast logs). Every line is prefixed with
 * `[guacamole]` so it's greppable, and values are scrubbed: passwords,
 * TOTP codes, and auth tokens must never reach the console. Log
 * usernames, instance names/URLs, data sources, statuses, and counts —
 * never secrets.
 */
const PREFIX = "[guacamole]";

export function formatForLog(value: unknown): string {
  if (value instanceof GuacApiError) {
    const expected = value.expected
      .map((f) => `${f.name}:${f.type}`)
      .join(", ");
    return scrubSecrets(
      `GuacApiError status=${value.status} type=${value.type || "(none)"}` +
        (expected ? ` expected=[${expected}]` : "") +
        ` message=${value.message}`,
    );
  }
  if (value instanceof Error) {
    return scrubSecrets(`${value.name}: ${value.message}`);
  }
  if (typeof value === "string") return scrubSecrets(value);
  try {
    return scrubSecrets(JSON.stringify(value));
  } catch {
    return scrubSecrets(String(value));
  }
}

export function logInfo(message: string, ...rest: unknown[]): void {
  console.log(PREFIX, formatForLog(message), ...rest.map(formatForLog));
}

export function logWarn(message: string, ...rest: unknown[]): void {
  console.warn(PREFIX, formatForLog(message), ...rest.map(formatForLog));
}

export function logError(message: string, err?: unknown): void {
  if (err !== undefined) {
    console.error(PREFIX, formatForLog(message), formatForLog(err));
  } else {
    console.error(PREFIX, formatForLog(message));
  }
}
