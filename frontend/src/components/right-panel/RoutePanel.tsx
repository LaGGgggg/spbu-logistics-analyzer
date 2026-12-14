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

    const linked = useMemo(() => {
        const ids = new Set<string>()
        for (const edge of graph.edges) {
            ids.add(edge.from_node_id)
            ids.add(edge.to_node_id)
        }
        return ids
    }, [graph.edges])

    function nodeName(id: string) {
        return names.get(id)?.trim() || id
    }

    const isolated = [startId, endId].filter((id): id is string => id !== null && !linked.has(id))

    if (startId === null) {
        return (
            <section className="space-y-3">
                <h2 className="font-semibold">Маршрут</h2>
                <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
                    <li>Щёлкните на карте пункт отправления.</li>
                    <li>Затем — пункт назначения.</li>
                </ol>
                <p className="text-xs text-muted-foreground">
                    Маршрут ищется по связям графа с наименьшей суммарной длиной.
                </p>
            </section>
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
                        {isolated.length > 0 && (
                            <p className="text-xs text-muted-foreground">
                                У этого пункта нет связей в графе, маршрут от него не построится.
                            </p>
                        )}
                    </>
                ) : (
                    <>
                        <p className="font-medium">
                            {nodeName(startId)} → {nodeName(endId)}
                        </p>
                        {route === null ? (
                            <div className="mt-2 rounded-md border border-signal/40 bg-signal/10 p-3">
                                <p className="font-medium">Путь не найден</p>
                                <p className="mt-1 text-muted-foreground">
                                    {isolated.length > 0
                                        ? `У пункта «${nodeName(isolated[0])}» нет связей в графе: например, для портов морские маршруты пока не строятся. Выберите другой пункт.`
                                        : 'Эти пункты лежат в разных частях сети, которые не соединены между собой.'}
                                </p>
                            </div>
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