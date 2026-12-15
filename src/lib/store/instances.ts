import { normalizeBaseUrl } from "../guac/url";
import type { KeyValueStore } from "./storage";
import type { GuacInstance, SessionRecord, AuthType } from "../../types";

const INSTANCES_KEY = "guacamole.instances.v1";
const SESSIONS_KEY = "guacamole.sessions.v1";
const LAST_INSTANCE_KEY = "guacamole.lastInstanceId.v1";

export interface InstanceInput {
  name: string;
  baseUrl: string;
  username: string;
  authType: AuthType;
  isDefault?: boolean;
}

export class InstanceStore {
  constructor(private readonly kv: KeyValueStore) {}

  async list(): Promise<GuacInstance[]> {
    const all = (await this.kv.get<GuacInstance[]>(INSTANCES_KEY)) ?? [];
    // Default first, then alphabetical — stable, predictable ordering.
    return [...all].sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async get(id: string): Promise<GuacInstance | undefined> {
    return (await this.kv.get<GuacInstance[]>(INSTANCES_KEY))?.find(
      (i) => i.id === id,
    );
  }

  async getDefault(): Promise<GuacInstance | undefined> {
    const all = await this.list();
    return all.find((i) => i.isDefault) ?? all[0];
  }

  async add(input: InstanceInput): Promise<GuacInstance> {
    const existing = await this.kv.get<GuacInstance[]>(INSTANCES_KEY);
    const now = Date.now();
    const instance: GuacInstance = {
      id: newId(),
      name: input.name.trim(),
      baseUrl: normalizeBaseUrl(input.baseUrl),
      username: input.username.trim(),
      authType: input.authType,
      // First instance becomes default automatically; explicit flag wins.
      isDefault: input.isDefault ?? !existing?.length,
      createdAt: now,
      updatedAt: now,
    };
    const next = [...(existing ?? [])];
    if (instance.isDefault) next.forEach((i) => (i.isDefault = false));
    next.push(instance);
    await this.kv.set(INSTANCES_KEY, next);
    return instance;
  }

  async update(id: string, input: InstanceInput): Promise<GuacInstance> {
    const all = (await this.kv.get<GuacInstance[]>(INSTANCES_KEY)) ?? [];
    const idx = all.findIndex((i) => i.id === id);
    if (idx === -1) throw new Error("Instance no longer exists.");
    const updated: GuacInstance = {
      ...all[idx],
      name: input.name.trim(),
      baseUrl: normalizeBaseUrl(input.baseUrl),
      username: input.username.trim(),
      authType: input.authType,
      isDefault: input.isDefault ?? all[idx].isDefault,
      updatedAt: Date.now(),
    };
    all[idx] = updated;
    if (updated.isDefault)
      all.forEach((i) => {
        if (i.id !== id) i.isDefault = false;
      });
    await this.kv.set(INSTANCES_KEY, all);
    return updated;
  }

  async remove(id: string): Promise<void> {
    const all = (await this.kv.get<GuacInstance[]>(INSTANCES_KEY)) ?? [];
    const next = all.filter((i) => i.id !== id);
    // Promote the first remaining instance to default so getDefault() stays sane.
    if (next.length && !next.some((i) => i.isDefault)) next[0].isDefault = true;
    await this.kv.set(INSTANCES_KEY, next);
    const sessions =
      (await this.kv.get<Record<string, SessionRecord>>(SESSIONS_KEY)) ?? {};
    delete sessions[id];
    await this.kv.set(SESSIONS_KEY, sessions);
    if ((await this.kv.get<string>(LAST_INSTANCE_KEY)) === id) {
      await this.kv.remove(LAST_INSTANCE_KEY);
    }
  }

  async setDefault(id: string): Promise<void> {
    const all = (await this.kv.get<GuacInstance[]>(INSTANCES_KEY)) ?? [];
    if (!all.some((i) => i.id === id))
      throw new Error("Instance no longer exists.");
    all.forEach((i) => (i.isDefault = i.id === id));
    await this.kv.set(INSTANCES_KEY, all);
  }

  async getSession(instanceId: string): Promise<SessionRecord | undefined> {
    const sessions =
      (await this.kv.get<Record<string, SessionRecord>>(SESSIONS_KEY)) ?? {};
    return sessions[instanceId];
  }

  async setSession(record: SessionRecord): Promise<void> {
    const sessions =
      (await this.kv.get<Record<string, SessionRecord>>(SESSIONS_KEY)) ?? {};
    sessions[record.instanceId] = record;
    await this.kv.set(SESSIONS_KEY, sessions);
  }

  async clearSession(instanceId: string): Promise<void> {
    const sessions =
      (await this.kv.get<Record<string, SessionRecord>>(SESSIONS_KEY)) ?? {};
    delete sessions[instanceId];
    await this.kv.set(SESSIONS_KEY, sessions);
  }

  async getLastInstanceId(): Promise<string | undefined> {
    return this.kv.get<string>(LAST_INSTANCE_KEY);
  }

  async setLastInstanceId(id: string): Promise<void> {
    await this.kv.set(LAST_INSTANCE_KEY, id);
  }
}

export function newId(): string {
  // Available in Raycast's Node runtime and in modern browsers/vitest.
  return globalThis.crypto.randomUUID();
}
