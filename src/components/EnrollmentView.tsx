import { Action, ActionPanel, Detail, Icon } from "@raycast/api";
import { formatSecret, type EnrollmentInfo } from "../lib/guac/enrollment";
import { buildHomeUrl } from "../lib/guac/deeplink";
import type { GuacInstance } from "../types";

/**
 * First-time TOTP enrollment material, as returned by the server in
 * the GUAC_TOTP_CODE field. The user adds the entry to their
 * authenticator app (scan QR or type the secret), then confirms with
 * a live code — the server confirms the key on that attempt.
 *
 * The secret is displayed here deliberately (enrollment is impossible
 * without it) and kept in memory only: never persisted, never logged.
 * The server generates a NEW secret on each password-only attempt
 * while unconfirmed, so canceling and signing in again invalidates
 * whatever was scanned this time.
 */
export default function EnrollmentView({
  instance,
  info,
  onConfirm,
  onCancel,
  onSwitchInstance,
}: {
  instance: GuacInstance;
  info: EnrollmentInfo;
  onConfirm: () => void;
  onCancel: () => void;
  /** Escape hatch: abandon enrollment here and return to the picker. */
  onSwitchInstance?: () => void;
}) {
  const account = info.username ?? instance.username;
  return (
    <Detail
      navigationTitle={`Set up 2FA — ${instance.name}`}
      markdown={[
        `# Set up two-factor authentication — ${instance.name}`,
        "",
        `Your **${account}** account (${info.issuer}) isn't enrolled yet. Add it to your authenticator app, then confirm with a live code — that completes enrollment and signs you in.`,
        "",
        "## 1. Add to your authenticator app",
        "",
        ...(info.qrCode ? [`![Enrollment QR Code](${info.qrCode})`, ""] : []),
        `Scan the QR code above with your authenticator app (or add the account manually):`,
        "",
        `- **Issuer:** ${info.issuer}`,
        `- **Account:** ${account}`,
        ...(info.secret
          ? [
              "",
              "**Secret key (manual entry):**",
              "",
              "```",
              formatSecret(info.secret),
              "```",
            ]
          : []),
        "",
        "_Treat the secret like a password. If you cancel and sign in again, Guacamole generates a new secret and this one stops working — delete the entry from your app if you don't finish._",
        "",
        "## 2. Confirm",
        "",
        "Choose **I've Added It — Enter Code**, then enter the current code from the app. Wrong code? Retry with a fresh one — this QR/secret stays valid.",
      ].join("\n")}
      metadata={
        <Detail.Metadata>
          <Detail.Metadata.Label title="Issuer" text={info.issuer} />
          <Detail.Metadata.Label title="Account" text={account} />
          <Detail.Metadata.Label title="Digits" text={String(info.digits)} />
          <Detail.Metadata.Label title="Period" text={`${info.period}s`} />
          <Detail.Metadata.Label title="Algorithm" text={info.mode} />
          <Detail.Metadata.Separator />
          <Detail.Metadata.Label title="Instance" text={instance.name} />
        </Detail.Metadata>
      }
      actions={
        <ActionPanel>
          <Action
            title="I've Added It — Enter Code"
            icon={Icon.Lock}
            onAction={onConfirm}
          />
          {info.secret ? (
            <Action.CopyToClipboard
              title="Copy Secret Key"
              content={info.secret}
            />
          ) : null}
          {info.keyUri ? (
            <Action.CopyToClipboard
              title="Copy Setup URI"
              content={info.keyUri}
            />
          ) : null}
          <Action.OpenInBrowser
            title="Enroll in Browser Instead"
            url={buildHomeUrl(instance.baseUrl)}
          />
          {onSwitchInstance ? (
            <Action
              title="Switch Instance"
              icon={Icon.ArrowLeft}
              shortcut={{ modifiers: ["cmd", "shift"], key: "i" }}
              onAction={onSwitchInstance}
            />
          ) : null}
          <Action
            title="Cancel Enrollment"
            icon={Icon.XMarkCircle}
            style={Action.Style.Destructive}
            onAction={onCancel}
          />
        </ActionPanel>
      }
    />
  );
}
