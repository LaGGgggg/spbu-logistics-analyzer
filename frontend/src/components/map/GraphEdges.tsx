import { useMemo } from 'react'
import { Polyline } from 'react-leaflet'
import type { LogisticsEdge } from '@/api/types'
import { mapLines } from '@/lib/mapRoutes'
import { MODE_COLOR } from '@/lib/modes'

export function GraphEdges({ edges }: { edges: LogisticsEdge[] }) {
    const lines = useMemo(() => mapLines(edges), [edges])
    return (
        <>
            {lines.map(([mode, positions]) => (
                <Polyline
                    key={mode}
                    positions={positions}
                    smoothFactor={mode === 'rail' ? 1 : 0}
                    pathOptions={{
                        color: MODE_COLOR[mode] ?? 'var(--map-unclassified)',
                        weight: 2,
                        opacity: 0.7,
                    }}
                    interactive={false}
                />
            ))}
        </>
    )
}
