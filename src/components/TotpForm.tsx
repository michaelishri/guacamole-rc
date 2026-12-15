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
 */
export default function TotpForm({
  instance,
  username,
  errorMessage,
  onSubmit,
  onCancel,
}: {
  instance: GuacInstance;
  username: string;
  errorMessage?: string;
  onSubmit: (code: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Verify & Sign in"
            icon={Icon.Lock}
            onSubmit={async (values: { code: string }) => {
              const code = values.code.replace(/\s+/g, "");
              if (!/^\d{6,8}$/.test(code)) {
                await showToast({
                  style: Toast.Style.Failure,
                  title: "Enter the 6-digit code",
                  message: "Check your authenticator app for a fresh code.",
                });
                return;
              }
              await onSubmit(code);
            }}
          />
          <Action
            title="Cancel Sign-In"
            icon={Icon.XMarkCircle}
            onAction={onCancel}
          />
        </ActionPanel>
      }
    >
      <Form.Description
        title={`Verify it's you — ${instance.name}`}
        text={
          errorMessage ??
          `Enter the authentication code from your authenticator app for ${username}. Codes expire quickly and can only be used once — submit right away, or grab a fresh code and retry.`
        }
      />
      <Form.TextField
        id="code"
        title="Authentication Code"
        placeholder="123456"
        autoFocus
      />
    </Form>
  );
}
