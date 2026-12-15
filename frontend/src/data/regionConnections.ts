import type { LogisticsEdge, LogisticsGraph } from "../types/graph";

export interface RegionConnection {
  id: string;
  label: string;
  edges: LogisticsEdge[];
}

export function getRegionConnections(
  graph: LogisticsGraph,
): RegionConnection[] {
  const regions = graph.regions ?? [];
  if (regions.length < 2) return [];

  const membership = new Map(
    graph.nodes.map(({ id, coordinates: { longitude, latitude } }) => [
      id,
      regions.filter(
        ({ bounds }) =>
          longitude >= bounds.west &&
          longitude <= bounds.east &&
          latitude >= bounds.south &&
          latitude <= bounds.north,
      ),
    ]),
  );
  const connections = new Map<string, RegionConnection>();

  for (const edge of graph.edges) {
    const origins = membership.get(edge.from_node_id) ?? [];
    const destinations = membership.get(edge.to_node_id) ?? [];
    for (const from of origins) {
      if (destinations.includes(from)) continue;
      for (const to of destinations) {
        if (origins.includes(to)) continue;
        let origin = from;
        let destination = to;
        if (!edge.directed && from.id > to.id) {
          [origin, destination] = [to, from];
        }
        const id = JSON.stringify([origin.id, destination.id, edge.directed]);
        const connection = connections.get(id);
        if (connection) {
          connection.edges.push(edge);
        } else {
          connections.set(id, {
            id,
            label: `${origin.name} ${edge.directed ? "→" : "↔"} ${destination.name}`,
            edges: [edge],
          });
        }
      }
    }
  }

  return [...connections.values()].sort((a, b) =>
    a.label.localeCompare(b.label, "ru"),
  );
}
