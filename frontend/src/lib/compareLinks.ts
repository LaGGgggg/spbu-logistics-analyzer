import type { LogisticsEdge, LogisticsGraph, TransportMode } from '@/api/types'
import { type RegionConnection, regionMembership } from './regionConnections.ts'
import { findShortestRoute, findShortestRouteBetween, type GraphRoute } from './route.ts'
import { routeGeometry } from './mapRoutes.ts'

export type LinkOption = {
    crossing?: LogisticsEdge
    path: LogisticsEdge[]
    distance: number
}

// For each direct connection, try one crossing. Access legs stay
// on the corresponding side so they cannot reuse a competing crossing.
export function compareLinks(graph: LogisticsGraph, connection: RegionConnection,
    start: string, end: string, modes: ReadonlySet<TransportMode>): LinkOption[] {
    const membership = regionMembership(graph)
    const edges = new Map(graph.edges.map(edge => [edge.id, edge]))

    function access(region: string, terminal: string, inbound: boolean) {
        const nodes = graph.nodes.filter(node => membership.get(node.id)?.has(region))
        const local = { ...graph, nodes }
        const cache = new Map<string, GraphRoute | null>()
        return (id: string) => {
            if (!terminal) return []
            if (!cache.has(id)) {
                cache.set(id, inbound
                    ? findShortestRoute(local, id, terminal, modes)
                    : findShortestRoute(local, terminal, id, modes))
            }
            const leg = cache.get(id)
            return leg ? routeGeometry(leg.segments.map(s => edges.get(s.edgeId)!), leg) : null
        }
    }

    const departure = access(connection.origin, start, false)
    const arrival = access(connection.destination, end, true)
    const options: LinkOption[] = []
    // Several station records can share exactly the same network attachment.
    // Collapse only identical tracks, keeping parallel lines and modes distinct.
    const byDistance = new Map<number, LinkOption[]>()

    for (const edge of connection.edges) {
        if (!modes.has(edge.mode)) continue
        const crossing = !edge.directed && !membership.get(edge.from_node_id)?.has(connection.origin)
            ? { ...edge, from_node_id: edge.to_node_id, to_node_id: edge.from_node_id, geometry: edge.geometry.toReversed() }
            : edge
        const before = departure(crossing.from_node_id)
        const after = arrival(crossing.to_node_id)
        if (!before || !after) continue
        const path = [...before, crossing, ...after]
        const distance = path.reduce((sum, item) => sum + item.distance_km, 0)
        const sameLength = byDistance.get(distance) ?? []
        if (sameLength.some(other => samePath(path, other.path))) continue
        const option = { crossing, path, distance }
        sameLength.push(option)
        byDistance.set(distance, sameLength)
        options.push(option)
    }
    options.sort((a, b) => a.distance - b.distance)
    // Intermediate stations can turn a single crossing into several
    // edges. Include the shortest route over the full network as well.
    const terminalIds = (region: string) => graph.nodes
        .filter(node => membership.get(node.id)?.has(region))
        .map(node => node.id)
    const best = findShortestRouteBetween(graph, start ? [start] : terminalIds(connection.origin),
        end ? [end] : terminalIds(connection.destination), modes)
    if (best && (!options.length || best.distanceKm < options[0].distance - 1e-8)) {
        options.unshift({ path: routeGeometry(graph.edges, best), distance: best.distanceKm })
    }
    return options
}

function samePath(a: LogisticsEdge[], b: LogisticsEdge[]) {
    return a.length === b.length && a.every((edge, i) => {
        const other = b[i]
        return edge === other || (edge.mode === other.mode && edge.geometry.length === other.geometry.length &&
            edge.geometry.every((point, j) => point.latitude === other.geometry[j].latitude &&
                point.longitude === other.geometry[j].longitude))
    })
}
