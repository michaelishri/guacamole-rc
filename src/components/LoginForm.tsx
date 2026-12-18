import {
  Action,
  ActionPanel,
  Form,
  Icon,
  showToast,
  Toast,
} from "@raycast/api";
import type { GuacInstance } from "../types";

export interface LoginFormValues {
  username: string;
  password: string;
  remember: boolean;
}

/**
 * First-factor login. Shown when there is no cached token and no
 * Keychain password for the instance (or the saved one was rejected).
 * If the instance requires TOTP, the flow advances to TotpForm next —
 * the code is only checked at submit time, so asking after the
 * password does not waste its 30s window.
 */
export default function LoginForm({
  instance,
  errorMessage,
  onSubmit,
  onSwitchInstance,
}: {
  instance: GuacInstance;
  errorMessage?: string;
  onSubmit: (values: LoginFormValues) => void | Promise<void>;
  /** Escape hatch: abandon this instance and return to the picker. */
  onSwitchInstance?: () => void;
}) {
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Sign in"
            onSubmit={async (values: LoginFormValues) => {
              if (!values.username.trim()) {
                await showToast({
                  style: Toast.Style.Failure,
                  title: "Username is required",
                });
                return;
              }
              if (!values.password) {
                await showToast({
                  style: Toast.Style.Failure,
                  title: "Password is required",
                });
                return;
              }
              await onSubmit(values);
            }}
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
        title={`Sign in to ${instance.name}`}
        text={
          errorMessage
            ? `${errorMessage}\n\nThe password is only used for this login${instance.authType === "password-totp" ? " and your authenticator code will be asked next" : ""}.`
            : `Sign in as ${instance.username}. The password is only used for this login${instance.authType === "password-totp" ? "; your authenticator code will be asked next" : ""}. ${instance.baseUrl}`
        }
      />
      <Form.TextField
        id="username"
        title="Username"
        defaultValue={instance.username}
        autoFocus
      />
      <Form.PasswordField id="password" title="Password" />
      <Form.Checkbox
        id="remember"
        title="Remember"
        label="Save password in macOS Keychain"
        defaultValue={true}
      />
    </Form>
  );
}
