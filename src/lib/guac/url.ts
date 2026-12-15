/**
 * Base-URL handling for Guacamole instances.
 *
 * Users paste anything from "guac.example.com" to
 * "https://guac.example.com/guacamole/" — normalize to a canonical
 * "scheme://host[:port][/context]" with no trailing slash so every
 * downstream join is a simple `${baseUrl}/api/...`.
 */
export function normalizeBaseUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed)
    throw new Error(
      "Base URL is empty. Example: https://guac.example.com/guacamole",
    );

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error(`"${input}" is not a valid URL.`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(
      `Unsupported scheme "${url.protocol}". Use http:// or https://.`,
    );
  }
  if (!url.hostname) throw new Error(`"${input}" has no host name.`);
  if (url.username || url.password) {
    throw new Error(
      "Do not embed credentials in the URL — set the username in the instance instead.",
    );
  }
  if (url.search || url.hash) {
    throw new Error("Base URL must not contain a query string or fragment.");
  }

  const path = url.pathname.replace(/\/+$/, "");
  const normalized = `${url.origin}${path}`;
  return normalized;
}

export function isHttps(baseUrl: string): boolean {
  return baseUrl.startsWith("https://");
}
