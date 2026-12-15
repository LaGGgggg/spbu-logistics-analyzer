import { useMemo, useState } from 'react'
import { ArrowDownUp, MapPin, RotateCcw } from 'lucide-react'
import type { LogisticsGraph, LogisticsNode } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MODE_LABEL } from '@/lib/modes'
import {
    facilityCodes, getRouteLegs, routeDistance, searchTerminals,
    type RouteEndpoint, type RouteOption, type RouteProfile,
} from '@/lib/routePlanner'
import type { StarterScenario } from '@/lib/starterScenarios'

export type RoutePanelProps = {
    graph: LogisticsGraph
    scenario?: StarterScenario
    startId: string | null
    endId: string | null
    options: RouteOption[]
    profile: RouteProfile
    picking: RouteEndpoint | null
    disabled: boolean
    onAssignEndpoint: (endpoint: RouteEndpoint, id: string | null) => void
    onPickEndpoint: (endpoint: RouteEndpoint) => void
    onChangeProfile: (profile: RouteProfile) => void
    onSwap: () => void
    onReset: () => void
    onShowMap: () => void
}

function EndpointField({ endpoint, label, nodes, node, otherId, picking, onAssign, onPick }: {
    endpoint: RouteEndpoint
    label: string
    nodes: LogisticsNode[]
    node?: LogisticsNode
    otherId: string | null
    picking: boolean
    onAssign: (endpoint: RouteEndpoint, id: string | null) => void
    onPick: (endpoint: RouteEndpoint) => void
}) {
    const [query, setQuery] = useState('')
    const term = query.trim()
    const matches = node ? [] : searchTerminals(nodes, term, otherId)

    return (
        <div className="space-y-1">
            {node ? (
                <div className="text-xs font-medium text-muted-foreground">{label}</div>
            ) : (
                <label htmlFor={`route-${endpoint}`} className="block text-xs font-medium text-muted-foreground">{label}</label>
            )}
            <div className="flex items-start gap-2">
                {node ? (
                    <button
                        type="button"
                        className="min-h-10 min-w-0 flex-1 rounded-md border px-3 py-2 text-left text-sm hover:bg-muted"
                        aria-label={`Изменить пункт ${label.toLocaleLowerCase('ru-RU')}, ${node.name}`}
                        onClick={() => { setQuery(''); onAssign(endpoint, null) }}
                    >
                        <span className="block truncate font-medium" title={node.name}>{node.name}</span>
                        {facilityCodes(node).length > 0 && (
                            <span className="block truncate text-xs text-muted-foreground">{facilityCodes(node).join(' · ')}</span>
                        )}
                    </button>
                ) : (
                    <Input id={`route-${endpoint}`} className="h-10 min-w-0 flex-1" value={query}
                        onChange={event => setQuery(event.target.value)} placeholder="Название, ЕСР или UN/LOCODE" />
                )}
                <Button type="button" size="icon" variant={picking ? 'secondary' : 'outline'} className="size-10"
                    aria-label={`Указать на карте: ${label}`} aria-pressed={picking} title="Указать на карте" onClick={() => onPick(endpoint)}>
                    <MapPin aria-hidden="true" />
                </Button>
            </div>
            {!node && term && (
                matches.length === 0 ? (
                    <p className="text-xs text-muted-foreground">В выбранной области нет таких узлов</p>
                ) : (
                    <ul className="max-h-44 overflow-y-auto rounded-md border p-1">
                        {matches.map(match => (
                            <li key={match.id}>
                                <button type="button" onClick={() => { onAssign(endpoint, match.id); setQuery('') }}
                                    className="block w-full rounded px-2 py-2 text-left text-sm hover:bg-muted">
                                    <span className="block">{match.name}</span>
                                    <span className="block text-xs text-muted-foreground">
                                        {[match.modes.map(mode => MODE_LABEL[mode]).join(', '), ...facilityCodes(match)].filter(Boolean).join(' · ')}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )
            )}
        </div>
    )
}

export function RoutePanel({
    graph, scenario, startId, endId, options, profile, picking, disabled,
    onAssignEndpoint, onPickEndpoint, onChangeProfile, onSwap, onReset, onShowMap,
}: RoutePanelProps) {
    const nodes = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph])
    const option = options.find(({ id }) => id === profile)
    const route = option?.route
    const legs = route ? getRouteLegs(route) : []
    const hasGroups = route?.nodeIds.some(id => (nodes.get(id)?.weight ?? 1) > 1)
    const start = startId ? nodes.get(startId) : undefined
    const end = endId ? nodes.get(endId) : undefined
    const isolated = [start, end].filter(node => node && !graph.edges.some(edge =>
        edge.from_node_id === node.id || edge.to_node_id === node.id))

    return (
        <section className="space-y-4">
            <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg leading-6 font-medium">{scenario?.title ?? 'План перевозки'}</h2>
                <div className="flex shrink-0 gap-1">
                    <Button size="icon" variant="ghost" disabled={disabled || !start || !end} data-tour={scenario && 'swap'} onClick={onSwap}
                        aria-label="Проверить обратное направление" title="Проверить обратное направление">
                        <ArrowDownUp aria-hidden="true" />
                    </Button>
                    <Button size="icon" variant="ghost" disabled={disabled || (!start && !end)} onClick={onReset}
                        aria-label="Сбросить пункты" title="Сбросить пункты">
                        <RotateCcw aria-hidden="true" />
                    </Button>
                </div>
            </div>

            {scenario?.id === 'return' && startId === scenario.startId && endId === scenario.endId && (
                <p className="rounded-md border bg-card px-3 py-2 text-sm">
                    В обратном направлении судно не ходит. Груз можно вернуть по железной дороге.
                </p>
            )}

            <fieldset data-tour={scenario && 'terminals'} className="space-y-3" aria-label="Терминалы маршрута" disabled={disabled}>
                <EndpointField key={`start:${startId ?? ''}`} endpoint="start" label="Отправление" nodes={graph.nodes}
                    node={start} otherId={endId} picking={picking === 'start'} onAssign={onAssignEndpoint} onPick={onPickEndpoint} />
                <EndpointField key={`end:${endId ?? ''}`} endpoint="end" label="Назначение" nodes={graph.nodes}
                    node={end} otherId={startId} picking={picking === 'end'} onAssign={onAssignEndpoint} onPick={onPickEndpoint} />
            </fieldset>

            {options.length > 0 && (
                <div className="space-y-2 border-t pt-3">
                    <h3 className="text-sm font-medium">Варианты перевозки</h3>
                    <ul data-tour={scenario && 'options'} className="divide-y border-y">
                        {options.map(candidate => {
                            const changes = candidate.route ? getRouteLegs(candidate.route).length - 1 : null
                            return (
                                <li key={candidate.id}>
                                    <button type="button" aria-pressed={candidate.id === profile}
                                        className="flex min-h-14 w-full items-center justify-between gap-2 border-s-2 border-transparent px-2 py-2 text-left text-xs hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:border-s-primary aria-pressed:bg-muted"
                                        onClick={() => onChangeProfile(candidate.id)}>
                                        <span className="font-medium">{candidate.label}</span>
                                        <span className="shrink-0 text-right text-muted-foreground">
                                            {candidate.route ? (
                                                <>
                                                    <span className="block font-mono text-sm leading-5 font-medium text-foreground tabular-nums">{routeDistance.format(candidate.route.distanceKm)} км</span>
                                                    <span>Смен транспорта — {changes}</span>
                                                </>
                                            ) : 'Путь не найден'}
                                        </span>
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                    {!route && (
                        <p className="text-xs text-muted-foreground" role="status">
                            {isolated.length ? 'У выбранного пункта нет связей в графе.' : 'Проверьте другие виды транспорта или обратное направление.'}
                        </p>
                    )}
                </div>
            )}

            {route && (
                <>
                    <div className="space-y-2 border-t pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-medium">Этапы маршрута</h3>
                            <Button variant="outline" size="sm" onClick={onShowMap}>Показать на карте</Button>
                        </div>
                        <ol className="route-itinerary text-xs">
                            {legs.map((leg, i) => {
                                const from = nodes.get(leg.fromNodeId)?.name
                                const to = nodes.get(leg.toNodeId)?.name
                                return (
                                    <li key={i} className="relative ps-6 pb-3 last:pb-0">
                                        <div className="flex justify-between gap-3 text-sm font-medium">
                                            <span>{MODE_LABEL[leg.mode]}</span>
                                            <span className="font-mono tabular-nums">{routeDistance.format(leg.distanceKm)} км</span>
                                        </div>
                                        <div className="mt-1">{from} → {to}</div>
                                        {i > 0 && <div className="mt-1 text-muted-foreground">Смена транспорта · {from}</div>}
                                    </li>
                                )
                            })}
                        </ol>
                        {hasGroups && (
                            <p className="text-xs text-muted-foreground">
                                Маршрут включает объединённые узлы. Конкретные терминалы нужно уточнить у перевозчика.
                            </p>
                        )}
                    </div>
                    {!scenario && (
                        <p className="text-xs text-muted-foreground">
                            Расстояния рассчитаны по графу транспортной сети и могут отличаться от фактических.
                        </p>
                    )}
                </>
            )}
        </section>
    )
}
