import 'leaflet/dist/leaflet.css'
import { selectedPaths } from '@/lib/mapRoutes'
import type { FeatureCollection, GeoJsonObject, Geometry } from 'geojson'
import { Marker, MapContainer, TileLayer, GeoJSON, ScaleControl, Rectangle, Pane, Polyline } from 'react-leaflet'
import { divIcon } from 'leaflet'
import { FitToRegion } from './FitToRegion'
import { RegionsLayer } from './RegionsLayer'
import { BBoxDrawer, type BBox } from './BBoxDrawer'
import { useMemo, type ReactNode } from 'react'
import type { Bounds, Coordinates, LogisticsEdge, LogisticsGraph, LogisticsNode } from '@/api/types'
import { GraphNodes } from './GraphNodes'
import { FitToNodes } from './FitToNodes'
import { FitToRoute } from './FitToRoute'
import { GraphEdges } from './GraphEdges'
import type { Place } from '@/api/geocode'
import { MapResizer } from './MapResizer'
import { PanToPoint } from './PanToPoint'
import type { RouteEndpoint } from '@/lib/routePlanner'




export type MapRegion = {
    buildId?: string,
    id: string,
    name: string,
    geometry: GeoJsonObject
    bounds: Bounds
}

type MapViewProps = {
    children?: ReactNode
    regions?: MapRegion[]
    bbox?: BBox | null
    pickingRegions?: boolean
    drawMode?: boolean
    building?: boolean
    onDrawn?: (bbox: BBox) => void
    onDrawCancel?: () => void
    graph?: LogisticsGraph | null
    nodes?: LogisticsNode[]
    edges?: LogisticsEdge[]
    endpoints?: (LogisticsNode | undefined)[]
    routeFitKey?: number
    routeEdges?: LogisticsEdge[]
    routePicking?: RouteEndpoint | null
    onCancelRoutePicking?: () => void
    onSelectPlace?: (p: Place, additive: boolean) => void
    selectedNodeId?: string | null
    onSelectNode?: (id: string) => void
    focusPoint?: Coordinates | null
}

const endpointIcons = ['А', 'Б'].map((letter, i) => divIcon({
    className: i === 0 ? 'route-endpoint' : 'route-endpoint destination',
    html: letter,
    iconSize: [26, 26],
    iconAnchor: [i === 0 ? 26 : 0, 26],
}))

const DEFAULT_CENTER: [number, number] = [61, 90]
const DEFAULT_ZOOM = 3

export function MapView({
    children,
    regions = [],
    bbox,
    graph,
    nodes = [],
    edges = [],
    endpoints,
    routeFitKey,
    routeEdges = [],
    routePicking = null,
    onCancelRoutePicking,
    pickingRegions = false,
    drawMode = false,
    building = false,
    onDrawn = () => { },
    onDrawCancel = () => { },
    onSelectPlace = () => { },
    selectedNodeId = null,
    onSelectNode,
    focusPoint = null,
}: MapViewProps) {
    const regionsArea = useMemo<FeatureCollection>(() => ({
        type: 'FeatureCollection',
        features: regions.map((r) => ({ type: 'Feature', properties: {}, geometry: r.geometry as Geometry })),
    }), [regions])

    const routePaths = useMemo(() => selectedPaths(routeEdges), [routeEdges])

    return (
        <MapContainer
            center={DEFAULT_CENTER}
            zoom={DEFAULT_ZOOM}
            zoomSnap={endpoints ? 0.25 : 1}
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
            <RegionsLayer pickingRegions={pickingRegions} active={!drawMode && !building && !graph && !routePicking} hoverFill={!graph} lockedIds={graph ? regions.map((r) => Number(r.id)) : undefined} onSelect={onSelectPlace} />


            <BBoxDrawer active={drawMode} onDrawn={onDrawn} onCancel={onDrawCancel} />

            {bbox && !regions.length && (
                <Rectangle
                    bounds={[[bbox.south, bbox.west], [bbox.north, bbox.east]]}
                    pathOptions={graph
                        ? { color: 'var(--map-unclassified)', weight: 1, dashArray: '4 6', opacity: 0.7, fill: false }
                        : { color: 'var(--map-boundary)', weight: 1.5, dashArray: '6 6', fillOpacity: 0.05 }}
                    interactive={false}
                />
            )}

            {graph && !children && !routePaths.length && <FitToNodes nodes={graph.nodes} />}
            {routePaths.length > 0 && <FitToRoute key={routeFitKey} paths={routePaths} />}
            <Pane name="graph" style={{ zIndex: 450 }}>
                <GraphEdges edges={edges} />
                {routePaths.map(({ id, positions }) => (
                    <Polyline
                        key={`casing:${id}`}
                        positions={positions}
                        smoothFactor={0}
                        pathOptions={{ color: 'var(--card)', weight: 8 }}
                        interactive={false}
                    />
                ))}
                {routePaths.map(({ id, positions }) => (
                    <Polyline
                        key={`route:${id}`}
                        positions={positions}
                        smoothFactor={0}
                        pathOptions={{ color: 'var(--map-route)', weight: 4 }}
                        interactive={false}
                    />
                ))}
            </Pane>
            {children}
            <Pane name="stations" style={{ zIndex: 460 }}>
                <GraphNodes nodes={nodes} selectedId={selectedNodeId} onSelect={onSelectNode} assistClicks={!!endpoints} />
            </Pane>


            {endpoints?.map((node, index) => node && (
                <Marker key={index} icon={endpointIcons[index]} interactive={false} keyboard={false}
                    position={[node.coordinates.latitude, node.coordinates.longitude]} />
            ))}
            {regions.map((r) => (
                <GeoJSON
                    key={`${r.id}-${graph ? 'built' : 'draft'}`}
                    data={r.geometry}
                    interactive={false}
                    style={graph
                        ? { color: 'var(--map-unclassified)', weight: 1.5, opacity: 0.8, dashArray: '2 4', fillOpacity: 0 }
                        : { color: 'var(--map-boundary)', weight: 2, fillColor: 'var(--signal)', fillOpacity: pickingRegions ? 0.42 : 0.15 }}
                />
            ))}
            {!children && !pickingRegions && regions.length > 0 && !routePaths.length && <FitToRegion geometry={regionsArea} />}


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
