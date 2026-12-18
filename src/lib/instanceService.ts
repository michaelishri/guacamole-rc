import { attemptLogin } from "./guac/auth";
import { GuacClient } from "./guac/client";
import { scrubSecrets } from "./guac/errors";
import type { InstanceStore } from "./store/instances";
import type { SecretStore } from "./store/keychain";
import type { AuthType, GuacInstance } from "../types";

export interface SaveInstanceInput {
  name: string;
  baseUrl: string;
  username: string;
  authType: AuthType;
  isDefault: boolean;
  /** Typed password; empty/undefined = leave any saved password untouched. */
  password?: string;
  /** Store `password` in the Keychain (only when login doesn't reject it). */
  savePassword: boolean;
}

export type TestOutcome =
  | "untested"
  | "unreachable"
  | "ok"
  | "needs-totp"
  | "enrollment-required"
  | "redirect"
  | "invalid"
  | "error";

export interface SaveInstanceResult {
  instance: GuacInstance;
  outcome: TestOutcome;
  /** Human-readable, secret-scrubbed explanation for a toast. */
  message: string;
}

/**
 * Save (add or update) an instance, then — when a password was typed —
 * probe it: reachability + a real login attempt. The typed password is
 * stored in the Keychain unless the server explicitly rejects it, so a
 * typo doesn't poison later reconnects. A TOTP-protected instance
 * reports "needs-totp" (password accepted; code asked on Connect).
 */
export async function saveInstance(
  instances: InstanceStore,
  secrets: SecretStore,
  input: SaveInstanceInput,
  existingId?: string,
): Promise<SaveInstanceResult> {
  const instance = existingId
    ? await instances.update(existingId, input)
    : await instances.add(input);

  const password = input.password?.length ? input.password : undefined;
  if (!password) {
    return { instance, outcome: "untested", message: "Instance saved." };
  }

  const client = new GuacClient(instance.baseUrl);
  if (!(await client.ping())) {
    if (input.savePassword) {
      await secrets
        .setPassword(instance.id, instance.username, password)
        .catch(() => {});
    }
    return {
      instance,
      outcome: "unreachable",
      message: `Saved ${instance.name}, but ${instance.baseUrl} did not answer. Check the URL/VPN.`,
    };
  }

  const outcome = await attemptLogin(client, instance.username, password);
  switch (outcome.status) {
    case "ok": {
      if (input.savePassword) {
        await secrets
          .setPassword(instance.id, instance.username, password)
          .catch(() => {});
      }
      await secrets
        .setToken(
          instance.id,
          outcome.token.username || instance.username,
          outcome.token.authToken,
        )
        .catch(() => {});
      await instances.setSession({
        instanceId: instance.id,
        dataSource: outcome.token.dataSource,
        availableDataSources: outcome.token.availableDataSources,
        username: outcome.token.username || instance.username,
        obtainedAt: Date.now(),
      });
      return {
        instance,
        outcome: "ok",
        message: `${instance.name} connected as ${instance.username}.`,
      };
    }
    case "needs-totp":
      if (input.savePassword) {
        await secrets
          .setPassword(instance.id, instance.username, password)
          .catch(() => {});
      }
      return {
        instance,
        outcome: "needs-totp",
        message: `Password accepted for ${instance.name}. You'll be asked for your TOTP code when you connect.`,
      };
    case "enrollment-required":
      if (input.savePassword) {
        await secrets
          .setPassword(instance.id, instance.username, password)
          .catch(() => {});
      }
      return {
        instance,
        outcome: "enrollment-required",
        message: `${instance.name} needs TOTP enrollment — run Connect to Host to enroll in Raycast (QR code + confirmation code).`,
      };
    case "redirect":
      return {
        instance,
        outcome: "redirect",
        message: `${instance.name} uses browser (Duo/SSO) sign-in; no password was saved.`,
      };
    case "invalid":
      return {
        instance,
        outcome: "invalid",
        message: `Saved ${instance.name}, but Guacamole rejected that username/password — it was not saved.`,
      };
    case "error":
      if (input.savePassword) {
        await secrets
          .setPassword(instance.id, instance.username, password)
          .catch(() => {});
      }
      return {
        instance,
        outcome: "error",
        message: scrubSecrets(outcome.error.message),
      };
  }
}
