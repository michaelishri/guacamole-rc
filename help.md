### Set Up a Guacamole Instance

1. Run **Manage Instances** and choose **Add Instance**.
2. Enter a display name (e.g. `Prod`), the Guacamole URL including its context path if any (e.g. `https://guac.example.com/guacamole`), your username, and the sign-in method.
3. Optionally enter your password. It is stored in the **macOS Keychain** — never in Raycast storage — so reconnects need no typing. Leave it off if you prefer to be prompted each session.
4. Run **Connect to Host**, search for a host, and press Enter. If your instance uses TOTP, you'll be asked for the current authenticator code right after sign-in.

If Guacamole says TOTP enrollment is required, Connect shows the enrollment QR code and secret: add the account to your authenticator app (scan or type the secret), then confirm with the current code. Canceling and signing in again generates a new secret, so finish the entry you started or delete it from your app.

### Duo / SSO instances

For Duo or single sign-on, the extension opens the browser sign-in page. Complete it there and pick your host in Guacamole — deep-linking isn't possible for redirect-based sign-in yet.
