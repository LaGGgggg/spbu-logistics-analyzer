import { useEffect, useMemo, useState } from 'react'
import { ArrowDownUp, ArrowRight, ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react'
import type { LogisticsGraph } from '@/api/types'
import { RouteSegments } from './RouteSegments'
import { MapView } from '@/components/map/MapView'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MODE_LABEL } from '@/lib/modes'
import { routeGeometry } from '@/lib/mapRoutes'
import { compareRoutes, facilityCodes, getRouteLegs, routeDistance, searchTerminals, type RouteProfile } from '@/lib/routePlanner'

type Props = {
    graph: LogisticsGraph
    initialStart: string | null
    initialEnd: string | null
    initialProfile: RouteProfile
    onClose: () => void
    onPlan: (start: string, end: string, profile: RouteProfile) => void
}

export function RouteAnalysis({ graph, initialStart, initialEnd, initialProfile, onClose, onPlan }: Props) {
    const [start, setStart] = useState(initialStart)
    const [end, setEnd] = useState(initialEnd)
    const [query, setQuery] = useState('')
    const [selected, setSelected] = useState<number | null>(null)
    const [fitKey, setFitKey] = useState(0)
    const [profile, setProfile] = useState(initialProfile)
    const nodes = useMemo(() => new Map(graph.nodes.map(n => [n.id, n])), [graph])
    const options = useMemo(() => start && end ? compareRoutes(graph, start, end) : [], [graph, start, end])
    const route = options.find(o => o.id === profile)?.route
    const edges = useMemo(() => route ? routeGeometry(graph.edges, route) : [], [graph, route])
    const segment = selected === null ? undefined : route?.segments[selected]
    const highlighted = useMemo(() => selected === null ? edges : edges.slice(selected, selected + 1), [edges, selected])
    const routeNodes = useMemo(() => route?.nodeIds.map(id => nodes.get(id)!), [nodes, route])
    const from = start ? nodes.get(start) : undefined
    const to = end ? nodes.get(end) : undefined
    const matches = searchTerminals(graph.nodes, query, start ?? end)
    const picking = !start || !end

    useEffect(() => {
        function close(event: KeyboardEvent) {
            if (event.key === 'Escape' && !event.defaultPrevented) onClose()
        }
        window.addEventListener('keydown', close)
        return () => window.removeEventListener('keydown', close)
    }, [onClose])

    function focus(index: number | null) {
        setSelected(index)
        setFitKey(key => key + 1)
    }

    function inspectNode(id: string) {
        if (!route) {
            if (id !== start && id !== end) changePair(start, id)
            return
        }
        const index = route.nodeIds.indexOf(id)
        if (index >= 0) focus(Math.max(0, index - 1))
    }

    function changePair(a: string | null, b: string | null) {
        setSelected(null)
        setStart(a)
        setEnd(b)
        setQuery('')
        setProfile('network')
    }

    function pick(id: string) {
        if (!picking || id === start || id === end) return
        if (!start) changePair(id, end)
        else changePair(start, id)
    }

    return (
        <section aria-label="Анализ маршрута" className="grid h-full grid-rows-[minmax(0,1fr)_auto] bg-card md:grid-cols-[minmax(0,1fr)_328px] md:grid-rows-1">
            <div className="relative isolate flex min-h-0 flex-col">
                {segment && selected !== null && route && (
                    <div className="flex items-center gap-1 border-b px-2 py-2">
                        <Button size="icon" variant="ghost" aria-label="Предыдущий участок" disabled={selected === 0}
                            onClick={() => focus(selected - 1)}><ChevronLeft /></Button>
                        <div role="status" className="min-w-0 flex-1 text-center text-sm">
                            <div className="truncate font-medium">{nodes.get(segment.fromNodeId)?.name} → {nodes.get(segment.toNodeId)?.name}</div>
                            <div className="text-xs text-muted-foreground">
                                {selected + 1} из {edges.length} · {MODE_LABEL[segment.mode]} · {routeDistance.format(segment.distanceKm)} км
                            </div>
                        </div>
                        <Button size="icon" variant="ghost" aria-label="Следующий участок" disabled={selected === edges.length - 1}
                            onClick={() => focus(selected + 1)}><ChevronRight /></Button>
                        <Button size="icon" variant="outline" aria-label="Вернуться ко всему маршруту" title="Весь путь"
                            onClick={() => focus(null)}><X /></Button>
                    </div>
                )}
                <div className="min-h-0 flex-1">
                    <MapView graph={graph} nodes={routeNodes ?? graph.nodes} routeFitKey={fitKey}
                        edges={segment ? edges : route ? [] : graph.edges} routeEdges={highlighted} endpoints={[from, to]}
                        onSelectNode={picking ? pick : inspectNode} selectedNodeId={segment?.toNodeId ?? end ?? start} />
                </div>
            </div>
            <aside className="max-h-[46svh] overflow-y-auto border-t md:max-h-none md:border-t-0 md:border-l">
                <div className="flex items-center gap-1 px-4 pt-3">
                    <h2 className="mr-auto text-lg font-semibold">Анализ маршрута</h2>
                    <Button size="icon" variant="ghost" title="Начать заново" aria-label="Начать заново"
                        disabled={!start && !end && !query} onClick={() => changePair(null, null)}><RotateCcw /></Button>
                    <Button size="icon" variant="ghost" title="Закрыть (Esc)" aria-label="Закрыть анализ маршрута" onClick={onClose}><X /></Button>
                </div>
                <div className="flex items-center gap-2 p-4">
                    <div className="min-w-0 flex-1 space-y-2">
                        {[from, to].map((node, i) => (
                            <button key={i} disabled={!node} title={node?.name}
                                aria-label={node ? `Изменить ${i ? 'назначение' : 'отправление'}, ${node.name}` : undefined}
                                className="flex h-10 w-full items-center gap-2 rounded-lg border px-2 text-sm enabled:hover:bg-muted disabled:text-muted-foreground"
                                onClick={() => i ? changePair(start, null) : changePair(null, end)}>
                                <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${i ? 'bg-signal text-signal-foreground' : 'bg-neutral-900 text-white'}`}>{i ? 'Б' : 'А'}</span>
                                <span className="truncate">{node?.name ?? (i ? 'Куда' : 'Откуда')}</span>
                                {node && <X className="ml-auto size-3 shrink-0" />}
                            </button>
                        ))}
                    </div>
                    <Button variant="outline" size="icon" aria-label="Поменять пункты местами" title="Поменять пункты местами"
                        disabled={picking} onClick={() => { setSelected(null); setStart(end); setEnd(start) }}><ArrowDownUp /></Button>
                </div>
                {picking ? (
                    <div className="space-y-3 border-t p-4">
                        <p role="status" className="text-sm font-medium">
                            {start ? 'Выберите на карте другой узел для прибытия' : 'Выберите на карте узел отправления'}
                        </p>
                        <Input type="search" value={query} onChange={event => setQuery(event.target.value)}
                            placeholder="Название, ЕСР или UN/LOCODE" aria-label="Найти узел" className="h-10" />
                        {query.trim() && !matches.length && <p role="status" className="text-sm text-muted-foreground">Других узлов по запросу нет</p>}
                        <ul className="divide-y">
                            {matches.map(node => (
                                <li key={node.id}>
                                    <button className="w-full rounded-md p-2 text-left text-sm hover:bg-muted" onClick={() => pick(node.id)}>
                                        <span className="block font-medium">{node.name}</span>
                                        <span className="text-xs text-muted-foreground">
                                            {[...node.modes.map(m => MODE_LABEL[m]), ...facilityCodes(node), node.coordinates.latitude.toFixed(3) + '°, ' + node.coordinates.longitude.toFixed(3) + '°'].join(' · ')}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : (
                    <div className="border-t p-4">
                        <div role="group" aria-label="Варианты маршрута" className="space-y-1">
                            {options.map(o => (
                                <button key={o.id} aria-pressed={o.id === profile} onClick={() => { focus(null); setProfile(o.id) }}
                                    className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2 text-sm hover:bg-muted aria-pressed:bg-signal aria-pressed:text-signal-foreground">
                                    <span>{o.label}</span>
                                    <span className="shrink-0 font-medium tabular-nums">{o.route ? routeDistance.format(o.route.distanceKm) + ' км' : 'Нет пути'}</span>
                                </button>
                            ))}
                        </div>
                        {route ? (
                            <>
                                <p role="status" className="mt-3 text-sm">Узлов {route.nodeIds.length} · Смен транспорта {getRouteLegs(route).length - 1}</p>
                                {routeNodes?.some(node => (node.weight ?? 1) > 1) && (
                                    <p className="mt-2 text-xs text-muted-foreground">В маршруте есть группы объектов. Расстояния между ними приблизительные.</p>
                                )}
                                <Button variant="outline" className="mt-3 w-full" onClick={() => onPlan(start, end, profile)}>
                                    Перейти к плану перевозки <ArrowRight />
                                </Button>
                            </>
                        ) : (
                            <p role="status" className="mt-3 text-sm">Путь не найден. Поменяйте направление или укажите другой конечный узел на карте.</p>
                        )}
                    </div>
                )}
                {route && <RouteSegments route={route} nodes={nodes} selected={selected} onSelect={focus} />}
            </aside>
        </section>
    )
}
