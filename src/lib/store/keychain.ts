import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Secret storage for Guacamole passwords and auth tokens.
 *
 * Implementation: the macOS `security` CLI (generic passwords) invoked
 * via execFile with an argv array — never a shell string, so secrets
 * with spaces/quotes/$() cannot be interpreted. Why not keytar? Native
 * modules are painful to bundle for Raycast extensions; `security` is
 * always present on macOS. Tradeoff (documented in README): the secret
 * briefly appears in the `security` process argv on this machine.
 *
 * Layout: service = `raycast-guacamole:{instanceId}`,
 * account     = `password:{username}` | `token:{username}`.
 */
export interface SecretStore {
  getPassword(instanceId: string, username: string): Promise<string | null>;
  setPassword(
    instanceId: string,
    username: string,
    password: string,
  ): Promise<void>;
  deletePassword(instanceId: string, username: string): Promise<void>;
  getToken(instanceId: string, username: string): Promise<string | null>;
  setToken(instanceId: string, username: string, token: string): Promise<void>;
  deleteToken(instanceId: string, username: string): Promise<void>;
}

export function keychainService(instanceId: string): string {
  return `raycast-guacamole:${instanceId}`;
}
export function passwordAccount(username: string): string {
  return `password:${username}`;
}
export function tokenAccount(username: string): string {
  return `token:${username}`;
}

/* --- Pure argv builders (unit-tested; the security CLI surface) --- */

export function buildFindArgs(service: string, account: string): string[] {
  return ["find-generic-password", "-s", service, "-a", account, "-w"];
}
export function buildAddArgs(
  service: string,
  account: string,
  secret: string,
): string[] {
  return [
    "add-generic-password",
    "-U",
    "-s",
    service,
    "-a",
    account,
    "-w",
    secret,
  ];
}
export function buildDeleteArgs(service: string, account: string): string[] {
  return ["delete-generic-password", "-s", service, "-a", account];
}

/** `security` exits 44 when the item does not exist. */
export function isItemNotFound(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 44;
}

type ExecFn = (file: string, args: string[]) => Promise<{ stdout: string }>;

export class MacKeychainSecretStore implements SecretStore {
  constructor(private readonly exec: ExecFn = defaultExec) {}

  private assertMac(): void {
    if (process.platform !== "darwin") {
      throw new Error(
        "Keychain storage requires macOS (the `security` command). This extension targets macOS.",
      );
    }
  }

  private async find(service: string, account: string): Promise<string | null> {
    this.assertMac();
    try {
      const { stdout } = await this.exec(
        "security",
        buildFindArgs(service, account),
      );
      // Strip only the trailing newline `security -w` appends — a password
      // could legitimately end in spaces.
      return stdout.replace(/\r?\n$/, "");
    } catch (err) {
      if (isItemNotFound(err)) return null;
      throw new Error(
        "Could not read the macOS Keychain. You may need to allow Raycast access when prompted.",
      );
    }
  }

  private async upsert(
    service: string,
    account: string,
    secret: string,
  ): Promise<void> {
    this.assertMac();
    try {
      await this.exec("security", buildAddArgs(service, account, secret));
    } catch {
      throw new Error("Could not save to the macOS Keychain.");
    }
  }

  private async remove(service: string, account: string): Promise<void> {
    this.assertMac();
    try {
      await this.exec("security", buildDeleteArgs(service, account));
    } catch (err) {
      if (!isItemNotFound(err))
        throw new Error("Could not delete from the macOS Keychain.");
    }
  }

  getPassword(instanceId: string, username: string): Promise<string | null> {
    return this.find(keychainService(instanceId), passwordAccount(username));
  }
  setPassword(
    instanceId: string,
    username: string,
    password: string,
  ): Promise<void> {
    return this.upsert(
      keychainService(instanceId),
      passwordAccount(username),
      password,
    );
  }
  deletePassword(instanceId: string, username: string): Promise<void> {
    return this.remove(keychainService(instanceId), passwordAccount(username));
  }
  getToken(instanceId: string, username: string): Promise<string | null> {
    return this.find(keychainService(instanceId), tokenAccount(username));
  }
  setToken(instanceId: string, username: string, token: string): Promise<void> {
    return this.upsert(
      keychainService(instanceId),
      tokenAccount(username),
      token,
    );
  }
  deleteToken(instanceId: string, username: string): Promise<void> {
    return this.remove(keychainService(instanceId), tokenAccount(username));
  }
}

async function defaultExec(
  file: string,
  args: string[],
): Promise<{ stdout: string }> {
  const { stdout } = await execFileAsync(file, args, { encoding: "utf8" });
  return { stdout: stdout as string };
}

/** In-memory SecretStore for tests / non-macOS development. Never used in production paths. */
export class MemorySecretStore implements SecretStore {
  private readonly map = new Map<string, string>();
  private key(instanceId: string, account: string): string {
    return `${instanceId}:${account}`;
  }
  async getPassword(
    instanceId: string,
    username: string,
  ): Promise<string | null> {
    return (
      this.map.get(this.key(instanceId, passwordAccount(username))) ?? null
    );
  }
  async setPassword(
    instanceId: string,
    username: string,
    password: string,
  ): Promise<void> {
    this.map.set(this.key(instanceId, passwordAccount(username)), password);
  }
  async deletePassword(instanceId: string, username: string): Promise<void> {
    this.map.delete(this.key(instanceId, passwordAccount(username)));
  }
  async getToken(instanceId: string, username: string): Promise<string | null> {
    return this.map.get(this.key(instanceId, tokenAccount(username))) ?? null;
  }
  async setToken(
    instanceId: string,
    username: string,
    token: string,
  ): Promise<void> {
    this.map.set(this.key(instanceId, tokenAccount(username)), token);
  }
  async deleteToken(instanceId: string, username: string): Promise<void> {
    this.map.delete(this.key(instanceId, tokenAccount(username)));
  }
}
