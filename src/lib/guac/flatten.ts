import type {
  FlatTarget,
  GuacConnection,
  GuacConnectionGroup,
} from "../../types";

const ROOT = "ROOT";

/**
 * Flatten connections (+ BALANCING groups, which are themselves
 * connectable) into display targets with a human group path.
 *
 * Parent chains: connections/groups carry `parentIdentifier` = the
 * containing group's identifier, or "ROOT". Chains that hit a cycle or a
 * missing group degrade to the deepest known ancestors instead of looping.
 */
export function flattenTargets(
  connections: GuacConnection[],
  groups: GuacConnectionGroup[],
  dataSource: string,
): FlatTarget[] {
  const groupById = new Map(groups.map((g) => [String(g.identifier), g]));

  const groupPathFor = (parentIdentifier: string | undefined): string => {
    const parts: string[] = [];
    const seen = new Set<string>();
    let cursor = parentIdentifier ? String(parentIdentifier) : ROOT;
    while (cursor && cursor !== ROOT && !seen.has(cursor)) {
      seen.add(cursor);
      const group = groupById.get(cursor);
      if (!group) break;
      if (group.name) parts.unshift(group.name);
      cursor = String(group.parentIdentifier ?? ROOT);
    }
    return parts.join(" / ");
  };

  const targets: FlatTarget[] = [];

  for (const group of groups) {
    if (String(group.type).toUpperCase() !== "BALANCING") continue;
    targets.push({
      id: String(group.identifier),
      name: group.name || String(group.identifier),
      protocol: "balancing",
      type: "g",
      dataSource,
      groupPath: groupPathFor(group.parentIdentifier),
      activeConnections: group.activeConnections,
    });
  }

  for (const conn of connections) {
    targets.push({
      id: String(conn.identifier),
      name: conn.name || String(conn.identifier),
      protocol: (conn.protocol || "?").toLowerCase(),
      type: "c",
      dataSource,
      groupPath: groupPathFor(conn.parentIdentifier),
      activeConnections: conn.activeConnections,
    });
  }

  targets.sort(
    (a, b) =>
      a.groupPath.localeCompare(b.groupPath) || a.name.localeCompare(b.name),
  );
  return targets;
}
