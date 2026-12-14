import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownUp, MapPin, RotateCcw } from 'lucide-react'
import type { LogisticsGraph, LogisticsNode } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MODE_LABEL } from '@/lib/modes'
import {
    facilityCodes, formatCarrierRequest, getRouteLegs, routeDistance,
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

function searchKey(value: string) {
    return value.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е')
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
    const term = searchKey(query.trim())
    const matches = !node && term
        ? nodes.filter(n => n.id !== otherId && searchKey([n.name, ...facilityCodes(n)].join(' ')).includes(term)).slice(0, 8)
        : []

    return (
        <div className="space-y-1.5">
            {node ? (
                <div className="text-xs font-medium text-muted-foreground">{label}</div>
            ) : (
                <label htmlFor={`route-${endpoint}`} className="block text-xs font-medium text-muted-foreground">{label}</label>
            )}
            <div className="flex items-start gap-2">
                {node ? (
                    <button
                        type="button"
                        className="min-w-0 flex-1 rounded-md border px-2.5 py-2 text-left text-sm hover:bg-muted"
                        aria-label={`Изменить пункт: ${label}`}
                        onClick={() => { setQuery(''); onAssign(endpoint, null) }}
                    >
                        <span className="block truncate font-medium" title={node.name}>{node.name}</span>
                        {facilityCodes(node).length > 0 && (
                            <span className="block truncate text-xs text-muted-foreground">{facilityCodes(node).join(' · ')}</span>
                        )}
                    </button>
                ) : (
                    <Input id={`route-${endpoint}`} className="h-9 min-w-0 flex-1" value={query}
                        onChange={event => setQuery(event.target.value)} placeholder="Название, ЕСР или UN/LOCODE" />
                )}
                <Button type="button" size="icon" variant={picking ? 'secondary' : 'outline'} className="size-9"
                    aria-label={`Указать на карте: ${label}`} aria-pressed={picking} title="Указать на карте" onClick={() => onPick(endpoint)}>
                    <MapPin aria-hidden="true" />
                </Button>
            </div>
            {!node && term && (
                matches.length === 0 ? (
                    <p className="text-xs text-muted-foreground">В текущей области ничего не найдено.</p>
                ) : (
                    <ul className="max-h-44 overflow-y-auto rounded-md border p-1">
                        {matches.map(match => (
                            <li key={match.id}>
                                <button type="button" onClick={() => { onAssign(endpoint, match.id); setQuery('') }}
                                    className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-muted">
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
    const [cargo, setCargo] = useState(scenario?.cargo ?? '')
    const [copy, setCopy] = useState<{ text: string; done: boolean } | null>(null)
    const heading = useRef<HTMLHeadingElement>(null)
    useEffect(() => {
        if (scenario) heading.current?.focus()
    }, [scenario])
    const option = options.find(({ id }) => id === profile)
    const route = option?.route
    const legs = route ? getRouteLegs(route) : []
    const hasGroups = route?.nodeIds.some(id => (nodes.get(id)?.weight ?? 1) > 1)
    const draft = option ? formatCarrierRequest(nodes, option, legs, cargo) : ''
    const request = scenario && draft ? `Учебный пример с вымышленными терминалами\n\n${draft}` : draft
    const quoteFirst = scenario?.id === 'quote'

    const start = startId ? nodes.get(startId) : undefined
    const end = endId ? nodes.get(endId) : undefined
    const isolated = [start, end].filter(node => node && !graph.edges.some(edge =>
        edge.from_node_id === node.id || edge.to_node_id === node.id))

    async function copyRequest() {
        if (!request) return
        try {
            await navigator.clipboard.writeText(request)
            setCopy({ text: request, done: true })
        } catch {
            setCopy({ text: request, done: false })
        }
    }

    const quote = route && (
        <details open={quoteFirst || undefined} className="space-y-2 rounded-md border px-3 py-2 text-sm">
            <summary className="cursor-pointer font-semibold">Запрос ставки перевозчику</summary>
            <label className="block text-xs text-muted-foreground">Груз и объём
                <Input value={cargo} onChange={e => setCargo(e.target.value)} placeholder="Например, 2 контейнера с бумагой" className="mt-1" />
            </label>
            {(quoteFirst || (copy?.text === request && !copy.done)) && (
                <textarea aria-label="Текст запроса" readOnly value={request} rows={5} className="w-full rounded border bg-card p-2 text-xs" />
            )}
            <Button variant="outline" onClick={() => void copyRequest()}>Скопировать запрос</Button>
            {copy?.text === request && copy.done && <p role="status" className="text-xs text-muted-foreground">Запрос скопирован.</p>}
        </details>
    )

    return (
        <section className="space-y-4">
            <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold" ref={heading} tabIndex={scenario ? -1 : undefined}>{scenario?.title ?? 'План перевозки'}</h2>
                <div className="flex gap-1">
                    <Button size="icon" variant="ghost" disabled={disabled || !start || !end} onClick={onSwap}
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
                <p className="rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground">
                    В обратном направлении судно не ходит. Груз можно вернуть по железной дороге.
                </p>
            )}

            {quoteFirst && quote}

            <fieldset className="space-y-3" aria-label="Терминалы маршрута" disabled={disabled}>
                <EndpointField key={`start:${startId ?? ''}`} endpoint="start" label="Отправление" nodes={graph.nodes}
                    node={start} otherId={endId} picking={picking === 'start'} onAssign={onAssignEndpoint} onPick={onPickEndpoint} />
                <EndpointField key={`end:${endId ?? ''}`} endpoint="end" label="Назначение" nodes={graph.nodes}
                    node={end} otherId={startId} picking={picking === 'end'} onAssign={onAssignEndpoint} onPick={onPickEndpoint} />
            </fieldset>

            {options.length > 0 && (
                <div className="space-y-2 border-t pt-3">
                    <h3 className="text-sm font-semibold">Варианты перевозки</h3>
                    {options.map(candidate => {
                        const changes = candidate.route ? getRouteLegs(candidate.route).length - 1 : null
                        return (
                            <button key={candidate.id} type="button" aria-pressed={candidate.id === profile}
                                className="flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs hover:bg-muted aria-pressed:border-primary aria-pressed:bg-accent/50"
                                onClick={() => onChangeProfile(candidate.id)}>
                                <span className="font-medium">{candidate.label}</span>
                                <span className="shrink-0 text-right text-muted-foreground">
                                    {candidate.route ? (
                                        <>
                                            <span className="block font-semibold text-foreground">{routeDistance.format(candidate.route.distanceKm)} км</span>
                                            <span>Смен транспорта — {changes}</span>
                                        </>
                                    ) : 'Путь не найден'}
                                </span>
                            </button>
                        )
                    })}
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
                            <h3 className="text-sm font-semibold">Этапы маршрута</h3>
                            <Button variant="outline" size="sm" onClick={onShowMap}>Показать на карте</Button>
                        </div>
                        <ol className="grid gap-2 text-xs">
                            {legs.map((leg, i) => (
                                <li key={i} className="rounded-md bg-muted/60 px-2.5 py-2">
                                    <div className="flex justify-between gap-3 font-semibold">
                                        <span>{MODE_LABEL[leg.mode]}</span>
                                        <span>{routeDistance.format(leg.distanceKm)} км</span>
                                    </div>
                                    <div className="mt-1">{nodes.get(leg.fromNodeId)?.name} → {nodes.get(leg.toNodeId)?.name}</div>
                                    {i > 0 && <div className="mt-1 text-muted-foreground">Смена транспорта в первом пункте этапа</div>}
                                </li>
                            ))}
                        </ol>
                        {hasGroups && (
                            <p className="text-xs text-muted-foreground">
                                Маршрут включает объединённые узлы. Конкретные терминалы нужно уточнить у перевозчика.
                            </p>
                        )}
                    </div>
                    {!quoteFirst && quote}
                    {!scenario && (
                        <p className="text-xs text-muted-foreground">
                            Это предварительная оценка по графу. Ставку, срок и условия перевозки подтвердит перевозчик.
                        </p>
                    )}
                </>
            )}
        </section>
    )
}
