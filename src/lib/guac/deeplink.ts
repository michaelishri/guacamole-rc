/**
 * Deep links into the Guacamole web client.
 *
 * Format (verified against guacamole-client's ClientIdentifier.js and
 * indexRouteConfig.js):
 *
 *   {baseUrl}/?token={authToken}#/client/{identifier}
 *
 * where identifier = base64url-no-pad(`${id}\0${type}\0${dataSource}`),
 * type is "c" (connection) / "g" (connection group) / "a" (active), and
 * `token` is consumed by the webapp's updateCurrentToken resolve block.
 * Older/simple deployments also accept a bare id in the hash (the webapp
 * falls back to guessing connection+current dataSource), but the encoded
 * form is the deterministic one — use it always.
 */

export interface ClientTarget {
  id: string;
  /** "c" | "g" | "a" */
  type: string;
  dataSource: string;
}

export function encodeClientIdentifier(target: ClientTarget): string {
  const raw = `${target.id}\0${target.type}\0${target.dataSource}`;
  // Buffer is available in Raycast's Node runtime and in vitest.
  return Buffer.from(raw, "utf-8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function decodeClientIdentifier(encoded: string): ClientTarget | null {
  try {
    const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const raw = Buffer.from(padded, "base64").toString("utf-8");
    const [id, type, dataSource] = raw.split("\0");
    if (!id || !type || !dataSource) return null;
    return { id, type, dataSource };
  } catch {
    return null;
  }
}

/** Full browser URL that logs in with `token` and opens the target directly. */
export function buildClientUrl(
  baseUrl: string,
  token: string,
  target: ClientTarget,
): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}/?token=${encodeURIComponent(token)}#/client/${encodeClientIdentifier(target)}`;
}

/** Logged-in Guacamole home page (no specific client). */
export function buildHomeUrl(baseUrl: string, token?: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return token ? `${base}/?token=${encodeURIComponent(token)}` : `${base}/`;
}
