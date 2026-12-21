import type { LogisticsGraph, LogisticsNode, TransportMode } from '@/api/types'
import { findShortestRoute, type GraphRoute, type RouteSegment } from './route.ts'

export type RouteEndpoint = 'start' | 'end'
export type RouteProfile = 'network' | 'rail' | 'water'
export type RouteOption = { id: RouteProfile; label: string; route: GraphRoute | null }
export type RouteLeg = Omit<RouteSegment, 'edgeId'>

export const routeDistance = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

const profiles: { id: RouteProfile; label: string; modes?: ReadonlySet<TransportMode> }[] = [
    { id: 'network', label: 'Кратчайший маршрут' },
    { id: 'rail', label: 'Только железная дорога', modes: new Set(['rail']) },
    { id: 'water', label: 'Только водный транспорт', modes: new Set(['sea', 'river']) },
]

export function compareRoutes(graph: LogisticsGraph, startId: string, endId: string): RouteOption[] {
    return profiles.map(({ id, label, modes }) => ({
        id,
        label,
        route: findShortestRoute(graph, startId, endId, modes),
    }))
}

export function getRouteLegs(route: GraphRoute): RouteLeg[] {
    const legs: RouteLeg[] = []
    for (const { fromNodeId, toNodeId, mode, distanceKm } of route.segments) {
        const previous = legs.at(-1)
        if (previous?.mode === mode) {
            previous.toNodeId = toNodeId
            previous.distanceKm += distanceKm
        } else {
            legs.push({ fromNodeId, toNodeId, mode, distanceKm })
        }
    }
    return legs
}

export function facilityCodes(node: LogisticsNode): string[] {
    return (node.external_ids ?? []).flatMap(({ namespace, value }) => {
        if (namespace === 'esr') return [`ЕСР ${value}`]
        if (namespace === 'unlocode') return [`UN/LOCODE ${value}`]
        return []
    })
}

function searchKey(value: string) {
    return value.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е')
}

export function searchTerminals(nodes: LogisticsNode[], query: string, otherId: string | null) {
    const term = searchKey(query.trim())
    if (!term) return []
    return nodes.filter(node => node.id !== otherId &&
        searchKey([node.name, ...facilityCodes(node)].join(' ')).includes(term)).slice(0, 8)
}
