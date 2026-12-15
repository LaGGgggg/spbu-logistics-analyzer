import type { LatLngTuple } from 'leaflet'
import type { GraphRoute } from './route'
import type { LogisticsEdge, TransportMode } from '@/api/types'

// Keep the line in one continuous world copy across ±180°. Only display
// coordinates are shifted. Exports and network distances stay unchanged.
export function routePositions(edge: LogisticsEdge, startLongitude?: number): LatLngTuple[] {
    let previous = startLongitude
    return edge.geometry.map(({ latitude, longitude }): LatLngTuple => {
        if (edge.mode === 'sea' && previous !== undefined) {
            longitude += 360 * Math.round((previous - longitude) / 360)
        }
        previous = longitude
        return [latitude, longitude]
    })
}

// Leaflet can draw disjoint lines in a single path. Shared stretches then
// have uniform opacity and separate inbound/outbound fairways stay visible.
export function mapLines(edges: LogisticsEdge[]) {
    const lines = new Map<TransportMode, LatLngTuple[][]>()
    for (const edge of edges) {
        const group = lines.get(edge.mode) ?? []
        group.push(routePositions(edge))
        lines.set(edge.mode, group)
    }
    return [...lines]
}

export function selectedPaths(edges: LogisticsEdge[]) {
    let longitude: number | undefined
    return edges.map(edge => {
        const positions = routePositions(edge, longitude)
        longitude = positions.at(-1)?.[1]
        return { id: edge.id, positions }
    })
}

// Undirected edges may be traversed in reverse. Keep the source graph intact.
export function routeGeometry(edges: LogisticsEdge[], route: GraphRoute) {
    const byId = new Map(edges.map(edge => [edge.id, edge]))
    return route.segments.map(segment => {
        const edge = byId.get(segment.edgeId)!
        return edge.from_node_id === segment.fromNodeId
            ? edge
            : { ...edge, geometry: edge.geometry.toReversed() }
    })
}
