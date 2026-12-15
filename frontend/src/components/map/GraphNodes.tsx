import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, Tooltip, useMap } from 'react-leaflet'
import type { CircleMarker as LeafletCircleMarker, LeafletMouseEvent } from 'leaflet'
import type { LogisticsNode } from '@/api/types'
import { MODE_COLOR, MODE_LABEL } from '@/lib/modes'
import { markerStyles } from '@/lib/mapMarkers'

const OPAQUE = 0.95
const FADED = 0.35

function nodeWeight(node: LogisticsNode): number {
    return Math.max(node.weight ?? 1, 1)
}

type GraphNodesProps = {
    nodes: LogisticsNode[]
    assistClicks?: boolean
    selectedId?: string | null
    onSelect?: (id: string) => void
}

type GraphNodeProps = {
    node: LogisticsNode
    selected: boolean
    radius: number
    faded: boolean
    onSelect?: (id: string) => void
}

function GraphNode({ node, selected, radius, faded, onSelect }: GraphNodeProps) {
    const ref = useRef<LeafletCircleMarker>(null)

    useEffect(() => {
        if (selected) ref.current?.bringToFront()
        ref.current?.getElement()?.classList.toggle('graph-node-active', selected)
    }, [selected])

    return (
        <CircleMarker
            ref={ref}
            bubblingMouseEvents={false}
            center={[node.coordinates.latitude, node.coordinates.longitude]}
            radius={selected ? Math.max(3, radius) : radius}
            pathOptions={{
                color: '#fff',
                weight: selected ? Math.min(3, 1 + radius / 3) : Math.min(1.5, radius / 4),
                fillColor: MODE_COLOR[node.modes[0]] ?? 'var(--map-unclassified)',
                fillOpacity: selected || !faded ? OPAQUE : FADED,
                className: 'graph-node',
            }}
            eventHandlers={{ click: () => onSelect?.(node.id) }}
        >
            <Tooltip pane="tooltipPane">
                <div className='font-medium'>{node.name}</div>
                <div className='text-xs'>{node.modes.map((m) => MODE_LABEL[m] ?? m).join(', ')}</div>
                {nodeWeight(node) > 1 && (
                    <div className='text-xs'>Объединяет узлов: {nodeWeight(node)}</div>
                )}
            </Tooltip>
        </CircleMarker>
    )
}

export function GraphNodes({ nodes, selectedId = null, onSelect, assistClicks }: GraphNodesProps) {
    const map = useMap()
    const [zoom, setZoom] = useState(map.getZoom())

    useEffect(() => {
        const onChange = () => setZoom(map.getZoom())

        map.on('zoomend', onChange)
        onChange()

        return () => {
            map.off('zoomend', onChange)
        }
    }, [map])

    // Give small markers a hit area without enlarging dense groups on the map.
    // Direct marker clicks stop at the marker, so they never select twice.
    useEffect(() => {
        if (!assistClicks || !onSelect) return
        function pickNearby(event: LeafletMouseEvent) {
            let nearest: LogisticsNode | undefined
            let limit = 8
            for (const node of nodes) {
                const { latitude, longitude } = node.coordinates
                const point = map.latLngToContainerPoint([latitude, longitude])
                const pixels = event.containerPoint.distanceTo(point)
                if (pixels < limit) {
                    nearest = node
                    limit = pixels
                }
            }
            if (nearest) onSelect?.(nearest.id)
        }
        map.on('click', pickNearby)
        return () => { map.off('click', pickNearby) }
    }, [assistClicks, map, nodes, onSelect])

    const markers = useMemo(() => markerStyles(nodes.map(node => {
        const { latitude, longitude } = node.coordinates
        const { x, y } = map.project([latitude, longitude], zoom)
        return { x, y, weight: nodeWeight(node) }
    }), zoom), [nodes, map, zoom])

    return (
        <>
            {nodes.map((node, i) => (
                <GraphNode
                    key={node.id}
                    node={node}
                    selected={node.id === selectedId}
                    radius={markers[i].radius}
                    faded={markers[i].faded}
                    onSelect={onSelect}
                />
            ))}
        </>
    )
}
