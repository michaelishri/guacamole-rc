# Guacamole for Raycast

Connect to [Apache Guacamole](https://guacamole.apache.org/) hosts (RDP, SSH, VNC, Telnet, Kubernetes) without opening a browser tab first. Authenticate once per session (including a TOTP authenticator code when your instance requires it), then pick a host — the session opens in your browser, already signed in, straight into the remote desktop.

## Commands

- **Connect to Host** — opens silently on your last instance if its session token is still valid. If it expired, you pick an instance (or a recent host, which connects after sign-in) first — TOTP is only asked for after you choose. Every sign-in screen has a **Switch Instance** escape back to the picker. Recently used (and pinned) hosts appear at the top of the host list.
- **Recent Hosts** — just your recent/pinned hosts.
- **Manage Instances** — add, edit, delete, and test multiple Guacamole instances (different servers, accounts, and sign-in methods).

## Setup

1. Run **Manage Instances → Add Instance**.
2. Enter a display name, the Guacamole base URL (including context path, e.g. `https://guac.example.com/guacamole`), your username, and the sign-in method.
3. Optionally enter your password and let the extension save it. The instance is probed immediately: unreachable server, rejected password, TOTP-required, and enrollment-needed are all reported distinctly.
4. Run **Connect to Host**, pick the host, press Enter.

### TOTP enrollment

If your account hasn't enrolled an authenticator yet, Connect guides you through enrollment in Raycast: it shows the QR code (and the secret key / setup URI for manual entry), you add the account to your authenticator app, then enter the current code to confirm — Guacamole confirms the key on that same login. A wrong code can be retried with a fresh one; the same QR/secret stays valid. If you cancel and sign in again, Guacamole generates a new secret (delete the half-added app entry). Enrolling in the browser still works too. Afterwards, TOTP codes are asked for right inside Raycast every time a fresh session is needed.

### Duo / SSO instances

Instances using Duo or single sign-on (OIDC/SAML/CAS) redirect fields are detected and handed off to the browser. Deep-linking hosts could not be completed for these yet, because the resulting token is bound to the browser session that performed the redirect — pick the host in Guacamole after signing in.

## Security model

- **Passwords and auth tokens live in the macOS Keychain** (`security` CLI generic passwords, one entry per instance+username), never in Raycast LocalStorage. LocalStorage only holds non-secret data: instance metadata, recent-host history, session metadata (data source, username).
- Choosing `keychain` over a native module like `keytar` keeps the extension bundleable by Raycast. Tradeoff: the secret briefly appears in the `security` process arguments on your own machine.
- TOTP secrets are **never stored**. Codes are prompted at connect time; optionally auto-generating codes from a stored secret would defeat the possession factor, so this extension doesn't.
- Deep links put the auth token in the browser URL (`?token=…`), which is Guacamole's native mechanism — it will appear in that browser tab's history. Tokens expire after ~60 minutes idle by default on the server.
- Errors shown in toasts are scrubbed for passwords/codes/tokens.
- HTTPS is strongly recommended. Plain HTTP instances (LAN/dev) work but credentials cross the network in cleartext.

## How it works

- Login is `POST {baseUrl}/api/tokens`. When TOTP is required the server replies `INSUFFICIENT_CREDENTIALS` with a `GUAC_TOTP_CODE` field; the retry adds `guac-totp=<code>` to the same form. Codes are single-use and short-lived, so the prompt appears immediately after the password step.
- Hosts come from `GET /api/session/data/{dataSource}/connections` (+ `connectionGroups` for group paths). Balancing groups are connectable targets too.
- Opening a host uses the webapp's own client route: `{baseUrl}/?token=…#/client/{base64url(id␀type␀dataSource)}`.
- Recent hosts are recorded locally on every connect and shown pinned-first/recent-first, independent of the server's list.

## Requirements

- macOS with Raycast (the Keychain integration uses macOS `security`, so this extension is macOS-only).
- A reachable Apache Guacamole 1.5/1.6 webapp. For TOTP, the server needs the `guacamole-auth-totp` extension over database authentication, per the upstream manual.

## Troubleshooting

Run `npm run dev` in a terminal — the extension logs every step to that console with a `[guacamole]` prefix (API calls with parameter names only, login outcome, data sources queried, per-source connection counts, and full errors). Passwords, TOTP codes, and tokens are never logged.

- **"No hosts returned" after sign-in** — the empty-state message names the data sources that were queried. Connections are loaded from _every_ data source in the token response's `availableDataSources` (e.g. an LDAP-authenticated user may have connections under the PostgreSQL source). If it still shows 0, check in the Guacamole web UI that the account actually has connections/permissions, and compare against the `[guacamole] GET connections ... count=` lines in the dev console.
- **"Couldn't load hosts"** — the underlying API error (status/type/message) is shown on the empty state and in the console.
- **Hosts show for browsing but a connection won't open** — check the `[guacamole] connectTo ...` line for the target's data source; deep links are built per-source.

## Development

```sh
npm install
npm run dev      # requires the Raycast desktop app (macOS)
npm test         # vitest unit tests (no Raycast needed)
npm run typecheck
npm run lint
```

Core logic (Guacamole client, auth classification, deep-link encoding, stores) is UI-independent and covered by unit tests with injected fetch/store/secrets.

