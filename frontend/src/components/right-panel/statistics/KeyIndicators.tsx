import { useMemo } from "react";
import type { LogisticsGraph } from "@/api/types";
import { computeTopology, uniqueConnections } from "@/lib/connections";

type KeyIndicatorsProps = {
    graph: LogisticsGraph | null;
};

export function KeyIndicators({ graph }: KeyIndicatorsProps) {
    const connections = useMemo(
        () => uniqueConnections(graph?.edges ?? []),
        [graph]
    );

    const totalLength = graph
        ? connections.reduce((sum, edge) => sum + edge.distance_km, 0)
        : null;

    const averageLength =
        connections.length > 0 && totalLength !== null
            ? totalLength / connections.length
            : null;

    const topology = useMemo(
        () => (graph ? computeTopology(graph) : null),
        [graph],
    );
    const density = topology?.density ?? null;
    const componentCount = topology?.componentCount ?? 0;

    return (
        <section>
            <h2 className="text-sm font-semibold">
                Ключевые показатели
            </h2>

            <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-md border bg-card p-3">
                    <p className="text-xs text-muted-foreground">
                        Узлов
                    </p>

                    <p className="mt-1 tabular-nums text-lg font-semibold">
                        {graph ? graph.nodes.length.toLocaleString("ru-RU") : "—"}
                    </p>
                </div>

                <div className="rounded-md border bg-card p-3">
                    <p className="text-xs text-muted-foreground">
                        Рёбер
                    </p>

                    <p className="mt-1 tabular-nums text-lg font-semibold">
                        {graph ? connections.length.toLocaleString("ru-RU") : "—"}
                    </p>
                </div>

                <div className="rounded-md border bg-card p-3">
                    <p className="text-xs text-muted-foreground">
                        Суммарная длина связей
                    </p>

                    <p className="mt-1 tabular-nums text-lg font-semibold">
                        {totalLength !== null
                            ? totalLength.toLocaleString("ru-RU", {
                                maximumFractionDigits: 1,
                            })
                            : "—"}

                        {totalLength !== null && (
                            <span className="ml-1 text-xs font-normal">км</span>
                        )}
                    </p>
                </div>

                <div className="rounded-md border bg-card p-3">
                    <p className="text-xs text-muted-foreground">
                        Средняя длина ребра
                    </p>

                    <p className="mt-1 tabular-nums text-lg font-semibold">
                        {averageLength !== null
                            ? averageLength.toLocaleString("ru-RU", {
                                maximumFractionDigits: 1,
                            })
                            : "—"}

                        {averageLength !== null && (
                            <span className="ml-1 text-xs font-normal">км</span>
                        )}
                    </p>
                </div>

                <div className="rounded-md border bg-card p-3">
                    <p className="text-xs text-muted-foreground">
                        Плотность графа
                    </p>

                    <p className="mt-1 tabular-nums text-lg font-semibold">
                        {density !== null
                            ? density.toLocaleString("ru-RU", {
                                maximumFractionDigits: 4,
                            })
                            : "—"}
                    </p>
                </div>

                <div className="rounded-md border bg-card p-3">
                    <p className="text-xs text-muted-foreground">
                        Компонентов связности
                    </p>

                    <p className="mt-1 tabular-nums text-lg font-semibold">
                        {graph ? componentCount.toLocaleString("ru-RU") : "—"}
                    </p>
                </div>

            </div>
        </section>
    );
}