import type { LogisticsGraph, TransportMode } from '@/api/types'

export type RouteSegment = {
    edgeId: string
    fromNodeId: string
    toNodeId: string
    mode: TransportMode
    distanceKm: number
}

export type GraphRoute = {
    nodeIds: string[]
    segments: RouteSegment[]
    distanceKm: number
}

export function findShortestRoute(
    graph: LogisticsGraph,
    startId: string,
    endId: string,
    allowedModes?: ReadonlySet<TransportMode>,
): GraphRoute | null {
    const neighbors = new Map<string, RouteSegment[]>()

    for (const node of graph.nodes) {
        neighbors.set(node.id, [])
    }

    if (!neighbors.has(startId) || !neighbors.has(endId)) {
        return null
    }

    if (startId === endId) {
        return {
            nodeIds: [startId],
            segments: [],
            distanceKm: 0,
        }
    }

    for (const edge of graph.edges) {
        if (allowedModes && !allowedModes.has(edge.mode)) continue
        const from = neighbors.get(edge.from_node_id)
        const to = neighbors.get(edge.to_node_id)

        if (!from || !to) continue
        if (!Number.isFinite(edge.distance_km) || edge.distance_km < 0) continue

        const segment: RouteSegment = {
            edgeId: edge.id,
            fromNodeId: edge.from_node_id,
            toNodeId: edge.to_node_id,
            mode: edge.mode,
            distanceKm: edge.distance_km,
        }

        from.push(segment)

        if (!edge.directed) {
            to.push({
                ...segment,
                fromNodeId: edge.to_node_id,
                toNodeId: edge.from_node_id,
            })
        }
    }

    const distances = new Map<string, number>([[startId, 0]])
    const previous = new Map<string, RouteSegment>()
    const pending = new Set<string>([startId])

    while (pending.size > 0) {
        let currentId: string | undefined
        let currentDistance = Infinity

        for (const nodeId of pending) {
            const distance = distances.get(nodeId) ?? Infinity

            if (distance < currentDistance) {
                currentId = nodeId
                currentDistance = distance
            }
        }

        if (currentId === undefined) return null
        if (currentId === endId) break

        pending.delete(currentId)

        for (const segment of neighbors.get(currentId) ?? []) {
            const nextId = segment.toNodeId
            const newDistance = currentDistance + segment.distanceKm
            const knownDistance = distances.get(nextId) ?? Infinity

            if (newDistance >= knownDistance) continue

            distances.set(nextId, newDistance)
            previous.set(nextId, segment)
            pending.add(nextId)
        }
    }

    const distanceKm = distances.get(endId)
    if (distanceKm === undefined) return null

    // Восстанавливаем участки от финиша к старту.
    const segments: RouteSegment[] = []
    let nodeId = endId

    while (nodeId !== startId) {
        const segment = previous.get(nodeId)
        if (!segment) return null

        segments.push(segment)
        nodeId = segment.fromNodeId
    }

    segments.reverse()

    return {
        nodeIds: [startId, ...segments.map((segment) => segment.toNodeId)],
        segments,
        distanceKm,
    }
}
