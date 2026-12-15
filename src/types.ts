/**
 * Shared types for the Guacamole Raycast extension.
 *
 * Secrets (passwords, auth tokens) are intentionally NOT part of these
 * types: they live in the macOS Keychain (see lib/store/keychain.ts),
 * never in Raycast LocalStorage.
 */

/** How a user authenticates against an instance. */
export type AuthType = "password" | "password-totp" | "sso-redirect";

/** A configured Guacamole server (one webapp deployment). */
export interface GuacInstance {
  /** Stable UUID, used as the Keychain service suffix and recents key. */
  id: string;
  /** Human-readable name shown in Raycast, e.g. "Prod", "Home lab". */
  name: string;
  /**
   * Base URL of the Guacamole webapp, normalized: no trailing slash,
   * context path preserved (e.g. "https://guac.example.com/guacamole"
   * or "https://guac.example.com" when served from the root).
   */
  baseUrl: string;
  /** Default Guacamole username for this instance (editable at login). */
  username: string;
  authType: AuthType;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Non-secret session metadata persisted in LocalStorage. */
export interface SessionRecord {
  instanceId: string;
  /** Authenticating data source returned by POST /api/tokens, e.g. "postgresql". */
  dataSource: string;
  /**
   * All data sources available to the user (may include sources other
   * than the authenticating one, e.g. LDAP auth + PostgreSQL connections).
   * Connections must be queried per source in this list.
   */
  availableDataSources?: string[];
  username: string;
  obtainedAt: number;
}

/** Raw connection object as returned by GET /api/session/data/{ds}/connections. */
export interface GuacConnection {
  identifier: string;
  name: string;
  /** Identifier of the parent connection group, or "ROOT". */
  parentIdentifier: string;
  protocol: string;
  activeConnections?: number;
  parameters?: Record<string, string | undefined>;
  attributes?: Record<string, string | undefined>;
  [key: string]: unknown;
}

/** Raw connection group as returned by GET .../connectionGroups. */
export interface GuacConnectionGroup {
  identifier: string;
  name: string;
  parentIdentifier: string;
  /** "ROOT" for the root group, otherwise "ORGANIZATIONAL" or "BALANCING". */
  type: string;
  activeConnections?: number;
  [key: string]: unknown;
}

/**
 * A flattened, display-ready connectable target: a connection, or a
 * BALANCING connection group (connecting to it lets Guacamole pick a member).
 */
export interface FlatTarget {
  /** Connection/group identifier within its data source. */
  id: string;
  name: string;
  protocol: string;
  /** "c" for connection, "g" for connection group (Guacamole client types). */
  type: "c" | "g";
  dataSource: string;
  /** "Prod / Web servers" style path from connection groups, "" at root. */
  groupPath: string;
  activeConnections?: number;
}

/** A previously connected host, persisted in LocalStorage. */
export interface RecentConnection {
  instanceId: string;
  connectionId: string;
  /** "c" or "g". */
  type: "c" | "g";
  name: string;
  protocol: string;
  groupPath: string;
  lastUsedAt: number;
  useCount: number;
  pinned: boolean;
}

/**
 * One entry of the `expected` array in a Guacamole API error body
 * (org.apache.guacamole.form.Field subclasses serialize their getters).
 */
export interface ExpectedField {
  name: string;
  type: string;
  /** REDIRECT fields only: where the browser must be sent (Duo/SSO). */
  redirectUrl?: string;
  /** GUAC_TOTP_CODE enrollment only: base32 secret to enroll with. */
  secret?: string;
  qrCode?: string;
  keyUri?: string;
  digits?: number;
  issuer?: string;
  mode?: string;
  period?: number;
  [key: string]: unknown;
}

/** Body of a failed Guacamole REST call (org.apache.guacamole.rest.APIError). */
export interface ApiErrorBody {
  type?: string;
  message?: string;
  expected?: ExpectedField[];
  statusCode?: number | null;
  [key: string]: unknown;
}

/** Successful POST /api/tokens response. */
export interface TokenResponse {
  authToken: string;
  username: string;
  dataSource: string;
  /**
   * Every data source available to this session. The authenticating
   * provider (`dataSource`) may expose no connections at all while
   * another listed source (e.g. the JDBC provider) holds them all —
   * the Guacamole webapp queries connections across all of these.
   */
  availableDataSources: string[];
}
