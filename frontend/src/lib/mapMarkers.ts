type MarkerPoint = { x: number; y: number; weight: number }

const MAX_RADIUS = 22
const RADIUS_SHARE = 0.45

// Leaflet's SVG renderer rounds radii to whole screen pixels.
export function markerStyles(points: MarkerPoint[], zoom: number) {
    const base = Math.min(7, Math.max(2, zoom - 3))
    const limit = Math.min(MAX_RADIUS, base + 1 + 2 * Math.max(0, zoom - 5))
    const floor = Math.min(base, Math.max(1, zoom - 5))
    const markers = points.map(({ weight }) => ({
        radius: Math.round(Math.min(limit, base * Math.sqrt(weight))),
        faded: false,
    }))

    // A pair outside neighboring cells cannot overlap. Panning doesn't
    // change these distances, so this layout only runs on zoom or filtering.
    const cellSize = Math.ceil(limit / RADIUS_SHARE)
    const grid = new Map<string, number[]>()
    points.forEach(({ x, y, weight }, i) => {
        const col = Math.floor(x / cellSize)
        const row = Math.floor(y / cellSize)
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const nearby = grid.get(`${col + dx},${row + dy}`)
                if (!nearby) continue
                for (const j of nearby) {
                    const other = points[j]
                    const distance = Math.hypot(x - other.x, y - other.y)
                    // Leave room for the white outlines, even for equal weights.
                    const available = Math.max(floor, Math.floor(distance * RADIUS_SHARE))
                    markers[i].radius = Math.min(markers[i].radius, available)
                    markers[j].radius = Math.min(markers[j].radius, available)
                    if (distance < 2 * floor && weight !== other.weight) {
                        markers[weight < other.weight ? i : j].faded = true
                    }
                }
            }
        }
        const key = `${col},${row}`
        const cell = grid.get(key)
        if (cell) cell.push(i)
        else grid.set(key, [i])
    })
    return markers
}
