import { GuacApiError, parseApiErrorBody } from "./errors";
import { logError, logInfo } from "../log";
import type {
  GuacConnection,
  GuacConnectionGroup,
  TokenResponse,
} from "../../types";

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * Minimal client for the Guacamole webapp REST API
 * ({baseUrl}/api/...), token auth via POST /api/tokens.
 *
 * Fetch is injectable for tests. Every failure throws GuacApiError
 * (HTTP/parse errors) — callers classify via its type/expected fields.
 */
export class GuacClient {
  readonly baseUrl: string;
  private readonly fetchFn: FetchFn;
  private readonly timeoutMs: number;

  constructor(
    baseUrl: string,
    fetchFn: FetchFn = fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchFn = fetchFn;
    this.timeoutMs = timeoutMs;
  }

  private async request(
    path: string,
    init: RequestInit = {},
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchFn(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new GuacApiError(
          0,
          undefined,
          `Timed out contacting ${this.baseUrl}`,
        );
      }
      throw new GuacApiError(
        0,
        undefined,
        `Could not reach ${this.baseUrl}. Check the URL, your network/VPN, and that Guacamole is running.`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async toError(response: Response): Promise<GuacApiError> {
    const text = await response.text().catch(() => "");
    return new GuacApiError(
      response.status,
      parseApiErrorBody(text),
      response.statusText
        ? `HTTP ${response.status} ${response.statusText}`
        : undefined,
    );
  }

  private authHeaders(token: string): Record<string, string> {
    return { "Guacamole-Token": token };
  }

  /**
   * POST /api/tokens. `params` is the full form body: normally
   * {username, password}, plus `guac-totp` (or Duo/SSO callback params)
   * when the server reported INSUFFICIENT_CREDENTIALS, or {token} to
   * re-validate an existing token (the webapp's updateCurrentToken flow).
   */
  async requestToken(params: Record<string, string>): Promise<TokenResponse> {
    // Log parameter NAMES only — never values (password/token/TOTP code).
    logInfo(
      `POST /api/tokens keys=[${Object.keys(params).join(",")}] base=${this.baseUrl}`,
    );
    const body = new URLSearchParams(params).toString();
    const response = await this.request("/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!response.ok) {
      const err = await this.toError(response);
      logError("POST /api/tokens failed", err);
      throw err;
    }
    const data = (await response.json()) as Partial<TokenResponse>;
    if (!data.authToken) {
      throw new GuacApiError(
        response.status,
        undefined,
        "Guacamole returned no auth token.",
      );
    }
    const dataSource = data.dataSource ?? "default";
    const availableDataSources = parseAvailableDataSources(
      data.availableDataSources,
      dataSource,
    );
    logInfo(
      `POST /api/tokens OK username=${data.username ?? params.username ?? ""} dataSource=${dataSource} availableDataSources=[${availableDataSources.join(",")}]`,
    );
    return {
      authToken: data.authToken,
      username: data.username ?? params.username ?? "",
      dataSource,
      availableDataSources,
    };
  }

  /** Re-validate a cached token by exchanging it for a (possibly same) fresh response. */
  async reauthenticate(token: string): Promise<TokenResponse> {
    return this.requestToken({ token });
  }

  private dataPath(dataSource: string, suffix: string): string {
    return `/api/session/data/${encodeURIComponent(dataSource)}${suffix}`;
  }

  async listConnections(
    token: string,
    dataSource: string,
  ): Promise<GuacConnection[]> {
    const response = await this.request(
      this.dataPath(dataSource, "/connections"),
      {
        headers: this.authHeaders(token),
      },
    );
    if (!response.ok) {
      const err = await this.toError(response);
      logError(`GET connections failed dataSource=${dataSource}`, err);
      throw err;
    }
    const connections = parseKeyedList<GuacConnection>(await response.json());
    logInfo(
      `GET connections dataSource=${dataSource} count=${connections.length}`,
    );
    return connections;
  }

  async listConnectionGroups(
    token: string,
    dataSource: string,
  ): Promise<GuacConnectionGroup[]> {
    const response = await this.request(
      this.dataPath(dataSource, "/connectionGroups"),
      {
        headers: this.authHeaders(token),
      },
    );
    if (!response.ok) {
      const err = await this.toError(response);
      logError(`GET connectionGroups failed dataSource=${dataSource}`, err);
      throw err;
    }
    const groups = parseKeyedList<GuacConnectionGroup>(await response.json());
    logInfo(
      `GET connectionGroups dataSource=${dataSource} count=${groups.length}`,
    );
    return groups;
  }

  /** Best-effort logout: revoke the token server-side. Never throws. */
  async revokeToken(token: string): Promise<void> {
    try {
      await this.request(`/api/tokens/${encodeURIComponent(token)}`, {
        method: "DELETE",
      });
    } catch {
      // Token may already be expired/revoked; local cleanup proceeds regardless.
    }
  }

  /**
   * Reachability probe for the instance form: GET /api/languages is public.
   * Resolves true if the server answered at all (even an error status from
   * a non-Guacamole HTTP service counts as "reachable but suspicious" —
   * reported by returning false only on network failure; tryLogin is the
   * authoritative check).
   */
  async ping(): Promise<boolean> {
    try {
      await this.request("/api/languages");
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Normalize the token response's availableDataSources: keep strings,
 * dedupe, and guarantee the authenticating dataSource is included so
 * callers always have at least one source to query.
 */
export function parseAvailableDataSources(
  raw: unknown,
  primary: string,
): string[] {
  const list: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string" && item && !list.includes(item)) {
        list.push(item);
      }
    }
  }
  if (primary && !list.includes(primary)) list.unshift(primary);
  return list.length ? list : [primary || "default"];
}

/**
 * Guacamole returns id-keyed objects ({ "1": {...}, "2": {...} }) for
 * collections. Accept that, a bare array, or an empty/null body, and
 * backfill `identifier` from the key when the value omits it.
 */
export function parseKeyedList<T extends { identifier: string }>(
  json: unknown,
): T[] {
  if (Array.isArray(json)) {
    return json.filter((x): x is T => Boolean(x && typeof x === "object"));
  }
  if (json && typeof json === "object") {
    return Object.entries(json as Record<string, unknown>).map(
      ([key, value]) => {
        const obj = (value && typeof value === "object" ? value : {}) as Record<
          string,
          unknown
        >;
        return {
          ...obj,
          identifier: typeof obj.identifier === "string" ? obj.identifier : key,
        } as T;
      },
    );
  }
  return [];
}
