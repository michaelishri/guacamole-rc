import { describe, expect, it } from "vitest";
import { flattenTargets } from "../src/lib/guac/flatten";

const groups = [
  { identifier: "10", name: "Prod", parentIdentifier: "ROOT", type: "ORGANIZATIONAL" },
  { identifier: "11", name: "Web", parentIdentifier: "10", type: "ORGANIZATIONAL" },
  { identifier: "20", name: "LB", parentIdentifier: "ROOT", type: "BALANCING" },
];

describe("flattenTargets", () => {
  it("builds group paths and includes only BALANCING groups as targets", () => {
    const targets = flattenTargets(
      [
        { identifier: "1", name: "web-01", parentIdentifier: "11", protocol: "rdp" },
        { identifier: "2", name: "db-01", parentIdentifier: "ROOT", protocol: "ssh" },
      ],
      groups,
      "postgresql",
    );
    expect(targets.map((t) => t.name)).toContain("LB");
    const web = targets.find((t) => t.id === "1");
    expect(web).toMatchObject({ groupPath: "Prod / Web", type: "c", protocol: "rdp", dataSource: "postgresql" });
    const lb = targets.find((t) => t.id === "20");
    expect(lb).toMatchObject({ type: "g", protocol: "balancing" });
    // Organizational groups are path-only, not targets.
    expect(targets.find((t) => t.id === "10")).toBeUndefined();
  });

  it("survives parent cycles and missing groups", () => {
    const cyclic = [
      { identifier: "a", name: "A", parentIdentifier: "b", type: "ORGANIZATIONAL" },
      { identifier: "b", name: "B", parentIdentifier: "a", type: "ORGANIZATIONAL" },
    ];
    const targets = flattenTargets(
      [{ identifier: "1", name: "x", parentIdentifier: "a", protocol: "vnc" }],
      cyclic,
      "mysql",
    );
    expect(targets[0].groupPath).toBeTypeOf("string");
  });
});
