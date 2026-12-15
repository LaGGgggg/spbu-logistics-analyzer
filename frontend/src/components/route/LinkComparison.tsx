import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, ChevronDown, X } from 'lucide-react'
import { Marker, Pane, Polyline, Tooltip } from 'react-leaflet'
import { divIcon } from 'leaflet'
import type { LogisticsGraph, TransportMode } from '@/api/types'
import { FitToRegion } from '@/components/map/FitToRegion'
import { FitToRoute } from '@/components/map/FitToRoute'
import { MapView, type MapRegion } from '@/components/map/MapView'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { compareLinks } from '@/lib/compareLinks'
import { selectedPaths } from '@/lib/mapRoutes'
import { MODE_LABEL } from '@/lib/modes'
import { comparisonDirections, presetGeometry, regionMembership, type RegionConnection } from '@/lib/regionConnections'
import { routeDistance } from '@/lib/routePlanner'

type Props = {
    graph: LogisticsGraph
    regions: MapRegion[]
    connections: RegionConnection[]
    initialId: string | null
    visibleModes: Set<TransportMode>
    onClose: () => void
    onAnalyze: (start: string, end: string) => void
}

const colors = ['#087663', '#6645bf', '#b14b15', '#25649b']
const selectClass = 'h-9 w-full min-w-0 rounded-lg border bg-card px-2 text-sm'
const km = (value: number) => routeDistance.format(value) + ' км'

export function LinkComparison(props: Props) {
    const [id, setId] = useState(props.initialId)
    const connections = useMemo(() => comparisonDirections(props.graph.regions ?? [], props.connections), [props.graph, props.connections])
    const connection = connections.find(c => c.id === id) ?? connections[0]
    const { onClose } = props
    useEffect(() => {
        function escape(e: KeyboardEvent) {
            if (e.key === 'Escape' && !e.defaultPrevented) onClose()
        }
        window.addEventListener('keydown', escape)
        return () => window.removeEventListener('keydown', escape)
    }, [onClose])

    return <ComparisonView key={connection.id} {...props} connections={connections} connection={connection} onDirection={setId} />
}

function ComparisonView({ graph, regions, visibleModes, connections, connection, onDirection, onClose, onAnalyze }:
    Props & { connection: RegionConnection; onDirection: (id: string) => void }) {
    const [start, setStart] = useState('')
    const [end, setEnd] = useState('')
    const [mode, setMode] = useState<TransportMode | 'all'>('all')
    const [view, setView] = useState<'top' | 'all' | 'one'>('top')
    const [index, setIndex] = useState(0)
    const nodes = useMemo(() => new Map(graph.nodes.map(n => [n.id, n])), [graph])
    const terminals = useMemo(() => {
        const ids = regionMembership(graph)
        return [connection.origin, connection.destination].map(region =>
            graph.nodes.filter(node => ids.get(node.id)?.has(region) && node.modes.some(m => visibleModes.has(m)))
                .sort((a, b) => a.name.localeCompare(b.name, 'ru')))
    }, [graph, connection, visibleModes])
    const options = useMemo(() => compareLinks(graph, connection, start, end,
        mode === 'all' ? visibleModes : new Set([mode])), [graph, connection, start, end, visibleModes, mode])
    const available = [...visibleModes].filter(mode => graph.edges.some(edge => edge.mode === mode))
    const selected = options[index]
    const single = view === 'one' ? index : -1
    const shown = useMemo(() => options.map((option, rank) => ({ option, rank }))
        .filter(({ rank }) => view === 'all' || (view === 'top' ? rank < 3 : rank === single))
        .map(({ option, rank }) => ({ rank, paths: selectedPaths(option.path) })),
    [options, view, single])
    const focus = useMemo(() => shown.flatMap(item => item.paths), [shown])
    const outline = useMemo(() => presetGeometry(graph.regions ?? []), [graph])
    const name = (id: string) => nodes.get(id)?.name
    const from = selected?.path[0].from_node_id ?? ''
    const to = selected?.path.at(-1)?.to_node_id ?? ''

    function reset() {
        setIndex(0)
        setView('top')
    }

    function choose(rank: number) {
        setIndex(rank)
        if (view === 'top' && rank >= 3) setView('one')
    }

    function chooseOnMap(rank: number) {
        choose(rank)
        document.getElementById('link-card-' + rank)?.scrollIntoView({ block: 'nearest' })
    }

    return (
        <section aria-label="Сравнение связей" className="grid h-full grid-rows-[minmax(0,1fr)_auto] bg-card md:grid-cols-[minmax(0,1fr)_350px] md:grid-rows-1">
            <div className="relative isolate min-h-0">
                <MapView graph={graph} regions={regions} endpoints={shown.length === 1 && from && to ? [nodes.get(from), nodes.get(to)] : []}>
                    {focus.length ? <FitToRoute paths={focus} /> : <FitToRegion geometry={outline} />}
                    <Pane name="alternatives" style={{ zIndex: 455 }}>
                        {shown.toSorted((a, b) => Number(a.rank === index) - Number(b.rank === single)).map(({ rank, paths }) => {
                            const active = rank === index
                            const color = colors[rank % colors.length]
                            const positions = paths.map(p => p.positions)
                            const crossing = (paths.find(p => p.id === options[rank].crossing?.id) ?? paths[Math.floor(paths.length / 2)]).positions
                            const label = crossing[Math.floor(crossing.length / 2)]
                            const size = active ? 26 : 21
                            return (
                                <Pane key={rank + '-' + active} name={'option-' + rank + '-' + active} style={{ zIndex: active ? 2 : 1 }}>
                                    <Polyline positions={positions} interactive={false} pathOptions={{ color: '#fff', weight: active ? 8 : 6 }} />
                                    <Polyline positions={positions} eventHandlers={{ click: () => chooseOnMap(rank) }}
                                        pathOptions={{ color, weight: active ? 5 : 3, opacity: active ? 1 : 0.75, dashArray: active ? '' : '7 5' }}>
                                        <Tooltip sticky>№ {rank + 1} · {km(options[rank].distance)}</Tooltip>
                                    </Polyline>
                                    {label && <Marker position={label} pane="markerPane" zIndexOffset={active ? 500 : 0}
                                        title={'Вариант ' + (rank + 1)} eventHandlers={{ click: () => chooseOnMap(rank) }}
                                        icon={divIcon({ className: 'link-number', iconSize: [size, size],
                                            html: '<span style="background:' + color + '">' + (rank + 1) + '</span>' })} />}
                                </Pane>
                            )
                        })}
                    </Pane>
                </MapView>
                {selected && <div className="absolute bottom-6 left-1/2 z-[1000] w-max max-w-[92%] -translate-x-1/2 rounded-xl border bg-card px-3 py-2 text-center text-sm shadow-md">
                    <div className="truncate font-semibold">№ {index + 1} · {km(selected.distance)}</div>
                    <div className="truncate">{name(from)} → {name(to)}</div>
                </div>}
            </div>
            <aside className="flex max-h-[49svh] min-h-0 flex-col border-t md:max-h-none md:border-t-0 md:border-l">
                <header className="flex items-center justify-between px-4 py-2">
                    <h2 className="text-lg font-semibold">Сравнение связей</h2>
                    <Button size="icon" variant="ghost" onClick={onClose} aria-label="Вернуться к графу" title="Весь граф (Esc)"><X /></Button>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                    <div className="relative flex items-center gap-2 rounded-lg border px-2 py-2 text-sm focus-within:ring-2">
                        <span className="flex-1">{connection.label}</span>
                        <ChevronDown size={16} />
                        <select aria-label="Направление" className="absolute inset-0 w-full cursor-pointer opacity-0"
                            value={connection.id} onChange={e => onDirection(e.target.value)}>
                            {connections.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                        </select>
                    </div>
                    <div className="my-2 grid grid-cols-2 gap-2">
                        {terminals.map((items, i) => (
                            <label key={i} className="min-w-0 text-xs text-muted-foreground">
                                {i ? 'Куда' : 'Откуда'}
                                <select className={selectClass + ' mt-1 text-foreground'} value={i ? end : start}
                                    onChange={e => { reset(); (i ? setEnd : setStart)(e.target.value) }}>
                                    <option value="">Любой узел</option>
                                    {items.map(item => <option key={item.id} value={item.id} disabled={item.id === (i ? start : end)}>{item.name}</option>)}
                                </select>
                            </label>
                        ))}
                    </div>
                    {available.length > 1 && <SegmentedControl label="Вид транспорта" value={mode}
                        options={[{ value: 'all', label: 'Все' }, ...available.map(m => ({ value: m, label: MODE_LABEL[m] }))]}
                        onChange={m => { reset(); setMode(m) }} />}
                    <p className="my-3 text-xs text-muted-foreground">
                        Выберите станции, чтобы сравнить расстояния между конкретными пунктами.
                    </p>
                    {!selected ? <p role="status" className="text-sm">Подходящих путей нет. Измените узлы или вид транспорта.</p> : <>
                        {options.length > 1 && <SegmentedControl label="Показать на карте" value={view}
                            options={[{ value: 'top', label: 'Топ-' + Math.min(3, options.length) }, { value: 'all', label: 'Все (' + options.length + ')' }, { value: 'one', label: 'Только №' + (index + 1) }]}
                            onChange={next => { if (next === 'top' && index >= 3) setIndex(0); setView(next) }} />}
                        <ol className="mt-3 space-y-2">
                            {options.map(({ crossing, distance, path }, rank) => (
                                <li key={crossing?.id ?? 'network'} id={'link-card-' + rank}>
                                    <button aria-pressed={rank === index} onClick={() => choose(rank)}
                                        className="flex w-full gap-2 rounded-xl border p-3 text-left text-sm hover:bg-muted aria-pressed:border-foreground aria-pressed:bg-muted">
                                        <span style={{ background: colors[rank % colors.length] }} className="grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold text-white">{rank + 1}</span>
                                        <span className="min-w-0 flex-1">
                                            <span className="flex flex-wrap items-baseline justify-between gap-1">
                                                <strong>{km(distance)}</strong>
                                                <span className="text-xs">{distance > options[0].distance ? '+' + km(distance - options[0].distance) : 'Кратчайший'}</span>
                                            </span>
                                            {crossing ? <>
                                                <span className="mt-1 block">{name(crossing.from_node_id)} → {name(crossing.to_node_id)}</span>
                                                <span className="text-xs text-muted-foreground">{MODE_LABEL[crossing.mode]}{(start || end) && ' · переход ' + km(crossing.distance_km)}</span>
                                            </> : <>
                                                <span className="mt-1 block">Через другие связи сети</span>
                                                <span className="text-xs text-muted-foreground">{[...new Set(path.map(e => MODE_LABEL[e.mode]))].join(' · ')}</span>
                                            </>}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ol>
                    </>}
                </div>
                <footer className="flex gap-2 border-t p-3">
                    <Button variant="outline" onClick={onClose}>Весь граф</Button>
                    <Button className="flex-1" disabled={!from || !to} onClick={() => onAnalyze(from, to)}>Анализ маршрута <ArrowRight /></Button>
                </footer>
            </aside>
        </section>
    )
}
