import { useMemo } from 'react'
import type { LogisticsGraph } from '@/api/types'
import type { GraphRoute } from '@/lib/route'
import { MODE_LABEL } from '@/lib/modes'

type RoutePanelProps = {
    graph: LogisticsGraph
    startId: string | null
    endId: string | null
    route: GraphRoute | null
    onReset: () => void
}

const distanceFormat = new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 2,
})

export function RoutePanel({
    graph,
    startId,
    endId,
    route,
    onReset,
}: RoutePanelProps) {
    const names = useMemo(
        () => new Map(graph.nodes.map((node) => [node.id, node.name])),
        [graph.nodes],
    )

    function nodeName(id: string) {
        return names.get(id)?.trim() || id
    }

    if (startId === null) {
        return (
            <p className="text-sm text-muted-foreground">
                Выберите на карте пункт отправления.
            </p>
        )
    }

    return (
        <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">Маршрут</h2>
                <button
                    type="button"
                    className="text-sm underline underline-offset-4"
                    onClick={onReset}
                >
                    Выбрать заново
                </button>
            </div>

            <div aria-live="polite" className="space-y-1 text-sm">
                {endId === null ? (
                    <>
                        <p>Отправление: <strong>{nodeName(startId)}</strong></p>
                        <p className="text-muted-foreground">
                            Теперь выберите на карте пункт назначения.
                        </p>
                    </>
                ) : (
                    <>
                        <p className="font-medium">
                            {nodeName(startId)} → {nodeName(endId)}
                        </p>
                        {route === null ? (
                            <p>Между этими пунктами нет пути в выбранном направлении.</p>
                        ) : (
                            <p className="text-muted-foreground">
                                {distanceFormat.format(route.distanceKm)} км
                                {' · '}Участков: {route.segments.length}
                            </p>
                        )}
                    </>
                )}
            </div>

            {route !== null && (
                <div>
                    <h3 className="mb-2 text-sm font-medium">Пункты по пути</h3>
                    <ol className="list-decimal space-y-3 pl-5 text-sm">
                        {route.nodeIds.map((id, index) => {
                            const nextSegment = route.segments[index]

                            return (
                                <li key={id}>
                                    <span className="font-medium">{nodeName(id)}</span>
                                    {nextSegment && (
                                        <div className="text-xs text-muted-foreground">
                                            До следующего пункта: {MODE_LABEL[nextSegment.mode]}
                                            {' · '}{distanceFormat.format(nextSegment.distanceKm)} км
                                        </div>
                                    )}
                                </li>
                            )
                        })}
                    </ol>
                </div>
            )}
        </section>
    )
}