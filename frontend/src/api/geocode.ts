import type { Bounds } from "./types";
import type { FeatureCollection, GeoJsonObject, MultiPolygon, Polygon } from "geojson";
import { normalizeArea } from "@/lib/geo";


export type Place = {
    id: number | string,
    buildId?: string,
    name: string,
    bounds: Bounds,
    geometry: GeoJsonObject
}

type NominatimItem = {
    place_id: number
    display_name: string
    boundingbox: [string, string, string, string]
    geojson?: GeoJsonObject
}

let regions: Promise<FeatureCollection> | undefined

export function loadMapRegions() {
    regions ??= fetch('/regions.geojson')
        .then((response) => {
            if (!response.ok) throw new Error('Не удалось загрузить контуры регионов')
            return response.json() as Promise<FeatureCollection>
        })
        .catch(error => {
            regions = undefined
            throw error
        })
    return regions
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
    const map = await loadMapRegions().catch(() => null)
    signal?.throwIfAborted()
    const matches: Place[] = []
    for (const feature of map?.features ?? []) {
        const name = feature.properties?.name_ru
        if (typeof name !== 'string' || name.toLowerCase() !== query.trim().toLowerCase()) continue
        const geometry = feature.geometry
        if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') continue
        matches.push({ id: feature.id ?? name, buildId: `map-${feature.id}`, name, ...normalizeArea(geometry) })
    }
    if (matches.length) return matches

    const url = new URL('https://nominatim.openstreetmap.org/search')
    url.searchParams.set('q', query)
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('limit', '5')
    url.searchParams.set('accept-language', 'ru')
    url.searchParams.set('polygon_geojson', '1')
    url.searchParams.set('polygon_threshold', '0.01')

    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error(`Поиск недоступен (HTTP ${response.status})`)

    const items = (await response.json()) as NominatimItem[]
    return items.map((item) => {
        const [south, north, west, east] = item.boundingbox.map(Number)
        const isArea = item.geojson?.type === 'Polygon' || item.geojson?.type === 'MultiPolygon'

        const rect: Polygon = {
            type: 'Polygon',
            coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
        }
        if (isArea) {
            const area = normalizeArea(item.geojson as Polygon | MultiPolygon)
            return { id: item.place_id, name: item.display_name, bounds: area.bounds, geometry: area.geometry }
        }


        return { id: item.place_id, name: item.display_name, bounds: { west, south, east, north }, geometry: rect }
    })
}

