import { describe, expect, it } from "vitest";
import { InstanceStore } from "../src/lib/store/instances";
import { RecentStore, sortRecents } from "../src/lib/store/recents";
import { MemoryStore } from "../src/lib/store/memory";
import {
  MemorySecretStore,
  buildAddArgs,
  buildDeleteArgs,
  buildFindArgs,
  isItemNotFound,
  keychainService,
  passwordAccount,
  tokenAccount,
} from "../src/lib/store/keychain";

describe("InstanceStore", () => {
  it("adds, defaults first instance, normalizes URL, and switches default", async () => {
    const store = new InstanceStore(new MemoryStore());
    const a = await store.add({ name: "Prod", baseUrl: "https://guac.example.com/guacamole/", username: "alice", authType: "password-totp" });
    expect(a.baseUrl).toBe("https://guac.example.com/guacamole");
    expect(a.isDefault).toBe(true);

    const b = await store.add({ name: "Lab", baseUrl: "http://192.168.1.5:8080", username: "bob", authType: "password" });
    expect(b.isDefault).toBe(false);
    expect((await store.getDefault())?.id).toBe(a.id);

    await store.setDefault(b.id);
    expect((await store.getDefault())?.id).toBe(b.id);
    expect((await store.list()).map((i) => i.id)).toEqual([b.id, a.id]);
  });

  it("promotes another instance to default on remove and clears session", async () => {
    const store = new InstanceStore(new MemoryStore());
    const a = await store.add({ name: "A", baseUrl: "https://a.example.com", username: "u", authType: "password" });
    const b = await store.add({ name: "B", baseUrl: "https://b.example.com", username: "u", authType: "password" });
    await store.setSession({ instanceId: a.id, dataSource: "postgresql", username: "u", obtainedAt: 1 });
    await store.remove(a.id);
    expect((await store.getDefault())?.id).toBe(b.id);
    expect(await store.getSession(a.id)).toBeUndefined();
  });
});

describe("RecentStore", () => {
  const target = (id: string, name = id) => ({
    id, name, protocol: "ssh", type: "c" as const, dataSource: "postgresql", groupPath: "",
  });

  it("records, increments useCount, and sorts pinned first then most recent", async () => {
    const store = new RecentStore(new MemoryStore());
    await store.record("i1", target("1", "one"));
    await store.record("i1", target("2", "two"));
    const again = await store.record("i1", target("1", "one"));
    expect(again.useCount).toBe(2);

    let list = await store.list("i1");
    expect(list[0].connectionId).toBe("1"); // most recently used

    await store.setPinned("i1", "c", "2", true);
    list = await store.list("i1");
    expect(list[0].connectionId).toBe("2"); // pinned wins

    await store.remove("i1", "c", "2");
    expect((await store.list("i1")).map((r) => r.connectionId)).toEqual(["1"]);
  });

  it("sortRecents is pinned > recency", () => {
    const sorted = sortRecents([
      { instanceId: "i", connectionId: "a", type: "c", name: "a", protocol: "ssh", groupPath: "", lastUsedAt: 300, useCount: 1, pinned: false },
      { instanceId: "i", connectionId: "b", type: "c", name: "b", protocol: "ssh", groupPath: "", lastUsedAt: 100, useCount: 1, pinned: true },
    ]);
    expect(sorted.map((r) => r.connectionId)).toEqual(["b", "a"]);
  });
});

describe("keychain argv builders", () => {
  it("builds security CLI arg arrays (no shell strings)", () => {
    expect(buildFindArgs(keychainService("x"), passwordAccount("alice"))).toEqual([
      "find-generic-password", "-s", "raycast-guacamole:x", "-a", "password:alice", "-w",
    ]);
    expect(buildAddArgs("svc", tokenAccount("alice"), "t$() `id`")).toEqual([
      "add-generic-password", "-U", "-s", "svc", "-a", "token:alice", "-w", "t$() `id`",
    ]);
    expect(buildDeleteArgs("svc", "a")).toEqual(["delete-generic-password", "-s", "svc", "-a", "a"]);
  });

  it("recognizes security exit code 44 (item not found)", () => {
    expect(isItemNotFound({ code: 44 })).toBe(true);
    expect(isItemNotFound({ code: 1 })).toBe(false);
    expect(isItemNotFound(null)).toBe(false);
  });

  it("MemorySecretStore round-trips per instance+username", async () => {
    const secrets = new MemorySecretStore();
    await secrets.setPassword("i1", "alice", "pw");
    await secrets.setToken("i1", "alice", "tok");
    expect(await secrets.getPassword("i1", "alice")).toBe("pw");
    expect(await secrets.getToken("i1", "alice")).toBe("tok");
    expect(await secrets.getPassword("i2", "alice")).toBeNull();
    await secrets.deleteToken("i1", "alice");
    expect(await secrets.getToken("i1", "alice")).toBeNull();
  });
});
