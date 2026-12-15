import type { KeyValueStore } from "./storage";
import type { FlatTarget, RecentConnection } from "../../types";

const RECENTS_KEY = "guacamole.recents.v1";
export const MAX_RECENTS_PER_INSTANCE = 50;

/**
 * Recently connected hosts, persisted in LocalStorage.
 *
 * Ordering: pinned first, then most-recently-used. Entries are keyed by
 * (instanceId, type, connectionId). Recording happens on every Connect
 * action; stale entries (connection deleted server-side) are kept and
 * flagged by the UI rather than silently dropped.
 */
export class RecentStore {
  constructor(private readonly kv: KeyValueStore) {}

  async list(instanceId?: string): Promise<RecentConnection[]> {
    const all = (await this.kv.get<RecentConnection[]>(RECENTS_KEY)) ?? [];
    const filtered = instanceId
      ? all.filter((r) => r.instanceId === instanceId)
      : all;
    return sortRecents(filtered);
  }

  async record(
    instanceId: string,
    target: FlatTarget,
  ): Promise<RecentConnection> {
    const all = (await this.kv.get<RecentConnection[]>(RECENTS_KEY)) ?? [];
    const existing = all.find(
      (r) =>
        r.instanceId === instanceId &&
        r.type === target.type &&
        r.connectionId === target.id,
    );
    const now = Date.now();
    const entry: RecentConnection = existing
      ? {
          ...existing,
          name: target.name,
          protocol: target.protocol,
          groupPath: target.groupPath,
          lastUsedAt: now,
          useCount: existing.useCount + 1,
        }
      : {
          instanceId,
          connectionId: target.id,
          type: target.type,
          name: target.name,
          protocol: target.protocol,
          groupPath: target.groupPath,
          lastUsedAt: now,
          useCount: 1,
          pinned: false,
        };

    const next = existing
      ? all.map((r) => (r === existing ? entry : r))
      : [...pruneForInstance(all, instanceId), entry];
    // Prune applies to updates too (count unchanged, but keep the invariant cheap).
    await this.kv.set(RECENTS_KEY, pruneForInstance(next, instanceId));
    return entry;
  }

  async setPinned(
    instanceId: string,
    type: "c" | "g",
    connectionId: string,
    pinned: boolean,
  ): Promise<void> {
    const all = (await this.kv.get<RecentConnection[]>(RECENTS_KEY)) ?? [];
    const next = all.map((r) =>
      r.instanceId === instanceId &&
      r.type === type &&
      r.connectionId === connectionId
        ? { ...r, pinned }
        : r,
    );
    await this.kv.set(RECENTS_KEY, next);
  }

  async remove(
    instanceId: string,
    type: "c" | "g",
    connectionId: string,
  ): Promise<void> {
    const all = (await this.kv.get<RecentConnection[]>(RECENTS_KEY)) ?? [];
    await this.kv.set(
      RECENTS_KEY,
      all.filter(
        (r) =>
          !(
            r.instanceId === instanceId &&
            r.type === type &&
            r.connectionId === connectionId
          ),
      ),
    );
  }

  async removeInstance(instanceId: string): Promise<void> {
    const all = (await this.kv.get<RecentConnection[]>(RECENTS_KEY)) ?? [];
    await this.kv.set(
      RECENTS_KEY,
      all.filter((r) => r.instanceId !== instanceId),
    );
  }
}

export function sortRecents(recents: RecentConnection[]): RecentConnection[] {
  return [...recents].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.lastUsedAt - a.lastUsedAt;
  });
}

function pruneForInstance(
  all: RecentConnection[],
  instanceId: string,
): RecentConnection[] {
  const mine = sortRecents(all.filter((r) => r.instanceId === instanceId));
  const keep = new Set(mine.slice(0, MAX_RECENTS_PER_INSTANCE).map(recentsKey));
  return all.filter(
    (r) => r.instanceId !== instanceId || keep.has(recentsKey(r)),
  );
}

function recentsKey(r: RecentConnection): string {
  return `${r.instanceId}:${r.type}:${r.connectionId}`;
}
