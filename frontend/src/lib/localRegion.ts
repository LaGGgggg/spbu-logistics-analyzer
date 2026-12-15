import type { RegionPreset } from '@/api/types'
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
    if (region?.geometry) return { ...region, geometry: region.geometry }
}
