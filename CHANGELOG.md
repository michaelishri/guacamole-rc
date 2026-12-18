# Guacamole Changelog

## 1.0.4 — 2026-12-18

Maintenance re-release of 1.0.3; no functional changes.

## 1.0.3 — 2026-12-18

- Fixed TOTP prompts being shown for the wrong instance (and failing) when switching instances while a sign-in was still in flight; stale sign-in attempts are now discarded instead of overwriting the current instance's screens

## 1.0.2 — 2026-12-18

Maintenance re-release of 1.0.1; no functional changes.

## 1.0.1 — 2026-12-18

- Connect now opens on an instance picker when the previous instance's session expired, instead of immediately demanding that instance's TOTP code; recent hosts from any instance can be picked and connect automatically after sign-in
- Switch Instance escape hatch on every sign-in screen (login, TOTP, enrollment, redirect)

## 1.0.0 — 2026-12-18

First release.

- Connect to Apache Guacamole hosts (RDP, SSH, VNC, Telnet, Kubernetes) from Raycast; sessions open in the browser via Guacamole deep links
- Multiple Guacamole instances with per-instance usernames, sessions, and recent-host history
- TOTP MFA answered in Raycast, including first-time enrollment (QR code + manual secret entry, code confirmation)
- Passwords and session tokens stored in the macOS Keychain; never in extension storage
- Recently connected hosts pinned/recent-first, with a dedicated Recent Hosts command
