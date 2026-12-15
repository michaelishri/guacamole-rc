import type { KeyValueStore } from "./storage";

/** In-memory KeyValueStore for tests and non-persistent flows. Kept free of @raycast/api imports so unit tests can use it under plain Node/vitest. */
export class MemoryStore implements KeyValueStore {
  private readonly map = new Map<string, unknown>();

  async get<T>(key: string): Promise<T | undefined> {
    return this.map.get(key) as T | undefined;
  }
  async set(key: string, value: unknown): Promise<void> {
    this.map.set(key, value);
  }
  async remove(key: string): Promise<void> {
    this.map.delete(key);
  }
}
