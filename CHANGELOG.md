# Guacamole Changelog

## 1.0.0 — 2026-12-18

First release.

- Connect to Apache Guacamole hosts (RDP, SSH, VNC, Telnet, Kubernetes) from Raycast; sessions open in the browser via Guacamole deep links
- Multiple Guacamole instances with per-instance usernames, sessions, and recent-host history
- TOTP MFA answered in Raycast, including first-time enrollment (QR code + manual secret entry, code confirmation)
- Passwords and session tokens stored in the macOS Keychain; never in extension storage
- Recently connected hosts pinned/recent-first, with a dedicated Recent Hosts command
