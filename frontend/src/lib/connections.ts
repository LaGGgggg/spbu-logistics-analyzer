import type { LogisticsEdge, LogisticsGraph } from "@/api/types";

export function uniqueConnections(
    edges: LogisticsEdge[]
): LogisticsEdge[] {
    const connections = new Map<string, LogisticsEdge>();

    for (const edge of edges) {
        const [from, to] = [
            edge.from_node_id,
            edge.to_node_id,
        ].sort();

        const key = JSON.stringify([edge.mode, from, to]);
        const existing = connections.get(key);

        if (!existing || edge.distance_km < existing.distance_km) {
            connections.set(key, edge);
        }
    }

    return Array.from(connections.values());
}

export function computeTopology(graph: LogisticsGraph) {
    const pairs = new Set<string>();
    const neighbors = new Map<string, string[]>();

    for (const node of graph.nodes) neighbors.set(node.id, []);

    for (const edge of graph.edges) {
        neighbors.get(edge.from_node_id)?.push(edge.to_node_id);
        neighbors.get(edge.to_node_id)?.push(edge.from_node_id);

        if (edge.from_node_id === edge.to_node_id) continue;

        pairs.add(`${edge.from_node_id}|${edge.to_node_id}`);
        if (!edge.directed) pairs.add(`${edge.to_node_id}|${edge.from_node_id}`);
    }

    const nodeCount = graph.nodes.length;
    const density = nodeCount > 1 ? pairs.size / (nodeCount * (nodeCount - 1)) : null;

    const visited = new Set<string>();
    let componentCount = 0;

    for (const startId of neighbors.keys()) {
        if (visited.has(startId)) continue;

        componentCount++;
        const stack = [startId];
        visited.add(startId);

        while (stack.length > 0) {
            const currentId = stack.pop()!;
            for (const neighborId of neighbors.get(currentId) ?? []) {
                if (!visited.has(neighborId)) {
                    visited.add(neighborId);
                    stack.push(neighborId);
                }
            }
        }
    }

    return { density, componentCount };
}
