import 'leaflet/dist/leaflet.css'
import { useEffect } from 'react'
import type { GeoJsonObject } from 'geojson'
import { latLngBounds } from 'leaflet'
import { MapContainer, TileLayer, GeoJSON, ScaleControl, Rectangle, Pane, Polyline, useMap } from 'react-leaflet'
import { FitToRegion } from './FitToRegion'
import { RegionsLayer } from './RegionsLayer'
import { BBoxDrawer, type BBox } from './BBoxDrawer'
import type { Coordinates, LogisticsEdge, LogisticsGraph, LogisticsNode } from '@/api/types'
import { GraphNodes } from './GraphNodes'
import { FitToNodes } from './FitToNodes'
import { GraphEdges } from './GraphEdges'
import type { Place } from '@/api/geocode'
import { MapResizer } from './MapResizer'
import { PanToPoint } from './PanToPoint'
import type { RouteEndpoint } from '@/lib/routePlanner'




export type MapRegion = {
    id: string,
    name: string,
    geometry: GeoJsonObject
}

type MapViewProps = {
    region?: MapRegion | null
    bbox?: BBox | null
    drawMode?: boolean
    building?: boolean
    onDrawn?: (bbox: BBox) => void
    onDrawCancel?: () => void
    graph?: LogisticsGraph | null
    nodes?: LogisticsNode[]
    edges?: LogisticsEdge[]
    routeEdges?: LogisticsEdge[]
    routePicking?: RouteEndpoint | null
    onCancelRoutePicking?: () => void
    onSelectPlace?: (p: Place) => void
    selectedNodeId?: string | null
    onSelectNode?: (id: string) => void
    focusPoint?: Coordinates | null
}

const DEFAULT_CENTER: [number, number] = [61, 90]
const DEFAULT_ZOOM = 3

function FitToRoute({ edges }: { edges: LogisticsEdge[] }) {
    const map = useMap()
    useEffect(() => {
        const bounds = latLngBounds([])
        for (const { geometry } of edges) {
            for (const point of geometry) bounds.extend([point.latitude, point.longitude])
        }
        if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 })
    }, [edges, map])
    return null
}

export function MapView({
    region,
    bbox,
    graph,
    nodes = [],
    edges = [],
    routeEdges = [],
    routePicking = null,
    onCancelRoutePicking,
    drawMode = false,
    building = false,
    onDrawn = () => { },
    onDrawCancel = () => { },
    onSelectPlace = () => { },
    selectedNodeId = null,
    onSelectNode,
    focusPoint = null,
}: MapViewProps) {


    return (
        <MapContainer
            center={DEFAULT_CENTER}
            zoom={DEFAULT_ZOOM}
            className='h-full w-full'
            worldCopyJump
        >
            <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                maxZoom={19}
            />

            <ScaleControl position="bottomleft" imperial={false} />
            <MapResizer />
            <PanToPoint target={focusPoint} />
            <RegionsLayer active={!drawMode && !building && !routePicking} hoverFill={!graph} lockedId={graph && region ? Number(region.id) : null} onSelect={onSelectPlace} />


            <BBoxDrawer active={drawMode} onDrawn={onDrawn} onCancel={onDrawCancel} />

            {bbox && !region && (
                <Rectangle
                    bounds={[[bbox.south, bbox.west], [bbox.north, bbox.east]]}
                    pathOptions={{ color: 'var(--map-boundary)', weight: 1.5, dashArray: '6 6', fill: !graph, fillOpacity: 0.05 }}
                    interactive={false}
                />
            )}

            {graph && <FitToNodes nodes={graph.nodes} />}
            {routeEdges.length > 0 && <FitToRoute edges={routeEdges} />}
            <Pane name="graph" style={{ zIndex: 450 }}>
                <GraphEdges edges={edges} />
                {routeEdges.map((edge) => (
                    <Polyline
                        key={edge.id}
                        positions={edge.geometry.map((point) => [
                            point.latitude,
                            point.longitude,
                        ])}
                        pathOptions={{
                            color: 'var(--map-route)',
                            weight: 6,
                            opacity: 0.95,
                        }}
                        interactive={false}
                    />
                ))}
                <GraphNodes nodes={nodes} selectedId={selectedNodeId} onSelect={onSelectNode} />
            </Pane>


            {region && (
                <>
                    <GeoJSON
                        key={`${region.id}-${graph ? 'built' : 'draft'}`}
                        data={region.geometry}
                        interactive={false}
                        style={{ color: 'var(--map-boundary)', weight: 2, fillOpacity: graph ? 0 : 0.08 }}
                    />
                    <FitToRegion geometry={region.geometry} />
                </>
            )}


            {drawMode && (
                <div className="pointer-events-none absolute top-3 left-1/2 z-500 -translate-x-1/2 rounded-md bg-foreground px-3 py-1.5 text-xs text-background">
                    Зажмите кнопку мыши и протяните прямоугольник · Esc — отмена
                </div>
            )}
            {routePicking && (
                <div className="absolute left-1/2 top-3 z-500 flex w-max max-w-[70%] -translate-x-1/2 items-center gap-2 rounded-md bg-foreground px-3 py-2 text-xs text-background">
                    <span role="status">Выберите пункт {routePicking === 'start' ? 'отправления' : 'назначения'} на карте.</span>
                    <button type="button" className="shrink-0 underline underline-offset-2" onClick={onCancelRoutePicking}>Отмена</button>
                </div>
            )}
        </MapContainer>
    )
}
