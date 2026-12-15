import type { LogisticsGraph, LogisticsNode, TransportMode } from '@/api/types'
import { MODE_LABEL } from './modes'
import { findShortestRoute, type GraphRoute, type RouteSegment } from './route'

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

export function formatCarrierRequest(
    nodes: ReadonlyMap<string, LogisticsNode>,
    option: RouteOption,
    legs: RouteLeg[],
    cargo: string,
): string {
    if (!option.route) return ''

    function terminal(id: string): string {
        const node = nodes.get(id)
        if (!node) return id
        if ((node.weight ?? 1) > 1) return `${node.name} (группа объектов, терминал уточнить)`
        const codes = facilityCodes(node)
        return codes.length ? `${node.name} (${codes.join(', ')})` : node.name
    }

    const { nodeIds, distanceKm } = option.route
    const lines = [
        'Добрый день! Просьба подтвердить возможность перевозки и рассчитать ставку и срок.',
        '',
        `Отправление — ${terminal(nodeIds[0])}`,
        `Назначение — ${terminal(nodeIds[nodeIds.length - 1])}`,
    ]
    if (cargo.trim()) lines.push(`Груз и объём — ${cargo.trim()}`)
    lines.push(
        `Вариант — ${option.label}`,
        `Протяжённость по данным маршрута — ${routeDistance.format(distanceKm)} км`,
        '',
        ...legs.map((leg, i) => `${i + 1}. ${terminal(leg.fromNodeId)} → ${terminal(leg.toNodeId)} · ${MODE_LABEL[leg.mode]} · ${routeDistance.format(leg.distanceKm)} км`),
    )
    if (legs.length > 1) {
        lines.push('', `Пункты смены транспорта для согласования — ${legs.slice(0, -1).map(({ toNodeId }) => terminal(toNodeId)).join(', ')}.`)
    }
    return lines.join('\n')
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
