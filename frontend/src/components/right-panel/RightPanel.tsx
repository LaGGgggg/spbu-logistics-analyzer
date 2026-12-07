import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatisticsPanel } from "./statistics/StatisticsPanel";
import { NodePanel } from "./NodePanel";
import { MetricsPanel } from "./MetricsPanel";
import type { LogisticsGraph } from "@/api/types";
import { RoutePanel } from './RoutePanel'
import type { GraphRoute } from '@/lib/route'
import type { RegionConnection } from '@/lib/regionConnections'
import { RegionConnectionsPanel } from './RegionConnectionsPanel'

export type RightTab = "statistics" | "metrics" | "node" | "route" | "connections";

const TABS: { value: RightTab; label: string }[] = [
    { value: "statistics", label: "Статистика" },
    { value: "metrics", label: "Метрики" },
    { value: "node", label: "Узел" },
    { value: "route", label: "Маршрут" },
];

type RightPanelProps = {
    graph: LogisticsGraph | null;
    activeTab: RightTab;
    onTabChange: (tab: RightTab) => void;
    selectedNodeId: string | null;
    onSelectNode: (id: string) => void;
    startId: string | null
    endId: string | null
    route: GraphRoute | null
    onResetRoute: () => void
    connections: RegionConnection[]
    selectedConnectionId: string | null
    onSelectConnection: (id: string | null) => void
};

export function RightPanel({
    graph,
    activeTab,
    onTabChange,
    selectedNodeId,
    onSelectNode,
    startId,
    endId,
    route,
    onResetRoute,
    connections,
    selectedConnectionId,
    onSelectConnection,
}: RightPanelProps) {
    const hasRegions = !!graph?.regions?.length
    const tabs = hasRegions ? [...TABS, { value: 'connections' as const, label: 'Связи' }] : TABS
    return (
        <div className="p-4">
            <SegmentedControl label="Раздел панели" options={tabs} columns={hasRegions ? 3 : 4} value={activeTab} onChange={onTabChange} />

            <div key={activeTab} className="animate-in fade-in duration-200 mt-4">
                {activeTab === "statistics" && <StatisticsPanel graph={graph} />}
                {activeTab === "metrics" && <MetricsPanel graph={graph} onSelectNode={onSelectNode} />}
                {activeTab === 'route' && (
                    graph ? (
                        <RoutePanel
                            graph={graph}
                            startId={startId}
                            endId={endId}
                            route={route}
                            onReset={onResetRoute}
                        />
                    ) : (
                        <p className="text-sm text-muted-foreground">
                            Сначала постройте граф для выбранной территории.
                        </p>
                    )
                )}
                {activeTab === "node" && (
                    <NodePanel graph={graph} nodeId={selectedNodeId} onSelectNode={onSelectNode} />
                )}
                {activeTab === 'connections' && hasRegions && (
                    <RegionConnectionsPanel connections={connections} selectedId={selectedConnectionId} onChange={onSelectConnection} />
                )}
            </div>
        </div>
    );
}
