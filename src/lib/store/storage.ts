import { LocalStorage } from "@raycast/api";

/**
 * Tiny async KV abstraction over Raycast LocalStorage.
 *
 * The store modules depend on this interface (not on LocalStorage
 * directly) so unit tests can inject an in-memory implementation.
 * LocalStorage is for NON-SECRET data only (instances metadata,
 * recents, session metadata) — it is not encrypted. Passwords and
 * auth tokens belong in the macOS Keychain (keychain.ts).
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export const raycastStore: KeyValueStore = {
  async get<T>(key: string): Promise<T | undefined> {
    const raw = await LocalStorage.getItem<string>(key);
    if (raw == null) return undefined;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  },
  async set(key: string, value: unknown): Promise<void> {
    await LocalStorage.setItem(key, JSON.stringify(value));
  },
  async remove(key: string): Promise<void> {
    await LocalStorage.removeItem(key);
  },
};

export { MemoryStore } from "./memory";
