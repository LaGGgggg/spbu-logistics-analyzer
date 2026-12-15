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
    if (startId === endId && graph.nodes.some(node => node.id === startId)) {
        return { nodeIds: [startId], segments: [], distanceKm: 0 }
    }
    return findShortestRouteBetween(graph, [startId], [endId], allowedModes)
}

export function findShortestRouteBetween(
    graph: LogisticsGraph,
    startIds: readonly string[],
    endIds: readonly string[],
    allowedModes?: ReadonlySet<TransportMode>,
): GraphRoute | null {
    const neighbors = new Map<string, RouteSegment[]>()

    for (const node of graph.nodes) {
        neighbors.set(node.id, [])
    }

    const starts = new Set(startIds.filter(id => neighbors.has(id)))
    const ends = new Set(endIds.filter(id => neighbors.has(id) && !starts.has(id)))
    if (!starts.size || !ends.size) return null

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

    const distances = new Map([...starts].map(id => [id, 0]))
    const previous = new Map<string, RouteSegment>()
    const pending = new Set(starts)
    let endId: string | undefined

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
        if (ends.has(currentId)) {
            endId = currentId
            break
        }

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

    if (endId === undefined) return null
    const distanceKm = distances.get(endId)
    if (distanceKm === undefined) return null

    // Восстанавливаем участки от финиша к старту.
    const segments: RouteSegment[] = []
    let nodeId = endId

    while (!starts.has(nodeId)) {
        const segment = previous.get(nodeId)
        if (!segment) return null

        segments.push(segment)
        nodeId = segment.fromNodeId
    }

    segments.reverse()

    return {
        nodeIds: [nodeId, ...segments.map((segment) => segment.toNodeId)],
        segments,
        distanceKm,
    }
}
