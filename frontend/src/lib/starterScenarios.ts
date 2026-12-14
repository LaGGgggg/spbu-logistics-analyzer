import type { Coordinates, LogisticsEdge, LogisticsGraph, LogisticsNode } from '@/api/types'
import type { RouteProfile } from './routePlanner'

type StarterScenario = {
    id: 'compare' | 'return' | 'quote'
    title: string
    description: string
    startId: string
    endId: string
    profile: RouteProfile
    cargo?: string
}

const sampleRegionId = 'starter'
const terminals: LogisticsNode[] = [
    {
        id: 'coastal', name: 'Береговой терминал', kind: 'freight_terminal',
        region_id: sampleRegionId, coordinates: { latitude: 59.69, longitude: 28.44 },
        modes: ['rail', 'sea'], external_ids: null,
    },
    {
        id: 'transfer', name: 'Порт Перевалочный', kind: 'port',
        region_id: sampleRegionId, coordinates: { latitude: 59.92, longitude: 30.19 },
        modes: ['sea', 'river', 'rail'], external_ids: null,
    },
    {
        id: 'inland', name: 'Восточный терминал', kind: 'freight_terminal',
        region_id: sampleRegionId, coordinates: { latitude: 59.83, longitude: 31.03 },
        modes: ['rail', 'river'], external_ids: null,
    },
]
const [coastal, transfer, inland] = terminals

function sampleLeg(id: string, from: LogisticsNode, to: LogisticsNode, mode: LogisticsEdge['mode'], distanceKm: number, waypoints: Coordinates[]): LogisticsEdge {
    return {
        id, from_node_id: from.id, to_node_id: to.id, mode, distance_km: distanceKm,
        directed: mode !== 'rail', geometry: [from.coordinates, ...waypoints, to.coordinates],
    }
}

// Fictional terminals and distances. The water path is one-way to demonstrate checking the return route.
export const starterGraph: LogisticsGraph = {
    id: 'starter-network', region_id: sampleRegionId, nodes: terminals,
    edges: [
        sampleLeg('sample-rail', coastal, inland, 'rail', 175, [
            { latitude: 59.52, longitude: 29.04 }, { latitude: 59.64, longitude: 30.25 },
        ]),
        sampleLeg('sample-sea', coastal, transfer, 'sea', 110, [
            { latitude: 59.88, longitude: 28.76 }, { latitude: 60.02, longitude: 29.51 },
        ]),
        sampleLeg('sample-river', transfer, inland, 'river', 58, [
            { latitude: 59.92, longitude: 30.38 }, { latitude: 59.80, longitude: 30.63 },
            { latitude: 59.77, longitude: 30.81 },
        ]),
        sampleLeg('sample-transfer-rail', transfer, inland, 'rail', 53, [
            { latitude: 59.83, longitude: 30.48 }, { latitude: 59.78, longitude: 30.77 },
        ]),
    ],
    coverage: {
        candidates: terminals.length, accepted: terminals.length, rejected: 0,
        reference_total: 0, reference_matched: 0, unmatched_reference_ids: null,
        unrouted_node_modes: null, sources: null, warnings: null,
    },
}

export const starterScenarios: StarterScenario[] = [
    {
        id: 'compare', title: 'Сравнить поезд и судно',
        description: 'Сравните километраж и количество перегрузок.',
        startId: coastal.id, endId: inland.id, profile: 'network',
    },
    {
        id: 'return', title: 'Проверить обратный рейс',
        description: 'Узнайте, каким транспортом можно вернуться.',
        startId: inland.id, endId: coastal.id, profile: 'rail',
    },
    {
        id: 'quote', title: 'Подготовить запрос ставки',
        description: 'Откройте и скопируйте пример письма перевозчику.',
        startId: coastal.id, endId: inland.id, profile: 'water', cargo: '2 контейнера с бумагой',
    },
]

export type { StarterScenario }
