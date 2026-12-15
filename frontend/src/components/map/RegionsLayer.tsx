import { useEffect, useRef, useState } from 'react'
import { GeoJSON } from 'react-leaflet'
import type { FeatureCollection, MultiPolygon, Polygon as GeoPolygon } from 'geojson'
import type { GeoJSON as LeafletGeoJSON, Layer, LeafletMouseEvent, Polygon, PathOptions } from 'leaflet'
import { loadMapRegions, type Place } from '@/api/geocode'
import { normalizeArea } from '@/lib/geo'

const BASE: PathOptions = { color: '#736d64', weight: 0.8, fillOpacity: 0, opacity: 0.5 }
const HOVER: PathOptions = { color: 'var(--map-boundary)', weight: 1.5, fillColor: 'var(--map-boundary)', fillOpacity: 0.05, opacity: 0.5 }

const NO_LOCKED: number[] = []

type RegionsLayerProps = {
    pickingRegions: boolean
    active: boolean
    hoverFill?: boolean
    lockedIds?: number[]
    onSelect: (place: Place, additive: boolean) => void
}

export function RegionsLayer({ pickingRegions, active, hoverFill = true, lockedIds = NO_LOCKED, onSelect }: RegionsLayerProps) {
    const [data, setData] = useState<FeatureCollection | null>(null)
    const layerRef = useRef<LeafletGeoJSON | null>(null)
    const activeRef = useRef(active)
    const onSelectRef = useRef(onSelect)
    const lockedRef = useRef(lockedIds)
    const hoverFillRef = useRef(hoverFill)
    const ignoreClicksUntilRef = useRef(0)

    useEffect(() => {
        if (pickingRegions) ignoreClicksUntilRef.current = 0
        else if (!activeRef.current && active) ignoreClicksUntilRef.current = Date.now() + 400
        activeRef.current = active
        onSelectRef.current = onSelect
        lockedRef.current = lockedIds
        hoverFillRef.current = hoverFill
    }, [active, hoverFill, lockedIds, onSelect, pickingRegions])

    useEffect(() => {
        let active = true
        loadMapRegions()
            .then(data => { if (active) setData(data) })
            .catch(() => { })
        return () => { active = false }
    }, [])


    if (!data) return null

    return (
        <GeoJSON
            ref={layerRef}
            data={data}
            style={BASE}
            onEachFeature={(feature, layer: Layer) => {
                const props = feature.properties ?? {}
                const name: string = props.name_ru ?? props.name ?? props.shapeName ?? 'Регион'

                layer.bindTooltip(name, { sticky: true })


                const isLocked = () => lockedRef.current.includes(Number(feature.id))

                layer.on({
                    tooltipopen: () => {
                        if (!activeRef.current || isLocked()) layer.closeTooltip()
                    },
                    mouseover: () => {
                        if (activeRef.current && !isLocked()) (layer as Polygon).setStyle(hoverFillRef.current ? HOVER : { ...HOVER, fillOpacity: 0 })
                    },
                    mouseout: () => layerRef.current?.resetStyle(layer),
                    click: (e: LeafletMouseEvent) => {
                        if (!activeRef.current || isLocked() || Date.now() < ignoreClicksUntilRef.current) return
                        const area = normalizeArea(feature.geometry as GeoPolygon | MultiPolygon)
                        onSelectRef.current({
                            id: Number(feature.id ?? props.id ?? Math.random() * 1e9),
                            buildId: `map-${feature.id}`,
                            name,
                            bounds: area.bounds,
                            geometry: area.geometry,
                        }, e.originalEvent.ctrlKey || e.originalEvent.metaKey)
                    },
                })
            }}
        />
    )
}