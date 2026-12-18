import {
  Action,
  ActionPanel,
  Form,
  Icon,
  showToast,
  Toast,
} from "@raycast/api";
import type { GuacInstance } from "../types";

/**
 * Second-factor prompt. Rendered when Guacamole replies
 * INSUFFICIENT_CREDENTIALS with a GUAC_TOTP_CODE field. Codes are
 * single-use with a short (default 30s) window — submit promptly,
 * and request a fresh code from your authenticator app on retry.
 *
 * mode="enroll" is the confirmation step of first-time enrollment:
 * same submission mechanics (the server confirms the key when the
 * code verifies), different wording, and cancel returns to the
 * enrollment material instead of abandoning sign-in.
 */
export default function TotpForm({
  instance,
  username,
  errorMessage,
  onSubmit,
  onCancel,
  onSwitchInstance,
  mode = "verify",
  digits = 6,
}: {
  instance: GuacInstance;
  username: string;
  errorMessage?: string;
  onSubmit: (code: string) => void | Promise<void>;
  onCancel: () => void;
  /** Escape hatch: abandon this instance and return to the picker. */
  onSwitchInstance?: () => void;
  mode?: "verify" | "enroll";
  digits?: number;
}) {
  const enroll = mode === "enroll";
  const placeholder =
    digits === 8 ? "12345678" : digits === 7 ? "1234567" : "123456";
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={enroll ? "Confirm Enrollment & Sign in" : "Verify & Sign in"}
            icon={Icon.Lock}
            onSubmit={async (values: { code: string }) => {
              const code = values.code.replace(/\s+/g, "");
              if (!/^\d{6,8}$/.test(code)) {
                await showToast({
                  style: Toast.Style.Failure,
                  title: `Enter the ${digits}-digit code`,
                  message: "Check your authenticator app for a fresh code.",
                });
                return;
              }
              await onSubmit(code);
            }}
          />
          <Action
            title={enroll ? "Back to Enrollment" : "Cancel Sign-In"}
            icon={Icon.XMarkCircle}
            onAction={onCancel}
          />
          {onSwitchInstance ? (
            <Action
              title="Switch Instance"
              icon={Icon.ArrowLeft}
              shortcut={{ modifiers: ["cmd", "shift"], key: "i" }}
              onAction={onSwitchInstance}
            />
          ) : null}
        </ActionPanel>
      }
    >
      <Form.Description
        title={
          enroll
            ? `Confirm enrollment — ${instance.name}`
            : `Verify it's you — ${instance.name}`
        }
        text={
          errorMessage ??
          (enroll
            ? `Enter the current code shown in your authenticator app for the new ${username} entry. If it verifies, enrollment is confirmed and you'll sign straight in. Codes expire quickly and can only be used once — grab a fresh one and retry if needed; the QR/secret from the previous screen stays valid.`
            : `Enter the authentication code from your authenticator app for ${username}. Codes expire quickly and can only be used once — submit right away, or grab a fresh code and retry.`)
        }
      />
      <Form.TextField
        id="code"
        title="Authentication Code"
        placeholder={placeholder}
        autoFocus
      />
    </Form>
  );
}
