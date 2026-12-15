import { useEffect, useRef } from 'react'
import type { LogisticsNode } from '@/api/types'
import { MODE_COLOR, MODE_LABEL } from '@/lib/modes'
import type { GraphRoute } from '@/lib/route'
import { routeDistance } from '@/lib/routePlanner'
import { Scan } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Props = {
    route: GraphRoute
    nodes: Map<string, LogisticsNode>
    selected: number | null
    onSelect: (index: number | null) => void
}

export function RouteSegments({ route, nodes, selected, onSelect }: Props) {
    const active = useRef<HTMLButtonElement>(null)
    useEffect(() => {
        active.current?.scrollIntoView({ block: 'nearest' })
    }, [selected])

    const distances = [0]
    for (const segment of route.segments) {
        distances.push(distances[distances.length - 1] + segment.distanceKm)
    }
    return (
        <section aria-label="Участки маршрута" className="border-t px-4 pb-4">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-1 bg-card py-3">
                <h3 className="text-sm font-semibold">Участки · {route.segments.length}</h3>
                <Button size="sm" variant="outline" onClick={() => onSelect(null)}>
                    <Scan /> Весь путь
                </Button>
            </div>
            <div className="flex items-center gap-2 px-2 pb-2 text-sm font-medium">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-neutral-900 text-xs text-white">А</span>
                {nodes.get(route.nodeIds[0])?.name}
            </div>
            <ol>
                {route.segments.map((segment, index) => {
                    const { mode, distanceKm, fromNodeId, toNodeId } = segment
                    const transfer = index > 0 && route.segments[index - 1].mode !== mode
                    const destination = nodes.get(toNodeId)
                    const isLast = index === route.segments.length - 1
                    return (
                        <li key={segment.edgeId}>
                            <button type="button" ref={selected === index ? active : undefined}
                                aria-pressed={selected === index} title={`${nodes.get(fromNodeId)?.name} → ${destination?.name}`}
                                onClick={() => onSelect(selected === index ? null : index)}
                                className="grid w-full scroll-mt-14 grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-lg px-2 py-2 text-left text-xs hover:bg-muted aria-pressed:bg-signal/25">
                                <span className="mx-auto h-full min-h-4 w-0.5 rounded" style={{ background: MODE_COLOR[mode] }} />
                                <span className="col-span-2 text-muted-foreground">
                                    {transfer && <strong className="font-medium text-foreground">Смена транспорта · </strong>}
                                    {MODE_LABEL[mode]} · {routeDistance.format(distanceKm)} км
                                </span>
                                {isLast ? (
                                    <span className="grid size-5 place-items-center rounded-full bg-signal font-bold text-signal-foreground">Б</span>
                                ) : (
                                    <span className="mx-auto size-2.5 rounded-full border-2" style={{ borderColor: MODE_COLOR[mode] }} />
                                )}
                                <span className="break-words text-sm font-medium">{destination?.name}</span>
                                <span className="font-mono tabular-nums" title="От начала маршрута">{routeDistance.format(distances[index + 1])} км</span>
                            </button>
                        </li>
                    )
                })}
            </ol>
        </section>
    )
}
