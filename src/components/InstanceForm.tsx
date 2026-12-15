import {
  Action,
  ActionPanel,
  Form,
  Icon,
  showToast,
  Toast,
} from "@raycast/api";
import type { AuthType, GuacInstance } from "../types";
import type { SaveInstanceInput } from "../lib/instanceService";

interface InstanceFormValues {
  name: string;
  baseUrl: string;
  username: string;
  authType: AuthType;
  password?: string;
  savePassword: boolean;
  isDefault: boolean;
}

/**
 * Add/edit an instance. On submit the caller runs saveInstance()
 * (normalize + probe + optional Keychain store) and shows its toast.
 * Password blank on edit = keep whatever is saved in the Keychain.
 */
export default function InstanceForm({
  instance,
  onSubmit,
}: {
  instance?: GuacInstance;
  onSubmit: (input: SaveInstanceInput) => void | Promise<void>;
}) {
  const editing = Boolean(instance);
  return (
    <Form
      navigationTitle={
        editing ? `Edit ${instance?.name}` : "Add Guacamole Instance"
      }
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={editing ? "Save Instance" : "Add Instance"}
            icon={Icon.Checkmark}
            onSubmit={async (values: InstanceFormValues) => {
              const name = values.name.trim();
              const baseUrl = values.baseUrl.trim();
              const username = values.username.trim();
              if (!name || !baseUrl || !username) {
                await showToast({
                  style: Toast.Style.Failure,
                  title: "Name, URL, and username are all required",
                });
                return;
              }
              await onSubmit({
                name,
                baseUrl,
                username,
                authType: values.authType,
                isDefault: values.isDefault,
                password: values.password ?? "",
                savePassword: values.savePassword,
              });
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Description
        title={editing ? "Edit instance" : "New instance"}
        text={
          "The Guacamole webapp URL, including its context path if any (e.g. https://guac.example.com/guacamole). Passwords and tokens are kept in the macOS Keychain, not in Raycast storage."
        }
      />
      <Form.TextField
        id="name"
        title="Display Name"
        placeholder="Prod, Home lab…"
        defaultValue={instance?.name}
        autoFocus
      />
      <Form.TextField
        id="baseUrl"
        title="Base URL"
        placeholder="https://guac.example.com/guacamole"
        defaultValue={instance?.baseUrl}
      />
      <Form.TextField
        id="username"
        title="Username"
        placeholder="you"
        defaultValue={instance?.username}
      />
      <Form.Dropdown
        id="authType"
        title="Sign-In Method"
        defaultValue={instance?.authType ?? "password-totp"}
      >
        <Form.Dropdown.Item
          value="password-totp"
          title="Password + TOTP authenticator code"
        />
        <Form.Dropdown.Item value="password" title="Password only" />
        <Form.Dropdown.Item
          value="sso-redirect"
          title="SSO / Duo (browser sign-in)"
        />
      </Form.Dropdown>
      <Form.PasswordField
        id="password"
        title={editing ? "New Password (blank = keep)" : "Password"}
        info={
          editing
            ? "Leave blank to keep the password already saved in the Keychain."
            : undefined
        }
      />
      <Form.Checkbox
        id="savePassword"
        title="Keychain"
        label="Save password in macOS Keychain"
        defaultValue={true}
      />
      <Form.Checkbox
        id="isDefault"
        title="Default"
        label="Use as the default instance"
        defaultValue={instance?.isDefault ?? false}
      />
    </Form>
  );
}
