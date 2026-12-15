import type { Bounds, RegionPreset } from '@/api/types'
import type { Place } from '@/api/geocode'

const aliases: Record<string, string[]> = {
    khmao: ['хмао', 'югра', 'хмао югра', 'ханты мансийский ао', 'ханты мансийский ао югра', 'ханты мансийский автономный округ'],
    komi: ['коми'],
}

function normalize(text: string) {
    return text.toLowerCase().replace(/[-–—\s]+/g, ' ').trim()
}

// A geocoder may use a different outline, extending the bounding box
// beyond the shipped extract. Use the same preset as a map selection.
export function localRegion(query: string, presets: RegionPreset[]): Place | undefined {
    const key = normalize(query)
    const region = presets.find(({ id, name }) =>
        normalize(name) === key || aliases[id]?.includes(key))
    if (region?.geometry) return { ...region, buildId: region.id, geometry: region.geometry }
}

// Map IDs belong to the bundled outlines. A geocoder's place_id is unrelated.
export function buildSelection(regions: { buildId?: string }[], bounds: Bounds) {
    const ids = regions.flatMap(r => r.buildId ? [r.buildId] : [])
    if (ids.length > 1 && ids.length === regions.length) return { region_ids: ids }
    return { bounds }
}

// A preset and its map polygon can have different source IDs.
export function toggleRegion<T extends { id: string; name: string; buildId?: string }>(regions: T[], picked: T) {
    const index = regions.findIndex(r => r.id === picked.id ||
        (r.buildId && picked.buildId && r.name === picked.name))
    return index < 0 ? [...regions, picked] : regions.filter((_, i) => i !== index)
}
