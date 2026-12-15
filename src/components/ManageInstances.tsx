import { useEffect, useState } from "react";
import {
  Action,
  ActionPanel,
  Alert,
  Icon,
  List,
  Toast,
  confirmAlert,
  launchCommand,
  LaunchType,
  showToast,
  useNavigation,
  Keyboard,
} from "@raycast/api";
import { instanceStore, recentStore, secretStore } from "../lib/appStores";
import { attemptLogin } from "../lib/guac/auth";
import { GuacClient } from "../lib/guac/client";
import { buildHomeUrl } from "../lib/guac/deeplink";
import { scrubSecrets } from "../lib/guac/errors";
import { saveInstance } from "../lib/instanceService";
import type { GuacInstance } from "../types";
import InstanceForm from "./InstanceForm";

const AUTH_LABELS: Record<GuacInstance["authType"], string> = {
  password: "Password",
  "password-totp": "Password + TOTP",
  "sso-redirect": "SSO / Duo",
};

export default function ManageInstances() {
  const { push, pop } = useNavigation();
  const [instances, setInstances] = useState<GuacInstance[] | undefined>(
    undefined,
  );

  async function reload(): Promise<GuacInstance[]> {
    const list = await instanceStore.list();
    setInstances(list);
    return list;
  }

  useEffect(() => {
    void reload();
  }, []);

  function toastFor(outcome: string, message: string, name: string): void {
    void showToast({
      style:
        outcome === "invalid" ||
        outcome === "unreachable" ||
        outcome === "error"
          ? Toast.Style.Failure
          : Toast.Style.Success,
      title: name,
      message,
    });
  }

  function pushForm(existing?: GuacInstance): void {
    push(
      <InstanceForm
        instance={existing}
        onSubmit={async (input) => {
          try {
            const result = await saveInstance(
              instanceStore,
              secretStore,
              input,
              existing?.id,
            );
            toastFor(result.outcome, result.message, result.instance.name);
            await reload();
          } catch (err) {
            await showToast({
              style: Toast.Style.Failure,
              title: "Could not save instance",
              message:
                err instanceof Error
                  ? scrubSecrets(err.message)
                  : "Unknown error",
            });
            return;
          }
          pop();
        }}
      />,
    );
  }

  async function testConnection(inst: GuacInstance): Promise<void> {
    await showToast({
      style: Toast.Style.Animated,
      title: `Testing ${inst.name}…`,
    });
    const client = new GuacClient(inst.baseUrl);
    if (!(await client.ping())) {
      await showToast({
        style: Toast.Style.Failure,
        title: `${inst.name} unreachable`,
        message: `${inst.baseUrl} did not answer. Check the URL, VPN, and that Guacamole is running.`,
      });
      return;
    }
    let password: string | null = null;
    try {
      password = await secretStore.getPassword(inst.id, inst.username);
    } catch {
      /* ignore */
    }
    if (!password) {
      await showToast({
        style: Toast.Style.Success,
        title: `${inst.name} reachable`,
        message:
          "No saved password to test a login with — Connect will prompt you.",
      });
      return;
    }
    const outcome = await attemptLogin(client, inst.username, password);
    const messages: Record<
      string,
      { style: Toast.Style; title: string; message: string }
    > = {
      ok: {
        style: Toast.Style.Success,
        title: `${inst.name}: login OK`,
        message: `Signed in as ${inst.username}.`,
      },
      "needs-totp": {
        style: Toast.Style.Success,
        title: `${inst.name}: password OK`,
        message: "TOTP will be asked for when you connect.",
      },
      "enrollment-required": {
        style: Toast.Style.Failure,
        title: `${inst.name}: enrollment needed`,
        message: "Open it in your browser to enroll your authenticator.",
      },
      redirect: {
        style: Toast.Style.Success,
        title: `${inst.name}: browser sign-in`,
        message: "This instance uses Duo/SSO in the browser.",
      },
      invalid: {
        style: Toast.Style.Failure,
        title: `${inst.name}: login rejected`,
        message:
          "The saved password no longer works. Edit the instance to update it.",
      },
      error: {
        style: Toast.Style.Failure,
        title: `${inst.name}: error`,
        message: scrubSecrets(
          outcome.status === "error" ? outcome.error.message : "",
        ),
      },
    };
    const m = messages[outcome.status];
    if (m) await showToast(m);
  }

  async function logout(inst: GuacInstance): Promise<void> {
    const session = await instanceStore
      .getSession(inst.id)
      .catch(() => undefined);
    const tokenUser = session?.username ?? inst.username;
    let token: string | null = null;
    try {
      token = await secretStore.getToken(inst.id, tokenUser);
    } catch {
      /* ignore */
    }
    if (token) await new GuacClient(inst.baseUrl).revokeToken(token);
    try {
      await secretStore.deleteToken(inst.id, tokenUser);
    } catch {
      /* ignore */
    }
    await instanceStore.clearSession(inst.id).catch(() => {});
    await showToast({
      style: Toast.Style.Success,
      title: `Signed out of ${inst.name}`,
      message: "Saved password kept in Keychain.",
    });
    await reload();
  }

  async function clearPassword(inst: GuacInstance): Promise<void> {
    try {
      await secretStore.deletePassword(inst.id, inst.username);
    } catch {
      /* ignore */
    }
    await showToast({
      style: Toast.Style.Success,
      title: "Saved password removed",
      message: inst.name,
    });
  }

  async function deleteInstance(inst: GuacInstance): Promise<void> {
    const confirmed = await confirmAlert({
      title: `Delete ${inst.name}?`,
      message:
        "This removes the instance, its recents, and its Keychain password/token. Hosts on the server are not affected.",
      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
    }).catch(() => false);
    if (!confirmed) return;
    try {
      await secretStore.deletePassword(inst.id, inst.username);
    } catch {
      /* ignore */
    }
    try {
      await secretStore.deleteToken(inst.id, inst.username);
    } catch {
      /* ignore */
    }
    await recentStore.removeInstance(inst.id);
    await instanceStore.remove(inst.id);
    await showToast({
      style: Toast.Style.Success,
      title: `Deleted ${inst.name}`,
    });
    await reload();
  }

  if (instances && !instances.length) {
    return (
      <List isLoading={false}>
        <List.EmptyView
          icon={Icon.Desktop}
          title="No instances configured"
          description="Add your first Guacamole instance. You'll need its URL, your username, and (if you want one-tap reconnects) your password — stored in the macOS Keychain."
          actions={
            <ActionPanel>
              <Action
                title="Add Instance"
                icon={Icon.Plus}
                onAction={() => pushForm()}
              />
            </ActionPanel>
          }
        />
      </List>
    );
  }

  return (
    <List isLoading={!instances} searchBarPlaceholder="Search instances…">
      {(instances ?? []).map((inst) => (
        <List.Item
          key={inst.id}
          id={inst.id}
          title={inst.name}
          subtitle={inst.baseUrl}
          icon={{ source: inst.isDefault ? Icon.Star : Icon.Desktop }}
          accessories={[
            ...(inst.isDefault ? [{ text: "Default" }] : []),
            { text: inst.username },
            { text: AUTH_LABELS[inst.authType] },
          ]}
          actions={
            <ActionPanel>
              <Action
                title="Edit Instance"
                icon={Icon.Pencil}
                onAction={() => pushForm(inst)}
              />
              <Action
                title="Test Connection"
                icon={Icon.Wifi}
                onAction={() => void testConnection(inst)}
              />
              <Action
                title="Connect Hosts"
                icon={Icon.Play}
                onAction={async () => {
                  await instanceStore
                    .setLastInstanceId(inst.id)
                    .catch(() => {});
                  await launchCommand({
                    name: "connect",
                    type: LaunchType.UserInitiated,
                  }).catch(() => {});
                }}
              />
              {!inst.isDefault ? (
                <Action
                  title="Set as Default"
                  icon={Icon.Star}
                  onAction={async () => {
                    await instanceStore.setDefault(inst.id);
                    await showToast({
                      style: Toast.Style.Success,
                      title: `${inst.name} is now the default`,
                    });
                    await reload();
                  }}
                />
              ) : null}
              <Action.OpenInBrowser
                title="Open in Browser"
                url={buildHomeUrl(inst.baseUrl)}
              />
              <Action
                title="Add Another Instance"
                icon={Icon.Plus}
                shortcut={Keyboard.Shortcut.Common.New}
                onAction={() => pushForm()}
              />
              <ActionPanel.Section title="Credentials">
                <Action
                  title="Sign out (Revoke Token)"
                  icon={Icon.Lock}
                  onAction={() => void logout(inst)}
                />
                <Action
                  title="Remove Saved Password"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  onAction={() => void clearPassword(inst)}
                />
              </ActionPanel.Section>
              <ActionPanel.Section title="Danger Zone">
                <Action
                  title={`Delete ${inst.name}`}
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  onAction={() => void deleteInstance(inst)}
                />
              </ActionPanel.Section>
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
