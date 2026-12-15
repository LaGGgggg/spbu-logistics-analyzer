import type { MultiPolygon } from 'geojson'
import type { LogisticsEdge, LogisticsGraph, RegionPreset, TransportMode } from '@/api/types'

export function presetGeometry(regions: RegionPreset[]): MultiPolygon {
    return {
        type: 'MultiPolygon',
        coordinates: regions.flatMap(({ geometry, bounds: { west, south, east, north } }) => geometry?.coordinates ?? [[[
            [west, south], [east, south], [east, north], [west, north], [west, south],
        ]]]),
    }
}

export type RegionConnection = {
    origin: string
    destination: string
    id: string
    label: string
    edges: LogisticsEdge[]
}

export function getRegionConnections(graph: LogisticsGraph, visibleModes: Set<TransportMode>): RegionConnection[] {
    const regions = graph.regions ?? []
    if (regions.length < 2) return []

    const names = new Map(regions.map(({ id, name }) => [id, name]))
    const membership = regionMembership(graph)
    const connections = new Map<string, RegionConnection>()

    for (const edge of graph.edges) {
        if (!visibleModes.has(edge.mode)) continue
        const fromRegions = membership.get(edge.from_node_id)
        const toRegions = membership.get(edge.to_node_id)
        if (!fromRegions || !toRegions) continue
        for (const from of fromRegions) {
            if (toRegions.has(from)) continue
            for (const to of toRegions) {
                if (fromRegions.has(to) || !names.has(from) || !names.has(to)) continue
                const [origin, destination] = !edge.directed && from > to ? [to, from] : [from, to]
                const id = JSON.stringify([origin, destination, edge.directed])
                const connection = connections.get(id)
                if (connection) connection.edges.push(edge)
                else connections.set(id, {
                    id, origin, destination,
                    label: `${names.get(origin)} ${edge.directed ? '→' : '↔'} ${names.get(destination)}`,
                    edges: [edge],
                })
            }
        }
    }
    return [...connections.values()].sort((a, b) => a.label.localeCompare(b.label, 'ru'))
}

export function regionMembership(graph: LogisticsGraph) {
    const regions = graph.regions ?? []
    return new Map(graph.nodes.map(({ id, region_ids, coordinates: { longitude, latitude } }) => [
        id,
        new Set(region_ids ?? regions.filter(({ bounds }) =>
            longitude >= bounds.west && longitude <= bounds.east &&
            latitude >= bounds.south && latitude <= bounds.north,
        ).map(({ id }) => id)),
    ]))
}


// Routes can cross intermediate stations that belong to neither region.
export function comparisonDirections(regions: RegionPreset[], direct: RegionConnection[]): RegionConnection[] {
    const directions = [...direct]
    const covered = new Set(direct.map(({ origin, destination }) => JSON.stringify([origin, destination])))
    for (const from of regions) {
        for (const to of regions) {
            const pair = JSON.stringify([from.id, to.id])
            if (from.id === to.id || covered.has(pair)) continue
            directions.push({ id: pair, origin: from.id, destination: to.id,
                label: `${from.name} → ${to.name}`, edges: [] })
        }
    }
    return directions.sort((a, b) => a.label.localeCompare(b.label, 'ru'))
}
