import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatisticsPanel } from "./statistics/StatisticsPanel";
import { NodePanel } from "./NodePanel";
import { MetricsPanel } from "./MetricsPanel";
import type { LogisticsGraph } from "@/api/types";
import { RoutePanel, type RoutePanelProps } from './RoutePanel'
import { Milestone, Waypoints } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { RouteEndpoint } from '@/lib/routePlanner'
import type { RegionConnection } from '@/lib/regionConnections'
import { RegionConnectionsPanel } from './RegionConnectionsPanel'
import { compareRoutes } from '@/lib/routePlanner'
import { starterGraph, type StarterScenario } from '@/lib/starterScenarios'

export type RightTab = "statistics" | "metrics" | "node" | "route" | "connections";

const TABS: { value: RightTab; label: string }[] = [
    { value: "statistics", label: "Статистика" },
    { value: "metrics", label: "Метрики" },
    { value: "node", label: "Узел" },
    { value: "route", label: "Маршрут" },
];

type RightPanelProps = {
    graph: LogisticsGraph | null;
    demo?: StarterScenario
    activeTab: RightTab;
    onTabChange: (tab: RightTab) => void;
    selectedNodeId: string | null;
    onSelectNode: (id: string) => void;
    planner: Omit<RoutePanelProps, 'graph' | 'scenario'>
    onCompare: () => void
    onOpenAnalysis: () => void
    onBuildGraph: () => void
    onUseNodeForRoute: (endpoint: RouteEndpoint, id: string) => void
    connections: RegionConnection[]
    selectedConnectionId: string | null
    onSelectConnection: (id: string | null) => void
};

export function RightPanel({
    graph,
    demo,
    activeTab,
    onTabChange,
    selectedNodeId,
    onSelectNode,
    planner,
    onCompare,
    onOpenAnalysis,
    onBuildGraph,
    onUseNodeForRoute,
    connections,
    selectedConnectionId,
    onSelectConnection,
}: RightPanelProps) {
    const hasRegions = !!graph?.regions?.length
    const tabs = hasRegions ? [...TABS, { value: 'connections' as const, label: 'Связи' }]
        : demo ? TABS.filter(({ value }) => value !== 'metrics') : TABS
    return (
        <div className="p-4">
            <SegmentedControl label="Раздел панели" options={tabs} columns={hasRegions ? 3 : tabs.length} value={demo ? 'route' : activeTab} onChange={onTabChange} />

            {!demo && activeTab === 'connections' && (graph?.regions?.length ?? 0) > 1 && (
                <Button className="mt-3 h-10 w-full" disabled={planner.disabled} onClick={onCompare}>
                    <Waypoints data-icon="inline-start" /> Сравнить связи на карте
                </Button>
            )}
            {(graph || demo) && (
                <Button variant={activeTab === 'connections' ? 'outline' : 'default'} className="mt-3 h-9 w-full" disabled={planner.disabled} onClick={onOpenAnalysis}>
                    <Milestone data-icon="inline-start" /> Анализ маршрута
                </Button>
            )}
            {demo && (
                <div className="mt-4">
                    <RoutePanel key={demo.id} {...planner} graph={starterGraph} scenario={demo}
                        startId={demo.startId} endId={demo.endId} profile={demo.profile}
                        options={compareRoutes(starterGraph, demo.startId, demo.endId)} picking={null} disabled={false} />
                </div>
            )}
            <div key={activeTab} hidden={!!demo} className="mt-4">
                {activeTab === "statistics" && <StatisticsPanel graph={graph} />}
                {activeTab === "metrics" && <MetricsPanel graph={graph} onSelectNode={onSelectNode} />}
                {activeTab === 'route' && (
                    graph ? (
                        <RoutePanel key={graph.id} graph={graph} {...planner} />
                    ) : (
                        <section className="space-y-3">
                            <h2 className="font-semibold">План перевозки</h2>
                            <p className="text-sm text-muted-foreground">
                                Постройте граф территории, чтобы найти терминалы и сравнить пути между ними.
                            </p>
                            <Button onClick={onBuildGraph}>Выбрать территорию</Button>
                        </section>
                    )
                )}
                {activeTab === "node" && (
                    <NodePanel graph={graph} nodeId={selectedNodeId} onSelectNode={onSelectNode} onUseForRoute={onUseNodeForRoute} />
                )}
                {activeTab === 'connections' && hasRegions && (
                    <RegionConnectionsPanel connections={connections} selectedId={selectedConnectionId} onChange={onSelectConnection} />
                )}
            </div>
        </div>
    );
}
